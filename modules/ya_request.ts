import { YandexDiskPublicFoldersResponseType, YandexDiskResponseType } from "../types/yandexDiskTypes.js";
import { requireEnv } from "../utils/checkEnv.js";
import logger from "../utils/utils.js";

const rawToken: string = requireEnv("YA_TOKEN");
// API Диска ждёт заголовок "OAuth <токен>": добавляем префикс, если в env его нет
const token: string = rawToken.startsWith("OAuth") ? rawToken : `OAuth ${rawToken}`;
// const folderName: string = String(process.env.FOLDER); //имя папки для фильтра результатов запроса

// Функция для получения последних загруженных на диск файлов
export async function lastYaFilesAdded(limit: number): Promise<YandexDiskResponseType> {
	// console.log("lastYaFilesAdded");

	const url = "https://cloud-api.yandex.net/v1/disk/resources/last-uploaded?limit=";
	const type = "&media_type=image,video";
	const fields = "&fields=items.name,items.path,items.media_type,items.created,items.size,items.md5";
	return await fetch(url + limit + type + fields, {
		method: "get",
		headers: { "Content-Type": "application/json", Authorization: token },
	})
		.then((response) => {
			if (!response.ok) {
				throw new Error(`Error HTTP request: ${response.status}`);
			} else {
				return response.json();
			}
		})
		.catch((error) => {
			logger.error({ message: error.message, stack: error.stack });
			throw error;
		});
}

// Получение прямой ссылки на файл
export function getFile(path: string) {
	const getLinkUrl = "https://cloud-api.yandex.net/v1/disk/resources/download?path=" + path;

	return fetch(getLinkUrl, { method: "get", headers: { "Content-Type": "application/json", Authorization: token } })
		.then((response) => {
			if (!response.ok) {
				throw new Error(`Error HTTP request: ${response.status}`);
			} else {
				return response.json();
			}
		})
		.then((data) => {
			return data.href;
		});
}

// Получение публичной ссылки на папку
export function getFolderLink(folderName: string) {
	return fetch("https://cloud-api.yandex.net/v1/disk/resources/public?type=dir&fields=items.name,items.public_url", {
		method: "get",
		headers: { "Content-Type": "application/json", Authorization: token },
	})
		.then((response: Response): Promise<YandexDiskPublicFoldersResponseType> => {
			if (!response.ok) {
				throw new Error(`Error HTTP request: ${response.status}`);
			} else {
				return response.json();
			}
		})
		.then((data) => {
			const folderObj = data.items.find((elem) => {
				return elem.name == folderName;
			});
			return folderObj ? folderObj?.public_url : "";
		})
		.catch((error) => {
			logger.error({ message: error.message, stack: error.stack });
			return "";
		});
}
