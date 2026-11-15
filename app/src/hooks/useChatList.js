import { useMemo } from 'react';
import { dayLabel } from '../format';

function dayKey(iso) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Build inverted chat feed with day separators and an optional unread divider.
 * Each message is standalone (no clustering).
 */
export function useChatFeed(messages, { unreadCount = 0 } = {}) {
  return useMemo(() => {
    const items = [];
    let lastDay = '';
    const unreadCutoff =
      unreadCount > 0 && messages.length
        ? Math.max(0, messages.length - unreadCount)
        : -1;

    messages.forEach((message, index) => {
      const key = dayKey(message.createdAt);
      if (key !== lastDay) {
        items.push({ kind: 'day', key: `day-${key}`, label: dayLabel(message.createdAt) });
        lastDay = key;
      }
      if (index === unreadCutoff && unreadCount > 0) {
        items.push({
          kind: 'unread',
          key: `unread-${unreadCount}`,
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
  }, [messages, unreadCount]);
}

export { dayKey };
