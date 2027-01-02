import { describe, expect, test, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import AuthenticatedLayout from "~/pages/authenticated/AuthenticatedLayout"
import { createMemoryRouter, RouterProvider } from "react-router"
import React from "react"
import { buildStoredAuthenticationToken, buildUser } from "../fixtures"
import { None, Some } from "~/types/Option"
import { DateTime } from "luxon"
import { Role } from "~/models/User"
import { useAuthenticatedUser, useIsAdmin } from "~/providers/AuthenticatedUserProvider"

const createMockToken = (expiresAt: DateTime = DateTime.now().plus({ hours: 1 })) =>
  buildStoredAuthenticationToken({
    expiresAt: expiresAt.toISO(),
    issuedAt: DateTime.now().minus({ days: 1 }).toISO()
  })

const createMockUser = () => buildUser()

const httpError = (status: number) =>
  Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status } })

const renderLayout = (url = "/") =>
  render(
    <RouterProvider
      router={createMemoryRouter([
        {
          path: url.split("?")[0],
          element: <AuthenticatedLayout />,
          children: [{ index: true, element: <div data-testid="child">Child Content</div> }],
        },
      ], { initialEntries: [url] })}
    />
  )

const mockNavigate = vi.fn()

vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router")
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock("~/services/authentication/AuthenticationService", () => ({
  getAuthenticationToken: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  removeAuthenticationToken: vi.fn(),
  REDIRECT_QUERY_PARAMETER: "redirect",
}))

vi.mock("~/components/title-bar/Header", () => ({
  default: () => <div data-testid="header">Header</div>,
}))

vi.mock("~/components/passkey-prompt/PasskeyPrompt", () => ({
  default: () => <div data-testid="passkey-prompt">Prompt</div>,
}))

describe("AuthenticatedLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test.each(["missing", "expired", "rejected"])("shows the public homepage for a %s session", async state => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import("~/services/authentication/AuthenticationService")
    const expiry = DateTime.now().plus({ hours: state === "expired" ? -1 : 1 })
    vi.mocked(getAuthenticationToken).mockReturnValue(state === "missing" ? None.of() : Some.of(createMockToken(expiry)))
    vi.mocked(getAuthenticatedUser).mockRejectedValue(httpError(401))

    renderLayout()

    expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in")
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/sign-up")
    expect(screen.queryByTestId("child")).not.toBeInTheDocument()
    expect(screen.queryByTestId("header")).not.toBeInTheDocument()
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(getAuthenticatedUser).toHaveBeenCalledTimes(state === "rejected" ? 1 : 0)
  })

  test("preserves a library search through either account link", async () => {
    const { getAuthenticationToken } = await import("~/services/authentication/AuthenticationService")
    vi.mocked(getAuthenticationToken).mockReturnValue(None.of())

    renderLayout("/?search-term=cats")

    const suffix = "?redirect=%2F%3Fsearch-term%3Dcats"
    expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in" + suffix)
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/sign-up" + suffix)
  })

  test("should give the outlet the signed-in user", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockResolvedValue(buildUser({ role: Role.Admin, email: "admin@example.com" }))

    const UserProbe = () => {
      const email = useAuthenticatedUser().map(user => user.email).getOrElse(() => "none")
      return <div data-testid="user">{email} {useIsAdmin() ? "admin" : "user"}</div>
    }

    render(
      <RouterProvider
        router={createMemoryRouter([
          { path: "/", element: <AuthenticatedLayout />, children: [{ index: true, element: <UserProbe /> }] },
        ])}
      />
    )

    expect(await screen.findByTestId("user")).toHaveTextContent("admin@example.com admin")
  })

  test("should offer a passkey between the header and the page", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockResolvedValue(createMockUser())

    renderLayout()

    const prompt = await screen.findByTestId("passkey-prompt")
    expect(prompt.previousElementSibling).toBe(screen.getByTestId("header"))
    expect(prompt.nextElementSibling).toBe(screen.getByRole("main"))
  })

  test("should render header and outlet when authenticated", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockResolvedValue(createMockUser())

    const router = createMemoryRouter([
      {
        path: "/",
        element: <AuthenticatedLayout />,
        children: [
          {
            index: true,
            element: <div data-testid="child">Child Content</div>,
          },
        ],
      },
    ])

    render(<RouterProvider router={router} />)

    await waitFor(() => {
      expect(screen.getByTestId("header")).toBeInTheDocument()
      expect(screen.getByTestId("child")).toBeInTheDocument()
    })
  })

  test("should show a loading indicator and no children while the session check is pending", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockReturnValue(new Promise(() => {}))

    const router = createMemoryRouter([
      {
        path: "/",
        element: <AuthenticatedLayout />,
        children: [
          {
            index: true,
            element: <div data-testid="child">Child Content</div>,
          },
        ],
      },
    ])

    render(<RouterProvider router={router} />)

    expect(screen.getByRole("progressbar", { name: "Loading" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Video Downloader" })).toBeInTheDocument()
    expect(screen.queryByTestId("header")).not.toBeInTheDocument()
    expect(screen.queryByTestId("child")).not.toBeInTheDocument()
  })

  test("should redirect to sign-in when not authenticated", async () => {
    const { getAuthenticationToken } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(None.of())

    renderLayout("/videos")

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sign-in?redirect=%2Fvideos")
    })
    expect(screen.queryByTestId("child")).not.toBeInTheDocument()
  })

  test("should include the encoded query string in the sign-in redirect", async () => {
    const { getAuthenticationToken } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(None.of())
    renderLayout("/videos?search-term=cats&page=2")

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        `/sign-in?redirect=${encodeURIComponent("/videos?search-term=cats&page=2")}`
      )
    })
  })

  test("should redirect to sign-in when the session check returns 401", async () => {
    const { getAuthenticationToken, getAuthenticatedUser, removeAuthenticationToken } =
      await import("~/services/authentication/AuthenticationService")
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockRejectedValue(httpError(401))

    renderLayout("/videos")

    await waitFor(() => {
      expect(removeAuthenticationToken).toHaveBeenCalled()
      expect(mockNavigate).toHaveBeenCalledWith("/sign-in?redirect=%2Fvideos")
    })
  })

  test("should redirect to sign-in without a server check when the token is expired", async () => {
    const { getAuthenticationToken, getAuthenticatedUser, removeAuthenticationToken } =
      await import("~/services/authentication/AuthenticationService")
    vi.mocked(getAuthenticationToken).mockReturnValue(
      Some.of(createMockToken(DateTime.now().minus({ hours: 1 })))
    )

    renderLayout("/videos")

    await waitFor(() => {
      expect(removeAuthenticationToken).toHaveBeenCalled()
      expect(mockNavigate).toHaveBeenCalledWith("/sign-in?redirect=%2Fvideos")
    })
    expect(getAuthenticatedUser).not.toHaveBeenCalled()
  })

  test("should check authentication on mount", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockResolvedValue(createMockUser())

    const router = createMemoryRouter([
      {
        path: "/",
        element: <AuthenticatedLayout />,
        children: [
          {
            index: true,
            element: <div>Child</div>,
          },
        ],
      },
    ])

    render(<RouterProvider router={router} />)

    await waitFor(() => {
      expect(getAuthenticationToken).toHaveBeenCalled()
      expect(getAuthenticatedUser).toHaveBeenCalled()
    })
  })

  test.each([
    ["a network error", new Error("Network Error")],
    ["a server error", httpError(503)],
  ])("should keep the token and show a retry screen when the session check fails with %s", async (_, error) => {
    const { getAuthenticationToken, getAuthenticatedUser, removeAuthenticationToken } =
      await import("~/services/authentication/AuthenticationService")
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockRejectedValue(error)

    renderLayout()

    expect(await screen.findByRole("heading", { name: "Unable to connect" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(removeAuthenticationToken).not.toHaveBeenCalled()
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(screen.queryByTestId("header")).not.toBeInTheDocument()
    expect(screen.queryByTestId("child")).not.toBeInTheDocument()
  })

  test("should re-check the session and render the content when retry succeeds", async () => {
    const { getAuthenticationToken, getAuthenticatedUser } = await import(
      "~/services/authentication/AuthenticationService"
    )
    vi.mocked(getAuthenticationToken).mockReturnValue(Some.of(createMockToken()))
    vi.mocked(getAuthenticatedUser).mockRejectedValueOnce(new Error("Network Error"))

    renderLayout()

    const retryButton = await screen.findByRole("button", { name: "Retry" })
    let resolveUser: (user: ReturnType<typeof createMockUser>) => void = () => {}
    vi.mocked(getAuthenticatedUser).mockReturnValueOnce(new Promise(resolve => { resolveUser = resolve }))
    fireEvent.click(retryButton)

    expect(screen.getByRole("progressbar", { name: "Loading" })).toBeInTheDocument()

    resolveUser(createMockUser())

    expect(await screen.findByTestId("child")).toBeInTheDocument()
    expect(screen.getByTestId("header")).toBeInTheDocument()
    expect(getAuthenticatedUser).toHaveBeenCalledTimes(2)
  })
})
