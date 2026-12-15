const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-team-secret-never-use-in-production';
process.env.PARTICIPANT_JWT_SECRET = 'test-participant-secret-never-use-in-production';
process.env.UPLOAD_DIR = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'gdg-events-api-'));

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const BevyEvent = require('../src/models/BevyEvent');
const BevyTeamMember = require('../src/models/BevyTeamMember');
const SyncState = require('../src/models/SyncState');
const bevySync = require('../src/services/bevySyncService');
const { generateToken } = require('../src/utils/jwt');

let repl, adminToken, organizerToken, memberToken, pendingToken;
const bearer = token => ({ Authorization: `Bearer ${token}` });

let counter = 0;
const makeEvent = (fields = {}) => {
  counter += 1;
  return {
    bevyUrl: `https://gdg.community.dev/events/details/e-${counter}/`,
    slug: `etkinlik-${counter}`,
    title: `Etkinlik ${counter}`,
    startDate: new Date(Date.UTC(2026, 0, counter)),
    endDate: new Date(Date.UTC(2026, 0, counter, 2)),
    bannerUrl: 'https://img/banner.png',
    pictureUrl: 'https://img/pic.png',
    descriptionHtml: '<p>Uzun açıklama</p>',
    descriptionShort: 'Kısa açıklama',
    status: 'Live',
    ...fields
  };
};

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.24' } });
  await mongoose.connect(repl.getUri());
  await Promise.all([User.init(), BevyEvent.init(), BevyTeamMember.init(), SyncState.init()]);
});

after(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
  await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([User, BevyEvent, BevyTeamMember, SyncState].map(model => model.deleteMany({})));
  counter = 0;
  const [admin, organizer, member, pending] = await User.create([
    { fullName: 'Admin', email: 'admin@pau.edu.tr', passwordHash: 'hash', role: 'ADMIN', isEmailVerified: true },
    { fullName: 'Organizer', email: 'org@pau.edu.tr', passwordHash: 'hash', role: 'ORGANIZER', isEmailVerified: true },
    { fullName: 'Member', email: 'member@pau.edu.tr', passwordHash: 'hash', role: 'MEMBER', isEmailVerified: true },
    { fullName: 'Pending', email: 'pending@pau.edu.tr', passwordHash: 'hash', role: 'PENDING', isEmailVerified: true }
  ]);
  adminToken = generateToken({ id: admin._id, role: admin.role });
  organizerToken = generateToken({ id: organizer._id, role: organizer.role });
  memberToken = generateToken({ id: member._id, role: member.role });
  pendingToken = generateToken({ id: pending._id, role: pending.role });
});

test('GET /events validates when, sorts, paginates and returns the card shape', async () => {
  assert.equal((await request(app).get('/api/v1/events')).status, 400);
  assert.equal((await request(app).get('/api/v1/events?when=soon')).status, 400);

  await BevyEvent.create(Array.from({ length: 14 }, (_, i) => makeEvent({ title: `Gelecek ${i}`, startDate: new Date(Date.UTC(2027, 0, 14 - i)) })));
  await BevyEvent.create([
    makeEvent({ title: 'Eski A', status: 'Completed', startDate: new Date(Date.UTC(2025, 0, 1)) }),
    makeEvent({ title: 'Eski B', status: 'Completed', startDate: new Date(Date.UTC(2025, 5, 1)) })
  ]);

  const page1 = await request(app).get('/api/v1/events?when=upcoming&limit=6');
  assert.equal(page1.status, 200);
  assert.equal(page1.body.success, true);
  assert.equal(page1.body.data.length, 6);
  assert.deepEqual(page1.body.pagination, { totalItems: 14, totalPages: 3, currentPage: 1, limit: 6, hasNextPage: true, hasPrevPage: false });
  const dates = page1.body.data.map(card => card.startDate);
  assert.deepEqual(dates, [...dates].sort());
  assert.deepEqual(Object.keys(page1.body.data[0]).sort(), ['_id', 'bannerUrl', 'bevyUrl', 'descriptionShort', 'endDate', 'isFeatured', 'pictureUrl', 'slug', 'startDate', 'title']);

  const page3 = await request(app).get('/api/v1/events?when=upcoming&limit=6&page=3');
  assert.equal(page3.body.data.length, 2);
  assert.equal(page3.body.pagination.hasNextPage, false);
  assert.equal(page3.body.pagination.hasPrevPage, true);

  const past = await request(app).get('/api/v1/events?when=past');
  assert.deepEqual(past.body.data.map(card => card.title), ['Eski B', 'Eski A']);
  assert.equal(past.body.pagination.limit, 6);

  assert.equal((await request(app).get('/api/v1/events?when=past&limit=500')).body.pagination.limit, 24);
});

test('hidden and removed events are not listed and their detail is 404', async () => {
  await BevyEvent.create([
    makeEvent({ slug: 'gorunur', title: 'Görünür' }),
    makeEvent({ slug: 'gizli', title: 'Gizli', hidden: true }),
    makeEvent({ slug: 'kalkti', title: 'Kalktı', removedFromBevy: true })
  ]);
  const list = await request(app).get('/api/v1/events?when=upcoming');
  assert.deepEqual(list.body.data.map(card => card.slug), ['gorunur']);
  assert.equal((await request(app).get('/api/v1/events/gizli')).status, 404);
  assert.equal((await request(app).get('/api/v1/events/kalkti')).status, 404);
  assert.equal((await request(app).get('/api/v1/events/yok')).status, 404);
});

test('override shows on cards and detail adds the extra fields', async () => {
  await BevyEvent.create(makeEvent({
    slug: 'ozel', descriptionShortOverride: 'Elle yazılan özet', recapBody: '## Özet',
    links: [{ label: 'Slaytlar', url: 'https://example.com/s' }], gallery: [{ url: '/uploads/public/a.webp', thumbUrl: '/uploads/public/a-t.webp', alt: '' }]
  }));
  const list = await request(app).get('/api/v1/events?when=upcoming');
  assert.equal(list.body.data[0].descriptionShort, 'Elle yazılan özet');

  const detail = await request(app).get('/api/v1/events/ozel');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.success, true);
  assert.equal(detail.body.data.descriptionShort, 'Elle yazılan özet');
  assert.equal(detail.body.data.descriptionHtml, '<p>Uzun açıklama</p>');
  assert.equal(detail.body.data.recapBody, '## Özet');
  assert.equal(detail.body.data.status, 'Live');
  assert.deepEqual(detail.body.data.links, [{ label: 'Slaytlar', url: 'https://example.com/s' }]);
  assert.equal(detail.body.data.gallery[0].thumbUrl, '/uploads/public/a-t.webp');
  assert.equal(detail.body.data.hidden, undefined);
});

test('GET /team returns members by order with only the public fields', async () => {
  await BevyTeamMember.create([
    { firstName: 'Cem', lastName: 'C', title: 'Üye', avatarUrl: 'https://img/c.png', order: 2 },
    { firstName: 'Ada', lastName: 'A', title: 'Lead', avatarUrl: 'https://img/a.png', order: 0 },
    { firstName: 'Bora', lastName: 'B', title: 'Üye', avatarUrl: 'https://img/b.png', order: 1 }
  ]);
  const res = await request(app).get('/api/v1/team');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(member => member.firstName), ['Ada', 'Bora', 'Cem']);
  assert.deepEqual(Object.keys(res.body.data[0]).sort(), ['avatarUrl', 'firstName', 'lastName', 'title']);
});

test('admin list includes hidden and removed events, newest first, all fields', async () => {
  await BevyEvent.create([
    makeEvent({ slug: 'a', startDate: new Date(Date.UTC(2026, 0, 1)) }),
    makeEvent({ slug: 'b', startDate: new Date(Date.UTC(2026, 5, 1)), hidden: true }),
    makeEvent({ slug: 'c', startDate: new Date(Date.UTC(2026, 3, 1)), removedFromBevy: true, status: 'Completed' })
  ]);
  const res = await request(app).get('/api/v1/events/admin').set(bearer(organizerToken));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(event => event.slug), ['b', 'c', 'a']);
  assert.equal(res.body.data[0].hidden, true);
  assert.equal(res.body.data[1].removedFromBevy, true);
  assert.equal(res.body.pagination, undefined);
  assert.equal((await request(app).get('/api/v1/events/admin').set(bearer(adminToken))).status, 200);
});

test('PATCH updates the local fields and returns the full record', async () => {
  const event = await BevyEvent.create(makeEvent({ slug: 'duzenle' }));
  const res = await request(app).patch(`/api/v1/events/${event._id}`).set(bearer(organizerToken)).send({
    recapBody: '## Geri bakış', isFeatured: true, hidden: true, descriptionShortOverride: 'Yeni özet',
    links: [{ label: ' Kayıt ', url: 'https://example.com/k' }, { label: 'Bilgi', url: 'http://example.com/b' }]
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.slug, 'duzenle');
  assert.equal(res.body.data.recapBody, '## Geri bakış');
  assert.equal(res.body.data.isFeatured, true);
  assert.equal(res.body.data.hidden, true);
  assert.equal(res.body.data.descriptionShortOverride, 'Yeni özet');
  assert.deepEqual(res.body.data.links, [{ label: 'Kayıt', url: 'https://example.com/k' }, { label: 'Bilgi', url: 'http://example.com/b' }]);
  assert.equal((await BevyEvent.findById(event._id)).hidden, true);

  assert.equal((await request(app).patch(`/api/v1/events/${event._id}`).set(bearer(adminToken)).send({ links: [] })).status, 200);
  assert.equal((await request(app).patch(`/api/v1/events/${new mongoose.Types.ObjectId()}`).set(bearer(adminToken)).send({ hidden: false })).status, 404);
  assert.equal((await request(app).patch('/api/v1/events/not-an-id').set(bearer(adminToken)).send({ hidden: false })).status, 400);
});

test('a whitespace-only descriptionShortOverride is trimmed away and the card falls back to the Bevy text', async () => {
  const event = await BevyEvent.create(makeEvent({ slug: 'bosluk', descriptionShort: 'Bevy özeti' }));
  const patch = value => request(app).patch(`/api/v1/events/${event._id}`).set(bearer(organizerToken)).send({ descriptionShortOverride: value });

  const blank = await patch('   \n ');
  assert.equal(blank.status, 200);
  assert.equal(blank.body.data.descriptionShortOverride, '');
  assert.equal((await request(app).get('/api/v1/events?when=upcoming')).body.data[0].descriptionShort, 'Bevy özeti');

  assert.equal((await patch('  Özet  ')).body.data.descriptionShortOverride, 'Özet');
});

test('PATCH rejects unknown fields and invalid values without touching the record', async () => {
  const event = await BevyEvent.create(makeEvent({ slug: 'korumali', title: 'Orijinal' }));
  const patch = body => request(app).patch(`/api/v1/events/${event._id}`).set(bearer(organizerToken)).send(body);
  const link = (url, label = 'Etiket') => ({ links: [{ label, url }] });

  const rejected = [
    { title: 'Değişti' }, { slug: 'x' }, { status: 'Completed' }, { gallery: [] }, {},
    { recapBody: 'x'.repeat(20001) }, { recapBody: 5 },
    { isFeatured: 'true' }, { hidden: 1 },
    { descriptionShortOverride: 'x'.repeat(301) }, { descriptionShortOverride: null },
    { links: 'x' }, { links: Array.from({ length: 11 }, () => ({ label: 'a', url: 'https://a.com' })) },
    link('javascript:alert(1)'), link('data:text/html,hi'), link('/relative'), link('ftp://x.com'), link(5),
    link('https://a.com', ''), link('https://a.com', '   '), link('https://a.com', 'x'.repeat(81)), link('https://a.com', 7),
    { links: [null] }, { links: ['https://a.com'] }
  ];
  for (const body of rejected) {
    const res = await patch(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(res.body.success, false);
  }
  const after = await BevyEvent.findById(event._id).lean();
  assert.equal(after.title, 'Orijinal');
  assert.equal(after.slug, 'korumali');
  assert.deepEqual(after.links, []);

  assert.equal((await patch({ links: Array.from({ length: 10 }, () => ({ label: 'a'.repeat(80), url: 'https://a.com' })), recapBody: 'x'.repeat(20000) })).status, 200);
});

test('write and admin endpoints answer 401 without a token and 403 for MEMBER and PENDING', async () => {
  const event = await BevyEvent.create(makeEvent());
  const calls = [
    token => request(app).patch(`/api/v1/events/${event._id}`).set(token ? bearer(token) : {}).send({ hidden: true }),
    token => request(app).post('/api/v1/bevy/sync').set(token ? bearer(token) : {}),
    token => request(app).get('/api/v1/events/admin').set(token ? bearer(token) : {}),
    token => request(app).get('/api/v1/bevy/status').set(token ? bearer(token) : {})
  ];
  for (const call of calls) {
    assert.equal((await call(null)).status, 401);
    assert.equal((await call(memberToken)).status, 403);
    assert.equal((await call(pendingToken)).status, 403);
  }
  assert.equal((await BevyEvent.findById(event._id)).hidden, false);
});

test('POST /bevy/sync returns the result, 409 when running and 502 on other failures', async () => {
  const original = bevySync.runSync;
  const post = () => request(app).post('/api/v1/bevy/sync').set(bearer(organizerToken));
  try {
    const result = { events: { upserted: 3, removed: 1 }, team: { upserted: 2, removed: 0 } };
    bevySync.runSync = async () => result;
    const ok = await post();
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { success: true, data: result });

    bevySync.runSync = async () => { throw new bevySync.SyncInProgressError(); };
    const busy = await post();
    assert.equal(busy.status, 409);
    assert.equal(busy.body.success, false);

    bevySync.runSync = async () => { throw new Error('Bevy 500 döndürdü'); };
    const failed = await post();
    assert.equal(failed.status, 502);
    assert.equal(failed.body.success, false);
    assert.match(failed.body.message, /Bevy 500 döndürdü/);
  } finally {
    bevySync.runSync = original;
  }
});

test('GET /bevy/status returns the sync state', async () => {
  const empty = await request(app).get('/api/v1/bevy/status').set(bearer(adminToken));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.data, { lastSuccessAt: null, lastAttemptAt: null, lastError: null, running: false });

  const at = new Date('2026-12-01T10:00:00.000Z');
  await SyncState.create({ _id: 'bevy', lastSuccessAt: at, lastAttemptAt: at, lastError: null });
  const res = await request(app).get('/api/v1/bevy/status').set(bearer(organizerToken));
  assert.equal(res.body.data.lastSuccessAt, at.toISOString());
});
