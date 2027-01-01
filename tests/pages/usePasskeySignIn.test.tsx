import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { AxiosError, type AxiosResponse } from "axios"
import { usePasskeySignIn } from "~/pages/unauthenticated/login/usePasskeySignIn"
import { None, Some } from "~/types/Option"
import { buildAuthenticationToken } from "../fixtures"

vi.mock("~/services/passkeys/PasskeyService", () => ({
  startPasskeyLogin: vi.fn(),
  finishPasskeyLogin: vi.fn(),
}))

import { finishPasskeyLogin, startPasskeyLogin } from "~/services/passkeys/PasskeyService"

const mockStart = vi.mocked(startPasskeyLogin)
const mockFinish = vi.mocked(finishPasskeyLogin)

const token = buildAuthenticationToken()
const credential = { id: "credential-id" } as PublicKeyCredential

const MINUTE = 60_000

type PendingRequest = {
  readonly options: CredentialRequestOptions
  readonly choose: (credential: PublicKeyCredential) => Promise<void>
  readonly fail: (name: string) => Promise<void>
}

/** Every call to navigator.credentials.get. Like a browser's, each one waits for the user, and fails when aborted. */
let requests: PendingRequest[] = []

const get = vi.fn(
  (options: CredentialRequestOptions) =>
    new Promise<PublicKeyCredential>((resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      requests.push({
        options,
        choose: (chosen) => act(async () => resolve(chosen)),
        fail: (name) => act(async () => reject(new DOMException(name, name))),
      })
    })
)

const isConditionalMediationAvailable = vi.fn()

const unauthorized = () =>
  new AxiosError("Unauthorized", undefined, undefined, undefined, { status: 401 } as AxiosResponse)

const onAuthenticate = vi.fn()

const openPage = async () => {
  const hook = renderHook(() => usePasskeySignIn(onAuthenticate))
  await act(async () => {})

  return hook
}

const isAborted = (request: PendingRequest) => request.options.signal?.aborted

describe("usePasskeySignIn", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, "warn").mockImplementation(() => {})
    requests = []
    isConditionalMediationAvailable.mockResolvedValue(true)
    vi.stubGlobal("PublicKeyCredential", {
      isConditionalMediationAvailable,
      parseRequestOptionsFromJSON: (options: unknown) => options,
    })
    vi.stubGlobal("navigator", { credentials: { get } })

    let ceremonies = 0
    mockStart.mockReset()
    mockStart.mockImplementation(() => {
      ceremonies += 1
      return Promise.resolve(Some.of({ ceremonyId: `ceremony-${ceremonies}`, options: { challenge: "abc" } }))
    })
    mockFinish.mockReset()
    mockFinish.mockResolvedValue(token)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe("autofill", () => {
    test("should sign in with the passkey chosen from the autofill list", async () => {
      const { result } = await openPage()

      expect(result.current.isAvailable).toBe(true)
      expect(result.current.isSigningIn).toBe(false)
      expect(requests).toHaveLength(1)
      expect(requests[0].options).toMatchObject({ mediation: "conditional", publicKey: { challenge: "abc" } })
      expect(requests[0].options.signal).toBeInstanceOf(AbortSignal)

      await requests[0].choose(credential)

      expect(mockFinish).toHaveBeenCalledExactlyOnceWith("ceremony-1", credential)
      expect(onAuthenticate).toHaveBeenCalledExactlyOnceWith(token)
    })

    test("should only offer the button when the browser cannot list passkeys in autofill", async () => {
      isConditionalMediationAvailable.mockResolvedValue(false)

      const { result } = await openPage()

      expect(result.current.isAvailable).toBe(true)
      expect(get).not.toHaveBeenCalled()
    })

    test("should be replaced before its ceremony expires", async () => {
      await openPage()

      await act(() => vi.advanceTimersByTimeAsync(8 * MINUTE))

      expect(requests).toHaveLength(2)
      expect(isAborted(requests[0])).toBe(true)
      expect(isAborted(requests[1])).toBe(false)

      await requests[1].choose(credential)

      expect(mockFinish).toHaveBeenCalledExactlyOnceWith("ceremony-2", credential)
    })

    // Timers stop while a device sleeps, but the time does not
    const sleep = (duration: number) => vi.setSystemTime(Date.now() + duration)

    test("should be replaced soon after the device wakes up", async () => {
      await openPage()

      sleep(60 * MINUTE)
      await act(() => vi.advanceTimersByTimeAsync(MINUTE / 2))

      expect(isAborted(requests[0])).toBe(true)
      expect(requests).toHaveLength(2)
    })

    test("should be replaced at once when the user comes back to an old page", async () => {
      await openPage()

      sleep(9 * MINUTE)
      await act(async () => document.dispatchEvent(new Event("visibilitychange")))

      expect(isAborted(requests[0])).toBe(true)
      expect(requests).toHaveLength(2)
    })

    test("should be kept when the user comes back to a recent page", async () => {
      await openPage()

      sleep(MINUTE)
      await act(async () => document.dispatchEvent(new Event("visibilitychange")))

      expect(requests).toHaveLength(1)
    })

    test("should not blame the passkey when its ceremony expired", async () => {
      const { result } = await openPage()
      mockFinish.mockRejectedValueOnce(unauthorized())

      sleep(11 * MINUTE)
      await requests[0].choose(credential)

      expect(result.current.errors).toEqual(["Signing in took too long. Try again."])
      expect(requests).toHaveLength(2)
    })

    test("should be tried again later when it could not be replaced", async () => {
      const { result } = await openPage()
      mockStart.mockRejectedValueOnce(new Error("Network error"))

      await act(() => vi.advanceTimersByTimeAsync(8 * MINUTE))

      expect(result.current.isAvailable).toBe(true)
      expect(result.current.errors).toEqual([])
      expect(requests).toHaveLength(1)

      await act(() => vi.advanceTimersByTimeAsync(8 * MINUTE))

      expect(requests).toHaveLength(2)
    })

    test("should work again after the user cancels confirming who they are", async () => {
      const { result } = await openPage()

      await act(() => vi.advanceTimersByTimeAsync(5_000))
      await requests[0].fail("NotAllowedError")

      expect(result.current.errors).toEqual([])
      expect(requests).toHaveLength(2)
    })

    test("should not retry in a loop when the browser turns requests down at once", async () => {
      await openPage()

      await requests[0].fail("NotAllowedError")

      expect(requests).toHaveLength(1)
    })

    test("should explain a rejected passkey, and work again", async () => {
      const { result } = await openPage()
      mockFinish.mockRejectedValueOnce(unauthorized())

      await requests[0].choose(credential)

      expect(result.current.errors).toEqual(["This passkey wasn't accepted. Sign in with your password instead."])
      expect(result.current.isSigningIn).toBe(false)
      expect(onAuthenticate).not.toHaveBeenCalled()
      expect(requests).toHaveLength(2)
    })

    test("should be aborted when leaving the page", async () => {
      const { unmount } = await openPage()

      unmount()
      await act(() => vi.advanceTimersByTimeAsync(20 * MINUTE))

      expect(isAborted(requests[0])).toBe(true)
      expect(requests).toHaveLength(1)
      expect(mockStart).toHaveBeenCalledTimes(1)
    })

    test("should not start when the page was left while the options were loading", async () => {
      const { unmount } = renderHook(() => usePasskeySignIn(onAuthenticate))
      unmount()
      await act(async () => {})

      expect(get).not.toHaveBeenCalled()
    })

    test("should not sign in on a page that was left while the passkey was checked", async () => {
      const { unmount } = await openPage()
      let accept = () => {}
      mockFinish.mockReturnValue(new Promise((resolve) => (accept = () => resolve(token))))
      await requests[0].choose(credential)

      unmount()
      await act(async () => accept())

      expect(onAuthenticate).not.toHaveBeenCalled()
    })
  })

  describe("availability", () => {
    test("should be unavailable without an error when the options cannot be loaded", async () => {
      mockStart.mockRejectedValue(new Error("Network error"))

      const { result } = await openPage()

      expect(result.current.isAvailable).toBe(false)
      expect(result.current.errors).toEqual([])
    })

    test("should be unavailable, and stay so, where passkeys cannot be used", async () => {
      mockStart.mockResolvedValue(None.of())

      const { result } = await openPage()
      await act(() => vi.advanceTimersByTimeAsync(20 * MINUTE))

      expect(result.current.isAvailable).toBe(false)
      expect(result.current.errors).toEqual([])
      expect(mockStart).toHaveBeenCalledTimes(1)
    })
  })

  describe("signIn", () => {
    test("should replace the autofill request and sign in", async () => {
      const { result } = await openPage()

      await act(async () => void result.current.signIn())

      expect(isAborted(requests[0])).toBe(true)
      expect(requests).toHaveLength(2)
      expect(requests[1].options.mediation).toBeUndefined()
      expect(result.current.isSigningIn).toBe(true)

      await requests[1].choose(credential)

      expect(mockFinish).toHaveBeenCalledExactlyOnceWith("ceremony-2", credential)
      expect(onAuthenticate).toHaveBeenCalledExactlyOnceWith(token)
      expect(requests).toHaveLength(2)
    })

    test("should start one request when pressed twice", async () => {
      const { result } = await openPage()

      await act(async () => {
        void result.current.signIn()
        void result.current.signIn()
      })

      expect(requests).toHaveLength(2)
    })

    test("should not be cut off by the renewal of the autofill request", async () => {
      const { result } = await openPage()
      await act(async () => void result.current.signIn())

      await act(() => vi.advanceTimersByTimeAsync(8 * MINUTE))

      expect(isAborted(requests[1])).toBe(false)
      expect(requests).toHaveLength(2)
    })

    test("should say so when the browser refuses to ask the user", async () => {
      const { result } = await openPage()
      await act(async () => void result.current.signIn())

      await requests[1].fail("NotAllowedError")

      expect(result.current.errors).toEqual(["Your browser didn't ask for a passkey. Try again."])
      expect(result.current.isSigningIn).toBe(false)
    })

    test("should go back to autofill without an error when cancelled", async () => {
      const { result } = await openPage()
      await act(async () => void result.current.signIn())

      await act(() => vi.advanceTimersByTimeAsync(5_000))
      await requests[1].fail("NotAllowedError")

      expect(result.current.errors).toEqual([])
      expect(result.current.isSigningIn).toBe(false)
      expect(requests).toHaveLength(3)
      expect(requests[2].options.mediation).toBe("conditional")
    })

    test("should explain a rejected passkey, and go back to autofill", async () => {
      const { result } = await openPage()
      mockFinish.mockRejectedValueOnce(unauthorized())
      await act(async () => void result.current.signIn())

      await requests[1].choose(credential)

      expect(result.current.errors).toEqual(["This passkey wasn't accepted. Sign in with your password instead."])
      expect(requests).toHaveLength(3)

      await act(async () => void result.current.signIn())

      expect(result.current.errors).toEqual([])
    })

    test("should show why it could not start", async () => {
      const { result } = await openPage()
      mockStart.mockRejectedValueOnce(new Error("Network error"))

      await act(() => result.current.signIn())

      expect(result.current.errors).toEqual(["Network error"])
      expect(result.current.isSigningIn).toBe(false)
    })

    test("should be aborted when leaving the page, without going back to autofill", async () => {
      const { result, unmount } = await openPage()
      await act(async () => void result.current.signIn())

      unmount()
      await act(async () => {})

      expect(isAborted(requests[1])).toBe(true)
      expect(requests).toHaveLength(2)
      expect(onAuthenticate).not.toHaveBeenCalled()
    })
  })
})
