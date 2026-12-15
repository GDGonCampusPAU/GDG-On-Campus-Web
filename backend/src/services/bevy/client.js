const { BEVY_CHAPTER_ID, BEVY_CHAPTER_URL, BEVY_EVENT_FIELDS } = require('./parse');

// Yalnızca ağ: ham Bevy yanıtını döner, yorumlamaz (parse.js yorumlar).
const HEADERS = { 'User-Agent': 'GDGoC-PAU-site-sync/1.0 (+https://gdgocpamukkale.com)', 'Accept-Language': 'tr-TR' };
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 50;
const BEVY_ORIGIN = 'https://gdg.community.dev';

async function get(fetchImpl, url) {
  const response = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status !== 200) throw new Error(`Bevy isteği başarısız: HTTP ${response.status}`);
  return response;
}

/**
 * @param {'Live' | 'Completed'} status
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<any[]>}
 */
async function fetchEvents(status, { fetchImpl = fetch } = {}) {
  const first = new URL(`https://gdg.community.dev/api/event_slim/for_chapter/${BEVY_CHAPTER_ID}/`);
  first.search = new URLSearchParams({
    status,
    order: status === 'Live' ? 'start_date' : '-start_date',
    page_size: '50',
    fields: BEVY_EVENT_FIELDS
  }).toString();

  const results = [];
  let next = first.href;
  for (let page = 1; next; page += 1) {
    if (page > MAX_PAGES) throw new Error(`Bevy etkinlik sayfaları ${MAX_PAGES} sayfa sınırını aştı.`);
    const body = await (await get(fetchImpl, next)).json();
    if (!Array.isArray(body?.results)) throw new Error('Bevy yanıtında results dizisi yok.');
    results.push(...body.results);
    const following = body.links?.next ? new URL(body.links.next, next) : null;
    // Sahte bir yanıt sunucuyu başka bir adrese (iç ağ dahil) yönlendiremesin.
    if (following && following.origin !== BEVY_ORIGIN) throw new Error('Bevy sonraki sayfa adresi beklenmeyen bir sunucuya işaret ediyor.');
    next = following?.href ?? null;
  }
  return results;
}

/** @param {{ fetchImpl?: typeof fetch }} [options] */
async function fetchChapterHtml({ fetchImpl = fetch } = {}) {
  return (await get(fetchImpl, BEVY_CHAPTER_URL)).text();
}

module.exports = { fetchEvents, fetchChapterHtml };
