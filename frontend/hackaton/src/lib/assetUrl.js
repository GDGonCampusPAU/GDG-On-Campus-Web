/**
 * Etkinlik verisindeki "/images/..." yolları public/images'a işaret eder; site /hackathon/ altında
 * yayınlandığı için tabana taşınır. Başka yollara (tam adres, /uploads/...) dokunulmaz.
 * @param {string | null | undefined} url
 */
export const assetUrl = (url) => (url?.startsWith('/images/') ? `${import.meta.env.BASE_URL}${url.slice(1)}` : url)
