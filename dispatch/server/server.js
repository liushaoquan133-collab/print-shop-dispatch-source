// server.js —— 派单系统后端入口（零依赖 Node.js）
// 提供：管理后台静态页面 + REST API + WebSocket 实时推单
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store');
const auth = require('./lib/auth');
const orders = require('./lib/orders');
const riders = require('./lib/riders');
const dutyStore = require('./lib/rider-duty-store');
const finances = require('./lib/finances');
const WsServer = require('./lib/ws');
const { createCustomerApi } = require('./lib/customer-api');

const PORT = Number(process.env.PORT) || 8910;
const ADMIN_DIR = path.join(__dirname, '..', 'admin');

const ws = new WsServer();
ws.onMessage = (client, msg) => {
  // 预留：客户端心跳/订阅消息（MVP 阶段直接全量广播）
  if (msg && msg.type === 'ping') ws.send(client, { type: 'pong' });
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 8 * 1024 * 1024) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function getToken(req) {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  const url = new URL(req.url, 'http://x');
  return url.searchParams.get('token') || '';
}

function requireAuth(req, role) {
  const t = auth.verify(getToken(req));
  if (!t) return { error: '未登录或登录已过期', code: 401 };
  if (role && t.role !== role) return { error: '无权限', code: 403 };
  if (t.role === 'rider' && !riders.isActive(t.id)) {
    return { error: '账号已被删除，请重新登录', code: 401 };
  }
  return { user: t };
}

function requirePrimaryAdmin(req) {
  const authz = requireAuth(req, 'admin');
  if (authz.error) return authz;
  if (authz.user.id !== 'a1') return { error: '老板2只能查看骑手列表，不能新增、编辑、删除、提现或调整余额', code: 403 };
  return authz;
}

const customerApi = createCustomerApi({ requireAuth, sendJson, broadcast: message => ws.broadcast(message) });

const server = http.createServer(async (req, res) => {
  try {
  if (await customerApi(req, res)) return;
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/api/health') return sendJson(res, 200, { ok: true, name: 'dispatch-server', time: store.now() });

  // ---- 登录 ----
  if (p === '/api/login' && req.method === 'POST') {
    const body = await readBody(req);
    const result = auth.login((body.username || '').trim(), String(body.password || ''), body.role);
    if (!result) return sendJson(res, 401, { error: '账号或密码错误' });
    return sendJson(res, 200, result);
  }

  // ---- 骑手：APP 接单状态及心跳 ----
  if (p === '/api/rider/duty' && req.method === 'POST') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const result = riders.updateDuty(authz.user.id, await readBody(req));
    if (!result.ok) return sendJson(res, result.code || 400, { error: result.error });
    if (result.changed) ws.broadcast({ type: 'rider:duty', riderId: authz.user.id });
    return sendJson(res, 200, result);
  }

  // ---- 老板：发单 ----
  if (p === '/api/orders' && req.method === 'POST') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = orders.createOrder({
      fromAddr: body.fromAddr, toAddr: body.toAddr, note: body.note,
      amount: body.amount, urgent: body.urgent,
      deliveryMinutes: body.deliveryMinutes, penaltyAmount: body.penaltyAmount,
      adminId: authz.user.id,
      adminName: authz.user.name,
    });
    if (!r.ok) return sendJson(res, r.code || 400, { error: r.error });
    // WebSocket 只发变更提示，不广播订单详情；各端再走有权限过滤的 REST 接口刷新。
    ws.broadcast({ type: 'order:new', orderId: r.order.id, status: r.order.status });
    return sendJson(res, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // ---- 老板：批量发单 ----
  if (p === '/api/orders/batch' && req.method === 'POST') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = orders.createOrdersBatch(body.orders, { adminId: authz.user.id, adminName: authz.user.name });
    if (!r.ok) return sendJson(res, r.code || 400, { error: r.error, index: r.index });
    for (const order of r.orders) ws.broadcast({ type: 'order:new', orderId: order.id, status: order.status });
    return sendJson(res, 200, { ok: true, count: r.orders.length, sourceCount: r.sourceCount, mergedCount: r.mergedCount, orders: r.orders.map(orders.serialize) });
  }

  // ---- 骑手：抢单 ----
  const grabMatch = p.match(/^\/api\/orders\/([^/]+)\/grab$/);
  if (grabMatch && req.method === 'POST') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    if (!dutyStore.get(authz.user.id).acceptingOrders) return sendJson(res, 403, { error: '请先在骑手端点击开始接单，等待后台同步成功后再抢单', code: 'RIDER_OFF_DUTY' });
    const r = orders.grabOrder(grabMatch[1], authz.user);
    if (!r.ok) return sendJson(res, r.code || 409, { error: r.error });
    ws.broadcast({ type: 'order:grabbed', orderId: r.order.id, status: r.order.status });
    return sendJson(res, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // ---- 骑手：状态流转（delivering / deliver）----
  const actMatch = p.match(/^\/api\/orders\/([^/]+)\/(delivering|deliver)$/);
  if (actMatch && req.method === 'POST') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = actMatch[2] === 'deliver' ? await readBody(req) : {};
    const r = orders.riderUpdate(actMatch[1], authz.user, actMatch[2], body.photo);
    if (!r.ok) return sendJson(res, 409, { error: r.error });
    ws.broadcast({ type: 'order:updated', orderId: r.order.id, status: r.order.status });
    return sendJson(res, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // ---- 老板 / 骑手：查看送达照片 ----
  const photoMatch = p.match(/^\/api\/orders\/([^/]+)\/delivery-photo$/);
  if (photoMatch && req.method === 'GET') {
    const authz = requireAuth(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const r = orders.getDeliveryPhoto(photoMatch[1]);
    if (!r.ok) return sendJson(res, 404, { error: r.error });
    if (authz.user.role === 'rider') {
      const mine = orders.myOrders(authz.user.id).some(o => o.id === photoMatch[1]);
      if (!mine) return sendJson(res, 403, { error: '无权限查看该订单照片' });
    } else if (!orders.canManageOrder(orders.getOrder(photoMatch[1]), authz.user)) {
      return sendJson(res, 403, { error: '只能查看自己发布的订单照片' });
    }
    return sendJson(res, 200, r);
  }

  // ---- 老板：取消 / 重新发布 ----
  const deliveryRuleMatch = p.match(/^\/api\/orders\/([^/]+)\/delivery-rule$/);
  if (deliveryRuleMatch && req.method === 'PUT') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = orders.updateDeliveryRule(deliveryRuleMatch[1], body, authz.user);
    if (!r.ok) return sendJson(res, r.code || 400, { error: r.error });
    ws.broadcast({ type: 'order:updated', orderId: r.order.id, status: r.order.status });
    return sendJson(res, 200, { ok: true, order: orders.serialize(r.order) });
  }

  const cancelMatch = p.match(/^\/api\/orders\/([^/]+)\/(cancel|republish)$/);
  if (cancelMatch && req.method === 'POST') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const r = cancelMatch[2] === 'cancel'
      ? orders.cancelOrder(cancelMatch[1], authz.user)
      : orders.republish(cancelMatch[1], authz.user);
    if (!r.ok) return sendJson(res, r.code || 409, { error: r.error });
    ws.broadcast({ type: 'order:updated', orderId: r.order.id, status: r.order.status });
    return sendJson(res, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // ---- 骑手：接单大厅（待抢列表）----
  if (p === '/api/hall' && req.method === 'GET') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const list = orders.listForHall().map(orders.serialize);
    return sendJson(res, 200, { orders: list, ...dutyStore.get(authz.user.id) });
  }

  // ---- 骑手：我的订单 ----
  if (p === '/api/my-orders' && req.method === 'GET') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { orders: orders.myOrders(authz.user.id).map(orders.serialize) });
  }

  // ---- 骑手：我的统计 ----
  if (p === '/api/rider/stats' && req.method === 'GET') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { stats: finances.walletFor(authz.user.id) });
  }

  // ---- 骑手：零钱提现明细与申请 ----
  if (p === '/api/rider/withdrawals' && req.method === 'GET') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { records: finances.listWithdrawalRequests('ALL').filter(r => r.riderId === authz.user.id) });
  }
  if (p === '/api/rider/withdrawals' && req.method === 'POST') {
    const authz = requireAuth(req, 'rider');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = finances.requestWithdrawal(authz.user.id, body.amount, body.note);
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    ws.broadcast({ type: 'withdrawal:requested', riderId: authz.user.id, requestId: r.request.id });
    return sendJson(res, 200, r);
  }

  // ---- 老板：全部订单 ----
  if (p === '/api/admin/orders' && req.method === 'GET') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const status = url.searchParams.get('status') || 'ALL';
    return sendJson(res, 200, {
      orders: orders.allOrders(status, authz.user).map(orders.serialize),
      viewer: { id: authz.user.id, name: authz.user.name, username: authz.user.username, isPrimary: authz.user.id === 'a1' },
      amountSummary: orders.amountSummary(authz.user),
    });
  }

  // ---- 老板：超时扣款记录 ----
  if (p === '/api/admin/penalties' && req.method === 'GET') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { records: orders.penaltyRecords(authz.user) });
  }

  // ---- 老板：骑手资金流水 ----
  if (p === '/api/admin/finance-records' && req.method === 'GET') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { records: finances.listRecords(authz.user) });
  }

  if (p === '/api/admin/withdrawal-requests' && req.method === 'GET') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { requests: finances.listWithdrawalRequests(url.searchParams.get('status') || 'ALL') });
  }

  const withdrawalReviewMatch = p.match(/^\/api\/admin\/withdrawals\/([^/]+)\/review$/);
  if (withdrawalReviewMatch && req.method === 'POST') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const approved = body.approved === true || body.status === 'APPROVED';
    const r = finances.reviewWithdrawal(withdrawalReviewMatch[1], approved, authz.user.name, authz.user.id);
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    ws.broadcast({ type: 'withdrawal:reviewed', riderId: r.record.riderId, requestId: r.record.id, status: r.record.status });
    return sendJson(res, 200, r);
  }

  const withdrawalMatch = p.match(/^\/api\/admin\/riders\/([^/]+)\/withdrawals$/);
  if (withdrawalMatch && req.method === 'POST') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = finances.addWithdrawal(withdrawalMatch[1], body.amount, body.note, authz.user.name, authz.user.id);
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    ws.broadcast({ type: 'finance:updated', riderId: withdrawalMatch[1] });
    return sendJson(res, 200, r);
  }

  const adjustmentMatch = p.match(/^\/api\/admin\/riders\/([^/]+)\/balance-adjustments$/);
  if (adjustmentMatch && req.method === 'POST') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = finances.addAdjustment(adjustmentMatch[1], body.amount, body.note, authz.user.name, authz.user.id);
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    ws.broadcast({ type: 'finance:updated', riderId: adjustmentMatch[1] });
    return sendJson(res, 200, r);
  }

  // ---- 老板：骑手列表 ----
  if (p === '/api/admin/riders' && req.method === 'GET') {
    const authz = requireAuth(req, 'admin');
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    return sendJson(res, 200, { riders: riders.list(authz.user), readOnly: authz.user.id !== 'a1' });
  }

  // ---- 老板：新增骑手 ----
  if (p === '/api/admin/riders' && req.method === 'POST') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = riders.add({ username: body.username, password: body.password, name: body.name });
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    return sendJson(res, 200, { ok: true, rider: r.rider });
  }

  // ---- 老板：修改 / 删除骑手 ----
  const riderMatch = p.match(/^\/api\/admin\/riders\/([^/]+)$/);
  if (riderMatch && req.method === 'PUT') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const body = await readBody(req);
    const r = riders.update(riderMatch[1], { name: body.name, password: body.password });
    if (!r.ok) return sendJson(res, 400, { error: r.error });
    return sendJson(res, 200, { ok: true, rider: r.rider });
  }
  if (riderMatch && req.method === 'DELETE') {
    const authz = requirePrimaryAdmin(req);
    if (authz.error) return sendJson(res, authz.code, { error: authz.error });
    const r = riders.remove(riderMatch[1]);
    if (!r.ok) return sendJson(res, 409, { error: r.error });
    return sendJson(res, 200, { ok: true, rider: r.rider });
  }

  // ---- 静态文件（管理后台）----
  if (req.method === 'GET' && !p.startsWith('/api')) {
    let file = p === '/' ? '/index.html' : p;
    const full = path.normalize(path.join(ADMIN_DIR, file));
    if (!full.startsWith(ADMIN_DIR)) return sendJson(res, 403, { error: 'forbidden' });
    fs.readFile(full, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return; }
      const ext = path.extname(full);
      const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };
      const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': cacheControl });
      res.end(buf);
    });
    return;
  }

  sendJson(res, 404, { error: '接口不存在' });
  } catch (error) {
    if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: error.statusCode ? error.message : '服务暂时无法处理，请重试' });
    else res.end();
  }
});

server.on('upgrade', (req, socket) => {
  if (req.url === '/ws') {
    if (!ws.handleUpgrade(req, socket)) { /* socket destroyed inside */ }
  } else {
    socket.destroy();
  }
});

// 每 15 秒检查一次进行中订单；超时扣款只生成一次，并实时通知老板和骑手刷新。
const penaltyTimer = setInterval(() => {
  const changed = orders.syncOverduePenalties();
  for (const order of changed) {
    ws.broadcast({ type: 'order:updated', orderId: order.id, status: order.status });
  }
}, 15000);
if (penaltyTimer.unref) penaltyTimer.unref();

server.listen(PORT, process.env.DISPATCH_HOST || process.env.HOST || '127.0.0.1', () => {
  console.log('============================================================');
  console.log('  派单系统后端已启动（美团众包模式）');
  console.log('  本机访问:  http://localhost:' + PORT + '/   （管理后台）');
  console.log('  接口:      http://localhost:' + PORT + '/api/health');
  console.log('  WebSocket: ws://localhost:' + PORT + '/ws');
  console.log('  数据文件:  ' + path.join(process.env.DISPATCH_DATA_DIR || path.join(__dirname, '..', 'data'), 'dispatch.json'));
  console.log('  老板账号:  admin/123456（老板1）  admin2/QAZwsx123456（老板2）');
  console.log('  骑手账号:  rider1/123456  rider2/123456');
  console.log('============================================================');
});
