import { useMemo } from 'react';
import { dayLabel } from '../format';

function dayKey(iso) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Build inverted chat feed with day separators and an optional unread divider.
 * Each message is standalone (no clustering).
 * When unreadAnchorId is set, the divider is inserted immediately before that message.
 */
export function useChatFeed(messages, { unreadCount = 0, unreadAnchorId = '' } = {}) {
  return useMemo(() => {
    const items = [];
    let lastDay = '';
    const showUnread = unreadCount > 0 && Boolean(unreadAnchorId);

    messages.forEach((message) => {
      const key = dayKey(message.createdAt);
      if (key !== lastDay) {
        items.push({ kind: 'day', key: `day-${key}`, label: dayLabel(message.createdAt) });
        lastDay = key;
      }
      if (showUnread && message.id && message.id === unreadAnchorId) {
        items.push({
          kind: 'unread',
          key: `unread-${unreadCount}-${unreadAnchorId}`,
          label: unreadCount === 1 ? '1 unread message' : `${unreadCount} unread messages`,
        });
      }
      items.push({
        kind: 'message',
        key: message.id || message.clientId,
        message,
        groupStart: true,
        groupEnd: true,
      });
    });
    return items.reverse();
  }, [messages, unreadCount, unreadAnchorId]);
}

export { dayKey };
