(function () {
  'use strict';
  const { Route, HALF_WIDTH, STEP, OFFSET } = RRTrack3D;
  const { clamp } = RR;
  class Renderer3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.gpu = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.gpu.shadowMap.enabled = true;
      this.gpu.shadowMap.type = THREE.PCFShadowMap;
      this.gpu.outputColorSpace = THREE.SRGBColorSpace;
      this.gpu.toneMapping = THREE.ACESFilmicToneMapping;
      this.gpu.toneMappingExposure = 1.25;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(62, 1, .08, 2100);
      this.cameraMode = 0;
      this.cameraNames = ['追尾', '低机位', '头盔'];
      this.cameraPosition = new THREE.Vector3();
      this.cameraTarget = new THREE.Vector3();
      this.geometryCache = new Map();
      this.materialCache = new Map();
      this.lastRace = null;
      this.hemisphere = new THREE.HemisphereLight('#e0dfff', '#6b6755', 2.2);
      this.scene.add(this.hemisphere);
      this.sunlight = new THREE.DirectionalLight('#ffe3ba', 3.2);
      this.sunlight.castShadow = true;
      this.sunlight.shadow.mapSize.set(2048, 2048);
      Object.assign(this.sunlight.shadow.camera, { left: -32, right: 32, top: 40, bottom: -35, near: 1, far: 180 });
      this.sunlight.shadow.bias = -.0002;
      this.sunlight.shadow.normalBias = .04;
      this.scene.add(this.sunlight, this.sunlight.target);
      this.resize();
      window.addEventListener('resize', () => this.resize());
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        window.dispatchEvent(new Event('rr-graphics-lost'));
      });
    }
    resize() {
      const bounds = this.canvas.getBoundingClientRect();
      this.gpu.setSize(bounds.width, bounds.height, false);
      this.camera.aspect = bounds.width / Math.max(1, bounds.height);
      this.camera.updateProjectionMatrix();
    }
    cycleCamera() {
      this.cameraMode = (this.cameraMode + 1) % this.cameraNames.length;
      return this.cameraNames[this.cameraMode];
    }
    material(color, roughness = .6, metalness = .08, emissive = false) {
      const key = [color, roughness, metalness, emissive].join(':');
      if (!this.materialCache.has(key)) this.materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: emissive ? color : '#000000', emissiveIntensity: emissive ? 2 : 0 }));
      return this.materialCache.get(key);
    }
    geometry(type) {
      if (!this.geometryCache.has(type)) {
        const constructors = {
          box: () => new THREE.BoxGeometry(1, 1, 1),
          sphere: () => new THREE.SphereGeometry(1, 16, 12),
          cylinder: () => new THREE.CylinderGeometry(1, 1, 1, 10),
          cone: () => new THREE.ConeGeometry(1, 1, 8),
          tire: () => new THREE.TorusGeometry(.31, .105, 8, 20),
          rim: () => new THREE.TorusGeometry(.235, .025, 6, 16)
        };
        this.geometryCache.set(type, constructors[type]());
      }
      return this.geometryCache.get(type);
    }
    mesh(group, type, material, position, scale, rotation, shadow = false) {
      const mesh = new THREE.Mesh(this.geometry(type), material);
      mesh.position.set(...position);
      mesh.scale.set(...scale);
      if (rotation) mesh.rotation.set(...rotation);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    }
    bar(group, first, second, radius, material, shadow = false) {
      const start = new THREE.Vector3(...first);
      const end = new THREE.Vector3(...second);
      const direction = end.clone().sub(start);
      const mesh = this.mesh(group, 'cylinder', material, start.clone().add(end).multiplyScalar(.5).toArray(), [radius, direction.length(), radius], null, shadow);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
      return mesh;
    }
    textTexture(text, background, foreground, width = 512, height = 128) {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = background; context.fillRect(0, 0, width, height);
      context.fillStyle = foreground; context.font = '900 ' + Math.floor(height * .65) + 'px sans-serif';
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(text, width / 2, height / 2 + 2);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      this.worldTextures.push(texture);
      return texture;
    }
    plane(group, width, height, texture, position, rotation) {
      const geometry = new THREE.PlaneGeometry(width, height);
      const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...position); if (rotation) mesh.rotation.set(...rotation);
      group.add(mesh); this.worldGeometries.push(geometry); this.worldMaterials.push(material);
      return mesh;
    }
    bike(color, police, player) {
      const root = new THREE.Group();
      const lean = new THREE.Group(); root.add(lean);
      const paint = this.material(color, .32, .45);
      const dark = this.material('#171d2a', .75, .1);
      const rubber = this.material('#11131b', .93, .02);
      const chrome = this.material('#a2b3c3', .24, .85);
      const engine = this.material('#414957', .48, .65);
      const tail = this.material('#ff244c', .3, .2, true);
      const white = this.material('#d2eeff', .2, .15, true);
      const wheels = [];
      for (const depth of [-.75, .7]) {
        const wheel = new THREE.Group(); wheel.position.set(0, .42, depth); lean.add(wheel); wheels.push(wheel);
        this.mesh(wheel, 'tire', rubber, [0, 0, 0], [1, 1, 1], [0, Math.PI / 2, 0], player);
        this.mesh(wheel, 'rim', chrome, [0, 0, 0], [1, 1, 1], [0, Math.PI / 2, 0]);
        this.mesh(wheel, 'cylinder', engine, [0, 0, 0], [.12, .22, .12], [0, 0, Math.PI / 2]);
        for (let index = 0; index < 5; index++) {
          const angle = index / 5 * Math.PI * 2;
          this.bar(wheel, [0, 0, 0], [0, Math.sin(angle) * .23, Math.cos(angle) * .23], .014, chrome);
        }
      }
      for (const side of [-1, 1]) {
        this.bar(lean, [side * .16, .43, .7], [side * .22, .85, -.25], .035, chrome, player);
        this.bar(lean, [side * .15, .42, -.75], [side * .15, 1.12, -.57], .035, chrome, player);
        this.bar(lean, [side * .2, .6, .15], [side * .18, 1.08, -.3], .036, paint);
        this.mesh(lean, 'cylinder', chrome, [side * .27, .54, .5], [.065, .68, .065], [Math.PI / 2, 0, 0]);
      }
      this.mesh(lean, 'box', engine, [0, .65, .02], [.45, .4, .48], null, player);
      for (let index = 0; index < 4; index++) this.mesh(lean, 'box', chrome, [0, .54 + index * .055, -.04], [.5, .021, .37]);
      this.mesh(lean, 'sphere', paint, [0, 1.02, -.25], [.3, .24, .41], [0, 0, 0], player);
      this.mesh(lean, 'box', dark, [0, 1.04, .32], [.47, .13, .62], [.08, 0, 0], player);
      this.mesh(lean, 'box', paint, [0, .94, .67], [.48, .21, .35], [-.16, 0, 0], player);
      this.mesh(lean, 'box', tail, [0, .94, .866], [.32, .07, .035]);
      this.mesh(lean, 'box', this.material('#dce1c9'), [0, .75, .9], [.19, .1, .025]);
      this.mesh(lean, 'sphere', paint, [0, 1.1, -.74], [.29, .24, .2], null, player);
      this.mesh(lean, 'box', white, [0, 1.1, -.925], [.27, .105, .05]);
      this.bar(lean, [-.45, 1.2, -.53], [.45, 1.2, -.53], .028, chrome);
      for (const side of [-1, 1]) {
        this.bar(lean, [side * .36, 1.2, -.53], [side * .51, 1.4, -.56], .012, chrome);
        this.mesh(lean, 'box', dark, [side * .51, 1.42, -.56], [.15, .08, .045]);
      }
      const rider = new THREE.Group(); lean.add(rider);
      const jacket = this.material(player ? '#57486e' : police ? '#233451' : color, .82, .04);
      const denim = this.material('#232c40', .92, .02);
      this.mesh(rider, 'box', jacket, [0, 1.49, .18], [.53, .64, .31], [-.24, 0, 0], player);
      this.mesh(rider, 'sphere', jacket, [0, 1.78, .09], [.29, .18, .19], null, player);
      this.mesh(rider, 'sphere', paint, [0, 1.99, -.03], [.235, .255, .25], null, player);
      this.mesh(rider, 'sphere', this.material('#0c1724', .13, .65), [0, 1.985, -.195], [.218, .1, .125]);
      this.mesh(rider, 'box', white, [0, 2.18, -.1], [.055, .035, .23]);
      const arms = [];
      const legs = [];
      for (const side of [-1, 1]) {
        const arm = new THREE.Group(); arm.position.set(side * .29, 1.71, .11); rider.add(arm); arms.push(arm);
        this.bar(arm, [0, 0, 0], [side * .12, -.28, -.21], .085, jacket, player);
        this.bar(arm, [side * .12, -.28, -.21], [side * .13, -.49, -.58], .065, jacket, player);
        this.mesh(arm, 'sphere', dark, [side * .13, -.49, -.58], [.09, .08, .09]);
        const leg = new THREE.Group(); leg.position.set(side * .17, 1.22, .32); rider.add(leg); legs.push(leg);
        this.bar(leg, [0, 0, 0], [side * .14, -.35, -.35], .12, denim, player);
        this.bar(leg, [side * .14, -.35, -.35], [side * .16, -.62, -.05], .09, denim, player);
        this.mesh(leg, 'box', dark, [side * .16, -.65, -.13], [.18, .13, .34], null, player);
      }
      if (player) this.plane(rider, .29, .27, this.textTexture('24', '#57486e', '#d9ff43', 128, 128), [0, 1.52, .354], [.24, 0, 0]);
      const flames = [];
      const flameMaterial = this.material('#9d8bff', .2, .1, true);
      for (const side of [-1, 1]) flames.push(this.mesh(lean, 'cone', flameMaterial, [side * .27, .54, 1.05], [.1, .65, .1], [Math.PI / 2, 0, 0]));
      const sirens = [];
      if (police) {
        for (const side of [-1, 1]) sirens.push(this.mesh(lean, 'box', this.material(side < 0 ? '#ff224c' : '#247cff', .2, .1, true), [side * .33, .98, .55], [.15, .12, .18]));
      }
      return { root, lean, rider, wheels, arms, legs, flames, sirens, player };
    }
    car(entity) {
      const group = new THREE.Group();
      const paint = this.material(entity.color, .33, .5);
      const glass = this.material('#182b42', .16, .6);
      const rubber = this.material('#171820', .9, .02);
      const truck = entity.type === 'truck';
      const length = truck ? 5.2 : 3.8;
      this.mesh(group, 'box', paint, [0, .7, 0], [truck ? 2.1 : 1.8, .65, length]);
      if (truck) {
        this.mesh(group, 'box', this.material('#c3c8c9', .75, .2), [0, 1.8, .65], [2.18, 2, 3.8]);
        this.mesh(group, 'box', paint, [0, 1.4, -1.7], [2.1, 1.3, 1.6]);
        this.mesh(group, 'box', glass, [0, 1.7, -2.52], [1.85, .66, .035]);
      } else {
        this.mesh(group, 'box', glass, [0, 1.23, -.1], [1.56, .65, 1.95]);
        this.mesh(group, 'box', paint, [0, 1.59, -.1], [1.62, .1, 2.02]);
        this.mesh(group, 'box', paint, [0, 1.2, 0], [1.66, .7, .15]);
      }
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) this.mesh(group, 'cylinder', rubber, [side * (truck ? 1.03 : .86), .39, end * length * .31], [.37, .2, .37], [0, 0, Math.PI / 2]);
        this.mesh(group, 'box', this.material('#ff283b', .3, .1, true), [side * .65, .8, length / 2 + .02], [.3, .12, .04]);
        this.mesh(group, 'box', this.material('#fff0c6', .3, .1, true), [side * .65, .8, -length / 2 - .02], [.31, .12, .04]);
      }
      this.mesh(group, 'box', this.material('#172031', .6, .4), [0, .4, length / 2], [1.7, .15, .09]);
      return group;
    }
    nameplate(model, entity) {
      const material = new THREE.SpriteMaterial({ map: this.textTexture(entity.name, '#101a2b', '#ffffff', 512, 96), depthWrite: false });
      const label = new THREE.Sprite(material); label.position.set(0, 2.8, 0); label.scale.set(1.8, .34, 1);
      const backingMaterial = new THREE.SpriteMaterial({ color: '#151c28', depthWrite: false });
      const healthMaterial = new THREE.SpriteMaterial({ color: '#d9ff43', depthWrite: false });
      const backing = new THREE.Sprite(backingMaterial); backing.position.set(0, 2.55, 0); backing.scale.set(1.65, .045, 1);
      const health = new THREE.Sprite(healthMaterial); health.position.set(0, 2.55, .002); health.scale.set(1.65, .045, 1);
      model.root.add(label, backing, health); model.label = label; model.healthBar = health; model.healthBacking = backing;
      this.worldMaterials.push(material, backingMaterial, healthMaterial);
    }
    strip(from, to, height, color, roughness = .95) {
      const positions = [];
      const coordinates = [];
      const indices = [];
      const nodes = this.route.nodes;
      for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index];
        const rightX = Math.cos(node.heading);
        const rightZ = Math.sin(node.heading);
        positions.push(node.x + rightX * from, node.y + height, node.z + rightZ * from, node.x + rightX * to, node.y + height, node.z + rightZ * to);
        coordinates.push(from * .18, index * STEP * .18, to * .18, index * STEP * .18);
        if (index < nodes.length - 1) { const vertex = index * 2; indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2); }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
      geometry.setIndex(indices); geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, this.material(color, roughness, .03)); mesh.receiveShadow = true;
      this.world.add(mesh); this.worldGeometries.push(geometry);
      return mesh;
    }
    instances(type, material, transforms, shadow = false) {
      const mesh = new THREE.InstancedMesh(this.geometry(type), material, transforms.length);
      const dummy = new THREE.Object3D();
      transforms.forEach((transform, index) => {
        dummy.position.set(...transform.position); dummy.scale.set(...transform.scale);
        dummy.rotation.set(...(transform.rotation || [0, 0, 0])); dummy.updateMatrix(); mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.computeBoundingSphere(); this.world.add(mesh);
      return mesh;
    }
    buildRoad(race) {
      const theme = race.theme;
      this.strip(theme.id === 'coast' ? -48 : -180, 180, -.08, theme.ground[0]);
      this.strip(-HALF_WIDTH - .8, HALF_WIDTH + .8, -.025, theme.id === 'desert' ? '#a18b77' : '#9b9796');
      const asphalt = this.strip(-HALF_WIDTH, HALF_WIDTH, .005, theme.id === 'night' ? '#272c38' : '#383d47');
      const grain = new Uint8Array(64 * 64 * 4);
      const random = RR.randomGenerator(425);
      for (let index = 0; index < grain.length; index += 4) {
        const shade = 155 + Math.floor(random() * 95);
        grain[index] = shade; grain[index + 1] = shade; grain[index + 2] = shade; grain[index + 3] = 255;
      }
      const texture = new THREE.DataTexture(grain, 64, 64, THREE.RGBAFormat);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.needsUpdate = true;
      asphalt.material.map = texture; asphalt.material.needsUpdate = true; this.worldTextures.push(texture);
      this.strip(-5.57, -5.47, .021, '#f2eed9');
      this.strip(5.47, 5.57, .021, '#f2eed9');
      this.strip(-.07, -.025, .023, '#e9bc66'); this.strip(.025, .07, .023, '#e9bc66');
      const dashes = [];
      const posts = [];
      const rails = [];
      for (let index = 0; index < this.route.nodes.length - 1; index++) {
        const distance = index * STEP - OFFSET;
        if (index % 2 === 0) {
          for (const lateral of [-.5, .5]) { const point = this.route.at(distance, lateral); dashes.push({ position: [point.x, point.y + .026, point.z], scale: [.08, .012, 3], rotation: [point.pitch, -point.heading, 0] }); }
        }
        for (const side of [-1, 1]) {
          if (theme.id === 'coast' && side === -1 && index % 80 > 50) continue;
          const point = this.route.at(distance, side * 1.87);
          if (index % 2 === 0) posts.push({ position: [point.x, point.y + .45, point.z], scale: [.09, .9, .09] });
          const center = this.route.at(distance + STEP / 2, side * 1.87);
          rails.push({ position: [center.x, center.y + .76, center.z], scale: [.08, .16, STEP + .1], rotation: [center.pitch, -center.heading, 0] });
        }
      }
      this.instances('box', this.material('#e2ded1', .85, .05), dashes);
      this.instances('box', this.material('#707a85', .5, .65), posts);
      this.instances('box', this.material('#b9b8ad', .4, .6), rails);
      const finish = new THREE.Group();
      const finishPoint = this.route.at(race.length);
      finish.position.set(finishPoint.x, finishPoint.y, finishPoint.z); finish.rotation.y = -finishPoint.heading;
      const metal = this.material('#222c3e', .4, .6);
      for (const side of [-1, 1]) this.mesh(finish, 'box', metal, [side * 6.9, 3.6, 0], [.32, 7.2, .32]);
      this.mesh(finish, 'box', metal, [0, 7, 0], [14, 1.5, .4]);
      this.plane(finish, 12.8, 1.1, this.textTexture('FINISH  /  RR_KOBE', '#d9ff43', '#192018', 1024, 128), [0, 7.02, .22]);
      for (let index = 0; index < 20; index++) this.mesh(finish, 'box', this.material(index % 2 ? '#f2f2e4' : '#171b26'), [-5.51 + index * .58, .04, 0], [.58, .02, 1.2]);
      this.world.add(finish);
    }
    buildScenery(race) {
      const random = RR.randomGenerator(race.theme.seed);
      const theme = race.theme.id;
      const trunks = [], crowns = [], rocks = [], buildings = [], windows = [], poles = [], lights = [], signs = [];
      for (let index = 0; index < this.route.nodes.length; index += 3) {
        for (const side of [-1, 1]) {
          const lateral = side * (2.2 + random() * 4.7);
          const point = this.route.at(index * STEP - OFFSET, lateral);
          const size = .75 + random() * 1.3;
          if (theme === 'coast') {
            if (side === -1 && Math.abs(lateral) > 6.6) continue;
            trunks.push({ position: [point.x, point.y + size * 1.7, point.z], scale: [.2 * size, 3.4 * size, .2 * size] });
            for (let layer = 0; layer < 3; layer++) crowns.push({ position: [point.x, point.y + size * (3.1 + layer * .9), point.z], scale: [size * (1.5 - layer * .3), 2.9 * size, size * (1.5 - layer * .3)] });
          } else if (theme === 'desert') {
            if (index % 9 === 0) {
              trunks.push({ position: [point.x, point.y + size * 1.4, point.z], scale: [.22 * size, size * 2.8, .22 * size] });
              trunks.push({ position: [point.x + .7 * size, point.y + size * 1.4, point.z], scale: [.9 * size, .2 * size, .2 * size] });
              trunks.push({ position: [point.x + size, point.y + size * 1.8, point.z], scale: [.18 * size, size, .18 * size] });
            } else rocks.push({ position: [point.x, point.y + size * .65, point.z], scale: [size * 1.4, size * 1.4, size * 1.1], rotation: [0, random() * Math.PI, .2] });
          } else {
            const height = 8 + random() * 35;
            const width = 5 + random() * 6;
            buildings.push({ position: [point.x, point.y + height / 2, point.z], scale: [width, height, 7] });
            for (let row = 0; row < Math.min(9, height / 3); row++) for (let column = 0; column < 3; column++) {
              if (random() > .6) continue;
              windows.push({ position: [point.x + side * -width / 2, point.y + 2 + row * 3, point.z + (column - 1) * 1.8], scale: [.04, .9, .9] });
            }
            if (index % 12 === 0) {
              const lamp = this.route.at(index * STEP - OFFSET, side * 2.04);
              poles.push({ position: [lamp.x, lamp.y + 3.7, lamp.z], scale: [.1, 7.4, .1] });
              lights.push({ position: [lamp.x, lamp.y + 7.4, lamp.z], scale: [1.2, .13, .4] });
            }
          }
          if (index % 42 === 0) {
            const sign = this.route.at(index * STEP - OFFSET, side * 2.04);
            poles.push({ position: [sign.x, sign.y + 1, sign.z], scale: [.08, 2, .08] });
            signs.push({ position: [sign.x, sign.y + 2.2, sign.z], scale: [1.35, .7, .08], rotation: [0, -sign.heading, 0] });
          }
        }
      }
      if (trunks.length) this.instances('cylinder', this.material(theme === 'desert' ? '#526b43' : '#65554a'), trunks);
      if (crowns.length) this.instances('cone', this.material('#3b654e', .95, 0), crowns, true);
      if (rocks.length) this.instances('sphere', this.material('#b86c4f', 1, 0), rocks);
      if (buildings.length) this.instances('box', this.material('#242e45', .75, .3), buildings);
      if (windows.length) this.instances('box', this.material('#a789e2', .5, .1, true), windows);
      if (poles.length) this.instances('cylinder', this.material('#697382', .5, .5), poles);
      if (lights.length) this.instances('box', this.material('#fff1bb', .3, 0, true), lights);
      if (signs.length) this.instances('box', this.material(theme === 'night' ? '#b79bff' : '#e9bd53', .7, .1), signs);
      const mountains = [];
      for (let index = 0; index < this.route.nodes.length; index += 26) {
        const distance = index * STEP - OFFSET;
        for (const side of [-1, 1]) {
          if (theme === 'coast' && side < 0) continue;
          const point = this.route.at(distance, side * (35 + random() * 35));
          const size = 60 + random() * 150;
          mountains.push({ position: [point.x, point.y + size * .2, point.z], scale: [size, size * 1.1, size], rotation: [0, random() * 3, 0] });
        }
      }
      this.instances('cone', this.material(theme === 'desert' ? '#a56752' : theme === 'night' ? '#242b47' : '#717b8c', 1, 0), mountains);
      if (theme === 'coast') {
        const ocean = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ color: '#3b7e91', roughness: .28, metalness: .6 }));
        ocean.rotation.x = -Math.PI / 2; ocean.position.y = -13; this.world.add(ocean); this.worldGeometries.push(ocean.geometry); this.worldMaterials.push(ocean.material);
      }
    }
    buildSky(race) {
      const top = new THREE.Color(race.theme.sky[0]);
      const bottom = new THREE.Color(race.theme.id === 'night' ? '#5c456b' : race.theme.sky[2]);
      const material = new THREE.ShaderMaterial({
        uniforms: { topColor: { value: top }, bottomColor: { value: bottom } },
        vertexShader: 'varying vec3 direction; void main(){ direction=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 topColor; uniform vec3 bottomColor; varying vec3 direction; void main(){ float altitude=normalize(direction).y; float mixAmount=pow(max(0.0,altitude),0.55); gl_FragColor=vec4(mix(bottomColor,topColor,mixAmount),1.0);\n#include <colorspace_fragment>\n}',
        side: THREE.BackSide, depthWrite: false, fog: false
      });
      this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 24, 16), material); this.sky.renderOrder = -10;
      this.world.add(this.sky); this.worldMaterials.push(material); this.worldGeometries.push(this.sky.geometry);
      const sunMaterial = new THREE.MeshBasicMaterial({ color: race.theme.id === 'night' ? '#e4e5f5' : '#ffdf9a', fog: false });
      this.sun = new THREE.Mesh(new THREE.SphereGeometry(race.theme.id === 'night' ? 22 : 45, 24, 16), sunMaterial);
      this.world.add(this.sun); this.worldMaterials.push(sunMaterial); this.worldGeometries.push(this.sun.geometry);
    }
    build(race) {
      if (this.world) {
        this.scene.remove(this.world);
        this.worldGeometries.forEach(geometry => geometry.dispose());
        this.worldMaterials.forEach(material => material.dispose());
        this.worldTextures.forEach(texture => texture.dispose());
        this.world.traverse(object => { if (object.isInstancedMesh) object.dispose(); });
      }
      this.world = new THREE.Group(); this.scene.add(this.world);
      this.worldGeometries = []; this.worldMaterials = []; this.worldTextures = [];
      this.route = new Route(race.segments);
      this.lastRace = race;
      this.scene.fog = new THREE.Fog(race.theme.id === 'night' ? '#55506e' : race.theme.fog, 180, 950);
      this.gpu.toneMappingExposure = race.theme.id === 'night' ? 1.3 : 1.12;
      this.hemisphere.intensity = race.theme.id === 'night' ? 1.3 : 2.1;
      this.hemisphere.color.set(race.theme.id === 'night' ? '#9da8ff' : '#e5e2f6');
      this.sunlight.color.set(race.theme.id === 'night' ? '#adbaff' : '#ffe0b4');
      this.sunlight.intensity = race.theme.id === 'night' ? 1.6 : 3.1;
      this.buildRoad(race); this.buildScenery(race); this.buildSky(race);
      this.player = this.bike('#d9ff43', false, true); this.world.add(this.player.root);
      this.riders = race.riders.map(rider => { const bike = this.bike(rider.color, false, false); this.nameplate(bike, rider); this.world.add(bike.root); return bike; });
      this.police = this.bike('#e2eaf4', true, false); this.nameplate(this.police, race.police); this.world.add(this.police.root);
      this.cars = race.traffic.map(entity => { const car = this.car(entity); this.world.add(car); return car; });
      this.headlight = new THREE.SpotLight('#fff1d0', race.theme.id === 'night' ? 110 : 0, 75, .55, .6, 1);
      this.player.root.add(this.headlight, this.headlight.target); this.headlight.position.set(0, 1.1, -.9); this.headlight.target.position.set(0, .2, -30);
      this.boostLight = new THREE.PointLight('#9c85ff', 0, 8, 1.5); this.boostLight.position.set(0, .5, 1.4); this.player.root.add(this.boostLight);
      const initial = this.route.at(race.distance, race.x);
      this.cameraPosition.set(initial.x - initial.forwardX * 9, initial.y + 4, initial.z - initial.forwardZ * 9);
      this.cameraTarget.set(initial.x + initial.forwardX * 12, initial.y + 1.1, initial.z + initial.forwardZ * 12);
    }
    placeBike(model, entity, race, player) {
      const difference = entity.distance - race.distance;
      model.root.visible = player || (difference > -45 && difference < 550);
      if (!model.root.visible) return;
      const pose = this.route.at(entity.distance, entity.x);
      model.root.position.set(pose.x, pose.y + .04, pose.z);
      model.root.rotation.order = 'YXZ';
      model.root.rotation.set(pose.pitch, -pose.heading, 0);
      const down = player ? entity.crashTimer > 0 : entity.down > 0;
      if (model.label) {
        const visible = !down && Math.abs(difference) < 110;
        model.label.visible = model.healthBar.visible = model.healthBacking.visible = visible;
        model.label.material.color.set(entity.attack > 0 ? '#ff566d' : '#ffffff');
        const remaining = clamp(entity.health / (entity.police ? 180 : 100), 0, 1);
        model.healthBar.scale.x = 1.65 * remaining;
        model.healthBar.material.color.set(remaining < .3 ? '#ff566d' : '#d9ff43');
      }
      model.lean.rotation.z = down ? 1.25 : player ? -entity.lean * .3 : 0;
      model.lean.position.y = down ? -.1 : 0;
      for (const wheel of model.wheels) wheel.rotation.x = -entity.distance / .415;
      const attack = player ? entity.attackAnimation : entity.attack;
      const side = player ? entity.attackSide : entity.side;
      const kick = player && entity.attackKind === 'kick';
      const extension = attack > 0 ? Math.sin(clamp(attack / (kick ? .4 : player ? .26 : .45), 0, 1) * Math.PI) : 0;
      model.arms.forEach((arm, index) => { const direction = index === 0 ? -1 : 1; arm.rotation.z = !kick && side === direction ? direction * extension * 1.65 : 0; arm.rotation.y = !kick && side === direction ? direction * extension * .8 : 0; });
      model.legs.forEach((leg, index) => { const direction = index === 0 ? -1 : 1; leg.rotation.z = kick && side === direction ? direction * extension * 1.6 : 0; });
      model.flames.forEach(flame => { flame.visible = player && race.boosting; flame.scale.y = .65 + Math.sin(race.totalTime * 52) * .17; });
      model.sirens.forEach((siren, index) => { siren.visible = Math.floor(race.totalTime * 9) % 2 === index; });
      if (player) {
        model.rider.visible = this.cameraMode !== 2 || this.demo;
        model.lean.visible = true;
      }
    }
    render(race, demo, alpha = 1, previous = null) {
      this.demo = demo;
      if (this.lastRace !== race) this.build(race);
      if (!demo) race = RRMotion.sample(race, previous, alpha);
      this.placeBike(this.player, race, race, true);
      race.riders.forEach((rider, index) => this.placeBike(this.riders[index], rider, race, false));
      this.placeBike(this.police, race.police, race, false);
      race.traffic.forEach((entity, index) => {
        const car = this.cars[index]; const difference = entity.distance - race.distance;
        car.visible = difference > -45 && difference < 650;
        if (!car.visible) return;
        const pose = this.route.at(entity.distance, entity.x);
        car.position.set(pose.x, pose.y + .04, pose.z); car.rotation.order = 'YXZ';
        car.rotation.set(entity.speed < 0 ? -pose.pitch : pose.pitch, -pose.heading + (entity.speed < 0 ? Math.PI : 0), 0);
      });
      const pose = this.route.at(race.distance, race.x);
      const mode = demo ? -1 : this.cameraMode;
      const distance = mode === -1 ? 10.5 : mode === 1 ? 6.8 : mode === 2 ? .03 : 7.4;
      const height = mode === -1 ? 3.6 : mode === 1 ? 1.65 : mode === 2 ? 2.07 : 3;
      const lateral = mode === -1 ? 4.5 : mode === 1 ? .55 : 0;
      const desired = new THREE.Vector3(pose.x - pose.forwardX * distance + Math.cos(pose.heading) * lateral, pose.y + height, pose.z - pose.forwardZ * distance + Math.sin(pose.heading) * lateral);
      const lookAhead = mode === 2 ? 24 : 15;
      const target = new THREE.Vector3(pose.x + pose.forwardX * lookAhead, pose.y + (mode === 2 ? 1.85 : mode === 0 ? 1.2 : .8), pose.z + pose.forwardZ * lookAhead);
      this.cameraPosition.copy(desired); this.cameraTarget.copy(target);
      this.camera.position.copy(this.cameraPosition);
      this.camera.lookAt(this.cameraTarget);
      const targetFov = mode === 2 ? 78 : 61;
      if (this.camera.fov !== targetFov) { this.camera.fov = targetFov; this.camera.updateProjectionMatrix(); }
      this.sunlight.position.set(pose.x - 35, pose.y + 70, pose.z + 40); this.sunlight.target.position.set(pose.x, pose.y, pose.z - 10);
      this.sky.position.copy(this.camera.position);
      this.sun.position.set(pose.x + pose.forwardX * 1050 + Math.cos(pose.heading) * 500, pose.y + (race.theme.id === 'night' ? 270 : 120), pose.z + pose.forwardZ * 1050 + Math.sin(pose.heading) * 500);
      this.boostLight.intensity = race.boosting ? 8 : 0;
      this.gpu.render(this.scene, this.camera);
    }
  }
  window.RRRenderer = Renderer3D;
})();
