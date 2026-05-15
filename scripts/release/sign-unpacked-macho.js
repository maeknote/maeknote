const { execFileSync } = require('node:child_process')
const { readdirSync, statSync } = require('node:fs')
const { join } = require('node:path')

const DEFAULT_IDENTITY_HASH = '8BD0F47C1093D4B3E38156F4C958FE2F5FC2F0C0'

function walkFiles(dir) {
  const files = []

  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    const stat = statSync(path)

    if (stat.isDirectory()) {
      files.push(...walkFiles(path))
      continue
    }

    if (stat.isFile()) {
      files.push(path)
    }
  }

  return files
}

function isMachO(path) {
  const output = execFileSync('/usr/bin/file', ['-b', path], { encoding: 'utf8' })
  return output.includes('Mach-O')
}

function signFile(path, identity, entitlements) {
  execFileSync(
    '/usr/bin/codesign',
    [
      '--force',
      '--sign',
      identity,
      '--options',
      'runtime',
      '--timestamp',
      '--entitlements',
      entitlements,
      path
    ],
    { stdio: 'inherit' }
  )
}

exports.default = async function signUnpackedMachO(context) {
  if (context.electronPlatformName !== 'darwin') {
    return
  }

  const identity = process.env.MAEKNOTE_CODESIGN_IDENTITY || DEFAULT_IDENTITY_HASH
  const appName = `${context.packager.appInfo.productFilename}.app`
  const appPath = join(context.appOutDir, appName)
  const unpackedDir = join(
    appPath,
    'Contents',
    'Resources',
    'app.asar.unpacked'
  )
  const entitlements = join(context.packager.projectDir, 'build', 'entitlements.mac.plist')
  const machOFiles = walkFiles(unpackedDir).filter(isMachO)

  for (const file of machOFiles) {
    signFile(file, identity, entitlements)
  }

  signFile(appPath, identity, entitlements)

  console.log(`[release] signed ${machOFiles.length} unpacked Mach-O file(s) and resealed ${appName}`)
}
