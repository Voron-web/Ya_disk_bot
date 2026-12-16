import { YandexDiskFileItem } from "./yandexDiskTypes.js";

export type SeparatedDataType = {
	image: YandexDiskFileItem[];
	video: YandexDiskFileItem[];
	invalidImages: YandexDiskFileItem[];
	invalidVideos: YandexDiskFileItem[];
};

// export type MediaArrayType = MediaObjectItem[];

// export type MediaObjectItem = { type: "image" | "video"; media: string };
// source — путь к файлу строкой: telegraf открывает новый поток на каждую попытку отправки
export type TgMediaItem = { type: "photo" | "video"; media: string | { source: string } };

export type FullMediaItemObjectType = { tgBlock: TgMediaItem; requestBlock: YandexDiskFileItem };

export type VideoConvertOptions = {
	"-y": string;
	"-i": string;
	"-vf": string;
	"-c:a": string;
	"-c:v": string;
	"-b:v": string;
	"-maxrate": number;
	"-bufsize": number;
	"-preset": string;
	"-loglevel": string;
	"-threads": number;
	output: string;
};
