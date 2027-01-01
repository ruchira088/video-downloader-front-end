import React, { useCallback, useEffect, useState } from "react"
import { Button } from "@mui/material"
import ErrorMessages from "~/components/error-messages/ErrorMessages"
import type { User } from "~/models/User"
import PasswordDialog from "~/pages/authenticated/settings/PasswordDialog"
import { useAddPasskey } from "~/pages/authenticated/settings/useAddPasskey"
import { useAuthenticatedUser } from "~/providers/AuthenticatedUserProvider"
import { useNotification } from "~/providers/NotificationProvider"
import { takePasswordLogin } from "~/services/authentication/AuthenticationService"
import { reportError } from "~/services/ErrorReporting"
import { type KeySpace, LocalKeyValueStore } from "~/services/kv-store/KeyValueStore"
import { arePasskeysAvailable, getPasskeys } from "~/services/passkeys/PasskeyService"
import styles from "./PasskeyPrompt.module.scss"

const DismissedPromptKeySpace: KeySpace<User["id"], true> = {
  name: "Passkey-Prompt-Dismissed",
  keyEncoder: { encode: (userId) => userId },
  valueCodec: { encode: () => "true", decode: () => true },
}

const dismissedPrompts = new LocalKeyValueStore(DismissedPromptKeySpace)

const isWorthOffering = async (userId: string): Promise<boolean> =>
  dismissedPrompts.get(userId).isEmpty() && (await arePasskeysAvailable()) && (await getPasskeys()).length === 0

/** Offers a passkey to a user who has just typed their password and has no passkeys. */
const PasskeyPrompt = () => {
  const userId = useAuthenticatedUser().map(({ id }) => id).toNullable()
  const { notifySuccess } = useNotification()
  const [isOpen, setIsOpen] = useState(false)

  const onAdded = useCallback(() => {
    setIsOpen(false)
    notifySuccess("Passkey added")
  }, [notifySuccess])

  const { add, isAdding, needsPassword, submitPassword, cancelPassword, errors } = useAddPasskey(onAdded)

  useEffect(() => {
    if (userId !== null && takePasswordLogin()) {
      isWorthOffering(userId)
        .then(setIsOpen)
        .catch((error: unknown) => reportError("Failed to check whether to offer a passkey", error))
    }
  }, [userId])

  if (userId === null || !isOpen) return null

  const dismiss = () => {
    dismissedPrompts.put(userId, true)
    setIsOpen(false)
  }

  return (
    <section className={styles.prompt} aria-label="Passkey suggestion">
      <p className={styles.message}>Sign in faster next time with a passkey</p>
      <div className={styles.actions}>
        <Button variant="contained" size="small" onClick={add} disabled={isAdding}>Add a passkey</Button>
        <Button size="small" onClick={dismiss} disabled={isAdding}>Not now</Button>
      </div>
      {!needsPassword && <ErrorMessages title="Unable to add a passkey" errors={errors} />}
      <PasswordDialog
        isOpen={needsPassword}
        isSubmitting={isAdding}
        errors={errors}
        onSubmit={submitPassword}
        onCancel={cancelPassword}
      />
    </section>
  )
}

export default PasskeyPrompt
