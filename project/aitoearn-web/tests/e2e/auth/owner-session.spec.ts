import { expect, test } from '@playwright/test'

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:6069'
const ownerMode = process.env.OWNER_SESSION_MODE === 'true'

// The local test sets the header the gateway would supply. It does not exercise the gateway.
test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin)
      return route.abort()
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { code: 401 } })
    return route.continue()
  })
})

test('owner mode without verification ignores stored and auto-login credentials', async ({ page }) => {
  test.skip(!ownerMode, 'Requires the local web server in owner mode')
  await page.addInitScript(() => {
    localStorage.setItem('User', JSON.stringify({ state: { token: 'stale-fixture', userInfo: { name: 'Stale profile' } }, version: 0 }))
  })
  const apiAuthorization: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/') && request.headers().authorization)
      apiAuthorization.push(request.headers().authorization)
  })

  const response = await page.goto(`${baseURL}/en/accounts`)
  const html = await response!.text()
  expect(html).not.toContain('legacy-test-fixture')
  expect(html).not.toContain('r.wdfl.co/rw.js')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Web sign-in is not enabled on this instance. Contact your administrator.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Send Code' })).toHaveCount(0)
  await expect(page.getByTestId('sidebar-user-trigger')).toHaveCount(0)
  expect(apiAuthorization).toEqual([])
  const storedUser = await page.evaluate(() => localStorage.getItem('User'))
  expect(storedUser).not.toContain('stale-fixture')
  expect(storedUser).not.toContain('Stale profile')
})

test('verified owner uses the gateway API and can open gateway sign-out', async ({ page }) => {
  test.skip(!ownerMode, 'Requires the local web server in owner mode')
  await page.route(`${baseURL}/en/accounts`, route => route.continue({
    headers: { ...route.request().headers(), 'x-aitoearn-owner-session': '1' },
  }))
  await page.route('**/api/user/mine', async (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization')
    expect(route.request().headers()).not.toHaveProperty('x-aitoearn-owner-session')
    await route.fulfill({ json: { code: 0, data: { id: 'owner-id', name: 'Verified owner' } } })
  })
  await page.route('**/api/v2/channels/accounts', async (route) => {
    expect(route.request().headers()).not.toHaveProperty('authorization')
    await route.fulfill({ json: { code: 0, data: { list: [], total: 0 } } })
  })
  await page.route(`${baseURL}/owner/signout`, async (route) => {
    expect(route.request().method()).toBe('GET')
    await route.fulfill({ body: 'Confirm sign-out' })
  })

  await page.goto(`${baseURL}/en/accounts`)
  const profile = page.getByTestId('sidebar-user-trigger')
  await expect(profile).toContainText('Verified owner')
  await expect(page.getByTestId('sidebar-config-manager')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('User') ?? 'null')?.state)).toEqual({ sidebarCollapsed: false })
  await profile.click()
  const signOut = page.getByRole('link', { name: 'Sign out' })
  await expect(signOut).toHaveAttribute('href', '/owner/signout')
  await signOut.click()
  await expect(page).toHaveURL(`${baseURL}/owner/signout`)
})

test('owner mode reports business errors without linking to server configuration', async ({ page }) => {
  test.skip(!ownerMode, 'Requires the local web server in owner mode')
  await page.route(`${baseURL}/en/accounts`, route => route.continue({
    headers: { ...route.request().headers(), 'x-aitoearn-owner-session': '1' },
  }))
  await page.route('**/api/user/mine', route => route.fulfill({
    json: { code: 0, data: { id: 'owner-id', name: 'Verified owner' } },
  }))
  await page.route('**/api/v2/channels/accounts', route => route.fulfill({
    json: { code: 500, message: 'Fixture: channel list unavailable' },
  }))

  await page.goto(`${baseURL}/en/accounts`)
  const warning = page.getByRole('status').filter({ hasText: 'Fixture: channel list unavailable' })
  await expect(warning).toBeVisible()
  await expect(warning.getByRole('button')).toHaveCount(1)
  await expect(warning.getByRole('button', { name: 'Close notification' })).toBeVisible()
})
