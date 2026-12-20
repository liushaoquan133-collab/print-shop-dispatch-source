// rider.test.js —— 骑手管理测试
'use strict';
const assert = require('assert');
const path = require('path');
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const riders = require('../lib/riders');
const orders = require('../lib/orders');
const auth = require('../lib/auth');

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); console.log('  ✓ ' + name); passed++; }
  catch (e) { console.log('  ✗ ' + name + ' -> ' + e.message); failed++; }
}
const boss = { id: 'a1', name: '老板' };

console.log('== 添加骑手 ==');
let newRider;
t('老板添加骑手成功', () => {
  const r = riders.add({ username: 'rider3', password: '123456', name: '派送员小王' });
  assert.ok(r.ok);
  newRider = r.rider;
});
t('重复账号被拒绝', () => {
  const r = riders.add({ username: 'rider3', password: '123456', name: '重复' });
  assert.ok(!r.ok);
  assert.ok(r.error.includes('已存在'));
});
t('空字段被拒绝', () => {
  assert.ok(!riders.add({ username: 'x', password: '', name: '' }).ok);
});
t('密码太短被拒绝', () => {
  assert.ok(!riders.add({ username: 'x1', password: '12', name: 'x' }).ok);
});

console.log('== 修改骑手 ==');
t('改名字和密码成功', () => {
  const r = riders.update(newRider.id, { name: '小王2号', password: '888888' });
  assert.ok(r.ok);
  assert.strictEqual(r.rider.name, '小王2号');
  assert.strictEqual(r.rider.password, '888888');
});
t('新密码能登录', () => {
  const l = auth.login('rider3', '888888', 'rider');
  assert.ok(l);
});
t('名字不能为空', () => {
  assert.ok(!riders.update(newRider.id, { name: '  ' }).ok);
});

console.log('== 删除骑手 ==');
t('有进行中订单的骑手不能删', () => {
  const o = orders.createOrder({ fromAddr: '店', toAddr: '1号楼101', adminName: boss.name });
  orders.grabOrder(o.order.id, newRider);
  const r = riders.remove(newRider.id);
  assert.ok(!r.ok);
  assert.ok(r.error.includes('进行中'));
});
t('送达后可以删除', () => {
  const db = require('../lib/store').load();
  const mine = db.orders.find(o => o.riderId === newRider.id);
  orders.riderUpdate(mine.id, newRider, 'delivering');
  orders.riderUpdate(mine.id, newRider, 'deliver', 'data:image/jpeg;base64,' + 'a'.repeat(100));
  const r = riders.remove(newRider.id);
  assert.ok(r.ok);
});
t('删除后 isActive 为 false（token 失效）', () => {
  assert.ok(!riders.isActive(newRider.id));
});
t('列表不再包含已删骑手', () => {
  assert.ok(!riders.list().some(r => r.id === newRider.id));
});

console.log('');
console.log('结果: ' + passed + ' 通过, ' + failed + ' 失败');
process.exit(failed > 0 ? 1 : 0);
