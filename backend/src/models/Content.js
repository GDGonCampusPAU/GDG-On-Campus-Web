const mongoose = require('mongoose');

// shortcut: regex ile düz metin (tam markdown ayrıştırıcı değil), özet için yeterli; upgrade: marked + etiket temizliği.
const summarize = (body) => [...String(body ?? '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]*>/g, ' ')
  .replace(/^\s*(?:[#>]+|[-*+]|\d+\.)\s+/gm, '')
  .replace(/[*`~]+/g, '')
  .replace(/\s+/g, ' ')
  .trim()].slice(0, 160).join('');

const contentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Başlık alanı zorunludur.'],
      trim: true,
      maxlength: [200, 'Başlık en fazla 200 karakter olabilir.']
    },
    // sparse: göç çalışana kadar slug'sız eski belgeler unique indeksi bozmasın.
    slug: { type: String, unique: true, sparse: true },
    summary: {
      type: String,
      trim: true,
      maxlength: [300, 'Özet en fazla 300 karakter olabilir.']
    },
    body: {
      type: String,
      required: [true, 'İçerik metni zorunludur.'],
      trim: true
    },
    coverImageUrl: {
      type: String,
      trim: true,
      default: null
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true
    },
    type: {
      type: String,
      required: [true, 'İçerik türü zorunludur (POST veya ANNOUNCEMENT).'],
      enum: {
        values: ['ANNOUNCEMENT', 'POST'],
        message: 'İçerik türü yalnızca POST veya ANNOUNCEMENT olabilir.'
      },
      index: true
    },
    status: {
      type: String,
      enum: {
        values: ['DRAFT', 'PUBLISHED'],
        message: 'İçerik durumu yalnızca DRAFT veya PUBLISHED olabilir.'
      },
      default: 'DRAFT'
    },
    publishedAt: {
      type: Date,
      default: null
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true
    }
  },
  {
    timestamps: false,
    versionKey: false
  }
);

contentSchema.pre('validate', function () {
  if (!this.summary) this.summary = summarize(this.body);
});

contentSchema.index({ status: 1, type: 1, publishedAt: -1 });
contentSchema.index({ isFeatured: 1, createdAt: -1 });

const Content = Object.assign(mongoose.model('Content', contentSchema), { summarize });
module.exports = Content;
