import React, { type ReactElement, useState } from "react"
import { Link, type UIMatch, useMatches } from "react-router"
import { ButtonBase, Menu, MenuItem, useMediaQuery } from "@mui/material"
import VideoLibrary from "@mui/icons-material/VideoLibrary"
import History from "@mui/icons-material/History"
import PlaylistPlay from "@mui/icons-material/PlaylistPlay"
import Schedule from "@mui/icons-material/Schedule"
import Download from "@mui/icons-material/Download"
import Info from "@mui/icons-material/Info"
import Settings from "@mui/icons-material/Settings"
import MoreHoriz from "@mui/icons-material/MoreHoriz"
import AdminPanelSettings from "@mui/icons-material/AdminPanelSettings"
import { useIsAdmin } from "~/providers/AuthenticatedUserProvider"
import { None, Option, Some } from "~/types/Option"
import styles from "./Navigator.module.scss"
import classNames from "classnames"
import { type DownloadCounts, useDownloadCounts } from "./useDownloadCounts"

type NavigationTab = {
  readonly label: string
  readonly path: string
  readonly icon: ReactElement
  // Shown only to admins: the server rejects these pages' requests for anyone else.
  readonly adminOnly?: boolean
  // Shows how many videos are scheduled and downloading beside the label.
  readonly showsDownloadCounts?: boolean
}

const navigationTabs: NavigationTab[] = [
  { label: "Videos", path: "/", icon: <VideoLibrary /> },
  { label: "History", path: "/history", icon: <History /> },
  { label: "Playlists", path: "/playlists", icon: <PlaylistPlay /> },
  { label: "Schedule", path: "/schedule", icon: <Schedule /> },
  { label: "Downloading", path: "/downloading", icon: <Download />, showsDownloadCounts: true },
  { label: "Information", path: "/information", icon: <Info /> },
  { label: "Settings", path: "/settings", icon: <Settings /> },
  { label: "Admin", path: "/admin", icon: <AdminPanelSettings />, adminOnly: true }
]

// The bottom bar has room for four tabs plus "More"; the rest live in the overflow menu.
const bottomBarPaths = ["/", "/history", "/playlists", "/downloading"]
const bottomBarTabs = navigationTabs.filter(tab => bottomBarPaths.includes(tab.path))

/** Matches the breakpoint in Navigator.module.scss and Header.module.scss. */
export const MOBILE_MEDIA_QUERY = "(width <= 48em)"

const activeTabPath = (matches: UIMatch[]): string => {
  const currentPath = matches[matches.length - 1]?.pathname ?? "/"

  // Find the tab with the longest matching path prefix (excluding root)
  const matchingTab = navigationTabs
    .filter(tab => tab.path !== "/" && currentPath.startsWith(tab.path))
    .sort((a, b) => b.path.length - a.path.length)[0]

  // If no specific tab matches, default to Videos (root tab)
  return (matchingTab ?? navigationTabs[0]).path
}

type DownloadCountBadgesProps = {
  readonly counts: DownloadCounts
  readonly className: string
}

/**
 * One pill reading "downloading | scheduled". Both numbers always show, so each keeps its place;
 * the pill is left out when both are zero. Screen readers skip it and read DownloadCountsText.
 */
const DownloadCountBadges = ({ counts: { downloading, scheduled }, className }: DownloadCountBadgesProps) =>
  downloading === 0 && scheduled === 0 ? null : (
    <span
      aria-hidden="true"
      className={classNames(styles.countBadge, className)}
      title={`${downloading} downloading, ${scheduled} scheduled`}
    >
      {downloading}
      <span className={styles.countSeparator}>|</span>
      {scheduled}
    </span>
  )

/** Placed after the label, so the tab reads as e.g. "Downloading: 2 downloading, 5 scheduled". */
const DownloadCountsText = ({ counts: { downloading, scheduled } }: { readonly counts: DownloadCounts }) => {
  const spokenCounts = [
    ...(downloading > 0 ? [`${downloading} downloading`] : []),
    ...(scheduled > 0 ? [`${scheduled} scheduled`] : [])
  ]

  return spokenCounts.length === 0 ? null : <span className={styles.visuallyHidden}>{`: ${spokenCounts.join(", ")}`}</span>
}

type TabsProps = {
  readonly activePath: string
  readonly tabs: NavigationTab[]
  readonly downloadCounts: DownloadCounts
}

const DesktopTabs = ({ activePath, tabs, downloadCounts }: TabsProps) => (
  <nav className={styles.navigator} aria-label="Primary">
    <div className={styles.navigatorTabs}>
      {tabs.map(navigationTab => (
        <Link
          to={navigationTab.path}
          prefetch="intent"
          className={classNames(styles.navigatorTab, { [styles.isActive]: activePath === navigationTab.path })}
          key={navigationTab.path}
        >
          {navigationTab.icon}
          <span>{navigationTab.label}</span>
          {navigationTab.showsDownloadCounts && (
            <>
              <DownloadCountsText counts={downloadCounts} />
              <DownloadCountBadges counts={downloadCounts} className={styles.inlineCounts} />
            </>
          )}
        </Link>
      ))}
    </div>
  </nav>
)

const BottomBar = ({ activePath, tabs, downloadCounts }: TabsProps) => {
  const overflowTabs = tabs.filter(tab => !bottomBarPaths.includes(tab.path))
  const [menuAnchor, setMenuAnchor] = useState<Option<HTMLElement>>(None.of())
  const closeMenu = () => setMenuAnchor(None.of())

  const isOverflowActive = overflowTabs.some(tab => tab.path === activePath)

  return (
    <nav className={styles.bottomBar} aria-label="Primary">
      {bottomBarTabs.map(navigationTab => (
        <Link
          to={navigationTab.path}
          prefetch="intent"
          className={classNames(styles.bottomBarTab, { [styles.isActive]: activePath === navigationTab.path })}
          key={navigationTab.path}
        >
          <span className={styles.bottomBarIcon}>
            {navigationTab.icon}
            {navigationTab.showsDownloadCounts && (
              <DownloadCountBadges counts={downloadCounts} className={styles.iconCounts} />
            )}
          </span>
          <span>{navigationTab.label}</span>
          {navigationTab.showsDownloadCounts && <DownloadCountsText counts={downloadCounts} />}
        </Link>
      ))}
      <ButtonBase
        className={classNames(styles.bottomBarTab, { [styles.isActive]: isOverflowActive })}
        onClick={event => setMenuAnchor(Some.of(event.currentTarget))}
        aria-haspopup="menu"
        aria-expanded={!menuAnchor.isEmpty()}
      >
        <MoreHoriz />
        <span>More</span>
      </ButtonBase>
      <Menu
        anchorEl={menuAnchor.toNullable()}
        open={!menuAnchor.isEmpty()}
        onClose={closeMenu}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
        transformOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {overflowTabs.map(navigationTab => (
          <MenuItem
            component={Link}
            to={navigationTab.path}
            onClick={closeMenu}
            selected={activePath === navigationTab.path}
            className={styles.overflowMenuItem}
            key={navigationTab.path}
          >
            {navigationTab.icon}
            {navigationTab.label}
          </MenuItem>
        ))}
      </Menu>
    </nav>
  )
}

const Navigator = () => {
  const matches = useMatches()
  const activePath = activeTabPath(matches)
  // The app is a client-only SPA, so there is no server render to keep in sync with.
  const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY, { noSsr: true })
  const isAdmin = useIsAdmin()
  const tabs = navigationTabs.filter(tab => isAdmin || !tab.adminOnly)
  const downloadCounts = useDownloadCounts()

  return isMobile
    ? <BottomBar activePath={activePath} tabs={tabs} downloadCounts={downloadCounts} />
    : <DesktopTabs activePath={activePath} tabs={tabs} downloadCounts={downloadCounts} />
}

export default Navigator
