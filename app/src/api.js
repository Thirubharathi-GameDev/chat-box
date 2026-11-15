import * as ImageManipulator from 'expo-image-manipulator';
import { getApiUrl } from './config';

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isOfflineError(error) {
  if (!error) return false;
  if (error.status === 0) return true;
  return /reach the server|network|failed to fetch|not connected|offline|timeout|internet/i.test(
    String(error.message || '')
  );
}

const UPLOAD_TIMEOUT_MS = 45000;
const SIGN_TTL_MS = 50_000;
const signCache = new Map();

function withTimeout(promise, ms, label = 'Request timed out') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ApiError(label, 0)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function api(path, { token, method = 'GET', body, form, timeoutMs = 12000 } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await withTimeout(
      fetch(`${getApiUrl()}${path}`, { method, headers, body: payload }),
      timeoutMs,
      'Can’t reach the server. Use the same Wi-Fi and check that it is running.'
    );
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('Can’t reach the server. Use the same Wi-Fi and check that it is running.', 0);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error || 'Something went wrong.', response.status);
  }
  return data;
}

export async function uploadProfilePhoto(token, uri) {
  const prepared = await compressImage(uri);
  const name = prepared.split('/').pop()?.split('?')[0] || 'profile.jpg';
  const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const form = new FormData();
  form.append('file', { uri: prepared, name, type });
  return api('/api/me/photo', { token, method: 'POST', form, timeoutMs: UPLOAD_TIMEOUT_MS });
}

export async function compressImage(uri, { maxWidth = 1280, quality = 0.68 } = {}) {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: maxWidth } }],
      { compress: quality, format: ImageManipulator.SaveFormat.JPEG }
    );
    return result.uri;
  } catch {
    return uri;
  }
}

function thumbFromCloudinary(url) {
  if (!url?.includes('/upload/')) return '';
  return url.replace('/upload/', '/upload/c_fill,w_320,h_320,f_auto,q_auto/');
}

async function uploadThroughServer(token, uri, kind) {
  const name = uri.split('/').pop()?.split('?')[0] || (kind === 'image' ? 'photo.jpg' : 'voice.m4a');
  const type = kind === 'image' ? (name.endsWith('.png') ? 'image/png' : 'image/jpeg') : 'audio/mp4';
  const form = new FormData();
  form.append('file', { uri, name, type });
  return api('/api/media', { token, method: 'POST', form, timeoutMs: UPLOAD_TIMEOUT_MS });
}

async function getSignedUpload(token, kind) {
  const cacheKey = `${token}:${kind}`;
  const cached = signCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.signed;
  const signed = await api('/api/media/sign', { token, method: 'POST', body: { kind } });
  signCache.set(cacheKey, { signed, expiresAt: Date.now() + SIGN_TTL_MS });
  return signed;
}

export function prefetchMediaSign(token, kind = 'image') {
  if (!token) return Promise.resolve(null);
  return getSignedUpload(token, kind === 'voice' ? 'voice' : 'image').catch(() => null);
}

async function uploadDirect(token, uri, kind) {
  const signed = await getSignedUpload(token, kind);
  const name = kind === 'image' ? 'photo.jpg' : 'voice.m4a';
  const type = kind === 'image' ? 'image/jpeg' : 'audio/mp4';
  const form = new FormData();
  form.append('file', { uri, name, type });
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('signature', signed.signature);
  form.append('folder', signed.folder);
  const response = await withTimeout(
    fetch(`https://api.cloudinary.com/v1_1/${signed.cloudName}/${signed.resourceType}/upload`, {
      method: 'POST',
      body: form,
    }),
    UPLOAD_TIMEOUT_MS,
    'Upload timed out'
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.secure_url) {
    signCache.delete(`${token}:${kind}`);
    throw new Error(data?.error?.message || 'Upload failed');
  }
  return {
    url: data.secure_url,
    thumbUrl: kind === 'image' ? thumbFromCloudinary(data.secure_url) : '',
    kind,
  };
}

export async function uploadMedia(token, uri, kind) {
  let source = uri;
  if (kind === 'image') {
    source = await compressImage(uri);
  }
  const uploadKind = kind === 'voice' ? 'voice' : 'image';
  try {
    return await uploadDirect(token, source, uploadKind);
  } catch {
    return uploadThroughServer(token, source, uploadKind);
  }
}

export async function uploadMediaMany(token, items, { concurrency = 3 } = {}) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const index = cursor;
      cursor += 1;
      const item = list[index];
      results[index] = await uploadMedia(token, item.uri, item.kind || 'image');
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(list.length, 1)) }, () => worker());
  await Promise.all(workers);
  return results;
}
