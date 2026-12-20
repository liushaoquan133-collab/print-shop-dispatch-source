'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const riderHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'admin', 'rider.html'), 'utf8');

assert.match(riderHtml, /id="refreshBtn"[^>]+onclick="refreshCurrent\(true\)"/, '骑手端应显示手动刷新按钮');
assert.match(riderHtml, /cache:\s*'no-store'/, '订单请求应绕过浏览器缓存');
assert.match(riderHtml, /visibilitychange[^\n]+refreshAfterResume/, '从手机后台返回时应自动刷新');
assert.match(riderHtml, /window\.addEventListener\('online', refreshAfterResume\)/, '网络恢复时应自动刷新');
assert.match(riderHtml, /if \(t === 'hall'\) \{ renderHall\(\); loadHall\(\); \}/, '切回接单大厅时应立即刷新');

console.log('✓ 骑手端手动刷新与后台恢复刷新检查通过');
