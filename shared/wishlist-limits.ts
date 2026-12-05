export const JPEG_PREFIX = 'data:image/jpeg;base64,';
export const MAX_PHOTO_CHARS = JPEG_PREFIX.length + 4 * Math.ceil(80 * 1024 / 3);
