'use strict';
(() => {
  const frame=document.querySelector('#miniapp-frame');
  const titles={print:['首页 · 打印下单','先填写寝室地址，再上传文件。奇数尾页按单面价计算，优惠按整单实际张数生效。'],food:['首页 · 外卖跑腿','填写取餐位置与取餐信息。普通 2 元，加急另加 1 元，右侧费用随选择更新。'],parcel:['首页 · 快递代取','客户先发取件码，骑手取件拍照后人工核价；未核价时不要求付款。'],orders:['我的订单','查看本机体验记录、待付款和待核价状态。模拟付款与真实支付明确区分。'],profile:['我的 · 登录与地址','体验登录入口、常用寝室地址。正式版将接入微信身份与真实收款。']};
  let current='print';
  function select(scene,send=true){
    if(!titles[scene])return;current=scene;
    document.querySelectorAll('[data-scene]').forEach(button=>{button.classList.toggle('selected',button.dataset.scene===scene);button.setAttribute('aria-pressed',String(button.dataset.scene===scene));});
    document.querySelector('#scene-title').textContent=titles[scene][0];document.querySelector('#scene-description').textContent=titles[scene][1];
    if(send)frame.contentWindow.postMessage({type:'campus-preview:navigate',scene},location.origin);
  }
  document.querySelectorAll('[data-scene]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.scene)));
  frame.addEventListener('load',()=>select(current));
  window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='campus-preview:scene')select(event.data.scene,false);});
})();
