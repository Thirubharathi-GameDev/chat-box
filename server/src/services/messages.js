import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { HttpError } from '../errors.js';
import { extractFirstUrl, fetchLinkPreview } from './linkPreview.js';

const MAX_TEXT = 4000;
const MAX_VOICE_MS = 5 * 60 * 1000;

function voiceQuote(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function assertMediaUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, 'That file could not be used.');
  }
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const giphy = parsed.hostname.endsWith('giphy.com') || parsed.hostname.endsWith('gph.is');
  const tenor = parsed.hostname.endsWith('tenor.com') || parsed.hostname.endsWith('tenor.co');
  const cloudinary =
    parsed.protocol === 'https:' &&
    parsed.hostname === 'res.cloudinary.com' &&
    (!cloud || parsed.pathname.includes(`/${cloud}/`));
  if (!(cloudinary || giphy || tenor) || parsed.protocol !== 'https:') {
    throw new HttpError(400, 'That file could not be used.');
  }
  return url;
}

function thumbFrom(url) {
  if (!url || !url.includes('res.cloudinary.com')) return '';
  return url.replace('/upload/', '/upload/c_fill,w_320,h_320,f_auto,q_auto/');
}

export async function createChatMessage(user, payload, { status = 'sent' } = {}) {
  const conversationId = payload?.conversationId;
  if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
    throw new HttpError(404, 'Chat not found.');
  }

  const conversation = await Conversation.findById(conversationId).lean();
  if (!conversation || !conversation.participants.some((id) => String(id) === String(user._id))) {
    throw new HttpError(404, 'Chat not found.');
  }

  const type = payload.type;
  let text = '';
  let mediaUrl = '';
  let thumbUrl = '';
  let durationMs = 0;
  let waveform = [];
  let transcript = '';

  if (type === 'text') {
    if (typeof payload.text !== 'string' || !payload.text.trim()) {
      throw new HttpError(400, 'Enter a message.');
    }
    text = payload.text.trim();
    if (text.length > MAX_TEXT) {
      throw new HttpError(400, 'Message is too long.');
    }
  } else if (type === 'sticker') {
    text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 16) : '';
    if (!text) throw new HttpError(400, 'Pick a sticker.');
    if (typeof payload.mediaUrl === 'string' && payload.mediaUrl) {
      mediaUrl = assertMediaUrl(payload.mediaUrl);
    }
  } else if (type === 'image' || type === 'voice' || type === 'gif') {
    if (typeof payload.mediaUrl !== 'string' || !payload.mediaUrl) {
      throw new HttpError(400, 'Missing file.');
    }
    mediaUrl = assertMediaUrl(payload.mediaUrl);
    thumbUrl = typeof payload.thumbUrl === 'string' && payload.thumbUrl ? assertMediaUrl(payload.thumbUrl) : thumbFrom(mediaUrl);
    if (type === 'image' || type === 'gif') {
      text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 200) : '';
    }
    if (type === 'voice') {
      durationMs = Number(payload.durationMs) || 0;
      if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > MAX_VOICE_MS) {
        throw new HttpError(400, 'Voice message must be under 5 minutes.');
      }
      if (Array.isArray(payload.waveform)) {
        waveform = payload.waveform.slice(0, 48).map((value) => {
          const level = Number(value);
          if (!Number.isFinite(level)) return 0;
          return Math.max(0, Math.min(100, Math.round(level)));
        });
      }
      if (typeof payload.transcript === 'string') {
        transcript = payload.transcript.trim().slice(0, 4000);
      }
    }
  } else {
    throw new HttpError(400, 'Unsupported message.');
  }

  let replyTo;
  if (payload.replyTo) {
    if (!mongoose.isValidObjectId(payload.replyTo)) {
      throw new HttpError(400, 'That reply is not in this chat.');
    }
    const original = await Message.findById(payload.replyTo).lean();
    if (!original || String(original.conversationId) !== String(conversation._id)) {
      throw new HttpError(400, 'That reply is not in this chat.');
    }
    replyTo = {
      messageId: original._id.toString(),
      senderId: original.senderId.toString(),
      type: original.type,
      text:
        original.type === 'text'
          ? original.text
          : original.type === 'image' || original.type === 'gif' || original.type === 'sticker'
            ? original.type === 'gif'
              ? 'GIF'
              : original.type === 'sticker'
                ? 'Sticker'
                : 'Photo'
            : voiceQuote(original.durationMs),
      mediaUrl: ['image', 'gif', 'sticker'].includes(original.type) ? original.mediaUrl : '',
    };
  }

  const clientId = typeof payload.clientId === 'string' ? payload.clientId.trim().slice(0, 80) : '';
  if (clientId) {
    const existing = await Message.findOne({
      conversationId: conversation._id,
      senderId: user._id,
      clientId,
    });
    if (existing) return { message: existing, conversation };
  }

  let linkPreview = null;
  if (type === 'text' && !payload.encrypted) {
    const url = extractFirstUrl(text);
    if (url) {
      linkPreview = await fetchLinkPreview(url);
    }
  }

  try {
    const message = await Message.create({
      conversationId: conversation._id,
      senderId: user._id,
      ...(clientId ? { clientId } : {}),
      type,
      text,
      mediaUrl,
      thumbUrl,
      durationMs,
      waveform,
      transcript,
      status,
      ...(replyTo ? { replyTo } : {}),
      ...(linkPreview ? { linkPreview } : {}),
      encrypted: Boolean(payload.encrypted),
      ciphertext: typeof payload.ciphertext === 'string' ? payload.ciphertext.slice(0, 20000) : '',
    });

    const partnerId = conversation.participants.find((id) => String(id) !== String(user._id));
    const unreadKey = partnerId ? String(partnerId) : '';
    const lastMessage = {
      text,
      type,
      senderId: user._id,
      createdAt: message.createdAt,
    };

    await Conversation.updateOne(
      { _id: conversation._id },
      {
        $set: { lastMessage },
        ...(unreadKey
          ? { $inc: { [`unread.${unreadKey}`]: 1 } }
          : {}),
      }
    );

    return { message, conversation: { ...conversation, lastMessage } };
  } catch (err) {
    if (clientId && err?.code === 11000) {
      const existing = await Message.findOne({
        conversationId: conversation._id,
        senderId: user._id,
        clientId,
      });
      if (existing) return { message: existing, conversation };
    }
    throw err;
  }
}
