'use strict';
const assert = require('assert');
const view = require('../utils/order-view.js');

const dueAt = '2026-08-27T10:01:05.000Z';
const now = Date.parse('2026-08-27T10:00:00.000Z');

assert.deepStrictEqual(view.countdown(dueAt, now), { text: '剩余 1分5秒', overdue: false });
assert.deepStrictEqual(view.countdown(dueAt, now + 66000), { text: '已超时 1秒', overdue: true });

const hall = view.prepareHallOrder({
  note: '放前台',
  batchNotes: ['A4 双面', '', '用文件袋'],
  deliveryMinutes: 30,
  penaltyAmount: 3,
});
assert.strictEqual(hall.notes.length, 3);
assert.strictEqual(hall.deliveryRuleText, '抢单后 30分钟内送达 · 超时扣 ¥3');

const active = view.prepareMyOrder({
  status: 'DELIVERING',
  dueAt,
  activePenaltyAmount: 3,
}, now + 66000);
assert.strictEqual(active.overdueNow, true);
assert.strictEqual(active.deliveryStateText, '已超时 1秒');
assert.strictEqual(active.activePenaltyAmount, 3);

const cancelled = view.prepareMyOrder({ status: 'CANCELLED', dueAt, isOverdue: false }, now + 66000);
assert.strictEqual(cancelled.deliveryStateText, '订单已取消');
assert.strictEqual(cancelled.dueAtText, '', '取消单不显示旧截止时间');
assert.strictEqual(cancelled.overdueNow, false, '取消单不再显示超时');

const todayNoon = new Date(2026, 7, 27, 12, 0, 0).getTime();
const dailyEarn = view.dailyDeliveredAmount([
  { status: 'DELIVERED', deliveredAt: new Date(2026, 7, 27, 9, 0, 0).toISOString(), amount: 3.5 },
  { status: 'DELIVERED', deliveredAt: new Date(2026, 7, 27, 23, 59, 0).toISOString(), amount: 2.25 },
  { status: 'DELIVERED', deliveredAt: new Date(2026, 7, 26, 23, 59, 0).toISOString(), amount: 99 },
  { status: 'DELIVERING', deliveredAt: new Date(2026, 7, 27, 10, 0, 0).toISOString(), amount: 50 },
], todayNoon);
assert.strictEqual(dailyEarn, 5.75, '每日跑腿费只统计当天已送达订单');

console.log('✓ 小程序订单时限与扣款展示逻辑检查通过');
