import { isMap, isSeq, isScalar, parseDocument, type YAMLMap } from 'yaml'
import { detectLineEnding, withLineEnding } from '@shared/frontmatter'

export type PropertyValueType = 'string' | 'number' | 'boolean' | 'list' | 'null' | 'unknown'

export interface PropertyItem {
  id: string
  key: string
  value: string | number | boolean | string[] | null
  valueType: PropertyValueType
  /** Key as it appears in the YAML; lets a rename update the existing pair in place. */
  originalKey?: string
  /** Editable value as parsed. An unchanged value leaves its YAML node untouched. */
  originalValue?: unknown
}

export interface ParseResult {
  properties: PropertyItem[]
  canEdit: boolean
}

function detectValueType(value: unknown): PropertyValueType {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'string') return 'string'
  return 'unknown'
}

export function parseYamlToProperties(raw: string | null): ParseResult {
  if (raw === null || raw.trim() === '') {
    return { properties: [], canEdit: true }
  }

  const doc = parseDocument(raw)
  if (doc.errors.length > 0) {
    return { properties: [], canEdit: false }
  }

  const contents = doc.contents
  if (!isMap(contents)) {
    return { properties: [], canEdit: false }
  }

  const properties: PropertyItem[] = []
  const seenKeys = new Set<string>()

  for (const pair of contents.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key)

    // Duplicate keys -> force raw mode
    if (seenKeys.has(key)) {
      return { properties: [], canEdit: false }
    }
    seenKeys.add(key)

    const val = pair.value

    if (isScalar(val)) {
      const valueType = detectValueType(val.value)
      properties.push({
        id: `prop_${key}`,
        key,
        value: val.value as string | number | boolean | null,
        valueType,
        originalKey: key,
        originalValue: val.value
      })
    } else if (isSeq(val)) {
      const allScalar = val.items.every((item) => isScalar(item))
      if (allScalar) {
        const listValues = val.items.map((item) => (isScalar(item) ? String(item.value ?? '') : ''))
        properties.push({
          id: `prop_${key}`,
          key,
          value: listValues,
          valueType: 'list',
          originalKey: key,
          // The list editor shows every scalar as text. Comparing against that
          // projection detects real edits and leaves mixed-type lists as typed.
          originalValue: listValues
        })
      } else {
        properties.push({
          id: `prop_${key}`,
          key,
          value: null,
          valueType: 'unknown',
          originalKey: key
        })
      }
    } else if (isMap(val)) {
      properties.push({
        id: `prop_${key}`,
        key,
        value: null,
        valueType: 'unknown',
        originalKey: key
      })
    } else {
      properties.push({
        id: `prop_${key}`,
        key,
        value: null,
        valueType: 'unknown',
        originalKey: key
      })
    }
  }

  return { properties, canEdit: true }
}

/**
 * Apply the edited property list to the original YAML text.
 *
 * Edits the parsed document instead of building a new one, so nested maps,
 * comments, scalar styles, mixed-type lists and every property the user did
 * not touch keep their text and type. Only deleted keys are removed, renamed
 * keys are renamed in place, and changed values are replaced.
 */
export function serializePropertiesToYaml(
  properties: PropertyItem[],
  originalRaw: string | null = null
): string {
  const doc = parseDocument(originalRaw ?? '')
  if (doc.errors.length > 0 || (doc.contents !== null && !isMap(doc.contents))) {
    // The UI only edits parseable maps; anything else is rebuilt from the list.
    return serializePropertiesToYaml(properties, '')
  }
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as unknown as typeof doc.contents
  const map = doc.contents as unknown as YAMLMap

  const retainedKeys = new Set(
    properties.map((property) => property.originalKey).filter((key) => key !== undefined)
  )
  map.items = map.items.filter((pair) => {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key)
    return retainedKeys.has(key)
  })

  for (const property of properties) {
    const pair =
      property.originalKey !== undefined
        ? map.items.find(
            (item) => isScalar(item.key) && String(item.key.value) === property.originalKey
          )
        : undefined

    if (!pair) {
      if (property.valueType !== 'unknown') doc.set(property.key, propertyValue(property))
      continue
    }

    if (property.key !== property.originalKey) {
      const renamed = doc.createNode(property.key)
      if (isScalar(pair.key)) {
        // A comment above the pair is stored on its key node.
        renamed.commentBefore = pair.key.commentBefore
        renamed.spaceBefore = pair.key.spaceBefore
      }
      pair.key = renamed as typeof pair.key
    }
    if (property.valueType === 'unknown') continue

    const nextValue = propertyValue(property)
    if (sameValue(nextValue, property.originalValue)) continue

    const node = doc.createNode(nextValue)
    const oldNode = pair.value as {
      comment?: string | null
      commentBefore?: string | null
      spaceBefore?: boolean
    } | null
    if (oldNode && typeof oldNode === 'object') {
      node.comment = oldNode.comment
      node.commentBefore = oldNode.commentBefore
      node.spaceBefore = oldNode.spaceBefore
    }
    pair.value = node as typeof pair.value
  }

  const text = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd()
  return withLineEnding(text, detectLineEnding(originalRaw ?? ''))
}

function propertyValue(property: PropertyItem): unknown {
  switch (property.valueType) {
    case 'string':
      return property.value ?? ''
    case 'number':
      return typeof property.value === 'number' ? property.value : Number(property.value) || 0
    case 'boolean':
      return Boolean(property.value)
    case 'list':
      return Array.isArray(property.value) ? property.value : []
    case 'null':
      return null
    default:
      return property.value
  }
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  return JSON.stringify(left) === JSON.stringify(right)
}

export function createEmptyProperty(): PropertyItem {
  return {
    id: `prop_${crypto.randomUUID()}`,
    key: '',
    value: '',
    valueType: 'string'
  }
}

export function convertPropertyType(prop: PropertyItem, newType: PropertyValueType): PropertyItem {
  const { value } = prop
  let converted: string | number | boolean | string[] | null

  switch (newType) {
    case 'string':
      if (Array.isArray(value)) converted = value.join(', ')
      else if (value === null) converted = ''
      else converted = String(value)
      break
    case 'number':
      if (typeof value === 'number') converted = value
      else if (typeof value === 'string') converted = parseFloat(value) || 0
      else if (typeof value === 'boolean') converted = value ? 1 : 0
      else converted = 0
      break
    case 'boolean':
      if (typeof value === 'boolean') converted = value
      else if (typeof value === 'string')
        converted = value !== '' && value !== 'false' && value !== '0'
      else if (typeof value === 'number') converted = value !== 0
      else converted = false
      break
    case 'list':
      if (Array.isArray(value)) converted = value
      else if (typeof value === 'string' && value.includes(','))
        converted = value.split(',').map((s) => s.trim())
      else if (value === null || value === '') converted = []
      else converted = [String(value)]
      break
    case 'null':
      converted = null
      break
    default:
      converted = value
  }

  return { ...prop, value: converted, valueType: newType }
}
