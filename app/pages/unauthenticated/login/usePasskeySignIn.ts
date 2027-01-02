import { useCallback, useEffect, useRef, useState } from "react"
import type { AuthenticationToken } from "~/models/AuthenticationToken"
import type { Ceremony } from "~/models/Passkey"
import { reportError } from "~/services/ErrorReporting"
import { finishPasskeyLogin, startPasskeyLogin } from "~/services/passkeys/PasskeyService"
import { extractErrorMessages } from "~/utils/ErrorMessages"
import { isPasskeyCancellation } from "~/utils/PasskeyErrors"

// The server forgets a ceremony after this long, so a page left open needs a new one before then
const CEREMONY_LIFETIME_MS = 10 * 60 * 1000
const AUTOFILL_RENEWAL_MS = 8 * 60 * 1000
const AGE_CHECK_INTERVAL_MS = 15 * 1000

// A browser that refuses to start a request fails it at once, with the same error as a user who cancels it
const SHORTEST_USER_RESPONSE_MS = 1000

const REJECTED_MESSAGE = "This passkey wasn't accepted. Sign in with your password instead."
const EXPIRED_MESSAGE = "Signing in took too long. Try again."
const REFUSED_MESSAGE = "Your browser didn't ask for a passkey. Try again."

const signInErrors = (error: unknown, startedAt: number): string[] =>
  extractErrorMessages(error, {
    401: Date.now() - startedAt >= CEREMONY_LIFETIME_MS ? EXPIRED_MESSAGE : REJECTED_MESSAGE
  })

/** Calls `renew` once the request is too old. It compares times, since timers stop while a device sleeps. */
const renewWhenOld = (startedAt: number, renew: () => void): (() => void) => {
  const check = () => {
    if (Date.now() - startedAt >= AUTOFILL_RENEWAL_MS) renew()
  }

  const interval = setInterval(check, AGE_CHECK_INTERVAL_MS)
  document.addEventListener("visibilitychange", check)

  return () => {
    clearInterval(interval)
    document.removeEventListener("visibilitychange", check)
  }
}

type PasskeySignIn = {
  readonly isAvailable: boolean
  readonly isSigningIn: boolean
  readonly errors: string[]
  readonly signIn: () => Promise<void>
}

const supportsAutofill = async (): Promise<boolean> =>
  typeof PublicKeyCredential.isConditionalMediationAvailable === "function" &&
  (await PublicKeyCredential.isConditionalMediationAvailable())

const requestPasskey = async (
  { options }: Ceremony<PublicKeyCredentialRequestOptionsJSON>,
  request: Pick<CredentialRequestOptions, "mediation" | "signal">
): Promise<PublicKeyCredential> => {
  const credential = await navigator.credentials.get({
    ...request,
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
  })

  if (credential === null) {
    throw new Error("The browser did not return a passkey")
  }

  return credential as PublicKeyCredential
}

/**
 * Signs in with a passkey, either one chosen from the autofill list of a field whose `autocomplete` includes
 * `webauthn`, or through `signIn`. A browser allows one request at a time, so each request aborts the previous one.
 */
export const usePasskeySignIn = (onAuthenticate: (token: AuthenticationToken) => void): PasskeySignIn => {
  const [isAvailable, setIsAvailable] = useState(false)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  const currentRequest = useRef<AbortController>(null)
  // State would be too late to stop the second of two clicks
  const isBusy = useRef(false)

  const latestOnAuthenticate = useRef(onAuthenticate)
  useEffect(() => {
    latestOnAuthenticate.current = onAuthenticate
  }, [onAuthenticate])

  const replaceRequest = useCallback((): AbortSignal => {
    currentRequest.current?.abort()
    currentRequest.current = new AbortController()

    return currentRequest.current.signal
  }, [])

  const setBusy = useCallback((busy: boolean) => {
    isBusy.current = busy
    setIsSigningIn(busy)
  }, [])

  const finish = useCallback(
    async (ceremonyId: string, credential: PublicKeyCredential, signal: AbortSignal): Promise<void> => {
      const token = await finishPasskeyLogin(ceremonyId, credential)

      if (!signal.aborted) {
        latestOnAuthenticate.current(token)
      }
    },
    []
  )

  const startAutofill = useCallback(async function restart(): Promise<void> {
    const signal = replaceRequest()
    const startedAt = Date.now()
    const cancelRenewal = renewWhenOld(startedAt, () => void restart())
    signal.addEventListener("abort", cancelRenewal)

    // Set once the user has chosen a passkey: until then, everything happens without them knowing
    let isChosen = false
    let requestedAt = Number.POSITIVE_INFINITY

    try {
      const maybeCeremony = await startPasskeyLogin()
      if (signal.aborted) return

      const ceremony = maybeCeremony.toNullable()
      setIsAvailable(ceremony !== null)

      if (ceremony === null || !(await supportsAutofill())) {
        cancelRenewal()
        return
      }
      if (signal.aborted) return

      requestedAt = Date.now()
      const credential = await requestPasskey(ceremony, { mediation: "conditional", signal })
      if (signal.aborted) return

      isChosen = true
      cancelRenewal()
      setBusy(true)
      setErrors([])
      await finish(ceremony.ceremonyId, credential, signal)
    } catch (error: unknown) {
      if (signal.aborted) return

      if (!isPasskeyCancellation(error)) {
        reportError("Unable to sign in with a passkey from autofill", error)
      }

      if (isChosen) {
        setErrors(signInErrors(error, startedAt))
        setBusy(false)
        void restart()
      } else if (isPasskeyCancellation(error) && Date.now() - requestedAt >= SHORTEST_USER_RESPONSE_MS) {
        void restart()
      }
    }
  }, [replaceRequest, setBusy, finish])

  const signIn = useCallback(async (): Promise<void> => {
    if (isBusy.current) return

    const signal = replaceRequest()
    setBusy(true)
    setErrors([])
    const startedAt = Date.now()
    let requestedAt = Number.POSITIVE_INFINITY

    try {
      const ceremony = (await startPasskeyLogin()).toNullable()
      if (signal.aborted) return

      if (ceremony === null) {
        setIsAvailable(false)
        setBusy(false)
        return
      }

      requestedAt = Date.now()
      const credential = await requestPasskey(ceremony, { signal })
      if (signal.aborted) return

      await finish(ceremony.ceremonyId, credential, signal)
    } catch (error: unknown) {
      if (signal.aborted) return

      if (!isPasskeyCancellation(error)) {
        reportError("Unable to sign in with a passkey", error)
        setErrors(signInErrors(error, startedAt))
      } else if (Date.now() - requestedAt < SHORTEST_USER_RESPONSE_MS) {
        setErrors([REFUSED_MESSAGE])
      }

      setBusy(false)
      void startAutofill()
    }
  }, [replaceRequest, setBusy, finish, startAutofill])

  useEffect(() => {
    // The setState happens after an await, so this is an async load rather than a cascading render.
    // oxlint-disable-next-line react/set-state-in-effect
    void startAutofill()

    return () => currentRequest.current?.abort()
  }, [startAutofill])

  return { isAvailable, isSigningIn, errors, signIn }
}
