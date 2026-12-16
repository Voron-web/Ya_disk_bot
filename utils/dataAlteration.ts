import { YandexDiskFileItem } from "../types/yandexDiskTypes.js";
import { FullMediaItemObjectType, SeparatedDataType } from "../types/intermediateTypes.js";
import { getFile } from "../modules/ya_request.js";
import { convertInvalidVideo } from "../modules/video_converter.js";
import { convertInvalidImage } from "../modules/imageConverter.js";
import logger, { getTimeStamp } from "./utils.js";

const image_size_limit: number = 5192448; //Лимит размера файла изображения на отправку в sendMediaGroup (для URL 5мб, для файла - 10мб)
const video_size_limit: number = 20452352; //Лимит размера файла видео на отправку в sendMediaGroup (для URL 20мб, для файла - 50мб)

/**
 * Разделяем массив отфильтрованных данных на группы по типам файла.
 * Отдельно определяются групп для невалидных фото и видео для дальнейшей
 * обработки
 */
export function separateData(data: YandexDiskFileItem[]): SeparatedDataType {
	const groupElements: SeparatedDataType = { image: [], video: [], invalidVideos: [], invalidImages: [] };

	data.forEach((elem) => {
		if (elem.media_type == "image" /* && /\S+\.(jpeg|jpg)$/gi.test(elem.name)*/) {
			if (elem.size < image_size_limit && /\S+\.(jpeg|jpg)$/gi.test(elem.name)) {
				groupElements.image.push(elem);
			} else {
				groupElements.invalidImages.push(elem);
			}
		} else if (elem.media_type == "video" /*&& /\S+\.mp4$/gi.test(elem.name)*/) {
			if (elem.size < video_size_limit && /\S+\.mp4$/gi.test(elem.name)) {
				groupElements.video.push(elem);
			} else {
				groupElements.invalidVideos.push(elem);
			}
		}
	});

	return groupElements;
}

/*
 * Функция для обработки сепарированных массивов.
 * Отправляет невалидные файлы на соответствующую обработку.
 * Формирует блоки данных с типом и ссылкой/потоком файла после обработки.
 *
 * */
export async function createTgMediaItem(
	block: YandexDiskFileItem,
	type: string,
): Promise<FullMediaItemObjectType | undefined> {
	// Получаем ссылку на скачивание файла
	let fileLink: string = "";
	try {
		fileLink = await getFile(encodeURIComponent(block.path.split(":")[1]));
	} catch (error) {
		if (error instanceof Error) {
			logger.error({
				message: `Не удалось получить ссылку на файл ${block.name} Ошибка:${error.message}`,
				stack: error.stack,
			});
		} else {
			logger.error({ message: String(error) });
		}
		return undefined;
	}

	if (type === "image" || type === "video") {
		return { requestBlock: block, tgBlock: { type: type === "image" ? "photo" : "video", media: fileLink } };
	} else {
		let convertedFilePath: string | null = "";
		let mediaType: "photo" | "video" | null = null;
		switch (type) {
			case "invalidVideos": {
				try {
					console.log(getTimeStamp(), `▶️ Начало обработки видео: ${block.name}`);
					convertedFilePath = await convertInvalidVideo(fileLink);
					console.log(getTimeStamp(), `✅ Обработка видео завершена: ${block.name}`);
				} catch (error) {
					if (error instanceof Error) {
						logger.error({ message: error.message, stack: error.stack });
					} else {
						logger.error({ message: String(error) });
					}
					return undefined;
				}

				mediaType = "video";
				break;
			}
			case "invalidImages": {
				try {
					console.log(getTimeStamp(), `▶️ Начало обработки изображения: ${block.name}`);
					convertedFilePath = await convertInvalidImage(fileLink);
					console.log(getTimeStamp(), `✅ Обработка изображения завершена: ${block.name}`);
				} catch (error) {
					if (error instanceof Error) {
						logger.error({ message: error.message, stack: error.stack });
					} else {
						logger.error({ message: String(error) });
					}
					return undefined;
				}
				mediaType = "photo";
			}
		}
		if (convertedFilePath && mediaType) {
			// путь строкой, а не ReadStream: telegraf создаёт свежий поток на каждую попытку отправки
			return { requestBlock: block, tgBlock: { media: { source: convertedFilePath }, type: mediaType } };
		} else {
			return undefined;
		}
	}
}
