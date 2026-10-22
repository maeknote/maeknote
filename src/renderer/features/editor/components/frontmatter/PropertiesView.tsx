import { useCallback, useMemo, type KeyboardEvent } from 'react'
import { Plus } from 'lucide-react'
import type { TabItem } from '../../types'
import type { PropertyItem, PropertyValueType } from '../../utils/yamlProperties'
import {
  parseYamlToProperties,
  serializePropertiesToYaml,
  createEmptyProperty,
  convertPropertyType
} from '../../utils/yamlProperties'
import { useTabStore } from '../../stores/tabStore'
import { PropertyRow } from './PropertyRow'

interface PropertiesViewProps {
  tab: TabItem
  onSave: () => void
  onSwitchToRaw: () => void
}

export function PropertiesView({ tab, onSave, onSwitchToRaw }: PropertiesViewProps) {
  const { updateFrontmatterRaw } = useTabStore()

  const parsed = useMemo(() => parseYamlToProperties(tab.frontmatter.raw), [tab.frontmatter.raw])

  const existingKeys = useMemo(
    () => new Set(parsed.properties.map((p) => p.key)),
    [parsed.properties]
  )

  /**
   * Apply a change to the latest YAML in the store, not the render-time copy:
   * edit buffers can flush several rows back-to-back before React re-renders.
   */
  const commitChanges = useCallback(
    (mutate: (properties: PropertyItem[]) => PropertyItem[]) => {
      const latest = useTabStore.getState().tabs.find((t) => t.sessionId === tab.sessionId)
      const raw = latest ? latest.frontmatter.raw : tab.frontmatter.raw
      const current = parseYamlToProperties(raw)
      if (!current.canEdit) return
      updateFrontmatterRaw(
        latest?.id ?? tab.id,
        serializePropertiesToYaml(mutate(current.properties), raw)
      )
    },
    [tab.id, tab.sessionId, tab.frontmatter.raw, updateFrontmatterRaw]
  )

  const handleKeyChange = useCallback(
    (id: string, newKey: string) => {
      commitChanges((properties) =>
        properties.map((p) => (p.id === id ? { ...p, key: newKey } : p))
      )
    },
    [commitChanges]
  )

  const handleValueChange = useCallback(
    (id: string, newValue: string | number | boolean | string[] | null) => {
      commitChanges((properties) =>
        properties.map((p) => (p.id === id ? { ...p, value: newValue } : p))
      )
    },
    [commitChanges]
  )

  const handleTypeChange = useCallback(
    (id: string, newType: PropertyValueType) => {
      commitChanges((properties) =>
        properties.map((p) => (p.id === id ? convertPropertyType(p, newType) : p))
      )
    },
    [commitChanges]
  )

  const handleDelete = useCallback(
    (id: string) => {
      commitChanges((properties) => properties.filter((p) => p.id !== id))
    },
    [commitChanges]
  )

  const handleAdd = useCallback(() => {
    commitChanges((properties) => [...properties, createEmptyProperty()])
  }, [commitChanges])

  const handleSaveKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        onSave()
      }
    },
    [onSave]
  )

  if (!parsed.canEdit) {
    return (
      <div className="px-4 py-3 text-center text-xs text-muted-text">
        <p>Cannot display as properties.</p>
        <button
          type="button"
          onClick={onSwitchToRaw}
          className="mt-1 text-muted-text underline transition-colors hover:text-neutral-ink"
        >
          Switch to YAML view
        </button>
      </div>
    )
  }

  return (
    <div onKeyDown={handleSaveKeyDown} className="pb-2">
      {parsed.properties.map((prop) => (
        <PropertyRow
          key={prop.id}
          property={prop}
          onKeyChange={handleKeyChange}
          onValueChange={handleValueChange}
          onTypeChange={handleTypeChange}
          onDelete={handleDelete}
          onSwitchToRaw={onSwitchToRaw}
          existingKeys={existingKeys}
          sessionId={tab.sessionId}
        />
      ))}

      <button
        type="button"
        onClick={handleAdd}
        className="mt-0.5 flex items-center gap-1.5 rounded-md px-1 py-1 text-xs text-tertiary-text transition-colors hover:bg-surface-overlay hover:text-muted-text"
      >
        <Plus className="h-3 w-3" />
        Add property
      </button>
    </div>
  )
}
