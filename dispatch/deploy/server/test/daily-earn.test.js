'use strict';
const assert = require('assert');
const path = require('path');
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const orders = require('../lib/orders');

const suffix = Date.now().toString(36);
const rider = { id: 'daily-earn-' + suffix, name: '每日收入测试骑手' };

function deliveredOrder(amount, deliveredAt) {
  const order = orders.createOrder({ fromAddr: '打印店', toAddr: '宿舍', amount, adminName: '老板' }).order;
  order.riderId = rider.id;
  order.riderName = rider.name;
  order.status = 'DELIVERED';
  order.deliveredAt = deliveredAt;
  return order;
}

deliveredOrder(12.34, new Date().toISOString());
deliveredOrder(99, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

const stats = orders.riderStats(rider.id);
assert.strictEqual(stats.todayDelivered, 1, '今日完成只统计当天订单');
assert.strictEqual(stats.todayEarn, 12.34, '每日跑腿费只统计当天已送达订单金额');
assert.strictEqual(stats.totalEarn, 111.34, '累计金额仍应包含历史已送达订单');

console.log('✓ 每日跑腿费按本地日期 00:00 自动重新累计');
