'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { resolveDataDirectory, validateDataDirectory } = require('./data-directory');
const { sourceKey } = require('./collector-source');
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_TASKS = 32;
const MAX_PAGES = 100;
const MAX_POSTS = 1000;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const NAME = /^catchup-[a-f0-9]{64}\.json$/;
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const fileName = (key) => `catchup-${hash(key)}.json`;
function failure(code = 'CATCHUP_CORRUPT') { return Object.assign(new Error('补采状态不可用，原水位未改变'), { code }); }
const validId = (value) => typeof value === 'string' && /^[1-9]\d{0,31}$/.test(value);
const validCheckpoint = (value) => typeof value === 'string' && /^\d{1,32}$/.test(value);
function integrity(value) { const { integrity: _digest, ...data } = value; return hash(JSON.stringify(data)); }

function validate(value, key, checkIntegrity = true) {
  if (!value || value.schema !== 1 || value.sourceKey !== key || sourceKey(value.source) !== key
      || typeof value.binding !== 'string' || !/^[a-f0-9]{64}$/.test(value.binding)
      || !validCheckpoint(value.sinceId) || !validCheckpoint(value.windowStartId)
      || (value.upperId !== null && !validId(value.upperId))
      || (value.sessionId !== null && (typeof value.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value.sessionId)))
      || (value.cursor !== null && value.cursor !== undefined && (typeof value.cursor !== 'string'
        || !value.cursor || value.cursor.length > 4096 || !value.cursor.isWellFormed() || /[\x00-\x1f\x7f]/.test(value.cursor)))
      || !Number.isSafeInteger(value.items) || value.items < 0 || value.items > MAX_POSTS
      || !Array.isArray(value.pages) || !value.pages.length || value.pages.length > MAX_PAGES
      || !Number.isSafeInteger(value.startedAt) || !Number.isSafeInteger(value.updatedAt)
      || value.startedAt < 0 || value.updatedAt < value.startedAt || value.updatedAt > Date.now() + 60000
      || (checkIntegrity && value.integrity !== integrity(value))
      || typeof value.completed !== 'boolean' || Buffer.byteLength(JSON.stringify(value, null, 2)) > MAX_BYTES) throw failure();
  if (value.source.source_type === 'user' && (!validId(value.user?.id)
      || typeof value.user?.username !== 'string' || value.user.username.toLowerCase() !== value.source.username.toLowerCase())) throw failure();
  if (value.userEvidence !== undefined && (value.source.source_type !== 'user'
      || typeof value.userEvidence?.file !== 'string' || !/^evidence-[a-f0-9-]{36}-0\.json$/.test(value.userEvidence.file)
      || typeof value.userEvidence.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.userEvidence.sha256))) throw failure();
  const operation = value.source.source_type === 'user' ? value.source.timeline_mode === 'replies' ? 'replies' : 'timeline' : value.source.source_type;
  for (const page of value.pages) {
    if (!page || !page.data || page.operation !== operation || typeof page.sha256 !== 'string'
        || hash(JSON.stringify(page.data)) !== page.sha256) throw failure();
  }
  return value;
}

function evidencePage(data, operation, evidence, secrets = []) {
  let raw = JSON.stringify(data);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret) raw = raw.split(JSON.stringify(secret).slice(1, -1)).join('[REDACTED]');
  }
  return { data: JSON.parse(raw), operation, sha256: hash(raw), evidence };
}

// Full page evidence is embedded in each bounded, private atomic checkpoint.
// Ordinary evidence retention cannot evict an unfinished catchup's source pages.
function createCatchupStore({ storage = require('./store'), directory = resolveDataDirectory() } = {}) {
  const index = new Map();
  let indexed = false;
  let recheckIndex = 0;
  function entries() {
    if (!validateDataDirectory(directory, { allowMissing: true })) return [];
    return fs.readdirSync(directory).filter((name) => NAME.test(name)).map((name) => {
      const stat = fs.lstatSync(path.join(directory, name), { bigint: true });
      return { name, size: Number(stat.size), usable: stat.isFile() && !(stat.mode & 0o077n),
        stamp: [stat.dev, stat.ino, stat.ctimeNs, stat.size].join(':') };
    });
  }
  function read(name, key) {
    const state = storage.readState(name);
    if (state.status === 'corrupt' && state.error?.code) throw failure('CATCHUP_READ');
    if (state.status !== 'ok' || typeof state.value?.sourceKey !== 'string'
        || fileName(state.value.sourceKey) !== name) throw failure();
    try { return validate(state.value, key ?? state.value.sourceKey); } catch { throw failure(); }
  }
  function load(key) {
    const name = fileName(key);
    if (!validateDataDirectory(directory, { allowMissing: true })) return null;
    try {
      const stat = fs.lstatSync(path.join(directory, name));
      if (!stat.isFile() || (stat.mode & 0o077) || stat.size > MAX_BYTES) throw failure();
    } catch (error) {
      if (error.code === 'ENOENT') { index.delete(name); return null; }
      throw error.code === 'CATCHUP_CORRUPT' ? error : failure('CATCHUP_READ');
    }
    return read(name, key);
  }
  function save(value) {
    value = { ...value, integrity: integrity(value) };
    const name = fileName(value.sourceKey);
    const bytes = Buffer.byteLength(JSON.stringify(value, null, 2));
    if (bytes > MAX_BYTES || value.pages.length > MAX_PAGES) throw failure('CATCHUP_CAPACITY');
    validate(value, value.sourceKey);
    const others = entries().filter((entry) => entry.name !== name);
    if (others.length >= MAX_TASKS || others.reduce((n, entry) => n + entry.size, 0) + bytes > MAX_TOTAL_BYTES) throw failure('CATCHUP_CAPACITY');
    try {
      storage.writeJSON(name, value);
      index.set(name, { summary: summary(value) });
    } catch { index.delete(name); indexed = false; throw failure('CATCHUP_WRITE'); }
  }
  function removeFile(name) {
    try { storage.removeJSON(name); }
    catch (error) { indexed = false; throw error; }
    index.delete(name);
  }
  function remove(key) { removeFile(fileName(key)); }
  function refresh() {
    const files = entries();
    const now = Date.now();
    const recheckName = files[recheckIndex]?.name;
    recheckIndex = files.length ? (recheckIndex + 1) % files.length : 0;
    const present = new Set(files.map((entry) => entry.name));
    for (const name of index.keys()) if (!present.has(name)) index.delete(name);
    for (const { name, size, usable, stamp } of files) {
      const cached = index.get(name);
      if (cached?.stamp === stamp) {
        // Some filesystems give rapid, equal-length in-place rewrites the same
        // timestamp. Recheck at most one stale, otherwise unchanged file per tick.
        if (name !== recheckName || (now >= cached.checkedAt && now - cached.checkedAt < 60000)) continue;
      }
      let info;
      try {
        if (!usable || size > MAX_BYTES) throw failure();
        info = summary(read(name));
      } catch (error) {
        if (!['CATCHUP_CORRUPT', 'CATCHUP_READ'].includes(error.code)) throw error;
        // A damaged document can no longer identify its source. Its filename
        // still binds it to the configured source, or to an explicit orphan reset.
        info = { active: true, status: error.code === 'CATCHUP_READ' ? 'unavailable' : 'corrupt', error: error.message };
      }
      index.set(name, { stamp: info.status === 'unavailable' ? null : stamp, checkedAt: now, summary: info });
    }
    indexed = true;
  }
  function list(activeKeys = []) {
    if (!indexed) refresh();
    const known = new Map(Array.from(activeKeys, (key) => [fileName(key), key]));
    const result = [];
    for (const [name, { summary: info }] of index) {
      const key = info.sourceKey ?? known.get(name) ?? ('orphan:' + name.slice(8, -5));
      result.push([key, { ...info, sourceKey: key }]);
    }
    return Object.fromEntries(result);
  }
  function resetOrphan(key, activeKeys) {
    if (!/^orphan:[a-f0-9]{64}$/.test(key)) throw failure();
    const name = 'catchup-' + key.slice(7) + '.json';
    index.delete(name);
    refresh();
    if (list(activeKeys)[key]?.status !== 'corrupt') throw failure();
    removeFile(name);
  }
  return { load, save, remove, list, refresh, resetOrphan };
}
function summary(value) {
  return { sourceKey: value.sourceKey, sessionId: value.sessionId ?? null, active: true,
    status: value.completed ? 'ready' : 'collecting', pages: value.pages.length,
    items: value.items ?? 0, startedAt: value.startedAt, updatedAt: value.updatedAt };
}
module.exports = { createCatchupStore, evidencePage, summary, MAX_PAGES, MAX_POSTS, MAX_AGE, MAX_BYTES };
