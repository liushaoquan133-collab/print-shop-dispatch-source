// cloudflare.test.js —— Cloudflare 版核心业务测试（D1 mock）
'use strict';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createMockDb } from './d1-mock.js';
import * as auth from '../src/auth.js';
import * as orders from '../src/orders.js';
import * as riders from '../src/riders.js';

const migration = fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '0001_init.sql'), 'utf8') + '\n' +
  fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '0002_delivery_photo.sql'), 'utf8');
const db = createMockDb(migration);

let passed = 0, failed = 0;
function t(name, fn) {
  return (async () => {
    try { await fn(); console.log('  ✓ ' + name); passed++; }
    catch (e) { console.log('  ✗ ' + name + ' -> ' + e.message); failed++; }
  })();
}

(async () => {
  console.log('== 登录 ==');
  await t('老板登录', async () => {
    const r = await auth.login(db, 'admin', '123456', 'admin');
    assert.ok(r && r.role === 'admin');
  });
  await t('骑手登录', async () => {
    const r = await auth.login(db, 'rider1', '123456', 'rider');
    assert.ok(r && r.role === 'rider');
  });
  await t('错误密码被拒', async () => {
    const r = await auth.login(db, 'admin', 'wrong', 'admin');
    assert.ok(!r);
  });
  await t('token 校验', async () => {
    const r = await auth.login(db, 'rider1', '123456', 'rider');
    const v = await auth.verify(db, r.token);
    assert.strictEqual(v.id, 'r1');
  });

  console.log('== 发单 ==');
  let o1;
  await t('老板发单（默认3元）', async () => {
    const r = await orders.createOrder(db, { fromAddr: '打印店', toAddr: '2号楼302', note: '资料', adminName: '老板' });
    assert.ok(r.ok);
    o1 = r.order;
    assert.strictEqual(o1.amount, 3);
    assert.strictEqual(o1.status, 'PENDING');
  });
  await t('发单（指定8元）', async () => {
    const r = await orders.createOrder(db, { fromAddr: '打印店', toAddr: '6号楼1001', amount: 8, urgent: true, adminName: '老板' });
    assert.strictEqual(r.order.amount, 8);
    assert.ok(r.order.urgent);
  });

  console.log('== 原子抢单（防超卖）==');
  const riderA = { id: 'r1', name: '派送员小张' };
  const riderB = { id: 'r2', name: '派送员小李' };
  await t('骑手A抢单成功', async () => {
    const r = await orders.grabOrder(db, o1.id, riderA);
    assert.ok(r.ok);
    assert.strictEqual(r.order.status, 'ACCEPTED');
    assert.strictEqual(r.order.riderId, 'r1');
  });
  await t('骑手B抢同一单被拒（防超卖）', async () => {
    const r = await orders.grabOrder(db, o1.id, riderB);
    assert.ok(!r.ok);
  });
  await t('骑手A重复抢单幂等', async () => {
    const r = await orders.grabOrder(db, o1.id, riderA);
    assert.ok(r.ok);
  });
  await t('并发模拟：10个骑手抢新单只有1个成功', async () => {
    const r = await orders.createOrder(db, { fromAddr: '店', toAddr: '1号楼101', adminName: '老板' });
    let ok = 0;
    await Promise.all(Array.from({ length: 10 }, (_, i) =>
      orders.grabOrder(db, r.order.id, { id: 'rx' + i, name: '骑手' + i }).then(res => { if (res.ok) ok++; })
    ));
    assert.strictEqual(ok, 1);
  });

  console.log('== 状态流转 ==');
  await t('开始配送 → 送达', async () => {
    const d1 = await orders.riderUpdate(db, o1.id, riderA, 'delivering');
    assert.strictEqual(d1.order.status, 'DELIVERING');
    const photo = 'data:image/jpeg;base64,' + 'a'.repeat(100);
    const d2 = await orders.riderUpdate(db, o1.id, riderA, 'deliver', photo);
    assert.strictEqual(d2.order.status, 'DELIVERED');
    assert.ok(d2.order.deliveredAt);
    assert.strictEqual(d2.order.deliveryPhoto, photo);
  });
  await t('没有照片不能确认送达', async () => {
    const c = await orders.createOrder(db, { fromAddr: '店', toAddr: '4号楼101', adminName: '老板' });
    await orders.grabOrder(db, c.order.id, riderA);
    await orders.riderUpdate(db, c.order.id, riderA, 'delivering');
    const r = await orders.riderUpdate(db, c.order.id, riderA, 'deliver');
    assert.ok(!r.ok);
    assert.ok(r.error.includes('拍照'));
  });
  await t('其他骑手不能操作', async () => {
    const r = await orders.riderUpdate(db, o1.id, riderB, 'deliver');
    assert.ok(!r.ok);
  });

  console.log('== 取消 / 重新发布 ==');
  let cancelled;
  await t('取消待抢单', async () => {
    const c = await orders.createOrder(db, { fromAddr: '店', toAddr: '3号楼505', adminName: '老板' });
    cancelled = c.order;
    const r = await orders.cancelOrder(db, cancelled.id, '老板');
    assert.strictEqual(r.order.status, 'CANCELLED');
  });
  await t('重新发布', async () => {
    const r = await orders.republish(db, cancelled.id, '老板');
    assert.strictEqual(r.order.status, 'PENDING');
  });

  console.log('== 骑手管理 ==');
  let newRider;
  await t('添加骑手', async () => {
    const r = await riders.add(db, { username: 'rider3', password: '123456', name: '小王' });
    assert.ok(r.ok);
    newRider = r.rider;
  });
  await t('重复账号被拒', async () => {
    const r = await riders.add(db, { username: 'rider3', password: '123456', name: 'x' });
    assert.ok(!r.ok);
  });
  await t('改名字密码', async () => {
    const r = await riders.update(db, newRider.id, { name: '小王2号', password: '888888' });
    assert.strictEqual(r.rider.name, '小王2号');
    const l = await auth.login(db, 'rider3', '888888', 'rider');
    assert.ok(l);
  });
  await t('有进行中订单不能删', async () => {
    const o = await orders.createOrder(db, { fromAddr: '店', toAddr: '1号楼101', adminName: '老板' });
    await orders.grabOrder(db, o.order.id, newRider);
    const r = await riders.remove(db, newRider.id);
    assert.ok(!r.ok);
  });
  await t('送达后可删，删后旧 token 失效', async () => {
    // 先登录拿到 token（此时骑手还在）
    const l = await auth.login(db, 'rider3', '888888', 'rider');
    assert.ok(l);
    // 把手上的订单送完
    const mine = await orders.myOrders(db, newRider.id);
    const active = mine.find(o => o.status === 'ACCEPTED');
    await orders.riderUpdate(db, active.id, newRider, 'delivering');
    await orders.riderUpdate(db, active.id, newRider, 'deliver', 'data:image/jpeg;base64,' + 'a'.repeat(100));
    // 删除骑手
    const r = await riders.remove(db, newRider.id);
    assert.ok(r.ok);
    assert.ok(!(await riders.isActive(db, newRider.id)));
    // 删除后，之前的 token 立即失效
    const v = await auth.verify(db, l.token);
    assert.ok(!v);
    // 也无法再登录
    const l2 = await auth.login(db, 'rider3', '888888', 'rider');
    assert.ok(!l2);
  });

  console.log('== 统计 ==');
  await t('骑手统计', async () => {
    const s = await orders.riderStats(db, 'r1');
    assert.ok(s.totalDelivered >= 1);
    assert.strictEqual(typeof s.totalEarn, 'number');
  });

  console.log('');
  console.log('结果: ' + passed + ' 通过, ' + failed + ' 失败');
  process.exit(failed > 0 ? 1 : 0);
})();
