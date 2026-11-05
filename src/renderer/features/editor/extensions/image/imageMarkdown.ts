import { defaultMarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/**
 * Markdown for a block image. prosemirror-markdown's image serializer is for
 * inline images and does not end the block, so the next block was written on
 * the same line (`![a](x.png)Next paragraph`, or `![a](x.png)---`, which is no
 * longer a separator). Closing the block keeps the blank line.
 */
export function serializeBlockImage(
  state: MarkdownSerializerState,
  node: ProseMirrorNode,
  parent: ProseMirrorNode,
  index: number
): void {
  defaultMarkdownSerializer.nodes.image(state, node, parent, index)
  state.closeBlock(node)
}
