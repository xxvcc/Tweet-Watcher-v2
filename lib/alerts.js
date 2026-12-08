'use strict';

const { createHash, randomUUID } = require('node:crypto');
const runtime = require('./runtime');
const FILE = 'alerts.json';
const MAX_CONDITIONS = 400;
const MAX_EVENTS = 500;
const TEXT = { session: 'X 登录会话不可用', collection: '来源连续采集失败', delivery: '消息投递失败',
  backlog: '待发送消息积压过久', storage: '持久状态不可用' };
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const validKey = (value) => typeof value === 'string' && /^[A-Za-z0-9_:-]{1,160}$/.test(value)
  && !['constructor', '__proto__', 'prototype'].includes(value);
const corrupt = () => Object.assign(new Error('提醒状态损坏或不可用，已停止提醒并保留原文件'), { code: 'ALERT_STATE' });
function validTarget(value) {
  return value === null || (object(value) && typeof value.chat_id === 'string' && /^-?[1-9]\d{0,31}$/.test(value.chat_id)
    && (value.thread_id === undefined || (Number.isSafeInteger(value.thread_id) && value.thread_id > 0)));
}
function targetFor(cfg) {
  const id = cfg.automation?.alerts?.target_id;
  const value = id ? cfg.automation?.targets?.find((target) => target.id === id) : { chat_id: cfg.tg_chat_id };
  if (!value) return null;
  const target = { chat_id: value.chat_id, ...(value.thread_id === undefined ? {} : { thread_id: value.thread_id }) };
  return validTarget(target) ? target : null;
}
function validate(doc) {
  if (!object(doc) || doc.version !== 1 || !object(doc.conditions) || Object.keys(doc.conditions).length > MAX_CONDITIONS
      || !Array.isArray(doc.events) || doc.events.length > MAX_EVENTS) throw corrupt();
  for (const [key, value] of Object.entries(doc.conditions)) {
    if (value?.legacy !== undefined && (value.kind !== 'backlog' || !object(value.legacy)
        || typeof value.legacy.throughId !== 'string' || !/^\d{1,32}$/.test(value.legacy.throughId) || !integer(value.legacy.since))) throw corrupt();
    if (!validKey(key) || !object(value) || !Object.hasOwn(TEXT, value.kind) || typeof value.active !== 'boolean'
        || typeof value.notified !== 'boolean' || !['failures', 'firstSeen', 'lastSeen', 'lastNotified'].every((field) => integer(value[field]))) throw corrupt();
  }
  const ids = new Set();
  for (const value of doc.events) {
    if (!object(value) || typeof value.id !== 'string' || !/^[a-f0-9-]{36}$/.test(value.id) || ids.has(value.id)
        || !validKey(value.key) || !Object.hasOwn(TEXT, value.kind) || !['failure', 'reminder', 'recovery'].includes(value.type)
        || !['pending', 'sent', 'dismissed'].includes(value.status) || !['at', 'attempts', 'nextAttemptAt'].every((key) => integer(value[key]))
        || !validTarget(value.target) || (value.sentAt !== undefined && !integer(value.sentAt))
        || (value.dismissedAt !== undefined && !integer(value.dismissedAt))
        || (value.binding !== undefined && !/^[a-f0-9]{64}$/.test(value.binding))) throw corrupt();
    ids.add(value.id);
  }
}
function createAlerts(store, policy = runtime) {
  let dispatching = false;
  let persisted = false;
  function read() {
    const saved = store.readState(FILE);
    if (saved.status === 'missing' && !persisted) return { version: 1, conditions: {}, events: [] };
    if (saved.status !== 'ok') throw corrupt();
    validate(saved.value);
    persisted = true;
    return structuredClone(saved.value);
  }
  function save(doc) { validate(doc); store.writeJSON(FILE, doc); persisted = true; }
  function append(doc, entry) {
    while (doc.events.length >= MAX_EVENTS) {
      const old = doc.events.findIndex((event) => event.status !== 'pending');
      if (old < 0) throw Object.assign(new Error('提醒队列已满，请恢复提醒投递'), { code: 'ALERT_FULL' });
      doc.events.splice(old, 1);
    }
    doc.events.push(entry);
  }
  function message(event) {
    return `${event.type === 'recovery' ? '已恢复' : event.type === 'reminder' ? '仍未恢复' : '异常提醒'}：${TEXT[event.kind]}（${event.key}）`;
  }
  function observe(doc, key, observation, cfg, now, legacy) {
    const settings = cfg.automation?.alerts;
    if (!validKey(key) || !Object.hasOwn(TEXT, observation?.kind) || typeof observation.active !== 'boolean' || !integer(now)) throw corrupt();
    const threshold = settings.failure_threshold ?? 3;
    const cooldown = (settings.cooldown_minutes ?? 60) * 60000;
    if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 100 || !integer(cooldown) || cooldown < 60000) throw corrupt();
    const prior = Object.hasOwn(doc.conditions, key) ? doc.conditions[key] : null;
    if (!observation.active && !prior?.active && !legacy && !prior?.legacy) return false;
    if (legacy && !observation.active && !prior?.active && prior?.legacy?.since === legacy.since
        && prior.legacy.throughId === legacy.throughId) return false;
    if (!Object.hasOwn(doc.conditions, key) && Object.keys(doc.conditions).length >= MAX_CONDITIONS) {
      const old = Object.keys(doc.conditions).find((key) => !doc.conditions[key].active && !doc.conditions[key].legacy
        && !doc.events.some((event) => event.key === key && event.status === 'pending'));
      if (!old) throw Object.assign(new Error('提醒条件已达上限'), { code: 'ALERT_FULL' });
      delete doc.conditions[old];
    }
    const active = observation.active;
    const condition = { kind: observation.kind, active, failures: active ? Math.min(1000000, (prior?.active ? prior.failures : 0) + 1) : 0,
      ...(legacy ? { legacy } : {}),
      firstSeen: prior?.active && active ? prior.firstSeen : now, lastSeen: now,
      lastNotified: prior?.lastNotified || 0, notified: prior?.notified || false };
    let type = null;
    const pending = doc.events.some((event) => event.key === key && event.status === 'pending' && event.type !== 'recovery');
    if (active && condition.failures >= threshold && !pending
        && (!condition.notified || now - condition.lastNotified >= cooldown)) type = condition.notified ? 'reminder' : 'failure';
    if (!active && prior?.active && prior.notified) {
      // A never-attempted incident can be folded away before it alerts anyone.
      const unattempted = doc.events.filter((event) => event.key === key && event.status === 'pending' && event.attempts === 0 && event.type !== 'recovery');
      doc.events = doc.events.filter((event) => !unattempted.includes(event));
      const possiblySeen = doc.events.some((event) => event.key === key && event.type !== 'recovery'
        && event.at >= prior.firstSeen && (event.status === 'sent' || event.attempts > 0));
      if (possiblySeen) type = 'recovery';
      condition.notified = false;
    }
    const target = targetFor(cfg);
    // Keep the active condition visible, but do not create an undeliverable
    // queue head before a destination has ever been configured.
    if (type && target) {
      append(doc, { id: randomUUID(), key, kind: observation.kind, type, at: now, status: 'pending',
        attempts: 0, nextAttemptAt: now, target });
      condition.lastNotified = now;
      condition.notified = active;
    }
    doc.conditions[key] = condition;
    return true;
  }
  return {
    observe(key, observation, cfg, now = Date.now()) {
      if (!cfg.automation?.alerts?.enabled) return;
      const doc = read();
      if (observe(doc, key, observation, cfg, now)) save(doc);
    },
    observeBacklogs(queues, cfg, now = Date.now()) {
      if (!cfg.automation?.alerts?.enabled) return;
      const doc = read();
      const threshold = cfg.automation.alerts.backlog_minutes * 60000;
      let changed = false;
      for (const [source, pending] of queues) {
        const key = 'backlog:' + source;
        const undated = pending.filter((item) => item.capturedAt === undefined);
        let legacy;
        if (undated.length) {
          // Pending is sorted by ID. Persist when this cohort was first seen
          // so a service restart does not reset its backlog age.
          const prior = doc.conditions[key]?.legacy;
          legacy = prior && BigInt(undated[0].id) <= BigInt(prior.throughId)
            ? prior : { throughId: undated.at(-1).id, since: now };
        }
        const oldest = pending.reduce((at, item) => Math.min(at, item.capturedAt ?? legacy.since), now);
        if (observe(doc, key, { active: pending.length > 0 && now - oldest >= threshold, kind: 'backlog' }, cfg, now, legacy)) changed = true;
      }
      if (changed) save(doc);
    },
    list() {
      const doc = read();
      return {
        items: doc.events.slice().reverse().map(({ target, binding, ...event }) => ({ ...event, message: message(event) })),
        conditions: Object.entries(doc.conditions).map(([key, value]) => ({ key, ...value })),
      };
    },
    dismiss(id, now = Date.now()) {
      if (dispatching) return { ok: false, code: 'ALERT_BUSY', error: '提醒正在发送，请等待本次请求结束后再处理' };
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !integer(now)) throw corrupt();
      const doc = read();
      const event = doc.events.find((entry) => entry.id === id);
      if (!event) throw Object.assign(new Error('提醒不存在，请刷新'), { code: 'NOT_FOUND' });
      if (event.status !== 'pending') return { ok: false, code: 'ALERT_NOT_PENDING', error: '提醒已发送或已取消，请刷新' };
      event.status = 'dismissed'; event.dismissedAt = now;
      const condition = doc.conditions[event.key];
      if (condition) { condition.notified = false; condition.lastNotified = 0; }
      save(doc);
      return { ok: true };
    },
    async dispatch(cfg, secrets, send, canSend = () => true, now = Date.now()) {
      if (dispatching || policy.blocked('delivery') || cfg.paused || !cfg.automation?.alerts?.enabled || !canSend()) return { sent: 0 };
      if (typeof send !== 'function' || typeof secrets?.tg_bot_token !== 'string' || !secrets.tg_bot_token) return { sent: 0 };
      dispatching = true;
      try {
        const doc = read();
        const binding = createHash('sha256').update(secrets.tg_bot_token).digest('hex');
        // A recovery must never overtake a failed incident request in backoff.
        // Other conditions can still notify while this condition waits.
        const firstByCondition = new Map();
        for (const event of doc.events) if (event.status === 'pending' && !firstByCondition.has(event.key)) firstByCondition.set(event.key, event);
        const eligible = [...firstByCondition.values()].filter((event) => event.nextAttemptAt <= now);
        const entry = eligible.find((event) => event.target && (!event.binding || event.binding === binding));
        if (!entry) return { sent: 0, ...(eligible.length ? { blocked: true } : {}) };
        entry.binding = binding;
        entry.attempts++;
        entry.nextAttemptAt = now + 60000;
        // Durable attempt before external IO. A successful response is acknowledged
        // even if a pause arrives in flight; the usual at-least-once window remains.
        save(doc);
        if (!canSend() || cfg.paused || policy.blocked('delivery')) return { sent: 0 };
        let result;
        try {
          result = await send({ botToken: secrets.tg_bot_token, chatId: entry.target.chat_id,
            ...(entry.target.thread_id === undefined ? {} : { threadId: entry.target.thread_id }),
            text: `${message(entry)}\n${new Date(entry.at).toISOString()}` });
        } catch (_) { result = { ok: false }; }
        // Observation can run during the network await. Reload so its updates are
        // never overwritten by the acknowledgement of this one notification.
        const latest = read();
        const found = latest.events.find((event) => event.id === entry.id);
        if (!found) throw corrupt();
        if (result?.ok === true) { found.status = 'sent'; found.sentAt = Date.now(); }
        else {
          const retry = Number.isFinite(result?.retryAfter) ? Math.max(60, Math.min(86400, result.retryAfter)) : 60;
          found.nextAttemptAt = now + retry * 1000;
        }
        save(latest);
        return { sent: result?.ok === true ? 1 : 0 };
      } finally { dispatching = false; }
    },
  };
}

module.exports = { createAlerts, MAX_EVENTS, MAX_CONDITIONS };
