(function () {
  'use strict';
  const { Route } = RRTrack3D;
  const { clamp, ELBOW_DURATION, ELBOW_HIT_TIME } = RR;
  const uniforms = [
    { team: 'LAKERS', number: '24', surname: 'BRYANT', color: '#fdb927', ink: '#552583', trim: '#f7f2e8', accent: '#552583' },
    { team: 'LAKERS', number: '23', surname: 'JAMES', color: '#fdb927', ink: '#552583', trim: '#f7f2e8', accent: '#552583' },
    { team: 'WARRIORS', number: '30', surname: 'CURRY', color: '#1d428a', ink: '#ffc72c', trim: '#ffffff', accent: '#ffc72c' },
    { team: 'WARRIORS', number: '35', surname: 'DURANT', color: '#f4f4ef', ink: '#1d428a', trim: '#ffc72c', accent: '#1d428a' },
    { team: 'ROCKETS', number: '13', surname: 'HARDEN', color: '#ce1141', ink: '#ffffff', trim: '#20232a', accent: '#ffffff' },
    { team: 'PORTLAND', number: '0', surname: 'LILLARD', color: '#191b20', ink: '#ffffff', trim: '#e03a3e', accent: '#e03a3e' },
    { team: 'CLEVELAND', number: '2', surname: 'IRVING', color: '#860038', ink: '#ffb81c', trim: '#ffffff', accent: '#ffb81c' }
  ];
  class Renderer3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.gpu = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.gpu.shadowMap.enabled = true; this.gpu.shadowMap.type = THREE.PCFShadowMap;
      this.gpu.outputColorSpace = THREE.SRGBColorSpace;
      this.gpu.toneMapping = THREE.ACESFilmicToneMapping; this.gpu.toneMappingExposure = 1.15;
      this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(62, 1, .1, 2600);
      this.cameraMode = 0; this.cameraNames = ['追尾', '侧后', '驾驶舱'];
      this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      this.cameraPosition = new THREE.Vector3(); this.cameraTarget = new THREE.Vector3();
      this.geometryCache = new Map(); this.materialCache = new Map(); this.lastRace = null;
      this.hemisphere = new THREE.HemisphereLight('#d8eaff', '#586078', 2);
      this.sunlight = new THREE.DirectionalLight('#ffe1c1', 2.7); this.sunlight.castShadow = true;
      this.sunlight.shadow.mapSize.set(2048, 2048);
      Object.assign(this.sunlight.shadow.camera, { left: -58, right: 58, top: 58, bottom: -58, near: 1, far: 300 });
      this.sunlight.shadow.bias = -.0002; this.sunlight.shadow.normalBias = .06;
      this.scene.add(this.hemisphere, this.sunlight, this.sunlight.target);
      this.resize(); window.addEventListener('resize', () => this.resize());
      canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); window.dispatchEvent(new Event('rr-graphics-lost')); });
    }
    resize() {
      const bounds = this.canvas.getBoundingClientRect();
      this.gpu.setSize(bounds.width, bounds.height, false);
      this.camera.aspect = bounds.width / Math.max(1, bounds.height); this.camera.updateProjectionMatrix();
    }
    cycleCamera() { this.cameraMode = (this.cameraMode + 1) % this.cameraNames.length; return this.cameraNames[this.cameraMode]; }
    material(color, roughness = .6, metalness = .08, emissive = false) {
      const key = [color, roughness, metalness, emissive].join(':');
      if (!this.materialCache.has(key)) this.materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: emissive ? color : '#000000', emissiveIntensity: emissive ? 2 : 0 }));
      return this.materialCache.get(key);
    }
    geometry(type) {
      if (!this.geometryCache.has(type)) {
        const constructors = {
          box: () => new THREE.BoxGeometry(1, 1, 1), sphere: () => new THREE.SphereGeometry(1, 20, 14),
          cylinder: () => new THREE.CylinderGeometry(1, 1, 1, 12), cone: () => new THREE.ConeGeometry(1, 1, 12),
          basketball: () => new THREE.SphereGeometry(1, 48, 32), cloud: () => new THREE.SphereGeometry(1, 12, 8), band: () => new THREE.TorusGeometry(1, .025, 6, 48), hoop: () => new THREE.TorusGeometry(4, .4, 8, 40), net: () => new THREE.CylinderGeometry(1, .65, 1, 16, 4, true),
          bolt: () => { const outline = new THREE.Shape(); outline.moveTo(.35, 1.8); outline.lineTo(-1.2, -.1); outline.lineTo(-.15, -.1); outline.lineTo(-.45, -1.8); outline.lineTo(1.2, .35); outline.lineTo(.2, .35); outline.closePath(); return new THREE.ShapeGeometry(outline); },
          fogPatch: () => { const geometry = new THREE.PlaneGeometry(1, 1); geometry.rotateX(-Math.PI / 2); return geometry; },
          tailFin: () => {
            const outline = new THREE.Shape();
            outline.moveTo(0, .08); outline.lineTo(.4, .33); outline.lineTo(.82, .24); outline.lineTo(.63, -.38); outline.lineTo(.18, -.45); outline.closePath();
            const geometry = new THREE.ExtrudeGeometry(outline, { depth: .07, bevelEnabled: false });
            geometry.translate(0, 0, -.035); geometry.rotateY(-Math.PI / 2); return geometry;
          }
        };
        this.geometryCache.set(type, constructors[type]());
      }
      return this.geometryCache.get(type);
    }
    mesh(group, type, material, position, scale, rotation, shadow = false) {
      const mesh = new THREE.Mesh(this.geometry(type), material);
      mesh.position.set(...position); mesh.scale.set(...scale); if (rotation) mesh.rotation.set(...rotation);
      mesh.castShadow = shadow; mesh.receiveShadow = true; group.add(mesh); return mesh;
    }
    bar(group, first, second, radius, material, shadow = false) {
      const start = new THREE.Vector3(...first); const end = new THREE.Vector3(...second);
      const direction = end.clone().sub(start);
      const mesh = this.mesh(group, 'cylinder', material, start.clone().add(end).multiplyScalar(.5).toArray(), [radius, direction.length(), radius], null, shadow);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()); return mesh;
    }
    textTexture(text, background, foreground, width = 512, height = 128) {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d'); context.fillStyle = background; context.fillRect(0, 0, width, height);
      context.fillStyle = foreground; context.font = '900 ' + Math.floor(height * .65) + 'px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(text, width / 2, height / 2 + 2);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      this.worldTextures.push(texture); return texture;
    }
    plane(group, width, height, texture, position, rotation) {
      const geometry = new THREE.PlaneGeometry(width, height); const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material); mesh.position.set(...position); if (rotation) mesh.rotation.set(...rotation);
      group.add(mesh); this.worldGeometries.push(geometry); this.worldMaterials.push(material); return mesh;
    }
    instances(material, transforms, shadow = false) {
      if (!transforms.length) return;
      const mesh = new THREE.InstancedMesh(this.geometry('box'), material, transforms.length); const dummy = new THREE.Object3D();
      transforms.forEach((transform, index) => { dummy.position.set(...transform.position); dummy.scale.set(...transform.scale); dummy.rotation.set(...(transform.rotation || [0, 0, 0])); dummy.updateMatrix(); mesh.setMatrixAt(index, dummy.matrix); });
      mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.computeBoundingSphere(); this.world.add(mesh); return mesh;
    }
    jerseyTexture(uniform, back) {
      const key = uniform.team + ':' + uniform.number + ':' + back;
      if (!this.jerseyTextures) this.jerseyTextures = new Map();
      if (this.jerseyTextures.has(key)) return this.jerseyTextures.get(key);
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 768;
      const context = canvas.getContext('2d'); context.fillStyle = uniform.color; context.fillRect(0, 0, 512, 768);
      for (const side of [0, 1]) {
        context.fillStyle = uniform.accent; context.fillRect(side ? 484 : 0, 0, 28, 768);
        context.fillStyle = uniform.trim; context.fillRect(side ? 476 : 30, 0, 5, 768);
      }
      context.beginPath(); context.moveTo(176, 0); context.lineTo(256, back ? 36 : 75); context.lineTo(336, 0);
      context.fillStyle = '#e6b18a'; context.fill(); context.strokeStyle = uniform.accent; context.lineWidth = 18; context.stroke();
      context.strokeStyle = uniform.trim; context.lineWidth = 5; context.stroke();
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.lineJoin = 'round';
      context.font = '900 53px Arial, sans-serif'; context.strokeStyle = uniform.trim; context.lineWidth = 4;
      context.strokeText(back ? uniform.surname : uniform.team, 256, 155, 422);
      context.fillStyle = uniform.ink; context.fillText(back ? uniform.surname : uniform.team, 256, 155, 422);
      context.font = '900 390px "Arial Black", Arial, sans-serif'; context.lineWidth = 16;
      context.strokeText(uniform.number, 256, 438, 410); context.fillText(uniform.number, 256, 438, 410);
      context.fillStyle = uniform.accent; context.fillRect(36, 718, 440, 14); context.fillStyle = uniform.trim; context.fillRect(36, 740, 440, 5);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, this.gpu.capabilities.getMaxAnisotropy());
      this.worldTextures.push(texture); this.jerseyTextures.set(key, texture); return texture;
    }
    crew(body, player, uniform = null) {
      const pilot = new THREE.Group(); pilot.name = 'pilot'; body.add(pilot);
      const suit = this.material(uniform ? uniform.color : '#f18a45', .9, .02); const trousers = this.material(uniform ? uniform.color : '#26364f', .9, .02);
      const trim = uniform ? this.material(uniform.accent, .9, 0) : null;
      const skin = this.material('#e6b18a', .9, 0); const gloves = this.material('#111d2d', .8, .04);
      const helmet = this.material('#f4f2e7', .45, .12); const visor = this.material('#294d68', .16, .6);
      this.mesh(pilot, 'box', trousers, [0, -.25, .05], [.52, .24, .44], null, player);
      for (const side of [-1, 1]) {
        this.bar(pilot, [side * .18, -.26, -.05], [side * .23, -.3, -.55], .12, trousers, player);
        this.bar(pilot, [side * .23, -.3, -.55], [side * .23, -.52, -.72], .1, uniform ? skin : trousers, player);
        this.mesh(pilot, 'box', gloves, [side * .23, -.53, -.83], [.21, .13, .36], null, player);
        if (uniform) this.mesh(pilot, 'box', trim, [side * .266, -.25, .02], [.018, .23, .4]);
      }
      const torso = new THREE.Group(); torso.position.y = -.12; pilot.add(torso);
      let jerseyMaterial = suit;
      if (uniform) {
        const faces = [true, false].map(back => new THREE.MeshStandardMaterial({ map: this.jerseyTexture(uniform, back), roughness: .92, metalness: 0 }));
        this.worldMaterials.push(...faces); jerseyMaterial = [suit, suit, suit, suit, ...faces];
        for (const side of [-1, 1]) this.mesh(torso, 'box', trim, [side * .282, .51, 0], [.018, .73, .4]);
      }
      this.mesh(torso, 'box', jerseyMaterial, [0, .51, 0], [.56, .73, .4], null, player).name = uniform ? 'basketball-jersey' : 'flight-suit';
      if (!uniform) {
        this.mesh(torso, 'box', trousers, [0, .5, -.215], [.34, .49, .06]);
        for (const side of [-1, 1]) this.bar(torso, [side * .2, .83, -.23], [side * .12, .2, -.23], .035, helmet);
      }
      this.mesh(torso, 'cylinder', skin, [0, .91, 0], [.11, .15, .11]);
      this.mesh(torso, 'sphere', skin, [0, 1.08, -.025], [.21, .24, .22], null, player);
      this.mesh(torso, 'sphere', helmet, [0, 1.19, 0], [.245, .19, .25], null, player);
      this.mesh(torso, 'box', visor, [0, 1.16, -.218], [.35, .1, .07]);
      const arms = [-1, 1].map(side => {
        const shoulder = new THREE.Vector3(side * .31, .72, 0);
        const upper = this.bar(torso, shoulder.toArray(), [side * .43, .34, -.12], .105, uniform ? skin : suit, player);
        const lower = this.bar(torso, [side * .43, .34, -.12], [side * .41, .35, -.53], .085, skin, player);
        const elbow = this.mesh(torso, 'sphere', gloves, [side * .43, .34, -.12], [.145, .13, .13]); elbow.name = side < 0 ? 'left-elbow' : 'right-elbow';
        const hand = this.mesh(torso, 'sphere', gloves, [side * .41, .35, -.53], [.1, .11, .12]);
        return { side, shoulder, upper, lower, elbow, hand };
      });
      const crew = { root: pilot, torso, arms, uniform }; this.poseCrew(crew, 0, 0); return crew;
    }
    poseCrew(pilot, strength, side) {
      pilot.torso.position.x = side * .85 * strength; pilot.torso.position.y = -.12 + .07 * strength;
      pilot.torso.rotation.set(0, -side * .5 * strength, -side * .16 * strength);
      for (const arm of pilot.arms) {
        const amount = arm.side === side ? strength : 0;
        const upperDirection = new THREE.Vector3(arm.side * (.09 + .35 * amount), -.42 + .46 * amount, -.12 + .18 * amount).normalize();
        const elbow = arm.shoulder.clone().addScaledVector(upperDirection, .45);
        const lowerDirection = new THREE.Vector3(-arm.side * .37 * amount, .3 - .13 * amount, -.3 + .16 * amount).normalize();
        const hand = elbow.clone().addScaledVector(lowerDirection, .42);
        for (const [bone, start, end, radius] of [[arm.upper, arm.shoulder, elbow, .105], [arm.lower, elbow, hand, .085]]) {
          const direction = end.clone().sub(start); bone.position.copy(start).add(end).multiplyScalar(.5);
          bone.scale.set(radius, direction.length(), radius); bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
        }
        arm.elbow.position.copy(elbow); arm.hand.position.copy(hand);
      }
    }
    helicopter(color, police, player, crewIndex = 0) {
      const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
      const paint = this.material(color, .32, .5); const dark = this.material('#192333', .75, .2);
      const chrome = this.material('#a6b6c8', .26, .8); const glass = this.material('#173c59', .12, .72);
      this.mesh(body, 'box', paint, [0, -.66, -.16], [1.85, .2, 2.65], null, player).name = 'cabin-floor';
      this.mesh(body, 'box', paint, [0, 1.42, -.16], [1.9, .13, 2.65], null, player).name = 'cabin-roof';
      this.mesh(body, 'sphere', glass, [0, .2, -1.69], [.84, .77, .63], null, player);
      this.bar(body, [0, 1.37, -1.48], [0, .16, -2.3], .045, chrome);
      this.mesh(body, 'box', paint, [0, -.39, 1.05], [1.72, .34, .22], null, player);
      this.mesh(body, 'box', dark, [0, -.37, .12], [.69, .18, .73], null, player);
      this.mesh(body, 'box', dark, [0, -.02, .46], [.65, .57, .13], null, player);
      this.mesh(body, 'sphere', paint, [0, 1.64, .4], [.52, .26, .73], null, player);
      for (const side of [-1, 1]) {
        this.bar(body, [side * .84, -.55, -1.43], [side * .84, 1.36, -1.43], .045, chrome, player);
        this.bar(body, [side * .84, -.55, 1.04], [side * .84, 1.36, 1.04], .045, chrome, player);
        this.mesh(body, 'cylinder', dark, [side * .41, 1.66, .58], [.2, .82, .2], [Math.PI / 2, 0, 0]);
        this.bar(body, [side * .58, -.66, -.8], [side * .9, -.95, -.8], .05, chrome, player);
        this.bar(body, [side * .58, -.66, .75], [side * .9, -.95, .75], .05, chrome, player);
        this.bar(body, [side * .9, -.95, -1.45], [side * .9, -.95, 1.4], .065, dark, player);
        this.bar(body, [side * .9, -.95, -1.45], [side * .9, -.71, -1.68], .065, dark);
        this.mesh(body, 'sphere', this.material(side < 0 ? '#ff4a59' : '#62ffa0', .3, .1, true), [side * .94, 1.42, .7], [.06, .06, .06]);
      }
      const tail = new THREE.Group(); tail.name = 'tail-assembly'; body.add(tail);
      this.bar(tail, [0, -.42, 1.05], [0, -.45, 3.78], .1, paint, player);
      this.mesh(tail, 'tailFin', paint, [0, -.48, 3.02], [1, 1, 1], null, player);
      this.bar(tail, [0, -.15, 3.42], [0, -.24, 3.84], .025, dark);
      this.mesh(body, 'cylinder', chrome, [0, 2.03, .05], [.07, .8, .07], null, player);
      const rotor = new THREE.Group(); rotor.position.set(0, 2.48, .05); body.add(rotor);
      this.mesh(rotor, 'cylinder', chrome, [0, 0, 0], [.2, .16, .2]);
      for (const angle of [0, Math.PI / 2]) {
        const blade = new THREE.Group(); blade.rotation.y = angle; rotor.add(blade);
        this.mesh(blade, 'box', dark, [0, .03, 0], [.22, .045, 7.6], null, player);
        for (const side of [-1, 1]) this.mesh(blade, 'box', paint, [0, .035, side * 3.52], [.23, .052, .4]);
      }
      const tailRotor = new THREE.Group(); tailRotor.position.set(.16, -.45, 3.75); tail.add(tailRotor);
      this.mesh(tailRotor, 'cylinder', chrome, [0, 0, 0], [.07, .18, .07], [0, 0, Math.PI / 2]);
      this.mesh(tailRotor, 'box', dark, [0, 0, 0], [.045, .82, .1]); this.mesh(tailRotor, 'box', dark, [0, 0, 0], [.045, .1, .82]);
      const flames = [];
      for (const side of [-1, 1]) flames.push(this.mesh(body, 'cone', this.material('#85c5ff', .2, .1, true), [side * .41, 1.66, 1.3], [.15, .8, .15], [Math.PI / 2, 0, 0]));
      const sirens = [];
      if (police) for (const side of [-1, 1]) sirens.push(this.mesh(body, 'box', this.material(side < 0 ? '#ff345c' : '#488dff', .2, .1, true), [side * .48, 1.52, -.7], [.19, .15, .24]));
      if (player) this.plane(body, .5, .25, this.textTexture('24', '#24344c', '#d9ff43', 128, 64), [0, -.38, 1.17]);
      const uniform = police ? null : uniforms[player ? 0 : 1 + crewIndex % (uniforms.length - 1)];
      const pilot = this.crew(body, player, uniform);
      const damageMaterials = new Map();
      body.traverse(object => {
        if (!object.isMesh) return;
        const isolate = original => {
          if (!damageMaterials.has(original)) {
            const material = original.clone();
            damageMaterials.set(original, { material, color: material.color.clone(), emissive: material.emissive?.clone(), intensity: material.emissiveIntensity });
            this.worldMaterials.push(material);
          }
          return damageMaterials.get(original).material;
        };
        object.material = Array.isArray(object.material) ? object.material.map(isolate) : isolate(object.material);
      });
      return { root, body, rotor, tail, tailRotor, pilot, flames, sirens, player, damageMaterials: [...damageMaterials.values()] };
    }
    nameplate(model, entity) {
      const material = new THREE.SpriteMaterial({ map: this.textTexture(entity.name, '#101a2b', '#ffffff', 512, 96), depthWrite: false });
      const label = new THREE.Sprite(material); label.position.set(0, 3.5, 0); label.scale.set(3.2, .6, 1);
      model.root.add(label); model.label = label; this.worldMaterials.push(material);
      this.healthBars(model);
    }
    healthBars(model) {
      const makeBar = (color, order) => {
        const material = new THREE.SpriteMaterial({ color, depthWrite: false, depthTest: false, toneMapped: false });
        const sprite = new THREE.Sprite(material); sprite.position.set(0, 3.1, 0); sprite.scale.set(2.8, .11, 1); sprite.renderOrder = order;
        this.worldMaterials.push(material); model.root.add(sprite); return sprite;
      };
      model.healthBackdrop = makeBar('#142033', 10); model.healthLoss = makeBar('#ff677b', 11); model.healthBar = makeBar('#64e39a', 12);
      model.healthLoss.visible = false;
    }
    windowTexture(night, style) {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 256; const context = canvas.getContext('2d');
      context.fillStyle = '#101a2a'; context.fillRect(0, 0, 128, 256);
      const random = RR.randomGenerator(183 + style * 27);
      for (let row = 0; row < 18; row++) for (let column = 0; column < 7; column++) {
        context.fillStyle = random() > .34 ? (night ? ['#89c4df', '#dfbc98', '#a29bd9', '#82d6c8'][style] : ['#86afc7', '#9babbd', '#789cbb', '#8aabba'][style]) : '#26394d';
        context.fillRect(4 + column * 18, 4 + row * 14, 10, 7);
      }
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = Math.min(8, this.gpu.capabilities.getMaxAnisotropy()); this.worldTextures.push(texture); return texture;
    }
    roadTexture(night, buffer) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 1024; const context = canvas.getContext('2d');
      context.fillStyle = buffer ? (night ? '#182434' : '#404951') : (night ? '#101a26' : '#232d36'); context.fillRect(0, 0, 512, 1024);
      const random = RR.randomGenerator(buffer ? 410 : 240);
      for (let index = 0; index < 14000; index++) { context.fillStyle = random() > .5 ? '#ffffff0a' : '#00000018'; context.fillRect(random() * 512, random() * 1024, 1 + random() * 2, 1 + random() * 2); }
      if (buffer) {
        context.fillStyle = '#d6a34a';
        for (const side of [10, 498]) context.fillRect(side, 0, 4, 1024);
        context.strokeStyle = '#a27e4f'; context.lineWidth = 3;
        for (let height = -128; height < 1152; height += 64) for (const side of [0, 384]) { context.beginPath(); context.moveTo(side, height); context.lineTo(side + 128, height + 128); context.stroke(); }
      } else {
        context.fillStyle = '#dce1db'; for (const side of [8, 500]) context.fillRect(side, 0, 4, 1024);
        for (const across of [64, 128, 192, 320, 384, 448]) for (let height = 0; height < 1024; height += 128) context.fillRect(across - 1.5, height, 3, 65);
        context.fillStyle = '#e3b647'; for (const across of [251, 259]) context.fillRect(across, 0, 3, 1024);
        context.fillStyle = '#cbd4d2'; for (let across = 18; across < 490; across += 18) context.fillRect(across, 848, 10, 72);
      }
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(8, this.gpu.capabilities.getMaxAnisotropy()); this.worldTextures.push(texture); return texture;
    }
    routeSurface(name, width, altitude, material, tileLength = 96) {
      const positions = []; const coordinates = []; const indices = []; const sections = Math.ceil(this.route.length / 8); const repeats = Math.max(1, Math.round(this.route.length / tileLength));
      for (let index = 0; index <= sections; index++) {
        const distance = this.route.length * index / sections;
        for (const side of [-1, 1]) {
          const pose = this.route.at(distance, side * width / 2 / RR.AIRSPACE_HALF_WIDTH);
          positions.push(pose.x, altitude, pose.z); coordinates.push(side < 0 ? 0 : 1, index / sections * repeats);
        }
        if (index < sections) { const vertex = index * 2; indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2); }
      }
      const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2)); geometry.setIndex(indices); geometry.computeVertexNormals();
      const surface = new THREE.Mesh(geometry, material); surface.name = name; surface.receiveShadow = true; surface.userData.width = width; surface.userData.altitude = altitude;
      this.world.add(surface); this.worldGeometries.push(geometry); return surface;
    }
    buildRoad(race) {
      for (const buffer of [true, false]) {
        const material = new THREE.MeshStandardMaterial({ map: this.roadTexture(race.theme.id === 'night', buffer), roughness: 1, metalness: 0, side: THREE.DoubleSide }); this.worldMaterials.push(material);
        this.routeSurface(buffer ? 'city-road-buffer' : 'city-main-road', (buffer ? RR.AIRSPACE_HALF_WIDTH : RR.MAIN_HALF_WIDTH) * 2, RR.GROUND_ALTITUDE + (buffer ? .04 : .09), material);
      }
    }
    buildCity(race) {
      const night = race.theme.id === 'night'; const towers = [[], [], [], []]; const rooftops = []; const antennas = []; const accents = [];
      const horizontal = this.route.nodes.map(node => node.x); const depth = this.route.nodes.map(node => node.z);
      const minimumX = Math.min(...horizontal) - 400; const maximumX = Math.max(...horizontal) + 400;
      const minimumZ = Math.min(...depth) - 400; const maximumZ = Math.max(...depth) + 400;
      const ground = this.mesh(this.world, 'box', this.material(night ? '#101923' : '#35414a', 1, 0), [(minimumX + maximumX) / 2, RR.GROUND_ALTITUDE - 1, (minimumZ + maximumZ) / 2], [maximumX - minimumX, 2, maximumZ - minimumZ]); ground.name = 'race-ground'; ground.receiveShadow = true;
      this.buildRoad(race);
      for (const building of race.buildings) {
        const pose = this.route.at(building.distance, building.x);
        const rotation = [0, -pose.heading, 0];
        const transform = { position: [pose.x, (building.bottom + building.height) / 2, pose.z], scale: [building.width, building.height - building.bottom, building.depth], rotation };
        towers[building.style].push(transform);
        rooftops.push({ position: [pose.x, building.height + .65, pose.z], scale: [building.width * 1.03, 1.3, building.depth * 1.03], rotation });
        if (building.id % 4 === 0) {
          antennas.push({ position: [pose.x, building.height + 6, pose.z], scale: [.25, 12, .25] });
          accents.push({ position: [pose.x, building.height + 12, pose.z], scale: [.6, .6, .6] });
        }
        if (building.id % 3 === 0) accents.push({ position: [pose.x - pose.forwardX * (building.depth / 2 + .06), building.height * .85, pose.z - pose.forwardZ * (building.depth / 2 + .06)], scale: [building.width, .3, .15], rotation });
      }
      towers.forEach((transforms, style) => {
        const texture = this.windowTexture(night, style);
        const material = new THREE.MeshStandardMaterial({ map: texture, color: night ? '#8a9dc0' : '#b6c8dc', roughness: .35, metalness: .44, emissiveMap: texture, emissive: night ? '#91b2ff' : '#283a48', emissiveIntensity: night ? .85 : .15 });
        this.worldMaterials.push(material); this.instances(material, transforms, true);
      });
      this.instances(this.material('#45566c', .65, .4), rooftops);
      this.instances(this.material('#899caf', .4, .7), antennas);
      this.instances(this.material(night ? '#be85ff' : '#78e3f0', .35, .1, true), accents);
      const stickers = new Map();
      const sticker = (label, transform) => { if (!stickers.has(label)) stickers.set(label, []); stickers.get(label).push(transform); };
      for (const building of race.buildings) {
        const pose = this.route.at(building.distance, building.x);
        if (building.zone === 'boundary' && building.id % 8 < 2) {
          const lateral = -building.side * (building.width / 2 + .12);
          for (const altitude of [62, 136, 210]) sticker(building.side > 0 ? '<<< SKYWAY' : 'SKYWAY >>>', { position: [pose.x + Math.cos(pose.heading) * lateral, altitude, pose.z + Math.sin(pose.heading) * lateral], scale: [25, 10, .12], rotation: [0, -pose.heading - building.side * Math.PI / 2, 0] });
        }
        if (building.type === 'building' && (building.zone === 'main' || building.zone === 'outer')) {
          for (const altitude of [48, 96, 144, 192]) if (altitude < building.height - 8) sticker(building.x > 0 ? '<<< PASS LEFT' : 'PASS RIGHT >>>', { position: [pose.x - pose.forwardX * (building.depth / 2 + .12), altitude, pose.z - pose.forwardZ * (building.depth / 2 + .12)], scale: [Math.min(22, building.width * .9), 7, .12], rotation: [0, -pose.heading, 0] });
        }
      }
      for (const [label, transforms] of stickers) {
        const material = new THREE.MeshBasicMaterial({ map: this.textTexture(label, '#17202b', '#ffd153', 512, 160) }); this.worldMaterials.push(material);
        const panels = this.instances(material, transforms); panels.name = 'facade-wayfinding';
      }
      for (const side of [-1, 1]) {
        const pose = this.route.at(0, side * (RR.AIRSPACE_HALF_WIDTH - .12) / RR.AIRSPACE_HALF_WIDTH);
        const sign = new THREE.Group(); sign.name = 'finish-facade'; sign.position.set(pose.x, 155, pose.z); sign.rotation.y = -pose.heading - side * Math.PI / 2;
        this.plane(sign, 60, 12, this.textTexture('START / FINISH · 3 LAPS', '#17263a', '#d9ff43', 1024, 160), [0, 0, 0]); this.world.add(sign);
      }
    }
    trafficModel(vehicle) {
      const root = new THREE.Group(); root.name = 'hazard-' + vehicle.type;
      const paint = this.material('#f6f5e9', .45, .2); const dark = this.material('#172231', .3, .3); const orange = this.material('#ed7d22', .8, .02);
      if (vehicle.type === 'basketball') {
        this.mesh(root, 'basketball', orange, [0, 0, 0], [3.5, 3.5, 3.5]);
        for (const rotation of [[0, 0, 0], [Math.PI / 2, 0, 0], [0, Math.PI / 2, 0]]) this.mesh(root, 'band', dark, [0, 0, 0], [3.52, 3.52, 3.52], rotation);
      } else if (vehicle.type === 'hoop') {
        this.mesh(root, 'box', paint, [0, 5, 0], [14, 10, 1]);
        this.mesh(root, 'box', dark, [0, 5, -.56], [12.8, 8.8, .15]);
        this.mesh(root, 'box', paint, [0, 5, -.66], [11.8, 7.8, .15]);
        this.mesh(root, 'box', orange, [0, 2.5, -.8], [5.5, .3, .2]);
        this.mesh(root, 'box', orange, [0, 5.2, -.8], [5.5, .3, .2]);
        for (const side of [-1, 1]) this.mesh(root, 'box', orange, [side * 2.6, 3.8, -.8], [.3, 2.8, .2]);
        this.mesh(root, 'hoop', orange, [0, 0, -5], [1, 1, 1], [Math.PI / 2, 0, 0]);
        this.mesh(root, 'box', dark, [0, 0, -2.5], [.6, .6, 5]);
        const net = new THREE.MeshBasicMaterial({ color: '#e8ece9', wireframe: true }); this.worldMaterials.push(net); this.mesh(root, 'net', net, [0, -2.5, -5], [4, 5, 4]);
      } else if (vehicle.type === 'airliner') {
        this.mesh(root, 'cylinder', paint, [0, 0, 0], [2.5, 30, 2.5], [Math.PI / 2, 0, 0]);
        this.mesh(root, 'sphere', paint, [0, 0, -15], [2.5, 2.5, 4]);
        this.mesh(root, 'box', this.material('#175e94', .4, .25), [0, .1, -14.5], [3.8, 1.5, 3]);
        this.mesh(root, 'box', paint, [0, -1, 0], [34, 1.3, 7], [0, .15, 0]);
        this.mesh(root, 'box', paint, [0, 3, 12], [15, 1.3, 5]);
        this.mesh(root, 'box', this.material('#287cb8', .4, .25), [0, 4, 13], [1, 7, 6], [.15, 0, 0]);
        for (const side of [-1, 1]) {
          this.mesh(root, 'cylinder', dark, [side * 8, -3, -1], [1.6, 6, 1.6], [Math.PI / 2, 0, 0]);
          for (let window = -10; window < 11; window += 2.2) this.mesh(root, 'box', dark, [side * 2.45, .7, window], [.2, .65, .8]);
        }
      } else if (vehicle.type === 'ufo') {
        const silver = this.material('#a1adb9', .25, .75); const glow = this.material('#70f4da', .3, .1, true);
        this.mesh(root, 'sphere', silver, [0, 0, 0], [9, 2, 9]);
        this.mesh(root, 'sphere', this.material('#466e91', .15, .65), [0, 2, 0], [4, 3, 4]);
        this.mesh(root, 'band', glow, [0, -.3, 0], [8.5, 8.5, 8.5], [Math.PI / 2, 0, 0]);
        for (let index = 0; index < 8; index++) { const angle = index * Math.PI / 4; this.mesh(root, 'sphere', glow, [Math.cos(angle) * 7, -.9, Math.sin(angle) * 7], [.6, .4, .6]); }
      } else if (vehicle.type === 'bird') {
        const feathers = this.material('#c7c2ac', .9, .02); const tips = this.material('#3a3d43', .9, .02);
        this.mesh(root, 'sphere', feathers, [0, 0, 0], [1.25, 1, 2.2]); this.mesh(root, 'sphere', feathers, [0, .65, -2], [.85, .85, .85]);
        this.mesh(root, 'cone', orange, [0, .5, -3.1], [.4, 1.3, .4], [-Math.PI / 2, 0, 0]);
        this.mesh(root, 'box', tips, [0, .1, 2.2], [2.5, .2, 1.8]); root.userData.wings = [];
        for (const side of [-1, 1]) { const wing = new THREE.Group(); wing.position.x = side; wing.userData.side = side; root.add(wing); this.mesh(wing, 'box', feathers, [side * 1.7, 0, 0], [3.6, .2, 1.8], [0, side * .2, 0]); this.mesh(wing, 'box', tips, [side * 3, 0, .3], [1.2, .2, 2]); root.userData.wings.push(wing); }
      } else if (vehicle.type === 'rocket') {
        this.mesh(root, 'cylinder', paint, [0, 0, 0], [2, 12, 2], [Math.PI / 2, 0, 0]);
        this.mesh(root, 'cone', orange, [0, 0, -8], [2, 4, 2], [-Math.PI / 2, 0, 0]);
        for (const side of [-1, 1]) { this.mesh(root, 'box', orange, [side * 2.5, 0, 4], [2, .3, 5]); this.mesh(root, 'box', orange, [0, side * 2.5, 4], [.3, 2, 5]); }
        const flame = this.mesh(root, 'cone', this.material('#ffbb46', .3, .05, true), [0, 0, 9], [1.6, 6, 1.6], [Math.PI / 2, 0, 0]); root.userData.flame = flame;
      } else {
        const blue = this.material('#439fb7', .3, .45);
        this.mesh(root, 'box', blue, [0, 0, 0], [8, 2.5, 13]);
        this.mesh(root, 'box', dark, [0, 2, -.5], [6.3, 2.4, 6]);
        for (const side of [-1, 1]) for (const along of [-4, 4]) {
          this.mesh(root, 'cylinder', dark, [side * 3.1, -1.5, along], [1.7, .7, 1.7]);
          this.mesh(root, 'band', this.material('#71d7f5', .3, .1, true), [side * 3.1, -2, along], [1.5, 1.5, 1.5], [Math.PI / 2, 0, 0]);
        }
        for (const side of [-1, 1]) this.mesh(root, 'box', this.material('#fff3b3', .3, .05, true), [side * 2.6, .1, -6.6], [1.6, .7, .2]);
      }
      return root;
    }
    placeTraffic(model, vehicle, race) {
      const gap = RR.loopDelta(vehicle.distance - race.distance, race.length); model.visible = gap > -130 && gap < 1300;
      if (!model.visible) return;
      const pose = this.route.at(vehicle.distance, vehicle.x); model.position.set(pose.x, vehicle.altitude, pose.z); model.rotation.set(0, -pose.heading - Math.PI, 0);
      if (vehicle.type === 'basketball') { model.rotation.x = race.totalTime * 2.6 + (vehicle.phase || 0); model.rotation.z = race.totalTime * 1.8 + (vehicle.phase || 0) * .7; }
      if (vehicle.type === 'bird') for (const wing of model.userData.wings) wing.rotation.z = wing.userData.side * Math.sin(race.totalTime * 9 + (vehicle.phase || 0)) * .6;
      if (vehicle.type === 'rocket') model.userData.flame.scale.y = 6 + Math.sin(race.totalTime * 15) * .4;
    }
    cloudTexture() {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128; const context = canvas.getContext('2d'); const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(.35, '#ffffffdd'); gradient.addColorStop(.7, '#ffffff66'); gradient.addColorStop(1, '#ffffff00'); context.fillStyle = gradient; context.fillRect(0, 0, 128, 128);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; this.worldTextures.push(texture); return texture;
    }
    ceilingTexture(night) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 1024; const context = canvas.getContext('2d');
      context.fillStyle = night ? '#23334ee0' : '#8ba8c3d9'; context.fillRect(0, 0, 512, 1024);
      const random = RR.randomGenerator(249);
      for (let index = 0; index < 70; index++) {
        const horizontal = random() * 512; const vertical = random() * 1024; const radius = 40 + random() * 140;
        for (const offset of [-1024, 0, 1024]) {
          const gradient = context.createRadialGradient(horizontal, vertical + offset, 0, horizontal, vertical + offset, radius);
          gradient.addColorStop(0, night ? '#a2b6ce99' : '#f5fbffe0'); gradient.addColorStop(1, '#d9e8f000'); context.fillStyle = gradient; context.fillRect(0, 0, 512, 1024);
        }
      }
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(8, this.gpu.capabilities.getMaxAnisotropy()); this.worldTextures.push(texture); return texture;
    }
    buildWeather(race) {
      const canopyMaterial = new THREE.MeshBasicMaterial({ map: this.ceilingTexture(race.theme.id === 'night'), transparent: true, opacity: .9, depthWrite: false, fog: false, side: THREE.DoubleSide }); this.worldMaterials.push(canopyMaterial);
      this.routeSurface('cloud-ceiling-canopy', RR.AIRSPACE_HALF_WIDTH * 2 + 64, RR.MAX_ALTITUDE + 9, canopyMaterial, 192);
      const cloudImage = this.cloudTexture(); const puffMaterial = new THREE.SpriteMaterial({ map: cloudImage, color: '#e9f0f2', opacity: .48, depthWrite: false }); this.worldMaterials.push(puffMaterial);
      this.cloudModels = race.clouds.map(cloud => {
        const group = new THREE.Group(); group.name = 'vision-cloud'; const pose = this.route.at(cloud.distance, cloud.x); group.position.set(pose.x, cloud.altitude, pose.z);
        for (let index = 0; index < 9; index++) { const phase = cloud.phase + index * 2.4; const puff = new THREE.Sprite(puffMaterial); puff.position.set(Math.sin(phase) * cloud.width * .45, Math.cos(phase * 1.7) * cloud.height * .4, Math.cos(phase) * cloud.depth * .45); puff.scale.set(cloud.width * 1.3, cloud.height * 1.8, 1); group.add(puff); }
        this.world.add(group); return group;
      });
      const material = new THREE.MeshBasicMaterial({ map: cloudImage, color: '#dce6eb', transparent: true, opacity: .18, depthWrite: false, fog: false, side: THREE.DoubleSide }); this.worldMaterials.push(material);
      this.ceilingBank = new THREE.InstancedMesh(this.geometry('fogPatch'), material, 27); this.ceilingBank.name = 'ceiling-fog-bank'; this.ceilingSection = null; this.ceilingDummy = new THREE.Object3D(); this.world.add(this.ceilingBank); this.updateCeiling(race);
      const geometry = new THREE.PlaneGeometry(2, 2); const veilMaterial = new THREE.ShaderMaterial({ uniforms: { opacity: { value: 0 } }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.0,1.0);}', fragmentShader: 'uniform float opacity;void main(){gl_FragColor=vec4(0.88,0.93,0.96,opacity);}', transparent: true, depthWrite: false, depthTest: false, fog: false });
      this.weatherVeil = new THREE.Mesh(geometry, veilMaterial); this.weatherVeil.name = 'weather-veil'; this.weatherVeil.frustumCulled = false; this.weatherVeil.renderOrder = 100; this.world.add(this.weatherVeil); this.worldGeometries.push(geometry); this.worldMaterials.push(veilMaterial);
    }
    updateCeiling(race) {
      const section = Math.floor(race.distance / 150); if (this.ceilingSection === section) return; this.ceilingSection = section;
      for (let index = 0; index < this.ceilingBank.count; index++) {
        const station = section + Math.floor(index / 3) - 2; const pose = this.route.at(station * 150, (index % 3 - 1) * 92 / RR.AIRSPACE_HALF_WIDTH);
        this.ceilingDummy.position.set(pose.x, RR.MAX_ALTITUDE + 4 + Math.sin(station * 3 + index % 3) * 3, pose.z); this.ceilingDummy.scale.set(172, 1, 210); this.ceilingDummy.updateMatrix(); this.ceilingBank.setMatrixAt(index, this.ceilingDummy.matrix);
      }
      this.ceilingBank.instanceMatrix.needsUpdate = true; this.ceilingBank.computeBoundingSphere();
    }
    pickupModel(pickup) {
      const root = new THREE.Group(); root.name = 'pickup-' + pickup.type; const medical = pickup.type === 'health'; const shell = this.material(medical ? '#2c9d63' : '#236ea7', .4, .25); const mark = this.material(medical ? '#f7fff3' : '#ffd75b', .4, .05, true);
      this.mesh(root, 'box', shell, [0, 0, 0], [4.6, 4.6, 3]);
      this.mesh(root, 'box', shell, [0, 2.5, 0], [2.4, .5, 1.8]);
      for (const side of [-1, 1]) {
        if (medical) { this.mesh(root, 'box', mark, [0, 0, side * 1.56], [3.2, .75, .15]); this.mesh(root, 'box', mark, [0, 0, side * 1.65], [.75, 3.2, .15]); }
        else this.mesh(root, 'bolt', mark, [0, 0, side * 1.56], [1, 1, 1], [0, side < 0 ? Math.PI : 0, 0]);
      }
      this.mesh(root, 'band', shell, [0, 0, 0], [3.7, 3.7, 3.7]);
      const auraMaterial = new THREE.MeshBasicMaterial({ color: medical ? '#55f29b' : '#65cfff', transparent: true, opacity: .65, depthWrite: false }); this.worldMaterials.push(auraMaterial);
      const aura = this.mesh(root, 'band', auraMaterial, [0, 0, 0], [RR.PICKUP_RADIUS, RR.PICKUP_RADIUS, RR.PICKUP_RADIUS], [Math.PI / 2, 0, 0]); aura.name = 'pickup-collection-ring';
      if (!this.pickupLabelTextures) this.pickupLabelTextures = new Map();
      const labels = [medical ? '+25 HP' : '+35 BOOST', medical ? 'HP FULL' : 'BOOST FULL'].map(text => {
        if (!this.pickupLabelTextures.has(text)) this.pickupLabelTextures.set(text, this.textTexture(text, '#112434', medical ? '#80ffc0' : '#88dbff', 256, 64));
        return this.pickupLabelTextures.get(text);
      });
      const labelMaterial = new THREE.SpriteMaterial({ map: labels[0], depthWrite: false }); this.worldMaterials.push(labelMaterial);
      const label = new THREE.Sprite(labelMaterial); label.name = 'pickup-status'; label.position.y = 6; label.scale.set(11, 2.75, 1); root.add(label);
      root.userData = { aura, label, labels }; return root;
    }
    placePickup(model, pickup, race) {
      const gap = RR.loopDelta(pickup.distance - race.distance, race.length); model.visible = pickup.cooldown <= 0 && gap > -80 && gap < 650; if (!model.visible) return;
      const pose = this.route.at(pickup.distance, pickup.x); model.position.set(pose.x, pickup.altitude, pose.z); model.rotation.y = race.totalTime * .6;
      const full = pickup.type === 'health' ? race.health >= race.maxHealth : race.nitro >= race.maxNitro;
      if (model.userData.label) { model.userData.label.material.map = model.userData.labels[full ? 1 : 0]; model.userData.label.material.opacity = full ? .45 : 1; model.userData.aura.material.opacity = full ? .18 : .65; }
    }
    applyWeather(race) {
      if (!this.weatherVeil) return;
      this.updateCeiling(race);
      const cameraEntity = { ...race, worldX: this.camera.position.x, worldZ: this.camera.position.z, poseDistance: race.distance, poseX: race.x, altitude: this.camera.position.y };
      const cover = RR.cloudCover(this.route.nodes, race.clouds, cameraEntity); const ceiling = clamp((race.altitude - 190) / (RR.MAX_ALTITUDE - 190), 0, 1);
      const ceilingFog = ceiling * ceiling * (3 - 2 * ceiling); const density = Math.max(cover, ceilingFog);
      this.weatherVeil.material.uniforms.opacity.value = Math.max(cover * .9, ceilingFog);
      this.scene.fog.near = RR.lerp(350, .6, density); this.scene.fog.far = RR.lerp(1500, 5, density);
      this.cloudModels.forEach((model, index) => { const gap = RR.loopDelta(race.clouds[index].distance - race.distance, race.length); model.visible = gap > -130 && gap < 650; });
    }
    skyTexture(theme) {
      const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 1024; const context = canvas.getContext('2d');
      const gradient = context.createLinearGradient(0, 0, 0, 650); gradient.addColorStop(0, theme.sky[0]); gradient.addColorStop(.65, theme.sky[1]); gradient.addColorStop(1, theme.sky[2]);
      context.fillStyle = gradient; context.fillRect(0, 0, 2048, 1024); const random = RR.randomGenerator(theme.seed + 502); const night = theme.id === 'night';
      if (night) for (let index = 0; index < 1300; index++) { context.fillStyle = index % 3 ? '#dceaff99' : '#ffffff'; const size = index % 9 ? 1 : 2; context.fillRect(random() * 2048, random() * 490, size, size); }
      for (let cluster = 0; cluster < 36; cluster++) {
        const horizontal = random() * 2048; const vertical = 280 + random() * 230; const width = 50 + random() * 150; const height = 12 + random() * 22;
        for (const offset of [-2048, 0, 2048]) {
          context.save(); context.translate(horizontal + offset, vertical); context.scale(width, height);
          const cloud = context.createRadialGradient(0, 0, 0, 0, 0, 1); cloud.addColorStop(0, night ? '#b5bddb55' : '#f5fbffbb'); cloud.addColorStop(.5, night ? '#a5b6d133' : '#e9f3ff77'); cloud.addColorStop(1, '#ffffff00');
          context.fillStyle = cloud; context.fillRect(-1, -1, 2, 2); context.restore();
        }
      }
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; this.worldTextures.push(texture); return texture;
    }
    buildSky(race) {
      const material = new THREE.MeshBasicMaterial({ map: this.skyTexture(race.theme), side: THREE.BackSide, depthWrite: false, fog: false });
      this.sky = new THREE.Mesh(new THREE.SphereGeometry(2300, 24, 16), material); this.sky.renderOrder = -10;
      this.world.add(this.sky); this.worldMaterials.push(material); this.worldGeometries.push(this.sky.geometry);
      const sunMaterial = new THREE.MeshBasicMaterial({ color: race.theme.id === 'night' ? '#d6e4ff' : '#ffe8b8', fog: false });
      this.sun = new THREE.Mesh(new THREE.SphereGeometry(race.theme.id === 'night' ? 24 : 40, 24, 16), sunMaterial); this.world.add(this.sun);
      this.worldMaterials.push(sunMaterial); this.worldGeometries.push(this.sun.geometry);
    }
    build(race) {
      if (this.world) {
        this.scene.remove(this.world); this.worldGeometries.forEach(geometry => geometry.dispose()); this.worldMaterials.forEach(material => material.dispose()); this.worldTextures.forEach(texture => texture.dispose());
        this.world.traverse(object => { if (object.isInstancedMesh) object.dispose(); });
      }
      this.world = new THREE.Group(); this.scene.add(this.world); this.worldGeometries = []; this.worldMaterials = []; this.worldTextures = []; this.jerseyTextures = new Map(); this.pickupLabelTextures = new Map();
      this.route = new Route(race.segments); this.lastRace = race;
      this.scene.fog = new THREE.Fog(race.theme.fog, 350, 1500);
      this.gpu.toneMappingExposure = race.theme.id === 'night' ? 1.25 : 1.12;
      this.hemisphere.intensity = race.theme.id === 'night' ? 1.2 : 2;
      this.sunlight.intensity = race.theme.id === 'night' ? 1.2 : 2.7; this.sunlight.color.set(race.theme.id === 'night' ? '#aebdff' : '#ffe1c1');
      this.buildCity(race); this.buildSky(race); this.buildWeather(race);
      this.player = this.helicopter('#d9ff43', false, true); this.healthBars(this.player); this.world.add(this.player.root);
      this.riders = race.riders.map(aircraft => { const model = this.helicopter(aircraft.color, false, false, aircraft.id); this.nameplate(model, aircraft); this.world.add(model.root); return model; });
      this.police = this.helicopter('#e0e9f5', true, false); this.nameplate(this.police, race.police); this.world.add(this.police.root);
      this.trafficModels = race.traffic.map(vehicle => { const model = this.trafficModel(vehicle); this.world.add(model); return model; });
      this.pickupModels = race.pickups.map(pickup => { const model = this.pickupModel(pickup); this.world.add(model); return model; });
      this.headlight = new THREE.SpotLight('#c3e8ff', race.theme.id === 'night' ? 180 : 0, 120, .4, .6, 1);
      this.player.root.add(this.headlight, this.headlight.target); this.headlight.position.set(0, -.2, -1.7); this.headlight.target.position.set(0, -8, -70);
      this.boostLight = new THREE.PointLight('#8bceff', 0, 8, 1.5); this.boostLight.position.set(0, 1, 1.4); this.player.root.add(this.boostLight);
    }
    healthSegment(sprite, start, end) {
      const width = Math.max(0, end - start) / RR.MAX_HEALTH;
      sprite.scale.x = 2.8 * width;
      if (sprite.center) sprite.center.x = width > 0 ? (.5 - start / RR.MAX_HEALTH) / width : .5;
    }
    damageTint(model, tint) {
      if (!this.damageColor) this.damageColor = new THREE.Color('#ff344f');
      for (const entry of model.damageMaterials || []) {
        entry.material.color.copy(entry.color).lerp(this.damageColor, tint);
        if (entry.emissive) {
          entry.material.emissive.copy(entry.emissive).lerp(this.damageColor, tint);
          entry.material.emissiveIntensity = entry.intensity + tint * .8;
        }
      }
    }
    placeAircraft(model, entity, race, player) {
      const difference = RR.loopDelta(entity.distance - race.distance, race.length); model.root.visible = player || difference > -100 && difference < 1000;
      if (!model.root.visible) return;
      const pose = this.demo ? this.route.at(entity.distance, entity.x) : RR.aircraftPose(this.route.nodes, entity); const downTime = player ? entity.respawnTimer : entity.down; const down = downTime > 0;
      model.root.position.set(pose.x, pose.y + entity.altitude - (down ? (RR.RESPAWN_SECONDS - Math.min(RR.RESPAWN_SECONDS, downTime)) * 18 : 0), pose.z);
      model.root.rotation.y = -pose.heading;
      model.body.rotation.set(player ? entity.pitch || 0 : -.04, 0, down ? .7 : player ? -entity.lean * .18 : 0);
      model.body.position.y = 0; model.body.visible = !player || this.cameraMode !== 2 || this.demo;
      const feedback = RR.healthFeedback(entity, race.totalTime, !!this.reducedMotion?.matches);
      this.damageTint(model, feedback.tint);
      model.rotor.rotation.y = race.totalTime * 18; model.tailRotor.rotation.x = race.totalTime * 28;
      const elapsed = race.totalTime - entity.attackStartedAt;
      const strength = !down && entity.attackStartedAt >= 0 && elapsed >= .09 && elapsed < ELBOW_DURATION ? Math.sin(Math.PI / 2 * (elapsed <= ELBOW_HIT_TIME ? (elapsed - .09) / (ELBOW_HIT_TIME - .09) : (ELBOW_DURATION - elapsed) / (ELBOW_DURATION - ELBOW_HIT_TIME))) : 0;
      if (model.pilot) this.poseCrew(model.pilot, strength, player ? entity.attackSide : entity.side);
      model.flames.forEach(flame => { flame.visible = player && race.boosting; });
      model.sirens.forEach((siren, index) => { siren.visible = Math.floor(race.totalTime * 9) % 2 === index; });
      if (model.label) {
        model.label.visible = !down && Math.abs(difference) < 170;
        model.label.material.color.set('#ffffff');
      }
      if (model.healthBar) {
        const visible = Math.abs(difference) < 170 && (!down || feedback.opacity > 0) && (!player || this.cameraMode !== 2 || !!this.demo);
        model.healthBar.visible = visible && feedback.health > 0;
        this.healthSegment(model.healthBar, 0, feedback.health);
        if (model.healthLoss) {
          model.healthBackdrop.visible = visible;
          model.healthLoss.visible = visible && feedback.trailHealth > feedback.health;
          model.healthLoss.material.opacity = feedback.opacity;
          this.healthSegment(model.healthLoss, feedback.health, feedback.trailHealth);
        }
      }
    }
    render(race, demo, alpha = 1, previous = null) {
      this.demo = demo; if (this.lastRace !== race) this.build(race); if (!demo) race = RRMotion.sample(race, previous, alpha);
      this.placeAircraft(this.player, race, race, true); race.riders.forEach((aircraft, index) => this.placeAircraft(this.riders[index], aircraft, race, false)); this.placeAircraft(this.police, race.police, race, false);
      (this.trafficModels || []).forEach((model, index) => { if (race.traffic[index]) this.placeTraffic(model, race.traffic[index], race); });
      (this.pickupModels || []).forEach((model, index) => { if (race.pickups[index]) this.placePickup(model, race.pickups[index], race); });
      const pose = demo ? this.route.at(race.distance, race.x) : RR.aircraftPose(this.route.nodes, race); const mode = demo ? -1 : this.cameraMode;
      const distance = mode === -1 ? 16 : mode === 1 ? 11 : mode === 2 ? -1.3 : 13.5;
      const height = mode === -1 ? 5 : mode === 1 ? 2.7 : mode === 2 ? .55 : 4.5;
      const lateral = mode === -1 ? 7 : mode === 1 ? 5 : 0;
      this.cameraPosition.set(pose.x - pose.forwardX * distance + Math.cos(pose.heading) * lateral, race.altitude + height, pose.z - pose.forwardZ * distance + Math.sin(pose.heading) * lateral);
      this.cameraTarget.set(pose.x + pose.forwardX * 24, race.altitude + (mode === 2 ? .55 : .7), pose.z + pose.forwardZ * 24);
      this.camera.position.copy(this.cameraPosition); this.camera.lookAt(this.cameraTarget);
      const fov = mode === 2 ? 74 : 62; if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      this.sunlight.position.set(pose.x - 45, race.altitude + 100, pose.z + 60); this.sunlight.target.position.set(pose.x, race.altitude - 20, pose.z - 25);
      this.sky.position.copy(this.camera.position); this.sun.position.set(pose.x + 850, race.altitude + (race.theme.id === 'night' ? 450 : 230), pose.z - 1600);
      this.boostLight.intensity = race.boosting ? 7 : 0; this.applyWeather(race); this.gpu.render(this.scene, this.camera);
    }
  }
  window.RRRenderer = Renderer3D;
})();
