(() => {
  'use strict';
  const role = new URLSearchParams(location.search).get('role') === 'rider' ? 'rider' : 'merchant';
  const $ = id => document.getElementById(id);
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const types = { print:'文件打印', food:'外卖跑腿', parcel:'快递代取' };
  const payment = { unpaid:'待模拟付款', paid:'已模拟付款', review:'待人工核价', cancelled:'已取消' };
  const money = cents => cents !== null && cents !== undefined && cents !== '' && Number.isFinite(Number(cents)) ? `¥${(Number(cents) / 100).toFixed(2)}` : '待核价';
  const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString('zh-CN', {hour12:false}) : '';
  const drafts = new Map();
  let orders = [], selected = '', busy = false, lastDetail = '', loading = false, reloadAgain = false;
  const workflow = window.CustomerWorkflow;
  $('role-title').textContent = role === 'merchant' ? '老板工作台' : '骑手工作台';
  $(`${role}-tab`).classList.add('active');
  $(`${role}-tab`).setAttribute('aria-current', 'page');
  function message(text) { $('message').textContent = text; $('message').hidden = !text; }
  function getDraft(orderId, action) {
    const key = `${orderId}:${action}`;
    if (!drafts.has(key)) drafts.set(key, {});
    return drafts.get(key);
  }
  function photoUrl(photo) {
    const url = photo && photo.url;
    return typeof url === 'string' && (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(url) || /^\/api\/preview\/orders\/[a-f0-9-]+\/photos\/(pickup|delivery)$/.test(url)) ? url : '';
  }
  function renderList() {
    $('order-count').textContent = orders.length;
    $('order-list').innerHTML = orders.length ? orders.map(order => `<button type="button" class="order-card ${order.id === selected ? 'selected' : ''}" data-order="${escape(order.id)}" aria-pressed="${order.id === selected}"><strong>${escape(types[order.service] || '校园服务')}</strong><span class="card-progress">${escape(workflow.getProgress(order).label)}</span><small>${escape(order.no || order.id)}</small></button>`).join('') : '<p class="empty">还没有订单，请先在客户端下单。</p>';
  }
  function photoBlock(order, kind, label) {
    const photo = order.photos && order.photos[kind];
    const url = photoUrl(photo);
    return `<figure>${url ? `<img src="${escape(url)}" alt="${escape(label)}" loading="lazy">` : '<div class="photo-empty">尚未提交照片</div>'}<figcaption>${escape(label)}${photo ? ` · ${escape(date(photo.at))}` : ''}</figcaption></figure>`;
  }
  function actionForm(order, item) {
    const draft = getDraft(order.id, item.action);
    const files = Array.isArray(order.files) ? order.files : [];
    return `<form class="action-form" data-action="${escape(item.action)}"><h3>${escape(item.label)}</h3>${item.pagesRequired ? `<p class="hint">请核对每个文件的实际页数，再确认打印费用。</p>${files.map(file => `<label class="field"><span>${escape(file.name)} · 实际页数</span><input type="number" min="1" max="10000" step="1" required data-page="${escape(file.id)}" value="${escape(draft.pages && draft.pages[file.id] || file.pages || '')}"></label>`).join('')}` : ''}${item.quoteRequired ? `<label class="field"><span>快递大小件</span><select name="parcelSize" required><option value="">请选择实际大小</option>${[['small','小件'],['medium','中件'],['large','大件']].map(([value,label]) => `<option value="${value}" ${draft.parcelSize === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="field"><span>本单核价金额（元）</span><input name="amount" type="number" inputmode="decimal" min="0.01" max="10000" step="0.01" required placeholder="核对后填写金额" value="${escape(draft.amount || '')}"></label><p class="hint">没有预设业务价格，核价后客户需模拟付款。</p>` : ''}${item.photoRequired ? `<label class="field"><span>${item.action === 'pickup' ? '快递取件照片' : '送达放置照片'}</span><input name="photo-file" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="hint">PNG / JPEG / WebP，最大 2 MB。可上传实拍图片或使用明确标注的演示照片。</p><button class="secondary-button demo-photo" type="button">使用演示照片</button><div class="photo-draft">${draft.photo ? `<img class="photo-preview" src="${escape(draft.photo)}" alt="待提交照片预览"><p class="hint">${draft.demo ? '演示照片 · 非真实配送证据' : '照片已选，点击下方按钮后才会提交。'}</p>` : ''}</div>` : ''}<button class="primary-button" type="submit">${escape(item.label)}</button></form>`;
  }
  function renderDetail(force = false) {
    const order = orders.find(item => item.id === selected);
    if (!order) {
      if (lastDetail) $('order-detail').innerHTML = '<div class="empty detail-empty"><h2>等待第一份订单</h2><p>在客户页面提交订单后，这里会自动同步。</p></div>';
      lastDetail = '';
      return;
    }
    const signature = JSON.stringify(order);
    if (busy || (!force && signature === lastDetail)) return;
    lastDetail = signature;
    const progress = workflow.getProgress(order), actions = workflow.availableActions(order, role);
    const address = order.address || {}, files = Array.isArray(order.files) ? order.files : [];
    $('order-detail').innerHTML = `<article class="panel"><div class="detail-heading"><div><h2>${escape(types[order.service] || '校园服务')}</h2><p class="order-no">${escape(order.no || order.id)}</p></div><span class="pill">${escape(payment[order.status] || '本机体验订单')}</span></div><h3 class="progress-title">${escape(progress.label)}</h3><p class="description">${escape(progress.description)}</p><ol class="steps">${(progress.steps || []).map((step,index) => `<li class="${index < progress.index ? 'done' : index === progress.index ? 'current' : ''}">${escape(step.label)}</li>`).join('')}</ol><dl class="detail-grid"><div><dt>订单金额</dt><dd>${order.service === 'parcel' && !order.totalCents ? '待人工核价' : money(order.totalCents)}</dd></div><div><dt>付款状态</dt><dd>${escape(payment[order.status] || order.status)}</dd></div><div><dt>送达地址</dt><dd>${escape([address.area,address.building,address.room].filter(Boolean).join(' · ') || '未填写')}</dd></div><div><dt>收件人</dt><dd>${escape([address.name,address.phone].filter(Boolean).join(' · ') || '未填写')}</dd></div>${order.pickup ? `<div><dt>取件 / 取餐位置</dt><dd>${escape(order.pickup)}</dd></div>` : ''}${order.code ? `<div><dt>取件信息</dt><dd>${escape(order.code)}</dd></div>` : ''}${order.note ? `<div><dt>客户备注</dt><dd>${escape(order.note)}</dd></div>` : ''}</dl>${files.length ? `<div>${files.map(file => `<div class="file-row">${escape(file.name)}${typeof file.downloadUrl === 'string' && /^\/api\/preview\/orders\/[0-9a-f-]{36}\/files\/[0-9a-f-]{36}$/.test(file.downloadUrl) ? `<a href="${escape(file.downloadUrl)}" download>下载原件</a>` : ''}<small>${escape(file.pages || '待核')} 页 · ${escape(file.copies || 1)} 份 · ${file.duplex ? '双面' : '单面'}</small></div>`).join('')}</div>` : ''}</article><section class="panel"><h2>当前可操作</h2>${actions.length ? actions.map(item => actionForm(order,item)).join('') : `<p class="hint">当前阶段无需${role === 'merchant' ? '老板' : '骑手'}操作，等待其他角色推进。</p>`}</section><section class="panel"><h2>照片记录</h2><p class="hint">带“演示照片”标注的图片仅供流程演示，不是真实配送证据。</p><div class="photo-grid">${photoBlock(order,'pickup','快递取件照片')}${photoBlock(order,'delivery','送达放置照片')}</div></section><section class="panel"><h2>处理记录</h2><ol class="history">${(order.events || []).map(event => `<li><strong>${escape(event.label || event.description || event.action || (progress.steps || []).find(step => step.status === event.status)?.label || event.status || '订单更新')}</strong>${(event.role || event.by) ? ` · ${escape({merchant:'老板',rider:'骑手',customer:'客户'}[event.role || event.by] || event.role || event.by)}` : ''}<time>${escape(date(event.at || event.createdAt))}</time></li>`).join('') || '<li>暂无处理记录</li>'}</ol></section>`;
  }
  async function loadOrders() {
    if (loading) { reloadAgain = true; return; }
    loading = true;
    try {
      const response = await fetch('/api/preview/orders', {cache:'no-store'});
      if (!response.ok) throw new Error('本机订单读取失败，请确认预览服务已启动。');
      const data = await response.json();
      orders = Array.isArray(data.orders) ? data.orders : [];
      if (!orders.some(order => order.id === selected)) selected = orders[0] && orders[0].id || '';
      renderList(); renderDetail();
    } catch (error) { message(error.message); }
    finally { loading = false; if (reloadAgain) { reloadAgain = false; loadOrders(); } }
  }
  $('order-list').addEventListener('click', event => {
    const button = event.target.closest('[data-order]');
    if (!button || busy) return;
    selected = button.dataset.order; message(''); renderList(); renderDetail(true);
  });
  $('refresh').addEventListener('click', () => { message(''); loadOrders(); });
  $('order-detail').addEventListener('input', event => {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    const draft = getDraft(selected,form.dataset.action);
    if (event.target.dataset.page) { draft.pages ||= {}; draft.pages[event.target.dataset.page] = event.target.value; }
    else if (['parcelSize','amount'].includes(event.target.name)) draft[event.target.name] = event.target.value;
  });
  function showPhoto(form, draft) {
    const container = form.querySelector('.photo-draft');
    container.innerHTML = `<img class="photo-preview" src="${escape(draft.photo)}" alt="待提交照片预览"><p class="hint">${draft.demo ? '演示照片 · 非真实配送证据' : '照片已选，点击下方按钮后才会提交。'}</p>`;
  }
  $('order-detail').addEventListener('change', async event => {
    if (event.target.name !== 'photo-file') return;
    const form = event.target.closest('form'), file = event.target.files[0];
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      event.target.value = ''; message('请选择 2 MB 以内的 PNG、JPEG 或 WebP 图片。'); return;
    }
    const orderId = selected, action = form.dataset.action, draft = getDraft(orderId,action);
    try {
      const photo = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('照片读取失败，请重新选择。')); reader.readAsDataURL(file); });
      draft.photo = photo; draft.demo = false;
      if (selected === orderId) { const current = [...$('order-detail').querySelectorAll('form')].find(item => item.dataset.action === action); if (current) showPhoto(current,draft); }
      message('');
    } catch (error) { message(error.message); }
  });
  $('order-detail').addEventListener('click', event => {
    if (!event.target.closest('.demo-photo')) return;
    const form = event.target.closest('form'), draft = getDraft(selected,form.dataset.action);
    const pickup = form.dataset.action === 'pickup', canvas = document.createElement('canvas');
    canvas.width = 960; canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e7f0e8'; ctx.fillRect(0,0,960,640);
    ctx.fillStyle = '#d3e2d5'; ctx.fillRect(555,75,270,460);
    ctx.fillStyle = '#51765b'; ctx.fillRect(576,96,228,425);
    ctx.fillStyle = '#b98b59'; ctx.fillRect(305,348,225,178);
    ctx.strokeStyle = '#8f693f'; ctx.lineWidth = 5; ctx.strokeRect(305,348,225,178);
    ctx.fillStyle = '#203d2d'; ctx.font = 'bold 38px sans-serif'; ctx.fillText('演示照片',55,95);
    ctx.font = '26px sans-serif'; ctx.fillText(pickup ? '快递取件 · 非真实配送' : '寝室门口 · 非真实配送',55,145);
    ctx.fillStyle = '#fff'; ctx.fillRect(0,552,960,88);
    ctx.fillStyle = '#36543e'; ctx.font = '22px sans-serif'; ctx.fillText('仅供本机流程演示，不作为真实配送凭证',55,600);
    draft.photo = canvas.toDataURL('image/png'); draft.demo = true; showPhoto(form,draft); message('');
  });
  $('order-detail').addEventListener('submit', async event => {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    const order = orders.find(item => item.id === selected);
    const item = workflow.availableActions(order,role).find(action => action.action === form.dataset.action);
    if (!item) return;
    const draft = getDraft(order.id,item.action), payload = {action:item.action};
    if (item.photoRequired) { if (!draft.photo) { message('请先选择照片，或使用带标注的演示照片。'); return; } payload.photo = draft.photo; }
    if (item.quoteRequired) {
      payload.parcelSize = form.elements.parcelSize.value;
      payload.amountCents = Math.round(Number(form.elements.amount.value) * 100);
      if (!['small','medium','large'].includes(payload.parcelSize) || !Number.isSafeInteger(payload.amountCents) || payload.amountCents < 1) { message('请填写快递大小和有效金额。'); return; }
    }
    if (item.pagesRequired) {
      payload.pages = [...form.querySelectorAll('[data-page]')].map(input => ({id:input.dataset.page,pages:Number(input.value)}));
      if (!payload.pages.length || payload.pages.some(file => !Number.isSafeInteger(file.pages) || file.pages < 1)) { message('请填写每个文件的正整数页数。'); return; }
    }
    busy = true; message('');
    const submit = form.querySelector('[type=submit]'); submit.textContent = '正在提交…';
    $('order-detail').querySelectorAll('button,input,select').forEach(control => { control.disabled = true; });
    try {
      const response = await fetch(`/api/preview/orders/${encodeURIComponent(order.id)}/actions`, {method:'POST',headers:{'Content-Type':'application/json','X-Preview-Role':role},body:JSON.stringify(payload)});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || '操作未完成，请刷新后重试。');
      if (data.order) orders = orders.map(current => current.id === data.order.id ? data.order : current);
      drafts.delete(`${order.id}:${item.action}`);
      message('操作已同步到本机其他窗口。');
    } catch (error) { message(error.message); }
    finally { busy = false; renderList(); renderDetail(true); loadOrders(); }
  });
  if (!workflow) { message('流程脚本未加载，请确认本机预览服务文件完整。'); return; }
  loadOrders();
  const events = new EventSource('/api/preview/events');
  events.onopen = () => { $('connection').textContent = '本机同步已连接'; loadOrders(); };
  events.onmessage = () => loadOrders();
  ['orders','order','updated','orders_changed','order-updated'].forEach(name => events.addEventListener(name,loadOrders));
  events.onerror = () => { $('connection').textContent = '连接恢复中'; };
  const poll = setInterval(() => { if (!document.hidden) loadOrders(); },5000);
  window.addEventListener('pagehide',() => { events.close(); clearInterval(poll); });
})();
