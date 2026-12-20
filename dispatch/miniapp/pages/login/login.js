
const api = require('../../utils/api.js');
const app = getApp();

Page({
  data: { username: '', password: '', error: '', loading: false },
  onUser(e) { this.setData({ username: e.detail.value }); },
  onPass(e) { this.setData({ password: e.detail.value }); },
  async doLogin() {
    const { username, password } = this.data;
    if (!username || !password) { this.setData({ error: '请输入账号和密码' }); return; }
    this.setData({ loading: true, error: '' });
    try {
      const r = await api.post('/api/login', { username, password, role: 'rider' });
      app.globalData.token = r.token;
      app.globalData.user = { id: r.id, name: r.name, role: r.role };
      wx.setStorageSync('dsp_rider_token', r.token);
      wx.setStorageSync('dsp_rider_user', { id: r.id, name: r.name, username: username });
      wx.showToast({ title: '登录成功', icon: 'success' });
      setTimeout(() => wx.switchTab({ url: '/pages/hall/hall' }), 500);
    } catch (e) {
      this.setData({ error: e.message || '登录失败' });
    }
    this.setData({ loading: false });
  },
});