(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RR = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const lerp = (start, end, fraction) => start + (end - start) * fraction;
  const SEGMENT = 40;
  const PLAYER_DEPTH = 850;
  const AIRSPACE_HALF_WIDTH = 128;
  const MAIN_HALF_WIDTH = 64;
  const RACE_LAPS = 3;
  const MIN_ALTITUDE = 8;
  const MAX_ALTITUDE = 240;
  const AIRCRAFT_RADIUS = 3.4;
  const PICKUP_RADIUS = 10;
  const PICKUP_COUNT = 80;
  const PICKUP_RESPAWN_SECONDS = 5;
  const IMPACT_DAMAGE = 25;
  const IMPACT_SPEED = 150 / 3.6;
  const WRONG_WAY_SECONDS = 3;
  const GROUND_ALTITUDE = MIN_ALTITUDE - AIRCRAFT_RADIUS;
  const RESPAWN_SECONDS = 3;
  const MAX_HEALTH = 100;
  const ATTACK_DAMAGE = 15;
  const ELBOW_DURATION = .6;
  const ELBOW_HIT_TIME = .26;
  const ELBOW_HIT_END = .46;
  const ELBOW_COOLDOWN = .7;
  const ELBOW_REACH = 3.6;
  const AIRCRAFT_HURTBOX = Object.freeze({ side: 3.8, forward: 5.2, vertical: 3.8 });
  const HEALTH_TRAIL_HOLD = .25;
  const HEALTH_TRAIL_FADE = .45;
  const DAMAGE_FLASH_DURATION = .48;
  function healthFeedback(entity, time, reducedMotion = false) {
    const health = clamp(entity.health, 0, MAX_HEALTH);
    const valid = Number.isFinite(entity.damageAt) && entity.damageGeneration === (entity.respawnGeneration || 0) && health <= entity.damageHealth;
    const elapsed = valid ? Math.max(0, time - entity.damageAt) : Infinity;
    const opacity = clamp(1 - (elapsed - HEALTH_TRAIL_HOLD) / HEALTH_TRAIL_FADE, 0, 1);
    const trailHealth = opacity > 0 ? clamp(entity.damageTrailHealth, health, MAX_HEALTH) : health;
    const tint = elapsed >= DAMAGE_FLASH_DURATION ? 0 : reducedMotion ? 1 - elapsed / DAMAGE_FLASH_DURATION : Math.floor(elapsed / .16) % 2 === 0 ? 1 : 0;
    return { health, trailHealth, opacity, tint };
  }
  const KNOCKBACK_SPEED = 18;
  const KNOCKBACK_DRAG = 4;
  const TRACKS = [
    { id: 'coast', name: '云际新区', english: 'SKYLINE DISTRICT', km: 9, length: 9000, color: '#8ce5f6', sky: ['#345b86', '#8cc8dc', '#d7e5ed'], fog: '#b6cfdf', seed: 27 },
    { id: 'desert', name: '暮光商务区', english: 'TWILIGHT DOWNTOWN', km: 10.4, length: 10400, color: '#ffba8e', sky: ['#3d355c', '#b67e9e', '#f3c4a4'], fog: '#c2a8b5', seed: 81 },
    { id: 'night', name: '霓虹不夜城', english: 'NEON SKYWAY', km: 9.6, length: 9600, color: '#b79bff', sky: ['#080e27', '#252844', '#59516e'], fog: '#494b6d', seed: 132 }
  ];
  const DIFFICULTIES = {
    easy: { speed: .87, damage: .65, reward: .8, aggression: .5 },
    normal: { speed: 1, damage: 1, reward: 1, aggression: 1 },
    hard: { speed: 1.12, damage: 1.3, reward: 1.5, aggression: 1.5 }
  };
  const UPGRADES = [
    { id: 'engine', name: '涡轴发动机', detail: '每级最高速度 +6%，推进加速 +8%', base: 500 },
    { id: 'armor', name: '复活护盾', detail: '每级复活后的攻击保护 +0.35 秒，不减免碰撞伤害', base: 400 },
    { id: 'nitro', name: '涡轮增压', detail: '每级冲刺值 +25%，回复 +15%', base: 450 },
    { id: 'grip', name: '飞控伺服', detail: '每级转向速度 +6%，升降速度 +10%', base: 350 }
  ];
  function randomGenerator(seed) {
    let state = seed >>> 0;
    return function () {
      state += 0x6D2B79F5;
      let value = state;
      value = Math.imul(value ^ value >>> 15, value | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
  }
  function defaultSave() {
    return { version: 1, cash: 0, upgrades: { engine: 0, armor: 0, nitro: 0, grip: 0 }, races: 0, wins: 0, stage: 0, records: {}, sound: true };
  }
  function normalizeSave(raw) {
    const save = defaultSave();
    if (!raw || typeof raw !== 'object' || raw.version !== 1) return save;
    for (const key of ['cash', 'races', 'wins', 'stage']) {
      if (Number.isFinite(raw[key])) save[key] = Math.floor(clamp(raw[key], 0, key === 'stage' ? 6 : 99999999));
    }
    for (const upgrade of UPGRADES) {
      const value = raw.upgrades && raw.upgrades[upgrade.id];
      if (Number.isFinite(value)) save.upgrades[upgrade.id] = Math.floor(clamp(value, 0, 3));
    }
    if (raw.records && typeof raw.records === 'object') {
      for (const track of TRACKS) for (const difficulty of Object.keys(DIFFICULTIES)) {
        const key = track.id + ':' + difficulty;
        if (Number.isFinite(raw.records[key]) && raw.records[key] > 0) save.records[key] = raw.records[key];
        if (Number.isFinite(raw.records[key + ':3laps']) && raw.records[key + ':3laps'] > 0) save.records[key + ':3laps'] = raw.records[key + ':3laps'];
        if (Number.isFinite(raw.records[key + ':3laps:city256']) && raw.records[key + ':3laps:city256'] > 0) save.records[key + ':3laps:city256'] = raw.records[key + ':3laps:city256'];
      }
    }
    save.sound = raw.sound !== false;
    return save;
  }
  function upgradeCost(save, id) {
    const upgrade = UPGRADES.find(item => item.id === id);
    return upgrade ? upgrade.base * ((save.upgrades[id] || 0) + 1) : Infinity;
  }
  function buyUpgrade(save, id) {
    if (!UPGRADES.some(item => item.id === id) || save.upgrades[id] >= 3) return false;
    const cost = upgradeCost(save, id);
    if (save.cash < cost) return false;
    save.cash -= cost; save.upgrades[id]++;
    return true;
  }
  function makeTrack(theme = TRACKS[0], length = theme.length) {
    const layouts = {
      coast: [[0, 0], [0, -1000, 180], [550, -1000, 180], [550, -500, 180], [1100, -500, 180], [1100, -1800, 180], [1600, -1800, 180], [1600, 800, 180], [0, 800, 180]],
      desert: [[0, 0], [0, -1400, 190], [700, -1400, 190], [700, -850, 190], [1300, -850, 190], [1300, -2100, 190], [1850, -2100, 190], [1850, 800, 190], [1150, 800, 190], [1150, 250, 190], [550, 250, 190], [550, 800, 190], [0, 800, 190]],
      night: [[0, 0], [0, -1200, 190], [600, -1200, 190], [600, -650, 190], [1200, -650, 190], [1200, -1850, 190], [1750, -1850, 190], [1750, 300, 190], [1150, 300, 190], [1150, 950, 190], [550, 950, 190], [550, 500, 180], [0, 500, 190]]
    };
    const points = layouts[theme.id] || layouts.coast;
    const corners = points.map((point, index) => {
      const before = points[(index + points.length - 1) % points.length]; const after = points[(index + 1) % points.length];
      const incomingLength = Math.hypot(point[0] - before[0], point[1] - before[1]); const outgoingLength = Math.hypot(after[0] - point[0], after[1] - point[1]);
      const incoming = [(point[0] - before[0]) / incomingLength, (point[1] - before[1]) / incomingLength];
      const outgoing = [(after[0] - point[0]) / outgoingLength, (after[1] - point[1]) / outgoingLength];
      const angle = Math.acos(clamp(incoming[0] * outgoing[0] + incoming[1] * outgoing[1], -1, 1));
      const trim = angle < .001 ? 0 : Math.min(point[2] || 60, incomingLength * .4, outgoingLength * .4);
      const handle = angle < .001 ? 0 : 4 / 3 * trim * Math.tan(angle / 4) / Math.tan(angle / 2);
      const entry = point.slice(0, 2).map((value, axis) => value - incoming[axis] * trim);
      const exit = point.slice(0, 2).map((value, axis) => value + outgoing[axis] * trim);
      return { entry, exit, first: entry.map((value, axis) => value + incoming[axis] * handle), second: exit.map((value, axis) => value - outgoing[axis] * handle), trim };
    });
    const dense = []; let perimeter = 0; let heading = 0;
    const append = point => {
      if (dense.length) perimeter += Math.hypot(point[0] - dense[dense.length - 1].x, point[1] - dense[dense.length - 1].z);
      dense.push({ x: point[0], z: point[1], distance: perimeter });
    };
    append(corners[0].exit);
    for (let index = 1; index <= corners.length; index++) {
      const corner = corners[index % corners.length]; const previous = dense[dense.length - 1];
      const straightSteps = Math.max(1, Math.ceil(Math.hypot(corner.entry[0] - previous.x, corner.entry[1] - previous.z) / 2));
      for (let sample = 1; sample <= straightSteps; sample++) append([lerp(previous.x, corner.entry[0], sample / straightSteps), lerp(previous.z, corner.entry[1], sample / straightSteps)]);
      if (!corner.trim) continue;
      const turnSteps = Math.ceil(corner.trim * 2);
      for (let sample = 1; sample <= turnSteps; sample++) {
        const fraction = sample / turnSteps;
        append([0, 1].map(axis => (1 - fraction) ** 3 * corner.entry[axis] + 3 * (1 - fraction) ** 2 * fraction * corner.first[axis] + 3 * (1 - fraction) * fraction ** 2 * corner.second[axis] + fraction ** 3 * corner.exit[axis]));
      }
    }
    const originHeading = Math.atan2(dense[1].x - dense[dense.length - 2].x, -(dense[1].z - dense[dense.length - 2].z));
    const count = Math.ceil(length / 2); const scale = length / perimeter; let cursor = 0;
    const nodes = Array.from({ length: count + 1 }, (_, index) => {
      const distance = perimeter * index / count;
      while (cursor < dense.length - 2 && dense[cursor + 1].distance < distance) cursor++;
      const first = dense[cursor]; const second = dense[cursor + 1]; const fraction = (distance - first.distance) / (second.distance - first.distance);
      const horizontal = (lerp(first.x, second.x, fraction) - dense[0].x) * scale; const depth = (lerp(first.z, second.z, fraction) - dense[0].z) * scale;
      return { index, distance: length * index / count, x: horizontal * Math.cos(originHeading) + depth * Math.sin(originHeading), y: 0, z: -horizontal * Math.sin(originHeading) + depth * Math.cos(originHeading) };
    });
    for (let index = 0; index < count; index++) {
      const before = nodes[(index + count - 1) % count]; const after = nodes[(index + 1) % count];
      let angle = Math.atan2(after.x - before.x, -(after.z - before.z));
      if (index) { while (angle - heading > Math.PI) angle -= Math.PI * 2; while (angle - heading < -Math.PI) angle += Math.PI * 2; }
      heading = angle; nodes[index].heading = heading;
    }
    Object.assign(nodes[count], { x: nodes[0].x, z: nodes[0].z, heading: nodes[0].heading + Math.PI * 2 });
    for (let index = 0; index < count; index++) nodes[index].curve = (nodes[index + 1].heading - nodes[index].heading) / (length / count);
    nodes[count].curve = nodes[0].curve;
    return nodes;
  }
  function loopDelta(delta, length) {
    return ((delta + length / 2) % length + length) % length - length / 2;
  }
  function routePose(nodes, distance, lateral = 0) {
    const length = nodes[nodes.length - 1].distance; const lap = Math.floor(distance / length);
    const position = clamp((distance - lap * length) / length * (nodes.length - 1), 0, nodes.length - 1); const index = Math.min(nodes.length - 2, Math.floor(position));
    const fraction = position - index; const first = nodes[index]; const second = nodes[index + 1];
    const heading = lerp(first.heading, second.heading, fraction) + lap * Math.PI * 2;
    return { x: lerp(first.x, second.x, fraction) + Math.cos(heading) * lateral * AIRSPACE_HALF_WIDTH, y: 0, z: lerp(first.z, second.z, fraction) + Math.sin(heading) * lateral * AIRSPACE_HALF_WIDTH, heading, pitch: 0, forwardX: Math.sin(heading), forwardZ: -Math.cos(heading), curve: lerp(first.curve, second.curve, fraction) };
  }
  function makeCorners(nodes) {
    const turns = []; const step = nodes[nodes.length - 1].distance / (nodes.length - 1); let current = null;
    for (const node of nodes.slice(0, -1)) {
      if (Math.abs(node.curve) < .0025) { current = null; continue; }
      const side = Math.sign(node.curve);
      if (!current || current.side !== side) { current = { entry: node.distance, exit: node.distance, side, angle: 0, peak: 0, type: '急转弯' }; turns.push(current); }
      current.exit = node.distance + step; current.angle += Math.abs(node.curve) * step; current.peak = Math.max(current.peak, Math.abs(node.curve));
    }
    const corners = [];
    for (let index = 0; index < turns.length; index++) {
      const turn = turns[index]; const next = turns[index + 1];
      if (next && turn.side === next.side && next.entry - turn.exit < MAIN_HALF_WIDTH * 3 && turn.angle + next.angle > Math.PI * .8) {
        corners.push({ ...turn, exit: next.exit, angle: turn.angle + next.angle, peak: Math.max(turn.peak, next.peak), type: '发卡弯' }); index++;
      } else corners.push({ ...turn });
    }
    for (let index = 0; index < corners.length; index++) {
      const corner = corners[index]; const next = corners[index + 1];
      if (next && corner.type !== '发卡弯' && next.type !== '发卡弯' && corner.side !== next.side && next.entry - corner.exit < MAIN_HALF_WIDTH * 4) corner.type = next.type = '急S弯';
      corner.distance = (corner.entry + corner.exit) / 2; corner.number = index + 1; corner.speed = Math.round(Math.sqrt(10 / corner.peak) * 3.6 / 5) * 5;
    }
    return corners;
  }
  function aircraftPose(nodes, entity) {
    const pose = routePose(nodes, entity.distance, entity.x);
    if (Number.isFinite(entity.worldX) && entity.poseDistance === entity.distance && entity.poseX === entity.x) { pose.x = entity.worldX; pose.z = entity.worldZ; }
    if (Number.isFinite(entity.heading)) { pose.heading = entity.heading; pose.forwardX = Math.sin(entity.heading); pose.forwardZ = -Math.cos(entity.heading); }
    return pose;
  }
  function projectFlight(nodes, distance, horizontal, depth, travel) {
    const length = nodes[nodes.length - 1].distance; const spacing = length / (nodes.length - 1);
    let nearest = null;
    for (let offset = -45; offset <= 45; offset++) {
      const start = Math.floor(distance / spacing) * spacing + offset * spacing;
      const first = routePose(nodes, start); const second = routePose(nodes, start + spacing);
      const deltaX = second.x - first.x; const deltaZ = second.z - first.z;
      const fraction = clamp(((horizontal - first.x) * deltaX + (depth - first.z) * deltaZ) / (deltaX * deltaX + deltaZ * deltaZ), 0, 1);
      const separation = Math.hypot(horizontal - lerp(first.x, second.x, fraction), depth - lerp(first.z, second.z, fraction));
      if (!nearest || separation < nearest.separation) nearest = { distance: start + fraction * spacing, separation };
    }
    const progress = Math.max(0, distance + clamp(nearest.distance - distance, -travel * 2 - .1, travel * 2 + .1));
    const center = routePose(nodes, progress);
    return { distance: progress, x: ((horizontal - center.x) * Math.cos(center.heading) + (depth - center.z) * Math.sin(center.heading)) / AIRSPACE_HALF_WIDTH, separation: nearest.separation };
  }
  function segmentAt(segments, distance) {
    return segments[((Math.floor(distance / SEGMENT) % segments.length) + segments.length) % segments.length];
  }
  function heightAt() { return 0; }
  function makeCity(theme, length = theme.length, nodes = makeTrack(theme, length)) {
    const random = randomGenerator(theme.seed); const obstacles = [];
    const append = building => obstacles.push({ id: obstacles.length, type: 'building', bottom: 0, style: Math.floor(random() * 4), ...building, height: Math.max(building.height, MAX_ALTITUDE + 40 + building.height * .2) });
    const spacing = length / Math.ceil(length / 18);
    for (let distance = 0; distance < length - .01; distance += spacing) for (const side of [-1, 1]) {
      const lateral = side * (AIRSPACE_HALF_WIDTH + 12) / AIRSPACE_HALF_WIDTH;
      const previous = routePose(nodes, distance - spacing / 2, lateral); const next = routePose(nodes, distance + spacing / 2, lateral);
      append({ zone: 'boundary', side, x: lateral, distance, width: 24, depth: Math.hypot(next.x - previous.x, next.z - previous.z) + 10, height: 300 + random() * 70 });
    }
    let bay = 0;
    for (let distance = 380; distance < length - 200; distance += 135) {
      const side = bay % 2 ? -1 : 1;
      append({ zone: 'main', x: side * (26 + random() * 18) / AIRSPACE_HALF_WIDTH, distance: distance + random() * 12, width: 14 + random() * 10, depth: 22 + random() * 12, height: 82 + random() * 125 });
      for (const bank of [-1, 1]) append({ zone: 'outer', x: bank * (83 + random() * 18) / AIRSPACE_HALF_WIDTH, distance: distance + bank * 32, width: 18 + random() * 12, depth: 28 + random() * 14, height: 112 + random() * 110 });
      bay++;
    }
    for (let distance = 65; distance < length; distance += 100) for (const side of [-1, 1]) {
      const building = { zone: 'skyline', x: side * (230 + random() * 60) / AIRSPACE_HALF_WIDTH, distance, width: 38 + random() * 24, depth: 40 + random() * 20, height: 180 + random() * 220 };
      const pose = routePose(nodes, distance, building.x); const clearance = AIRSPACE_HALF_WIDTH + Math.hypot(building.width, building.depth) / 2 + 8;
      if (!nodes.some((node, index) => index % 8 === 0 && Math.hypot(node.x - pose.x, node.z - pose.z) < clearance)) append(building);
    }
    return obstacles.sort((first, second) => first.distance - second.distance);
  }
  function makeTraffic(theme, length = theme.length) {
    const random = randomGenerator(theme.seed + 413); const types = ['basketball', 'hoop', 'airliner', 'flyingCar', 'ufo', 'bird', 'rocket'];
    const shapes = {
      basketball: { width: 7, depth: 7, height: 7, speed: 19, radius: 3.5, name: '飞行篮球' },
      hoop: { width: 14, depth: 18, height: 24, speed: 14, radius: 16, name: '飞行篮筐' },
      airliner: { width: 35, depth: 40, height: 16, speed: 88, radius: 28, name: '逆向客机' },
      flyingCar: { width: 8, depth: 13, height: 8, speed: 42, radius: 9, name: '飞行汽车' },
      ufo: { width: 18, depth: 18, height: 8, speed: 36, radius: 14, name: 'UFO' },
      bird: { width: 10, depth: 6, height: 5, speed: 28, radius: 7, name: '飞鸟' },
      rocket: { width: 7, depth: 26, height: 7, speed: 130, radius: 15, name: '逆向火箭' }
    };
    const count = Math.ceil(length / 540) * 3;
    return Array.from({ length: count }, (_, index) => {
      const type = types[index % types.length]; const shape = shapes[type]; const lane = index % 3 === 0 ? (index % 2 ? -30 : 30) : index % 3 === 1 ? -92 : 92;
      const phase = random() * Math.PI * 2; const baseAltitude = 55 + index % 4 * 39;
      const vehicle = { id: index, type, zone: index % 3 === 0 ? 'main' : 'outer', ...shape, distance: 520 + index * length / count, baseX: lane / AIRSPACE_HALF_WIDTH, baseAltitude, phase, speed: shape.speed * (.9 + random() * .2), cooldown: 0 };
      const motion = trafficMotion(vehicle, 0);
      return { ...vehicle, x: motion.x, altitude: motion.altitude };
    });
  }
  function trafficSway(type) { return type === 'airliner' || type === 'rocket' ? 1.8 : type === 'hoop' ? 5 : 8; }
  function trafficMotion(vehicle, time) {
    const phase = vehicle.phase || 0;
    if (vehicle.type === 'basketball') {
      const age = time * (1 + Math.sin(phase * 1.9) * .15);
      const twist = phase * 1.73 + (vehicle.id || 0) * .61;
      const sideways = .78 * Math.sin(age * .28 + phase) + .22 * Math.sin(age * .79 + twist);
      const vertical = .78 * Math.sin(age * .25 + twist) + .22 * Math.sin(age * .67 + phase);
      const margin = vehicle.radius + 5;
      return {
        x: sideways * (AIRSPACE_HALF_WIDTH - vehicle.radius - 8) / AIRSPACE_HALF_WIDTH,
        altitude: (MIN_ALTITUDE + MAX_ALTITUDE) / 2 + vertical * ((MAX_ALTITUDE - MIN_ALTITUDE) / 2 - margin),
        along: 18 * Math.sin(age * .55 + twist)
      };
    }
    return { x: vehicle.baseX + Math.sin(time * .55 + phase) * trafficSway(vehicle.type) / AIRSPACE_HALF_WIDTH, altitude: vehicle.baseAltitude + Math.sin(time * .8 + phase) * 3, along: 0 };
  }
  function makeClouds(theme, length = theme.length) {
    const random = randomGenerator(theme.seed + 817);
    return Array.from({ length: Math.ceil(length / 420) }, (_, index) => ({ id: index, distance: 280 + index * 420, x: [-28, 34, 0, 82, -82][index % 5] / AIRSPACE_HALF_WIDTH, altitude: [60, 138, 190, 95][index % 4], width: 34 + random() * 12, height: 17 + random() * 8, depth: 45 + random() * 14, phase: random() * Math.PI * 2 }));
  }
  function cloudCover(nodes, clouds, entity) {
    const pose = aircraftPose(nodes, entity); let density = 0;
    for (const cloud of clouds) {
      const center = routePose(nodes, cloud.distance, cloud.x); const horizontal = pose.x - center.x; const depth = pose.z - center.z;
      const across = horizontal * Math.cos(center.heading) + depth * Math.sin(center.heading); const along = horizontal * center.forwardX + depth * center.forwardZ;
      const separation = Math.hypot(across / cloud.width, (entity.altitude - cloud.altitude) / cloud.height, along / cloud.depth);
      density = Math.max(density, clamp((1 - separation) * 2, 0, 1));
    }
    return density;
  }
  function pickupPosition(random, minimum, maximum) {
    return { distance: lerp(minimum, maximum, random()), x: (random() * 2 - 1) * (AIRSPACE_HALF_WIDTH - PICKUP_RADIUS - AIRCRAFT_RADIUS) / AIRSPACE_HALF_WIDTH, altitude: lerp(MIN_ALTITUDE + PICKUP_RADIUS, MAX_ALTITUDE - PICKUP_RADIUS, random()) };
  }
  function makePickups(theme, length = theme.length, random = randomGenerator(theme.seed + 379)) {
    return Array.from({ length: PICKUP_COUNT }, (_, index) => ({ id: index, type: index % 2 ? 'health' : 'nitro', ...pickupPosition(random, index * length / PICKUP_COUNT, (index + 1) * length / PICKUP_COUNT), radius: 3.5, cooldown: 0 }));
  }
  function pickupContact(nodes, pickup, previous, current) {
    const start = aircraftPose(nodes, previous); const end = aircraftPose(nodes, current); const center = routePose(nodes, pickup.distance, pickup.x);
    const delta = [end.x - start.x, current.altitude - previous.altitude, end.z - start.z]; const origin = [start.x - center.x, previous.altitude - pickup.altitude, start.z - center.z];
    const radius = (pickup.collectRadius || PICKUP_RADIUS) + AIRCRAFT_RADIUS;
    const separation = origin.reduce((sum, value) => sum + value * value, 0) - radius * radius;
    if (separation <= 0) return 0;
    const movement = delta.reduce((sum, value) => sum + value * value, 0);
    const approach = origin.reduce((sum, value, axis) => sum + value * delta[axis], 0);
    const discriminant = approach * approach - movement * separation;
    if (movement === 0 || discriminant < 0) return null;
    const fraction = (-approach - Math.sqrt(discriminant)) / movement;
    return fraction >= 0 && fraction <= 1 ? fraction : null;
  }
  function pickupHit(nodes, pickup, previous, current) {
    return pickupContact(nodes, pickup, previous, current) !== null;
  }
  function movingHit(nodes, vehicle, previous, current, beforeVehicle = vehicle, afterVehicle = vehicle) {
    const first = aircraftPose(nodes, previous); const last = aircraftPose(nodes, current);
    const start = routePose(nodes, beforeVehicle.distance, beforeVehicle.x); const end = routePose(nodes, afterVehicle.distance, afterVehicle.x);
    const relativeStart = [first.x - start.x, previous.altitude - beforeVehicle.altitude, first.z - start.z];
    const relativeEnd = [last.x - end.x, current.altitude - afterVehicle.altitude, last.z - end.z];
    const sphere = (center, radius) => {
      const origin = relativeStart.map((value, axis) => value - center[axis]); const delta = relativeEnd.map((value, axis) => value - relativeStart[axis]);
      const denominator = delta.reduce((sum, value) => sum + value * value, 0);
      const fraction = denominator ? clamp(-origin.reduce((sum, value, axis) => sum + value * delta[axis], 0) / denominator, 0, 1) : 0;
      return Math.hypot(...origin.map((value, axis) => value + delta[axis] * fraction)) < radius + AIRCRAFT_RADIUS;
    };
    if (!sphere([0, 0, 0], Math.hypot(vehicle.width / 2, vehicle.depth / 2, vehicle.height / 2) + 3)) return false;
    const local = value => ({ x: (value[0] * Math.cos(end.heading) + value[2] * Math.sin(end.heading)) / AIRSPACE_HALF_WIDTH, altitude: value[1], distance: value[0] * end.forwardX + value[2] * end.forwardZ });
    const box = (width, depth, height, lift = 0, along = 0, across = 0) => obstacleHit({ x: across / AIRSPACE_HALF_WIDTH, distance: along, width, depth, bottom: lift - height / 2, height: lift + height / 2 }, local(relativeStart), local(relativeEnd)) !== null;
    if (vehicle.type === 'basketball') return sphere([0, 0, 0], 3.5);
    if (vehicle.type === 'hoop') {
      for (let index = 0; index < 16; index++) {
        const angle = index / 16 * Math.PI * 2; const horizontal = Math.cos(angle) * 4; const along = -5 + Math.sin(angle) * 4;
        if (sphere([Math.cos(end.heading) * horizontal + end.forwardX * along, 0, Math.sin(end.heading) * horizontal + end.forwardZ * along], .4)) return true;
      }
      return box(14, 1, 10, 5) || box(6, 6, 5, -3, -5);
    }
    const parts = vehicle.type === 'airliner' ? [[5, 38, 6, 0], [35, 12, 1.4, -1], [15, 5, 1.3, 3, 12], [1.3, 7, 8, 4, 13], [3.4, 6, 3.4, -3, -1, -8], [3.4, 6, 3.4, -3, -1, 8]] : vehicle.type === 'ufo' ? [[18, 18, 4, 0], [8, 8, 5, 2.5]] : vehicle.type === 'bird' ? [[10, 6, 5, 0]] : vehicle.type === 'rocket' ? [[4, 20, 4, -0], [7, 6, 7, 0, 4]] : [[8, 13, 6, 1]];
    return parts.some(part => box(...part));
  }
  function predictedAxis(origin, velocity, destination, limit, acceleration, response, seconds) {
    const target = clamp((destination - origin) * response, -limit, limit); const ramp = Math.abs(target - velocity) / acceleration;
    const elapsed = Math.min(seconds, ramp); const movement = velocity * elapsed + Math.sign(target - velocity) * acceleration * elapsed * elapsed / 2 + target * Math.max(0, seconds - ramp);
    return origin + (destination >= origin ? Math.min(destination - origin, movement) : Math.max(destination - origin, movement));
  }
  function obstacleHit(obstacle, previous, current, radius = AIRCRAFT_RADIUS, nodes = null, frame = null, previousPose = null, currentPose = null) {
    if (Math.max(previous.altitude, current.altitude) <= obstacle.bottom - radius || Math.min(previous.altitude, current.altitude) >= obstacle.height + radius) return null;
    const centers = [obstacle.x * AIRSPACE_HALF_WIDTH, (obstacle.bottom + obstacle.height) / 2, obstacle.distance];
    const extents = [obstacle.width / 2 + radius, (obstacle.height - obstacle.bottom) / 2 + radius, obstacle.depth / 2 + radius];
    let start = [previous.x * AIRSPACE_HALF_WIDTH, previous.altitude, previous.distance];
    let end = [current.x * AIRSPACE_HALF_WIDTH, current.altitude, current.distance];
    if (nodes) {
      const center = frame || routePose(nodes, obstacle.distance, obstacle.x);
      const project = (entity, pose) => {
        pose = pose || aircraftPose(nodes, entity); const horizontal = pose.x - center.x; const depth = pose.z - center.z;
        return [centers[0] - horizontal * center.forwardZ + depth * center.forwardX, entity.altitude, centers[2] + horizontal * center.forwardX + depth * center.forwardZ];
      };
      start = project(previous, previousPose); end = project(current, currentPose);
    }
    let enter = 0;
    let exit = 1;
    for (let axis = 0; axis < 3; axis++) {
      const minimum = centers[axis] - extents[axis];
      const maximum = centers[axis] + extents[axis];
      const direction = end[axis] - start[axis];
      if (Math.abs(direction) < 1e-9) {
        if (start[axis] <= minimum || start[axis] >= maximum) return null;
      } else {
        const first = (minimum - start[axis]) / direction;
        const second = (maximum - start[axis]) / direction;
        enter = Math.max(enter, Math.min(first, second));
        exit = Math.min(exit, Math.max(first, second));
        if (enter >= exit) return null;
      }
    }
    return exit <= 1e-8 ? null : enter;
  }
  function buildingImpactDamage(speed, maximum = 65) {
    return Math.round(IMPACT_DAMAGE + (MAX_HEALTH - IMPACT_DAMAGE) * clamp((Math.abs(speed) - IMPACT_SPEED) / Math.max(1, maximum - IMPACT_SPEED), 0, 1) + 1e-9);
  }
  class Race {
    constructor(options = {}) {
      this.theme = TRACKS.find(track => track.id === options.track) || TRACKS[0];
      this.difficulty = DIFFICULTIES[options.difficulty] ? options.difficulty : 'normal';
      this.rules = DIFFICULTIES[this.difficulty];
      this.upgrades = normalizeSave({ ...defaultSave(), upgrades: options.upgrades }).upgrades;
      this.stage = options.stage || 0; this.career = !!options.career;
      this.length = this.theme.length * (this.career ? 1 + this.stage * .055 : 1);
      this.laps = RACE_LAPS; this.raceDistance = this.length * this.laps;
      this.segments = makeTrack(this.theme, this.length); this.corners = makeCorners(this.segments); this.buildings = makeCity(this.theme, this.length, this.segments); this.buildingFrames = new WeakMap();
      this.random = randomGenerator(options.seed === undefined ? Date.now() : options.seed);
      this.pickupRandom = randomGenerator((options.seed === undefined ? Date.now() : options.seed) ^ this.theme.seed ^ 0x5041434b);
      this.state = 'countdown'; this.countdown = 3;
      this.time = 0; this.totalTime = 0; this.distance = 0; this.speed = 0;
      this.x = 0; this.altitude = 58; this.verticalSpeed = 0; this.lateralSpeed = 0; this.lean = 0; this.pitch = 0;
      this.heading = 0; this.yawSpeed = 0; this.respawnTimer = 0; this.respawnGeneration = 0;
      this.maxHealth = MAX_HEALTH; this.health = this.maxHealth;
      this.maxNitro = 100 + this.upgrades.nitro * 25; this.nitro = 0;
      this.maxSpeed = 65 * (1 + this.upgrades.engine * .06); this.boosting = false; this.boostExhausted = false;
      this.cooldown = 0; this.attackAnimation = 0; this.attackSide = 0; this.attackStartedAt = -1; this.attackHitPending = false;
      this.crashTimer = 0; this.invulnerable = 0; this.arrest = 0;
      this.knockouts = 0; this.hits = 0; this.crashes = 0; this.position = 8;
      this.events = []; this.result = null;
      this.wrongWayTime = 0; this.aircraftContacts = new Map();
      this.knockbackX = 0; this.knockbackZ = 0;
      const names = ['VIPER', 'RAVEN', 'BLAZE', 'GHOST', 'DIESEL', 'NOVA', 'REAPER'];
      const colors = ['#fd715f', '#b8a0ff', '#ffc94f', '#8dd9dc', '#60ce97', '#ea7cae', '#eee4cf'];
      this.riders = names.map((name, index) => ({ id: index, name, color: colors[index], x: (index % 3 - 1) * 18 / AIRSPACE_HALF_WIDTH, altitude: 58 + index % 3 * 4, distance: 22 + index * 27, speed: 0, targetSpeed: (55 + this.random() * 8) * this.rules.speed * (1 + this.stage * .012), health: MAX_HEALTH, maxHealth: MAX_HEALTH, nitro: 0, maxNitro: 100, down: 0, invulnerable: 0, cooldown: 2 + this.random() * 3, attack: 0, attackStartedAt: -1, attackHitPending: false, side: 0, finished: false }));
      this.police = { id: 99, name: 'SKY POLICE', color: '#e5edf6', x: -.65, altitude: 58, distance: -350, speed: 0, health: MAX_HEALTH, down: 0, invulnerable: 0, cooldown: 3, attack: 0, attackStartedAt: -1, attackHitPending: false, side: 0, police: true };
      this.traffic = makeTraffic(this.theme, this.length);
      this.clouds = makeClouds(this.theme, this.length); this.cloudCover = 0;
      this.pickups = makePickups(this.theme, this.length, this.pickupRandom);
      for (const pickup of this.pickups) if (!this.pickupPositionFree(pickup)) {
        if (!this.relocatePickup(pickup, pickup.id * this.length / PICKUP_COUNT, (pickup.id + 1) * this.length / PICKUP_COUNT)) throw new Error('找不到安全的道具生成位置');
      }
    }
    emit(type, text, extra = {}) { this.events.push({ type, text, ...extra }); }
    drainEvents() { const events = this.events; this.events = []; return events; }
    pause() { if (this.state === 'running' || this.state === 'countdown') { this.previousState = this.state; this.state = 'paused'; } }
    resume() { if (this.state === 'paused') this.state = this.previousState || 'running'; }
    navigation() {
      const pose = aircraftPose(this.segments, this); const target = routePose(this.segments, this.distance + clamp(this.speed * .65 + 22, 25, 55));
      const bearing = Math.atan2(target.x - pose.x, -(target.z - pose.z));
      const error = loopDelta(bearing - this.heading, Math.PI * 2);
      const local = ((this.distance % this.length) + this.length) % this.length;
      const corner = this.corners.find(turn => turn.exit >= local) || this.corners[0];
      return { error, corner, remaining: corner.entry >= local || corner.exit >= local ? Math.max(0, corner.entry - local) : corner.entry + this.length - local };
    }
    wreck(reason) {
      if (this.respawnTimer > 0) return;
      const previousHealth = this.health;
      this.health = 0; this.recordDamage(this, previousHealth); this.speed = 0; this.yawSpeed = 0; this.lateralSpeed = 0; this.verticalSpeed = 0; this.boosting = false;
      this.knockbackX = 0; this.knockbackZ = 0; if (this.wallContacts) this.wallContacts.clear();
      this.respawnTimer = RESPAWN_SECONDS; this.attackAnimation = 0; this.attackHitPending = false; this.arrest = 0; this.wrongWayTime = 0; this.crashes++;
      this.emit('crash', reason + ' · 3 秒后自动复活');
    }
    respawn() {
      this.safeSpawn(this);
      this.worldX = undefined; this.worldZ = undefined; this.heading = routePose(this.segments, this.distance).heading;
      this.health = this.maxHealth; this.nitro = this.maxNitro; this.invulnerable = 3 + this.upgrades.armor * .35; this.crashTimer = 0; this.respawnTimer = 0; this.respawnGeneration++;
      this.emit('go', '已复活 · 攻击保护生效 · Shift 加速');
    }
    safeSpawn(entity) {
      entity.knockbackX = 0; entity.knockbackZ = 0; if (entity.wallContacts) entity.wallContacts.clear();
      const distance = Math.max(0, entity.distance - 12); const altitude = clamp(Math.max(135, entity.altitude), 135, 195);
      const overhead = this.nearbyBuildings({ distance, x: 0, altitude }).map(building => building.height + AIRCRAFT_RADIUS + 5).filter(height => height <= MAX_ALTITUDE - 15);
      const heights = [...new Set([altitude, ...overhead, 135, 180])];
      for (const offset of [0, -25, -60, -120, -240, -400]) for (const lateral of [0, -20, 20, -44, 44, -70, 70, -100, 100]) for (const height of heights) {
        const candidate = { distance: Math.max(0, distance + offset), x: lateral / AIRSPACE_HALF_WIDTH, altitude: height };
        const clear = [0, 16, 32].every(ahead => {
          const probe = { ...candidate, distance: candidate.distance + ahead };
          return !this.nearbyBuildings(probe).some(building => this.buildingHit(building, probe, probe, AIRCRAFT_RADIUS + 2) !== null);
        });
        if (clear) { Object.assign(entity, candidate); entity.worldX = undefined; entity.worldZ = undefined; return; }
      }
      entity.distance = 0; entity.x = 0; entity.altitude = 135; entity.worldX = undefined; entity.worldZ = undefined;
    }
    recordDamage(entity, previousHealth) {
      if (entity.health >= previousHealth) return;
      const feedback = healthFeedback({ ...entity, health: previousHealth }, this.totalTime);
      entity.damageTrailHealth = Math.max(previousHealth, feedback.trailHealth);
      entity.damageAt = this.totalTime; entity.damageHealth = entity.health; entity.damageGeneration = entity.respawnGeneration || 0;
    }
    collisionDamage(entity, amount, reason, credited = false) {
      if (entity === this) {
        if (this.respawnTimer > 0) return;
        const previousHealth = this.health; this.health = Math.max(0, this.health - amount); this.recordDamage(this, previousHealth);
        if (this.health === 0) this.wreck(reason); else this.emit('hurt', reason + ' -' + amount + ' 生命');
      } else {
        if (entity.down > 0) return;
        const previousHealth = entity.health; entity.health = Math.max(0, entity.health - amount); this.recordDamage(entity, previousHealth);
        if (entity.health === 0) {
          entity.down = RESPAWN_SECONDS; entity.speed = 0; entity.plan = null; entity.attackHitPending = false; entity.knockbackX = 0; entity.knockbackZ = 0;
          if (credited) { this.knockouts++; this.emit('knockout', '击落 ' + entity.name + '  +$100'); }
        }
      }
    }
    trafficCollision(entity, vehicle) {
      if ((entity === this ? this.respawnTimer : entity.down) > 0) return false;
      if (!vehicle.contacts) vehicle.contacts = new Map();
      const key = entity === this ? 'player' : entity.id;
      if ((vehicle.contacts.get(key) || 0) > this.time) return false;
      vehicle.contacts.set(key, this.time + 1);
      if (vehicle.type === 'basketball') {
        this.collisionDamage(entity, IMPACT_DAMAGE, '撞上篮球'); entity.speed *= .6;
      } else if (entity === this) this.wreck('撞上' + vehicle.name);
      else { const previousHealth = entity.health; entity.down = RESPAWN_SECONDS; entity.health = 0; this.recordDamage(entity, previousHealth); entity.speed = 0; entity.plan = null; entity.knockbackX = 0; entity.knockbackZ = 0; }
      if (entity !== this) entity.trafficContacts = (entity.trafficContacts || 0) + 1;
      return true;
    }
    updateWallContacts(entity) {
      if (!entity.wallContacts) return;
      for (const building of entity.wallContacts) if (this.buildingHit(building, entity, entity, AIRCRAFT_RADIUS + .8) === null) entity.wallContacts.delete(building);
    }
    buildingCollision(entity, building, speed) {
      if ((entity === this ? this.respawnTimer : entity.down) > 0) return;
      if (!entity.wallContacts) entity.wallContacts = new Set();
      const fresh = !entity.wallContacts.has(building); entity.wallContacts.add(building);
      entity.speed = 0; entity.lateralSpeed = 0; entity.verticalSpeed = 0; entity.knockbackX = 0; entity.knockbackZ = 0;
      if (entity !== this) { entity.plan = null; entity.nextPlan = 0; }
      if (fresh) this.collisionDamage(entity, buildingImpactDamage(speed, entity === this ? this.maxSpeed : entity.targetSpeed || this.maxSpeed), '撞上大楼');
    }
    applyKnockback(source, target, side) {
      if (target.health <= 0 || (target === this ? this.respawnTimer : target.down) > 0) { target.knockbackX = 0; target.knockbackZ = 0; return; }
      const pose = aircraftPose(this.segments, source);
      let horizontal = (target.knockbackX || 0) + Math.cos(pose.heading) * side * KNOCKBACK_SPEED;
      let depth = (target.knockbackZ || 0) + Math.sin(pose.heading) * side * KNOCKBACK_SPEED;
      const factor = Math.min(1, 32 / Math.hypot(horizontal, depth)); horizontal *= factor; depth *= factor;
      target.knockbackX = horizontal; target.knockbackZ = depth;
      if (target !== this) { target.nextPlan = 0; target.plan = null; }
    }
    advanceKnockback(entity, dt) {
      const decay = Math.exp(-KNOCKBACK_DRAG * dt); const integral = (1 - decay) / KNOCKBACK_DRAG;
      const horizontal = entity.knockbackX || 0; const depth = entity.knockbackZ || 0;
      entity.knockbackX = Math.abs(horizontal * decay) < .01 ? 0 : horizontal * decay;
      entity.knockbackZ = Math.abs(depth * decay) < .01 ? 0 : depth * decay;
      return { x: horizontal * integral, z: depth * integral };
    }
    setContactPosition(entity, horizontal, altitude, depth) {
      const pose = aircraftPose(this.segments, entity); const movement = Math.hypot(horizontal - pose.x, depth - pose.z);
      const projected = projectFlight(this.segments, entity.distance, horizontal, depth, movement + 1);
      const candidate = { distance: projected.distance, x: projected.x, altitude: clamp(altitude, MIN_ALTITUDE, MAX_ALTITUDE), worldX: horizontal, worldZ: depth, poseDistance: projected.distance, poseX: projected.x };
      if (this.nearbyBuildings(candidate).some(building => this.buildingHit(building, entity, candidate) !== null)) return false;
      Object.assign(entity, candidate); return true;
    }
    resolveAircraftContacts(starts, dt) {
      if (dt <= 0) return;
      const actors = [this, ...this.riders, this.police].filter(actor => {
        const before = starts.get(actor);
        return before && !actor.finished && !(actor === this ? actor.respawnTimer > 0 || before.respawnTimer > 0 : actor.down > 0 || before.down > 0);
      });
      const motions = new Map(actors.map(actor => {
        const before = starts.get(actor); const first = aircraftPose(this.segments, before); const last = aircraftPose(this.segments, actor);
        const start = [first.x, before.altitude, first.z]; const end = [last.x, actor.altitude, last.z];
        return [actor, { start, end, velocity: end.map((value, axis) => (value - start[axis]) / dt) }];
      }));
      for (let firstIndex = 0; firstIndex < actors.length; firstIndex++) for (let secondIndex = firstIndex + 1; secondIndex < actors.length; secondIndex++) {
        const first = actors[firstIndex]; const second = actors[secondIndex]; const firstMotion = motions.get(first); const secondMotion = motions.get(second);
        if ((first === this ? this.respawnTimer : first.down) > 0 || (second === this ? this.respawnTimer : second.down) > 0) continue;
        if ([0, 1, 2].some(axis => Math.min(firstMotion.start[axis], firstMotion.end[axis]) > Math.max(secondMotion.start[axis], secondMotion.end[axis]) + 2.7 || Math.min(secondMotion.start[axis], secondMotion.end[axis]) > Math.max(firstMotion.start[axis], firstMotion.end[axis]) + 2.7)) continue;
        const heading = routePose(this.segments, first.distance).heading; const cosine = Math.cos(heading); const sine = Math.sin(heading);
        const local = vector => [vector[0] * cosine + vector[2] * sine, vector[1], vector[0] * sine - vector[2] * cosine];
        const axes = [1.6, 1.8, 2.7]; const origin = local(firstMotion.start.map((value, axis) => value - secondMotion.start[axis])).map((value, axis) => value / axes[axis]);
        const relative = firstMotion.velocity.map((value, axis) => value - secondMotion.velocity[axis]);
        const delta = local(relative.map(value => value * dt)).map((value, axis) => value / axes[axis]);
        const squared = origin.reduce((sum, value) => sum + value * value, 0); const travel = delta.reduce((sum, value) => sum + value * value, 0); const approach = origin.reduce((sum, value, axis) => sum + value * delta[axis], 0);
        let fraction = 0;
        if (squared > 1) {
          const discriminant = approach * approach - travel * (squared - 1);
          if (travel < 1e-12 || discriminant < 0) continue;
          fraction = (-approach - Math.sqrt(discriminant)) / travel; if (fraction < 0 || fraction > 1) continue;
        }
        const contact = origin.map((value, axis) => value + delta[axis] * fraction);
        let normal = contact.map((value, axis) => value / axes[axis]); let magnitude = Math.hypot(...normal);
        if (magnitude < 1e-8) { normal = [1, 0, 0]; magnitude = 1; }
        normal = normal.map(value => value / magnitude);
        const worldNormal = [normal[0] * cosine + normal[2] * sine, normal[1], normal[0] * sine - normal[2] * cosine];
        const radius = 1 / Math.hypot(...normal.map((value, axis) => value / axes[axis]));
        const separation = Math.max(.005, (1 - Math.sqrt(squared)) * radius * .5 + .005);
        const safe = Math.max(0, fraction - .001);
        for (const [actor, motion, direction] of [[first, firstMotion, 1], [second, secondMotion, -1]]) {
          const point = motion.start.map((value, axis) => lerp(value, motion.end[axis], safe) + worldNormal[axis] * separation * direction);
          if (!this.setContactPosition(actor, ...point)) this.setContactPosition(actor, ...motion.start);
          actor.speed *= .35; actor.lateralSpeed = (actor.lateralSpeed || 0) * .35; actor.verticalSpeed = (actor.verticalSpeed || 0) * .35;
          actor.knockbackX = (actor.knockbackX || 0) * .35; actor.knockbackZ = (actor.knockbackZ || 0) * .35;
          if (actor !== this) { actor.nextPlan = 0; actor.plan = null; }
        }
        const key = (first === this ? 'player' : first.id) + ':' + (second === this ? 'player' : second.id); const previous = this.aircraftContacts.get(key);
        const fresh = previous === undefined || this.time - previous > .15; this.aircraftContacts.set(key, this.time);
        if (fresh && Math.hypot(...relative) > IMPACT_SPEED + 1e-8) {
          this.collisionDamage(first, IMPACT_DAMAGE, '空中高速碰撞', second === this);
          this.collisionDamage(second, IMPACT_DAMAGE, '空中高速碰撞', first === this);
        }
      }
      for (const [key, lastContact] of this.aircraftContacts) if (this.time - lastContact > .15) this.aircraftContacts.delete(key);
    }
    buildingFrame(building) {
      if (!this.buildingFrames.has(building)) this.buildingFrames.set(building, { ...routePose(this.segments, building.distance, building.x), radius: Math.hypot(building.width / 2, building.depth / 2) + AIRCRAFT_RADIUS });
      return this.buildingFrames.get(building);
    }
    nearbyBuildings(entity, reach = 0) {
      const pose = aircraftPose(this.segments, entity);
      if (this.indexedBuildings !== this.buildings || this.indexedCount !== this.buildings.length) {
        this.buildingIndex = new Map(); this.indexedBuildings = this.buildings; this.indexedCount = this.buildings.length;
        for (const building of this.buildings) {
          const frame = this.buildingFrame(building);
          for (let horizontal = Math.floor((frame.x - frame.radius) / 128); horizontal <= Math.floor((frame.x + frame.radius) / 128); horizontal++) for (let depth = Math.floor((frame.z - frame.radius) / 128); depth <= Math.floor((frame.z + frame.radius) / 128); depth++) {
            const key = horizontal + ':' + depth; if (!this.buildingIndex.has(key)) this.buildingIndex.set(key, []); this.buildingIndex.get(key).push(building);
          }
        }
      }
      const candidates = new Set();
      for (let horizontal = Math.floor((pose.x - reach) / 128); horizontal <= Math.floor((pose.x + reach) / 128); horizontal++) for (let depth = Math.floor((pose.z - reach) / 128); depth <= Math.floor((pose.z + reach) / 128); depth++) for (const building of this.buildingIndex.get(horizontal + ':' + depth) || []) candidates.add(building);
      return [...candidates].filter(building => {
        const center = this.buildingFrame(building); const horizontal = pose.x - center.x; const depth = pose.z - center.z;
        const radius = center.radius + reach;
        return Math.abs(horizontal) < radius && Math.abs(depth) < radius && horizontal * horizontal + depth * depth < radius * radius;
      });
    }
    updateTraffic(dt) {
      for (const vehicle of this.traffic) {
        vehicle.previous = { distance: vehicle.distance, x: vehicle.x, altitude: vehicle.altitude };
        const beforeAlong = vehicle.type === 'basketball' ? trafficMotion(vehicle, this.time - dt).along : 0; const after = trafficMotion(vehicle, this.time);
        vehicle.distance += -vehicle.speed * dt + after.along - beforeAlong;
        vehicle.x = after.x; vehicle.altitude = after.altitude;
        vehicle.cooldown = Math.max(0, vehicle.cooldown - dt);
      }
    }
    predictTraffic(vehicle, seconds) {
      const beforeAlong = vehicle.type === 'basketball' ? trafficMotion(vehicle, this.time).along : 0; const after = trafficMotion(vehicle, this.time + seconds);
      return { ...vehicle, distance: vehicle.distance - vehicle.speed * seconds + after.along - beforeAlong, x: after.x, altitude: after.altitude };
    }
    nearbyTraffic(entity, dt = 0) { return this.traffic.filter(vehicle => Math.abs(loopDelta(vehicle.distance - entity.distance, this.length)) < 180 + (vehicle.speed + entity.speed) * dt); }
    pickupPositionFree(pickup) {
      return !this.nearbyBuildings(pickup).some(building => this.buildingHit(building, pickup, pickup, pickup.radius + AIRCRAFT_RADIUS) !== null);
    }
    relocatePickup(pickup, minimum, maximum) {
      for (let attempt = 0; attempt < 96; attempt++) {
        const candidate = { ...pickup, ...pickupPosition(this.pickupRandom, minimum, maximum) };
        if (this.pickupPositionFree(candidate)) { Object.assign(pickup, candidate); return true; }
      }
      for (const fraction of [.5, .25, .75]) for (const lateral of [0, -32, 32, -64, 64, -96, 96]) for (const altitude of [58, 135, 185]) {
        const candidate = { ...pickup, distance: lerp(minimum, maximum, fraction), x: lateral / AIRSPACE_HALF_WIDTH, altitude };
        if (this.pickupPositionFree(candidate)) { Object.assign(pickup, candidate); return true; }
      }
      return false;
    }
    pickupStandings() {
      return [this, ...this.riders].sort((first, second) => Number(!!second.finished) - Number(!!first.finished) || (first.finished && second.finished ? first.finishTime - second.finishTime : second.distance - first.distance));
    }
    pickupSpawnWindow() {
      const standings = this.pickupStandings(); const leaderDistance = Math.min(standings[0].distance, this.raceDistance);
      const groups = [{ weight: .3, racers: standings.slice(1, 4) }, { weight: .5, racers: standings.slice(-4) }, { weight: .2, racers: standings.slice(-2) }].map(group => ({ ...group, racers: group.racers.filter(racer => racer !== standings[0] && !racer.finished && racer.distance < leaderDistance - .01) })).filter(group => group.racers.length);
      if (!groups.length) return null;
      let choice = this.pickupRandom() * groups.reduce((sum, group) => sum + group.weight, 0);
      const group = groups.find(group => { choice -= group.weight; return choice < 0; }) || groups[groups.length - 1];
      const target = group.racers[Math.floor(this.pickupRandom() * group.racers.length)];
      const room = leaderDistance - target.distance;
      return { minimum: target.distance + Math.min(40, room * .25), maximum: Math.min(target.distance + 180, leaderDistance - Math.min(5, room * .1)), target, rank: standings.indexOf(target) + 1 };
    }
    updatePickups() {
      for (const pickup of this.pickups) {
        if (!Number.isFinite(pickup.respawnAt)) continue;
        pickup.cooldown = Math.max(0, pickup.respawnAt - this.time);
        if (pickup.cooldown > 1e-8) continue;
        const window = this.pickupSpawnWindow();
        if (window && this.relocatePickup(pickup, window.minimum, window.maximum)) { pickup.cooldown = 0; delete pickup.respawnAt; }
        else pickup.cooldown = Number.EPSILON;
      }
    }
    pickupEligible(entity, pickup) {
      if (entity.police === true || entity.health <= 0 || entity.finished || entity.respawnTimer > 0 || entity.down > 0) return false;
      const field = pickup.type === 'health' ? 'health' : 'nitro';
      const maximum = pickup.type === 'health' ? entity.maxHealth || MAX_HEALTH : entity.maxNitro || 100;
      return (entity[field] || 0) < maximum;
    }
    grantPickup(entity, pickup) {
      const field = pickup.type === 'health' ? 'health' : 'nitro'; const maximum = pickup.type === 'health' ? entity.maxHealth || MAX_HEALTH : entity.maxNitro || 100;
      const gained = Math.min(pickup.type === 'health' ? 25 : 35, maximum - (entity[field] || 0));
      entity[field] = (entity[field] || 0) + gained; pickup.cooldown = PICKUP_RESPAWN_SECONDS; pickup.respawnAt = this.time + PICKUP_RESPAWN_SECONDS;
      if (entity === this) this.emit('pickup', pickup.type === 'health' ? '医疗补给 +' + gained + ' 生命' : '冲刺补给 +' + Math.round(gained) + ' 冲刺值');
    }
    collectPickups(previous, entity = this) {
      for (const pickup of this.pickups) if (pickup.cooldown <= 0 && this.pickupEligible(entity, pickup) && pickupHit(this.segments, pickup, previous, entity)) this.grantPickup(entity, pickup);
    }
    collectRacePickups(previous) {
      const racers = [this, ...this.riders];
      for (const pickup of this.pickups) {
        if (pickup.cooldown > 0) continue;
        let winner = null; let earliest = Infinity;
        for (let offset = 0; offset < racers.length; offset++) {
          const entity = racers[(offset + pickup.id) % racers.length]; const before = previous.get(entity);
          if (!before || before.health <= 0 || before.respawnTimer > 0 || before.down > 0 || before.respawnGeneration !== entity.respawnGeneration || !this.pickupEligible(entity, pickup)) continue;
          const contact = pickupContact(this.segments, pickup, before, entity);
          if (contact !== null && contact < earliest) { earliest = contact; winner = entity; }
        }
        if (winner) this.grantPickup(winner, pickup);
      }
    }
    buildingHit(building, previous, current, radius = AIRCRAFT_RADIUS, previousPose = null, currentPose = null) { return obstacleHit(building, previous, current, radius, this.segments, this.buildingFrame(building), previousPose, currentPose); }
    elbowReach(source, target, side, poses = null) {
      if (![-1, 1].includes(side) || source === target || source.respawnTimer > 0 || target.respawnTimer > 0 || source.down > 0 || target.down > 0 || source.health <= 0 || target.health <= 0 || source.finished || target.finished) return false;
      const origin = poses?.get(source) || aircraftPose(this.segments, source); const destination = poses?.get(target) || aircraftPose(this.segments, target);
      const horizontal = destination.x - origin.x; const depth = destination.z - origin.z;
      const gap = (horizontal * Math.cos(origin.heading) + depth * Math.sin(origin.heading)) * side;
      const forward = horizontal * origin.forwardX + depth * origin.forwardZ;
      const vertical = target.altitude - source.altitude;
      const overlap = Math.pow(Math.max(0, gap - ELBOW_REACH) / AIRCRAFT_HURTBOX.side, 2) + Math.pow(forward / AIRCRAFT_HURTBOX.forward, 2) + Math.pow(vertical / AIRCRAFT_HURTBOX.vertical, 2);
      return gap > 0 && overlap <= 1 && !this.nearbyBuildings(source, 16).some(building => this.buildingHit(building, source, target, .15) !== null);
    }
    attack(side) {
      return this.beginAttack(this, side);
    }
    combatActors() {
      return [this, ...this.riders, this.police].filter(actor => actor.health > 0 && !actor.finished && !(actor.respawnTimer > 0) && !(actor.down > 0));
    }
    beginAttack(source, side) {
      if (this.state !== 'running' || ![-1, 1].includes(side) || source.cooldown > 0 || source.crashTimer > 0 || !this.combatActors().includes(source)) return false;
      if (source === this) { source.attackSide = side; source.attackAnimation = ELBOW_DURATION; this.emit('swing', ''); }
      else { source.side = side; source.attack = ELBOW_DURATION; }
      source.cooldown = ELBOW_COOLDOWN; source.attackStartedAt = this.totalTime; source.attackHitPending = true;
      return true;
    }
    elbowTarget(source, side, actors = this.combatActors(), poses = null) {
      const origin = poses?.get(source) || aircraftPose(this.segments, source);
      const candidates = actors.filter(target => this.elbowReach(source, target, side, poses));
      const distance = target => { const pose = poses?.get(target) || aircraftPose(this.segments, target); return Math.hypot(pose.x - origin.x, pose.z - origin.z, target.altitude - source.altitude); };
      candidates.sort((first, second) => distance(first) - distance(second));
      return candidates[0];
    }
    landElbow(source, target, side) {
      const reason = source === this ? '肘击命中 ' + target.name : source.name + ' 肘击命中';
      if (!this.receiveAttack(target, ATTACK_DAMAGE, reason, source === this)) return false;
      this.applyKnockback(source, target, side);
      if (source === this) { this.hits++; this.emit('hit', reason); }
      return true;
    }
    resolveElbow(source = this) {
      if (this.state !== 'running' || !source.attackHitPending || source.crashTimer > 0 || !this.combatActors().includes(source)) return false;
      const side = source === this ? source.attackSide : source.side;
      const target = this.elbowTarget(source, side);
      if (!target) return false;
      source.attackHitPending = false;
      return this.landElbow(source, target, side);
    }
    updateCombat() {
      const actors = this.combatActors();
      const poses = new Map(actors.map(actor => [actor, aircraftPose(this.segments, actor)]));
      for (const source of actors) {
        if (source === this || source.cooldown > 0 || source.attackHitPending) continue;
        const target = this.elbowTarget(source, -1, actors, poses) || this.elbowTarget(source, 1, actors, poses);
        if (target) {
          const origin = poses.get(source); const destination = poses.get(target);
          this.beginAttack(source, (destination.x - origin.x) * Math.cos(origin.heading) + (destination.z - origin.z) * Math.sin(origin.heading) > 0 ? 1 : -1);
        }
      }
      const strikes = [];
      for (const source of actors) {
        if (!source.attackHitPending) continue;
        const elapsed = this.totalTime - source.attackStartedAt;
        if (elapsed > ELBOW_HIT_END) { source.attackHitPending = false; continue; }
        if (elapsed + 1e-8 < ELBOW_HIT_TIME) continue;
        const side = source === this ? source.attackSide : source.side;
        const target = this.elbowTarget(source, side, actors, poses);
        if (target) { source.attackHitPending = false; strikes.push({ source, target, side }); }
      }
      for (const strike of strikes) this.landElbow(strike.source, strike.target, strike.side);
    }
    receiveAttack(target, amount, reason, credited = false) {
      if (this.state !== 'running' || target.health <= 0 || target.finished || target.respawnTimer > 0 || target.down > 0 || target.invulnerable > 0) return false;
      target.speed *= .86;
      this.collisionDamage(target, amount, reason, credited);
      return true;
    }
    damage(amount, reason, crash) {
      if (this.state !== 'running' || this.respawnTimer > 0) return false;
      if (crash) { this.wreck(reason); return true; }
      return this.receiveAttack(this, amount, reason);
    }
    planAircraft(aircraft, others) {
      const difference = loopDelta(aircraft.distance - this.distance, this.length);
      const cruise = aircraft.police ? (this.time < 14 ? 0 : this.maxSpeed * 1.04) : aircraft.targetSpeed;
      let desiredX = (aircraft.id % 3 - 1) * 16 / AIRSPACE_HALF_WIDTH; let desiredAltitude = 58 + aircraft.id % 3 * 6;
      let speed = cruise; let mode = 'race';
      if (aircraft.police && difference < -35 && this.time > 14) { speed = this.maxSpeed * 1.15; mode = 'pursue'; }
      if (aircraft.finished) { desiredAltitude = 230; speed = cruise * .8; mode = 'exit'; }
      if (!aircraft.finished && this.respawnTimer <= 0 && difference > -22 && difference < 9 && (this.speed > 15 || aircraft.police && this.time > 14) && Math.abs(this.x) < 1.2 && (aircraft.cooldown < 1.2 || aircraft.attack > 0)) {
        const side = aircraft.x > this.x ? 1 : aircraft.x < this.x ? -1 : aircraft.id % 2 ? 1 : -1;
        desiredX = clamp(this.x + (this.lateralSpeed || 0) * .25 / AIRSPACE_HALF_WIDTH + side * 2.88 / AIRSPACE_HALF_WIDTH, -1.2, 1.2);
        desiredAltitude = clamp(this.altitude + this.verticalSpeed * .15, MIN_ALTITUDE + 5, MAX_ALTITUDE - 5);
        speed = clamp(this.speed - difference * .9, aircraft.police ? 0 : cruise * .75, cruise * 1.12); mode = 'attack';
      }
      if (aircraft.evadeUntil > this.time) { desiredAltitude = aircraft.evadeAltitude; desiredX = aircraft.evadeX; mode = 'evade'; }
      const neighbors = others.filter(other => other !== aircraft && !(other.down > 0) && !other.finished && Math.abs(loopDelta(other.distance - aircraft.distance, this.length)) < 35);
      const leader = neighbors.find(other => {
        const gap = loopDelta(other.distance - aircraft.distance, this.length);
        return gap > 1 && gap < 20 && Math.abs(other.x - aircraft.x) * AIRSPACE_HALF_WIDTH < 7 && Math.abs(other.altitude - aircraft.altitude) < 4;
      });
      if (leader && mode === 'race') {
        desiredX = clamp(leader.x + (aircraft.id % 2 ? 16 : -16) / AIRSPACE_HALF_WIDTH, -.8, .8);
        speed = Math.min(speed, leader.speed + Math.max(0, loopDelta(leader.distance - aircraft.distance, this.length) - 9) * 1.2); mode = 'overtake';
      }
      for (let ahead = 0; ahead <= Math.max(90, aircraft.speed * 2); ahead += 15) {
        const bend = Math.abs(routePose(this.segments, aircraft.distance + ahead).curve);
        if (bend > .004) speed = Math.min(speed, Math.sqrt(10 / bend + 48 * Math.max(0, ahead - 18)));
      }
      const horizon = clamp(aircraft.speed * 2.5 + 35, 75, 210);
      const nearby = this.nearbyBuildings(aircraft, horizon + 12).filter(building => building.zone !== 'boundary');
      const safetyRadii = new Map(nearby.map(building => [building, this.buildingHit(building, aircraft, aircraft, AIRCRAFT_RADIUS + 1) !== null ? AIRCRAFT_RADIUS : AIRCRAFT_RADIUS + 1]));
      const laneOptions = [desiredX, aircraft.x, -92 / AIRSPACE_HALF_WIDTH, -42 / AIRSPACE_HALF_WIDTH, 0, 42 / AIRSPACE_HALF_WIDTH, 92 / AIRSPACE_HALF_WIDTH];
      const heights = [desiredAltitude, aircraft.altitude];
      const opposing = this.traffic.filter(vehicle => { const gap = loopDelta(vehicle.distance - aircraft.distance, this.length); return gap > -50 && gap < horizon + vehicle.speed * 2; }).sort((first, second) => loopDelta(first.distance - aircraft.distance, this.length) / (aircraft.speed + first.speed + 1) - loopDelta(second.distance - aircraft.distance, this.length) / (aircraft.speed + second.speed + 1)).slice(0, 3);
      for (const vehicle of opposing) {
        laneOptions.push(vehicle.x - (vehicle.width / 2 + 12) / AIRSPACE_HALF_WIDTH, vehicle.x + (vehicle.width / 2 + 12) / AIRSPACE_HALF_WIDTH);
        heights.push(clamp(vehicle.altitude + vehicle.height / 2 + 15, MIN_ALTITUDE + 5, MAX_ALTITUDE - 5));
      }
      for (const building of nearby) {
        if (Math.abs(building.x - desiredX) * AIRSPACE_HALF_WIDTH > building.width / 2 + 8) continue;
        const clearance = (building.width / 2 + AIRCRAFT_RADIUS + 3) / AIRSPACE_HALF_WIDTH;
        laneOptions.push(building.x - clearance, building.x + clearance);
        heights.push(clamp(building.height + 10, MIN_ALTITUDE + 5, MAX_ALTITUDE - 5));
        if (building.bottom > 20) heights.push(building.bottom - 10);
      }
      const lanes = [...new Set(laneOptions.map((value, index) => index < 2 ? clamp(value, -110 / AIRSPACE_HALF_WIDTH, 110 / AIRSPACE_HALF_WIDTH) : Math.round(clamp(value, -110 / AIRSPACE_HALF_WIDTH, 110 / AIRSPACE_HALF_WIDTH) * AIRSPACE_HALF_WIDTH / 4) * 4 / AIRSPACE_HALF_WIDTH))].sort((first, second) => Math.abs(first - desiredX) - Math.abs(second - desiredX)).slice(0, 11);
      const levels = [...new Set(heights.map(height => Math.round(height / 2) * 2))].sort((first, second) => Math.abs(first - desiredAltitude) - Math.abs(second - desiredAltitude)).slice(0, 4);
      let best = null;
      for (const horizontal of lanes) for (const altitude of levels) {
        let score = Math.abs(horizontal - desiredX) * 32 + Math.abs(altitude - desiredAltitude) * .55 + Math.abs(horizontal - aircraft.x) * 6 + Math.abs(altitude - aircraft.altitude) * .14;
        if (aircraft.plan) score += Math.abs(horizontal - aircraft.plan.x) * 3 + Math.abs(altitude - aircraft.plan.altitude) * .08;
        let previous = aircraft; let previousPose = routePose(this.segments, aircraft.distance, aircraft.x); let hitDistance = horizon; let blocked = false;
        const samples = Math.ceil(horizon / 28);
        for (let sample = 1; sample <= samples; sample++) {
          const distance = horizon * sample / samples; const seconds = distance / Math.max(20, aircraft.speed);
          const candidate = { distance: aircraft.distance + distance, x: predictedAxis(aircraft.x * AIRSPACE_HALF_WIDTH, aircraft.lateralSpeed || 0, horizontal * AIRSPACE_HALF_WIDTH, 8, 24, 3, seconds) / AIRSPACE_HALF_WIDTH, altitude: predictedAxis(aircraft.altitude, aircraft.verticalSpeed || 0, altitude, 15, 26, 2.5, seconds) };
          const candidatePose = routePose(this.segments, candidate.distance, candidate.x);
          for (const building of nearby) {
            const hit = this.buildingHit(building, previous, candidate, safetyRadii.get(building), previousPose, candidatePose);
            if (hit !== null) {
              blocked = true; hitDistance = Math.min(hitDistance, distance - horizon / samples + hit * horizon / samples);
              const destination = { distance: building.distance, x: horizontal, altitude };
              if (this.buildingHit(building, destination, destination, AIRCRAFT_RADIUS + 1) !== null) score += 1500;
            }
          }
          for (const vehicle of opposing) {
            const beforeSeconds = (distance - horizon / samples) / Math.max(20, aircraft.speed);
            const beforeVehicle = this.predictTraffic(vehicle, beforeSeconds);
            const afterVehicle = this.predictTraffic(vehicle, seconds);
            if (movingHit(this.segments, vehicle, previous, candidate, beforeVehicle, afterVehicle)) { blocked = true; hitDistance = Math.min(hitDistance, distance - horizon / samples); score += 1200; }
          }
          previous = candidate; previousPose = candidatePose;
          if (blocked) break;
        }
        if (blocked) score += 10000 + (horizon - hitDistance) * 15;
        for (const other of neighbors) {
          const gap = Math.abs(loopDelta(other.distance + other.speed * .7 - aircraft.distance - aircraft.speed * .7, this.length));
          const lateral = Math.abs(horizontal - other.x) * AIRSPACE_HALF_WIDTH;
          if (gap < 9 && Math.abs(altitude - other.altitude) < 4 && lateral < (mode === 'attack' && other === this ? 1.9 : 4.4)) score += 220 + (4.4 - lateral) * 30;
          for (const seconds of [.25, .6, 1.2]) {
            const predictedX = aircraft.x + clamp(horizontal - aircraft.x, -8 * seconds / AIRSPACE_HALF_WIDTH, 8 * seconds / AIRSPACE_HALF_WIDTH);
            const predictedAltitude = aircraft.altitude + clamp(altitude - aircraft.altitude, -13 * seconds, 13 * seconds);
            if (Math.abs(loopDelta(other.distance + other.speed * seconds - aircraft.distance - aircraft.speed * seconds, this.length)) < 6 && Math.abs(predictedAltitude - other.altitude) < 3 && Math.abs(predictedX - other.x) * AIRSPACE_HALF_WIDTH < 2.4) score += 3000;
          }
        }
        if (!best || score < best.score) best = { x: horizontal, altitude, speed: blocked ? Math.min(speed, Math.sqrt(Math.max(0, hitDistance - 14) * 48)) : speed, mode: blocked || Math.abs(horizontal - desiredX) > .1 || Math.abs(altitude - desiredAltitude) > 3 ? 'avoid' : mode, score };
      }
      aircraft.plan = best; aircraft.nextPlan = this.time + .22 + aircraft.id % 3 * .025;
    }
    moveAircraft(aircraft, dt, others) {
      const threat = others.find(other => (other === this || other.source === this ? other.attackAnimation : other.attack) > 0 && this.elbowReach(other, aircraft, other === this || other.source === this ? other.attackSide : other.side));
      const noticed = threat && (threat === this || threat.source === this ? 'player' : threat.id) + ':' + threat.attackStartedAt;
      if (threat && aircraft.noticedAttack !== noticed && !aircraft.dodgeAt) {
        aircraft.noticedAttack = noticed;
        if (this.random() < .25 + this.rules.aggression * .18) { aircraft.dodgeAt = this.totalTime + .32 + this.random() * .16; aircraft.dodgeFromX = threat.x; }
      }
      if (aircraft.dodgeAt && this.totalTime >= aircraft.dodgeAt) {
        aircraft.dodgeAt = 0; aircraft.evadeUntil = this.time + .9; aircraft.evadeAltitude = clamp(aircraft.altitude + (aircraft.altitude < 220 ? 9 : -9), MIN_ALTITUDE + 5, MAX_ALTITUDE - 5);
        aircraft.evadeX = clamp(aircraft.x + (aircraft.x >= aircraft.dodgeFromX ? 11 : -11) / AIRSPACE_HALF_WIDTH, -110 / AIRSPACE_HALF_WIDTH, 110 / AIRSPACE_HALF_WIDTH); aircraft.nextPlan = 0;
      }
      if (!aircraft.plan || this.time >= aircraft.nextPlan) this.planAircraft(aircraft, others);
      let plan = aircraft.plan;
      aircraft.stallTime = plan.mode === 'avoid' && aircraft.speed < 3 ? (aircraft.stallTime || 0) + dt : 0;
      if (aircraft.stallTime > 1.2 && !(aircraft.recoverUntil > aircraft.distance)) {
        aircraft.recoverUntil = aircraft.distance + 60; aircraft.recoverX = aircraft.x; aircraft.recoverAltitude = Math.min(MAX_ALTITUDE - 1, aircraft.altitude + 14);
        const blocker = this.buildings.filter(building => {
          const gap = loopDelta(building.distance - aircraft.distance, this.length);
          return gap > -building.depth / 2 - 10 && gap < 110 && Math.abs(building.x - aircraft.x) * AIRSPACE_HALF_WIDTH < building.width / 2 + 8;
        }).sort((first, second) => loopDelta(first.distance - aircraft.distance, this.length) - loopDelta(second.distance - aircraft.distance, this.length))[0];
        if (blocker) {
          aircraft.recoverAltitude = blocker.type === 'bridge' && aircraft.altitude < blocker.bottom - AIRCRAFT_RADIUS ? blocker.bottom - 10 : Math.min(MAX_ALTITUDE - 1, blocker.height + 12);
          aircraft.recoverUntil = aircraft.distance + Math.max(30, loopDelta(blocker.distance - aircraft.distance, this.length) + blocker.depth / 2 + 20);
          if (blocker.height + AIRCRAFT_RADIUS >= MAX_ALTITUDE) {
            aircraft.recoverAltitude = aircraft.altitude;
            const clearance = (blocker.width / 2 + AIRCRAFT_RADIUS + 10) / AIRSPACE_HALF_WIDTH;
            const lanes = [blocker.x - clearance, blocker.x + clearance, 0, -.75, .75].filter(lane => Math.abs(lane) < .9).sort((first, second) => Math.abs(first - aircraft.x) - Math.abs(second - aircraft.x));
            aircraft.recoverX = lanes.find(lane => {
              const candidate = { distance: blocker.distance, x: lane, altitude: aircraft.altitude };
              return !this.nearbyBuildings(candidate).some(building => this.buildingHit(building, candidate, candidate, AIRCRAFT_RADIUS + 2) !== null);
            }) ?? 0;
          }
        }
      }
      if (aircraft.recoverUntil > aircraft.distance) {
        const ready = Math.abs(aircraft.altitude - aircraft.recoverAltitude) < 1 && Math.abs(aircraft.x - aircraft.recoverX) * AIRSPACE_HALF_WIDTH < 1.5;
        plan = { x: aircraft.recoverX, altitude: aircraft.recoverAltitude, speed: ready ? (aircraft.police ? this.maxSpeed : aircraft.targetSpeed) * .85 : 0, mode: 'recover' }; aircraft.plan = plan;
      }
      const previous = { ...aircraft }; const previousPose = aircraftPose(this.segments, previous);
      const horizontalSpeed = clamp((plan.x - aircraft.x) * AIRSPACE_HALF_WIDTH * 3, -8, 8);
      const verticalSpeed = clamp((plan.altitude - aircraft.altitude) * 2.5, -15, 15);
      aircraft.lateralSpeed = (aircraft.lateralSpeed || 0) + clamp(horizontalSpeed - (aircraft.lateralSpeed || 0), -24 * dt, 24 * dt);
      aircraft.verticalSpeed = (aircraft.verticalSpeed || 0) + clamp(verticalSpeed - (aircraft.verticalSpeed || 0), -26 * dt, 26 * dt);
      aircraft.speed += clamp(plan.speed - aircraft.speed, -32 * dt, 14 * dt);
      aircraft.x = clamp(aircraft.x + aircraft.lateralSpeed * dt / AIRSPACE_HALF_WIDTH, -1.5, 1.5);
      aircraft.altitude = clamp(aircraft.altitude + aircraft.verticalSpeed * dt, MIN_ALTITUDE, MAX_ALTITUDE);
      aircraft.distance += aircraft.speed * dt; aircraft.lean = lerp(aircraft.lean || 0, aircraft.lateralSpeed / 8, 1 - Math.exp(-dt * 7));
      const drift = this.advanceKnockback(aircraft, dt);
      if (drift.x || drift.z) {
        const pose = routePose(this.segments, aircraft.distance, aircraft.x); const horizontal = pose.x + drift.x; const depth = pose.z + drift.z;
        const projected = projectFlight(this.segments, aircraft.distance, horizontal, depth, Math.hypot(drift.x, drift.z) + 1);
        aircraft.distance = projected.distance; aircraft.x = projected.x; aircraft.worldX = horizontal; aircraft.worldZ = depth; aircraft.poseDistance = aircraft.distance; aircraft.poseX = aircraft.x;
      }
      let fraction = 1; let blocked = null;
      const nearby = this.nearbyBuildings(aircraft, 8);
      for (const building of nearby) {
        const hit = this.buildingHit(building, previous, aircraft);
        if (hit !== null && hit <= fraction) { fraction = hit; blocked = building; }
      }
      if (blocked) {
        const requestedPose = aircraftPose(this.segments, aircraft); const impactSpeed = dt > 0 ? Math.hypot(requestedPose.x - previousPose.x, aircraft.altitude - previous.altitude, requestedPose.z - previousPose.z) / dt : 0;
        const requested = { x: aircraft.x, altitude: aircraft.altitude };
        const safe = Math.max(0, fraction - .002);
        aircraft.distance = lerp(previous.distance, aircraft.distance, safe); aircraft.x = lerp(previous.x, aircraft.x, safe); aircraft.altitude = lerp(previous.altitude, aircraft.altitude, safe);
        aircraft.worldX = lerp(previousPose.x, requestedPose.x, safe); aircraft.worldZ = lerp(previousPose.z, requestedPose.z, safe); aircraft.poseDistance = aircraft.distance; aircraft.poseX = aircraft.x;
        const clear = candidate => !nearby.some(building => this.buildingHit(building, aircraft, candidate) !== null);
        const vertical = { distance: aircraft.distance, x: aircraft.x, altitude: requested.altitude };
        if (clear(vertical)) aircraft.altitude = vertical.altitude; else aircraft.verticalSpeed = 0;
        const sideways = { distance: aircraft.distance, x: requested.x, altitude: aircraft.altitude };
        if (clear(sideways)) aircraft.x = sideways.x; else aircraft.lateralSpeed = 0;
        aircraft.speed = 0; aircraft.nextPlan = 0; aircraft.avoidCount = (aircraft.avoidCount || 0) + 1;
        this.buildingCollision(aircraft, blocked, impactSpeed);
      }
    }
    finish(reason) {
      if (this.result) return;
      this.state = 'finished'; this.boosting = false;
      this.position = 1 + this.riders.filter(aircraft => aircraft.finished || aircraft.distance > this.distance).length;
      const completed = reason === 'finished';
      const base = completed ? [1800, 1200, 900, 650, 450, 350, 250, 200][this.position - 1] : 100;
      const reward = Math.round((base + this.knockouts * 100 + this.hits * 15) * this.rules.reward);
      this.result = { reason, completed, position: this.position, time: this.time, reward, knockouts: this.knockouts, hits: this.hits, crashes: this.crashes, track: this.theme.id, difficulty: this.difficulty, qualified: completed && this.position <= 3 };
      this.emit('finish', completed ? '抵达终点！' : reason === 'busted' ? '被空警拦截' : '机体损毁');
    }
    step(delta, input = {}) {
      const dt = clamp(delta, 0, .05);
      if (this.state === 'paused' || this.state === 'finished') return;
      this.totalTime += dt;
      if (this.state === 'countdown') { this.countdown -= dt; if (this.countdown <= 0) { this.state = 'running'; this.emit('go', '起飞！'); } return; }
      this.time += dt;
      this.updateTraffic(dt);
      const contactStarts = new Map([this, ...this.riders, this.police].map(actor => [actor, { ...actor }]));
      for (const actor of contactStarts.keys()) this.updateWallContacts(actor);
      for (const timer of ['cooldown', 'attackAnimation', 'crashTimer', 'invulnerable']) this[timer] = Math.max(0, this[timer] - dt);
      if (this.respawnTimer > 0) {
        this.respawnTimer = Math.max(0, this.respawnTimer - dt);
        if (this.respawnTimer < 1e-8) this.respawn();
      } else {
        if (input.attackLeft) this.attack(-1); else if (input.attackRight) this.attack(1);
        const previous = { ...this }; const previousPose = aircraftPose(this.segments, this);
        if (!input.boost) this.boostExhausted = false;
        else if (this.nitro <= 0) this.boostExhausted = true;
        this.boosting = !!input.boost && !input.brake && !this.boostExhausted && this.nitro > 0 && this.crashTimer <= 0;
        const topSpeed = this.maxSpeed * (this.boosting ? 1.4 : 1);
        if (input.brake || this.crashTimer > 0) this.speed = Math.max(0, this.speed - 70 * dt);
        else if (input.accelerate || this.boosting) {
          if (this.speed < topSpeed) this.speed = Math.min(topSpeed, this.speed + (this.boosting ? 28 : 16) * (1 + this.upgrades.engine * .08) * dt);
        }
        else this.speed = Math.max(0, this.speed - 12 * dt);
        if (this.speed > topSpeed) this.speed = Math.max(topSpeed, this.speed - 28 * dt);
        this.nitro = clamp(this.nitro + (this.boosting ? -21 : 6 * (1 + this.upgrades.nitro * .15)) * dt, 0, this.maxNitro);
        if (this.boosting && this.nitro === 0) this.boostExhausted = true;
        const steer = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0) + (input.steer || 0), -1, 1);
        const lift = clamp((input.up ? 1 : 0) - (input.down ? 1 : 0) + (input.lift || 0), -1, 1);
        const response = 1 - Math.exp(-dt * 9);
        const control = this.crashTimer > 0 ? .35 : 1;
        this.yawSpeed = lerp(this.yawSpeed, steer * 1.45 * (1 + this.upgrades.grip * .06) * control, response);
        this.heading += this.yawSpeed * dt;
        this.lateralSpeed = this.speed * Math.sin(this.heading - routePose(this.segments, this.distance).heading);
        this.verticalSpeed = lerp(this.verticalSpeed, lift * 20 * (1 + this.upgrades.grip * .1) * control, response);
        this.altitude = clamp(this.altitude + this.verticalSpeed * dt, MIN_ALTITUDE, MAX_ALTITUDE);
        if ((this.altitude === MIN_ALTITUDE && this.verticalSpeed < 0) || (this.altitude === MAX_ALTITUDE && this.verticalSpeed > 0)) this.verticalSpeed = 0;
        this.lean = lerp(this.lean, steer, response); this.pitch = lerp(this.pitch, lift * .06 - this.speed / this.maxSpeed * .055, response);
        const drift = this.advanceKnockback(this, dt);
        this.worldX = previousPose.x + Math.sin(this.heading) * this.speed * dt + drift.x; this.worldZ = previousPose.z - Math.cos(this.heading) * this.speed * dt + drift.z;
        const projected = projectFlight(this.segments, this.distance, this.worldX, this.worldZ, this.speed * dt + Math.hypot(drift.x, drift.z));
        this.distance = projected.distance; this.x = projected.x; this.poseDistance = this.distance; this.poseX = this.x;
        let collision = null; let fraction = 1;
        const movement = Math.hypot(this.speed * dt, this.lateralSpeed * dt, this.verticalSpeed * dt) + 12;
        for (const building of this.nearbyBuildings(this, movement)) {
          const hit = this.buildingHit(building, previous, this);
          if (hit !== null && hit <= fraction) { collision = building; fraction = hit; }
        }
        if (collision) {
          const impactSpeed = dt > 0 ? Math.hypot(this.worldX - previousPose.x, this.altitude - previous.altitude, this.worldZ - previousPose.z) / dt : 0;
          const safe = Math.max(0, fraction - .002);
          this.distance = lerp(previous.distance, this.distance, safe); this.x = lerp(previous.x, this.x, safe); this.altitude = lerp(previous.altitude, this.altitude, safe);
          this.worldX = lerp(previousPose.x, this.worldX, safe); this.worldZ = lerp(previousPose.z, this.worldZ, safe); this.poseDistance = this.distance; this.poseX = this.x;
          this.lateralSpeed = 0; this.verticalSpeed = 0; this.speed = 0;
          this.buildingCollision(this, collision, impactSpeed);
        }
        if (projected.separation > AIRSPACE_HALF_WIDTH * 2.5 && this.respawnTimer <= 0) this.wreck('偏离赛道过远');
        for (const vehicle of this.nearbyTraffic(this, dt)) if (movingHit(this.segments, vehicle, previous, this, vehicle.previous || vehicle, vehicle) && this.trafficCollision(this, vehicle)) {
          break;
        }
      }
      const actors = [...this.riders, this.police];
      const snapshots = [this, ...actors].map(actor => ({ ...actor, down: actor === this ? this.respawnTimer : actor.down, source: actor }));
      for (const aircraft of actors) {
        aircraft.attack = Math.max(0, aircraft.attack - dt);
        aircraft.invulnerable = Math.max(0, (aircraft.invulnerable || 0) - dt);
        if (aircraft.finished) { this.moveAircraft(aircraft, dt, snapshots.filter(actor => actor.source !== aircraft)); continue; }
        if (aircraft.down > 0) {
          aircraft.down = Math.max(0, aircraft.down - dt);
          if (aircraft.down < 1e-8) {
            aircraft.down = 0; aircraft.respawnGeneration = (aircraft.respawnGeneration || 0) + 1;
            aircraft.health = MAX_HEALTH; aircraft.altitude = 135; aircraft.plan = null; aircraft.speed = 0; aircraft.lateralSpeed = 0; aircraft.verticalSpeed = 0; aircraft.recoverUntil = 0; aircraft.nextPlan = 0;
            aircraft.invulnerable = 3 + (aircraft.upgrades?.armor || 0) * .35; aircraft.cooldown = 0; aircraft.attack = 0; aircraft.attackStartedAt = -1; aircraft.attackHitPending = false; aircraft.dodgeAt = 0; aircraft.evadeUntil = 0;
            this.safeSpawn(aircraft);
          }
          continue;
        }
        const previousAircraft = { ...aircraft };
        this.moveAircraft(aircraft, dt, snapshots.filter(actor => actor.source !== aircraft).map(actor => actor.source === this ? this : actor));
        if (aircraft.down > 0) continue;
        for (const vehicle of this.nearbyTraffic(aircraft, dt)) if (movingHit(this.segments, vehicle, previousAircraft, aircraft, vehicle.previous || vehicle, vehicle) && this.trafficCollision(aircraft, vehicle)) break;
        if (aircraft.down > 0) continue;
        aircraft.cooldown -= dt;
        if (!aircraft.police && aircraft.distance >= this.raceDistance) { aircraft.finished = true; aircraft.finishTime = this.time; aircraft.plan = null; }
      }
      this.resolveAircraftContacts(contactStarts, dt);
      if (this.respawnTimer <= 0) {
        const forwardSpeed = this.speed * Math.cos(this.heading - routePose(this.segments, this.distance).heading);
        if (forwardSpeed < -1) {
          if (this.wrongWayTime === 0) this.emit('warning', '逆向飞行！3 秒内掉头，否则强制坠毁');
          this.wrongWayTime += dt;
          if (this.wrongWayTime >= WRONG_WAY_SECONDS - 1e-8) this.wreck('逆向飞行超过 3 秒');
        } else this.wrongWayTime = 0;
      }
      this.updateCombat();
      this.collectRacePickups(contactStarts);
      this.updatePickups();
      const policeNear = this.respawnTimer <= 0 && this.invulnerable <= 0 && Math.abs(loopDelta(this.police.distance - this.distance, this.length)) < 24 && Math.abs(this.police.altitude - this.altitude) < 12 && Math.abs(this.police.x - this.x) < 2 && this.police.down <= 0;
      this.arrest = clamp(this.arrest + (policeNear && this.speed < 12 ? dt : -dt * 2), 0, 3);
      if (this.arrest >= 3) this.finish('busted');
      this.position = 1 + this.riders.filter(aircraft => aircraft.finished || aircraft.distance > this.distance).length;
      this.cloudCover = cloudCover(this.segments, this.clouds, this);
      if (this.distance >= this.raceDistance && this.respawnTimer <= 0) { this.distance = this.raceDistance; this.finish('finished'); }
    }
  }
  function applyResult(save, race) {
    if (!race.result || race.rewardClaimed) return false;
    race.rewardClaimed = true; save.cash += race.result.reward; save.races++;
    if (race.result.completed && race.result.position === 1) save.wins++;
    if (race.career && race.result.qualified && save.stage === race.stage) save.stage = Math.min(6, save.stage + 1);
    if (race.result.completed) { const key = race.theme.id + ':' + race.difficulty + ':3laps:city256'; if (!save.records[key] || race.time < save.records[key]) save.records[key] = race.time; }
    return true;
  }
  return { Race, TRACKS, DIFFICULTIES, UPGRADES, SEGMENT, PLAYER_DEPTH, AIRSPACE_HALF_WIDTH, MAIN_HALF_WIDTH, RACE_LAPS, MIN_ALTITUDE, MAX_ALTITUDE, AIRCRAFT_RADIUS, PICKUP_RADIUS, PICKUP_COUNT, PICKUP_RESPAWN_SECONDS, IMPACT_DAMAGE, IMPACT_SPEED, WRONG_WAY_SECONDS, GROUND_ALTITUDE, RESPAWN_SECONDS, MAX_HEALTH, ATTACK_DAMAGE, ELBOW_DURATION, ELBOW_HIT_TIME, ELBOW_HIT_END, ELBOW_COOLDOWN, ELBOW_REACH, AIRCRAFT_HURTBOX, HEALTH_TRAIL_HOLD, HEALTH_TRAIL_FADE, DAMAGE_FLASH_DURATION, healthFeedback, KNOCKBACK_SPEED, KNOCKBACK_DRAG, buildingImpactDamage, clamp, lerp, randomGenerator, defaultSave, normalizeSave, upgradeCost, buyUpgrade, applyResult, makeTrack, makeCity, makeTraffic, makeClouds, cloudCover, makePickups, pickupHit, movingHit, obstacleHit, segmentAt, heightAt, routePose, aircraftPose, projectFlight, loopDelta, makeCorners };
});
