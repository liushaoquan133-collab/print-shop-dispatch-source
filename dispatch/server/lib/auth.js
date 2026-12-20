// auth.js —— 极简账号鉴权（MVP：token 存内存，重启后需重新登录）
'use strict';
const crypto = require('crypto');
const store = require('./store');

const tokens = new Map(); // token -> { role, id, name, expireAt }
const TOKEN_TTL = 7 * 24 * 3600 * 1000; // 7 天

function login(username, password, role) {
  const db = store.load();
  if (role === 'admin') {
    const u = db.admins.find(a => a.username === username && a.password === password);
    if (!u) return null;
    return issueToken('admin', u.id, u.name, u.username);
  }
  if (role === 'rider') {
    const u = db.riders.find(r => r.username === username && r.password === password);
    if (!u) return null;
    u.online = true;
    u.lastSeenAt = store.now();
    store.save();
    return issueToken('rider', u.id, u.name, u.username);
  }
  return null;
}

function issueToken(role, id, name, username) {
  const token = crypto.randomBytes(24).toString('hex');
  tokens.set(token, { role, id, name, username, expireAt: Date.now() + TOKEN_TTL });
  return { token, role, id, name, username, isPrimary: role === 'admin' && id === 'a1' };
}

function verify(token) {
  const t = tokens.get(token);
  if (!t) return null;
  if (Date.now() > t.expireAt) { tokens.delete(token); return null; }
  return t;
}

function logout(token) {
  if (token) tokens.delete(token);
}

function riderInfo(riderId) {
  const db = store.load();
  return db.riders.find(r => r.id === riderId) || null;
}

module.exports = { login, verify, logout, riderInfo };
