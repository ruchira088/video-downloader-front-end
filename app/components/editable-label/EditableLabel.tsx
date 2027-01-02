import { useState } from "react"
import styles from "./EditableLabel.module.scss"
import { IconButton, TextField, Tooltip } from "@mui/material"
import EditIcon from "@mui/icons-material/Edit"
import CheckIcon from "@mui/icons-material/Check"
import CloseIcon from "@mui/icons-material/Close"
import { useNotification } from "~/providers/NotificationProvider"

const ReadModeLabel = ({
  textValue,
  fieldName,
  readOnly,
  enabledEditMode,
}: {
  textValue: string
  fieldName: string
  readOnly: boolean
  enabledEditMode: () => void
}) => (
  <span className={styles.readModeLabel}>
    {textValue}
    {!readOnly && (
      <Tooltip title={`Edit ${fieldName}`}>
        <IconButton className={styles.editButton} size="small" aria-label="Edit" onClick={enabledEditMode}>
          <EditIcon fontSize="inherit" />
        </IconButton>
      </Tooltip>
    )}
  </span>
)

const EditableTextField = ({
  textValue,
  fieldName,
  onTextChange,
  onCancel,
  onSaveClick,
}: {
  textValue: string
  fieldName: string
  onTextChange: (text: string) => void
  onCancel: () => void
  onSaveClick: (text: string) => void
}) => (
  <span className={styles.editMode}>
    <TextField
      className={styles.textField}
      value={textValue}
      autoFocus
      size="small"
      slotProps={{ htmlInput: { "aria-label": fieldName.charAt(0).toUpperCase() + fieldName.slice(1) } }}
      onChange={(event) => onTextChange(event.target.value)}
      // Enter and Escape are what people reach for in a single-field inline editor.
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          onSaveClick(textValue)
        } else if (event.key === "Escape") {
          event.preventDefault()
          onCancel()
        }
      }}
    />
    <Tooltip title="Save">
      <IconButton className={styles.actionButton} size="small" color="primary" aria-label="Save" onClick={() => onSaveClick(textValue)}>
        <CheckIcon fontSize="inherit" />
      </IconButton>
    </Tooltip>
    <Tooltip title="Cancel">
      <IconButton className={styles.actionButton} size="small" aria-label="Cancel" onClick={onCancel}>
        <CloseIcon fontSize="inherit" />
      </IconButton>
    </Tooltip>
  </span>
)

const EditableLabel = ({
  textValue,
  onUpdateText,
  fieldName = "title",
  readOnly = false,
}: {
  textValue: string
  onUpdateText: (text: string) => Promise<void>
  // What the text is to the user, in lower case
  fieldName?: string
  // For when textValue is not the stored value (e.g. a safe-mode substitute), so saving it would overwrite the real one.
  readOnly?: boolean
}) => {
  const [draftText, setDraftText] = useState<string>("")
  const [editMode, setEditMode] = useState(false)
  const { notifyError } = useNotification()

  const enableEditMode = () => {
    setDraftText(textValue)
    setEditMode(true)
  }

  const onCancel = () => setEditMode(false)

  const onSaveClick = (updatedText: string) =>
    onUpdateText(updatedText)
      .then(() => setEditMode(false))
      .catch((error) => notifyError(`Failed to save the new ${fieldName}`, error))

  return (
    <>
      {!editMode && <ReadModeLabel textValue={textValue} fieldName={fieldName} readOnly={readOnly} enabledEditMode={enableEditMode} />}
      {editMode && (
        <EditableTextField
          textValue={draftText}
          fieldName={fieldName}
          onTextChange={setDraftText}
          onCancel={onCancel}
          onSaveClick={onSaveClick}
        />
      )}
    </>
  )
}

export default EditableLabel
