import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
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
    plugins: [react()]
  }
})
