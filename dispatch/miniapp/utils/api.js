// api.js —— 请求封装 + WebSocket 实时推送
const app = getApp();

// 事件订阅（hall 页订阅 order:new 等）
const listeners = [];
let authRedirecting = false;
function on(type, cb) { listeners.push({ type, cb }); }
function emit(type, data) { listeners.forEach(l => { if (l.type === type) l.cb(data); }); }

function request(path, method, data) {
  return new Promise((resolve, reject) => {
    const base = app.getApiBase();
    wx.request({
      url: base + path,
      method: method || 'GET',
      data: data || {},
      header: {
        'Content-Type': 'application/json',
        ...(app.globalData.token ? { Authorization: 'Bearer ' + app.globalData.token } : {}),
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data);
        else {
          if (res.statusCode === 401 && path !== '/api/login' && app.globalData.token && !authRedirecting) {
            authRedirecting = true;
            app.logout();
            wx.reLaunch({
              url: '/pages/login/login',
              complete() { authRedirecting = false; },
            });
          }
          reject({ message: (res.data && res.data.error) || '请求失败(' + res.statusCode + ')' });
        }
      },
      fail() {
        reject({ message: '无法连接服务器，请检查网络或服务器地址' });
      },
    });
  });
}

function get(path) { return request(path, 'GET'); }
function post(path, data) { return request(path, 'POST', data); }

// ---- WebSocket 实时推单 ----
let wsConnected = false;
let wsTimer = null;
let retryCount = 0; // 连续重连次数（指数退避用）

function connectWs() {
  const base = app.getApiBase();
  const url = base.replace(/^http/, 'ws') + '/ws';
  wx.connectSocket({ url });
  wx.onSocketOpen(() => {
    wsConnected = true;
    retryCount = 0;
    emit('ws:status', true);
  });
  wx.onSocketMessage(res => {
    try {
      const msg = JSON.parse(res.data);
      if (msg.type) emit(msg.type, msg);
    } catch (e) {}
  });
  wx.onSocketClose(() => {
    wsConnected = false;
    emit('ws:status', false);
    scheduleReconnect();
  });
  wx.onSocketError(() => {
    wsConnected = false;
    emit('ws:status', false);
    scheduleReconnect();
  });

  // 指数退避重连：3s → 6s → 12s → 30s 封顶，不再疯狂重试
  function scheduleReconnect() {
    clearTimeout(wsTimer);
    const delay = Math.min(3000 * Math.pow(2, retryCount), 30000);
    retryCount++;
    wsTimer = setTimeout(connectWs, delay);
  }
}

function sendWs(obj) {
  if (!wsConnected) return false;
  wx.sendSocketMessage({ data: JSON.stringify(obj) });
  return true;
}

module.exports = { get, post, on, emit, connectWs, sendWs };
