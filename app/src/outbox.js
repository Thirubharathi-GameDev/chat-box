import AsyncStorage from '@react-native-async-storage/async-storage';

const BACKOFF_MS = [1000, 2000, 5000, 10000, 20000, 40000];
export const OUTBOX_MAX_ATTEMPTS = BACKOFF_MS.length;

const memory = new Map();
const locks = new Map();

function key(userId) {
  return `chatbox.outbox.${userId}`;
}

function normalize(item) {
  if (!item?.clientId) return null;
  return {
    clientId: item.clientId,
    conversationId: item.conversationId || '',
    type: item.type,
    text: item.text || '',
    uri: item.uri || '',
    mediaUrl: item.mediaUrl || '',
    thumbUrl: item.thumbUrl || '',
    durationMs: item.durationMs || 0,
    waveform: Array.isArray(item.waveform) ? item.waveform : [],
    reply: item.reply || null,
    encrypted: Boolean(item.encrypted),
    ciphertext: item.ciphertext || '',
    attempts: Number(item.attempts) || 0,
    nextAt: Number(item.nextAt) || 0,
    stage: item.stage === 'send' ? 'send' : item.stage === 'failed' ? 'failed' : 'upload',
    createdAt: item.createdAt || new Date().toISOString(),
    ts: Number(item.ts) || Date.now(),
  };
}

async function withLock(userId, fn) {
  const previous = locks.get(userId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  locks.set(
    userId,
    previous.catch(() => {}).then(() => gate)
  );
  await previous.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
  }
}

async function readList(userId) {
  if (memory.has(userId)) return memory.get(userId);
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed.map(normalize).filter(Boolean).sort((a, b) => a.ts - b.ts) : [];
    memory.set(userId, list);
    return list;
  } catch {
    memory.set(userId, []);
    return [];
  }
}

async function writeList(userId, items) {
  const list = items.map(normalize).filter(Boolean).sort((a, b) => a.ts - b.ts);
  memory.set(userId, list);
  await AsyncStorage.setItem(key(userId), JSON.stringify(list));
  return list;
}

export async function loadOutbox(userId) {
  if (!userId) return [];
  return withLock(userId, () => readList(userId).then((list) => [...list]));
}

export async function enqueueOutbox(userId, item) {
  const next = normalize(item);
  if (!userId || !next) return null;
  return withLock(userId, async () => {
    const list = await readList(userId);
    const without = list.filter((row) => row.clientId !== next.clientId);
    without.push(next);
    await writeList(userId, without);
    return next;
  });
}

export async function updateOutboxItem(userId, clientId, patch) {
  if (!userId || !clientId) return null;
  return withLock(userId, async () => {
    const list = await readList(userId);
    let updated = null;
    const next = list.map((item) => {
      if (item.clientId !== clientId) return item;
      updated = normalize({ ...item, ...patch, clientId });
      return updated;
    });
    if (!updated) return null;
    await writeList(userId, next);
    return updated;
  });
}

export async function removeOutboxItem(userId, clientId) {
  if (!userId || !clientId) return;
  return withLock(userId, async () => {
    const list = await readList(userId);
    const next = list.filter((item) => item.clientId !== clientId);
    if (next.length === list.length) return;
    await writeList(userId, next);
  });
}

export function outboxBackoffMs(attempts) {
  return BACKOFF_MS[Math.min(Math.max(attempts, 0), BACKOFF_MS.length - 1)];
}

export function outboxReady(items, now = Date.now()) {
  return (items || [])
    .filter((item) => item.stage !== 'failed' && (item.nextAt || 0) <= now)
    .sort((a, b) => a.ts - b.ts);
}
