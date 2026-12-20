// order.test.js —— 核心业务测试（零依赖，node 直接运行）
'use strict';
const assert = require('assert');
const path = require('path');
// 使用独立测试数据目录，避免污染真实数据
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const store = require('../lib/store');
const orders = require('../lib/orders');

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); console.log('  ✓ ' + name); passed++; }
  catch (e) { console.log('  ✗ ' + name + ' -> ' + e.message); failed++; }
}

const boss = { id: 'a1', name: '老板' };
const riderA = { id: 'r1', name: '派送员小张' };
const riderB = { id: 'r2', name: '派送员小李' };

console.log('== 订单创建 ==');
let created;
t('老板可以创建订单', () => {
  const r = orders.createOrder({ fromAddr: '打印店', toAddr: '2号楼302', note: '打印资料', amount: 5, urgent: false, adminName: boss.name });
  assert.ok(r.ok);
  created = r.order;
  assert.strictEqual(created.status, 'PENDING');
});
t('地址为空时拒绝创建', () => {
  const r = orders.createOrder({ fromAddr: '', toAddr: '', adminName: boss.name });
  assert.ok(!r.ok);
});
t('待抢列表能看到新单', () => {
  assert.ok(orders.listForHall().some(o => o.id === created.id));
});

console.log('== 原子抢单（防超卖核心）==');
t('骑手A抢单成功', () => {
  const r = orders.grabOrder(created.id, riderA);
  assert.ok(r.ok);
  assert.strictEqual(r.order.status, 'ACCEPTED');
  assert.strictEqual(r.order.riderId, 'r1');
});
t('骑手B抢同一单被拒（防超卖）', () => {
  const r = orders.grabOrder(created.id, riderB);
  assert.ok(!r.ok);
  assert.ok(r.error.includes('抢走') || r.error.includes('取消'));
});
t('骑手A重复抢单幂等成功', () => {
  const r = orders.grabOrder(created.id, riderA);
  assert.ok(r.ok);
});
t('模拟并发：10个骑手同时抢新单只有一个成功', () => {
  const r = orders.createOrder({ fromAddr: '打印店', toAddr: '1号楼101', adminName: boss.name });
  const crowd = [];
  for (let i = 0; i < 10; i++) crowd.push({ id: 'rx' + i, name: '骑手' + i });
  let success = 0;
  for (const c of crowd) { const res = orders.grabOrder(r.order.id, c); if (res.ok) success++; }
  assert.strictEqual(success, 1);
});

console.log('== 状态流转 ==');
t('接单后可以开始配送', () => {
  const r = orders.riderUpdate(created.id, riderA, 'delivering');
  assert.ok(r.ok);
  assert.strictEqual(r.order.status, 'DELIVERING');
});
t('配送中可以送达', () => {
  const photo = 'data:image/jpeg;base64,' + 'a'.repeat(100);
  const r = orders.riderUpdate(created.id, riderA, 'deliver', photo);
  assert.ok(r.ok);
  assert.strictEqual(r.order.status, 'DELIVERED');
  assert.strictEqual(r.order.deliveryPhoto, photo);
  assert.ok(r.order.deliveryPhotoAt);
  const proof = orders.getDeliveryPhoto(created.id);
  assert.ok(proof.ok && proof.photo === photo);
});
t('送达时没有照片会拒绝', () => {
  const r = orders.createOrder({ fromAddr: '打印店', toAddr: '4号楼101', adminName: boss.name });
  orders.grabOrder(r.order.id, riderA);
  orders.riderUpdate(r.order.id, riderA, 'delivering');
  const done = orders.riderUpdate(r.order.id, riderA, 'deliver');
  assert.ok(!done.ok);
  assert.ok(done.error.includes('拍照'));
});
t('其他骑手不能操作别人的单', () => {
  const r = orders.riderUpdate(created.id, riderB, 'deliver');
  assert.ok(!r.ok);
});
t('已送达不能再操作', () => {
  const r = orders.riderUpdate(created.id, riderA, 'deliver');
  assert.ok(!r.ok);
});

console.log('== 取消与重新发布 ==');
let cancelled;
t('老板取消待抢单', () => {
  const r = orders.createOrder({ fromAddr: '打印店', toAddr: '3号楼505', adminName: boss.name });
  cancelled = r.order;
  const c = orders.cancelOrder(cancelled.id, boss.name);
  assert.ok(c.ok);
  assert.strictEqual(c.order.status, 'CANCELLED');
  assert.ok(!orders.listForHall().some(o => o.id === cancelled.id));
});
t('取消后可以重新发布', () => {
  const r = orders.republish(cancelled.id, boss.name);
  assert.ok(r.ok);
  assert.strictEqual(r.order.status, 'PENDING');
  assert.ok(orders.listForHall().some(o => o.id === cancelled.id));
});

console.log('== 统计 ==');
t('骑手统计正确', () => {
  const s = orders.riderStats('r1');
  assert.ok(s.totalDelivered >= 1);
  assert.ok(s.todayDelivered >= 1);
  assert.strictEqual(typeof s.totalEarn, 'number');
});

console.log('');
console.log('结果: ' + passed + ' 通过, ' + failed + ' 失败');
process.exit(failed > 0 ? 1 : 0);
