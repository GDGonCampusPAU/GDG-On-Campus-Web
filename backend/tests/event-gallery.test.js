const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-team-secret-never-use-in-production';
process.env.PARTICIPANT_JWT_SECRET = 'test-participant-secret-never-use-in-production';
process.env.UPLOAD_DIR = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'gdg-event-gallery-'));

const mongoose = require('mongoose');
const sharp = require('sharp');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const BevyEvent = require('../src/models/BevyEvent');
const { generateToken } = require('../src/utils/jwt');

const publicDir = path.join(process.env.UPLOAD_DIR, 'public');
let repl, organizerToken, memberToken, event, bigJpeg, tinyJpeg, tinyPng, tinyWebp;
const bearer = token => ({ Authorization: `Bearer ${token}` });
const solid = (width, height) => sharp({ create: { width, height, channels: 3, background: '#4285F4' } });
const jpeg = (width, height) => solid(width, height).jpeg().toBuffer();
const filesUnder = async dir => (await fs.readdir(dir, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
const upload = (id, files, token = organizerToken) => {
  const req = request(app).post(`/api/v1/events/${id}/gallery`).set(bearer(token));
  files.forEach(([content, name]) => req.attach('photos', content, name));
  return req;
};
const diskPath = url => path.join(process.env.UPLOAD_DIR, url.replace('/uploads/', ''));
const exists = file => fs.access(file).then(() => true, () => false);

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.24' } });
  await mongoose.connect(repl.getUri());
  await Promise.all([User.init(), BevyEvent.init()]);
  [bigJpeg, tinyJpeg, tinyPng, tinyWebp] = await Promise.all([jpeg(3000, 2000), jpeg(16, 16), solid(16, 16).png().toBuffer(), solid(16, 16).webp().toBuffer()]);
});

after(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
  await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), BevyEvent.deleteMany({})]);
  await fs.rm(publicDir, { recursive: true, force: true });
  await fs.mkdir(publicDir, { recursive: true });
  const [organizer, member] = await User.create([
    { fullName: 'Organizer', email: 'org@pau.edu.tr', passwordHash: 'hash', role: 'ORGANIZER', isEmailVerified: true },
    { fullName: 'Member', email: 'member@pau.edu.tr', passwordHash: 'hash', role: 'MEMBER', isEmailVerified: true }
  ]);
  organizerToken = generateToken({ id: organizer._id, role: organizer.role });
  memberToken = generateToken({ id: member._id, role: member.role });
  event = await BevyEvent.create({ bevyUrl: 'https://gdg.community.dev/events/details/g-1/', slug: 'galeri', title: 'Galeri Günü' });
});

test('10 photos in one request become 10 records and 20 resized webp files, originals removed', async () => {
  const res = await upload(event._id, Array.from({ length: 10 }, (_, i) => [bigJpeg, `foto-${i}.jpg`]));
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.length, 10);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 10);

  res.body.data.forEach((image, i) => {
    assert.match(image.url, /^\/uploads\/public\/gallery\/[0-9a-f-]{36}\.webp$/);
    assert.match(image.thumbUrl, /^\/uploads\/public\/gallery\/[0-9a-f-]{36}-thumb\.webp$/);
    assert.equal(image.alt, `Galeri Günü fotoğrafı ${i + 1}`);
  });
  const files = await filesUnder(publicDir);
  assert.equal(files.length, 20);
  assert.ok(files.every(file => file.endsWith('.webp') && path.dirname(file) === path.join(publicDir, 'gallery')));
  for (const image of res.body.data) {
    assert.equal((await sharp(diskPath(image.url)).metadata()).width, 1600);
    assert.equal((await sharp(diskPath(image.thumbUrl)).metadata()).width, 480);
  }
  const served = await request(app).get(res.body.data[0].thumbUrl);
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-type'], 'image/webp');
});

test('small images are not enlarged', async () => {
  const res = await upload(event._id, [[tinyJpeg, 'kucuk.jpg']]);
  assert.equal(res.status, 200);
  assert.equal((await sharp(diskPath(res.body.data[0].url)).metadata()).width, 16);
});

test('a second upload appends to the gallery', async () => {
  await upload(event._id, [[tinyJpeg, 'a.jpg']]);
  const res = await upload(event._id, [[tinyPng, 'b.png'], [tinyWebp, 'c.webp'], [tinyJpeg, 'd.jpeg']]);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 4);
  // alt metin galeri uzunluğundan devam eder (panel tek dosya gönderdiği için her istek 1'den başlamamalı)
  assert.deepEqual(res.body.data.map(image => image.alt), [1, 2, 3, 4].map(n => `Galeri Günü fotoğrafı ${n}`));
});

test('DELETE removes the record and both files, 404 when missing', async () => {
  const [image] = (await upload(event._id, [[tinyJpeg, 'a.jpg'], [tinyJpeg, 'b.jpg']])).body.data;
  assert.equal((await filesUnder(publicDir)).length, 4);

  const del = (id, imageId, token = organizerToken) => request(app).delete(`/api/v1/events/${id}/gallery/${imageId}`).set(bearer(token));
  assert.equal((await del(event._id, image._id, memberToken)).status, 403);
  assert.equal((await filesUnder(publicDir)).length, 4);

  const res = await del(event._id, image._id);
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.length, 1);
  assert.equal(await exists(diskPath(image.url)), false);
  assert.equal(await exists(diskPath(image.thumbUrl)), false);
  assert.equal((await filesUnder(publicDir)).length, 2);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 1);

  assert.equal((await del(event._id, image._id)).status, 404);
  assert.equal((await del(new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId())).status, 404);
});

test('DELETE accepts an upper-case hex image id and still removes the files', async () => {
  const [image] = (await upload(event._id, [[tinyJpeg, 'a.jpg']])).body.data;
  const res = await request(app).delete(`/api/v1/events/${event._id}/gallery/${image._id.toUpperCase()}`).set(bearer(organizerToken));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, []);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});

test('31 files are rejected with 400 and nothing is left on disk', async () => {
  const res = await upload(event._id, Array.from({ length: 31 }, (_, i) => [tinyJpeg, `f-${i}.jpg`]));
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});

test('a plain-text file named .jpg is rejected with 400 and leaves no file', async () => {
  const res = await upload(event._id, [[tinyJpeg, 'iyi.jpg'], [Buffer.from('bu bir resim degil'), 'sahte.jpg']]);
  assert.equal(res.status, 400);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});

test('unsupported extensions are rejected with 400 and leave no file', async () => {
  for (const name of ['anim.gif', 'not.txt', 'doc.pdf']) {
    const res = await upload(event._id, [[tinyJpeg, 'iyi.jpg'], [tinyJpeg, name]]);
    assert.equal(res.status, 400, name);
    assert.deepEqual(await filesUnder(publicDir), [], name);
  }
});

test('a valid signature with a corrupt body is rejected with 400 and every file produced is removed', async () => {
  const corrupt = Buffer.concat([Buffer.from('ffd8ff', 'hex'), Buffer.from('çöp veri '.repeat(200))]);
  const res = await upload(event._id, [[tinyJpeg, 'iyi-1.jpg'], [tinyJpeg, 'iyi-2.jpg'], [corrupt, 'bozuk.jpg']]);
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});

test('a disk write failure is a 500, not a 400, and still leaves no file', async () => {
  const realWriteFile = fs.writeFile;
  let writes = 0;
  fs.writeFile = async (file, ...rest) => {
    if (String(file).startsWith(path.join(publicDir, 'gallery')) && (writes += 1) === 3) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return realWriteFile(file, ...rest);
  };
  try {
    const res = await upload(event._id, [[tinyJpeg, 'bir.jpg'], [tinyJpeg, 'iki.jpg']]);
    assert.equal(res.status, 500);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, 'Sunucu hatası oluştu.'); // ham hata (ENOSPC, yol) istemciye gitmez
    assert.equal(writes, 3); // ilk dosyanın iki webp'i yazıldı, üçüncü yazma düştü
  } finally {
    fs.writeFile = realWriteFile;
  }
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});

test('unknown event, bad id and empty request answer 404/400/400 and leave no file', async () => {
  assert.equal((await upload(new mongoose.Types.ObjectId(), [[tinyJpeg, 'a.jpg'], [tinyJpeg, 'b.jpg']])).status, 404);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await upload('not-an-id', [[tinyJpeg, 'a.jpg']])).status, 400);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await request(app).post(`/api/v1/events/${event._id}/gallery`).set(bearer(organizerToken))).status, 400);
});

test('MEMBER gets 403, no token gets 401, and nothing is stored', async () => {
  assert.equal((await upload(event._id, [[tinyJpeg, 'a.jpg']], memberToken)).status, 403);
  assert.equal((await request(app).post(`/api/v1/events/${event._id}/gallery`).attach('photos', tinyJpeg, 'a.jpg')).status, 401);
  assert.deepEqual(await filesUnder(publicDir), []);
  assert.equal((await BevyEvent.findById(event._id)).gallery.length, 0);
});
