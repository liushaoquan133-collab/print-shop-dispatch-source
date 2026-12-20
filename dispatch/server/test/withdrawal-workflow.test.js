'use strict';
const assert = require('assert');
const path = require('path');
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const riders = require('../lib/riders');
const orders = require('../lib/orders');
const finances = require('../lib/finances');

const suffix = Date.now().toString(36);
const added = riders.add({ username: 'withdraw-' + suffix, password: '123456', name: '提现测试骑手' });
assert.ok(added.ok);
const rider = added.rider;
const order = orders.createOrder({ fromAddr: '店', toAddr: '宿舍', amount: 100, adminName: '老板' }).order;
orders.grabOrder(order.id, rider);
orders.riderUpdate(order.id, rider, 'delivering');
orders.riderUpdate(order.id, rider, 'deliver', 'data:image/jpeg;base64,' + 'a'.repeat(100));

assert.ok(!finances.requestWithdrawal(rider.id, 29.99, '').ok, '低于30元必须拒绝');
const first = finances.requestWithdrawal(rider.id, 60, '微信提现');
assert.ok(first.ok);
assert.strictEqual(first.request.status, 'PENDING');
assert.strictEqual(finances.walletFor(rider.id).availableBalance, 40, '待审核金额应被冻结，避免重复申请超额');
assert.ok(!finances.requestWithdrawal(rider.id, 50, '').ok, '冻结后余额不足应拒绝');

const approved = finances.reviewWithdrawal(first.request.id, true, '老板', 'a1');
assert.ok(approved.ok);
assert.strictEqual(approved.record.status, 'APPROVED');
assert.strictEqual(approved.wallet.availableBalance, 40);
assert.ok(!finances.reviewWithdrawal(first.request.id, true, '老板', 'a1').ok, '已审核申请不能重复处理');

const second = finances.requestWithdrawal(rider.id, 30, '第二次申请');
assert.ok(second.ok);
assert.strictEqual(finances.walletFor(rider.id).availableBalance, 10);
const rejected = finances.reviewWithdrawal(second.request.id, false, '老板', 'a1');
assert.ok(rejected.ok);
assert.strictEqual(rejected.record.status, 'REJECTED');
assert.strictEqual(rejected.wallet.availableBalance, 40, '不通过后冻结金额应释放');

const records = finances.listWithdrawalRequests('ALL').filter(r => r.riderId === rider.id);
assert.strictEqual(records.length, 2);
assert.ok(records.some(r => r.status === 'APPROVED' && r.balanceChange === -60));
assert.ok(records.some(r => r.status === 'REJECTED' && r.balanceChange === 0));
console.log('✓ 30元最低提现、余额冻结、老板通过/不通过与明细流水检查通过');
