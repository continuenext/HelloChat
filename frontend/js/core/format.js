import { GRADS } from './constants.js';

export function firstChar(name) {
  const text = String(name || '').trim();
  return text ? text.slice(0, 1) : '?';
}

export function colorFor(key) {
  const text = String(key || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return GRADS[hash % GRADS.length];
}

export function parseServerTime(value) {
  if (!value) return null;
  const raw = String(value).trim();
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  // 兼容后端 LocalDateTime（无时区，按本地时间）和带 Z/偏移量的 ISO 时间
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const date = new Date(hasZone ? normalized : normalized.slice(0, 19));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTime(value) {
  const date = parseServerTime(value);
  if (!date) return value || '';
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (date.toDateString() === now.toDateString()) return hh + ':' + mm;
  return (date.getMonth() + 1) + '-' + date.getDate() + ' ' + hh + ':' + mm;
}

export function formatListTime(value) {
  const date = parseServerTime(value);
  if (!date) return value || '';
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (date.toDateString() === now.toDateString()) return hh + ':' + mm;
  return (date.getMonth() + 1) + '-' + date.getDate();
}

export function formatBytes(value) {
  const bytes = Number(value);
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
