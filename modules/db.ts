import pg from "pg";
import { getMd5ArrayFromResponse } from "../utils/destructRequestUtils.js";
import { requireEnv } from "../utils/checkEnv.js";
import { FolderItemType } from "../types/dbTypes.js";
import { YandexDiskFileItem, YandexDiskResponseType } from "../types/yandexDiskTypes.js";
import { FullMediaItemObjectType } from "../types/intermediateTypes.js";
import logger from "../utils/utils.js";

export const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_URL") });

pool.on("error", (err) => {
	logger.error({ message: err.message, stack: err.stack });
});

/*Функция сверки хеш сумм с БД.
 * Возвращает отфильтрованный массив содержащий только данные о новых файлах
 * для переданной папки
 * */
export async function checkResponseForNewFiles(
	responseObject: YandexDiskResponseType,
	folder: FolderItemType,
): Promise<YandexDiskFileItem[]> {
	if (responseObject?.items?.length === 0) {
		return [];
	}
	const hashes = getMd5ArrayFromResponse(responseObject);

	const { rows } = await pool.query(
		`SELECT h AS md5
         FROM unnest($2::text[]) AS h
         WHERE NOT EXISTS(
            SELECT 1 FROM sent_files s 
            WHERE s.folder_id = $1 AND s.file_hash = h
         )`,
		[folder.id, hashes],
	);

	const newFiles = new Set(rows.map((row) => row.md5));
	return responseObject.items.filter((i) => i.path.split(":")[1].split("/")[1] === folder.name && newFiles.has(i.md5));
}

/* Функция проверки папок
 * Читает env переменную, разбирает на массив папок
 * и передает функции поиска соответствий в бд.
 *
 * @returns Object{id:number, name:string}
 *
 * */
export function initFoldersIds(): Promise<FolderItemType[]> {
	const folders = requireEnv("FOLDERS").split(",");
	return getOrCreateFolders(folders);

	//Проверяем что все папки есть в БД
}

async function getOrCreateFolders(foldersArray: string[]): Promise<FolderItemType[]> {
	//Добавляем записи если их нет
	await pool.query(
		`INSERT INTO folders (name)
        SELECT DISTINCT unnest($1::text[])
        ON CONFLICT (name) DO NOTHING`,
		[foldersArray],
	);

	const { rows } = await pool.query(`SELECT * FROM folders WHERE name = ANY($1::text[])`, [foldersArray]);
	return rows;
}

/*
 * Функция записи отправленных файлов в БД.
 * Принимает массив медиа объекетов содержащих объект с информацией о файле на Яндекс диске
 * */
export async function addSentDataToBd(data: FullMediaItemObjectType[], folderData: FolderItemType) {
	const files = data.map((item) => item.requestBlock);
	await pool.query(
		`INSERT INTO sent_files (folder_id, file_name, file_hash, file_type_id)
		SELECT $1, f.name, f.md5, ft.id
    FROM unnest($2::text[], $3::text[], $4::text[]) AS f(name, md5, type)
		LEFT JOIN file_type ft ON ft.type = f.type
		ON CONFLICT (file_hash, folder_id) DO NOTHING`,
		[
			folderData.id,
			files.map((item) => item.name),
			files.map((item) => item.md5),
			files.map((item) => item.media_type),
		],
	);
}
