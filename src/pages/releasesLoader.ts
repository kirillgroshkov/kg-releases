import { _sortBy } from '@naturalcycles/js-lib/array'
import { localDate, localTime } from '@naturalcycles/js-lib/datetime'
import type { LocalDate } from '@naturalcycles/js-lib/datetime'
import type { IsoDate, UnixTimestamp } from '@naturalcycles/js-lib/types'
import { computed, signal } from '@preact/signals'
import { withProgress } from '#src/decorators/decorators.js'
import { errorDialog, isGithubInsufficientScopeError } from '#src/error.js'
import { loginToUnstar } from '#src/srv/auth.service.js'
import { isCanonicalSemverTag } from '#src/srv/model.js'
import type { FeedOptions, Release, ReleasesByDay, RepoList } from '#src/srv/model.js'
import { releasesService } from '#src/srv/releases.service.js'
import {
  cleanAfterLastDay,
  releasesByDay,
  releasesLastDay,
  setRepoUnstarring,
  snapshotSortFavorites,
  sortFavoriteRepoSet,
  store,
} from '#src/store.js'

/**
 * Fetch logic of the Releases page (day-walking loader, grouping, unstar dialog state, feed options,
 * hide/favorite), as plain TS with module-level signals, so the page component only renders.
 */

export interface UnstarDialog {
  repoFullName: string
  /**
   * True if the `public_repo` scope needs to be granted first.
   */
  needsPermission: boolean
}

export interface ReleaseGroup {
  repo: string
  avatarUrl?: string
  latestPublished: UnixTimestamp
  /**
   * None of the releases has a canonical semver tag (see isCanonicalSemverTag): sorted after the
   * semver ones.
   */
  nonSemver: boolean
  releases: Release[]
}

export const maxReleases = signal(30)
export const dayFirst = signal<IsoDate>('' as IsoDate)
export const dayLast = signal<IsoDate | null>('' as IsoDate)
export const dayLoading = signal<IsoDate>('' as IsoDate)
export const dayMax = signal<IsoDate>('' as IsoDate)
export const loading = signal(false)
export const unstarDialog = signal<UnstarDialog | null>(null)

// const dayNext = computed((): IsoDate => {
//   if (!dayLast.value) return ''
//
//   return localDate(dayLast.value).subtract(1, 'day').toISODate()
// })

export const days = computed((): IsoDate[] => {
  if (!dayFirst.value || !dayLast.value) return []

  return localDate
    .range(firstCompleteDay(dayLast.value), dayFirst.value, '[]')
    .map(d => d.toISODate())
    .reverse()
})

export const groupsByDay = computed((): Record<IsoDate, ReleaseGroup[]> =>
  groupReleases(days.value, releasesByDay.value, sortFavoriteRepoSet.value),
)

/**
 * Options are applied client-side too (see feedReleases), so narrowing the feed is instant, and only
 * widening it needs a reload, to fetch what the Backend skipped (hidden or non-semver releases).
 */
export function setFeedOptions(patch: Partial<FeedOptions>): void {
  store.feedOptions.value = { ...store.feedOptions.value, ...patch }
  if (patch.showHidden || patch.semverOnly === false) void reload()
}

export async function reload(): Promise<void> {
  if (loading.value) return // don't start new request
  loading.value = true // a bit naive now
  await withProgress(async () => {
    // The only place (besides the first userFM) where the order of favorites is updated, see sortFavoriteRepoSet
    snapshotSortFavorites()
    maxReleases.value = 30
    const today = localDate.todayInUTC()
    const todayStr = today.toISODate()
    dayMax.value = today.minus(30, 'day').toISODate()
    dayFirst.value = todayStr
    dayLast.value = releasesLastDay.value || todayStr

    // await pDelay(1000) // give time for animations to finish
    dayLast.value = await loadDay(today, 0)
    dayLoading.value = '' as IsoDate
    // console.log('dayLast end: ' + this.dayLast)

    // cleanAfterLastDay
    cleanAfterLastDay(dayLast.value)
  })
  loading.value = false
}

export async function loadMore(): Promise<void> {
  const releasesCount = Object.keys(store.releases.value).length
  maxReleases.value = releasesCount + 30
  dayMax.value = localDate(dayMax.value).minus(30, 'day').toISODate()
  const dayNext = localDate(dayLast.value!).minus(1, 'day')
  dayLast.value = await loadDay(dayNext, releasesCount)
  dayLoading.value = '' as IsoDate
}

export function unstarClick(repoFullName: string): void {
  unstarDialog.value = { repoFullName, needsPermission: false }
}

export function closeUnstarDialog(): void {
  unstarDialog.value = null
}

/**
 * Closes the dialog right away. To grant the permission the page goes to GitHub, and the repo is
 * unstarred after the return (by main.tsx).
 */
export async function unstarConfirm(): Promise<void> {
  const { repoFullName, needsPermission } = unstarDialog.value!
  unstarDialog.value = null

  if (needsPermission) {
    loginToUnstar(repoFullName)
    return
  }

  await unstar(repoFullName)
}

/**
 * Unstars in the background (no ghostMode, so nothing is blocked):
 * the fetcher's topbar shows the progress, the repo's releases disappear from the list right away
 * (optimistically), and come back if it fails. Errors are shown with errorDialog.
 */
export async function unstar(repoFullName: string): Promise<void> {
  setRepoUnstarring(repoFullName, true)

  try {
    await releasesService.unstarRepo(repoFullName)
  } catch (err) {
    if (isGithubInsufficientScopeError(err)) {
      // Reopen the dialog, now asking to grant the permission (with a new click)
      unstarDialog.value = { repoFullName, needsPermission: true }
      return
    }
    errorDialog(err)
  } finally {
    // On success, unstarRepo has already removed the releases from the store
    setRepoUnstarring(repoFullName, false)
  }
}

/**
 * Hide/favorite (and back) is reversible, so there's no confirmation dialog. Like unstarConfirm, runs
 * in the background (no ghostMode): the fetcher's topbar shows the progress, the feed updates from the
 * returned userFM (e.g a hidden repo's releases disappear), errors are shown with errorDialog.
 */
export async function repoInListClick(
  list: RepoList,
  repoFullName: string,
  add: boolean,
): Promise<void> {
  try {
    await releasesService.setRepoInList(list, repoFullName, add)
  } catch (err) {
    errorDialog(err)
  }
}

/**
 * Groups each day's releases by repo, keeping the order of first appearance (releases within a day
 * are sorted newest first, so the first release of a group is also its latest).
 *
 * Then sorts each day's groups: favorite repos first, then semver, then non-semver, newest first
 * within each. Sorting within a day (not across the feed) keeps the scroll position on loadMore,
 * as it only adds days below.
 */
export function groupReleases(
  days: IsoDate[],
  byDay: ReleasesByDay,
  favorites: ReadonlySet<string>,
): Record<IsoDate, ReleaseGroup[]> {
  const result: Record<IsoDate, ReleaseGroup[]> = {}

  for (const day of days) {
    const releases = byDay[day] || []
    const repoMap: Record<string, Release[]> = {}

    for (const r of releases) {
      ;(repoMap[r.repoFullName] ||= []).push(r)
    }

    const groups = Object.entries(repoMap).map(([repo, groupReleases]) => ({
      repo,
      avatarUrl: groupReleases[0]!.avatarUrl,
      latestPublished: groupReleases[0]!.published,
      nonSemver: !groupReleases.some(r => isCanonicalSemverTag(r.tagName)),
      releases: groupReleases,
    }))

    // Stable sort, so groups of the same rank stay newest first
    result[day] = _sortBy(groups, g => groupRank(g, favorites), { mutate: true })
  }

  return result
}

function groupRank(group: ReleaseGroup, favorites: ReadonlySet<string>): number {
  if (favorites.has(group.repo)) return 0
  return group.nonSemver ? 2 : 1
}

/**
 * Releases are fetched by UTC days (see loadDay), but shown by local days. East of UTC a local day
 * starts before its UTC day, so the local day of dayLast misses its first hours until the next
 * loadMore. It's not shown until then, otherwise loadMore would add releases to it, sorted into the
 * middle of the day (see groupReleases), above the user's scroll position.
 * West of UTC the local day of dayLast is complete: it ends in the next UTC day, which is fetched.
 */
export function firstCompleteDay(
  dayLast: IsoDate,
  // Local midnight: localDate.unix is taken from a local Date, despite its docs (UTC midnight only
  // when TZ is UTC, like in tests). A param for tests, as TZ can't be changed in them
  localMidnight = localDate(dayLast).unix,
): IsoDate {
  const utcMidnight = localTime(localDate(dayLast).toDateInUTC()).unix
  return localMidnight < utcMidnight ? localDate(dayLast).plus(1, 'day').toISODate() : dayLast
}

async function loadDay(day: LocalDate, loaded: number): Promise<IsoDate> {
  const dayStr = day.toISODate()
  dayLoading.value = dayStr
  const nextDay = day.plus(1, 'day')
  const nextDayStr = nextDay.toISODate()
  // this.loading = 'loading...'
  // _this.dayLast = dayStr
  dayLast.value = releasesLastDay.value
  // console.log('dayLast: ' + this.dayLast)

  const { releases = [] } = await releasesService.fetchReleases(dayStr, nextDayStr)
  // this.loading = ''
  // const releasesCount = Object.keys(st().releases).length
  // console.log('loaded: ' + loaded)

  // `loaded` doesn't count this day yet, so one more day is fetched after reaching maxReleases:
  // east of UTC the last fetched day is incomplete, and is not shown (see firstCompleteDay)
  if (loaded < maxReleases.value && dayStr > dayMax.value) {
    const yesterday = day.minus(1, 'day')
    return await loadDay(yesterday, loaded + releases.length)
  }

  return dayStr
}
