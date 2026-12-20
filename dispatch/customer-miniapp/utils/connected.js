'use strict';
// Anonymous device access is issued by dispatch; it is not a WeChat login.
const {randomUUID}=require('./id');
function createConnected(wxApi,settings,read,save){
  const photoCache={};
  function base(){const value=settings.connectedBase;if(typeof value!=='string'||!/^http:\/\/127\.0\.0\.1:\d+$|^https:\/\/ygkldaq\.asia$/.test(value))throw new Error('业务接口地址仅允许本机验收服务或正式老板域名');return value;}
  function identity(){const value=read().connected;return value&&value.base===base()?value:null;}
  function headers(){const value=identity();if(!value||!value.token||value.active===false)throw new Error('请先开启本设备的访客身份');return {Authorization:'Bearer '+value.token};}
  function clear(){const value=read();delete value.connected;save(value);Object.keys(photoCache).forEach(key=>delete photoCache[key]);}
  function request(path,method,data,extra,anonymous){
    let address,header;try{address=base();header=Object.assign({'Content-Type':'application/json'},anonymous?{}:headers(),extra||{});}catch(e){return Promise.reject(e);}
    return new Promise((resolve,reject)=>wxApi.request({url:address+'/api/customer'+path,method:method||'GET',data:data||{},header,timeout:15000,success:r=>{
      if(r.statusCode===401){clear();return reject(new Error(r.data&&r.data.error||'设备访问凭证已失效，请重新开始使用'));}
      if(r.statusCode<200||r.statusCode>=300)return reject(new Error(r.data&&r.data.error||'业务服务请求失败，请重试'));
      if(!r.data||typeof r.data!=='object')return reject(new Error('业务服务返回格式无效'));
      resolve(r.data);
    },fail:()=>reject(new Error('未连上业务服务，请检查网络后重试，订单重试不会重复提交'))}));
  }
  async function login(){const existing=identity();if(existing&&existing.token){const current=read();current.connected.active=true;save(current);return existing.profile;}const result=await request('/session','POST',{},null,true);if(!result.token||!result.customer||!result.customer.id)throw new Error('设备身份创建失败，请重试');const value=read();value.connected={base:base(),token:result.token,profile:result.customer};save(value);return result.customer;}
  async function listOrders(){return (await request('/orders')).orders||[];}
  async function getOrder(id){return (await request('/orders/'+encodeURIComponent(id))).order||null;}
  async function createOrder(input){
    // Retry identity is retained on a failed request and discarded only after acknowledgement.
    headers();const fingerprint=JSON.stringify(input),value=read();const pending=value.connectedPending;
    const key=pending&&pending.base===base()&&pending.fingerprint===fingerprint?pending.key:randomUUID();
    value.connectedPending={base:base(),fingerprint,key};save(value);
    const result=await request('/orders','POST',input,{'Idempotency-Key':key});if(!result.order||!result.order.id)throw new Error('订单保存结果无效，请重试');
    const latest=read();if(latest.connectedPending&&latest.connectedPending.key===key){delete latest.connectedPending;save(latest);}return result.order;
  }
  async function act(id,action,payload){if(!['cancel','appeal','confirm_received'].includes(action))throw new Error('客户端只可取消、申诉或确认收到，付款请使用支付入口');return (await request('/orders/'+encodeURIComponent(id)+'/actions','POST',Object.assign({},payload||{},{action}))).order;}
  async function payOrder(id,quoteVersion){return request('/orders/'+encodeURIComponent(id)+'/payment','POST',{quoteVersion});}
  async function getPaymentStatus(id){return request('/orders/'+encodeURIComponent(id)+'/payment');}
  async function uploadFile(file,onProgress){
    const url=base()+'/api/customer/files',header=headers();if(!file.tempPath)throw new Error('本机文件已失效，请重新选择');
    return new Promise((resolve,reject)=>{const task=wxApi.uploadFile({url,filePath:file.tempPath,name:'file',formData:{name:file.name},header,timeout:30000,success:r=>{
      let result;try{result=typeof r.data==='string'?JSON.parse(r.data):r.data;}catch(e){return reject(new Error('业务服务返回的上传结果无效'));}
      if(r.statusCode===401){clear();return reject(new Error('设备访问凭证已失效，请重新开始使用'));}
      if(r.statusCode<200||r.statusCode>=300)return reject(new Error(result&&result.error||'原件上传失败，请重试'));
      if(!result||!result.file||!result.file.uploadId||!result.file.uploaded)return reject(new Error('业务服务未确认文件上传，请重试'));
      resolve(result.file);
    },fail:e=>reject(new Error(e&&e.errMsg||'原件上传失败，请重试'))});if(task&&task.onProgressUpdate&&typeof onProgress==='function')task.onProgressUpdate(e=>onProgress(e.progress));});
  }
  function getFileUrl(value){const address=base();const p=typeof value==='string'&&value.indexOf(address+'/')===0?value.slice(address.length):value;const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';if(typeof p!=='string'||!new RegExp('^/api/customer/orders/'+uuid+'/(?:files/'+uuid+'|photos/(?:pickup|delivery))$').test(p))throw new Error('文件地址不属于当前业务订单');return address+p;}
  function download(value){let url,header;try{url=getFileUrl(value);header=headers();}catch(e){return Promise.reject(e);}return new Promise((resolve,reject)=>wxApi.downloadFile({url,header,timeout:30000,success:r=>{if(r.statusCode===401)clear();if(r.statusCode!==200||!r.tempFilePath)return reject(new Error('订单附件下载失败，请重试'));resolve(r.tempFilePath);},fail:()=>reject(new Error('订单附件下载失败，请重试'))}));}
  async function hydratePhotos(order){
    if(!order)return order;const localPhotos={};
    for(const kind of ['pickup','delivery']){const photo=order.photos&&order.photos[kind];if(!photo||!photo.url)continue;const key=base()+'|'+(identity()&&identity().token)+'|'+photo.url+'|'+(photo.at||order.updatedAt||'');if(!photoCache[key])photoCache[key]=download(photo.url).catch(e=>{delete photoCache[key];throw e;});localPhotos[kind]=await photoCache[key];}
    return Object.assign({},order,{localPhotos});
  }
  function logout(){const value=read();if(value.connected){value.connected.active=false;save(value);}Object.keys(photoCache).forEach(key=>delete photoCache[key]);}
  return {login,isLoggedIn:()=>!!(identity()&&identity().token&&identity().active!==false),getProfile:()=>identity()&&identity().profile||null,logout,listOrders,getOrder,createOrder,act,payOrder,getPaymentStatus,uploadFile,getFileUrl,download,headers,hydratePhotos,base};
}
module.exports={createConnected};
