import { JPEG_PREFIX, MAX_PHOTO_CHARS } from '../shared/wishlist-limits.ts';

export async function prepareWishlistPhoto(file: File) {
  if (file.size > 12 * 1024 * 1024) throw new Error('Выберите фото размером до 12 МБ.');

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('Не удалось открыть фото. Попробуйте JPG, PNG или WebP.'); });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Не удалось уменьшить фото. Выберите другое изображение.');
    for (const maxSide of [800, 600, 440, 300]) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.82);
      if (photo.startsWith(JPEG_PREFIX) && photo.length <= MAX_PHOTO_CHARS) return photo;
    }
    throw new Error('Не удалось уменьшить фото. Выберите другое изображение.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
