import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import crypto from 'crypto'
import type { ChatSession, ChatMessageRecord } from '../../shared/types'

const DB_PATH = path.join(app.getPath('userData'), 'chat.db')

export function initDatabase(): Database.Database {
  const db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New Chat',
      model_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      model_id TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session
      ON messages(session_id, created_at);
  `)

  return db
}

export function createSession(
  db: Database.Database,
  title = 'New Chat',
  modelId: string | null = null
): ChatSession {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO sessions (id, title, model_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, title, modelId, now, now)
  return { id, title, modelId, createdAt: now, updatedAt: now }
}

export function getSessions(db: Database.Database): ChatSession[] {
  const rows = db
    .prepare(
      'SELECT id, title, model_id, created_at, updated_at FROM sessions ORDER BY updated_at DESC'
    )
    .all() as Array<{
    id: string
    title: string
    model_id: string | null
    created_at: number
    updated_at: number
  }>
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    modelId: r.model_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))
}

export function deleteSession(db: Database.Database, sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId)
}

export function updateSessionTitle(db: Database.Database, sessionId: string, title: string): void {
  db.prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?').run(
    title,
    Date.now(),
    sessionId
  )
}

export function updateSessionTimestamp(db: Database.Database, sessionId: string): void {
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(Date.now(), sessionId)
}

export function addMessage(
  db: Database.Database,
  sessionId: string,
  role: 'user' | 'assistant' | 'system',
  content: string,
  modelId: string | null = null
): ChatMessageRecord {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO messages (id, session_id, role, content, model_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, sessionId, role, content, modelId, now)

  // Update session timestamp
  updateSessionTimestamp(db, sessionId)

  return { id, sessionId, role, content, modelId, createdAt: now }
}

export function getAllMessages(db: Database.Database, limit: number): ChatMessageRecord[] {
  const rows = db
    .prepare(
      'SELECT id, session_id, role, content, model_id, created_at FROM messages ORDER BY created_at DESC LIMIT ?'
    )
    .all(limit) as Array<{
    id: string
    session_id: string
    role: 'user' | 'assistant' | 'system'
    content: string
    model_id: string | null
    created_at: number
  }>
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    role: r.role,
    content: r.content,
    modelId: r.model_id,
    createdAt: r.created_at
  }))
}

// ========================================
// Generic table introspection (for dev dashboard)
// ========================================

export interface RawTableData {
  columns: string[]
  rows: Record<string, unknown>[]
  total: number
}

export function getTableNames(db: Database.Database): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>
  return rows.map((r) => r.name)
}

export function getTableRows(db: Database.Database, tableName: string, limit: number): RawTableData {
  // Validate table name exists to prevent injection
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(tableName)
  if (!exists) return { columns: [], rows: [], total: 0 }

  const info = db.pragma(`table_info("${tableName}")`) as Array<{ name: string }>
  const columns = info.map((col) => col.name)

  const countResult = db.prepare(`SELECT COUNT(*) as cnt FROM "${tableName}"`).get() as { cnt: number }

  const rows = db
    .prepare(`SELECT * FROM "${tableName}" ORDER BY rowid DESC LIMIT ?`)
    .all(limit) as Record<string, unknown>[]

  return { columns, rows, total: countResult.cnt }
}

export function getMessages(db: Database.Database, sessionId: string): ChatMessageRecord[] {
  const rows = db
    .prepare(
      'SELECT id, session_id, role, content, model_id, created_at FROM messages WHERE session_id = ? ORDER BY created_at ASC'
    )
    .all(sessionId) as Array<{
    id: string
    session_id: string
    role: 'user' | 'assistant' | 'system'
    content: string
    model_id: string | null
    created_at: number
  }>
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    role: r.role,
    content: r.content,
    modelId: r.model_id,
    createdAt: r.created_at
  }))
}
