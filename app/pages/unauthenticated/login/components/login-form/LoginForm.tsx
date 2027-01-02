import React, { type FC, useState } from "react"
import { Button, TextField } from "@mui/material"
import { login } from "~/services/authentication/AuthenticationService"
import { type AuthenticationToken } from "~/models/AuthenticationToken"
import styles from "./LoginForm.module.scss"
import ErrorMessages from "~/components/error-messages/ErrorMessages"
import { Link } from "react-router"
import { onFieldChange, useRedirectParameter, withRedirectParameter } from "~/pages/unauthenticated/AuthFormHelpers"
import { extractErrorMessages } from "~/utils/ErrorMessages"
import AuthFormHeader from "~/pages/unauthenticated/components/AuthFormHeader"
import PasswordField from "~/pages/unauthenticated/components/PasswordField"
import { usePasskeySignIn } from "~/pages/unauthenticated/login/usePasskeySignIn"

interface Errors {
  email: string | null
  password: string | null
  response: string[]
}

const EMPTY_ERRORS: Errors = { email: null, password: null, response: [] }

type LoginFormProps = {
  onAuthenticate: (token: AuthenticationToken) => void
}

const LoginForm: FC<LoginFormProps> = props => {
  const redirect = useRedirectParameter()
  const [email, setEmail] = useState<string>("")
  const [password, setPassword] = useState<string>("")
  const [errors, setErrors] = useState<Errors>(EMPTY_ERRORS)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const passkeys = usePasskeySignIn(props.onAuthenticate)
  const isSigningIn = isSubmitting || passkeys.isSigningIn

  const onChange = onFieldChange(() => setErrors(EMPTY_ERRORS))

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (isSigningIn) return

    const isEmailValid = validateNonEmpty("email", email)
    const isPasswordValid = validateNonEmpty("password", password)

    if (isEmailValid && isPasswordValid) {
      setIsSubmitting(true)
      try {
        const authenticationToken = await login(email, password)
        props.onAuthenticate(authenticationToken)
      } catch (error: unknown) {
        const errorMessages = extractErrorMessages(error, { 401: "Invalid email or password. Please try again." })
        setErrors(errors => ({
          ...errors,
          response: errorMessages,
        }))
      } finally {
        setIsSubmitting(false)
      }
    }
  }

  const onPasskeySignIn = () => {
    setErrors(EMPTY_ERRORS)
    void passkeys.signIn()
  }

  const validateNonEmpty = (field: "email" | "password", value: string) => {
    if (value.trim().length === 0) {
      setErrors(errors => ({ ...errors, [field]: "Cannot be empty" }))
      return false
    } else return true
  }

  return (
    <div className={styles.loginForm}>
      <AuthFormHeader subtitle="Sign in to your account" />
      <form className={styles.loginFormBody} onSubmit={onSubmit} noValidate>
        <TextField
          error={errors.email != null}
          value={email}
          onChange={onChange(setEmail)}
          label="Email"
          helperText={errors.email}
          type="email"
          name="email"
          autoComplete="username webauthn"
          className={styles.textField}
          fullWidth
        />
        <PasswordField
          error={errors.password != null}
          value={password}
          onChange={onChange(setPassword)}
          helperText={errors.password}
          label="Password"
          name="password"
          autoComplete="current-password"
          className={styles.textField}
        />
        <div className={styles.loginButton}>
          <Button type="submit" variant="contained" color="primary" disabled={isSigningIn}>
            {isSubmitting ? "Logging In..." : "Login"}
          </Button>
        </div>
        {passkeys.isAvailable && (
          <Button variant="outlined" fullWidth disabled={isSigningIn} onClick={onPasskeySignIn}>
            Sign in with a passkey
          </Button>
        )}
      </form>
      <ErrorMessages errors={[...errors.response, ...passkeys.errors]} />
      <div className={styles.signupLink}>
        <Link to="/reset-password">Forgot password?</Link>
      </div>
      <div className={styles.signupLink}>
        Don't have an account? <Link to={withRedirectParameter("/sign-up", redirect)}>Sign up</Link>
      </div>
    </div>
  )
}

export default LoginForm
