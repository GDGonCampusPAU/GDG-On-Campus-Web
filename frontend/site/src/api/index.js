import { mock } from './mock.js';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'; // set VITE_USE_MOCK=false to hit the real API
const BASE = '/api/v1';

async function get(path, params = {}, mocked) {
  if (USE_MOCK) {
    const r = mocked();
    if (!r) throw Object.assign(new Error('Bulunamadı'), { status: 404 });
    return r;
  }
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();
  const res = await fetch(`${BASE}${path}${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw Object.assign(new Error('İstek başarısız'), { status: res.status });
  return res.json();
}

export const getEvents = ({ when = 'upcoming', page = 1, limit = 6 } = {}) => get('/events', { when, page, limit }, () => mock.events({ when, page, limit }));
export const getEvent = (slug) => get(`/events/${slug}`, {}, () => mock.event(slug));
export const getTeam = () => get('/team', {}, () => mock.team());
/** @param {{ type?: string, page?: number, limit?: number }} [o] */
export const getPosts = ({ type, page = 1, limit = 6 } = {}) => get('/content/public', { type, page, limit }, () => mock.posts({ type, page, limit }));
export const getPost = (slug) => get(`/content/public/${slug}`, {}, () => mock.post(slug));
