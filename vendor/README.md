# Vendored renderer

- Library: Three.js 0.186.1
- Source: https://registry.npmjs.org/three/-/three-0.186.1.tgz
- Upstream: https://github.com/mrdoob/three.js
- License: MIT, preserved in THREE-LICENSE.txt
- Entry: tools/vendor-entry.mjs
- Bundle: esbuild 0.28.2, IIFE global THREE, ES2020 target

The bundle is stored locally so both file-based and localhost play need no network access. Rebuild using `npm install` followed by `npm run build:vendor` from the repository root. No third-party game assets are included.
