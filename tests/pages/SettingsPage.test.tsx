import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AxiosError, type AxiosResponse } from "axios"
import SettingsPage from "~/pages/authenticated/settings/SettingsPage"
import { None, Some } from "~/types/Option"
import { withNotifications } from "../helpers"
import { buildPasskey } from "../fixtures"

vi.mock("~/services/passkeys/PasskeyService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/passkeys/PasskeyService")>()),
  addPasskey: vi.fn(),
  arePasskeysAvailable: vi.fn(),
  deletePasskey: vi.fn(),
  getPasskeys: vi.fn(),
  renamePasskey: vi.fn(),
  suggestPasskeyName: vi.fn(() => "Safari on iPhone"),
}))

import {
  addPasskey,
  arePasskeysAvailable,
  deletePasskey,
  getPasskeys,
  IncorrectPasswordError,
  renamePasskey,
} from "~/services/passkeys/PasskeyService"

const mockAdd = vi.mocked(addPasskey)
const mockAvailable = vi.mocked(arePasskeysAvailable)
const mockDelete = vi.mocked(deletePasskey)
const mockGet = vi.mocked(getPasskeys)
const mockRename = vi.mocked(renamePasskey)

const notifyError = vi.fn()

const httpError = (status: number) =>
  new AxiosError("Request failed", undefined, undefined, undefined, { status } as AxiosResponse)

const openPage = async () => {
  render(withNotifications(<SettingsPage />, { notifyError }))
  await waitFor(() => expect(screen.queryByLabelText("Loading passkeys")).not.toBeInTheDocument())
}

const pressAdd = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole("button", { name: "Add a passkey" }))

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    mockAdd.mockReset()
    mockDelete.mockReset()
    mockRename.mockReset()
    mockAvailable.mockResolvedValue(true)
    mockGet.mockResolvedValue([])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe("the list", () => {
    test("should show when each passkey was added and last used", async () => {
      mockGet.mockResolvedValue([
        buildPasskey({ id: "1", name: "Laptop" }),
        buildPasskey({ id: "2", name: "Phone", lastUsedAt: "2024-02-20T10:00:00+00:00" }),
      ])

      await openPage()

      const [laptop, phone] = screen.getAllByRole("listitem")
      expect(laptop).toHaveTextContent("Laptop")
      expect(laptop).toHaveTextContent(/Added Jan 15, 2024/)
      expect(laptop).toHaveTextContent("Never used")
      expect(phone).toHaveTextContent("Phone")
      expect(phone).toHaveTextContent(/Last used Feb 20, 2024/)
    })

    test("should say when there are none", async () => {
      await openPage()

      expect(screen.getByText("You haven't added any passkeys yet.")).toBeInTheDocument()
      expect(await screen.findByRole("button", { name: "Add a passkey" })).toBeEnabled()
    })

    test("should say when they could not be loaded", async () => {
      mockGet.mockRejectedValue(new Error("Network error"))

      await openPage()

      expect(screen.getByText("Unable to load your passkeys.")).toBeInTheDocument()
      expect(screen.queryByText("You haven't added any passkeys yet.")).not.toBeInTheDocument()
    })
  })

  describe("adding", () => {
    test("should add a passkey with the suggested name to the list", async () => {
      const user = userEvent.setup()
      mockAdd.mockResolvedValue(buildPasskey({ name: "Safari on iPhone" }))
      await openPage()

      await pressAdd(user)

      expect(await screen.findByText("Safari on iPhone")).toBeInTheDocument()
      expect(mockAdd).toHaveBeenCalledExactlyOnceWith("Safari on iPhone", None.of())
      expect(screen.queryByText("You haven't added any passkeys yet.")).not.toBeInTheDocument()
    })

    test("should ask for the password when the API needs it", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValueOnce(httpError(403)).mockResolvedValueOnce(buildPasskey({ name: "Safari on iPhone" }))
      await openPage()
      await pressAdd(user)

      const dialog = await screen.findByRole("dialog")
      await user.type(within(dialog).getByLabelText("Password"), "my-password{enter}")

      expect(await screen.findByText("Safari on iPhone")).toBeInTheDocument()
      expect(mockAdd).toHaveBeenLastCalledWith("Safari on iPhone", Some.of("my-password"))
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    })

    test("should keep asking after an incorrect password", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValueOnce(httpError(403)).mockRejectedValueOnce(new IncorrectPasswordError())
      await openPage()
      await pressAdd(user)

      const dialog = await screen.findByRole("dialog")
      await user.type(within(dialog).getByLabelText("Password"), "typo")
      await user.click(within(dialog).getByRole("button", { name: "Continue" }))

      expect(await within(dialog).findByText("Incorrect password.")).toBeInTheDocument()
      expect(within(dialog).getByRole("button", { name: "Continue" })).toBeEnabled()
    })

    test("should not send an empty password", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValueOnce(httpError(403))
      await openPage()
      await pressAdd(user)

      const dialog = await screen.findByRole("dialog")
      await user.type(within(dialog).getByLabelText("Password"), "{enter}")

      expect(within(dialog).getByRole("button", { name: "Continue" })).toBeDisabled()
      expect(mockAdd).toHaveBeenCalledTimes(1)
    })

    test("should be given up by cancelling the password", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValueOnce(httpError(403))
      await openPage()
      await pressAdd(user)

      await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }))

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
      expect(screen.getByRole("button", { name: "Add a passkey" })).toBeEnabled()
      expect(mockAdd).toHaveBeenCalledTimes(1)
    })

    test("should show nothing when the user cancels in the browser", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValue(new DOMException("Cancelled", "NotAllowedError"))
      await openPage()

      await pressAdd(user)

      await waitFor(() => expect(screen.getByRole("button", { name: "Add a passkey" })).toBeEnabled())
      expect(screen.queryByText("Unable to add a passkey")).not.toBeInTheDocument()
    })

    test("should close the password dialog when the user then cancels in the browser", async () => {
      const user = userEvent.setup()
      mockAdd
        .mockRejectedValueOnce(httpError(403))
        .mockRejectedValueOnce(new DOMException("Cancelled", "NotAllowedError"))
      await openPage()
      await pressAdd(user)

      await user.type(within(await screen.findByRole("dialog")).getByLabelText("Password"), "my-password{enter}")

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
      expect(screen.queryByText("Unable to add a passkey")).not.toBeInTheDocument()
    })

    test.each([
      ["the browser", new DOMException("Exists", "InvalidStateError")],
      ["the API", httpError(409)],
    ])("should explain when %s already knows the passkey", async (_source, error) => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValue(error)
      await openPage()

      await pressAdd(user)

      expect(await screen.findByText("This device already has a passkey for your account.")).toBeInTheDocument()
    })

    test("should not report the password with a failure", async () => {
      const user = userEvent.setup()
      const failure = Object.assign(httpError(500), { config: { data: '{"password":"my-password"}' } })
      mockAdd.mockRejectedValueOnce(httpError(403)).mockRejectedValueOnce(failure)
      await openPage()
      await pressAdd(user)

      const dialog = await screen.findByRole("dialog")
      await user.type(within(dialog).getByLabelText("Password"), "my-password{enter}")

      expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument()
      expect(console.warn).toHaveBeenCalledWith("Unable to add a passkey", new Error("Request failed (status 500)"))
      expect(console.warn).not.toHaveBeenCalledWith(expect.anything(), failure)
    })

    test("should say when it failed", async () => {
      const user = userEvent.setup()
      mockAdd.mockRejectedValue(httpError(500))
      await openPage()

      await pressAdd(user)

      expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument()
    })
  })

  describe("renaming", () => {
    test("should update the list", async () => {
      const user = userEvent.setup()
      mockGet.mockResolvedValue([buildPasskey({ id: "1", name: "Laptop" }), buildPasskey({ id: "2", name: "Phone" })])
      mockRename.mockResolvedValue(buildPasskey({ id: "1", name: "Work laptop" }))
      await openPage()

      const [laptop] = screen.getAllByRole("listitem")
      await user.click(within(laptop).getByRole("button", { name: "Edit" }))
      const field = within(laptop).getByRole("textbox", { name: "Name" })
      await user.clear(field)
      await user.type(field, "Work laptop{enter}")

      expect(await screen.findByText("Work laptop")).toBeInTheDocument()
      expect(mockRename).toHaveBeenCalledExactlyOnceWith("1", "Work laptop")
      expect(screen.getByText("Phone")).toBeInTheDocument()
    })
  })

  describe("removing", () => {
    const pressRemove = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("button", { name: "Remove Laptop" }))
      return screen.findByRole("dialog")
    }

    beforeEach(() => {
      mockGet.mockResolvedValue([buildPasskey({ id: "1", name: "Laptop" })])
    })

    test("should ask first, then take it off the list", async () => {
      const user = userEvent.setup()
      mockDelete.mockResolvedValue(buildPasskey({ id: "1", name: "Laptop" }))
      await openPage()

      const dialog = await pressRemove(user)
      expect(dialog).toHaveTextContent(
        "You won't be able to sign in with this passkey. Your device may still list it until you remove it there."
      )
      expect(mockDelete).not.toHaveBeenCalled()
      await user.click(within(dialog).getByRole("button", { name: "Remove" }))

      expect(await screen.findByText("You haven't added any passkeys yet.")).toBeInTheDocument()
      expect(mockDelete).toHaveBeenCalledExactlyOnceWith("1")
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    })

    test("should do nothing when cancelled", async () => {
      const user = userEvent.setup()
      await openPage()

      const dialog = await pressRemove(user)
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }))

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
      expect(mockDelete).not.toHaveBeenCalled()
      expect(screen.getByText("Laptop")).toBeInTheDocument()
    })

    test("should keep it on the list when it fails", async () => {
      const user = userEvent.setup()
      const error = httpError(500)
      mockDelete.mockRejectedValue(error)
      await openPage()

      const dialog = await pressRemove(user)
      await user.click(within(dialog).getByRole("button", { name: "Remove" }))

      await waitFor(() => expect(notifyError).toHaveBeenCalledWith("Failed to remove the passkey", error))
      expect(screen.getByText("Laptop")).toBeInTheDocument()
    })
  })

  describe("where passkeys cannot be used", () => {
    test.each([
      ["are unavailable", () => mockAvailable.mockResolvedValue(false)],
      ["could not be checked", () => mockAvailable.mockRejectedValue(new Error("Network error"))],
    ])("should only manage the existing ones when they %s", async (_reason, arrange) => {
      arrange()
      mockGet.mockResolvedValue([buildPasskey({ name: "Laptop" })])

      await openPage()

      expect(
        await screen.findByText("Passkeys can't be added from this browser or address.")
      ).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Add a passkey" })).not.toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Remove Laptop" })).toBeInTheDocument()
    })
  })
})
