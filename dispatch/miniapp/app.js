// app.js —— 骑手端小程序入口
const CONFIG = require('./config.js');

App({
  globalData: {
    token: '',
    user: null,
    apiBase: CONFIG.apiBase,
  },

  onLaunch() {
    const savedToken = wx.getStorageSync('dsp_rider_token');
    const savedUser = wx.getStorageSync('dsp_rider_user');
    const savedBase = wx.getStorageSync('dsp_api_base');
    const legacyCloudBase = 'https://dispatch-297936-11-1469736417.sh.run.tcloudbase.com';
    const legacyDomain = /^https?:\/\/(www\.)?yikotian\.cn\/?$/i.test(savedBase || '');

    if (savedBase === legacyCloudBase || legacyDomain) {
      wx.removeStorageSync('dsp_api_base');
      wx.removeStorageSync('dsp_rider_token');
      wx.removeStorageSync('dsp_rider_user');
      return;
    }

    if (savedToken) this.globalData.token = savedToken;
    if (savedUser) this.globalData.user = savedUser;
    if (savedBase) this.globalData.apiBase = savedBase;
  },

  // 获取当前服务器地址（优先用户设置）
  getApiBase() {
    return this.globalData.apiBase || CONFIG.apiBase;
  },

  isLoggedIn() {
    return !!this.globalData.token;
  },

  logout() {
    this.globalData.token = '';
    this.globalData.user = null;
    wx.removeStorageSync('dsp_rider_token');
    wx.removeStorageSync('dsp_rider_user');
  },
});
