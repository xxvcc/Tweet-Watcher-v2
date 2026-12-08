'use strict';
// Routes, completion history and digest progress share the acquisition transaction.
const { normalizeDeliveryParts, deliveryPartsVersion } = require('./tweet-content');
const { destination: destinationFor } = require('./delivery-policy');
const ID = /^\d{1,32}$/;
const HASH = /^[a-f0-9]{64}$/;
const HISTORY_BYTES = 512 * 1024;
const STATUSES = ['sent', 'filtered', 'duplicate', 'skipped'];
function invalid() { throw new Error('消息中心或路由状态无效'); }
function short(value, length = 2000) {
  let text = String(value || '').toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, length);
  if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
  return text;
}
function targetValid(route) {
  return route && typeof route === 'object' && typeof route.destination === 'string' && HASH.test(route.destination)
    && typeof route.chat_id === 'string' && /^-?\d{1,32}$/.test(route.chat_id)
    && (route.thread_id === undefined || (Number.isSafeInteger(route.thread_id) && route.thread_id > 0));
}
function normalizeMetadata(tweet, value, normalizeDelivery) {
  if (tweet.capturedAt !== undefined) {
    if (!Number.isSafeInteger(tweet.capturedAt) || tweet.capturedAt < 0) invalid();
    value.capturedAt = tweet.capturedAt;
  }
  if (tweet.routes === undefined) return;
  if (!Array.isArray(tweet.routes) || !tweet.routes.length || tweet.routes.length > 20 || tweet.delivery
      || tweet.capturedAt === undefined) invalid();
  const seen = new Set();
  value.routes = tweet.routes.map((route) => {
    if (!targetValid(route) || typeof route.done !== 'boolean' || seen.has(route.destination)) invalid();
    seen.add(route.destination);
    if (route.skipped !== undefined && (typeof route.skipped !== 'boolean' || route.skipped && !route.done)) invalid();
    if (route.error !== undefined && (typeof route.error !== 'string' || route.error.length > 300 || !route.error.isWellFormed())) invalid();
    if (route.batch !== undefined && (!Array.isArray(route.batch) || !route.batch.length || route.batch.length > 50
      || !route.batch.includes(tweet.id) || route.batch.some((id) => typeof id !== 'string' || !ID.test(id))
      || new Set(route.batch).size !== route.batch.length || !route.delivery)) invalid();
    const delivery = route.delivery === undefined ? undefined : normalizeDelivery(route.delivery);
    if (route.done && !route.skipped && delivery && delivery.next !== delivery.parts.length) invalid();
    return { destination: route.destination, chat_id: route.chat_id, ...(route.thread_id === undefined ? {} : { thread_id: route.thread_id }),
      done: route.done, ...(route.skipped === undefined ? {} : { skipped: route.skipped }),
      ...(route.error === undefined ? {} : { error: route.error }), ...(delivery ? { delivery } : {}),
      ...(route.batch ? { batch: route.batch.slice() } : {}) };
  });
}
function validateShared(tweet, plans, tweets, delivered, compatible) {
  for (const route of tweet.routes) {
    if (route.done) continue;
    const key = `${route.destination}:${tweet.id}`;
    const plan = route.delivery ? JSON.stringify({ ...route.delivery, batch: route.batch }) : null;
    if (plans.has(key) && plans.get(key) !== plan || delivered.has(key)) invalid();
    if (tweets.has(key)) compatible(tweets.get(key), tweet);
    plans.set(key, plan); tweets.set(key, tweet);
  }
}
function validateRoutes(doc) {
  if ((doc.history !== undefined || Object.values(doc.accounts).some((r) => r.pending.some((t) => t.routes))) && doc.version !== 3) invalid();
  const ledger = new Set((doc.delivered || []).map((r) => `${r.destination}:${r.id}`));
  const reserved = new Set(ledger);
  const active = new Map();
  for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
    // Prepared legacy messages can already be in flight. Their confirmation
    // slots must survive admission of new routed messages in the same state.
    if (!tweet.routes && tweet.delivery) reserved.add(`${record.destination}:${tweet.id}`);
    for (const route of tweet.routes || []) {
      const key = `${route.destination}:${tweet.id}`;
      if (route.done && !route.skipped && !ledger.has(key)) invalid();
      if (!route.done) { active.set(key, route); reserved.add(key); }
    }
  }
  if (reserved.size > 20000) throw Object.assign(new Error('投递确认记录容量不足'), { code: 'OUTBOX_FULL' });
  for (const [key, route] of active) {
    if (!route.batch) continue;
    for (const id of route.batch) {
      const member = active.get(`${route.destination}:${id}`);
      if (!member || JSON.stringify(member.batch) !== JSON.stringify(route.batch)
        || JSON.stringify(member.delivery) !== JSON.stringify(route.delivery)) invalid();
    }
  }
}
function historyItem(source, tweet, status, reason, routes, at) {
  return { key: `${source}|${tweet.id}`, source, id: tweet.id, text: short(tweet.text), url: short(tweet.url, 2048),
    status, reason: short(reason, 300), at, targets: routes.map(publicTarget) };
}
function publicTarget(route) {
  return { chat_id: route.chat_id, ...(route.thread_id === undefined ? {} : { thread_id: route.thread_id }),
    status: route.skipped ? 'skipped' : route.done ? 'sent' : route.error ? 'failed' : route.delivery?.next ? 'partial' : 'pending',
    batch_size: route.batch?.length || 1, next: route.delivery?.next || 0, total: route.delivery?.parts.length || 0 };
}
function validateHistory(items) {
  if (items === undefined) return;
  if (!Array.isArray(items) || items.length > 5000 || Buffer.byteLength(JSON.stringify(items)) > HISTORY_BYTES) invalid();
  for (const item of items) {
    if (!item || typeof item.source !== 'string' || item.source.length > 80 || typeof item.id !== 'string' || !ID.test(item.id)
      || item.key !== `${item.source}|${item.id}` || !STATUSES.includes(item.status)
      || !Number.isSafeInteger(item.at) || item.at < 0
      || typeof item.text !== 'string' || item.text.length > 2000 || !item.text.isWellFormed()
      || typeof item.reason !== 'string' || item.reason.length > 300
      || typeof item.url !== 'string' || item.url.length > 2048
      || !Array.isArray(item.targets) || item.targets.length > 20) invalid();
    for (const target of item.targets) if (!target || typeof target.chat_id !== 'string'
      || !/^-?\d{1,32}$/.test(target.chat_id) || !['pending','partial','failed','sent','skipped'].includes(target.status)
      || (target.thread_id !== undefined && (!Number.isSafeInteger(target.thread_id) || target.thread_id <= 0))
      || !Number.isSafeInteger(target.next) || !Number.isSafeInteger(target.total) || target.next < 0 || target.next > target.total) invalid();
  }
}
function trimHistory(items, policy, now = Date.now()) {
  const days = policy.history_days ?? 30, limit = policy.history_limit ?? 1000;
  const unique = new Map();
  for (const item of items) if (item.at >= now - days * 86400e3) { unique.delete(item.key); unique.set(item.key, item); }
  const result = [];
  let bytes = 2;
  for (const item of [...unique.values()].reverse()) {
    const size = Buffer.byteLength(JSON.stringify(item)) + (result.length ? 1 : 0);
    if (result.length >= limit || bytes + size > HISTORY_BYTES) break;
    result.push(item); bytes += size;
  }
  return result.reverse();
}
function captureRoutes(doc, tweet, targets, compatible) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 20) invalid();
  const seen = new Set();
  return targets.map((target) => {
    if (!targetValid(target) || seen.has(target.destination)) invalid();
    seen.add(target.destination);
    const route = { destination: target.destination, chat_id: target.chat_id,
      ...(target.thread_id === undefined ? {} : { thread_id: target.thread_id }), done: false };
    if ((doc.delivered || []).some((d) => d.id === tweet.id && d.destination === target.destination)) return { ...route, done: true };
    for (const record of Object.values(doc.accounts)) {
      const existing = record.pending.find((t) => t.id === tweet.id);
      if (!existing) continue;
      const previous = existing.routes?.find((r) => r.destination === target.destination && !r.done);
      if (previous) { compatible(existing, tweet); return structuredClone(previous); }
      if (!existing.routes && record.destination === target.destination) {
        // Finish legacy messages before adopting new multipart sharing semantics.
        throw new Error('同一目标仍有旧版待发送消息，请先完成旧队列');
      }
    }
    return route;
  });
}
function createExtensions({ snapshot, save, ledgerForAdmission, maxSent, maxBytes, history, retention, compatibleTweet }) {
  const routeAt = (doc, source, id, destination) => doc.accounts[source]?.pending.find((t) => t.id === id)?.routes?.find((r) => r.destination === destination);
  function finish(doc, destination, ids, skipped) {
    const records = [];
    for (const [source, record] of Object.entries(doc.accounts)) {
      for (const tweet of record.pending) {
        for (const route of tweet.routes || []) if (route.destination === destination && ids.includes(tweet.id)) {
          route.done = true; delete route.error;
          if (skipped) route.skipped = true;
        }
        if (tweet.routes?.every((r) => r.done)) {
          const status = tweet.routes.some((r) => r.skipped) ? 'skipped' : 'sent';
          records.push(historyItem(source, tweet, status, status === 'skipped' ? '手动跳过未完成投递' : '', tweet.routes, Date.now()));
          record.sent = [...new Set([...record.sent, tweet.id])].slice(-maxSent);
        }
      }
      record.pending = record.pending.filter((t) => !t.routes?.every((r) => r.done));
      if (!record.pending.length) record.destination = null;
    }
    const nextHistory = history([...(doc.history || []), ...records]);
    if (nextHistory !== undefined) doc.history = nextHistory;
  }
  function bindFirstBot(doc, record, tweet, { botToken, chatId }) {
    if (!botToken) return false;
    const empty = { tg_bot_token: '' };
    const supplied = { tg_bot_token: botToken };
    if (!tweet.routes) {
      // A legacy queue only retained its target hash. Require the configured
      // chat to match the original empty-token fingerprint before recovering it.
      const target = { chat_id: chatId };
      if (!chatId || record.destination !== destinationFor(target, empty)) return false;
      if (tweet.delivery?.next > 0) invalid();
      const routes = captureRoutes(doc, tweet, [{ ...target, destination: destinationFor(target, supplied) }], compatibleTweet);
      const route = routes[0];
      if (tweet.delivery && !route.delivery && !route.done) {
        route.delivery = tweet.delivery;
        route.batch = [tweet.id];
      }
      delete tweet.delivery;
      tweet.routes = routes;
      tweet.capturedAt ??= Date.now();
      if (route.done) finish(doc, route.destination, [tweet.id], false);
      return true;
    }
    let changed = false;
    for (const original of tweet.routes.slice()) {
      if (original.done || original.destination !== destinationFor(original, empty)) continue;
      const destination = destinationFor(original, supplied);
      const ids = new Set(original.batch || [tweet.id]);
      const confirmed = new Set();
      for (const account of Object.values(doc.accounts)) for (const member of account.pending) {
        if (!ids.has(member.id)) continue;
        const old = member.routes?.find((r) => r.destination === original.destination && !r.done);
        if (!old) continue;
        if (old.delivery?.next > 0) invalid();
        // An empty credential never reached Telegram. Rejoin any existing
        // confirmed or partial route for this ID before preparing a new plan.
        const [route] = captureRoutes(doc, member, [{ ...old, destination }], compatibleTweet);
        member.routes[member.routes.indexOf(old)] = route;
        if (route.done) confirmed.add(member.id);
      }
      if (confirmed.size) finish(doc, destination, [...confirmed], false);
      changed = true;
    }
    return changed;
  }
  return {
    fitsDigest(ids, destination, parts) {
      const doc = snapshot();
      const members = new Set(ids);
      let copies = 0;
      for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
        if (members.has(tweet.id) && tweet.routes?.some((route) => route.destination === destination && !route.done)) copies++;
      }
      const fields = { delivery: { version: deliveryPartsVersion(parts), parts, next: 0 }, batch: ids };
      // The route object is nested six levels in the pretty-printed state.
      // Count repeated fields without allocating a potentially oversized document.
      const lines = JSON.stringify(fields, null, 2).split('\n').slice(1, -1);
      const growth = Buffer.byteLength(',' + lines.map((line) => '\n' + ' '.repeat(12) + line).join(''));
      const base = { ...doc, delivered: ledgerForAdmission(destination, ids[0]) };
      if (retention()) base.history = [];
      return Buffer.byteLength(JSON.stringify(base, null, 2)) + copies * growth <= maxBytes - 65536;
    },
    prepareRoutes(source, ids, destination, parts) {
      const original = snapshot();
      if (!Array.isArray(ids) || !ids.length || ids.length > 50 || new Set(ids).size !== ids.length) invalid();
      const first = routeAt(original, source, ids[0], destination);
      if (!first || first.done) invalid();
      if (first.delivery) return structuredClone(first.delivery);
      for (const id of ids) {
        const route = routeAt(original, source, id, destination);
        if (!route || route.done || route.delivery) invalid();
      }
      const normalized = normalizeDeliveryParts(parts);
      const delivery = { version: deliveryPartsVersion(normalized), parts: normalized, next: 0 };
      const doc = structuredClone(original);
      for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
        if (!ids.includes(tweet.id)) continue;
        const route = tweet.routes?.find((r) => !r.done && r.destination === destination);
        if (route) {
          if (route.delivery) throw new Error('摘要包含已开始投递的消息');
          route.delivery = structuredClone(delivery); route.batch = ids.slice(); delete route.error;
        }
      }
      doc.delivered = ledgerForAdmission(destination, ids[0]);
      // The common commit reclaims optional history before checking the reserve.
      save(doc, { reserve: 65536 }); return structuredClone(delivery);
    },
    acknowledgeRoutePart(source, id, destination, index) {
      const doc = structuredClone(snapshot());
      const route = routeAt(doc, source, id, destination);
      if (!route?.delivery || route.delivery.next !== index || index >= route.delivery.parts.length) invalid();
      const ids = route.batch || [id];
      for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
        if (!ids.includes(tweet.id)) continue;
        const item = tweet.routes?.find((r) => !r.done && r.destination === destination);
        if (item) {
          if (!item.delivery || item.delivery.next !== index || JSON.stringify(item.delivery.parts) !== JSON.stringify(route.delivery.parts)) invalid();
        }
      }
      for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
        if (!ids.includes(tweet.id)) continue;
        const item = tweet.routes?.find((r) => !r.done && r.destination === destination);
        if (item) { item.delivery.next++; delete item.error; }
      }
      save(doc);
    },
    completeRoute(source, id, destination) {
      const doc = structuredClone(snapshot());
      const route = routeAt(doc, source, id, destination);
      if (!route?.delivery || route.delivery.next !== route.delivery.parts.length) invalid();
      const ids = route.batch || [id];
      const delivered = ledgerForAdmission(destination, id).filter((d) => !(d.destination === destination && ids.includes(d.id)));
      doc.delivered = [...delivered, ...ids.map((tweetId) => ({ id: tweetId, destination, at: Date.now() }))];
      finish(doc, destination, ids, false); save(doc);
    },
    routeError(source, id, destination, message) {
      const doc = structuredClone(snapshot());
      const route = routeAt(doc, source, id, destination);
      if (!route) invalid();
      const ids = route.batch || [id];
      for (const record of Object.values(doc.accounts)) for (const tweet of record.pending) {
        const item = ids.includes(tweet.id) && tweet.routes?.find((r) => !r.done && r.destination === destination);
        if (item) item.error = short(message, 300);
      }
      save(doc, { reserve: 65536 });
    },
    messages(query = {}) {
      const doc = snapshot();
      const records = new Map((doc.history || []).map((item) => [item.key, item]));
      for (const [source, record] of Object.entries(doc.accounts)) {
        for (const item of record.dispositions || []) if (!records.has(`${source}|${item.id}`)) {
          records.set(`${source}|${item.id}`, historyItem(source, item, item.status, item.reason, [], item.at));
        }
      }
      const terminal = trimHistory([...records.values()].sort((a, b) => a.at - b.at), retention?.() || {});
      records.clear();
      for (const item of terminal) records.set(item.key, item);
      for (const [source, record] of Object.entries(doc.accounts)) {
        for (const tweet of record.pending) {
          const routes = tweet.routes || [];
          const partial = routes.some((r) => r.done || r.delivery?.next) || tweet.delivery?.next;
          const failed = routes.some((r) => r.error);
          records.set(`${source}|${tweet.id}`, historyItem(source, tweet, failed ? 'failed' : partial ? 'partial' : 'pending',
            routes.find((r) => r.error)?.error || '', routes, tweet.capturedAt || 0));
        }
      }
      let items = [...records.values()];
      if (query.source) items = items.filter((i) => i.source === query.source);
      if (query.status) items = items.filter((i) => i.status === query.status);
      if (query.q) { const q = String(query.q).toLowerCase(); items = items.filter((i) => `${i.text} ${i.id} ${i.reason}`.toLowerCase().includes(q)); }
      if (query.from) items = items.filter((i) => i.at >= Number(query.from));
      if (query.to) items = items.filter((i) => i.at <= Number(query.to));
      items.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
      const offset = Math.max(0, Number(query.offset) || 0), limit = Math.max(1, Math.min(100, Number(query.limit) || 30));
      return { items: items.slice(offset, offset + limit), total: items.length, offset, limit };
    },
    messageAction(key, action, credentials = {}) {
      if (typeof key !== 'string' || !['retry', 'skip'].includes(action)) invalid();
      const [source, id, excess] = key.split('|');
      if (excess !== undefined) invalid();
      const doc = structuredClone(snapshot());
      const record = Object.hasOwn(doc.accounts, source) ? doc.accounts[source] : null, tweet = record?.pending.find((t) => t.id === id);
      if (!tweet) throw Object.assign(new Error('消息已完成或不存在，请刷新'), { code: 'NOT_FOUND' });
      let rebound = false;
      if (action === 'retry') {
        rebound = bindFirstBot(doc, record, tweet, credentials);
        for (const route of tweet.routes || []) delete route.error;
      } else if (tweet.routes) {
        for (const route of tweet.routes.filter((r) => !r.done)) finish(doc, route.destination, route.batch || [id], true);
      } else {
        record.pending = record.pending.filter((t) => t.id !== id);
        record.sent = [...new Set([...record.sent, id])].slice(-maxSent);
        if (!record.pending.length) record.destination = null;
        const nextHistory = history([historyItem(source, tweet, 'skipped', '手动跳过未完成投递', [], Date.now())]);
        if (nextHistory !== undefined) doc.history = nextHistory;
      }
      save(doc); return rebound ? { ok: true, firstBotBound: true } : { ok: true };
    },
  };
}
module.exports = { normalizeMetadata, validateShared, validateRoutes, validateHistory, trimHistory, historyItem, captureRoutes, createExtensions };
