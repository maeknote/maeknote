#!/usr/bin/env node
// Checks a Maek Note database manifest the way the app does, plus a few cross-checks.
//
// Usage: node scripts/check-manifest.mjs <database folder>
//
// The app ignores an invalid manifest silently, so run this after writing one.
// It does not read the notes. Exit code 0 = OK, 1 = problems, 2 = usage error.

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const COLUMN_TYPES = new Set([
  'text',
  'number',
  'boolean',
  'date',
  'date-range',
  'select',
  'multi-select',
  'list'
])
const VIEW_TYPES = new Set(['table', 'kanban', 'timeline', 'calendar'])
const ZOOMS = new Set(['day', 'week', 'month'])

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isString = (value) => typeof value === 'string' && value.trim().length > 0
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

/** Returns { errors, warnings } for a parsed manifest. */
export function checkManifest(value) {
  const errors = []
  const warnings = []
  const fail = (message) => errors.push(message)

  if (!isRecord(value)) return { errors: ['The manifest must be a JSON object.'], warnings }
  if (value.version !== 1) fail('"version" must be 1.')
  if (value.type !== 'database') fail('"type" must be "database".')
  if (!isString(value.id)) fail('"id" must be a non-empty string.')
  if (!isString(value.name)) fail('"name" must be a non-empty string.')
  if (!isString(value.activeViewId)) fail('"activeViewId" must be a non-empty string.')
  if (!isNumber(value.createdAt)) fail('"createdAt" must be a number (milliseconds).')
  if (!isNumber(value.updatedAt)) fail('"updatedAt" must be a number (milliseconds).')
  if (isString(value.id) && /^REPLACE/i.test(value.id))
    fail('"id" is still the template placeholder.')

  const columns = new Map()
  if (!Array.isArray(value.schema)) {
    fail('"schema" must be an array.')
  } else {
    value.schema.forEach((column, index) => {
      const at = `schema[${index}]`
      if (!isRecord(column)) return fail(`${at} must be an object.`)
      if (!isString(column.id)) fail(`${at}.id must be a non-empty string.`)
      if (!isString(column.name)) fail(`${at}.name must be a non-empty string.`)
      if (!isString(column.type) || !COLUMN_TYPES.has(column.type)) {
        fail(`${at}.type must be one of ${[...COLUMN_TYPES].join(', ')}.`)
      }
      if (!isNumber(column.order)) fail(`${at}.order must be a number.`)
      if (column.options !== undefined) {
        const okOptions =
          Array.isArray(column.options) && column.options.every((o) => typeof o === 'string')
        if (!okOptions) fail(`${at}.options must be an array of strings.`)
        if (!['select', 'multi-select'].includes(column.type)) {
          warnings.push(`${at}.options is only used by select and multi-select columns.`)
        }
      } else if (column.type === 'select' || column.type === 'multi-select') {
        warnings.push(`${at} (${column.name}) has no "options".`)
      }
      if (isString(column.id)) {
        if (columns.has(column.id)) fail(`Duplicate column id "${column.id}".`)
        columns.set(column.id, column)
      }
    })
    const names = new Set()
    for (const column of value.schema) {
      if (!isRecord(column) || !isString(column.name)) continue
      if (names.has(column.name))
        warnings.push(`Two columns read the frontmatter key "${column.name}".`)
      names.add(column.name)
    }
  }

  const viewIds = new Set()
  if (!Array.isArray(value.views) || value.views.length === 0) {
    fail('"views" must be an array with at least one view.')
  } else {
    value.views.forEach((view, index) => {
      const at = `views[${index}]`
      if (!isRecord(view)) return fail(`${at} must be an object.`)
      if (!isString(view.id)) fail(`${at}.id must be a non-empty string.`)
      if (!isString(view.name)) fail(`${at}.name must be a non-empty string.`)
      if (!isString(view.type) || !VIEW_TYPES.has(view.type)) {
        fail(`${at}.type must be one of ${[...VIEW_TYPES].join(', ')}.`)
      }
      if (!isRecord(view.config)) fail(`${at}.config must be an object ({} is fine).`)
      if (!isNumber(view.createdAt)) fail(`${at}.createdAt must be a number (milliseconds).`)
      if (!isNumber(view.updatedAt)) fail(`${at}.updatedAt must be a number (milliseconds).`)
      if (isString(view.id)) {
        if (viewIds.has(view.id)) fail(`Duplicate view id "${view.id}".`)
        viewIds.add(view.id)
      }

      // Cross-checks the app does not enforce but the view needs.
      if (!isRecord(view.config)) return
      const needs = (key, accepted, label) => {
        const columnId = view.config[key]
        const column = typeof columnId === 'string' ? columns.get(columnId) : undefined
        if (!column) {
          warnings.push(`${at} (${view.name}) needs "${key}" to be the id of ${label}.`)
        } else if (!accepted.includes(column.type)) {
          warnings.push(
            `${at} (${view.name}): column "${columnId}" is ${column.type}, expected ${label}.`
          )
        }
      }
      if (view.type === 'kanban') needs('groupColumnId', ['select'], 'a select column')
      if (view.type === 'calendar')
        needs('dateColumnId', ['date', 'date-range'], 'a date or date-range column')
      if (view.type === 'timeline') {
        needs('dateColumnId', ['date', 'date-range'], 'a date or date-range column')
        if (view.config.zoom !== undefined && !ZOOMS.has(view.config.zoom)) {
          warnings.push(`${at}.config.zoom should be day, week or month.`)
        }
      }
    })
    if (isString(value.activeViewId) && !viewIds.has(value.activeViewId)) {
      fail('"activeViewId" must match the id of one of the views.')
    }
  }

  return { errors, warnings }
}

function main() {
  const folder = process.argv[2]
  if (!folder) {
    console.error('Usage: node scripts/check-manifest.mjs <database folder>')
    process.exit(2)
  }
  if (existsSync(join(folder, '.maek'))) {
    console.error(
      `${folder} is the workspace root. Its manifest is the app's "All notes" index, not a database to edit.`
    )
    process.exit(1)
  }
  const file = join(folder, '.maek-database.json')
  if (!existsSync(file)) {
    console.error(`No .maek-database.json in ${folder}`)
    process.exit(1)
  }

  let parsed
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    console.error(`Not valid JSON: ${error.message}`)
    process.exit(1)
  }

  const { errors, warnings } = checkManifest(parsed)
  const notes = readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.md'))

  for (const message of errors) console.log(`ERROR   ${message}`)
  for (const message of warnings) console.log(`WARNING ${message}`)
  if (errors.length > 0) {
    console.log('The app will ignore this manifest until the errors are fixed.')
    process.exit(1)
  }
  console.log(
    `OK  ${parsed.schema.length} columns, ${parsed.views.length} views, ${notes.length} notes in the folder.`
  )
  console.log('Reopen the workspace in Maek Note to see the database.')
}

// Run only when executed directly, so tests can import checkManifest.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
