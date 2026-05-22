import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import crypto from 'crypto'
import type { ChatSession, ChatMessageRecord, ChatSendFileContext } from '../../shared/types'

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
      contexts_json TEXT,
      model_id TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session
      ON messages(session_id, created_at);
  `)

  const messageColumns = db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>
  const hasContextsJson = messageColumns.some((col) => col.name === 'contexts_json')
  if (!hasContextsJson) {
    db.exec('ALTER TABLE messages ADD COLUMN contexts_json TEXT')
  }

  return db
}

function parseFileContexts(contextsJson: string | null): ChatSendFileContext[] | undefined {
  if (!contextsJson) return undefined
  try {
    const parsed = JSON.parse(contextsJson) as ChatSendFileContext[]
    if (!Array.isArray(parsed)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

function serializeFileContexts(fileContexts?: ChatSendFileContext[]): string | null {
  if (!fileContexts || fileContexts.length === 0) return null
  return JSON.stringify(fileContexts)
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
  modelId: string | null = null,
  fileContexts?: ChatSendFileContext[]
): ChatMessageRecord {
  const id = crypto.randomUUID()
  const now = Date.now()
  const contextsJson = serializeFileContexts(fileContexts)
  db.prepare(
    'INSERT INTO messages (id, session_id, role, content, contexts_json, model_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, sessionId, role, content, contextsJson, modelId, now)

  // Update session timestamp
  updateSessionTimestamp(db, sessionId)

  return {
    id,
    sessionId,
    role,
    content,
    ...(fileContexts ? { fileContexts } : {}),
    modelId,
    createdAt: now
  }
}

export function getAllMessages(db: Database.Database, limit: number): ChatMessageRecord[] {
  const rows = db
    .prepare(
      'SELECT id, session_id, role, content, contexts_json, model_id, created_at FROM messages ORDER BY created_at DESC LIMIT ?'
    )
    .all(limit) as Array<{
    id: string
    session_id: string
    role: 'user' | 'assistant' | 'system'
    content: string
    contexts_json: string | null
    model_id: string | null
    created_at: number
  }>
  return rows.map((r) => {
    const fileContexts = parseFileContexts(r.contexts_json)
    return {
      id: r.id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      ...(fileContexts ? { fileContexts } : {}),
      modelId: r.model_id,
      createdAt: r.created_at
    }
  })
}

export function getMessages(db: Database.Database, sessionId: string): ChatMessageRecord[] {
  const rows = db
    .prepare(
      'SELECT id, session_id, role, content, contexts_json, model_id, created_at FROM messages WHERE session_id = ? ORDER BY created_at ASC'
    )
    .all(sessionId) as Array<{
    id: string
    session_id: string
    role: 'user' | 'assistant' | 'system'
    content: string
    contexts_json: string | null
    model_id: string | null
    created_at: number
  }>
  return rows.map((r) => {
    const fileContexts = parseFileContexts(r.contexts_json)
    return {
      id: r.id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      ...(fileContexts ? { fileContexts } : {}),
      modelId: r.model_id,
      createdAt: r.created_at
    }
  })
}
