import { beforeEach, describe, expect, it } from 'vitest'
import { clearCachedAccount, readCachedAccount, saveCachedAccount, CACHED_ACCOUNT_KEY, CACHED_ACCOUNT_MAX_AGE_MS } from './cachedAccount'

const profile = {
  id: 'u1', first_name: 'Sam', last_name: 'Lee', email: 'sam@example.test',
  phone: '555-0100', address_line1: '1 Example Way', avatar_url: 'https://example.test/a.png', platform_moderator: true,
} as any
const orgs = [{
  user_id: 'u1', organization_id: 'o1', role: 'Admin', joined_at: '2026-01-01',
  organization: { id: 'o1', name: 'Example Org', roles: ['Production'], claimed: true, phone_number: '555-0101', address_line1: '2 Example Way', allowed_domains: 'example.test' },
}] as any

beforeEach(() => localStorage.clear())

// Offline reload shows the last saved account (#634). Roles from it only gate the screens: writes are queued and the server
// decides when they are sent.
describe('the saved account for an offline reload', () => {
  it('gives back what was saved, for the same person', () => {
    saveCachedAccount('u1', profile, orgs, 1000)
    const got = readCachedAccount('u1', 2000)!
    expect(got.profile).toEqual(expect.objectContaining({ id: 'u1', first_name: 'Sam', last_name: 'Lee' }))
    expect(got.organizations[0]).toEqual(expect.objectContaining({ organization_id: 'o1', role: 'Admin' }))
    expect(got.organizations[0].organization).toEqual(expect.objectContaining({ id: 'o1', name: 'Example Org' }))
  })

  it('keeps only what the Home needs: no email, phone, address, domains or tokens', () => {
    saveCachedAccount('u1', profile, orgs, 1000)
    const raw = localStorage.getItem(CACHED_ACCOUNT_KEY)!
    for (const unwanted of ['sam@example.test', 'email', '555-0100', '555-0101', '1 Example Way', '2 Example Way', 'example.test/a.png', 'allowed_domains', 'token']) {
      expect(raw).not.toContain(unwanted)
    }
  })

  it('is ignored for a different person than the stored session\'s', () => {
    saveCachedAccount('u1', profile, orgs, 1000)
    expect(readCachedAccount('u2', 2000)).toBeNull()
  })

  it('is ignored once it is older than 14 days', () => {
    saveCachedAccount('u1', profile, orgs, 0)
    expect(readCachedAccount('u1', CACHED_ACCOUNT_MAX_AGE_MS)).not.toBeNull()
    expect(readCachedAccount('u1', CACHED_ACCOUNT_MAX_AGE_MS + 1)).toBeNull()
    expect(CACHED_ACCOUNT_MAX_AGE_MS).toBe(14 * 24 * 3600_000)
  })

  it('is ignored when it is damaged or missing, and clears', () => {
    expect(readCachedAccount('u1', 1)).toBeNull()
    localStorage.setItem(CACHED_ACCOUNT_KEY, '{nope')
    expect(readCachedAccount('u1', 1)).toBeNull()
    saveCachedAccount('u1', profile, orgs, 1000)
    clearCachedAccount()
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull()
  })

  it('does not save an empty account', () => {
    saveCachedAccount('u1', null as any, orgs, 1000)
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull()
  })
})
