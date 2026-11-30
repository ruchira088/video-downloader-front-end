import { beforeEach, describe, expect, test, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { countDownloads, useDownloadCounts } from "~/components/navigator/useDownloadCounts"
import {
  fetchScheduledVideos,
  scheduledVideoDownloadStream,
  StreamConnection
} from "~/services/scheduling/SchedulingService"
import { SchedulingStatus } from "~/models/SchedulingStatus"
import type { ScheduledVideoDownload } from "~/models/ScheduledVideoDownload"
import { buildScheduledVideoDownload } from "../fixtures"

vi.mock("~/services/scheduling/SchedulingService", async (importOriginal) => ({
  StreamConnection: (await importOriginal<typeof import("~/services/scheduling/SchedulingService")>()).StreamConnection,
  fetchScheduledVideos: vi.fn(),
  scheduledVideoDownloadStream: vi.fn(),
}))

const download = (id: string, status: SchedulingStatus) =>
  buildScheduledVideoDownload({ id, status })

type StreamHandlers = {
  onUpdate: (download: ScheduledVideoDownload) => void
  onConnectionChange: (connection: StreamConnection) => void
}

/** Captures the callbacks the hook hands to the stream, so a test can play events through them. */
const mockStream = (): StreamHandlers & { close: ReturnType<typeof vi.fn> } => {
  const close = vi.fn()
  const handlers = { close } as StreamHandlers & { close: typeof close }

  vi.mocked(scheduledVideoDownloadStream).mockImplementation((_onProgress, onUpdate, onConnectionChange) => {
    handlers.onUpdate = onUpdate
    handlers.onConnectionChange = onConnectionChange
    return close
  })

  return handlers
}

describe("countDownloads", () => {
  test("should count queued downloads as scheduled and claimed ones as downloading", () => {
    expect(
      countDownloads([
        SchedulingStatus.Queued,
        SchedulingStatus.WorkersPaused,
        SchedulingStatus.Acquired,
        SchedulingStatus.Active,
        SchedulingStatus.Downloaded,
        SchedulingStatus.Paused,
        SchedulingStatus.Stale,
        SchedulingStatus.Error
      ])
    ).toEqual({ scheduled: 2, downloading: 3 })
  })
})

describe("useDownloadCounts", () => {
  beforeEach(() => {
    vi.mocked(fetchScheduledVideos).mockResolvedValue([])
  })

  test("should count the in-progress downloads loaded from the server", async () => {
    mockStream()
    vi.mocked(fetchScheduledVideos).mockResolvedValue([
      download("a", SchedulingStatus.Queued),
      download("b", SchedulingStatus.Queued),
      download("c", SchedulingStatus.Active)
    ])

    const { result } = renderHook(() => useDownloadCounts())

    await waitFor(() => expect(result.current).toEqual({ scheduled: 2, downloading: 1 }))
    expect(fetchScheduledVideos).toHaveBeenCalledWith(expect.anything(), 0, 1000, expect.anything(), expect.anything())
  })

  test("should follow status changes from the stream and drop finished downloads", async () => {
    const stream = mockStream()
    vi.mocked(fetchScheduledVideos).mockResolvedValue([download("a", SchedulingStatus.Queued)])

    const { result } = renderHook(() => useDownloadCounts())
    await waitFor(() => expect(result.current).toEqual({ scheduled: 1, downloading: 0 }))

    act(() => stream.onUpdate(download("a", SchedulingStatus.Active)))
    expect(result.current).toEqual({ scheduled: 0, downloading: 1 })

    act(() => stream.onUpdate(download("b", SchedulingStatus.Queued)))
    expect(result.current).toEqual({ scheduled: 1, downloading: 1 })

    act(() => stream.onUpdate(download("a", SchedulingStatus.Completed)))
    expect(result.current).toEqual({ scheduled: 1, downloading: 0 })
  })

  test("should not let a snapshot that lands late overwrite newer stream updates", async () => {
    const stream = mockStream()
    let resolveSnapshot: (downloads: ScheduledVideoDownload[]) => void = () => {}
    vi.mocked(fetchScheduledVideos).mockReturnValue(new Promise(resolve => { resolveSnapshot = resolve }))

    const { result } = renderHook(() => useDownloadCounts())

    act(() => {
      stream.onUpdate(download("a", SchedulingStatus.Active))
      stream.onUpdate(download("b", SchedulingStatus.Completed))
    })

    await act(async () =>
      resolveSnapshot([
        download("a", SchedulingStatus.Queued),
        download("b", SchedulingStatus.Active),
        download("c", SchedulingStatus.Queued)
      ])
    )

    expect(result.current).toEqual({ scheduled: 1, downloading: 1 })
  })

  test("should reload the counts after the stream reconnects", async () => {
    const stream = mockStream()
    vi.mocked(fetchScheduledVideos).mockResolvedValue([download("a", SchedulingStatus.Queued)])

    const { result } = renderHook(() => useDownloadCounts())
    await waitFor(() => expect(result.current).toEqual({ scheduled: 1, downloading: 0 }))

    // A plain connect without a drop first does not reload.
    act(() => stream.onConnectionChange(StreamConnection.Connected))
    expect(fetchScheduledVideos).toHaveBeenCalledTimes(1)

    vi.mocked(fetchScheduledVideos).mockResolvedValue([
      download("a", SchedulingStatus.Active),
      download("b", SchedulingStatus.Active)
    ])
    act(() => stream.onConnectionChange(StreamConnection.Reconnecting))
    act(() => stream.onConnectionChange(StreamConnection.Connected))

    await waitFor(() => expect(result.current).toEqual({ scheduled: 0, downloading: 2 }))
    expect(fetchScheduledVideos).toHaveBeenCalledTimes(2)
  })

  test("should report a failed load and keep showing no counts", async () => {
    mockStream()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.mocked(fetchScheduledVideos).mockRejectedValue(new Error("Network Error"))

    const { result } = renderHook(() => useDownloadCounts())

    await waitFor(() => expect(warn).toHaveBeenCalled())
    expect(result.current).toEqual({ scheduled: 0, downloading: 0 })
  })

  test("should ignore a snapshot that lands after unmounting and close the stream", async () => {
    const stream = mockStream()
    let resolveSnapshot: (downloads: ScheduledVideoDownload[]) => void = () => {}
    vi.mocked(fetchScheduledVideos).mockReturnValue(new Promise(resolve => { resolveSnapshot = resolve }))

    const { result, unmount } = renderHook(() => useDownloadCounts())
    unmount()
    await act(async () => resolveSnapshot([download("a", SchedulingStatus.Queued)]))

    expect(result.current).toEqual({ scheduled: 0, downloading: 0 })
    expect(stream.close).toHaveBeenCalled()
  })
})
