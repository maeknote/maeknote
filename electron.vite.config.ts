import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { thirdPartyNotices } from './scripts/third-party-notices.mjs'

// One list for the whole app, so all three builds share this plugin.
const notices = thirdPartyNotices()

export default defineConfig({
  main: {
    plugins: [notices],
    // SheetJS is a devDependency and must be bundled into the utility-process entry.
    build: {
      externalizeDeps: { exclude: ['xlsx'] },
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          'workers/fileWatcherWorker': resolve('src/main/workers/fileWatcherWorker.ts'),
          'workers/xlsxPreviewWorker': resolve('src/main/workers/xlsxPreviewWorker.ts')
        }
      }
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [notices],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), notices]
  }
})
