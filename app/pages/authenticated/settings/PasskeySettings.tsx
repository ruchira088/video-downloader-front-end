import React, { type FC, useCallback, useEffect, useState } from "react"
import {
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Tooltip,
} from "@mui/material"
import DeleteIcon from "@mui/icons-material/Delete"
import EditableLabel from "~/components/editable-label/EditableLabel"
import ErrorMessages from "~/components/error-messages/ErrorMessages"
import Timestamp from "~/components/timestamp/Timestamp"
import type { Passkey } from "~/models/Passkey"
import { useNotification } from "~/providers/NotificationProvider"
import { reportError } from "~/services/ErrorReporting"
import { arePasskeysAvailable, deletePasskey, getPasskeys, renamePasskey } from "~/services/passkeys/PasskeyService"
import { None, type Option, Some } from "~/types/Option"
import PasswordDialog from "./PasswordDialog"
import { useAddPasskey } from "./useAddPasskey"
import styles from "./Settings.module.scss"

type AddPasskeyProps = { readonly onAdded: (passkey: Passkey) => void }

const AddPasskey: FC<AddPasskeyProps> = ({ onAdded }) => {
  const { add, isAdding, needsPassword, submitPassword, cancelPassword, errors } = useAddPasskey(onAdded)

  return (
    <>
      <Button variant="contained" onClick={add} disabled={isAdding}>Add a passkey</Button>
      {!needsPassword && <ErrorMessages title="Unable to add a passkey" errors={errors} />}
      <PasswordDialog
        isOpen={needsPassword}
        isSubmitting={isAdding}
        errors={errors}
        onSubmit={submitPassword}
        onCancel={cancelPassword}
      />
    </>
  )
}

type RemovePasskeyProps = { readonly passkey: Passkey; readonly onRemoved: () => void }

const RemovePasskey: FC<RemovePasskeyProps> = ({ passkey, onRemoved }) => {
  const { notifyError } = useNotification()
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const closeDialog = () => setIsDialogOpen(false)

  const onConfirm = async () => {
    setIsRemoving(true)

    try {
      await deletePasskey(passkey.id)
      onRemoved()
    } catch (error: unknown) {
      notifyError("Failed to remove the passkey", error)
    } finally {
      setIsRemoving(false)
      closeDialog()
    }
  }

  return (
    <>
      <Tooltip title="Remove">
        <IconButton aria-label={`Remove ${passkey.name}`} onClick={() => setIsDialogOpen(true)}>
          <DeleteIcon />
        </IconButton>
      </Tooltip>
      <Dialog open={isDialogOpen} onClose={isRemoving ? undefined : closeDialog} maxWidth="xs" fullWidth>
        <DialogTitle>Remove {passkey.name}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            You won't be able to sign in with this passkey. Your device may still list it until you remove it there.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={isRemoving}>Cancel</Button>
          <Button color="warning" variant="contained" onClick={onConfirm} disabled={isRemoving}>Remove</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

type PasskeyListProps = {
  readonly passkeys: Passkey[]
  readonly onRenamed: (passkey: Passkey) => void
  readonly onRemoved: (id: string) => void
}

const PasskeyList: FC<PasskeyListProps> = ({ passkeys, onRenamed, onRemoved }) =>
  passkeys.length === 0 ? (
    <p className={styles.secondary}>You haven't added any passkeys yet.</p>
  ) : (
    <ul className={styles.passkeys}>
      {passkeys.map((passkey) => (
        <li key={passkey.id} className={styles.passkey}>
          <div className={styles.details}>
            <div className={styles.name}>
              <EditableLabel
                textValue={passkey.name}
                fieldName="name"
                onUpdateText={(name) => renamePasskey(passkey.id, name).then(onRenamed)}
              />
            </div>
            <Timestamp className={styles.secondary} prefix="Added" timestamp={passkey.createdAt} />
            {passkey.lastUsedAt.fold(
              () => <div className={styles.secondary}>Never used</div>,
              (lastUsedAt) => <Timestamp className={styles.secondary} prefix="Last used" timestamp={lastUsedAt} />
            )}
          </div>
          <RemovePasskey passkey={passkey} onRemoved={() => onRemoved(passkey.id)} />
        </li>
      ))}
    </ul>
  )

const PasskeySettings = () => {
  // None while loading; Some(None) when the passkeys could not be loaded.
  const [passkeys, setPasskeys] = useState<Option<Option<Passkey[]>>>(None.of())
  // None until it is known
  const [isAvailable, setIsAvailable] = useState<Option<boolean>>(None.of())

  useEffect(() => {
    getPasskeys()
      .then((results) => setPasskeys(Some.of(Some.of(results))))
      .catch((error: unknown) => {
        reportError("Failed to fetch the passkeys", error)
        setPasskeys(Some.of(None.of()))
      })

    arePasskeysAvailable()
      .then((available) => setIsAvailable(Some.of(available)))
      .catch((error: unknown) => {
        reportError("Failed to check whether passkeys are available", error)
        setIsAvailable(Some.of(false))
      })
  }, [])

  const updatePasskeys = useCallback(
    (update: (passkeys: Passkey[]) => Passkey[]) => setPasskeys((current) => current.map((loaded) => loaded.map(update))),
    []
  )

  const onAdded = useCallback((added: Passkey) => updatePasskeys((current) => [...current, added]), [updatePasskeys])

  const onRenamed = (renamed: Passkey) =>
    updatePasskeys((current) => current.map((passkey) => (passkey.id === renamed.id ? renamed : passkey)))

  const onRemoved = (id: string) => updatePasskeys((current) => current.filter((passkey) => passkey.id !== id))

  return (
    <section className={styles.section} aria-labelledby="passkeys-heading">
      <h2 id="passkeys-heading">Passkeys</h2>
      <p>Sign in with your fingerprint, face or screen lock instead of your password.</p>
      {passkeys.fold(
        () => <CircularProgress size={24} aria-label="Loading passkeys" />,
        (maybePasskeys) =>
          maybePasskeys.fold(
            () => <p className={styles.secondary}>Unable to load your passkeys.</p>,
            (loaded) => <PasskeyList passkeys={loaded} onRenamed={onRenamed} onRemoved={onRemoved} />
          )
      )}
      {isAvailable
        .map((available) =>
          available ? (
            <AddPasskey onAdded={onAdded} />
          ) : (
            <p className={styles.secondary}>Passkeys can't be added from this browser or address.</p>
          )
        )
        .toNullable()}
    </section>
  )
}

export default PasskeySettings
