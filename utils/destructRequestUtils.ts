import { YandexDiskFileItem, YandexDiskResponseType } from "../types/yandexDiskTypes.js";

//Возвращает массив хешей из объекта запроса
export function getMd5ArrayFromResponse(responseObject: YandexDiskResponseType): string[] {
	return responseObject.items.map((i: YandexDiskFileItem) => i.md5);
}
