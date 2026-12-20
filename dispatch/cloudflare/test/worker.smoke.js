// worker.smoke.js —— 整站冒烟测试：模拟 HTTP 请求走完整路由
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import { createMockDb } from './d1-mock.js';
import worker from '../src/worker.js';

const migration = fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '0001_init.sql'), 'utf8') + '\n' +
  fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '0002_delivery_photo.sql'), 'utf8');
const db = createMockDb(migration);
const env = { DB: db, ASSETS: { fetch: req => new Response('STATIC:' + new URL(req.url).pathname, { status: 200 }) } };

let passed = 0, failed = 0;
async function check(name, cond, extra) {
  if (cond) { console.log('  ✓ ' + name); passed++; }
  else { console.log('  ✗ ' + name + (extra ? ' -> ' + extra : '')); failed++; }
}

(async () => {
  console.log('== 路由冒烟测试 ==');

  const h = await worker.fetch(new Request('https://x/api/health'), env);
  await check('GET /api/health -> 200', h.status === 200);

  const login = async (u, p, role) => {
    const res = await worker.fetch(new Request('https://x/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p, role }),
    }), env);
    return { res, data: await res.json() };
  };
  const authReq = (path, method, token, body) => new Request('https://x' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

  const admin = await login('admin', '123456', 'admin');
  await check('老板登录 -> 200', admin.res.status === 200);
  const rider = await login('rider1', '123456', 'rider');
  await check('骑手登录 -> 200', rider.res.status === 200);
  const bad = await login('admin', 'wrong', 'admin');
  await check('错误密码 -> 401', bad.res.status === 401);

  const noAuth = await worker.fetch(authReq('/api/hall', 'GET', null), env);
  await check('无 token 访问 -> 401', noAuth.status === 401);

  const created = await worker.fetch(authReq('/api/orders', 'POST', admin.data.token, { fromAddr: '打印店', toAddr: '2号楼302', amount: 6 }), env);
  const createdData = await created.json();
  await check('发单 -> 200, ¥6', created.status === 200 && createdData.order.amount === 6, createdData.error);

  const hall = await worker.fetch(authReq('/api/hall', 'GET', rider.data.token), env);
  const hallData = await hall.json();
  await check('骑手看大厅 -> 1单', hall.status === 200 && hallData.orders.length === 1);

  const grab = await worker.fetch(authReq('/api/orders/' + createdData.order.id + '/grab', 'POST', rider.data.token), env);
  const grabData = await grab.json();
  await check('抢单 -> 200 ACCEPTED', grab.status === 200 && grabData.order.status === 'ACCEPTED');

  const rider2 = await login('rider2', '123456', 'rider');
  const grab2 = await worker.fetch(authReq('/api/orders/' + createdData.order.id + '/grab', 'POST', rider2.data.token), env);
  await check('骑手2抢同单 -> 409 被拒', grab2.status === 409);

  const del = await worker.fetch(authReq('/api/orders/' + createdData.order.id + '/delivering', 'POST', rider.data.token), env);
  const del2 = await worker.fetch(authReq('/api/orders/' + createdData.order.id + '/deliver', 'POST', rider.data.token, { photo: 'data:image/jpeg;base64,' + 'a'.repeat(100) }), env);
  await check('配送 -> 送达', del.status === 200 && del2.status === 200);

  const photo = await worker.fetch(authReq('/api/orders/' + createdData.order.id + '/delivery-photo', 'GET', admin.data.token), env);
  const photoData = await photo.json();
  await check('老板查看送达照片 -> 200', photo.status === 200 && photoData.photo.startsWith('data:image/jpeg;base64,'));

  const stats = await worker.fetch(authReq('/api/rider/stats', 'GET', rider.data.token), env);
  const statsData = await stats.json();
  await check('统计: 已完成1单 ¥6', statsData.stats.totalDelivered === 1 && statsData.stats.totalEarn === 6);

  const addR = await worker.fetch(authReq('/api/admin/riders', 'POST', admin.data.token, { name: '新骑手', username: 'rider9', password: '1234' }), env);
  await check('添加骑手 -> 200', addR.status === 200);

  const ridersList = await worker.fetch(authReq('/api/admin/riders', 'GET', admin.data.token), env);
  const ridersData = await ridersList.json();
  await check('骑手列表 -> 3人', ridersData.riders.length === 3);

  const adminPage = await worker.fetch(new Request('https://x/'), env);
  await check('静态页面 / -> 200', adminPage.status === 200 && (await adminPage.text()) === 'STATIC:/');
  const riderPage = await worker.fetch(new Request('https://x/rider.html'), env);
  await check('静态页面 /rider.html -> 200', riderPage.status === 200);

  const notFound = await worker.fetch(new Request('https://x/api/nothing'), env);
  await check('未知接口 -> 404', notFound.status === 404);

  console.log('');
  console.log('结果: ' + passed + ' 通过, ' + failed + ' 失败');
  process.exit(failed > 0 ? 1 : 0);
})();
