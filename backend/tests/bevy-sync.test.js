const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const BevyEvent = require('../src/models/BevyEvent');
const BevyTeamMember = require('../src/models/BevyTeamMember');
const SyncState = require('../src/models/SyncState');
const { BEVY_CHAPTER_URL, BEVY_EVENT_FIELDS, extractChapterTeam } = require('../src/services/bevy/parse');
const client = require('../src/services/bevy/client');
const { runSync, getSyncStatus, startScheduler, SyncInProgressError } = require('../src/services/bevySyncService');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', 'bevy', name), 'utf8');
const COMPLETED = JSON.parse(fixture('events-completed.json')).results;
const TEAM = extractChapterTeam(fixture('chapter.html'));
const LIVE_URL = 'https://gdg.community.dev/events/details/synthetic-live/';
// events-live.json boş (0 etkinlik); Live etkinliği sentetik.
const liveEvent = { ...COMPLETED[0], url: LIVE_URL, title: 'Yaklaşan Atölye', start_date: '2027-01-20T10:00:00Z', end_date: '2027-01-20T12:00:00Z' };

let repl;

// Bevy'nin kısmi taklidi: URL'ye göre Live / Completed / chapter sayfası döner, `perPage` ile sayfalar.
const makeBevy = () => {
  const bevy = {
    live: [liveEvent],
    completed: structuredClone(COMPLETED),
    team: structuredClone(TEAM),
    perPage: 0,
    eventsStatus: 200,
    chapterStatus: 200,
    chapterHtml: () => `<html><script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { prerenderData: { chapterTeam: bevy.team } } } })}</script></html>`,
    calls: []
  };
  bevy.fetch = async (url, init) => {
    bevy.calls.push({ url: String(url), init });
    const u = new URL(url);
    if (u.pathname === '/api/event_slim/for_chapter/3395/') {
      if (bevy.eventsStatus !== 200) return new Response('hata', { status: bevy.eventsStatus });
      const list = bevy[u.searchParams.get('status').toLowerCase()];
      const page = Number(u.searchParams.get('page') ?? 1);
      const size = bevy.perPage || list.length || 1;
      const hasNext = page * size < list.length;
      u.searchParams.set('page', page + 1);
      return Response.json({
        links: { next: hasNext ? u.href : null, previous: null },
        count: list.length,
        results: list.slice((page - 1) * size, page * size)
      });
    }
    if (String(url) === BEVY_CHAPTER_URL) return new Response(bevy.chapterHtml(), { status: bevy.chapterStatus });
    return new Response('yok', { status: 404 });
  };
  return bevy;
};

const snapshot = async () => ({
  events: await BevyEvent.find().sort({ bevyUrl: 1 }).lean(),
  team: await BevyTeamMember.find().sort({ order: 1 }).lean()
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.24' } });
  await mongoose.connect(repl.getUri());
  await Promise.all([BevyEvent.init(), BevyTeamMember.init(), SyncState.init()]);
});

after(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
});

beforeEach(() => Promise.all([BevyEvent, BevyTeamMember, SyncState].map(model => model.deleteMany({}))));

test('ilk sync: sayılar, durumlar ve ekip sırası doğru', async () => {
  const bevy = makeBevy();
  const result = await runSync({ fetchImpl: bevy.fetch });

  assert.deepEqual(result, {
    events: { upserted: COMPLETED.length + 1, removed: 0 },
    team: { upserted: TEAM.length, removed: 0 }
  });
  assert.equal(await BevyEvent.countDocuments(), COMPLETED.length + 1);
  assert.equal(await BevyEvent.countDocuments({ status: 'Live' }), 1);
  assert.equal(await BevyEvent.countDocuments({ status: 'Completed' }), COMPLETED.length);
  assert.equal(await BevyEvent.countDocuments({ removedFromBevy: false, lastSyncedAt: { $type: 'date' } }), COMPLETED.length + 1);
  const live = await BevyEvent.findOne({ bevyUrl: LIVE_URL }).lean();
  assert.equal(live.slug, 'yaklasan-atolye');
  assert.equal(live.recapBody, '');

  const team = await BevyTeamMember.find().sort({ order: 1 }).lean();
  assert.equal(team.length, TEAM.length);
  assert.deepEqual(team.map(member => member.order), team.map((_, index) => index));
  assert.equal(team[0].title, 'Organizer');

  const status = await getSyncStatus();
  assert.equal(status.lastError, null);
  assert.ok(status.lastSuccessAt instanceof Date);
  assert.ok(status.lastAttemptAt instanceof Date);
  assert.equal(status.running, false);
});

test('istek: fields, status, User-Agent ve Accept-Language gönderilir', async () => {
  const bevy = makeBevy();
  await runSync({ fetchImpl: bevy.fetch });

  const eventCalls = bevy.calls.filter(call => call.url.includes('/api/event_slim/for_chapter/3395/'));
  assert.deepEqual(eventCalls.map(call => new URL(call.url).searchParams.get('status')).sort(), ['Completed', 'Live']);
  for (const call of eventCalls) assert.equal(new URL(call.url).searchParams.get('fields'), BEVY_EVENT_FIELDS);
  assert.ok(bevy.calls.some(call => call.url === BEVY_CHAPTER_URL));
  for (const call of bevy.calls) {
    assert.equal(call.init.headers['User-Agent'], 'GDGoC-PAU-site-sync/1.0 (+https://gdgocpamukkale.com)');
    assert.equal(call.init.headers['Accept-Language'], 'tr-TR');
  }
});

test('sayfalama: links.next sonuna kadar izlenir', async () => {
  const bevy = makeBevy();
  bevy.perPage = 3;
  const result = await runSync({ fetchImpl: bevy.fetch });

  assert.equal(result.events.upserted, COMPLETED.length + 1);
  assert.equal(await BevyEvent.countDocuments(), COMPLETED.length + 1);
  const completedCalls = bevy.calls.filter(call => new URL(call.url).searchParams.get('status') === 'Completed');
  assert.equal(completedCalls.length, 3);
});

test('sayfalama: sonsuz links.next döngüsü hata olur', async () => {
  const looping = async url => Response.json({ links: { next: String(url) }, results: [liveEvent] });
  await assert.rejects(client.fetchEvents('Live', { fetchImpl: looping }), /sayfa/i);
});

test('yerel alanlar tekrar sync ile korunur, Bevy alanları güncellenir', async () => {
  const bevy = makeBevy();
  await runSync({ fetchImpl: bevy.fetch });

  const local = {
    recapBody: 'Etkinlik özeti **kalın**',
    gallery: [{ url: '/uploads/a.webp', thumbUrl: '/uploads/a-thumb.webp', alt: 'Sahne' }],
    links: [{ label: 'Slaytlar', url: 'https://example.com/slides' }],
    hidden: true,
    isFeatured: true,
    descriptionShortOverride: 'Elle yazılmış kısa açıklama'
  };
  assert.deepEqual(Object.keys(local).sort(), [...BevyEvent.LOCAL_FIELDS].sort());
  await BevyEvent.updateOne({ bevyUrl: LIVE_URL }, { $set: local });
  await BevyEvent.updateOne({ bevyUrl: LIVE_URL }, { $set: { title: 'Elle bozuldu' } });

  await runSync({ fetchImpl: bevy.fetch });

  const event = await BevyEvent.findOne({ bevyUrl: LIVE_URL }).lean();
  assert.equal(event.recapBody, local.recapBody);
  assert.deepEqual(event.gallery.map(({ url, thumbUrl, alt }) => ({ url, thumbUrl, alt })), local.gallery);
  assert.deepEqual(event.links, local.links);
  assert.equal(event.hidden, true);
  assert.equal(event.isFeatured, true);
  assert.equal(event.descriptionShortOverride, local.descriptionShortOverride);
  assert.equal(event.title, 'Yaklaşan Atölye');
});

test('Bevy başlığı değişince slug aynı kalır; aynı başlık -2 alır', async () => {
  const bevy = makeBevy();
  bevy.completed.push({ ...COMPLETED[0], url: 'https://gdg.community.dev/events/details/playroom-ikinci/' });
  await runSync({ fetchImpl: bevy.fetch });

  const original = await BevyEvent.findOne({ bevyUrl: COMPLETED[0].url }).lean();
  const duplicate = await BevyEvent.findOne({ bevyUrl: 'https://gdg.community.dev/events/details/playroom-ikinci/' }).lean();
  assert.equal(original.slug, 'playroom');
  assert.equal(duplicate.slug, 'playroom-2');

  bevy.completed[0].title = 'Oyun Odası Yeni Ad';
  bevy.live[0].title = 'Başka Başlık';
  await runSync({ fetchImpl: bevy.fetch });

  const renamed = await BevyEvent.findOne({ bevyUrl: COMPLETED[0].url }).lean();
  assert.equal(renamed.title, 'Oyun Odası Yeni Ad');
  assert.equal(renamed.slug, 'playroom');
  assert.equal((await BevyEvent.findOne({ bevyUrl: LIVE_URL }).lean()).slug, 'yaklasan-atolye');
  assert.equal((await BevyEvent.findOne({ bevyUrl: duplicate.bevyUrl }).lean()).slug, 'playroom-2');
});

test('Bevy listesinden çıkan etkinlik removedFromBevy olur, galeri durur; geri gelince false', async () => {
  const bevy = makeBevy();
  await runSync({ fetchImpl: bevy.fetch });
  const gallery = [{ url: '/uploads/a.webp', thumbUrl: '/uploads/a-thumb.webp', alt: 'Sahne' }];
  await BevyEvent.updateOne({ bevyUrl: COMPLETED[1].url }, { $set: { gallery, recapBody: 'özet' } });

  const [gone] = bevy.completed.splice(1, 1);
  assert.deepEqual((await runSync({ fetchImpl: bevy.fetch })).events, { upserted: COMPLETED.length, removed: 1 });
  let event = await BevyEvent.findOne({ bevyUrl: gone.url }).lean();
  assert.equal(event.removedFromBevy, true);
  assert.equal(event.recapBody, 'özet');
  assert.deepEqual(event.gallery.map(({ url, thumbUrl, alt }) => ({ url, thumbUrl, alt })), gallery);
  assert.equal(await BevyEvent.countDocuments(), COMPLETED.length + 1);

  // İşaretli kayıt bir sonraki turda tekrar "kaldırıldı" diye sayılmaz.
  assert.equal((await runSync({ fetchImpl: bevy.fetch })).events.removed, 0);

  bevy.completed.splice(1, 0, gone);
  await runSync({ fetchImpl: bevy.fetch });
  event = await BevyEvent.findOne({ bevyUrl: gone.url }).lean();
  assert.equal(event.removedFromBevy, false);
  assert.equal(event.slug, 'pamukkale-hackathon');
  assert.equal(await BevyEvent.countDocuments(), COMPLETED.length + 1);
});

test('ekip: çıkan üye silinir, rolü değişen tek kayıt kalır', async () => {
  const bevy = makeBevy();
  await runSync({ fetchImpl: bevy.fetch });

  const removed = bevy.team.pop();
  const result = await runSync({ fetchImpl: bevy.fetch });
  assert.deepEqual(result.team, { upserted: TEAM.length - 1, removed: 1 });
  assert.equal(await BevyTeamMember.countDocuments(), TEAM.length - 1);
  assert.equal(await BevyTeamMember.countDocuments({ firstName: removed.user.first_name, lastName: removed.user.last_name, title: removed.title }), 0);

  const member = bevy.team[bevy.team.length - 1];
  const where = { firstName: member.user.first_name, lastName: member.user.last_name };
  member.title = 'Yeni Rol Lead';
  await runSync({ fetchImpl: bevy.fetch });
  const records = await BevyTeamMember.find(where).lean();
  assert.equal(records.length, 1);
  assert.equal(records[0].title, 'Yeni Rol Lead');
  assert.equal(await BevyTeamMember.countDocuments(), TEAM.length - 1);
});

// Sahte yanıt: sonraki sayfa bağlantısı başka bir sunucuya işaret eder.
const spoofNext = bevy => {
  const original = bevy.fetch;
  bevy.fetch = async (...args) => {
    const response = await original(...args);
    if (!new URL(args[0]).pathname.startsWith('/api/')) return response;
    return Response.json({ ...(await response.json()), links: { next: 'http://169.254.169.254/api/event_slim/for_chapter/3395/?page=2' } });
  };
};

const failures = {
  'links.next başka bir sunucuya işaret ediyor': spoofNext,
  'etkinlik uç noktası HTTP 500': bevy => { bevy.eventsStatus = 500; },
  'chapter sayfası HTTP 500': bevy => { bevy.chapterStatus = 500; },
  'chapter HTML chapterTeam içermiyor': bevy => { bevy.chapterHtml = () => '<html><script id="__NEXT_DATA__">{"props":{}}</script></html>'; },
  'chapterTeam boş': bevy => { bevy.team = []; },
  'Live ve Completed boş': bevy => { bevy.live = []; bevy.completed = []; },
  'etkinlik url içermiyor': bevy => { delete bevy.completed[2].url; },
  'yanıtta results yok': bevy => {
    const original = bevy.fetch;
    bevy.fetch = async (...args) => {
      return new URL(args[0]).pathname.startsWith('/api/') ? Response.json({ links: { next: null }, count: 0 }) : original(...args);
    };
  }
};

for (const [name, breakBevy] of Object.entries(failures)) {
  test(`hata: ${name} → hiçbir yazma yok, lastError dolu, lastSuccessAt eski`, async () => {
    const bevy = makeBevy();
    await runSync({ fetchImpl: bevy.fetch });
    const before = await snapshot();
    const stateBefore = await getSyncStatus();
    await sleep(5);

    // Bevy hem değişti hem bozuldu: değişiklikler de uygulanmamalı.
    bevy.completed.pop();
    bevy.completed[0].title = 'Değişen başlık';
    bevy.team.shift();
    breakBevy(bevy);

    await assert.rejects(runSync({ fetchImpl: bevy.fetch }));

    assert.deepEqual(await snapshot(), before);
    const status = await getSyncStatus();
    assert.ok(status.lastError);
    assert.equal(status.running, false);
    assert.deepEqual(status.lastSuccessAt, stateBefore.lastSuccessAt);
    assert.ok(status.lastAttemptAt > stateBefore.lastAttemptAt);
  });
}

test('links.next başka bir origin\'e işaret ederse o adrese istek atılmaz', async () => {
  const bevy = makeBevy();
  spoofNext(bevy);
  await assert.rejects(runSync({ fetchImpl: bevy.fetch }), /beklenmeyen bir sunucu/);
  assert.ok(bevy.calls.length > 0);
  assert.ok(bevy.calls.every(call => new URL(call.url).origin === 'https://gdg.community.dev'));
  assert.equal(await BevyEvent.countDocuments(), 0);
});

test('hata ilk sync\'te: kayıt yok, lastSuccessAt boş; sonraki başarı lastError temizler', async () => {
  const bevy = makeBevy();
  bevy.eventsStatus = 500;
  await assert.rejects(runSync({ fetchImpl: bevy.fetch }), /500/);
  assert.equal(await BevyEvent.countDocuments(), 0);
  assert.equal(await BevyTeamMember.countDocuments(), 0);
  let status = await getSyncStatus();
  assert.match(status.lastError, /500/);
  assert.equal(status.lastSuccessAt, null);
  assert.ok(status.lastAttemptAt instanceof Date);

  bevy.eventsStatus = 200;
  await runSync({ fetchImpl: bevy.fetch });
  status = await getSyncStatus();
  assert.equal(status.lastError, null);
  assert.ok(status.lastSuccessAt instanceof Date);
});

test('eşzamanlı iki runSync: ikincisi SyncInProgressError (409), running true iken', async () => {
  const bevy = makeBevy();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const slowFetch = async (...args) => { await gate; return bevy.fetch(...args); };

  const first = runSync({ fetchImpl: slowFetch });
  assert.equal((await getSyncStatus()).running, true);
  const second = runSync({ fetchImpl: bevy.fetch });
  await assert.rejects(second, error => error instanceof SyncInProgressError && error.status === 409);

  release();
  await first;
  assert.equal((await getSyncStatus()).running, false);
  await runSync({ fetchImpl: bevy.fetch });
});

test('startScheduler test ortamında hiçbir şey yapmaz', async () => {
  assert.equal(startScheduler(), undefined);
  await sleep(50);
  assert.equal(await SyncState.countDocuments(), 0);
});

// startScheduler fetchImpl almaz; global fetch geçici olarak taklit edilir (ağ yok).
const withScheduler = async (setup, run) => {
  const bevy = makeBevy();
  const realFetch = globalThis.fetch;
  globalThis.fetch = bevy.fetch;
  process.env.NODE_ENV = 'development';
  const log = console.error;
  console.error = () => {};
  try {
    await setup();
    startScheduler({ intervalMs: 3_600_000 });
    await run(bevy);
  } finally {
    process.env.NODE_ENV = 'test';
    globalThis.fetch = realFetch;
    console.error = log;
  }
};

test('startScheduler: lastSuccessAt yoksa hemen bir kez çalışır', () => withScheduler(() => {}, async bevy => {
  for (let i = 0; i < 100 && !(await getSyncStatus()).lastSuccessAt; i += 1) await sleep(50);
  assert.ok((await getSyncStatus()).lastSuccessAt);
  assert.equal(bevy.calls.filter(call => call.url === BEVY_CHAPTER_URL).length, 1);
  assert.equal(await BevyEvent.countDocuments(), COMPLETED.length + 1);
}));

test('startScheduler: lastSuccessAt eskiyse çalışır, tazeyse çalışmaz', async () => {
  await withScheduler(
    () => SyncState.create({ _id: 'bevy', lastSuccessAt: new Date(Date.now() - 7 * 3_600_000) }),
    async () => {
      for (let i = 0; i < 100 && !(await getSyncStatus()).lastAttemptAt; i += 1) await sleep(50);
      assert.ok((await getSyncStatus()).lastAttemptAt);
    }
  );
  await SyncState.deleteMany({});
  await withScheduler(
    () => SyncState.create({ _id: 'bevy', lastSuccessAt: new Date(Date.now() - 1_800_000) }),
    async bevy => {
      await sleep(300);
      assert.equal(bevy.calls.length, 0);
      assert.equal((await getSyncStatus()).lastAttemptAt, null);
    }
  );
});

test('startScheduler: Bevy kapalıyken fırlatmaz, hata lastError\'a yazılır', () => withScheduler(() => {}, async bevy => {
  // Zaten çalışmış bir tur yok; kapalı Bevy'yi bir sonraki başlatma için hazırla.
  for (let i = 0; i < 100 && !(await getSyncStatus()).lastSuccessAt; i += 1) await sleep(50);
  bevy.eventsStatus = 500;
  await SyncState.updateOne({ _id: 'bevy' }, { $set: { lastSuccessAt: new Date(0) } });
  startScheduler({ intervalMs: 3_600_000 });
  for (let i = 0; i < 100 && !(await getSyncStatus()).lastError; i += 1) await sleep(50);
  assert.match((await getSyncStatus()).lastError, /500/);
}));
