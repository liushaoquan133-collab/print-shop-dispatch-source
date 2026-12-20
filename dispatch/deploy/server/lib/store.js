// store.js —— 极简 JSON 文件存储（零依赖）
// 数据保存在 data/dispatch.json；内存缓存 + 防抖落盘
'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DISPATCH_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'dispatch.json');

const DEFAULT_ADMINS = [
  { id: 'a1', username: process.env.DISPATCH_ADMIN_USER || 'admin', password: process.env.DISPATCH_ADMIN_PASSWORD || '123456', name: '老板' },
  { id: 'a2', username: 'admin2', password: process.env.DISPATCH_ADMIN2_PASSWORD || 'QAZwsx123456', name: '老板2' },
];
const DEFAULT_RIDERS = [
  { id: 'r1', username: 'rider1', password: process.env.DISPATCH_RIDER_PASSWORD || '123456', name: '派送员小张' },
  { id: 'r2', username: 'rider2', password: process.env.DISPATCH_RIDER_PASSWORD || '123456', name: '派送员小李' },
];

let db = null;
let saveTimer = null;

function now() { return new Date().toISOString(); }

function load() {
  if (db) return db;
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    db = JSON.parse(raw);
    let changed = false;
    if (!Array.isArray(db.admins)) { db.admins = []; changed = true; }
    for (const admin of DEFAULT_ADMINS) {
      const existing = db.admins.find(a => a.username === admin.username);
      if (!existing) {
        db.admins.push({ ...admin });
        changed = true;
      } else if (admin.id === 'a2' && (existing.id !== admin.id || existing.password !== admin.password || existing.name !== admin.name)) {
        Object.assign(existing, admin);
        changed = true;
      }
    }
    if (!Array.isArray(db.financeRecords)) {
      db.financeRecords = [];
      changed = true;
    }
    if (changed) saveNow();
    console.log('[store] 已加载数据文件: ' + DATA_FILE);
  } catch (e) {
    db = {
      version: 1,
      admins: DEFAULT_ADMINS.map(a => ({ ...a })),
      riders: DEFAULT_RIDERS.map(r => ({ ...r, online: false, lastSeenAt: null })),
      orders: [],
      financeRecords: [],
      seq: { order: 0 },
    };
    saveNow();
    console.log('[store] 首次运行，已创建默认账号（admin/123456、admin2/QAZwsx123456、rider1/123456）');
  }
  return db;
}

// 防抖落盘（500ms），避免频繁写盘
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 500);
}

function saveNow() {
  if (!db) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function nextOrderNo() {
  const d = db || load();
  d.seq.order += 1;
  const dt = new Date();
  const ymd = dt.getFullYear().toString() + String(dt.getMonth() + 1).padStart(2, '0') + String(dt.getDate()).padStart(2, '0');
  return 'DD' + ymd + String(d.seq.order).padStart(4, '0');
}

module.exports = { load, save, saveNow, nextOrderNo, now };
