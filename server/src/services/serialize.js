export function publicUser(user) {
  return {
    id: user._id.toString(),
    userId: user.userId,
    displayName: user.displayName || '',
    photoUrl: user.photoUrl || '',
    partnerNickname: user.partnerNickname || '',
    partnerId: user.partnerId ? user.partnerId.toString() : null,
    mood: user.mood || '',
    moodEmoji: user.moodEmoji || '',
    e2eeEnabled: Boolean(user.e2eeEnabled),
    publicKey: user.publicKey || '',
  };
}

export function pairKey(a, b) {
  return [a.toString(), b.toString()].sort().join(':');
}

export function previewText(message) {
  if (message.type === 'image') return 'Photo';
  if (message.type === 'voice') return 'Voice message';
  if (message.type === 'gif') return 'GIF';
  if (message.type === 'sticker') return 'Sticker';
  if (message.type === 'system') return message.text || '';
  return message.text || '';
}

export function publicMessage(message, viewerId = '') {
  const viewer = viewerId ? String(viewerId) : '';
  const reactions = Array.isArray(message.reactions)
    ? message.reactions
        .filter((item) => item?.emoji)
        .map((item) => ({ userId: String(item.userId), emoji: item.emoji }))
    : [];
  const starred = Boolean(
    viewer && Array.isArray(message.starredBy) && message.starredBy.some((id) => String(id) === viewer)
  );
  const deleted = Boolean(message.deleted);
  const preview = message.linkPreview?.url
    ? {
        url: message.linkPreview.url,
        title: message.linkPreview.title || '',
        description: message.linkPreview.description || '',
        image: message.linkPreview.image || '',
      }
    : null;
  return {
    id: message._id.toString(),
    conversationId: message.conversationId.toString(),
    senderId: message.senderId.toString(),
    clientId: message.clientId || '',
    type: message.type,
    text: deleted ? '' : message.text || '',
    mediaUrl: deleted ? '' : message.mediaUrl || '',
    thumbUrl: deleted ? '' : message.thumbUrl || '',
    durationMs: deleted ? 0 : message.durationMs || 0,
    waveform: deleted ? [] : Array.isArray(message.waveform) ? message.waveform : [],
    transcript: deleted ? '' : message.transcript || '',
    status: message.status || 'sent',
    replyTo: message.replyTo?.messageId
      ? {
          messageId: message.replyTo.messageId,
          senderId: message.replyTo.senderId || '',
          type: message.replyTo.type || 'text',
          text: message.replyTo.text || '',
          mediaUrl: message.replyTo.mediaUrl || '',
        }
      : null,
    linkPreview: deleted ? null : preview,
    reactions: deleted ? [] : reactions,
    starred,
    pinned: Boolean(message.pinned),
    edited: Boolean(message.edited) && !deleted,
    deleted,
    removedForSender: Boolean(message.removedBySender),
    encrypted: Boolean(message.encrypted),
    ciphertext: deleted ? '' : message.ciphertext || '',
    createdAt: message.createdAt.toISOString(),
    ts: new Date(message.createdAt).getTime(),
  };
}

export function publicConversation(
  conversation,
  partner,
  { online = false, nickname = '', stats, unreadMessage = null, lastMessage = undefined, pinnedMessage = null } = {}
) {
  if (!conversation) return null;
  const last = lastMessage === undefined ? conversation.lastMessage : lastMessage;
  const unreadMap = conversation.unread;
  let unreadFromMap = 0;
  if (unreadMap && typeof unreadMap.get === 'function' && stats?.viewerId) {
    unreadFromMap = Number(unreadMap.get(String(stats.viewerId)) || 0);
  } else if (unreadMap && stats?.viewerId) {
    unreadFromMap = Number(unreadMap[String(stats.viewerId)] || 0);
  }
  return {
    id: conversation._id.toString(),
    partner: partner
      ? {
          id: partner._id.toString(),
          userId: partner.userId,
          displayName: partner.displayName || partner.userId,
          photoUrl: partner.photoUrl || '',
          nickname: nickname || '',
          online: Boolean(online),
          lastSeenAt: partner.lastSeenAt ? new Date(partner.lastSeenAt).toISOString() : null,
          mood: partner.mood || '',
          moodEmoji: partner.moodEmoji || '',
          publicKey: partner.publicKey || '',
          e2eeEnabled: Boolean(partner.e2eeEnabled),
        }
      : {
          id: '',
          userId: 'unknown',
          displayName: 'Unknown',
          photoUrl: '',
          nickname: '',
          online: false,
          lastSeenAt: null,
          mood: '',
          moodEmoji: '',
          publicKey: '',
          e2eeEnabled: false,
        },
    lastMessage: last
      ? {
          type: last.type,
          text: last.deleted ? 'This message was deleted' : previewText(last),
          senderId: last.senderId.toString(),
          createdAt: new Date(last.createdAt).toISOString(),
          deleted: Boolean(last.deleted),
        }
      : null,
    stats: {
      total: stats?.total || 0,
      sent: stats?.sent || 0,
      received: stats?.received || 0,
      unread: stats?.unread ?? unreadFromMap,
    },
    unreadMessage: unreadMessage
      ? {
          type: unreadMessage.type,
          text: unreadMessage.text || '',
          createdAt: unreadMessage.createdAt,
        }
      : null,
    anniversaryAt: conversation.anniversaryAt ? new Date(conversation.anniversaryAt).toISOString() : null,
    countdownAt: conversation.countdownAt ? new Date(conversation.countdownAt).toISOString() : null,
    countdownLabel: conversation.countdownLabel || '',
    pinnedMessageId: conversation.pinnedMessageId ? String(conversation.pinnedMessageId) : null,
    pinnedMessage: pinnedMessage || null,
  };
}
