import { validateAiCatalog } from '../src/shared/ai/validateCatalog'

const errors = validateAiCatalog()

if (errors.length > 0) {
  console.error('AI catalog validation failed:')
  for (const error of errors) {
    console.error(`- ${error}`)
  }
  process.exit(1)
}

console.log('AI catalog validation passed.')
