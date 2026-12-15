// Moves old-shaped Content documents (description / EVENT / eventDate / bevyLink) to the blog shape.
// Runs on every server start (server.js); also by hand: npm run migrate:content --workspace backend
// Safe to re-run: only documents that still have `description` or no `status` are touched.
// Each original is copied to `contents_premigration` first, so a bad run can be undone from the database itself.
// Only `description` is removed (copied to `body`); eventDate/bevyLink stay as unknown fields so the step is reversible.
require('dotenv').config();
const mongoose = require('mongoose');
const Content = require('../models/Content');
const { uniqueSlug } = require('./slug');

const OLD_SHAPE = { $or: [{ description: { $exists: true } }, { status: { $exists: false } }] };
// Uploaded covers were stored with the request origin; keep only the path.
const ABSOLUTE_UPLOAD = /^https?:\/\/[^/]+(?=\/uploads\/)/;
const BACKUP = 'contents_premigration';

/** @returns {Promise<{ converted: number }>} */
const migrateContent = async () => {
  let converted = 0;
  const backup = Content.db.collection(BACKUP);
  // Raw collection: the old documents no longer fit the schema.
  for await (const doc of Content.collection.find(OLD_SHAPE).sort({ _id: 1 })) {
    const type = doc.type === 'EVENT' ? 'POST' : doc.type;
    const status = doc.status ?? (type === 'ANNOUNCEMENT' ? 'PUBLISHED' : 'DRAFT');
    const body = doc.body ?? doc.description ?? '';
    const $set = {
      type,
      status,
      body,
      summary: doc.summary || Content.summarize(body),
      slug: doc.slug || await uniqueSlug(Content, doc.title, { excludeId: doc._id, fallback: 'yazi' })
    };
    if (status === 'PUBLISHED' && !doc.publishedAt) $set.publishedAt = doc.createdAt;
    if (typeof doc.coverImageUrl === 'string') $set.coverImageUrl = doc.coverImageUrl.replace(ABSOLUTE_UPLOAD, '');
    // $setOnInsert keeps the first original if a crashed run is repeated.
    const { _id, ...original } = doc;
    await backup.updateOne({ _id }, { $setOnInsert: original }, { upsert: true });
    await Content.collection.updateOne({ _id }, { $set, $unset: { description: '' } });
    converted += 1;
  }
  return { converted };
};

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/gdg_pau');
  try {
    const { converted } = await migrateContent();
    console.log(`[migrate] ${converted} içerik yeni şekle çevrildi.`);
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  run().catch((error) => { console.error('[migrate] Hata:', error.message); process.exitCode = 1; });
}

module.exports = { migrateContent };
