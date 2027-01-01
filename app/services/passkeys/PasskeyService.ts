import { AuthenticationToken } from "~/models/AuthenticationToken"
import { ListResponse } from "~/models/ListResponse"
import { Ceremony, Passkey } from "~/models/Passkey"
import { storeAuthenticationToken } from "~/services/authentication/AuthenticationService"
import { axiosClient, httpStatusCode } from "~/services/http/HttpClient"
import { None, Option, Some } from "~/types/Option"
import { zodParse } from "~/types/Zod"

// Not every browser that has passkeys can read the options in the JSON form that the API sends
const isSupported = (): boolean =>
  typeof PublicKeyCredential !== "undefined" &&
  typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function" &&
  typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function"

/** A browser only accepts a relying party ID that is the page's host, or a parent domain of it. */
const isOnRelyingParty = (rpId: string): boolean =>
  window.location.hostname === rpId || window.location.hostname.endsWith(`.${rpId}`)

const passkeyUrl = (id: string): string => `/authentication/passkeys/id/${encodeURIComponent(id)}`

/** `None` when this browser, or the address of this page, cannot use passkeys. */
export const startPasskeyLogin = async (): Promise<Option<Ceremony<PublicKeyCredentialRequestOptionsJSON>>> => {
  if (!isSupported()) {
    return None.of()
  }

  const response = await axiosClient.post("/authentication/passkeys/login/options")
  const ceremony = zodParse(Ceremony<PublicKeyCredentialRequestOptionsJSON>(), response.data)

  return Some.of(ceremony).filter(({ options }) => Option.fromNullable(options.rpId).fold(() => false, isOnRelyingParty))
}

/** Unlike a password login, this cannot enrol the user in the fallback API, which needs their password. */
export const finishPasskeyLogin = async (
  ceremonyId: string,
  credential: PublicKeyCredential
): Promise<AuthenticationToken> => {
  const response = await axiosClient.post("/authentication/passkeys/login", {
    ceremonyId,
    credential: credential.toJSON(),
  })
  const authenticationToken = zodParse(AuthenticationToken, response.data)
  storeAuthenticationToken(authenticationToken)

  return authenticationToken
}

/** The API knows the relying party ID, so this asks it for login options and leaves them unused. */
export const arePasskeysAvailable = async (): Promise<boolean> => !(await startPasskeyLogin()).isEmpty()

export class IncorrectPasswordError extends Error {
  constructor() {
    super("Incorrect password")
  }
}

const startRegistration = async (
  password: Option<string>
): Promise<Ceremony<PublicKeyCredentialCreationOptionsJSON>> => {
  try {
    const response = await axiosClient.post(
      "/authentication/passkeys/registration/options",
      password.fold<{ password?: string }>(() => ({}), (value) => ({ password: value }))
    )

    return zodParse(Ceremony<PublicKeyCredentialCreationOptionsJSON>(), response.data)
  } catch (error: unknown) {
    // A 400 to a later request is about the passkey, so only this one can tell
    const isPasswordRejected = !password.isEmpty() && httpStatusCode(error).fold(() => false, (status) => status === 400)
    throw isPasswordRejected ? new IncorrectPasswordError() : error
  }
}

/** The API only needs the password (and answers 403 without it) when the user signed in over 10 minutes ago. */
export const addPasskey = async (name: string, password: Option<string>): Promise<Passkey> => {
  const { ceremonyId, options } = await startRegistration(password)

  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
  })

  if (credential === null) {
    throw new Error("The browser did not return a passkey")
  }

  const response = await axiosClient.post("/authentication/passkeys", {
    ceremonyId,
    name,
    credential: (credential as PublicKeyCredential).toJSON(),
  })

  return zodParse(Passkey, response.data)
}

export const getPasskeys = async (): Promise<Passkey[]> => {
  const response = await axiosClient.get("/authentication/passkeys")

  return zodParse(ListResponse(Passkey), response.data).results
}

export const renamePasskey = async (id: string, name: string): Promise<Passkey> => {
  const response = await axiosClient.put(passkeyUrl(id), { name })

  return zodParse(Passkey, response.data)
}

export const deletePasskey = async (id: string): Promise<Passkey> => {
  const response = await axiosClient.delete(passkeyUrl(id))

  return zodParse(Passkey, response.data)
}

// In this order, since most user agents also name the browsers and systems they are compatible with
const BROWSERS: [RegExp, string][] = [
  [/Edg(A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/(Firefox|FxiOS)\//, "Firefox"],
  [/(Chrome|CriOS)\//, "Chrome"],
  [/Safari\//, "Safari"],
]

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
]

const firstMatch = (candidates: [RegExp, string][], userAgent: string): Option<string> =>
  Option.fromNullable(candidates.find(([pattern]) => pattern.test(userAgent))).map(([, name]) => name)

export const suggestPasskeyName = (userAgent: string): string =>
  firstMatch(BROWSERS, userAgent)
    .flatMap((browser) => firstMatch(SYSTEMS, userAgent).map((system) => `${browser} on ${system}`))
    .getOrElse(() => "Passkey")
