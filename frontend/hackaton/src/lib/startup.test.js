import { describe, expect, it } from 'vitest'
import { needsEventData } from './startup.js'

describe('needsEventData', () => {
  it.each(['/hackathon/juri/abc', '/hackathon/Juri/abc', '/hackathon/admin/juri', '/hackathon/admin/juri/'])('%s etkinlik verisini beklemez', (path) => {
    expect(needsEventData(path)).toBe(false)
  })
  it.each(['/hackathon/', '/hackathon', '/hackathon/kayit', '/hackathon/admin', '/hackathon/admin/juriler', '/hackathon/juri'])('%s etkinlik verisini bekler', (path) => {
    expect(needsEventData(path)).toBe(true)
  })
})
