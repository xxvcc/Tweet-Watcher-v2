'use strict';
const crypto = require('node:crypto');
const { normalizeAutomation } = require('./automation-settings');

function resolveTargets(source, cfg) {
  const automation = normalizeAutomation(cfg.automation);
  const group = automation.groups.find((entry) => entry.id === source.group_id);
  if (source.group_id && !group) throw new TypeError('来源引用的分组不存在');
  const selected = source.target_ids?.length ? source.target_ids : group?.target_ids || [];
  if (!selected.length) return cfg.tg_chat_id
    ? [{ id: 'default', label: '默认 Telegram', chat_id: String(cfg.tg_chat_id) }] : [];
  const seen = new Set();
  return selected.map((id) => {
    const target = automation.targets.find((entry) => entry.id === id);
    if (!target) throw new TypeError('来源引用的 Telegram 目标不存在');
    return { ...target };
  }).filter((target) => {
    const key = JSON.stringify([target.chat_id, target.thread_id ?? null]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function destination(target, secrets) {
  // Keep the historical fingerprint for a chat without a topic, including
  // aliases of the global target. Topic IDs create independent delivery ledgers.
  const value = [secrets.tg_bot_token, String(target.chat_id)];
  if (target.thread_id !== undefined) value.push(target.thread_id);
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
const formatters = new Map();
function minuteOfDay(timezone, now) {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (formatters.size >= 64) formatters.delete(formatters.keys().next().value);
    formatters.set(timezone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
}
const parseMinute = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
function isQuiet(quietHours, now = Date.now()) {
  if (!quietHours?.enabled) return false;
  const minute = minuteOfDay(quietHours.timezone, now);
  const start = parseMinute(quietHours.start), end = parseMinute(quietHours.end);
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}
function quietEnd(quietHours, now) {
  if (!isQuiet(quietHours, now)) return now;
  // Walk real UTC minutes, then compare wall time. This also covers skipped and
  // repeated hours at DST transitions without inventing a local UTC offset.
  const nextMinute = (Math.floor(now / 60000) + 1) * 60000;
  for (let step = 0; step < 48 * 60; step++) {
    const next = nextMinute + step * 60000;
    if (!isQuiet(quietHours, next)) return next;
  }
  throw new RangeError('安静时段在 48 小时内没有结束');
}
function deliverySchedule(source, cfg, capturedAt, now = Date.now()) {
  if (!Number.isSafeInteger(capturedAt) || capturedAt < 0 || !Number.isSafeInteger(now) || now < 0) {
    throw new TypeError('消息捕获时间无效');
  }
  const automation = normalizeAutomation(cfg.automation);
  if (source.delivery_mode === 'urgent') return { due: true, reason: null, nextAt: now, digest: false, bucket: null };
  const digest = source.delivery_mode === 'digest' || automation.digest.enabled;
  const interval = automation.digest.interval_minutes * 60000;
  const boundary = digest ? (Math.floor(capturedAt / interval) + 1) * interval : capturedAt;
  const nextAt = quietEnd(automation.quiet_hours, Math.max(boundary, now));
  const due = now >= nextAt;
  return { due, reason: due ? null : isQuiet(automation.quiet_hours, now) ? 'quiet-hours' : 'digest-scheduled',
    nextAt, digest, bucket: digest ? boundary : null };
}

module.exports = { resolveTargets, destination, isQuiet, quietEnd, deliverySchedule };
