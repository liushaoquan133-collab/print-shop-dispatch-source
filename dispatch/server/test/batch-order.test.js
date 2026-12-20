'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.DISPATCH_DATA_DIR = path.join(__dirname, '..', '..', 'data-batch-test');
const store = require('../lib/store');
const orders = require('../lib/orders');
const adminHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'index.html'), 'utf8');

const first = orders.createOrdersBatch([
  { fromAddr: '打印店', toAddr: '2号楼302', amount: 3, note: '王同学' },
  { fromAddr: '打印店', toAddr: '5号楼416', amount: 4, note: '李同学', urgent: true },
], { adminId: 'a1', adminName: '老板' });
assert.ok(first.ok, '批量发单应成功');
assert.strictEqual(first.orders.length, 2);
assert.strictEqual(first.orders[0].createdByAdminId, 'a1');
assert.strictEqual(first.orders[1].deliveryMinutes, 20, '加急单默认20分钟');

const merged = orders.createOrdersBatch([
  { fromAddr: '打印店', toAddr: '同地址302', amount: 3, batchNotes: ['王同学'] },
  { fromAddr: '打印店', toAddr: '同地址302', amount: 4, batchNotes: ['李同学'] },
], { adminId: 'a1', adminName: '老板' });
assert.ok(merged.ok && merged.orders.length === 1, '相同送达地址应合并成一个订单');
assert.strictEqual(merged.orders[0].amount, 7, '合并订单的跑腿费应相加');
assert.deepStrictEqual(merged.orders[0].batchNotes, ['王同学', '李同学'], '合并订单应保留分开的备注');
assert.match(adminHtml, /const effectiveNote = note \|\| commonNote/, '每行应优先使用自己的备注，空白时使用公共备注');
assert.match(adminHtml, /id="batchMergePreview"/, '批量发单页应显示合并结果预览');

const before = store.load().orders.length;
const failed = orders.createOrdersBatch([
  { fromAddr: '打印店', toAddr: '8号楼101', amount: 3 },
  { fromAddr: '打印店', toAddr: '', amount: 3 },
], { adminId: 'a1', adminName: '老板' });
assert.ok(!failed.ok && failed.index === 1, '批量发单应指出失败行');
assert.strictEqual(store.load().orders.length, before, '批量失败时不得只发布一部分');

store.saveNow();
console.log('✓ 批量发单、加急默认值和失败回滚检查通过');
