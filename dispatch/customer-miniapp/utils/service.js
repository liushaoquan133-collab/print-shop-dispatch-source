'use strict';
const config=require('../config');
const W=require('./workflow');
const {createConnected}=require('./connected');
const STORAGE='campus-customer-native-v1';
const DEMO_PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0N8AAAAASUVORK5CYII=';
function createService(wxApi,options){
  const settings=Object.assign({},config,options||{});
  function read(){if(!wxApi)return {};const value=wxApi.getStorageSync(STORAGE);return value&&typeof value==='object'?JSON.parse(JSON.stringify(value)):{};}
  function save(value){if(!wxApi)throw new Error('微信运行环境尚未就绪');wxApi.setStorageSync(STORAGE,value);}
  const connected=createConnected(wxApi,settings,read,save);
  function getMode(){const mode=read().mode||settings.mode;return ['demo','local','connected'].indexOf(mode)>=0?mode:'production';}
  function ensureSupported(){if(getMode()==='production')throw new Error('正式客户接口尚未接入，请使用演示模式');}
  function isLoggedIn(){return getMode()==='connected'?connected.isLoggedIn():!!read().profile;}
  function ensureLogin(){if(!isLoggedIn())throw new Error('请先体验登录后再下单');}
  function validateAddress(a){if(!a||!['大一','大二'].includes(a.area)||!({'大一':['A栋','B栋'],'大二':['B栋','C栋','D栋']}[a.area]).includes(a.building)||!String(a.room||'').trim()||!String(a.name||'').trim()||!/^1[3-9]\d{9}$/.test(a.phone))throw new Error('请填写正确的区域、楼栋、寝室号、联系人和11位手机号');}
  function ensureLocalBase(){if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(settings.localBase))throw new Error('本地联调仅允许当前电脑的127.0.0.1预览服务');}
  async function uploadFile(file,onProgress){
    ensureSupported();ensureLogin();
    if(getMode()==='connected')return connected.uploadFile(file,onProgress);
    if(getMode()==='demo')return Object.assign({},file,{pages:/\.(jpe?g|png)$/i.test(file.name)?1:null,uploaded:false});
    ensureLocalBase();
    if(!file.tempPath)throw new Error('本机文件已失效，请重新选择');
    return new Promise(function(resolve,reject){
      const task=wxApi.uploadFile({url:settings.localBase+'/api/preview/files',filePath:file.tempPath,name:'file',formData:{name:file.name},header:{'X-Preview-Role':'customer'},timeout:30000,
        success:function(res){let data;try{data=typeof res.data==='string'?JSON.parse(res.data):res.data;}catch(e){return reject(new Error('本地后台返回的上传结果无效'));}
          if(res.statusCode<200||res.statusCode>=300)return reject(new Error(data&&data.error||'文件上传失败'));
          if(!data||!data.file||!data.file.uploadId||data.file.uploaded!==true)return reject(new Error('本地后台未确认文件上传，请重试'));
          resolve(data.file);},
        fail:function(err){reject(new Error(err&&err.errMsg||'未连上本地演示后台，文件未上传，请重试'));}});
      if(task&&task.onProgressUpdate&&typeof onProgress==='function')task.onProgressUpdate(function(event){onProgress(event.progress);});
    });
  }
  function getFileUrl(value){
    ensureSupported();if(getMode()==='connected')return connected.getFileUrl(value);if(getMode()!=='local')throw new Error('仅本地联调可查看已上传原文件');ensureLocalBase();
    const path=typeof value==='string'&&value.indexOf(settings.localBase+'/')===0?value.slice(settings.localBase.length):value;
    if(typeof path!=='string'||!/^\/api\/preview\/[A-Za-z0-9_/-]+$/.test(path)||path.indexOf('//')>=0)throw new Error('原文件地址不属于本地演示后台');
    return settings.localBase+path;
  }
  function request(path,method,data){
    if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(settings.localBase))return Promise.reject(new Error('本地联调仅允许当前电脑的127.0.0.1预览服务'));
    return new Promise(function(resolve,reject){wxApi.request({url:settings.localBase+'/api/preview'+path,method:method||'GET',data:data||{},timeout:10000,header:{'Content-Type':'application/json','X-Preview-Role':'customer'},success:function(res){if(res.statusCode>=200&&res.statusCode<300)resolve(res.data);else reject(new Error(res.data&&res.data.error||'本地联调请求失败'));},fail:function(){reject(new Error('未连上本地演示服务。请在电脑启动 npm run preview:customer，并检查开发者工具域名校验设置'));}});});
  }
  function storeOrder(order){const value=read();value.orders=[order].concat((value.orders||[]).filter(function(item){return item.id!==order.id;})).slice(0,100);save(value);return JSON.parse(JSON.stringify(order));}
  async function listOrders(){ensureSupported();ensureLogin();if(getMode()==='connected')return connected.listOrders();if(getMode()==='local'){const result=await request('/orders');return result.orders||[];}return read().orders||[];}
  async function getOrder(id){ensureSupported();ensureLogin();if(getMode()==='connected')return connected.getOrder(id);const orders=await listOrders();return orders.find(function(order){return order.id===id;})||null;}
  async function createOrder(input){
    ensureSupported();ensureLogin();validateAddress(input.address);
    const safe=Object.assign({},input,{files:(input.files||[]).map(function(file){return {id:file.id,uploadId:file.uploadId,name:file.name,pages:file.pages,copies:file.copies,duplex:file.duplex,sample:file.sample,sizeLabel:file.sizeLabel,verified:file.verified,reviewReason:file.reviewReason};})});
    if(getMode()==='connected')return connected.createOrder(safe);
    if(getMode()==='local'){const result=await request('/orders','POST',safe);return result.order;}
    const order=W.createOrder(safe);order.shared=false;return storeOrder(order);
  }
  async function act(id,action,payload){
    ensureSupported();ensureLogin();if(getMode()==='connected')return connected.act(id,action,payload);if(['pay','confirm_received'].indexOf(action)<0)throw new Error('客户端不能执行老板或骑手的操作');
    if(getMode()==='local'){const result=await request('/orders/'+encodeURIComponent(id)+'/actions','POST',Object.assign({},payload||{},{action:action}));return result.order;}
    const order=await getOrder(id);if(!order)throw new Error('订单不存在');return storeOrder(W.transition(order,'customer',action,payload||{}));
  }
  function getDemoAction(order){
    if(getMode()!=='demo'||!order)return null;
    for(const role of ['merchant','rider']){
      const action=W.availableActions(order,role).find(function(item){return !item.pagesRequired;});
      if(action){const payload={};if(action.photoRequired)payload.photo=DEMO_PNG;if(action.quoteRequired){payload.parcelSize='medium';payload.amountCents=300;}
        return {action:action.action,label:action.quoteRequired?'模拟核价（中件3元）':'模拟'+action.label,role:role,payload:payload};}
    }
    return null;
  }
  async function demoAdvance(id){
    ensureSupported();ensureLogin();if(getMode()!=='demo')throw new Error('本地联调模式下请由老板或骑手页面操作');
    const order=await getOrder(id),next=getDemoAction(order);if(!next)throw new Error('当前步骤需要客户付款、确认收到或人工核页');
    const updated=W.transition(order,next.role,next.action,next.payload);
    if(next.payload.photo){const kind=next.action==='deliver'?'delivery':'pickup';updated.photos[kind].url='/assets/demo-photo.png';}
    return storeOrder(updated);
  }
  return {getMode:getMode,setMode:function(mode){if(['demo','local','connected'].indexOf(mode)<0)throw new Error('正式模式未开放，暂不能连接生产');const value=read();value.mode=mode;save(value);},isLoggedIn:isLoggedIn,
    getProfile:function(){return getMode()==='connected'?connected.getProfile():read().profile||null;},loginDemo:async function(){ensureSupported();const value=read();value.profile={name:'体验同学',demo:true};save(value);return value.profile;},logout:function(){if(getMode()==='connected')return connected.logout();const value=read();delete value.profile;save(value);},
    getAddress:function(){return read().address||null;},saveAddress:function(a){validateAddress(a);const value=read();value.address={area:a.area,building:a.building,room:a.room.trim(),name:a.name.trim(),phone:a.phone};save(value);},
    payOrder:function(id,version){ensureLogin();if(getMode()!=='connected')throw new Error('真实支付仅在业务模式开放');return connected.payOrder(id,version);},getPaymentStatus:function(id){ensureLogin();if(getMode()!=='connected')throw new Error('仅业务模式可查询支付');return connected.getPaymentStatus(id);},loginConnected:connected.login,hydratePhotos:function(order){return getMode()==='connected'?connected.hydratePhotos(order):Promise.resolve(order);},getDownloadHeaders:function(){return getMode()==='connected'?connected.headers():{'X-Preview-Role':'customer'};},getConnectedBase:connected.base,listOrders:listOrders,getOrder:getOrder,createOrder:createOrder,uploadFile:uploadFile,getFileUrl:getFileUrl,act:act,getDemoAction:getDemoAction,demoAdvance:demoAdvance};
}
const singleton=createService(typeof wx!=='undefined'?wx:null,config);
module.exports=Object.assign(singleton,{createService:createService});
