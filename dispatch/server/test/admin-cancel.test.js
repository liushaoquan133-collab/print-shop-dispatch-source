'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-cancel-'));
process.env.DISPATCH_DATA_DIR = dataDir;
process.on('exit', () => fs.rmSync(dataDir, { recursive: true, force: true }));
const orders = require('../lib/orders');
const finances = require('../lib/finances');
const boss = { id: 'a1', name: '老板' };
const otherBoss = { id: 'a2', name: '老板2' };
const rider = { id: 'r1', name: '测试骑手' };
const photo = 'data:image/jpeg;base64,' + 'a'.repeat(100);

for (const status of ['PENDING', 'ACCEPTED', 'DELIVERING']) {
  for (const overdue of [false, true]) {
    const order = orders.createOrder({ fromAddr: '店', toAddr: '宿舍', adminId: boss.id, adminName: boss.name }).order;
    if (status !== 'PENDING') orders.grabOrder(order.id, rider);
    if (status === 'DELIVERING') orders.riderUpdate(order.id, rider, 'delivering');
    if (overdue && status !== 'PENDING') {
      order.dueAt = new Date(Date.now() - 1000).toISOString();
      orders.syncOverduePenalties();
      assert.strictEqual(order.penaltyRecords.filter(r => r.status === 'ACTIVE').length, 1);
    }
    const balance = finances.walletFor(rider.id).availableBalance;
    const penalty = orders.serialize(order).activePenaltyAmount;
    assert.strictEqual(orders.cancelOrder(order.id, otherBoss).code, 403);
    assert.strictEqual(order.status, status, '其他老板不能取消不属于自己的订单');
    assert.ok(!orders.riderUpdate(order.id, rider, 'cancel').ok, '骑手不能自行取消');
    assert.ok(orders.cancelOrder(order.id, boss).ok, status + ' 应允许管理员取消');
    assert.strictEqual(order.status, 'CANCELLED');
    assert.ok(order.cancelledAt);
    assert.strictEqual(order.dueAt, null, '取消后清除旧配送截止时间');
    assert.strictEqual(orders.serialize(order).activePenaltyAmount, 0);
    assert.strictEqual(finances.walletFor(rider.id).availableBalance, balance + penalty, '取消后恢复本单扣款，不额外扣款');
    if (penalty) assert.ok(order.penaltyRecords.some(r => r.status === 'WAIVED' && r.waiveReason === '订单已取消'));
    orders.syncOverduePenalties(new Date(Date.now() + 86400000).toISOString());
    assert.strictEqual(orders.serialize(order).activePenaltyAmount, 0, '取消后不能再次产生扣款');
    assert.ok(!orders.riderUpdate(order.id, rider, 'deliver', photo).ok);
    assert.ok(!orders.cancelOrder(order.id, boss).ok, '重复取消不能重复操作余额');
    assert.ok(!orders.listForHall().some(o => o.id === order.id));
    if (status !== 'PENDING') assert.ok(orders.myOrders(rider.id).some(o => o.id === order.id && o.status === 'CANCELLED'));
    assert.ok(orders.republish(order.id, boss).ok);
    assert.strictEqual(order.riderId, null);
    assert.strictEqual(order.dueAt, null);
  }
}
const delivered = orders.createOrder({ fromAddr: '店', toAddr: '宿舍', adminId: boss.id }).order;
orders.grabOrder(delivered.id, rider);
orders.riderUpdate(delivered.id, rider, 'delivering');
orders.riderUpdate(delivered.id, rider, 'deliver', photo);
assert.ok(!orders.cancelOrder(delivered.id, boss).ok, '已送达订单不可取消');
assert.ok(!orders.cancelOrder('missing', boss).ok);

// 执行后台真实渲染函数，检查各状态的按钮，而非只检查源码字符串。
const html = fs.readFileSync(path.join(__dirname, '../../admin/index.html'), 'utf8');
const elements = {};
const context = vm.createContext({
  document: { getElementById(id) { return elements[id] || (elements[id] = { classList: { toggle() {} }, innerHTML: '' }); } },
  esc: String, statusTag: o => o.status, penaltyCell: () => '-',
  orderNoteHtml: () => '', deliveryCell: () => '-', fmtTime: String,
  todayKey: () => new Date().toISOString().slice(0, 10), penaltyCache: [],
  renderPenalties() {}, updateAdminCountdowns() {},
});
const render = html.slice(html.indexOf('function renderOrders()'), html.indexOf('\nfunction ', html.indexOf('function renderOrders()') + 1));
for (const status of ['PENDING', 'ACCEPTED', 'DELIVERING', 'DELIVERED', 'CANCELLED']) {
  context.currentFilter = 'ALL';
  context.ordersCache = [{ id: 'test', status, no: 'TEST', amount: 3, createdAt: new Date().toISOString() }];
  vm.runInContext(render + '\nrenderOrders();', context);
  assert.strictEqual(elements.orderRows.innerHTML.includes('onclick="cancelOrder('), ['PENDING', 'ACCEPTED', 'DELIVERING'].includes(status), status + ' 取消按钮');
}
const riderHtml = fs.readFileSync(path.join(__dirname, '../../admin/rider.html'), 'utf8');
const deliveryInfoFn = riderHtml.slice(riderHtml.indexOf('function deliveryInfo('), riderHtml.indexOf('\nfunction ', riderHtml.indexOf('function deliveryInfo(') + 1));
const cancelledDelivery = vm.runInNewContext(deliveryInfoFn + '\ndeliveryInfo({status:"CANCELLED",dueAt:"2026-11-08T00:00:00Z"})', { fmtDateTime: String });
assert.ok(cancelledDelivery.includes('订单已取消'));
assert.ok(!cancelledDelivery.includes('data-due=') && !cancelledDelivery.includes('截止：'), '骑手端取消单不启动或显示倒计时');
console.log('✓ 管理员取消、扣款撤销、余额恢复、终态保护与后台按钮检查通过');
