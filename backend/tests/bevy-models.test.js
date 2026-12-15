const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { slugify, uniqueSlug } = require('../src/utils/slug');
const BevyEvent = require('../src/models/BevyEvent');
const BevyTeamMember = require('../src/models/BevyTeamMember');
const SyncState = require('../src/models/SyncState');

let repl;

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

test('slugify Türkçe karakterleri çevirir', () => {
  assert.equal(slugify('Şubat Çalıştayı: İleri Düzey Öğrenme'), 'subat-calistayi-ileri-duzey-ogrenme');
  assert.equal(slugify('ĞÜŞİÖÇ ğüşıöç'), 'gusioc-gusioc');
});

test('slugify baş/son ayraçları kırpar ve 80 karakterle sınırlar', () => {
  assert.equal(slugify('  --Hello  World!! '), 'hello-world');
  assert.equal(slugify('a'.repeat(100)).length, 80);
  assert.equal(slugify(`${'a'.repeat(79)} b`), 'a'.repeat(79));
});

test('uniqueSlug çakışmada -2, -3 ekler', async () => {
  assert.equal(await uniqueSlug(BevyEvent, 'workshop'), 'workshop');
  await BevyEvent.create({ bevyUrl: 'https://bevy.test/e/1', slug: 'workshop' });
  assert.equal(await uniqueSlug(BevyEvent, 'workshop'), 'workshop-2');
  await BevyEvent.create({ bevyUrl: 'https://bevy.test/e/2', slug: 'workshop-2' });
  assert.equal(await uniqueSlug(BevyEvent, 'workshop'), 'workshop-3');
});

test('uniqueSlug excludeId ile kendi slug\'ını döner', async () => {
  const own = await BevyEvent.create({ bevyUrl: 'https://bevy.test/e/1', slug: 'workshop' });
  assert.equal(await uniqueSlug(BevyEvent, 'workshop', { excludeId: own._id }), 'workshop');
  assert.equal(await uniqueSlug(BevyEvent, 'workshop'), 'workshop-2');
});

test('uniqueSlug boş base için fallback kullanır', async () => {
  assert.equal(await uniqueSlug(BevyEvent, ''), 'icerik');
  assert.equal(await uniqueSlug(BevyEvent, '!!!', { fallback: 'etkinlik' }), 'etkinlik');
  await BevyEvent.create({ bevyUrl: 'https://bevy.test/e/1', slug: 'icerik' });
  assert.equal(await uniqueSlug(BevyEvent, ''), 'icerik-2');
});

test('BevyEvent varsayılanları, enum ve LOCAL_FIELDS', async () => {
  const event = await BevyEvent.create({ bevyUrl: 'https://bevy.test/e/1', slug: 'a', status: 'Live' });
  assert.equal(event.removedFromBevy, false);
  assert.equal(event.isFeatured, false);
  assert.equal(event.hidden, false);
  assert.equal(event.recapBody, '');
  assert.equal(event.descriptionShortOverride, '');
  assert.deepEqual(event.gallery.toObject(), []);
  await assert.rejects(BevyEvent.create({ bevyUrl: 'https://bevy.test/e/2', slug: 'b', status: 'Nope' }), /status/);
  await assert.rejects(BevyEvent.create({ bevyUrl: 'https://bevy.test/e/1', slug: 'c' }), { code: 11000 });
  await assert.rejects(BevyEvent.create({ bevyUrl: 'https://bevy.test/e/3', slug: 'a' }), { code: 11000 });
  assert.deepEqual(BevyEvent.LOCAL_FIELDS, ['recapBody', 'gallery', 'links', 'isFeatured', 'hidden', 'descriptionShortOverride']);

  const withParts = await BevyEvent.create({
    bevyUrl: 'https://bevy.test/e/4', slug: 'd',
    gallery: [{ url: '/u/a.webp', thumbUrl: '/u/a-t.webp', alt: 'x' }],
    links: [{ label: 'Kayıt', url: 'https://x.test' }]
  });
  assert.ok(withParts.gallery[0]._id);
  assert.equal(withParts.links[0]._id, undefined);
});

test('BevyTeamMember {firstName,lastName,title} benzersizdir', async () => {
  await BevyTeamMember.create({ firstName: 'Ada', lastName: 'Y', title: 'Lead', order: 1 });
  await assert.rejects(BevyTeamMember.create({ firstName: 'Ada', lastName: 'Y', title: 'Lead' }), { code: 11000 });
  await BevyTeamMember.create({ firstName: 'Ada', lastName: 'Y', title: 'Dev' });
});

test('SyncState tek kayıt _id String', async () => {
  const state = await SyncState.create({ _id: 'bevy' });
  assert.equal(state._id, 'bevy');
  assert.equal(state.lastError, null);
});
