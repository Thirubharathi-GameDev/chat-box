import * as SQLite from 'expo-sqlite';

let dbPromise;

async function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('chatbox.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS messages (
          key TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          id TEXT,
          client_id TEXT,
          created_at INTEGER NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(user_id, conversation_id, created_at);
      `);
      return db;
    })();
  }
  return dbPromise;
}

function messageKey(message) {
  return message.id || message.clientId || '';
}

function messageTs(message) {
  if (typeof message.ts === 'number' && Number.isFinite(message.ts)) return message.ts;
  const parsed = new Date(message.createdAt).getTime();
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function withTs(message) {
  if (!message) return message;
  return { ...message, ts: messageTs(message) };
}

export async function loadMessagesDb(userId, conversationId, { limit = 120 } = {}) {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync(
      `SELECT payload FROM messages
       WHERE user_id = ? AND conversation_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, conversationId, limit]
    );
    return rows
      .map((row) => {
        try {
          return withTs(JSON.parse(row.payload));
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  } catch {
    return [];
  }
}

export async function loadMessagesAroundDb(userId, conversationId, messageId, { radius = 40 } = {}) {
  if (!userId || !conversationId || !messageId) return [];
  try {
    const db = await getDb();
    const anchor = await db.getFirstAsync(
      `SELECT created_at, payload FROM messages
       WHERE user_id = ? AND conversation_id = ? AND id = ?
       LIMIT 1`,
      [userId, conversationId, messageId]
    );
    if (!anchor) return [];
    const ts = Number(anchor.created_at) || 0;
    const [beforeRows, afterRows] = await Promise.all([
      db.getAllAsync(
        `SELECT payload FROM messages
         WHERE user_id = ? AND conversation_id = ? AND created_at < ?
         ORDER BY created_at DESC
         LIMIT ?`,
        [userId, conversationId, ts, radius]
      ),
      db.getAllAsync(
        `SELECT payload FROM messages
         WHERE user_id = ? AND conversation_id = ? AND created_at >= ?
         ORDER BY created_at ASC
         LIMIT ?`,
        [userId, conversationId, ts, radius + 1]
      ),
    ]);
    const parse = (row) => {
      try {
        return withTs(JSON.parse(row.payload));
      } catch {
        return null;
      }
    };
    const before = beforeRows.map(parse).filter(Boolean).reverse();
    const after = afterRows.map(parse).filter(Boolean);
    const byKey = new Map();
    [...before, ...after].forEach((message) => {
      const key = message.id || message.clientId;
      if (key) byKey.set(key, message);
    });
    return [...byKey.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  } catch {
    return [];
  }
}

export async function upsertMessagesDb(userId, conversationId, messages) {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const message of messages) {
        const key = messageKey(message);
        if (!key) continue;
        const ts = messageTs(message);
        await db.runAsync(
          `INSERT INTO messages (key, user_id, conversation_id, id, client_id, created_at, payload)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             id = excluded.id,
             client_id = excluded.client_id,
             created_at = excluded.created_at,
             payload = excluded.payload`,
          [
            `${userId}:${conversationId}:${key}`,
            userId,
            conversationId,
            message.id || null,
            message.clientId || null,
            ts,
            JSON.stringify(withTs(message)),
          ]
        );
        // Pending rows were keyed by clientId; once the server id exists, drop the old key.
        if (message.id && message.clientId && message.clientId !== message.id) {
          await db.runAsync(`DELETE FROM messages WHERE key = ?`, [
            `${userId}:${conversationId}:${message.clientId}`,
          ]);
        }
      }
    });
    await db.runAsync(
      `DELETE FROM messages WHERE user_id = ? AND conversation_id = ? AND key NOT IN (
         SELECT key FROM messages
         WHERE user_id = ? AND conversation_id = ?
         ORDER BY created_at DESC
         LIMIT 5000
       )`,
      [userId, conversationId, userId, conversationId]
    );
  } catch {
    // Chat still works from memory if local DB fails.
  }
}

export async function loadMessagesBeforeDb(userId, conversationId, beforeTs, { limit = 50 } = {}) {
  if (!userId || !conversationId || !Number.isFinite(beforeTs)) return [];
  try {
    const db = await getDb();
    const rows = await db.getAllAsync(
      `SELECT payload FROM messages
       WHERE user_id = ? AND conversation_id = ? AND created_at < ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, conversationId, beforeTs, limit]
    );
    return rows
      .map((row) => {
        try {
          return withTs(JSON.parse(row.payload));
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  } catch {
    return [];
  }
}

export async function searchMessagesDb(userId, conversationId, query) {
  try {
    const db = await getDb();
    const needle = String(query || '').trim().toLowerCase();
    if (needle.length < 2) return [];
    const rows = await db.getAllAsync(
      `SELECT payload FROM messages
       WHERE user_id = ? AND conversation_id = ?
       ORDER BY created_at DESC
       LIMIT 800`,
      [userId, conversationId]
    );
    return rows
      .map((row) => {
        try {
          return withTs(JSON.parse(row.payload));
        } catch {
          return null;
        }
      })
      .filter((message) => message?.type === 'text' && String(message.text || '').toLowerCase().includes(needle))
      .slice(0, 40);
  } catch {
    return [];
  }
}
