import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const zipPath = process.argv[2]

if (!zipPath) {
  console.error('Usage: node scripts/release/verify-mac-update-zip.mjs <zip-path>')
  process.exit(1)
}

const workDir = mkdtempSync(join(tmpdir(), 'maeknote-update-zip-'))
const appPath = join(workDir, 'Maek Note.app')

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' })
}

function assertOwnerWritable(relativePath) {
  const targetPath = join(appPath, relativePath)
  const mode = statSync(targetPath).mode
  if ((mode & 0o200) === 0) {
    throw new Error(`${relativePath} must be owner-writable for Squirrel.Mac installation`)
  }
}

try {
  run('/usr/bin/ditto', ['-x', '-k', zipPath, workDir])

  const unpackedGuideListing = execFileSync(
    '/usr/bin/find',
    [appPath, '-path', '*/app.asar.unpacked/resources/onboarding-guide*', '-print'],
    { encoding: 'utf8' }
  )
  if (unpackedGuideListing.trim()) {
    throw new Error('onboarding guide must not be packaged in app.asar.unpacked')
  }

  const generatedStateListing = execFileSync(
    '/usr/bin/find',
    [
      appPath,
      '(',
      '-path',
      '*/onboarding-guide/.maek*',
      '-o',
      '-name',
      'database.sqlite',
      ')',
      '-print'
    ],
    { encoding: 'utf8' }
  )
  if (generatedStateListing.trim()) {
    throw new Error('generated onboarding state files must not be packaged')
  }

  const runtimeFiles = [
    'Contents/Resources/meeting-notes/ffmpeg/darwin-arm64/ffmpeg',
    'Contents/Resources/meeting-notes/whisper.cpp/darwin-arm64/bin/whisper-cli',
    'Contents/Resources/meeting-notes/whisper.cpp/darwin-arm64/lib/libggml-base.0.dylib',
    'Contents/Resources/meeting-notes/whisper.cpp/darwin-arm64/lib/libggml.0.dylib',
    'Contents/Resources/meeting-notes/whisper.cpp/darwin-arm64/lib/libomp.dylib',
    'Contents/Resources/meeting-notes/whisper.cpp/darwin-arm64/lib/libwhisper.1.dylib'
  ]
  for (const runtimeFile of runtimeFiles) {
    assertOwnerWritable(runtimeFile)
  }

  console.log(`[release] verified update zip ${basename(zipPath)}`)
} finally {
  rmSync(workDir, { recursive: true, force: true })
}
