'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const admin = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'index.html'), 'utf8');
const rider = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'rider.html'), 'utf8');

for (const id of ['fDeliveryMinutes', 'fPenaltyAmount', 'deliveryModal', 'penaltyRows', 'statPenalty']) {
  assert.match(admin, new RegExp('id="' + id + '"'), '老板端缺少 ' + id);
}
assert.match(admin, /\/api\/orders\/' \+ dmOrderId \+ '\/delivery-rule'/, '老板端应能修改单笔订单时限');
assert.match(admin, /\/api\/admin\/penalties/, '老板端应加载扣款记录');
assert.match(admin, /默认 20 分钟/, '加急单应提示默认 20 分钟');
const deliveryCellFn = admin.slice(admin.indexOf('function deliveryCell('), admin.indexOf('\nfunction ', admin.indexOf('function deliveryCell(') + 1));
const cancelledCell = vm.runInNewContext(deliveryCellFn + '\ndeliveryCell({status:"CANCELLED",dueAt:"2026-11-08T00:00:00Z"})');
assert.match(cancelledCell, /订单已取消/);
assert.doesNotMatch(cancelledCell, /data-due|截止/);
assert.match(rider, /抢单后 ' \+ o\.deliveryMinutes \+ ' 分钟内送达/, '骑手大厅应展示配送时限');
assert.match(rider, /function updateRiderCountdowns\(\)/, '骑手订单应显示倒计时');
assert.match(rider, /stats\.totalPenalty/, '骑手统计应展示超时扣款');

console.log('✓ 老板端与骑手端配送时限界面检查通过');
