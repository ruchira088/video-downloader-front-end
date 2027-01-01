import { type CDPSession, expect, test } from "@playwright/test"
import { API_URL, credentials, STORAGE_STATE_PATH } from "./environment.ts"
import { expectSignedIn, signIn } from "./helpers.ts"

// A passkey belongs to one domain, and the staging API's is this host. An API running locally uses "localhost".
const PASSKEY_BASE_URL = "https://staging.videos.ruchij.com"

const acceptsPasskeys =
  process.env.E2E_BASE_URL === PASSKEY_BASE_URL || new URL(API_URL).hostname === "localhost"

// This journey signs in and out itself, so it starts without the shared session.
test.use({ storageState: { cookies: [], origins: [] } })

test.describe("Passkeys", () => {
  test.skip(!acceptsPasskeys, `The API only accepts passkeys from ${PASSKEY_BASE_URL}`)

  let addedPasskeyId: string | undefined

  // Through the shared session, as the test may have failed while signed out. Other runs share the account, so this
  // only removes the passkey that this test added.
  test.afterEach(async ({ playwright }) => {
    if (addedPasskeyId === undefined) return

    const api = await playwright.request.newContext({ storageState: STORAGE_STATE_PATH })
    const response = await api.delete(`${API_URL}/authentication/passkeys/id/${encodeURIComponent(addedPasskeyId)}`)
    addedPasskeyId = undefined
    await api.dispose()

    expect(response.ok()).toBe(true)
  })

  /** A device that holds passkeys, and confirms who the user is without asking. */
  const addDevice = async (devTools: CDPSession): Promise<string> => {
    await devTools.send("WebAuthn.enable")
    const { authenticatorId } = await devTools.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    })

    return authenticatorId
  }

  test("a passkey added in settings signs the user in without their password", async ({ page }) => {
    const devTools = await page.context().newCDPSession(page)
    const authenticatorId = await addDevice(devTools)

    await page.goto("/sign-in")
    await signIn(page, credentials())
    await expectSignedIn(page)

    await page.goto("/settings")
    const added = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === "/authentication/passkeys"
    )
    // The page's own button: the prompt after a login offers the same
    await page.getByRole("main").getByRole("button", { name: "Add a passkey" }).click()
    const passkey = (await (await added).json()) as { id: string; name: string }
    addedPasskeyId = passkey.id
    await expect(page.getByRole("main").getByText(passkey.name).first()).toBeVisible()

    // The device would otherwise answer the autofill request as soon as the sign-in page opens
    await devTools.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false })
    await page.getByRole("button", { name: "Logout" }).click()
    await expect(page).toHaveURL("/sign-in")
    const button = page.getByRole("button", { name: "Sign in with a passkey" })
    await expect(button).toBeEnabled()

    await devTools.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true })
    await button.click()

    await expectSignedIn(page)
  })
})
