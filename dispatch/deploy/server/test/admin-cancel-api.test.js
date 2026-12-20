'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { once } = require('events');

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-cancel-api-'));
  let child;
  try {
    // 用独立数据启动真实服务，预置一笔已超时的配送中订单。
    process.env.DISPATCH_DATA_DIR = dataDir;
    const store = require('../lib/store');
    const orders = require('../lib/orders');
    const db = store.load();
    db.admins[0].password = 'cancel-api-test';
    db.riders[0].password = 'cancel-api-test';
    const order = orders.createOrder({ fromAddr: '店', toAddr: '宿舍', adminId: 'a1' }).order;
    orders.grabOrder(order.id, db.riders[0]);
    orders.riderUpdate(order.id, db.riders[0], 'delivering');
    order.dueAt = new Date(Date.now() - 60000).toISOString();
    orders.syncOverduePenalties();
    store.saveNow();
    await new Promise(resolve => setTimeout(resolve, 600));
    const socket = net.createServer();
    socket.listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise(resolve => socket.close(resolve));
    child = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
      env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('服务启动超时')), 10000);
      child.once('error', e => { clearTimeout(timer); reject(e); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('服务提前退出: ' + code)); });
      child.stdout.on('data', data => {
        if (data.toString().includes('本机访问:')) { clearTimeout(timer); resolve(); }
      });
    });
    async function request(route, token, body) {
      const response = await fetch('http://127.0.0.1:' + port + route, {
        method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, data: await response.json() };
    }
    const admin = (await request('/api/login', '', { username: db.admins[0].username, password: 'cancel-api-test', role: 'admin' })).data;
    const rider = (await request('/api/login', '', { username: db.riders[0].username, password: 'cancel-api-test', role: 'rider' })).data;
    assert.ok(admin.token && rider.token);
    const route = '/api/orders/' + order.id + '/cancel';
    assert.strictEqual((await request(route, '', {})).status, 401);
    assert.strictEqual((await request(route, rider.token, {})).status, 403, '骑手直接调用取消接口也必须被拒绝');
    const before = (await request('/api/rider/stats', rider.token)).data.stats;
    assert.strictEqual(before.totalPenalty, 3);
    const result = await request(route, admin.token, {});
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.data.order.status, 'CANCELLED');
    assert.strictEqual(result.data.order.activePenaltyAmount, 0);
    const after = (await request('/api/rider/stats', rider.token)).data.stats;
    assert.strictEqual(after.availableBalance, before.availableBalance + 3);
    assert.strictEqual(after.totalPenalty, 0);
    const mine = (await request('/api/my-orders', rider.token)).data.orders;
    assert.ok(mine.some(o => o.id === order.id && o.status === 'CANCELLED'));
    assert.strictEqual((await request(route, admin.token, {})).status, 409);
    await new Promise(resolve => setTimeout(resolve, 600));
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'dispatch.json'), 'utf8')).orders.find(o => o.id === order.id);
    assert.strictEqual(saved.status, 'CANCELLED', '取消结果必须持久保存');
    assert.ok(saved.penaltyRecords.every(r => r.status === 'WAIVED'));
    console.log('✓ 真实接口：管理员取消配送中订单、余额恢复、骑手与未登录请求被拒绝');
  } finally {
    if (child && child.exitCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
    // 等待父进程存储的防抖写盘结束再清理。
    await new Promise(resolve => setTimeout(resolve, 600));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
