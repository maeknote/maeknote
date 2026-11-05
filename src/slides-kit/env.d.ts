// Deck templates are bundled as text by scripts/build-slides-kit.mjs.
declare module '*.md' {
  const text: string
  export default text
}
