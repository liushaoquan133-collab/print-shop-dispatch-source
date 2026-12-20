function pad(value) {
  return value < 10 ? '0' + value : String(value);
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' +
    pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function localDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function dailyDeliveredAmount(orders, now) {
  const todayKey = localDateKey(now === undefined ? Date.now() : now);
  const amount = (orders || [])
    .filter(order => order.status === 'DELIVERED' && localDateKey(order.deliveredAt) === todayKey)
    .reduce((sum, order) => sum + (Number(order.amount) || 0), 0);
  return Math.round(amount * 100) / 100;
}

function orderNotes(order) {
  const notes = [];
  if (order.note) notes.push({ label: '公共备注', text: String(order.note) });
  if (Array.isArray(order.batchNotes)) {
    order.batchNotes.forEach((note, index) => {
      if (note) notes.push({ label: '备注' + (index + 1), text: String(note) });
    });
  }
  return notes;
}

function deliveryRule(order) {
  return '抢单后 ' + (order.deliveryMinutes || '-') + '分钟内送达 · 超时扣 ¥' +
    (Number(order.penaltyAmount) || 0);
}

function countdown(dueAt, now) {
  const dueMs = Date.parse(dueAt);
  if (!Number.isFinite(dueMs)) return { text: '', overdue: false };
  const seconds = Math.floor((dueMs - now) / 1000);
  const absolute = Math.abs(seconds);
  const minutes = Math.floor(absolute / 60);
  const restSeconds = absolute % 60;
  const duration = (minutes > 0 ? minutes + '分' : '') + restSeconds + '秒';
  return {
    text: seconds > 0 ? '剩余 ' + duration : '已超时 ' + duration,
    overdue: seconds <= 0,
  };
}

function prepareHallOrder(order) {
  return {
    ...order,
    createdAtText: formatTime(order.createdAt),
    notes: orderNotes(order),
    deliveryRuleText: deliveryRule(order),
  };
}

function prepareMyOrder(order, now) {
  const currentTime = now === undefined ? Date.now() : now;
  const cancelled = order.status === 'CANCELLED';
  const timer = order.dueAt && !cancelled ? countdown(order.dueAt, currentTime) : { text: '', overdue: false };
  const isActive = order.status === 'ACCEPTED' || order.status === 'DELIVERING';
  let deliveryStateText = '';

  if (cancelled) deliveryStateText = '订单已取消';
  else if (!order.dueAt) deliveryStateText = '配送时限：' + deliveryRule(order);
  else if (order.status === 'DELIVERED') deliveryStateText = order.isOverdue ? '已超时送达' : '已按时送达';
  else deliveryStateText = timer.text;

  return {
    ...order,
    notes: orderNotes(order),
    dueAt: cancelled ? null : order.dueAt,
    dueAtText: cancelled ? '' : formatDateTime(order.dueAt),
    deliveryStateText,
    overdueNow: !cancelled && (!!order.isOverdue || (isActive && timer.overdue)),
    activePenaltyAmount: Number(order.activePenaltyAmount) || 0,
  };
}

module.exports = {
  formatTime,
  formatDateTime,
  dailyDeliveredAmount,
  orderNotes,
  deliveryRule,
  countdown,
  prepareHallOrder,
  prepareMyOrder,
};
