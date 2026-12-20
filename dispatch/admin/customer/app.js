'use strict';
(() => {
  const miniappMode=new URLSearchParams(location.search).get('miniapp')==='1';
  if(miniappMode)document.documentElement.classList.add('miniapp-mode');
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const P = window.CustomerPricing;
  const D = window.CustomerDelivery;
  const W = window.CustomerWorkflow;
  const Sync = window.CustomerSync;
  const paths = {
    printer:'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6zM18 12h.01',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    receipt:'M5 3h14v19l-3-2-4 2-4-2-3 2V3zM9 7h6M9 11h6M9 15h3',
    user:'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    heart:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',
    headphones:'M3 14v-3a9 9 0 0 1 18 0v3M3 12h4v9H5a2 2 0 0 1-2-2v-7zM21 12h-4v9h2a2 2 0 0 0 2-2v-7z',
    chevron:'m9 5 7 7-7 7', check:'m5 12 4 4L19 6', arrow:'M4 12h16m-6-6 6 6-6 6',
    info:'M12 8h.01M12 11v6M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    bag:'M5 7h14l2 14H3L5 7zM8 7V5a4 4 0 0 1 8 0v2M8 11h.01M16 11h.01',
    box:'m12 3 9 5v10l-9 5-9-5V8l9-5zM3 8l9 5 9-5M12 13v10M7.5 5.5l9 5',
    pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    plus:'M12 5v14M5 12h14', close:'m6 6 12 12M18 6 6 18',
    upload:'M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
    shield:'m12 3 8 4v6c0 5-8 9-8 9s-8-4-8-9V7l8-4zm-4 9 3 3 5-6',
    tag:'M3 3h8l10 10-8 8L3 11V3zm4 4h.01',
    bolt:'m13 2-9 12h7l-1 8 10-12h-7l0-8',
    file:'M14 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9l-7-7zM14 2v7h7M7 14h10M7 18h7',
    minus:'M5 12h14', clock:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.file}"/></svg>`;
  function hydrateIcons(scope=document) { scope.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); el.setAttribute('aria-hidden','true'); }); }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const money = n => '¥' + P.formatMoney(n);
  const STORAGE_KEY = 'campus-print-preview-v1';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch { saved = {}; }
  const state = { service:'print', view:'home', files:[], address: validAddress(saved.address) ? saved.address : null,
    loggedIn: saved.loggedIn === true, orders: Array.isArray(saved.orders) ? saved.orders.filter(o => o && typeof o.id === 'string' && ['print','food','parcel'].includes(o.service)).slice(0,100) : [], currentOrderId:null, detailOrderId:null };
  const buildings = { '大一':['A栋','B栋'], '大二':['B栋','C栋','D栋'] };
  const serviceNames = {print:'文件打印', food:'外卖跑腿', parcel:'快递代取'};
  const statusNames = {unpaid:'待模拟付款', paid:'模拟付款完成', review:'待人工核价', cancelled:'已取消体验订单'};
  let toastTimer;
  let sharedRequestBusy=false;
  function toast(message) { clearTimeout(toastTimer); $('#toast').textContent=message; $('#toast').hidden=false; toastTimer=setTimeout(()=>$('#toast').hidden=true,3800); }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY,JSON.stringify({address:state.address,loggedIn:state.loggedIn,orders:state.orders.slice(0,100)})); }
    catch { toast('浏览器无法保存记录，关闭页面后本次体验数据可能丢失。'); }
  }
  function upsertSharedOrder(order){sharedRefreshQueue.invalidate();state.orders=[order,...state.orders.filter(item=>item.id!==order.id)].slice(0,100);persist();renderOrderCount();}
  const sharedRefreshQueue=Sync.createRefreshQueue(()=>Sync.request('/orders'),result=>{
    const previous=state.orders.find(order=>order.id===state.detailOrderId);
    state.orders=[...result.orders,...state.orders.filter(order=>!order.shared)].slice(0,100);
    persist();renderOrderCount();if(state.view==='orders')renderOrders();
    const current=state.orders.find(order=>order.id===state.detailOrderId);
    if(current&&$('#info-dialog').open&&JSON.stringify(current)!==JSON.stringify(previous))showOrderDetail(current);
  });
  const refreshSharedOrders=()=>sharedRefreshQueue.refresh();
  function validAddress(a) { return a && ['大一','大二'].includes(a.area) && ({'大一':['A栋','B栋'],'大二':['B栋','C栋','D栋']}[a.area]).includes(a.building) && typeof a.room==='string' && a.room.trim() && typeof a.name==='string' && a.name.trim() && /^1[3-9]\d{9}$/.test(a.phone); }
  const addressText = a => a ? `${a.area}寝室 · ${a.building} · ${a.room}室` : '';
  function renderAddress() {
    const a=state.address, box=$('#address-summary');
    box.classList.toggle('address-filled',!!a);
    box.innerHTML=a ? `<span data-icon="pin"></span><div><strong>${esc(addressText(a))}</strong><p>${esc(a.name)}　${esc(a.phone)}</p></div><button type="button" class="secondary-button" data-action="address">修改地址</button>` : `<span data-icon="pin"></span><div><strong>添加你的寝室地址</strong><p>选择年级、楼栋和寝室号，配送更准确。</p></div><button type="button" class="secondary-button" data-action="address">添加地址<span data-icon="plus"></span></button>`;
    $('#profile-address-text').textContent=a?`${addressText(a)}　${a.name}　${a.phone}`:'尚未添加地址';
    hydrateIcons(box);
  }
  function buildingOptions(value='') {
    const area=$('#address-area').value;
    $('#address-building').innerHTML='<option value="">请选择楼栋</option>'+buildings[area].map(b=>`<option value="${b}">${b}</option>`).join('');
    $('#address-building').value=buildings[area].includes(value)?value:'';
  }
  function showAddress() {
    const a=state.address;
    $('#address-area').value=a?.area || '大一'; buildingOptions(a?.building);
    $('#address-room').value=a?.room || ''; $('#address-name').value=a?.name || ''; $('#address-phone').value=a?.phone || '';
    $('#address-form-error').hidden=true;
    $$('#address-form [aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));
    $('#address-dialog').showModal();
  }
  $('#address-area').addEventListener('change',()=>buildingOptions());
  $('#address-form').addEventListener('submit',event=>{
    event.preventDefault();
    const a={area:$('#address-area').value,building:$('#address-building').value,room:$('#address-room').value.trim(),name:$('#address-name').value.trim(),phone:$('#address-phone').value.trim()};
    const invalid=[['#address-building',!buildings[a.area].includes(a.building),'请选择寝室楼栋。'],['#address-room',!a.room,'请填写寝室号。'],['#address-name',!a.name,'请填写联系人。'],['#address-phone',!/^1[3-9]\d{9}$/.test(a.phone),'请填写正确的 11 位手机号。']];
    for(const [selector,bad] of invalid) $(selector).setAttribute('aria-invalid',String(bad));
    const first=invalid.find(x=>x[1]);
    if(first){ $('#address-form-error').textContent=first[2]; $('#address-form-error').hidden=false; $(first[0]).focus(); return; }
    state.address=a; persist(); renderAddress(); $('#address-error').hidden=true; $('#address-dialog').close(); toast('寝室地址已保存');
  });
  function setService(service) {
    if(!serviceNames[service]) return;
    state.service=service;
    $$('.service-tab').forEach(el=>{const selected=el.dataset.service===service;el.classList.toggle('selected',selected);el.setAttribute('aria-selected',String(selected));el.tabIndex=selected?0:-1;});
    $('#service-panel').setAttribute('aria-labelledby','tab-'+service);
    for(const [id,key] of [['#print-details','print'],['#food-details','food'],['#parcel-details','parcel']]) $(id).hidden=service!==key;
    $('#details-title').textContent={print:'上传需要打印的文件',food:'填写取餐信息',parcel:'填写快递取件信息'}[service];
    $('#details-hint').textContent=service==='print'?'支持多个文件':'必填';
    $('#receipt-type').textContent=serviceNames[service];
    $$('.field-error').forEach(el=>{if(!el.closest('dialog'))el.hidden=true;});
    renderQuote();
    notifyPreview();
  }
  $$('.service-tab').forEach(el=>el.addEventListener('keydown',event=>{
    const tabs=$$('.service-tab'),i=tabs.indexOf(el);let next;
    if(event.key==='ArrowRight')next=(i+1)%tabs.length;
    if(event.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;
    if(event.key==='Home')next=0;if(event.key==='End')next=tabs.length-1;
    if(next!==undefined){event.preventDefault();setService(tabs[next].dataset.service);tabs[next].focus();}
  }));
  function renderFiles() {
    $('#file-list').innerHTML=state.files.map(f=>`<article class="file-card" data-file-id="${f.id}"><div class="file-heading"><span class="file-symbol" data-icon="file"></span><div class="file-name"><strong>${esc(f.name)}</strong><small>${f.sample?'示例文件':esc(f.sizeLabel)+' · 本机文件'} · ${f.pages===null?'待人工核页':f.pages+' 页'}</small></div><button type="button" class="icon-button" data-file-action="remove" aria-label="移除 ${esc(f.name)}"><span data-icon="close"></span></button></div><div class="file-controls"><div class="segmented" role="group" aria-label="${esc(f.name)} 打印方式"><button type="button" class="${!f.duplex?'active':''}" aria-pressed="${!f.duplex}" data-file-action="single">单面</button><button type="button" class="${f.duplex?'active':''}" aria-pressed="${f.duplex}" data-file-action="double">双面</button></div><label class="copy-stepper"><span>份数</span><button type="button" data-file-action="less" aria-label="减少 ${esc(f.name)} 份数" ${f.copies<=1?'disabled':''}>−</button><input type="number" min="1" max="999" value="${f.copies}" data-file-input="copies" aria-label="${esc(f.name)} 打印份数"><button type="button" data-file-action="more" aria-label="增加 ${esc(f.name)} 份数" ${f.copies>=999?'disabled':''}>+</button></label></div>${f.sample?`<label class="sample-pages">示例页数<input type="number" min="1" max="10000" value="${f.pages}" data-file-input="pages" aria-label="示例文件页数"><span>可修改，试试 3、39 或 100 页的价格</span></label>`:f.pages===null?'<p class="pending-file-note">预览不解析此文件页数；正式接入后自动识别 PDF，Office 文件由人工核页。</p>':''}</article>`).join('');
    hydrateIcons($('#file-list')); renderQuote();
  }
  function addSample() {
    state.files.push({id:crypto.randomUUID(),name:'课程讲义（示例）.pdf',pages:3,copies:1,duplex:true,sample:true});
    $('#file-error').hidden=true;renderFiles();toast('已添加 3 页示例，可修改页数、份数和单双面');
  }
  function addFiles(files) {
    const errors=[];
    for(const file of files) {
      if(state.files.length>=20){errors.push('每单最多选择 20 个文件');break;}
      const extension=file.name.split('.').pop().toLowerCase();
      if(!['pdf','doc','docx','xls','xlsx','ppt','pptx','jpg','jpeg','png'].includes(extension)){errors.push(file.name+'：暂不支持此格式');continue;}
      if(file.size===0||file.size>20*1024*1024){errors.push(file.name+'：文件为空或超过 20 MB');continue;}
      state.files.push({id:crypto.randomUUID(),name:file.name,sizeLabel:file.size<1024*1024?Math.max(1,Math.ceil(file.size/1024))+' KB':(file.size/1024/1024).toFixed(1)+' MB',pages:['jpg','jpeg','png'].includes(extension)?1:null,copies:1,duplex:true,sample:false});
    }
    $('#file-error').textContent=errors.join('；');$('#file-error').hidden=!errors.length;
    renderFiles();
  }
  $('#file-input').addEventListener('change',event=>{addFiles(event.target.files);event.target.value='';});
  const drop=$('#drop-zone');
  ['dragover','dragenter'].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add('dragover');}));
  drop.addEventListener('dragleave',()=>drop.classList.remove('dragover'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dragover');addFiles(e.dataTransfer.files);});
  document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});
  document.addEventListener('drop',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});
  $('#file-list').addEventListener('click',event=>{
    const button=event.target.closest('[data-file-action]');if(!button)return;
    const f=state.files.find(x=>x.id===button.closest('[data-file-id]').dataset.fileId);if(!f)return;
    switch(button.dataset.fileAction){case'remove':state.files=state.files.filter(x=>x.id!==f.id);break;case'single':f.duplex=false;break;case'double':f.duplex=true;break;case'less':f.copies=Math.max(1,f.copies-1);break;case'more':f.copies=Math.min(999,f.copies+1);break;}
    renderFiles();
  });
  $('#file-list').addEventListener('input',event=>{
    const input=event.target.closest('[data-file-input]');if(!input)return;
    const f=state.files.find(x=>x.id===input.closest('[data-file-id]').dataset.fileId);if(!f)return;
    const key=input.dataset.fileInput,n=Number(input.value),max=key==='pages'?10000:999;
    if(!Number.isInteger(n)||n<1||n>max){
      input.setAttribute('aria-invalid','true');$('#file-error').textContent=(key==='pages'?'页数':'份数')+`请输入 1～${max} 的整数`;$('#file-error').hidden=false;$('#submit-order').disabled=true;return;
    }
    input.removeAttribute('aria-invalid');f[key]=n;
    const card=input.closest('[data-file-id]');
    if(f.sample)card.querySelector('.file-name small').textContent='示例文件 · '+f.pages+' 页';
    card.querySelector('[data-file-action="less"]').disabled=f.copies<=1;
    card.querySelector('[data-file-action="more"]').disabled=f.copies>=999;
    $('#file-error').hidden=!$('#file-list [aria-invalid="true"]');
    $('#submit-order').disabled=!!$('#file-list [aria-invalid="true"]');renderQuote();
  });
  function getQuote() {
    if(state.service==='food')return P.quoteErrand($('#urgent').checked);
    if(state.service==='parcel'||!state.files.length||state.files.some(f=>f.pages===null))return null;
    return P.quotePrint(state.files);
  }
  const line=(label,value)=>`<div class="receipt-line"><span>${label}</span><strong>${value}</strong></div>`;
  function renderQuote() {
    const quote=getQuote(),service=state.service;
    $('#submit-order').disabled=sharedRequestBusy||(service==='print'&&!!$('#file-list [aria-invalid="true"]'));
    let lines='';
    $('#total-price').classList.remove('pending-total');$('#saving-note').hidden=true;
    if(service==='print'){
      $('#total-label').textContent='预计打印费';
      if(!state.files.length){
        lines=`<div class="receipt-empty"><span data-icon="receipt"></span><p>添加文件后，这里会自动算好价格。</p></div>`;
        $('#total-price').innerHTML='<small>¥</small>0.00';
      }else if(!quote){
        lines=`<div class="receipt-lines">${line('已选文件',state.files.length+' 个')}${line('文件页数','需人工核实')}${line('打印费用','核页后确定')}</div>`;
        $('#total-price').textContent='待核页';$('#total-price').classList.add('pending-total');
      }else{
        lines=`<div class="receipt-lines">${line('已选文件 / 实际用纸',state.files.length+' 个 / '+quote.sheets+' 张')}${quote.doubleSheets?line('双面 '+quote.doubleSheets+' 张 × '+money(quote.tier.double),money(quote.doubleCents)):''}${quote.singleSheets?line('单面 '+quote.singleSheets+' 张 × '+money(quote.tier.single),money(quote.singleCents)):''}${line('计价档位',quote.tier.label)}</div>`;
        $('#total-price').innerHTML='<small>¥</small>'+P.formatMoney(quote.totalCents);
        if(quote.savedCents){$('#saving-note').hidden=false;$('#saving-note').textContent='已享整单优惠，为你省下 '+money(quote.savedCents);}
      }
      $('#price-footnote').textContent='打印配送费由门店确认，暂不计入本次预览。';
      $('#submit-order').innerHTML=state.files.length&&!quote?'提交核页体验'+icon('arrow'):'确认订单'+icon('arrow');
    }else if(service==='food'){
      lines=`<div class="receipt-lines">${line('基础跑腿费',money(quote.baseCents))}${line('加急服务',quote.urgentCents?'+ '+money(quote.urgentCents):'未选择')}${line('服务方式','配送到寝室')}</div>`;
      $('#total-label').textContent='预计跑腿费';$('#total-price').innerHTML='<small>¥</small>'+P.formatMoney(quote.totalCents);
      $('#price-footnote').textContent='普通跑腿 2 元 / 次；加急另加 1 元。';$('#submit-order').innerHTML='确认订单'+icon('arrow');
    }else{
      lines=`<div class="receipt-lines">${line('服务类型','快递代取')}${line('包裹大小','取件拍照后审核')}${line('付款时间','核价确认后')}</div>`;
      $('#total-label').textContent='快递代取费';$('#total-price').textContent='待人工核价';$('#total-price').classList.add('pending-total');
      $('#price-footnote').textContent='先提交取件信息，审核员确认档位后报价。';$('#submit-order').innerHTML='提交代取体验'+icon('arrow');
    }
    $('#receipt-content').innerHTML=lines;hydrateIcons($('#receipt-content'));
  }
  $('#urgent').addEventListener('change',renderQuote);
  function renderAccount() {
    $('#account-label').textContent=state.loggedIn?'体验同学':'登录 / 注册';
    $('#profile-name').textContent=state.loggedIn?'你好，体验同学':'还未登录';
    $('#profile-description').textContent=state.loggedIn?'当前使用本机体验账号，未关联微信。':'体验登录后，可以模拟下单和付款。';
    $('#profile-login').textContent=state.loggedIn?'退出体验登录':'体验登录';
    $('#profile-login').dataset.action=state.loggedIn?'logout':'login';
  }
  function navigate(view, updateHash=true) {
    if(!['home','orders','profile'].includes(view))view='home';state.view=view;
    for(const v of ['home','orders','profile'])$('#'+v+'-view').hidden=v!==view;
    $$('[data-view]').forEach(el=>{if(el.closest('nav')){el.classList.toggle('active',el.dataset.view===view);if(el.dataset.view===view)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');}});
    $('#page-title').textContent={home:'在线下单',orders:'我的订单',profile:'个人中心'}[view];
    if(view==='orders')renderOrders();if(view==='profile'){renderAccount();renderAddress();}
    if(updateHash&&location.hash!=='#'+view)history.pushState(null,'','#'+view);
    window.scrollTo({top:0,behavior:'instant'});
    notifyPreview();
  }
  function notifyPreview(){if(miniappMode&&window.parent!==window)window.parent.postMessage({type:'campus-preview:scene',scene:state.view==='home'?state.service:state.view},location.origin);}
  window.addEventListener('message',event=>{
    if(!miniappMode||event.origin!==location.origin||event.source!==window.parent||event.data?.type!=='campus-preview:navigate')return;
    const scene=event.data.scene;
    if(['print','food','parcel'].includes(scene)){navigate('home');setService(scene);}
    else if(['orders','profile'].includes(scene))navigate(scene);
  });
  window.addEventListener('popstate',()=>navigate(location.hash.slice(1),false));
  window.addEventListener('hashchange',()=>{if(['home','orders','profile'].includes(location.hash.slice(1)))navigate(location.hash.slice(1),false);});
  function errorAt(selector,message,focusSelector) {
    const el=$(selector);el.textContent=message;el.hidden=false;el.scrollIntoView({block:'center',behavior:'instant'});if(focusSelector)$(focusSelector).focus({preventScroll:true});
  }
  async function submit() {
    if(sharedRequestBusy)return;
    $$('.field-error').forEach(el=>{if(!el.closest('dialog'))el.hidden=true;});
    if(!state.address){errorAt('#address-error','请先填写完整的寝室地址。','#address-summary button');return;}
    if(state.service==='print'&&!state.files.length){errorAt('#file-error','请先选择文件，或添加一份示例体验。','#file-input');return;}
    if(state.service==='food'&&(!$('#food-pickup').value.trim()||!$('#food-code').value.trim())){errorAt('#food-error','请填写取餐位置和取餐信息。',!$('#food-pickup').value.trim()?'#food-pickup':'#food-code');return;}
    if(state.service==='parcel'&&(!$('#parcel-pickup').value.trim()||!$('#parcel-code').value.trim())){errorAt('#parcel-error','请填写取件点和取件码。',!$('#parcel-pickup').value.trim()?'#parcel-pickup':'#parcel-code');return;}
    if(!state.loggedIn){$('#login-dialog').showModal();return;}
    const q=getQuote(),service=state.service;
    const order={id:crypto.randomUUID(),no:'TY'+Date.now().toString().slice(-10),service,status:q?'unpaid':'review',totalCents:q?.totalCents??null,quote:q,address:{...state.address},createdAt:new Date().toISOString(),note:$('#order-note').value.trim(),
      files:service==='print'?state.files.map(f=>({...f})):[],urgent:service==='food'&&$('#urgent').checked,
      pickup:service==='food'?$('#food-pickup').value.trim():service==='parcel'?$('#parcel-pickup').value.trim():'',
      code:service==='food'?$('#food-code').value.trim():service==='parcel'?$('#parcel-code').value.trim():''};
    sharedRequestBusy=true;$('#submit-order').disabled=true;
    try{
      const result=await Sync.request('/orders',order);
      upsertSharedOrder(result.order);state.currentOrderId=result.order.id;resetDraft();
      if(result.order.status==='review'){navigate('orders');toast('已同步到本机演示后台，等待人工核价');return;}
      showCheckout(result.order);
    }catch(error){toast(error.message);}
    finally{sharedRequestBusy=false;renderQuote();}
  }
  function resetDraft() {
    state.files=[];$('#file-input').value='';$('#order-note').value='';$('#food-pickup').value='';$('#food-code').value='';$('#parcel-pickup').value='';$('#parcel-code').value='';$('#urgent').checked=false;renderFiles();
  }
  function showCheckout(order) {
    state.currentOrderId=order.id;
    $('#checkout-title').textContent='确认体验订单';
    $('#checkout-body').innerHTML=`<div class="pay-amount"><small>¥</small>${P.formatMoney(order.totalCents)}</div><div class="checkout-address"><strong>${esc(serviceNames[order.service])} · ${esc(addressText(order.address))}</strong>${esc(order.address.name)}　${esc(order.address.phone)}${order.service==='print'?`<br>打印费 ${money(order.totalCents)}；配送费需门店另行确认。`:''}</div><div class="demo-box">这是模拟付款，仅演示支付后的界面。不会打开微信支付，不会扣款，也不会生成真实配送单。</div>`;
    $('#pay-button').disabled=false;$('#pay-button').textContent='模拟付款 '+money(order.totalCents);$('#checkout-dialog').showModal();
  }
  async function pay() {
    if(sharedRequestBusy)return;
    const order=state.orders.find(o=>o.id===state.currentOrderId);
    if(!order||order.status!=='unpaid'||!Number.isInteger(order.totalCents)||order.totalCents<=0){toast('订单当前不能模拟付款');return;}
    if(order.shared){
      sharedRequestBusy=true;$('#pay-button').disabled=true;
      try{const result=await Sync.request('/orders/'+encodeURIComponent(order.id)+'/actions',{action:'pay'});upsertSharedOrder(result.order);$('#checkout-dialog').close();navigate('orders');toast('模拟付款已同步到老板、骑手演示端，未实际扣款');}
      catch(error){toast(error.message);$('#pay-button').disabled=false;}
      finally{sharedRequestBusy=false;}
      return;
    }
    $('#pay-button').disabled=true;order.status='paid';order.paidAt=new Date().toISOString();
    if(order.service==='food'){order.deliveryStatus='WAITING';order.deliveryEvents=[{status:'WAITING',at:order.paidAt}];}
    persist();$('#checkout-dialog').close();navigate('orders');toast('模拟付款完成，未实际扣款');
  }
  function renderOrderCount() {
    const count=state.orders.filter(o=>o.status!=='cancelled').length;
    $('#order-count').textContent=count;$('#order-count').hidden=count===0;
  }
  function foodDeliverySummary(order){
    if(order.shared){const progress=W.getProgress(order);return `<p class="food-delivery-summary"><span>订单进度</span><strong>${esc(progress.label)}</strong>${order.workflowStatus==='RECEIVED'?`<span class="received-badge">${icon('check')}客户已确认收到</span>`:''}</p>`;}
    if(order.service!=='food')return '';
    return `<p class="food-delivery-summary"><span>配送进度</span><strong>${esc(D.getFoodProgress(order).label)}</strong></p>`;
  }
  function foodDeliveryDetail(order){
    if(order.service!=='food')return '';
    const progress=D.getFoodProgress(order);
    const nextLabels={ACCEPTED:'模拟外卖员接单',PICKED_UP:'模拟外卖员拿到外卖',DELIVERED:'模拟外卖员送到'};
    const timeline=progress.enabled?`<ol class="delivery-timeline" aria-label="外卖配送进度">${progress.steps.map((step,i)=>`<li class="${i<progress.index?'complete':i===progress.index?'current':'upcoming'}" ${i===progress.index?'aria-current="step"':''}><span class="delivery-dot" aria-hidden="true"></span><strong class="delivery-step-title">${esc(step.label)}</strong>${step.at?`<time datetime="${esc(step.at)}">${esc(new Date(step.at).toLocaleString('zh-CN',{hour12:false}))}</time>`:`<span class="delivery-step-pending">${i<=progress.index?'已完成':'尚未到此步骤'}</span>`}</li>`).join('')}</ol>`:'';
    const controls=progress.next?`<div class="delivery-demo-controls"><strong>预览演示控制</strong><p>仅切换本机体验状态。正式版由外卖员操作后同步，客户无需点击。</p><button type="button" class="secondary-button" id="delivery-advance" data-action="advance-delivery">${nextLabels[progress.next]}</button></div>`:progress.status==='DELIVERED'?'<p class="delivery-complete-note">本次配送演示已完成；不代表真实外卖已送到。</p>':'';
    return `<section class="delivery-progress ${progress.enabled?'':'inactive'}" aria-label="外卖配送状态"><h3 class="delivery-progress-title" id="delivery-status-heading" tabindex="-1">${icon(progress.status==='DELIVERED'?'check':'bag')}${esc(progress.label)}</h3><p class="delivery-progress-description">${esc(progress.description)}</p>${timeline}${controls}</section>`;
  }
  function showOrderDetail(order){
    state.detailOrderId=order.id;
    $('#info-title').textContent='体验订单详情';
    const q=order.quote;
    $('#info-body').innerHTML=`${order.shared?sharedDeliveryDetail(order):foodDeliveryDetail(order)}<div class="checkout-address"><strong>${esc(serviceNames[order.service])} · ${esc(statusNames[order.status])}</strong>订单号：${esc(order.no)}<br>${esc(addressText(order.address))}<br>${esc(order.address.name)}　${esc(order.address.phone)}</div>${order.service==='print'?order.files.map(f=>`<p>${esc(f.name)}：${f.pages===null?'待核页':f.pages+' 页'}，${f.copies} 份，${f.duplex?'双面':'单面'}</p>`).join(''):`<p>取件点：${esc(order.pickup)}</p><p>取件信息：${esc(order.code)}</p>`}${q&&order.service==='print'?`<h3>打印费用</h3><p>单面 ${q.singleSheets} 张 × ${money(q.tier.single)}<br>双面 ${q.doubleSheets} 张 × ${money(q.tier.double)}<br>${esc(q.tier.label)}，打印费 ${money(q.totalCents)}。配送费需门店确认。</p>`:''}${order.service==='food'?`<h3>跑腿费用</h3><p>基础跑腿费 ¥2.00${order.urgent?' + 加急费 ¥1.00':''}，合计 ${money(order.totalCents)}。</p>`:''}${order.service==='parcel'&&order.parcelSize?`<h3>人工核价</h3><p>${esc({small:'小件',medium:'中件',large:'大件'}[order.parcelSize]||order.parcelSize)} · ${money(order.totalCents)}</p>`:''}${order.note?`<h3>备注</h3><p>${esc(order.note)}</p>`:''}<div class="demo-box">${order.shared?'该体验订单在本机演示服务中与老板、骑手端共享；付款为模拟，未连接真实门店或骑手。':'体验订单只保存在本浏览器；不代表门店已接单、人工已审核或真实付款完成。'}</div>`;
    if(!$('#info-dialog').open)$('#info-dialog').showModal();
  }
  function sharedDeliveryDetail(order){
    const progress=W.getProgress(order);
    const actions=W.availableActions(order,'customer');
    const confirmed=order.workflowStatus==='RECEIVED';
    const photos=['pickup','delivery'].filter(kind=>order.photos?.[kind]).map(kind=>`<figure class="delivery-photo"><figcaption>${kind==='pickup'?'快递取件照片':'送达放置照片 · 查看放在哪里'}</figcaption><a href="${esc(order.photos[kind].url)}" target="_blank" rel="noopener"><img src="${esc(order.photos[kind].url)}" alt="${kind==='pickup'?'骑手上传的快递取件照片':'骑手上传的送达放置照片'}" loading="lazy"></a></figure>`).join('');
    const timeline=`<ol class="delivery-timeline" aria-label="订单处理进度">${progress.steps.map((step,i)=>`<li class="${i<progress.index?'complete':i===progress.index?'current':'upcoming'}" ${i===progress.index?'aria-current="step"':''}><span class="delivery-dot" aria-hidden="true"></span><strong class="delivery-step-title">${esc(step.label)}</strong>${step.at?`<time datetime="${esc(step.at)}">${esc(new Date(step.at).toLocaleString('zh-CN',{hour12:false}))}</time>`:'<span class="delivery-step-pending">尚未到此步骤</span>'}</li>`).join('')}</ol>`;
    const controls=actions.map(action=>action.action==='confirm_received'?'<button type="button" class="primary-button wide" data-action="confirm-received">确认已收到</button>':action.action==='pay'?'<button type="button" class="primary-button wide" data-action="shared-pay">确认报价并模拟付款</button>':'').join('');
    return `<section class="delivery-progress" aria-label="多端同步订单进度"><h3 class="delivery-progress-title" id="delivery-status-heading" tabindex="-1">${icon(confirmed?'check':'clock')}${esc(progress.label)}</h3><p class="delivery-progress-description">${esc(progress.description||'')}</p><p class="sync-status-note">进度由老板、骑手演示端同步</p>${timeline}${photos}${confirmed?`<p class="received-confirmation">${icon('check')}客户已确认收到</p>`:''}${controls}</section>`;
  }
  async function confirmReceived(){
    if(sharedRequestBusy)return;
    const order=state.orders.find(item=>item.id===state.detailOrderId);
    if(!order?.shared)return;
    sharedRequestBusy=true;
    const button=$('[data-action="confirm-received"]');if(button)button.disabled=true;
    try{const result=await Sync.request('/orders/'+encodeURIComponent(order.id)+'/actions',{action:'confirm_received'});upsertSharedOrder(result.order);renderOrders();showOrderDetail(result.order);$('#delivery-status-heading').focus({preventScroll:true});toast('已确认收到，老板和骑手端会同步显示');}
    catch(error){toast(error.message);if(button)button.disabled=false;}
    finally{sharedRequestBusy=false;}
  }
  function advanceDelivery(){
    const index=state.orders.findIndex(order=>order.id===state.detailOrderId);
    if(index<0||!$('#info-dialog').open)return;
    const order=state.orders[index],progress=D.getFoodProgress(order);
    if(!progress.next)return;
    state.orders[index]=D.advanceFoodDelivery(order,progress.next);
    persist();renderOrders();showOrderDetail(state.orders[index]);
    ($('#delivery-advance')||$('#delivery-status-heading')).focus({preventScroll:true});
    toast('演示状态：'+D.getFoodProgress(state.orders[index]).label);
  }
  $('#info-dialog').addEventListener('close',()=>{state.detailOrderId=null;});
  function renderOrders() {
    const list=$('#orders-list');
    if(!state.orders.length){list.innerHTML=`<div class="empty-state"><span data-icon="receipt"></span><h2>还没有订单</h2><p>从一份讲义开始，体验一次寝室配送下单。</p><button type="button" class="primary-button" data-view="home">去下单</button></div>`;hydrateIcons(list);return;}
    list.innerHTML=state.orders.map(o=>`<article class="order-card"><div class="order-card-head"><div><strong>${esc(serviceNames[o.service])}${o.urgent?' · 加急':''}</strong><small>${esc(o.no)}　${esc(new Date(o.createdAt).toLocaleString('zh-CN',{hour12:false}))}</small></div><span class="status-badge">${esc(statusNames[o.status]||o.status)}${!o.shared?' · 旧版本机体验':''}</span></div><p>${esc(addressText(o.address))}　${esc(o.address.name)}</p>${o.service==='print'?`<p>${o.files.map(f=>esc(f.name)).join('、')} ${o.quote?'· 共 '+o.quote.sheets+' 张纸':'· 等待核实页数'}</p>`:`<p>取件位置：${esc(o.pickup)}</p>`}${foodDeliverySummary(o)}<div class="order-card-footer"><span class="order-amount">${o.totalCents===null?'待核价':money(o.totalCents)}</span><button type="button" class="secondary-button" data-order-action="detail" data-order-id="${o.id}">订单详情</button>${o.status==='unpaid'?`${!o.shared?`<button type="button" class="secondary-button" data-order-action="cancel" data-order-id="${o.id}">取消体验单</button>`:''}<button type="button" class="primary-button" data-order-action="pay" data-order-id="${o.id}">模拟付款</button>`:''}</div></article>`).join('');
    renderOrderCount();
  }
  $('#orders-list').addEventListener('click',event=>{
    const button=event.target.closest('[data-order-action]');if(!button)return;
    const order=state.orders.find(o=>o.id===button.dataset.orderId);if(!order)return;
    if(button.dataset.orderAction==='pay'&&order.status==='unpaid')showCheckout(order);
    if(button.dataset.orderAction==='cancel'&&order.status==='unpaid'&&!order.shared){order.status='cancelled';persist();renderOrders();toast('已取消该体验订单');}
    if(button.dataset.orderAction==='detail')showOrderDetail(order);
  });
  function showInfo(kind) {
    state.detailOrderId=null;
    $('#info-title').textContent=kind==='prices'?'打印价目表':'服务说明';
    $('#info-body').innerHTML=kind==='prices'?`<p>按整单实际用纸张数选择优惠档位。不同文件、不同份数的尾页分别计算，不拼页。</p>${$('.price-table').outerHTML}<h3>奇数页，最后一张怎么算？</h3><p>3 页双面用 2 张纸：1 张双面 0.70 元 + 1 张单面 0.50 元，合计 1.20 元。</p><h3>满 20 张，整单都优惠</h3><p>39 页双面共 20 张纸：19 × 0.63 + 1 × 0.45 = 12.42 元。</p>`:`<h3>打印配送</h3><p>先选择寝室区域、楼栋和寝室号，再选择文件。预览中的文件只在本机选择，未上传至门店。示例可直接试算；实际 PDF、Office 文件显示待人工核页。</p><h3>外卖跑腿</h3><p>普通 2 元 / 次，加急另加 1 元。请填写准确的取餐位置和取餐信息。</p><h3>快递代取</h3><p>先提供取件码，骑手取件后拍照，由审核员判断大小件并核价。本预览不模拟审核结果、不预收快递费用。</p><h3>账号与付款</h3><p>当前仅提供本机体验登录、模拟付款。正式小程序将接入用户登录与真实收款。</p>`;
    $('#info-dialog').showModal();
  }
  document.addEventListener('click',event=>{
    const target=event.target.closest('button,a');if(!target)return;
    if(target.dataset.view){navigate(target.dataset.view);return;}
    if(target.dataset.service){setService(target.dataset.service);return;}
    if(target.hasAttribute('data-close')){target.closest('dialog').close();return;}
    switch(target.dataset.action){
      case'address':showAddress();break;
      case'sample':if(state.files.length>=20)toast('每单最多选择 20 个文件');else addSample();break;
      case'prices':showInfo('prices');break;case'help':showInfo('help');break;
      case'login':if(state.loggedIn)navigate('profile');else $('#login-dialog').showModal();break;
      case'demo-login':state.loggedIn=true;persist();renderAccount();$('#login-dialog').close();toast('已进入体验账号，请核对后确认下单');break;
      case'logout':state.loggedIn=false;persist();renderAccount();toast('已退出体验登录');break;
      case'submit':submit();break;case'pay':pay();break;case'advance-delivery':advanceDelivery();break;case'confirm-received':confirmReceived();break;case'shared-pay':{const order=state.orders.find(item=>item.id===state.detailOrderId);if(order){$('#info-dialog').close();showCheckout(order);}break;}
    }
  });
  $('#order-form').addEventListener('submit',e=>e.preventDefault());
  hydrateIcons(); renderAddress(); renderAccount(); renderQuote(); renderOrderCount(); setService('print');navigate(location.hash.slice(1)||'home',false);
  refreshSharedOrders().catch(error=>toast(error.message));
  Sync.subscribe(()=>refreshSharedOrders().catch(()=>{}));
})();
