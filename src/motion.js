(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RRMotion = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const fields = ['distance', 'x', 'lean', 'speed'];
  function captureEntity(entity) {
    const pose = {};
    for (const field of fields) pose[field] = entity[field];
    return pose;
  }
  function capture(race) {
    return {
      ...captureEntity(race), totalTime: race.totalTime, state: race.state,
      riders: race.riders.map(captureEntity),
      police: captureEntity(race.police),
      traffic: race.traffic.map(captureEntity)
    };
  }
  function interpolateEntity(previous, current, fraction) {
    if (!previous) return current;
    const pose = { ...current };
    for (const field of fields) {
      if (Number.isFinite(previous[field]) && Number.isFinite(current[field])) pose[field] = previous[field] + (current[field] - previous[field]) * fraction;
    }
    return pose;
  }
  function sample(race, previous, alpha) {
    if (!previous || previous.state !== 'running' || race.state !== 'running') return race;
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
