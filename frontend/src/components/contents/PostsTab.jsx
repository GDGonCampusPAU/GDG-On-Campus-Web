import { useEffect, useState } from 'react'
import { API_URL } from '../../lib/config.js'
import { deleteContent, getAdminContents, saveContent } from '../../lib/api.js'
import ConfirmButton from '../common/ConfirmButton.jsx'
import TextField from '../common/TextField.jsx'
import MarkdownField from './MarkdownField.jsx'

const TYPE_LABELS = { POST: 'Yazı', ANNOUNCEMENT: 'Duyuru' }
const STATUS_LABELS = { DRAFT: ['Taslak', 'pending'], PUBLISHED: ['Yayında', 'approved'] }
const EMPTY = { title: '', type: 'POST', summary: '', body: '', status: 'DRAFT' }

/** Oluşturma (item yok) ve düzenleme formu. @param {{ item: any, token: string, onSaved: () => void, onCancel: () => void, onUnauthorized?: () => void }} props */
function PostForm({ item, token, onSaved, onCancel, onUnauthorized }) {
  const [fields, setFields] = useState({ ...EMPTY, ...(item && { title: item.title, type: item.type, summary: item.summary ?? '', body: item.body, status: item.status }) })
  const [cover, setCover] = useState(/** @type {File | undefined} */ (undefined))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key) => (event) => setFields((current) => ({ ...current, [key]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      // Boş özet '' gider: sunucu özeti içerikten yeniden üretir (alan hiç gönderilmezse eski özet kalır).
      await saveContent({ id: item?._id, fields: { ...fields, summary: fields.summary.trim() }, coverFile: cover }, token)
      onSaved()
    } catch (err) {
      if (err.status === 401) onUnauthorized?.()
      else setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form className="auth-form content-form" onSubmit={submit}>
      <h2 className="users-section__title">{item ? 'Yazıyı düzenle' : 'Yeni yazı'}</h2>
      <TextField label="Başlık" name="title" value={fields.title} onChange={set('title')} maxLength={200} required hint="Yazı adresi başlıktan üretilir ve ilk yayından sonra değişmez." />
      <label className="field">
        <span className="field__label">Tür</span>
        <select className="field__input" value={fields.type} onChange={set('type')}>
          {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Özet</span>
        <textarea className="field__input md-field__input" rows={2} maxLength={300} value={fields.summary} onChange={set('summary')} />
        <span className="field__hint">Boş bırakırsan içerikten otomatik üretilir.</span>
      </label>
      <MarkdownField label="İçerik" value={fields.body} onChange={(body) => setFields((current) => ({ ...current, body }))} />
      <div className="field">
        <label className="field__label" htmlFor="post-cover">Kapak görseli</label>
        <input id="post-cover" type="file" accept=".jpg,.jpeg,.png,.webp,.gif" onChange={(event) => setCover(event.target.files?.[0])} />
        {item?.coverImageUrl && !cover && <p className="field__hint">Mevcut kapak korunur; yeni dosya seçersen değişir.</p>}
      </div>
      <label className="field">
        <span className="field__label">Durum</span>
        <select className="field__input" value={fields.status} onChange={set('status')}>
          {Object.entries(STATUS_LABELS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {error && <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {error}</p>}
      <div className="app-card__actions">
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        <button type="button" className="btn btn--outline" disabled={busy} onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  )
}

/** @param {{ token: string, onUnauthorized?: () => void }} props */
export default function PostsTab({ token, onUnauthorized }) {
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ items: /** @type {any[] | null} */ (null), pagination: /** @type {any} */ (null), error: '' })
  const [editing, setEditing] = useState(/** @type {any} */ (undefined)) // undefined: form kapalı, null: yeni yazı, nesne: düzenleme
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const [revision, setRevision] = useState(0) // artınca liste yeniden okunur
  const reload = () => setRevision((value) => value + 1)

  useEffect(() => {
    let active = true
    getAdminContents({ page }, token)
      .then(({ data, pagination }) => active && setState({ items: data, pagination, error: '' }))
      .catch((error) => {
        if (!active) return
        if (error.status === 401) onUnauthorized?.()
        else setState({ items: [], pagination: null, error: error.message })
      })
    return () => { active = false }
  }, [page, token, onUnauthorized, revision])

  const remove = async (item) => {
    setNotice('')
    setActionError('')
    try {
      await deleteContent(item._id, token)
      setNotice(`"${item.title}" silindi.`)
      reload()
    } catch (error) {
      if (error.status === 401) onUnauthorized?.()
      else setActionError(error.message)
    }
  }

  if (editing !== undefined) {
    return <PostForm item={editing} token={token} onUnauthorized={onUnauthorized} onCancel={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); setNotice('Kaydedildi.'); reload() }} />
  }

  const { items, pagination, error } = state
  return (
    <>
      <div className="toolbar">
        <button type="button" className="btn" onClick={() => { setNotice(''); setEditing(null) }}>Yeni yazı</button>
      </div>
      {notice && <p className="form-message form-message--success" role="status">{notice}</p>}
      {actionError && <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {actionError}</p>}
      {error ? (
        <p className="form-message form-message--error" role="alert"><strong>Hata:</strong> {error}</p>
      ) : !items ? (
        <p className="panel__state" role="status">Yazılar yükleniyor…</p>
      ) : items.length === 0 ? (
        <p className="panel__state">Henüz yazı yok.</p>
      ) : (
        <ul className="app-grid">
          {items.map((item) => {
            const [statusText, tone] = STATUS_LABELS[item.status] ?? [item.status, 'pending']
            return (
              <li key={item._id} className="app-card content-card">
                <div className="content-card__head">
                  <div>
                    <h2 className="app-card__team">{item.title}</h2>
                    <p className="app-card__meta">{item.slug}</p>
                  </div>
                  <div className="app-card__badges">
                    <span className={`panel__badge panel__badge--${tone}`}>{statusText}</span>
                    <span className="panel__badge panel__badge--outline">{TYPE_LABELS[item.type] ?? item.type}</span>
                  </div>
                </div>
                {item.coverImageUrl && <img className="content-card__cover" src={item.coverImageUrl.startsWith('/') ? `${API_URL}${item.coverImageUrl}` : item.coverImageUrl} alt="" loading="lazy" />}
                <div className="app-card__actions">
                  <button type="button" className="btn btn--sm btn--outline" onClick={() => { setNotice(''); setEditing(item) }}>Düzenle</button>
                  <ConfirmButton danger label="Sil" confirmLabel="Evet, sil" onConfirm={() => remove(item)} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {pagination && pagination.totalPages > 1 && (
        <nav className="pager" aria-label="Sayfalama">
          <button type="button" className="btn btn--outline" disabled={!pagination.hasPrevPage} onClick={() => setPage((p) => p - 1)}>Önceki</button>
          <span className="pager__info">Sayfa {pagination.currentPage} / {pagination.totalPages}</span>
          <button type="button" className="btn btn--outline" disabled={!pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>Sonraki</button>
        </nav>
      )}
    </>
  )
}
