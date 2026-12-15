// Mock data mirrors the API contract field-for-field (success/data/pagination).
const img = (w, h, c, t) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${c}"/><text x="50%" y="50%" fill="#fff" font-size="${Math.round(h / 8)}" text-anchor="middle" dominant-baseline="middle">${t}</text></svg>`)}`;

const mk = (i, title, startDate, extra = {}) => ({
  _id: `e${i}`, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, startDate,
  descriptionShort: 'Kısa açıklama burada görünür.',
  bannerUrl: img(1280, 320, ['#4285f4', '#ea4335', '#34a853', '#fbbc04'][i % 4], title),
  pictureUrl: img(500, 500, '#4285f4', title),
  bevyUrl: 'https://gdg.community.dev/events/details/', isFeatured: i === 0, ...extra,
});
const UPCOMING = [mk(0, 'Playroom', '2026-12-20T07:00:00Z')];
const PAST = Array.from({ length: 7 }, (_, i) => mk(i + 1, `Pamukkale Hackathon ${i + 1}`, `2026-11-${20 - i}T06:00:00Z`));
const DETAIL = { descriptionHtml: '<p>Bevy açıklaması <strong>HTML</strong> olarak gelir.</p><script>alert(1)</script>', recapBody: '## Özet\n\nEtkinlik **harikaydı**.',
  gallery: Array.from({ length: 6 }, (_, i) => ({ _id: `g${i}`, url: img(1600, 1067, '#34a853', `Foto ${i + 1}`), thumbUrl: img(480, 480, '#34a853', `Foto ${i + 1}`), alt: `Etkinlik fotoğrafı ${i + 1}` })),
  links: [{ label: 'Sunum', url: 'https://example.com' }] };
export const TEAM = ['Organizer', 'Co-Organizer', 'Software Team Lead', 'Design Team Lead', 'Core Team Member', 'Core Team Member'].map((title, i) => ({
  firstName: `Ad${i + 1}`, lastName: `Soyad${i + 1}`, title, avatarUrl: img(200, 200, '#ea4335', `${i + 1}`) }));
const POSTS = Array.from({ length: 5 }, (_, i) => ({ slug: `yazi-${i + 1}`, type: i % 2 ? 'ANNOUNCEMENT' : 'POST', title: `Örnek yazı ${i + 1}`,
  summary: 'Yazının kısa özeti.', coverImageUrl: img(1280, 320, '#fbbc04', `Yazı ${i + 1}`), createdAt: `2026-12-${10 - i}T10:00:00Z`, body: '## Başlık\n\nMetin **kalın**.' }));

export const page = (list, p = 1, limit = 6) => {
  const totalItems = list.length, totalPages = Math.max(1, Math.ceil(totalItems / limit));
  return { success: true, data: list.slice((p - 1) * limit, p * limit),
    pagination: { totalItems, totalPages, currentPage: p, limit, hasNextPage: p < totalPages, hasPrevPage: p > 1 } };
};
export const mock = {
  events: ({ when = 'upcoming', page: p, limit }) => page(when === 'past' ? PAST : UPCOMING, p, limit),
  event: (slug) => { const e = [...UPCOMING, ...PAST].find((x) => x.slug === slug); return e ? { success: true, data: { ...e, ...DETAIL } } : null; },
  team: () => ({ success: true, data: TEAM }),
  posts: ({ type, page: p, limit }) => page(POSTS.filter((x) => !type || x.type === type), p, limit),
  post: (slug) => { const x = POSTS.find((s) => s.slug === slug); return x ? { success: true, data: x } : null; },
};
