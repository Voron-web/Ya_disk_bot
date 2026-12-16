/**
 * Модуль для конвертации и сжатия видеофайлов.
 *
 * Включает функционал для:
 * - Скачивания исходного видеофайла.
 * - Перекодирования видео в формат MP4 с использованием ffmpeg.
 * - Динамического расчета битрейта и рекурсивного сжатия для достижения размера файла не более 45 МБ.
 * - Получения продолжительности видео с помощью ffprobe.
 */
import fs from "fs";
import path from "path";
import { downloadFile } from "../utils/utils.js";
import { spawn } from "child_process";
import { VideoConvertOptions } from "../types/intermediateTypes.js";

/* Функция для обработки невалидных видеофайлов.
 * Скачивает и передает конвертеру невалидный файл.
 * Возвращает путь до обработанного файла
 * */
export async function convertInvalidVideo(link: string) {
	const filePath = await downloadFile(link);
	if (!filePath) {
		return null;
	}
	const convertedFilePath = await convertToMp4(filePath);
	return convertedFilePath ? convertedFilePath : null;
}

async function convertToMp4(inputPath: string, outputDir = "./downloads/converted") {
	if (!fs.existsSync(inputPath)) throw new Error("Файл не найден");

	if (!fs.existsSync(outputDir)) {
		fs.mkdirSync(outputDir, { recursive: true });
	}

	const baseName = path.basename(inputPath, path.extname(inputPath));
	const outputPath = path.join(outputDir, `${baseName}.mp4`);

	const bitrate = Number(await calculateBitrate(inputPath));

	const convertOptions = {
		"-y": "", // перезаписывать выходной файл: при повторной конвертации путь тот же
		"-i": inputPath,
		"-vf": "scale='if(gt(a,1),640,-1)':'if(lt(a,1),640,-1)'",
		"-c:a": "copy",
		"-c:v": "libx264",
		"-b:v": "0",
		"-maxrate": bitrate,
		"-bufsize": bitrate * 2,
		"-preset": "veryfast",
		"-loglevel": "error",
		"-threads": 1,
		output: outputPath,
	};

	return await convertProcess(convertOptions, bitrate, 0);
}

async function convertProcess(
	options: VideoConvertOptions,
	baseBitrate: number,
	count: number,
): Promise<string | null> {
	console.log(baseBitrate);

	const minBitrate = 200000;
	const newCount = count + 1;

	const ffmpegOptions = { ...options };
	ffmpegOptions["-maxrate"] = baseBitrate - baseBitrate * 0.1 * count;
	ffmpegOptions["-bufsize"] = ffmpegOptions["-maxrate"] * 2;

	if (count > 10 || ffmpegOptions["-maxrate"] < minBitrate) {
		console.log("Can not convert this file. File is to large");
		return null;
	}

	const optionsArray: string[] = [];
	for (const [key, value] of Object.entries(ffmpegOptions)) {
		if (key === "output") {
			optionsArray.push(String(value));
		} else if (value === "") {
			// флаг без значения (например, -y)
			optionsArray.push(key);
		} else {
			optionsArray.push(key, String(value));
		}
	}

	return new Promise((resolve, reject) => {
		const ffmpeg = spawn("ffmpeg", optionsArray);

		ffmpeg.stderr.on("data", (data) => console.error("ffmpeg:", data.toString()));

		ffmpeg.on("close", (code) => {
			if (code === 0) {
				const fileSize = fs.statSync(options.output).size / 1024 / 1024;
				if (fileSize > 45) {
					console.log("The file size is to large. Repeat convert");
					resolve(convertProcess(options, baseBitrate, newCount));
				} else {
					resolve(options.output);
				}
			} else {
				reject(new Error(`ffmpeg exited with code ${code}`));
			}
		});
		ffmpeg.on("error", (error) => reject(error));
	});
}

/* Функция для определения битрейта видео */
async function calculateBitrate(video: string) {
	const duration = await getDurationVideo(video);
	const maxSize = 45;

	return (maxSize * 1024 * 1024 * 8) / duration;
}

/* Функция для определения продолжительности видео */
async function getDurationVideo(videoPath: string) {
	return new Promise<number>((resolve, reject) => {
		const probe = spawn("ffprobe", [
			"-v",
			"error",
			"-show_entries",
			"format=duration",
			"-of",
			"default=noprint_wrappers=1:nokey=1",
			videoPath,
		]);

		let output = "";

		probe.stdout.on("data", (data) => {
			output += data;
		});
		probe.stderr.on("data", (data) => console.error("ffprobe error:", data.toString()));
		probe.on("close", (code) => {
			if (code === 0) {
				const duration = parseFloat(output); // Вернет NaN если output пустой
				if (Number.isNaN(duration)) {
					reject(new Error(`ffprobe returned invalid duration: ${output}`));
				} else {
					resolve(Number(output));
				}
			} else {
				reject(new Error(`ffprobe exited with code ${code}`));
			}
		});
		probe.on("error", (error) => reject(error));
	});
}
