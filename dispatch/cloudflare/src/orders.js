// orders.js —— 订单业务（Cloudflare 版，D1 原子操作）
'use strict';
import * as dbLayer from './db.js';

const STATUS_TEXT = {
  PENDING: '待抢单', ACCEPTED: '已接单', DELIVERING: '配送中',
  DELIVERED: '已送达', CANCELLED: '已取消',
};
const DEFAULT_AMOUNT = 3;
const MAX_DELIVERY_PHOTO_BYTES = 5 * 1024 * 1024;

function now() { return new Date().toISOString(); }

function rowToOrder(r) {
  return {
    id: r.id, no: r.no, fromAddr: r.from_addr, toAddr: r.to_addr, note: r.note || '',
    amount: r.amount, urgent: !!r.urgent, status: r.status,
    createdBy: r.created_by || '', riderId: r.rider_id, riderName: r.rider_name,
    createdAt: r.created_at, grabbedAt: r.grabbed_at, deliveredAt: r.delivered_at,
    deliveryPhoto: r.delivery_photo || null, deliveryPhotoAt: r.delivery_photo_at || null,
    cancelledAt: r.cancelled_at,
    events: (() => { try { return JSON.parse(r.events_json || '[]'); } catch (e) { return []; } })(),
  };
}
async function createOrder(db, { fromAddr, toAddr, note, amount, urgent, adminName }) {
  fromAddr = String(fromAddr || '').trim();
  toAddr = String(toAddr || '').trim();
  if (!fromAddr || !toAddr) return { ok: false, error: '取件地址和送达地址不能为空' };
  const order = {
    id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    no: await dbLayer.nextOrderNo(db),
    fromAddr, toAddr, note: String(note || '').trim(),
    amount: (Number(amount) > 0 ? Number(amount) : DEFAULT_AMOUNT),
    urgent: !!urgent, status: 'PENDING',
    createdBy: adminName || '老板', riderId: null, riderName: null,
    createdAt: now(), grabbedAt: null, deliveredAt: null, deliveryPhoto: null, deliveryPhotoAt: null, cancelledAt: null,
    events: [{ at: now(), by: adminName || '老板', action: '发单', detail: '订单创建' }],
  };
  await dbLayer.insertOrder(db, order);
  return { ok: true, order };
}

// ★ 原子抢单：UPDATE ... WHERE status='PENDING'，changes===1 才成功（数据库级防超卖）
async function grabOrder(db, orderId, rider) {
  const order = await dbLayer.getOrder(db, orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.status === 'PENDING') {
    const at = now();
    const ok = await dbLayer.grabOrder(db, orderId, rider.id, rider.name, at);
    if (!ok) return { ok: false, error: '手慢了，订单已被其他骑手抢走' };
    await dbLayer.pushEvent(db, orderId, { at, by: rider.name, action: '抢单', detail: '骑手抢单成功' });
    const fresh = await dbLayer.getOrder(db, orderId);
    return { ok: true, order: rowToOrder(fresh) };
  }
  if (order.status === 'ACCEPTED' && order.rider_id === rider.id) {
    return { ok: true, already: true, order: rowToOrder(order) };
  }
  const reason = order.status === 'CANCELLED' ? '订单已被取消' : '手慢了，订单已被其他骑手抢走';
  return { ok: false, error: reason };
}

async function riderUpdate(db, orderId, rider, action, photo) {
  const rules = {
    delivering: { from: ['ACCEPTED'], to: 'DELIVERING', ev: '配送中' },
    deliver: { from: ['DELIVERING'], to: 'DELIVERED', ev: '送达' },
  };
  const rule = rules[action];
  if (!rule) return { ok: false, error: '不支持的操作' };
  const order = await dbLayer.getOrder(db, orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.rider_id !== rider.id) return { ok: false, error: '只能操作自己接的订单' };
  if (!rule.from.includes(order.status)) {
    return { ok: false, error: '当前状态(' + (STATUS_TEXT[order.status] || order.status) + ')不能执行该操作' };
  }
  let deliveryPhoto = null;
  if (action === 'deliver') {
    const checked = validateDeliveryPhoto(photo);
    if (!checked.ok) return checked;
    deliveryPhoto = checked.data;
  }
  const at = now();
  const extra = action === 'deliver' ? { delivered_at: at, delivery_photo: deliveryPhoto, delivery_photo_at: at } : {};
  await dbLayer.setOrderStatus(db, orderId, rule.to, extra);
  await dbLayer.pushEvent(db, orderId, { at, by: rider.name, action: rule.ev, detail: action === 'deliver' ? '订单已送达' : '开始配送' });
  const fresh = await dbLayer.getOrder(db, orderId);
  return { ok: true, order: rowToOrder(fresh) };
}

function validateDeliveryPhoto(photo) {
  if (typeof photo !== 'string' || !photo) return { ok: false, error: '请先拍照上传送达照片' };
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match) return { ok: false, error: '照片格式不支持，请上传 JPG、PNG 或 WebP 图片' };
  const bytes = Math.floor(match[2].length * 3 / 4);
  if (bytes > MAX_DELIVERY_PHOTO_BYTES) return { ok: false, error: '照片不能超过 5MB，请压缩后再上传' };
  return { ok: true, data: photo };
}

async function getDeliveryPhoto(db, orderId) {
  const order = await dbLayer.getOrder(db, orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (!order.delivery_photo) return { ok: false, error: '该订单暂无送达照片' };
  return { ok: true, photo: order.delivery_photo, uploadedAt: order.delivery_photo_at || order.delivered_at };
}

async function cancelOrder(db, orderId, adminName) {
  const order = await dbLayer.getOrder(db, orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.status !== 'PENDING' && order.status !== 'ACCEPTED') return { ok: false, error: '当前状态不能取消' };
  const at = now();
  await dbLayer.setOrderStatus(db, orderId, 'CANCELLED', { cancelled_at: at });
  await dbLayer.pushEvent(db, orderId, { at, by: adminName, action: '取消', detail: '老板取消订单' });
  const fresh = await dbLayer.getOrder(db, orderId);
  return { ok: true, order: rowToOrder(fresh) };
}

async function republish(db, orderId, adminName) {
  const order = await dbLayer.getOrder(db, orderId);
  if (!order) return { ok: false, error: '订单不存在' };
  if (order.status !== 'CANCELLED') return { ok: false, error: '只有已取消的订单可以重新发布' };
  const at = now();
  await dbLayer.setOrderStatus(db, orderId, 'PENDING', { rider_id: null, rider_name: null });
  await dbLayer.pushEvent(db, orderId, { at, by: adminName, action: '重新发布', detail: '订单重新放入接单大厅' });
  const fresh = await dbLayer.getOrder(db, orderId);
  return { ok: true, order: rowToOrder(fresh) };
}

async function listForHall(db) {
  return (await dbLayer.listHall(db)).map(r => serialize(rowToOrder(r)));
}
async function myOrders(db, riderId) {
  return (await dbLayer.listByRider(db, riderId)).map(r => serialize(rowToOrder(r)));
}
async function allOrders(db, status) {
  return (await dbLayer.listAll(db, status)).map(r => serialize(rowToOrder(r)));
}
function riderStats(db, riderId) { return dbLayer.riderStats(db, riderId); }

function serialize(order) {
  const safe = { ...order, statusText: STATUS_TEXT[order.status], hasDeliveryPhoto: !!order.deliveryPhoto };
  delete safe.deliveryPhoto;
  return safe;
}

export {
  STATUS_TEXT, createOrder, grabOrder, riderUpdate, cancelOrder, republish,
  listForHall, myOrders, allOrders, riderStats, getDeliveryPhoto, serialize,
};
