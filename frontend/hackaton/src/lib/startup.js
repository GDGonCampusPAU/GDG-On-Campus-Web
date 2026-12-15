// Jüri linki ve jüri yönetimi etkinlik içeriğini kullanmaz (bkz. main.jsx).
// Adres tarayıcıdaki tam yoldur; site taban yolunun (/hackathon) altında yayınlanır.
const base = import.meta.env.BASE_URL.replace(/\/$/, '')
const withoutEventData = new RegExp(`^${base}/(juri/|admin/juri(/|$))`, 'i')

/** @param {string} pathname */
export const needsEventData = (pathname) => !withoutEventData.test(pathname)
