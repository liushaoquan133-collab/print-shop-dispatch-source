(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CustomerPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const TIERS = [
    { min: 1, single: 50, double: 70, label: '标准价格' },
    { min: 20, single: 45, double: 63, label: '满 20 张优惠' },
    { min: 50, single: 40, double: 56, label: '满 50 张优惠' },
  ];
  function quotePrint(items) {
    if (!Array.isArray(items) || !items.length) throw new Error('请先添加打印文件');
    let singleSheets = 0, doubleSheets = 0;
    for (const item of items) {
      if (!Number.isInteger(item.pages) || item.pages < 1 || item.pages > 10000)
        throw new Error('页数必须为 1～10000 的整数');
      if (!Number.isInteger(item.copies) || item.copies < 1 || item.copies > 999)
        throw new Error('份数必须为 1～999 的整数');
      if (item.duplex) {
        doubleSheets += Math.floor(item.pages / 2) * item.copies;
        singleSheets += (item.pages % 2) * item.copies;
      } else singleSheets += item.pages * item.copies;
    }
    const sheets = singleSheets + doubleSheets;
    const tier = [...TIERS].reverse().find(t => sheets >= t.min);
    return { sheets, singleSheets, doubleSheets, tier: { ...tier },
      singleCents: singleSheets * tier.single, doubleCents: doubleSheets * tier.double,
      totalCents: singleSheets * tier.single + doubleSheets * tier.double,
      savedCents: singleSheets * (50 - tier.single) + doubleSheets * (70 - tier.double) };
  }
  function quoteErrand(urgent) {
    return { baseCents: 200, urgentCents: urgent ? 100 : 0, totalCents: urgent ? 300 : 200 };
  }
  return { quotePrint, quoteErrand, formatMoney: cents => (cents / 100).toFixed(2), TIERS };
});
