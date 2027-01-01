import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { AxiosError, type AxiosResponse } from "axios"
import { DateTime } from "luxon"

vi.mock("~/services/http/HttpClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/http/HttpClient")>()),
  axiosClient: { post: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}))

vi.mock("~/services/fallback/FallbackService", () => ({ enrolInFallback: vi.fn() }))

import { axiosClient } from "~/services/http/HttpClient"
import { enrolInFallback } from "~/services/fallback/FallbackService"
import { takePasswordLogin } from "~/services/authentication/AuthenticationService"
import {
  addPasskey,
  arePasskeysAvailable,
  deletePasskey,
  finishPasskeyLogin,
  IncorrectPasswordError,
  getPasskeys,
  renamePasskey,
  startPasskeyLogin,
  suggestPasskeyName,
} from "~/services/passkeys/PasskeyService"
import { None, Some } from "~/types/Option"

const mockPost = vi.mocked(axiosClient.post)
const mockGet = vi.mocked(axiosClient.get)
const mockPut = vi.mocked(axiosClient.put)
const mockDelete = vi.mocked(axiosClient.delete)

const create = vi.fn()

const supportPasskeys = () => {
  vi.stubGlobal("PublicKeyCredential", {
    parseRequestOptionsFromJSON: vi.fn(),
    parseCreationOptionsFromJSON: vi.fn((options: unknown) => ({ parsed: options })),
  })
  vi.stubGlobal("navigator", { userAgent: navigator.userAgent, credentials: { create } })
}

const openOn = (hostname: string) => vi.stubGlobal("location", { hostname })

const passkeyJson = {
  id: "credential-id",
  name: "Laptop",
  createdAt: "2027-01-01T10:00:00Z",
  lastUsedAt: null,
}

const credential = { toJSON: () => ({ id: "credential-id" }) } as unknown as PublicKeyCredential

beforeEach(() => {
  localStorage.clear()
  mockPost.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("startPasskeyLogin", () => {
  const loginOptions = (rpId: string) =>
    mockPost.mockResolvedValue({ data: { ceremonyId: "ceremony-id", options: { challenge: "abc", rpId } } })

  test("should be None without calling the API when the browser does not support passkeys", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined)

    expect((await startPasskeyLogin()).isEmpty()).toBe(true)
    expect(mockPost).not.toHaveBeenCalled()
  })

  test("should be None without calling the API when the browser cannot parse the options", async () => {
    vi.stubGlobal("PublicKeyCredential", {})

    expect((await startPasskeyLogin()).isEmpty()).toBe(true)
    expect(mockPost).not.toHaveBeenCalled()
  })

  test.each([
    ["feature.videos.ruchij.com", "staging.videos.ruchij.com"],
    ["evilvideos.ruchij.com", "videos.ruchij.com"],
  ])("should be None on %s for the relying party %s", async (hostname, rpId) => {
    supportPasskeys()
    openOn(hostname)
    loginOptions(rpId)

    expect((await startPasskeyLogin()).isEmpty()).toBe(true)
    expect(await arePasskeysAvailable()).toBe(false)
  })

  test.each([
    ["videos.ruchij.com", "videos.ruchij.com"],
    ["staging.videos.ruchij.com", "videos.ruchij.com"],
  ])("should return the ceremony on %s for the relying party %s", async (hostname, rpId) => {
    supportPasskeys()
    openOn(hostname)
    loginOptions(rpId)

    expect((await startPasskeyLogin()).toNullable()).toEqual({
      ceremonyId: "ceremony-id",
      options: { challenge: "abc", rpId },
    })
    expect(mockPost).toHaveBeenCalledWith("/authentication/passkeys/login/options")
    expect(await arePasskeysAvailable()).toBe(true)
  })
})

describe("finishPasskeyLogin", () => {
  test("should sign in without storing the secret, enrolling in the fallback or counting as a password login", async () => {
    mockPost.mockResolvedValue({
      data: {
        secret: "test-secret-token",
        expiresAt: DateTime.now().plus({ days: 7 }).toISO(),
        issuedAt: DateTime.now().toISO(),
        renewals: 0,
      },
    })

    const token = await finishPasskeyLogin("ceremony-id", credential)

    expect(token.renewals).toBe(0)
    expect(mockPost).toHaveBeenCalledWith("/authentication/passkeys/login", {
      ceremonyId: "ceremony-id",
      credential: { id: "credential-id" },
    })

    const stored = JSON.parse(localStorage.getItem("Authentication-Token") as string)
    expect(stored).not.toHaveProperty("secret")
    expect(stored.renewals).toBe(0)
    expect(vi.mocked(enrolInFallback)).not.toHaveBeenCalled()
    expect(takePasswordLogin()).toBe(false)
  })
})

describe("addPasskey", () => {
  beforeEach(() => {
    supportPasskeys()
    create.mockReset()
    mockPost.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith("/options") ? { ceremonyId: "ceremony-id", options: { challenge: "abc" } } : passkeyJson,
      })
    )
  })

  test("should create a credential from the options and send it with the name", async () => {
    create.mockResolvedValue(credential)

    const passkey = await addPasskey("Laptop", None.of())

    expect(mockPost).toHaveBeenNthCalledWith(1, "/authentication/passkeys/registration/options", {})
    expect(create).toHaveBeenCalledWith({ publicKey: { parsed: { challenge: "abc" } } })
    expect(mockPost).toHaveBeenNthCalledWith(2, "/authentication/passkeys", {
      ceremonyId: "ceremony-id",
      name: "Laptop",
      credential: { id: "credential-id" },
    })
    expect(passkey.name).toBe("Laptop")
    expect(passkey.lastUsedAt.isEmpty()).toBe(true)
  })

  test("should send the password when there is one", async () => {
    create.mockResolvedValue(credential)

    await addPasskey("Laptop", Some.of("my-password"))

    expect(mockPost).toHaveBeenNthCalledWith(1, "/authentication/passkeys/registration/options", {
      password: "my-password",
    })
  })

  const badRequest = () =>
    new AxiosError("Bad request", undefined, undefined, undefined, { status: 400 } as AxiosResponse)

  test("should tell an incorrect password apart", async () => {
    mockPost.mockRejectedValue(badRequest())

    await expect(addPasskey("Laptop", Some.of("typo"))).rejects.toBeInstanceOf(IncorrectPasswordError)
    expect(create).not.toHaveBeenCalled()
  })

  test("should not blame the password for anything else", async () => {
    mockPost.mockRejectedValueOnce(badRequest())
    await expect(addPasskey("Laptop", None.of())).rejects.toBeInstanceOf(AxiosError)

    create.mockResolvedValue(credential)
    mockPost
      .mockResolvedValueOnce({ data: { ceremonyId: "ceremony-id", options: { challenge: "abc" } } })
      .mockRejectedValueOnce(badRequest())
    await expect(addPasskey("Laptop", Some.of("my-password"))).rejects.toBeInstanceOf(AxiosError)
  })

  test("should fail without saving anything when the browser returns no credential", async () => {
    create.mockResolvedValue(null)

    await expect(addPasskey("Laptop", None.of())).rejects.toThrow("The browser did not return a passkey")
    expect(mockPost).toHaveBeenCalledTimes(1)
  })
})

describe("managing passkeys", () => {
  test("should list them", async () => {
    mockGet.mockResolvedValue({ data: { results: [{ ...passkeyJson, lastUsedAt: "2027-01-02T10:00:00Z" }] } })

    const [passkey] = await getPasskeys()

    expect(mockGet).toHaveBeenCalledWith("/authentication/passkeys")
    expect(passkey.id).toBe("credential-id")
    expect(passkey.lastUsedAt.toNullable()?.toMillis()).toBe(Date.UTC(2027, 0, 2, 10))
  })

  test("should encode the ID when renaming and removing", async () => {
    mockPut.mockResolvedValue({ data: passkeyJson })
    mockDelete.mockResolvedValue({ data: passkeyJson })

    await renamePasskey("a/b", "Laptop")
    await deletePasskey("a/b")

    expect(mockPut).toHaveBeenCalledWith("/authentication/passkeys/id/a%2Fb", { name: "Laptop" })
    expect(mockDelete).toHaveBeenCalledWith("/authentication/passkeys/id/a%2Fb")
  })
})

describe("suggestPasskeyName", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)"
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"
  const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)"
  const android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)"

  test.each([
    [`${mac} Chrome/140.0.0.0 Safari/537.36`, "Chrome on macOS"],
    [`${iPhone} Version/18.0 Mobile/15E148 Safari/604.1`, "Safari on iPhone"],
    [`${iPhone} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`, "Chrome on iPhone"],
    [`${windows} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, "Edge on Windows"],
    [`${android} Chrome/140.0.0.0 Mobile Safari/537.36`, "Chrome on Android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"],
    ["curl/8.0", "Passkey"],
  ])("should name %s", (userAgent, name) => {
    expect(suggestPasskeyName(userAgent)).toBe(name)
  })
})
