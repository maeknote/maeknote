// Mock Data for File Explorer UI (임시 개발용)
// Schema: Flat Array Strategy for react-arborist

import type { FileNode, Folder } from './types'

// Folder Mock Data
export const MOCK_FOLDERS: Folder[] = [
  { id: 'folder-1', name: 'Obsidian Vault', path: '/Users/me/Documents/Obsidian' },
  { id: 'folder-2', name: 'Work Notes', path: '/Users/me/Work/Notes' },
  { id: 'folder-3', name: 'Personal', path: '/Users/me/Personal' },
]

// File System Mock Data (Flat Array for react-arborist)
export const MOCK_FILE_SYSTEM: FileNode[] = [
  // 1. Root Files
  { id: '/root/.gitignore', name: '.gitignore', parent: null, isDir: false },
  { id: '/root/package.json', name: 'package.json', parent: null, isDir: false },
  { id: '/root/README.md', name: 'README.md', parent: null, isDir: false },

  // 2. Folder: src (Depth 1)
  { id: '/root/src', name: 'src', parent: null, isDir: true },
  { id: '/root/src/App.tsx', name: 'App.tsx', parent: '/root/src', isDir: false },
  { id: '/root/src/main.tsx', name: 'main.tsx', parent: '/root/src', isDir: false },

  // 3. Folder: src/components (Depth 2)
  { id: '/root/src/components', name: 'components', parent: '/root/src', isDir: true },
  {
    id: '/root/src/components/Button.tsx',
    name: 'Button.tsx',
    parent: '/root/src/components',
    isDir: false,
  },
  {
    id: '/root/src/components/Sidebar.tsx',
    name: 'Sidebar.tsx',
    parent: '/root/src/components',
    isDir: false,
  },

  // 4. Folder: src/features/chat (Depth 3 - Deep Nested)
  { id: '/root/src/features', name: 'features', parent: '/root/src', isDir: true },
  { id: '/root/src/features/chat', name: 'chat', parent: '/root/src/features', isDir: true },
  {
    id: '/root/src/features/chat/ChatPanel.tsx',
    name: 'ChatPanel.tsx',
    parent: '/root/src/features/chat',
    isDir: false,
  },
  {
    id: '/root/src/features/chat/types.ts',
    name: 'types.ts',
    parent: '/root/src/features/chat',
    isDir: false,
  },

  // 5. Folder: public (Depth 1)
  { id: '/root/public', name: 'public', parent: null, isDir: true },
  { id: '/root/public/favicon.ico', name: 'favicon.ico', parent: '/root/public', isDir: false },
]
