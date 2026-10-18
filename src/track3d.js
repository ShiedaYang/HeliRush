(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('./core.js') : root.RR;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RRTrack3D = api;
})(typeof globalThis === 'object' ? globalThis : this, function (core) {
  'use strict';
  const HALF_WIDTH = 5.8;
  const STEP = core.SEGMENT / 6;
  const OFFSET = core.PLAYER_DEPTH / 6;
  class Route {
    constructor(segments) {
      this.nodes = [];
      let horizontal = 0;
      let depth = 0;
      let heading = 0;
      for (let index = 0; index <= segments.length; index++) {
        const segment = segments[Math.min(index, segments.length - 1)];
        this.nodes.push({ x: horizontal, y: segment.y * .014, z: depth, heading });
        heading += segment.curve * .006;
        horizontal += Math.sin(heading) * STEP;
        depth -= Math.cos(heading) * STEP;
      }
    }
    at(distance, lateral = 0) {
      const position = core.clamp((distance + OFFSET) / STEP, 0, this.nodes.length - 1.001);
      const index = Math.floor(position);
      const fraction = position - index;
      const first = this.nodes[index];
      const second = this.nodes[index + 1];
      const heading = core.lerp(first.heading, second.heading, fraction);
      return {
        x: core.lerp(first.x, second.x, fraction) + Math.cos(heading) * lateral * HALF_WIDTH,
        y: core.lerp(first.y, second.y, fraction),
        z: core.lerp(first.z, second.z, fraction) + Math.sin(heading) * lateral * HALF_WIDTH,
        heading,
        pitch: Math.atan2(second.y - first.y, STEP),
        forwardX: Math.sin(heading),
        forwardZ: -Math.cos(heading)
      };
    }
  }
  return { Route, HALF_WIDTH, STEP, OFFSET };
});
