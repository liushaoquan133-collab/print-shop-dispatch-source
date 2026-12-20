// orders.js —— 订单服务：状态机 + 原子抢单（防超卖）
'use strict';
const store = require('./store');
const customer = require('./customer');

// 订单状态机（美团众包模式简化版）：
//   PENDING(待抢) → ACCEPTED(已接单) → DELIVERING(配送中) → DELIVERED(已送达)
//   PENDING / ACCEPTED / DELIVERING → CANCELLED(已取消，撤销本单扣款)
// 跑腿费：发单时没填金额时用的默认价（元）
const DEFAULT_AMOUNT = 3;
const DEFAULT_NORMAL_DELIVERY_MINUTES = 30;
const DEFAULT_URGENT_DELIVERY_MINUTES = 20;
const DEFAULT_LATE_PENALTY = 3;
const MAX_DELIVERY_MINUTES = 24 * 60;
const MAX_DELIVERY_PHOTO_BYTES = 5 * 1024 * 1024;

const STATUS = {
  PENDING: 'PENDING',       // 待抢：出现在骑手接单大厅
  ACCEPTED: 'ACCEPTED',     // 已被骑手抢到
  DELIVERING: 'DELIVERING', // 配送中
  DELIVERED: 'DELIVERED',   // 已送达（终态）
  CANCELLED: 'CANCELLED',   // 已取消（终态）
};
const STATUS_TEXT = {
  PENDING: '待抢单', ACCEPTED: '已接单', DELIVERING: '配送中',
  DELIVERED: '已送达', CANCELLED: '已取消',
};

// 骑手动作 → 订单状态迁移（action 由骑手触发）
const RIDER_ACTIONS = {
  accept:     { from: ['ACCEPTED'],           to: 'ACCEPTED' },   // 抢到后确认接单（抢单本身即接单，此动作保留用于扩展）
  delivering: { from: ['ACCEPTED'],           to: 'DELIVERING' }, // 开始配送
  deliver:    { from: ['DELIVERING'],         to: 'DELIVERED' },  // 送达
};

function parseDeliveryRule(deliveryMinutes, penaltyAmount, urgent) {
  const defaultMinutes = urgent ? DEFAULT_URGENT_DELIVERY_MINUTES : DEFAULT_NORMAL_DELIVERY_MINUTES;
  const minutes = deliveryMinutes === undefined || deliveryMinutes === null || deliveryMinutes === ''
    ? defaultMinutes : Number(deliveryMinutes);
  const penalty = penaltyAmount === undefined || penaltyAmount === null || penaltyAmount === ''
    ? DEFAULT_LATE_PENALTY : Number(penaltyAmount);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_DELIVERY_MINUTES) {
    return { ok: false, error: '配送时限必须是 1～1440 分钟的整数' };
  }
  if (!Number.isFinite(penalty) || penalty < 0 || penalty > 1000) {
    return { ok: false, error: '超时扣款必须是 0～1000 元' };
  }
  return { ok: true, deliveryMinutes: minutes, penaltyAmount: Math.round(penalty * 100) / 100 };
}

function createOrder({ fromAddr, toAddr, note, batchNotes, batchItemCount, amount, urgent, deliveryMinutes, penaltyAmount, adminId, adminName }) {
  const db = store.load();
  const rule = parseDeliveryRule(deliveryMinutes, penaltyAmount, !!urgent);
  if (!rule.ok) return rule;
  const order = {
    id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    no: store.nextOrderNo(),
    fromAddr: (fromAddr || '').trim(),
    toAddr: (toAddr || '').trim(),
    note: (note || '').trim(),
    batchNotes: Array.isArray(batchNotes) ? batchNotes.map(n => String(n || '').trim()).filter(Boolean) : [],
    batchItemCount: Math.max(1, Number(batchItemCount) || 1),
    amount: (Number(amount) > 0 ? Number(amount) : DEFAULT_AMOUNT),
    urgent: !!urgent,
    deliveryMinutes: rule.deliveryMinutes,
    penaltyAmount: rule.penaltyAmount,
    dueAt: null,
    penaltyRecords: [],
    status: STATUS.PENDING,
    createdByAdminId: adminId || 'a1',
    createdBy: adminName || '老板',
    riderId: null,
    riderName: null,
    createdAt: store.now(),
    grabbedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    events: [{ at: store.now(), by: adminName || '老板', action: '发单', detail: '订单创建' }],
  };
  if (!order.fromAddr || !order.toAddr) return { ok: false, error: '取件地址和送达地址不能为空' };
  db.orders.unshift(order);
  store.save();
  return { ok: true, order };
}

function mergeBatchOrders(items) {
  const groups = new Map();
  for (const raw of items) {
    const item = raw || {};
    const toAddr = String(item.toAddr || '').trim();
    const key = toAddr.replace(/\s+/g, '').toLowerCase();
    const rowNotes = Array.isArray(item.batchNotes)
      ? item.batchNotes.map(n => String(n || '').trim()).filter(Boolean)
      : [];
    if (!groups.has(key)) {
      groups.set(key, { ...item, toAddr, batchNotes: rowNotes, batchItemCount: 1 });
      continue;
    }
    const merged = groups.get(key);
    merged.amount = Math.round(((Number(merged.amount) || 0) + (Number(item.amount) || 0)) * 100) / 100;
    merged.batchItemCount += 1;
    merged.batchNotes.push(...rowNotes);
    const extraCommonNote = String(item.note || '').trim();
    if (extraCommonNote && extraCommonNote !== String(merged.note || '').trim()) merged.batchNotes.push(extraCommonNote);
  }
  return Array.from(groups.values());
}

// 批量发单：先逐条校验并创建，任意一条失败时回滚本批次，避免只发布一半。
function createOrdersBatch(items, context) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 200) {
    return { ok: false, error: '批量发单数量必须是 1～200 单' };
  }
  const mergedItems = mergeBatchOrders(items);
  const db = store.load();
  const beforeLength = db.orders.length;
  const beforeSeq = db.seq && db.seq.order;
  const created = [];
  for (let i = 0; i < mergedItems.length; i += 1) {
    const item = mergedItems[i] || {};
    const result = createOrder({ ...item, adminId: context && context.adminId, adminName: context && context.adminName });
    if (!result.ok) {
      db.orders.splice(beforeLength);
      if (db.seq && beforeSeq !== undefined) db.seq.order = beforeSeq;
      store.saveNow();
      return { ok: false, error: '第 ' + (i + 1) + ' 行：' + result.error, index: i };
    }
    created.push(result.order);
  }
  return { ok: true, orders: created, sourceCount: items.length, mergedCount: created.length };
}

// ★ 原子抢单：Node 单线程内同步完成"检查状态→抢占"，期间不 yield，
//   任何并发请求都串行执行，从根本上避免超卖（两人同时抢到同一单）
function grabOrder(orderId, rider, linkedTransaction) {
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.customerOrderId && !linkedTransaction) return customer.transaction(() => grabOrder(orderId, rider, true));
  const blocked = customer.beforeDispatch(order, 'grab');
  if (blocked) return blocked;
  if (order.status === STATUS.PENDING) {
    order.status = STATUS.ACCEPTED;
    order.riderId = rider.id;
    order.riderName = rider.name;
    order.grabbedAt = store.now();
    order.dueAt = new Date(Date.parse(order.grabbedAt) + order.deliveryMinutes * 60 * 1000).toISOString();
    order.events.push({ at: store.now(), by: rider.name, action: '抢单', detail: '骑手抢单成功，须在 ' + order.deliveryMinutes + ' 分钟内送达' });
    customer.onDispatch(order, 'grab');
    store.save();
    return { ok: true, order };
  }
  if (order.status === STATUS.ACCEPTED && order.riderId === rider.id) {
    return { ok: true, order, already: true }; // 重复点击抢单，幂等返回
  }
  const reason = order.status === STATUS.CANCELLED ? '订单已被取消' : '手慢了，订单已被其他骑手抢走';
  return { ok: false, error: reason };
}

// 骑手更新订单状态：delivering / deliver
function riderUpdate(orderId, rider, action, photo, linkedTransaction) {
  const rule = RIDER_ACTIONS[action];
  if (!rule) return { ok: false, error: '不支持的操作' };
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.customerOrderId && !linkedTransaction) return customer.transaction(() => riderUpdate(orderId, rider, action, photo, true));
  if (order.riderId !== rider.id) return { ok: false, error: '只能操作自己接的订单' };
  if (!rule.from.includes(order.status)) {
    return { ok: false, error: '当前状态(' + STATUS_TEXT[order.status] + ')不能执行该操作' };
  }
  const blocked = customer.beforeDispatch(order, action, photo);
  if (blocked) return blocked;
  let deliveryPhoto = null;
  if (action === 'deliver') {
    const checked = validateDeliveryPhoto(photo);
    if (!checked.ok) return checked;
    deliveryPhoto = checked.data;
  }
  order.status = rule.to;
  if (order.customerOrderId && action === 'delivering') order.dueAt = new Date(Date.now() + order.deliveryMinutes * 60 * 1000).toISOString();
  if (action === 'delivering') order.events.push({ at: store.now(), by: rider.name, action: '配送中', detail: '开始配送' });
  if (action === 'deliver') {
    order.deliveredAt = store.now();
    order.deliveryPhoto = deliveryPhoto;
    order.deliveryPhotoAt = order.deliveredAt;
    order.events.push({ at: store.now(), by: rider.name, action: '送达', detail: '订单已送达' });
  }
  customer.onDispatch(order, action, photo);
  reconcileOrderPenalty(order, Date.now());
  store.save();
  return { ok: true, order };
}

function ensureDeliveryFields(order, nowMs) {
  let changed = false;
  const hadValidMinutes = Number.isInteger(order.deliveryMinutes) && order.deliveryMinutes >= 1 && order.deliveryMinutes <= MAX_DELIVERY_MINUTES;
  if (!hadValidMinutes) {
    order.deliveryMinutes = order.urgent ? DEFAULT_URGENT_DELIVERY_MINUTES : DEFAULT_NORMAL_DELIVERY_MINUTES;
    changed = true;
  }
  if (!Number.isFinite(Number(order.penaltyAmount)) || Number(order.penaltyAmount) < 0) {
    order.penaltyAmount = DEFAULT_LATE_PENALTY;
    changed = true;
  } else {
    order.penaltyAmount = Math.round(Number(order.penaltyAmount) * 100) / 100;
  }
  if (!Array.isArray(order.penaltyRecords)) { order.penaltyRecords = []; changed = true; }
  if (!order.dueAt && (order.status === STATUS.ACCEPTED || order.status === STATUS.DELIVERING)) {
    // 上线前已经被抢的旧订单从功能启用时重新获得完整时限，避免追溯扣款。
    const baseMs = hadValidMinutes && order.grabbedAt ? Date.parse(order.grabbedAt) : nowMs;
    order.dueAt = new Date(baseMs + order.deliveryMinutes * 60 * 1000).toISOString();
    changed = true;
  }
  return changed;
}

function reconcileOrderPenalty(order, nowMs) {
  let changed = ensureDeliveryFields(order, nowMs);
  const dueMs = order.dueAt ? Date.parse(order.dueAt) : NaN;
  const endMs = order.status === STATUS.DELIVERED && order.deliveredAt ? Date.parse(order.deliveredAt) : nowMs;
  const eligible = !customer.pausePenalty(order) && order.riderId && order.status !== STATUS.PENDING && order.status !== STATUS.CANCELLED && Number.isFinite(dueMs);
  const shouldPenalize = !!eligible && endMs > dueMs;
  let active = order.penaltyRecords.find(r => r.status === 'ACTIVE');

  if (shouldPenalize && !active) {
    active = {
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type: 'LATE_DELIVERY', amount: order.penaltyAmount, status: 'ACTIVE',
      riderId: order.riderId, riderName: order.riderName, dueAt: order.dueAt,
      assessedAt: new Date(nowMs).toISOString(), waivedAt: null, waivedBy: null, waiveReason: null,
    };
    order.penaltyRecords.push(active);
    order.events.push({ at: active.assessedAt, by: '系统', action: '超时扣款', detail: '超过送达时限，扣款 ¥' + active.amount });
    changed = true;
  } else if (!shouldPenalize && active) {
    active.status = 'WAIVED';
    active.waivedAt = new Date(nowMs).toISOString();
    active.waivedBy = '系统';
    active.waiveReason = order.status === STATUS.CANCELLED ? '订单已取消' : '老板调整时限后订单不再超时';
    order.events.push({ at: active.waivedAt, by: '系统', action: '撤销扣款', detail: active.waiveReason });
    changed = true;
  }
  active = order.penaltyRecords.find(r => r.status === 'ACTIVE');
  if (active && (active.amount !== order.penaltyAmount || active.dueAt !== order.dueAt)) {
    active.amount = order.penaltyAmount;
    active.dueAt = order.dueAt;
    changed = true;
  }
  return changed;
}

function syncOverduePenalties(nowValue) {
  const db = store.load();
  const nowMs = nowValue ? Date.parse(nowValue) : Date.now();
  const changedOrders = [];
  for (const order of db.orders) {
    if (reconcileOrderPenalty(order, nowMs)) changedOrders.push(order);
  }
  if (changedOrders.length) store.save();
  return changedOrders;
}

function canManageOrder(order, admin) {
  if (!admin || typeof admin === 'string' || admin.id === 'a1') return true;
  return order.createdByAdminId === admin.id;
}

function updateDeliveryRule(orderId, { deliveryMinutes, penaltyAmount }, admin) {
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (!canManageOrder(order, admin)) return { ok: false, error: '只能操作自己发布的订单', code: 403 };
  if (order.status === STATUS.CANCELLED) return { ok: false, error: '已取消订单不能修改配送时限' };
  const rule = parseDeliveryRule(deliveryMinutes, penaltyAmount, order.urgent);
  if (!rule.ok) return rule;
  order.deliveryMinutes = rule.deliveryMinutes;
  order.penaltyAmount = rule.penaltyAmount;
  if (order.grabbedAt) {
    order.dueAt = new Date(Date.parse(order.grabbedAt) + order.deliveryMinutes * 60 * 1000).toISOString();
  }
  order.events.push({ at: store.now(), by: (admin && admin.name) || admin || '老板', action: '修改配送时限', detail: '改为 ' + order.deliveryMinutes + ' 分钟，超时扣款 ¥' + order.penaltyAmount });
  reconcileOrderPenalty(order, Date.now());
  store.save();
  return { ok: true, order };
}

function penaltyRecords(admin) {
  const db = store.load();
  syncOverduePenalties();
  const result = [];
  for (const order of db.orders.filter(o => canManageOrder(o, admin))) {
    for (const record of (order.penaltyRecords || [])) {
      result.push({ ...record, orderId: order.id, orderNo: order.no, orderStatus: order.status });
    }
  }
  return result.sort((a, b) => String(b.assessedAt).localeCompare(String(a.assessedAt)));
}

function validateDeliveryPhoto(photo) {
  if (typeof photo !== 'string' || !photo) return { ok: false, error: '请先拍照上传送达照片' };
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match) return { ok: false, error: '照片格式不支持，请上传 JPG、PNG 或 WebP 图片' };
  const bytes = Math.floor(match[2].length * 3 / 4);
  if (bytes > MAX_DELIVERY_PHOTO_BYTES) return { ok: false, error: '照片不能超过 5MB，请压缩后再上传' };
  return { ok: true, data: photo };
}

function getDeliveryPhoto(orderId) {
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (!order.deliveryPhoto) return { ok: false, error: '该订单暂无送达照片' };
  return { ok: true, photo: order.deliveryPhoto, uploadedAt: order.deliveryPhotoAt || order.deliveredAt };
}

// 老板取消未完成订单（待抢、已接单、配送中），撤销本单超时扣款。
function cancelOrder(orderId, admin, linkedTransaction) {
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.customerOrderId && !linkedTransaction) return customer.transaction(() => cancelOrder(orderId, admin, true));
  if (!canManageOrder(order, admin)) return { ok: false, error: '只能操作自己发布的订单', code: 403 };
  if (![STATUS.PENDING, STATUS.ACCEPTED, STATUS.DELIVERING].includes(order.status)) {
    return { ok: false, error: '当前状态不能取消' };
  }
  const blocked = customer.beforeDispatch(order, 'cancel');
  if (blocked) return blocked;
  order.status = STATUS.CANCELLED;
  order.cancelledAt = store.now();
  order.dueAt = null;
  order.events.push({ at: store.now(), by: (admin && admin.name) || admin || '老板', action: '取消', detail: '老板取消订单，骑手无责，不扣款' });
  customer.onDispatch(order, 'cancel');
  reconcileOrderPenalty(order, Date.now());
  store.save();
  return { ok: true, order };
}

// 老板重新发布（把已取消的订单重新放回大厅）
function republish(orderId, admin) {
  const db = store.load();
  const order = db.orders.find(o => o.id === orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  const blocked = customer.beforeDispatch(order, 'republish');
  if (blocked) return blocked;
  if (!canManageOrder(order, admin)) return { ok: false, error: '只能操作自己发布的订单', code: 403 };
  if (order.status !== STATUS.CANCELLED) return { ok: false, error: '只有已取消的订单可以重新发布' };
  order.status = STATUS.PENDING;
  order.riderId = null;
  order.riderName = null;
  order.grabbedAt = null;
  order.dueAt = null;
  order.events.push({ at: store.now(), by: (admin && admin.name) || admin || '老板', action: '重新发布', detail: '订单重新放入接单大厅' });
  store.save();
  return { ok: true, order };
}

function listForHall() {
  const db = store.load();
  syncOverduePenalties();
  return db.orders.filter(o => o.status === STATUS.PENDING);
}

function myOrders(riderId) {
  const db = store.load();
  syncOverduePenalties();
  return db.orders.filter(o => o.riderId === riderId)
    .sort((a, b) => (b.createdAt < a.createdAt ? -1 : 1));
}

function allOrders(filterStatus, admin) {
  const db = store.load();
  syncOverduePenalties();
  let list = db.orders.slice();
  if (admin && admin.id !== 'a1') list = list.filter(o => o.createdByAdminId === admin.id);
  if (filterStatus && filterStatus !== 'ALL') list = list.filter(o => o.status === filterStatus);
  return list;
}

function getOrder(orderId) {
  return store.load().orders.find(o => o.id === orderId) || null;
}

function amountSummary(admin) {
  const byOperator = {};
  const byAdminId = {};
  let total = 0;
  for (const order of allOrders('ALL', admin)) {
    if (order.status === STATUS.CANCELLED) continue;
    const amount = Number(order.amount) || 0;
    const operator = order.createdBy || '老板';
    const adminId = order.createdByAdminId || 'a1';
    byOperator[operator] = Math.round(((byOperator[operator] || 0) + amount) * 100) / 100;
    byAdminId[adminId] = Math.round(((byAdminId[adminId] || 0) + amount) * 100) / 100;
    total = Math.round((total + amount) * 100) / 100;
  }
  return { total, byOperator, byAdminId };
}

function riderStats(riderId, admin) {
  const db = store.load();
  syncOverduePenalties();
  const mine = db.orders.filter(o => o.riderId === riderId && canManageOrder(o, admin));
  const today = new Date();
  const todayKey = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const delivered = mine.filter(o => o.status === STATUS.DELIVERED);
  const todayDelivered = delivered.filter(o => {
    const d = new Date(o.deliveredAt);
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return k === todayKey;
  });
  const totalEarn = delivered.reduce((s, o) => s + (o.amount || 0), 0);
  const todayEarn = Math.round(todayDelivered.reduce((s, o) => s + (Number(o.amount) || 0), 0) * 100) / 100;
  const totalPenalty = mine.reduce((sum, o) => sum + (o.penaltyRecords || [])
    .filter(r => r.status === 'ACTIVE').reduce((s, r) => s + (Number(r.amount) || 0), 0), 0);
  return {
    totalDelivered: delivered.length,
    todayDelivered: todayDelivered.length,
    ongoing: mine.filter(o => o.status === STATUS.ACCEPTED || o.status === STATUS.DELIVERING).length,
    totalEarn,
    todayEarn,
    totalPenalty: Math.round(totalPenalty * 100) / 100,
    netEarn: Math.round((totalEarn - totalPenalty) * 100) / 100,
  };
}

function serialize(order) {
  ensureDeliveryFields(order, Date.now());
  const activePenalty = (order.penaltyRecords || []).find(r => r.status === 'ACTIVE');
  return {
    ...order, ...customer.dispatchView(order), deliveryPhoto: undefined, hasDeliveryPhoto: !!order.deliveryPhoto,
    activePenaltyAmount: activePenalty ? activePenalty.amount : 0,
    isOverdue: !!activePenalty,
    statusText: STATUS_TEXT[order.status],
  };
}

module.exports = {
  STATUS, STATUS_TEXT, createOrder, grabOrder, riderUpdate,
  cancelOrder, republish, updateDeliveryRule, syncOverduePenalties, penaltyRecords,
  listForHall, myOrders, allOrders, riderStats, getDeliveryPhoto, serialize,
  getOrder, canManageOrder, amountSummary, createOrdersBatch, mergeBatchOrders,
};
