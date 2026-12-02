import type { Page, Route } from '@playwright/test'
import { expect, test } from '@playwright/test'

// Start Next.js with NEXT_PUBLIC_API_URL=/api before running this spec.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:6068'
const createdAt = '2026-01-01T00:00:00.000Z'

function task(id: string, title: string) {
  return { id, title, status: 'completed', createdAt, updatedAt: createdAt }
}

function taskList(id: string, title: string) {
  return { code: 0, data: { list: [task(id, title)], total: 1 } }
}

function gate() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { promise, release }
}

function taskHistoryRoute(page: Page, handler: (route: Route, query: URLSearchParams) => Promise<void>) {
  return page.route('**/api/agent/tasks?*', async (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('pageSize') !== '16') {
      await route.fallback()
      return
    }
    await handler(route, query)
  })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('User', JSON.stringify({ state: { token: 'e2e-fixture', creditsBalance: 100 }, version: 0 }))
  })
  // Keep fixtures local; no account credentials or live API calls are needed.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) {
      await route.abort()
    }
    else if (url.pathname.startsWith('/api/')) {
      await route.fulfill({ json: { code: 0, data: null } })
    }
    else {
      await route.continue()
    }
  })
})

test('empty generated assets opens the AI Social composer', async ({ page }) => {
  await page.route('**/api/ai/assets?*', route => route.fulfill({ json: { code: 0, data: { list: [], total: 0 } } }))
  await page.goto(`${baseURL}/en/agent-assets`)
  await expect(page.getByRole('heading', { name: 'No AI Generated Assets' })).toBeVisible()
  await page.getByRole('link', { name: 'Start Chat', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/ai-social$/)
  await expect(page.getByRole('heading', { name: 'Your AI Growth Operator' })).toBeVisible()
})

test('AI Social returns to the composer when the workspace is scrolled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${baseURL}/en/ai-social`)
  await expect(page.getByRole('heading', { name: 'Your AI Growth Operator' })).toBeVisible()
  const mainContent = page.locator('#main-content')
  const backToTop = page.getByRole('button', { name: 'Back to top', exact: true })
  await mainContent.evaluate((element) => { element.scrollTop = 700 })
  await expect(backToTop).toHaveCSS('opacity', '1')
  await backToTop.press('Enter')
  await expect.poll(() => mainContent.evaluate(element => element.scrollTop)).toBe(0)
  await expect(backToTop).toBeHidden()
})

test('task history combines typed search with favorites before the debounce fires', async ({ page }) => {
  await taskHistoryRoute(page, async (route, query) => {
    const favorite = query.get('favoriteOnly') === 'true'
    await route.fulfill({ json: favorite ? taskList('favorite', 'Favorite campaign') : taskList('all', 'All campaigns') })
  })
  await page.goto(`${baseURL}/en/tasks-history`)
  await expect(page.getByText('All campaigns', { exact: true })).toBeVisible()
  const search = page.getByPlaceholder('Search tasks...')
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  await search.fill('campaign')
  const favoriteRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === '/api/agent/tasks' && url.searchParams.get('keyword') === 'campaign' && url.searchParams.get('favoriteOnly') === 'true'
  })
  await page.getByRole('button', { name: 'My Favorites', exact: true }).press('Enter')
  await favoriteRequest
  await expect(page.getByText('Favorite campaign', { exact: true })).toBeVisible()
  const staleRequests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/agent/tasks' && url.searchParams.get('keyword') === 'campaign' && !url.searchParams.has('favoriteOnly')) {
      staleRequests.push(request.url())
    }
  })
  await page.clock.runFor(600)
  await page.clock.resume()
  // A stale request would replace the favorites with the unfiltered fixture.
  await expect(page.getByText('All campaigns', { exact: true })).toHaveCount(0)
  expect(staleRequests).toEqual([])
  await expect(page.getByText('Favorite campaign', { exact: true })).toBeVisible()
})

test('task history ignores an older search that finishes after the latest search', async ({ page }) => {
  const olderStarted = gate()
  const releaseOlder = gate()
  await taskHistoryRoute(page, async (route, query) => {
    switch (query.get('keyword')) {
      case 'older':
        olderStarted.release()
        await releaseOlder.promise
        await route.fulfill({ json: taskList('older', 'Older result') })
        break
      case 'latest':
        await route.fulfill({ json: taskList('latest', 'Latest result') })
        break
      default:
        await route.fulfill({ json: taskList('initial', 'Initial result') })
    }
  })

  await page.goto(`${baseURL}/en/tasks-history`)
  await expect(page.getByText('Initial result', { exact: true })).toBeVisible()
  const search = page.getByPlaceholder('Search tasks...')
  await search.fill('older')
  await olderStarted.promise
  const olderResponsePromise = page.waitForResponse(response => new URL(response.url()).searchParams.get('keyword') === 'older')
  try {
    await search.fill('latest')
    await expect(page.getByText('Latest result', { exact: true })).toBeVisible()
  }
  finally {
    releaseOlder.release()
  }
  const olderResponse = await olderResponsePromise
  await olderResponse.finished()
  // Let the browser process the response and the ensuing React update.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByText('Latest result', { exact: true })).toBeVisible()
  await expect(page.getByText('Older result', { exact: true })).toHaveCount(0)
})

test('chat rolls back a rejected favorite operation and allows retry', async ({ page }) => {
  await page.route('**/api/agent/tasks/test-chat', route => route.fulfill({ json: { code: 0, data: task('test-chat', 'Chat to favorite') } }))
  let attempts = 0
  await page.route('**/api/agent/tasks/test-chat/favorite', async (route) => {
    expect(route.request().method()).toBe('POST')
    attempts++
    await route.fulfill({ json: attempts === 1 ? { code: 500, message: 'Favorite failed', data: null } : { code: 0 } })
  })
  await page.goto(`${baseURL}/en/chat/test-chat`)
  await expect(page.getByRole('heading', { name: 'Chat to favorite' })).toBeVisible()
  const favorite = page.getByRole('button', { name: 'Favorite', exact: true })
  const unfavorite = page.getByRole('button', { name: 'Unfavorite', exact: true })
  const rejected = page.waitForResponse('**/api/agent/tasks/test-chat/favorite')
  await favorite.click()
  await rejected
  await expect(favorite).toBeEnabled()
  expect(attempts).toBe(1)
  await page.getByRole('button', { name: 'Close notification' }).click()
  await favorite.click()
  await expect(unfavorite).toBeEnabled()
  expect(attempts).toBe(2)
})
