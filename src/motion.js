(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RRMotion = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const fields = ['distance', 'x', 'worldX', 'worldZ', 'poseDistance', 'poseX', 'heading', 'yawSpeed', 'lean', 'speed', 'altitude', 'verticalSpeed', 'lateralSpeed', 'pitch', 'knockbackX', 'knockbackZ'];
  function captureEntity(entity) {
    const pose = { respawnGeneration: entity.respawnGeneration };
    for (const field of fields) pose[field] = entity[field];
    return pose;
  }
  function capture(race) {
    return {
      ...captureEntity(race), totalTime: race.totalTime, state: race.state, respawnGeneration: race.respawnGeneration,
      riders: race.riders.map(captureEntity),
      police: captureEntity(race.police),
      traffic: race.traffic.map(captureEntity)
    };
  }
  function interpolateEntity(previous, current, fraction) {
    if (!previous || previous.respawnGeneration !== current.respawnGeneration) return current;
    const pose = { ...current };
    for (const field of fields) {
      if (Number.isFinite(previous[field]) && Number.isFinite(current[field])) pose[field] = previous[field] + (current[field] - previous[field]) * fraction;
    }
    return pose;
  }
  function sample(race, previous, alpha) {
    if (!previous || previous.state !== 'running' || race.state !== 'running' || previous.respawnGeneration !== race.respawnGeneration) return race;
    const fraction = Math.max(0, Math.min(1, alpha));
    return {
      ...interpolateEntity(previous, race, fraction),
      totalTime: previous.totalTime + (race.totalTime - previous.totalTime) * fraction,
      riders: race.riders.map((rider, index) => interpolateEntity(previous.riders[index], rider, fraction)),
      police: interpolateEntity(previous.police, race.police, fraction),
      traffic: race.traffic.map((vehicle, index) => interpolateEntity(previous.traffic[index], vehicle, fraction))
    };
  }
  return { capture, sample };
});
