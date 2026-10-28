import { useEffect, useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { RowGrip } from './RowGrip'
import { ColumnGrip } from './ColumnGrip'
import { TableAddButtons } from './TableAddButtons'
import { TableContextMenu } from './TableContextMenu'
import { useTableStore } from '../../stores/tableStore'
import { executeTableAction } from '../../extensions/table'
import type { RowGripData, ColumnGripData, TableMenuAction } from '../../types'

interface TableOverlayProps {
  editor: Editor | null
}

/** Table box in the editor scroll container's content coordinates. */
interface TableBox {
  top: number
  left: number
  width: number
  height: number
}

interface TableData {
  tableEl: HTMLTableElement
  tablePos: number
  rows: RowGripData[]
  columns: ColumnGripData[]
  rect: TableBox
}

const NO_TABLES: TableData[] = []

function sameRect(a: TableBox, b: TableBox): boolean {
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

/**
 * Overlays live inside the editor scroll container, not document.body, so they
 * are clipped at the editor edges and stay below app-level modals.
 */
function getOverlayHost(editor: Editor | null): HTMLElement | null {
  if (!editor || editor.isDestroyed) return null
  return editor.view.dom.closest<HTMLElement>('.maek-editor-scroll')
}

function sameTables(a: TableData[], b: TableData[]): boolean {
  return (
    a.length === b.length &&
    a.every((table, index) => {
      const other = b[index]
      return (
        table.tableEl === other.tableEl &&
        table.tablePos === other.tablePos &&
        sameRect(table.rect, other.rect) &&
        table.rows.length === other.rows.length &&
        table.rows.every(
          (row, rowIndex) =>
            row.top === other.rows[rowIndex].top && row.height === other.rows[rowIndex].height
        ) &&
        table.columns.length === other.columns.length &&
        table.columns.every(
          (column, columnIndex) =>
            column.left === other.columns[columnIndex].left &&
            column.width === other.columns[columnIndex].width
        )
      )
    })
  )
}

export function TableOverlay({ editor }: TableOverlayProps) {
  const [tables, setTablesState] = useState<TableData[]>(NO_TABLES)
  const tablesRef = useRef<TableData[]>(NO_TABLES)
  const containerRef = useRef<HTMLDivElement>(null)

  // Compares before scheduling, so an unchanged table list never re-renders.
  const setTables = useCallback((next: TableData[]): void => {
    const current = tablesRef.current
    if (current === next || sameTables(current, next)) return
    tablesRef.current = next
    setTablesState(next)
  }, [])

  const {
    menuOpen,
    menuType,
    menuPosition,
    menuTargetIndex,
    activeTablePos,
    gripsVisible,
    gripsTablePos,
    gripsRowIndex,
    gripsColIndex,
    openMenu,
    closeMenu,
    showGrips,
    hideGrips
  } = useTableStore()

  // Calculate table positions and grip positions
  const updateTableData = useCallback(() => {
    if (!editor || !editor.view || editor.isDestroyed) return

    const editorEl = editor.view.dom
    const host = getOverlayHost(editor)
    const tableEls = editorEl.querySelectorAll<HTMLTableElement>('table.maek-table')
    if (!host || tableEls.length === 0) {
      // Keep the shared empty array so a table-free document never re-renders.
      setTables(NO_TABLES)
      return
    }

    // One document pass maps each table node's DOM to its position.
    const tablePositions: Array<{ dom: HTMLElement; pos: number }> = []
    editor.state.doc.descendants((node, pos): boolean => {
      if (node.type.name !== 'table') return true
      const domNode = editor.view.nodeDOM(pos)
      if (domNode instanceof HTMLElement) tablePositions.push({ dom: domNode, pos })
      return false
    })

    const newTables: TableData[] = []
    const hostRect = host.getBoundingClientRect()

    tableEls.forEach((table) => {
      const rect = table.getBoundingClientRect()
      const box: TableBox = {
        top: rect.top - hostRect.top - host.clientTop + host.scrollTop,
        left: rect.left - hostRect.left - host.clientLeft + host.scrollLeft,
        width: rect.width,
        height: rect.height
      }

      // Get table position in ProseMirror document
      const tablePos = tablePositions.find(({ dom }) => dom.contains(table))?.pos ?? -1
      if (tablePos === -1) return

      // Calculate row grips
      const rows: RowGripData[] = []
      const rowEls = table.querySelectorAll('tr')
      rowEls.forEach((rowEl, index) => {
        const rowRect = rowEl.getBoundingClientRect()
        rows.push({
          rowIndex: index,
          isHeader: index === 0,
          top: rowRect.top - rect.top,
          height: rowRect.height
        })
      })

      // Calculate column grips from first row cells
      const columns: ColumnGripData[] = []
      const firstRow = table.querySelector('tr')
      if (firstRow) {
        const cells = firstRow.querySelectorAll('th, td')
        cells.forEach((cell, index) => {
          const cellRect = cell.getBoundingClientRect()
          columns.push({
            colIndex: index,
            left: cellRect.left - rect.left,
            width: cellRect.width
          })
        })
      }

      newTables.push({
        tableEl: table,
        tablePos,
        rows,
        columns,
        rect: box
      })
    })

    setTables(newTables.length === 0 ? NO_TABLES : newTables)
  }, [editor, setTables])

  const hasTables = tables.length > 0

  // Document and selection changes can add or remove tables.
  useEffect(() => {
    if (!editor) return

    updateTableData()
    editor.on('update', updateTableData)
    editor.on('selectionUpdate', updateTableData)

    return () => {
      editor.off('update', updateTableData)
      editor.off('selectionUpdate', updateTableData)
    }
  }, [editor, updateTableData])

  // Geometry tracking runs only while the document has tables. Scroll, window
  // resize, and editor size changes (sidebar or split resize) are merged into
  // one measurement per frame.
  useEffect(() => {
    if (!editor || !hasTables || editor.isDestroyed) return

    let frame: number | null = null
    const schedule = (): void => {
      if (frame === null)
        frame = requestAnimationFrame(() => {
          frame = null
          updateTableData()
        })
    }

    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(editor.view.dom)

    return () => {
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      observer.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [editor, hasTables, updateTableData])

  // Handle row menu open
  const handleRowMenuOpen = useCallback(
    (tablePos: number) => (rowIndex: number, position: { x: number; y: number }) => {
      openMenu('row', rowIndex, position, tablePos)
    },
    [openMenu]
  )

  // Handle column menu open
  const handleColumnMenuOpen = useCallback(
    (tablePos: number) => (colIndex: number, position: { x: number; y: number }) => {
      openMenu('column', colIndex, position, tablePos)
    },
    [openMenu]
  )

  // Handle menu action
  const handleMenuAction = useCallback(
    (action: TableMenuAction) => {
      if (!editor || menuTargetIndex === null) return
      executeTableAction(editor, action, menuTargetIndex)
      closeMenu()
    },
    [editor, menuTargetIndex, closeMenu]
  )

  // Handle double-click on cell to show grips
  useEffect(() => {
    const handleDoubleClick = (e: MouseEvent) => {
      const cell = (e.target as HTMLElement).closest('td, th')
      if (cell) {
        const table = cell.closest('table.maek-table') as HTMLTableElement
        if (table && editor) {
          // Find the tablePos for this table
          const tableData = tables.find((t) => t.tableEl === table)
          if (tableData) {
            // Get the row containing this cell
            const row = cell.closest('tr')
            if (row) {
              const rowIndex = Array.from(table.querySelectorAll('tr')).indexOf(row)
              const colIndex = Array.from(row.children).indexOf(cell)
              showGrips(tableData.tablePos, rowIndex, colIndex)
            }
          }
        }
      }
    }

    document.addEventListener('dblclick', handleDoubleClick)
    return () => document.removeEventListener('dblclick', handleDoubleClick)
  }, [editor, tables, showGrips])

  // Handle click outside to hide grips
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      const table = target.closest('table.maek-table')
      const gripContainer = target.closest('.maek-table-grip-container')
      const contextMenu = target.closest('.maek-table-context-menu')
      const edgeZone = target.closest('.edge-zone')

      // Don't hide if clicking on table, grips, menu, or edge zones
      if (!table && !gripContainer && !contextMenu && !edgeZone) {
        hideGrips()
      }
    }

    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [hideGrips])

  const host = getOverlayHost(editor)
  if (tables.length === 0 || !host) return null

  return (
    <>
      {tables.map((tableData) => {
        const isGripsVisible =
          (gripsVisible && gripsTablePos === tableData.tablePos) ||
          (menuOpen && activeTablePos === tableData.tablePos)

        return createPortal(
          <div
            key={tableData.tablePos}
            ref={containerRef}
            className={`maek-table-grip-container ${isGripsVisible ? 'visible' : ''}`}
            style={{
              position: 'absolute',
              top: tableData.rect.top,
              left: tableData.rect.left,
              width: tableData.rect.width,
              height: tableData.rect.height,
              pointerEvents: 'none'
            }}
          >
            {/* Row Grip (only for the specific row when grips are visible) */}
            {isGripsVisible &&
              tableData.rows
                .filter((row) => row.rowIndex === gripsRowIndex)
                .map((row) => (
                  <RowGrip
                    key={`row-${row.rowIndex}`}
                    rowIndex={row.rowIndex}
                    isHeader={row.isHeader}
                    top={row.top}
                    height={row.height}
                    onMenuOpen={handleRowMenuOpen(tableData.tablePos)}
                  />
                ))}

            {/* Column Grip (only for the specific column when grips are visible) */}
            {isGripsVisible &&
              tableData.columns
                .filter((col) => col.colIndex === gripsColIndex)
                .map((col) => (
                  <ColumnGrip
                    key={`col-${col.colIndex}`}
                    colIndex={col.colIndex}
                    left={col.left}
                    width={col.width}
                    onMenuOpen={handleColumnMenuOpen(tableData.tablePos)}
                  />
                ))}
          </div>,
          host
        )
      })}

      {/* Add Buttons - separate portal (always visible container) */}
      {tables.map((tableData) =>
        createPortal(
          <div
            key={`add-btns-${tableData.tablePos}`}
            className="table-add-buttons-container"
            style={{
              position: 'absolute',
              top: tableData.rect.top,
              left: tableData.rect.left,
              width: tableData.rect.width,
              height: tableData.rect.height,
              pointerEvents: 'none'
            }}
          >
            {editor && (
              <TableAddButtons
                editor={editor}
                tablePos={tableData.tablePos}
                tableWidth={tableData.rect.width}
                tableHeight={tableData.rect.height}
              />
            )}
          </div>,
          host
        )
      )}

      {/* Context Menu */}
      {menuOpen && menuType && menuPosition && menuTargetIndex !== null && (
        <TableContextMenu
          type={menuType}
          position={menuPosition}
          targetIndex={menuTargetIndex}
          onAction={handleMenuAction}
          onClose={closeMenu}
          isHeader={menuType === 'row' && menuTargetIndex === 0}
        />
      )}
    </>
  )
}
