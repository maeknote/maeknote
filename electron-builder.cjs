// Default packaging: unsigned, and without an update feed. Anyone can run it, and the app it
// makes never contacts the official update server. Official releases use
// electron-builder.release.cjs instead.
const brand = require('./brand.json')

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: brand.appId,
  productName: brand.name,
  directories: { buildResources: 'build' },
  // Allowlist: ship only what the app loads at runtime. Production node_modules
  // (package.json "dependencies") are added by electron-builder on top of this.
  files: [
    'out/**',
    '!out/THIRD_PARTY_NOTICES.txt',
    'package.json',
    'resources/icon.png',
    'resources/onboarding-guide/Maek Note Guide/**',
    'resources/agent-skills/**',
    '!resources/agent-skills/README.md',
    // better-sqlite3 carries its sources and a binary for every platform.
    '!node_modules/better-sqlite3/{binding.gyp,deps/**,src/**}',
    '!node_modules/better-sqlite3/prebuilds/!(${platform}-${arch}).node'
  ],
  // Opened from Settings > About.
  extraResources: [
    { from: 'LICENSE', to: 'LICENSE.txt' },
    { from: 'out/THIRD_PARTY_NOTICES.txt', to: 'THIRD_PARTY_NOTICES.txt' }
  ],
  win: { executableName: brand.executableName },
  nsis: {
    artifactName: '${name}-${version}-setup.${ext}',
    shortcutName: '${productName}',
    uninstallDisplayName: '${productName}',
    createDesktopShortcut: 'always'
  },
  mac: {
    category: 'public.app-category.productivity',
    artifactName: `${brand.artifactName}-\${version}-mac.\${ext}`,
    target: ['dmg', 'zip'],
    identity: null
  },
  dmg: {
    artifactName: `${brand.artifactName}.\${ext}`,
    contents: [
      { x: 130, y: 220 },
      { x: 410, y: 220, type: 'link', path: '/Applications' }
    ]
  },
  linux: {
    target: ['AppImage', 'snap', 'deb'],
    maintainer: brand.supportEmail,
    category: 'Utility'
  },
  appImage: { artifactName: '${name}-${version}.${ext}' },
  // The SQLite module ships prebuilt binaries that work in Electron as they are.
  npmRebuild: false,
  // Not just omitted: electron-builder would otherwise guess a feed from GH_TOKEN.
  publish: null
}
