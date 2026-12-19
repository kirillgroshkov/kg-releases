import { localDate } from '@naturalcycles/js-lib/datetime'
import type { IsoDate, UnixTimestamp } from '@naturalcycles/js-lib/types'
import { describe, expect, it } from 'vitest'
import { firstCompleteDay, groupReleases } from '#src/pages/releasesLoader.js'
import type { Release } from '#src/srv/model.js'

function release(
  repoFullName: string,
  tagName: string,
  published: number,
  avatarUrl?: string,
): Release {
  return {
    id: `${repoFullName}_${tagName}`,
    repoFullName,
    published: published as UnixTimestamp,
    v: tagName,
    tagName,
    descrHtml: '',
    author: 'a',
    avatarUrl,
  }
}

const d1 = '2026-10-25' as IsoDate
const d2 = '2026-10-24' as IsoDate
const d3 = '2026-10-23' as IsoDate

describe('groupReleases', () => {
  it('should group by repo in order of first appearance, latest release first in each group', () => {
    const byDay = {
      [d1]: [
        release('org/a', 'v3', 300, 'a.png'),
        release('org/b', 'v1', 250, 'b.png'),
        release('org/a', 'v2', 200, 'a.png'),
        release('org/a', 'v1', 100, 'a.png'),
      ],
      [d2]: [release('org/c', 'v1', 50)],
    }

    const groups = groupReleases([d1, d2, d3], byDay, new Set())

    expect(Object.keys(groups)).toEqual([d1, d2, d3])
    expect(groups[d1]!.map(g => g.repo)).toEqual(['org/a', 'org/b'])
    expect(groups[d1]![0]).toMatchObject({
      repo: 'org/a',
      avatarUrl: 'a.png',
      latestPublished: 300,
    })
    expect(groups[d1]![0]!.releases.map(r => r.tagName)).toEqual(['v3', 'v2', 'v1'])
    expect(groups[d1]![1]!.releases).toHaveLength(1)
    expect(groups[d2]![0]).toMatchObject({
      repo: 'org/c',
      avatarUrl: undefined,
      latestPublished: 50,
    })
  })

  it('should sort groups: favorites, then semver, then non-semver, newest first in each', () => {
    const byDay = {
      [d1]: [
        release('org/nightly', 'v1.0.0-nightly.1', 600),
        release('org/a', 'v1.2.0', 500),
        release('org/fav-nightly', 'abc123', 400),
        release('org/b', 'v2.0.0', 300),
        release('org/fav', 'v3.0.0', 200),
        release('org/mixed', 'v1.0.0-beta.1', 150),
        release('org/mixed', 'v0.9.0', 100),
      ],
    }

    const groups = groupReleases([d1], byDay, new Set(['org/fav', 'org/fav-nightly']))

    expect(groups[d1]!.map(g => [g.repo, g.nonSemver])).toEqual([
      // Favorites go first, even non-semver ones
      ['org/fav-nightly', true],
      ['org/fav', false],
      ['org/a', false],
      ['org/b', false],
      // A group is semver if any of its releases is
      ['org/mixed', false],
      ['org/nightly', true],
    ])
  })

  it('should produce empty groups for days without releases', () => {
    expect(groupReleases([d1, d2], { [d2]: [] }, new Set())).toEqual({ [d1]: [], [d2]: [] })
    expect(groupReleases([], {}, new Set())).toEqual({})
  })
})

describe('firstCompleteDay', () => {
  // Local midnight of d2 in a timezone `hours` behind UTC (negative east of UTC).
  // localDate.unix is the UTC midnight here, as tests run in UTC
  function localMidnight(hours: number): UnixTimestamp {
    return (localDate(d2).unix + hours * 3600) as UnixTimestamp
  }

  it('should skip the local day of dayLast only east of UTC, where it starts in the previous UTC day', () => {
    expect(firstCompleteDay(d2, localMidnight(-1))).toBe(d1) // UTC+1, e.g. Stockholm in winter
    expect(firstCompleteDay(d2, localMidnight(-9))).toBe(d1) // UTC+9, Tokyo
    expect(firstCompleteDay(d2, localMidnight(0))).toBe(d2) // UTC
    expect(firstCompleteDay(d2, localMidnight(5))).toBe(d2) // UTC-5, e.g. New York in winter
  })

  it('should use the local midnight by default (UTC in tests)', () => {
    expect(firstCompleteDay(d2)).toBe(d2)
  })
})
