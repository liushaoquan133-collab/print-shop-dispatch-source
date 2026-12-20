'use strict';

/**
 * 路线规划算法单元测试
 * 运行：npm test  或  node server/test/planner.test.js
 */

var assert = require('assert');
var planner = require('../lib/planner');
var parseRoom = planner.parseRoom;
var planRoute = planner.planRoute;

// ---------- 宿舍号解析 ----------
assert.deepStrictEqual(parseRoom('302'), { floor: 3, room: 2, raw: '302' });
assert.deepStrictEqual(parseRoom('1012'), { floor: 10, room: 12, raw: '1012' });
assert.deepStrictEqual(parseRoom('3-02'), { floor: 3, room: 2, raw: '3-02' });
assert.deepStrictEqual(parseRoom('3楼02'), { floor: 3, room: 2, raw: '3楼02' });
assert.deepStrictEqual(parseRoom('3号楼02'), { floor: 3, room: 2, raw: '3号楼02' });
assert.deepStrictEqual(parseRoom('3F02'), { floor: 3, room: 2, raw: '3F02' });
assert.deepStrictEqual(parseRoom('8'), { floor: 1, room: 8, raw: '8' });
assert.strictEqual(parseRoom('abc'), null);
assert.strictEqual(parseRoom(''), null);
assert.strictEqual(parseRoom(null), null);

// ---------- 单楼栋：加急优先 + 楼层从低到高 + 同层按门牌号 ----------
var buildings = [{ id: 'b1', name: '1号楼' }];
function mk(id, room, urgent) {
  return { id: id, buildingId: 'b1', room: room, urgent: !!urgent, note: '', createdAt: Number(id.slice(1)) };
}
var orders = [mk('o1', '305'), mk('o2', '208', true), mk('o3', '302'), mk('o4', '412')];
var plan = planRoute(orders, buildings);
assert.deepStrictEqual(plan.stops.map(function (s) { return s.room; }), ['208', '302', '305', '412']);
assert.strictEqual(plan.stats.urgent, 1);
assert.strictEqual(plan.stats.plannedClimb, 3);
assert.strictEqual(plan.stats.baselineClimb, 5);
assert.strictEqual(plan.stats.saved, 2);
assert.strictEqual(plan.stops[0].urgent, true);

// ---------- 多楼栋：加急优先（可跨楼栋），其余按楼名分组 ----------
var buildings2 = [{ id: 'b1', name: '1号楼' }, { id: 'b2', name: '2号楼' }];
function mk2(id, room, urgent, bid) {
  return { id: id, buildingId: bid, room: room, urgent: !!urgent, note: '', createdAt: Number(id.slice(1)) };
}
var orders2 = [
  mk2('o1', '302', false, 'b1'),
  mk2('o2', '101', true, 'b2'),
  mk2('o3', '201', false, 'b2'),
  mk2('o4', '305', false, 'b1')
];
var plan2 = planRoute(orders2, buildings2);
assert.deepStrictEqual(
  plan2.stops.map(function (s) { return s.building + s.room; }),
  ['2号楼101', '1号楼302', '1号楼305', '2号楼201']
);

// ---------- 无法识别的宿舍号排在最后并给出提醒 ----------
var orders3 = [mk('o1', '302'), mk('o2', '看不懂'), mk('o3', '305')];
var plan3 = planRoute(orders3, buildings);
assert.deepStrictEqual(plan3.stops.map(function (s) { return s.room; }), ['302', '305', '看不懂']);
assert.strictEqual(plan3.stats.unrecognized, 1);
assert.strictEqual(plan3.stops[2].unrecognized, true);
assert.ok(plan3.tips.some(function (t) { return t.indexOf('无法识别') >= 0; }));

console.log('✓ planner 全部测试通过');
