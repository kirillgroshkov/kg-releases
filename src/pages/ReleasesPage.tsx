import { mdiChevronDown, mdiEyeOff, mdiStar, mdiStarOutline } from '@mdi/js'
import { localTime } from '@naturalcycles/js-lib/datetime'
import type { LocalTime } from '@naturalcycles/js-lib/datetime'
import type { IsoDate } from '@naturalcycles/js-lib/types'
import type { JSX } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { Icon } from '#src/components/Icon.jsx'
import { timeHM, unixtimePretty } from '#src/filters/filters.js'
import {
  closeUnstarDialog,
  dayLoading,
  days,
  groupsByDay,
  loadMore,
  reload,
  repoInListClick,
  setFeedOptions,
  unstarClick,
  unstarConfirm,
  unstarDialog,
} from '#src/pages/releasesLoader.js'
import type { ReleaseGroup } from '#src/pages/releasesLoader.js'
import { isCanonicalSemverTag } from '#src/srv/model.js'
import type { Release } from '#src/srv/model.js'
import {
  dismissScanningResumed,
  favoriteRepoSet,
  hiddenRepoSet,
  releasesCount,
  showScanningResumed,
  store,
} from '#src/store.js'

export function ReleasesPage(): JSX.Element {
  useEffect(() => {
    void reload()
  }, [])

  useEffect(() => {
    // Auto-reload when the tab becomes visible again, at most once a minute
    let lastAutoReload: LocalTime | undefined
    const onVisibilityChange = (): void => {
      if (document.visibilityState !== 'visible') return
      if (lastAutoReload?.isYoungerThan(1, 'minute')) return
      lastAutoReload = localTime.now()
      void reload()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  return (
    <div class="container releases">
      {showScanningResumed.value && <ScanningResumedNotice />}

      <Stats />

      <FeedOptionsPanel />

      <div class="rows">
        {days.value.map(day => (
          <Day key={day} day={day} />
        ))}

        {!dayLoading.value && !releasesCount.value && <EmptyState />}

        <LoadMore />
      </div>

      <UnstarDialog />
    </div>
  )
}

function ScanningResumedNotice(): JSX.Element {
  return (
    <div class="notice" role="status">
      <div class="notice-title">Welcome back!</div>
      Scanning of your starred repos was paused while you were away (no visits in 30+ days). It is
      now resumed: missed releases will show up here within minutes.
      <button type="button" class="btn-icon" aria-label="Dismiss" onClick={dismissScanningResumed}>
        ×
      </button>
    </div>
  )
}

function Stats(): JSX.Element {
  const stats = [
    `Last updated: ${unixtimePretty(store.releasesUpdaterLastFinished.value)}`,
    `Starred repos: ${store.userFM.value.starredReposCount ?? ''}`,
  ].join('\n')

  return (
    <div class="stats-row">
      <pre class="stats">{stats}</pre>
      <button
        type="button"
        class="btn btn-primary btn-lg"
        disabled={store.ghostMode.value}
        onClick={() => void reload()}
      >
        Reload
      </button>
    </div>
  )
}

/**
 * Collapsed by default, so that more options can be added later without cluttering the feed.
 */
function FeedOptionsPanel(): JSX.Element {
  const { showHidden, semverOnly } = store.feedOptions.value

  return (
    <details class="feed-options">
      <summary>
        Feed options
        <Icon path={mdiChevronDown} class="chev" />
      </summary>
      <div class="feed-options-body">
        <label class="check">
          <input
            type="checkbox"
            checked={!!semverOnly}
            onChange={e => setFeedOptions({ semverOnly: e.currentTarget.checked })}
          />{' '}
          <span>
            Only semver releases
            <span class="hint">1.2.3, v1.2, pkg@1.2.3; no nightlies, pre-releases or hashes</span>
          </span>
        </label>

        <label class="check">
          <input
            type="checkbox"
            checked={!!showHidden}
            onChange={e => setFeedOptions({ showHidden: e.currentTarget.checked })}
          />{' '}
          Show hidden releases
        </label>

        <HiddenRepos />
      </div>
    </details>
  )
}

/**
 * The place to unhide a repo, also the ones that have no releases in the feed.
 */
function HiddenRepos(): JSX.Element {
  // undefined until init() returns
  const repos = store.userFM.value.hiddenRepos

  if (!repos?.length) {
    return (
      <p class="hint">
        No hidden repos. Use "hide" on a release to hide its repo: it stays starred on GitHub, but
        its releases are skipped here and in emails.
      </p>
    )
  }

  return (
    <>
      <div class="hint">Hidden repos ({repos.length})</div>
      <ul class="hidden-repos">
        {repos.toSorted().map(repo => (
          <li key={repo}>
            <a href={`https://github.com/${repo}`} target="_blank" rel="noopener">
              {repo}
            </a>
            <button
              type="button"
              class="btn"
              onClick={() => void repoInListClick('hidden', repo, false)}
            >
              unhide
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

interface DayProps {
  day: IsoDate
}

function Day(props: DayProps): JSX.Element | null {
  const { day } = props
  const groups = groupsByDay.value[day]
  if (!groups?.length) return null

  return (
    <section>
      <h2 class="day">{day}</h2>
      {groups.map(g =>
        // Ungrouped: single release from this repo. Grouped: multiple releases from this repo
        g.releases.length === 1 ? (
          <ReleaseRow key={g.repo} r={g.releases[0]!} />
        ) : (
          <GroupRow key={g.repo} group={g} />
        ),
      )}
    </section>
  )
}

interface ReleaseRowProps {
  r: Release
  child?: boolean
}

function ReleaseRow(props: ReleaseRowProps): JSX.Element {
  const { r, child = false } = props
  const repo = r.repoFullName
  const fav = favoriteRepoSet.value.has(repo)
  const hidden = hiddenRepoSet.value.has(repo)

  return (
    // Child rows are not marked as fav/hidden: their group row is
    <details class={child ? 'row child' : rowClass('row', fav, hidden)}>
      <summary>
        <img class="avatar" src={r.avatarUrl + '&s=80'} alt="" loading="lazy" />
        <div class="title">
          {!child && (
            <>
              <RepoName repo={repo} fav={fav} hidden={hidden} />
              <br />
            </>
          )}
          <Ver tagName={r.tagName} />
        </div>
        <div class="time">
          {timeHM(r.published)}
          <Icon path={mdiChevronDown} class="chev" />
        </div>
      </summary>
      <div class="body">
        <div class="actions">
          <a class="btn" href={releaseUrl(r)} target="_blank" rel="noopener">
            view on github
          </a>
          {/* Not disabled by ghostMode: these run in the background, see repoInListClick */}
          <button
            type="button"
            class="btn"
            onClick={() => void repoInListClick('favorite', repo, !fav)}
          >
            <Icon path={fav ? mdiStar : mdiStarOutline} class={fav ? 'mark fav-mark' : 'mark'} />
            {fav ? 'unfavorite' : 'favorite'}
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => void repoInListClick('hidden', repo, !hidden)}
          >
            {hidden ? 'unhide' : 'hide'}
          </button>
          <button type="button" class="btn" onClick={() => unstarClick(r.repoFullName)}>
            unstar
          </button>
        </div>

        {/* GitHub-rendered release notes, same trust level as the old v-html */}
        <div class="md" dangerouslySetInnerHTML={{ __html: r.descrHtml }} />
      </div>
    </details>
  )
}

interface GroupRowProps {
  group: ReleaseGroup
}

function GroupRow(props: GroupRowProps): JSX.Element {
  const { group } = props
  const { releases } = group
  const fav = favoriteRepoSet.value.has(group.repo)
  const hidden = hiddenRepoSet.value.has(group.repo)

  return (
    <details class={rowClass('row group', fav, hidden)}>
      <summary>
        <img class="avatar" src={group.avatarUrl + '&s=80'} alt="" loading="lazy" />
        <div class="title">
          <RepoName repo={group.repo} fav={fav} hidden={hidden} />
          <div class="group-tags">
            {releases.slice(0, releases.length > 3 ? 2 : 3).map(r => (
              <Ver key={r.id} tagName={r.tagName} />
            ))}
            {releases.length > 3 && <span class="ver">+{releases.length - 2} more</span>}
          </div>
        </div>
        <div class="time">
          {timeHM(group.latestPublished)}
          <Icon path={mdiChevronDown} class="chev" />
        </div>
      </summary>
      {/* Expanded group: individual releases */}
      {releases.map(r => (
        <ReleaseRow key={r.id} r={r} child />
      ))}
    </details>
  )
}

interface RepoNameProps {
  repo: string
  fav: boolean
  hidden: boolean
}

/**
 * Repo name, prefixed with a star if it's favorite, or a crossed eye if it's hidden
 * (hidden repos are in the feed only with feedOptions.showHidden).
 */
function RepoName(props: RepoNameProps): JSX.Element {
  const { repo, fav, hidden } = props

  return (
    <>
      {fav && <Icon path={mdiStar} class="mark fav-mark" />}
      {hidden && <Icon path={mdiEyeOff} class="mark" />}
      {repo}
    </>
  )
}

interface VerProps {
  tagName: string
}

/**
 * Release tag. Non-semver tags (see isCanonicalSemverTag) are marked subtly (and explained on hover):
 * they're what "Only semver releases" filters out, so the mark shows that the detection works.
 */
function Ver(props: VerProps): JSX.Element {
  const { tagName } = props

  if (isCanonicalSemverTag(tagName)) return <span class="ver">{tagName}</span>

  return (
    <span class="ver non-semver" title="Not semver: filtered out by “Only semver releases”">
      {tagName}
    </span>
  )
}

function EmptyState(): JSX.Element {
  return (
    <p class="empty">
      You have 0 releases in last 30 days. Either you have too few starred projects or maybe there's
      a glitch in the system, so check back in 10 minutes.
    </p>
  )
}

function LoadMore(): JSX.Element {
  const day = dayLoading.value

  return (
    <div class="load-more">
      {day ? (
        `loading ${day}...`
      ) : (
        <button type="button" class="btn btn-primary" onClick={() => void loadMore()}>
          Load more
        </button>
      )}
    </div>
  )
}

function UnstarDialog(): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const dialog = unstarDialog.value
  const open = !!dialog

  useEffect(() => {
    const el = ref.current!
    if (open) {
      // showModal() throws on an already open dialog
      if (!el.open) el.showModal()
    } else {
      el.close()
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      class="dialog"
      onClose={closeUnstarDialog}
      onClick={e => {
        // The dialog has no padding, so a click on the element itself is a backdrop click
        if (e.target === ref.current) closeUnstarDialog()
      }}
    >
      {dialog && (
        <div class="dialog-body">
          <h2>{dialog.needsPermission ? 'GitHub permission needed' : 'Unstar repo'}</h2>
          {dialog.needsPermission ? (
            <>
              <p>
                To unstar from here, Releases needs the <b>public_repo</b> permission on GitHub.
                GitHub has no narrower permission for stars, and <b>public_repo</b> grants much more
                than that:
              </p>
              <ul>
                <li>
                  Read <b>and write</b> access to all <b>public</b> repositories you have write
                  access to (yours and your organizations'): code, releases, settings, webhooks,
                  collaborators.
                </li>
                <li>No access to private repositories.</li>
                <li>
                  Organizations that restrict third-party apps stay blocked, unless an owner
                  approves.
                </li>
              </ul>
              <p>
                The token is stored encrypted on the Releases server and only used to unstar. You
                can revoke it anytime in GitHub → Settings → Applications.
              </p>
              <p>Not sure? Keep unstarring manually on GitHub instead, it's one click there.</p>
            </>
          ) : (
            <p>
              Unstar <b>{dialog.repoFullName}</b> on GitHub? Its releases will no longer show up
              here.
            </p>
          )}
          <div class="dialog-actions">
            <button type="button" class="btn" onClick={closeUnstarDialog}>
              Cancel
            </button>
            {dialog.needsPermission && (
              <a
                class="btn"
                href={`https://github.com/${dialog.repoFullName}`}
                target="_blank"
                rel="noopener"
                onClick={closeUnstarDialog}
              >
                Unstar on GitHub
              </a>
            )}
            {/* Not disabled by ghostMode: unstarConfirm closes the dialog and runs in the background */}
            <button type="button" class="btn btn-primary" onClick={() => void unstarConfirm()}>
              {dialog.needsPermission ? 'Grant public_repo' : 'Unstar'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}

function releaseUrl(r: Release): string {
  return `https://github.com/${r.repoFullName}/releases/tag/${r.tagName || 'v' + r.v}`
}

function rowClass(base: string, fav: boolean, hidden: boolean): string {
  return base + (fav ? ' fav' : '') + (hidden ? ' hidden-repo' : '')
}
