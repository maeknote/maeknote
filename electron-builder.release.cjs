// Official releases: signed, notarized, and updating from the feed in brand.json.
// Used by `npm run release:build:mac`. The certificate comes from the environment (CSC_LINK or
// CSC_NAME) or the login keychain; see docs/RELEASE.md.
const brand = require('./brand.json')
const base = require('./electron-builder.cjs')

const { identity: _unsigned, ...mac } = base.mac

/** @type {import('electron-builder').Configuration} */
module.exports = {
  ...base,
  mac: {
    ...mac,
    forceCodeSigning: true,
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: true
  },
  publish: { provider: 'github', ...brand.updates }
}
