'use strict';
const assert = require('node:assert/strict');
const { quotePrint, quoteErrand, formatMoney } = require('../../admin/customer/pricing');
let passed = 0;
function check(name, run) { run(); passed++; console.log('PASS ' + name); }
check('odd duplex tail is charged as single-sided', () => {
  const q = quotePrint([{ pages: 3, copies: 1, duplex: true }]);
  assert.equal(q.totalCents, 120); assert.equal(q.sheets, 2);
});
check('39 pages use the 20-sheet tier for both kinds of sheet', () => {
  const q = quotePrint([{ pages: 39, copies: 1, duplex: true }]);
  assert.equal(q.totalCents, 1242); assert.equal(q.singleSheets, 1); assert.equal(q.doubleSheets, 19);
});
check('19/20 and 49/50 sheet thresholds apply to whole order', () => {
  for (const [pages, total] of [[19,950],[20,900],[49,2205],[50,2000]])
    assert.equal(quotePrint([{pages,copies:1,duplex:false}]).totalCents,total);
  assert.equal(quotePrint([{pages:40,copies:1,duplex:true}]).totalCents,1260);
  assert.equal(quotePrint([{pages:100,copies:1,duplex:true}]).totalCents,2800);
});
check('copies keep individual single-sided tails', () => {
  assert.equal(quotePrint([{pages:3,copies:10,duplex:true}]).totalCents,1080);
});
check('files share tier but never share a physical sheet', () => {
  const q=quotePrint([{pages:1,copies:10,duplex:true},{pages:2,copies:10,duplex:true}]);
  assert.equal(q.sheets,20); assert.equal(q.totalCents,1080);
});
check('invalid and missing quantities cannot produce a payable quote', () => {
  for (const pages of [0,-1,1.5,NaN,Infinity,null,undefined,'3'])
    assert.throws(()=>quotePrint([{pages,copies:1,duplex:true}]));
  for (const copies of [0,-1,1.5,10000])
    assert.throws(()=>quotePrint([{pages:3,copies,duplex:true}]));
  assert.throws(()=>quotePrint([]));
});
check('errand price is 2 yuan plus 1 yuan once when urgent', () => {
  assert.equal(quoteErrand(false).totalCents,200);
  assert.equal(quoteErrand(true).totalCents,300);
  assert.equal(quoteErrand(true).urgentCents,100);
});
check('format uses two decimal places',()=>assert.equal(formatMoney(1242),'12.42'));
console.log(`${passed} customer pricing checks passed`);
