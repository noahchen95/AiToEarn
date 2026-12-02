import { expect, test } from '@playwright/test'
import './register-assets'
// eslint-disable-next-line perfectionist/sort-imports -- Register asset placeholders before loading the API client.
import { apiGetMaterialList } from '@/api/materials/material.api'

test('drafts without media do not prevent other drafts from loading', async () => {
  const drafts = [
    { id: 'text-only', mediaList: [] },
    { id: 'with-image', mediaList: [{ type: 'img', url: 'draft-image.png' }] },
  ]
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ code: 0, data: { list: drafts, total: 2 } })
  try {
    const result = await apiGetMaterialList('draft-box', 1, 20)

    expect(result?.data.list).toEqual([
      drafts[0],
      { ...drafts[1], coverUrl: 'draft-image.png' },
    ])
  }
  finally {
    globalThis.fetch = originalFetch
  }
})
