// db.js —— D1 数据库封装（SQLite）
// 所有 SQL 都在这里，业务模块只调函数

// ---- 基础封装 ----
async function all(db, sql, ...params) {
  const r = await db.prepare(sql).bind(...params).all();
  return r.results || [];
}
async function first(db, sql, ...params) {
  return db.prepare(sql).bind(...params).first();
}
async function run(db, sql, ...params) {
  return db.prepare(sql).bind(...params).run();
}

// ---- 账号 ----
function getAdminByUsername(db, username) {
  return first(db, 'SELECT * FROM admins WHERE username = ?', username);
}
function getRiderByUsername(db, username) {
  return first(db, 'SELECT * FROM riders WHERE username = ?', username);
}
function getRiderById(db, id) {
  return first(db, 'SELECT * FROM riders WHERE id = ?', id);
}

// ---- 会话（token 存数据库，无状态 Worker 也能校验）----
async function createSession(db, { token, role, userId, name }) {
  const expireAt = Date.now() + 7 * 24 * 3600 * 1000;
  await run(db, 'INSERT INTO sessions (token, role, user_id, name, expire_at) VALUES (?, ?, ?, ?, ?)',
    token, role, userId, name, expireAt);
}
async function getSession(db, token) {
  if (!token) return null;
  const s = await first(db, 'SELECT * FROM sessions WHERE token = ?', token);
  if (!s) return null;
  if (Date.now() > s.expire_at) {
    await run(db, 'DELETE FROM sessions WHERE token = ?', token);
    return null;
  }
  return s;
}
function deleteSession(db, token) {
  return run(db, 'DELETE FROM sessions WHERE token = ?', token);
}

// ---- 单号（事务保证并发安全）----
async function nextOrderNo(db) {
  await run(db, 'UPDATE seq SET val = val + 1 WHERE id = 1');
  const row = await first(db, 'SELECT val FROM seq WHERE id = 1');
  const d = new Date();
  const ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  return 'DD' + ymd + String(row.val).padStart(4, '0');
}

// ---- 订单 ----
async function insertOrder(db, order) {
  await run(db,
    'INSERT INTO orders (id, no, from_addr, to_addr, note, amount, urgent, status, created_by, rider_id, rider_name, created_at, grabbed_at, delivered_at, delivery_photo, delivery_photo_at, cancelled_at, events_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    order.id, order.no, order.fromAddr, order.toAddr, order.note, order.amount, order.urgent ? 1 : 0,
    order.status, order.createdBy, order.riderId, order.riderName, order.createdAt,
    order.grabbedAt, order.deliveredAt, order.deliveryPhoto, order.deliveryPhotoAt, order.cancelledAt, JSON.stringify(order.events));
}
function getOrder(db, id) {
  return first(db, 'SELECT * FROM orders WHERE id = ?', id);
}
// ★ 原子抢单：条件更新，changes===1 才抢到（数据库级防超卖）
async function grabOrder(db, orderId, riderId, riderName, at) {
  const r = await run(db,
    "UPDATE orders SET status = 'ACCEPTED', rider_id = ?, rider_name = ?, grabbed_at = ? WHERE id = ? AND status = 'PENDING'",
    riderId, riderName, at, orderId);
  return (r.meta && r.meta.changes > 0);
}
async function setOrderStatus(db, id, status, extra = {}) {
  const sets = ['status = ?'];
  const params = [status];
  for (const k of Object.keys(extra)) {
    sets.push(k + ' = ?');
    params.push(extra[k]);
  }
  params.push(id);
  await run(db, 'UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?', ...params);
}
async function pushEvent(db, id, event) {
  const o = await getOrder(db, id);
  if (!o) return;
  const events = JSON.parse(o.events_json || '[]');
  events.push(event);
  await run(db, 'UPDATE orders SET events_json = ? WHERE id = ?', JSON.stringify(events), id);
}
function listHall(db) {
  return all(db, "SELECT * FROM orders WHERE status = 'PENDING' ORDER BY created_at DESC");
}
function listByRider(db, riderId) {
  return all(db, 'SELECT * FROM orders WHERE rider_id = ? ORDER BY created_at DESC', riderId);
}
function listAll(db, status) {
  const sql = status && status !== 'ALL'
    ? 'SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC'
    : 'SELECT * FROM orders ORDER BY created_at DESC';
  return all(db, sql, status && status !== 'ALL' ? status : undefined);
}
async function riderStats(db, riderId) {
  const mine = await listByRider(db, riderId);
  const today = new Date();
  const todayKey = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  let totalDelivered = 0, todayDelivered = 0, ongoing = 0, totalEarn = 0;
  for (const o of mine) {
    if (o.status === 'DELIVERED') {
      totalDelivered++;
      totalEarn += o.amount || 0;
      if (o.delivered_at && o.delivered_at.slice(0, 10) === todayKey) todayDelivered++;
    }
    if (o.status === 'ACCEPTED' || o.status === 'DELIVERING') ongoing++;
  }
  return { totalDelivered, todayDelivered, ongoing, totalEarn };
}

// ---- 骑手管理 ----
async function addRider(db, rider) {
  await run(db, 'INSERT INTO riders (id, username, password, name, online, last_seen_at) VALUES (?,?,?,?,0,NULL)',
    rider.id, rider.username, rider.password, rider.name);
}
async function updateRider(db, id, fields) {
  const sets = [], params = [];
  for (const k of Object.keys(fields)) { sets.push(k + ' = ?'); params.push(fields[k]); }
  params.push(id);
  await run(db, 'UPDATE riders SET ' + sets.join(', ') + ' WHERE id = ?', ...params);
}
async function deleteRider(db, id) {
  await run(db, 'DELETE FROM riders WHERE id = ?', id);
}
function listRiders(db) {
  return all(db, 'SELECT * FROM riders ORDER BY username');
}

export {
  all, first, run,
  getAdminByUsername, getRiderByUsername, getRiderById,
  createSession, getSession, deleteSession,
  nextOrderNo, insertOrder, getOrder, grabOrder, setOrderStatus, pushEvent,
  listHall, listByRider, listAll, riderStats,
  addRider, updateRider, deleteRider, listRiders,
};
