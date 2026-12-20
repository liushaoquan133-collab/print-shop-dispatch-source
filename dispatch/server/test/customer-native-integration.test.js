'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {createPreviewApi}=require('../../../scripts/lib/customer-preview-api');
const {createService}=require('../../customer-miniapp/utils/service');

const address={area:'大一',building:'A栋',room:'101',name:'联调同学',phone:'13800138000'};
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0N8AAAAASUVORK5CYII=';

async function environment(t){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'customer-native-integration-'));
  let handler=createPreviewApi({dataDir});
  const server=http.createServer((req,res)=>handler(req,res).then(found=>{if(!found){res.writeHead(404);res.end();}}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(dataDir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const storage={};
  const calls={requests:[],uploads:[]};
  const wxApi={
    getStorageSync:key=>storage[key],
    setStorageSync:(key,value)=>{storage[key]=JSON.parse(JSON.stringify(value));},
    request(options){
      calls.requests.push({method:options.method,url:options.url});
      fetch(options.url,{method:options.method,headers:options.header,body:options.method==='GET'?undefined:JSON.stringify(options.data)})
        .then(async response=>options.success({statusCode:response.status,data:await response.json()}))
        .catch(error=>options.fail({errMsg:error.message}));
    },
    uploadFile(options){
      calls.uploads.push({filePath:options.filePath,name:options.name,formData:options.formData});
      let progress;
      fs.readFile(options.filePath).then(async bytes=>{
        const body=new FormData();body.append(options.name,new Blob([bytes]),path.basename(options.filePath));
        for(const [key,value]of Object.entries(options.formData))body.append(key,value);
        const response=await fetch(options.url,{method:'POST',headers:options.header,body});
        if(progress)progress({progress:100});
        options.success({statusCode:response.status,data:await response.text()});
      }).catch(error=>options.fail({errMsg:error.message}));
      return{onProgressUpdate:callback=>{progress=callback;}};
    }
  };
  const service=createService(wxApi,{mode:'local',localBase:base});
  await service.loginDemo();
  async function act(order,role,action,payload={}){
    const response=await fetch(base+'/api/preview/orders/'+order.id+'/actions',{method:'POST',headers:{'Content-Type':'application/json','X-Preview-Role':role},body:JSON.stringify({action,...payload})});
    assert.equal(response.status,200,await response.clone().text());
    const result=(await response.json()).order;
    assert.equal((await service.getOrder(order.id)).workflowStatus,result.workflowStatus);
    return result;
  }
  async function verifyPersisted(order){
    const persisted=JSON.parse(await fs.readFile(path.join(dataDir,'orders.json'),'utf8')).find(item=>item.id===order.id);
    assert.deepEqual(persisted,order);
    handler=createPreviewApi({dataDir});
    assert.deepEqual(await service.getOrder(order.id),order);
    assert.deepEqual((await service.listOrders()).find(item=>item.id===order.id),order);
    assert.ok(calls.requests.some(call=>call.method==='GET'&&call.url===base+'/api/preview/orders'));
  }
  async function verifyPhoto(order,kind){
    const response=await fetch(base+order.photos[kind].url);
    assert.equal(response.status,200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(photo.split(',')[1],'base64'));
  }
  return{dataDir,base,service,calls,act,verifyPersisted,verifyPhoto};
}

test('native local print uploads a real three-page PDF and completes the merchant/rider/customer flow',async t=>{
  const e=await environment(t);
  const bytes=execFileSync(process.env.PREVIEW_PYTHON||'python',['-c','import sys\nfrom pypdf import PdfWriter\nw=PdfWriter()\nfor _ in range(3): w.add_blank_page(width=100,height=100)\nw.write(sys.stdout.buffer)']);
  const tempPath=path.join(e.dataDir,'native-fixture.pdf');await fs.writeFile(tempPath,bytes);
  const progress=[];
  const file=await e.service.uploadFile({name:'三页讲义.pdf',tempPath},value=>progress.push(value));
  assert.equal(file.pages,3);assert.equal(file.verified,true);assert.equal(file.uploaded,true);
  assert.deepEqual(progress,[100]);assert.equal(e.calls.uploads[0].name,'file');assert.equal(e.calls.uploads[0].formData.name,'三页讲义.pdf');
  let order=await e.service.createOrder({service:'print',address,files:[{...file,copies:1,duplex:true,pages:999}]});
  assert.equal(order.totalCents,120);assert.equal(order.files[0].pages,3);assert.equal(order.status,'unpaid');
  const original=await fetch(e.service.getFileUrl(order.files[0].downloadUrl));
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
  order=await e.service.act(order.id,'pay');assert.equal(order.status,'paid');
  for(const [role,action,status]of [['merchant','accept','ACCEPTED'],['merchant','start_print','PRINTING'],['merchant','finish_print','READY_FOR_DELIVERY'],['rider','start_delivery','DELIVERING']]){
    order=await e.act(order,role,action);assert.equal(order.workflowStatus,status);
  }
  order=await e.act(order,'rider','deliver',{photo});assert.equal(order.workflowStatus,'DELIVERED');await e.verifyPhoto(order,'delivery');
  order=await e.service.act(order.id,'confirm_received');assert.equal(order.workflowStatus,'RECEIVED');
  await e.verifyPersisted(order);
});

test('native local urgent food charges three yuan and finishes delivery and customer confirmation',async t=>{
  const e=await environment(t);
  let order=await e.service.createOrder({service:'food',address,pickup:'一食堂',code:'外卖尾号1234',urgent:true});
  assert.equal(order.totalCents,300);assert.equal(order.quote.urgentCents,100);
  order=await e.service.act(order.id,'pay');assert.equal(order.status,'paid');
  order=await e.act(order,'rider','accept');assert.equal(order.workflowStatus,'ACCEPTED');
  order=await e.act(order,'rider','pickup');assert.equal(order.workflowStatus,'DELIVERING');
  order=await e.act(order,'rider','deliver',{photo});assert.equal(order.workflowStatus,'DELIVERED');await e.verifyPhoto(order,'delivery');
  order=await e.service.act(order.id,'confirm_received');assert.equal(order.workflowStatus,'RECEIVED');
  await e.verifyPersisted(order);
});

test('native local parcel waits for pickup photo and merchant quote before payment and completion',async t=>{
  const e=await environment(t);
  let order=await e.service.createOrder({service:'parcel',address,pickup:'校园驿站',code:'3-21-1234'});
  assert.equal(order.status,'review');assert.equal(order.totalCents,null);
  order=await e.act(order,'rider','accept');assert.equal(order.workflowStatus,'ACCEPTED');
  order=await e.act(order,'rider','depart');assert.equal(order.workflowStatus,'TO_STATION');
  order=await e.act(order,'rider','pickup',{photo});assert.equal(order.workflowStatus,'VALUATING');await e.verifyPhoto(order,'pickup');
  order=await e.act(order,'merchant','quote',{parcelSize:'medium',amountCents:300});
  assert.equal(order.workflowStatus,'AWAITING_PAYMENT');assert.equal(order.totalCents,300);assert.equal(order.status,'unpaid');
  order=await e.service.act(order.id,'pay');assert.equal(order.status,'paid');assert.equal(order.workflowStatus,'DELIVERING');
  order=await e.act(order,'rider','deliver',{photo});assert.equal(order.workflowStatus,'DELIVERED');await e.verifyPhoto(order,'delivery');
  order=await e.service.act(order.id,'confirm_received');assert.equal(order.workflowStatus,'RECEIVED');
  await e.verifyPersisted(order);
});
