import Helmet from "~/components/helmet/Helmet"
import PasskeySettings from "./PasskeySettings"
import styles from "./Settings.module.scss"

const SettingsPage = () => (
  <div className={styles.settingsPage}>
    <Helmet title="Settings" />
    <PasskeySettings />
  </div>
)

export default SettingsPage
