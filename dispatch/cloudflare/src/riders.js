// riders.js —— 骑手账号管理（Cloudflare 版）
'use strict';
import * as dbLayer from './db.js';
import * as orders from './orders.js';

function sanitize(s) { return String(s || '').trim(); }

async function add(db, { username, password, name }) {
  username = sanitize(username); name = sanitize(name); password = String(password || '');
  if (!name || !username || !password) return { ok: false, error: '名字、账号、密码都不能为空' };
  if (password.length < 4) return { ok: false, error: '密码至少 4 位' };
  const exist = await dbLayer.getRiderByUsername(db, username);
  if (exist) return { ok: false, error: '账号「' + username + '」已存在' };
  const rider = {
    id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    username, password, name, online: 0, lastSeenAt: null,
  };
  await dbLayer.addRider(db, rider);
  return { ok: true, rider };
}

async function update(db, id, { name, password }) {
  const exist = await dbLayer.getRiderById(db, id);
  if (!exist) return { ok: false, error: '骑手不存在' };
  const fields = {};
  if (name !== undefined) {
    name = sanitize(name);
    if (!name) return { ok: false, error: '名字不能为空' };
    fields.name = name;
  }
  if (password !== undefined) {
    password = String(password);
    if (password.length < 4) return { ok: false, error: '密码至少 4 位' };
    fields.password = password;
  }
  if (Object.keys(fields).length) await dbLayer.updateRider(db, id, fields);
  const fresh = await dbLayer.getRiderById(db, id);
  return { ok: true, rider: fresh };
}

async function remove(db, id) {
  const exist = await dbLayer.getRiderById(db, id);
  if (!exist) return { ok: false, error: '骑手不存在' };
  const busy = await dbLayer.first(db,
    "SELECT COUNT(*) AS c FROM orders WHERE rider_id = ? AND (status = 'ACCEPTED' OR status = 'DELIVERING')", id);
  if (busy && busy.c > 0) return { ok: false, error: '该骑手有进行中的订单，不能删除' };
  await dbLayer.deleteRider(db, id);
  return { ok: true, rider: exist };
}

async function isActive(db, riderId) {
  return !!(await dbLayer.getRiderById(db, riderId));
}

async function list(db) {
  const rows = await dbLayer.listRiders(db);
  const out = [];
  for (const r of rows) {
    out.push({
      id: r.id, name: r.name, username: r.username,
      online: !!r.online, lastSeenAt: r.last_seen_at,
      stats: await orders.riderStats(db, r.id),
    });
  }
  return out;
}

export { add, update, remove, isActive, list };