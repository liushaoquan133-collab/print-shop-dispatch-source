'use strict';
const assert = require('assert');
const path = require('path');
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const orders = require('../lib/orders');
const store = require('../lib/store');

const boss = { id: 'a1', name: '老板' };
const rider = { id: 'deadline-rider', name: '时限测试骑手' };
const photo = 'data:image/jpeg;base64,' + 'a'.repeat(100);

const normal = orders.createOrder({ fromAddr: '打印店', toAddr: '1号楼', urgent: false, adminName: boss.name }).order;
const urgent = orders.createOrder({ fromAddr: '打印店', toAddr: '2号楼', urgent: true, adminName: boss.name }).order;
assert.strictEqual(normal.deliveryMinutes, 30, '普通单默认应为 30 分钟');
assert.strictEqual(urgent.deliveryMinutes, 20, '加急单默认应为 20 分钟');
assert.strictEqual(normal.penaltyAmount, 3, '默认超时扣款应为 3 元');
assert.ok(!orders.createOrder({ fromAddr: '店', toAddr: '宿舍', deliveryMinutes: 0, adminName: boss.name }).ok, '非法时限应被拒绝');

orders.grabOrder(normal.id, rider);
assert.ok(normal.dueAt, '抢单后应生成截止时间');
assert.strictEqual(Date.parse(normal.dueAt) - Date.parse(normal.grabbedAt), 30 * 60 * 1000);

let changed = orders.updateDeliveryRule(normal.id, { deliveryMinutes: 1, penaltyAmount: 3 }, boss.name);
assert.ok(changed.ok, '老板应能修改配送时限');
assert.strictEqual(Date.parse(normal.dueAt) - Date.parse(normal.grabbedAt), 60 * 1000);

orders.syncOverduePenalties(new Date(Date.parse(normal.dueAt) + 1000).toISOString());
orders.syncOverduePenalties(new Date(Date.parse(normal.dueAt) + 2000).toISOString());
let active = normal.penaltyRecords.filter(r => r.status === 'ACTIVE');
assert.strictEqual(active.length, 1, '同一次超时只能有一笔有效扣款');
assert.strictEqual(active[0].amount, 3);

changed = orders.updateDeliveryRule(normal.id, { deliveryMinutes: 60, penaltyAmount: 3 }, boss.name);
assert.ok(changed.ok);
assert.strictEqual(normal.penaltyRecords.filter(r => r.status === 'ACTIVE').length, 0, '延长后不再超时应撤销扣款');
assert.ok(normal.penaltyRecords.some(r => r.status === 'WAIVED'), '撤销记录必须保留');

orders.grabOrder(urgent.id, rider);
orders.riderUpdate(urgent.id, rider, 'delivering');
urgent.dueAt = new Date(Date.now() - 1000).toISOString();
const delivered = orders.riderUpdate(urgent.id, rider, 'deliver', photo);
assert.ok(delivered.ok);
assert.strictEqual(urgent.penaltyRecords.filter(r => r.status === 'ACTIVE').length, 1, '超时送达应生成扣款');

const records = orders.penaltyRecords();
assert.ok(records.some(r => r.orderId === urgent.id && r.status === 'ACTIVE'), '老板端扣款记录应能查询到超时订单');
const stats = orders.riderStats(rider.id);
assert.ok(stats.totalPenalty >= 3, '骑手统计应包含扣款');
assert.strictEqual(stats.netEarn, stats.totalEarn - stats.totalPenalty);

const migrationNow = Date.now();
const legacy = {
  id: 'legacy-' + migrationNow, no: 'LEGACY' + migrationNow, fromAddr: '旧店', toAddr: '旧宿舍', note: '',
  amount: 3, urgent: false, status: 'ACCEPTED', createdBy: '老板', riderId: rider.id, riderName: rider.name,
  createdAt: new Date(migrationNow - 7200000).toISOString(), grabbedAt: new Date(migrationNow - 3600000).toISOString(),
  deliveredAt: null, cancelledAt: null, events: [],
};
store.load().orders.push(legacy);
orders.syncOverduePenalties(new Date(migrationNow).toISOString());
assert.ok(Date.parse(legacy.dueAt) >= migrationNow + 29 * 60 * 1000, '旧进行中订单应从功能启用时获得完整宽限时间');
assert.strictEqual(legacy.penaltyRecords.length, 0, '旧订单不能被追溯扣款');

console.log('✓ 配送时限、超时扣款、修改时限与撤销记录检查通过');
