// worker.js —— Cloudflare Workers 入口
// 静态页面（管理后台 + 骑手端）与 API 同域部署
'use strict';
import * as auth from './auth.js';
import * as orders from './orders.js';
import * as riders from './riders.js';

function json(res, code, obj) {
  return new Response(JSON.stringify(obj), {
    status: code,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Cache-Control': 'no-store',
    },
  });
}

async function readBody(request) {
  try { return await request.json(); } catch (e) { return {}; }
}

function getToken(request) {
  const h = request.headers.get('authorization') || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  const url = new URL(request.url);
  return url.searchParams.get('token') || '';
}

async function requireAuth(db, request, role) {
  const t = await auth.verify(db, getToken(request));
  if (!t) return { error: '未登录或登录已过期', code: 401 };
  if (role && t.role !== role) return { error: '无权限', code: 403 };
  return { user: t };
}

// ---------- API 路由 ----------
async function handleApi(request, env, url, p) {
  const db = env.DB;
  const method = request.method;
  if (method === 'OPTIONS') return json(null, 204, {});

  if (p === '/api/health' && method === 'GET') {
    return json(null, 200, { ok: true, name: 'dispatch-server', time: new Date().toISOString() });
  }

  // 登录
  if (p === '/api/login' && method === 'POST') {
    const body = await readBody(request);
    const result = await auth.login(db, body.username, body.password, body.role);
    if (!result) return json(null, 401, { error: '账号或密码错误' });
    return json(null, 200, result);
  }

  // 老板：发单
  if (p === '/api/orders' && method === 'POST') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const body = await readBody(request);
    const r = await orders.createOrder(db, {
      fromAddr: body.fromAddr, toAddr: body.toAddr, note: body.note,
      amount: body.amount, urgent: body.urgent, adminName: a.user.name,
    });
    if (!r.ok) return json(null, 400, { error: r.error });
    return json(null, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // 骑手：抢单
  const grabMatch = p.match(/^\/api\/orders\/([^/]+)\/grab$/);
  if (grabMatch && method === 'POST') {
    const a = await requireAuth(db, request, 'rider');
    if (a.error) return json(null, a.code, { error: a.error });
    const r = await orders.grabOrder(db, grabMatch[1], a.user);
    if (!r.ok) return json(null, 409, { error: r.error });
    return json(null, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // 骑手：状态流转
  const actMatch = p.match(/^\/api\/orders\/([^/]+)\/(delivering|deliver)$/);
  if (actMatch && method === 'POST') {
    const a = await requireAuth(db, request, 'rider');
    if (a.error) return json(null, a.code, { error: a.error });
    const body = actMatch[2] === 'deliver' ? await readBody(request) : {};
    const r = await orders.riderUpdate(db, actMatch[1], a.user, actMatch[2], body.photo);
    if (!r.ok) return json(null, 409, { error: r.error });
    return json(null, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // 老板 / 骑手：查看送达照片
  const photoMatch = p.match(/^\/api\/orders\/([^/]+)\/delivery-photo$/);
  if (photoMatch && method === 'GET') {
    const a = await requireAuth(db, request);
    if (a.error) return json(null, a.code, { error: a.error });
    const r = await orders.getDeliveryPhoto(db, photoMatch[1]);
    if (!r.ok) return json(null, 404, { error: r.error });
    if (a.user.role === 'rider') {
      const mine = (await orders.myOrders(db, a.user.id)).some(o => o.id === photoMatch[1]);
      if (!mine) return json(null, 403, { error: '无权限查看该订单照片' });
    }
    return json(null, 200, r);
  }

  // 老板：取消 / 重新发布
  const cancelMatch = p.match(/^\/api\/orders\/([^/]+)\/(cancel|republish)$/);
  if (cancelMatch && method === 'POST') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const r = cancelMatch[2] === 'cancel'
      ? await orders.cancelOrder(db, cancelMatch[1], a.user.name)
      : await orders.republish(db, cancelMatch[1], a.user.name);
    if (!r.ok) return json(null, 409, { error: r.error });
    return json(null, 200, { ok: true, order: orders.serialize(r.order) });
  }

  // 骑手：接单大厅
  if (p === '/api/hall' && method === 'GET') {
    const a = await requireAuth(db, request, 'rider');
    if (a.error) return json(null, a.code, { error: a.error });
    return json(null, 200, { orders: await orders.listForHall(db) });
  }

  // 骑手：我的订单
  if (p === '/api/my-orders' && method === 'GET') {
    const a = await requireAuth(db, request, 'rider');
    if (a.error) return json(null, a.code, { error: a.error });
    return json(null, 200, { orders: await orders.myOrders(db, a.user.id) });
  }

  // 骑手：统计
  if (p === '/api/rider/stats' && method === 'GET') {
    const a = await requireAuth(db, request, 'rider');
    if (a.error) return json(null, a.code, { error: a.error });
    return json(null, 200, { stats: await orders.riderStats(db, a.user.id) });
  }

  // 老板：全部订单
  if (p === '/api/admin/orders' && method === 'GET') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const status = url.searchParams.get('status') || 'ALL';
    return json(null, 200, { orders: await orders.allOrders(db, status) });
  }

  // 老板：骑手列表 / 新增
  if (p === '/api/admin/riders' && method === 'GET') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    return json(null, 200, { riders: await riders.list(db) });
  }
  if (p === '/api/admin/riders' && method === 'POST') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const body = await readBody(request);
    const r = await riders.add(db, { username: body.username, password: body.password, name: body.name });
    if (!r.ok) return json(null, 400, { error: r.error });
    return json(null, 200, { ok: true, rider: r.rider });
  }

  // 老板：修改 / 删除骑手
  const riderMatch = p.match(/^\/api\/admin\/riders\/([^/]+)$/);
  if (riderMatch && method === 'PUT') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const body = await readBody(request);
    const r = await riders.update(db, riderMatch[1], { name: body.name, password: body.password });
    if (!r.ok) return json(null, 400, { error: r.error });
    return json(null, 200, { ok: true, rider: r.rider });
  }
  if (riderMatch && method === 'DELETE') {
    const a = await requireAuth(db, request, 'admin');
    if (a.error) return json(null, a.code, { error: a.error });
    const r = await riders.remove(db, riderMatch[1]);
    if (!r.ok) return json(null, 409, { error: r.error });
    return json(null, 200, { ok: true, rider: r.rider });
  }

  return json(null, 404, { error: '接口不存在' });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url, url.pathname);
    }
    // 静态资源：管理后台 /、骑手端 /rider.html
    return env.ASSETS.fetch(request);
  },
};
