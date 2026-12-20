'use strict';
const assert=require('node:assert/strict');
const {getFoodProgress,advanceFoodDelivery}=require('../../admin/customer/delivery');
let passed=0;
function check(name,run){run();passed++;console.log('PASS '+name);}
const paid={id:'demo-food',service:'food',status:'paid',paidAt:'2026-11-06T10:00:00.000Z'};
check('paid food orders start waiting for a rider, including existing orders',()=>{
  const p=getFoodProgress(paid);assert.equal(p.status,'WAITING');assert.equal(p.label,'暂时无人接单');assert.equal(p.index,0);assert.equal(p.steps[0].at,paid.paidAt);
});
check('each rider milestone has a distinct status and timestamp',()=>{
  let order=paid;
  for(const [status,label,at] of [['ACCEPTED','外卖员已接单','2026-11-06T10:01:00.000Z'],['PICKED_UP','外卖员已拿到外卖','2026-11-06T10:02:00.000Z'],['DELIVERED','外卖员已送到','2026-11-06T10:03:00.000Z']]){
    order=advanceFoodDelivery(order,status,at);const p=getFoodProgress(order);assert.equal(p.label,label);assert.equal(p.steps[p.index].at,at);
  }
  assert.equal(order.status,'paid');assert.equal(paid.deliveryStatus,undefined);
  assert.equal(getFoodProgress(order).next,null);
  assert.equal(getFoodProgress(JSON.parse(JSON.stringify(order))).label,'外卖员已送到');
});
check('repeating a milestone does not duplicate history',()=>{
  const accepted=advanceFoodDelivery(paid,'ACCEPTED','2026-11-06T10:01:00.000Z');
  assert.equal(advanceFoodDelivery(accepted,'ACCEPTED','2026-11-06T10:02:00.000Z'),accepted);
  assert.equal(accepted.deliveryEvents.length,2);
});
check('cannot skip milestones or move delivered orders backwards',()=>{
  assert.throws(()=>advanceFoodDelivery(paid,'DELIVERED'));
  const accepted=advanceFoodDelivery(paid,'ACCEPTED');
  assert.throws(()=>advanceFoodDelivery(accepted,'WAITING'));
  const delivered=advanceFoodDelivery(advanceFoodDelivery(accepted,'PICKED_UP'),'DELIVERED');
  assert.throws(()=>advanceFoodDelivery(delivered,'ACCEPTED'));
});
check('unpaid, cancelled and non-food orders cannot show active delivery',()=>{
  for(const order of [{...paid,status:'unpaid'},{...paid,status:'cancelled'},{...paid,service:'parcel'},{...paid,service:'print'}]){
    assert.equal(getFoodProgress(order).enabled,false);assert.equal(getFoodProgress(order).next,null);assert.throws(()=>advanceFoodDelivery(order,'ACCEPTED'));
  }
  assert.equal(getFoodProgress({...paid,status:'unpaid'}).label,'待付款后安排配送');
  assert.equal(getFoodProgress({...paid,status:'cancelled'}).label,'订单已取消');
});
check('invalid event states or timestamps are rejected',()=>{
  assert.throws(()=>advanceFoodDelivery(paid,'NOT_A_STATE'));
  assert.throws(()=>advanceFoodDelivery(paid,'ACCEPTED','not a date'));
});
console.log(`${passed} delivery progress checks passed`);
