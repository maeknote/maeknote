import { NOTE_VIDEO_EXTENSIONS } from '@shared/noteMedia'
import {
  FileText,
  FileCode,
  FileJson,
  FileType,
  File,
  FileImage,
  FileVideoCamera,
  FileSpreadsheet,
  Cog,
  type LucideIcon
} from 'lucide-react'

interface FileIconInfo {
  icon: LucideIcon
  color: string
}

const ICON_MAP: Record<string, FileIconInfo> = {
  // TypeScript / JavaScript
  '.ts': { icon: FileCode, color: '#3178C6' },
  '.tsx': { icon: FileCode, color: '#3178C6' },
  '.js': { icon: FileCode, color: '#F7DF1E' },
  '.jsx': { icon: FileCode, color: '#F7DF1E' },
  '.mjs': { icon: FileCode, color: '#F7DF1E' },
  '.cjs': { icon: FileCode, color: '#F7DF1E' },

  // Markup / Docs
  '.md': { icon: FileText, color: '#6B7280' },
  '.mdx': { icon: FileText, color: '#6B7280' },
  '.txt': { icon: FileText, color: '#6B7280' },

  // Data
  '.json': { icon: FileJson, color: '#F7DF1E' },
  '.yaml': { icon: FileJson, color: '#CB171E' },
  '.yml': { icon: FileJson, color: '#CB171E' },
  '.toml': { icon: FileJson, color: '#9C4121' },
  '.xml': { icon: FileJson, color: '#E44D26' },
  '.csv': { icon: FileSpreadsheet, color: '#22863A' },
  '.xlsx': { icon: FileSpreadsheet, color: '#1f7a43' },
  '.pdf': { icon: FileText, color: '#d32f2f' },
  '.docx': { icon: FileText, color: '#2563eb' },
  '.pptx': { icon: FileType, color: '#ea580c' },

  // Styles
  '.css': { icon: FileType, color: '#264DE4' },
  '.scss': { icon: FileType, color: '#CD6799' },
  '.less': { icon: FileType, color: '#1D365D' },
  '.sass': { icon: FileType, color: '#CD6799' },

  // Markup
  '.html': { icon: FileCode, color: '#E44D26' },
  '.htm': { icon: FileCode, color: '#E44D26' },
  '.svg': { icon: FileImage, color: '#FFB13B' },

  ...Object.fromEntries(
    NOTE_VIDEO_EXTENSIONS.map((extension) => [
      extension,
      { icon: FileVideoCamera, color: '#6B7280' }
    ])
  ),

  // Images
  '.png': { icon: FileImage, color: '#6B7280' },
  '.jpg': { icon: FileImage, color: '#6B7280' },
  '.jpeg': { icon: FileImage, color: '#6B7280' },
  '.gif': { icon: FileImage, color: '#6B7280' },
  '.webp': { icon: FileImage, color: '#6B7280' },
  '.ico': { icon: FileImage, color: '#6B7280' },

  // Config
  '.env': { icon: Cog, color: '#6B7280' },
  '.gitignore': { icon: Cog, color: '#F05033' },
  '.eslintrc': { icon: Cog, color: '#4B32C3' },
  '.prettierrc': { icon: Cog, color: '#56B3B4' },

  // Languages
  '.py': { icon: FileCode, color: '#3776AB' },
  '.rs': { icon: FileCode, color: '#DEA584' },
  '.go': { icon: FileCode, color: '#00ADD8' },
  '.java': { icon: FileCode, color: '#ED8B00' },
  '.rb': { icon: FileCode, color: '#CC342D' },
  '.php': { icon: FileCode, color: '#777BB4' },
  '.c': { icon: FileCode, color: '#A8B9CC' },
  '.cpp': { icon: FileCode, color: '#00599C' },
  '.h': { icon: FileCode, color: '#A8B9CC' },
  '.sh': { icon: FileCode, color: '#4EAA25' },
  '.bash': { icon: FileCode, color: '#4EAA25' },
  '.zsh': { icon: FileCode, color: '#4EAA25' },
  '.sql': { icon: FileCode, color: '#336791' }
}

const DEFAULT_ICON: FileIconInfo = { icon: File, color: '#6B7280' }

/**
 * Get the lucide icon component and color for a given filename.
 */
export function getFileIcon(fileName: string): FileIconInfo {
  const ext = fileName.includes('.') ? '.' + fileName.split('.').pop()!.toLowerCase() : ''
  return ICON_MAP[ext] ?? DEFAULT_ICON
}
