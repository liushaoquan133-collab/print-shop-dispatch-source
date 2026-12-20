'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createService}=require('../../customer-miniapp/utils/service');
const {orderView}=require('../../customer-miniapp/utils/view-model');
function environment(){const storage={};const calls=[];const wx={getStorageSync:key=>storage[key],setStorageSync:(key,value)=>{storage[key]=JSON.parse(JSON.stringify(value));},removeStorageSync:key=>{delete storage[key];},request:options=>{calls.push(options);options.success({statusCode:200,data:{orders:[]}});}};return{wx,storage,calls,service:createService(wx,{mode:'demo',localBase:'http://127.0.0.1:8920',productionBase:'https://ygkldaq.asia'})};}
const address={area:'大一',building:'B栋',room:'302',name:'体验同学',phone:'13800000000'};
const input=service=>({service,address,files:service==='print'?[{id:'f1',name:'讲义示例.pdf',pages:3,copies:1,duplex:true,sample:true}]:[],pickup:'演示取件处',code:'演示取件码',note:''});
test('draft uses separate demo identity and cannot create orders without login',async()=>{
  const e=environment();assert.equal(e.service.isLoggedIn(),false);await assert.rejects(()=>e.service.createOrder(input('food')));
  await e.service.loginDemo();assert.equal(e.service.isLoggedIn(),true);assert.equal(e.service.getProfile().name,'体验同学');assert.equal(e.calls.length,0);
});
test('food draft supports payment, rider steps and customer-only confirmation',async()=>{
  const {service}=environment();await service.loginDemo();let o=await service.createOrder(input('food'));assert.equal(o.totalCents,200);
  assert.equal(orderView(o,'demo').canConfirm,false);o=await service.act(o.id,'pay');
  while(service.getDemoAction(o))o=await service.demoAdvance(o.id);
  assert.equal(o.workflowStatus,'DELIVERED');assert.equal(orderView(o,'demo').canConfirm,true);assert.ok(orderView(o,'demo').deliveryPhotoUrl);
  o=await service.act(o.id,'confirm_received');assert.equal(orderView(o,'demo').confirmed,true);
  await assert.rejects(()=>service.demoAdvance(o.id));
});
test('print preserves odd-sheet pricing and unknown real files remain pending review',async()=>{
  const {service}=environment();await service.loginDemo();let o=await service.createOrder(input('print'));assert.equal(o.totalCents,120);o=await service.act(o.id,'pay');
  while(service.getDemoAction(o))o=await service.demoAdvance(o.id);
  assert.equal(o.workflowStatus,'DELIVERED');
  const unknown=input('print');unknown.files[0].pages=null;unknown.files[0].sample=false;o=await service.createOrder(unknown);assert.equal(o.totalCents,null);assert.equal(orderView(o,'demo').amountText,'待核价');assert.equal(service.getDemoAction(o),null);
});
test('parcel stops at quotation until customer simulates payment',async()=>{
  const {service}=environment();await service.loginDemo();let o=await service.createOrder(input('parcel'));
  while(service.getDemoAction(o))o=await service.demoAdvance(o.id);
  assert.equal(o.workflowStatus,'AWAITING_PAYMENT');assert.equal(o.totalCents,300);assert.equal(orderView(o,'demo').canPay,true);
  o=await service.act(o.id,'pay');assert.equal(o.workflowStatus,'DELIVERING');o=await service.demoAdvance(o.id);o=await service.act(o.id,'confirm_received');assert.equal(o.workflowStatus,'RECEIVED');
});
test('local mode only uses the isolated preview API and cannot act as a rider',async()=>{
  const e=environment();await e.service.loginDemo();e.service.setMode('local');await e.service.listOrders();assert.equal(e.calls[0].url,'http://127.0.0.1:8920/api/preview/orders');assert.equal(e.calls[0].header['X-Preview-Role'],'customer');await assert.rejects(()=>e.service.demoAdvance('any'));
  assert.throws(()=>e.service.setMode('production'));assert.equal(e.calls.some(c=>c.url.startsWith('https://ygkldaq.asia')),false);
});
test('invalid dormitory addresses are rejected and demo records survive service recreation',async()=>{
  const e=environment();assert.throws(()=>e.service.saveAddress({...address,area:'大一',building:'D栋'}));assert.throws(()=>e.service.saveAddress({...address,phone:'123'}));e.service.saveAddress(address);assert.deepEqual(e.service.getAddress(),address);
  await e.service.loginDemo();const o=await e.service.createOrder(input('food'));const next=createService(e.wx,{mode:'demo'});assert.equal((await next.getOrder(o.id)).id,o.id);e.service.logout();assert.equal(e.service.isLoggedIn(),false);
});
