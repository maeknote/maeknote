# React Arborist Reference

> Complete tree view component for React - used in the Maek Note file tree

- **GitHub**: https://github.com/brimdata/react-arborist
- **NPM**: `react-arborist`

---

## Installation

```bash
npm install react-arborist
```

---

## Basic Usage

```tsx
import { Tree } from 'react-arborist'

function FileExplorer() {
  return <Tree initialData={data} />
}
```

---

## Data Structure

Requires `id` and optional `children` for nested structure:

```typescript
interface TreeNode {
  id: string
  name: string
  children?: TreeNode[] // For folders
}

const data = [
  { id: 'folder-1', name: 'Documents', children: [{ id: 'file-1', name: 'notes.md' }] },
  { id: 'file-2', name: 'readme.txt' }
]
```

---

## Tree Component Props (Used in Maek Note)

| Prop            | Type                                | Description                               |
| --------------- | ----------------------------------- | ----------------------------------------- |
| `ref`           | `RefObject<TreeApi>`                | Imperative handle for tree control        |
| `data`          | `T[]`                               | Tree data (controlled)                    |
| `idAccessor`    | `string \| (d) => string`           | Property name or function for node ID     |
| `openByDefault` | `boolean`                           | Initial expansion state                   |
| `width`         | `number`                            | Container width (required)                |
| `height`        | `number`                            | Container height (required)               |
| `rowHeight`     | `number`                            | Height of each row                        |
| `indent`        | `number`                            | Indentation per level (px)                |
| `overscanCount` | `number`                            | Extra rows to render for smooth scrolling |
| `paddingBottom` | `number`                            | Bottom padding for scroll area            |
| `selection`     | `"single" \| "multi"`               | Selection mode                            |
| `children`      | `(props: NodeRendererProps) => JSX` | Custom node renderer                      |
| `rowClassName`  | `string`                            | CSS class for row wrapper                 |

### Event Handlers

| Prop       | Type                         | Description                |
| ---------- | ---------------------------- | -------------------------- |
| `onMove`   | `MoveHandler`                | Called on drag-drop move   |
| `onRename` | `RenameHandler`              | Called on inline rename    |
| `onDelete` | `DeleteHandler`              | Called on delete action    |
| `onSelect` | `(nodes: NodeApi[]) => void` | Called on selection change |

### Drop Control

| Prop           | Type                | Description                       |
| -------------- | ------------------- | --------------------------------- |
| `disableDrop`  | `(args) => boolean` | Return `true` to disable drop     |
| `renderCursor` | `() => JSX \| null` | Custom drop cursor (null to hide) |

---

## NodeRendererProps

Props passed to custom node renderer (`children`):

```typescript
interface NodeRendererProps<T> {
  node: NodeApi<T> // Node instance with methods
  style: CSSProperties // Positioning (from virtualization)
  dragHandle: RefCallback // Attach to draggable element
}
```

---

## NodeApi Properties

| Property          | Type      | Description              |
| ----------------- | --------- | ------------------------ |
| `data`            | `T`       | Original data object     |
| `id`              | `string`  | Node ID                  |
| `level`           | `number`  | Nesting depth (0 = root) |
| `rowIndex`        | `number`  | Position in visible list |
| `isOpen`          | `boolean` | Folder expansion state   |
| `isSelected`      | `boolean` | Selection state          |
| `isFocused`       | `boolean` | Keyboard focus state     |
| `isEditing`       | `boolean` | Inline rename mode       |
| `isDragging`      | `boolean` | Currently being dragged  |
| `willReceiveDrop` | `boolean` | Drop target state        |
| `tree`            | `TreeApi` | Parent tree reference    |

---

## NodeApi Methods

| Method          | Description               |
| --------------- | ------------------------- |
| `toggle()`      | Toggle folder open/close  |
| `open()`        | Open folder               |
| `close()`       | Close folder              |
| `openParents()` | Open all ancestor folders |
| `edit()`        | Enter inline rename mode  |
| `submit(name)`  | Complete rename           |
| `reset()`       | Cancel rename             |

---

## TreeApi Methods (via ref)

| Method          | Description           |
| --------------- | --------------------- |
| `get(id)`       | Get NodeApi by ID     |
| `select(id)`    | Select node by ID     |
| `scrollTo(id)`  | Scroll node into view |
| `selectAll()`   | Select all nodes      |
| `deselectAll()` | Clear selection       |

### Tree State

| Property       | Type        | Description             |
| -------------- | ----------- | ----------------------- |
| `dragNodes`    | `NodeApi[]` | Currently dragged nodes |
| `visibleNodes` | `NodeApi[]` | Nodes in current view   |

---

## Usage Patterns in Maek Note

### With AutoSizer (Dynamic Sizing)

```tsx
import { Tree } from 'react-arborist'
import { AutoSizer } from 'react-virtualized-auto-sizer'
;<AutoSizer
  renderProp={({ height, width }) => (
    <Tree data={treeData} width={width} height={height} rowHeight={28} indent={12}>
      {FileNode}
    </Tree>
  )}
/>
```

### Custom Node Renderer

```tsx
function FileNode({ node, style, dragHandle }: NodeRendererProps<FileNodeType>) {
  const { data, isOpen, isSelected, isDragging } = node

  return (
    <div ref={dragHandle} style={style} onClick={() => node.toggle()}>
      {data.name}
    </div>
  )
}
```

### Disable Drop Logic

```tsx
const handleDisableDrop = ({ parentNode, dragNodes }) => {
  // Disable drop on files (only folders)
  if (!parentNode?.data.isDir) return true

  // Prevent folder drop into itself
  const dragNode = dragNodes[0]
  if (parentNode.id.startsWith(dragNode.id + '/')) return true

  return false
}
```

### Handler Types

```typescript
type MoveHandler<T> = (args: {
  dragIds: string[]
  parentId: string | null
  index: number
}) => void | Promise<void>

type RenameHandler<T> = (args: { id: string; name: string }) => void | Promise<void>

type DeleteHandler<T> = (args: { ids: string[] }) => void | Promise<void>
```

---

## Related Files

| File                                                                                       | Purpose                     |
| ------------------------------------------------------------------------------------------ | --------------------------- |
| [FileTree.tsx](../../src/renderer/features/explorer/components/FileTree.tsx)               | Main Tree component setup   |
| [FileNode.tsx](../../src/renderer/features/explorer/components/FileNode.tsx)               | Custom node renderer        |
| [TreeContainer.tsx](../../src/renderer/features/explorer/components/TreeContainer.tsx)     | Tree wrapper with drop zone |
| [FolderHighlight.tsx](../../src/renderer/features/explorer/components/FolderHighlight.tsx) | Drop target visual feedback |
