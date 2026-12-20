'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-duty-'));
  const listener = net.createServer();
  await new Promise(r => listener.listen(0, '127.0.0.1', r));
  const port = listener.address().port;
  await new Promise(r => listener.close(r));
  const child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(port), DISPATCH_DATA_DIR: dir }, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  async function request(url, token, body) {
    const res = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { code: res.status, data: await res.json() };
  }
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) { try { ready = (await request('/api/health')).code === 200; if (ready) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    assert.ok(ready, '临时服务器启动');
    const admin = (await request('/api/login', '', { username: 'admin', password: '123456', role: 'admin' })).data.token;
    const rider = (await request('/api/login', '', { username: 'rider1', password: '123456', role: 'rider' })).data.token;
    const event = { event: 'start', sessionId: 'session-api-111111111111', riderId: 'r2' };
    assert.equal((await request('/api/rider/duty', '', event)).code, 401);
    assert.equal((await request('/api/rider/duty', admin, event)).code, 403);
    const malformed = await fetch(base + '/api/rider/duty', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + rider }, body: 'null' });
    assert.equal(malformed.status, 400, '空 JSON 请求不能导致服务崩溃');
    const businessFile = path.join(dir, 'dispatch.json');
    await new Promise(r => setTimeout(r, 650));
    const businessBefore = fs.readFileSync(businessFile, 'utf8');
    assert.equal((await request('/api/rider/duty', rider, event)).code, 200);
    let list = (await request('/api/admin/riders', admin)).data.riders;
    assert.equal(list.find(r => r.id === 'r1').dutyStatus, 'accepting');
    assert.equal(list.find(r => r.id === 'r2').dutyStatus, 'unknown', '不能通过 body 改另一个骑手');
    assert.equal((await request('/api/rider/duty', rider, { ...event, event: 'stop' })).code, 200);
    assert.equal((await request('/api/rider/duty', rider, { ...event, event: 'heartbeat' })).code, 409);
    list = (await request('/api/admin/riders', admin)).data.riders;
    assert.equal(list.find(r => r.id === 'r1').dutyStatus, 'stopped');
    assert.equal(fs.readFileSync(businessFile, 'utf8'), businessBefore, '状态心跳不能重写订单/财务主数据');
    const registry = JSON.parse(fs.readFileSync(path.join(dir, 'rider-duty.json'), 'utf8'));
    assert.equal(registry.r1.state, 'stopped');
    const pending = (await request('/api/orders', admin, { fromAddr:'接单门槛测试起点',toAddr:'测试终点',amount:2,deliveryMinutes:30,penaltyAmount:1 })).data.order;
    assert.ok(pending?.id);
    assert.equal((await request('/api/hall',rider)).data.acceptingOrders,false,'停止时可浏览，但不能接单');
    assert.equal((await request('/api/orders/'+pending.id+'/grab',rider,{})).code,403,'停止接单不能绕过按钮直接抢单');
    const rider2=(await request('/api/login','',{username:'rider2',password:'123456',role:'rider'})).data.token;
    assert.equal((await request('/api/orders/'+pending.id+'/grab',rider2,{})).code,403,'从未开始接单也不能抢单');
    assert.ok((await request('/api/hall',rider)).data.orders.some(o=>o.id===pending.id),'被拒绝后订单仍待抢');
    assert.equal((await request('/api/rider/duty',rider,{event:'start',sessionId:'session-new-22222222222'})).code,200);
    assert.equal((await request('/api/hall',rider)).data.acceptingOrders,true);
    assert.equal((await request('/api/orders/'+pending.id+'/grab',rider,{})).code,200,'开始后可以接新单');
    await request('/api/rider/duty',rider,{event:'stop',sessionId:'session-new-22222222222'});
    assert.equal((await request('/api/orders/'+pending.id+'/delivering',rider,{})).code,200,'停止接新单不妨碍已有订单配送');
    console.log('PASS: duty API authorization, ownership, boss visibility, stop race, independent persistence');
  } finally {
    if (child.exitCode === null) { child.kill(); await new Promise(r => child.once('exit', r)); }
    if (path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep + 'dispatch-duty-')) fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
