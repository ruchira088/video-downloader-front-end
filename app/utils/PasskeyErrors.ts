/** Whether the user closed the browser's passkey dialog, or the app replaced the request with another one. */
export const isPasskeyCancellation = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")
