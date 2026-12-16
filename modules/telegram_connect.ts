import { Telegraf, TelegramError } from "telegraf";
import https from "https";
import { getFolderLink } from "./ya_request.js";
import logger, { checkTime, getTimeStamp } from "../utils/utils.js";
import { requireEnv } from "../utils/checkEnv.js";
import { FullMediaItemObjectType, SeparatedDataType, TgMediaItem } from "../types/intermediateTypes.js";
import { YandexDiskFileItem } from "../types/yandexDiskTypes.js";
import { createTgMediaItem } from "../utils/dataAlteration.js";
import { FolderItemType } from "../types/dbTypes.js";

// family: 4 — жёстко используем IPv4: у сервера не работает IPv6 до api.telegram.org.
// keepAlive — переиспользуем соединения вместо нового хендшейка на каждый запрос/загрузку.
const tgAgent = new https.Agent({ keepAlive: true, family: 4 });

const bot = new Telegraf(requireEnv("BOT_TOKEN"), { telegram: { agent: tgAgent } });
const chat_id = requireEnv("CHAT_ID"); //получаем id чата, в который будут отправляться данные

// Инициализация и запуск бота
export function initTG() {
	bot.launch();
	bot.start((ctx) => ctx.reply(String(ctx.message.chat.id)));
}

/**
 * Функция для создания массива блоков для отправки боту.
 * Формирует конечный массив с готовыми валидированными блоками для отправки боту
 */

export async function createDataToSend(data: SeparatedDataType) {
	let tgBlocksArray: FullMediaItemObjectType[][] = [];

	for (const [key, files] of Object.entries(data)) {
		// Тяжёлые категории (скачивание + конвертация) обрабатываем последовательно,
		// чтобы не держать несколько больших файлов одновременно и не запускать несколько
		// процессов ffmpeg разом (иначе контейнер падает по OOM).
		const isHeavy = key === "invalidVideos" || key === "invalidImages";

		let array: (FullMediaItemObjectType | undefined)[] = [];
		if (isHeavy) {
			for (const element of files) {
				array.push(await createTgMediaItem(element, key));
			}
		} else {
			// Лёгкие категории отправляются ссылкой без скачивания — можно параллельно
			array = await Promise.all(
				files.map((element: YandexDiskFileItem): Promise<FullMediaItemObjectType | undefined> => {
					return createTgMediaItem(element, key);
				}),
			);
		}

		// Фильтруем битые блоки
		const filteredArray = array.filter((i) => i !== undefined);
		if (filteredArray.length !== 0) {
			// divide array to blocks for sendMediaGroup directive (max 10 files & 50Mb for group)
			let blockLength = 10;
			if (key == "video" || key == "invalidVideos") {
				blockLength = 1;
			}

			for (let i = 0; i < filteredArray.length; i += blockLength) {
				const block: FullMediaItemObjectType[] = filteredArray.slice(i, i + blockLength);
				tgBlocksArray.push(block);
			}
		}
	}
	return tgBlocksArray;
}

/**
 * Функция отправки массива файлов через бот.
 * Обрабатывает блоки медиа, создает сообщение со ссылкой на папку, отправляет блок в чат
 *
 * Принимает коллбек-функцию для создания записи в БД через сервисный слой для разделения зон
 * ответственности модулей.
 *
 *
 */

export async function sendDataToTg(
	dataBlocks: FullMediaItemObjectType[][],
	folder: FolderItemType,
	sendToDb: (data: FullMediaItemObjectType[], folderData: FolderItemType) => Promise<void>,
) {
	if (dataBlocks.length > 0) {
		const folderLink = await getFolderLink(folder.name);
		await sendFirstMessage(
			`На ЯндексДиск загружены новые медиа-файлы.\n Посмотреть <b><a href="${folderLink}">${folder.name}</a></b>`,
		);
	}

	for (const block of dataBlocks) {
		await new Promise((resolve) => setTimeout(resolve, 1000)); // Задержка перед отправкой
		const tgBlock = block.map((item) => item.tgBlock);

		try {
			await sendBlockWithRetry(tgBlock);
			console.log(getTimeStamp(), "Медиа-группа отправлена.");
		} catch (error) {
			// Попытки кончились: блок не пишем в БД, он уйдёт в следующем цикле
			if (error instanceof TelegramError) {
				console.error(getTimeStamp(), "Ошибка отправки:", error.message);
			} else if (error instanceof Error) {
				logger.error({ message: error.message, stack: error.stack });
			} else {
				logger.error({ message: String(error) });
			}
			continue;
		}

		// Запись в БД отдельно от отправки: ошибка БД не должна приводить к повторной отправке в чат
		try {
			await sendToDb(block, folder);
		} catch (error) {
			if (error instanceof Error) {
				logger.error({ message: error.message, stack: error.stack });
			} else {
				logger.error({ message: String(error) });
			}
		}
	}
}

/**
 * Отправка одного блока с повторами.
 * 429 — ждём, сколько просит Telegram, попытку не тратим.
 * Сетевой обрыв (socket hang up, ECONNRESET, ETIMEDOUT) — это не TelegramError: повтор через 5с, затем 10с.
 * Когда попытки кончились или ошибка другая — пробрасываем её выше.
 */
async function sendBlockWithRetry(tgBlock: TgMediaItem[], attempt = 1): Promise<void> {
	const maxAttempts = 3;
	try {
		await bot.telegram.sendMediaGroup(chat_id, tgBlock, { disable_notification: true });
	} catch (error) {
		if (error instanceof TelegramError) {
			if (error.response && error.response.error_code === 429) {
				const retryAfter = error.response.parameters?.retry_after;
				console.log(getTimeStamp(), `Слишком много запросов! Ждем ${retryAfter} секунд...`);
				await new Promise((resolve) => setTimeout(resolve, retryAfter ? retryAfter * 1000 : 120 * 1000));
				return sendBlockWithRetry(tgBlock, attempt);
			}
			throw error;
		}

		if (attempt < maxAttempts) {
			const delaySec = attempt * 5; // 5с, затем 10с
			const message = error instanceof Error ? error.message : String(error);
			console.log(
				getTimeStamp(),
				`Сетевая ошибка (${message}). Повтор ${attempt}/${maxAttempts - 1} через ${delaySec}с...`,
			);
			await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
			return sendBlockWithRetry(tgBlock, attempt + 1);
		}
		throw error;
	}
}

export async function sendFirstMessage(message: string) {
	//В ночное время отправка без уведомления
	await bot.telegram.sendMessage(chat_id, message, {
		parse_mode: "HTML",
		disable_notification: checkTime() == "night",
	});
}
