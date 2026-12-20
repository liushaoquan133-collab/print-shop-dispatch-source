'use strict';

/**
 * 打印店 · 宿舍送单路线规划（V1）
 * 零依赖 Node 服务：REST API + 静态前端。
 * 启动：node server/server.js   （或在项目根目录 npm start）
 * 换端口：PORT=8901 npm start
 */

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');

var Store = require('./lib/store').Store;
var planRoute = require('./lib/planner').planRoute;

var ROOT = path.join(__dirname, '..');
var PUBLIC_DIR = path.join(ROOT, 'public');

// 单文件 exe 模式（pkg / Node SEA）：页面走内存副本，数据写到 exe 旁边
var IS_SINGLE_EXE = false;
try { IS_SINGLE_EXE = !!require('node:sea').isSea(); } catch (e) { /* 普通 node 运行 */ }
if (process.pkg) IS_SINGLE_EXE = true;
var EMBEDDED_PUBLIC = null;
if (IS_SINGLE_EXE) {
  try { EMBEDDED_PUBLIC = require('./embedded_public.js'); } catch (e) { console.error('[启动] 未找到内置页面副本'); }
}
var DATA_FILE = IS_SINGLE_EXE
  ? path.join(path.dirname(process.execPath), 'data', 'store.json')
  : path.join(ROOT, 'data', 'store.json');
var PORT = Number(process.env.PORT || 8900);
var HOST = process.env.HOST || '0.0.0.0';

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

var store = new Store(DATA_FILE);

// 首次启动预置两个示例楼栋，方便直接试用（可在页面中删除）
if (store.isNew) {
  store.data.buildings = [
    { id: newId(), name: '1号楼', createdAt: Date.now() },
    { id: newId(), name: '2号楼', createdAt: Date.now() }
  ];
  store.save();
}

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var data = '';
    req.on('data', function (chunk) {
      data += chunk;
      if (data.length > 1e6) {
        reject(new Error('请求内容过大'));
        req.destroy();
      }
    });
    req.on('end', function () {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('请求内容不是有效的 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function withBody(req, res, fn) {
  readBody(req).then(fn).catch(function (err) {
    sendJson(res, 400, { error: err.message });
  });
}

function serveStatic(res, pathname) {
  var rel = pathname;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    return sendJson(res, 400, { error: '路径编码错误' });
  }
  if (rel === '/') rel = '/index.html';
  // 单文件 exe：直接从内存副本返回页面
  if (EMBEDDED_PUBLIC && EMBEDDED_PUBLIC[rel] !== undefined) {
    var mime = MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    return res.end(Buffer.from(EMBEDDED_PUBLIC[rel], 'utf8'));
  }
  var filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  var prefix = PUBLIC_DIR + path.sep;
  if (filePath !== PUBLIC_DIR && filePath.indexOf(prefix) !== 0) {
    return sendJson(res, 403, { error: '禁止访问' });
  }
  fs.readFile(filePath, function (err, buf) {
    if (err) {
      if (err.code === 'ENOENT') return sendJson(res, 404, { error: '未找到 ' + rel });
      return sendJson(res, 500, { error: '读取文件失败' });
    }
    var type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

var server = http.createServer(function (req, res) {
  var method = req.method || 'GET';
  var url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    return sendJson(res, 400, { error: '无效的请求地址' });
  }
  var p = url.pathname;

  if (method === 'OPTIONS') return sendJson(res, 200, {});

  // ---------- 健康检查 ----------
  if (p === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'print-shop-delivery-route', version: '0.1.0' });
  }

  // ---------- 楼栋 ----------
  if (p === '/api/buildings' && method === 'GET') {
    return sendJson(res, 200, { buildings: store.data.buildings });
  }

  if (p === '/api/buildings' && method === 'POST') {
    return withBody(req, res, function (body) {
      var name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { error: '请填写楼栋名称' });
      if (store.data.buildings.some(function (b) { return b.name === name; })) {
        return sendJson(res, 400, { error: '楼栋「' + name + '」已存在' });
      }
      var building = { id: newId(), name: name, createdAt: Date.now() };
      store.data.buildings.push(building);
      store.save();
      sendJson(res, 201, { building: building });
    });
  }

  var B_PREFIX = '/api/buildings/';
  if (p.indexOf(B_PREFIX) === 0 && method === 'DELETE') {
    var bid = p.slice(B_PREFIX.length);
    if (!bid) return sendJson(res, 400, { error: '缺少楼栋 ID' });
    var building = store.data.buildings.find(function (b) { return b.id === bid; });
    if (!building) return sendJson(res, 404, { error: '楼栋不存在' });
    var before = store.data.orders.length;
    store.data.buildings = store.data.buildings.filter(function (b) { return b.id !== bid; });
    store.data.orders = store.data.orders.filter(function (o) { return o.buildingId !== bid; });
    store.save();
    return sendJson(res, 200, { ok: true, removedOrders: before - store.data.orders.length });
  }

  // ---------- 订单 ----------
  if (p === '/api/orders' && method === 'GET') {
    return sendJson(res, 200, { orders: store.data.orders });
  }

  if (p === '/api/orders' && method === 'DELETE') {
    store.data.orders = [];
    store.save();
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/orders' && method === 'POST') {
    return withBody(req, res, function (body) {
      var building = store.data.buildings.find(function (b) { return b.id === body.buildingId; });
      if (!building) return sendJson(res, 400, { error: '请先选择楼栋' });
      var room = String(body.room || '').trim();
      if (!room) return sendJson(res, 400, { error: '请填写宿舍号' });
      var order = {
        id: newId(),
        buildingId: building.id,
        room: room,
        urgent: !!body.urgent,
        note: String(body.note || '').trim(),
        createdAt: Date.now()
      };
      store.data.orders.push(order);
      store.save();
      sendJson(res, 201, { order: order });
    });
  }

  if (p === '/api/orders/bulk' && method === 'POST') {
    return withBody(req, res, function (body) {
      var building = store.data.buildings.find(function (b) { return b.id === body.buildingId; });
      if (!building) return sendJson(res, 400, { error: '请先选择楼栋' });
      var text = String(body.text || '');
      var WS = String.fromCharCode(9, 10, 13, 32);
      var rooms = text.split(new RegExp('[,，、;；' + WS + ']+'))
        .map(function (s) { return s.trim(); })
        .filter(Boolean);
      if (!rooms.length) return sendJson(res, 400, { error: '没有识别到宿舍号' });
      var dupInDb = {};
      store.data.orders.forEach(function (o) {
        if (o.buildingId === building.id) dupInDb[o.room] = true;
      });
      var batchSeen = {};
      var created = [];
      rooms.forEach(function (room) {
        if (batchSeen[room]) return;
        batchSeen[room] = true;
        if (dupInDb[room]) return;
        created.push({
          id: newId(),
          buildingId: building.id,
          room: room,
          urgent: !!body.urgent,
          note: '',
          createdAt: Date.now()
        });
      });
      store.data.orders.push.apply(store.data.orders, created);
      store.save();
      sendJson(res, 201, { created: created.length, skipped: rooms.length - created.length, orders: created });
    });
  }

  var O_PREFIX = '/api/orders/';
  if (p.indexOf(O_PREFIX) === 0) {
    var oid = p.slice(O_PREFIX.length);
    if (!oid) return sendJson(res, 400, { error: '缺少订单 ID' });
    var order = store.data.orders.find(function (o) { return o.id === oid; });
    if (!order) return sendJson(res, 404, { error: '订单不存在' });
    if (method === 'DELETE') {
      store.data.orders = store.data.orders.filter(function (o) { return o.id !== oid; });
      store.save();
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'PATCH') {
      return withBody(req, res, function (body) {
        if (body.urgent !== undefined) order.urgent = !!body.urgent;
        if (body.note !== undefined) order.note = String(body.note).trim();
        if (body.room !== undefined) {
          var room = String(body.room).trim();
          if (!room) return sendJson(res, 400, { error: '宿舍号不能为空' });
          order.room = room;
        }
        if (body.buildingId !== undefined) {
          var b = store.data.buildings.find(function (x) { return x.id === body.buildingId; });
          if (!b) return sendJson(res, 400, { error: '楼栋不存在' });
          order.buildingId = b.id;
        }
        store.save();
        sendJson(res, 200, { order: order });
      });
    }
  }

  // ---------- 路线规划 ----------
  if (p === '/api/plans/generate' && method === 'POST') {
    return withBody(req, res, function (body) {
      var orders = store.data.orders;
      if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
        var ids = {};
        body.orderIds.forEach(function (id) { ids[id] = true; });
        orders = store.data.orders.filter(function (o) { return ids[o.id]; });
      }
      if (!orders.length) return sendJson(res, 400, { error: '还没有待送订单，请先添加宿舍号' });
      var plan = planRoute(orders, store.data.buildings);
      store.data.plans.unshift(plan);
      store.data.plans = store.data.plans.slice(0, 50);
      store.save();
      sendJson(res, 200, { plan: plan });
    });
  }

  if (p === '/api/plans/latest' && method === 'GET') {
    return sendJson(res, 200, { plan: store.data.plans[0] || null });
  }

  // ---------- 静态页面 ----------
  return serveStatic(res, p);
});

function lanIPs() {
  var out = [];
  var ifs = os.networkInterfaces();
  Object.keys(ifs).forEach(function (name) {
    (ifs[name] || []).forEach(function (it) {
      if (it.family === 'IPv4' && !it.internal) out.push(it.address);
    });
  });
  return out;
}

server.on('error', function (err) {
  if (err.code === 'EADDRINUSE') {
    console.error('[启动失败] 端口 ' + PORT + ' 已被占用，可换端口启动：PORT=8901 npm start');
  } else {
    console.error('[启动失败] ' + err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, function () {
  console.log('================================================');
  console.log('  打印店 · 宿舍送单路线规划 已启动 (V1)');
  console.log('------------------------------------------------');
  console.log('  本机访问:  http://localhost:' + PORT);
  console.log('  公网访问:  http://5200f02.r31.cpolar.top   （需保持本机运行 + cpolar 隧道在线）');
  var ips = lanIPs();
  ips.forEach(function (ip) {
    console.log('  手机访问:  http://' + ip + ':' + PORT + '   （手机连同一 WiFi）');
  });
  console.log('  数据文件:  ' + DATA_FILE);
  console.log('================================================');
});
