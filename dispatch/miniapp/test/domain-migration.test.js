'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../config');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

function launch(base) {
  const saved = new Map([
    ['dsp_api_base', base],
    ['dsp_rider_token', 'existing-token'],
    ['dsp_rider_user', { id: 'r1' }],
  ]);
  let app;
  vm.runInNewContext(source, {
    require: () => config,
    App: value => { app = value; },
    wx: {
      getStorageSync: key => saved.get(key),
      removeStorageSync: key => saved.delete(key),
      setStorageSync: (key, value) => saved.set(key, value),
    },
  });
  app.onLaunch();
  return { app, saved };
}

for (const base of ['http://yikotian.cn', 'https://yikotian.cn/', 'https://www.yikotian.cn', 'http://www.yikotian.cn/']) {
  const { app, saved } = launch(base);
  assert.equal(app.getApiBase(), 'https://ygkldaq.asia', `旧地址应迁移：${base}`);
  assert.notEqual(saved.get('dsp_api_base'), base);
  assert.equal(app.globalData.token, '', '换域名后应重新登录');
  assert.equal(saved.has('dsp_rider_token'), false);
  assert.equal(saved.has('dsp_rider_user'), false);
}
for (const base of ['https://ygkldaq.asia', 'http://192.168.1.8:8910', 'https://yikotian.cn.example.com']) {
  const { app, saved } = launch(base);
  assert.equal(app.getApiBase(), base, '保留新域名及用户自定义服务器地址');
  assert.equal(saved.get('dsp_rider_token'), 'existing-token');
  assert.equal(app.globalData.token, 'existing-token');
}
assert.equal(launch(undefined).app.getApiBase(), 'https://ygkldaq.asia');
console.log('✓ 新域名默认地址、旧域名缓存迁移、自定义地址保留验证通过');
