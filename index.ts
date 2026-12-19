import { createDataToSend, initTG, sendDataToTg } from "./modules/telegram_connect.js";
import { lastYaFilesAdded } from "./modules/ya_request.js";
import { setInterval } from "timers";
import { addSentDataToBd, checkResponseForNewFiles, initFoldersIds, pool } from "./modules/db.js";
import { YandexDiskFileItem, YandexDiskResponseType } from "./types/yandexDiskTypes.js";
import { separateData } from "./utils/dataAlteration.js";
import logger, { clearFolder, getTimeStamp } from "./utils/utils.js";
import { FolderItemType } from "./types/dbTypes.js";
import dns from "dns";

// У сервера сломан IPv6-доступ к api.telegram.org (соединение виснет ~60-120с и рвётся -> "socket hang up").
// Форсируем порядок IPv4-first, чтобы Node не пытался ходить по нерабочему IPv6.
dns.setDefaultResultOrder("ipv4first");

const limitLastItems = 300; //Лимит количества последних файлов в запросе
const scanInterval = 10; //Интервал сканирования в мин (def: 10)
const awaitInterval = 4; //Интервал между проходами в мин (def: 4). При 2 мин паузы в загрузке с телефона (~2,5 мин) делили отправку на части
let cycleIsFinished = true; //Флаг завершения цикла

// Инициализация Telegram бота
initTG();

//Инициализация БД
const { rows } = await pool.query("SELECT now()");
console.log("DB connected:", rows[0]);

const foldersItems = await initFoldersIds();

startScanDisk();

/**
 * Главный цикл
 *
 */
function startScanDisk(): void {
	console.log(getTimeStamp(), "Start scan disc");

	const scan = async () => {
		if (cycleIsFinished) {
			cycleIsFinished = false;
			try {
				await lastYaFilesAdded(limitLastItems).then((obj) => checkArr(obj));
			} catch (error) {
				if (error instanceof Error) {
					logger.error({ message: error.message, stack: error.stack });
				} else {
					logger.error({ message: String(error) });
				}
			} finally {
				resetToDefault();
			}
		}
	};

	scan(); // Первое сканирование сразу при запуске
	setInterval(scan, scanInterval * 60000);
}

// Главная функция проверки новых файлов
async function checkArr(responseData: YandexDiskResponseType) {
	// Проверка по каждой папке
	for (const folderItem of foldersItems) {
		let newFilesFirstIterationArr: YandexDiskFileItem[] = await checkResponseForNewFiles(responseData, folderItem);
		if (newFilesFirstIterationArr.length === 0) {
			console.log(getTimeStamp(), `No new files in ${folderItem.name}`);
		} else {
			console.log(getTimeStamp(), "New files find. Waiting...");
			const separatedDataArr = separateData(await awaitNewFiles(newFilesFirstIterationArr, folderItem));
			// Создание массива для бота telegram
			const tgObjectsArray = await createDataToSend(separatedDataArr);
			console.log(getTimeStamp(), "Send data to messenger");
			// Отправка файлов боту
			await sendDataToTg(tgObjectsArray, folderItem, addSentDataToBd);
		}
	}
}

/* Функция проверки файлов после тайм-аута.
 * Делает до 10 новых итераций через время тайм-аута, если количество новых файлов изменилось.
 * Возвращает отфильтрованный список файлов последней итерации
 * */
async function awaitNewFiles(
	previousIterationData: YandexDiskFileItem[],
	folder: FolderItemType,
	count: number = 0,
): Promise<YandexDiskFileItem[]> {
	await new Promise((r) => setTimeout(r, awaitInterval * 60000));

	const newResponseData: YandexDiskResponseType = await lastYaFilesAdded(limitLastItems);
	const newIterationData = await checkResponseForNewFiles(newResponseData, folder);
	if (newIterationData.length > previousIterationData.length && count < 10) {
		console.log(getTimeStamp(), "List of new files was changed. Waiting again...");
		return await awaitNewFiles(newIterationData, folder, ++count);
	}
	return newIterationData;
}

// Сброс переменных в исходное состояние
function resetToDefault() {
	clearFolder("./downloads");
	cycleIsFinished = true;
}
