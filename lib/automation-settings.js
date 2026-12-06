'use strict';

// Public configuration only. Credentials stay in the existing secrets record.
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every((key) => allowed.includes(key));
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
  && value.isWellFormed() && !/[\u0000-\u001f\u007f]/.test(value);
const optional = (value, validate) => value === undefined || validate(value);
const id = (value) => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value)
  && !['default', 'constructor', 'prototype', '__proto__'].includes(value);
const ids = (value) => Array.isArray(value) && value.length <= 20 && value.every(id) && new Set(value).size === value.length;
const clock = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const price = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100000;

function validTimezone(value) {
  if (!text(value, 100)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(0); return true; }
  catch (_) { return false; }
}
function defaults() {
  return {
    history_days: 30, history_limit: 1000, targets: [], groups: [],
    quiet_hours: { enabled: false, start: '22:00', end: '08:00', timezone: 'Asia/Shanghai' },
    digest: { enabled: false, interval_minutes: 60, max_items: 20, ai: false },
    alerts: { enabled: false, target_id: '', failure_threshold: 3, backlog_minutes: 30, cooldown_minutes: 60 },
    ai: { glossary: [], input_price_per_million: 0, output_price_per_million: 0, currency: 'USD' },
  };
}
function validTarget(target) {
  return keys(target, ['id', 'label', 'chat_id', 'thread_id']) && id(target.id)
    && optional(target.label, (value) => text(value, 80))
    && typeof target.chat_id === 'string' && /^-?[1-9]\d{0,31}$/.test(target.chat_id)
    && optional(target.thread_id, (value) => int(value, 1, Number.MAX_SAFE_INTEGER));
}
function validSourcePolicy(source) {
  if (!object(source)) return false;
  return optional(source.group_id, (value) => value === '' || id(value))
    && optional(source.target_ids, ids)
    && optional(source.delivery_mode, (value) => ['instant', 'digest', 'urgent'].includes(value));
}
function validAutomation(value) {
  if (value === undefined) return true;
  if (!keys(value, ['history_days', 'history_limit', 'targets', 'groups', 'quiet_hours', 'digest', 'alerts', 'ai'])
      || !optional(value.history_days, (v) => int(v, 1, 365))
      || !optional(value.history_limit, (v) => int(v, 100, 5000))) return false;
  const targets = value.targets === undefined ? [] : value.targets;
  if (!Array.isArray(targets) || targets.length > 20 || !targets.every(validTarget)
      || new Set(targets.map((v) => v.id)).size !== targets.length) return false;
  const targetIds = new Set(targets.map((v) => v.id));
  const groups = value.groups === undefined ? [] : value.groups;
  if (!Array.isArray(groups) || groups.length > 50 || new Set(groups.map((v) => v?.id)).size !== groups.length
      || !groups.every((group) => keys(group, ['id', 'label', 'target_ids']) && id(group.id)
        && optional(group.label, (v) => text(v, 80)) && optional(group.target_ids, ids)
        && (group.target_ids || []).every((v) => targetIds.has(v)))) return false;
  const quiet = value.quiet_hours;
  if (quiet !== undefined && (!keys(quiet, ['enabled', 'start', 'end', 'timezone'])
      || !optional(quiet.enabled, (v) => typeof v === 'boolean')
      || !optional(quiet.start, clock) || !optional(quiet.end, clock)
      || !optional(quiet.timezone, validTimezone)
      || (quiet.enabled === true && (quiet.start ?? '22:00') === (quiet.end ?? '08:00')))) return false;
  const digest = value.digest;
  if (digest !== undefined && (!keys(digest, ['enabled', 'interval_minutes', 'max_items', 'ai'])
      || !optional(digest.enabled, (v) => typeof v === 'boolean')
      || !optional(digest.ai, (v) => typeof v === 'boolean')
      || !optional(digest.interval_minutes, (v) => int(v, 5, 1440))
      || !optional(digest.max_items, (v) => int(v, 2, 50)))) return false;
  const alerts = value.alerts;
  if (alerts !== undefined && (!keys(alerts, ['enabled', 'target_id', 'failure_threshold', 'backlog_minutes', 'cooldown_minutes'])
      || !optional(alerts.enabled, (v) => typeof v === 'boolean')
      || !optional(alerts.target_id, (v) => v === '' || targetIds.has(v))
      || !optional(alerts.failure_threshold, (v) => int(v, 1, 100))
      || !optional(alerts.backlog_minutes, (v) => int(v, 1, 10080))
      || !optional(alerts.cooldown_minutes, (v) => int(v, 1, 10080)))) return false;
  const ai = value.ai;
  if (ai !== undefined && (!keys(ai, ['glossary', 'input_price_per_million', 'output_price_per_million', 'currency'])
      || !optional(ai.input_price_per_million, price) || !optional(ai.output_price_per_million, price)
      || !optional(ai.currency, (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v))
      || !optional(ai.glossary, (v) => Array.isArray(v) && v.length <= 100
        && v.every((entry) => keys(entry, ['source', 'target']) && text(entry.source, 100) && text(entry.target, 200))
        && new Set(v.map((entry) => entry.source.trim())).size === v.length))) return false;
  return true;
}
function normalizeAutomation(value) {
  if (!validAutomation(value)) throw new TypeError('自动化配置无效');
  const input = value || {};
  const base = defaults();
  return {
    history_days: input.history_days ?? base.history_days, history_limit: input.history_limit ?? base.history_limit,
    targets: (input.targets || []).map((target) => ({ ...target, label: (target.label || target.id).trim() })),
    groups: (input.groups || []).map((group) => ({ id: group.id, label: (group.label || group.id).trim(), target_ids: [...(group.target_ids || [])] })),
    quiet_hours: { ...base.quiet_hours, ...input.quiet_hours }, digest: { ...base.digest, ...input.digest },
    alerts: { ...base.alerts, ...input.alerts },
    ai: { ...base.ai, ...input.ai, glossary: (input.ai?.glossary || []).map((entry) => ({ source: entry.source.trim(), target: entry.target.trim() })) },
  };
}
function validAutomationConfig(cfg) {
  if (!object(cfg) || !validAutomation(cfg.automation)) return false;
  const automation = cfg.automation || {};
  const targets = new Set((automation.targets || []).map((target) => target.id));
  const groups = new Set((automation.groups || []).map((group) => group.id));
  if (cfg.accounts !== undefined && (!Array.isArray(cfg.accounts) || !cfg.accounts.every((entry) => {
    const source = typeof entry === 'string' ? {} : entry;
    return validSourcePolicy(source) && (!source.group_id || groups.has(source.group_id))
      && (source.target_ids || []).every((target) => targets.has(target));
  }))) return false;
  return true;
}

module.exports = { defaults, normalizeAutomation, validAutomation, validAutomationConfig, validSourcePolicy, validTarget, validTimezone };
