/**
 * Модуль вспомогательных сервисов (утилит).
 *
 * Содержит функции для:
 * - Скачивания медиафайлов (изображений и видео) по URL.
 * - Определения времени суток (день/ночь) с учетом различных часовых поясов.
 */
import axios from "axios";
import fs from "fs";
import path from "path";
import winston from "winston";
import { pipeline } from "stream/promises";

// Скачивание файла по ссылке с повторами: разовый обрыв не должен переносить файл в следующий цикл
export async function downloadFile(url: string, saveDir = "./downloads", maxAttempts = 3): Promise<string | null> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await downloadOnce(url, saveDir);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (attempt >= maxAttempts) {
				throw new Error(`❌ Ошибка при скачивании: ${message}`);
			}
			const delaySec = attempt * 5; // 5с, затем 10с
			console.log(
				getTimeStamp(),
				`Ошибка скачивания (${message}). Повтор ${attempt}/${maxAttempts - 1} через ${delaySec}с...`,
			);
			await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
		}
	}
}

// Одна попытка скачивания (потоком, без загрузки целого файла в память)
async function downloadOnce(url: string, saveDir: string): Promise<string | null> {
	const response = await axios({ method: "GET", url, responseType: "stream" });

	const mimeType = response.headers["content-type"];
	if (!mimeType || (!mimeType.startsWith("image/") && !mimeType.startsWith("video/"))) {
		console.log("⛔ Unsupported file type:", mimeType);
		response.data.destroy(); // освобождаем соединение, чтобы поток не висел
		return null;
	}

	const ext = mimeType.split(";")[0].split("/")[1];

	// create folder
	if (!fs.existsSync(saveDir)) {
		fs.mkdirSync(saveDir, { recursive: true });
	}

	const fileName = `${Date.now()}.${ext}`;
	const filePath = path.join(saveDir, fileName);

	// save file — пишем поток напрямую на диск
	console.log("Скачивание файла ");
	try {
		await pipeline(response.data, fs.createWriteStream(filePath));
	} catch (error) {
		fs.rmSync(filePath, { force: true }); // недокачанный файл не нужен
		throw error;
	}

	console.log("Скачивание файла завершено ");

	return filePath;
}

// Определение ночного времени в заданных часовых поясах
export function checkTime() {
	const dayStart = 9;
	const dayEnd = 22;
	const timeZones = [3, 4, 1]; //Часовые пояса Москва (+3), Тбилиси(+4), Мадрид(+1)
	const currentDate = new Date();
	const currentHourUTC = currentDate.getUTCHours();

	if (Math.min(...timeZones) + currentHourUTC >= dayStart && currentHourUTC + Math.max(...timeZones) < dayEnd) {
		return "day";
	} else {
		return "night";
	}
}

//Функция очистки папки для временных файлов
export function clearFolder(path: string): void {
	if (fs.existsSync(path)) {
		if (fs.readdirSync(path).length > 0) {
			fs.rmSync(path, { recursive: true, force: true });
		} else return;
	}
	fs.mkdirSync(path, { recursive: true });
}

export function getTimeStamp() {
	const currentDate = new Date();
	return currentDate.toString();
}

//Инициализация логгера
const logger = winston.createLogger({
	level: "error",
	format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
	transports: [
		new winston.transports.File({ filename: "error.log", level: "error" }),
		// Дублируем в консоль: ошибки видно в docker logs, даже если error.log недоступен
		new winston.transports.Console({ stderrLevels: ["error"] }),
	],
});
export default logger;
