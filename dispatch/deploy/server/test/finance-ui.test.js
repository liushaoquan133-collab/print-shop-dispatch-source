'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const admin = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'index.html'), 'utf8');
const rider = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'rider.html'), 'utf8');
assert.match(rider, /stats\.todayEarn/, '骑手端应显示当天跑腿费字段');
assert.match(rider, /每日跑腿费/, '骑手端应标明每日跑腿费');
assert.doesNotMatch(rider, /累计跑腿费/, '骑手端不应继续显示累计跑腿费');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

for (const id of ['statBalance', 'financeRows', 'financeModal', 'fmAmount', 'fmNote']) {
  assert.match(admin, new RegExp('id="' + id + '"'), '老板端缺少 ' + id);
}
assert.match(admin, /openFinanceModal[^\n]+adjustment/, '骑手卡片应有调整余额入口');
assert.match(admin, /\/api\/admin\/finance-records/, '老板端应读取资金流水');
assert.match(admin, /reviewWithdrawal/, '老板端应有提现审核操作');
assert.match(admin, /withdrawalAlert/, '老板端应有待审核提现提醒');
assert.match(server, /\/api\/rider\/withdrawals/, '后端应提供骑手提现申请接口');
assert.match(server, /withdrawalReviewMatch/, '后端应提供老板提现审核接口');
assert.match(server, /adjustmentMatch/, '后端应提供余额调整接口');
assert.match(rider, /stats\.availableBalance/, '骑手端应显示可提现余额');
assert.match(rider, /id="walletModal"/, '骑手端应有零钱二级菜单');
assert.match(rider, /提现零钱明细/, '零钱菜单应显示提现明细');
assert.match(rider, /每次最低提现金额为 30 元/, '骑手端应提示最低提现金额');
assert.doesNotMatch(rider, /<div class="label">人工调整<\/div>/, '骑手我的界面不应显示人工调整');
assert.doesNotMatch(rider, /<div class="label">累计提现<\/div>/, '骑手我的界面不应显示累计提现');
assert.doesNotMatch(rider, /<div class="label">扣款后收入<\/div>/, '骑手我的界面不应显示扣款后收入');

console.log('✓ 骑手零钱、提现申请与老板审核界面检查通过');
