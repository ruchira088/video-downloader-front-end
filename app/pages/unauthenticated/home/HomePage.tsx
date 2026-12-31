import { Link, useLocation } from "react-router"
import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded"
import FileDownloadOutlined from "@mui/icons-material/FileDownloadOutlined"
import PlaylistPlay from "@mui/icons-material/PlaylistPlay"
import History from "@mui/icons-material/History"
import Helmet from "~/components/helmet/Helmet"
import { Option } from "~/types/Option"
import { withRedirectParameter } from "../AuthFormHelpers"
import styles from "./HomePage.module.scss"

const thumbnails = [
  "image-07", "image-03", "image-04",
  "image-02", "image-01", "image-10",
  "image-11", "image-06", "image-09"
].map(name => new URL(`../../../images/safe-images/${name}.webp`, import.meta.url).href)

const features = [
  { Icon: FileDownloadOutlined, title: "Download", detail: "Paste a link and follow its progress." },
  { Icon: PlaylistPlay, title: "Organize", detail: "Group your favorites into playlists." },
  { Icon: History, title: "Resume", detail: "Pick up right where you left off." }
]

const HomePage = () => {
  const { search } = useLocation()
  const redirect = Option.fromNullable(search).filter(Boolean).map(query => `/${query}`)

  return (
    <div className={styles.home}>
      <Helmet title="Video Downloader" />
      <div className={styles.wall} aria-hidden="true">
        <div>
          {thumbnails.map(src => <img key={src} src={src} alt="" />)}
        </div>
      </div>
      <header className={styles.header}>
        <div className={styles.brand}>
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="18" fill="#ff454e" />
            <path d="M14 10.8a1 1 0 0 0-1.5.9v12.6a1 1 0 0 0 1.5.9l11-6.3a1 1 0 0 0 0-1.8Z" fill="white" />
          </svg>
          Video Downloader
        </div>
        <Link className={styles.signIn} to={withRedirectParameter("/sign-in", redirect)}>Sign in</Link>
      </header>
      <main className={styles.main}>
        <div className={styles.intro}>
          <h1>Save it now.<br />Watch it later.</h1>
          <p>Download videos from your favorite sites and keep them together in your own video library.</p>
          <Link className={styles.create} to={withRedirectParameter("/sign-up", redirect)}>
            Create account <ArrowForwardRounded />
          </Link>
        </div>
        <ul className={styles.features}>
          {features.map(({ Icon, title, detail }) => (
            <li key={title}>
              <Icon />
              <div><strong>{title}</strong>{detail}</div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  )
}

export default HomePage
