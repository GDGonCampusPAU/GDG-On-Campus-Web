const mongoose = require('mongoose');

const bevyEventSchema = new mongoose.Schema(
  {
    // Bevy'den senkronlanan alanlar
    bevyUrl: { type: String, required: [true, 'Bevy bağlantısı zorunludur.'], unique: true, trim: true },
    slug: { type: String, required: [true, 'Slug zorunludur.'], unique: true, trim: true },
    title: { type: String, trim: true },
    startDate: Date,
    endDate: Date,
    bannerUrl: { type: String, trim: true },
    pictureUrl: { type: String, trim: true },
    descriptionHtml: String,
    descriptionShort: String,
    status: {
      type: String,
      enum: { values: ['Live', 'Completed'], message: 'Etkinlik durumu yalnızca Live veya Completed olabilir.' }
    },
    eventType: { type: String, trim: true },
    removedFromBevy: { type: Boolean, default: false },
    lastSyncedAt: Date,

    // Yerel alanlar: senkron bunlara dokunmaz
    recapBody: { type: String, default: '' },
    gallery: [{ url: String, thumbUrl: String, alt: String }],
    links: [{ label: String, url: String, _id: false }],
    isFeatured: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
    descriptionShortOverride: { type: String, default: '' }
  },
  { timestamps: false, versionKey: false }
);

bevyEventSchema.index({ status: 1, startDate: 1 });

const BevyEvent = Object.assign(mongoose.model('BevyEvent', bevyEventSchema), {
  LOCAL_FIELDS: ['recapBody', 'gallery', 'links', 'isFeatured', 'hidden', 'descriptionShortOverride']
});

module.exports = BevyEvent;
