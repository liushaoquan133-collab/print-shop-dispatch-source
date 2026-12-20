'use strict';
const assert = require('assert');
const path = require('path');
process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-test');
const riders = require('../lib/riders');
const orders = require('../lib/orders');
const finances = require('../lib/finances');

const suffix = Date.now().toString(36);
const added = riders.add({ username: 'wallet-' + suffix, password: '123456', name: '账本测试骑手' });
assert.ok(added.ok);
const rider = added.rider;
const order = orders.createOrder({ fromAddr: '打印店', toAddr: '宿舍', amount: 100, adminName: '老板' }).order;
orders.grabOrder(order.id, rider);
orders.riderUpdate(order.id, rider, 'delivering');
assert.ok(orders.riderUpdate(order.id, rider, 'deliver', 'data:image/jpeg;base64,' + 'a'.repeat(100)).ok);

let wallet = finances.walletFor(rider.id);
assert.strictEqual(wallet.availableBalance, 100, '送达后的跑腿费应进入可提现余额');

assert.ok(!finances.addWithdrawal(rider.id, 29.99, '', '老板').ok, '提现最低30元');
const withdrawal = finances.addWithdrawal(rider.id, 40, '微信转账', '老板');
assert.ok(withdrawal.ok);
assert.strictEqual(withdrawal.wallet.availableBalance, 60);
assert.ok(!finances.addWithdrawal(rider.id, 70, '', '老板').ok, '提现不能超过可提现余额');

assert.ok(finances.addAdjustment(rider.id, 2, '补贴', '老板').ok);
assert.ok(finances.addAdjustment(rider.id, -1, '修正金额', '老板').ok);
wallet = finances.walletFor(rider.id);
assert.strictEqual(wallet.totalWithdrawn, 40);
assert.strictEqual(wallet.totalAdjustment, 1);
assert.strictEqual(wallet.availableBalance, 61);

const records = finances.listRecords().filter(r => r.riderId === rider.id);
assert.strictEqual(records.length, 3);
assert.ok(records.every(r => r.createdAt && r.operator === '老板'));
assert.ok(records.some(r => r.type === 'WITHDRAWAL' && r.amount === 40));
assert.ok(records.some(r => r.type === 'ADJUSTMENT' && r.amount === -1));
assert.strictEqual(riders.list().find(r => r.id === rider.id).stats.availableBalance, 61);

console.log('✓ 骑手余额、提现限制、人工调整和资金流水检查通过');
