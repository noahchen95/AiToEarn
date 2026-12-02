import { expect, test } from '@playwright/test'

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:6068'
const locale = '/zh-CN'
const notice = '此实例未启用网页登录，请联系部署管理员。'
const emailEnabled = process.env.ENABLE_EMAIL_LOGIN === 'true'

// Exercise the local app, never send real email or load third-party scripts.
test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    if (!route.request().url().startsWith(`${baseURL}/`))
      return route.abort()
    if (!route.request().url().startsWith(`${baseURL}/api/`))
      return route.continue()
    return route.fulfill({ json: { code: 0, data: [] } })
  })
})

test('standalone login shows only configured sign-in methods', async ({ page }) => {
  await page.goto(`${baseURL}${locale}/auth/login`)
  await expect(page.getByRole('heading', { name: '登录' })).toBeVisible()
  if (emailEnabled) {
    await expect(page.getByRole('button', { name: '发送验证码' })).toBeVisible()
    await expect(page.getByText(notice)).toHaveCount(0)
  }
  else {
    await expect(page.getByText(notice)).toBeVisible()
    await expect(page.getByRole('button', { name: '发送验证码' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '返回首页' })).toHaveAttribute('href', locale)
  }
})

test('protected page login explains why the visitor cannot continue', async ({ page }) => {
  await page.goto(`${baseURL}${locale}/accounts`)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  if (emailEnabled) {
    await expect(dialog.getByRole('button', { name: '发送验证码' })).toBeVisible()
  }
  else {
    await expect(dialog.getByText(notice)).toBeVisible()
    await expect(dialog.getByRole('button', { name: '发送验证码' })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(`${baseURL}${locale}`)
})

test('enabled mail form distinguishes an unsupported endpoint from a transient failure', async ({ page }) => {
  test.skip(!emailEnabled, 'Only applicable to deployments with email login enabled')
  let attempts = 0
  await page.route('**/api/login/mail', (route) => {
    attempts += 1
    if (attempts === 1)
      return route.abort()
    return route.fulfill({ json: { code: 404, message: 'Cannot POST /login/mail' } })
  })
  await page.goto(`${baseURL}${locale}/auth/login`)
  await page.getByRole('textbox', { name: '邮箱地址' }).fill('creator@example.test')
  await page.getByRole('button', { name: '发送验证码' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '验证码发送失败' })).toBeVisible()
  await page.getByRole('button', { name: '发送验证码' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '此实例的登录接口不可用，请联系部署管理员。' })).toBeVisible()
  expect(attempts).toBe(2)
})
