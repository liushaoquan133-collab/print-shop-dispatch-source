// auth.js —— 登录 + 会话（Cloudflare 版）
'use strict';
import * as dbLayer from './db.js';

function newToken() {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
}

async function login(db, username, password, role) {
  username = String(username || '').trim();
  password = String(password || '');
  if (role === 'admin') {
    const u = await dbLayer.getAdminByUsername(db, username);
    if (!u || u.password !== password) return null;
    const token = newToken();
    await dbLayer.createSession(db, { token, role: 'admin', userId: u.id, name: u.name });
    return { token, role: 'admin', id: u.id, name: u.name };
  }
  if (role === 'rider') {
    const u = await dbLayer.getRiderByUsername(db, username);
    if (!u || u.password !== password) return null;
    const token = newToken();
    await dbLayer.createSession(db, { token, role: 'rider', userId: u.id, name: u.name });
    await dbLayer.run(db, 'UPDATE riders SET online = 1, last_seen_at = ? WHERE id = ?', new Date().toISOString(), u.id);
    return { token, role: 'rider', id: u.id, name: u.name };
  }
  return null;
}

async function verify(db, token) {
  if (!token) return null;
  const s = await dbLayer.getSession(db, token);
  if (!s) return null;
  // 骑手被删除后立即失效
  if (s.role === 'rider') {
    const r = await dbLayer.getRiderById(db, s.user_id);
    if (!r) return null;
  }
  return { role: s.role, id: s.user_id, name: s.name };
}

function logout(db, token) {
  return dbLayer.deleteSession(db, token);
}

export { login, verify, logout };