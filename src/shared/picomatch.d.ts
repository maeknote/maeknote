declare module 'picomatch' {
  interface Matcher {
    (input: string): boolean
  }
  interface Picomatch {
    (pattern: string | string[], options?: { dot?: boolean }): Matcher
    scan(pattern: string): { isGlob: boolean }
    makeRe(pattern: string, options?: { strictBrackets?: boolean }): RegExp
  }
  const picomatch: Picomatch
  export default picomatch
}
