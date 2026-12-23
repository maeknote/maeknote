// Test entry for tests/unit/heading-sections.test.mjs. Exposes the heading section
// index and the fold plugin with a minimal schema, without the editor UI.
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { getSchema } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import * as sectionRanges from '../../../src/renderer/features/editor/extensions/heading/sectionRanges'
import * as headingKeys from '../../../src/renderer/features/editor/extensions/heading/headingKeys'
import {
  MaekHeading,
  HEADING_TOGGLE_PLUGIN_KEY,
  insertLineBelowFold,
  backspaceToFoldedHeading
} from '../../../src/renderer/features/editor/extensions/heading'

export const schema: Schema = getSchema([Document, Paragraph, Text, MaekHeading])

/** The collapsible heading plugin, created the same way the extension does. */
export function plugin() {
  const plugins = MaekHeading.config.addProseMirrorPlugins?.call({
    parent: () => [],
    name: 'heading',
    options: {},
    storage: {},
    editor: undefined,
    type: schema.nodes.heading,
    extensions: []
  } as never)
  const found = plugins?.find((candidate) =>
    (candidate as { key?: string }).key?.startsWith('collapsibleHeading')
  )
  if (!found) throw new Error('collapsible heading plugin not found')
  return found
}

export {
  sectionRanges,
  headingKeys,
  EditorState,
  TextSelection,
  HEADING_TOGGLE_PLUGIN_KEY,
  insertLineBelowFold,
  backspaceToFoldedHeading
}
