import sharp from "sharp";
import { downloadFile } from "../utils/utils.js";
import fs from "fs";
import path from "path";
import convert from "heic-convert";

/* Функция обработки невалидных изображений.
 * Скачивает файл и конвертирует в валидный формат и размер.
 * Возвращает
 * */

export async function convertInvalidImage(link: string) {
	let filePath = await downloadFile(link);
	const fileName = path.basename(link, path.extname(link));
	if (!filePath) {
		return null;
	}
	// Предварительное конвертирование HEIC формата
	if (/.heic$/i.test(filePath)) {
		const buffer = fs.readFileSync(filePath);
		filePath = await convertHeic(buffer, fileName);
	}
	// Передаем файл конвертеру
	const convertedFilePath = await convertToJpeg(filePath);
	// console.log(convertedFilePath);

	return convertedFilePath ? convertedFilePath : null;
}

/* Функция обработки файла*/
async function convertToJpeg(inputPath: string, outputDir = "./downloads/converted") {
	if (!fs.existsSync(outputDir)) {
		fs.mkdirSync(outputDir, { recursive: true });
	}

	try {
		const fileName = path.basename(inputPath, path.extname(inputPath));
		const outputPath = path.join(outputDir, `${fileName}.jpg`);
		console.log("Convert", inputPath);

		let quality = 90;
		const maxSize = 5 * 1024 * 1024; //5 mb
		let data = await convertProcess(inputPath, quality);

		// Конвертируем с понижением качества на 10% каждый цикл пока не будет меньше максимально допустимого размера
		while (data.length > maxSize && quality > 10) {
			quality -= 10;
			data = await convertProcess(inputPath, quality);
		}
		fs.writeFileSync(outputPath, data);

		return outputPath;
	} catch (error) {
		console.error("Error convert image file:", error);
	}
}

async function convertProcess(inputPath: string, quality: number) {
	const data = await sharp(inputPath)
		.resize({ width: 1024, height: 1024, fit: "inside" })
		.jpeg({ quality: quality })
		.toBuffer();
	return data;
}

async function convertHeic(buffer: Buffer, fileName: string, outputPath = "./downloads") {
	try {
		const outputBuffer = await convert({ buffer: buffer, format: "JPEG", quality: 1 });
		const fullPath = path.join(outputPath, `${fileName}.jpg`);
		fs.writeFileSync(fullPath, outputBuffer);
		return fullPath;
	} catch (error) {
		console.error("Error convert HEIC file:", error);
		throw error;
	}
}
