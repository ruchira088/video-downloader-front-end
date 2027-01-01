import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AxiosError, type AxiosResponse } from "axios"
import PasskeyPrompt from "~/components/passkey-prompt/PasskeyPrompt"
import { AuthenticatedUserContext } from "~/providers/AuthenticatedUserProvider"
import { None, Some } from "~/types/Option"
import { withNotifications } from "../helpers"
import { buildPasskey, buildUser } from "../fixtures"

vi.mock("~/services/authentication/AuthenticationService", () => ({
  takePasswordLogin: vi.fn(),
  removeAuthenticationToken: vi.fn(),
}))

vi.mock("~/services/passkeys/PasskeyService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/passkeys/PasskeyService")>()),
  addPasskey: vi.fn(),
  arePasskeysAvailable: vi.fn(),
  getPasskeys: vi.fn(),
}))

import { takePasswordLogin } from "~/services/authentication/AuthenticationService"
import { addPasskey, arePasskeysAvailable, getPasskeys } from "~/services/passkeys/PasskeyService"

const mockTakePasswordLogin = vi.mocked(takePasswordLogin)
const mockAdd = vi.mocked(addPasskey)
const mockAvailable = vi.mocked(arePasskeysAvailable)
const mockGet = vi.mocked(getPasskeys)

const PROMPT = "Sign in faster next time with a passkey"

const notifySuccess = vi.fn()

const renderPrompt = async (userId = "user-1") => {
  const view = render(
    withNotifications(
      <AuthenticatedUserContext.Provider value={Some.of(buildUser({ id: userId }))}>
        <PasskeyPrompt />
      </AuthenticatedUserContext.Provider>,
      { notifySuccess }
    )
  )
  await act(async () => {})

  return view
}

describe("PasskeyPrompt", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.spyOn(console, "warn").mockImplementation(() => {})
    mockAdd.mockReset()
    mockTakePasswordLogin.mockReturnValue(true)
    mockAvailable.mockResolvedValue(true)
    mockGet.mockResolvedValue([])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test("should appear after a password login", async () => {
    await renderPrompt()

    expect(screen.getByText(PROMPT)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add a passkey" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Not now" })).toBeEnabled()
  })

  test("should ask the API nothing without a password login", async () => {
    mockTakePasswordLogin.mockReturnValue(false)

    await renderPrompt()

    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
    expect(mockAvailable).not.toHaveBeenCalled()
    expect(mockGet).not.toHaveBeenCalled()
  })

  test.each([
    ["passkeys are unavailable", () => mockAvailable.mockResolvedValue(false)],
    ["the user already has one", () => mockGet.mockResolvedValue([buildPasskey()])],
    ["availability cannot be checked", () => mockAvailable.mockRejectedValue(new Error("Network error"))],
    ["the passkeys cannot be loaded", () => mockGet.mockRejectedValue(new Error("Network error"))],
  ])("should stay away when %s", async (_reason, arrange) => {
    arrange()

    await renderPrompt()

    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
  })

  test("should not come back for a user who dismissed it, but still appear for others", async () => {
    const user = userEvent.setup()
    const { unmount } = await renderPrompt()

    await user.click(screen.getByRole("button", { name: "Not now" }))

    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
    unmount()

    const again = await renderPrompt()
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument()
    again.unmount()

    await renderPrompt("user-2")
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })

  test("should close once a passkey is added", async () => {
    const user = userEvent.setup()
    mockAdd.mockResolvedValue(buildPasskey())
    await renderPrompt()

    await user.click(screen.getByRole("button", { name: "Add a passkey" }))

    await waitFor(() => expect(screen.queryByText(PROMPT)).not.toBeInTheDocument())
    expect(mockAdd).toHaveBeenCalledWith(expect.any(String), None.of())
    expect(notifySuccess).toHaveBeenCalledWith("Passkey added")
  })

  test("should ask for the password if the page was left open for a while", async () => {
    const user = userEvent.setup()
    mockAdd
      .mockRejectedValueOnce(
        new AxiosError("Forbidden", undefined, undefined, undefined, { status: 403 } as AxiosResponse)
      )
      .mockResolvedValueOnce(buildPasskey())
    await renderPrompt()
    await user.click(screen.getByRole("button", { name: "Add a passkey" }))

    await user.type(within(await screen.findByRole("dialog")).getByLabelText("Password"), "my-password{enter}")

    await waitFor(() => expect(screen.queryByText(PROMPT)).not.toBeInTheDocument())
    expect(mockAdd).toHaveBeenLastCalledWith(expect.any(String), Some.of("my-password"))
  })

  test("should stay open when adding fails", async () => {
    const user = userEvent.setup()
    mockAdd.mockRejectedValue(new DOMException("Exists", "InvalidStateError"))
    await renderPrompt()

    await user.click(screen.getByRole("button", { name: "Add a passkey" }))

    expect(await screen.findByText("This device already has a passkey for your account.")).toBeInTheDocument()
    expect(screen.getByText(PROMPT)).toBeInTheDocument()
  })
})
