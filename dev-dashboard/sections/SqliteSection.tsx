import React from 'react'

interface ChatSession {
  id: string
  title: string
  modelId: string | null
  createdAt: number
  updatedAt: number
}

interface ChatMessageRecord {
  id: string
  sessionId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  modelId: string | null
  createdAt: number
}

interface GenericTableData {
  name: string
  columns: string[]
  rows: Record<string, unknown>[]
  total: number
}

interface SqliteSectionProps {
  sessions: ChatSession[] | null
  allMessages: ChatMessageRecord[] | null
  sessionMessages: ChatMessageRecord[] | null
  loading: boolean
  messagesLoading: boolean
  error: string | null
  selectedSessionId: string | null
  onSelectSession: (id: string | null) => void
  otherTables: GenericTableData[]
}

function truncateId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) + '...' : id
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const thClass = 'px-2 py-1.5 text-left font-semibold border border-black/[0.08] bg-black/[0.03]'
const tdClass = 'px-2 py-1 border border-black/[0.06]'

function MessagesTable({
  title,
  messages,
  loading,
}: {
  title: string
  messages: ChatMessageRecord[] | null
  loading: boolean
}): React.ReactNode {
  return (
    <div>
      <h2 className="text-sm font-semibold text-neutral-ink mb-2">{title}</h2>
      {loading ? (
        <p className="text-xs text-muted-text py-4">Loading messages...</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thClass}>id</th>
                <th className={thClass}>session_id</th>
                <th className={thClass}>role</th>
                <th className={thClass}>content</th>
                <th className={thClass}>model_id</th>
                <th className={thClass}>created_at</th>
              </tr>
            </thead>
            <tbody>
              {!messages || messages.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`${tdClass} text-center text-muted-text py-4`}>
                    No messages
                  </td>
                </tr>
              ) : (
                messages.map((m) => (
                  <tr key={m.id}>
                    <td className={tdClass}>{truncateId(m.id)}</td>
                    <td className={tdClass}>{truncateId(m.sessionId)}</td>
                    <td className={tdClass}>{m.role}</td>
                    <td className={`${tdClass} max-w-xs`}>
                      <span className="block truncate" style={{ maxWidth: '300px' }}>
                        {m.content.length > 200 ? m.content.slice(0, 200) + '...' : m.content}
                      </span>
                    </td>
                    <td className={tdClass}>{m.modelId ?? '—'}</td>
                    <td className={tdClass}>{formatDate(m.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  const str = String(value)
  return str.length > 200 ? str.slice(0, 200) + '...' : str
}

function GenericTable({ table }: { table: GenericTableData }): React.ReactNode {
  const showing = table.rows.length
  const label = showing < table.total ? `latest ${showing} / ${table.total}` : `${table.total}`

  return (
    <div>
      <h2 className="text-sm font-semibold text-neutral-ink mb-2">
        {table.name} ({label} rows)
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {table.columns.map((col) => (
                <th key={col} className={thClass}>
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.length === 0 ? (
              <tr>
                <td
                  colSpan={table.columns.length}
                  className={`${tdClass} text-center text-muted-text py-4`}
                >
                  Empty table
                </td>
              </tr>
            ) : (
              table.rows.map((row, i) => (
                <tr key={i}>
                  {table.columns.map((col) => (
                    <td key={col} className={`${tdClass} max-w-xs`}>
                      <span className="block truncate" style={{ maxWidth: '300px' }}>
                        {formatCellValue(row[col])}
                      </span>
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function SqliteSection({
  sessions,
  allMessages,
  sessionMessages,
  loading,
  messagesLoading,
  error,
  selectedSessionId,
  onSelectSession,
  otherTables,
}: SqliteSectionProps): React.ReactNode {
  if (loading && !sessions) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-text">
        <p className="text-sm">Loading SQLite data...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    )
  }

  if (!sessions) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-text">
        <p className="text-sm">No data loaded</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6 text-xs font-mono">
      {/* sessions table */}
      <div>
        <h2 className="text-sm font-semibold text-neutral-ink mb-2">
          sessions ({sessions.length} rows)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thClass}>id</th>
                <th className={thClass}>title</th>
                <th className={thClass}>model_id</th>
                <th className={thClass}>created_at</th>
                <th className={thClass}>updated_at</th>
              </tr>
            </thead>
            <tbody>
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`${tdClass} text-center text-muted-text py-4`}>
                    No sessions
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => onSelectSession(selectedSessionId === s.id ? null : s.id)}
                    className={`cursor-pointer hover:bg-blue-50/50 transition-colors ${
                      selectedSessionId === s.id ? 'bg-blue-50' : ''
                    }`}
                  >
                    <td className={tdClass}>{truncateId(s.id)}</td>
                    <td className={tdClass}>{s.title || '(untitled)'}</td>
                    <td className={tdClass}>{s.modelId ?? '—'}</td>
                    <td className={tdClass}>{formatDate(s.createdAt)}</td>
                    <td className={tdClass}>{formatDate(s.updatedAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* messages table — all or filtered by session */}
      {selectedSessionId ? (
        <MessagesTable
          title={`messages (${sessionMessages ? sessionMessages.length : '...'} rows) — session: ${truncateId(selectedSessionId)}`}
          messages={sessionMessages}
          loading={messagesLoading}
        />
      ) : (
        <MessagesTable
          title={`messages (${allMessages ? `latest ${allMessages.length}` : '...'} rows)`}
          messages={allMessages}
          loading={false}
        />
      )}

      {/* Other tables (auto-discovered) */}
      {otherTables.map((table) => (
        <GenericTable key={table.name} table={table} />
      ))}
    </div>
  )
}
