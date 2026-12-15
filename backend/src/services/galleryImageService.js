const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const { uploadDir, removeFiles } = require('../middleware/uploadMiddleware');

const galleryDir = path.join(uploadDir, 'public', 'gallery');
const URL_PREFIX = '/uploads/public/gallery/';

const unlinkQuiet = file => fs.promises.unlink(file).catch(() => {});
// Çözme/kodlama hataları kullanıcının dosyasındandır (400); diske yazma hataları ayrı tutulur ve olduğu gibi yukarı çıkar (500).
const invalidImage = cause => { throw Object.assign(new Error('Fotoğraflardan biri işlenemedi. Geçerli bir resim dosyası yükleyin.'), { status: 400, cause }); };
const encode = (input, size) => sharp(input).rotate()
  .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true }).webp().toBuffer().catch(invalidImage);

/**
 * Her dosyadan 1600px ve 480px WebP üretir, orijinalleri siler. `start`: galeride önceden bulunan fotoğraf sayısı (alt metin numarası oradan devam eder).
 * Biri başarısız olursa bu çağrıda üretilen her şey silinir. Resim okunamazsa 400, disk hatasında özgün hata fırlatılır.
 */
const toGalleryImages = async (files, { altBase, start = 0 }) => {
  const created = [];
  const images = [];
  await fs.promises.mkdir(galleryDir, { recursive: true }); // yüklemede oluşur; başlangıçta açılırsa public/ içindeki klasör mevcut testleri bozar
  try {
    for (const [index, file] of files.entries()) {
      const id = randomUUID();
      const main = path.join(galleryDir, `${id}.webp`);
      const thumb = path.join(galleryDir, `${id}-thumb.webp`);
      created.push(main, thumb); // yarım yazılan dosya da temizlensin diye yazmadan önce kaydedilir
      await fs.promises.writeFile(main, await encode(file.path, 1600));
      await fs.promises.writeFile(thumb, await encode(file.path, 480));
      images.push({ url: `${URL_PREFIX}${id}.webp`, thumbUrl: `${URL_PREFIX}${id}-thumb.webp`, alt: `${altBase} fotoğrafı ${start + index + 1}` });
    }
  } catch (error) {
    await Promise.all(created.map(unlinkQuiet));
    await removeFiles(files);
    if (error.status !== 400) console.error('[Galeri] Fotoğraf kaydedilemedi:', error);
    throw error;
  }
  await removeFiles(files);
  return images;
};

/** @param {{ url?: string, thumbUrl?: string }} image */
const removeGalleryImage = async ({ url, thumbUrl }) => {
  const names = [url, thumbUrl].filter(value => typeof value === 'string' && value.startsWith(URL_PREFIX)).map(value => path.basename(value));
  await Promise.all(names.map(name => unlinkQuiet(path.join(galleryDir, name))));
};

module.exports = { toGalleryImages, removeGalleryImage };
