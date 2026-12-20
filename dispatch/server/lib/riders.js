// riders.js —— 骑手账号管理（老板端：添加 / 修改 / 删除）
'use strict';
const store = require('./store');
const orders = require('./orders');
const finances = require('./finances');
const dutyStore = require('./rider-duty-store');

function sanitize(s) { return String(s || '').trim(); }

function add({ username, password, name }) {
  const db = store.load();
  username = sanitize(username);
  name = sanitize(name);
  password = String(password || '');
  if (!name || !username || !password) return { ok: false, error: '名字、账号、密码都不能为空' };
  if (password.length < 4) return { ok: false, error: '密码至少 4 位' };
  if (db.riders.some(r => r.username === username)) return { ok: false, error: '账号「' + username + '」已存在' };
  const rider = {
    id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    username, password, name, online: false, lastSeenAt: null,
  };
  db.riders.push(rider);
  store.save();
  return { ok: true, rider };
}

function update(id, { name, password }) {
  const db = store.load();
  const r = db.riders.find(x => x.id === id);
  if (!r) return { ok: false, error: '骑手不存在' };
  if (name !== undefined) {
    name = sanitize(name);
    if (!name) return { ok: false, error: '名字不能为空' };
    r.name = name;
  }
  if (password !== undefined) {
    password = String(password);
    if (password.length < 4) return { ok: false, error: '密码至少 4 位' };
    r.password = password;
  }
  store.save();
  return { ok: true, rider: r };
}

function remove(id) {
  const db = store.load();
  const idx = db.riders.findIndex(x => x.id === id);
  if (idx < 0) return { ok: false, error: '骑手不存在' };
  const busy = db.orders.some(o =>
    o.riderId === id && (o.status === orders.STATUS.ACCEPTED || o.status === orders.STATUS.DELIVERING));
  if (busy) return { ok: false, error: '该骑手有进行中的订单，不能删除' };
  const [removed] = db.riders.splice(idx, 1);
  store.save();
  return { ok: true, rider: removed };
}

// 骑手是否仍然存在（删除后其登录 token 立即失效）
function isActive(riderId) {
  return !!store.load().riders.find(r => r.id === riderId);
}

function list() {
  return store.load().riders.map(r => ({
    id: r.id, name: r.name, username: r.username, online: r.online, lastSeenAt: r.lastSeenAt,
    ...dutyStore.get(r.id),
    // 骑手列表对两个老板展示同一份完整统计；老板2的限制只针对写操作。
    stats: finances.walletFor(r.id),
  }));
}

function updateDuty(riderId, body) {
  if (!isActive(riderId)) return { ok: false, code: 404, error: '骑手不存在' };
  return dutyStore.apply(riderId, body && typeof body === 'object' ? body : {});
}

module.exports = { add, update, remove, isActive, list, updateDuty };
