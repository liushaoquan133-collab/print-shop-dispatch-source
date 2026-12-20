/* Browser duty owns its own lease. Android WebView keeps its native service. */
(function () {
  'use strict';
  if (/; wv\)/.test(navigator.userAgent)) return;
  window.riderWebCanGrab = false;
  let session = '', active = false, busy = false, confirmed = 0, message = '';
  function allowed() { return active && Date.now() - confirmed < 45000; }
  function paint() {
    window.riderWebCanGrab = allowed();
    if (currentTab !== 'hall' || !TOKEN) return;
    let card = document.getElementById('webDuty');
    if (!card) {
      card = document.createElement('section'); card.id = 'webDuty'; card.className = 'card';
      document.getElementById('content').prepend(card);
    }
    card.innerHTML = '<div style="font-size:16px;font-weight:bold;margin-bottom:10px">' + (allowed() ? '正在接单' : '尚未开始接单') + '</div><button type="button" class="btn btn-primary" ' + (busy ? 'disabled' : '') + '>' + (busy ? '同步中…' : active ? '停止接单' : '开始接单') + '</button><p style="font-size:12px;color:#666;margin-top:10px" role="status">' + esc(message || '网页保持打开时可接新单；切后台或锁屏可能中断，请回来后确认状态。') + '</p>';
    card.querySelector('button').onclick = toggle;
  }
  function refresh() { if (currentTab === 'hall') renderHall(); }
  async function send(event) {
    const result = await api('/api/rider/duty', { method: 'POST', body: JSON.stringify({event, sessionId: session}) });
    if (event !== 'stop' && result.acceptingOrders !== true) throw new Error('后台尚未确认接单状态');
    return result;
  }
  async function toggle() {
    if (busy || !TOKEN) return;
    busy = true; const stopping = active;
    window.riderWebCanGrab = false; confirmed = 0; paint();
    try {
      if (!stopping) session = 'web-' + crypto.randomUUID();
      await send(stopping ? 'stop' : 'start');
      active = !stopping; confirmed = active ? Date.now() : 0;
      message = active ? '后台已确认，可以抢单。' : '已停止接新单，已有订单仍可配送。';
    } catch (e) {
      // Failed stop retains the session so the user can retry stopping it.
      active = stopping; message = '同步失败：' + e.message + '，请重试。';
    } finally {
      busy = false; window.riderWebCanGrab = allowed(); refresh();
      await loadHall();
    }
  }
  async function heartbeat() {
    if (!TOKEN || !active || busy || document.hidden) { paint(); return; }
    busy = true;
    try { await send('heartbeat'); confirmed = Date.now(); message = '后台已确认，可以抢单。'; }
    catch (e) {
      confirmed = 0; message = '接单连接中断：' + e.message;
      if (e.status === 409 || e.status === 401 || e.status === 403) { active = false; session = ''; }
    } finally { busy = false; window.riderWebCanGrab = allowed(); refresh(); await loadHall(); }
  }
  window.renderWebDuty = paint;
  setInterval(heartbeat, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });
  window.addEventListener('online', heartbeat);
  paint();
})();
