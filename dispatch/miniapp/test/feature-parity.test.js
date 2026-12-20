'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

const hallView = read('pages/hall/hall.wxml');
const ordersView = read('pages/my-orders/my-orders.wxml');
const profileView = read('pages/profile/profile.wxml');
const profileLogic = read('pages/profile/profile.js');

assert.match(hallView, /deliveryRuleText/, '大厅应显示配送时限与超时扣款规则');
assert.match(ordersView, /deliveryStateText/, '我的订单应显示实时配送状态');
assert.match(ordersView, /activePenaltyAmount/, '我的订单应显示有效超时扣款');
assert.match(profileView, /availableBalance/, '个人页应显示可提现余额');
assert.match(profileView, /pendingWithdrawal/, '个人页应显示审核中金额');
assert.match(profileView, /withdrawals/, '零钱弹层应显示提现记录');
assert.match(profileLogic, /api\.post\('\/api\/rider\/withdrawals'/, '小程序应能提交提现申请');
assert.match(profileLogic, /amount < 30/, '小程序应在前端校验最低 30 元');

console.log('✓ 小程序余额、提现和超时扣款页面契约检查通过');
