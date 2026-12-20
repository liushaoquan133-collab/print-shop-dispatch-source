'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../../customer-miniapp');
function page(name,service){let definition;vm.runInNewContext(fs.readFileSync(path.join(root,'pages',name,name+'.js'),'utf8'),{Page:value=>{definition=value;},require:specifier=>specifier.endsWith('/service')?service:require(path.resolve(root,'pages',name,specifier)),wx:{navigateTo:()=>{},showToast:()=>{}},Date,console});const instance=Object.assign({},definition);instance.data=JSON.parse(JSON.stringify(definition.data));instance.setData=function(data){Object.assign(this.data,data);};return instance;}
test('native project has all registered pages, native tabs, local assets and no rider AppID',()=>{
  const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8'));
  const project=JSON.parse(fs.readFileSync(path.join(root,'project.config.json'),'utf8'));
  assert.match(project.appid,/^(touristappid|wx[0-9a-f]{16})$/);
  const riderProject=JSON.parse(fs.readFileSync(path.resolve(root,'../miniapp/project.config.json'),'utf8'));
  assert.notEqual(project.appid,riderProject.appid,'customer draft must not borrow the rider AppID');assert.equal(app.pages.length,6);
  for(const name of app.pages)for(const suffix of ['.js','.json','.wxml','.wxss'])assert.ok(fs.existsSync(path.join(root,name+suffix)),name+suffix);
  for(const tab of app.tabBar.list){assert.ok(app.pages.includes(tab.pagePath));for(const icon of [tab.iconPath,tab.selectedIconPath])assert.ok(fs.statSync(path.join(root,icon)).size<40000);}
  for(const name of app.pages){const template=fs.readFileSync(path.join(root,name+'.wxml'),'utf8');assert.equal(/<web-view\b/i.test(template),false,'must use native pages');}
});
test('native visibility directives use data bindings instead of always-true literal strings',()=>{
  const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8'));
  for(const name of app.pages){const template=fs.readFileSync(path.join(root,name+'.wxml'),'utf8');for(const match of template.matchAll(/wx:(?:if|elif)="([^"]*)"/g))assert.match(match[1],/^\{\{[\s\S]+\}\}$/,name+' has a literal conditional: '+match[1]);}
});
test('successful home submission clears the draft so returning does not create duplicates',async()=>{
  let calls=0;const service={isLoggedIn:()=>true,createOrder:async()=>{calls++;return{id:'created'};}};
  const home=page('home',service);home.data.address={area:'大一',building:'B栋',room:'302',name:'同学',phone:'13800000000'};home.data.files=[{id:'f',name:'demo.pdf',pages:3,copies:1,duplex:true,sample:true}];
  await home.submitOrder();assert.equal(home.data.files.length,0);await home.submitOrder();assert.equal(calls,1);
});
test('parcel does not inherit food-only urgent selection',async()=>{
  let payload;const service={isLoggedIn:()=>true,createOrder:async value=>{payload=value;return{id:'parcel'};}};
  const home=page('home',service);Object.assign(home.data,{service:'parcel',address:{area:'大一',building:'B栋',room:'302',name:'同学',phone:'13800000000'},urgent:true,pickup:'驿站',code:'演示取件码'});
  await home.submitOrder();assert.equal(payload.urgent,false);
});
test('slow native order reads are not repeatedly invalidated by the polling interval',async()=>{
  for(const name of ['orders','detail']){
    let resolve,calls=0;const pending=new Promise(r=>{resolve=r;});
    const service={listOrders:()=>{calls++;return pending;},getOrder:()=>{calls++;return pending;}};
    const instance=page(name,service);instance._visible=true;instance._seq=0;instance._id='slow-order';instance.data.loggedIn=true;
    const first=instance.reload();const overlapping=instance.reload(true);assert.equal(calls,1,name+' started an overlapping read');
    const order={id:'slow-order',no:'DEMO',service:'food',status:'paid',totalCents:200,address:{area:'大一',building:'B栋',room:'302'},workflowStatus:'SUBMITTED',events:[],photos:{}};
    resolve(name==='orders'?[order]:order);await Promise.all([first,overlapping]);assert.equal(instance.data.loading,false);assert.equal(name==='orders'?instance.data.orders.length:instance.data.order.id,name==='orders'?1:'slow-order');
  }
});

test('native address picker always opens at a valid row before any selection',()=>{
 const address=page('address',{getAddress:()=>null});
 assert.ok(address.data.areaIndex>=0 && address.data.areaIndex<address.data.areas.length);
 address.chooseArea({detail:{value:0}});
 assert.equal(address.data.area,'大一');
 assert.ok(address.data.buildingIndex>=0 && address.data.buildingIndex<address.data.buildings.length);
 address.chooseBuilding({detail:{value:0}});assert.equal(address.data.building,'A栋');
 address.chooseArea({detail:{value:1}});assert.equal(address.data.area,'大二');assert.equal(address.data.building,'');
 assert.ok(address.data.buildingIndex>=0 && address.data.buildingIndex<address.data.buildings.length);
});
test('native address picker ignores invalid events without corrupting saved selection',()=>{
 const address=page('address',{getAddress:()=>null});address.chooseArea({detail:{value:0}});address.chooseBuilding({detail:{value:0}});
 const before=JSON.stringify(address.data);
 for(const value of [-1,99,undefined,'bad']){address.chooseArea({detail:{value}});address.chooseBuilding({detail:{value}});assert.equal(JSON.stringify(address.data),before);}
});

test('address supports explicit region and building taps without native picker state',()=>{
 const address=page('address',{getAddress:()=>null});
 address.chooseArea({currentTarget:{dataset:{index:1}}});assert.equal(address.data.area,'大二');
 address.chooseBuilding({currentTarget:{dataset:{index:2}}});assert.equal(address.data.building,'D栋');
});
