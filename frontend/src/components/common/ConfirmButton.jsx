import { useState } from 'react'

/**
 * İki adımlı düğme: önce "Emin misin?" sorar. Geri alınamayan her yönetici işleminde kullanılır.
 * @param {{ label: string, confirmLabel: string, onConfirm: () => void, disabled?: boolean, danger?: boolean }} props
 */
export default function ConfirmButton({ label, confirmLabel, onConfirm, disabled, danger = false }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" className={`btn btn--sm ${danger ? 'btn--danger' : 'btn--outline'}`} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  return (
    <span className="confirm" role="group" aria-label={label}>
      <span>Emin misin?</span>
      <button type="button" className="btn btn--sm btn--danger" disabled={disabled} onClick={onConfirm}>
        {confirmLabel}
      </button>
      <button type="button" className="btn btn--sm btn--outline" disabled={disabled} onClick={() => setAsking(false)}>
        Vazgeç
      </button>
    </span>
  )
}
