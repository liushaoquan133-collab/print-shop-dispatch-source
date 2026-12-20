'use strict';

/**
 * 宿舍送单路线规划（V1，纯函数，可单独测试）
 *
 * 排序规则：
 *   1. 加急订单永远排在最前；
 *   2. 同楼栋连续送（楼名按中文排序）；
 *   3. 楼内楼层从低到高（进楼一路向上，不折返）；
 *   4. 同楼层按门牌号升序（顺走廊走）。
 *
 * 宿舍号解析：后两位 = 房间号，其余 = 楼层。
 * 302 = 3楼02室；1012 = 10楼12室；支持 302 / 3-02 / 3楼02 / 3F02 等写法。
 */

/** 解析宿舍号，返回 { floor, room, raw }；无法识别返回 null */
function parseRoom(raw) {
  if (raw === undefined || raw === null) return null;
  var s = String(raw).trim();
  if (!s) return null;
  var digits = s.match(new RegExp('[0-9]+', 'g')) || [];
  if (digits.length === 0) return null;
  var floor, room;
  if (digits.length >= 2) {
    floor = parseInt(digits[0], 10);
    room = parseInt(digits[1], 10);
  } else {
    var d = digits[0];
    if (d.length <= 2) {
      floor = 1;
      room = parseInt(d, 10);
    } else {
      room = parseInt(d.slice(-2), 10);
      floor = parseInt(d.slice(0, -2), 10);
    }
  }
  if (!floor) floor = 1;
  if (!Number.isFinite(floor) || !Number.isFinite(room) || room < 0) return null;
  return { floor: floor, room: room, raw: s };
}

/** 相邻两站之间的爬楼代价（单位：层；1 楼为入口、代价 0） */
function climbCost(a, b) {
  var fa = a && a.parse ? a.parse.floor : 1;
  var fb = b && b.parse ? b.parse.floor : 1;
  if (a && b && a.parse && b.parse && a.buildingName === b.buildingName) {
    return Math.abs(fb - fa);
  }
  return fa - 1 + (fb - 1); // 下楼到入口再进另一栋（或从店门口出发）
}

/** 从店门口出发，按给定顺序送完所有点的总爬楼数 */
function totalClimb(seq) {
  var total = 0;
  var prev = { buildingName: null, parse: { floor: 1 } };
  for (var i = 0; i < seq.length; i++) {
    total += climbCost(prev, seq[i]);
    prev = seq[i];
  }
  return total;
}

function compareItems(a, b) {
  return (b.order.urgent ? 1 : 0) - (a.order.urgent ? 1 : 0)
    || a.buildingName.localeCompare(b.buildingName, 'zh', { numeric: true })
    || a.parse.floor - b.parse.floor
    || a.parse.room - b.parse.room
    || (a.order.createdAt || 0) - (b.order.createdAt || 0);
}

function transitionText(prev, cur) {
  if (!prev) return '从店门口出发';
  if (prev.parse && cur.parse && prev.buildingName === cur.buildingName) {
    var d = cur.parse.floor - prev.parse.floor;
    if (d === 0) return '同层 · 顺走廊';
    return d > 0 ? '上 ' + d + ' 层' : '下 ' + (-d) + ' 层';
  }
  return '换楼栋 → ' + cur.buildingName;
}

/**
 * 生成派送路线
 * @param {Array} orders    待送订单 [{ id, buildingId, room, urgent, note, createdAt }]
 * @param {Array} buildings 楼栋列表 [{ id, name }]
 * @returns {Object} { id, createdAt, stops, stats, tips }
 */
function planRoute(orders, buildings) {
  var byId = {};
  (buildings || []).forEach(function (b) { byId[b.id] = b; });

  var items = orders.map(function (o) {
    var b = byId[o.buildingId];
    return { order: o, buildingName: b ? b.name : '未知楼栋', parse: parseRoom(o.room) };
  });

  var known = items.filter(function (i) { return i.parse; });
  var unknown = items.filter(function (i) { return !i.parse; });

  known.sort(compareItems);
  unknown.sort(function (a, b) {
    return (b.order.urgent ? 1 : 0) - (a.order.urgent ? 1 : 0)
      || String(a.order.room).localeCompare(String(b.order.room), 'zh');
  });

  var ordered = known.concat(unknown);

  var stops = [];
  var prev = null;
  ordered.forEach(function (it, i) {
    stops.push({
      seq: i + 1,
      orderId: it.order.id,
      building: it.buildingName,
      room: it.order.room,
      floor: it.parse ? it.parse.floor : null,
      roomNo: it.parse ? it.parse.room : null,
      urgent: !!it.order.urgent,
      note: it.order.note || '',
      unrecognized: !it.parse,
      transition: transitionText(prev, it)
    });
    prev = it;
  });

  var plannedClimb = totalClimb(ordered);
  var baselineClimb = totalClimb(items); // 按录入顺序（创建时间顺序）

  var stats = {
    total: ordered.length,
    urgent: ordered.filter(function (i) { return i.order.urgent; }).length,
    buildings: countKeys(ordered.map(function (i) { return i.buildingName; })),
    floors: countKeys(ordered.filter(function (i) { return i.parse; }).map(function (i) { return i.parse.floor; })),
    plannedClimb: plannedClimb,
    baselineClimb: baselineClimb,
    saved: Math.max(0, baselineClimb - plannedClimb),
    unrecognized: unknown.length
  };

  var tips = [];
  if (stats.urgent > 0) {
    tips.push('⚡ ' + stats.urgent + ' 个加急订单已全部排在路线最前面，优先送达');
  }
  var byBuilding = {};
  known.forEach(function (it) {
    if (!byBuilding[it.buildingName]) byBuilding[it.buildingName] = {};
    byBuilding[it.buildingName][it.parse.floor] = (byBuilding[it.buildingName][it.parse.floor] || 0) + 1;
  });
  Object.keys(byBuilding)
    .sort(function (a, b) { return a.localeCompare(b, 'zh', { numeric: true }); })
    .forEach(function (name) {
      var fmap = byBuilding[name];
      var seq = Object.keys(fmap).map(Number).sort(function (a, b) { return a - b; })
        .map(function (f) { return f + '楼×' + fmap[f]; });
      tips.push(name + '：' + seq.join(' → ') + '，楼层从低到高、同层按门牌号，不折返');
    });
  if (stats.saved > 0) {
    tips.push('对比「按录入顺序送」：少爬 ' + stats.saved + ' 层楼');
  } else {
    tips.push('录入顺序本身已经是最优路线，直接按此顺序送即可');
  }
  if (stats.unrecognized > 0) {
    tips.push('⚠️ 有 ' + stats.unrecognized + ' 单宿舍号无法识别，已排在最后，请检查格式（302 = 3楼02室）');
  }

  return {
    id: 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    createdAt: new Date().toISOString(),
    stops: stops,
    stats: stats,
    tips: tips
  };
}

function countKeys(arr) {
  var set = {};
  arr.forEach(function (v) { set[v] = true; });
  return Object.keys(set).length;
}

module.exports = { parseRoom: parseRoom, planRoute: planRoute, totalClimb: totalClimb };
