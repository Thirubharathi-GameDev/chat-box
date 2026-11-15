import { Router } from 'express';
import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { asyncHandler, HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { publicConversation, publicMessage } from '../services/serialize.js';
import { isUserPresent } from '../sockets/chat.js';

export const conversationRouter = Router();

conversationRouter.use(requireAuth);

async function conversationCounts(conversationId, viewerId, conversation) {
  const base = { conversationId, hiddenFor: { $ne: viewerId } };
  const incoming = { ...base, senderId: { $ne: viewerId } };
  const unreadFromMap =
    conversation?.unread?.get?.(String(viewerId)) ??
    conversation?.unread?.[String(viewerId)] ??
    null;

  const [total, sent, received, unreadCounted, latestUnread] = await Promise.all([
    Message.countDocuments(base),
    Message.countDocuments({ ...base, senderId: viewerId }),
    Message.countDocuments(incoming),
    unreadFromMap == null
      ? Message.countDocuments({ ...incoming, status: { $ne: 'read' } })
      : Promise.resolve(Number(unreadFromMap) || 0),
    Message.findOne({ ...incoming, status: { $ne: 'read' } }).sort({ createdAt: -1 }).lean(),
  ]);

  return {
    stats: { total, sent, received, unread: unreadCounted, viewerId },
    unreadMessage: latestUnread
      ? {
          type: latestUnread.type,
          text: latestUnread.deleted
            ? 'This message was deleted'
            : latestUnread.type === 'text'
              ? latestUnread.text || ''
              : latestUnread.type === 'image'
                ? 'Photo'
                : latestUnread.type === 'gif'
                  ? 'GIF'
                  : latestUnread.type === 'sticker'
                    ? 'Sticker'
                    : 'Voice message',
          createdAt: latestUnread.createdAt.toISOString(),
        }
      : null,
  };
}

async function findOwnConversation(user, id) {
  if (id !== undefined) {
    if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Chat not found.');
    return Conversation.findOne({ _id: id, participants: user._id });
  }
  return Conversation.findOne({ participants: user._id });
}

conversationRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user);
    if (!conversation) {
      res.json({ conversation: null });
      return;
    }
    const partnerId = conversation.participants.find((id) => !id.equals(req.user._id));
    const partner = partnerId ? await User.findById(partnerId).lean() : null;
    const counts = await conversationCounts(conversation._id, req.user._id, conversation);
    const visibleLast = await Message.findOne({
      conversationId: conversation._id,
      hiddenFor: { $ne: req.user._id },
    })
      .sort({ createdAt: -1 })
      .lean();
    let pinnedMessage = null;
    if (conversation.pinnedMessageId) {
      const pinned = await Message.findById(conversation.pinnedMessageId).lean();
      if (pinned && !pinned.hiddenFor?.some((id) => String(id) === String(req.user._id))) {
        pinnedMessage = publicMessage(pinned, req.user._id);
      }
    }
    res.json({
      conversation: publicConversation(conversation, partner, {
        online: Boolean(partner && isUserPresent(partner._id)),
        nickname: req.user.partnerNickname || '',
        stats: counts.stats,
        unreadMessage: counts.unreadMessage,
        lastMessage: visibleLast,
        pinnedMessage,
      }),
    });
  })
);

conversationRouter.get(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');

    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 50;
    const base = { conversationId: conversation._id, hiddenFor: { $ne: req.user._id } };

    if (req.query.around) {
      const aroundId = String(req.query.around);
      if (!mongoose.isValidObjectId(aroundId)) throw new HttpError(400, 'Invalid message.');
      const target = await Message.findOne({ ...base, _id: aroundId }).lean();
      if (!target) throw new HttpError(404, 'Message not found.');
      const half = Math.max(10, Math.floor(limit / 2));
      const [older, newer] = await Promise.all([
        Message.find({ ...base, createdAt: { $lt: target.createdAt } })
          .sort({ createdAt: -1 })
          .limit(half)
          .lean(),
        Message.find({ ...base, createdAt: { $gt: target.createdAt } })
          .sort({ createdAt: 1 })
          .limit(half)
          .lean(),
      ]);
      const oldest = older[older.length - 1];
      const hasMore = oldest
        ? Boolean(await Message.exists({ ...base, createdAt: { $lt: oldest.createdAt } }))
        : Boolean(await Message.exists({ ...base, createdAt: { $lt: target.createdAt } }));
      const messages = [...older.reverse(), target, ...newer].map((doc) => publicMessage(doc, req.user._id));
      res.json({ messages, hasMore, aroundId: String(target._id) });
      return;
    }

    const query = { ...base };
    if (req.query.before) {
      const before = new Date(String(req.query.before));
      if (Number.isNaN(before.getTime())) throw new HttpError(400, 'Invalid cursor.');
      query.createdAt = { $lt: before };
    }

    const docs = await Message.find(query).sort({ createdAt: -1 }).limit(limit + 1).lean();
    const hasMore = docs.length > limit;
    const messages = docs.slice(0, limit).reverse().map((doc) => publicMessage(doc, req.user._id));
    res.json({ messages, hasMore });
  })
);

conversationRouter.get(
  '/:id/starred',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');
    const docs = await Message.find({
      conversationId: conversation._id,
      starredBy: req.user._id,
      hiddenFor: { $ne: req.user._id },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ messages: docs.map((doc) => publicMessage(doc, req.user._id)) });
  })
);

conversationRouter.get(
  '/:id/search',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 2) throw new HttpError(400, 'Enter at least 2 characters.');
    if (q.length > 80) throw new HttpError(400, 'Search is too long.');

    const docs = await Message.find(
      {
        conversationId: conversation._id,
        hiddenFor: { $ne: req.user._id },
        deleted: { $ne: true },
        type: 'text',
        $text: { $search: q },
      },
      { score: { $meta: 'textScore' } }
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(40)
      .lean();

    res.json({ messages: docs.map((doc) => publicMessage(doc, req.user._id)) });
  })
);

conversationRouter.get(
  '/:id/media',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');
    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 60) : 40;
    const query = {
      conversationId: conversation._id,
      hiddenFor: { $ne: req.user._id },
      deleted: { $ne: true },
      type: { $in: ['image', 'gif'] },
      mediaUrl: { $ne: '' },
    };
    if (req.query.before) {
      const before = new Date(String(req.query.before));
      if (Number.isNaN(before.getTime())) throw new HttpError(400, 'Invalid cursor.');
      query.createdAt = { $lt: before };
    }
    const docs = await Message.find(query).sort({ createdAt: -1 }).limit(limit + 1).lean();
    const hasMore = docs.length > limit;
    res.json({
      messages: docs.slice(0, limit).map((doc) => publicMessage(doc, req.user._id)),
      hasMore,
    });
  })
);

conversationRouter.get(
  '/:id/export',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');
    const docs = await Message.find({
      conversationId: conversation._id,
      hiddenFor: { $ne: req.user._id },
    })
      .sort({ createdAt: 1 })
      .limit(20000)
      .lean();
    res.json({
      exportedAt: new Date().toISOString(),
      conversationId: conversation._id.toString(),
      messages: docs.map((doc) => publicMessage(doc, req.user._id)),
    });
  })
);

conversationRouter.patch(
  '/:id/settings',
  asyncHandler(async (req, res) => {
    const conversation = await findOwnConversation(req.user, req.params.id);
    if (!conversation) throw new HttpError(404, 'Chat not found.');

    if (req.body?.anniversaryAt !== undefined) {
      if (req.body.anniversaryAt === null || req.body.anniversaryAt === '') {
        conversation.anniversaryAt = null;
      } else {
        const anniversary = new Date(req.body.anniversaryAt);
        if (Number.isNaN(anniversary.getTime())) throw new HttpError(400, 'Pick a valid anniversary date.');
        conversation.anniversaryAt = anniversary;
      }
    }
    if (req.body?.countdownAt !== undefined) {
      if (req.body.countdownAt === null || req.body.countdownAt === '') {
        conversation.countdownAt = null;
      } else {
        const countdown = new Date(req.body.countdownAt);
        if (Number.isNaN(countdown.getTime())) throw new HttpError(400, 'Pick a valid countdown date.');
        conversation.countdownAt = countdown;
      }
    }
    if (req.body?.countdownLabel !== undefined) {
      conversation.countdownLabel = String(req.body.countdownLabel || '').trim().slice(0, 60);
    }
    await conversation.save();
    res.json({
      conversation: {
        id: conversation._id.toString(),
        anniversaryAt: conversation.anniversaryAt?.toISOString?.() || null,
        countdownAt: conversation.countdownAt?.toISOString?.() || null,
        countdownLabel: conversation.countdownLabel || '',
      },
    });
  })
);
