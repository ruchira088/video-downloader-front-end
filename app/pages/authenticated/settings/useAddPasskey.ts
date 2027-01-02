import { useCallback, useRef, useState } from "react"
import type { Passkey } from "~/models/Passkey"
import { reportError } from "~/services/ErrorReporting"
import { httpStatusCode } from "~/services/http/HttpClient"
import { addPasskey, IncorrectPasswordError, suggestPasskeyName } from "~/services/passkeys/PasskeyService"
import { None, type Option, Some } from "~/types/Option"
import { isPasskeyCancellation } from "~/utils/PasskeyErrors"

type AddPasskey = {
  readonly add: () => Promise<void>
  readonly isAdding: boolean
  /** The user signed in too long ago, so they must confirm their password through `submitPassword`. */
  readonly needsPassword: boolean
  readonly submitPassword: (password: string) => Promise<void>
  readonly cancelPassword: () => void
  readonly errors: string[]
}

const hasStatus = (error: unknown, status: number): boolean =>
  httpStatusCode(error).fold(() => false, (code) => code === status)

// Browsers report it when the device has one of the user's passkeys, and the API when it knows the passkey itself
const isAlreadyAdded = (error: unknown): boolean =>
  (error instanceof DOMException && error.name === "InvalidStateError") || hasStatus(error, 409)

// Axios errors include the submitted password
const withoutRequest = (error: unknown): Error =>
  new Error(`Request failed (status ${httpStatusCode(error).getOrElse(() => 0)})`)

export const useAddPasskey = (onAdded: (passkey: Passkey) => void): AddPasskey => {
  const [isAdding, setIsAdding] = useState(false)
  const [needsPassword, setNeedsPassword] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  // State would be too late to stop the second of two clicks
  const isBusy = useRef(false)

  const run = useCallback(
    async (password: Option<string>): Promise<void> => {
      if (isBusy.current) return

      isBusy.current = true
      setIsAdding(true)
      setErrors([])

      try {
        const passkey = await addPasskey(suggestPasskeyName(navigator.userAgent), password)
        setNeedsPassword(false)
        onAdded(passkey)
      } catch (error: unknown) {
        if (error instanceof IncorrectPasswordError) {
          setErrors(["Incorrect password."])
          return
        }

        setNeedsPassword(hasStatus(error, 403))

        if (isAlreadyAdded(error)) {
          setErrors(["This device already has a passkey for your account."])
        } else if (!hasStatus(error, 403) && !isPasskeyCancellation(error)) {
          reportError("Unable to add a passkey", password.isEmpty() ? error : withoutRequest(error))
          setErrors(["Something went wrong. Please try again."])
        }
      } finally {
        isBusy.current = false
        setIsAdding(false)
      }
    },
    [onAdded]
  )

  const add = useCallback(() => run(None.of()), [run])
  const submitPassword = useCallback((password: string) => run(Some.of(password)), [run])
  const cancelPassword = useCallback(() => {
    setNeedsPassword(false)
    setErrors([])
  }, [])

  return { add, isAdding, needsPassword, submitPassword, cancelPassword, errors }
}
