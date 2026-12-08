'use strict';
// 调度 worker：按账号间隔拉取、去重、重试推送。与面板同进程。
// 多个目标共享一个 X 登录会话，按顺序执行有明确截止时间的采集。
const crypto = require('crypto');
const store = require('./store');
const cfgmod = require('./config');
const collector = require('./twscrape');
const tg = require('./telegram');
const state = require('./state');
const { createOutbox } = require('./outbox');
const runtime = require('./runtime');
const translation = require('./translation');
const policy = require('./delivery-policy');
const { createAlerts } = require('./alerts');
const alerts = createAlerts(store, runtime);
const { createSessionPool, configuredSessions } = require('./x-sessions');
const { filterTweet, ruleVersion } = require('./tweet-filter');
const { mergeTweetContent, normalizeTweetContent } = require('./tweet-content');
const sessions = createSessionPool({ store });
let xBusy = false;
let tickBusy = false;
let deliveryFlight = null;
let deliveryJob = null;
let deliveryOffset = 0;

const TICK_MS = 5000;
const MAX_BACKOFF_MS = 3600e3;   // Telegram 洪泛退避上限
const TWITTER_SNOWFLAKE_EPOCH_MS = 1288834974657n;

const delivery = createOutbox(store, cfgmod.LIMITS.MAX_SENT);
const MAX_DELIVERIES_PER_CHECK = 50;
let lastCheck = Object.create(null); // username -> ts(ms)
let running = false;
let pausedNow = false;               // 易失暂停标志：由 /api/control 直接置位，实现"暂停即时生效"
let controlPending = false;          // 控制保存失败后保持停止，直到显式保存成功；不由 tick 清除
const tgBackoffs = new Map();         // bot token 指纹 -> { until, noticeAt }，不同 bot 的 429 互不污染
let configGeneration = 0;            // 配置/暂停变更时取消仍在途的旧快照
let persistedConfigSeen = false;      // 防运行中整个 data/ 消失后退化为“首次空配置”并清空去重表

let lastAlertFaultAt = null;
function reportAlertFailure() {
  const now = Date.now();
  if (lastAlertFaultAt === null || now < lastAlertFaultAt || now - lastAlertFaultAt >= 60000) {
    state.log('提醒状态不可用，请检查提醒存储；其他采集和投递任务继续');
    lastAlertFaultAt = now;
  }
}
function observeAlert(key, observation, cfg) {
  try { alerts.observe(key, observation, cfg); }
  catch { reportAlertFailure(); }
}

function observeConfigPresence(cfg) {
  // 只有配置模块明确返回 persisted: false 才表示合法首启默认值。
  // 一个进程见过真实配置后，这个状态不得再倒退。
  if (cfg && cfg.persisted === false) {
    if (persistedConfigSeen) {
      const error = new Error('config.json 运行中缺失，已拒绝回退为空配置');
      error.code = 'DATA_CORRUPT';
      throw error;
    }
    return;
  }
  persistedConfigSeen = true;
}

// 等待期间也维持 worker 心跳。按剩余时长递减，不依赖可回拨的系统墙上时钟。
async function sleep(ms) {
  let remaining = Math.max(0, Number(ms) || 0);
  do {
    const chunk = Math.min(15000, remaining);
    await new Promise((r) => setTimeout(r, chunk));
    remaining -= chunk;
    state.setStatus({ lastTickAt: Date.now() });
  } while (remaining > 0);
}

// 供 Web 路由通知在途任务和其他面板标签页：旧快照不得继续发消息。
function configChanged(revision, { paused } = {}) {
  configGeneration++;
  lastCheck = Object.create(null);
  // Only a confirmed configuration save supplies its pause value. A failed
  // commit still cancels old work, but must not release a failed-control hold.
  if (typeof paused === 'boolean') {
    controlPending = false;
    pausedNow = paused;
    state.setStatus({ paused, controlPending: false });
  }
  // 对外版本来自 config.json，不能在此使用重启后归零的内存计数。
  const persisted = cfgmod.validRevision(revision) ? revision : cfgmod.getConfig().revision;
  state.setStatus({ configRevision: persisted });
}
// 供 /api/control 即时置位暂停态，无需等下一 tick 读盘
function setPaused(v, { hold = false } = {}) {
  controlPending = hold;
  pausedNow = hold || !!v;
  configGeneration++;
  state.setStatus({ paused: pausedNow, controlPending,
    ...(hold ? { running: false, lastTickAt: null } : {}) });
}

// 从日志字符串里抹掉可能被采集器/错误输出带出的凭据值
function redact(s, secrets) {
  let out = String(s == null ? '' : s);
  for (const v of [secrets.auth_token, secrets.ct0, secrets.tg_bot_token, secrets.ai_api_key,
    ...Object.values(secrets.x_sessions || {}).flatMap((entry) => [entry.auth_token, entry.ct0])]) {
    if (v && v.length >= 4) out = out.split(v).join('***');
  }
  return out;
}
// 取当前凭据用于脱敏；读盘失败时宁可不记日志内容，也不能裸奔输出
function safeRedact(s) {
  try { return redact(s, cfgmod.getSecrets()); } catch (_) { return '（内容已省略）'; }
}

function botKey(botToken) {
  return crypto.createHash('sha256').update(String(botToken || '')).digest('hex');
}

function normalizeBackoffClock(entry, now) {
  if (Number.isFinite(entry.lastNow) && now < entry.lastNow) {
    const rollback = entry.lastNow - now;
    // 平移绝对时间锚点，保持回拨前的剩余退避时长不变。
    entry.until -= rollback;
    if (entry.noticeAt > 0) entry.noticeAt = Math.max(0, entry.noticeAt - rollback);
  }
  entry.lastNow = now;
}

function setTelegramBackoff(botToken, retryAfter) {
  const now = Date.now();
  const rawSeconds = Number(retryAfter);
  const wait = Math.min(
    MAX_BACKOFF_MS,
    Math.max(2000, Number.isFinite(rawSeconds) && rawSeconds > 0 ? rawSeconds * 1000 : 0),
  );
  const key = botKey(botToken);
  for (const [k, entry] of tgBackoffs) {
    normalizeBackoffClock(entry, now);
    if (entry.until <= now) tgBackoffs.delete(k);
  }
  if (!tgBackoffs.has(key) && tgBackoffs.size >= 16) {
    let oldestKey = null;
    let oldestUntil = Infinity;
    for (const [k, entry] of tgBackoffs) {
      if (entry.until < oldestUntil) { oldestKey = k; oldestUntil = entry.until; }
    }
    if (oldestKey) tgBackoffs.delete(oldestKey);
  }
  const previous = tgBackoffs.get(key);
  const until = Math.max(previous ? previous.until : 0, now + wait);
  tgBackoffs.set(key, { until, noticeAt: 0, lastNow: now });
  // 多个并发请求可能先后收到不同 retry_after。调用方需要展示合并后的真实剩余时间，
  // 不能用最后一个（可能更短的）响应误报退避即将结束。
  return until - now;
}

// Telegram 洪泛退避是否生效。日志每分钟最多一行，避免 100 个账号 × 每 5 秒刷屏。
function backoffActive(botToken) {
  const key = botKey(botToken);
  const entry = tgBackoffs.get(key);
  if (!entry) return 0;
  const now = Date.now();
  normalizeBackoffClock(entry, now);
  if (now >= entry.until) { tgBackoffs.delete(key); return 0; }
  if (now - entry.noticeAt > 60000) {
    entry.noticeAt = now;
    state.log(`⏸ Telegram 退避中，还需 ${Math.ceil((entry.until - now) / 1000)}s；期间新推文顺延推送`);
  }
  return entry.until - now;
}

function emptyTimelineWatermark(now) {
  const numeric = Number(now);
  const timestamp = Number.isFinite(numeric) && numeric > 0 ? BigInt(Math.trunc(numeric)) : 0n;
  const elapsed = timestamp > TWITTER_SNOWFLAKE_EPOCH_MS
    ? timestamp - TWITTER_SNOWFLAKE_EPOCH_MS : 0n;
  // Snowflake 低 22 位是同毫秒内的 worker/sequence。记录该毫秒之前的最大值，
  // 使同毫秒内的任意真实 ID（包括低 22 位全 0）都会被视为新推文。
  return elapsed > 0n ? ((elapsed << 22n) - 1n).toString() : '0';
}

function destinationKey(cfg, secrets) {
  return crypto.createHash('sha256').update(JSON.stringify([secrets.tg_bot_token, String(cfg.tg_chat_id)])).digest('hex');
}

function gapMessage(gap) {
  return gap ? `抓取窗口未覆盖上次水位 ${gap.after}，可能漏抓历史推文；此告警持续保留，请核对缺口` : null;
}

function sourceKey(acct) {
  if (acct.source_type === 'list') return `list:${acct.list_id}`;
  if (acct.source_type === 'search') return `search:${crypto.createHash('sha256').update(acct.query).digest('hex').slice(0, 24)}`;
  return `${acct.timeline_mode === 'replies' ? 'replies:' : ''}${acct.username.toLowerCase()}`;
}
function sourceLabel(acct) {
  return acct.source_type === 'list' ? `List ${acct.list_id}`
    : acct.source_type === 'search' ? `搜索 ${acct.query.slice(0, 80)}` : `@${acct.username}`;
}
function operationFor(acct) {
  return acct.source_type === 'list' ? 'ListLatestTweetsTimeline'
    : acct.source_type === 'search' ? 'SearchTimeline'
      : acct.timeline_mode === 'replies' ? 'UserTweetsAndReplies' : 'UserTweets';
}
function ownTweet(tweet, acct) {
  return ['list', 'search'].includes(acct.source_type) || !tweet.author_username
    || tweet.author_username.toLowerCase() === acct.username.toLowerCase();
}
function catchups(cfg) { return typeof collector.getCatchups === 'function' ? collector.getCatchups(cfg.accounts.map(sourceKey)) : {}; }
function pendingRemoval(keys) {
  const queues = keys.map((source) => [source, (delivery.get(source)?.pending || []).map((tweet) => tweet.id)]);
  return { queues, ready: delivery.ready() };
}
function getDiagnostics() {
  const cfg = cfgmod.getConfig();
  return { sessions: sessions.diagnostics(cfg, cfgmod.getSecrets()), backfills: catchups(cfg),
    pendingCounts: Object.fromEntries(cfg.accounts.map((acct) => {
      const key = sourceKey(acct);
      return [key, delivery.get(key)?.pending.length || 0];
    })), outboxReady: delivery.ready() };
}
function publishDiagnostics(cfg, secrets) {
  const pendingCounts = Object.fromEntries(cfg.accounts.map((acct) => {
    const key = sourceKey(acct);
    return [key, delivery.get(key)?.pending.length || 0];
  }));
  state.setStatus({ diagnostics: { sessions: sessions.diagnostics(cfg, secrets), backfills: catchups(cfg), pendingCounts,
    outboxReady: delivery.ready() } });
}
async function callX(cfg, secrets, operation, invoke, { sessionId, force = false, needsProfile = false, localOnly = false } = {}) {
  if (xBusy) return { ok: false, code: 'COLLECTOR_BUSY', error: '采集器忙，请稍后重试' };
  const localSession = localOnly && configuredSessions(cfg, secrets).find((s) => s.id === sessionId && s.configured);
  const selected = localOnly
    ? localSession ? { ok: true, session: localSession } : { ok: false, code: 'AUTH_REQUIRED', error: '补采原会话已移除，请重置补采后重新核对' }
    : sessions.choose(cfg, secrets, needsProfile ? ['UserByScreenName', operation] : [operation], { sessionId, force });
  if (!selected.ok) return selected;
  xBusy = true;
  try {
    let result;
    try { result = await invoke(selected.session); }
    catch (_) { result = { ok: false, code: 'COLLECTOR_EXIT', error: '采集操作未完成，未推进水位' }; }
    if (!result || typeof result.ok !== 'boolean') result = { ok: false, code: 'COLLECTOR_PROTOCOL', error: '采集结果无效' };
    if (!localOnly) sessions.record(selected.session, operation, result);
    return { ...result, session_id: selected.session.id };
  } finally { xBusy = false; publishDiagnostics(cfg, secrets); }
}
function requestCredentials(session) {
  return { authToken: session.authToken, ct0: session.ct0, proxy: session.proxy, sessionId: session.id };
}

async function checkAccount(acct, cfg, secrets, startedAt, generation) {
  const key = sourceKey(acct);
  const label = sourceLabel(acct);
  state.setAccount(key, { checking: true });
  let alertKind = 'collection';
  try {
    const record = delivery.get(key);
    const priorCheckpoint = record && (record.acquisitionWatermark ?? record.watermark);
    const destination = destinationKey(cfg, secrets);
    const targets = cfg.automation ? policy.resolveTargets(acct, cfg) : null;
    if (record?.sent && (!secrets.tg_bot_token || !(targets ? targets.length : cfg.tg_chat_id))) {
      state.setAccount(key, { ok: false, lastCheck: startedAt, lastPushed: 0, lastError: '请先配置 Telegram Bot 和发送目标，已保留采集水位' });
      return;
    }
    if (record?.pending.some((t) => !t.routes) && record.destination !== destination) {
      state.setAccount(key, { ok: false, lastCheck: startedAt, lastPushed: 0,
        lastError: '待发送队列绑定的 Telegram Bot / Chat ID 已变更；已保留旧队列并停止该来源。恢复原目标可继续发送' });
      return;
    }
    const heartbeat = setInterval(() => state.setStatus({ lastTickAt: Date.now() }), 15000);
    heartbeat.unref?.();
    let res;
    try {
      const pinned = catchups(cfg)[key];
      if (pinned?.error) throw new Error(pinned.error);
      const localOnly = pinned?.status === 'ready';
      res = await callX(cfg, secrets, operationFor(acct), (session) => collector.fetchTweets({
        username: acct.username, source: acct, count: acct.fetch_count,
        ...requestCredentials(session), sinceId: priorCheckpoint || undefined, ...(localOnly ? { localOnly: true } : {}),
      }), { needsProfile: !['list', 'search'].includes(acct.source_type), sessionId: pinned?.sessionId, localOnly });
    } finally { clearInterval(heartbeat); }
    if (pausedNow || generation !== configGeneration) return;
    if (res.code === 'AUTH_REQUIRED' || res.code === 'AUTH_FAILED') alertKind = 'session';
    const newestId = res.coverage?.newestId;
    const checkpointOK = (typeof newestId === 'string' && /^\d{1,32}$/.test(newestId)
      && Array.isArray(res.tweets) && res.tweets.some((tweet) => tweet.id === newestId && ownTweet(tweet, acct)))
      || (newestId === null && res.coverage?.exhausted === true);
    const acquisitionOK = res.ok && res.coverage?.complete === true && checkpointOK
      && (res.tweets.length > 0 || res.coverage.exhausted === true)
      && (!record?.watermark || res.coverage.reachedSince === true || res.coverage.exhausted === true);
    if (!acquisitionOK) {
      if (res.code === 'COLLECTOR_BUSY') delete lastCheck[key];
      const error = res.ok ? '时间线页面不完整，未推进抓取水位' : redact(res.error || '采集未完成', secrets);
      state.log(`✗ 拉取 ${label} 失败：${error}`);
      state.setAccount(key, { ok: false, lastCheck: startedAt, lastError: error, lastPushed: 0,
        catchup: res.catchup || null, nextRetryAt: res.nextRetryAt || null });
      return;
    }
    const tweets = res.tweets;
    if (!record || !Array.isArray(record.sent)) {
      const ids = tweets.length ? tweets.map((tweet) => String(tweet.id)) : [emptyTimelineWatermark(startedAt)];
      delivery.baseline(key, ids, newestId ?? emptyTimelineWatermark(startedAt));
      collector.ackCatchup?.(key);
      state.log(tweets.length ? `${label} 首次运行，记录 ${new Set(ids).size} 条推文 ID，不推送`
        : `${label} 首次拉取为空，已记录时间水位，不推送历史推文`);
      state.setAccount(key, { lastCheck: startedAt, ok: true, lastError: null, lastPushed: 0, catchup: null });
      return;
    }
    const known = new Set([...record.sent, ...record.pending.map((t) => t.id), ...(record.dispositions || []).map((t) => t.id),
      ...(record.discoverySeen || []).map((t) => t.id)]);
    const seen = new Set();
    const fresh = tweets.filter((tweet) => {
      const id = String(tweet.id);
      if (known.has(id) || seen.has(id) || !ownTweet(tweet, acct)) return false;
      seen.add(id);
      // Search results may arrive late inside the explicit overlap window. They
      // are deduplicated by identity, not discarded solely for being below max ID.
      return acct.source_type === 'search' ? BigInt(id) > BigInt(record.discoveryFloor || '0')
        : BigInt(id) > BigInt(priorCheckpoint);
    }).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
    const accepted = [];
    const filtered = [];
    for (const tweet of fresh) {
      const reason = filterTweet(tweet, acct.filters);
      if (reason) filtered.push({ id: tweet.id, reason, tweet });
      else accepted.push(tweet);
    }
    const nextCheckpoint = newestId !== null && BigInt(newestId) > BigInt(priorCheckpoint) ? newestId : priorCheckpoint;
    try {
      delivery.capture(key, accepted, destination, null, nextCheckpoint, { filtered, ruleVersion: ruleVersion(acct.filters),
        ...(targets ? { targets: targets.map((target) => ({ ...target, destination: policy.destination(target, secrets) })) } : {}) });
      collector.ackCatchup?.(key);
    } catch (error) {
      if (error.code !== 'OUTBOX_FULL') throw error;
      state.log(`✗ ${label} ${error.message}`);
      state.setAccount(key, { lastCheck: startedAt, ok: false, lastError: error.message, lastPushed: 0 });
      return;
    }
    state.setAccount(key, { lastCheck: startedAt, ok: !record.gap,
      lastError: gapMessage(record.gap), lastPushed: 0, filtered: filtered.length, catchup: null, nextRetryAt: null });
    if (!fresh.length && !record.pending.length) state.log(`${label} 无新推文`);
  } finally {
    const status = state.getStatus().accounts[key];
    if (cfg.automation && generation === configGeneration && !pausedNow && status?.lastCheck === startedAt) {
      observeAlert(`collection:${key}`, { active: status.ok === false, kind: alertKind }, cfg);
    }
    if (state.getStatus().accounts[key]?.checking) state.setAccount(key, { checking: false });
  }
}

async function enrichForDelivery(tweet, cfg, secrets, generation) {
  if (!cfg.enrichment_mode || cfg.enrichment_mode === 'off' || !collector.inspectTweet || xBusy) return tweet;
  const result = await callX(cfg, secrets, 'TweetDetail', (session) => collector.inspectTweet({
    id: tweet.id,
    kind: cfg.enrichment_mode, limit: cfg.enrichment_limit || 2, ...requestCredentials(session),
  }));
  if (generation !== configGeneration || pausedNow || !result.ok || !Array.isArray(result.tweets)) return tweet;
  const detail = result.tweets.find((t) => t.id === tweet.id);
  // Enrichment is presentation-only. Never replace captured identity/body or
  // relationship evidence with a second observation taken at another time.
  const enriched = { ...tweet };
  try { enriched.content = mergeTweetContent(tweet.content, detail?.content); }
  catch (_) { /* conflicting later observations do not replace captured evidence */ }
  if (cfg.enrichment_mode === 'thread') {
    const clip = (text) => {
      let value = String(text || '').slice(0, 12000);
      if (/[\uD800-\uDBFF]$/.test(value)) value = value.slice(0, -1);
      return value;
    };
    try { enriched.content = normalizeTweetContent({ ...(enriched.content || {}),
      thread: result.tweets.filter((t) => t.id !== tweet.id).slice(0, cfg.enrichment_limit || 2).map((t) => ({
        id: t.id, text: clip(t.text), url: t.url, ...(t.author_username ? { author_username: t.author_username } : {}),
        ...(t.lang ? { lang: t.lang } : {}),
      })),
    }); } catch (_) { /* optional background never blocks the captured post */ }
  }
  return enriched;
}

function activeDelivery(generation, secrets) {
  return !pausedNow && generation === configGeneration && !runtime.blocked('delivery') && !backoffActive(secrets.tg_bot_token);
}

// Only identifiers and allowlisted diagnostics enter the activity feed/journal.
// AI output, provider messages, URLs and credentials must never become log fields.
const AI_RESULT_CODES = new Set(['DISABLED', 'RUNTIME_DISABLED', 'NO_TRANSLATION_NEEDED', 'UNCHANGED',
  'INVALID_CONFIG', 'INPUT_LIMIT', 'BACKOFF', 'TIMEOUT', 'INVALID_RESPONSE', 'REQUEST_FAILED',
  'USAGE_UNAVAILABLE', 'USAGE_WRITE', 'INTERNAL_ERROR']);
function aiDiagnosticFields(value, elapsedMs) {
  const fields = { elapsedMs: Math.max(0, Math.round(elapsedMs)) };
  if (!value || typeof value !== 'object') return fields;
  if (Number.isFinite(value.elapsedMs) && value.elapsedMs >= 0) fields.elapsedMs = Math.round(value.elapsedMs);
  if (value.requests === 0 || value.requests === 1) fields.requests = value.requests;
  if (typeof value.cacheHit === 'boolean') fields.cacheHit = value.cacheHit;
  if (Number.isInteger(value.httpStatus) && value.httpStatus >= 100 && value.httpStatus <= 599) fields.httpStatus = value.httpStatus;
  if (Number.isFinite(value.retryAfterMs) && value.retryAfterMs >= 0 && value.retryAfterMs <= 60000) {
    fields.retryAfterMs = Math.ceil(value.retryAfterMs);
  }
  return fields;
}
async function observedAi(acct, tweets, cfg, secrets, generation, { summary = false, recoverException = false, destination } = {}) {
  const enabled = summary ? cfg.automation?.digest?.ai === true : cfg.ai_translation_enabled === true;
  const name = summary ? 'AI 摘要' : 'AI 翻译';
  const context = { operationId: crypto.randomUUID(), purpose: summary ? 'summary' : 'translation',
    source: sourceKey(acct), tweetIds: tweets.map((tweet) => tweet.id).filter((id) => typeof id === 'string' && /^[1-9][0-9]{0,31}$/.test(id)).slice(0, 100),
    ...(typeof destination === 'string' && /^[a-f0-9]{64}$/.test(destination) ? { target: destination.slice(0, 12) } : {}) };
  state.log(`· ${name}开始（投递准备） ${JSON.stringify({ event: 'ai_start', ...context, enabled })}`);
  const started = performance.now();
  let result, unexpected = false;
  if (!enabled) result = { ok: false, skipped: true, code: 'DISABLED', diagnostics: { elapsedMs: 0, requests: 0, cacheHit: false } };
  else {
    try {
      result = summary ? await translation.summarizeTweets(tweets, cfg, secrets)
        : await translation.translateTweet(tweets[0], cfg, secrets);
    } catch (_) {
      // Preserve the routed path's stop-on-unexpected-error behavior, but omit
      // arbitrary exception text from both this record and the scheduler log.
      unexpected = true;
      result = { ok: false, code: 'INTERNAL_ERROR' };
    }
  }
  const success = result?.ok === true;
  const code = success ? 'SUCCESS' : AI_RESULT_CODES.has(result?.code) ? result.code : 'UNKNOWN_RESULT';
  const outcome = success ? 'success' : result?.skipped === true ? 'skipped' : 'error';
  const discarded = pausedNow || generation !== configGeneration || unexpected && !recoverException;
  const decision = discarded ? 'discarded' : summary ? success ? 'prepare_summary' : 'prepare_plain_digest'
    : success ? 'prepare_translation' : 'prepare_original';
  const detail = discarded ? '结果未采用，保留队列' : success ? '待准备投递' : summary ? '待准备普通摘要' : '待准备原文投递';
  const label = success ? `✓ ${name}完成` : code === 'BACKOFF' ? `⚠ ${name}退避跳过`
    : outcome === 'skipped' ? `· ${name}跳过` : `⚠ ${name}未完成`;
  state.log(`${label}（${detail}） ${JSON.stringify({ event: 'ai_result', ...context, outcome, code, decision,
    ...aiDiagnosticFields(result?.diagnostics, performance.now() - started) })}`);
  if (unexpected && !recoverException) throw new Error(`${name}内部异常`);
  return result;
}

function logRoutedAttempt(acct, tweet, route, index, attempt, response, elapsedMs, generation, retryAfterMs) {
  if (response.ok && attempt === 0) return;
  const cancelled = pausedNow || generation !== configGeneration;
  const retryPlanned = !cancelled && !response.ok && !response.rateLimited && !response.permanent && attempt < 2;
  const code = response.ok ? 'SUCCESS' : response.rateLimited ? 'RATE_LIMITED' : response.permanent ? 'PERMANENT_FAILURE' : 'REQUEST_FAILED';
  const label = response.ok ? '✓ Telegram 重试成功' : response.rateLimited ? '⚠ Telegram 限流，投递顺延'
    : cancelled ? '⚠ Telegram 请求失败，后续投递已取消' : retryPlanned ? '↻ Telegram 请求失败，等待重试' : '✗ Telegram 本轮投递失败';
  state.log(`${label} ${JSON.stringify({ event: 'telegram_attempt', source: sourceKey(acct), tweetId: tweet.id,
    target: route.destination.slice(0, 12), part: index + 1, attempt: attempt + 1, code,
    elapsedMs: Math.max(0, Math.round(elapsedMs)), retryPlanned, cancelled,
    ...(retryPlanned ? { retryAfterMs: 2000 } : Number.isFinite(retryAfterMs) ? { retryAfterMs } : {}) })}`);
}
function digestParts(acct, tweets, summary = '') {
  // The deterministic digest always includes one bounded excerpt and link per
  // member, even when AI is unavailable. Full originals remain in the queue.
  const text = `${sourceLabel(acct)} · ${tweets.length} 条资讯汇总\n\n${summary}` + tweets.map((tweet, index) => {
    let excerpt = tweet.text.slice(0, 600);
    if (/[\uD800-\uDBFF]$/.test(excerpt)) excerpt = excerpt.slice(0, -1);
    if (excerpt.length < tweet.text.length) excerpt += '…';
    return `${index + 1}. ${tweet.author_username ? '@' + tweet.author_username + ' ' : ''}${excerpt}\n${tweet.url || 'https://x.com/i/status/' + tweet.id}`;
  }).join('\n\n');
  return tg.splitText(text).map((text) => ({ kind: 'text', text }));
}
async function routedParts(acct, cfg, secrets, generation, tweets, digest, destination) {
  if (digest) {
    let summary = '';
    if (typeof translation.summarizeTweets === 'function') {
      const result = await observedAi(acct, tweets, cfg, secrets, generation, { summary: true, destination });
      if (result.ok) summary = `AI 摘要（请以原文为准）：\n${result.text}\n\n`;
    }
    return digestParts(acct, tweets, summary);
  }
  const tweet = tweets[0];
  const presentation = await enrichForDelivery(tweet, cfg, secrets, generation);
  if (!activeDelivery(generation, secrets)) return null;
  let translatedText = '';
  const result = await observedAi(acct, [presentation], cfg, secrets, generation, { destination });
  if (result?.ok) translatedText = result.text;
  return typeof tg.planTweet === 'function'
    ? tg.planTweet(presentation, tweet.author_username || acct.username || sourceLabel(acct), translatedText, { media_mode: cfg.media_mode || 'links' })
    : [{ kind: 'text', text: tg.formatTweet(presentation, tweet.author_username || acct.username, translatedText) }];
}
async function deliverRouted(acct, cfg, secrets, generation, blockedTargets, preparedOnly) {
  const key = sourceKey(acct), record = delivery.get(key);
  if (!activeDelivery(generation, secrets)) return 'blocked';
  const candidates = new Map();
  for (const tweet of record.pending) for (const route of tweet.routes || []) {
    if (!route.done && !blockedTargets.has(route.destination) && !candidates.has(route.destination)) candidates.set(route.destination, { tweet, route });
  }
  let progressed = false;
  for (const { tweet, route } of candidates.values()) {
    if (preparedOnly && !route.delivery) continue;
    const schedule = policy.deliverySchedule(acct, cfg, tweet.capturedAt);
    if (!schedule.due) { blockedTargets.add(route.destination); continue; }
    // Destinations are frozen in the captured record. Credential rotation must
    // never send an old queue with an unrelated bot identity.
    if (policy.destination(route, secrets) !== route.destination) {
      const emptyBinding = policy.destination(route, { tg_bot_token: '' }) === route.destination;
      delivery.routeError(key, tweet.id, route.destination, emptyBinding
        ? '消息入队时没有 Bot。请暂停监控，在消息中心点击恢复投递以绑定当前 Bot 和原目标'
        : 'Bot 已变更；恢复原 Bot 后可继续该目标');
      blockedTargets.add(route.destination); continue;
    }
    if (!activeDelivery(generation, secrets)) return 'blocked';
    let plan = route.delivery;
    if (!plan) {
      let members = [tweet];
      if (schedule.digest) members = record.pending.filter((item) => {
        const target = item.routes?.find((r) => !r.done && r.destination === route.destination && !r.delivery);
        const timing = policy.deliverySchedule(acct, cfg, item.capturedAt || 0);
        return target && timing.due && timing.bucket === schedule.bucket;
      }).slice(0, cfg.automation.digest.max_items);
      if (schedule.digest) {
        while (members.length > 1 && !delivery.fitsDigest(members.map((item) => item.id), route.destination, digestParts(acct, members))) {
          members = members.slice(0, Math.ceil(members.length / 2));
        }
      }
      let parts = await routedParts(acct, cfg, secrets, generation, members, schedule.digest, route.destination);
      if (!parts || !activeDelivery(generation, secrets)) return 'blocked';
      // Concurrent acquisition or the optional AI preamble can increase the
      // cost since selection. Keep the links and excerpts, and only summarize once.
      if (schedule.digest && !delivery.fitsDigest(members.map((item) => item.id), route.destination, parts)) {
        parts = digestParts(acct, members);
        while (members.length > 1 && !delivery.fitsDigest(members.map((item) => item.id), route.destination, parts)) {
          members = members.slice(0, Math.ceil(members.length / 2));
          parts = digestParts(acct, members);
        }
      }
      plan = delivery.prepareRoutes(key, members.map((item) => item.id), route.destination, parts);
    }
    let failed = false;
    for (let index = plan.next; index < plan.parts.length; index++) {
      let response;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!activeDelivery(generation, secrets)) return 'blocked';
        // A frozen plan may span a quiet-hours boundary, including while an AI
        // request or a retry delay is in progress. Only new IO is deferred;
        // successful in-flight parts are still acknowledged below.
        if (!policy.deliverySchedule(acct, cfg, tweet.capturedAt).due) return 'blocked';
        if (!delivery.ready()) throw new Error('待发送队列仍有未落盘事务');
        const attemptStarted = performance.now();
        response = typeof tg.sendTweetPart === 'function'
          ? await tg.sendTweetPart({ botToken: secrets.tg_bot_token, chatId: route.chat_id, threadId: route.thread_id, part: plan.parts[index] })
          : await tg.sendMessage({ botToken: secrets.tg_bot_token, chatId: route.chat_id, threadId: route.thread_id, text: plan.parts[index].text });
        if (response.ok) {
          logRoutedAttempt(acct, tweet, route, index, attempt, response, performance.now() - attemptStarted, generation);
          break;
        }
        if (response.rateLimited) {
          const retryAfterMs = setTelegramBackoff(secrets.tg_bot_token, response.retryAfter);
          logRoutedAttempt(acct, tweet, route, index, attempt, response, performance.now() - attemptStarted, generation, retryAfterMs);
          break;
        }
        logRoutedAttempt(acct, tweet, route, index, attempt, response, performance.now() - attemptStarted, generation);
        if (response.permanent || attempt === 2) break;
        await sleep(2000);
      }
      if (response.ok) delivery.acknowledgeRoutePart(key, tweet.id, route.destination, index);
      else {
        delivery.routeError(key, tweet.id, route.destination, redact(response.description || '发送失败', secrets));
        observeAlert(`delivery:${key}`, { active: true, kind: 'delivery' }, cfg);
        blockedTargets.add(route.destination); failed = true; break;
      }
    }
    if (!failed) {
      delivery.completeRoute(key, tweet.id, route.destination);
      progressed = true;
    }
  }
  const remaining = delivery.get(key)?.pending || [];
  const pendingIds = new Set(remaining.map((item) => item.id));
  const completed = record.pending.filter((item) => !pendingIds.has(item.id));
  if (completed.length) {
    if (!remaining.some((item) => item.routes?.some((route) => route.error))) observeAlert(`delivery:${key}`, { active: false, kind: 'delivery' }, cfg);
    for (const item of completed) state.addPush(key, item);
    state.setAccount(key, { lastPushed: (state.getStatus().accounts[key]?.lastPushed || 0) + completed.length });
    state.log(`✓ 推送 ${sourceLabel(acct)}: ${completed.map((item) => item.id).join(', ')}`);
    await sleep(500);
  }
  return { progressed, completed: completed.length };
}

async function deliverOne(acct, cfg, secrets, generation, blockedTargets, preparedOnly) {
  const key = sourceKey(acct);
  const label = sourceLabel(acct);
  const record = delivery.get(key);
  if (!record?.pending.length) return 'empty';
  if (record.pending[0].routes) return deliverRouted(acct, cfg, secrets, generation, blockedTargets, preparedOnly);
  if (preparedOnly && !record.pending[0].delivery) return 'blocked';
  const schedule = policy.deliverySchedule(acct, cfg, record.pending[0].capturedAt || 0);
  if (!schedule.due) return 'blocked';
  if (record.destination !== destinationKey(cfg, secrets)) return 'blocked';
  if (pausedNow || generation !== configGeneration) return 'blocked';
  if (!delivery.ready()) throw new Error('待发送队列仍有未落盘事务，已停止推送');
  if (backoffActive(secrets.tg_bot_token)) return 'blocked';
  const tweet = record.pending[0];
  let plan = tweet.delivery;
  if (!plan) {
    const presentation = await enrichForDelivery(tweet, cfg, secrets, generation);
    if (pausedNow || generation !== configGeneration) return 'blocked';
    let translatedText = '';
    if (cfg.ai_translation_enabled === true) {
      const heartbeat = setInterval(() => state.setStatus({ lastTickAt: Date.now() }), 5000);
      heartbeat.unref?.();
      let translated;
      try { translated = await observedAi(acct, [presentation], cfg, secrets, generation, { recoverException: true, destination: record.destination }); }
      finally { clearInterval(heartbeat); }
      if (pausedNow || generation !== configGeneration) return 'blocked';
      if (translated?.ok && typeof translated.text === 'string' && translated.text.trim()) translatedText = translated.text;
    } else await observedAi(acct, [presentation], cfg, secrets, generation, { recoverException: true, destination: record.destination });
    if (pausedNow || generation !== configGeneration) return 'blocked';
    const author = tweet.author_username || acct.username || label;
    const parts = typeof tg.planTweet === 'function'
      ? tg.planTweet(presentation, author, translatedText, { media_mode: cfg.media_mode || 'links' })
      : [{ kind: 'text', text: tg.formatTweet(presentation, author, translatedText) }];
    plan = delivery.prepareDelivery ? delivery.prepareDelivery(key, tweet.id, parts) : { parts, next: 0 };
  }
  for (let index = plan.next; index < plan.parts.length; index++) {
    let sent = false;
    let sendError = '发送失败';
    for (let attempt = 0; attempt < 3; attempt++) {
      if (pausedNow || generation !== configGeneration || backoffActive(secrets.tg_bot_token)) return 'blocked';
      if (!policy.deliverySchedule(acct, cfg, tweet.capturedAt || 0).due) return 'blocked';
      if (!delivery.ready()) throw new Error('待发送队列仍有未落盘事务，已停止推送');
      const response = typeof tg.sendTweetPart === 'function'
        ? await tg.sendTweetPart({ botToken: secrets.tg_bot_token, chatId: cfg.tg_chat_id, part: plan.parts[index] })
        : await tg.sendMessage({ botToken: secrets.tg_bot_token, chatId: cfg.tg_chat_id, text: plan.parts[index].text });
      if (response.ok) {
        // Confirm an in-flight successful request even if pause/config changed
        // during the await; never repeat a confirmed part on the next attempt.
        delivery.acknowledgePart?.(key, tweet.id, index);
        sent = true;
        break;
      }
      sendError = redact(response.description || '发送失败', secrets);
      if (response.rateLimited) {
        const wait = setTelegramBackoff(secrets.tg_bot_token, response.retryAfter);
        sendError = `Telegram 限流，推送顺延 ${Math.round(wait / 1000)}s`;
        state.log(`⏸ ${sendError}`);
        break;
      }
      if (pausedNow || generation !== configGeneration || response.permanent || attempt === 2) break;
      if (backoffActive(secrets.tg_bot_token)) break;
      state.log(`↻ 重试 ${label}: ${tweet.id}（2s 后）`);
      await sleep(2000);
    }
    if (!sent) {
      state.log(`✗ 推送失败 ${label}: ${tweet.id}（${sendError}）`);
      if (!pausedNow && generation === configGeneration) state.setAccount(key, { ok: false, lastError: `Telegram 推送失败：${sendError}` });
      return 'blocked';
    }
  }
  delivery.acknowledge(key, tweet.id, []);
  if (!pausedNow && generation === configGeneration) {
    state.addPush(key, tweet);
    state.setAccount(key, { lastPushed: (state.getStatus().accounts[key]?.lastPushed || 0) + 1 });
  }
  state.log(`✓ 推送 ${label}: ${tweet.id}`);
  await sleep(500);
  return 'sent';
}

function launchDelivery(cfg, secrets, generation, { preparedOnly = false } = {}) {
  if (pausedNow || runtime.blocked('delivery')) return deliveryFlight;
  if (deliveryFlight) {
    // Acquisition can finish while a prepared part is awaiting Telegram. Let
    // that same flight start preparing remaining items after it returns.
    if (!preparedOnly && deliveryJob?.generation === generation && deliveryJob.preparedOnly) {
      deliveryJob.preparedOnly = false;
      deliveryJob.preparationPending = true;
    }
    return deliveryFlight;
  }
  if (preparedOnly && !cfg.accounts.some((acct) => delivery.get(sourceKey(acct))?.pending.some((tweet) =>
    tweet.delivery || tweet.routes?.some((route) => !route.done && route.delivery)))) return null;
  const job = deliveryJob = { generation, preparedOnly, preparationPending: false };
  const accounts = cfg.accounts;
  const start = deliveryOffset++ % Math.max(1, accounts.length);
  const ordered = accounts.slice(start).concat(accounts.slice(0, start));
  const counts = new Map();
  const stopped = new Set();
  const blockedTargets = new Map();
  deliveryFlight = (async () => {
    for (let round = 0; round < MAX_DELIVERIES_PER_CHECK; round++) {
      const beganPreparedOnly = job.preparedOnly;
      if (!beganPreparedOnly) job.preparationPending = false;
      let progress = false;
      for (const acct of ordered) {
        if (pausedNow || generation !== configGeneration) return;
        const key = sourceKey(acct);
        if (stopped.has(key)) continue;
        let result;
        if (!blockedTargets.has(key)) blockedTargets.set(key, new Set());
        try { result = await deliverOne(acct, cfg, secrets, generation, blockedTargets.get(key), job.preparedOnly); }
        catch (error) {
          if (!pausedNow && generation === configGeneration) state.setAccount(key, {
            ok: false, lastError: redact(error.message || '投递状态保存失败', secrets),
          });
          if (error.code === 'OUTBOX_FULL' && delivery.ready()) {
            stopped.add(key);
            state.log(`✗ ${sourceLabel(acct)} 投递计划容量不足，已保留队列`);
            continue;
          }
          throw error;
        }
        if (result && typeof result === 'object') {
          if (result.progressed) progress = true; else stopped.add(key);
          if (result.completed) counts.set(key, (counts.get(key) || 0) + result.completed);
        } else if (result === 'sent') { progress = true; counts.set(key, (counts.get(key) || 0) + 1); }
        else if (result === 'blocked') stopped.add(key);
      }
      if (beganPreparedOnly && !job.preparedOnly) {
        // Items skipped only because they needed preparation become eligible
        // when collection ends; keep the original fairness and per-target FIFO.
        stopped.clear(); blockedTargets.clear(); progress = true;
      }
      if (!progress) break;
    }
    if (cfg.automation) {
      try {
        await alerts.dispatch(cfg, secrets, async (request) => {
          const result = await tg.sendMessage(request);
          if (result.rateLimited) setTelegramBackoff(secrets.tg_bot_token, result.retryAfter);
          return result;
        }, () => activeDelivery(generation, secrets));
      } catch { reportAlertFailure(); }
    }
  })().catch((error) => {
    state.log(`投递调度异常：${redact(error.message || '队列状态异常', secrets)}`);
    if (!delivery.ready()) state.setStatus({ running: false, lastTickAt: null });
  }).finally(() => {
    for (const [key, n] of counts) state.pushHistory(key, n);
    deliveryFlight = null;
    deliveryJob = null;
    // Promotion can arrive after the last queue round, while alerts are in
    // flight. Do not lose that request just because the old task is finishing.
    if (job.preparationPending && generation === configGeneration && !pausedNow) launchDelivery(cfg, secrets, generation);
  });
  return deliveryFlight;
}

async function tick({ waitForDelivery = true } = {}) {
  const blocked = runtime.blocked('scheduling');
  if (blocked) { state.setStatus({ running: false, lastTickAt: null, runtime: runtime.status() }); return; }
  if (controlPending) { state.setStatus({ running: false, lastTickAt: null, paused: true, controlPending: true }); return; }
  if (tickBusy) return;
  tickBusy = true;
  try {
    let cfg;
    let secrets;
    try {
      cfg = cfgmod.getConfig();
      observeConfigPresence(cfg);
      secrets = cfgmod.getSecrets();
      if (cfg.automation) delivery.configureHistory(cfg.automation);
      delivery.flush();
      if (cfg.persisted !== false) {
        // An old delivery may still be acknowledging an in-flight send. Defer
        // removal until it has finished; generation cancellation blocks new IO.
        if (!deliveryFlight) {
          const activeKeys = new Set(cfg.accounts.map(sourceKey));
          delivery.prune(activeKeys);
          if (!xBusy) collector.pruneCatchups?.(activeKeys);
        }
        delivery.initialize();
        if (secrets.tg_bot_token) {
          const searchTargets = new Map(cfg.accounts.filter((acct) => acct.source_type === 'search').map((acct) =>
            [sourceKey(acct), policy.resolveTargets(acct, cfg).map((target) => policy.destination(target, secrets))]));
          delivery.configureSearchDestinations(searchTargets, emptyTimelineWatermark(Date.now()));
        }
      }
    } catch (error) { configGeneration++; state.setStatus({ running: false, lastTickAt: null }); throw error; }
    state.setStatus({ running: true, lastTickAt: Date.now(), configRevision: cfg.revision });
    const generation = configGeneration;
    pausedNow = !!cfg.paused;
    state.setStatus({ paused: pausedNow });
    const active = cfg.accounts.map(sourceKey);
    const activeSet = new Set(active);
    for (const key of Object.keys(lastCheck)) if (!activeSet.has(key)) delete lastCheck[key];
    state.pruneAccounts(active);
    if (!pausedNow) {
      // Queued plans do not need X and must not wait for the first slow source.
      // New optional detail requests wait until acquisition releases X instead
      // of making the following source fail with COLLECTOR_BUSY.
      launchDelivery(cfg, secrets, generation, { preparedOnly: true });
      const now = Date.now();
      const due = cfg.accounts.filter((acct) => {
        const previous = lastCheck[sourceKey(acct)];
        return previous == null || now < previous || now - previous >= acct.check_interval * 1000;
      });
      for (const acct of due) {
        if (pausedNow || generation !== configGeneration) break;
        const key = sourceKey(acct);
        const startedAt = Date.now();
        lastCheck[key] = startedAt;
        try { await checkAccount(acct, cfg, secrets, startedAt, generation); }
        catch (error) {
          const detail = redact(error.message || '采集异常', secrets);
          state.log(`检查 ${sourceLabel(acct)} 异常：${detail}`);
          if (!pausedNow && generation === configGeneration) {
            state.setAccount(key, { checking: false, ok: false, lastCheck: startedAt, lastError: detail });
            if (cfg.automation) observeAlert(`collection:${key}`, { active: true, kind: 'collection' }, cfg);
          }
        }
        if (generation !== configGeneration) delete lastCheck[key];
        if (!pausedNow && generation === configGeneration) {
          launchDelivery(cfg, secrets, generation, { preparedOnly: !!cfg.enrichment_mode && cfg.enrichment_mode !== 'off' });
        }
      }
      if (!pausedNow && generation === configGeneration) launchDelivery(cfg, secrets, generation);
      if (waitForDelivery) while (deliveryFlight) await deliveryFlight;
    }
    if (cfg.automation?.alerts?.enabled && !pausedNow && generation === configGeneration) {
      const queues = cfg.accounts.map(sourceKey).map((key) => [key, delivery.get(key)?.pending || []]);
      try { alerts.observeBacklogs(queues, cfg); }
      catch { reportAlertFailure(); }
    }
    publishDiagnostics(cfg, secrets);
    state.setStatus(delivery.ready() ? { lastTickAt: Date.now() } : { running: false, lastTickAt: null });
  } finally { tickBusy = false; }
}

async function loop() {
  try { await tick({ waitForDelivery: false }); }
  catch (e) {
    // DATA_CORRUPT 消息只包含固定文件名，直接告知面板；其他异常仍必须经凭据脱敏。
    const detail = e && e.code === 'DATA_CORRUPT' ? e.message : safeRedact((e && e.message) || e);
    state.log(`tick 异常：${detail}`);
  }
  finally { setTimeout(loop, TICK_MS); } // 无论如何都排下一轮，杜绝调度永久停摆
}

function start() {
  const blocked = runtime.blocked('scheduling');
  if (blocked) {
    state.setStatus({ running: false, lastTickAt: null, runtime: runtime.status() });
    state.log(blocked.message);
    return;
  }
  if (running) return;
  running = true;
  let revision = 0;
  try {
    const cfg = cfgmod.getConfig();
    observeConfigPresence(cfg);
    revision = cfg.revision;
  }
  catch (e) { state.log(`配置读取失败，监控将保持停止：${(e && e.message) || e}`); }
  state.setStatus({ running: true, startedAt: Date.now(), configRevision: revision });
  state.log('监控服务已启动');
  loop();
}

// —— 供面板即时调用的测试 ——
async function testCollector(requested) {
  const blocked = runtime.blocked('collection');
  if (blocked) return blocked;
  const cfg = cfgmod.getConfig();
  const secrets = cfgmod.getSecrets();
  const name = typeof requested === 'string' ? requested.trim().replace(/^@/, '') : '';
  const key = name.toLowerCase();
  const acct = cfg.accounts.find((a) => sourceKey(a) === key)
    || cfg.accounts.find((a) => a.username?.toLowerCase() === key)
    || (!name ? cfg.accounts[0] : null) || { username: name || 'elonmusk' };
  const res = await callX(cfg, secrets, operationFor(acct), (session) => collector.fetchTweets({
    source: acct, username: acct.username, count: 1, catchup: false, ...requestCredentials(session),
  }), { needsProfile: !['list', 'search'].includes(acct.source_type), force: true });
  if (!res.ok) return { ok: false, code: res.code || 'COLLECTION_FAILED', message: redact(res.error || '拉取失败', secrets) };
  if (!res.coverage?.complete || (!res.tweets.length && !res.coverage.exhausted)) {
    return { ok: false, code: 'INCOMPLETE_COVERAGE', message: '时间线页面不完整，未保存检查点' };
  }
  const tweets = res.tweets.filter((t) => ownTweet(t, acct));
  const latest = tweets.reduce((a, b) => !a || BigInt(b.id) > BigInt(a.id) ? b : a, null);
  return { ok: true, collector: runtime.status().collector, count: tweets.length, coverage: res.coverage,
    message: latest ? `拉取 ${sourceLabel(acct)} 成功，最新推文：${(latest.text || '').slice(0, 80)}` : `${sourceLabel(acct)} 无推文，但连接正常` };
}
async function testSession(sessionId, username) {
  const blocked = runtime.blocked('collection');
  if (blocked) return blocked;
  const cfg = cfgmod.getConfig();
  const secrets = cfgmod.getSecrets();
  const user = username || cfg.accounts.find((a) => a.username)?.username || 'elonmusk';
  if (typeof user !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(user)) return { ok: false, code: 'INVALID_INPUT', message: '用户名无效' };
  const result = await callX(cfg, secrets, 'UserTweets', (session) => collector.fetchTweets({
    username: user, count: 1, catchup: false, ...requestCredentials(session),
  }), { sessionId, force: true, needsProfile: true });
  return { ok: result.ok, code: result.code, message: result.ok ? 'X 会话真实采集验证成功' : redact(result.error || '验证失败', secrets),
    diagnostics: sessions.diagnostics(cfg, secrets) };
}
async function inspectTweet(id, kind = 'detail') {
  const blocked = runtime.blocked('collection');
  if (blocked) return blocked;
  if (!/^\d{1,32}$/.test(id) || !['detail', 'thread'].includes(kind)) return { ok: false, error: '推文 ID 或查看类型无效' };
  const cfg = cfgmod.getConfig();
  return callX(cfg, cfgmod.getSecrets(), 'TweetDetail', (session) => collector.inspectTweet({ id, kind,
    limit: cfg.enrichment_limit || 2, ...requestCredentials(session) }));
}
async function listMembers(listId) {
  const blocked = runtime.blocked('collection');
  if (blocked) return blocked;
  if (typeof listId !== 'string' || !/^\d{1,32}$/.test(listId)) return { ok: false, error: 'List ID 无效' };
  const cfg = cfgmod.getConfig();
  return callX(cfg, cfgmod.getSecrets(), 'ListMembers', (session) => collector.listMembers({ listId, ...requestCredentials(session) }));
}
function resetCatchup(key) {
  const blocked = runtime.blocked('collection');
  if (blocked) return blocked;
  const cfg = cfgmod.getConfig();
  const keys = cfg.accounts.map(sourceKey);
  if (typeof key !== 'string' || (!keys.includes(key) && !(key.startsWith('orphan:') && catchups(cfg)[key]?.status === 'corrupt'))) {
    return { ok: false, code: 'INVALID_INPUT', error: '补采来源不存在' };
  }
  if (xBusy) return { ok: false, code: 'COLLECTOR_BUSY', error: '采集正在进行，请结束后重试' };
  const result = collector.resetCatchup(key, keys);
  if (result?.ok === false) return result;
  delete lastCheck[key];
  publishDiagnostics(cfg, cfgmod.getSecrets());
  return { ok: true, message: '补采过程已重置，旧采集检查点和待发队列已保留，下轮从最新页重新核对缺口' };
}

async function testTelegram() {
  const blocked = runtime.blocked('delivery');
  if (blocked) return blocked;
  const cfg = cfgmod.getConfig();
  const secrets = cfgmod.getSecrets();
  const remaining = backoffActive(secrets.tg_bot_token);
  if (remaining > 0) {
    return { ok: false, message: `Telegram 退避中，请 ${Math.ceil(remaining / 1000)} 秒后再测试` };
  }
  const r = await tg.sendMessage({ botToken: secrets.tg_bot_token, chatId: cfg.tg_chat_id, text: '🐦 Tweet Watcher 测试消息 — 配置正确！' });
  if (r.rateLimited) {
    const wait = setTelegramBackoff(secrets.tg_bot_token, r.retryAfter);
    state.log(`⏸ Telegram 测试触发限流，推送顺延 ${Math.round(wait / 1000)}s`);
  }
  return { ok: r.ok, message: r.ok ? 'Telegram 测试消息已发送' : ('发送失败：' + redact(r.description || '', secrets)) };
}

function getMessages(query) {
  const cfg = cfgmod.getConfig();
  if (cfg.automation) delivery.configureHistory(cfg.automation);
  delivery.flush();
  const result = delivery.messages(query);
  for (const item of result.items) {
    if (!['pending', 'partial'].includes(item.status) || item.reason) continue;
    if (runtime.blocked('delivery')) item.reason = runtime.blocked('delivery').message;
    else if (cfg.paused) item.reason = '监控已暂停；恢复后继续未确认的部分';
    else {
      const source = cfg.accounts.find((source) => sourceKey(source) === item.source);
      if (source) {
        const timing = policy.deliverySchedule(source, cfg, item.at || 0);
        item.reason = timing.due ? '等待投递' : timing.reason === 'quiet-hours' ? '安静时段，结束后继续投递' : '等待本轮定时摘要';
        if (!timing.due) item.nextAt = timing.nextAt;
      }
    }
  }
  return result;
}
function messageAction(key, action, confirmation) {
  const cfg = cfgmod.getConfig();
  if (confirmation !== true || !cfg.paused || deliveryFlight || tickBusy || xBusy) {
    return { ok: false, code: 'QUEUE_BUSY', error: '请先暂停监控，等待在途操作结束，再确认处理消息' };
  }
  if (cfg.automation) delivery.configureHistory(cfg.automation);
  delivery.flush();
  const result = delivery.messageAction(key, action, action === 'retry'
    ? { botToken: cfgmod.getSecrets().tg_bot_token, chatId: cfg.tg_chat_id } : undefined);
  if (result.firstBotBound) state.log(`已确认将空凭据待发消息绑定到已配置 Bot：${key}`);
  return result;
}
function getAlerts() { return alerts.list(); }
function dismissAlert(id) { return alerts.dismiss(id); }

// tick 导出仅作测试/手动触发用；常态调度由 start() 内的 loop 驱动
module.exports = { start, tick, setPaused, configChanged, testCollector, testTelegram, testSession, inspectTweet, listMembers, resetCatchup, getDiagnostics, pendingRemoval, sourceKey, getMessages, messageAction, getAlerts, dismissAlert };
