import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { HttpError } from '../errors.js';
import { logger } from '../logger.js';
import { allow } from '../throttle.js';
import { assertEditPayload, assertObjectId, assertSendPayload, cleanReaction } from '../socketValidate.js';
import { createChatMessage } from '../services/messages.js';
import { sendPush } from '../services/push.js';
import { markDelivered, markRead } from '../services/receipts.js';
import { previewText, publicMessage } from '../services/serialize.js';

const connections = new Map();
const viewing = new Map();
const viewingGrace = new Map();
const offlineGrace = new Map();
let io;

function userRoom(id) {
  return `user:${id.toString()}`;
}

function convRoom(id) {
  return `conv:${id.toString()}`;
}

function addOnline(userId, socketId) {
  const key = String(userId);
  if (!connections.has(key)) connections.set(key, new Set());
  connections.get(key).add(socketId);
}

function removeOnline(userId, socketId) {
  const key = String(userId);
  const sockets = connections.get(key);
  if (!sockets) return;
  sockets.delete(socketId);
  if (sockets.size === 0) connections.delete(key);
}

export function isUserOnline(userId) {
  return connections.has(String(userId));
}

function socketsFor(userId) {
  const ids = connections.get(String(userId));
  if (!ids || !io) return [];
  const list = [];
  for (const id of ids) {
    const socket = io.sockets.sockets.get(id);
    if (socket) list.push(socket);
  }
  return list;
}

export function isUserPresent(userId) {
  return socketsFor(userId).some((socket) => socket.data.foreground);
}

function clearGrace(map, userId) {
  const key = String(userId);
  const timer = map.get(key);
  if (timer) clearTimeout(timer);
  map.delete(key);
}

function setForeground(socket, active) {
  const userId = socket.data.userId;
  const was = isUserPresent(userId);
  socket.data.foreground = Boolean(active);
  if (!active) {
    clearGrace(viewingGrace, userId);
    viewingGrace.set(
      String(userId),
      setTimeout(() => {
        viewing.delete(String(userId));
        viewingGrace.delete(String(userId));
      }, 8000)
    );
  } else {
    clearGrace(viewingGrace, userId);
  }
  const now = isUserPresent(userId);
  if (was === now) return;
  if (!now && socket.data.partnerId) {
    io.to(userRoom(socket.data.partnerId)).emit('typing', {
      conversationId: socket.data.conversationId,
      active: false,
    });
  }
  broadcastPresence(userId, now).catch((err) => {
    if (!/client was closed/i.test(err.message || '')) logger.warn({ err: err.message }, 'Presence failed');
  });
}

function isViewing(userId, conversationId) {
  return viewing.get(String(userId)) === String(conversationId);
}

export function getIo() {
  if (!io) throw new Error('Socket.io is not ready.');
  return io;
}

function rememberPair(userId, partnerId, conversationId) {
  const server = getIo();
  for (const socket of server.sockets.sockets.values()) {
    if (socket.data.userId !== String(userId)) continue;
    socket.data.partnerId = String(partnerId);
    socket.data.conversationId = String(conversationId);
  }
}

export function emitPairJoined({ ownerId, redeemerId, conversationId, ownerPayload, redeemerPayload }) {
  const server = getIo();
  const room = convRoom(conversationId);
  server.to(userRoom(ownerId)).socketsJoin(room);
  server.to(userRoom(redeemerId)).socketsJoin(room);
  rememberPair(ownerId, redeemerId, conversationId);
  rememberPair(redeemerId, ownerId, conversationId);
  server.to(userRoom(ownerId)).emit('pair:joined', { conversation: ownerPayload });
  server.to(userRoom(redeemerId)).emit('pair:joined', { conversation: redeemerPayload });
}

export function emitProfileUpdate(user) {
  if (!io || !user.partnerId) return;
  io.to(userRoom(user.partnerId)).emit('profile:updated', {
    userId: user._id.toString(),
    displayName: user.displayName || '',
    photoUrl: user.photoUrl || '',
    mood: user.mood || '',
    moodEmoji: user.moodEmoji || '',
  });
}

async function broadcastPresence(userId, online) {
  const user = await User.findById(userId).select('partnerId lastSeenAt').lean();
  if (!user?.partnerId) return;
  let lastSeenAt = user.lastSeenAt;
  if (!online) {
    lastSeenAt = new Date();
    await User.updateOne({ _id: userId }, { $set: { lastSeenAt } });
  }
  io.to(userRoom(user.partnerId)).emit('presence', {
    userId: String(userId),
    online,
    lastSeenAt: lastSeenAt ? new Date(lastSeenAt).toISOString() : null,
  });
}

async function publishReceipts(readerId, conversationId, status, onlyIds) {
  const messageIds =
    status === 'read'
      ? await markRead(conversationId, readerId, onlyIds)
      : await markDelivered(conversationId, readerId, onlyIds);
  if (!messageIds.length && status !== 'read') return;
  const user = await User.findById(readerId).select('partnerId').lean();
  if (!user?.partnerId) return;
  if (messageIds.length) {
    io.to(userRoom(user.partnerId)).emit('message:status', {
      conversationId: String(conversationId),
      status,
      messageIds,
    });
  }
  if (status === 'read') {
    io.to(userRoom(user.partnerId)).emit('conversation:unread', {
      conversationId: String(conversationId),
      userId: String(readerId),
      unread: 0,
    });
  }
}

export async function acknowledgeDelivery(userId, { messageId, conversationId } = {}) {
  const user = await User.findById(userId).select('partnerId').lean();
  if (!user?.partnerId) return;
  let conversation = null;
  if (conversationId && mongoose.isValidObjectId(conversationId)) {
    conversation = await Conversation.findOne({ _id: conversationId, participants: userId }).select('_id').lean();
  }
  if (!conversation) {
    conversation = await Conversation.findOne({ participants: userId }).select('_id').lean();
  }
  if (!conversation) return;
  const onlyIds =
    messageId && mongoose.isValidObjectId(messageId) ? [messageId] : undefined;
  await publishReceipts(userId, conversation._id, 'delivered', onlyIds);
}

async function emitDelivered(senderId, conversationId, messageIds) {
  if (!io || !senderId || !messageIds?.length) return;
  io.to(userRoom(senderId)).emit('message:status', {
    conversationId: String(conversationId),
    status: 'delivered',
    messageIds: messageIds.map(String),
  });
}

async function notifyPartner(user, conversation, message) {
  const partnerId = conversation.participants.find((id) => String(id) !== String(user._id));
  if (!partnerId || isViewing(partnerId, conversation._id)) return;

  const partner = await User.findById(partnerId).select('pushToken partnerNickname').lean();
  if (!partner?.pushToken) return;

  const unread =
    conversation.unread?.get?.(String(partnerId)) ??
    conversation.unread?.[String(partnerId)] ??
    null;
  const badge =
    unread != null
      ? Number(unread) || 1
      : await Message.countDocuments({
          conversationId: conversation._id,
          hiddenFor: { $ne: partnerId },
          senderId: { $ne: partnerId },
          status: { $ne: 'read' },
        });

  try {
    await sendPush(partner.pushToken, {
      title: partner.partnerNickname?.trim() || user.displayName || user.userId,
      body: previewText(message),
      badge,
      data: {
        conversationId: conversation._id.toString(),
        messageId: message._id.toString(),
        type: message.type,
      },
    });
    // Push accepted by the device push service → gray double tick for the sender.
    const deliveredIds = await markDelivered(conversation._id, partnerId, [message._id]);
    await emitDelivered(user._id, conversation._id, deliveredIds);
  } catch (err) {
    logger.warn({ err: err.message }, 'Push failed');
  }
}

export function attachSocket(server) {
  io = server;

  server.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token || !process.env.JWT_SECRET) {
        next(new Error('Unauthorized'));
        return;
      }
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.sub).select('_id partnerId tokenVersion').lean();
      if (!user) {
        next(new Error('Unauthorized'));
        return;
      }
      if ((user.tokenVersion || 0) !== (payload.tv || 0)) {
        next(new Error('Unauthorized'));
        return;
      }
      const conversation = await Conversation.findOne({ participants: user._id }).select('_id').lean();
      socket.data.userId = user._id.toString();
      socket.data.partnerId = user.partnerId ? user.partnerId.toString() : '';
      socket.data.conversationId = conversation ? conversation._id.toString() : '';
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  server.on('connection', (socket) => {
    const userId = socket.data.userId;
    clearGrace(offlineGrace, userId);
    clearGrace(viewingGrace, userId);
    const cameOnline = !isUserOnline(userId);
    addOnline(userId, socket.id);
    socket.join(userRoom(userId));
    if (socket.data.conversationId) socket.join(convRoom(socket.data.conversationId));

    if (cameOnline) {
      broadcastPresence(userId, true).catch((err) => {
        if (!/client was closed/i.test(err.message || '')) logger.warn({ err: err.message }, 'Presence failed');
      });
      if (socket.data.conversationId) {
        publishReceipts(userId, socket.data.conversationId, 'delivered').catch((err) => {
          logger.warn({ err: err.message }, 'Delivery receipt failed');
        });
      }
    }

    socket.on('disconnect', () => {
      removeOnline(userId, socket.id);
      if (isUserOnline(userId)) return;
      clearGrace(offlineGrace, userId);
      offlineGrace.set(
        String(userId),
        setTimeout(() => {
          offlineGrace.delete(String(userId));
          if (isUserOnline(userId)) return;
          viewing.delete(String(userId));
          if (socket.data.partnerId) {
            io.to(userRoom(socket.data.partnerId)).emit('typing', {
              conversationId: socket.data.conversationId,
              active: false,
            });
          }
          broadcastPresence(userId, false).catch((err) => {
            if (!/client was closed/i.test(err.message || '')) logger.warn({ err: err.message }, 'Presence failed');
          });
        }, 10000)
      );
    });

    socket.on('app:foreground', ({ active } = {}) => {
      setForeground(socket, Boolean(active));
    });

    socket.on('chat:open', async ({ conversationId } = {}) => {
      if (!conversationId || conversationId !== socket.data.conversationId) return;
      clearGrace(viewingGrace, userId);
      clearGrace(offlineGrace, userId);
      setForeground(socket, true);
      viewing.set(String(userId), String(conversationId));
      try {
        await publishReceipts(userId, conversationId, 'read');
      } catch (err) {
        logger.warn({ err: err.message }, 'Read receipt failed');
      }
    });

    socket.on('chat:close', ({ conversationId } = {}) => {
      if (viewing.get(String(userId)) !== String(conversationId)) return;
      clearGrace(viewingGrace, userId);
      viewingGrace.set(
        String(userId),
        setTimeout(() => {
          if (viewing.get(String(userId)) === String(conversationId)) viewing.delete(String(userId));
          viewingGrace.delete(String(userId));
        }, 3000)
      );
    });

    socket.on('message:read', async ({ conversationId, messageId } = {}) => {
      if (!conversationId || conversationId !== socket.data.conversationId || !socket.data.foreground) return;
      viewing.set(userId, String(conversationId));
      try {
        const ids = await markRead(conversationId, userId, messageId ? [messageId] : undefined);
        if (!socket.data.partnerId) return;
        if (ids.length) {
          io.to(userRoom(socket.data.partnerId)).emit('message:status', {
            conversationId: String(conversationId),
            status: 'read',
            messageIds: ids,
          });
        }
        io.to(userRoom(socket.data.partnerId)).emit('conversation:unread', {
          conversationId: String(conversationId),
          userId: String(userId),
          unread: 0,
        });
      } catch (err) {
        logger.warn({ err: err.message }, 'Read receipt failed');
      }
    });

    socket.on('typing', ({ conversationId, active, kind } = {}) => {
      if (!allow(`typing:${userId}`, { limit: 30, windowMs: 10000 })) return;
      if (!socket.data.partnerId || conversationId !== socket.data.conversationId) return;
      io.to(userRoom(socket.data.partnerId)).emit('typing', {
        conversationId,
        active: Boolean(active),
        kind: kind === 'recording' ? 'recording' : 'typing',
      });
    });

    socket.on('message:react', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!allow(`react:${userId}`, { limit: 40, windowMs: 10000 })) {
        reply({ ok: false, error: 'Slow down.' });
        return;
      }
      try {
        const emoji = cleanReaction(payload?.emoji);
        const messageId = payload?.messageId;
        if (!emoji || !mongoose.isValidObjectId(messageId)) {
          reply({ ok: false, error: 'Pick a reaction.' });
          return;
        }
        if (payload?.conversationId !== socket.data.conversationId) {
          reply({ ok: false, error: 'Open the chat first.' });
          return;
        }
        const message = await Message.findOne({ _id: messageId, conversationId: socket.data.conversationId });
        if (!message) {
          reply({ ok: false, error: 'Message not found.' });
          return;
        }
        const mine = message.reactions.find((item) => String(item.userId) === userId);
        if (mine?.emoji === emoji) {
          await Message.updateOne(
            { _id: messageId },
            { $pull: { reactions: { userId: new mongoose.Types.ObjectId(userId) } } }
          );
        } else if (mine) {
          await Message.updateOne(
            { _id: messageId, 'reactions.userId': userId },
            { $set: { 'reactions.$.emoji': emoji } }
          );
        } else {
          await Message.updateOne(
            { _id: messageId },
            { $push: { reactions: { userId, emoji } } }
          );
        }
        const fresh = await Message.findById(messageId).select('reactions').lean();
        const reactions = (fresh?.reactions || [])
          .filter((item) => item?.emoji)
          .map((item) => ({ userId: String(item.userId), emoji: item.emoji }));
        io.to(convRoom(socket.data.conversationId)).emit('message:react', {
          conversationId: String(socket.data.conversationId),
          messageId: String(messageId),
          reactions,
        });
        reply({ ok: true, reactions });
      } catch (err) {
        reply({ ok: false, error: 'Could not react.' });
        logger.warn({ err: err.message }, 'React failed');
      }
    });

    socket.on('message:star', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const messageId = payload?.messageId;
        if (!mongoose.isValidObjectId(messageId) || payload?.conversationId !== socket.data.conversationId) {
          reply({ ok: false, error: 'Message not found.' });
          return;
        }
        const starred = Boolean(payload?.starred);
        await Message.updateOne(
          { _id: messageId, conversationId: socket.data.conversationId },
          starred ? { $addToSet: { starredBy: userId } } : { $pull: { starredBy: userId } }
        );
        reply({ ok: true, starred });
      } catch (err) {
        reply({ ok: false, error: 'Could not star that message.' });
        logger.warn({ err: err.message }, 'Star failed');
      }
    });

    socket.on('message:pin', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const messageId = payload?.messageId;
        if (!mongoose.isValidObjectId(messageId) || payload?.conversationId !== socket.data.conversationId) {
          reply({ ok: false, error: 'Message not found.' });
          return;
        }
        const pinned = Boolean(payload?.pinned);
        if (pinned) {
          await Message.updateMany(
            { conversationId: socket.data.conversationId, pinned: true },
            { $set: { pinned: false, pinnedAt: null } }
          );
          await Message.updateOne(
            { _id: messageId, conversationId: socket.data.conversationId },
            { $set: { pinned: true, pinnedAt: new Date() } }
          );
          await Conversation.updateOne(
            { _id: socket.data.conversationId },
            { $set: { pinnedMessageId: messageId } }
          );
        } else {
          await Message.updateOne(
            { _id: messageId, conversationId: socket.data.conversationId },
            { $set: { pinned: false, pinnedAt: null } }
          );
          await Conversation.updateOne(
            { _id: socket.data.conversationId, pinnedMessageId: messageId },
            { $set: { pinnedMessageId: null } }
          );
        }
        const message = await Message.findById(messageId).lean();
        const body = message ? publicMessage(message) : null;
        io.to(convRoom(socket.data.conversationId)).emit('message:pin', {
          conversationId: String(socket.data.conversationId),
          messageId: String(messageId),
          pinned,
          message: body,
        });
        reply({ ok: true, pinned, message: body });
      } catch (err) {
        reply({ ok: false, error: 'Could not pin that message.' });
        logger.warn({ err: err.message }, 'Pin failed');
      }
    });

    const EDIT_WINDOW_MS = 15 * 60 * 1000;

    socket.on('message:edit', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const checked = assertEditPayload(payload, socket.data.conversationId);
        if (!checked.ok) {
          reply({ ok: false, error: checked.error });
          return;
        }
        const message = await Message.findOne({
          _id: checked.messageId,
          conversationId: socket.data.conversationId,
        });
        if (!message || String(message.senderId) !== String(userId) || message.type !== 'text' || message.deleted) {
          reply({ ok: false, error: 'You can only edit your own text.' });
          return;
        }
        if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) {
          reply({ ok: false, error: 'This message can no longer be edited.' });
          return;
        }
        await Message.updateOne(
          { _id: message._id },
          { $set: { text: checked.text, edited: true } }
        );
        await Conversation.updateOne(
          {
            _id: socket.data.conversationId,
            'lastMessage.createdAt': message.createdAt,
          },
          { $set: { 'lastMessage.text': checked.text } }
        );
        io.to(convRoom(socket.data.conversationId)).emit('message:edited', {
          conversationId: String(socket.data.conversationId),
          messageId: String(message._id),
          text: checked.text,
        });
        reply({ ok: true, text: checked.text });
      } catch (err) {
        reply({ ok: false, error: 'Could not edit that message.' });
        logger.warn({ err: err.message }, 'Edit failed');
      }
    });

    socket.on('message:hide', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const idCheck = assertObjectId(payload?.messageId, 'Message');
        if (!idCheck.ok || payload?.conversationId !== socket.data.conversationId) {
          reply({ ok: false, error: 'Message not found.' });
          return;
        }
        const message = await Message.findOne({
          _id: idCheck.value,
          conversationId: socket.data.conversationId,
        }).lean();
        if (!message) {
          reply({ ok: false, error: 'Message not found.' });
          return;
        }
        const mine = String(message.senderId) === String(userId);
        await Message.updateOne(
          { _id: idCheck.value, conversationId: socket.data.conversationId },
          {
            ...(mine ? { $set: { removedBySender: true } } : {}),
            $addToSet: { hiddenFor: userId },
          }
        );
        if (mine) {
          io.to(convRoom(socket.data.conversationId)).emit('message:deleted', {
            conversationId: String(socket.data.conversationId),
            messageId: String(idCheck.value),
            userId: String(userId),
          });
        }
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, error: 'Could not delete that message.' });
        logger.warn({ err: err.message }, 'Hide failed');
      }
    });

    socket.on('message:send', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!allow(`send:${userId}`, { limit: 40, windowMs: 10000 })) {
        reply({ ok: false, error: 'Slow down.' });
        return;
      }
      try {
        const checked = assertSendPayload(payload, socket.data.conversationId);
        if (!checked.ok) {
          reply({ ok: false, error: checked.error });
          return;
        }
        const user = await User.findById(userId).select(
          '_id userId displayName partnerId partnerNickname pushToken'
        );
        if (!user) {
          reply({ ok: false, error: 'Log in again.' });
          return;
        }
        const conversationId = payload?.conversationId;
        const partnerId = user.partnerId;
        const partnerHere = partnerId && isUserPresent(partnerId) && isViewing(partnerId, conversationId);
        let status = 'sent';
        if (partnerHere) status = 'read';
        else if (partnerId && isUserOnline(partnerId)) status = 'delivered';

        const { message, conversation } = await createChatMessage(user, payload || {}, { status });
        const body = publicMessage(message);
        const clientId = typeof payload?.clientId === 'string' ? payload.clientId : '';
        const packet = { message: body, clientId };
        const rooms = new Set([convRoom(conversation._id), userRoom(user._id)]);
        if (partnerId) rooms.add(userRoom(partnerId));
        for (const room of rooms) {
          server.to(room).emit('message:new', packet);
        }
        if (partnerId) {
          const unread =
            conversation.unread?.get?.(String(partnerId)) ??
            (conversation.unread?.[String(partnerId)] != null
              ? Number(conversation.unread[String(partnerId)]) + 1
              : 1);
          server.to(userRoom(partnerId)).emit('conversation:unread', {
            conversationId: String(conversation._id),
            userId: String(partnerId),
            unread: Number.isFinite(unread) ? unread : 1,
            lastMessage: {
              type: body.type,
              text: previewText(message),
              senderId: body.senderId,
              createdAt: body.createdAt,
            },
          });
        }
        reply({ ok: true, message: body });
        setImmediate(() => {
          notifyPartner(user, conversation, message).catch(() => {});
        });
      } catch (err) {
        const message = err instanceof HttpError ? err.message : 'Could not send.';
        reply({ ok: false, error: message });
      }
    });
  });
}
