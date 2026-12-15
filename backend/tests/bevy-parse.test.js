const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  BEVY_CHAPTER_ID,
  BEVY_CHAPTER_URL,
  BEVY_EVENT_FIELDS,
  normalizeEvent,
  sanitizeBevyHtml,
  extractChapterTeam,
  normalizeMember,
  teamRank,
  orderTeam
} = require('../src/services/bevy/parse');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/bevy', name), 'utf8');
const live = JSON.parse(fixture('events-live.json'));
const completed = JSON.parse(fixture('events-completed.json'));
const chapterHtml = fixture('chapter.html');

const baseRaw = {
  title: 'Workshop',
  title_translated: 'Çalıştay',
  url: 'https://gdg.community.dev/events/details/x/',
  start_date: '2026-12-12T11:00:18Z',
  end_date: '2026-12-12T15:00:18Z',
  cropped_banner_url: 'https://res.cloudinary.com/b.png',
  cropped_picture_url: 'https://res.cloudinary.com/p.png',
  event_type_title: 'Ücretsiz kayıt',
  description: '<p>Merhaba dünya</p>',
  description_source_language: 'tr-tr',
  description_translated: null,
  description_short: 'Original short',
  description_short_source_language: 'en',
  description_short_translated: 'Çevrilmiş kısa'
};

test('sabitler: chapter id ve url', () => {
  assert.equal(BEVY_CHAPTER_ID, 3395);
  assert.match(BEVY_CHAPTER_URL, /^https:\/\/gdg\.community\.dev\/gdg-on-campus-pamukkale/);
  assert.match(BEVY_EVENT_FIELDS, /(^|,)url(,|$)/);
});

test('fixture etkinlikleri normalize edilir, zorunlu alanlar dolu', () => {
  assert.equal(completed.count, completed.results.length);
  assert.ok(completed.results.length > 0);
  for (const raw of [...live.results, ...completed.results]) {
    const e = normalizeEvent(raw, 'Completed');
    assert.match(e.bevyUrl, /^https:\/\/gdg\.community\.dev\//);
    assert.ok(e.title);
    assert.ok(e.startDate instanceof Date && !Number.isNaN(e.startDate.getTime()));
    assert.ok(e.endDate instanceof Date && !Number.isNaN(e.endDate.getTime()));
    assert.match(e.bannerUrl, /^https:\/\//);
    assert.match(e.pictureUrl, /^https:\/\//);
    assert.ok(e.descriptionHtml);
    assert.ok(e.descriptionShort);
    assert.equal(e.status, 'Completed');
    assert.ok(e.eventType);
  }
});

test('Live fixture şu an boş olabilir: yapay Live etkinlik normalize edilir', () => {
  assert.equal(live.count, live.results.length);
  const e = normalizeEvent({ ...completed.results[0], start_date: '2099-01-01T10:00:00Z', end_date: null }, 'Live');
  assert.equal(e.status, 'Live');
  assert.equal(e.endDate, null);
});

test('status verilmezse tarihten türetilir', () => {
  assert.equal(normalizeEvent({ ...baseRaw, start_date: '2099-01-01T10:00:00Z', end_date: null }).status, 'Live');
  assert.equal(normalizeEvent(baseRaw).status, 'Completed');
});

test('title her zaman raw.title, title_translated değil', () => {
  for (const raw of completed.results) assert.equal(normalizeEvent(raw, 'Completed').title, raw.title);
  assert.equal(normalizeEvent(baseRaw, 'Live').title, 'Workshop');
});

test('descriptionShort: İngilizce kaynakta çeviri, Türkçe kaynakta orijinal', () => {
  assert.equal(normalizeEvent(baseRaw, 'Live').descriptionShort, 'Çevrilmiş kısa');
  const tr = { ...baseRaw, description_short_source_language: 'tr-tr', description_short: 'Türkçe orijinal' };
  assert.equal(normalizeEvent(tr, 'Live').descriptionShort, 'Türkçe orijinal');
});

test('descriptionShort: ikisi de boşsa açıklamanın düz metninden en çok 161 karakter', () => {
  const long = `<p>${'kelime '.repeat(80)}</p><p>ikinci &amp; paragraf</p>`;
  const e = normalizeEvent({ ...baseRaw, description: long, description_short: '', description_short_translated: null }, 'Live');
  assert.ok(e.descriptionShort.length <= 161);
  assert.ok(e.descriptionShort.endsWith('…'));
  assert.ok(!e.descriptionShort.includes('<'));
  assert.ok(!/kelim…$/.test(e.descriptionShort), 'kelime ortasında kesilmez');

  const short = normalizeEvent({ ...baseRaw, description: '<p>Tek &amp; kısa</p><p>iki</p>', description_short: '', description_short_translated: '' }, 'Live');
  assert.equal(short.descriptionShort, 'Tek & kısa iki');
});

test('descriptionHtml: Türkçeyse orijinal, değilse dolu çeviri, aksi halde orijinal', () => {
  const en = { ...baseRaw, description_source_language: 'en', description: '<p>English</p>', description_translated: '<p>Türkçe</p>' };
  assert.equal(normalizeEvent(en, 'Live').descriptionHtml, '<p>Türkçe</p>');
  assert.equal(normalizeEvent({ ...en, description_translated: null }, 'Live').descriptionHtml, '<p>English</p>');
  assert.equal(normalizeEvent({ ...en, description_source_language: 'tr-tr' }, 'Live').descriptionHtml, '<p>English</p>');
});

test('descriptionHtml sanitize edilir', () => {
  const e = normalizeEvent({ ...baseRaw, description: '<p onclick="x()">a<script>b</script></p>' }, 'Live');
  assert.equal(e.descriptionHtml, '<p>a</p>');
});

test('bozuk Bevy etkinliği hata fırlatır', () => {
  assert.throws(() => normalizeEvent({ ...baseRaw, url: '' }, 'Live'), /Bevy etkinliği/);
  assert.throws(() => normalizeEvent({ ...baseRaw, title: undefined }, 'Live'), /Bevy etkinliği/);
  assert.throws(() => normalizeEvent({ ...baseRaw, start_date: 'x' }, 'Live'), /Bevy etkinliği/);
});

test('sanitizeBevyHtml script, on*, http img ve target temizler', () => {
  const out = sanitizeBevyHtml('<p onclick="x()">a<script>b</script><img src="http://x"></p>');
  assert.ok(!out.includes('onclick'));
  assert.ok(!out.includes('<script'));
  assert.ok(!out.includes('http://'));

  const safe = sanitizeBevyHtml('<img src="https://x/y.png" onerror="z()"><style>p{}</style>');
  assert.match(safe, /<img src="https:\/\/x\/y\.png"/);
  assert.ok(!safe.includes('onerror') && !safe.includes('<style'));

  const link = sanitizeBevyHtml('<a href="https://x.com" target="_blank">t</a><a href="javascript:alert(1)">j</a><a href="mailto:a@b.co">m</a>');
  assert.match(link, /<a href="https:\/\/x\.com" rel="noopener noreferrer">t<\/a>/);
  assert.ok(!link.includes('target') && !link.includes('javascript:'));
  assert.match(link, /href="mailto:a@b\.co"/);
});

test('extractChapterTeam fixture üyelerini döner, bulunamazsa fırlatır', () => {
  const team = extractChapterTeam(chapterHtml);
  assert.ok(team.length > 0);
  assert.ok(team.every(m => m.user && m.title));
  assert.throws(() => extractChapterTeam('<html></html>'), /chapterTeam bulunamadı/);
  assert.throws(() => extractChapterTeam('{"chapterTeam":[{"user":'), /chapterTeam bulunamadı/);
  assert.throws(() => extractChapterTeam('{"chapterTeam":[]}'), /chapterTeam bulunamadı/);
});

test('normalizeMember isim, rol ve avatar alanlarını çıkarır', () => {
  const team = extractChapterTeam(chapterHtml).map(normalizeMember);
  for (const m of team) {
    assert.ok(m.firstName && m.lastName && m.title);
    assert.match(m.avatarUrl, /^https:\/\//);
  }
  assert.ok(team.some(m => m.title === 'Project&Event Team Member'), '\\u0026 çözülür');
  assert.equal(normalizeMember({ title: 'Organizer', user: { first_name: 'A', last_name: 'B', avatar: { url: 'u', thumbnail_url: 't' } } }).avatarUrl, 'u');
  assert.equal(normalizeMember({ title: 'Organizer', user: { first_name: 'A', last_name: 'B', avatar: { thumbnail_url: 't' } } }).avatarUrl, 't');
});

test('teamRank tam eşleşme ve büyük/küçük harf duyarsız lead', () => {
  assert.equal(teamRank('Organizer'), 0);
  assert.equal(teamRank('Co-Organizer'), 1);
  assert.equal(teamRank('Software Team Lead'), 2);
  assert.equal(teamRank('project&event team LEAD'), 2);
  assert.equal(teamRank('Software Team Member'), 3);
  assert.equal(teamRank(''), 3);
  assert.equal(teamRank('ORGANIZER'), 0);
  assert.equal(teamRank(' organizer '), 0);
  assert.equal(teamRank('co-organizer'), 1);
  assert.equal(teamRank('Co-ORGANIZER'), 1);
  assert.equal(teamRank('Organizer Assistant'), 3); // tam eşleşme: yalnız harf boyu duyarsız
});

test('orderTeam rank sırasına dizer, order 0..n-1', () => {
  const titles = ['Member', 'Software Team Lead', 'Co-Organizer', 'Organizer', 'project&event team LEAD'];
  const ordered = orderTeam(titles.map(title => ({ title })));
  assert.deepEqual(ordered.map(m => m.title), ['Organizer', 'Co-Organizer', 'Software Team Lead', 'project&event team LEAD', 'Member']);
  assert.deepEqual(ordered.map(m => m.order), [0, 1, 2, 3, 4]);
});

test('orderTeam grup içinde Bevy sırasını korur (stable)', () => {
  const ordered = orderTeam(['b', 'a', 'c'].map(firstName => ({ firstName, title: 'Member' })));
  assert.deepEqual(ordered.map(m => m.firstName), ['b', 'a', 'c']);
});
