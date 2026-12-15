const sanitizeHtml = require('sanitize-html');

// Saf modül: ağ ve DB yok. Bevy'nin belgelenmemiş (sayfanın kendi kullandığı) yanıt şekline bağımlı tek yer burası.
const BEVY_CHAPTER_ID = 3395;
const BEVY_CHAPTER_URL = 'https://gdg.community.dev/gdg-on-campus-pamukkale-university-denizli-turkey/';
// `fields` olmadan uç `url` ve `event_type_title` dönmez (yalnızca `static_url`); *_translated alanları her durumda eklenir.
const BEVY_EVENT_FIELDS = 'title,start_date,end_date,cropped_banner_url,cropped_picture_url,url,description,description_short,event_type_title,status';

const SHORT_MAX = 160;

const sanitizeBevyHtml = html => sanitizeHtml(String(html ?? ''), {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img'],
  allowedAttributes: { a: ['href', 'name', 'rel'], img: ['src', 'alt', 'title', 'width', 'height'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https'] },
  allowProtocolRelative: false,
  transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }) }
});

const isTurkish = lang => String(lang ?? '').toLowerCase().startsWith('tr');

// sanitize-html metni &, <, >, " olarak kaçışlar; düz metin için geri açılır (&amp; en sonda).
const plainText = html => sanitizeHtml(String(html).replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, ' '), { allowedTags: [], allowedAttributes: {} })
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

function excerpt(text) {
  if (text.length <= SHORT_MAX) return text;
  const head = text.slice(0, SHORT_MAX + 1);
  const space = head.lastIndexOf(' ');
  return `${(space > 0 ? head.slice(0, space) : head.slice(0, SHORT_MAX)).trimEnd()}…`;
}

// `status` Bevy yanıtında yok (hepsi "Published"); çağıran, sorguladığı status'u verir. Verilmezse tarihten türetilir.
function normalizeEvent(raw, status) {
  const startDate = new Date(raw?.start_date);
  if (!raw?.url || !raw.title || Number.isNaN(startDate.getTime())) {
    throw new Error('Bevy etkinliği geçersiz: url, title ve start_date zorunlu.');
  }
  const end = raw.end_date ? new Date(raw.end_date) : null;
  const endDate = end && !Number.isNaN(end.getTime()) ? end : null;

  const descriptionHtml = sanitizeBevyHtml(
    isTurkish(raw.description_source_language) ? raw.description : (raw.description_translated || raw.description)
  );
  const short = String((isTurkish(raw.description_short_source_language) ? raw.description_short : raw.description_short_translated) ?? '').trim();

  return {
    bevyUrl: raw.url,
    title: raw.title,
    startDate,
    endDate,
    bannerUrl: raw.cropped_banner_url || '',
    pictureUrl: raw.cropped_picture_url || '',
    descriptionHtml,
    descriptionShort: short || excerpt(plainText(descriptionHtml)),
    status: status || ((endDate ?? startDate) < new Date() ? 'Completed' : 'Live'),
    eventType: raw.event_type_title || ''
  };
}

// Sayfa HTML'inde `"chapterTeam":[...]` (Next.js __NEXT_DATA__) bulunur; köşeli parantez dengesiyle kesilip JSON.parse edilir.
function extractChapterTeam(html) {
  const text = String(html ?? '');
  for (const match of text.matchAll(/"chapterTeam"\s*:\s*\[/g)) {
    const start = match.index + match[0].length - 1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '[') depth += 1;
      else if (c === ']' && --depth === 0) {
        try {
          const team = JSON.parse(text.slice(start, i + 1));
          if (team.length > 0) return team;
        } catch { /* sıradaki eşleşmeyi dene */ }
        break;
      }
    }
  }
  throw new Error('chapterTeam bulunamadı');
}

const clean = value => String(value ?? '').trim();

// `user.title` kişinin iş unvanı; Bevy ekip rolü üyenin kendi `title` alanındadır.
function normalizeMember(raw) {
  const user = raw?.user ?? {};
  return {
    firstName: clean(user.first_name),
    lastName: clean(user.last_name),
    title: clean(raw?.title),
    avatarUrl: clean(user.avatar?.url || user.avatar?.thumbnail_url)
  };
}

function teamRank(title) {
  const t = clean(title).toLowerCase();
  if (t === 'organizer') return 0;
  if (t === 'co-organizer') return 1;
  return t.includes('lead') ? 2 : 3;
}

// Array.prototype.sort kararlıdır: aynı gruptaki üyeler Bevy'den geldiği sırada kalır.
const orderTeam = members => [...members]
  .sort((a, b) => teamRank(a.title) - teamRank(b.title))
  .map((member, order) => ({ ...member, order }));

module.exports = {
  BEVY_CHAPTER_ID,
  BEVY_CHAPTER_URL,
  BEVY_EVENT_FIELDS,
  normalizeEvent,
  sanitizeBevyHtml,
  extractChapterTeam,
  normalizeMember,
  teamRank,
  orderTeam
};
