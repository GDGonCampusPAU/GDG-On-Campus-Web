const BevyEvent = require('../models/BevyEvent');
const BevyTeamMember = require('../models/BevyTeamMember');
const SyncState = require('../models/SyncState');
const { slugify, uniqueSlug } = require('../utils/slug');
const { normalizeEvent, extractChapterTeam, normalizeMember, orderTeam } = require('./bevy/parse');
const client = require('./bevy/client');

const STATE_ID = 'bevy';
const SIX_HOURS_MS = 21_600_000;

// shortcut: süreç içi bayrak, tek süreç varsayar (prod tek süreç); upgrade: birden çok süreçte DB kilidi.
let running = false;

class SyncInProgressError extends Error {
  status = 409;

  constructor() {
    super('Senkronizasyon zaten çalışıyor.');
    this.name = 'SyncInProgressError';
  }
}

// Önce her şey çekilip parse edilir; herhangi biri bozuksa hiçbir şey yazılmaz.
async function collect(fetchImpl) {
  const live = await client.fetchEvents('Live', { fetchImpl });
  const completed = await client.fetchEvents('Completed', { fetchImpl });
  const html = await client.fetchChapterHtml({ fetchImpl });

  const events = [
    ...live.map(raw => normalizeEvent(raw, 'Live')),
    ...completed.map(raw => normalizeEvent(raw, 'Completed'))
  ];
  if (events.length === 0) throw new Error('Bevy hiç etkinlik döndürmedi (Live ve Completed boş).');
  // extractChapterTeam boş ya da eksik chapterTeam'de zaten fırlatır.
  const team = orderTeam(extractChapterTeam(html).map(normalizeMember));
  return { events, team };
}

async function writeEvents(events, now) {
  // Sıralı: uniqueSlug yarış güvenli değil.
  for (const event of events) {
    const filter = { bevyUrl: event.bevyUrl };
    const update = { $set: { ...event, removedFromBevy: false, lastSyncedAt: now } };
    if (!(await BevyEvent.exists(filter))) {
      update.$setOnInsert = { slug: await uniqueSlug(BevyEvent, slugify(event.title), { fallback: 'etkinlik' }) };
    }
    await BevyEvent.updateOne(filter, update, { upsert: true });
  }
  const { modifiedCount } = await BevyEvent.updateMany(
    { bevyUrl: { $nin: events.map(event => event.bevyUrl) }, removedFromBevy: { $ne: true } },
    { $set: { removedFromBevy: true } }
  );
  return { upserted: events.length, removed: modifiedCount };
}

async function writeTeam(team) {
  const keyOf = ({ firstName, lastName, title }) => ({ firstName, lastName, title });
  await BevyTeamMember.bulkWrite(team.map(member => ({
    updateOne: { filter: keyOf(member), update: { $set: { avatarUrl: member.avatarUrl, order: member.order } }, upsert: true }
  })));
  const { deletedCount } = await BevyTeamMember.deleteMany({ $nor: team.map(keyOf) });
  return { upserted: team.length, removed: deletedCount };
}

const recordState = fields => SyncState.updateOne({ _id: STATE_ID }, { $set: fields }, { upsert: true });

/**
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ events: { upserted: number, removed: number }, team: { upserted: number, removed: number } }>}
 */
async function runSync({ fetchImpl } = {}) {
  if (running) throw new SyncInProgressError();
  running = true;
  const now = new Date();
  try {
    const { events, team } = await collect(fetchImpl);
    const result = { events: await writeEvents(events, now), team: await writeTeam(team) };
    await recordState({ lastAttemptAt: now, lastSuccessAt: now, lastError: null });
    return result;
  } catch (error) {
    // Durum yazılamazsa asıl hata maskelenmesin.
    await recordState({ lastAttemptAt: now, lastError: error.message }).catch(() => {});
    throw error;
  } finally {
    running = false;
  }
}

async function getSyncStatus() {
  const state = await SyncState.findById(STATE_ID).lean();
  return {
    lastSuccessAt: state?.lastSuccessAt ?? null,
    lastAttemptAt: state?.lastAttemptAt ?? null,
    lastError: state?.lastError ?? null,
    running
  };
}

/** @param {{ intervalMs?: number }} [options] */
function startScheduler({ intervalMs = SIX_HOURS_MS } = {}) {
  if (process.env.NODE_ENV === 'test') return;
  const tick = () => runSync().catch(error => console.error('[Bevy] Senkronizasyon başarısız:', error.message));
  getSyncStatus()
    .then(({ lastSuccessAt }) => { if (!lastSuccessAt || Date.now() - lastSuccessAt.getTime() > intervalMs) return tick(); })
    .catch(error => console.error('[Bevy] Zamanlayıcı başlatılamadı:', error.message));
  setInterval(tick, intervalMs).unref();
}

module.exports = { runSync, getSyncStatus, startScheduler, SyncInProgressError };
