import { useId, useState } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'

/**
 * Markdown metin alanı: "Yaz" ve "Önizle" sekmeleri. Önizleme temizlenmiş HTML gösterir (script, onerror vb. atılır).
 * @param {{ label: string, value: string, onChange: (value: string) => void, maxLength?: number }} props
 */
export default function MarkdownField({ label, value, onChange, maxLength }) {
  const id = useId()
  const [preview, setPreview] = useState(false)
  const tab = (isPreview, text) => (
    <button
      type="button"
      role="tab"
      aria-selected={preview === isPreview}
      className={`btn btn--sm ${preview === isPreview ? '' : 'btn--outline'}`}
      onClick={() => setPreview(isPreview)}
    >
      {text}
    </button>
  )

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div role="tablist" aria-label={`${label} görünümü`} className="md-field__tabs">
        {tab(false, 'Yaz')}
        {tab(true, 'Önizle')}
      </div>
      {preview ? (
        <div
          role="tabpanel"
          className="md-field__preview"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(value, { async: false })) }}
        />
      ) : (
        <textarea id={id} className="field__input md-field__input" rows={8} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
      )}
      {maxLength && <p className="field__hint">{value.length}/{maxLength}</p>}
    </div>
  )
}
