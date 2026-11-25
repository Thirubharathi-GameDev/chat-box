import { Router } from 'express';
import crypto from 'crypto';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { asyncHandler, HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { assertMediaUrl } from '../services/messages.js';
import { sendPush } from '../services/push.js';
import { getIo } from '../sockets/chat.js';

export const sharedRouter = Router();
sharedRouter.use(requireAuth);

async function ownConversation(user) {
  const conversation = await Conversation.findOne({ participants: user._id });
  if (!conversation) throw new HttpError(404, 'Chat not found.');
  return conversation;
}

function dayKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${date.getUTCMonth() + 1}-${date.getUTCDate()}`;
}

sharedRouter.get(
  '/notes',
  asyncHandler(async (req, res) => {
    const conversation = await ownConversation(req.user);
    res.json({ notes: conversation.notes || [] });
  })
);

sharedRouter.put(
  '/notes',
  asyncHandler(async (req, res) => {
    const conversation = await ownConversation(req.user);
    const notes = Array.isArray(req.body?.notes) ? req.body.notes : null;
    if (!notes) throw new HttpError(400, 'Notes are required.');
    conversation.notes = notes.slice(0, 100).map((note) => ({
      id: String(note.id || crypto.randomUUID()),
      text: String(note.text || '').trim().slice(0, 500),
      done: Boolean(note.done),
      updatedAt: new Date(),
      updatedBy: req.user._id,
    }));
    await conversation.save();
    const io = getIo();
    io.to(`conv:${conversation._id}`).emit('shared:notes', {
      conversationId: String(conversation._id),
      notes: conversation.notes,
    });
    res.json({ notes: conversation.notes });
  })
);

sharedRouter.post(
  '/nudge',
  asyncHandler(async (req, res) => {
    if (!req.user.partnerId) throw new HttpError(400, 'Connect with someone first.');
    const partner = await User.findById(req.user.partnerId).select('pushToken partnerNickname');
    if (!partner?.pushToken) {
      res.json({ ok: true, delivered: false });
      return;
    }
    await sendPush(partner.pushToken, {
      title: partner.partnerNickname?.trim() || req.user.displayName || req.user.userId,
      body: 'Thinking of you 💛',
      badge: 1,
      data: { type: 'nudge' },
    });
    const io = getIo();
    io.to(`user:${req.user.partnerId}`).emit('shared:nudge', {
      fromUserId: String(req.user._id),
      at: new Date().toISOString(),
    });
    res.json({ ok: true, delivered: true });
  })
);

sharedRouter.post(
  '/photo-of-day',
  asyncHandler(async (req, res) => {
    const conversation = await ownConversation(req.user);
    const mediaUrl = assertMediaUrl(String(req.body?.mediaUrl || ''));
    const day = dayKey();
    conversation.photoOfDay = (conversation.photoOfDay || []).filter((item) => item.day === day);
    const existing = conversation.photoOfDay.find((item) => String(item.userId) === String(req.user._id));
    if (existing) {
      existing.mediaUrl = mediaUrl;
      existing.createdAt = new Date();
    } else {
      conversation.photoOfDay.push({
        userId: req.user._id,
        mediaUrl,
        day,
        createdAt: new Date(),
      });
    }
    await conversation.save();
    const reveal = conversation.photoOfDay.filter((item) => item.day === day).length >= 2;
    const payload = {
      conversationId: String(conversation._id),
      day,
      reveal,
      photos: reveal
        ? conversation.photoOfDay
            .filter((item) => item.day === day)
            .map((item) => ({
              userId: String(item.userId),
              mediaUrl: item.mediaUrl,
            }))
        : conversation.photoOfDay
            .filter((item) => item.day === day && String(item.userId) === String(req.user._id))
            .map((item) => ({
              userId: String(item.userId),
              mediaUrl: item.mediaUrl,
            })),
    };
    const io = getIo();
    io.to(`conv:${conversation._id}`).emit('shared:photo-of-day', payload);
    res.json(payload);
  })
);

sharedRouter.get(
  '/photo-of-day',
  asyncHandler(async (req, res) => {
    const conversation = await ownConversation(req.user);
    const day = dayKey();
    const todays = (conversation.photoOfDay || []).filter((item) => item.day === day);
    const reveal = todays.length >= 2;
    res.json({
      day,
      reveal,
      photos: reveal
        ? todays.map((item) => ({ userId: String(item.userId), mediaUrl: item.mediaUrl }))
        : todays
            .filter((item) => String(item.userId) === String(req.user._id))
            .map((item) => ({ userId: String(item.userId), mediaUrl: item.mediaUrl })),
    });
  })
);

sharedRouter.get(
  '/gifs',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || 'love').trim().slice(0, 40) || 'love';
    const key = process.env.TENOR_API_KEY || process.env.GIPHY_API_KEY || '';
    if (!key) {
      res.json({ results: [] });
      return;
    }
    if (process.env.TENOR_API_KEY) {
      const url = `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q)}&key=${key}&limit=24&media_filter=gif,tinygif`;
      const response = await fetch(url);
      const data = await response.json().catch(() => ({}));
      const results = (data.results || []).map((item) => ({
        id: item.id,
        url: item.media_formats?.gif?.url || item.media_formats?.tinygif?.url || '',
        preview: item.media_formats?.tinygif?.url || item.media_formats?.gif?.url || '',
      })).filter((item) => item.url);
      res.json({ results });
      return;
    }
    const url = `https://api.giphy.com/v1/gifs/search?api_key=${key}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`;
    const response = await fetch(url);
    const data = await response.json().catch(() => ({}));
    const results = (data.data || []).map((item) => ({
      id: item.id,
      url: item.images?.original?.url || '',
      preview: item.images?.fixed_height_small?.url || item.images?.preview_gif?.url || '',
    })).filter((item) => item.url);
    res.json({ results });
  })
);
