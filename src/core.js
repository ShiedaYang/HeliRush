(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RR = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const lerp = (start, end, fraction) => start + (end - start) * fraction;
  const SEGMENT = 40;
  const ROAD_WIDTH = 950;
  const PLAYER_DEPTH = 850;
  const TRACKS = [
    { id: 'coast', name: '落日海岸', english: 'SUNSET COAST', km: 4.5, length: 4500, color: '#ffb780', sky: ['#292844', '#e38b84', '#ffc898'], ground: ['#657364', '#5d6b5b'], road: ['#444653', '#40424f'], mountain: '#63577b', fog: '#d9a49b', seed: 27 },
    { id: 'desert', name: '赤焰峡谷', english: 'RED CANYON', km: 5.2, length: 5200, color: '#e7b768', sky: ['#3b5669', '#c3a19b', '#f6c082'], ground: ['#bc825b', '#b57a53'], road: ['#55494a', '#514546'], mountain: '#a2615a', fog: '#deb38c', seed: 81 },
    { id: 'night', name: '午夜霓虹', english: 'MIDNIGHT RUN', km: 4.8, length: 4800, color: '#b79bff', sky: ['#090d24', '#252344', '#66476c'], ground: ['#26333a', '#233036'], road: ['#30323f', '#2b2d3a'], mountain: '#25253f', fog: '#49435f', seed: 132 }
  ];
  const DIFFICULTIES = {
    easy: { speed: .87, damage: .65, reward: .8, aggression: .5 },
    normal: { speed: 1, damage: 1, reward: 1, aggression: 1 },
    hard: { speed: 1.12, damage: 1.3, reward: 1.5, aggression: 1.5 }
  };
  const UPGRADES = [
    { id: 'engine', name: '引擎调校', detail: '每级最高速度 +6%，加速 +8%', base: 500 },
    { id: 'armor', name: '防撞车架', detail: '每级额外耐久 +20', base: 400 },
    { id: 'nitro', name: '氮气系统', detail: '每级容量 +25%，回复 +15%', base: 450 },
    { id: 'grip', name: '竞速轮胎', detail: '每级转向 +10%，弯道离心力 -15%', base: 350 }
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
      for (const track of TRACKS) {
        for (const difficulty of Object.keys(DIFFICULTIES)) {
          const key = track.id + ':' + difficulty;
          if (Number.isFinite(raw.records[key]) && raw.records[key] > 0) save.records[key] = raw.records[key];
        }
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
    save.cash -= cost;
    save.upgrades[id]++;
    return true;
  }
  function makeTrack(theme) {
    const segments = [];
    const random = randomGenerator(theme.seed);
    for (let index = 0; index < 2000; index++) {
      const curve = Math.sin(index / 31) * .53 + Math.sin(index / 67 + theme.seed) * .65;
      const height = Math.sin(index / 49) * 390 + Math.sin(index / 21) * 130;
      const objects = [];
      if (index % 4 === 0) objects.push({ x: -(1.3 + random() * 1.8), type: theme.id === 'desert' ? 'cactus' : theme.id === 'night' ? 'building' : 'tree', size: .6 + random() * .6 });
      if (index % 5 === 0) objects.push({ x: 1.4 + random() * 2.5, type: theme.id === 'desert' ? 'rock' : theme.id === 'night' ? 'lamp' : 'tree', size: .7 + random() * .5 });
      if (index % 43 === 0) objects.push({ x: 1.6, type: 'sign', size: 1 });
      segments.push({ index, curve, y: height, z: index * SEGMENT, objects });
    }
    return segments;
  }
  function segmentAt(segments, distance) {
    return segments[((Math.floor(distance / SEGMENT) % segments.length) + segments.length) % segments.length];
  }
  function heightAt(segments, distance) {
    const index = Math.floor(distance / SEGMENT);
    return lerp(segmentAt(segments, distance).y, segmentAt(segments, (index + 1) * SEGMENT).y, ((distance % SEGMENT) + SEGMENT) % SEGMENT / SEGMENT);
  }
  class Race {
    constructor(options = {}) {
      this.theme = TRACKS.find(track => track.id === options.track) || TRACKS[0];
      this.difficulty = DIFFICULTIES[options.difficulty] ? options.difficulty : 'normal';
      this.rules = DIFFICULTIES[this.difficulty];
      this.upgrades = normalizeSave({ ...defaultSave(), upgrades: options.upgrades }).upgrades;
      this.stage = options.stage || 0;
      this.length = this.theme.length * (options.career ? 1 + this.stage * .055 : 1);
      this.career = !!options.career;
      this.segments = makeTrack(this.theme);
      this.random = randomGenerator(options.seed === undefined ? Date.now() : options.seed);
      this.state = 'countdown';
      this.countdown = 3;
      this.time = 0;
      this.totalTime = 0;
      this.distance = 0;
      this.speed = 0;
      this.x = 0;
      this.lean = 0;
      this.maxHealth = 100 + this.upgrades.armor * 20;
      this.health = this.maxHealth;
      this.maxNitro = 100 + this.upgrades.nitro * 25;
      this.nitro = this.maxNitro;
      this.maxSpeed = 77 * (1 + this.upgrades.engine * .06);
      this.boosting = false;
      this.cooldown = 0;
      this.attackAnimation = 0;
      this.attackSide = 0;
      this.attackKind = 'punch';
      this.crashTimer = 0;
      this.invulnerable = 0;
      this.arrest = 0;
      this.knockouts = 0;
      this.hits = 0;
      this.crashes = 0;
      this.position = 8;
      this.events = [];
      this.result = null;
      const names = ['VIPER', 'RAVEN', 'BLAZE', 'GHOST', 'DIESEL', 'NOVA', 'REAPER'];
      const colors = ['#fd715f', '#b8a0ff', '#ffc94f', '#8dd9dc', '#60ce97', '#ea7cae', '#eee4cf'];
      this.riders = names.map((name, index) => ({
        id: index, name, color: colors[index], x: (index % 3 - 1) * .55,
        distance: 18 + index * 23, speed: 0, targetSpeed: (66 + this.random() * 9) * this.rules.speed * (1 + this.stage * .012),
        health: 100, down: 0, cooldown: 1 + this.random() * 3, attack: 0, side: 0, finished: false, finishTime: null
      }));
      this.police = { id: 99, name: 'POLICE', color: '#e5edf6', x: -.65, distance: -350, speed: 0, health: 180, down: 0, cooldown: 3, attack: 0, side: 0, police: true };
      this.traffic = [];
      for (let index = 0; index < 36; index++) {
        const oncoming = index % 4 === 0;
        this.traffic.push({ id: index, type: index % 5 === 0 ? 'truck' : 'car', x: oncoming ? -.75 : [-.25, .25, .75][index % 3], distance: 250 + index * 205 + this.random() * 90, speed: oncoming ? -24 : 20 + this.random() * 14, color: ['#db9165', '#c9d3d5', '#8faeb8', '#9988c0'][index % 4], hitCooldown: 0 });
      }
    }
    emit(type, text, extra = {}) { this.events.push({ type, text, ...extra }); }
    drainEvents() { const events = this.events; this.events = []; return events; }
    pause() { if (this.state === 'running' || this.state === 'countdown') { this.previousState = this.state; this.state = 'paused'; } }
    resume() { if (this.state === 'paused') this.state = this.previousState || 'running'; }
    attack(side, kind) {
      if (this.state !== 'running' || this.cooldown > 0 || this.crashTimer > 0) return false;
      this.attackSide = side;
      this.attackKind = kind;
      this.attackAnimation = kind === 'kick' ? .4 : .26;
      this.cooldown = kind === 'kick' ? .85 : .42;
      this.emit('swing', '');
      const candidates = [...this.riders, this.police].filter(rider => rider.down <= 0 && !rider.finished && Math.abs(rider.distance - this.distance) < 17 && (rider.x - this.x) * side > .03 && Math.abs(rider.x - this.x) < .66);
      candidates.sort((first, second) => Math.abs(first.distance - this.distance) - Math.abs(second.distance - this.distance));
      const target = candidates[0];
      if (target) {
        target.health -= kind === 'kick' ? 49 : 30;
        target.x = clamp(target.x + side * (kind === 'kick' ? .25 : .13), -1.8, 1.8);
        target.speed *= .88;
        this.hits++;
        this.emit('hit', (kind === 'kick' ? '重踢命中 ' : '拳击命中 ') + target.name);
        if (target.health <= 0) {
          target.down = target.police ? 7 : 5;
          target.speed = 0;
          this.knockouts++;
          this.emit('knockout', '击倒 ' + target.name + '  +$100');
        }
      }
      return true;
    }
    damage(amount, reason, crash) {
      if (this.invulnerable > 0 || this.state !== 'running') return;
      this.health = Math.max(0, this.health - amount * this.rules.damage);
      this.invulnerable = crash ? 2.5 : .65;
      this.speed *= crash ? .2 : .8;
      if (crash) { this.crashTimer = 1.55; this.crashes++; }
      this.emit(crash ? 'crash' : 'hurt', reason);
      if (this.health <= 0) this.finish('wrecked');
    }
    finish(reason) {
      if (this.result) return;
      this.state = 'finished';
      this.boosting = false;
      this.position = 1 + this.riders.filter(rider => rider.finished || rider.distance > this.distance).length;
      const completed = reason === 'finished';
      const base = completed ? [1800, 1200, 900, 650, 450, 350, 250, 200][this.position - 1] : 100;
      const reward = Math.round((base + this.knockouts * 100 + this.hits * 15) * this.rules.reward);
      this.result = { reason, completed, position: this.position, time: this.time, reward, knockouts: this.knockouts, hits: this.hits, crashes: this.crashes, track: this.theme.id, difficulty: this.difficulty, qualified: completed && this.position <= 3 };
      this.emit('finish', completed ? '冲线！' : reason === 'busted' ? '被捕' : '车辆损毁');
    }
    step(delta, input = {}) {
      const dt = clamp(delta, 0, .05);
      if (this.state === 'paused' || this.state === 'finished') return;
      this.totalTime += dt;
      if (this.state === 'countdown') {
        this.countdown -= dt;
        if (this.countdown <= 0) { this.state = 'running'; this.emit('go', 'GO!'); }
        return;
      }
      this.time += dt;
      for (const timer of ['cooldown', 'attackAnimation', 'crashTimer', 'invulnerable']) this[timer] = Math.max(0, this[timer] - dt);
      if (input.punchLeft) this.attack(-1, 'punch');
      else if (input.punchRight) this.attack(1, 'punch');
      else if (input.kickLeft) this.attack(-1, 'kick');
      else if (input.kickRight) this.attack(1, 'kick');
      this.boosting = !!input.boost && this.nitro > .5 && this.speed > 15 && this.crashTimer <= 0 && !!input.accelerate;
      const topSpeed = this.maxSpeed * (this.boosting ? 1.27 : 1);
      if (this.crashTimer > 0) this.speed = Math.max(0, this.speed - 12 * dt);
      else if (input.brake) this.speed = Math.max(0, this.speed - 48 * dt);
      else if (input.accelerate) this.speed = Math.min(topSpeed, this.speed + (this.boosting ? 29 : 16) * (1 + this.upgrades.engine * .08) * dt);
      else this.speed = Math.max(0, this.speed - 9 * dt);
      if (this.speed > topSpeed) this.speed = Math.max(topSpeed, this.speed - 28 * dt);
      this.nitro = clamp(this.nitro + (this.boosting ? -21 : 6 * (1 + this.upgrades.nitro * .15)) * dt, 0, this.maxNitro);
      const steer = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0) + (input.steer || 0), -1, 1);
      const speedRatio = this.speed / this.maxSpeed;
      const curve = segmentAt(this.segments, this.distance * 6 + PLAYER_DEPTH).curve;
      if (this.crashTimer <= 0) {
        this.x += steer * (1.05 + this.upgrades.grip * .105) * Math.min(1, speedRatio * 2.5) * dt;
        this.x -= curve * speedRatio * speedRatio * (.37 - this.upgrades.grip * .045) * dt;
      }
      this.x = clamp(this.x, -2.1, 2.1);
      this.lean = lerp(this.lean, steer, Math.min(1, dt * 8));
      if (Math.abs(this.x) > 1.05) this.speed = Math.max(0, this.speed - (this.speed > 30 ? 28 : 5) * dt);
      if (Math.abs(this.x) > 1.8 && this.speed > 25) this.damage(19, '撞上路边护栏', true);
      this.distance += this.speed * dt;
      for (const rider of [...this.riders, this.police]) {
        rider.attack = Math.max(0, rider.attack - dt);
        if (rider.finished) { rider.distance += rider.speed * dt; continue; }
        if (rider.down > 0) {
          rider.down -= dt;
          if (rider.down <= 0) rider.health = rider.police ? 180 : 100;
          continue;
        }
        const difference = rider.distance - this.distance;
        let target = rider.police ? (this.time > 14 ? this.maxSpeed * .99 : 0) : rider.targetSpeed;
        if (rider.police && difference < -250 && this.time > 22) target = this.maxSpeed * 1.15;
        const obstruction = this.traffic.find(car => car.distance - rider.distance > 0 && car.distance - rider.distance < 60 && Math.abs(car.x - rider.x) < .32);
        let desiredX = Math.sin(this.time * .18 + rider.id * 2.7) * .75;
        if (Math.abs(difference) < 30) desiredX = this.x + (rider.x > this.x ? .39 : -.39);
        if (obstruction) desiredX = obstruction.x > 0 ? -.3 : .45;
        rider.x = clamp(lerp(rider.x, desiredX, dt * .8), -.95, .95);
        rider.speed = Math.min(target, rider.speed + 13 * dt);
        rider.distance += rider.speed * dt;
        rider.cooldown -= dt;
        if (Math.abs(difference) < 16 && Math.abs(rider.x - this.x) < .63 && rider.cooldown <= 0 && this.speed > 10) {
          rider.attack = .45;
          rider.side = this.x > rider.x ? 1 : -1;
          rider.cooldown = (2.3 + this.random() * 2) / this.rules.aggression;
          this.emit('warning', rider.police ? '警察逼近！保持速度' : rider.name + ' 正在攻击！');
        }
        if (rider.attack > .18 && rider.attack <= .18 + dt && Math.abs(rider.distance - this.distance) < 15 && Math.abs(rider.x - this.x) < .6 && this.crashTimer <= 0) this.damage(rider.police ? 14 : 10, rider.name + ' 击中你', false);
        if (Math.abs(rider.distance - this.distance) < 5 && Math.abs(rider.x - this.x) < .18 && this.speed > 12) {
          this.x += (this.x >= rider.x ? 1 : -1) * .12;
          this.damage(6, '车身碰撞', false);
        }
        if (!rider.police && rider.distance >= this.length) { rider.finished = true; rider.finishTime = this.time; }
      }
      for (const car of this.traffic) {
        const previousDifference = car.distance - (this.distance - this.speed * dt);
        car.distance += car.speed * dt;
        car.hitCooldown = Math.max(0, car.hitCooldown - dt);
        const difference = car.distance - this.distance;
        const crossed = previousDifference * difference <= 0;
        if ((Math.abs(difference) < 7 || crossed) && Math.abs(car.x - this.x) < (car.type === 'truck' ? .31 : .27) && car.hitCooldown <= 0 && this.speed > 8) {
          car.hitCooldown = 3;
          this.damage(car.speed < 0 ? 35 : 25, car.speed < 0 ? '迎面碰撞！' : '撞上交通车辆', true);
        }
      }
      const policeNear = Math.abs(this.police.distance - this.distance) < 22 && this.police.down <= 0;
      this.arrest = clamp(this.arrest + (policeNear && this.speed < 15 ? dt : -dt * 2), 0, 3);
      if (this.arrest >= 3) this.finish('busted');
      this.position = 1 + this.riders.filter(rider => rider.finished || rider.distance > this.distance).length;
      if (this.distance >= this.length) this.finish('finished');
    }
  }
  function applyResult(save, race) {
    if (!race.result || race.rewardClaimed) return false;
    race.rewardClaimed = true;
    save.cash += race.result.reward;
    save.races++;
    if (race.result.completed && race.result.position === 1) save.wins++;
    if (race.career && race.result.qualified && save.stage === race.stage) save.stage = Math.min(6, save.stage + 1);
    if (race.result.completed) {
      const key = race.theme.id + ':' + race.difficulty;
      if (!save.records[key] || race.time < save.records[key]) save.records[key] = race.time;
    }
    return true;
  }
  return { Race, TRACKS, DIFFICULTIES, UPGRADES, SEGMENT, ROAD_WIDTH, PLAYER_DEPTH, clamp, lerp, randomGenerator, defaultSave, normalizeSave, upgradeCost, buyUpgrade, applyResult, makeTrack, segmentAt, heightAt };
});
