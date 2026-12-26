import { execFileSync } from 'node:child_process'

/**
 * The oldest system that can start the app in an update ZIP, in the form electron-updater compares:
 * the Darwin version of that macOS. Installed apps skip an update that asks for a newer one.
 * electron-builder does not write this value into the feed.
 */
export function minimumSystemVersion(zipPath) {
  const plist = execFileSync('/usr/bin/unzip', ['-p', zipPath, 'Maek Note.app/Contents/Info.plist'])
  const macos = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'LSMinimumSystemVersion', 'raw', '-o', '-', '-'],
    { input: plist, encoding: 'utf8' }
  ).trim()
  const [major, ...rest] = macos.split('.').map(Number)
  // Minor versions of macOS and Darwin do not match, so only a whole macOS version can be converted.
  if (!(major >= 11) || rest.some((part) => part !== 0)) {
    throw new Error(`Cannot convert the minimum macOS version to Darwin: ${macos}`)
  }
  // macOS 13 is Darwin 22 and macOS 15 is Darwin 24. After 15 came macOS 26, which is Darwin 25.
  return `${major >= 26 ? major - 1 : major + 9}.0.0`
}
