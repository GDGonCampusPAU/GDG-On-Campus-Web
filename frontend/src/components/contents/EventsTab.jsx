import { useEffect, useState } from 'react'
import { API_URL } from '../../lib/config.js'
import {
  deleteEventPhoto,
  getAdminEvents,
  getBevyStatus,
  triggerBevySync,
  updateEvent,
  uploadEventPhoto,
} from '../../lib/api.js'
import MarkdownField from './MarkdownField.jsx'

const MAX_LINKS = 10
const formatDate = (value) => {
  const date = new Date(value)
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}
// Galeri adresleri backend'e göredir (/uploads/public/...); panel başka adreste açılabilir.
const assetUrl = (url) => (url.startsWith('/') ? `${API_URL}${url}` : url)

/** @param {{ event: any, token: string, onUnauthorized?: () => void, onPatch: (id: string, patch: any) => void }} props */
function EventCard({ event, token, onUnauthorized, onPatch }) {
  const [short, setShort] = useState(event.descriptionShortOverride ?? '')
  const [recap, setRecap] = useState(event.recapBody ?? '')
  const [links, setLinks] = useState(event.links ?? [])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(/** @type {{ done: number, total: number, errors: string[] } | null} */ (null))

  /** İşlemi çalıştırır; 401'de oturumu kapatır, diğer hataları kartta gösterir. */
  const run = async (fn, message = '') => {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await fn()
      setNotice(message)
    } catch (err) {
      if (err.status === 401) onUnauthorized?.()
      else setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const patch = (changes, message) => run(async () => onPatch(event._id, await updateEvent(event._id, changes, token)), message)
  const save = () => patch(
    { descriptionShortOverride: short, recapBody: recap, links: links.filter((link) => link.label.trim() || link.url.trim()) },
    'Kaydedildi.',
  )
  const setLink = (index, key, value) => setLinks((list) => list.map((link, i) => (i === index ? { ...link, [key]: value } : link)))

  // Dosyalar tek tek gönderilir (nginx 25 MB istek sınırı); biri hata verirse diğerleri devam eder.
  const uploadAll = async (fileList) => {
    const files = [...fileList]
    if (files.length === 0) return
    const errors = []
    let done = 0
    setBusy(true)
    setNotice('')
    setError('')
    setProgress({ done, total: files.length, errors })
    for (const file of files) {
      try {
        onPatch(event._id, { gallery: await uploadEventPhoto(event._id, file, token) })
        done += 1
      } catch (err) {
        if (err.status === 401) {
          onUnauthorized?.()
          return
        }
        errors.push(`${file.name}: ${err.message}`)
      }
      setProgress({ done, total: files.length, errors: [...errors] })
    }
    setBusy(false)
  }

  const removePhoto = (image) => run(async () => onPatch(event._id, { gallery: await deleteEventPhoto(event._id, image._id, token) }), 'Fotoğraf silindi.')

  return (
    <li className="app-card">
      <section aria-labelledby={`event-${event._id}`} className="content-card">
        <div className="content-card__head">
          <div>
            <h2 id={`event-${event._id}`} className="app-card__team">{event.title}</h2>
            <p className="app-card__meta">{formatDate(event.startDate)} · {event.status}</p>
          </div>
          <div className="app-card__badges">
            {event.removedFromBevy && <span className="panel__badge panel__badge--rejected">Bevy&apos;den kaldırıldı</span>}
            {event.hidden && <span className="panel__badge panel__badge--pending">Gizli</span>}
            {event.isFeatured && <span className="panel__badge panel__badge--approved">Öne çıkan</span>}
          </div>
        </div>

        <div className="app-card__review">
          <label className="app-card__notify">
            <input type="checkbox" checked={Boolean(event.hidden)} disabled={busy} onChange={(e) => patch({ hidden: e.target.checked }, e.target.checked ? 'Etkinlik gizlendi.' : 'Etkinlik yeniden görünür.')} />
            Gizle
          </label>
          <label className="app-card__notify">
            <input type="checkbox" checked={Boolean(event.isFeatured)} disabled={busy} onChange={(e) => patch({ isFeatured: e.target.checked }, e.target.checked ? 'Etkinlik öne çıkarıldı.' : 'Etkinlik öne çıkanlardan kaldırıldı.')} />
            Öne çıkar
          </label>
        </div>

        <div className="field">
          <label className="field__label" htmlFor={`short-${event._id}`}>Kısa açıklama düzeltmesi</label>
          <textarea id={`short-${event._id}`} className="field__input md-field__input" rows={2} maxLength={300} placeholder={event.descriptionShort} value={short} onChange={(e) => setShort(e.target.value)} />
          <p className="field__hint">Boş bırakırsan Bevy&apos;deki açıklama kullanılır.</p>
        </div>

        <MarkdownField label="Etkinlik yazısı (recap)" value={recap} onChange={setRecap} maxLength={20000} />

        <fieldset className="content-card__links">
          <legend className="field__label">Bağlantılar</legend>
          {links.map((link, index) => (
            <div key={index} className="content-card__link">
              <input className="field__input" aria-label={`Bağlantı ${index + 1} adı`} placeholder="Ad" maxLength={80} value={link.label} onChange={(e) => setLink(index, 'label', e.target.value)} />
              <input className="field__input" aria-label={`Bağlantı ${index + 1} adresi`} placeholder="https://" type="url" value={link.url} onChange={(e) => setLink(index, 'url', e.target.value)} />
              <button type="button" className="btn btn--sm btn--outline" onClick={() => setLinks((list) => list.filter((_, i) => i !== index))}>Kaldır</button>
            </div>
          ))}
          {links.length < MAX_LINKS && (
            <button type="button" className="btn btn--sm btn--outline" onClick={() => setLinks((list) => [...list, { label: '', url: '' }])}>Bağlantı ekle</button>
          )}
        </fieldset>

        <div className="app-card__actions">
          <button type="button" className="btn btn--sm" disabled={busy} onClick={save}>Kaydet</button>
        </div>

        <div className="field">
          <span className="field__label">Galeri</span>
          {event.gallery?.length > 0 && (
            <ul className="gallery-grid">
              {event.gallery.map((image) => (
                <li key={image._id}>
                  <img src={assetUrl(image.thumbUrl)} alt={image.alt} loading="lazy" />
                  <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => removePhoto(image)}>Sil</button>
                </li>
              ))}
            </ul>
          )}
          <label className="field__label" htmlFor={`photos-${event._id}`}>Fotoğraf ekle</label>
          <input id={`photos-${event._id}`} type="file" multiple accept=".jpg,.jpeg,.png,.webp" disabled={busy} onChange={(e) => { const files = e.target.files; if (files) uploadAll(files); e.target.value = '' }} />
          <p className="field__hint">Yüzü görünen fotoğraflar için katılımcılara çekim bilgisi verilmiş olmalı.</p>
          {progress && <p role="status">{progress.done}/{progress.total} yüklendi</p>}
          {progress?.errors.length > 0 && (
            <ul className="form-message form-message--error" role="alert">
              {progress.errors.map((message) => <li key={message}>{message}</li>)}
            </ul>
          )}
        </div>

        {notice && <p className="form-message form-message--success" role="status">{notice}</p>}
        {error && <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {error}</p>}
      </section>
    </li>
  )
}

/** @param {{ token: string, onUnauthorized?: () => void }} props */
export default function EventsTab({ token, onUnauthorized }) {
  const [events, setEvents] = useState(/** @type {any[] | null} */ (null))
  const [status, setStatus] = useState(/** @type {any} */ (null))
  const [loadError, setLoadError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const [syncError, setSyncError] = useState('')

  const [revision, setRevision] = useState(0) // artınca liste ve durum yeniden okunur

  useEffect(() => {
    let active = true
    Promise.all([getAdminEvents(token), getBevyStatus(token)])
      .then(([list, state]) => {
        if (!active) return
        setEvents(list)
        setStatus(state)
        setLoadError('')
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) onUnauthorized?.()
        else setLoadError(error.message)
      })
    return () => { active = false }
  }, [token, onUnauthorized, revision])

  const sync = async () => {
    setSyncing(true)
    setSyncNotice('')
    setSyncError('')
    try {
      const { events: result } = await triggerBevySync(token)
      setSyncNotice(`Senkronizasyon tamamlandı: ${result.upserted} etkinlik güncellendi, ${result.removed} kaldırıldı.`)
    } catch (error) {
      if (error.status === 401) {
        onUnauthorized?.()
        return
      }
      setSyncError(error.status === 409 ? 'Senkronizasyon zaten çalışıyor' : error.message)
    } finally {
      setSyncing(false)
    }
    setRevision((value) => value + 1) // başarıda yeni liste, hatada kaydedilen lastError gelsin
  }

  const patchEvent = (id, changes) => setEvents((list) => list.map((event) => (event._id === id ? { ...event, ...changes } : event)))

  if (loadError) return <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {loadError}</p>
  if (!events) return <p className="panel__state" role="status">Etkinlikler yükleniyor…</p>

  return (
    <>
      <div className="toolbar">
        <p className="toolbar__search">
          <span>Son başarılı: {formatDate(status?.lastSuccessAt)}</span>
          <br />
          <span>Son deneme: {formatDate(status?.lastAttemptAt)}</span>
        </p>
        <button type="button" className="btn btn--outline" disabled={syncing} onClick={sync}>
          {syncing ? 'Senkronize ediliyor…' : 'Şimdi senkronize et'}
        </button>
      </div>
      {status?.lastError && <p className="form-message form-message--error" role="alert"><strong>Son senkronizasyon hatası:</strong> {status.lastError}</p>}
      {syncNotice && <p className="form-message form-message--success" role="status">{syncNotice}</p>}
      {syncError && <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {syncError}</p>}
      {events.length === 0 ? (
        <p className="panel__state">Henüz etkinlik yok. Senkronizasyonu çalıştır.</p>
      ) : (
        <ul className="app-grid">
          {events.map((event) => <EventCard key={event._id} event={event} token={token} onUnauthorized={onUnauthorized} onPatch={patchEvent} />)}
        </ul>
      )}
    </>
  )
}
