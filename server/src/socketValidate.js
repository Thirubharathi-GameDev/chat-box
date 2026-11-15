import mongoose from 'mongoose';

const MAX_TEXT = 4000;
const MAX_WAVEFORM = 48;
const MAX_CLIENT_ID = 80;
const MAX_EMOJI = 32;

export function cleanReaction(value) {
  const emoji = String(value || '').trim();
  if (!emoji || emoji.length > MAX_EMOJI || /[a-z]/i.test(emoji)) return '';
  if (!/[^\u0000-\u007f]/.test(emoji)) return '';
  return emoji;
}

export function assertObjectId(value, label = 'id') {
  if (!value || !mongoose.isValidObjectId(value)) {
    return { ok: false, error: `${label} is invalid.` };
  }
  return { ok: true, value: String(value) };
}

export function assertSendPayload(payload, conversationId) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Invalid message.' };
  }
  if (payload.conversationId !== conversationId) {
    return { ok: false, error: 'Open the chat first.' };
  }
  const type = payload.type;
  if (!['text', 'image', 'voice', 'gif', 'sticker'].includes(type)) {
    return { ok: false, error: 'Unsupported message.' };
  }
  if (type === 'text') {
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text || text.length > MAX_TEXT) {
      return { ok: false, error: text ? 'Message is too long.' : 'Enter a message.' };
    }
  }
  if (type === 'sticker') {
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text) return { ok: false, error: 'Pick a sticker.' };
  }
  if (payload.clientId != null && typeof payload.clientId === 'string' && payload.clientId.length > MAX_CLIENT_ID) {
    return { ok: false, error: 'Invalid client id.' };
  }
  if (Array.isArray(payload.waveform) && payload.waveform.length > MAX_WAVEFORM) {
    return { ok: false, error: 'Waveform is too large.' };
  }
  if (payload.replyTo && !mongoose.isValidObjectId(payload.replyTo)) {
    return { ok: false, error: 'That reply is not in this chat.' };
  }
  return { ok: true };
}

export function assertEditPayload(payload, conversationId) {
  if (!payload || payload.conversationId !== conversationId) {
    return { ok: false, error: 'Message not found.' };
  }
  const idCheck = assertObjectId(payload.messageId, 'Message');
  if (!idCheck.ok) return idCheck;
  const text = String(payload.text || '').trim();
  if (!text || text.length > MAX_TEXT) {
    return { ok: false, error: 'Write a message to save the edit.' };
  }
  return { ok: true, text, messageId: idCheck.value };
}
