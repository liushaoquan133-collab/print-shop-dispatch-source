'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const store = require('../lib/store');
const auth = require('../lib/auth');
const orders = require('../lib/orders');
const riders = require('../lib/riders');
const finances = require('../lib/finances');

const primary = { id: 'a1', name: '老板', username: 'admin' };
const secondary = { id: 'a2', name: '老板2', username: 'admin2' };
const suffix = Date.now().toString(36);

const secondaryLogin = auth.login('admin2', process.env.DISPATCH_ADMIN2_PASSWORD || 'QAZwsx123456', 'admin');
assert.ok(secondaryLogin && secondaryLogin.id === 'a2', 'admin2 应能使用指定密码登录');
assert.strictEqual(secondaryLogin.isPrimary, false);

const first = orders.createOrder({
  fromAddr: '店', toAddr: '老板1测试-' + suffix, amount: 5,
  adminId: primary.id, adminName: primary.name,
}).order;
const second = orders.createOrder({
  fromAddr: '店', toAddr: '老板2测试-' + suffix, amount: 7,
  adminId: secondary.id, adminName: secondary.name,
}).order;

const secondaryOrders = orders.allOrders('ALL', secondary);
assert.ok(secondaryOrders.some(o => o.id === second.id), '老板2应看见自己的订单');
assert.ok(!secondaryOrders.some(o => o.id === first.id), '老板2不能看见老板1订单');
assert.ok(orders.allOrders('ALL', primary).some(o => o.id === second.id), '老板1应看见老板2订单');
assert.ok(!orders.cancelOrder(first.id, secondary).ok, '老板2不能操作老板1订单');
assert.ok(orders.updateDeliveryRule(second.id, { deliveryMinutes: 25, penaltyAmount: 3 }, secondary).ok, '老板2可管理自己的订单');

const summary = orders.amountSummary(primary);
assert.ok(summary.byAdminId.a1 >= 5 && summary.byAdminId.a2 >= 7, '老板1统计应按两个老板账号拆分金额');
assert.strictEqual(orders.amountSummary(secondary).byAdminId.a1, undefined, '老板2金额统计不能包含老板1');

const rider = store.load().riders[0];
assert.ok(rider, '测试数据中应至少有一个骑手');
first.riderId = rider.id;
first.riderName = rider.name;
first.status = orders.STATUS.DELIVERED;
first.deliveredAt = store.now();
finances.addAdjustment(rider.id, 3, '老板1测试调整', primary.name, primary.id);
const primaryRider = riders.list(primary).find(r => r.id === rider.id);
const secondaryRider = riders.list(secondary).find(r => r.id === rider.id);
assert.deepStrictEqual(secondaryRider.stats, primaryRider.stats, '老板2应完整看见骑手的订单、跑腿费、扣款、提现、人工调整和可提现统计');

const adminHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'index.html'), 'utf8');
const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
assert.match(adminHtml, /<th>操作人<\/th>/, '订单表应显示操作人');
assert.doesNotMatch(adminHtml, /只读：老板2不能编辑骑手/, '老板2界面不应显示骑手只读提示');
assert.match(adminHtml, /canManageRiders\(\) \? '<div class="rider-actions">/, '老板2界面仍应隐藏骑手操作按钮');
assert.match(serverJs, /requirePrimaryAdmin\(req\)/, '骑手写操作必须有老板1后端权限校验');

store.saveNow();
console.log('✓ 双老板账号、订单隔离、金额拆分和骑手只读权限检查通过');
