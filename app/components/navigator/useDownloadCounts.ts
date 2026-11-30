import { useEffect, useRef, useState } from "react"
import {
  fetchScheduledVideos,
  scheduledVideoDownloadStream,
  StreamConnection
} from "~/services/scheduling/SchedulingService"
import { isFinishedStatus, SchedulingStatus } from "~/models/SchedulingStatus"
import type { ScheduledVideoDownload } from "~/models/ScheduledVideoDownload"
import { SortBy } from "~/models/SortBy"
import { Ordering } from "~/models/Ordering"
import { None } from "~/types/Option"
import { reportError } from "~/services/ErrorReporting"

/** The largest page the server returns, so one request covers every in-progress download. */
const SNAPSHOT_SIZE = 1000

export type DownloadCounts = {
  /** Waiting for a worker to pick them up. */
  readonly scheduled: number
  /** Claimed by a worker, downloading, or being post-processed. */
  readonly downloading: number
}

const SCHEDULED_STATUSES: ReadonlySet<SchedulingStatus> =
  new Set([SchedulingStatus.Queued, SchedulingStatus.WorkersPaused])

const DOWNLOADING_STATUSES: ReadonlySet<SchedulingStatus> =
  new Set([SchedulingStatus.Acquired, SchedulingStatus.Active, SchedulingStatus.Downloaded])

export const countDownloads = (statuses: Iterable<SchedulingStatus>): DownloadCounts => {
  let scheduled = 0
  let downloading = 0

  for (const status of statuses) {
    if (SCHEDULED_STATUSES.has(status)) {
      scheduled++
    } else if (DOWNLOADING_STATUSES.has(status)) {
      downloading++
    }
  }

  return { scheduled, downloading }
}

/**
 * Counts the signed-in user's scheduled and downloading videos. It loads every in-progress
 * download once, then follows the live stream, reloading after the stream reconnects since
 * events sent while it was down are lost.
 */
export const useDownloadCounts = (): DownloadCounts => {
  const [statuses, setStatuses] = useState<ReadonlyMap<string, SchedulingStatus>>(() => new Map())
  // Bumped to reload the snapshot after the stream reconnects.
  const [reloadKey, setReloadKey] = useState(0)
  const missedStreamEvents = useRef(false)
  // Ids the stream has reported since the snapshot was requested: their streamed status is
  // newer than the snapshot's, so the snapshot must not overwrite it (or revive a finished one).
  const streamUpdatedVideoIds = useRef(new Set<string>())

  useEffect(() => {
    let isCancelled = false
    streamUpdatedVideoIds.current = new Set()

    const loadSnapshot = async () => {
      try {
        const downloads = await fetchScheduledVideos(None.of(), 0, SNAPSHOT_SIZE, SortBy.Date, Ordering.Ascending)

        if (!isCancelled) {
          setStatuses(current => {
            const next = new Map([...current].filter(([videoId]) => streamUpdatedVideoIds.current.has(videoId)))

            for (const download of downloads) {
              if (!streamUpdatedVideoIds.current.has(download.videoMetadata.id)) {
                next.set(download.videoMetadata.id, download.status)
              }
            }

            return next
          })
        }
      } catch (error) {
        reportError("Failed to load the download counts", error)
      }
    }

    void loadSnapshot()

    return () => {
      isCancelled = true
    }
  }, [reloadKey])

  useEffect(() => {
    const onUpdate = (download: ScheduledVideoDownload) => {
      const videoId = download.videoMetadata.id
      streamUpdatedVideoIds.current.add(videoId)

      setStatuses(current => {
        const next = new Map(current)

        if (isFinishedStatus(download.status)) {
          next.delete(videoId)
        } else {
          next.set(videoId, download.status)
        }

        return next
      })
    }

    // The Downloading page reports stream failures; the badge only needs to catch up afterwards.
    const onConnectionChange = (connection: StreamConnection) => {
      if (connection !== StreamConnection.Connected) {
        missedStreamEvents.current = true
      } else if (missedStreamEvents.current) {
        missedStreamEvents.current = false
        setReloadKey(key => key + 1)
      }
    }

    return scheduledVideoDownloadStream(() => {}, onUpdate, onConnectionChange)
  }, [])

  return countDownloads(statuses.values())
}
