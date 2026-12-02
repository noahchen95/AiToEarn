import { expect, test } from '@playwright/test'
import './register-assets'
// eslint-disable-next-line perfectionist/sort-imports -- Register asset placeholders before loading the store.
import { PublishStatus } from '@/api/platforms/publish.constants'
import { useCalendarTiming } from '@/app/[lng]/accounts/components/CalendarTiming/useCalendarTiming'

const firstWeek: [Date, Date] = [new Date(2026, 6, 6), new Date(2026, 6, 12)]
const secondWeek: [Date, Date] = [new Date(2026, 6, 13), new Date(2026, 6, 19)]

function records(id: string, publishTime: Date) {
  return Response.json({ code: 0, data: { records: [{ id, publishTime, status: PublishStatus.UNPUBLISH }] } })
}

test('a late response from the previous week cannot overwrite the current calendar', async () => {
  const previous = Promise.withResolvers<Response>()
  const current = Promise.withResolvers<Response>()
  const originalFetch = globalThis.fetch
  const requests = [previous, current]
  globalThis.fetch = () => requests.shift()!.promise
  try {
    const firstQuery = useCalendarTiming.getState().getPubRecord({ dateRange: firstWeek })
    const secondQuery = useCalendarTiming.getState().getPubRecord({ dateRange: secondWeek })
    current.resolve(records('current', secondWeek[0]))
    await secondQuery
    previous.resolve(records('stale', firstWeek[0]))
    await firstQuery

    const ids = [...useCalendarTiming.getState().recordMap.values()].flat().map(record => record.id)
    expect(ids).toEqual(['current'])
  }
  finally {
    globalThis.fetch = originalFetch
    useCalendarTiming.getState().clear()
  }
})
