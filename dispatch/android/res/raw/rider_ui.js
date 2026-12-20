(function () {
  'use strict';
  if (window.renderRiderNative) return;
  const css = document.createElement('style');
  css.textContent = `
    :root { --rider-blue:#1265df; --rider-ink:#172b4d; --rider-muted:#52657c; }
    body { background:#f2f5fa; }
    header { padding:16px; gap:12px; }
    header .title { font-size:18px; white-space:nowrap; }
    header .ws { font-size:11px; max-width:108px; line-height:1.4; }
    .header-actions { gap:8px; }
    .refresh-btn { min-height:44px; padding:8px 12px; }
    .rider-duty { margin:12px 12px 0; padding:18px 16px; border:1px solid #e1e8f1; border-radius:18px; background:#fff; box-shadow:0 4px 16px rgba(30,65,110,.04); }
    .rider-duty-top { display:flex; align-items:center; justify-content:space-between; gap:12px; }
    .rider-duty-copy { min-width:0; flex:1; }
    .rider-duty-title { display:flex; align-items:center; gap:8px; color:var(--rider-ink); font-weight:700; font-size:18px; line-height:1.5; }
    .rider-duty-dot { width:9px; height:9px; border-radius:50%; background:#718096; flex:none; }
    .rider-duty.on .rider-duty-dot { background:#16804a; box-shadow:0 0 0 4px #e7f5ed; }
    .rider-duty-sub { margin-top:5px; font-size:12px; line-height:1.6; color:var(--rider-muted); }
    .rider-duty-button { flex:none; min-height:48px; min-width:104px; padding:12px 16px; border:0; border-radius:12px; background:var(--rider-blue); color:#fff; font-size:14px; font-weight:600; cursor:pointer; }
    .rider-duty.on .rider-duty-button { background:#edf4ff; color:#1253ad; }
    .rider-duty-button:active,.rider-setting-row:active { filter:brightness(.94); }
    .rider-duty-button:disabled { opacity:.6; cursor:wait; }
    .rider-duty-button:focus-visible,.rider-setting-row:focus-visible { outline:3px solid #8cbcff; outline-offset:3px; }
    .rider-duty-sync { margin-top:14px; border-top:1px solid #edf1f6; padding-top:12px; font-size:12px; color:var(--rider-muted); line-height:1.6; overflow-wrap:anywhere; }
    .rider-duty-sync.ok { color:#217047; }
    .rider-duty-sync.warn { color:#925411; }
    .rider-settings { margin:12px; padding:8px 16px; border:1px solid #e1e8f1; border-radius:16px; background:#fff; }
    .rider-settings-heading { font-size:12px; font-weight:600; color:var(--rider-muted); padding:10px 0 6px; }
    .rider-setting-row { display:flex; width:100%; min-height:52px; align-items:center; justify-content:space-between; gap:12px; border:0; border-bottom:1px solid #edf1f6; background:none; text-align:left; font:inherit; font-size:14px; color:var(--rider-ink); cursor:pointer; }
    .rider-setting-row svg { width:20px; height:20px; stroke:#5c7290; fill:none; stroke-width:1.8; flex:none; }
    .rider-setting-label { display:flex; align-items:center; gap:10px; }
    .rider-setting-note { font-size:12px; color:var(--rider-muted); padding:14px 0 8px; line-height:1.7; }
    .rider-ui-error { margin:12px; padding:16px; border-radius:12px; background:#fff3e1; color:#82510f; }
    .rider-photo-actions { display:flex; gap:8px; margin:12px 0; }
    .rider-photo-actions button { flex:1; min-height:48px; padding:10px 8px; border:1px solid #c7d9f2; border-radius:10px; background:#edf4ff; color:#1253ad; font:inherit; font-size:14px; font-weight:600; cursor:pointer; }
    .rider-photo-actions button:first-child { background:var(--rider-blue); color:#fff; border-color:var(--rider-blue); }
    .rider-photo-actions button:active {filter:brightness(.94);}
    .rider-photo-actions button:focus-visible {outline:3px solid #8cbcff;outline-offset:2px;}
    @media(max-width:350px) { header {padding:12px;gap:8px;} header .title {font-size:16px;} header .ws {max-width:80px;font-size:10px;} .refresh-btn {padding:8px;} .rider-duty {padding:16px 12px;} .rider-duty-button {min-width:92px;padding:12px;} }
  `;
  document.head.appendChild(css);
  const cameraInput = document.getElementById('photoInput');
  if(cameraInput) {
    cameraInput.classList.add('hidden');
    const galleryInput=document.createElement('input');
    galleryInput.type='file';galleryInput.accept='image/*';galleryInput.className='hidden';
    galleryInput.addEventListener('change',event=>{if(typeof onPhotoSelected==='function')onPhotoSelected(event);});
    cameraInput.after(galleryInput);
    const photoActions=document.createElement('div');photoActions.className='rider-photo-actions';
    const cameraButton=document.createElement('button');cameraButton.type='button';cameraButton.textContent='拍照／重拍';
    cameraButton.addEventListener('click',()=>{cameraInput.value='';cameraInput.click();});
    const uploadButton=document.createElement('button');uploadButton.type='button';uploadButton.textContent='相册／文件上传';
    uploadButton.addEventListener('click',()=>{galleryInput.value='';galleryInput.click();});
    photoActions.append(cameraButton,uploadButton);cameraInput.before(photoActions);
  }
  let latest, pending = false, observer;
  window.riderNativeCanGrab = false;
  const originalGrab = window.grab;
  if(typeof originalGrab === 'function')window.grab = function(id) {
    if(!window.riderNativeCanGrab) { alert('请先开始接单，等待后台同步成功后再抢单'); return; }
    return originalGrab(id);
  };
  const escape = value => String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function action(name) { location.href = 'riderapp://' + name; }
  function render() {
    pending = false;
    if (!latest) return false;
    const main = document.getElementById('mainPage'), content = document.getElementById('content');
    if (!main || !content || !main.querySelector('header')) return false;
    let card = document.getElementById('riderNativeDuty');
    if (!card) {
      card = document.createElement('section'); card.id = 'riderNativeDuty';
      main.querySelector('header').after(card);
    }
    const tab = document.querySelector('nav .tab.active')?.getAttribute('data-t');
    card.hidden = tab !== 'hall';
    const className = 'rider-duty' + (latest.on ? ' on' : '');
    if (card.className !== className) card.className = className;
    const title = latest.on ? (latest.healthy ? '接单中' : '接单连接中') : '已停止接单';
    const subtitle = latest.detail || (latest.on ? '新订单将通过通知提醒你' : '准备好了，开始接单吧');
    const html = '<div class="rider-duty-top"><div class="rider-duty-copy"><div class="rider-duty-title"><span class="rider-duty-dot" aria-hidden="true"></span>' + title + '</div><div class="rider-duty-sub">' + escape(subtitle) + '</div></div><button type="button" class="rider-duty-button" data-native-action="' + (latest.on ? 'stop' : 'start') + '">' + (latest.on ? '停止接单' : '开始接单') + '</button></div><div class="rider-duty-sync"></div>';
    if (card._rendered !== html) { card.innerHTML = html; card._rendered = html; }
    const sync = card.querySelector('.rider-duty-sync');
    const syncClass = 'rider-duty-sync ' + (latest.healthy ? 'ok' : 'warn');
    if (sync.className !== syncClass) sync.className = syncClass;
    if (sync.textContent !== latest.sync) sync.textContent = latest.sync;
    let settings = document.getElementById('riderNativeSettings');
    if (tab === 'me' && content.querySelector('.user-card')) {
      if (!settings) { settings = document.createElement('section'); settings.id = 'riderNativeSettings'; settings.className = 'rider-settings'; content.insertBefore(settings, content.querySelector('.wallet-card')); }
      const settingsHtml = '<h2 class="rider-settings-heading">接单与提醒</h2><button type="button" class="rider-setting-row" data-native-action="settings"><span class="rider-setting-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1"/><circle cx="12" cy="12" r="5"/></svg>后台运行设置</span><span aria-hidden="true">›</span></button><button type="button" class="rider-setting-row" data-native-action="test"><span class="rider-setting-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>测试新单提醒</span><span aria-hidden="true">›</span></button><div class="rider-setting-note">接单期间请允许后台运行，并在最近任务中锁定应用。<br>派单骑手 · v' + escape(latest.version) + '</div>';
      if (settings._rendered !== settingsHtml) { settings.innerHTML = settingsHtml; settings._rendered = settingsHtml; }
      if(!settings.querySelector('[data-native-action="update"]')) {
        const updateButton=document.createElement('button');updateButton.type='button';updateButton.className='rider-setting-row';
        updateButton.setAttribute('data-native-action','update');
        updateButton.innerHTML='<span class="rider-setting-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/></svg>检查版本更新</span><span aria-hidden="true">›</span>';
        settings.insertBefore(updateButton,settings.querySelector('.rider-setting-note'));
      }
    } else if (settings) settings.remove();
    return true;
  }
  document.addEventListener('click', function(e) {
    const button = e.target.closest('[data-native-action]');
    if (!button || button.disabled) return;
    if (button.getAttribute('data-native-action') === 'start' || button.getAttribute('data-native-action') === 'stop') {
      button.disabled = true; button.textContent = '处理中…';
    }
    action(button.getAttribute('data-native-action'));
  });
  function schedule() { if (!pending) { pending = true; requestAnimationFrame(render); } }
  observer = new MutationObserver(schedule);
  observer.observe(document.getElementById('mainPage') || document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['class']});
  window.renderRiderNative = function (data) {
    latest = data;
    const allowed = data.on === true && data.healthy === true;
    const changed = window.riderNativeCanGrab !== allowed;
    window.riderNativeCanGrab = allowed;
    if(changed && typeof loadHall === 'function')loadHall();
    document.querySelectorAll('#content button[onclick^="grab("]').forEach(button=>{
      if(!allowed) {
        button.disabled=true;
        if(button.textContent!=='开始接单后可抢单')button.textContent='开始接单后可抢单';
      }
    });
    return render();
  };
})();
