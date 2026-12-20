"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {spawn}=require('node:child_process');
const {createService}=require('../../customer-miniapp/utils/service');
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0N8AAAAASUVORK5CYII=';
test('connected native service cannot fake payment and cancels an unpaid actual dispatch order',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'customer-contract-'));
 const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const base='http://127.0.0.1:'+port;const child=spawn(process.execPath,[path.resolve(__dirname,'../server.js')],{env:{...process.env,PORT:String(port),DISPATCH_HOST:'127.0.0.1',DISPATCH_DATA_DIR:dir},stdio:'ignore',windowsHide:true});
 async function request(route,token,body){const res=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});const data=await res.json();assert.ok(res.ok,route+': '+res.status+' '+JSON.stringify(data));return data;}
 let storage={};const wx={getStorageSync:()=>storage,setStorageSync:(k,v)=>{storage=JSON.parse(JSON.stringify(v));},request:options=>{fetch(options.url,{method:options.method,headers:options.header,body:options.method==='GET'?undefined:JSON.stringify(options.data)}).then(async res=>options.success({statusCode:res.status,data:await res.json()})).catch(options.fail);},downloadFile:options=>{fetch(options.url,{headers:options.header}).then(async res=>{const bytes=await res.arrayBuffer();assert.ok(bytes.byteLength>0);options.success({statusCode:res.status,tempFilePath:'wxfile://actual-delivery'});}).catch(options.fail);}};
 try{
  let ready=false;for(let i=0;i<80;i++){try{if((await fetch(base+'/api/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,50));}assert.ok(ready);
  const service=createService(wx,{mode:'connected',connectedBase:base});await service.loginConnected();
  let o=await service.createOrder({service:'food',address:{area:'大一',building:'B栋',room:'302',name:'合同联调',phone:'13800000000'},pickup:'食堂',code:'测试001',files:[]});assert.equal(o.totalCents,200);assert.equal(o.paymentStatus,'UNPAID');
  await assert.rejects(()=>service.act(o.id,'confirm_quote',{}));
  await assert.rejects(()=>service.payOrder(o.id,o.quoteVersion),/未配置|付款/);
  o=await service.getOrder(o.id);assert.equal(o.paymentStatus,'UNPAID');
  o=await service.act(o.id,'cancel',{reason:'真实接口未付款取消验收'});assert.equal(o.status,'cancelled');assert.equal(o.refund.status,'NONE');
  assert.equal((await service.getOrder(o.id)).status,'cancelled');
  assert.equal(o.paidAt,undefined);
 }finally{if(child.exitCode===null){await new Promise(r=>{child.once('exit',r);child.kill();});}const resolved=path.resolve(dir);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});}
});
