(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('./core.js') : root.RR;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RRTrack3D = api;
})(typeof globalThis === 'object' ? globalThis : this, function (core) {
  'use strict';
  class Route {
    constructor(segments) {
      this.nodes = segments; this.length = segments[segments.length - 1].distance;
    }
    at(distance, lateral = 0) { return core.routePose(this.nodes, distance, lateral); }
  }
  return { Route, HALF_WIDTH: core.AIRSPACE_HALF_WIDTH };
});
