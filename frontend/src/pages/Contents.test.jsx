import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App.jsx'
import Contents from './Contents.jsx'
import MarkdownField from '../components/contents/MarkdownField.jsx'
import * as api from '../lib/api.js'
import { render } from '../test/render.jsx'

vi.mock('../lib/api.js', () => ({
  getAdminEvents: vi.fn(),
  updateEvent: vi.fn(),
  uploadEventPhoto: vi.fn(),
  deleteEventPhoto: vi.fn(),
  triggerBevySync: vi.fn(),
  getBevyStatus: vi.fn(),
  getAdminContents: vi.fn(),
  saveContent: vi.fn(),
  deleteContent: vi.fn(),
}))

const session = { token: 'staff', user: { id: 'a1', fullName: 'Organizatör', role: 'ORGANIZER' } }
const makeEvent = (extra = {}) => ({
  _id: 'e1', slug: 'ilk-etkinlik', title: 'İlk Etkinlik', startDate: '2026-10-01T10:00:00.000Z',
  descriptionShort: 'Bevy açıklaması', descriptionShortOverride: '', recapBody: '', links: [],
  isFeatured: false, hidden: false, removedFromBevy: false, gallery: [], status: 'Completed', ...extra,
})
const status = { lastSuccessAt: '2026-12-15T08:00:00.000Z', lastAttemptAt: '2026-12-15T09:00:00.000Z', lastError: null }
const syncResult = { events: { upserted: 5, removed: 1 }, team: { upserted: 4, removed: 0 } }
const eventCard = () => screen.getByRole('heading', { level: 2, name: 'İlk Etkinlik' }).closest('li')

beforeEach(() => {
  vi.resetAllMocks()
  api.getAdminEvents.mockResolvedValue([makeEvent()])
  api.getBevyStatus.mockResolvedValue(status)
  api.getAdminContents.mockResolvedValue({ data: [], pagination: { currentPage: 1, totalPages: 1, hasPrevPage: false, hasNextPage: false } })
})

test('sync button calls triggerBevySync, is disabled meanwhile and shows the result', async () => {
  const user = userEvent.setup()
  let finish
  api.triggerBevySync.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  render(<Contents session={session} />)
  await screen.findByRole('heading', { level: 2, name: 'İlk Etkinlik' })

  await user.click(screen.getByRole('button', { name: 'Şimdi senkronize et' }))
  expect(api.triggerBevySync).toHaveBeenCalledWith('staff')
  expect(screen.getByRole('button', { name: /Senkronize ediliyor/ })).toBeDisabled()

  finish(syncResult)
  expect(await screen.findByText(/Senkronizasyon tamamlandı/)).toBeInTheDocument()
  expect(screen.getByText(/5 etkinlik güncellendi, 1 kaldırıldı/)).toBeInTheDocument()
  expect(api.getAdminEvents).toHaveBeenCalledTimes(2)
})

test('a 409 from the sync shows that it is already running', async () => {
  const user = userEvent.setup()
  api.triggerBevySync.mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }))
  render(<Contents session={session} />)
  await screen.findByRole('heading', { level: 2, name: 'İlk Etkinlik' })

  await user.click(screen.getByRole('button', { name: 'Şimdi senkronize et' }))
  expect(await screen.findByText('Senkronizasyon zaten çalışıyor')).toBeInTheDocument()
})

test('shows sync times, last error, the removed badge and the KVKK reminder', async () => {
  api.getBevyStatus.mockResolvedValue({ ...status, lastError: 'Bevy yanıtı beklenen biçimde değil' })
  api.getAdminEvents.mockResolvedValue([makeEvent({ removedFromBevy: true })])
  render(<Contents session={session} />)
  await screen.findByRole('heading', { level: 2, name: 'İlk Etkinlik' })

  expect(screen.getByText(/Son başarılı:/)).toBeInTheDocument()
  expect(screen.getByText(/Son deneme:/)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Bevy yanıtı beklenen biçimde değil')
  expect(within(eventCard()).getByText("Bevy'den kaldırıldı")).toBeInTheDocument()
  expect(within(eventCard()).getByText('Yüzü görünen fotoğraflar için katılımcılara çekim bilgisi verilmiş olmalı.')).toBeInTheDocument()
})

test('photos upload one by one, a failure does not stop the rest and is listed', async () => {
  const user = userEvent.setup()
  let inFlight = 0
  let maxInFlight = 0
  api.uploadEventPhoto.mockImplementation(async (id, file) => {
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    await Promise.resolve()
    inFlight -= 1
    if (file.name === 'b.jpg') throw new Error('Dosya okunamadı.')
    return [{ _id: file.name, url: `/uploads/public/gallery/${file.name}`, thumbUrl: `/uploads/public/gallery/t-${file.name}`, alt: file.name }]
  })
  render(<Contents session={session} />)
  await screen.findByRole('heading', { level: 2, name: 'İlk Etkinlik' })

  const files = ['a.jpg', 'b.jpg', 'c.jpg'].map((name) => new File(['x'], name, { type: 'image/jpeg' }))
  await user.upload(within(eventCard()).getByLabelText('Fotoğraf ekle'), files)

  await waitFor(() => expect(api.uploadEventPhoto).toHaveBeenCalledTimes(3))
  expect(api.uploadEventPhoto.mock.calls.map(([id, file, token]) => [id, file.name, token])).toEqual([
    ['e1', 'a.jpg', 'staff'], ['e1', 'b.jpg', 'staff'], ['e1', 'c.jpg', 'staff'],
  ])
  expect(maxInFlight).toBe(1)
  expect(await within(eventCard()).findByText('2/3 yüklendi')).toBeInTheDocument()
  expect(within(eventCard()).getByText('b.jpg: Dosya okunamadı.')).toBeInTheDocument()
})

test('MarkdownField preview strips scripts and event handlers', async () => {
  const user = userEvent.setup()
  const { container } = render(
    <MarkdownField label="Metin" value={'**kalın**\n\n<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">'} onChange={() => {}} maxLength={100} />,
  )
  await user.click(screen.getByRole('tab', { name: 'Önizle' }))
  expect(container.querySelector('strong')).toHaveTextContent('kalın')
  expect(container.querySelector('script')).toBeNull()
  expect(container.innerHTML).not.toContain('onerror')
})

test('a post with an empty summary is saved with summary "" and the chosen status', async () => {
  const user = userEvent.setup()
  api.saveContent.mockResolvedValue({ success: true, data: {} })
  render(<Contents session={session} />)
  await user.click(screen.getByRole('tab', { name: 'Yazılar' }))
  await user.click(await screen.findByRole('button', { name: 'Yeni yazı' }))

  await user.type(screen.getByLabelText('Başlık'), 'Merhaba')
  await user.type(screen.getByLabelText('İçerik'), 'Metin')
  await user.selectOptions(screen.getByLabelText('Durum'), 'PUBLISHED')
  await user.click(screen.getByRole('button', { name: 'Kaydet' }))

  await waitFor(() => expect(api.saveContent).toHaveBeenCalled())
  expect(api.saveContent).toHaveBeenCalledWith(
    { id: undefined, fields: { title: 'Merhaba', type: 'POST', summary: '', body: 'Metin', status: 'PUBLISHED' }, coverFile: undefined },
    'staff',
  )
})

test('MEMBER cannot open /contents', () => {
  window.localStorage.setItem('gdg-pau-session', JSON.stringify({ token: 't', user: { id: 'm1', fullName: 'Üye', role: 'MEMBER' } }))
  render(<App />, { route: '/contents' })
  expect(screen.getByText(/ORGANIZER veya ADMIN yetkisi gerekiyor/)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'İçerikler' })).not.toBeInTheDocument()
  expect(api.getAdminEvents).not.toHaveBeenCalled()
})
