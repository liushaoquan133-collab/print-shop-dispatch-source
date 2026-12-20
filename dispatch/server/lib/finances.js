// finances.js —— 骑手余额、提现与人工调账流水
'use strict';
const store = require('./store');
const orders = require('./orders');

function money(value) { return Math.round((Number(value) || 0) * 100) / 100; }
function noteText(value) { return String(value || '').trim().slice(0, 200); }
function isApprovedWithdrawal(record) {
  return record.type !== 'WITHDRAWAL' || !record.status || record.status === 'APPROVED';
}

function recordsFor(riderId, admin) {
  return store.load().financeRecords.filter(r => {
    if (riderId && r.riderId !== riderId) return false;
    if (!admin || admin.id === 'a1') return true;
    return r.adminId === admin.id;
  });
}

function walletFor(riderId, admin) {
  const stats = orders.riderStats(riderId, admin);
  const records = recordsFor(riderId, admin);
  const totalWithdrawn = money(records.filter(r => r.type === 'WITHDRAWAL' && isApprovedWithdrawal(r)).reduce((s, r) => s + r.amount, 0));
  const totalAdjustment = money(records.filter(r => r.type === 'ADJUSTMENT').reduce((s, r) => s + r.amount, 0));
  const pendingWithdrawal = money(records.filter(r => r.type === 'WITHDRAWAL' && r.status === 'PENDING').reduce((s, r) => s + r.amount, 0));
  const settledBalance = money(stats.netEarn + totalAdjustment - totalWithdrawn);
  return {
    ...stats,
    totalWithdrawn,
    totalAdjustment,
    pendingWithdrawal,
    settledBalance,
    availableBalance: money(settledBalance - pendingWithdrawal),
  };
}

function pendingWithdrawalsFor(riderId) {
  return store.load().financeRecords.filter(r => r.type === 'WITHDRAWAL' && r.status === 'PENDING' && (!riderId || r.riderId === riderId));
}

// 骑手申请提现：申请阶段不扣余额，等待老板审核。
function requestWithdrawal(riderId, amount, note) {
  const db = store.load();
  const rider = db.riders.find(r => r.id === riderId);
  if (!rider) return { ok: false, error: '骑手不存在' };
  amount = money(amount);
  if (!Number.isFinite(amount) || amount < 30) return { ok: false, error: '每次最低提现金额为 30 元' };
  const wallet = walletFor(riderId);
  if (amount > wallet.availableBalance + 0.0001) {
    return { ok: false, error: '可提现余额不足，当前可申请 ¥' + wallet.availableBalance };
  }
  const record = createRecord('WITHDRAWAL', rider, amount, note, '骑手申请');
  record.status = 'PENDING';
  record.balanceChange = 0;
  record.requestedAt = record.createdAt;
  record.requesterId = rider.id;
  record.adminId = null;
  db.financeRecords.unshift(record);
  store.save();
  return { ok: true, request: record, wallet: walletFor(riderId) };
}

function reviewWithdrawal(recordId, approved, operator, adminId) {
  const db = store.load();
  const record = db.financeRecords.find(r => r.id === recordId && r.type === 'WITHDRAWAL');
  if (!record) return { ok: false, error: '提现申请不存在' };
  if (record.status !== 'PENDING') return { ok: false, error: '该提现申请已经处理过了' };
  if (approved) {
    const wallet = walletFor(record.riderId);
    if (record.amount > wallet.availableBalance + record.amount + 0.0001) {
      return { ok: false, error: '审核失败：骑手当前可提现余额不足，请选择不通过或先调整余额' };
    }
    record.status = 'APPROVED';
    record.balanceChange = -record.amount;
    record.reviewedAt = store.now();
    record.operator = operator || '老板';
    record.adminId = adminId || 'a1';
  } else {
    record.status = 'REJECTED';
    record.balanceChange = 0;
    record.reviewedAt = store.now();
    record.operator = operator || '老板';
    record.adminId = adminId || 'a1';
  }
  store.save();
  return { ok: true, record, wallet: walletFor(record.riderId) };
}

function listWithdrawalRequests(status) {
  return store.load().financeRecords.filter(r => r.type === 'WITHDRAWAL' && (!status || status === 'ALL' || r.status === status))
    .slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function addWithdrawal(riderId, amount, note, operator, adminId) {
  const db = store.load();
  const rider = db.riders.find(r => r.id === riderId);
  if (!rider) return { ok: false, error: '骑手不存在' };
  amount = money(amount);
  if (!Number.isFinite(amount) || amount < 30 || amount > 100000) return { ok: false, error: '每次最低提现金额为 30 元' };
  const wallet = walletFor(riderId, adminId && { id: adminId });
  if (amount > wallet.availableBalance + 0.0001) {
    return { ok: false, error: '可提现余额不足，当前可提现 ¥' + wallet.availableBalance };
  }
  const record = createRecord('WITHDRAWAL', rider, amount, note, operator, adminId);
  db.financeRecords.unshift(record);
  store.save();
  return { ok: true, record, wallet: walletFor(riderId, adminId && { id: adminId }) };
}

function addAdjustment(riderId, amount, note, operator, adminId) {
  const db = store.load();
  const rider = db.riders.find(r => r.id === riderId);
  if (!rider) return { ok: false, error: '骑手不存在' };
  amount = money(amount);
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000) {
    return { ok: false, error: '调整金额不能为 0；增加填正数，减少填负数' };
  }
  const record = createRecord('ADJUSTMENT', rider, amount, note, operator, adminId);
  db.financeRecords.unshift(record);
  store.save();
  return { ok: true, record, wallet: walletFor(riderId, adminId && { id: adminId }) };
}

function createRecord(type, rider, amount, note, operator, adminId) {
  return {
    id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type,
    riderId: rider.id,
    riderName: rider.name,
    amount,
    balanceChange: type === 'WITHDRAWAL' ? -amount : amount,
    note: noteText(note),
    operator: operator || '老板',
    adminId: adminId || 'a1',
    createdAt: store.now(),
  };
}

function listRecords(admin) {
  return recordsFor(null, admin).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

module.exports = { walletFor, addWithdrawal, addAdjustment, requestWithdrawal, reviewWithdrawal, listWithdrawalRequests, listRecords };
