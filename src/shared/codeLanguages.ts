// Files the code viewer opens, and the highlight.js language for each. The
// languages are lowlight's `common` bundle, the same set Markdown code blocks
// highlight, so a file and a fenced block of one language look the same.

/** Lowercase extension → highlight.js language. */
export const CODE_LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.ino': 'arduino',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.hh': 'cpp',
  '.hxx': 'cpp',
  '.cs': 'csharp',
  '.css': 'css',
  '.diff': 'diff',
  '.patch': 'diff',
  '.go': 'go',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.ini': 'ini',
  '.cfg': 'ini',
  '.conf': 'ini',
  '.toml': 'ini',
  '.java': 'java',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.json': 'json',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.less': 'less',
  '.lua': 'lua',
  '.mk': 'makefile',
  '.mm': 'objectivec',
  '.pl': 'perl',
  '.pm': 'perl',
  '.php': 'php',
  '.py': 'python',
  '.pyw': 'python',
  '.r': 'r',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.scss': 'scss',
  '.sql': 'sql',
  '.swift': 'swift',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.vb': 'vbnet',
  '.wat': 'wasm',
  '.xml': 'xml',
  // HTML opens in the page preview; its source view still highlights as XML.
  '.html': 'xml',
  '.htm': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml'
}

/** Lowercase file name → highlight.js language, for files without an extension. */
export const CODE_LANGUAGE_BY_BASENAME: Readonly<Record<string, string>> = {
  '.env': 'plaintext',
  dockerfile: 'plaintext',
  makefile: 'makefile',
  gemfile: 'ruby',
  rakefile: 'ruby'
}

/** highlight.js language for a file, or null when the code viewer does not know it. */
export function getCodeLanguage(filePath: string): string | null {
  const segments = filePath.replaceAll('\\', '/').split('/')
  const baseName = (segments[segments.length - 1] ?? '').toLowerCase()
  const byName = CODE_LANGUAGE_BY_BASENAME[baseName]
  if (byName) return byName
  const dotIndex = baseName.lastIndexOf('.')
  if (dotIndex <= 0) return null
  return CODE_LANGUAGE_BY_EXTENSION[baseName.slice(dotIndex)] ?? null
}
