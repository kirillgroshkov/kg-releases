import { localDate } from '@naturalcycles/js-lib/datetime'
import type { IsoDate, UnixTimestamp } from '@naturalcycles/js-lib/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Release, UserFM } from '#src/srv/model.js'

// In-memory localStorage, stubbed before the store module is imported: the module reads it at
// import time, and the persistence effect writes to it on every change
const ls = new Map<string, string>()
const localStorageMock = {
  getItem: (k: string): string | null => ls.get(k) ?? null,
  setItem: (k: string, v: string): void => void ls.set(k, v),
  removeItem: (k: string): void => void ls.delete(k),
  clear: (): void => ls.clear(),
}
vi.stubGlobal('localStorage', localStorageMock)

const {
  store,
  addReleases,
  removeRepoReleases,
  setRepoUnstarring,
  cleanAfterLastDay,
  onBackendResponse,
  dismissScanningResumed,
  resetStore,
  releasesByDay,
  feedReleases,
  releasesLastDay,
  releasesCount,
  showScanningResumed,
  favoriteRepoSet,
  sortFavoriteRepoSet,
  snapshotSortFavorites,
} = await import('#src/store.js')

// `hour` is in UTC: localDate.unix is the 00:00:00 UTC of that day
function ts(isoDay: string, hour = 12): UnixTimestamp {
  return (localDate(isoDay as IsoDate).unix + hour * 3600) as UnixTimestamp
}

function release(id: string, repoFullName: string, published: UnixTimestamp): Release {
  return { id, repoFullName, published, v: '1.0.0', tagName: 'v1.0.0', descrHtml: '', author: 'a' }
}

const a1 = release('a_1', 'org/a', ts('2026-10-25', 10))
const a2 = release('a_2', 'org/a', ts('2026-10-25', 14))
const b1 = release('b_1', 'org/b', ts('2026-10-24'))
const c1 = release('c_1', 'org/c', ts('2026-10-20'))

const userFM: UserFM = {
  id: 'u1',
  username: 'user1',
  starredReposCount: 3,
  hiddenRepos: [],
  favoriteRepos: [],
  settings: {},
}

beforeEach(() => {
  // dev-lib's vitest config unstubs globals before each test
  vi.stubGlobal('localStorage', localStorageMock)
  ls.clear()
  resetStore()
})

describe('releases actions', () => {
  it('should merge by id in addReleases', () => {
    addReleases([a1, b1])
    addReleases([{ ...a1, tagName: 'v1.0.1' }, c1])
    expect(Object.keys(store.releases.value).sort()).toEqual(['a_1', 'b_1', 'c_1'])
    expect(store.releases.value['a_1']!.tagName).toBe('v1.0.1')
    expect(releasesCount.value).toBe(3)
  })

  it('should be a no-op when addReleases has no arguments', () => {
    addReleases()
    expect(store.releases.value).toEqual({})
  })

  it('should remove only that repo in removeRepoReleases', () => {
    addReleases([a1, a2, b1])
    removeRepoReleases('org/a')
    expect(Object.keys(store.releases.value)).toEqual(['b_1'])
  })

  it('should keep releases with day >= lastDay in cleanAfterLastDay', () => {
    addReleases([a1, b1, c1])
    cleanAfterLastDay('2026-10-24')
    expect(Object.keys(store.releases.value).sort()).toEqual(['a_1', 'b_1'])
  })
})

describe('derived values', () => {
  it('should group releasesByDay by day, newest first within each day', () => {
    addReleases([a1, b1, a2])
    expect(Object.keys(releasesByDay.value).sort()).toEqual(['2026-10-24', '2026-10-25'])
    expect(releasesByDay.value['2026-10-25' as IsoDate]!.map(r => r.id)).toEqual(['a_2', 'a_1'])
  })

  it('should return the earliest day as releasesLastDay, or null when empty', () => {
    expect(releasesLastDay.value).toBeNull()
    addReleases([a1, c1, b1])
    expect(releasesLastDay.value).toBe('2026-10-20')
  })

  it('should show scanningResumed until dismissed', () => {
    expect(showScanningResumed.value).toBe(false)
    onBackendResponse({ scanningResumedAt: ts('2026-10-01') })
    expect(showScanningResumed.value).toBe(true)
    dismissScanningResumed()
    expect(showScanningResumed.value).toBe(false)
  })

  it('should apply only the fields present in onBackendResponse', () => {
    onBackendResponse({ releasesUpdaterLastFinished: ts('2026-10-25') })
    expect(store.releasesUpdaterLastFinished.value).toBe(ts('2026-10-25'))
    expect(store.userFM.value).toEqual({ settings: {} })
    onBackendResponse()
    expect(store.releasesUpdaterLastFinished.value).toBe(ts('2026-10-25'))
  })
})

describe('hidden repos', () => {
  it('should filter hidden repos out of the feed, unless showHidden', () => {
    addReleases([a1, a2, b1])
    expect(feedReleases.value).toHaveLength(3)

    onBackendResponse({ userFM: { ...userFM, hiddenRepos: ['org/a'] } })
    expect(feedReleases.value.map(r => r.id)).toEqual(['b_1'])
    expect(releasesCount.value).toBe(1)
    expect(Object.keys(releasesByDay.value)).toEqual(['2026-10-24'])
    // Still in the store, so turning showHidden on shows them right away
    expect(Object.keys(store.releases.value)).toHaveLength(3)

    store.feedOptions.value = { showHidden: true }
    expect(feedReleases.value.map(r => r.id).sort()).toEqual(['a_1', 'a_2', 'b_1'])
    expect(releasesCount.value).toBe(3)
  })

  it('should filter out non-semver releases with semverOnly, together with hidden repos', () => {
    const nightly = { ...b1, id: 'b_2', tagName: 'v0.0.0-0.nightly.2026.11.08' }
    addReleases([a1, b1, nightly, { ...c1, tagName: 'router-utils@1.163.0' }])
    expect(feedReleases.value).toHaveLength(4)

    store.feedOptions.value = { semverOnly: true }
    expect(feedReleases.value.map(r => r.id).sort()).toEqual(['a_1', 'b_1', 'c_1'])

    onBackendResponse({ userFM: { ...userFM, hiddenRepos: ['org/a'] } })
    expect(feedReleases.value.map(r => r.id).sort()).toEqual(['b_1', 'c_1'])

    store.feedOptions.value = { semverOnly: true, showHidden: true }
    expect(feedReleases.value.map(r => r.id).sort()).toEqual(['a_1', 'b_1', 'c_1'])
  })

  it('should reset feedOptions in resetStore', () => {
    store.feedOptions.value = { showHidden: true }
    resetStore()
    expect(store.feedOptions.value).toEqual({})
  })
})

describe('favorites sort snapshot', () => {
  it('should take the snapshot from the first userFM and on snapshotSortFavorites only', () => {
    onBackendResponse({ userFM: { ...userFM, favoriteRepos: ['org/a'] } })
    expect([...sortFavoriteRepoSet.value]).toEqual(['org/a'])

    // (Un)favoriting returns a new userFM: marked right away, but the feed order stays
    onBackendResponse({ userFM: { ...userFM, favoriteRepos: ['org/a', 'org/b'] } })
    expect([...favoriteRepoSet.value]).toEqual(['org/a', 'org/b'])
    expect([...sortFavoriteRepoSet.value]).toEqual(['org/a'])

    // Reload
    snapshotSortFavorites()
    expect([...sortFavoriteRepoSet.value]).toEqual(['org/a', 'org/b'])

    // Logout and login again: the first userFM takes the snapshot again
    resetStore()
    expect(sortFavoriteRepoSet.value.size).toBe(0)
    onBackendResponse({ userFM: { ...userFM, favoriteRepos: ['org/c'] } })
    expect([...sortFavoriteRepoSet.value]).toEqual(['org/c'])
  })
})

describe('unstarring repos', () => {
  it('should hide releases of repos being unstarred from the feed, keeping them in the store', () => {
    addReleases([a1, a2, b1])
    setRepoUnstarring('org/a', true)
    expect(feedReleases.value.map(r => r.id)).toEqual(['b_1'])
    expect(releasesCount.value).toBe(1)
    expect(Object.keys(store.releases.value)).toHaveLength(3)

    // Unstar failed: releases come back
    setRepoUnstarring('org/a', false)
    expect(feedReleases.value.map(r => r.id).sort()).toEqual(['a_1', 'a_2', 'b_1'])
  })

  it('should not persist unstarringRepos, and reset it in resetStore', () => {
    store.counter.value = 7
    const before = ls.get('state')
    setRepoUnstarring('org/a', true)
    expect(ls.get('state')).toBe(before)

    resetStore()
    expect(store.unstarringRepos.value.size).toBe(0)
  })
})

describe('persistence', () => {
  it('should write exactly the persisted keys under "state"', () => {
    store.counter.value = 5
    const persisted = JSON.parse(ls.get('state')!)
    expect(Object.keys(persisted)).toEqual([
      'counter',
      'releases',
      'starredRepos',
      'user',
      'feedOptions',
    ])
    expect(persisted.counter).toBe(5)

    store.feedOptions.value = { showHidden: true }
    expect(JSON.parse(ls.get('state')!).feedOptions).toEqual({ showHidden: true })

    dismissScanningResumed()
    expect(Object.keys(JSON.parse(ls.get('state')!))).toEqual([
      'counter',
      'releases',
      'starredRepos',
      'user',
      'feedOptions',
      'scanningResumedDismissedAt',
    ])
  })

  it('should not write when non-persisted fields change', () => {
    store.counter.value = 7
    const before = ls.get('state')
    store.ghostMode.value = true
    store.userFM.value = { settings: {} } as any
    expect(ls.get('state')).toBe(before)
  })
})
