# Web workflow regression tests

Install the lockfile dependencies and test browser with `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium` in `project/aitoearn-web`.

Run a local frontend with browser requests directed to the same origin:

```sh
ENABLE_EMAIL_LOGIN=true NEXT_PUBLIC_API_URL=/api pnpm dev --hostname 127.0.0.1 --port 6068
```

In another shell, run the full suite:

```sh
ENABLE_EMAIL_LOGIN=true PLAYWRIGHT_BASE_URL=http://127.0.0.1:6068 pnpm exec playwright test --workers=2
```

To check the default self-hosted sign-in experience, stop the local server, start it again without `ENABLE_EMAIL_LOGIN` or `GOOGLE_LOGIN_CLIENT_ID`, then run `pnpm exec playwright test tests/e2e/auth/login-availability.spec.ts --workers=1`. The email submission case is skipped when email is not enabled. Do not point these tests at a shared deployment: the browser cases use fixture responses and disposable browser state; they do not verify real mail delivery, OAuth, AI providers, or social publishing.
