import React from "react"
import { beforeEach, expect, test, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import ResetPasswordPage from "~/pages/unauthenticated/ResetPasswordPage"
import { axiosClient } from "~/services/http/HttpClient"
import { removeAuthenticationToken } from "~/services/authentication/AuthenticationService"
import { reportError } from "~/services/ErrorReporting"

vi.mock("~/services/authentication/AuthenticationService", () => ({ removeAuthenticationToken: vi.fn() }))
vi.mock("~/services/ErrorReporting", () => ({ reportError: vi.fn() }))

const put = vi.spyOn(axiosClient, "put")
beforeEach(() => {
  vi.clearAllMocks()
  put.mockResolvedValue({ data: {} })
})

const Fragment = () => <output>{useLocation().hash}</output>
const show = (hash = "#userId=some%2Bid&token=test%2Btoken") => render(
  <MemoryRouter initialEntries={["/reset-password" + hash]}>
    <ResetPasswordPage />
    <Fragment />
  </MemoryRouter>
)

const submit = (password: string, confirmation = password) => {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } })
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: confirmation } })
  fireEvent.click(screen.getByRole("button", { name: "Save password" }))
}

test("requests a link without revealing whether the account exists", async () => {
  show("")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "user@example.com" } })
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("If an account exists")
  expect(put).toHaveBeenCalledWith("/users/forgot-password", { email: "user@example.com" })
})

test("removes the fragment and sends the decoded token only with a matching new password", async () => {
  show()
  expect(screen.getByRole("status")).toBeEmptyDOMElement()
  submit(" ")
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a new password")
  submit("new password", "different")
  expect(screen.getByRole("alert")).toHaveTextContent("Passwords do not match")
  expect(put).not.toHaveBeenCalled()
  submit("new password")
  expect(
    await screen.findByText(
      "Password changed. Sign in with your new password. Your passkeys still work, and you can review them in Settings."
    )
  ).toBeVisible()
  expect(put).toHaveBeenCalledWith("/users/id/some%2Bid/reset-password", { token: "test+token", password: "new password" })
  expect(removeAuthenticationToken).toHaveBeenCalledOnce()
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/sign-in")
})

test("offers a fresh link after expiry and sanitizes unexpected errors", async () => {
  show()
  put.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } })
  submit("new password")
  expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired")
  expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/reset-password")
  put.mockRejectedValueOnce(new Error("sensitive payload"))
  submit("new password")
  expect(await screen.findByText(/Unable to complete/)).toBeVisible()
  expect(reportError).toHaveBeenCalledWith("Password recovery", new Error("Request failed (status 0)"))
  expect(removeAuthenticationToken).not.toHaveBeenCalled()
})
