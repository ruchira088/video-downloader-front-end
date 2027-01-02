import { axiosClient } from "~/services/http/HttpClient"
import { enrolInFallback } from "~/services/fallback/FallbackService"
import { AuthenticationToken, StoredAuthenticationToken } from "~/models/AuthenticationToken"
import { type KeySpace, LocalKeyValueStore } from "~/services/kv-store/KeyValueStore"
import { User } from "~/models/User"
import type { Option } from "~/types/Option"
import { zodParse } from "~/types/Zod"

const AuthenticationKey = "Token" as const

const AuthenticationKeySpace: KeySpace<typeof AuthenticationKey, StoredAuthenticationToken> = {
  name: "Authentication",

  keyEncoder: {
    encode(authenticationKey: typeof AuthenticationKey): string {
      return authenticationKey.toString()
    },
  },

  valueCodec: {
    decode(value: string): StoredAuthenticationToken {
      // Lenient on purpose: older stored entries include a `secret`, which Zod strips here.
      return zodParse(StoredAuthenticationToken, JSON.parse(value))
    },

    encode(storedAuthenticationToken: StoredAuthenticationToken): string {
      return JSON.stringify(storedAuthenticationToken)
    },
  },
}

const authenticationKeyValueStore = new LocalKeyValueStore(AuthenticationKeySpace)

export const REDIRECT_QUERY_PARAMETER = "redirect"

export const getAuthenticationToken = (): Option<StoredAuthenticationToken> =>
  authenticationKeyValueStore.get(AuthenticationKey)

// In memory, so that reloading the page does not count as signing in again
let passwordLogin = false

/** Whether the user has just signed in with their password. True once after each login, for the first caller. */
export const takePasswordLogin = (): boolean => {
  const taken = passwordLogin
  passwordLogin = false

  return taken
}

/** Marks the user as signed in. */
export const storeAuthenticationToken = (authenticationToken: AuthenticationToken): void => {
  // Never persist the secret: authentication uses cookies, so the stored token is only
  // a "logged in" marker and the secret would be gratuitous XSS-stealable material.
  const { secret: _secret, ...storedAuthenticationToken } = authenticationToken
  authenticationKeyValueStore.put(AuthenticationKey, storedAuthenticationToken)
  passwordLogin = false
}

export const login = async (email: string, password: string): Promise<AuthenticationToken> => {
  const response = await axiosClient.post("/authentication/login", { email, password })
  const authenticationToken = zodParse(AuthenticationToken, response.data)

  storeAuthenticationToken(authenticationToken)
  passwordLogin = true

  // In the background: signing in never waits for the fallback, nor fails because of it
  void enrolInFallback(email, password)

  return authenticationToken
}

const SESSION_CHECK_TIMEOUT_MS = 15_000

export const getAuthenticatedUser = async (): Promise<User> => {
  // A 401 here is an expected answer ("not signed in") handled by the caller,
  // so the interceptor must not hard-redirect to the sign-in page. The timeout bounds how long
  // the authenticated layout's loading screen can wait on a stalled connection.
  const response = await axiosClient.get(
    "/authentication/user",
    { skipUnauthenticatedRedirect: true, timeout: SESSION_CHECK_TIMEOUT_MS }
  )
  return zodParse(User, response.data)
}

export const logout = async (): Promise<User> => {
  try {
    const response = await axiosClient.delete("authentication/logout")

    return zodParse(User, response.data)
  } finally {
    removeAuthenticationToken()
  }
}

export const removeAuthenticationToken = (): Option<StoredAuthenticationToken> =>
  authenticationKeyValueStore.remove(AuthenticationKey)
