/* 打印店 · 宿舍送单路线规划（V1 前端）
   数据优先走后端 API；后端不可用时自动切换离线模式（localStorage），
   路线算法与后端 planner.js 保持一致。 */
(function () {
  'use strict';

  // ---------- 工具 ----------
  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s)
      .split('&').join('&amp;')
      .split('<').join('&lt;')
      .split('>').join('&gt;')
      .split('"').join('&quot;')
      .split("'").join('&#39;');
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2200);
  }

  // ---------- 路线算法（与后端 planner.js 同一套规则） ----------
  function parseRoom(raw) {
    if (raw === undefined || raw === null) return null;
    var s = String(raw).trim();
    if (!s) return null;
    var digits = s.match(new RegExp('[0-9]+', 'g')) || [];
    if (digits.length === 0) return null;
    var floor, room;
    if (digits.length >= 2) {
      floor = parseInt(digits[0], 10);
      room = parseInt(digits[1], 10);
    } else {
      var d = digits[0];
      if (d.length <= 2) {
        floor = 1;
        room = parseInt(d, 10);
      } else {
        room = parseInt(d.slice(-2), 10);
        floor = parseInt(d.slice(0, -2), 10);
      }
    }
    if (!floor) floor = 1;
    if (!Number.isFinite(floor) || !Number.isFinite(room) || room < 0) return null;
    return { floor: floor, room: room, raw: s };
  }

  function climbCost(a, b) {
    var fa = a && a.parse ? a.parse.floor : 1;
    var fb = b && b.parse ? b.parse.floor : 1;
    if (a && b && a.parse && b.parse && a.buildingName === b.buildingName) return Math.abs(fb - fa);
    return fa - 1 + (fb - 1);
  }

  function totalClimb(seq) {
    var total = 0;
    var prev = { buildingName: null, parse: { floor: 1 } };
    for (var i = 0; i < seq.length; i++) {
      total += climbCost(prev, seq[i]);
      prev = seq[i];
    }
    return total;
  }

  function compareItems(a, b) {
    return (b.order.urgent ? 1 : 0) - (a.order.urgent ? 1 : 0)
      || a.buildingName.localeCompare(b.buildingName, 'zh', { numeric: true })
      || a.parse.floor - b.parse.floor
      || a.parse.room - b.parse.room
      || (a.order.createdAt || 0) - (b.order.createdAt || 0);
  }

  function transitionText(prev, cur) {
    if (!prev) return '从店门口出发';
    if (prev.parse && cur.parse && prev.buildingName === cur.buildingName) {
      var d = cur.parse.floor - prev.parse.floor;
      if (d === 0) return '同层 · 顺走廊';
      return d > 0 ? '上 ' + d + ' 层' : '下 ' + (-d) + ' 层';
    }
    return '换楼栋 → ' + cur.buildingName;
  }

  function countKeys(arr) {
    var set = {};
    arr.forEach(function (v) { set[v] = true; });
    return Object.keys(set).length;
  }

  function planRoute(orders, buildings) {
    var byId = {};
    (buildings || []).forEach(function (b) { byId[b.id] = b; });
    var items = orders.map(function (o) {
      var b = byId[o.buildingId];
      return { order: o, buildingName: b ? b.name : '未知楼栋', parse: parseRoom(o.room) };
    });
    var known = items.filter(function (i) { return i.parse; });
    var unknown = items.filter(function (i) { return !i.parse; });
    known.sort(compareItems);
    unknown.sort(function (a, b) {
      return (b.order.urgent ? 1 : 0) - (a.order.urgent ? 1 : 0)
        || String(a.order.room).localeCompare(String(b.order.room), 'zh');
    });
    var ordered = known.concat(unknown);
    var stops = [];
    var prev = null;
    ordered.forEach(function (it, i) {
      stops.push({
        seq: i + 1,
        orderId: it.order.id,
        building: it.buildingName,
        room: it.order.room,
        floor: it.parse ? it.parse.floor : null,
        roomNo: it.parse ? it.parse.room : null,
        urgent: !!it.order.urgent,
        note: it.order.note || '',
        unrecognized: !it.parse,
        transition: transitionText(prev, it)
      });
      prev = it;
    });
    var plannedClimb = totalClimb(ordered);
    var baselineClimb = totalClimb(items);
    var stats = {
      total: ordered.length,
      urgent: ordered.filter(function (i) { return i.order.urgent; }).length,
      buildings: countKeys(ordered.map(function (i) { return i.buildingName; })),
      floors: countKeys(ordered.filter(function (i) { return i.parse; }).map(function (i) { return i.parse.floor; })),
      plannedClimb: plannedClimb,
      baselineClimb: baselineClimb,
      saved: Math.max(0, baselineClimb - plannedClimb),
      unrecognized: unknown.length
    };
    var tips = [];
    if (stats.urgent > 0) tips.push('⚡ ' + stats.urgent + ' 个加急订单已全部排在路线最前面，优先送达');
    var byBuilding = {};
    known.forEach(function (it) {
      if (!byBuilding[it.buildingName]) byBuilding[it.buildingName] = {};
      byBuilding[it.buildingName][it.parse.floor] = (byBuilding[it.buildingName][it.parse.floor] || 0) + 1;
    });
    Object.keys(byBuilding).sort(function (a, b) { return a.localeCompare(b, 'zh', { numeric: true }); }).forEach(function (name) {
      var fmap = byBuilding[name];
      var seq = Object.keys(fmap).map(Number).sort(function (a, b) { return a - b; })
        .map(function (f) { return f + '楼×' + fmap[f]; });
      tips.push(name + '：' + seq.join(' → ') + '，楼层从低到高、同层按门牌号，不折返');
    });
    if (stats.saved > 0) tips.push('对比「按录入顺序送」：少爬 ' + stats.saved + ' 层楼');
    else tips.push('录入顺序本身已经是最优路线，直接按此顺序送即可');
    if (stats.unrecognized > 0) tips.push('⚠️ 有 ' + stats.unrecognized + ' 单宿舍号无法识别，已排在最后，请检查格式（302 = 3楼02室）');
    return {
      id: 'plan-local-' + Date.now().toString(36),
      createdAt: new Date().toISOString(),
      stops: stops,
      stats: stats,
      tips: tips
    };
  }

  // ---------- 状态与数据层 ----------
  var LS_KEY = 'printshop-route-v1';
  var state = { buildings: [], orders: [], offline: false, lastPlan: null };

  function api(path, options) {
    if (state.offline) return Promise.reject(new Error('offline'));
    return fetch(path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || '请求失败（' + res.status + '）');
        return data;
      });
    });
  }

  function persistLocal() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ buildings: state.buildings, orders: state.orders }));
    } catch (e) { /* 存储不可用时忽略 */ }
  }

  function loadLocal() {
    try {
      var d = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      state.buildings = Array.isArray(d.buildings) ? d.buildings : [];
      state.orders = Array.isArray(d.orders) ? d.orders : [];
    } catch (e) {
      state.buildings = [];
      state.orders = [];
    }
  }

  function init() {
    Promise.all([api('/api/buildings'), api('/api/orders')])
      .then(function (results) {
        state.buildings = results[0].buildings;
        state.orders = results[1].orders;
        state.offline = false;
        render();
      })
      .catch(function () {
        state.offline = true;
        loadLocal();
        var badge = $('#mode-badge');
        badge.textContent = '离线模式：数据保存在本机浏览器，路线功能照常可用';
        badge.classList.remove('hidden');
        render();
      });
  }

  // ---------- 操作 ----------
  function addOrder() {
    var buildingId = $('#building-select').value;
    var room = $('#room-input').value.trim();
    if (!buildingId) return toast('请先添加楼栋');
    if (!room) return toast('请填写宿舍号');
    var urgent = $('#urgent-check').checked;
    var note = $('#note-input').value.trim();
    function reset() {
      $('#room-input').value = '';
      $('#note-input').value = '';
      $('#urgent-check').checked = false;
      $('#room-input').focus();
    }
    if (state.offline) {
      state.orders.push({ id: 'lo-' + Date.now(), buildingId: buildingId, room: room, urgent: urgent, note: note, createdAt: Date.now() });
      persistLocal();
      reset();
      render();
      return;
    }
    api('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buildingId: buildingId, room: room, urgent: urgent, note: note })
    }).then(function (data) {
      state.orders.push(data.order);
      reset();
      render();
    }).catch(function (err) { toast(err.message); });
  }

  function bulkAdd() {
    var buildingId = $('#building-select').value;
    var text = $('#bulk-input').value;
    if (!buildingId) return toast('请先添加楼栋');
    var WS = String.fromCharCode(9, 10, 13, 32);
    var rooms = text.split(new RegExp('[,，、;；' + WS + ']+')).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!rooms.length) return toast('没有识别到宿舍号');
    var urgent = $('#bulk-urgent').checked;
    function reset() {
      $('#bulk-input').value = '';
      $('#bulk-urgent').checked = false;
    }
    if (state.offline) {
      var seen = {};
      state.orders.forEach(function (o) { if (o.buildingId === buildingId) seen[o.room] = true; });
      var n = 0;
      rooms.forEach(function (room) {
        if (seen[room]) return;
        seen[room] = true;
        state.orders.push({ id: 'lo-' + Date.now() + '-' + n, buildingId: buildingId, room: room, urgent: urgent, note: '', createdAt: Date.now() });
        n++;
      });
      persistLocal();
      toast('已添加 ' + n + ' 个订单');
      reset();
      render();
      return;
    }
    api('/api/orders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buildingId: buildingId, text: text, urgent: urgent })
    }).then(function (data) {
      state.orders = state.orders.concat(data.orders);
      toast('已添加 ' + data.created + ' 个订单' + (data.skipped ? '，跳过重复 ' + data.skipped + ' 个' : ''));
      reset();
      render();
    }).catch(function (err) { toast(err.message); });
  }

  function toggleUrgent(id) {
    var order = state.orders.find(function (o) { return o.id === id; });
    if (!order) return;
    var urgent = !order.urgent;
    if (state.offline) {
      order.urgent = urgent;
      persistLocal();
      render();
      return;
    }
    api('/api/orders/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urgent: urgent })
    }).then(function () {
      order.urgent = urgent;
      render();
    }).catch(function (err) { toast(err.message); });
  }

  function deleteOrder(id) {
    function done() {
      state.orders = state.orders.filter(function (o) { return o.id !== id; });
      render();
    }
    if (state.offline) { done(); persistLocal(); return; }
    api('/api/orders/' + id, { method: 'DELETE' }).then(done).catch(function (err) { toast(err.message); });
  }

  function clearOrders() {
    if (!state.orders.length) return;
    if (!confirm('确定清空全部 ' + state.orders.length + ' 个订单？')) return;
    function done() {
      state.orders = [];
      render();
    }
    if (state.offline) { done(); persistLocal(); return; }
    api('/api/orders', { method: 'DELETE' }).then(done).catch(function (err) { toast(err.message); });
  }

  function addBuilding() {
    var input = $('#building-input');
    var name = input.value.trim();
    if (!name) return toast('请填写楼栋名称');
    if (state.offline) {
      if (state.buildings.some(function (b) { return b.name === name; })) return toast('楼栋「' + name + '」已存在');
      state.buildings.push({ id: 'lb-' + Date.now(), name: name, createdAt: Date.now() });
      persistLocal();
      input.value = '';
      render();
      toast('已添加楼栋「' + name + '」');
      return;
    }
    api('/api/buildings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name })
    }).then(function (data) {
      state.buildings.push(data.building);
      input.value = '';
      render();
      toast('已添加楼栋「' + name + '」');
    }).catch(function (err) { toast(err.message); });
  }

  function deleteBuilding(id) {
    var b = state.buildings.find(function (x) { return x.id === id; });
    if (!b) return;
    var n = state.orders.filter(function (o) { return o.buildingId === id; }).length;
    if (!confirm('删除楼栋「' + b.name + '」？' + (n ? '该楼栋下 ' + n + ' 个订单会一并删除。' : ''))) return;
    function done() {
      state.buildings = state.buildings.filter(function (x) { return x.id !== id; });
      state.orders = state.orders.filter(function (o) { return o.buildingId !== id; });
      render();
    }
    if (state.offline) { done(); persistLocal(); return; }
    api('/api/buildings/' + id, { method: 'DELETE' }).then(done).catch(function (err) { toast(err.message); });
  }

  function generatePlan() {
    if (!state.orders.length) return toast('还没有待送订单，请先添加宿舍号');
    if (state.offline) {
      renderPlan(planRoute(state.orders, state.buildings));
      return;
    }
    api('/api/plans/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }).then(function (data) { renderPlan(data.plan); })
      .catch(function (err) { toast(err.message); });
  }

  // ---------- 渲染 ----------
  function renderPlan(plan) {
    state.lastPlan = plan;
    var s = plan.stats;
    var saveText = s.saved > 0
      ? '对比「按录入顺序送」少爬 <b>' + s.saved + '</b> 层楼 🎉'
      : '录入顺序本身已是最优，直接按此顺序送';
    $('#stats').innerHTML =
      '<div class="save-banner">' + saveText + '</div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + s.total + '</b><span>待送总单数</span></div>' +
      '<div class="stat"><b style="color:var(--orange)">' + s.urgent + '</b><span>加急单</span></div>' +
      '<div class="stat"><b>' + s.buildings + '</b><span>涉及楼栋</span></div>' +
      '<div class="stat"><b>' + s.plannedClimb + '</b><span>预计爬楼（层）</span></div>' +
      '</div>';
    $('#route-list').innerHTML = plan.stops.map(function (st) {
      var floorTag = st.unrecognized
        ? '<span class="badge unrecognized">宿舍号待确认</span>'
        : '<span class="badge building">' + esc(st.building) + ' · ' + st.floor + '楼</span>';
      return '<li>' +
        '<span class="seq' + (st.urgent ? ' urgent' : '') + '">' + st.seq + '</span>' +
        '<div class="stop-info">' +
        '<div class="stop-top">' +
        '<span class="stop-room">' + esc(st.room) + '</span>' +
        (st.urgent ? '<span class="badge urgent">⚡加急</span>' : '') +
        floorTag +
        (st.note ? '<span class="note-tag">备注：' + esc(st.note) + '</span>' : '') +
        '</div>' +
        '<div class="stop-meta">' + esc(st.transition) + '</div>' +
        '</div></li>';
    }).join('');
    $('#tips').innerHTML = plan.tips.map(function (t) {
      return '<div class="tip">' + esc(t) + '</div>';
    }).join('');
    $('#result-section').classList.remove('hidden');
    $('#result-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function render() {
    var sel = $('#building-select');
    var cur = sel.value;
    var opts = state.buildings.map(function (b) {
      return '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>';
    }).join('');
    sel.innerHTML = opts || '<option value="">（暂无楼栋，请先在下方添加）</option>';
    if (state.buildings.some(function (b) { return b.id === cur; })) sel.value = cur;

    $('#building-list').innerHTML = state.buildings.map(function (b) {
      return '<li class="building-item"><span>' + esc(b.name) + '</span>' +
        '<button class="mini danger" data-del-building="' + esc(b.id) + '">删除</button></li>';
    }).join('');

    $('#order-count').textContent = state.orders.length ? '(' + state.orders.length + ')' : '';
    $('#empty-orders').classList.toggle('hidden', state.orders.length > 0);
    $('#order-list').innerHTML = state.orders.map(function (o) {
      var b = state.buildings.find(function (x) { return x.id === o.buildingId; });
      return '<li class="order">' +
        '<div class="order-main">' +
        '<span class="badge building">' + esc(b ? b.name : '未知楼栋') + '</span>' +
        '<span class="room-tag">' + esc(o.room) + '</span>' +
        (o.urgent ? '<span class="badge urgent">⚡加急</span>' : '') +
        (o.note ? '<span class="note-tag">' + esc(o.note) + '</span>' : '') +
        '</div>' +
        '<div class="order-actions">' +
        '<button class="mini" data-urgent="' + esc(o.id) + '">' + (o.urgent ? '取消加急' : '⚡加急') + '</button>' +
        '<button class="mini danger" data-del="' + esc(o.id) + '">删除</button>' +
        '</div></li>';
    }).join('');

    // 订单有变动后，旧的路线结果自动收起，避免误导
    $('#result-section').classList.add('hidden');
  }

  function copyRoute() {
    if (!state.lastPlan) return;
    var lines = [
      '【宿舍送单路线】',
      '共 ' + state.lastPlan.stats.total + ' 单 · 加急 ' + state.lastPlan.stats.urgent + ' 单',
      '--------------------------------'
    ];
    state.lastPlan.stops.forEach(function (st) {
      lines.push(st.seq + '. ' + (st.urgent ? '[加急] ' : '') + st.building + ' ' + st.room +
        '（' + (st.unrecognized ? '楼号待确认' : st.floor + '楼') + '）' +
        (st.note ? ' ' + st.note : ''));
    });
    var text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { toast('已复制，可粘贴发微信给派送员'); },
        function () { fallbackCopy(text); }
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast('已复制');
    } catch (e) {
      toast('复制失败，可长按页面截图');
    }
    ta.remove();
  }

  // ---------- 事件绑定 ----------
  document.addEventListener('click', function (e) {
    var t1 = e.target.closest('[data-urgent]');
    if (t1) { toggleUrgent(t1.getAttribute('data-urgent')); return; }
    var t2 = e.target.closest('[data-del]');
    if (t2) { deleteOrder(t2.getAttribute('data-del')); return; }
    var t3 = e.target.closest('[data-del-building]');
    if (t3) { deleteBuilding(t3.getAttribute('data-del-building')); }
  });

  $('#add-btn').addEventListener('click', addOrder);
  $('#room-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOrder(); });
  $('#bulk-btn').addEventListener('click', bulkAdd);
  $('#clear-btn').addEventListener('click', clearOrders);
  $('#building-add-btn').addEventListener('click', addBuilding);
  $('#building-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') addBuilding(); });
  $('#plan-btn').addEventListener('click', generatePlan);
  $('#close-result-btn').addEventListener('click', function () { $('#result-section').classList.add('hidden'); });
  $('#copy-btn').addEventListener('click', copyRoute);

  init();
})();
