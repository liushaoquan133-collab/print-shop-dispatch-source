const { test } = require('node:test');
const assert = require('node:assert/strict');
let W; try { W = require('../../admin/customer/workflow'); } catch { W = {}; }
const address = { area:'大一',building:'A栋',room:'101',name:'测试',phone:'13800138000' };
const draft = service => ({ service,address,pickup:'校园驿站',code:'1234',files:service==='print'?[{id:'f1',name:'讲义.pdf',pages:3,copies:1,duplex:true}]:[] });
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=';
test('creates authoritative orders, charges odd duplex pages correctly', () => {
 assert.equal(typeof W.createOrder,'function');
 const o=W.createOrder({...draft('print'),totalCents:1,status:'paid',workflowStatus:'RECEIVED'});
 assert.equal(o.totalCents,120); assert.equal(o.status,'unpaid'); assert.equal(o.workflowStatus,'SUBMITTED'); assert.equal(o.shared,true);
});
test('food delivery requires payment, photo and customer confirmation',()=>{
 let o=W.createOrder(draft('food')); const original=JSON.stringify(o);
 assert.throws(()=>W.transition(o,'rider','accept')); assert.throws(()=>W.transition(o,'merchant','accept'));
 o=W.transition(o,'customer','pay'); o=W.transition(o,'rider','accept'); o=W.transition(o,'rider','pickup');
 assert.throws(()=>W.transition(o,'customer','confirm_received')); assert.throws(()=>W.transition(o,'rider','deliver'));
 o=W.transition(o,'rider','deliver',{photo}); assert.equal(o.workflowStatus,'DELIVERED');
 o=W.transition(o,'customer','confirm_received'); assert.equal(o.workflowStatus,'RECEIVED'); assert.deepEqual(W.availableActions(o,'rider'),[]);
 assert.equal(JSON.parse(original).status,'unpaid'); assert.equal(W.getProgress(o).steps.at(-1).status,'RECEIVED');
});
test('print review, quotation and full merchant/rider chain',()=>{
 const input=draft('print'); input.files[0].pages=null;
 let o=W.createOrder(input); assert.equal(o.status,'review'); assert.throws(()=>W.transition(o,'merchant','accept'));
 o=W.transition(o,'merchant','quote',{pages:[{id:'f1',pages:3}]}); assert.equal(o.totalCents,120);
 for(const [role,action,payload] of [['customer','pay'],['merchant','accept'],['merchant','start_print'],['merchant','finish_print'],['rider','start_delivery'],['rider','deliver',{photo}],['customer','confirm_received']])o=W.transition(o,role,action,payload);
 assert.equal(o.workflowStatus,'RECEIVED');
});
test('parcel must reach station, upload pickup, quote and pay before delivery',()=>{
 let o=W.createOrder(draft('parcel')); assert.throws(()=>W.transition(o,'customer','pay'));
 o=W.transition(o,'rider','accept'); o=W.transition(o,'rider','depart'); assert.throws(()=>W.transition(o,'rider','pickup'));
 o=W.transition(o,'rider','pickup',{photo}); assert.equal(o.workflowStatus,'VALUATING');
 assert.throws(()=>W.transition(o,'merchant','quote',{parcelSize:'small',amountCents:0}));
 o=W.transition(o,'merchant','quote',{parcelSize:'large',amountCents:700}); assert.equal(o.workflowStatus,'AWAITING_PAYMENT');
 assert.throws(()=>W.transition(o,'rider','deliver',{photo})); o=W.transition(o,'customer','pay'); assert.equal(o.workflowStatus,'DELIVERING');
 o=W.transition(o,'rider','deliver',{photo});o=W.transition(o,'customer','confirm_received');assert.equal(o.workflowStatus,'RECEIVED');
});
test('rejects malformed creation and print metadata',()=>{
 for(const input of [null,{},draft('other'),{...draft('food'),address:null},{...draft('food'),pickup:''},{...draft('print'),files:[]}])assert.throws(()=>W.createOrder(input));
 for(const bad of [0,-1,1.5,'3']){const input=draft('print'); input.files[0].pages=bad;assert.throws(()=>W.createOrder(input));}
});
test('invalid manual page quote is a client error and leaves original unchanged',()=>{
 const input=draft('print');input.files[0].pages=null;const o=W.createOrder(input);
 assert.throws(()=>W.transition(o,'merchant','quote',{pages:[{id:'f1',pages:0}]}),e=>e.statusCode===400);
 assert.equal(o.status,'review');assert.equal(o.files[0].pages,null);
});
test('service progress uses explicit customer-facing wording and accepts 500-char codes',()=>{
 let o=W.createOrder({...draft('food'),code:'x'.repeat(500)});assert.equal(W.getProgress(o).steps[0].label,'暂时无人接单');
 o=W.transition(o,'customer','pay');assert.equal(W.getProgress(o).label,'暂时无人接单');
 o=W.transition(o,'rider','accept');assert.equal(W.getProgress(o).label,'外卖员已接单');
 assert.throws(()=>W.createOrder({...draft('food'),code:''}));
 assert.equal(W.getProgress(W.createOrder(draft('print'))).steps[0].label,'已发单');
});
module.exports={draft,photo};
