import { _Memo } from '@naturalcycles/js-lib/decorators'
import { _filterFalsyValues } from '@naturalcycles/js-lib/object'
import { setSentryUser } from '#src/error.js'
import { api } from '#src/srv/api.service.js'
import type { BackendResponse, Release, Repo, RepoList, UserSettings } from '#src/srv/model.js'
import { addReleases, clearUser, onBackendResponse, removeRepoReleases, store } from '#src/store.js'

class ReleasesService {
  async fetchReleases(minIncl: string, maxExcl = ''): Promise<BackendResponse> {
    // console.log(`fetchReleases [${minIncl}; ${maxExcl})`)

    const { releases } = await api.get<BackendResponse>(``, {
      searchParams: {
        minIncl,
        maxExcl,
        // Only non-default options, e.g `showHidden=true`
        ..._filterFalsyValues(store.feedOptions.value),
      },
    })

    addReleases(releases)

    return {
      releases,
    }
  }

  async fetchRepos(): Promise<void> {
    const starredRepos = await api.get<Repo[]>('repos')

    store.starredRepos.value = starredRepos
  }

  async getReleasesByRepo(repoFullName: string): Promise<Release[]> {
    return await api.get<Release[]>(`repos/${repoFullName}/releases`)
  }

  async fetchReleasesByRepo(repoFullName: string): Promise<Release[]> {
    return await api.get<Release[]>(`repos/${repoFullName}/releases/fetch`)
  }

  /**
   * Logs out this browser only. The cookie is HttpOnly, so only the Backend can remove it.
   */
  async logout(): Promise<void> {
    await api.post(`auth/logout`)

    clearUser()
    setSentryUser({})
  }

  async saveUserSettings(json: UserSettings): Promise<BackendResponse> {
    const br = await api.put<BackendResponse>(`userSettings`, {
      json,
    })

    onBackendResponse(br)

    return br
  }

  /**
   * Unstars the repo on GitHub (for real).
   * Throws error with code GITHUB_INSUFFICIENT_SCOPE, if loginToUnstar is needed first.
   */
  async unstarRepo(repoFullName: string): Promise<BackendResponse> {
    const br = await api.delete<BackendResponse>(`starred/${repoFullName}`)

    onBackendResponse(br)
    removeRepoReleases(repoFullName)

    return br
  }

  /**
   * Adds the repo to (or removes from) user's hidden or favorite repos (a repo can't be both).
   * The repo stays starred on GitHub. Idempotent.
   */
  async setRepoInList(
    list: RepoList,
    repoFullName: string,
    add: boolean,
  ): Promise<BackendResponse> {
    const url = `${list}/${repoFullName}`
    const br = add ? await api.put<BackendResponse>(url) : await api.delete<BackendResponse>(url)

    onBackendResponse(br)

    return br
  }

  @_Memo()
  async init(): Promise<BackendResponse> {
    const br = await api.get<BackendResponse>(`init`)

    onBackendResponse(br)
    const { id, username } = store.userFM.value
    setSentryUser({ id, username })

    return br
  }
}

export const releasesService = new ReleasesService()
