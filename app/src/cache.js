import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import {
  loadMessagesAroundDb,
  loadMessagesBeforeDb,
  loadMessagesDb,
  searchMessagesDb,
  upsertMessagesDb,
  withTs,
} from './db';

const LIMIT = 5000;

function conversationKey(userId) {
  return `chatbox.conversation.${userId}`;
}

function userKey() {
  return 'chatbox.user';
}

function draftKey(userId, conversationId) {
  return `chatbox.draft.${userId}.${conversationId}`;
}

function marksKey(userId, conversationId) {
  return `chatbox.marks.${userId}.${conversationId}`;
}

function mediaDir() {
  const dir = new Directory(Paths.document, 'chat-media');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function displayUri(message) {
  return message?.localPath || message?.thumbUrl || message?.mediaUrl || '';
}

/** Full-resolution image/voice URI for viewer, share, and resend (never the square thumb). */
export function fullMediaUri(message) {
  return message?.localPath || message?.mediaUrl || message?.local?.uri || '';
}

export function localMediaUri(message) {
  const candidates = [message?.localPath, message?.local?.uri];
  return candidates.find((value) => value && !/^https?:/i.test(value)) || '';
}

function slimMessage(message) {
  const next = withTs(message);
  return {
    id: next.id,
    clientId: next.clientId,
    conversationId: next.conversationId,
    senderId: next.senderId,
    type: next.type,
    text: next.text || '',
    mediaUrl: next.mediaUrl || '',
    thumbUrl: next.thumbUrl || '',
    localPath: next.localPath || '',
    durationMs: next.durationMs || 0,
    waveform: Array.isArray(next.waveform) ? next.waveform : [],
    transcript: next.transcript || '',
    status: next.status || 'sent',
    replyTo: next.replyTo || null,
    linkPreview: next.linkPreview || null,
    reactions: Array.isArray(next.reactions) ? next.reactions : [],
    starred: Boolean(next.starred),
    pinned: Boolean(next.pinned),
    createdAt: next.createdAt,
    ts: next.ts,
    pending: Boolean(next.pending),
    waiting: Boolean(next.waiting),
    failed: Boolean(next.failed),
    edited: Boolean(next.edited),
    deleted: Boolean(next.deleted),
    removedForSender: Boolean(next.removedForSender),
    encrypted: Boolean(next.encrypted),
    ciphertext: next.ciphertext || '',
    local: next.local || null,
  };
}

function dedupePending(messages) {
  const sentClients = new Set();
  messages.forEach((message) => {
    if (message?.id && message.clientId) sentClients.add(message.clientId);
  });
  return messages.filter((message) => {
    if (message?.id) return true;
    if (message?.clientId && sentClients.has(message.clientId)) return false;
    return true;
  });
}

export async function loadMessages(userId, conversationId) {
  const fromDb = await loadMessagesDb(userId, conversationId, { limit: 200 });
  if (fromDb.length) return dedupePending(fromDb.map(slimMessage));
  try {
    const raw = await AsyncStorage.getItem(`chatbox.messages.${userId}.${conversationId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed) || !parsed.length) return [];
    const migrated = dedupePending(
      parsed.map((message) => {
        const base = withTs(message);
        if (!base.id && base.local && !base.failed) {
          return slimMessage({ ...base, waiting: true, pending: true, failed: false });
        }
        return slimMessage(base);
      })
    );
    await upsertMessagesDb(userId, conversationId, migrated);
    return migrated;
  } catch {
    return [];
  }
}

export async function saveMessages(userId, conversationId, messages) {
  try {
    const byKey = new Map();
    messages.forEach((message) => {
      const key = message.id || message.clientId;
      if (!key) return;
      byKey.set(key, slimMessage(message));
    });
    const slim = [...byKey.values()]
      .sort((a, b) => (a.ts || 0) - (b.ts || 0))
      .slice(-LIMIT);
    await upsertMessagesDb(userId, conversationId, slim);
  } catch {
    // The chat still works from memory if the phone is out of space.
  }
}

export async function searchCachedMessages(userId, conversationId, query) {
  return searchMessagesDb(userId, conversationId, query);
}

export async function loadMessagesAround(userId, conversationId, messageId, options) {
  const rows = await loadMessagesAroundDb(userId, conversationId, messageId, options);
  return rows.map(slimMessage);
}

export async function loadMessagesBefore(userId, conversationId, beforeTs, options) {
  const rows = await loadMessagesBeforeDb(userId, conversationId, beforeTs, options);
  return dedupePending(rows.map(slimMessage));
}

export function mergeWithLocal(cached, incoming) {
  const byId = new Map();
  const byClient = new Map();
  const locals = new Map();

  function remember(message) {
    if (!message) return;
    const next = withTs(message);
    if (next.id) byId.set(next.id, next);
    if (next.clientId) byClient.set(next.clientId, next);
    const key = next.id || next.clientId;
    if (key && next.localPath) locals.set(key, next.localPath);
  }

  (cached || []).forEach(remember);
  (incoming || []).forEach((message) => {
    const previous =
      (message.id && byId.get(message.id)) ||
      (message.clientId && byClient.get(message.clientId)) ||
      null;
    remember({
      ...previous,
      ...message,
      localPath: message.localPath || previous?.localPath || locals.get(message.id) || locals.get(message.clientId) || '',
      local: previous?.local || message.local || null,
      pending: false,
      waiting: false,
      failed: false,
    });
  });

  const unsent = (cached || []).filter(
    (message) => !message.id && message.local && (message.waiting || message.pending || message.failed)
  );
  unsent.forEach((message) => {
    if (!message.clientId) {
      remember(message);
      return;
    }
    const known = byClient.get(message.clientId);
    if (known?.id) return;
    remember(message);
  });

  const merged = [...byId.values()];
  byClient.forEach((message, clientId) => {
    if (message.id) return;
    if (merged.some((item) => item.clientId === clientId)) return;
    merged.push(message);
  });

  return dedupePending(merged).sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

export async function loadConversation(userId) {
  try {
    const raw = await AsyncStorage.getItem(conversationKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function loadCachedUser() {
  try {
    const raw = await AsyncStorage.getItem(userKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveCachedUser(user) {
  try {
    if (!user) {
      await AsyncStorage.removeItem(userKey());
      return;
    }
    await AsyncStorage.setItem(userKey(), JSON.stringify(user));
  } catch {
    // The signed-in session still lives in memory.
  }
}

export async function loadDraft(userId, conversationId) {
  try {
    const raw = await AsyncStorage.getItem(draftKey(userId, conversationId));
    const parsed = raw ? JSON.parse(raw) : null;
    const text = typeof parsed?.text === 'string' ? parsed.text : '';
    const reply = parsed?.reply && typeof parsed.reply === 'object' ? parsed.reply : null;
    return { text, reply: text.trim() ? reply : null };
  } catch {
    return { text: '', reply: null };
  }
}

export async function saveDraft(userId, conversationId, draft) {
  try {
    const text = typeof draft?.text === 'string' ? draft.text : '';
    if (!text.trim()) {
      await AsyncStorage.removeItem(draftKey(userId, conversationId));
      return;
    }
    await AsyncStorage.setItem(
      draftKey(userId, conversationId),
      JSON.stringify({ text, reply: draft.reply || null })
    );
  } catch {
    // A missing draft only means the box starts empty next time.
  }
}

export async function saveConversation(userId, conversation) {
  try {
    await AsyncStorage.setItem(conversationKey(userId), JSON.stringify(conversation));
  } catch {
    // Ignore a full disk. The live conversation is still on screen.
  }
}

export async function persistMedia(sourceUri, id, type) {
  if (!sourceUri || !id) return '';
  if (type === 'image' || type === 'gif') return '';
  const ext = type === 'voice' ? 'm4a' : 'jpg';
  const dest = new File(mediaDir(), `${id}.${ext}`);
  if (dest.exists) return dest.uri;
  try {
    if (sourceUri.startsWith('http')) {
      const downloaded = await File.downloadFileAsync(sourceUri, dest);
      return downloaded.uri;
    }
    new File(sourceUri).copy(dest);
    return dest.uri;
  } catch {
    return '';
  }
}

function emptyMarks() {
  return { hidden: [], starred: [], unstarred: [] };
}

export async function loadMarks(userId, conversationId) {
  try {
    const raw = await AsyncStorage.getItem(marksKey(userId, conversationId));
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
      starred: Array.isArray(parsed.starred) ? parsed.starred : [],
      unstarred: Array.isArray(parsed.unstarred) ? parsed.unstarred : [],
    };
  } catch {
    return emptyMarks();
  }
}

export async function saveMarks(userId, conversationId, marks) {
  try {
    await AsyncStorage.setItem(marksKey(userId, conversationId), JSON.stringify(marks));
  } catch {
    // The chat still shows the change until the app closes.
  }
}

export function applyMarks(messages, marks) {
  const hidden = new Set(marks?.hidden || []);
  const starred = new Set(marks?.starred || []);
  const unstarred = new Set(marks?.unstarred || []);
  return messages
    .filter((message) => !message.id || !hidden.has(message.id))
    .map((message) => {
      if (!message.id) return { ...withTs(message), reactions: message.reactions || [] };
      let nextStar = Boolean(message.starred);
      if (starred.has(message.id)) nextStar = true;
      if (unstarred.has(message.id)) nextStar = false;
      return {
        ...withTs(message),
        starred: nextStar,
        reactions: Array.isArray(message.reactions) ? message.reactions : [],
      };
    });
}

const warmQueue = { running: 0, pending: [] };
const WARM_CONCURRENCY = 3;

async function warmOne(message) {
  if (message.type !== 'voice' || message.localPath || !message.mediaUrl || !message.id) {
    return message;
  }
  const localPath = await persistMedia(message.mediaUrl, message.id, 'voice');
  return localPath ? { ...message, localPath } : message;
}

export async function warmMedia(messages, { recentOnly = 30 } = {}) {
  const list = [...messages];
  const targets = list
    .filter((message) => message.type === 'voice' && !message.localPath && message.mediaUrl && message.id)
    .slice(-recentOnly);

  const results = new Map();
  await Promise.all(
    Array.from({ length: Math.min(WARM_CONCURRENCY, targets.length) }, async () => {
      while (targets.length) {
        const message = targets.shift();
        const warmed = await warmOne(message);
        results.set(message.id || message.clientId, warmed);
      }
    })
  );

  return list.map((message) => results.get(message.id || message.clientId) || message);
}

export { withTs };
