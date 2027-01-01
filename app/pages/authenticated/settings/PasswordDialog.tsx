import React, { type FC, type FormEvent, useState } from "react"
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from "@mui/material"
import PasswordField from "~/pages/unauthenticated/components/PasswordField"

type PasswordFormProps = {
  readonly isSubmitting: boolean
  readonly errors: string[]
  readonly onSubmit: (password: string) => void
  readonly onCancel: () => void
}

// Apart from the dialog, so that the password is forgotten when the dialog closes
const PasswordForm: FC<PasswordFormProps> = ({ isSubmitting, errors, onSubmit, onCancel }) => {
  const [password, setPassword] = useState("")

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (password.length > 0) {
      onSubmit(password)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <DialogTitle>Confirm your password</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ marginBottom: 2 }}>
          You signed in a while ago, so enter your password to add a passkey.
        </DialogContentText>
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.length > 0}
          helperText={errors.length > 0 ? errors.join(" ") : null}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" variant="contained" disabled={isSubmitting || password.length === 0}>Continue</Button>
      </DialogActions>
    </form>
  )
}

type PasswordDialogProps = PasswordFormProps & { readonly isOpen: boolean }

const PasswordDialog: FC<PasswordDialogProps> = ({ isOpen, ...formProps }) => (
  <Dialog open={isOpen} onClose={formProps.isSubmitting ? undefined : formProps.onCancel} maxWidth="xs" fullWidth>
    <PasswordForm {...formProps} />
  </Dialog>
)

export default PasswordDialog
