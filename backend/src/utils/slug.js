const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', Ö: 'o', Ş: 's', Ü: 'u' };

// Haritalama toLowerCase'den önce yapılır: 'İ'.toLowerCase() birleşik nokta üretir.
const slugify = (text) =>
  String(text ?? '')
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => TR_MAP[ch])
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');

// shortcut: kontrol-sonra-yaz yarışı var, çakışmayı unique indeks yakalar; upgrade: E11000'de yeniden dene.
/**
 * @param {import('mongoose').Model<any>} Model
 * @param {string} base
 * @param {{ excludeId?: any, fallback?: string }} [options]
 * @returns {Promise<string>}
 */
const uniqueSlug = async (Model, base, { excludeId, fallback = 'icerik' } = {}) => {
  const root = slugify(base) || fallback;
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const query = { slug: candidate };
    if (excludeId) query._id = { $ne: excludeId };
    if (!(await Model.exists(query))) return candidate;
  }
};

module.exports = { slugify, uniqueSlug };
