import { logger } from '../logger.js';

const BLOCKED_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal']);
const TIMEOUT_MS = 4000;
const MAX_BYTES = 512 * 1024;

function isPrivateIp(hostname) {
  if (BLOCKED_HOSTS.has(hostname)) return true;
  if (/^10\./.test(hostname)) return true;
  if (/^192\.168\./.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return true;
  if (/^169\.254\./.test(hostname)) return true;
  if (/^fc|fd/i.test(hostname)) return true;
  return false;
}

export function extractFirstUrl(text) {
  if (!text) return '';
  const match = String(text).match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return '';
  return match[0].replace(/[.,);!?]+$/, '');
}

function meta(content, property) {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${property}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const hit = content.match(pattern);
    if (hit?.[1]) return hit[1].trim();
  }
  return '';
}

export async function fetchLinkPreview(rawUrl) {
  if (!rawUrl) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (isPrivateIp(parsed.hostname)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'ChatboxPreview/1.0', Accept: 'text/html' },
    });
    if (!response.ok) return null;
    const type = response.headers.get('content-type') || '';
    if (!type.includes('text/html')) {
      return { url: parsed.toString(), title: parsed.hostname, description: '', image: '' };
    }
    const reader = response.body?.getReader?.();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder();
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (size > MAX_BYTES) break;
      }
    } else {
      html = (await response.text()).slice(0, MAX_BYTES);
    }
    const title =
      meta(html, 'og:title') ||
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ||
      parsed.hostname;
    return {
      url: parsed.toString(),
      title: title.slice(0, 200),
      description: (meta(html, 'og:description') || meta(html, 'description') || '').slice(0, 300),
      image: (meta(html, 'og:image') || '').slice(0, 500),
    };
  } catch (err) {
    logger.debug({ err: err.message, url: rawUrl }, 'Link preview failed');
    return null;
  } finally {
    clearTimeout(timer);
  }
}
