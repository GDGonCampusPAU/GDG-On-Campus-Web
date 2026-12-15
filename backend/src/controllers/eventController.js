const BevyEvent = require('../models/BevyEvent');
const BevyTeamMember = require('../models/BevyTeamMember');
const bevySync = require('../services/bevySyncService');
const { removeFiles } = require('../middleware/uploadMiddleware');
const { toGalleryImages, removeGalleryImage } = require('../services/galleryImageService');

const VISIBLE = { hidden: { $ne: true }, removedFromBevy: { $ne: true } };
const WHEN = { upcoming: { status: 'Live', sort: 1 }, past: { status: 'Completed', sort: -1 } };

const httpError = (status, message) => Object.assign(new Error(message), { status });

const toCard = event => ({
  _id: event._id,
  slug: event.slug,
  title: event.title,
  startDate: event.startDate,
  endDate: event.endDate,
  descriptionShort: event.descriptionShortOverride || event.descriptionShort,
  bannerUrl: event.bannerUrl,
  pictureUrl: event.pictureUrl,
  bevyUrl: event.bevyUrl,
  isFeatured: event.isFeatured
});

/** @desc GET /api/v1/events?when=upcoming|past&page&limit — public */
const listEvents = async (req, res, next) => {
  try {
    if (!Object.hasOwn(WHEN, String(req.query.when))) throw httpError(400, 'when parametresi upcoming veya past olmalıdır.');
    const when = WHEN[String(req.query.when)];
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(24, Math.max(1, parseInt(req.query.limit, 10) || 6));
    const filter = { ...VISIBLE, status: when.status };

    const [items, totalItems] = await Promise.all([
      BevyEvent.find(filter).sort({ startDate: when.sort, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      BevyEvent.countDocuments(filter)
    ]);
    const totalPages = Math.ceil(totalItems / limit) || 1;
    res.json({
      success: true,
      data: items.map(toCard),
      pagination: { totalItems, totalPages, currentPage: page, limit, hasNextPage: page < totalPages, hasPrevPage: page > 1 }
    });
  } catch (error) { next(error); }
};

/** @desc GET /api/v1/events/:slug — public */
const getEvent = async (req, res, next) => {
  try {
    const event = await BevyEvent.findOne({ ...VISIBLE, slug: String(req.params.slug) }).lean();
    if (!event) throw httpError(404, 'Etkinlik bulunamadı.');
    const { descriptionHtml, recapBody, gallery, links, status } = event;
    res.json({ success: true, data: { ...toCard(event), descriptionHtml, recapBody, gallery, links, status } });
  } catch (error) { next(error); }
};

/** @desc GET /api/v1/events/admin — ORGANIZER/ADMIN; hidden and removed included */
const listAllEvents = async (req, res, next) => {
  try {
    res.json({ success: true, data: await BevyEvent.find().sort({ startDate: -1, _id: 1 }).lean() });
  } catch (error) { next(error); }
};

/** @desc GET /api/v1/team — public */
const getTeam = async (req, res, next) => {
  try {
    const data = await BevyTeamMember.find().sort({ order: 1, _id: 1 }).select('firstName lastName title avatarUrl -_id').lean();
    res.json({ success: true, data });
  } catch (error) { next(error); }
};

const INVALID = Symbol('invalid');
const text = max => value => (typeof value === 'string' && value.length <= max ? value : INVALID);
const trimmed = max => value => { const clean = text(max)(value); return clean === INVALID ? clean : clean.trim(); }; // boşluk-yalnız metin kartı boş bırakmasın
const flag = value => (typeof value === 'boolean' ? value : INVALID);
const isWebUrl = value => {
  if (!value || value.length > 2000) return false;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
};
const links = value => {
  if (!Array.isArray(value) || value.length > 10) return INVALID;
  const clean = [];
  for (const item of value) {
    const label = typeof item?.label === 'string' ? item.label.trim() : '';
    const url = typeof item?.url === 'string' ? item.url.trim() : '';
    if (!label || label.length > 80 || !isWebUrl(url)) return INVALID;
    clean.push({ label, url });
  }
  return clean;
};
// Yalnızca yerel alanlar düzenlenebilir; Bevy'den gelenler senkronda ezilir.
const PATCH_RULES = { recapBody: text(20000), links, isFeatured: flag, hidden: flag, descriptionShortOverride: trimmed(300) };

/** @desc PATCH /api/v1/events/:id — ORGANIZER/ADMIN */
const updateEvent = async (req, res, next) => {
  try {
    const entries = Object.entries(req.body);
    if (entries.length === 0) throw httpError(400, 'Güncellenecek alan belirtilmedi.');
    const update = {};
    for (const [key, value] of entries) {
      if (!Object.hasOwn(PATCH_RULES, key)) throw httpError(400, `Bu alan düzenlenemez: ${key}`);
      const clean = PATCH_RULES[key](value);
      if (clean === INVALID) throw httpError(400, `Geçersiz değer: ${key}`);
      update[key] = clean;
    }
    const event = await BevyEvent.findByIdAndUpdate(req.params.id, { $set: update }, { new: true, runValidators: true }).lean();
    if (!event) throw httpError(404, 'Etkinlik bulunamadı.');
    res.json({ success: true, data: event });
  } catch (error) { next(error); }
};

/** @desc POST /api/v1/events/:id/gallery — ORGANIZER/ADMIN; multipart alanı: photos */
const addGalleryImages = async (req, res, next) => {
  const files = req.files || [];
  let images = [];
  try {
    if (files.length === 0) throw httpError(400, 'En az bir fotoğraf yüklenmelidir.');
    const event = await BevyEvent.findById(req.params.id).select('title gallery').lean();
    if (!event) throw httpError(404, 'Etkinlik bulunamadı.');
    images = await toGalleryImages(files, { altBase: event.title || 'Etkinlik', start: event.gallery?.length ?? 0 });
    const updated = await BevyEvent.findByIdAndUpdate(event._id, { $push: { gallery: { $each: images } } }, { returnDocument: 'after' }).select('gallery').lean();
    if (!updated) throw httpError(404, 'Etkinlik bulunamadı.');
    res.json({ success: true, data: updated.gallery });
  } catch (error) {
    await Promise.all([removeFiles(files), ...images.map(removeGalleryImage)]);
    next(error);
  }
};

/** @desc DELETE /api/v1/events/:id/gallery/:imageId — ORGANIZER/ADMIN */
const deleteGalleryImage = async (req, res, next) => {
  try {
    const { id, imageId } = req.params;
    const before = await BevyEvent.findOneAndUpdate({ _id: id, 'gallery._id': imageId }, { $pull: { gallery: { _id: imageId } } }, { returnDocument: 'before' }).select('gallery').lean();
    const image = before?.gallery.find(item => item._id.equals(imageId));
    if (!image) throw httpError(404, 'Fotoğraf bulunamadı.');
    await removeGalleryImage(image);
    res.json({ success: true, data: before.gallery.filter(item => item !== image) });
  } catch (error) { next(error); }
};

/** @desc POST /api/v1/bevy/sync — ORGANIZER/ADMIN */
const syncNow = async (req, res, next) => {
  try {
    res.json({ success: true, data: await bevySync.runSync() });
  } catch (error) {
    next(error instanceof bevySync.SyncInProgressError ? error : httpError(502, `Bevy senkronizasyonu başarısız: ${error.message}`));
  }
};

/** @desc GET /api/v1/bevy/status — ORGANIZER/ADMIN */
const syncStatus = async (req, res, next) => {
  try {
    res.json({ success: true, data: await bevySync.getSyncStatus() });
  } catch (error) { next(error); }
};

module.exports = { listEvents, getEvent, listAllEvents, getTeam, updateEvent, addGalleryImages, deleteGalleryImage, syncNow, syncStatus };
