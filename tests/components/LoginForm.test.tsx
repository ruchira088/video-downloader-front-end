import { describe, expect, test, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import LoginForm from "~/pages/unauthenticated/login/components/login-form/LoginForm"
import { MemoryRouter } from "react-router"
import React from "react"
import { buildAuthenticationToken } from "../fixtures"

// Mock the authentication service
vi.mock("~/services/authentication/AuthenticationService", () => ({
  login: vi.fn(),
  REDIRECT_QUERY_PARAMETER: "redirect",
}))

vi.mock("~/pages/unauthenticated/login/usePasskeySignIn", () => ({
  usePasskeySignIn: vi.fn(),
}))

import { login } from "~/services/authentication/AuthenticationService"
import { usePasskeySignIn } from "~/pages/unauthenticated/login/usePasskeySignIn"

const mockLogin = vi.mocked(login)
const mockUsePasskeySignIn = vi.mocked(usePasskeySignIn)
const passkeys = { isAvailable: false, isSigningIn: false, errors: [], signIn: vi.fn() }

const renderWithRouter = (ui: React.ReactElement) => {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe("LoginForm", () => {
  const mockOnAuthenticate = vi.fn()
  const mockToken = buildAuthenticationToken()

  beforeEach(() => {
    vi.clearAllMocks()
    mockUsePasskeySignIn.mockReturnValue(passkeys)
  })

  describe("Passkeys", () => {
    test("should not be mentioned where they are unavailable", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.queryByText(/passkey/i)).not.toBeInTheDocument()
    })

    test("should be offered by a button that does not submit the form", async () => {
      const user = userEvent.setup()
      mockUsePasskeySignIn.mockReturnValue({ ...passkeys, isAvailable: true })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.click(screen.getByRole("button", { name: "Sign in with a passkey" }))

      expect(mockUsePasskeySignIn).toHaveBeenCalledWith(mockOnAuthenticate)
      expect(passkeys.signIn).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(/cannot be empty/i)).not.toBeInTheDocument()
    })

    test("should disable both buttons while signing in with a passkey", () => {
      mockUsePasskeySignIn.mockReturnValue({ ...passkeys, isAvailable: true, isSigningIn: true })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByRole("button", { name: /passkey/i })).toBeDisabled()
      expect(screen.getByRole("button", { name: /login/i })).toBeDisabled()
    })

    test("should disable the button while signing in with a password", async () => {
      const user = userEvent.setup()
      mockLogin.mockImplementation(() => new Promise(() => {}))
      mockUsePasskeySignIn.mockReturnValue({ ...passkeys, isAvailable: true })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123{enter}")

      expect(screen.getByRole("button", { name: /passkey/i })).toBeDisabled()
    })

    test("should show why signing in with one failed", () => {
      mockUsePasskeySignIn.mockReturnValue({ ...passkeys, isAvailable: true, errors: ["Not accepted"] })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByText("Not accepted")).toBeInTheDocument()
    })
  })

  describe("Initial Render", () => {
    test("should keep the return page on the link to sign up", () => {
      render(
        <MemoryRouter initialEntries={["/sign-in?redirect=%2Fvideo%2Fabc"]}>
          <LoginForm onAuthenticate={mockOnAuthenticate} />
        </MemoryRouter>
      )

      expect(screen.getByRole("link", { name: /sign up/i })).toHaveAttribute("href", "/sign-up?redirect=%2Fvideo%2Fabc")
    })

    test("should link to sign up without a return page when there is none", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByRole("link", { name: /sign up/i })).toHaveAttribute("href", "/sign-up")
    })

    test("should render email input", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    })

    test("should render password input", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByLabelText("Password")).toBeInTheDocument()
    })

    test("should render login button", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByRole("button", { name: /login/i })).toBeInTheDocument()
    })

    test("should have empty inputs initially", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByLabelText(/email/i)).toHaveValue("")
      expect(screen.getByLabelText("Password")).toHaveValue("")
    })

    test("should have email input with type email", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByLabelText(/email/i)).toHaveAttribute("type", "email")
    })

    test("should have password input with type password", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password")
    })

    test("should have name and autocomplete attributes for autofill", () => {
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      const emailInput = screen.getByLabelText(/email/i)
      expect(emailInput).toHaveAttribute("name", "email")
      expect(emailInput).toHaveAttribute("autocomplete", "username webauthn")

      const passwordInput = screen.getByLabelText("Password")
      expect(passwordInput).toHaveAttribute("name", "password")
      expect(passwordInput).toHaveAttribute("autocomplete", "current-password")
    })

    test("should toggle password visibility when clicking visibility button", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      const passwordInput = screen.getByLabelText("Password")
      expect(passwordInput).toHaveAttribute("type", "password")

      // Click the visibility toggle button
      const toggleButton = screen.getByRole("button", { name: /show password/i })
      await user.click(toggleButton)

      // Password should now be visible (type text)
      expect(passwordInput).toHaveAttribute("type", "text")

      // Button should now say "Hide password"
      const hideButton = screen.getByRole("button", { name: /hide password/i })
      await user.click(hideButton)

      // Password should be hidden again
      expect(passwordInput).toHaveAttribute("type", "password")
    })
  })

  describe("Input Handling", () => {
    test("should update email value on input", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      const emailInput = screen.getByLabelText(/email/i)
      await user.type(emailInput, "test@example.com")

      expect(emailInput).toHaveValue("test@example.com")
    })

    test("should update password value on input", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      const passwordInput = screen.getByLabelText("Password")
      await user.type(passwordInput, "secretpassword")

      expect(passwordInput).toHaveValue("secretpassword")
    })
  })

  describe("Validation", () => {
    test("should show error when email is empty on submit", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      // Fill password but leave email empty
      await user.type(screen.getByLabelText("Password"), "password123")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText(/cannot be empty/i)).toBeInTheDocument()
      })
    })

    test("should show error when password is empty on submit", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      // Fill email but leave password empty
      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText(/cannot be empty/i)).toBeInTheDocument()
      })
    })

    test("should show both errors when both fields empty", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        const errors = screen.getAllByText(/cannot be empty/i)
        expect(errors).toHaveLength(2)
      })
    })

    test("should not call login when validation fails", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.click(screen.getByRole("button", { name: /login/i }))

      expect(mockLogin).not.toHaveBeenCalled()
    })

    test("should clear errors when user types", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      // Submit to trigger errors
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getAllByText(/cannot be empty/i)).toHaveLength(2)
      })

      // Type in email field
      await user.type(screen.getByLabelText(/email/i), "a")

      await waitFor(() => {
        expect(screen.queryByText(/cannot be empty/i)).not.toBeInTheDocument()
      })
    })

    test("should treat whitespace-only as empty", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "   ")
      await user.type(screen.getByLabelText("Password"), "password123")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText(/cannot be empty/i)).toBeInTheDocument()
      })
    })
  })

  describe("Successful Login", () => {
    test("should call login with email and password", async () => {
      const user = userEvent.setup()
      mockLogin.mockResolvedValue(mockToken)
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(mockLogin).toHaveBeenCalledWith("test@example.com", "password123")
      })
    })

    test("should submit when pressing Enter in a field", async () => {
      const user = userEvent.setup()
      mockLogin.mockResolvedValue(mockToken)
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123{enter}")

      await waitFor(() => {
        expect(mockLogin).toHaveBeenCalledWith("test@example.com", "password123")
      })
    })

    test("should call onAuthenticate with token on success", async () => {
      const user = userEvent.setup()
      mockLogin.mockResolvedValue(mockToken)
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(mockOnAuthenticate).toHaveBeenCalledWith(mockToken)
      })
    })
  })

  describe("Submission Guard", () => {
    test("should disable the login button while submitting", async () => {
      const user = userEvent.setup()
      mockLogin.mockImplementation(() => new Promise(() => {})) // Never resolves
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /logging in/i })).toBeDisabled()
      })
    })

    test("should only call login once when clicked twice while in flight", async () => {
      const user = userEvent.setup()
      mockLogin.mockImplementation(() => new Promise(() => {})) // Never resolves
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "password123")

      const loginButton = screen.getByRole("button", { name: /login/i })
      await user.click(loginButton)

      await waitFor(() => {
        expect(loginButton).toBeDisabled()
      })

      // Force a second click even though the button is disabled
      fireEvent.click(loginButton)

      expect(mockLogin).toHaveBeenCalledTimes(1)
    })

    test("should re-enable the login button after a failure", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue({ response: { status: 401 } })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /login/i })).toBeEnabled()
      })
    })
  })

  describe("Failed Login", () => {
    test("should display error message on 401 failure", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue({ response: { status: 401 } })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText("Invalid email or password. Please try again.")).toBeInTheDocument()
      })
    })

    test("should not call onAuthenticate on failure", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue({ response: { status: 401 } })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText("Invalid email or password. Please try again.")).toBeInTheDocument()
      })
      expect(mockOnAuthenticate).not.toHaveBeenCalled()
    })

    test("should handle multiple error messages from API", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue({
        response: {
          status: 400,
          data: { errors: ["Error 1", "Error 2", "Error 3"] }
        }
      })
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText("Error 1")).toBeInTheDocument()
        expect(screen.getByText("Error 2")).toBeInTheDocument()
        expect(screen.getByText("Error 3")).toBeInTheDocument()
      })
    })

    test("should handle null/undefined error gracefully", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue(null)
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText("An unexpected error occurred. Please try again.")).toBeInTheDocument()
      })
      expect(mockOnAuthenticate).not.toHaveBeenCalled()
    })

    test("should handle Error object", async () => {
      const user = userEvent.setup()
      mockLogin.mockRejectedValue(new Error("Network error"))
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.type(screen.getByLabelText(/email/i), "test@example.com")
      await user.type(screen.getByLabelText("Password"), "wrongpassword")
      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByText("Network error")).toBeInTheDocument()
      })
    })
  })

  describe("Input Error States", () => {
    test("should show TextField in error state when validation fails", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.click(screen.getByRole("button", { name: /login/i }))

      // MUI TextField with error shows aria-invalid
      await waitFor(() => {
        expect(screen.getByLabelText(/email/i)).toHaveAttribute("aria-invalid", "true")
        expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true")
      })
    })

    test("should remove error state when user types", async () => {
      const user = userEvent.setup()
      renderWithRouter(<LoginForm onAuthenticate={mockOnAuthenticate} />)

      await user.click(screen.getByRole("button", { name: /login/i }))

      await waitFor(() => {
        expect(screen.getByLabelText(/email/i)).toHaveAttribute("aria-invalid", "true")
      })

      await user.type(screen.getByLabelText(/email/i), "a")

      await waitFor(() => {
        expect(screen.getByLabelText(/email/i)).toHaveAttribute("aria-invalid", "false")
      })
    })
  })
})
