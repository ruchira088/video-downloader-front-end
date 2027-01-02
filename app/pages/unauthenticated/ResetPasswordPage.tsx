import React, { useEffect, useState } from "react"
import { Alert, Button, TextField } from "@mui/material"
import { Link, useLocation, useNavigate } from "react-router"
import Helmet from "~/components/helmet/Helmet"
import { removeAuthenticationToken } from "~/services/authentication/AuthenticationService"
import { requestPasswordReset, resetPassword } from "~/services/user/UserService"
import { httpStatusCode } from "~/services/http/HttpClient"
import { reportError } from "~/services/ErrorReporting"
import AuthFormHeader from "./components/AuthFormHeader"
import PasswordField from "./components/PasswordField"
import page from "./login/LoginPage.module.scss"
import styles from "./login/components/login-form/LoginForm.module.scss"

const ResetPasswordPage = () => {
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const [link] = useState(() => new URLSearchParams(hash.slice(1)))
  const userId = link.get("userId")
  const token = link.get("token")
  const resetting = Boolean(userId && token)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (hash) void navigate(pathname, { replace: true })
  }, [hash, navigate, pathname])

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    if (resetting && (!password.trim() || password !== confirmation)) {
      setError(!password.trim() ? "Enter a new password." : "Passwords do not match.")
      return
    }
    setPending(true)
    setError("")
    try {
      if (userId && token) {
        await resetPassword(userId, token, password)
        removeAuthenticationToken()
        setPassword("")
        setConfirmation("")
      } else {
        await requestPasswordReset(email.trim())
      }
      setDone(true)
    } catch (failure) {
      const status = httpStatusCode(failure).getOrElse(() => 0)
      if (resetting && status === 404) {
        setError("This link is invalid or has expired. Request a new link.")
      } else {
        // Axios errors include the submitted password and token.
        reportError("Password recovery", new Error(`Request failed (status ${status})`))
        setError("Unable to complete your request. Please try again.")
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <main className={page.loginPage}>
      <Helmet title="Reset password" />
      <div className={styles.loginForm}>
        <AuthFormHeader subtitle={resetting ? "Choose a new password" : "Reset your password"} />
        {done ? (
          <Alert severity="success">
            {resetting ? "Password changed. Sign in with your new password. Your passkeys still work, and you can review " +
              "them in Settings." :
              "If an account exists for this email, a reset link will arrive shortly."}
          </Alert>
        ) : (
          <form className={styles.loginFormBody} onSubmit={submit}>
            {resetting ? (
              <>
                <PasswordField label="New password" name="password" autoComplete="new-password"
                  value={password} onChange={event => setPassword(event.target.value)} error={false} helperText={null} />
                <PasswordField label="Confirm password" name="confirmation" autoComplete="new-password"
                  value={confirmation} onChange={event => setConfirmation(event.target.value)} error={false} helperText={null} />
              </>
            ) : (
              <TextField label="Email" name="email" type="email" autoComplete="email" required fullWidth
                value={email} onChange={event => setEmail(event.target.value)} />
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Button type="submit" variant="contained" disabled={pending}>
              {resetting ? "Save password" : "Send reset link"}
            </Button>
          </form>
        )}
        {resetting && !done && <div className={styles.signupLink}><a href="/reset-password">Request a new link</a></div>}
        <div className={styles.signupLink}><Link to="/sign-in">Back to sign in</Link></div>
      </div>
    </main>
  )
}

export default ResetPasswordPage
