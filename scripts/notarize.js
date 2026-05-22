// @ts-check
const { notarize } = require('@electron/notarize')

/**
 * electron-builder afterSign hook for macOS notarization.
 * Only runs in CI environments where signing credentials are available.
 *
 * Required environment variables:
 *   APPLE_ID                    - Apple Developer account email
 *   APPLE_APP_SPECIFIC_PASSWORD - App-specific password (not account password)
 *   APPLE_TEAM_ID               - Apple Developer Team ID
 */
exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir } = context

  // Only notarize macOS builds
  if (electronPlatformName !== 'darwin') {
    return
  }

  // Only run in CI or when signing credentials are present
  if (!process.env.CI && !process.env.CSC_LINK) {
    console.log('Skipping notarization: not in CI environment')
    return
  }

  if (
    !process.env.APPLE_ID ||
    !process.env.APPLE_APP_SPECIFIC_PASSWORD ||
    !process.env.APPLE_TEAM_ID
  ) {
    console.log('Skipping notarization: missing Apple credentials')
    return
  }

  const appName = context.packager.appInfo.productFilename

  console.log(`Notarizing ${appName}...`)

  await notarize({
    appPath: `${appOutDir}/${appName}.app`,
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID
  })

  console.log('Notarization complete')
}
