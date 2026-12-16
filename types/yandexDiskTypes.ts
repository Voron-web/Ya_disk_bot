export type YandexDiskResponseType = { items: YandexDiskFileItem[] };

export type YandexDiskFileItem = {
	name: string;
	path: string;
	media_type: string;
	created: string;
	size: number;
	md5: string;
};

export type YandexDiskPublicFoldersResponseItemType = { name: string; public_url: string };

export type YandexDiskPublicFoldersResponseType = { items: YandexDiskPublicFoldersResponseItemType[] };
