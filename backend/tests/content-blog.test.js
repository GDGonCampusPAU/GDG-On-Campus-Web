const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-team-secret-never-use-in-production';
process.env.PARTICIPANT_JWT_SECRET = 'test-participant-secret-never-use-in-production';
process.env.UPLOAD_DIR = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'gdg-content-blog-'));

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Content = require('../src/models/Content');
const { migrateContent } = require('../src/utils/migrateContent');
const { generateToken } = require('../src/utils/jwt');

const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const tokens = {};
let repl;
const bearer = role => ({ Authorization: `Bearer ${tokens[role]}` });
const create = (body, role = 'ORGANIZER') => request(app).post('/api/v1/content').set(bearer(role)).send({ type: 'POST', body: 'Gövde', ...body });

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.24' } });
  await mongoose.connect(repl.getUri());
  await Promise.all([User.init(), Content.init()]);
});

after(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
  await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([User, Content].map(model => model.deleteMany({})));
  for (const role of ['ADMIN', 'ORGANIZER', 'MEMBER', 'PENDING']) {
    const user = await User.create({ fullName: role, email: `${role.toLowerCase()}@pau.edu.tr`, passwordHash: 'hash', role, isEmailVerified: true });
    tokens[role] = generateToken({ id: user._id, role });
  }
});

test('DRAFT stays out of public list, featured and detail; PUBLISHED detail returns body', async () => {
  const draft = await create({ title: 'Taslak Yazı', body: 'Gizli gövde', isFeatured: true });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  assert.equal(draft.body.data.status, 'DRAFT');
  assert.equal(draft.body.data.slug, 'taslak-yazi');
  const published = await create({ title: 'Yayın Yazısı', body: '# Başlık\n\nGörünür **gövde**', status: 'PUBLISHED', isFeatured: true });
  assert.equal(published.status, 201);
  assert.ok(published.body.data.publishedAt);

  const list = await request(app).get('/api/v1/content/public');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.map(item => item.slug), ['yayin-yazisi']);
  assert.deepEqual(Object.keys(list.body.data[0]).sort(), ['coverImageUrl', 'createdAt', 'publishedAt', 'slug', 'summary', 'title', 'type']);
  assert.equal(list.body.pagination.totalItems, 1);
  assert.deepEqual((await request(app).get('/api/v1/content/featured')).body.data.map(item => item.slug), ['yayin-yazisi']);

  assert.equal((await request(app).get('/api/v1/content/public/taslak-yazi')).status, 404);
  assert.equal((await request(app).get('/api/v1/content/public/yok-boyle-bir-sey')).status, 404);
  const detail = await request(app).get('/api/v1/content/public/yayin-yazisi');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.body, '# Başlık\n\nGörünür **gövde**');
  assert.equal(detail.body.data.summary, 'Başlık Görünür gövde');
  assert.equal(detail.body.data._id, undefined);
});

test('public list filters by type and searches literally', async () => {
  await create({ title: 'Duyuru [AI]', type: 'ANNOUNCEMENT', status: 'PUBLISHED' });
  await create({ title: 'Başka Yazı', status: 'PUBLISHED', body: 'içinde arama kelimesi' });
  assert.deepEqual((await request(app).get('/api/v1/content/public?type=announcement')).body.data.map(item => item.title), ['Duyuru [AI]']);
  assert.deepEqual((await request(app).get('/api/v1/content/public?search=%5BAI%5D')).body.data.map(item => item.title), ['Duyuru [AI]']);
  assert.deepEqual((await request(app).get('/api/v1/content/public?search=arama')).body.data.map(item => item.title), ['Başka Yazı']);
});

test('slug follows the title while unpublished and is frozen after the first publish', async () => {
  const created = await create({ title: 'İlk Başlık' });
  const id = created.body.data._id;
  const put = body => request(app).put(`/api/v1/content/${id}`).set(bearer('ORGANIZER')).send(body);

  const renamed = await put({ title: 'İkinci Başlık' });
  assert.equal(renamed.body.data.slug, 'ikinci-baslik');
  assert.equal(renamed.body.data.publishedAt, null);

  const published = await put({ status: 'PUBLISHED', title: 'Son Başlık' });
  assert.equal(published.body.data.slug, 'son-baslik');
  const publishedAt = published.body.data.publishedAt;
  assert.ok(publishedAt);

  const afterPublish = await put({ title: 'Yepyeni Başlık' });
  assert.equal(afterPublish.body.data.title, 'Yepyeni Başlık');
  assert.equal(afterPublish.body.data.slug, 'son-baslik');
  const backToDraft = await put({ status: 'DRAFT', title: 'Yine Değişti' });
  assert.equal(backToDraft.body.data.slug, 'son-baslik');
  const republished = await put({ status: 'PUBLISHED' });
  assert.equal(republished.body.data.publishedAt, publishedAt);
});

test('two posts with the same title get -2, and a rename onto a taken slug is deduplicated', async () => {
  const one = await create({ title: 'Aynı Başlık' });
  const two = await create({ title: 'Aynı Başlık' });
  assert.equal(one.body.data.slug, 'ayni-baslik');
  assert.equal(two.body.data.slug, 'ayni-baslik-2');
  const renamed = await request(app).put(`/api/v1/content/${two.body.data._id}`).set(bearer('ORGANIZER')).send({ title: 'Aynı Başlık' });
  assert.equal(renamed.body.data.slug, 'ayni-baslik-2');
  const symbols = await create({ title: '???' });
  assert.equal(symbols.body.data.slug, 'yazi');
});

test('cover upload is stored as a relative /uploads/public path and replaced files are removed', async () => {
  const created = await request(app).post('/api/v1/content').set(bearer('ADMIN'))
    .field('title', 'Kapaklı').field('body', 'Gövde').field('type', 'POST').attach('coverImage', validPng, 'cover.png');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.match(created.body.data.coverImageUrl, /^\/uploads\/public\/[^/]+\.png$/);
  assert.equal((await request(app).get(created.body.data.coverImageUrl)).status, 200);
  const publicDir = path.join(process.env.UPLOAD_DIR, 'public');
  assert.equal((await fs.readdir(publicDir)).length, 1);
  const replaced = await request(app).put(`/api/v1/content/${created.body.data._id}`).set(bearer('ADMIN')).attach('coverImage', validPng, 'second.png');
  assert.equal(replaced.status, 200);
  assert.equal((await fs.readdir(publicDir)).length, 1);
  assert.equal((await request(app).delete(`/api/v1/content/${created.body.data._id}`).set(bearer('ADMIN'))).status, 200);
  assert.equal((await fs.readdir(publicDir)).length, 0);
});

test('summary is derived from the body when empty and capped at 300 when given', async () => {
  const long = `${'Merhaba **dünya** [bağlantı](https://example.com) '.repeat(20)}`;
  const auto = await create({ title: 'Özetli', body: `<p>${long}</p>` });
  assert.ok(auto.body.data.summary.length <= 160 && auto.body.data.summary.startsWith('Merhaba dünya bağlantı Merhaba'));
  assert.doesNotMatch(auto.body.data.summary, /[*<>\]]/);
  const manual = await create({ title: 'Elle Özet', summary: 'Kısa özet' });
  assert.equal(manual.body.data.summary, 'Kısa özet');
  const cleared = await request(app).put(`/api/v1/content/${manual.body.data._id}`).set(bearer('ORGANIZER')).send({ summary: '', body: 'Yeni gövde metni' });
  assert.equal(cleared.body.data.summary, 'Yeni gövde metni');
  assert.equal((await create({ title: 'Çok Uzun', summary: 'x'.repeat(301) })).status, 400);
});

test('admin list includes drafts, filters by status and type, and paginates', async () => {
  await create({ title: 'A', status: 'PUBLISHED' });
  await create({ title: 'B' });
  await create({ title: 'C', type: 'ANNOUNCEMENT' });
  const all = await request(app).get('/api/v1/content/admin').set(bearer('ORGANIZER'));
  assert.equal(all.status, 200);
  assert.equal(all.body.data.length, 3);
  assert.ok(all.body.data[0]._id && all.body.data[0].body && all.body.data[0].status);
  assert.equal(all.body.pagination.totalItems, 3);
  const drafts = await request(app).get('/api/v1/content/admin?status=DRAFT&type=POST').set(bearer('ADMIN'));
  assert.deepEqual(drafts.body.data.map(item => item.title), ['B']);
  assert.equal((await request(app).get('/api/v1/content/admin?limit=2&page=2').set(bearer('ADMIN'))).body.data.length, 1);
});

test('MEMBER, PENDING and anonymous callers cannot write or read admin', async () => {
  const item = await create({ title: 'Korunan' });
  const id = item.body.data._id;
  for (const role of ['MEMBER', 'PENDING']) {
    assert.equal((await create({ title: 'Deneme' }, role)).status, 403, `POST ${role}`);
    assert.equal((await request(app).put(`/api/v1/content/${id}`).set(bearer(role)).send({ title: 'Hack' })).status, 403, `PUT ${role}`);
    assert.equal((await request(app).delete(`/api/v1/content/${id}`).set(bearer(role))).status, 403, `DELETE ${role}`);
    assert.equal((await request(app).get('/api/v1/content/admin').set(bearer(role))).status, 403, `admin ${role}`);
  }
  assert.equal((await request(app).get('/api/v1/content/admin')).status, 401);
  assert.equal((await request(app).post('/api/v1/content').send({ title: 'x', body: 'y', type: 'POST' })).status, 401);
  assert.equal((await Content.findById(id)).title, 'Korunan');
});

test('POST and PUT validate every field with Turkish messages', async () => {
  const item = await create({ title: 'Geçerli' });
  const put = body => request(app).put(`/api/v1/content/${item.body.data._id}`).set(bearer('ORGANIZER')).send(body);
  for (const bad of [
    { title: '' }, { title: 'x'.repeat(201) }, { body: '   ' }, { type: 'EVENT' }, { type: 'post' }, { status: 'ARCHIVED' },
    { isFeatured: 'belki' }, { coverImageUrl: 'javascript:alert(1)' }, { title: 12 }, { body: { a: 1 } }, { summary: ['x'] }, { status: 1 }
  ]) {
    const created = await create(bad);
    assert.equal(created.status, 400, `POST ${JSON.stringify(bad)}`);
    assert.equal(created.body.success, false);
    assert.equal((await put(bad)).status, 400, `PUT ${JSON.stringify(bad)}`);
  }
  assert.equal((await request(app).post('/api/v1/content').set(bearer('ADMIN')).send({})).status, 400);
  assert.equal((await request(app).post('/api/v1/content').set(bearer('ADMIN')).send({ title: 'T', body: 'B' })).status, 400);
  assert.equal((await Content.countDocuments()), 1);
});

test('migrateContent converts old-shaped documents, is idempotent and leaves new ones alone', async () => {
  const createdAt = new Date('2026-01-10T10:00:00Z');
  const eventDate = new Date('2026-02-01T10:00:00Z');
  const [eventId, announcementId, absoluteId, sameTitleId] = [1, 2, 3, 4].map(() => new mongoose.Types.ObjectId());
  await Content.collection.insertMany([
    { _id: eventId, title: 'Şubat Çalıştayı', description: 'Etkinlik **açıklaması**', type: 'EVENT', coverImageUrl: 'http://localhost:5000/uploads/public/event.png', bevyLink: 'https://gdg.community.dev/x', eventDate, isFeatured: true, createdAt },
    { _id: announcementId, title: 'Duyuru', description: 'Duyuru metni', type: 'ANNOUNCEMENT', coverImageUrl: 'https://www.example.org/uploads/legacy.jpg', bevyLink: null, eventDate: null, isFeatured: false, createdAt },
    { _id: absoluteId, title: 'Harici Görsel', description: 'Dış kapak', type: 'ANNOUNCEMENT', coverImageUrl: 'https://images.example.com/photo.jpg', createdAt },
    { _id: sameTitleId, title: 'Duyuru', description: 'İkinci duyuru', type: 'ANNOUNCEMENT', createdAt }
  ]);
  const current = await Content.create({ title: 'Yeni Şekil', body: 'Zaten yeni', type: 'POST', status: 'PUBLISHED', slug: 'yeni-sekil', publishedAt: new Date() });
  const currentBefore = await Content.collection.findOne({ _id: current._id });

  assert.deepEqual(await migrateContent(), { converted: 4 });
  const raw = id => Content.collection.findOne({ _id: id });

  const event = await raw(eventId);
  assert.equal(event.type, 'POST');
  assert.equal(event.status, 'DRAFT');
  assert.equal(event.slug, 'subat-calistayi');
  assert.equal(event.body, 'Etkinlik **açıklaması**');
  assert.equal(event.summary, 'Etkinlik açıklaması');
  assert.equal(event.coverImageUrl, '/uploads/public/event.png');
  assert.equal(event.isFeatured, true);
  assert.deepEqual(event.createdAt, createdAt);
  assert.equal(event.publishedAt ?? null, null);
  assert.equal('description' in event, false);
  assert.deepEqual(event.eventDate, eventDate); // geri alınabilsin diye silinmez
  assert.equal(event.bevyLink, 'https://gdg.community.dev/x');

  const announcement = await raw(announcementId);
  assert.equal(announcement.type, 'ANNOUNCEMENT');
  assert.equal(announcement.status, 'PUBLISHED');
  assert.deepEqual(announcement.publishedAt, createdAt);
  assert.equal(announcement.slug, 'duyuru');
  assert.equal(announcement.coverImageUrl, '/uploads/legacy.jpg');
  assert.equal(announcement.body, 'Duyuru metni');
  assert.equal((await raw(absoluteId)).coverImageUrl, 'https://images.example.com/photo.jpg');
  assert.equal((await raw(sameTitleId)).slug, 'duyuru-2');
  assert.deepEqual(await raw(current._id), currentBefore);

  const backup = Content.db.collection('contents_premigration');
  const originalEvent = await backup.findOne({ _id: eventId });
  assert.equal(originalEvent.description, 'Etkinlik **açıklaması**');
  assert.equal(originalEvent.type, 'EVENT');
  assert.equal(originalEvent.coverImageUrl, 'http://localhost:5000/uploads/public/event.png');
  assert.equal(await backup.countDocuments({ _id: { $in: [eventId, announcementId, absoluteId, sameTitleId] } }), 4);
  assert.equal(await backup.findOne({ _id: current._id }), null);

  const snapshot = await Content.collection.find({}).sort({ _id: 1 }).toArray();
  assert.deepEqual(await migrateContent(), { converted: 0 });
  assert.deepEqual(await Content.collection.find({}).sort({ _id: 1 }).toArray(), snapshot);

  const published = await request(app).get('/api/v1/content/public/duyuru');
  assert.equal(published.status, 200);
  assert.equal(published.body.data.coverImageUrl, '/uploads/legacy.jpg');
  assert.equal((await request(app).get('/api/v1/content/public/subat-calistayi')).status, 404);
});

test('several unmigrated documents without a slug coexist with the unique slug index', async () => {
  await Content.collection.insertMany([
    { title: 'Eski 1', description: 'a', type: 'ANNOUNCEMENT', createdAt: new Date() },
    { title: 'Eski 2', description: 'b', type: 'ANNOUNCEMENT', createdAt: new Date() }
  ]);
  assert.deepEqual(await migrateContent(), { converted: 2 });
});
