(() => {
  'use strict';
  let C = Colony.forMap(), { W, H } = C;
  const { DAY } = Colony;
  const Battle = window.ColonyCombat;
  const illustration = window.ColonyIllustration;
  const T = 24, MARGIN = 12 * T;
  let WIDTH = W * T, HEIGHT = H * T;
  function setMap(engine) {
    if (C === engine) return;
    C = engine;
    ({ W, H } = C);
    WIDTH = W * T; HEIGHT = H * T;
    groundBounds = null;
    terrainChunks.clear();
    chunkState = null;
    invalidateTerrain();
  }
  const OVERHANG = 24, SIDE = 5;
  const ground = {};
  const dryOnly = [false], snowOnly = [true], freezing = [false,true], thawing = [true,false];
  const terrainLayers = cover => cover === 0 ? dryOnly : cover === 1 ? snowOnly : cover < .5 ? freezing : thawing;
  // The cache holds only the endpoints. Alpha changes do not repaint a tile.
  function drawTerrainPair(g, layers, cover, x, y, w, h) {
    const dry = layers.false?.surface, snow = layers.true?.surface;
    g.drawImage(dry ?? snow, x,y,w,h);
    if (dry && snow && cover > 0) {
      // Draw the snow behind gaps in the opaque ground. This costs one
      // repeating mask instead of another full-size surface per visible chunk.
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = illustration.snowPattern(cover);
      g.fillRect(x,y,w,h);
      g.globalCompositeOperation = 'destination-over';
      g.drawImage(snow, x,y,w,h);
      g.restore();
    }
  }
  let activeTileset = 'story';
  // The game uses one illustrated atlas with three ground palettes. Keep the
  // original pixel and ink render modes available to standalone map previews.
  const illustrated = mode => mode === 'story' || mode === 'valley' || mode === 'twilight';
  const story = () => illustrated(activeTileset);
  const cool = mode => mode === 'ink' || mode === 'twilight';
  const inkEdge = '#201c1c';
  const contour = '#241b16';
  const paperLight = '#efdcb0';
  const castShadow = '#29243b42', contactShadow = '#251e245f';
  const rect = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const poly = (g, color, x, y, points) => {
    g.fillStyle = color; g.beginPath();
    points.forEach(([dx, dy], i) => i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy));
    g.closePath(); g.fill();
  };
  function noise(i) { return ((Math.imul(i ^ 24717, 1327217885) ^ (i << 16)) >>> 0) / 4294967296; }
  const grass = ['#7b8058', '#8e9066', '#6c7553'];
  const frostedGrass = ['#a1aaa5', '#bbc2b3', '#879998'];
  const paths = ['#a78660', '#bb9c70', '#917351'];
  const water = ['#45696b', '#537b77', '#35565e'];
  const wet = type => type === 'water' || type === 'pond' || type === 'fishing' || type === 'bridge' || type === 'wreck';
  const waterSurface = tile => wet(tile?.type) || !!tile?.platformWater || tile?.type === 'platform';
  const track = type => type === 'path' || type === 'bridge' || type === 'wreck';
  const biomes = {
    meadow: ['#78885e', '#88966a', '#6e7c56'],
    marsh: ['#607866', '#728471', '#566f62'],
    ridge: ['#847c6b', '#989078', '#777460'],
    heath: ['#7d7e59', '#8c8463', '#707657'],
    birch: ['#808665', '#939074', '#747c62'],
    amber: ['#96805b', '#a38b64', '#877454'],
    springbank: ['#638479', '#78988c', '#607f77'],
    slate: ['#727782', '#8a8a8d', '#7a7a86'],
    willow: ['#628479', '#799386', '#6b8876'],
    pinewood: ['#526856', '#667a62', '#57735d'],
    upland: ['#83875b', '#969772', '#777f5c']
  };
  const valleyPalettes = { ...biomes, grass, frost: frostedGrass, path: paths, water };
  const inkPalettes = {
    grass: ['#717a65', '#818976', '#62705e'],
    frost: ['#a1aebc', '#b5c1ca', '#94a6b9'],
    path: ['#a78673', '#91715f', '#b69481'],
    water: ['#3a526a', '#4d6978', '#4a6276'],
    birch: ['#84916f', '#949e72', '#849075'],
    amber: ['#997f65', '#aa9273', '#978166'],
    ridge: ['#938678', '#8d8376', '#847f75'],
    heath: ['#938a72', '#88846e', '#8e8d75'],
    meadow: ['#829464', '#929d70', '#8da47b'],
    marsh: ['#688873', '#789478', '#6b887b'],
    springbank: ['#68928e', '#719998', '#82a099'],
    slate: ['#828499', '#7a8196', '#8d8a9c'],
    willow: ['#639087', '#719d91', '#7b9d93'],
    pinewood: ['#536f61', '#647d69', '#697f69'],
    upland: ['#95a178', '#a2a780', '#9eaa85']
  };
  const shadeSteps = 24;
  const mix = (a, b, f) => a + (b - a) * f;
  function shadeRamps(palette) {
    return Object.fromEntries(Object.entries(palette).map(([biome, colors]) => {
      const values = colors.map(color => parseInt(color.slice(1), 16)).sort((a, b) => {
        const light = value => (value >> 16) * .21 + (value >> 8 & 255) * .72 + (value & 255) * .07;
        return light(a) - light(b);
      });
      return [biome, Array.from({ length: shadeSteps + 1 }, (_, i) => {
        const step = i / shadeSteps * (values.length - 1);
        const a = values[Math.floor(step)], b = values[Math.ceil(step)];
        const rgb = [16, 8, 0].map(shift => Math.round(mix(a >> shift & 255, b >> shift & 255, step % 1)));
        return 'rgb(' + rgb.join(',') + ')';
      })];
    }));
  }
  const storyPalettes = {
    grass: ['#689b5c', '#a8c873', '#387468'],
    frost: ['#b2ccdc', '#f1f0dc', '#839fc0'],
    path: ['#c5955b', '#e7bf7f', '#a57247'],
    water: ['#24778a', '#369d9c', '#21496e'],
    meadow: ['#77ab5f', '#b6cf72', '#39846a'],
    marsh: ['#579673', '#88bd70', '#3b796e'],
    ridge: ['#aa956d', '#c6b881', '#717958'],
    heath: ['#a7a154', '#cfc267', '#778749'],
    birch: ['#a1ae5e', '#d2c86e', '#6c935b'],
    amber: ['#c09650', '#e2b155', '#9d7045'],
    springbank: ['#58a675', '#a0c96b', '#398477'],
    slate: ['#797e87', '#afb29c', '#585e71'],
    willow: ['#5b9c6e', '#9abd6b', '#387f68'],
    pinewood: ['#538459', '#87ad5e', '#306464'],
    upland: ['#819d62', '#b5c478', '#507e5d']
  };
  const valleyRamps = shadeRamps(valleyPalettes), inkRamps = shadeRamps(inkPalettes), storyRamps = shadeRamps(storyPalettes);
  const terrainRamps = ink => ink ? inkRamps : activeTileset === 'story' ? storyRamps : valleyRamps;
  const groundGrain = document.createElement('canvas');
  groundGrain.width = groundGrain.height = 97;
  const grainBrush = groundGrain.getContext('2d');
  let grainSeed = 827021;
  const grainSample = () => {
    grainSeed = (Math.imul(grainSeed, 1664525) + 1013904223) >>> 0;
    return grainSeed / 4294967296;
  };
  for (let i = 0; i < 1780; i++) {
    const light = grainSample() > .54;
    const x = grainSample() * groundGrain.width, y = grainSample() * groundGrain.height;
    rect(grainBrush, light ? '#f5dcad38' : '#33261b34', x, y, .44 + grainSample() * .95, .35 + grainSample() * .65);
  }
  const groundHatch = document.createElement('canvas');
  groundHatch.width = groundHatch.height = 144;
  const groundPen = groundHatch.getContext('2d');
  groundPen.lineCap = 'round';
  groundPen.lineWidth = .58;
  for (let i = 0; i < 29; i++) {
    const x = 6 + grainSample() * 127, y = 6 + grainSample() * 126;
    const length = 2 + grainSample() * 8;
    groundPen.strokeStyle = i % 3 ? '#2b261c38' : '#e1c99a51';
    groundPen.beginPath();
    for (let j = 0; j < 2 + (i % 3); j++) {
      groundPen.moveTo(x + j * 2.1, y + j * .7);
      groundPen.quadraticCurveTo(x + j * 2.1 + length * .35, y - length * .12, x + j * 2.1 + length, y - length * .6);
    }
    groundPen.stroke();
  }
  const groundHatchPatterns = new WeakMap();
  const grainPatterns = new WeakMap();
  const waterPatterns = new WeakMap();
  const waterTexture = document.createElement('canvas');
  waterTexture.width = waterTexture.height = T * 8;
  const waterBrush = waterTexture.getContext('2d');
  const waterPixels = waterBrush.createImageData(waterTexture.width, waterTexture.height);
  const reflectionColor = [166, 186, 168], depthColor = [26, 34, 48];
  for (let y = 0; y < waterTexture.height; y++) for (let x = 0; x < waterTexture.width; x++) {
    const u = x * 2 * Math.PI / waterTexture.width, v = y * 2 * Math.PI / waterTexture.height;
    const wave = Math.sin(4 * u + 7 * v + 1.7 * Math.sin(3 * u - 2 * v));
    const swell = Math.sin(2 * u - 3 * v + Math.cos(u + 3 * v));
    const current = Math.cos(7 * u - 6 * v + 1.5 * Math.sin(5 * v + u));
    const tone = .45 * swell + .3 * wave + .25 * current;
    const reflection = Math.max(0, .35 - Math.abs(wave - current)) * Math.max(0, swell + .32);
    const offset = (y * waterTexture.width + x) * 4;
    waterPixels.data.set(tone > 0 ? reflectionColor : depthColor, offset);
    waterPixels.data[offset + 3] = 55 * Math.abs(tone) + 50 * reflection;
  }
  waterBrush.putImageData(waterPixels, 0, 0);
  function drawWaterTexture(g, x, y) {
    let pattern = waterPatterns.get(g);
    if (!pattern) {
      pattern = g.createPattern(waterTexture, 'repeat');
      waterPatterns.set(g, pattern);
    }
    if (pattern) rect(g, pattern, x, y, T, T);
  }
  function drawGroundGrain(g, x, y) {
    let pattern = grainPatterns.get(g);
    if (!pattern) {
      pattern = g.createPattern(groundGrain, 'repeat');
      grainPatterns.set(g, pattern);
    }
    if (pattern) rect(g, pattern, x, y, T, T);
  }
  function groundShade(col, row, seed) {
    const spacing = 7, x = Math.floor(col / spacing), y = Math.floor(row / spacing);
    const smooth = f => f * f * (3 - 2 * f);
    const fx = smooth(col / spacing - x), fy = smooth(row / spacing - y);
    const at = (dx, dy) => noise(seed ^ Math.imul(x + dx, 374761393) ^ Math.imul(y + dy, 668265263));
    return Math.round(mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fy) * shadeSteps);
  }
  const groundTuft = new Path2D('M-3 1Q-4-2-7-5Q-3-5-1 0Q-2-4-1-8Q1-6 1-1Q2-5 5-6Q5-3 2 1Q5-2 7-1Q5 1 3 2Z');
  const tuftVeins = new Path2D('M-.5 1Q-1-3-.8-5M1.3 1 3.8-4M2 3l2.4-.7');
  const groundFern = new Path2D('M-4 3Q-3-3 3-5M-3 0L-5-3M-3 0 1 0M-1-2V-5M-1-2 3-2M1-4 4-4');
  const groundLitter = new Path2D('M-6 2Q-4-1-1 0L-3 2ZM0-2Q3-5 5-3L2-1ZM2 4 5 2 7 3Z');
  function groundCover(g, x, y, key, biome, shade, ink) {
    const scatter = story() ? illustration.sample : noise;
    const roll = scatter(key + 412);
    if (roll > (story() ? .23 : .38)) return;
    const px = x + 6 + scatter(key + 413) * 12, py = y + 6 + scatter(key + 419) * 12;
    g.save();
    g.translate(px, py);
    g.rotate((scatter(key + 431) - .5) * .53);
    g.scale(scatter(key + 429) < .5 ? -.87 : .87, .65 + scatter(key + 428) * .46);
    if (roll < .19) inkShape(g, groundLitter, shade < 10 ? '#52654445' : '#dbca8050', null);
    else {
      inkOval(g, '#3a372825', 0, 1, 4.2, 1.6);
      if (biome === 'pinewood' || biome === 'willow') inkShape(g, groundFern, null, '#b9b38965');
      else {
        g.scale(.83, .78);
        inkShape(g, groundTuft, shade > 12 ? '#c1c97292' : '#648754a0', '#536b505b');
        inkShape(g, tuftVeins, null, '#d7d99878');
      }
    }
    g.restore();
  }
  function terrainMarks(g, x, y, key, isWater, snow) {
    if (!isWater) drawGroundGrain(g, x, y);
    if (noise(key + 241) > (isWater ? .75 : .51)) return;
    g.lineWidth = .6;
    g.lineCap = 'round';
    g.strokeStyle = isWater ? '#cad4bf64' : (snow ? '#f7eed484' : '#30251d59');
    g.beginPath();
    for (let i = 0; i < (isWater ? 3 : 4); i++) {
      const roll = key + i * 73;
      const px = x + 2 + noise(roll) * 17, py = y + 3 + noise(roll + 8) * 15;
      g.moveTo(px - (isWater ? 2 : 0), py);
      g.quadraticCurveTo(px + 1, py - (isWater ? 1.1 : 1.7), px + (isWater ? 4 : 2.1), py - (isWater ? .3 : 2.8));
      if (!isWater && i < 2) {
        g.moveTo(px + 1.7, py + .65);
        g.lineTo(px + 4, py - 1.7);
      }
    }
    g.stroke();
    if (!isWater && !snow && noise(key + 99) < .28) {
      const px = x + 5 + noise(key + 100) * 11, py = y + 9 + noise(key + 105) * 10;
      g.strokeStyle = '#343e2d92';
      g.beginPath(); g.moveTo(px - 2, py - 2); g.quadraticCurveTo(px - .5, py - 2, px, py);
      g.quadraticCurveTo(px + .1, py - 4, px + 3, py - 5);
      g.moveTo(px, py); g.quadraticCurveTo(px + 1.8, py - 1.6, px + 3, py - 1);
      g.stroke();
    }
  }
  const inkShapes = {
    cliff: new Path2D('M-12 7 L-13 -1 L-9 -9 L-7 -17 L3 -13 L10 -15 L14 -5 L13 7 L5 9 L-5 8Z'),
    strata: new Path2D('M-12 2 L-8 -2 L6 -1 L12 -5 M-11 5 L-4 3 L5 4 L12 0 M-8 -7 L0 -10 L7 -7 L10 -10'),
    rock: new Path2D('M-10 4 L-11 0 L-8 -7 L1 -10 L8 -6 L11 0 L7 5 L-5 7Z'),
    cracks: new Path2D('M-8 -6 L-3 -1 L2 -4 L4 -2 L8 -5 M-3 -1 L-5 6 M4 -2 L7 3 M-8 2 L-7 4'),
    rockLight: new Path2D('M-10-1-8-6 1-9 7-6 4-3 1-5-3-1-7-4Z'),
    rockShade: new Path2D('M-10 3-7 2-4 3-4 6ZM-4 6-2 1 4-2 7 1 10 0 7 4Z'),
    cabin: new Path2D('M-11-6 3-7 11-5 10 5 5 9-11 7-10 3Z'),
    cabinSide: new Path2D('M4-6 11-5 10 5 5 9 4 4Z'),
    roofHatch: new Path2D('M-11-7Q-3-7 3-8l7 2M-8-12Q-2-13 4-13l3 2M-5-17l8-.6M-10-8l5-5m0 5 4-4m2 3 3-4m3 2 3 4M-8-1l6 .5m8-1 3-.8M-8 4l4 .5m9 2 4-1.6'),
    roof: new Path2D('M-15-4Q-9-12-6-20L2-21Q8-15 14-5L11-4 7-5 4-4 1-6-6-4-10-5Z'),
    roofBreak: new Path2D('M2 -14 L1 -11 L5 -10 L5 -6'),
    field: new Path2D('M-11 5L-10 0-11-3-8-6-4-7-2-6 2-7 5-6 8-7 11-4 10-1 11 3 9 6 6 6 3 7-1 6-5 7-8 6Z'),
    furrows: new Path2D('M-7-5Q-5-2-8 5m5-10q2 3-1 10m5-10q2 4-1 10m5-10q2 4-1 10m5-9q1 3-.8 7'),
    turnedSoil: new Path2D('M-8-3l1-.8m-2 4 1-.7m-1 3 1-.7m4-6 1-1m-2 5 1-1m0 4 1-.7m4-8 .8-.4m-.9 4 1.1-.6m-2 4 1-.9m4-6 1-.5m-2 4 1-.4'),
    wheatStalk: new Path2D('M0 5Q0 0-1-5M0 3Q2 1 3 1M0 1Q-2 0-3-2'),
    wheatHead: new Path2D('M-1-1Q-4-3-2-6Q1-6 1-3Q0 0-1-1Z'),
    goat: new Path2D('M-11-6-14-10-9-9Q-6-12 0-10L4-9 6-13 9-13 11-10 14-9 13-6 10-5 9-.5 7-3 5-2 2-1 0-2-4 0-7-.7-8-3Z'),
    goatCoat: new Path2D('M-10-6Q-6-10-2-9L2-8 5-9 7-8 5-6 0-7-3-5-5-6-8-4Z'),
    boar: new Path2D('M-13-3Q-14-8-9-11L-8-13-6-11-4-14-2-12 1-14 3-11 5-12 6-8 8-10 9-6 14-6 14-2 10 .2 6-.6 3 2-5 1-9 0Z'),
    boarCoat: new Path2D('M-9-6Q-8-10 0-10L4-7 3-5Q0-7-3-5L-5-6-7-4Z'),
    wolf: new Path2D('M-17 1Q-13-1-12-5Q-9-10-4-9L-1-10 2-10 4-13 6-16 8-12 11-15 12-9 15-7 17-6 16-3 13-2 9-3 7 0 5-2 2 0-1-1-3 .2-6-1-9-1Q-14 4-17 1Z'),
    wolfRuff: new Path2D('M-8-6Q-3-9 1-7L5-10 8-8 7-5 3-5 4-3 0-3-4-2Z'),
    deer: new Path2D('M-11-6-13-10-9-9Q-7-12-2-10L3-9Q4-11 5-16L4-18 7-17 9-18 11-16 15-15 14-12 10-12Q10-6 6-2L-5-1-8-3Z'),
    deerBib: new Path2D('M5-9 7-13 9-12 8-8 8-5 5-4 3-4Q5-6 5-9Z'),
    rabbit: new Path2D('M-8 1Q-12 .5-10-2.7L-8-3.1Q-6-9.2-1-6.8L1-6Q-.8-14.3 1.8-16Q4-16.2 4-9.2Q5-15.5 7-15.9Q9-14.6 6.3-7.3Q10-6.5 10.1-3.5L8.7-2 8.9.9 5.2 1.8 2.2 .9Q-3.4 3.4-8 1Z'),
    rabbitEar: new Path2D('M2-7.5Q.5-11.4 2.2-14.6Q3.4-14.6 3.2-10.2ZM5.2-8.8Q5.3-13 6.9-14.4Q7.1-12.7 5.2-8.8Z')
  };
  function inkShape(g, path, fill, outline = contour) {
    if (fill) { g.fillStyle = fill; g.fill(path); }
    if (outline) {
      g.strokeStyle = outline;
      g.lineWidth = 1.26;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.stroke(path);
    }
  }
  function inkOval(g, fill, x, y, rx, ry, outline = false) {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill; g.fill();
    if (outline) { g.strokeStyle = contour; g.lineWidth = .9; g.stroke(); }
  }
  const hatchPaper = document.createElement('canvas');
  hatchPaper.width = hatchPaper.height = 15;
  const hatchBrush = hatchPaper.getContext('2d');
  hatchBrush.strokeStyle = '#241a185d'; hatchBrush.lineWidth = .6; hatchBrush.lineCap = 'round';
  hatchBrush.stroke(new Path2D('M1 5l5-3m-4 5 5-2.6m-4 4.5 4-2.2m3-3.5 3-2.2m-5 10 5-3m-5 5 6-3M1 14l2-1m5-4 3 2.7m-1-3.4 3 2.1'));
  const hatchPatterns = new WeakMap();
  function inkMaterial(g, path, color, outline = contour) {
    inkShape(g, path, color, null);
    let pattern = hatchPatterns.get(g);
    if (!pattern) {
      pattern = g.createPattern(hatchPaper, 'repeat');
      hatchPatterns.set(g, pattern);
    }
    if (pattern) { g.fillStyle = pattern; g.fill(path); }
    if (outline) inkShape(g, path, null, outline);
  }
  function objectShadow(g, x, y, radius, depth) {
    inkOval(g, castShadow, x + radius * .22, y + depth * .2, radius, depth);
    inkOval(g, contactShadow, x, y, radius * .61, depth * .58);
  }
  function roundedPath(x, y, w, h, radius) {
    const p = new Path2D();
    p.moveTo(x + radius, y + radius * .15);
    p.quadraticCurveTo(x + w * .41, y - radius * .3, x + w - radius * .79, y);
    p.lineTo(x + w, y + radius * 1.1);
    p.quadraticCurveTo(x + w - radius * .32, y + h * .58, x + w, y + h - radius * .75);
    p.lineTo(x + w - radius * 1.2, y + h);
    p.quadraticCurveTo(x + w * .33, y + h - radius * .18, x + radius * .64, y + h);
    p.lineTo(x, y + h - radius);
    p.quadraticCurveTo(x + radius * .22, y + h * .34, x, y + radius * 1.15);
    p.closePath();
    return p;
  }
  const treeTones = {
    maple: ['#ad734c', '#d2a364', '#695049'],
    birch: ['#919565', '#c2bb79', '#596147'],
    alder: ['#70815d', '#a4ac73', '#45584d'],
    willow: ['#6c8363', '#a4af76', '#405a4c'],
    pine: ['#526f61', '#95a679', '#324e48'],
    spruce: ['#58725a', '#9fa87a', '#3c5347'],
    youngFir: ['#697d61', '#adb284', '#465b4d'],
    ink: ['#576c5e', '#919b78', '#394d47'],
    winter: ['#60786c', '#bacaba', '#3d5451'],
  };
  const forkedTrunk = new Path2D('M-7 1Q-3.1-1.6-2.6-4Q-2.1-7.9-2.7-11Q-3.8-14.9-8.3-18.2L-7.4-20Q-2.8-17.5-.8-14.2Q2.7-18.8 2.8-23L4.6-23.4Q5.3-20 1.8-13.6Q5.4-14.9 8.6-18.3L10-16.7Q5.2-11.9 1.2-10.2Q.1-6.3 1-3.2Q2.2-1.6 6.1 1L2 1.1-.1-.15-2.8 1.8Z');
  const forkedBark = new Path2D('M-5.3.8Q-1.4-1.8-1.35-6.3Q-.9-11.2-2.4-13.6Q-3.9-16.6-6.7-18.4Q-3.2-16.7-.7-12.5Q2.65-17 3.8-21.1Q3.5-17.7.5-11.3Q-.85-7.6-.4-4.1Q.1-1.7 2 .3L-.2-.75-2.8 1.45Z');
  const forkGrain = new Path2D('M-2.65-3.6l-.6 2.25M.25-9.2Q-1.2-7.4-.7-5.1M1.5-12.1l3.2-2.2M-3.8-15.15l2.2 2.65');
  const birchBars = new Path2D('M-2.4-6.1.25-6.8M-1.7-10.2.9-10.8M-3.2-13.6l1.5-.45M2.1-17.1l1.8-.9M-2.1-2.9l1.7.02');
  const bareBirch = new Path2D('M-7.5-17.7-12.2-20.1M-7.7-18.4-9.8-23.6-9.7-26M3.3-21.4 2.25-25 3.3-30M3.5-21.6 7.3-26.2 9.5-26.9M8.8-17.25 12.35-18.3 14.15-20.2M8.8-17.25 10-21l-.15-2.7');
  const coniferTrunk = new Path2D('M-5.9.9Q-2.7-1.65-2.25-4.4L-1.4-20.2 2-20.7.9-8.3 1.4-2.95 5.6.9 2.55 1.5-.3.1-3.1 1.6Z');
  const coniferBark = new Path2D('M-4.6.7-1.8-2.8-.8-15.4.45-15.2-.3-7.35-.35-3.4.4-.25-2.6 1.2Z');
  const coniferGrain = new Path2D('M-.1-5.8-.28-3.7.25-1.8M-2-2.6l-.65 1.25');
  const willowCurtains = new Path2D('M-4-27Q-10-25-11.8-21.1Q-13.6-18.2-12.8-14L-13.4-10.5Q-11.8-10.4-10.6-12.7L-10.8-9.8Q-8.6-10.1-7.4-14.6Q-7.2-18.2-4.4-20.4ZM5.2-28Q11.4-25.9 13-21.4Q14.3-16.9 12-11.5L10.8-9.7 10.65-13Q9.85-11.7 8.25-11.3L8.7-15.6Q8.1-18.2 5-20.5Z');
  const curtainStrands = new Path2D('M-10.35-21Q-12.25-18.3-11.75-14.6M-8.7-18.25Q-9.9-16.6-9.95-13.6M11.5-20.6Q13.25-17.4 11.6-14.1');
  const bentWillow = new Path2D('M-6.9.9Q-2.1-1.6-3.4-6.1Q-5.8-10.15-4.25-13.4Q-4.1-16.3-8.7-20.05L-7.1-21.3Q-3.85-19.35-2.45-17.35Q.55-21.3.6-25.05L2.65-24.65Q3.1-21.85.2-17.3Q4.35-19.35 7.85-19.5L8.4-17.45Q2.45-16.35-.05-13.4Q-2.3-10.7-.85-6.6Q.85-1.2 3.7.65L.8 1.65-2.5.1-4.45 1.65Z');
  const bentBark = new Path2D('M-5.5.7Q-1.8-1.3-2.4-6.3Q-4.9-10.1-2.85-13.6Q-.5-17.05 2.45-17.65Q-.2-15.55-1.45-12.8Q-3.05-9.2-1.85-6.7Q-.95-2.1.35.65L-2.15-.65Z');
  const bentGrain = new Path2D('M-1.55-3.85l.25 2.3m-1.65-6.7q-.8-2.15.8-4.3m-.4-4.1-1.65-2.2');
  const bentCurtain = new Path2D('M4.6-24.75Q13.1-24.9 14.1-19.2Q15.7-15.9 12.9-11.85L12.4-10.25 11.55-12.2 11.85-14.15Q10.4-12.5 9.6-12.5L9.95-15.45Q9.3-17.7 6.25-18.5Z');
  const bentStrands = new Path2D('M11.15-21.25Q13.85-18.15 12.7-15.4m-2.9-4q1.35 1.2 1.35 3.25');
  const treeCrowns = Object.fromEntries(Object.entries({
    willow: [
      'M-12.2-19.4Q-12.75-22.1-10.25-24L-10.9-24.65Q-8.85-27.1-6.3-26.9Q-6.1-29.1-2.2-29.6L-.85-30.5 1-29.8Q4.35-31.4 6.8-28.45Q10.4-28.2 11.6-25.4L11-25.05Q13.5-21.6 11.75-17.3L10.2-15.15 10.25-17.4Q9.2-15.45 7.35-15Q7.9-17 7.55-19.75Q6.3-18.15 4.9-18.65Q4.8-15.75 2.6-14.1L2.65-16.6 1.55-15.8Q.65-18.4 1.2-20.35Q-.45-18.55-2.3-19.85Q-3.45-17.7-3.95-14.3L-5.4-12.35-5.85-14.5Q-7.15-12.1-8.95-12.2Q-8.3-14.5-8.45-17.6L-10.65-15.45-10.35-18.35Z',
      'M-12-19.7Q-8.9-18.85-6.55-23.1Q-7.35-19.65-6.35-18.5Q-4.4-19.3-2.2-22.75Q-1.25-20.6 1.4-21.6Q2.15-23.1 2.2-24.9Q4.1-21.9 3.55-19Q6.7-20.35 7.25-23.4Q8.35-21.95 8.1-19.4Q11.2-21.2 10.45-24.85Q14.7-21.55 11-13.8L7.1-14.15 3.9-17.1 2.35-13.1-1.55-17.3-3.75-13-9.7-11.5-9.15-16Z',
      'M-10.25-22.7Q-8.65-25-6.45-24.65Q-5.75-27.5-2.75-27.8L-1.35-28.95.6-28.05Q-2.8-26.45-3.4-24.7L-4.75-25.1Q-7.55-22.85-8.2-20.9Q-8.25-22.2-7.7-23.45ZM1.85-28.65Q4.65-29.8 6.05-27.25Q8.55-27.1 9.55-24.8Q7.2-26 5.45-25.7Q4.35-27.8 1.85-28.65Z',
      'M-8.8-23.2q-1.3 1.55-1.5 3.8m5.1-4.55q-1.75 2.95-1.7 5.55m-.45 1.45-.25 1.9m6.8-11.15q-1.6 1.6-1.85 3.25m5.65-4.35q1.5 1.45 1.75 3.55m.1 1.3-.35 1.6m3.45-5.15q1.9 1.1 2.15 3.65m.15 1.3-.5 1.75',
    ],
    bentWillow: [
      'M-12.65-18.55Q-13-22.15-10.4-24.05L-10.95-24.65Q-8.8-26.8-6.15-26.2Q-4.45-29.1-1.65-28.2Q.25-30.5 3.65-28.4Q6.2-29.05 7.45-26.6Q10.85-27 12.1-24.3L11.15-24.2Q14.1-21.45 12.05-18.45L10-16.1 10.2-18.25Q8.95-16.7 7.45-16.75Q8.25-18.6 7.6-20.25Q6.6-18.65 4.65-19Q4.65-16.45 2.2-14.45L2-16.95.35-16.1Q-.4-18.45.15-20.75Q-1.3-19.05-3.1-20.05Q-3.55-18.15-5.55-17.15L-6.25-18.75Q-8.35-15.8-10.15-15.25L-9.8-18.1-11.65-17.05Z',
      'M-13.3-20.65Q-11.15-19.35-8.5-23.05Q-9.8-20.2-8.3-19.65Q-6.6-19.85-4.2-22.85Q-3.15-21.95-1.6-22.2Q.65-23.1.9-25.35Q2.6-23.95 2.45-20.95Q5.25-21.2 6.55-24.1Q8.3-23.15 8.65-21.8Q10.65-22.15 10.7-24.3L13.5-22.25 12.75-16-2.8-13.45-11.5-14.25Z',
      'M-10.75-22.2Q-9.5-24.9-6.4-24.4Q-5.2-27.05-2.1-26.95Q-4.95-25.55-5.3-23.35Q-8.3-23.9-10.75-22.2ZM-.3-26.95Q1.5-29.05 3.63-27.15Q6.25-27.5 6.65-25.3Q4.8-26.25 3.35-25.65Q1.9-27.5-.3-26.95Z',
      'M-8.4-22.4q-1.6 1.2-1.9 3.1m3.35-2.55-1 1.7m5.05-5.3q-1.6 1.2-2.4 3.3m5.75-2.75q-1.3 1-1.7 2.25m5.35-3.1q1.25.65 1.65 2.05m.8 1.4-.25 1.5m2.8-3.05q1.45.9 1.9 2.35',
    ],
    alder: [
      'M-11.6-15.75Q-13.6-18.6-10.35-20.35Q-11.05-24.4-6.6-24.8Q-5.45-28.45-2.2-27.25Q.25-30.15 3.1-27.45Q7.1-28.2 8.35-24.05Q12.75-23.75 12.15-20Q14.45-17.85 11.7-15.9Q10.85-12.7 7.1-13.65Q5.5-11.15 2.4-12.8Q.6-11.1-2.5-12.95Q-6.6-11.65-7.8-14Q-11.4-13.45-11.6-15.75Z',
      'M-12.65-17.75Q-10.5-15.7-7.25-17.7Q-5.4-15.4-1.5-17.5Q.5-14.85 3.8-17.95Q6.65-17 7.25-20.9Q10.5-19.9 11.3-22L14.2-19.45 12.1-12.4-6.95-10.9Z',
      'M-10.2-20.6Q-9.2-23.85-6.25-23.35Q-5.2-26.65-2.2-25.9Q.2-28.45 2.65-26.1Q5.55-26.55 6.5-23.95Q4.45-25.05 2.8-24.25Q.4-26.15-1.9-23.9Q-4.8-24.95-6.15-21.45Q-8.35-22.3-10.2-20.6Z',
      'M-9.5-18.65l2.1-.8m1.15-2.3 2.6-1.05m.8 3.85 2.35-1m1.1-3.15 2.45-.3m1.75 1.85 2.2.55m.7 3.7 2.25-.8m-11.35 3.6 2.15-.2',
    ],
    birch: [
      'M-10.3-15.35Q-12.55-18.6-9.1-20.2Q-9.5-24-5.55-24.3Q-7-28.55-3.15-29.3Q-2.9-33.55.35-34.25Q2.05-33.7 2.8-30.95Q6.7-30.95 5.7-26.55Q8.6-26.45 8.2-23.95Q11.6-23.55 10.65-20.3Q13-18.7 10.65-16.35Q9.65-14.4 6.15-15.45Q4.4-12.7 1.45-15.1Q-.8-12.7-3.8-15.75Q-7.4-13.6-10.3-15.35Z',
      'M-11.65-16Q-8.3-15.9-6.8-19.65Q-4.25-17.8-2.3-20.2Q-.1-17.9 2.9-19.3Q5.65-18.85 6.2-22.05Q8.85-20.55 10.05-23.35L12.65-19.65 11.5-13.55-3.2-12Z',
      'M-3.8-27.2Q-4.2-29.05-1.9-28.85Q-2.15-32.05.2-32.7Q1.5-32 1.65-29.65Q4.4-29.8 4.55-27.35Q2.65-28.45 1.15-27.6Q.15-30.55-1.15-28.5Q-1.45-26.45-3.8-27.2ZM-9.65-19.15Q-10.05-21.9-6.55-22.2Q-4.85-23.85-2.95-22.45Q-5.05-22.9-5.55-20.85Q-8.35-21.35-9.65-19.15Z',
      'M-1.8-25.45l2.3-.7m1.05 2.3 1.85.45m3.8 1.55 1.75.75m-3.75 2-1.7-.65m-5.7 2.1-2.05-.85m-3.55 1.2 1.45-.55',
    ],
    maple: [
      'M-13.1-17.9Q-14.3-20.9-11.25-22.1L-11.9-23.35-8-24.65Q-8.55-28.35-4.7-28.35L-4.3-30.15-1.55-29.5.25-31.4 2.8-29.25Q6.7-29.85 8.15-25.65L10.55-25.85 10.85-24.15Q14.7-23.6 13.15-20.55Q15.2-17.45 11.75-15.9L11.15-14.25 7.4-14.75Q5.7-12.05 2.75-13.1L.5-11.7-2.15-13.6Q-6.35-11.85-8.05-14.8Q-11.95-14.4-13.1-17.9Z',
      'M-14.7-17.5Q-11.9-17.25-7.8-19.75Q-6.15-16.5-2.7-18.9Q-1.1-16.35 2.3-17.1Q3.25-18.9 3.05-21.65Q5.6-21.5 7.15-20.1Q9.8-20.85 10.4-24.25L14.8-20.55 14.55-13.5-10.45-11.4Z',
      'M-11.45-20.55Q-11.05-22.8-7.1-23.4Q-7-26.7-4.1-26.75L-2.45-28.4-1.3-27.55 0-29.35 2.5-27.55Q5.2-28.05 6.2-25.25Q4.9-26.45 2.45-25.4L.35-27-1.5-25.5Q-4.85-25.7-5.35-22.95Q-9.35-22.75-11.45-20.55Z',
      'M-9.2-20.45l2.45-.65m1.3-2.05 2.2-.95m1.1 3.95 2.3-.75m-.6-3.8 2.35.48m2.8 1.5 2.1.65m.8 4.15 2.3-1.05m-13.15 3.2 2.05.75',
    ],
    spruce: [
      'M-1.9-38.4Q.85-31.9 5.35-29.45L2.45-29.2Q5.9-24.25 9.3-22.95L5.5-22.45Q8.45-17.5 11.95-15.8L8.6-15.55Q12.25-11.7 12.8-10.9Q8.45-9.2 4.4-11L3.7-9.75-.25-11.3-2.25-9.85-5.6-11.15Q-9.9-9.7-12.8-11Q-9.45-13.3-7.4-16.25L-10.75-16.1Q-7.1-18.6-5.05-23.35L-8-23.25Q-4.55-26.3-3.2-30.45L-5.5-30.2Q-2.25-33.85-1.9-38.4Z',
      'M-1.65-35.3Q1.3-30.55 4.8-29.1L.1-29.8Q3.1-25.05 8.95-22.35L.1-23.75Q3.75-18.55 11.35-15.45L.55-17.3Q5.7-12.35 13.2-10.6L1.5-8.7-5-11.05Q-.75-12.3 1.5-14.1Q-2.9-13.75-5.95-15.3Q-1.2-16.3.4-19.95Q-2.3-19.5-4.8-21.35Q-1.4-22-.7-26.45Q-2-25.25-4-25.95Q-1.85-29.1-1.65-35.3Z',
      'M-1.85-35.05Q-2.2-31.7-4.25-30.1Q-2.1-30.4-1.55-31.45L1.5-30.65ZM-2.35-27.25Q-4.1-24.1-6.55-23.55Q-3-23.05-.85-25.75ZM-4-21.4Q-5.3-18.25-8.85-16.6Q-5.15-16.65-1.75-19.75ZM-5.1-14.9Q-6.25-12.55-10.65-11.35Q-6.25-11.05-2.45-13.75Z',
      'M-3-26.55l1.2-.8m-3.45 6.9 2.55-1.45m-3.95 7.5 3-1.35m6.1-4.05 2 .95m-3.6 4.9 2.6.9m2.7-.35 2.15 1.05',
    ],
    pine: [
      'M1.8-36.5Q3.1-33 2.9-30.55Q7.5-30.75 7.2-27.4L8.75-26.15Q5.7-24.85 2.2-25.15Q3.8-22.2 8.25-21.65Q12.3-21.35 11.6-18.6L12.95-17.25Q8.05-15.2 2.85-17.05Q3.15-14.25 6.15-13.85L8.9-11.8Q5.15-9.95 1.3-11.35Q-.25-10.1-3.05-10.95Q-6.4-8.65-12.9-10.85L-11.55-12.4Q-12.05-14.65-7.45-15.7Q-4.3-16.1-2.5-18.7Q-6.25-18.15-9.05-19.55L-7.85-20.6Q-8.35-23.65-3.85-24.05Q-.6-25.35.1-27.05Q-3-26.4-5.45-27.85L-4.4-29.15Q-4.35-31.35-1.05-31.7Q.9-33.2 1.8-36.5Z',
      'M-13.65-11.2Q-7.05-11.3-2.2-13.9Q.8-12.3 4.3-13.3L9.95-10.45 3.35-9.7ZM-10.45-20Q-3.35-19.55.4-23.4Q2.6-19.4 8.3-19.6Q11-19.4 11.75-20.15L13.45-17.15 7-15.9 2.75-17.15-.1-16.15ZM-6.8-28.25Q-.8-28.2 2.05-31.3Q3.75-28.1 7.1-28.05L9.45-25.85 2.95-24.65-4.55-26.15Z',
      'M-4.2-29.75Q-.5-30.6 1.45-33.45Q1-31.05.35-30.1Q-1.8-28.95-4.2-29.75ZM-7.15-21.45Q-5.1-23.25-2.85-23.15L-.4-24.55Q-.75-21.95-3.75-21.45ZM4.05-22Q7.4-21.8 9.55-20.65Q6.8-20.05 4.05-22ZM-10.65-13.25Q-8.4-15.4-4.7-15.3Q-5.6-13.9-7.15-13.45Z',
      'M-5.8-22.7l2.3-.55m7.1 3.75 2.25.65m1.65.2 1.95.05m-16.95 6 2.3-1.1m3.55 1.2 2.3.6m.1-15.7 2.4.15',
    ],
    youngFir: [
      'M1.6-27.65Q2.45-24.4 5.55-21.9L3.6-21.8Q4.95-18.1 8.8-15.6L6.45-15.1Q8.25-11.1 10.9-9.8Q8.65-8.5 5.55-9.2L5.6-7.8 2.15-8.8.25-7.45-2.05-8.65Q-5.55-7.2-9.55-8.3Q-8.7-10.75-6.2-13.6L-8.05-13.55Q-5.35-15.25-3.4-19.15L-5.2-18.9Q-.7-22.35 1.6-27.65Z',
      'M1.85-25.25Q3.65-20.35 5.25-20.55L.95-21.35Q1.95-17.75 8.15-15.2L1.35-15.95Q4.25-10.8 11.9-9.35L6.9-7.2-3.45-8.05Q-.1-9.65.65-12.1Q-1.55-11.5-4.55-12.95Q-1.15-14.75-.25-18.95Q-1.9-18.35-3.7-19.2Z',
      'M.8-24.85Q-.4-22.25-2.3-20.75Q-.35-20.9 1.1-22.35ZM-2.15-17.65Q-3.55-15.55-5.65-14.45Q-2.65-14.4-.35-17.25ZM-3.75-12.5Q-5.85-10.1-7.9-9.35Q-4.15-9.25-1.9-11.7Z',
      'M-2.4-18.55l1.25-1m-2.75 6.7 2.45-1.1m-4.35 4.2 2.75-.9m4.2-3.3 2.35 1m.55.65 2.15.85',
    ],
  }).map(([kind, shapes]) => [kind, shapes.map(shape => new Path2D(shape))]));
  const cabinDoor = new Path2D('M-6 7L-6 1Q-6-2-3-2Q0-2 0 1L0 8Z');
  const cabinWindow = new Path2D('M5-.4Q5.5-3 8-3L8.7 2 5.3 3Z');
  const cabinTimber = new Path2D('M-9-3l1 9m7-10-1 10m3-8 1 5m-11 3 2-1m6 2 2-1m2-7 1.5.1m3.3-1.9.4 4.3m-1.5-1.6 2.8-.6');
  const chimney = new Path2D('M6-12 6-21 8.7-22 11-21 10-12Z');
  const roofFlashing = new Path2D('M-13-5Q-8-8-4-9L3-10l5 2 4 3-6-1-2 1-3-2-7 2-4-1Z');
  const treeFootY = 21;
  const conifers = ['spruce', 'pine', 'youngFir'];
  const treeWidths = { spruce: 26, pine: 26, youngFir: 21, alder: 26, birch: 23, maple: 28, willow: 27, bentWillow: 29 };
  const treePrints = new Map(), berryPrints = new Map(), propPrints = new Map();
  function drawCachedSprite(g, prints, key, left, top, width, height, paint, density = 3) {
    let surface = prints.get(key);
    if (!surface) {
      surface = document.createElement('canvas');
      surface.width = width * density;
      surface.height = height * density;
      const brush = surface.getContext('2d');
      brush.setTransform(density, 0, 0, density, -left * density, -top * density);
      paint(brush);
      prints.set(key, surface);
    }
    g.drawImage(surface, left, top, width, height);
  }
  function treeKind(index, tile) {
    const { biome, variant = 0 } = tile;
    if (biome === 'birch') return 'birch';
    if (biome === 'amber') return 'maple';
    if (biome === 'willow') return noise(index * 47 + 92) > .53 ? 'bentWillow' : 'willow';
    if (biome === 'marsh' || biome === 'springbank' || biome === 'meadow' || biome === 'heath') {
      return variant % 3 === 1 ? 'birch' : 'alder';
    }
    if (biome === 'ridge' || biome === 'slate') return 'pine';
    return conifers[(variant + Math.floor(noise(index + 628) * 3)) % conifers.length];
  }
  const treeHeightScale = (index, kind) => .89 + noise(index * 29 + 121) * .23 +
    (kind === 'spruce' || kind === 'pine' ? .07 : 0);
  function drawTree(g, index, tile, snow, ink, sway = 0) {
    const kind = treeKind(index, tile);
    const growth = noise(index * 53 + 113);
    const width = .84 + growth * .23;
    const height = treeHeightScale(index, kind);
    // The illustrated variants already vary their branches. Keep the sunlit
    // shoulder on the same side of each tree, including its reflection.
    const facing = story() || noise(index * 83 + 309) > .5 ? 1 : -1;
    g.translate((noise(index * 67 + 103) - .5) * 3, 0);
    g.scale(width * facing, height);
    g.rotate((noise(index * 43 + 241) - .5) * .12);
    g.transform(1, 0, (sway + (growth - .5) * .15) * facing, 1, 0, 0);
    const variant = story() ? Math.floor(illustration.sample(index * 127 + 41) * 7) : 0;
    drawCachedSprite(g, treePrints, [activeTileset, kind, snow, variant].join(':'), -18, -41, 36, 45,
      brush => drawTreePlate(brush, kind, snow, ink, variant));
  }
  function drawTreePlate(g, kind, snow, ink, variant) {
    const conifer = conifers.includes(kind), birch = kind === 'birch';
    const bent = kind === 'bentWillow';
    const tone = bent ? 'willow' : kind;
    const [leaves, light, shade] = snow ? treeTones.winter : ink && conifer ? treeTones.ink : treeTones[tone];
    if (kind === 'willow') {
      inkMaterial(g, willowCurtains, shade, '#302d28');
      inkShape(g, curtainStrands, null, leaves);
    } else if (bent) {
      inkMaterial(g, bentCurtain, shade, '#302d28');
      inkShape(g, bentStrands, null, leaves);
    }

    if (snow && birch) {
      g.lineWidth = 2.5;
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = '#413632';
      g.stroke(bareBirch);
      g.lineWidth = 1.24;
      g.strokeStyle = '#a69a87';
      g.stroke(bareBirch);
    }
    const [trunk, bark, grain] = bent ? [bentWillow, bentBark, bentGrain] :
      conifer ? [coniferTrunk, coniferBark, coniferGrain] : [forkedTrunk, forkedBark, forkGrain];
    inkMaterial(g, trunk, birch ? '#bbb2a1' : '#906b52');
    inkShape(g, bark, birch ? '#e5d7b6' : '#cb9f70', null);
    inkShape(g, grain, null, '#604940');
    if (birch) {
      inkShape(g, birchBars, null, '#5e5147');
      if (snow) return;
    }

    if (story()) return illustration.canopy(g, kind, snow, variant);
    const [crown, shadows, highlights, marks] = treeCrowns[kind];
    g.save();
    inkMaterial(g, crown, leaves, null);
    g.clip(crown);
    inkShape(g, shadows, shade, null);
    inkShape(g, highlights, snow ? '#d6daca' : light, null);
    g.strokeStyle = light + 'a6';
    g.lineWidth = .73;
    g.lineCap = 'round';
    g.stroke(marks);
    g.restore();
    inkShape(g, crown, null, '#292a23');
  }
  function drawRock(g, type, biome, snow, index, ink) {
    if (story()) {
      objectShadow(g, 0, 6, 11, 3.2);
      if (type === 'rock' && biome !== 'slate') g.scale(.86, .8);
      const outline = veinBody(0);
      inkShape(g, outline, '#73768a', '#25243a');
      g.clip(outline);
      illustration.strata(g,index,0,snow,type,0);
      return;
    }
    const cliff = type === 'rock' && biome === 'slate';
    const ore = type === 'ironVein' || type === 'copperVein';
    g.scale(index % 2 ? -1 : 1, 1);
    if (type === 'rock' && !cliff) g.scale(.69 + .13 * noise(index), .68);
    objectShadow(g, 0, 7, 12.3, 3.2);
    const shape = cliff ? inkShapes.cliff : inkShapes.rock;
    {
      inkMaterial(g, shape, snow ? '#bac2b6' : cliff ? '#777984' : '#8c8c85');
      if (cliff) inkShape(g, inkShapes.strata, null, '#494656');
      else {
        inkShape(g, inkShapes.rockLight, snow ? '#d1d7cb' : '#aaa48f', null);
        inkShape(g, inkShapes.rockShade, '#51475085', null);
        inkShape(g, inkShapes.cracks, null, '#453f37b3');
      }
    }
    if (ore) drawOreFace(g, type === 'ironVein');
    inkShape(g, shape, null, inkEdge);
  }
  const wallLeft = 1, wallRight = 2, wallUp = 4, wallDown = 8;
  const veinTypes = new Set(['rock', 'boulder', 'ironVein', 'copperVein']);
  const veinSides = [[-1, 0, wallLeft], [1, 0, wallRight], [0, -1, wallUp], [0, 1, wallDown]];
  const veinCorners = [[1, -1, wallRight | wallUp], [1, 1, wallRight | wallDown],
    [-1, 1, wallLeft | wallDown], [-1, -1, wallLeft | wallUp]];
  function veinConnections(tiles, pos, type) {
    const col = pos % W, row = Math.floor(pos / W);
    return veinSides.reduce((mask, [dx, dy, bit]) => {
      const adjacent = neighbor(tiles, col + dx, row + dy)?.type;
      return mask | ((type ? adjacent === type : veinTypes.has(adjacent)) ? bit : 0);
    }, 0);
  }
  const veinBodies = new Map();
  function veinBody(mask) {
    if (veinBodies.has(mask)) return veinBodies.get(mask);
    const shape = new Path2D();
    const top = mask & wallUp ? [[-6,-14],[6,-14]] : [[-5,-8],[2,-9],[6,-7]];
    const right = mask & wallRight ? [[14,-6],[14,6]] : [[9,-4],[10,2],[8,6]];
    const bottom = mask & wallDown ? [[6,14],[-6,14]] : [[5,8],[-1,9],[-6,7]];
    const left = mask & wallLeft ? [[-14,6],[-14,-6]] : [[-8,5],[-10,1],[-8,-5]];
    const sides = [top, right, bottom, left];
    veinCorners.forEach(([dx, dy], i) => { if (mask & 16 << i) sides[i].push([14 * dx, 14 * dy]); });
    sides.flat().forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
    shape.closePath();
    veinBodies.set(mask, shape);
    return shape;
  }
  const veinFaces = new Path2D('M-14 2-9-3-7-2-4-5-1-4 3-8 7-6 14-10V-14H-14ZM-14 10-11 7-8 7-5 4-2 5 1 1 5 2 9-2 14-1V14H-14Z');
  const veinShadows = new Path2D('M-14 12-7 8-4 10-1 8 2 8 5 5 8 6 11 4 14 3V14H-14ZM-7-2-1-8 5-9 7-6 4-5 2-7-1-4ZM5 4 9 2 14 2 9 6 8 5Z');
  const veinHatching = new Path2D('M-12 0-7-3-3-2M-10 2-6 0M-8 5-4 3-1 3M-6 6-3 4M5-5 8-8M7-2 12-4M8 0 11-2M2 7 6 6M-2-8 1-10M-5-7l2-1m-2.8 2.4 1.5-.8m4 10 3-1.6m-2 3.2 2-1M8 9l2-1m-.5 2 3-1.4M-12 6l3-1m.2 5 2-1.2');
  const ironSeam = new Path2D('M-7 1-3-6-.2-4.9-3.1 1.8ZM0 2 3.9-5.8 7-5 4.4.4 5.3 2.8 2.7 5.2Z');
  const ironSeamGlint = new Path2D('M-6.3.8-3-5.4-1.6-4.9-4.2.3ZM1.2 1.9 4.1-5.1 5.7-4.8 3.5.8 2.6 3.7Z');
  const copperSeam = new Path2D('M-7 1Q-7-1-4-1.5L-2-4.8Q.2-6 2-3.5L4-3 6-1Q8.3 2 5 3.2L2 3 0 5-3 4-4 2.5Z');
  const copperSeamGlint = new Path2D('M-6 .1-3-1-1-4.1 0-4.2 1.1-2.7-1.5.4-4 1.7ZM1.8 1.2 4-1.4 5.1-.6 5.9 1.4 3.7 2Z');
  function drawOreFace(g, iron) {
    inkShape(g, iron ? ironSeam : copperSeam, iron ? '#649dc8' : '#e47337', iron ? '#3d5462' : '#714532');
    inkShape(g, iron ? ironSeamGlint : copperSeamGlint, iron ? '#ddf7ff' : '#ffda78', null);
    if (!iron) {
      inkOval(g, '#6d9c86', -2.2, 2.8, 1.5, .82);
      inkOval(g, '#8aab8a', 4.3, -3.4, 1.35, .76);
    }
  }
  const veinRimGlints = new Path2D('M-11-3-7-5-5-5M-4-7-2-8 1-7M3-6 7-7 10-5M-9 4-6 2-4 3M5 7 8 6 11 4');
  const boulderCrest = new Path2D('M-8 2-5-4-1-6 5-5 8 .1 4 5-3 5Z');
  const boulderPlanes = new Path2D('M-8 2-5-4-1-6 5-5 3.8-2-.7-1-3.1 3Z');
  const herbLeaves = new Path2D('M0 4Q-4 2-4-1Q-1-1 0 1Q0-3 3-4Q4.5-1 1 1Z');
  const herbStem = new Path2D('M0 4Q1 1 0-6');
  function drawHerbSprig(g, x, y, snow) {
    g.save();
    g.translate(x, y);
    inkShape(g, herbLeaves, snow ? '#9aab87' : '#829255', '#3b472d');
    inkShape(g, herbStem, null, '#b8bc7e');
    inkOval(g, '#a680a0', -1.35, -5.2, 1.5, 1.25, true);
    inkOval(g, '#c6a0ad', .45, -6.3, 1.65, 1.38, true);
    inkOval(g, '#dfc1af', .15, -6.65, .76, .64);
    g.restore();
  }
  function drawConnectedVein(g, x, y, tiles, pos, mask, snow, ink) {
    const col = pos % W, row = Math.floor(pos / W), tile = tiles[pos];
    const corners = veinCorners.reduce((bits, [dx, dy, sides], i) => {
      return (mask & sides) === sides && veinTypes.has(neighbor(tiles, col + dx, row + dy)?.type) ? bits | 16 << i : bits;
    }, 0);
    const shape = veinBody(mask | corners);
    g.save();
    g.beginPath(); g.rect(x, y, T, T); g.clip();
    g.translate(x + 12, y + 12);
    inkShape(g, shape, snow ? '#a4a8a4' : ink ? '#797478' : '#838182', inkEdge);
    g.clip(shape);
    if (story()) {
      const ore = tile.type === 'ironVein' || tile.type === 'copperVein';
      illustration.strata(g, pos, mask, snow, tile.type, ore ? veinConnections(tiles, pos, tile.type) : 0);
      g.restore();
      return;
    }
    g.save();
    g.scale(pos % 2 ? -1 : 1, 1);
    g.translate(0, noise(pos * 31 + 715) * 2 - 1);
    inkShape(g, veinFaces, snow ? '#d3d9d280' : '#c2b9ae49', null);
    inkShape(g, veinShadows, '#38323b63', null);
    g.strokeStyle = '#4d43468d';
    g.lineWidth = .55;
    g.stroke(veinHatching);
    g.strokeStyle = snow ? '#e5e3d1a5' : '#dac4a86b';
    g.lineWidth = .62;
    g.stroke(veinRimGlints);
    g.restore();
    if (tile.type === 'boulder') {
      inkMaterial(g, boulderCrest, snow ? '#9a9fa1' : '#696b70', '#554d54');
      inkShape(g, boulderPlanes, snow ? '#c1c7c0' : '#aca69e', null);
    }
    drawGroundGrain(g, -12, -12);
    if (tile.type === 'ironVein' || tile.type === 'copperVein') {
      const iron = tile.type === 'ironVein';
      const oreMask = veinConnections(tiles, pos, tile.type);
      const stripe = new Path2D('M-5 4-3 3-1-1 1.3-.1 3 .1 6-3');
      for (const [sideX, sideY, bit] of veinSides) {
        if (!(oreMask & bit)) continue;
        const dx = sideX * 13, dy = sideY * 13;
        stripe.moveTo(0, 0);
        const offset = (noise(pos * 29 + bit * 17) - .5) * 3.2;
        stripe.lineTo(dx * .38 + sideY * offset, dy * .38 + sideX * offset);
        stripe.lineTo(dx * .69, dy * .69);
        stripe.lineTo(dx, dy);
      }
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = iron ? '#435664' : '#764f3e';
      g.lineWidth = 3.8; g.stroke(stripe);
      g.strokeStyle = iron ? '#9ed3fa' : '#ed9353';
      g.lineWidth = 1.9; g.stroke(stripe);
      drawOreFace(g, iron);
    }
    g.restore();
  }
  const isCabin = type => type==='latrine' || type==='bathroom';
  function sprite(g, x, y, index, tile, snow, ink, crop = 'ripe', inField = false) {
    const type = tile.type;
    if (type === 'kitchen') { drawCookingStove(g, x, y, tile.rotation ?? 0, 1); return; }
    const cabin = isCabin(type);
    const miniature = cabin || story() && Object.hasOwn(illustration.landmarks, type);
    if (miniature || !['tree', 'boulder', 'rock', 'copperVein', 'ironVein', 'hut', 'damagedHut', 'plot', 'field', 'herbs'].includes(type)) {
      if (miniature) {
        g.save();
        g.translate(x + 12, y + 14);
        const top = cabin ? -36 : -25;
        drawCachedSprite(g, propPrints, type + (snow ? ':snow' : ''), -14, top, 28, 11-top,
          brush => illustration.miniature(brush, type, snow));
        g.restore();
      } else drawProp(g, x, y, type, tile.rotation, snow);
      if (type === 'cistern' && tile.storedWater) {
        const waterY = y + 9.5;
        inkOval(g, story() ? '#299bad' : '#6dabb8', x + 12, waterY, story() ? 7.6 : 6, story() ? 3.2 : 2);
        inkOval(g, '#acd4ceaf', x + 10.1, waterY - .5, 2.4, .45);
      }
      if (type === 'grave' && tile.buried !== undefined) {
        inkOval(g, '#9a936c', x + 12, y + 15, 2.2, 1.7, true);
        inkOval(g, '#d9c388', x + 11.5, y + 14.8, .9, .75);
      }
      return;
    }
    g.save();
    g.translate(x + 12, y + 14);
    if (type === 'tree') {
      g.translate(0, treeFootY - 14);
      drawTree(g, index, tile, snow, ink);
    } else if (type === 'hut' || type === 'damagedHut') {
      objectShadow(g, 0, 7, 13, 3);
      g.scale(1.13, 1.14);
      inkMaterial(g, inkShapes.cabin, type === 'hut' ? '#c39a69' : '#917960');
      inkMaterial(g, inkShapes.cabinSide, '#775a51');
      inkMaterial(g, chimney, type === 'hut' ? '#82756b' : '#64554b');
      inkMaterial(g, inkShapes.roof, snow ? '#c7c6ae' : type === 'hut' ? '#a85640' : '#715044');
      inkShape(g, roofFlashing, snow ? '#a9ada2' : '#532d2a', null);
      inkShape(g, inkShapes.roofHatch, null, '#4f332bc9');
      inkShape(g, cabinDoor, '#372822');
      inkShape(g, cabinWindow, type === 'hut' ? '#f5cb83' : '#514739');
      inkShape(g, cabinTimber, null, '#5b3e31b5');
      inkOval(g, '#daa875', -1.5, 4, .45, .55);
      if (type === 'damagedHut') inkShape(g, inkShapes.roofBreak, null, '#3c2923');
    } else if (C.crops.includes(type)) {
      if (story()) {
        if (!inField) illustration.furrows(g, -12, -14, index, 0, snow, type === 'plot');
        illustration.plants(g, index, C.plantedCrop(tile), crop);
        g.restore();
        return;
      }
      drawCropSoil(g, type === 'plot' ? '#8a634a' : '#936c4e');
      const ripe = crop === 'ripe';
      const plant = C.plantedCrop(tile);
      for (const dx of [-7, -2, 3, 7]) {
        if (crop === 'fallow') break;
        if (crop === 'seeded') {
          inkOval(g, '#d5af72', dx, 2, 1.15, .66);
          continue;
        }
        g.save();
        g.translate(dx, (index + dx) % 3 - 1);
        if (crop === 'sprout') { g.translate(0, 2); g.scale(.65, .53); }
        else if (!ripe) g.scale(.83, .81);
        if (plant === 'grain') {
          inkShape(g, inkShapes.wheatStalk, null, ripe ? '#b5a061' : '#819d5d');
          if (crop !== 'sprout') inkShape(g, inkShapes.wheatHead, ripe ? (snow ? '#d9cdad' : '#e3bf75') : '#a9bc73', '#6f6145');
        } else if (plant === 'roots') {
          inkShape(g, rootTops, ripe ? '#a7b675' : '#819954', '#49543a');
          if (ripe) {
            inkShape(g, rootBulb, '#c98057', '#674834');
            inkShape(g, rootGlint, '#eca575', null);
          }
        } else {
          inkShape(g, greensCrown, ripe ? (snow ? '#c5d294' : '#a6b96b') : '#748b54', '#435439');
          if (ripe) inkShape(g, greensRibs, null, '#d4d299');
        }
        g.restore();
      }
    } else if (type === 'herbs') {
      drawCropSoil(g, '#8a6048');
      for (const [dx, dy] of [[-6, 1], [0, -2], [6, 1]]) drawHerbSprig(g, dx, dy, snow);
    } else {
      drawRock(g, type, tile.biome, snow, index, ink);
    }
    g.restore();
  }
  const rootTops = new Path2D('M0 2Q-4-1-2.9-4Q-.9-3.6-.3-.8Q-.4-5.2 1.8-5.7L1.3-.7Q2.2-3 3.5-2.7Q3.1.1 0 2Z');
  const rootBulb = new Path2D('M-2.5 1.5Q0-.4 2.8 1.8L1 4.3-.7 5-1.1 3.8Z');
  const rootGlint = new Path2D('M-1.7 1.9Q-.5 1.1 1.1 1.5L-.4 3.2Z');
  const greensCrown = new Path2D('M0 3Q-4.6 1.5-3.6-1.4L-1.4-.7Q-2.4-3.4.1-5.1Q2.6-3.8 1.6-.8L3.8-1.9Q4.3 1.2 0 3Z');
  const greensRibs = new Path2D('M0 2V-2.7M-2-.2 0 1 2.3-.65');
  const furrowRim = new Path2D('M-9-2-7-5-3-5-.8-5.5 2-5 5-5.6 8-5 9-3M-8 5-4 5.5 0 5 4 5.4 8 4.8');
  function drawCropSoil(g, fill) {
    inkShape(g, inkShapes.field, fill, '#5d4b42');
    inkShape(g, inkShapes.furrows, null, '#614737');
    inkShape(g, inkShapes.turnedSoil, null, '#c2976a95');
    inkShape(g, furrowRim, null, '#c3946580');
  }
  const shoreProfiles = [
    'M0 2.8Q5 1.4 11 3.9T24 2.8',
    'M0 2.8Q5 5 12 2.2T24 2.8',
    'M0 2.8Q7 3.9 12 2.6T24 2.8'
  ].map(line => ({ edge: new Path2D(line), fill: new Path2D(line + 'V0H0Z') }));
  const edges = [
    [0, 0, 0, 0, -1],
    [T, 0, Math.PI / 2, 1, 0],
    [T, T, Math.PI, 0, 1],
    [0, T, -Math.PI / 2, -1, 0]
  ];
  function neighbor(tiles, col, row) {
    return col >= 0 && col < W ? tiles[row * W + col] : undefined;
  }
  function banks(g, x, y, col, row, tiles, variation, snow, ink) {
    for (let i = 0; i < edges.length; i++) {
      const [dx, dy, angle, dc, dr] = edges[i];
      if (waterSurface(neighbor(tiles, col + dc, row + dr))) continue;
      const { edge, fill } = shoreProfiles[Math.floor(noise(variation + i * 123) * shoreProfiles.length)];
      g.save();
      g.translate(x + dx, y + dy);
      g.rotate(angle);
      g.scale(1, 2.2);
      inkShape(g, fill, snow ? '#96b5bc68' : '#a9b48a51', null);
      g.scale(1, 1 / 2.2);
      inkShape(g, fill, snow ? '#b4c5c6' : ink ? '#a49a81' : '#9d9770', null);
      inkShape(g, edge, null, snow ? '#e7e9d8bd' : '#ddd3a399');
      g.restore();
    }
  }
  function trackFootprint(mask, radius, bend) {
    const p = new Path2D(), half = T / 2;
    if (mask === (wallLeft | wallRight) || mask === (wallUp | wallDown)) {
      const start = half - radius, end = half + radius;
      if (mask === (wallLeft | wallRight)) {
        p.moveTo(0, start);
        p.quadraticCurveTo(half, start + bend, T, start);
        p.lineTo(T, end);
        p.quadraticCurveTo(half, end + bend * .62, 0, end);
      } else {
        p.moveTo(start, 0);
        p.quadraticCurveTo(start + bend, half, start, T);
        p.lineTo(end, T);
        p.quadraticCurveTo(end + bend * .62, half, end, 0);
      }
      p.closePath();
      return p;
    }
    p.ellipse(half, half, radius + 1.5, radius + 1, 0, 0, Math.PI * 2);
    if (mask & wallLeft) p.rect(0, half - radius, half, 2 * radius);
    if (mask & wallRight) p.rect(half, half - radius, half, 2 * radius);
    if (mask & wallUp) p.rect(half - radius, 0, 2 * radius, half);
    if (mask & wallDown) p.rect(half - radius, half, 2 * radius, half);
    return p;
  }
  const trackArt = Array.from({ length: 16 }, (_, mask) => [-2.7, .45, 2.5].map(bend => ({
    verge: trackFootprint(mask, 8.5, bend), soil: trackFootprint(mask, 6.4, bend),
    wear: trackFootprint(mask, 4.3, bend)
  })));
  function drawTrack(g, x, y, col, row, tiles, variation, shade, ink, snow) {
    const mask = (track(neighbor(tiles, col - 1, row)?.type) ? wallLeft : 0) |
      (track(neighbor(tiles, col + 1, row)?.type) ? wallRight : 0) |
      (track(neighbor(tiles, col, row - 1)?.type) ? wallUp : 0) |
      (track(neighbor(tiles, col, row + 1)?.type) ? wallDown : 0);
    const bend = story() ? illustration.sample(variation + 84) : noise(variation + 84);
    const { verge, soil, wear } = trackArt[mask][Math.floor(bend * 3)];
    const offset = noise(variation + 44) * 5;
    g.save();
    g.translate(x, y);
    if (story()) {
      illustration.road(g, mask, variation, verge, soil, wear, snow);
      g.restore();
      return;
    }
    inkShape(g, verge, ink ? '#97735466' : '#ae8b6059', null);
    inkShape(g, soil, terrainRamps(ink).path[shade], null);
    g.clip(soil);
    inkShape(g, wear, '#ead0a129', null);
    drawGroundGrain(g, 0, 0);
    if (mask === (wallLeft | wallRight) || mask === (wallUp | wallDown)) {
      const horizontal = mask === (wallLeft | wallRight);
      g.beginPath();
      for (const lane of [8.6, 15.4]) {
        const wobble = offset * .5 - 1.4;
        g.moveTo(horizontal ? 3 : lane, horizontal ? lane : 3);
        g.quadraticCurveTo(horizontal ? T / 2 : lane + wobble, horizontal ? lane + wobble : T / 2,
          horizontal ? T - 3 : lane, horizontal ? lane : T - 3);
      }
      g.strokeStyle = '#58473422';
      g.lineWidth = 1.15;
      g.stroke();
    }
    g.strokeStyle = '#59463850';
    g.lineWidth = .62;
    g.beginPath();
    g.moveTo(7 + offset, 11); g.lineTo(9 + offset, 10.2);
    g.moveTo(11 + offset, 14); g.lineTo(13 + offset, 13.7);
    g.stroke();
    for (let i = 0; i < 6; i++) {
      const z = variation + i * 191;
      const px = 3 + noise(z + 9) * 18, py = 3 + noise(z + 29) * 18;
      const radius = .43 + noise(z + 43) * 1.15;
      inkOval(g, i % 2 ? '#ead3a980' : '#6a513d72', px, py, radius, radius * .55);
    }
    g.restore();
  }
  function groundBiome(tiles, col, row, tile) {
    if (tile.type !== 'tree') return tile.biome;
    const west = neighbor(tiles, col - 1, row);
    if (!west || wet(west.type) || west.biome === tile.biome) return tile.biome;
    const surrounding = west.biome;
    return neighbor(tiles, col + 1, row)?.biome === surrounding &&
      neighbor(tiles, col, row - 1)?.biome === surrounding &&
      neighbor(tiles, col, row + 1)?.biome === surrounding ? surrounding : tile.biome;
  }
  const groundWash = document.createElement('canvas');
  const washBrush = groundWash.getContext('2d');
  function paintGroundWash(g, s, visible, ink, snow) {
    const ramps = terrainRamps(ink);
    const first = visible[0], last = visible.at(-1);
    const left = first % W - 1, right = last % W + 1;
    const top = Math.floor(first / W) - 1, bottom = Math.floor(last / W) + 1;
    groundWash.width = right - left + 1;
    groundWash.height = bottom - top + 1;
    // Sample one extra tile on each side so the interpolated ground matches across raster chunks.
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const col = Math.max(0, Math.min(W - 1, x)), row = Math.max(0, Math.min(H - 1, y));
      const shade = groundShade(col, row, s.seed);
      const family = snow ? 'frost' : groundBiome(s.tiles, col, row, s.tiles[row * W + col]);
      const tone = snow ? 8 + Math.round(shade * .37) : shade;
      rect(washBrush, (ramps[family] ?? ramps.grass)[tone], x - left, y - top, 1, 1);
    }
    g.drawImage(groundWash, left * T, top * T, groundWash.width * T, groundWash.height * T);
    if (story() && !snow) {
      rect(g, illustration.pasture, left * T, top * T, groundWash.width * T, groundWash.height * T);
      return;
    }
    let pattern = groundHatchPatterns.get(g);
    if (!pattern) {
      pattern = g.createPattern(groundHatch, 'repeat');
      groundHatchPatterns.set(g, pattern);
    }
    if (pattern) rect(g, pattern, left * T, top * T, groundWash.width * T, groundWash.height * T);
  }
  const bridgeDeck = roundedPath(-.5, 6, 25, 13, 2);
  const bridgeRim = roundedPath(-.5, 7.5, 25, 13.5, 2);
  const bridgeLines = new Path2D('M5 7V18M10 7V18M15 7V18M20 7V18');
  const bridgeHighlights = new Path2D('M.5 8H23.5M.5 17H23.5M1.5 11H3.5M6.5 13H8M11.5 10H13.5M16.5 14H18.5M21 11H22.8');
  const wreckDeck = new Path2D('M0 6H9L10 9 7 13 9 17H0ZM13 16L21 15 23 18 16 21Z');
  function drawBridge(g, x, y, type) {
    g.save();
    g.translate(x, y);
    if (type === 'bridge') {
      inkShape(g, bridgeRim, '#624d48');
      inkMaterial(g, bridgeDeck, '#bd9668');
      inkShape(g, bridgeLines, null, '#81614a');
      inkShape(g, bridgeHighlights, null, '#e1b781a4');
    } else {
      inkMaterial(g, wreckDeck, '#927556');
    }
    g.restore();
  }
  const platformTop = new Path2D('M.5 1L23.5 .5V20.5L.5 21Z');
  const platformRim = new Path2D('M.5 20.5L23.5 20V23L.5 23.5Z');
  const platformGrain = new Path2D('M1 6L23 5.5M1 11L23 10.5M1 16L23 15.5M7 3H14M12 8.5H18M5 13.5H10M8 18.5H16');
  function drawPlatform(g, x, y, snow) {
    g.save();
    g.translate(x, y);
    inkShape(g, platformRim, '#655044', '#3d3936');
    inkMaterial(g, platformTop, snow ? '#c4b598' : '#c79b6b');
    inkShape(g, platformGrain, null, '#87664f');
    for (const [px, py] of [[2.6, 3.2], [21, 2.8], [2.6, 18.6], [21, 18.2]]) {
      inkOval(g, '#5d4c41', px, py, .8, .65);
    }
    g.restore();
  }
  const snowDrift = new Path2D('M-7 1Q-5-2-2-2Q.5-3 3-2L6.5-1Q8 .3 4 1.8Q1 2.8-2 2L-5 2.6Z');
  const snowEdge = new Path2D('M-6 .1Q-3-2 0-1.6M1-1.5Q3-1.8 5-.7');
  function groundSnow(g, x, y, key) {
    const roll = noise(key + 29);
    if (roll < .67) return;
    const px = x + 7 + noise(key + 31) * 10;
    const py = y + 5 + noise(key + 37) * 14;
    g.save();
    g.translate(px, py);
    g.rotate((noise(key + 25) - .5) * .68);
    g.scale(.58 + noise(key + 39) * .54, .58 + noise(key + 47) * .23);
    inkShape(g, snowDrift, '#dce7d55f', null);
    inkShape(g, snowEdge, null, '#ecf0df6e');
    g.restore();
  }
  const berryLeaves = new Path2D('M-11 3-9 0-11-3-6-2-7-6-3-5-2-9 1-6 5-8 5-4 10-5 8-1 11 1 8 4 10 6 5 5 2 7-1 5-4 7-6 4Z');
  const berryHighlights = new Path2D('M-8-2Q-4-3-3 1Q-7 1-8-2ZM-3-6Q.5-6 1-.5Q-2-.5-3-6ZM2 0Q3-4 7-3Q6 0 2 0ZM-7 3Q-4 1-1 3Q-5 5-7 3ZM2 4Q4 1 7 2Q6 5 2 4Z');
  const berryBranches = new Path2D('M-6 2Q-4 4-1 5Q1 2 1-5M-1 3 6-1M-2 5.5 4 3M5-1l2-1.5');
  function berries(g, x, y, key, ripe, ink, snow, sway = 0) {
    g.save();
    g.translate(x + 10 + noise(key + 35) * 5, y + 11 + noise(key + 53) * 5);
    const direction = noise(key + 82) > .5 ? 1 : -1;
    g.scale(direction * (.82 + noise(key + 41) * .22), (story() ? .9 : .74) + noise(key + 55) * .24);
    objectShadow(g, 0, 4, 8, 2.4);
    const bend = sway * direction, compression = Math.abs(sway) * .14;
    g.transform(1, 0, bend, 1 - compression, -5 * bend, 5 * compression);
    const variant = story() ? Math.floor(illustration.sample(key + 134) * 8) : 0;
    drawCachedSprite(g, berryPrints, [activeTileset, ripe, snow, variant].join(':'), -13, -11, 26, 20,
      brush => story() ? illustration.bush(brush, ripe, snow, variant) : drawBerryPlate(brush, ripe, ink, snow));
    g.restore();
  }
  function drawBerryPlate(g, ripe, ink, snow) {
    inkMaterial(g, berryLeaves, ink ? '#465d51' : '#4b6348');
    inkShape(g, berryHighlights, snow ? '#bdcdb9' : '#9aab79', null);
    inkShape(g, berryBranches, null, '#313b29');
    if (ripe) {
      for (const [px, py, size] of [[-5.5,-1.8,1.7], [-3,.6,2.1], [-.8,-4.7,2], [3.9,-1.3,2.1], [6.1,1.2,1.62], [1.4,3.2,1.85]]) {
        inkOval(g, '#b34f51', px, py, size, size * 1.02, true);
        inkOval(g, '#eda18b', px - .49, py - .52, .68, .57);
      }
    }
  }
  function flowerPatch(g, x, y, variant, biome, shade) {
    const scatter = story() ? illustration.sample : noise;
    const bloom = scatter(variant + 28);
    if (bloom > (story() ? .045 + shade / (shadeSteps * 6.8) : .13 + shade / (shadeSteps * 3.8))) return;
    const px = x + 5 + scatter(variant + 9) * 11, py = y + 5 + scatter(variant + 3) * 11;
    const petals = story() ? (biome === 'heath' || bloom < .09 ? '#ffb2cc' : biome === 'upland' ? '#ffd348' : '#fffad0') :
      biome === 'heath' || bloom < .09 ? '#b2939f' : biome === 'upland' ? '#d4b674' : '#ddd3ac';
    const count = 2 + Math.floor(scatter(variant + 78) * 3);
    for (let i = 0; i < count; i++) {
      const dx = (i - (count - 1) / 2) * 3, dy = scatter(variant ^ Math.imul(i + 1, 34797)) * 6;
      const tip = px + dx, base = py + dy;
      g.beginPath();
      g.moveTo(tip + .8, base + 3);
      g.quadraticCurveTo(tip + .6, base + .9, tip - .3, base - .3);
      g.strokeStyle = '#363b28b0'; g.lineWidth = .56; g.stroke();
      if (story()) {
        inkOval(g, petals, tip, base, 1.48, .79);
        inkOval(g, petals, tip, base, .75, 1.37);
        inkOval(g, '#e78d2a', tip, base, .58, .52);
      } else inkOval(g, petals, tip - .3, base, .68 + scatter(variant + 90 + i) * .58, .62);
    }
  }
  const props = {
    cistern: [
      ['#9e7b5d', 'M-10-5Q-4-10 3-9L9-6 10-2 8 6Q3 10-4 8L-8 6Z'],
      ['#c5a77c', 'M-10-5Q-6-10 2-9.6Q7-9 9.5-5Q8.2-.8.5-.25Q-7-.45-10-5Z'],
      ['#3d5051', 'M-8.5-5Q-4.9-8.7 2-8.3Q6.3-8 8-5.3Q6.9-2.4.4-2Q-5.5-2-8.5-5Z'],
      ['#697d7d', 'M-9 1Q-1 4 9 0L8.7 3Q1 7.5-8.7 4Z'],
      [null, 'M-5-1-4 2M5-1 4 2M-4 5l.5 2m4-1.6-.4 2.4m3.3-2.7-.5 2.2']
    ],
    sleepSpot: [
      ['#6d5945', 'M-8-7-3-9 7-6 8 5 3 8-8 5Z'],
      ['#b49a66', 'M-6-4 5-5 6 4 2 6-6 4Z'],
      ['#e3cf9c', 'M-5-7 4-8 5-4-5-3Z']
    ],
    barricade: [
      ['#73583d', 'M-10 6-8-4-4-7-1-4 2-7 7-6 10-2 10 4 6 6-3 7Z'],
      ['#a48759', 'M-9 2-8-3 8-5 9-2 4 0Z'],
      ['#bb9a64', 'M-8 4-3 1 8-1 9 1 6 3-5 5Z'],
      ['#d9ba83', 'M-8 6-7-5-5-7-4-4-5 6ZM4 5 5-5 7-7 8-4 7 5Z']
    ],
    infirmary: [
      ['#c5bda7', 'M-11 7-10-5-4-12 0-16 10-7 11 5 6 8-4 7Z'],
      ['#8b8b76', 'M6-6 10-7 11 5 6 8 5-1Z'],
      ['#667865', 'M-13-4-4-13 0-17 7-12 12-6 8-4 2-9-3-9-8-4Z'],
      ['#e5d6b7', 'M-8-2-1-4 5-2 4 6-2 5-8 7Z'],
      ['#9a493d', 'M-3.1-1 0-1.3.2 1.1 2.4.7 2.4 3.2.3 3.5.1 5-2.1 5.2-2.2 3.8-4.9 4.1-5 1.9-2.8 1.6Z'],
      [null, 'M-10 2l1-.8m4-10 3-1.7m2-2.2 3 2.2m4 10.1 1-1.3 1 .8-.3 2.8-1.7.7Z']
    ],
    pantry: [
      ['#675746', 'M-10 6-9.6-5-5.4-12 5.9-12.5 10.1-6 10 6.8 7 8-7 7.5Z'],
      ['#788477', 'M-11-4.4-6.1-12.2 6-12.6 11-5.3 7.8-3.1-7.9-3.4Z'],
      ['#bc9363', 'M-8.1-1.4-1-1.8-1 6-8 6.45ZM.4-.2 7.9-.5 8 6.3.8 6.8Z'],
      [null, 'M-7.8 1.15-1.2.9M-7.8 3.8-1.3 3.6M.6 2 7.8 1.8M.8 4.55 7.9 4.4'],
      [null, 'M-11-4.4-7.9-3.4 7.8-3.1 11-5.3M-6.2-10.2 6.6-10.6']
    ],
    beacon: [
      ['#946e49', 'M-10 8-6-13-5-23-1-22-2-10-6 8ZM5 8 1-21 5-22 8-4 9 7Z'],
      ['#755b4c', 'M-6-3 5-15 6-12-5 .9ZM-5-16 6-5 6-2-6-13Z'],
      ['#97745a', 'M-7 5-6 2 7 1 7 4Z'],
      ['#a57144', 'M-9-24-4-25 2-24 8-25 6-20-4-18-7-20Z'],
      ['#b8683e', 'M-5-24Q-7-29-2-29L0-33Q3-30 3-26L5-28 6-24Z'],
      ['#efd093', 'M-2-24Q-3-27 0-28L2-31 2-26 3-24Z'],
      [null, 'M-7 5l1-5m1-8 1-4m9-7 1 5m.9 16.7.8 2.4M-5-23h5m8-1-3 1']
    ],
    pen: [
      ['#7b6048', 'M-2-9H2V8H-2Z'],
      ['#b69c63', 'M-7-12H7V-4H-7Z'],
      [null, 'M-4-9H4M-4-6H4M-2-10V-6M2-10V-6']
    ],
    smelter: [
      ['#646969', 'M2-9 1-18 7-19 8-16 9-8Z'],
      ['#92958a', 'M.3-20 8.6-20.5 9-17 1-16.5Z'],
      ['#74776e', 'M-10 7-9-4Q-9-11-2-13L3-12Q10-13 11-4L10 6 3 8Z'],
      ['#a8a78d', 'M-8-5Q-5-11 .2-11Q5-11 8-8L4-7-2-8Z'],
      ['#463b38', 'M-6 6-7 2Q-6-5 0-5L4-3 6 1 6 7Z'],
      ['#9b4c39', 'M-5 6-4 3-1 3 1 4 3 2 5 5 4 6Z'],
      ['#d58758', 'M-3.8 5-2.7 4.1-1 4.45-2 5.2ZM1.3 5.6 2.4 4.65 3.9 5.1 3 5.7Z'],
      [null, 'M-8-4H8M-9 1l2-.5m13 1 3-.8M-9 7l7-.4m8 .4 4-.8M4-15l.3 2.3m2-2.5.6 3']
    ],
    gearBench: [
      ['#604a40', 'M-10 0H10V8H6V4H-6V8H-10Z'],
      ['#c5a176', 'M-11-1-8-6H9L11-1V2H-11Z'],
      ['#4c575c', 'M-8-10L-2-12H9L8-8 4-7 5-4 7-3H-4L-2-5-2-8Z'],
      ['#b8c5bc', 'M-2-12H9L7-10H-5Z'],
      [null, 'M-9-2L-5-1M-8 1H-2M3-6L4-4']
    ],
    grave: [
      ['#695846', 'M-9 2Q-8-3-1-4Q6-4 9 0L8 6Q2 9-7 6Z'],
      ['#947c5a', 'M-7 3Q-5-1 0-1Q4-1 7 2L5 5Q-2 7-7 3Z'],
      ['#888981', 'M-3 1V-6Q-3-9 0-9Q3-9 3-6V1Z'],
      [null, 'M0-7V-2M-1.5-5H1.5M-7 3L-4 4M5 3L7 2']
    ],
    privacyScreen: [
      ['#eebb79','M-10-8L-4-12 3-9 10-12V5L3 8-4 5-10 8Z'],['#af6152','M-4-11L3-8V7L-4 4Z'],
      [null,'M-9-5L-4-8 3-5 9-8M-9 5L-4 2 3 5 9 2']
    ],
    washstand: [
      ['#bc7848','M-8 6V-2H8V6L5 8 4 2H-4L-5 8Z'],['#dbefde','M-10-5Q-9 4 0 4Q9 4 10-5Q0-12-10-5Z'],
      ['#4fbcdf','M-9-5Q0-11 9-5Q0 1-9-5Z'],['#dfab4d','M3-7V-13H-2L-3-10H0V-7Z']
    ],
    hearth: [
      ['#b56341','M1-6V-14L7-13V-5ZM-1-15H8V-12H-1Z'],
      ['#b5997c','M-10 4V-2Q-7-11 1-10L7-8 10-4V4L5 7H-7Z'],
      ['#615868','M5-7L10-4V4L5 7Z'],
      ['#33252f','M-6 4V-1Q-2-8 3-2L4 4Z'],
      ['#d79760','M-11 4L-6 3H5L10 5 6 8H-9Z'],
      [null,'M-9-3L-6-2M-6-7L-4-4M0-9L-1-5M4-7L2-4M4 0L9-1M-10 1H-7']
    ],
    stove: [
      ['#785048', 'M-7 1-5 2-5 7-7 7ZM5 1 7 0 7 6 5 7ZM-1 4H1V8H-1Z'],
      ['#af6f50', 'M-10-2Q0-6 10-2L7 3Q0 7-7 3Z'],
      ['#d98d58', 'M-10-3Q-9-7 0-7Q9-7 10-3Q8 1 0 1Q-8 1-10-3Z'],
      ['#4c3738', 'M-8-3Q-5-6 0-5.6Q5-6 8-3Q6-.6 0-.6Q-6-.6-8-3Z'],
      ['#a05744', 'M-6.1-2.8-3.6-4.3-1.25-2.8.4-4.9 2.9-3.7 5.2-4.15 7-2.85 3.6-1.4-1.2-1.4Z'],
      ['#dd9465', 'M-3.75-2.85-2.5-3.4-.7-2.8-1.9-2.15ZM.85-2.95 2.55-3.7 4.1-2.85 2.1-2.1Z'],
      ['#efb17f', 'M-9-2Q-6 2-1 1L1 2Q5 1 8-1Q6 3 0 3Q-5 3-9-2Z']
    ],
    generator: [
      ['#596074','M3-6V-14H8V-6ZM-10 3H10V6L7 8H-10Z'],
      ['#c26733','M2-16H9V-13H2ZM-4-7Q-2-12 6-10L10-7V4H-4Z'],
      ['#372939','M2-5H9V2H2Z'],
      ['#ffae43','M4-3H7V0H4Z'],
      ['#ffb944','M-4-8A7 7 0 1 1-4 6A7 7 0 1 1-4-8Z'],
      ['#5b393d','M-4-5A4 4 0 1 1-4 3A4 4 0 1 1-4-5Z'],
      ['#fff0af','M-6-3H-2V1H-6Z']
    ],
    battery: [
      ['#36c1a8','M-9 3V-10H-1V3ZM1 3V-10H9V3Z'],
      ['#ecc368','M-9-10V-13H-7V-15H-3V-13H-1V-10ZM1-10V-13H3V-15H7V-13H9V-10Z'],
      ['#305361','M-10-1H8L10-4V5L8 8H-10Z'],
      ['#ffe265','M0-6H4L1-1H5L-3 7-1 1H-5Z']
    ],
    powerStation: [
      ['#4d5571','M-10 3H10V6Q0 10-10 6Z'],
      ['#ffefd2','M-8-13Q-4-5-10 4Q0 8 10 4Q4-5 8-13Z'],
      ['#4388b6','M-7-8Q0-5 7-8L6.9-4Q0-1-6.9-4Z'],
      ['#f7f1df','M-9-13Q-9-19 0-17Q9-18 9-13Q9-7 0-9Q-9-8-9-13Z'],
      ['#36577a','M-6-13Q0-17 6-13Q0-10-6-13Z']
    ],
    heater: [
      ['#604144','M-10-6-7-10 9-10 10-7 10 5 7 8 5 8 4 6-6 6-7 8-9 8Z'],
      ['#b8683f','M6-6 10-9 10 4 6 6Z'],
      ['#f4b756','M-10-6-7-10H10L6-6Z'],
      ['#813931','M-10-6H6V5H-10Z'],
      ['#ff9441','M-9-6Q-8-9-6-6V4Q-7 6-9 4ZM-5-6Q-4-9-2-6V4Q-3 6-5 4ZM-1-6Q0-9 2-6V4Q1 6-1 4ZM3-6Q4-9 6-6V4Q5 6 3 4Z'],
      ['#ffdd83','M-10 4H6V6H-10ZM7-10V-13H10V-10Z'],
      ['#db5740','M6-12 5-14 8-15 11-14 10-12Z']
    ],
    cooler: [
      ['#385060','M-9-8-5-12 8-12 10-10 10 4 6 8-8 8Z'],
      ['#b3e8df','M-9-8-5-12H9L6-8Z'],
      ['#478b9a','M6-8 10-11V4L6 7Z'],
      ['#7ecccd','M-9-8H6V6H-9Z'],
      ['#203d56','M-1.6-7a6.3 6.3 0 1 1 0 12.6 6.3 6.3 0 1 1 0-12.6Z'],
      ['#c5fbf4','M-2-1Q-8-5-2-6Q.2-6-1-1Q3-7 4-1Q4 1-1 0Q4 5-2 5Q-4 5-2 0Q-7 4-7-1Q-7-3-2-1Z'],
      ['#ffca78','M-1.5-2.5a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 1 1 0-3.6Z'],
      [null,'M7-5 9-7M7-2 9-4M7 1 9-1M-4-10H4']
    ],
    lamp: [
      ['#94734e', 'M-4 7H4L2 5 1-2H-1L-2 5Z'],
      ['#d4a965', 'M-5-5-3-10H3L5-5 3-1H-3Z'],
      ['#835d46', 'M-1.2-2.1-1.05-5 1.65-4.7 1.45-2Z']
    ],
    shelf: [
      ['#9e7858', 'M-10.5 8-10.2-10-7.2-13 9.3-12.8 10.5-10 10.3 8 7.6 8.3 7.5-9-7.3-8.5-7.6 8.2Z'],
      ['#5b594f', 'M-7.4 5.7-7.2-8.7 7.6-8.9 7.65 5.5Z'],
      ['#a8a47f', 'M-6.1-2.7-6.5-6.9-2.2-7.2-1.55-2.8ZM1-2.8.8-5.8 5.9-6.1 5.55-2.8Z'],
      ['#c5a374', 'M-5.9 5.7-6.45.95-1.25.65-1.6 5.6ZM.9 5.6.65 2.3 6.15 1.6 5.95 5.6Z'],
      ['#ca9c6d', 'M-8.75-2.9 8.6-3.1 8.25-.8-8.45-.53ZM-8.55 5.45 8.45 5.2 8.5 7.2-8.7 7.55Z']
    ],
    bench: [
      ['#795c46', 'M-8 1H8V7H6V4H-6V7H-8Z'],
      ['#bf996d', 'M-9-3H9V2H-9Z'],
      [null, 'M-7-1H7']
    ],
    stump: [
      ['#745540', 'M-7 6-5 1-4-2H4L5 1 7 5 3 4 2 7-1 6-4 7Z'],
      ['#c19967', 'M-5-2Q0-6 5-2V0Q0 4-5 0Z'],
      [null, 'M-2-1Q0-2 2-1']
    ],
    spring: [
      ['#777665', 'M-12 3-11-1-7-5 0-7 3-6 7-7 11-3 12 2 9 6 4 8-5 7-9 8Z'],
      ['#577d76', 'M-10 1-7-3-2-4 4-5 8-3 10 1 6 5-2 6-8 4Z'],
      ['#a3af93', 'M-10 2-7 4-5 5-9 6-12 4ZM5-5 9-5 11-2 8-1Z'],
      [null, 'M-7 1Q-4-1 0 0T7 .5M-4 3Q.1 1 4 2.8M-9-2l.6-4m1.3 2.5 1.1-4M7 5l2-1.6']
    ],
    fishing: [
      ['#a1825c', 'M-11-4-7-6-3-5-3-1-5 2-9 1-11 3Z'],
      [null, 'M-9-5l.3 6m2-6.5-.3 6.7m2.3-6.3-.3 4.9m-4 1-.2 3'],
      ['#aebca4', 'M-4 3Q1-2 5 .4L9-2 9 4 5 3.2Q2 6-4 3Z'],
      [null, 'M-10 7Q-5 5-2 7T6 7M-2 3h.1m3-1 1 1.3']
    ],
    ruins: [
      ['#8d7968', 'M-11 5-9-7-5-10-2-5 2-5 5-9 9-7 11 7 2 8-2 4-5 7Z'],
      ['#a88255', 'M-5 4V0H3V5Z'],
      [null, 'M-8-5H-3M6-5H9M-8-2H-5M7 0H9']
    ],
    clearedRuin: [
      ['#8b7c6b', 'M-10 5-8 0-3-1 0 4 4 1 9 3 11 7H-10Z'],
      [null, 'M-7 4L-4 3M3 5L7 4']
    ],
    oldMill: [
      ['#967154', 'M-11 6V-5L-4-12 6-10 11-4V7Z'],
      ['#75533e', 'M-11-5-4-13 6-11 11-4Z'],
      ['#b18d5c', 'M0 1Q0-6 6-6T12 1Q12 7 6 7T0 1Z'],
      [null, 'M0 1H12M6-5V7M2-3L10 5M2 5L10-3']
    ],
    clearedMill: [
      ['#8a6b50', 'M-11 3-8-2-2-5 1-3-4 3 2 6-9 7Z'],
      ['#a5865d', 'M5-2 11 0 8 5 3 3Z']
    ],
    reeds: [
      [null, 'M-7 7Q-7 0-9-4M-3 8Q-4 3-4-7M2 7Q2 1 4-5M6 7Q6 3 9-1'],
      ['#b59b66', 'M-5-8Q-4-10-3-8V-5H-5ZM4-6Q5-8 6-6L5-3H3Z']
    ],
    wildHerbs: [
      ['#7b956d', 'M0 7Q-7 7-9 0Q-3-1 0 4Q0-1 8-2Q7 4 0 7Z'],
      ['#bc91a4', 'M-3-1Q-5-5-2-7Q1-8 2-5Q5-5 4-2Q2 0 0 0Z']
    ]
  };
  const propPaths = Object.fromEntries(Object.entries(props).map(([type, parts]) =>
    [type, parts.map(([fill, shape]) => [fill, new Path2D(shape)])]));
  const stoveOven = new Path2D('M-7 2V-.7Q-5-3 0-3.1Q5-3.1 7-.6V2.8L2 3.5Z');
  const stovePot = new Path2D('M-7.5-6.5-6-7.7H6L7.8-6.5 6-4.9 5.2-.7Q0 2.4-5.3-.35L-6.1-4.9Z');
  const stovePotShade = new Path2D('M-.2.5Q3.1-1 3.8-4.5L6-5.1 5.2-.7Q2.7 1.5-.2.5Z');
  function drawCookingStove(g, x, y, rotation, cells) {
    const [dx, dy] = tableAxis('kitchen', rotation);
    const halfSpan = (cells - 1) * T / 2;
    const { width, depth, front, surface, edge, glint } = tableArt[Number(dy !== 0)][cells - 1];
    g.save();
    g.translate(x + T / 2 + dx * halfSpan, y + T / 2 + dy * halfSpan);
    objectShadow(g, 0, 2, width * .54, depth * .53);
    inkMaterial(g, edge, '#534845');
    inkMaterial(g, surface, '#697779');
    inkShape(g, glint, null, '#c6c7ae');
    if (story()) illustration.table(g, width, depth, front, surface, 'kitchen');
    g.save();
    g.translate(0, front);
    inkShape(g, stoveOven, '#292924', '#a28872');
    inkOval(g, '#c6865b', 0, -.55, 2.9, .65);
    g.restore();
    g.translate(0, tableTopY);
    if (story()) {
      illustration.station(g, 'kitchen', !!dy, cells);
      g.restore();
      return;
    }
    if (cells > 1) {
      const offset = (cells - 1) * 7 + 7;
      for (const shift of [-offset, offset]) {
        const burnerX = dy ? 0 : shift, burnerY = dy ? shift : 0;
        inkOval(g, '#303e3e', burnerX, burnerY, 6, 2.85, true);
        inkOval(g, '#9d9b80', burnerX, burnerY, 3.85, 1.43);
      }
    }
    g.scale(1.15, 1.15);
    inkMaterial(g, stovePot, '#ca855a');
    inkShape(g, stovePotShade, '#915945', null);
    inkOval(g, '#ecbf80', 0, -6.4, 5.8, 1.92, true);
    inkOval(g, '#573e31', 0, -8.1, 1.75, .91, true);
    g.restore();
  }
  const bedShape = roundedPath(-7, -10, 14, 18, 2);
  const pillowShape = roundedPath(-5, -8, 10, 4.5, 1.5);
  const quiltShape = roundedPath(-5, -3, 10, 9, 1.5);
  const quiltFold = new Path2D('M-4-1H4M-2-1V5M3-1V5');
  const medicalCross = new Path2D('M-1-1H1V1H3V3H1V5H-1V3H-3V1H-1Z');
  const treatmentQuilt = new Path2D('M-1.6-2.7 1.4-2.9 1.55-.05 4.35.1 4.2 2.8 1.5 2.65 1.5 5.25-1.4 5.4-1.6 2.65-4.25 2.8-4.4.1-1.45-.05Z');
  const medicalBadge = new Path2D('M0-5Q3-5 4-2L4 2Q3 4 0 5Q-4 4-4 1V-2Q-4-4 0-5Z');
  function drawMedicalBadge(g, x, y, stable) {
    g.save();
    g.translate(x, y);
    inkShape(g, medicalBadge, stable ? '#456654' : '#954b40');
    g.translate(0, -2);
    g.scale(.75, .75);
    inkShape(g, medicalCross, paperLight, null);
    g.restore();
  }
  const tableTypes = new Set(['table', 'researchBench', 'butcherTable', 'stonecutter']);
  const worktops = {
    table: ['#95684c', '#d9ad76', '#f8d3a9c5'],
    researchBench: ['#5b635b', '#788374', '#bdc8ac'],
    butcherTable: ['#79493e', '#a66e54', '#dfaa83'],
    stonecutter: ['#535a60', '#7b8383', '#bac7bd'],
    smelter: ['#5a4f49', '#79766a', '#b9aa89'],
    gearBench: ['#665344', '#a3835f', '#ddbd88'],
  };
  const stumpSnow = new Path2D('M-5-2Q-4-5 0-5Q3-5.5 5-2L3-.6.7-1-2 .2-5-1Z');
  function drawPropParts(g, art) {
    for (const [i, [fill, shape]] of art.entries()) {
      if (i === 0 && fill) inkMaterial(g, shape, fill);
      else inkShape(g, shape, fill);
    }
  }
  function drawProp(g, x, y, type, rotation, snow) {
    if (Object.hasOwn(worktops, type)) {
      drawTable(g, x, y, type, rotation, 1);
      return;
    }
    const art = propPaths[type], bed = type === 'bed' || type === 'hospitalBed';
    if (!art && !bed) return;
    if (bed && story()) return illustration.bed(g, x, y, rotation ?? 0, 1, type);
    g.save();
    g.translate(x + 12, y + 14);
    if (story() && ['lamp','wildHerbs','bench'].includes(type)) {
      if (type === 'lamp') illustration.lantern(g);
      else if (type === 'bench') illustration.bench(g, rotation % 2);
      else illustration.herbs(g);
      g.restore();
      return;
    }
    if (rotation && type !== 'heater' && type !== 'cooler') g.rotate(rotation * Math.PI / 2);
    if (bed) {
      const medical = type === 'hospitalBed';
      objectShadow(g, 0, 7, 7.5, 2.8);
      inkMaterial(g, bedShape, '#a77755');
      inkShape(g, pillowShape, '#ede1c8');
      inkMaterial(g, quiltShape, medical ? '#c1cbb0' : '#6f96a8');
      if (medical) inkShape(g, treatmentQuilt, '#9e4b45', null);
      else inkShape(g, quiltFold, null, '#b8ccd077');
    } else {
      if (Object.hasOwn(C.builds, type) && type !== 'fishing') objectShadow(g, 0, 7.3, 10, 2.7);
      drawPropParts(g, art);
      if (snow && type === 'stump') inkShape(g, stumpSnow, '#c6cbc1', '#675e53');
    }
    g.restore();
  }
  const longBed = roundedPath(-8, -20, 16, 40, 2);
  const longPillow = roundedPath(-5.5, -17, 11, 6, 1.7);
  const longQuilt = roundedPath(-6, -9, 12, 25, 2);
  const bookCover = new Path2D('M-12 3.3-10.4-6.5Q-5-7.8 0-4.1Q5-7.6 10.2-6.1L11.8 3.4Q5.5 2.9 0 6Q-5.1 2.9-12 3.3Z');
  const openNotes = new Path2D('M-10.8 1.8-9.6-6.7Q-4.8-8 0-4.75Q4.6-8 9.25-6.6L10.6 1.9Q5.5 1.6 0 4.6Q-5.35 1.6-10.8 1.8Z');
  const notesShadow = new Path2D('M0-4.75Q4.6-8 9.25-6.6L10.6 1.9Q5.5 1.6 0 4.6Z');
  const notesLines = new Path2D('M0-4.4V4M-8-4.7Q-5.3-5.4-2.1-3.6M-8.3-1.2Q-5.5-1.9-2.3-.1M2-2.75Q5-4.9 7.8-4.6M2.4.4Q5.5-1.6 8.3-1.4');
  const pageRibbon = new Path2D('M-.3 3.6 1.6 3.3 2.7 7 .9 6.5 .2 7.1Z');
  const scrollCradle = new Path2D('M-5.5 2-5-4.4-3.5-6.5H3.7L5.5-4 5.3 2Z');
  const scrolls = new Path2D('M-3.7-3.8-4.4-10.6Q-3.3-12.5-1.6-11L-1-4.2ZM.25-4.3.8-9.4Q3.1-10.9 3.7-9L3-4Z');
  const cradleTrim = new Path2D('M-4.25-3.6Q0-3 4.3-3.7M-2.8-10.4-2.5-7.5M2.2-8.7l-.3 1.7');
  const tableLeg = new Path2D('M-1.6-2H1.5L1.1 5-1.2 5.4Z');
  const stonePier = new Path2D('M-3.15-1.9 2.5-2.1 3.1 4.55 .2 5.4-3.55 4.95Z');
  const pierLight = new Path2D('M-2.5-.55-.5-.8-.4 3.9-2.6 4.1Z');
  const butcherApron = new Path2D('M-5.2-1.5Q-1.2-1.05 5.1-1.75L4.6 2.4 4.95 6 1.7 5.15.3 6.9-4.8 5.65Z');
  const apronCrease = new Path2D('M-3.4.05-3.6 4.65M2.95.1 2.8 2.8');
  const choppingBlock = new Path2D('M-10-2-6.5-6.5 6.5-6.9 10-3.5 9.2 4.2-7.9 5.4-10 3Z');
  const choppingFace = new Path2D('M-10-2-6.5-6.5 6.5-6.9 10-3.5 7.8 1.65-7.3 2.8Z');
  const tableCleaver = new Path2D('M-7-3.9-4.2-5.1.5-5.6 1.7-.85 7.2-1.85 7.8 1.15 1.7 1.2 .9 2.35-6.6 2.7Q-8.6.1-7-3.9Z');
  const cleaverEdge = new Path2D('M-7.1.6-.25-.55.55 1.7-6.2 2.1Z');
  const tableStone = new Path2D('M-9 2-7.5-4-2.8-7.1 5.7-7.3 9-3.7 9 2.3 4.2 4.8-5.9 4.1Z');
  const tableStoneFace = new Path2D('M-7.5-4-2.8-7.1 5.7-7.3 9-3.7 3.4-1-5.8-1.7Z');
  const stoneGrooves = new Path2D('M-2.8-7.1-3.3-2.4-4.6.7M1.5-7.3 1.1-2 2 2.9M5.7-7.3 5.1-3.2 6.3.8');
  const tableTopY = -5;
  const tableAxes = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  function tableAxis(type, rotation = 0) {
    // The dining table starts along the north–south axis.
    return tableAxes[(rotation + Number(type === 'table')) & 3];
  }
  const tableArt = [false, true].map(vertical => [1, 2, 3].map(cells => {
    const length = cells * T - (cells === 1 ? 5 : 8);
    const width = vertical ? 18 : length, depth = vertical ? length : 16;
    const left = -width / 2, top = tableTopY - depth / 2, front = top + depth;
    const surface = roundedPath(left, top, width, depth, 1.8);
    const edge = roundedPath(left + .6, front - 2, width - 1.2, 5.2, 1.25);
    const apron = new Path2D();
    apron.moveTo(left + 1.8, front + 1.5);
    apron.lineTo(-left - 1.8, front + 1.5);
    const boards = new Path2D();
    for (const offset of [-2.7, 2.6]) {
      if (vertical) {
        boards.moveTo(offset, top + 1.8);
        boards.quadraticCurveTo(offset - .7, tableTopY, offset + .3, front - 1.3);
      } else {
        boards.moveTo(left + 1.8, tableTopY + offset);
        boards.quadraticCurveTo(0, tableTopY + offset - .85, -left - 1.7, tableTopY + offset + .15);
      }
    }
    const glint = new Path2D();
    glint.moveTo(left + 2.1, top + 3);
    glint.quadraticCurveTo(left + 1.8, top + 1.2, left + 6, top + 1.35);
    glint.lineTo(-left - 3, top + 1.2);
    return { width, depth, front, surface, edge, apron, boards, glint };
  }));
  function drawTable(g, x, y, type, rotation, cells) {
    const [dx, dy] = tableAxis(type, rotation);
    const halfSpan = (cells - 1) * T / 2;
    const deep = dy !== 0;
    const { width, depth, front, surface, edge, apron, boards, glint } = tableArt[Number(deep)][cells - 1];
    const [frame, top, light] = worktops[type];
    g.save();
    g.translate(x + T / 2 + dx * halfSpan, y + T / 2 + dy * halfSpan);
    objectShadow(g, 0, 1.5, width * .53, depth * .53);
    for (const sign of [-1, 1]) {
      g.save();
      g.translate(sign * (width / 2 - 3.7), front + 2);
      if (type === 'stonecutter') {
        inkMaterial(g, stonePier, '#636a70');
        inkShape(g, pierLight, '#a4aaa2', null);
      } else inkShape(g, tableLeg, sign < 0 ? top : frame);
      g.restore();
    }
    inkMaterial(g, edge, frame);
    inkShape(g, apron, null, top);
    inkMaterial(g, surface, top);
    inkShape(g, boards, null, frame);
    inkShape(g, glint, null, light);
    if (story()) illustration.table(g, width, depth, front, surface, type);
    for (const sign of [-1, 1]) inkOval(g, '#8e6d59', sign * (width / 2 - 3.2), front - 2.5, .52, .45);
    if (type === 'butcherTable') {
      g.save();
      g.translate(deep ? -1 : -9.9, front - .5);
      inkMaterial(g, butcherApron, '#d7bf9c');
      inkShape(g, apronCrease, null, '#a78c76');
      g.restore();
    }
    g.translate(0, tableTopY);
    if (type !== 'table') drawTableContents(g, type, dy !== 0, cells);
    else if (story()) illustration.placeSetting(g, dy !== 0);
    g.restore();
  }
  function drawTableContents(g, type, vertical, cells) {
    if (story() && illustration.station(g, type, vertical, cells)) return;
    const gap = cells > 1 ? 17 : 7;
    if (type === 'researchBench') {
      if (cells > 1) {
        if (!story()) inkOval(g, '#333e3d', vertical ? 0 : gap, vertical ? gap : 0, 3.1, 2.7, true);
        if (!story()) inkOval(g, '#a5b3a5', vertical ? 0 : gap, (vertical ? gap : 0) - 1.4, 1.57, .76);
        g.save();
        g.translate(vertical ? 0 : -gap - 1, vertical ? -gap : 0);
        inkMaterial(g, scrollCradle, '#7e6550');
        inkShape(g, scrolls, '#d6bb86');
        inkShape(g, cradleTrim, null, '#9a8265');
        g.restore();
      }
      if (cells === 1) g.scale(.8, .83);
      inkMaterial(g, bookCover, '#76513d');
      inkShape(g, openNotes, '#f3e0af');
      inkShape(g, notesShadow, '#d4c098', null);
      inkShape(g, notesLines, null, '#8a6c58');
      inkShape(g, pageRibbon, '#a35348', null);
    } else if (type === 'butcherTable') {
      g.save();
      g.translate(vertical ? 0 : -gap * .58, vertical ? -gap * .58 : 0);
      if (cells === 1) g.scale(.66, .78);
      inkMaterial(g, choppingBlock, '#986343');
      inkMaterial(g, choppingFace, '#dfb084');
      g.scale(1.06, .94);
      inkShape(g, meatCut, story() ? '#df453c' : '#b25d53');
      inkShape(g, meatMarbling, null, '#efcfb2');
      g.restore();
      g.translate(vertical ? 0 : gap * .67, vertical ? gap * .67 : 0);
      g.rotate(-.43);
      if (cells === 1) g.scale(.68, .68);
      inkShape(g, tableCleaver, '#a7b7b5');
      inkShape(g, cleaverEdge, '#d7dfcd', null);
      inkOval(g, '#845a40', 4.3, -.15, 2.8, .8);
    } else if (type === 'stonecutter') {
      if (cells > 1) {
        for (const offset of [-gap, gap]) {
          g.save();
          g.translate(vertical ? 0 : offset, vertical ? offset : 0);
          g.scale(.49, .49);
          inkMaterial(g, tableStone, '#777a72');
          inkShape(g, tableStoneFace, '#aeb2a3', null);
          g.restore();
        }
      }
      inkMaterial(g, tableStone, '#626f72');
      inkShape(g, tableStoneFace, '#c0c8b7');
      inkShape(g, stoneGrooves, null, '#6d7f81');
    } else if (type === 'gearBench') {
      if (cells > 1) {
        gearMark(g, 'buckler', vertical ? 0 : -gap - 5, vertical ? -gap - 5 : 0);
        gearMark(g, 'pike', vertical ? 0 : gap + 5, vertical ? gap + 5 : 0, 1.12, vertical ? -1.28 : -.35);
      }
      g.translate(0, 2);
      g.scale(cells > 1 ? 1.22 : .84, 1.15);
      drawPropParts(g, propPaths.gearBench);
    } else if (type === 'smelter') {
      if (cells > 1) {
        for (const offset of [-gap - 4, gap + 4]) {
          g.save();
          g.translate(vertical ? 0 : offset, vertical ? offset : 0);
          inkOval(g, '#9d937d', 0, 0, 5.4, 3.1, true);
          inkOval(g, '#5e564b', 0, -.55, 3.2, 1.75);
          g.restore();
        }
      }
      g.translate(0, 3.4);
      g.scale(cells > 1 ? 1.22 : .85, 1.03);
      drawPropParts(g, propPaths.smelter);
    }
  }
  const rackFrame = new Path2D('M-20 8V-8H20V8H17V-4H-17V8Z');
  const jerkyStrip = new Path2D('M-3-3Q0-5 3-3L2 2 3 6-1 7-3 3Z');
  function drawSizedBuilding(g, x, y, type, rotation = 0, cells, ink, snow) {
    if (type === 'kitchen') { drawCookingStove(g, x, y, rotation, cells); return; }
    if (Object.hasOwn(worktops, type)) { drawTable(g, x, y, type, rotation, cells); return; }
    if (story() && (type === 'shelf' || type === 'dryingRack')) {
      const [dx, dy] = tableAxis(type, rotation);
      return illustration.rack(g, x, y, dx, dy, type === 'dryingRack');
    }
    if (story() && ['bed', 'hospitalBed', 'sleepSpot'].includes(type)) {
      return illustration.bed(g, x, y, rotation, cells, type);
    }
    const [width, height] = C.footprintSizes[type];
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.rotate(rotation * Math.PI / 2);
    g.translate((width - 1) * T / 2, (height - 1) * T / 2);
    if (type === 'bed' || type === 'hospitalBed' || type === 'sleepSpot') {
      const floorMat = type === 'sleepSpot', medical = type === 'hospitalBed';
      inkOval(g, '#312b2a61', 1, 16, 8.5, 5);
      inkShape(g, longBed, floorMat ? '#987957' : '#a77755');
      inkShape(g, longPillow, floorMat ? '#c5a886' : '#ede1c8');
      inkMaterial(g, longQuilt, floorMat ? '#c7a66b' : medical ? '#c1cbb0' : '#6f96a8');
      if (medical) inkShape(g, treatmentQuilt, '#9e4b45', null);
      else inkShape(g, quiltFold, null, '#d7caa277');
    } else if (type === 'dryingRack') {
      inkOval(g, '#312b2a61', 0, 8, 20, 3);
      inkShape(g, rackFrame, '#b08859');
      for (const [i, offset] of [-12, -4, 4, 12].entries()) {
        g.save(); g.translate(offset, i % 2 ? 1 : 0); g.rotate(i % 2 ? -.16 : .11);
        inkShape(g, jerkyStrip, i % 2 ? '#ad6949' : '#9a4e42');
        g.restore();
      }
    } else if (type === 'shelf') {
      drawProp(g, -23, -13, type);
      drawProp(g, -1, -13, type);
    } else {
      g.scale(1, 1.9);
      drawProp(g, -12, -13, type);
    }
    g.restore();
  }
  const wallType = type => type === 'door' || Colony.walls.includes(type);
  const fenceType = type => type === 'fence' || type === 'fenceGate';
  function wallMask(joins) {
    return (joins(-1) ? wallLeft : 0) | (joins(1) ? wallRight : 0) |
      (joins(-W) ? wallUp : 0) | (joins(W) ? wallDown : 0);
  }
  function wallFootprint(mask, halfWidth) {
    const part = new Path2D();
    const reach = T / 2 + .75, length = reach - halfWidth;
    part.rect(-halfWidth, -halfWidth, halfWidth * 2, halfWidth * 2);
    if (mask & wallLeft) part.rect(-reach, -halfWidth, length, halfWidth * 2);
    if (mask & wallRight) part.rect(halfWidth, -halfWidth, length, halfWidth * 2);
    if (mask & wallUp) part.rect(-halfWidth, -reach, halfWidth * 2, length);
    if (mask & wallDown) part.rect(-halfWidth, halfWidth, halfWidth * 2, length);
    return part;
  }
  const wallShapes = Array.from({ length: 16 }, (_, mask) => ({
    rim: wallFootprint(mask, 7), face: wallFootprint(mask, 5.6), plan: wallFootprint(mask, 3.7)
  }));
  const fenceRails = Array.from({ length: 16 }, (_, mask) => wallFootprint(mask || (wallLeft | wallRight), 1.5));
  const fencePost = new Path2D('M-2.4 2V-4L0-5.5L2.4-4V2Z');
  const gatePosts = new Path2D('M-11 3V-4L-9-5.5L-7-4V3ZM7 3V-4L9-5.5L11-4V3Z');
  function drawFence(g, x, y, mask) {
    g.save();
    g.translate(x + T / 2, y + T / 2);
    inkMaterial(g, fenceRails[mask], '#bd9365');
    inkMaterial(g, fencePost, '#9a6e4c');
    inkOval(g, '#d7ae7b', -.3, -3.4, 1.05, .6);
    g.restore();
  }
  function drawGateRails(g, open) {
    const leaf = 8 * (1 - open);
    if (leaf < .1) return;
    rect(g, '#362b23', -8, -3, leaf, 5);
    rect(g, '#362b23', 8 - leaf, -3, leaf, 5);
    rect(g, '#be9b68', -8, -2.1, leaf, 2.9);
    rect(g, '#be9b68', 8 - leaf, -2.1, leaf, 2.9);
  }
  function drawGateFrame(g, x, y, rotation, thumb = false) {
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.rotate(rotation * Math.PI / 2);
    rect(g, '#715f4d', -12, -.9, 5, 2.4);
    rect(g, '#715f4d', 7, -.9, 5, 2.4);
    if (thumb) drawGateRails(g, 0);
    inkShape(g, gatePosts, '#a98056');
    g.restore();
  }
  const wallFinish = {
    wall: ['#ab815b', '#cfab79', '#755339'],
    stoneWall: ['#87877f', '#b9b9a5', '#555952'],
    blockWall: ['#a28e77', '#cab79a', '#6f5c4e'],
    ironWall: ['#75888f', '#b5c4c3', '#4c626c']
  };
  const doorVertical = mask => Number(!!(mask & wallUp)) + Number(!!(mask & wallDown)) >
    Number(!!(mask & wallLeft)) + Number(!!(mask & wallRight));
  function drawWallRim(g, x, y, mask) {
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.fillStyle = inkEdge;
    g.fill(wallShapes[mask].rim);
    g.restore();
  }
  function drawWallFace(g, type, x, y, mask, snow) {
    const [face, light, dark] = wallFinish[type];
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.fillStyle = face;
    g.fill(wallShapes[mask].face);
    if (story()) {
      illustration.timber(g, type, mask, wallShapes[mask].face, snow, x + Math.round(y/T)*T * 31);
    } else {
      const horizontal = !mask || (mask & (wallLeft | wallRight)) !== 0;
      const vertical = mask & (wallUp | wallDown);
      const left = mask & wallLeft ? -T / 2 : -4, right = mask & wallRight ? T / 2 : 4;
      const top = mask & wallUp ? -T / 2 : -4, bottom = mask & wallDown ? T / 2 : 4;
      g.save();
      g.clip(wallShapes[mask].face);
      if (horizontal) {
        rect(g, '#efd1a52a', left - .75, -5.6, right - left + 1.5, 2.3);
        rect(g, '#483c483a', left - .75, 4.2, right - left + 1.5, 1.4);
      }
      if (vertical) {
        rect(g, '#efd1a529', -5.6, top - .75, 2.3, bottom - top + 1.5);
        rect(g, '#483c483a', 4.2, top - .75, 1.4, bottom - top + 1.5);
      }
      g.restore();
      g.lineCap = 'butt';
      g.lineWidth = 1;
      g.strokeStyle = snow ? '#dbdfcb' : light;
      g.beginPath();
      if (horizontal) { g.moveTo(left, -4); g.lineTo(right, -4); }
      if (vertical) { g.moveTo(-4, top); g.lineTo(-4, bottom); }
      g.stroke();
      g.strokeStyle = dark;
      g.beginPath();
      if (horizontal) { g.moveTo(left, 4); g.lineTo(right, 4); }
      if (vertical) { g.moveTo(4, top); g.lineTo(4, bottom); }
      g.stroke();
      g.lineWidth = .55;
      g.beginPath();
      if (horizontal) for (let x = left + 1; x < right - 1; x += 3) {
        g.moveTo(x, 3.8); g.lineTo(x + 1.6, 2.2);
      }
      if (vertical) for (let y = top + 1; y < bottom - 1; y += 3) {
        g.moveTo(3.8, y); g.lineTo(2.2, y + 1.6);
      }
      g.stroke();
      if (type === 'wall') {
        g.globalAlpha = .5;
        g.beginPath();
        if (horizontal) { g.moveTo(-3, 1); g.quadraticCurveTo(0, -.1, 3, .7); }
        if (vertical && !horizontal) { g.moveTo(1, -3); g.quadraticCurveTo(.1, 0, .8, 3); }
        g.stroke();
      } else {
        g.globalAlpha = .55;
        g.beginPath();
        if (horizontal) { g.moveTo(-2.5, 3); g.lineTo(-1.5, -.3); g.lineTo(2.5, -1); }
        if (vertical && !horizontal) { g.moveTo(-3, -2.5); g.lineTo(.3, -1.5); g.lineTo(1, 2.5); }
        g.stroke();
      }
    }
    g.restore();
  }
  function paintFloor(g, x, y, index, type) {
    if (story()) return illustration.boards(g, x, y, type);
    const tiled = type === 'tileFloor', stone = type === 'stoneFloor';
    const spacing = stone ? 8 : 6;
    rect(g, tiled ? '#c1ab96' : stone ? '#9097a2' : '#9d7c59', x, y, T, T);
    g.save();
    g.translate(x, y);
    if (!tiled && !stone) {
      for (let row = 0; row < T; row += spacing) {
        const phase = row * 2 + Math.floor(y / T) * 7;
        const joint = ((phase - x) % 36 + 36) % 36;
        const leftTone = noise(Math.floor((x - phase) / 36) + (y + row) * 173);
        const rightTone = noise(Math.floor((x + joint - phase) / 36) + (y + row) * 173);
        rect(g, leftTone > .51 ? '#f2cc9331' : '#55413b25', 0, row, Math.min(joint, T), spacing);
        if (joint < T) rect(g, rightTone > .51 ? '#f2cc9331' : '#55413b25', joint, row, T - joint, spacing);
        rect(g, '#f4d0a548', 0, row + .85, T, .56);
        rect(g, '#5941393d', 0, row + 5.2, T, .65);
      }
    }
    g.lineWidth = .65;
    g.strokeStyle = tiled || stone ? '#62586b70' : '#75513e8a';
    g.beginPath();
    for (let row = 0; row < T; row += spacing) {
      g.moveTo(0, row + .4); g.lineTo(T, row + .4);
      if (tiled || stone) {
        for (let column = (stone && (y + row) % 16 ? 4 : 0); column < T; column += spacing) {
          g.moveTo(column + .3, row); g.lineTo(column + .3, row + spacing);
        }
      } else {
        const joint = ((row * 2 + Math.floor(y / T) * 7 - x) % 36 + 36) % 36;
        if (joint < T) { g.moveTo(joint + .4, row); g.lineTo(joint + .4, row + spacing); }
        const start = 2 + Math.floor(noise(row + index) * 12);
        g.moveTo(start, row + 3.2); g.quadraticCurveTo(start + 4, row + 2.3, start + 8, row + 3);
      }
    }
    g.stroke(); g.restore();
  }
  const floorQuadrants = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  function floorUnderWall(g, x, y, col, row, tiles, indoors, ink) {
    const half = T / 2;
    const surface = (dx, dy) => {
      const tile = neighbor(tiles, col + dx, row + dy);
      if (!tile || wallType(tile.type)) return null;
      if (tile.floor) return tile.floorKind ?? 'floor';
      return indoors[(row + dy) * W + col + dx] ? 'earth' : null;
    };
    const west = surface(-1, 0), east = surface(1, 0);
    const north = surface(0, -1), south = surface(0, 1);
    const materials = new Map();
    for (const [dx, dy] of floorQuadrants) {
      const horizontal = dx < 0 ? west : east, vertical = dy < 0 ? north : south;
      // Only a corner made of two wall arms shares the diagonally adjacent room.
      const corner = wallType(neighbor(tiles, col + dx, row)?.type) &&
        wallType(neighbor(tiles, col, row + dy)?.type) ? surface(dx, dy) : null;
      const sides = [horizontal, vertical, corner];
      const material = sides.find(side => side && side !== 'earth') ?? sides.find(Boolean);
      if (!material) continue;
      if (!materials.has(material)) materials.set(material, new Path2D());
      materials.get(material).rect(x + (dx > 0 ? half : 0), y + (dy > 0 ? half : 0), half, half);
    }
    for (const [material, area] of materials) {
      if (material === 'earth') {
        g.fillStyle = ink ? '#a38a69' : '#887252';
        g.fill(area);
      } else {
        g.save();
        g.clip(area);
        paintFloor(g, x, y, row * W + col, material);
        g.restore();
      }
    }
  }
  const artTiles = {};
  function projectArt(g, x, y, type, rotation, ink) {
    const tile = artTiles[type] ?? (artTiles[type] = { type, variant: 0, ready: 0 });
    if (type === 'platform') drawPlatform(g, x, y, false);
    else if (type === 'fence') drawFence(g, x, y, wallLeft | wallRight);
    else if (type === 'fenceGate') drawGateFrame(g, x, y, rotation ?? 0, true);
    else if (Colony.floors.includes(type)) paintFloor(g, x, y, 0, type);
    else if (type === 'roof') ColonyRoofs.thumbnail(g,x,y,illustration);
    else {
      sprite(g, x, y, 0, rotation === undefined ? tile : { ...tile, rotation }, false, ink);
      if (type === 'door') {
        g.save();
        g.translate(x + T / 2, y + T / 2);
        illustration.portal(g, !!(rotation & 1), 0, false);
        g.restore();
      } else if (wallType(type)) {
        const mask = wallLeft | wallRight;
        if (story()) illustration.sill(g, x, y, mask, wallShapes[mask].rim, type);
        drawWallRim(g, x, y, mask);
        drawWallFace(g, type, x, y, mask, false);
      }
    }
  }
  function buildThumb(type, graphics = activeTileset) {
    const previous = activeTileset;
    activeTileset = graphics;
    try { return paintThumb(type, graphics); }
    finally { activeTileset = previous; }
  }
  function paintThumb(type, graphics) {
    const canvas = document.createElement('canvas');
    canvas.className = 'build-art';
    canvas.width = 64; canvas.height = 68;
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    const ink = cool(graphics), footprint = C.footprintSizes[type];
    if (footprint) {
      const [width, height] = footprint;
      const scale = Math.min(60 / (width * T), 57 / (height * T));
      g.translate((64 - width * T * scale) / 2, (68 - height * T * scale) / 2);
      g.scale(scale, scale);
      drawSizedBuilding(g, 0, 0, type, 0, width * height, ink);
    } else {
      const tall = ['hut', 'damagedHut', 'beacon', 'ruins', 'oldMill'].includes(type);
      const cabin = isCabin(type);
      const scale = cabin ? 1.4 : tall ? 1.8 : 2;
      g.translate(cabin ? 15 : tall ? 10 : 8, cabin ? 32 : tall ? 27 : 14);
      g.scale(scale,scale);
      projectArt(g, 0, 0, type, undefined, ink);
    }
    return canvas;
  }
  function planMark(g, x, y, type, color, connected = () => false, rotation, ink) {
    g.strokeStyle = color;
    g.fillStyle = color;
    const outline = (dx, dy, w, h) => g.strokeRect(x + dx + .5, y + dy + .5, w, h);
    if (wallType(type)) {
      const mask = wallMask(connected);
      g.save();
      g.translate(x + T / 2, y + T / 2);
      g.fill(wallShapes[mask].plan);
      if (type === 'door') {
        g.rotate((rotation ?? Number(doorVertical(mask))) * Math.PI / 2);
        g.fillStyle = '#2c463c';
        g.fillRect(-1, -3, 2, 6);
      }
      g.restore();
    } else if (fenceType(type)) {
      const mask = wallMask(connected);
      if (type === 'fenceGate') drawGateFrame(g, x, y, rotation ?? Number(doorVertical(mask)), true);
      else {
        g.save(); g.translate(x + T / 2, y + T / 2);
        g.fill(fenceRails[mask]); g.restore();
      }
    } else if (rotation !== undefined && Colony.rotatableBuilds.includes(type)) {
      g.save();
      g.globalAlpha = .82;
      projectArt(g, x, y, type, rotation, ink);
      g.restore();
      outline(1, 1, 21, 21);
    } else if (type === 'barricade') {
      projectArt(g, x, y, type, undefined, ink);
      outline(2, 2, 19, 19);
    } else if (type === 'bed') {
      outline(6, 3, 11, 17); outline(8, 5, 7, 4);
    } else if (type === 'platform') {
      drawPlatform(g, x, y, false);
      outline(1, 1, 21, 21);
    } else if (Colony.floors.includes(type)) {
      outline(4, 4, 15, 15);
      g.fillRect(x + 5, y + 9, 14, 1); g.fillRect(x + 5, y + 14, 14, 1);
    } else if (type === 'stockpile') {
      outline(3, 5, 17, 13);
      g.fillRect(x + 7, y + 9, 10, 1); g.fillRect(x + 11, y + 13, 2, 4);
    } else if (type === 'clearArea' || type === 'chopArea') {
      g.beginPath(); g.moveTo(x + 7, y + 20); g.lineTo(x + 17, y + 6); g.stroke();
      rect(g, color, x + 11, y + 5, 8, 4);
    } else if (type === 'berryArea') {
      inkOval(g, color, x + 9, y + 10, 2.5, 2.5, true);
      inkOval(g, color, x + 15, y + 10, 2.5, 2.5, true);
      inkOval(g, color, x + 12, y + 15, 2.7, 2.7, true);
    } else if (type === 'fish') {
      g.beginPath();
      g.ellipse(x + 12, y + 12, 6, 3, 0, 0, 2 * Math.PI);
      g.moveTo(x + 16, y + 12); g.lineTo(x + 20, y + 8); g.lineTo(x + 20, y + 16); g.closePath();
      g.stroke();
      rect(g, color, x + 9, y + 11.6, 1, 1);
    } else if (type === 'mineArea') {
      g.beginPath(); g.moveTo(x + 7, y + 18); g.lineTo(x + 15, y + 8);
      g.moveTo(x + 9, y + 7); g.lineTo(x + 15, y + 8); g.lineTo(x + 19, y + 13); g.stroke();
    } else if (type === 'dismantle' || type === 'cancel' || type === 'removeStockpile') {
      g.beginPath(); g.moveTo(x + 5, y + 5); g.lineTo(x + 19, y + 19);
      g.moveTo(x + 19, y + 5); g.lineTo(x + 5, y + 19); g.stroke();
    } else if (Object.hasOwn(Colony.builds, type)) {
      g.save();
      g.globalAlpha = .82;
      projectArt(g, x, y, type, undefined, ink);
      g.restore();
      outline(1, 1, 21, 21);
    } else {
      outline(5, 5, 13, 13); outline(9, 9, 5, 5);
    }
  }
  // Only permanent, material-consuming projects get a frame. Clearing,
  // demolition and free designations keep their own order marks.
  function constructionStep({ order:type, buildWork }) {
    if (!type || !Object.hasOwn(C.builds,type) || !C.builds[type].cost) return null;
    if (!buildWork) return 0;
    return Math.min(15, Math.ceil(16 * buildWork / C.builds[type].time));
  }
  function constructionStage(order, buildWork) {
    const step = constructionStep({ order, buildWork });
    if (!step || buildWork >= C.builds[order].time) return '';
    if (C.floors.includes(order) || order === 'platform') return 'Укладка настила';
    if (order === 'roof') return step<9 ? 'Стропила' : 'Кровля';
    if (order === 'plot' || order === 'herbs') return 'Обустройство грядки';
    if (step<5) return 'Основание';
    if (order === 'stoneWall' || order === 'blockWall') return 'Кладка';
    if (order === 'ironWall') return 'Монтаж секций';
    if (wallType(order) || fenceType(order)) return step<10 ? 'Стойки' : 'Сборка';
    if (!C.footprintSizes[order] && !tallProjects.has(order)) return 'Сборка';
    return step<10 ? 'Каркас' : 'Отделка';
  }
  const tallProjects = new Set(['hut','infirmary','pantry','beacon','powerStation']);
  const frameWood = ['#b77842','#ffcb79','#724033'];
  const frameMetal = ['#a05738','#ffb46d','#663d40'];
  function buildingBeam(g, x, y, endX, endY, width, finish = frameWood) {
    const length = Math.hypot(endX-x,endY-y);
    g.save();
    g.translate(x,y);
    g.rotate(Math.atan2(endY-y,endX-x));
    const h = width/2;
    const beam = roundedPath(-.45,-h,length+.9,width,.55);
    inkMaterial(g,beam,finish[0]);
    rect(g,finish[2],0,h-.95,length,.95);
    rect(g,finish[1],0,-h+.12,length,.78);
    if (length>6) {
      rect(g,contour,.75,-.4,.85,.85);
      rect(g,contour,length-1.6,-.4,.85,.85);
    }
    g.restore();
  }
  function wallInProgress(g, s, pos, type, step, snow) {
    const joins = wallMask(offset => neighboringWalls(s.tiles,pos,offset,true,fenceType(type)));
    const vertical = C.entrances.includes(type) && s.tiles[pos].orderRotation !== undefined ?
      !!(s.tiles[pos].orderRotation & 1) : doorVertical(joins);
    const axis = vertical ? wallUp | wallDown : wallLeft | wallRight;
    const mask = joins || (fenceType(type) || type === 'door' ? axis : 0);
    const finish = wallFinish[type] ?? frameWood;
    const timber = fenceType(type) || type === 'wall' || type === 'door';
    const x = pos%W*T+12, y = Math.floor(pos/W)*T+12;
    g.save();
    g.translate(x,y);
    const foot = step<7 || fenceType(type) ? wallShapes[mask].plan : wallShapes[mask].face;
    // Keep the bottom course flush with its neighbours as the upper layers rise.
    g.save();
    g.translate(0,2);
    inkShape(g,foot,finish[2]);
    g.restore();
    const height = step*.34;
    g.save();
    g.translate(0,-height);
    inkMaterial(g,foot,finish[0]);
    g.clip(foot);
    if (vertical) g.rotate(Math.PI/2);
    const half = step<7 || fenceType(type) ? 3.7 : 5.6;
    rect(g, snow ? '#e5f1ee' : finish[1], -13,-half,26,1.3);
    rect(g, finish[2], -13,half-1.6,26,1.6);
    const spacing = timber ? 4 : 8;
    for (let i=-12+(step>=10 ? spacing/2 : 0); i<12; i+=spacing) {
      rect(g,finish[2],i,-12,.85,24);
      rect(g,finish[1],i+1,-12,.75,24);
      if (type === 'ironWall') inkOval(g,'#d7e6ea',i+3,-1.7,.8,.8,true);
    }
    g.restore();
    if (step>=5 && timber) {
      const a = vertical ? 0 : mask & wallLeft ? -8 : -3;
      const b = vertical ? 0 : mask & wallRight ? 8 : 3;
      const back = vertical && (mask & wallUp) ? -5 : 2;
      const front = vertical && (mask & wallDown) ? 9 : 2;
      const h = 3+step*.57;
      buildingBeam(g,a,back,a,back-h,3);
      if (step>=7) buildingBeam(g,b,front,b,front-h,3);
      if (step>=10 && !vertical) buildingBeam(g,a,1,b,2-h,2);
      if (step>=12) buildingBeam(g,a,back-h,b,front-h,2.7);
    }
    g.restore();
  }
  function drawBuildingSite(g, s, pos, cells, type, step, ink, snow) {
    const tile = s.tiles[pos], x = pos%W*T, y = Math.floor(pos/W)*T;
    const wall = wallType(type) || fenceType(type);
    const tall = tallProjects.has(type);
    const flat = type === 'plot' || type === 'herbs' || type === 'platform';
    const small = !tall && !flat && cells.length === 1;
    const material = C.material(type);
    const finish = material === 'wood' ? frameWood : material === 'copper' ? frameMetal :
      material === 'blocks' ? wallFinish.blockWall : material === 'iron' ? wallFinish.ironWall : wallFinish.stoneWall;
    const left = Math.min(...cells.map(p=>p%W))*T, top = Math.min(...cells.map(p=>Math.floor(p/W)))*T;
    const width = (Math.max(...cells.map(p=>p%W))+1)*T-left;
    const height = (Math.max(...cells.map(p=>Math.floor(p/W)))+1)*T-top;
    const drawPlan = () => {
      if (cells.length>1) drawSizedBuilding(g,x,y,type,tile.orderRotation,cells.length,ink,snow);
      else if (type === 'plot') sprite(g,x,y,pos,{ type },snow,ink,'fallow');
      else projectArt(g,x,y,type,tile.orderRotation,ink);
    };
    g.save();
    if (wall) {
      if (step) wallInProgress(g,s,pos,type,step,snow);
      else planMark(g,x,y,type,tile.delivered ? '#edbe7b' : '#b2e5cd',
        offset=>neighboringWalls(s.tiles,pos,offset,true,fenceType(type)),tile.orderRotation,ink);
    } else {
      outlineCells(g,cells,tile.delivered || step ? '#edbe7b' : '#b2e5cd');
      // The translucent silhouette keeps the intended object and rotation legible.
      g.save();
      g.globalAlpha = step ? .28 : .54;
      drawPlan();
      g.restore();
      if (step) {
        const l = left+(small?6:4), r = left+width-(small?6:4), back = top+(small?12:7), front = top+height-6;
        const h = flat || small ? 0 : Math.min(tall ? 10 : 6, Math.max(0,step-4)*(tall ? 2 : 1.4));
        buildingBeam(g,l,front,r,front,3.8,finish);
        buildingBeam(g,l,back,l,front,2.7,finish);
        if (step>=3) buildingBeam(g,l,back,r,back,2.7,finish);
        if (step>=4) buildingBeam(g,r,back,r,front,2.7,finish);
        // Crosspieces follow the footprint, with upright posts in screen space
        // so the front edge stays at the bottom after a quarter turn.
        for (let i=1; i<cells.length && step>=i+2; i++) {
          if (width>height) buildingBeam(g,left+i*T,back,left+i*T,front,2.3,finish);
          else buildingBeam(g,l,top+i*T,r,top+i*T,2.3,finish);
        }
        if (h && !(tall && step>=13)) {
          buildingBeam(g,l,back,l,back-h,2.6);
          if (step>=6) buildingBeam(g,r,back,r,back-h,2.6);
          if (step>=7) buildingBeam(g,l,back-h,r,back-h,2.7);
          if (step>=8) {
            buildingBeam(g,l,front,l,front-h,2.8);
            buildingBeam(g,r,front,r,front-h,2.8);
            buildingBeam(g,l,back-h,l,front-h,2.2);
            buildingBeam(g,r,back-h,r,front-h,2.2);
            buildingBeam(g,l,front,l+Math.min(12,width-8),front-h,2.2);
          }
          if (step>=9) buildingBeam(g,l,front-h,r,front-h,2.8,finish);
          if (tall && type !== 'beacon' && step>=9) {
            buildingBeam(g,l-1,front-h,x+12,front-h-10,2.6);
            buildingBeam(g,x+12,front-h-10,r+1,front-h,2.6);
          }
        }
        // Fit the real cladding, boards or work surface over the supporting frame.
        const start = flat || small ? 1 : 8;
        if (step>start) {
          const fraction = (step-start)/(16-start);
          g.save();
          g.beginPath();
          if (width>height) g.rect(left-2,top-12,width*fraction+2,height+14);
          else {
            const fitted = (height+(tall ? 8 : 0))*fraction;
            g.rect(left-2,top+height-fitted,width+4,fitted+2);
          }
          g.clip();
          drawPlan();
          g.restore();
        }
      }
    }
    if (tile.delivered && step<7) {
      g.save();
      g.translate(left+width-8,top+height-9);
      const scale = step ? .64 : .93;
      g.scale(scale,scale);
      drawCargo(g,s,{ key:material, amount:tile.delivered },0,0,false,ink);
      g.restore();
    }
    g.restore();
  }
  function outlineCells(g, cells, color) {
    if (!cells.length) return;
    let left = W, right = 0, top = H, bottom = 0;
    for (const pos of cells) {
      const col = pos % W, row = Math.floor(pos / W);
      left = Math.min(left, col);
      right = Math.max(right, col);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
    }
    g.strokeStyle = color;
    g.strokeRect(left * T + .5, top * T + .5, (right - left + 1) * T - 1, (bottom - top + 1) * T - 1);
  }
  function selectionEllipse(g, x, y, rx, ry, color) {
    g.save();
    if (story()) {
      g.strokeStyle = '#172139';
      g.lineWidth = 2.4;
      g.beginPath(); g.ellipse(x,y,rx,ry,0,0,Math.PI*2); g.stroke();
      for (const dx of [-rx,rx]) inkOval(g,color,x+dx,y,1.63,1.63,true);
    }
    g.strokeStyle = color;
    g.lineWidth = 1;
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  function outlineArea(g, inside, left, right, firstRow, lastRow) {
    g.strokeStyle = '#e7bd88';
    g.beginPath();
    for (let row = firstRow; row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col;
      if (!inside(pos)) continue;
      const x = col * T, y = row * T;
      if (!col || !inside(pos - 1)) { g.moveTo(x, y); g.lineTo(x, y + T); }
      if (col === W - 1 || !inside(pos + 1)) { g.moveTo(x + T, y); g.lineTo(x + T, y + T); }
      if (!inside(pos - W)) { g.moveTo(x, y); g.lineTo(x + T, y); }
      if (!inside(pos + W)) { g.moveTo(x, y + T); g.lineTo(x + T, y + T); }
    }
    g.stroke();
  }
  function wallNeighbor(pos, offset) {
    if ((offset === -1 && pos % W === 0) || (offset === 1 && pos % W === W - 1)) return undefined;
    return pos + offset;
  }
  function neighboringWalls(tiles, pos, offset, planned = false, fences = false) {
    const tile = tiles[wallNeighbor(pos, offset)];
    const type = (planned ? Colony.blueprint(tile) : null) ?? tile?.type;
    return wallType(type) || (fences && fenceType(type));
  }
  function doorRotation(tiles, pos, planned, type = tiles[pos]?.type) {
    return Number(doorVertical(wallMask(offset => neighboringWalls(tiles, pos, offset, planned, type === 'fenceGate'))));
  }
  let landscapeState, landscapeTick, landscapeInk, groundBounds, rasterScale;
  const overview = document.createElement('canvas');
  const overviewContext = overview.getContext('2d');
  let overviewState, overviewTick, overviewInk, overviewSnow;
  let terrainRevision = 0;
  function invalidateTerrain() { landscapeState = overviewState = null; terrainRevision++; }
  function overviewTerrain(s, ink) {
    const cover = C.seasonTransition(s).snow;
    if (overviewState === s && overviewTick === s.tick && overviewInk === ink && overviewSnow === cover) return;
    if (overview.width !== W || overview.height !== H) { overview.width = W; overview.height = H; }
    const image = overviewContext.createImageData(W, H), palette = ink ? inkPalettes : activeTileset === 'story' ? storyPalettes : valleyPalettes;
    const symbols = { tree: ink ? '#405042' : '#43593c', ironVein: '#7d8c9a', copperVein: '#ac7757', rock: '#8a8980',
      boulder: '#76786f', path: '#ab885d', bridge: '#c5a77a', platform: '#cb9d68', wreck: '#765642', field: '#947647' };
    if (story()) Object.assign(symbols, {
      tree: '#215449', rock: '#737589', boulder: '#a39c90', ironVein: '#91d9ff',
      copperVein: '#f08c49', field: '#dbab47', path: '#e8b26a', bridge: '#f4cc8a'
    });
    const frost = palette.frost[story() ? 0 : 1];
    const colors = new Map();
    for (let pos = 0; pos < s.tiles.length; pos++) {
      const tile = s.tiles[pos];
      const land = wet(tile.type) ? palette.water[0] : (palette[tile.biome] ?? palette.grass)[0];
      const built = wallType(tile.type) || Object.hasOwn(C.builds, tile.type);
      const color = tile.order ? '#c0cdb0' : story() && built && !symbols[tile.type] ? '#863e32' :
        tile.floor ? '#b0936f' : symbols[tile.type] ?? (built ? '#b88963' : land);
      const winter = color === land && !wet(tile.type) ? frost :
        story() && color === symbols.tree ? '#507c7e' : color;
      const key = winter === color ? color : color + winter;
      if (!colors.has(key)) {
        const a = parseInt(color.slice(1),16), b = parseInt(winter.slice(1),16);
        const channel = shift => Math.round((a >> shift & 255)*(1-cover) + (b >> shift & 255)*cover);
        colors.set(key, channel(16)<<16 | channel(8)<<8 | channel(0));
      }
      const rgb = colors.get(key), offset = pos * 4;
      image.data[offset] = rgb >> 16;
      image.data[offset + 1] = rgb >> 8 & 255;
      image.data[offset + 2] = rgb & 255;
      image.data[offset + 3] = 255;
    }
    overviewContext.putImageData(image, 0, 0);
    overviewState = s; overviewTick = s.tick; overviewInk = ink; overviewSnow = cover;
  }
  const stockpileColors = { all: '#b5e2cc', food: '#ecd190', materials: '#a9c8df', meds: '#dbb9e5', carcasses: '#e8ae9a',
    gear: '#e3bd79', bodies: '#cab7aa' };
  function drawStockpiles(g, s, left, right, firstRow, lastRow, zone) {
    for (let row = firstRow; row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col, tile = s.tiles[pos];
      if (!tile.stockpile || (zone && !C.inZone(s, pos, zone))) continue;
      const filter = tile.stockpileFilter;
      const tint = Array.isArray(filter) ? (filter.length ? '#b5c8e8' : '#a6aeb2') : stockpileColors[filter] ?? stockpileColors.all;
      const x = col * T, y = row * T;
      rect(g, tint + '38', x + 1, y + 1, T - 2, T - 2);
      planMark(g, x, y, 'stockpile', tint + 'ad');
    }
  }
  function terrainKey(tile, s, pos) {
    const status = C.crops.includes(tile.type) ? C.cropStage(s, tile) : s.tick >= tile.ready ? '+' : '';
    return tile.type + (tile.platformWater ?? '') + (tile.biome ?? '') + tile.variant + (tile.floor ? tile.floorKind ?? '=' : '') + (tile.order || '') +
      (tile.afterCut || '') + (tile.urgent ? '!' : '') + (tile.delivered !== undefined ? '*' : '') +
      (tile.rotation ?? '-') + (tile.orderRotation ?? '-') + (tile.kitchenLink ?? '-') + (tile.partOf ?? '-') + (tile.buried ?? '-') +
      status + (s.layerQueue?.[pos]?.map(plan => plan.order).join(',') ?? '') +
      (tile.plantedCrop ?? '') + (s.tick < tile.bareUntil ? '-' : '') + (tile.storedWater ? '~' : '') +
      (s.tick < tile.scorchedUntil ? 'X' : '') +
      (tile.buildCost !== undefined ? 'D' + tile.delivered : '') +
      (tile.buildWork ? 'B' + constructionStep(tile) : '');
  }
  // An even gutter keeps tiles aligned to whole raster pixels at 1.5×.
  const chunkSize = 8, chunkGutter = 4, terrainChunks = new Map();
  let chunkState, chunkInk, chunkScale;
  function drawTerrainChunks(g, world, ink, canvas, movingTiles, animateFoliage, cover, s) {
    const { a: zoomX, d: zoomY, e: mapX, f: mapY } = g.getTransform();
    const density = Math.max(zoomX, zoomY);
    const scale = density >= 2.6 ? 3 : density >= 1.7 ? 2 : density >= 1.15 ? 1.5 : 1;
    if (chunkState !== world || chunkInk !== ink || chunkScale !== scale) {
      chunkState = world; chunkInk = ink; chunkScale = scale;
      terrainChunks.clear();
    }
    const left = Math.max(0, -mapX / (zoomX * T));
    const top = Math.max(0, -mapY / (zoomY * T));
    const right = Math.min(W, (canvas.width - mapX) / (zoomX * T));
    const bottom = Math.min(H, (canvas.height - mapY) / (zoomY * T));
    const layers = terrainLayers(cover), rooms = C.enclosedTiles(world);
    const visible = [], dirty = [];
    for (let y = Math.floor(top / chunkSize) * chunkSize; y < bottom; y += chunkSize) {
      for (let x = Math.floor(left / chunkSize) * chunkSize; x < right; x += chunkSize) {
        const id = y * W + x;
        const chunk = terrainChunks.get(id) ?? { x, y, layers:{}, width: Math.min(chunkSize, W - x), height: Math.min(chunkSize, H - y) };
        terrainChunks.delete(id); terrainChunks.set(id, chunk);
        visible.push(chunk);
        if (chunk.tick !== s.tick || chunk.revision !== terrainRevision || chunk.reduced !== (movingTiles === null) ||
            chunk.animateFoliage !== animateFoliage) {
          const cells = [];
          let signature = activeTileset + animateFoliage;
          // Include overhanging art in the gutter, even when a three-cell building starts in another chunk.
          for (let row = Math.max(0, y - 3); row < Math.min(H, y + chunk.height + 3); row++) {
            for (let col = Math.max(0, x - 3); col < Math.min(W, x + chunk.width + 3); col++) {
              const pos = row * W + col;
              cells.push(pos);
              signature += (rooms[pos] ? 'I' : 'O') + terrainKey(s.tiles[pos], s, pos) + (movingTiles?.has(pos) ? '~|' : '|');
            }
          }
          if (chunk.animateFoliage !== animateFoliage) chunk.layers = {};
          Object.assign(chunk, { signature, cells, tick: s.tick, revision: terrainRevision, reduced: movingTiles === null, animateFoliage });
        }
        if (layers.length === 1) delete chunk.layers[!layers[0]];
        for (const snow of layers) {
          if (chunk.layers[snow]?.painted !== chunk.signature) dirty.push({chunk,snow});
        }
      }
    }
    if (dirty.length) {
      const distance = chunk => Math.abs(chunk.x + chunk.width / 2 - (left + right) / 2) +
        Math.abs(chunk.y + chunk.height / 2 - (top + bottom) / 2);
      // Fill missing pieces of the map before spending the frame on a second coat.
      dirty.sort((a, b) => Number(a.snow !== layers[0]) - Number(b.snow !== layers[0]) ||
        distance(a.chunk) - distance(b.chunk));
      const deadline = performance.now() + 9;
      for (const {chunk,snow} of dirty) {
        const layer = chunk.layers[snow] ??= {surface:document.createElement('canvas')};
        layer.surface.width = (chunk.width * T + chunkGutter * 2) * scale;
        layer.surface.height = (chunk.height * T + chunkGutter * 2) * scale;
        const ctx = layer.surface.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, (chunkGutter - chunk.x * T) * scale, (chunkGutter - chunk.y * T) * scale);
        paintLandscape(ctx, s, chunk.cells, ink, snow, rooms, movingTiles, animateFoliage);
        layer.painted = chunk.signature;
        if (performance.now() >= deadline) break;
      }
    }
    if (visible.some(chunk => !chunk.layers.false && !chunk.layers.true)) {
      overviewTerrain(s, ink);
      // The cartographic overview doubles as a wash while the detailed chunks are painted.
      // Interpolate this temporary layer so the view never flashes solid squares at walking zoom.
      g.imageSmoothingEnabled = true;
      g.drawImage(overview, 0, 0, WIDTH, HEIGHT);
    }
    g.save();
    g.resetTransform();
    for (const chunk of visible) {
      const { x, y, width, height } = chunk;
      const surface = (chunk.layers.false ?? chunk.layers.true)?.surface;
      if (!surface) continue;
      const x0 = mapX + x * T * zoomX, y0 = mapY + y * T * zoomY;
      const x1 = mapX + (x + width) * T * zoomX, y1 = mapY + (y + height) * T * zoomY;
      const clipX = Math.round(x0), clipY = Math.round(y0);
      // Clip neighbors to the same physical pixel and sample their gutter through the shared camera transform.
      g.save();
      g.beginPath();
      g.rect(clipX, clipY, Math.round(x1) - clipX, Math.round(y1) - clipY);
      g.clip();
      g.setTransform(zoomX,0,0,zoomY,mapX,mapY);
      drawTerrainPair(g, chunk.layers, cover, x * T - chunkGutter, y * T - chunkGutter,
        surface.width / scale, surface.height / scale);
      g.restore();
    }
    g.restore();
    const maxCached = Math.min(72, Math.floor(10_000_000 / layers.length / ((chunkSize * T + 2 * chunkGutter) * scale) ** 2));
    while (terrainChunks.size > Math.max(maxCached, visible.length)) terrainChunks.delete(terrainChunks.keys().next().value);
  }
  let landscapeReduced, landscapeFoliage, landscapeRooms;
  function landscape(world, ink, canvas, view, movingTiles, animateFoliage, cover, s) {
    const layers = terrainLayers(cover);
    if (layers.length === 1) delete ground[!layers[0]];
    const bound = (value, size) => Math.max(0, Math.min(size, value));
    const x0 = bound(Math.floor(-view.x / (view.scale * T)), W);
    const x1 = bound(Math.ceil((canvas.width - view.x) / (view.scale * T)), W);
    const y0 = bound(Math.floor(-view.y / (view.scale * T)), H);
    const y1 = bound(Math.ceil((canvas.height - view.y) / (view.scale * T)), H);
    const fits = groundBounds && x0 >= groundBounds[0] + Number(groundBounds[0] > 0) &&
      y0 >= groundBounds[1] + Number(groundBounds[1] > 0) &&
      x1 <= groundBounds[2] - Number(groundBounds[2] < W) && y1 <= groundBounds[3] - Number(groundBounds[3] < H);
    const scale = Math.min(3, Math.max(.5, Math.round(view.scale * (view.ratio ?? 1) * 2) / 2));
    if (fits && rasterScale === scale && landscapeState === world && landscapeTick === s.tick && landscapeInk === ink &&
        landscapeReduced === (movingTiles === null) && landscapeFoliage === animateFoliage &&
        layers.every(snow => ground[snow])) return;
    if (!fits) groundBounds = [bound(x0 - 5, W), bound(y0 - 5, H), bound(x1 + 5, W), bound(y1 + 5, H)];
    landscapeState = world;
    landscapeTick = s.tick;
    landscapeInk = ink;
    landscapeReduced = movingTiles === null;
    landscapeFoliage = animateFoliage;
    rasterScale = scale;
    const visible = [];
    const [left, top, right, bottom] = groundBounds;
    let key = s.seed + ':' + s.mapVersion + ':' + activeTileset + ':' + rasterScale + ':' + animateFoliage + ':' +
      groundBounds.join(',') + ':';
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const index = y * W + x, tile = s.tiles[index];
      visible.push(index);
      key += terrainKey(tile, s, index) + (movingTiles?.has(index) ? '~|' : '|');
    }
    // A wall outside the visible band can still enclose a room inside it.
    for (let index = 0; index < s.tiles.length; index++) {
      const type = s.tiles[index].type;
      if (wallType(type) || fenceType(type)) key += index + ',';
    }
    if (layers.every(snow => ground[snow]?.painted === key)) return;
    landscapeRooms = s.tiles.some(tile => C.walls.includes(tile.type)) ? C.enclosedTiles(world) : [];
    const width = Math.ceil(((groundBounds[2] - groundBounds[0]) * T + 2 * SIDE) * rasterScale);
    const height = Math.ceil(((groundBounds[3] - groundBounds[1]) * T + OVERHANG + SIDE) * rasterScale);
    for (const snow of layers) {
      if (ground[snow]?.painted === key) continue;
      const layer = ground[snow] ??= {surface:document.createElement('canvas')};
      const surface = layer.surface;
      if (surface.width !== width || surface.height !== height) {
        surface.width = width;
        surface.height = height;
      }
      const ctx = surface.getContext('2d');
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.setTransform(rasterScale, 0, 0, rasterScale, (SIDE - groundBounds[0] * T) * rasterScale,
        (OVERHANG - groundBounds[1] * T) * rasterScale);
      paintLandscape(ctx, s, visible, ink, snow, landscapeRooms, movingTiles, animateFoliage);
      ctx.restore();
      layer.painted = key;
    }
  }
  function treeBehindStructure(s, pos) {
    const behind = s.tiles[pos - W];
    return behind && (Object.hasOwn(Colony.builds, behind.type) || C.buildingAnchor(s, pos - W) !== pos - W ||
      behind.type === 'damagedHut' || Colony.blueprint(behind));
  }
  function foliageMoves(s, pos, indoors) {
    const tile = s.tiles[pos];
    if (tile.floor || tile.stockpile || tile.order && tile.order !== 'wood' && tile.order !== 'forage') return false;
    if (tile.order && (C.blueprint(tile) || tile.partOf !== undefined)) return false;
    return tile.type === 'tree' ? !treeBehindStructure(s, pos) : !indoors[pos] && C.berryBush(tile);
  }
  function drawOrder(g, x, y, order) {
    g.strokeStyle = '#f2c689'; g.setLineDash([3, 2]);
    g.strokeRect(x + 2.5, y + 3.5, 19, 17);
    g.setLineDash([]);
    if (order === 'wood' || order === 'clearPlants') planMark(g, x, y, 'chopArea', '#f2c689');
    else if (order === 'forage') planMark(g, x, y, 'berryArea', '#f2bfad');
    else if (order === 'fish') planMark(g, x, y, 'fish', '#b6e0d4');
    else {
      rect(g, '#c8a374', x + 6, y + 9, 12, 2);
      rect(g, '#917047', x + 8, y + 13, 11, 2);
    }
  }
  function drawTileObject(g, s, pos, ink, snow) {
    const tile = s.tiles[pos], x = pos % W * T, y = Math.floor(pos / W) * T;
    const cells = C.footprintSizes[tile.type] ? C.buildingCells(s, pos).length : 1;
    if (cells > 1) drawSizedBuilding(g, x, y, tile.type, tile.rotation, cells, ink, snow);
    else {
      const vein = veinTypes.has(tile.type) ? veinConnections(s.tiles, pos) : 0;
      if (vein) drawConnectedVein(g, x, y, s.tiles, pos, vein, snow, ink);
      else sprite(g, x, y, pos, tile, snow, ink, C.crops.includes(tile.type) ? C.cropStage(s, tile) : undefined, true);
    }
  }
  function paintLandscape(ctx, s, visible, ink, snow, indoors, movingTiles, animateFoliage) {
    if (!visible.length) return;
    paintGroundWash(ctx, s, visible, ink, snow);
    const waterRamps = terrainRamps(ink).water;
    if (story()) illustration.river(ctx, s.tiles, visible, W, waterSurface, snow, ctx.createPattern(waterTexture, 'repeat'),
      (g, pos) => drawTree(g, pos, s.tiles[pos], snow, ink));
    for (const index of visible) {
      const tile = s.tiles[index];
      const col = index % W, row = Math.floor(index / W);
      const x = col * T, y = row * T;
      const variation = index * 199 + s.seed;
      const shade = groundShade(col, row, s.seed), isWater = waterSurface(tile);
      if (isWater && !story()) {
        rect(ctx, waterRamps[shade], x, y, T, T);
        drawWaterTexture(ctx, x, y);
      }
      if (!story() || snow && !isWater) terrainMarks(ctx, x, y, variation, isWater, snow);
      if (indoors[index]) rect(ctx, ink ? '#a38a69' : '#887252', x, y, T, T);
      if (tile.platformWater || tile.type === 'platform') drawPlatform(ctx, x, y, snow && !indoors[index]);
      if (wallType(tile.type)) floorUnderWall(ctx, x, y, col, row, s.tiles, indoors, ink);
      else if (tile.floor) paintFloor(ctx, x, y, index, tile.floorKind);
      else if (isWater && !tile.platformWater && tile.type !== 'platform') {
        if (!story()) banks(ctx, x, y, col, row, s.tiles, variation, snow, ink);
        if (story() && tile.type === 'bridge') {
          const mask = wallMask(offset => track(s.tiles[wallNeighbor(index, offset)]?.type));
          illustration.footbridge(ctx, x, y, mask, index, snow);
        } else if (tile.type === 'bridge' || tile.type === 'wreck') drawBridge(ctx, x, y, tile.type);
      } else if (tile.type === 'path') {
        drawTrack(ctx, x, y, col, row, s.tiles, variation, shade, ink, snow);
      } else if (!isWater && !indoors[index]) {
        if (C.berryBush(tile)) {
          if (!movingTiles?.has(index) && !(animateFoliage && foliageMoves(s, index, indoors))) {
            berries(ctx, x, y, variation, C.berriesReady(s, tile), ink, snow);
          }
        }
        else if (snow && ['grass', 'tree', 'rock', 'stump'].includes(tile.type)) groundSnow(ctx, x, y, variation);
        else if (tile.type === 'grass' && !snow) {
          groundCover(ctx, x, y, variation, tile.biome, shade);
          if (['meadow', 'heath', 'upland'].includes(tile.biome)) flowerPatch(ctx, x, y, variation, tile.biome, shade);
        }
      }
      if (story() && indoors[index] && !wallType(tile.type)) {
        const mask = wallMask(offset => wallType(s.tiles[wallNeighbor(index, offset)]?.type));
        illustration.cornice(ctx, x, y, mask);
      }
      if (story() && C.crops.includes(tile.type)) {
        const raised = tile.type === 'plot';
        const mask = raised ? 0 : wallMask(offset => s.tiles[wallNeighbor(index, offset)]?.type === 'field');
        illustration.furrows(ctx, x, y, index, mask, snow, raised);
      }
      if (s.tick < tile.scorchedUntil) {
        ctx.save(); ctx.translate(x + 12, y + 13);
        inkShape(ctx, scorchMark, '#44322980', null);
        ctx.restore();
      }
      const layerPlan = C.buildLayer(tile.order) === 'floor' ? tile.order :
        s.layerQueue?.[index]?.find(plan => C.buildLayer(plan.order) === 'floor')?.order;
      if (layerPlan) {
        ctx.save();
        if (C.floors.includes(layerPlan) && !wallType(tile.type)) {
          ctx.globalAlpha = .46;
          paintFloor(ctx, x, y, index, layerPlan);
          if (tile.order === layerPlan && tile.buildWork) {
            const rows = layerPlan === 'stoneFloor' ? 3 : 4;
            const height = Math.ceil(constructionStep(tile)*rows/16)*T/rows;
            ctx.globalAlpha = 1;
            ctx.beginPath(); ctx.rect(x,y,T,height); ctx.clip();
            paintFloor(ctx,x,y,index,layerPlan);
            rect(ctx,'#ffdb98',x,y+height-1,T,1);
          }
        }
        ctx.restore();
        outlineCells(ctx, [index], layerPlan === 'removeFloor' ? '#efaf94' : '#9fe4ba');
      }
    }
    for (const index of visible) {
      const tile = s.tiles[index];
      if (tile.type !== 'tree') continue;
      const width = treeWidths[treeKind(index, tile)];
      const x = index % W * T + 12, y = Math.floor(index / W) * T + treeFootY;
      if (story()) illustration.treeShadow(ctx, x, y, width, snow);
      else objectShadow(ctx, x + 1, y, width * .37, 3.2);
    }
    const wallsOnScreen = [], ordersOnScreen = [];
    for (const index of visible) {
      const tile = s.tiles[index];
      const x = index % W * T, y = Math.floor(index / W) * T;
      if (tile.type === 'tree' && treeBehindStructure(s, index)) ctx.globalAlpha = .58;
      if (!movingTiles?.has(index) && !(animateFoliage && tile.type === 'tree' && foliageMoves(s, index, indoors))) {
        drawTileObject(ctx, s, index, ink, snow);
      }
      ctx.globalAlpha = 1;
      // Draw the complete doorway in the moving layer so opening the panels
      // exposes the floor instead of a solid wall in the terrain cache.
      if (C.walls.includes(tile.type)) {
        const mask = wallMask(offset => neighboringWalls(s.tiles, index, offset));
        wallsOnScreen.push({ type: tile.type, x, y, mask, snow: snow && !indoors[index] });
      }
      if (tile.type === 'fence') drawFence(ctx, x, y, wallMask(offset => neighboringWalls(s.tiles, index, offset, false, true)));
      else if (tile.type === 'fenceGate') drawGateFrame(ctx, x, y, tile.rotation ?? doorRotation(s.tiles, index, false));
      if (tile.order) ordersOnScreen.push(index);
    }
    // Lay down the complete rim before any wall faces so no rim covers a joint.
    if (story()) for (const { x, y, mask, type } of wallsOnScreen) {
      illustration.sill(ctx, x, y, mask, wallShapes[mask].rim, type);
    }
    // Lift the wall cap to expose its vertical face.
    if (story()) for (const wall of wallsOnScreen) wall.y -= 3;
    for (const { x, y, mask } of wallsOnScreen) drawWallRim(ctx, x, y, mask);
    for (const wall of wallsOnScreen) drawWallFace(ctx, wall.type, wall.x, wall.y, wall.mask, wall.snow);
    for (const index of ordersOnScreen) {
      const tile = s.tiles[index];
      const x = index % W * T, y = Math.floor(index / W) * T;
      const blueprint = Colony.blueprint(tile);
      if (C.buildLayer(blueprint)) continue;
      if (blueprint) {
        const color = blueprint === 'dismantle' ? '#f1a68c' : tile.delivered !== undefined ? '#edbe7b' : '#b2e5cd';
        const cells = C.buildingCells(s, index);
        for (const pos of cells) rect(ctx, '#1e382ccf', pos % W * T + 1, Math.floor(pos / W) * T + 1, T - 2, T - 2);
        const step = constructionStep(tile);
        if (step !== null) {
          drawBuildingSite(ctx,s,index,cells,blueprint,step,ink,snow);
        } else if (C.footprintSizes[blueprint] && cells.length > 1) {
          drawSizedBuilding(ctx, x, y, blueprint, tile.orderRotation, cells.length, ink, snow);
          outlineCells(ctx, cells, color);
        } else for (const pos of cells) {
          planMark(ctx, pos % W * T, Math.floor(pos / W) * T, blueprint, color,
            offset => neighboringWalls(s.tiles, index, offset, true, fenceType(blueprint)), tile.orderRotation, ink);
        }
        if (step === null && tile.buildCost !== undefined && tile.delivered) {
          drawCargo(ctx, s, { key: C.material(blueprint), amount: tile.delivered }, x + 17, y + 15, false, ink);
        }
        if (tile.urgent) { rect(ctx, '#f8bd73', x + 20, y + 2, 2, 5); rect(ctx, '#f8bd73', x + 20, y + 8, 2, 2); }
      } else if (tile.order !== 'wood' && tile.partOf === undefined && (!animateFoliage || movingTiles?.has(index) || !foliageMoves(s, index, indoors))) {
        drawOrder(ctx, x, y, tile.order);
      }
    }
  }
  const heads = [
    [[-4,-3],[-2,-5],[2,-5],[4,-3],[4,2],[2,4],[-2,4],[-4,2]],
    [[-3,-4],[2,-5],[4,-2],[3,2],[1,5],[-1,5],[-3,2]],
    [[-5,-2],[-3,-5],[3,-5],[5,-2],[5,2],[3,3],[-3,3],[-5,1]],
    [[-4,-4],[4,-4],[4,2],[2,5],[-2,5],[-4,3]],
    [[-4,-4],[-1,-5],[3,-4],[4,-1],[3,3],[0,4],[-3,3],[-5,0]]
  ];
  const bodies = [
    { lift: 0, coat: [[-4,-8],[4,-8],[6,-5],[5,1],[-5,1],[-6,-5]], trim: [[-5,-5],[5,-5],[5,-3],[-5,-3]] },
    { lift: -1, coat: [[-3,-10],[3,-10],[4,-5],[4,2],[-4,2],[-4,-5]], trim: [[-1,-9],[1,-9],[1,1],[-1,1]] },
    { lift: 1, coat: [[-4,-7],[4,-7],[7,-4],[6,1],[-6,1],[-7,-4]], trim: [[-6,-1],[6,-1],[6,1],[-6,1]] },
    { lift: 0, coat: [[-3,-8],[3,-8],[5,-4],[7,2],[-7,2],[-5,-4]], trim: [[-4,-7],[-2,-7],[3,0],[1,0]] },
    { lift: 0, coat: [[-4,-8],[4,-8],[7,-5],[6,-2],[4,-3],[4,1],[-4,1],[-4,-3],[-6,-2],[-7,-5]], trim: [[-4,-5],[4,-5],[2,-2],[-2,-2]] }
  ];
  const hairstyles = [
    { front: [[-5,-3],[-4,-6],[2,-6],[5,-4],[5,0],[3,-2],[-1,-2],[-4,0]] },
    { back: [[-4,-5],[3,-6],[5,-3],[5,4],[3,6],[-5,5],[-5,-3]], front: [[-5,-3],[-4,-6],[1,-7],[4,-5],[5,-3],[0,-3],[-4,0]] },
    { front: [[-4,-4],[-1,-5],[3,-4],[3,-3],[-2,-3],[-4,-2]], cropped: true },
    { front: [[-5,-2],[-6,-6],[-3,-5],[-2,-8],[0,-6],[3,-8],[4,-5],[5,-3],[3,-2],[1,-4],[-2,-3],[-4,0]] },
    { back: [[1,-4],[4,-8],[7,-8],[8,-5],[6,-3],[3,-2]], front: [[-5,-3],[-2,-6],[3,-6],[5,-3],[4,-1],[1,-3],[-2,-2],[-4,0]] },
    { back: [[-4,-5],[-6,-2],[-6,5],[-5,7],[-3,5],[-4,0],[-1,-4]], front: [[-5,-3],[-3,-6],[3,-6],[5,-3],[1,-2],[0,-4],[-4,-1]] }
  ];
  const complexion = ['#e5bf91', '#d3a27c', '#b48163', '#986245', '#79513e', '#deb28c'];
  const hairDye = ['#3e2e29', '#805138', '#b58a54', '#5a4d43', '#9d9a8d', '#6f3c35'];
  const accents = ['#dbb477', '#adb9c4', '#aab78e', '#cb9f97', '#e4c7a2', '#87a79c'];
  const outfits = {
    wood: { coat: '#cc4933', winter: '#704844', rain: '#655441', cloth: '#875640', scarf: '#ffcb50',
      outer: new Path2D('M-3.1-8.5Q-6.8-8.8-7.8-6.6L-7.2-3.05-5.2-3.4-3.95-5.2Z'),
      panel: new Path2D('M-4.8-7.3Q-.3-8.5 3.2-6.3L2.1-3.1Q-.6-2.6-2.1-.6L-5 .3Z'),
      stitch: new Path2D('M-3.8-5.8l1 .7m-.8 1.1 1 .65m-1 1.1.9.58M1-5.7l1.2-.5') },
    farm: { coat: '#e8942b', winter: '#7e5d43', rain: '#70694a', cloth: '#c29c61', scarf: '#85c54c',
      panel: new Path2D('M-3.6-7.6-2.2-7.8-.9-4.3 2-4.5 2.8-7.7 4.1-7.5 3.7 1.4 1.1 1.9-3.7 1.6Z'),
      stitch: new Path2D('M-2.4-2.8Q-.4-3 1.6-2.7L1.1-.8Q-.8-.2-2-.9ZM-3.2.6l.7.33m3.7-.5 1 .05') },
    build: { coat: '#258c9e', winter: '#435c63', rain: '#526a60', cloth: '#607e76', scarf: '#f17d36',
      outer: new Path2D('M-5.7-2.85-4-1.6-4.1 2.45-7.2 2.1-7.5-.75Z'),
      panel: new Path2D('M-1.6-8.5 .2-8.4.4-5.7 3.9-6.2 4.4-4.4 3.9.2Q2.3 2.2-3.5 1.7L-3.5-4Z'),
      stitch: new Path2D('M-2.4-3.3 2.3-3.5 2.1-1.2 .2-.2-2-.7ZM-.2-3.4-.2-.75M2.6-4.45l.4 1') },
    heal: { coat: '#3b9174', winter: '#555b47', rain: '#59634f', cloth: '#b5a789', scarf: '#e0cfac',
      outer: new Path2D('M-4.85-6.8-1.15-4.45-1.65 2.85-4.2 3.15-6.6 1.65-6.2-4.65Z'),
      panel: new Path2D('M-4.4-7Q.45-9.2 4-7.6L3.8-4.8 1-3.3 1.7 1.15-1.5 1.45-2.2-3.1-4.1-4.4Z'),
      stitch: new Path2D('M-2.8-5.5Q-1.1-4 .2-4.3L2.8-5.8M-.4-3.1.7-2.7M-.5-1.65.78-1.34') },
    forage: { coat: '#8d5f9a', winter: '#5d4f62', rain: '#615566', cloth: '#907063', scarf: '#9db7a5',
      outer: new Path2D('M-5.8-7.5-2.9-6.7-4.6-.15-5.8 2.8-8.5 2.25-7.15-.75-7.45-4.9Z'),
      panel: new Path2D('M-5.2-6.8Q-1-8.8 4.8-6.8L5.5-5.5 3.4-3.6.1-4-2.6-.4-5.6-.6-6.5-3.5Z'),
      stitch: new Path2D('M-5.1-4.4Q-2.3-4.8-.2-7m-4.6 4.1 2.7-.6M1.3-5.4 3.8-5.8') },
    cook: { coat: '#9b4435', winter: '#684c4b', rain: '#715b49', cloth: '#c4ae88', scarf: '#c99078',
      outer: new Path2D('M-3.3-.9 3.5-.75 4.9 2.9.4 3.6-3.9 3.05Z'),
      panel: new Path2D('M-2.8-7.6-1.4-7.9-1.5-5.1 2.1-5.2 2.6-7.8 3.7-7.3 2.9-4.6 4.1 1.9-3.9 1.3Z'),
      stitch: new Path2D('M-2.5.15Q.1.75 2.6.3M-1.6-3.1Q.5-2.8 2-3L1.8-1.4-1.3-1.4Z') },
    research: { coat: '#4155b0', winter: '#514775', rain: '#395571', cloth: '#8082cb', scarf: '#ffcb62',
      outer: new Path2D('M-6-8-3-7-4 3-9 2Z'),
      panel: new Path2D('M-5-7 0-5 5-7 4 0 0 3-4 0Z'),
      stitch: new Path2D('M-2-4 0-1 2-4M-2 0 0 1.6 2 0') },
    haul: { coat: '#bd7834', winter: '#88523c', rain: '#895135', cloth: '#d89c52', scarf: '#53c6ca',
      outer: new Path2D('M-6-9H-10L-9 0-4 1Z'),
      panel: new Path2D('M-5-7-2-7 5-1 3 2-6-5Z'),
      stitch: new Path2D('M-4-6 2-.8M-5-4-2-1') },
    craft: { coat: '#517a88', winter: '#47596f', rain: '#374562', cloth: '#ce6d33', scarf: '#ffe28d',
      panel: new Path2D('M-4-8-3-8-2-5 2-5 3-8 4-8 3-4 4 2-4 2-3-4Z'),
      stitch: new Path2D('M-3-3H3M-2-.5V1M1-.5V1') },
    mine: { coat: '#506180', winter: '#524957', rain: '#37485b', cloth: '#667b95', scarf: '#ff9829',
      outer: new Path2D('M-8-6-4-9 0-6-5-3-8-4Z'),
      panel: new Path2D('M-4-6 0-5 4-6 3.6 1-3 1Z'),
      stitch: new Path2D('M-3-4H3M-3-2H3M-2 0H2') },
    tame: { coat: '#249476', winter: '#376459', rain: '#426553', cloth: '#ebce93', scarf: '#e4664b',
      outer: new Path2D('M-5-8-9-5-8-1-3-2Z'),
      panel: new Path2D('M-5-7-2-8-2-4 0-3 3-7 5-6 3 2 1 .8-1 2-4 .4Z'),
      stitch: new Path2D('M-3-4-2-1 1-2 3-4') },
    hunt: { coat: '#71912b', winter: '#54644a', rain: '#355453', cloth: '#597435', scarf: '#eabb5d',
      outer: new Path2D('M-4-9-8-6-9 2-6 1-4 3-2-5Z'),
      panel: new Path2D('M-4-6 3-8 4-4-3 1-5 0Z'),
      stitch: new Path2D('M-4 0 2-5M-1-3-2-5M1-4 3-3') },
    firefight: { coat: '#ee4928', winter: '#953335', rain: '#ac4129', cloth: '#be3b21', scarf: '#fff398',
      panel: new Path2D('M-5-6 0-5 4-6 5 2-5 2Z'),
      stitch: new Path2D('M-4-3H4M-4 1H4M-2-6V0M2-6V0') },
    combat: { coat: '#495491', winter: '#3e3a56', rain: '#343860', cloth: '#8fa6c3', scarf: '#d64861',
      outer: new Path2D('M-8-4Q-9-10-2-8L-3-3Z'),
      panel: new Path2D('M-5-7H4L3 .5 0 2.5-4 .5Z'),
      stitch: new Path2D('M-4-5 0-3 4-5M-3-2 0 0 3-2') },
    raider: { coat: '#ae3854', winter: '#673e50', rain: '#644758', cloth: '#654959', scarf: '#d38c68',
      panel: new Path2D('M-5-7.1 2.7-8.5 5.3-5.1 1.7-4.35 2.1.5-.8.9-3.2-3.8-5.2-3.4Z'),
      stitch: new Path2D('M-3.6-6.3l1 .5m.9-.9 1.1.5m.8-.9 1 .5M-1.85-3.8l1.55-.5') }
  };
  const outfitFor = c => outfits[c.kind === 'raider' ? 'raider' : c.job] ?? outfits.forage;
  const wardrobeLayer = weather => weather === 'cold' ? 'winter' : weather === 'rain' || weather === 'storm' ? 'rain' : 'coat';
  const settlerCap = new Path2D('M-7-4Q-6-8-2-8L2-10Q4-8 5-6L8-5.3 7-4Q4-2.8-1-4Z');
  const settlerCapSeam = new Path2D('M-5-5.5Q-1.6-8 2-7M-2-6.1l1-.8m1 .5 1-.7M1-4l4-.2');
  const settlerGoggles = new Path2D('M-5-3Q0-5 5-3V-1.6Q2-2 0-2Q-2-1.6-5-1.5Z');
  const headCache = new WeakMap(), illustratedHeads = new WeakMap();
  // Children and unaffiliated raid actors have their own fixed costumes.
  const fixedCostume = c => c.raised !== undefined || c.kind === 'raider' && c.settler == null;
  const hasCoat = c => fixedCostume(c) || !!c.apparel?.torso;
  const armColor = (c, team) => hasCoat(c) ? team : complexion[c.appearance.skin];
  const fieldHood = new Path2D('M-5.7 4.7Q-7.2.9-6.2-3.1Q-4.8-6.5-1.6-8.3L1.1-8.8 4.8-6.2 5.3-3.3Q2.7-4.6-.4-4.5Q-3.6-4.1-4.1-1.6L-4.4 2.7Z');
  const hoodStitches = new Path2D('M-5.5 .4Q-5.7-4.8-.6-7.6m-2.1 2.1.7.7m1-1.5.7.7m1-1.2.7.7');
  function drawCrewHead(g, c, illustrated, pose='awake') {
    const workHat = c.apparel?.head?.kind === 'workHat' || c.kind === 'raider' && fixedCostume(c);
    if (illustrated) {
      let heads = illustratedHeads.get(c.appearance);
      if (!heads) { heads = new Map(); illustratedHeads.set(c.appearance,heads); }
      const resting = pose === 'resting';
      const bare = resting || !workHat;
      const feeling = resting ? 'quiet' : pose==='laugh' ? 'happy' : illustration.expression(c);
      const key = [c.id,bare ? '' : (c.kind ?? c.job),c.raised !== undefined,feeling,pose].join(':');
      if (heads.size >= 6 && !heads.has(key)) heads.delete(heads.keys().next().value);
      drawCachedSprite(g,heads,key,-9,-10,18,18,brush=>{
        illustration.characterHead(brush,c,feeling,pose);
        if (!bare) illustration.finery(brush,c);
      },8);
      if (resting) illustration.restingEyes(g);
      return;
    }
    if (!workHat) {
      drawSettlerHead(g,c.appearance,.46,pose==='resting');
      return;
    }
    let sprite = headCache.get(c.appearance);
    if (!sprite) {
      const density = 4;
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = 18 * density;
      const brush = sprite.getContext('2d');
      brush.setTransform(density, 0, 0, density, 9 * density, 10 * density);
      drawSettlerHead(brush, c.appearance, .46);
      if (c.kind === 'raider') {
        inkShape(brush, settlerGoggles, '#5e454b');
        inkOval(brush, '#e1be91', 1.8, -2.6, .95, .4);
      } else if (c.id === 1 || c.id === 3) {
        inkMaterial(brush, settlerCap, illustration.ramp(brush,-3,-9,3,7,
          '#ffdf85', c.id === 1 ? '#df983b' : '#77a24e', '#764127'));
        inkShape(brush, settlerCapSeam, null, '#f4ce8d9c');
      } else if (c.id === 2) {
        inkOval(brush, '#e7ac55', -3.4, 1.3, .72, .9, true);
      } else if (c.id === 0) {
        inkMaterial(brush, fieldHood, illustration.ramp(brush,-5,-7,5,11,'#ffb355','#df5439','#8b2f3b'));
        inkShape(brush, hoodStitches, null, '#e7b889');
      } else {
        illustration.finery(brush,c);
      }
      headCache.set(c.appearance, sprite);
    }
    g.drawImage(sprite, -9, -10, 18, 18);
  }
  const coatShade = new Path2D('M1-9 9-9 9 2-7 2-7 0 2-1Q4-2 2-5Z');
  const coatLight = new Path2D('M-5-7Q-3-9 2-8L1-7Q-3-7-5-4Z');
  const coatSeams = new Path2D('M-3.7-5.8Q-4-3-3.4-.2M1.8-5.2Q2.7-2.9 2.4 .2M-2.1-.7l.3 .8m.6-.9 .2 .9m3.3-2.6.9-.9m-.2 1.5 1.1-.9m-.65 1.5 1.2-.8');
  const scarf = new Path2D('M-4.1-9.5Q0-8.5 4-9.4L4.1-7.7Q1-6.8-1-7.7Q-2-4.3-5-3.9L-4.4-6.3-5.9-6Q-4.5-7.4-4.1-9.5Z');
  const cuff = new Path2D('M2.9-6.1Q6.3-6.7 6.7-3L6.1-1.7 3.6-2.25 3.3-4Z');
  const wristWrap = new Path2D('M3.55-3.1 6.55-3.45 6.1-1.7 3.6-2.25Z');
  const longCoat = new Path2D('M-5.4-8.3Q-.15-10.9 5.1-8.85L7-5.3 6 .8 2.55 2.6-1 1.7-5.55 2.5-7.3-.1-6.8-5.8Z');
  const winterHem = new Path2D('M-6.3.15-4.4.86-2.4.55-.9 1.25 1.6.65 3.1 1.23 5.7.12 5.75 1.6 3.05 2.82 1.7 2.1-.85 2.75-2.6 2.1-5.55 2.7-6.55 1.5Z');
  const oilskinTail = new Path2D('M-5-7.9-2.2-6.75-5.3-.7-5.75 2.2-8.45 1.8-8.2-.6-7.2-2.3-7.65-4.6Z');
  const oilskin = new Path2D('M-5.9-9.2Q-.7-11 4.1-8.65L6.65-6.9 6.55-4.4 3.7-4.7.95-3.8-2.1-2.5-7.7-3.4Z');
  const winterPelt = new Path2D('M-7.25-5.7-5.8-8.35Q-5.1-9.5-3.4-9.35L-2.1-8.5-.35-8.4 1-9 2.7-8.65 3.7-9.2Q6.4-8.5 7.3-6.55L6.1-5.3 4.95-5.6 3.75-4.7 2.2-5.1.65-4.4-.95-5.15-2.8-4.65-3.85-5.4-5.6-5.05Z');
  const peltMarks = new Path2D('M-5.9-6.3l.45-1.1m.85.8.65-1.4m.65 2 .55-1.05m.8 1.1.35-1m1.15.7.35-.8m1.6.5.4-1m1.1.55.3-.7m1.35 1.15.2-.8');
  const waxedSeam = new Path2D('M-6.2-4.85Q-3.1-6.2-.7-6.15M-5-6l.45.6m.9-.95.48.58m1.02-1 .4.58M3.2-7.25Q4.6-7 5.45-6.1');
  const waistBelt = new Path2D('M-5.4-1.3Q-.6-.7 5.15-1.6L5.08-.35Q-.3.1-5.4 0Z');
  const buckle = new Path2D('M-.65-1.6 1.6-1.75 1.75-.25-.55-.05Z');
  const bootLaces = new Path2D('M-1-.05Q0-.3.85-.15m-1.8.98q.9-.25 1.75.05M-.85 3.55Q.65 3.25 2.6 3.45');
  const clothingPrints = new WeakMap();
  function drawClothes(g, c, body, layer, chopping, illustrated, step, carrying, team, twoHands) {
    const outfit = outfitFor(c), look = c.appearance;
    const role = C.equipment[c.gear]?.role;
    let prints = clothingPrints.get(look);
    if (!prints) { prints = new Map(); clothingPrints.set(look, prints); }
    if (!hasCoat(c)) {
      drawCachedSprite(g,prints,['linen',team,chopping,c.id%2].join(':'),-8,-11,17,14,
        brush=>illustration.underclothes(brush,c,team,chopping),5);
      if (twoHands) return;
      g.save();
      g.translate(-4.3,-7);
      g.rotate((carrying ? -.66 : -.18) - .47 * step);
      drawCachedSprite(g,prints,'arm',-3,-3,6,10,brush=>illustration.bareArm(brush,look.skin),5);
      g.restore();
      return;
    }
    const outer = c.apparel?.torso?.kind;
    if (illustrated) {
      const job = c.kind ?? c.job;
      drawCachedSprite(g,prints,[job, layer, chopping, role, outer, team].join(':'),-12,-12,22,16,
        brush=>illustration.uniform(brush,c,outfit,layer,role,chopping,team),5);
      if (outer && outer !== 'workCoat') illustration.apparel(g, outer, team);
      if (twoHands) return;
      g.save();
      g.translate(-4.92,-6.66);
      g.rotate((carrying ? -.66 : -.18) - .47 * step);
      const armored = role==='tank' || job==='combat' || c.apparel?.torso?.kind==='barkVest';
      drawCachedSprite(g,prints,['sleeve',job,layer,armored,team].join(':'),-4,-3,8,11,
        brush=>illustration.sleeve(brush,c,outfit,layer,armored,team),5);
      g.restore();
      return;
    }
    drawCachedSprite(g, prints, ['legacy', c.kind ?? c.job, layer, chopping, role, team].join(':'), -12, -14, 22, 20, brush => {
      const dye = team ?? outfit[layer];
      if (outfit.outer) inkMaterial(brush, outfit.outer, team ?? outfit.cloth, '#3c302c');
      if (layer === 'rain') inkMaterial(brush, oilskinTail, dye);
      if (layer === 'winter') inkMaterial(brush, longCoat, dye);
      settlerLayer(brush, body.coat, dye);
      brush.save(); brush.clip();
      inkShape(brush, coatShade, '#2d242b61', null);
      inkShape(brush, coatLight, '#fff3cb4d', null);
      inkShape(brush, coatSeams, null, '#33251f81');
      brush.restore();
      if (role === 'tank') {
        inkMaterial(brush, guardMantle, '#788786');
        inkShape(brush, mantleSeam, null, '#b8c5b9');
      } else if (role === 'heal') {
        inkMaterial(brush, medicMantle, '#c6b994');
        inkShape(brush, mantleSeam, null, '#80785f');
      }
      settlerLayer(brush, body.trim, accents[look.accent], false);
      inkMaterial(brush, outfit.panel, outfit.cloth, '#3c302c');
      inkShape(brush, outfit.stitch, null, '#e3c8a38b');
      inkShape(brush, waistBelt, '#4b362b', null);
      inkShape(brush, buckle, '#d6a86a', '#593e32');
      if (layer === 'rain') {
        inkMaterial(brush, oilskin, dye);
        inkShape(brush, waxedSeam, null, '#d0baa58a');
      } else if (layer === 'winter') {
        inkMaterial(brush, winterPelt, '#c6b499');
        inkShape(brush, peltMarks, null, '#756455a6');
        inkShape(brush, winterHem, '#ae9b7e', '#604e45');
      }
      if (!chopping) {
        inkShape(brush, cuff, dye, '#3c2a22');
        inkShape(brush, wristWrap, layer === 'winter' ? '#c6b499' : accents[look.accent], null);
        inkOval(brush, complexion[look.skin], 5.45, -1.6, 1, 1.15, true);
      }
      inkShape(brush, scarf, team ?? outfit.scarf, '#352b26');
      inkShape(brush, new Path2D('M-3.5-6.7-6.8-4.9-8.3-2-5.8-2.8-5.8-1-2.5-4Z'), team ?? outfit.scarf, '#392932');
      inkOval(brush, '#ffe086', -2.05, -5.3, 1.21, 1.18, true);
      inkOval(brush, '#fff3d4', -2.46, -5.67, .46, .39);
    }, 3);
  }
  const guardMantle = new Path2D('M-7.5-6.3-6.6-10.1-3.1-11.4-.8-8.5-2.6-5.8-5.6-4.9ZM1.25-9.75 4.35-10 7.65-7.6 7.05-5.15 4.25-4.7 2.45-6.45Z');
  const medicMantle = new Path2D('M-7.15-6.1Q-6.4-10.9-3.6-11L-.8-9 3.2-10.7Q6.3-9.65 7.1-6.65L4.1-5.2 1.15-6.85-1.6-5.45-3.6-3.4Z');
  const mantleSeam = new Path2D('M-5.95-8.3-4.8-9.15-3.15-9.55M4.6-8.5l1.5 1.25');
  const brow = new Path2D('M-3-1.65Q-1.5-2.75-.25-2M1.1-1.85 2.65-2.15 3.25-1.65');
  const boot = new Path2D('M-1.6-1.5L1-1.7L1.05 2Q3.4 2.1 3.8 3.7L3 4.3H-1.7Z');
  const faceShade = new Path2D('M1-4Q4-4 5-1Q5 3 1 4.8Q3 1.5 1-4Z');
  const closedEyes = new Path2D('M-2.2 .1Q-1.2 1-.2 .1M.8 .1Q1.8 1 2.8 .1');
  const sleepGlyph = new Path2D('M0 0H4L0 4H4');
  const sleepRoll = new Path2D('M-4.5 1Q-3-2.7 1-2Q4.7-1.6 4.8 2.4L5.7 6.4Q5.6 11 2 11.2L-1 10.2Q-5.4 9.2-5.5 5Z');
  const shortCover = roundedPath(-5, -2, 10, 9, 2);
  const longCover = new Path2D('M-5.8 3Q-5.7 .2-3 .5Q-.1 1.1 2.6 .4Q5.6-.1 5.9 3L6.2 25Q6 27.5 3.5 27.5L-3.8 27.3Q-6.1 27.1-6.2 24.8Z');
  const sleepPillow = new Path2D('M-5.7-2.7Q-2.9-3.9.4-3.2L5.1-3.4 4.7.5 5.3 2.5Q.5 2.8-4.9 2.4L-4.6-.2Z');
  const blanketEdge = new Path2D('M-4.7 .9Q-2.2 2.3-.5 1.6Q2.6 .5 4.7 1.5L4.1 3.2Q2.2 2.2-.2 3.2Q-2.8 4.1-4.7 2.4Z');
  const quiltShadePath = new Path2D('M3.3 2.5Q3.5 8 2.7 10.1L-2 10.3Q3.1 8 1.4 4.1Z');
  const sleepStitches = new Path2D('M-4 3.15l.3 1m1-.64.24 1m1.3-.66.28 1m1.3-.95.35.85m1.4-1.6.25.88m1.24-.99.22.94');
  const sleepSeam = new Path2D('M-3.6 0Q-.4 .7 3.5-.2');
  function settlerLayer(g, points, fill, outline = true) {
    g.beginPath();
    for (const [i, [x, y]] of points.entries()) {
      const prior = points[(i + points.length - 1) % points.length], next = points[(i + 1) % points.length];
      const bevel = i % 2 ? .11 : .21;
      const startX = mix(x, prior[0], bevel), startY = mix(y, prior[1], bevel);
      if (i) g.lineTo(startX, startY);
      else g.moveTo(startX, startY);
      g.quadraticCurveTo(x, y, mix(x, next[0], bevel), mix(y, next[1], bevel));
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (!outline) return;
    g.strokeStyle = contour;
    g.lineJoin = 'round';
    g.lineWidth = 1.22;
    g.stroke();
  }
  const bootPrints = new Map();
  const shoulderWidths = [1,.93,1.06,1.02,1.11];
  const bootPair = [[2,'#6d4e3b'],[-2.6,'#443530']];
  const legacyBoots = bootPair.slice().reverse();
  function drawFoot(g,c,near,illustrated,tone='#564239') {
    const kind = c.apparel?.legs?.kind;
    if (!kind && !fixedCostume(c)) {
      const skin = c.appearance.skin;
      drawCachedSprite(g,bootPrints,'foot:'+skin+':'+near,-3,-3,8,9,brush=>illustration.bareFoot(brush,skin,near),5);
    } else if (kind && kind !== 'workBoots') illustration.apparel(g,kind);
    else if (illustrated) drawCachedSprite(g,bootPrints,near,-3,-3,8,9,brush=>illustration.travelBoot(brush,near),5);
    else {
      inkShape(g,boot,tone);
      if (!near) inkShape(g,bootLaces,null,'#c497687d');
    }
  }
  function drawSettler(g, c, x, y, frame, facing = 1, portrait = false, seated = false, lean = 0, chopping = false, layer = 'coat', illustrated = story(), rig = null) {
    const look = c.appearance;
    const body = bodies[look.body];
    const step = frame ? Math.sin(frame) : 0;
    // Phase can span several cells. Keep the heel lift periodic and put
    // both feet down at the boundary of each complete walking cycle.
    const lift = frame && illustrated ? Math.cos(frame) * Math.min(1,3*Math.abs(Math.sin(frame*.5))) : 0;
    g.save();
    g.translate(x, y);
    if (!portrait) {
      g.scale(facing, 1);
      if (!rig?.falling) {
        if (story()) inkOval(g, '#18203945', 4 * facing, 4.5, 9.5, 3.4);
        objectShadow(g, 0, 4, 8.6, 2.9);
      }
      if (seated) {
        const sit = rig?.sit ?? 1;
        g.save(); g.translate(2*sit, 2*sit);
        drawFoot(g,c,true,illustrated);
        g.restore();
        g.translate(0, 3*sit);
        if (rig?.drop) g.translate(0,rig.drop);
        g.rotate(lean);
      } else {
        for (const [foot, tone] of illustrated ? bootPair : legacyBoots) {
          const transfer = foot < 0 ? -.8 : .45;
          g.save();
          const stride = (illustrated ? step * Math.sign(foot)*2.67 : step*foot) * (rig?.stepSize ?? 1);
          const rise = illustrated ? 1.63*Math.max(0,lift*Math.sign(foot)) : Math.max(0,step*foot*.72);
          g.translate(foot + stride + transfer * (rig?.stride ?? 0),
            transfer * (rig?.depth ?? 0) - rise - (foot > 0 ? 1.65 * (rig?.lift ?? 0) : 0));
          g.rotate(illustrated ? -stride*.087 : stride*.18);
          if (illustrated) g.translate(foot < 0 ? -.57 : .05, foot < 0 ? .35 : -.66);
          drawFoot(g,c,foot<0,illustrated,tone);
          g.restore();
        }
        if (c.bondage) {
          const span=2.6+step*1.6;
          g.lineCap='round';
          g.beginPath(); g.moveTo(-span,3); g.quadraticCurveTo(0,8,span,3);
          g.strokeStyle='#201e2a';g.lineWidth=2.4;g.stroke();
          g.strokeStyle='#c2d5d8';g.lineWidth=1;g.stroke();
          for (const x of [-span,span]) {
            inkOval(g,'#28303f',x,2.4,2.5,1.8);
            inkOval(g,'#a2bcc9',x,2.1,1.9,.8);
          }
        }
        if (rig?.drop) g.translate(0,rig.drop);
        g.rotate(lean);
      }
    }
    if (illustrated) {
      g.translate(.32*step,-.61*lift*lift - (rig?.breath ?? 0)*.35);
      g.scale(1.1,1.15);
      g.save();
      g.scale(shoulderWidths[look.body]*(rig?.turn ?? 1),1-body.lift*.035);
      drawClothes(g,c,body,layer,chopping,true,step,!portrait && c.carry,rig?.team,rig?.twoHands);
      g.restore();
      g.translate(.12,-13.31 + body.lift*.4);
      g.rotate(.036*step + (rig?.breath ?? 0)*.014);
    } else {
      g.scale(1.12, 1.16);
      drawClothes(g,c,body,layer,chopping,false,step,!portrait && c.carry,rig?.team,rig?.twoHands);
      if (c.apparel?.torso && c.apparel.torso.kind !== 'workCoat') illustration.apparel(g,c.apparel.torso.kind,rig?.team);
      g.translate(.45, -12.1 + body.lift);
    }
    if (rig?.tilt) g.rotate(rig.tilt);
    if (c.raised !== undefined) g.scale(1.49, 1.5);
    else if (illustrated) g.scale(1.23,1.21);
    else g.scale(1.26, 1.28);
    drawCrewHead(g,c,illustrated,rig?.laugh ? 'laugh' : rig?.blink ? 'blink' : 'awake');
    if (c.apparel?.head && c.apparel.head.kind !== 'workHat') illustration.apparel(g,c.apparel.head.kind);
    else if (c.raised !== undefined) {
      inkShape(g, youngLeaf, '#72b493', '#273c33');
      inkOval(g,'#ffcf6a',-3.8,-5.7,1.15,1.05,true);
    }
    g.restore();
  }
  function drawSettlerHead(g, look, gaze, sleeping = false) {
    const hair = hairstyles[look.hair];
    const tint = illustration.ramp(g, -2,-7,4,8, hairDye[look.hairColor], hairDye[look.hairColor], '#37242a');
    if (hair.back) settlerLayer(g, hair.back, tint);
    const skin = complexion[look.skin];
    settlerLayer(g, heads[look.head], illustration.ramp(g,-3,-3,6,6,'#ffd7a0',skin,skin));
    g.save(); g.clip(); inkShape(g, faceShade, '#6b3b3049', null); g.restore();
    settlerLayer(g, hair.front, tint, !hair.cropped);
    if (sleeping) inkShape(g, closedEyes, null, '#352c27');
    else inkShape(g, brow, null, '#524139b0');
    illustration.visage(g, gaze, sleeping);
  }
  const youngLeaf = new Path2D('M-3.9 -5.8Q-8 -5.5 -8.4 -9.1Q-5 -9.3 -3.9 -5.8Q-4 -9 -1.2 -10.3Q-.3 -7.3 -3.9 -5.8Z');
  const swaddle = new Path2D('M-8 -5Q-10 -12 -3 -15Q4 -18 8 -11Q11 -5 7 3Q4 10 -2 9Q-9 7 -8 -5Z');
  const swaddleFold = new Path2D('M-8 -5Q-5 0 6 4Q4 10 -2 9Q-8 7 -8 -5Z');
  const babyCurl = new Path2D('M-2 -10Q0 -13 1 -11Q2 -9 .1 -9.4');
  function drawBaby(g,c,team) {
    const look = c.appearance;
    inkMaterial(g,swaddle,illustration.ramp(g,-3,-9,4,7,'#ffecb9','#d6ae77','#785568'));
    inkOval(g,'#5b3e40',0,-7.2,6.65,6.65);
    inkOval(g,illustration.ramp(g,-3,-11,4,-3,'#ffdfae',complexion[look.skin],complexion[look.skin]),0,-7,6,5.6);
    inkShape(g,babyCurl,null,hairDye[look.hairColor]);
    g.save(); g.translate(0,-7);
    inkShape(g,closedEyes,null,'#423030');
    inkOval(g,'#d46e595e',-3.8,2.1,1.3,.8);
    inkOval(g,'#d46e595e',3.8,2.1,1.3,.8);
    g.restore();
    inkMaterial(g,swaddleFold,team ?? '#63998d');
    inkOval(g,'#f8cb69',.3,3.8,1.5,1.5,true);
  }
  function drawChild(g, s, child, motion, timestamp, ink, reduced, lowDetail, layer) {
    const sleeping = child.outing?.kind === 'sleep' && child.outing.pos === child.pos && motion.arrived;
    const studying = child.outing?.kind === 'study';
    const turn = motion.facing || 1;
    const frame = reduced || !motion.moving ? 0 : motion.phase * Math.PI*2;
    const baby = C.infant(child);
    const size = baby ? .75 : C.ageStatus(child).age >= 14 ? .79 : .68;
    g.save();
    g.scale(size,size);
    if (baby) {
      inkOval(g,'#23183066',0,2,10,5);
      g.save(); g.translate(0,-4); g.rotate(-.43);
      drawBaby(g,child,s.color);
      g.restore();
    }
    else if (motion.rise != null && !reduced && !lowDetail)
      drawSleepingSettler(g,s,child,0,0,timestamp,ink,reduced,lowDetail,s.color,
        {t:1-motion.rise,rising:true,facing:turn,layer});
    else if (sleeping) drawSleepingSettler(g,s,child,0,0,timestamp,ink,reduced,lowDetail);
    else {
      drawSettler(g,child,0,0,frame,turn,false,false,0,false,layer,story(),{team:s.color});
      if (studying) {
        g.save();
        g.translate(turn*4,-3.1);
        g.scale(.49,.54);
        inkMaterial(g,bookCover,'#865039');
        inkShape(g,openNotes,'#fff0bb');
        inkShape(g,notesShadow,'#cd995e',null);
        inkShape(g,notesLines,null,'#8e5c4d');
        g.restore();
      }
      if (child.hungry) {
        inkOval(g,'#8b302a',8,-22,4.2,4.2,true);
        rect(g,'#fff1c8',7,-25,2,3.8);
        rect(g,'#fff1c8',7,-20.4,2,1.55);
      }
    }
    g.restore();
  }
  // Work in mattress coordinates, with the origin on the pillow tile.
  function drawBedTransition(g,c,turn,team,{t,facing,layer,rising},long,headY) {
    // t measures how far into bed the body is. On waking, sit upright
    // before swinging the feet down, then lean over them to stand.
    const sit = workEase(t,0,rising ? .26 : .31), shift = workEase(t,.29,rising ? .6 : .68);
    const recline = rising ? workEase(t,.47,.86) : workEase(t,.36,.83);
    const tuck = workEase(t,.73,.96);
    const fold = (long ? 11 : 2.4)*(1-workEase(t,.48,.71)) + (long ? 7 : 1.8)*(1-tuck);
    const dip = Math.sin(Math.PI*sit), press = Math.sin(Math.PI*workEase(t,.72,.96));
    const side = turn===1 ? 1 : turn===3 ? -1 : -facing;
    const angle = (turn===3 ? -1 : turn===2 ? facing*2 : turn)*Math.PI/2;
    const upright = -angle*(1-recline);
    const push = rising ? Math.sin(Math.PI*workEase(t,.04,.42)) : 0;
    const lean = upright + facing*((rising ? .29*push : .19*dip)-.13*Math.sin(Math.PI*recline));
    const span = long ? 1 : .52;
    const standing = long ? 3 : 1;
    const hipX = standing*Math.sin(angle)*(1-sit) + side*4.8*span*sit*(1-shift);
    const edge = long ? 8.6 : 1.8;
    const scoot = rising && long ? (turn===2 ? 8 : turn===0 ? 6 : 2)*sit*(1-shift) : 0;
    const hipY = mix(standing*Math.cos(angle),edge,sit) + span*1.4*shift - scoot + 1.4*dip*Math.cos(angle);
    const length = mix(story() ? 15.3 : 14,hipY-headY,recline) - 1.6*sit*(1-shift);
    // When the pillow faces the camera the back tips towards us in depth.
    // Shorten the projected spine as the head passes over the hips.
    const depth = turn===2 ? 1-(rising ? .4 : .7)*Math.sin(Math.PI*recline) : 1;
    const dx = Math.sin(lean)*depth, dy = Math.cos(lean);
    g.save();
    g.globalAlpha *= 1-workEase(t,.85,.98);
    g.translate(hipX,hipY);
    g.save();
    g.rotate(upright);
    inkOval(g,'#1c1b3050',0,3-2*sit,8,2.8);
    g.restore();
    // Swing the far knee up first. Keep each boot underneath its knee
    // until the foot clears the side rail.
    const plant = rising ? 1-workEase(t,.21,.42) : 0;
    for (const leg of [-1,1]) {
      const swing = leg===side ? workEase(t,.32,.65) : workEase(t,.23,.56);
      const lift = Math.sin(Math.PI*swing);
      const footAngle = -angle*(1-swing);
      const offset = leg*2.35;
      // On the way up transfer the weight over planted feet instead of
      // dragging both boots along with the hips.
      const stepX = mix(side*4*sit,standing*Math.sin(angle)-hipX,plant);
      const stepY = mix(4*sit*Math.cos(angle),standing*Math.cos(angle)-hipY,plant);
      const fx = mix(offset*Math.cos(angle)+stepX,offset,swing);
      const fy = mix(-offset*Math.sin(angle)+stepY,long ? 10 : 1.6,swing);
      const kneeX = fx*.6 + side*2*lift, kneeY = fy*.46 - 2*lift;
      g.lineCap='round'; g.lineJoin='round';
      g.beginPath(); g.moveTo(0,0); g.lineTo(kneeX,kneeY); g.lineTo(fx,fy);
      g.strokeStyle=contour; g.lineWidth=4.4; g.stroke();
      g.strokeStyle='#654939'; g.lineWidth=2.8; g.stroke();
      g.save(); g.translate(fx,fy); g.rotate(footAngle);
      g.scale(facing,1); g.globalAlpha *= 1-workEase(t,.53,.66);
      drawFoot(g,c,leg===side,story()); g.restore();
    }
    g.save();
    g.transform(dy,dx,-dx,dy,0,0);
    g.scale(facing*mix(1.1,.88,recline),mix(1.15,.88*(long?1:.7),recline));
    drawClothes(g,c,bodies[c.appearance.body],layer,true,story(),0,false,team,true);
    g.restore();
    const hands = [], grab = workEase(t,.6,.74);
    for (const hand of [-1,1]) {
      const brace = rising ? push : Math.sin(Math.PI*shift);
      const shoulder = hand*mix(4,3,recline);
      const sx = shoulder*dy+length*.48*dx, sy = shoulder*dx-length*.48*dy;
      const reach = 6+1.2*push, spread = hand*(1+1.6*brace)-facing*2*push;
      const hx = mix(sx+spread*dy-reach*dx,hand*3.35-hipX,grab);
      const hy = mix(sy+spread*dx+reach*dy,fold+(long?1.4:.5)-hipY,grab);
      const elbowX = (sx+hx)/2+hand*1.5*dy, elbowY = (sy+hy)/2+hand*1.5*dx;
      drawWorkingArm(g,c,team,{sx,sy,elbowX,elbowY},hand,hx,hy);
      hands.push([hipX+hx,hipY+hy]);
    }
    g.restore();
    return { x:hipX+length*dx, y:hipY-length*dy+.65*press,
      tilt:lean+facing*(.13*dip+.06*press), recline, tuck, hands, fold };
  }
  function drawSleepingSettler(g, s, c, x, y, timestamp, ink, reduced, lowDetail, team = s.color, transition = null) {
    const pos = transition?.rising ? c.from : c.pos;
    const tile = s.tiles[pos];
    const bed = ['bed', 'sleepSpot', 'hospitalBed'].includes(tile.type);
    const long = bed && C.buildingCells(s, pos).length > 1;
    const phase = timestamp + c.id * 410;
    const breath = reduced ? 0 : (1 - Math.cos(phase * Math.PI / 1350)) / 2;
    const turn = bed ? tile.rotation ?? 0 : -1;
    const cover = bed ? (long ? longCover : shortCover) : sleepRoll;
    const color = tile.type === 'bed' ? '#6f96a8' : tile.type === 'hospitalBed' ? '#c1cbb0' :
      tile.type === 'sleepSpot' ? '#c7a66b' : outfitFor(c)[wardrobeLayer(s.weather)];
    g.save();
    g.translate(x, y - (bed && !long ? 1 : 3));
    g.rotate(turn * Math.PI / 2);
    if (!bed) inkOval(g, '#29272065', .75, 3, 6, 9);
    const headY = long ? -3.2 : -5.3;
    g.save(); g.translate(-.25, headY - 1);
    inkMaterial(g, sleepPillow, tile.type === 'hospitalBed' ? '#d7d0ac' : bed ? '#c1ab84' : '#9a7958');
    g.restore();
    const pose = transition && drawBedTransition(g,c,turn,team,transition,long,headY);
    const tucked = pose ? pose.tuck : 1;
    // Pull the folded quilt over the legs, then lift the trim to the chin.
    const fold = pose?.fold ?? 0;
    g.save();
    if (pose) g.globalAlpha *= workEase(transition.t,.36,.52);
    g.translate(0,fold);
    g.scale(1 + .09 * breath*tucked, 1);
    g.save();
    if (fold) g.scale(1,1-fold/(long ? 27.5 : 7));
    inkMaterial(g, cover, color);
    g.save(); g.clip(cover);
    if (long) g.scale(1, 2.5);
    inkShape(g, quiltShadePath, '#43313f42', null);
    g.restore();
    g.restore();
    if (long) g.translate(0, .2);
    else g.translate(0, -.75);
    inkShape(g, blanketEdge, team, null);
    inkShape(g, sleepStitches, null, '#392c3277');
    g.translate(0, 3.5);
    inkShape(g, sleepSeam, null, accents[c.appearance.accent]);
    g.restore();
    if (pose) {
      g.save(); g.globalAlpha *= 1-workEase(transition.t,.91,1);
      for (const [hx,hy] of pose.hands) inkOval(g,complexion[c.appearance.skin],hx,hy,1.4,1.2,true);
      g.restore();
      g.translate(pose.x,pose.y); g.rotate(pose.tilt);
      g.scale(mix(1.36,.88,pose.recline),mix(1.4,.86,pose.recline));
    } else {
      g.translate(0, headY);
      g.scale(.88, .86);
    }
    g.save(); g.translate(-.25, 8.6); g.scale(.8, .7);
    g.globalAlpha *= tucked;
    if (hasCoat(c)) inkShape(g, scarf, team, '#40342d');
    g.restore();
    g.save();
    const waking = transition?.rising;
    if (bed) g.scale(waking && transition.t>.89 ? c.wakeFacing : transition?.facing ?? c.facing ?? 1,1);
    if (pose && transition.t<(waking ? .95 : .84)) {
      drawCrewHead(g,c,story(),transition.t>(waking ? .89 : .76)?'blink':'awake');
    } else if (story()) drawCrewHead(g,c,true,'resting');
    else drawSettlerHead(g, c.appearance, 0, true);
    if (c.apparel?.head) illustration.apparel(g, c.apparel.head.kind);
    g.restore();
    g.globalAlpha *= tucked;
    inkOval(g, complexion[c.appearance.skin], 3.55, 3.7, 1.05, .72, true);
    g.restore();

    if (lowDetail || pose) return;
    for (let i = 0; i < (reduced ? 1 : 2); i++) {
      const age = reduced ? 0 : ((phase + i * 900) % 1800) / 1800;
      g.save();
      g.globalAlpha = reduced ? .9 : Math.sin(age * Math.PI);
      g.translate(x + 7 + age * 5, y - 12 - age * 12);
      inkShape(g, sleepGlyph, null, '#263028');
      g.translate(0, -.55);
      inkShape(g, sleepGlyph, null, ink ? '#f5dfbf' : '#ecf0db');
      g.restore();
    }
  }
  const portraitFrame = new Path2D('M1.8 1.7 13 .9 22.2 1.8 23.1 8 22.9 23 19.5 24.7 5 25.2 1.2 23.1 1 11Z');
  const portraitHalo = new Path2D('M4 23Q.8 17 4.1 8Q6.6 2 12.7 2.5Q20 2.1 21.3 11Q23 19 18.3 24Z');
  function portrait(c, graphics, weather, team = C.neutralColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 72; canvas.height = 78; canvas.className = 'portrait';
    canvas.setAttribute('aria-hidden', 'true');
    const ink = cool(graphics);
    const g = canvas.getContext('2d');
    g.setTransform(3, 0, 0, 3, 0, 0);
    rect(g, ink ? '#514449' : graphics === 'story' ? '#533b2a' : '#4d5040', 0, 0, 24, 26);
    if (illustrated(graphics)) illustration.cameo(g, portraitFrame, team);
    else {
      inkMaterial(g, portraitFrame, ink ? '#85736f' : '#8b8e63');
      inkShape(g, portraitHalo, '#ebcc8d64', '#50392773');
    }
    drawGroundGrain(g, 0, 0);
    g.save();
    g.clip(portraitFrame);
    if (C.infant(c)) {
      g.translate(13,16.3); g.rotate(-.29); g.scale(.94,.94);
      drawBaby(g,c,team);
    } else {
      if (illustrated(graphics)) {
        g.translate(11.9,28.6);
        g.scale(1.01,.974);
      } else {
        g.translate(12, 25);
        g.scale(1.14, 1.05);
      }
      drawSettler(g, c, 0, 0, 0, 1, true, false, 0, false, wardrobeLayer(weather), illustrated(graphics), {team});
    }
    g.restore();
    return canvas;
  }
  const perkIllustration = ColonyAbilities.illustration;
  function trailMarks(g, state) {
    const markers = state.trails?.locations ?? [];
    const trip = state.trails?.active;
    if (trip?.stage === 'walking') {
      for (const pos of trip.path) rect(g, '#b9d4cc9a', pos % W * T + 11, Math.floor(pos / W) * T + 11, 2, 2);
    }
    for (const marker of markers) {
      const visited = state.trails.completed.some(entry => entry.site === marker.id);
      const hue = visited ? '#a5be8f' : trip?.site === marker.id ? '#a9d1c9' : '#e3b980';
      const x = marker.pos % W * T + 12, y = Math.floor(marker.pos / W) * T + 11;
      poly(g, hue, x, y, [[0,-10],[7,-7],[9,-1],[7,6],[0,11],[-7,6],[-9,-1],[-7,-7]]);
      poly(g, '#28372c', x, y, [[0,-8],[6,-6],[7,-1],[5,5],[0,8],[-5,5],[-7,-1],[-6,-6]]);
      if (visited) poly(g, hue, x, y, [[-5,0],[-3,-2],[-1,1],[4,-4],[5,-2],[-1,4]]);
      else if (marker.id === 'landing') {
        poly(g, hue, x, y, [[-5,1],[5,1],[3,4],[-3,4]]);
        poly(g, hue, x, y, [[0,-5],[3,0],[0,0]]);
        rect(g, hue, x - 1, y - 4, 1, 5);
      } else if (marker.id === 'grove') {
        poly(g, hue, x, y, [[-2,-5],[3,-5],[6,0],[3,5],[-2,5],[-5,0]]);
        rect(g, '#28372c', x - 2, y - 1, 5, 2);
      } else {
        poly(g, hue, x, y, [[-6,4],[0,-5],[5,4],[-1,4],[-2,2],[-3,4]]);
        rect(g, '#28372c', x - 1, y - 2, 1, 3);
      }
    }
  }
  function beam(g, state, now, reduced) {
    if (!state.signal) return;
    const pos = state.tiles.findIndex(tile => tile.type === 'beacon');
    if (pos < 0) return;
    const x = pos % W * T + 12, y = Math.floor(pos / W) * T - 17;
    const phase = flamePhase(now, pos, reduced), sheen = .61 + Math.sin(phase * .55) * .12;
    const glow = g.createRadialGradient(x, y, 1, x, y, 43);
    glow.addColorStop(0, `rgba(255,224,151,${sheen})`);
    glow.addColorStop(1, '#ffca7600');
    g.fillStyle = glow; g.fillRect(x - 43, y - 43, 86, 86);
    poly(g, '#f2d38426', x, y, [[0,1],[-38,-90],[38,-90]]);
    paintFlames(g, x, y, phase, .53);
  }
  function atlasPins(state, view) {
    const map = Colony.forMap(state.mapVersion), { W } = map;
    const pins = [];
    for (const seat of map.colonies(state)) {
      const own = seat === state;
      const pos = own ? map.campPosition(state) : seat.pos;
      if (!map.exploredCell(state, pos)) continue;
      const x = view.x + (pos % W + .5) * T * view.scale;
      const y = view.y + (Math.floor(pos / W) + .5) * T * view.scale;
      pins.push({ x, y, color: seat.color, own });
    }
    return pins;
  }
  function siteLabels(canvas, view, state, pins) {
    if (view.scale > view.min * 1.2) return [];
    const viewportWidth = view.width ?? canvas.width, viewportHeight = view.height ?? canvas.height;
    const map = Colony.forMap(state?.mapVersion), { W } = map;
    const labels = [];
    pins ??= story() && state?.mapVersion === 3 ? atlasPins(state, view) : [];
    for (const site of map.mapSites(state)) {
      const pos = map.landmarkPosition(site);
      if (!map.exploredCell(state, pos)) continue;
      const x = view.x + (pos % W * T + 12) * view.scale;
      const y = view.y + (Math.floor(pos / W) * T + 12) * view.scale;
      if (x < 0 || x > viewportWidth || y < 0 || y > viewportHeight) continue;
      const width = site.name.length * 6 + 13;
      const left = Math.max(4, Math.min(viewportWidth - width - 4, x - width / 2));
      const offsets = site.id === 'ruin' ? [8, -25, 30, -47, 52] : [-25, 8, -47, 30, 52, -69];
      const top = offsets.map(offset => y + offset).find(candidate => pins.every(pin =>
        left + width + 13 <= pin.x || left >= pin.x + 13 || candidate + 43 <= pin.y || candidate >= pin.y + 4) &&
        labels.every(label =>
        left + width + 4 <= label.x || left >= label.x + label.width + 4 ||
        candidate + 22 <= label.y || candidate >= label.y + 23) && candidate >= 3 && candidate + 19 < viewportHeight);
      if (top !== undefined) labels.push({ pos, name: site.name, x: left, y: top, width, height: 19 });
    }
    return labels;
  }
  const animalHeights = { rabbit: 16, goat: 20, deer: 27, boar: 19, wolf: 19 };
  const rabbitFur = new Path2D('M-7-1q3-5 5.8-3.4m-3 3.9 2.8-2.5m-1.1 3.2 2.7-2M5.3-.2l2.2.3');
  const goatFur = new Path2D('M-8-7l2 1m-3 .1 2 1.1m.2-2 3 1m-3.8 2.4 3.3.8m2.8-2.6.1 2m.9-1.8 1.6 2.4M10-6l1-1.2');
  const boarFur = new Path2D('M-10-6l3-1.2m-3 3.5 3-1.8m.6-1.8 2.6-1.5m-1 4.7 3-1.3M5-7l2 1');
  const wolfFur = new Path2D('M-10-4l4-1.4m-2 2.7 3-1m1.6-.8 4-1.7M1-2l3-2m.5.2 2.7-2.2M12-6l3 1');
  const deerSpots = new Path2D('M-8-6.6l1.5-1m.5 1.8 1.2-.75m.8 1.5 1.1-.9m-4.3 2.5 1.1-.8m4.5-2.5 1.2-.65M6-9l2.2-2.6');
  const antlers = new Path2D('M8-16Q6.5-19.3 6-23.9l-2-2.4m2.7 5.7-3.5-1.5m6.6 5.1q1.6-3.7 2-7.3l3.2-2m-3.8 4 3.1-1');
  function animalShape(g, kind, step, ink, airborne = false) {
    if (!airborne) objectShadow(g, 0, 4, kind === 'rabbit' ? 8.5 : 11, 2.3);
    if (kind === 'rabbit') {
      g.save();
      g.translate(0, -Math.abs(step) * 1.5);
      illustration.fur(g, kind, inkShapes.rabbit);
      inkShape(g, inkShapes.rabbitEar, '#ca8d81', null);
      inkShape(g, rabbitFur, null, '#7b5647');
      inkOval(g, '#fff0d6', -8.6, -1.6, 1.9, 1.66);
      inkOval(g, inkEdge, 6.2, -4.25, .79, .84);
      inkOval(g, '#e3ceb5', 6.5, -4.6, .28, .26);
      g.restore();
      return;
    }
    const boar = kind === 'boar', deer = kind === 'deer', wolf = kind === 'wolf';
    const stride = deer || wolf ? 1.35 : .8;
    const foot = deer ? 5.3 : 3.6;
    g.lineCap = 'round';
    g.strokeStyle = inkEdge;
    g.lineWidth = boar ? 1.65 : 1.4;
    g.beginPath();
    g.moveTo(-3, -2); g.lineTo(-3 + step * stride, foot - 1);
    g.moveTo(6, -2); g.lineTo(7 - step * stride, foot - .7);
    g.moveTo(-7, -2); g.lineTo(-6.5 - step * stride, foot);
    g.moveTo(3, -2); g.lineTo(4.5 + step * stride, foot);
    g.stroke();
    if (wolf) {
      illustration.fur(g, kind, inkShapes.wolf);
      inkShape(g, inkShapes.wolfRuff, '#a4aaa0', null);
      inkShape(g, wolfFur, null, '#343433bf');
      poly(g, '#ecf2df', 0, 0, [[6,-5],[9,-4],[15,-4],[13,-2],[9,-3],[7,0]]);
      poly(g, '#e78d76',0,0,[[9,-11],[10.9,-13],[11.3,-10]]);
      inkOval(g, '#e4b46e', 10.2, -7.3, .84, .64, true);
      inkOval(g, inkEdge, 15.6, -5.7, .8, .65);
      return;
    }
    illustration.fur(g, deer ? 'deer' : boar ? 'boar' : 'goat', deer ? inkShapes.deer : boar ? inkShapes.boar : inkShapes.goat);
    if (boar) {
      inkShape(g, inkShapes.boarCoat, '#b48164', null);
      inkShape(g, boarFur, null, '#593832');
      inkOval(g, '#e78f75', 11.6, -3.7, 2.04, 1.53, true);
      inkOval(g, inkEdge, 12, -3.7, .49, .63);
      poly(g, '#f0d0aa', 0, 0, [[8.2,-1],[12.4,-3],[11.3,.7],[9.4,1.8]]);
      inkOval(g, '#f6bb79', 7.3, -5.6, .73, .62);
    } else if (deer) {
      inkShape(g, inkShapes.deerBib, '#dbc7a0', null);
      inkShape(g, deerSpots, null, '#fff0bd');
      inkOval(g, '#432533', 14.1, -14.2, 1, .74);
      inkShape(g, antlers, null, '#463226');
      inkOval(g, inkEdge, 10.1, -14.7, .65, .73);
    } else {
      inkShape(g, inkShapes.goatCoat, '#e1d1ae', null);
      inkShape(g, goatFur, null, '#82735d');
      g.beginPath(); g.moveTo(6, -11.5); g.quadraticCurveTo(3.2, -15, 7, -17.5);
      g.moveTo(9, -12.2); g.quadraticCurveTo(8, -15.5, 11.3, -17); g.stroke();
      inkOval(g, inkEdge, 10.3, -9.6, .7, .65);
      if (story()) {
        poly(g,'#765537',0,0,[[9,-5],[12,-5],[11,0],[10,-1]]);
        poly(g,'#fff2c9',0,0,[[9,-6],[11.4,-5.7],[10.9,-1.7],[9.6,-2.8]]);
        inkOval(g, '#634131', 13.42, -7, .93, .72);
      }
    }
  }
  function drawGuardPosts(g, guard, lowDetail, scale) {
    if (!lowDetail) for (const { pos, ready } of guard.posts) {
      const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 16;
      poly(g, '#263d35', x, y, [[-10,0],[0,-6],[10,0],[0,6]]);
      poly(g, ready ? '#a9dccc' : '#688f86', x, y, [[-7,0],[0,-4],[7,0],[0,4]]);
      poly(g, '#304c42', x, y, [[-4,0],[0,-2],[4,0],[0,2]]);
    }
    const x = guard.pos % W * T + 21, y = Math.floor(guard.pos / W) * T + 2;
    g.save();
    g.translate(x, y);
    if (lowDetail) g.scale(.85 / scale, .85 / scale);
    rect(g, '#263d35', -2, -12, 3, 15);
    rect(g, '#c2e8d5', -1, -11, 1, 13);
    poly(g, '#263d35', 0, -12, [[0,0],[11,0],[9,5],[11,10],[0,10]]);
    poly(g, '#a9dccc', 1, -11, [[0,0],[8,0],[6,4],[8,8],[0,8]]);
    rect(g, '#43695d', 2, -9, 2, 4);
    g.restore();
  }
  const squadColors = ['#ffda7c','#70eeed','#ff9684','#b0ee84','#ddaaff','#97caff'];
  function drawFormation(g, s, crew, group, preview, blend, scale) {
    const unit = Math.min(1.7, Math.max(.94, .94 / scale));
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold ' + (10 * unit) + 'px system-ui';
    let index = 0;
    for (const c of crew) {
      if (!group.has(c.id) || c.casualty) continue;
      const color = squadColors[index % squadColors.length], label = String(++index);
      const end = preview ? preview.find(a => a.id === c.id)?.end : c.task?.job === 'move' ? c.task.pos : null;
      const [x,y] = C.settlerPoint(s, c, blend);
      const badge = (px, py, target) => {
        inkOval(g, '#101e2b', px, py, 7*unit, 7*unit);
        inkOval(g, color, px, py, 6*unit, 6*unit);
        if (!target) inkOval(g, '#172838', px, py, 5*unit, 5*unit);
        g.fillStyle = target ? '#101e2b' : color;
        g.fillText(label, px, py + unit*.3);
      };
      badge((x+.5)*T, (y+.5)*T - 23, false);
      if (end == null) continue;
      const px = (end % W + .5)*T, py = (Math.floor(end / W) + .5)*T;
      g.lineWidth = unit*2.7;
      g.strokeStyle = '#172431'; g.strokeRect(px-10,py-10,20,20);
      g.lineWidth = unit*1.25;
      g.strokeStyle = color; g.strokeRect(px-10,py-10,20,20);
      g.fillStyle = color + (preview ? '33' : '22'); g.fillRect(px-9,py-9,18,18);
      if (Math.hypot((x+.5)*T-px,(y+.5)*T-py) > 10) badge(px,py,true);
    }
    g.restore();
  }
  function drawSettlerRoute(g, s, person, blend, scale, color) {
    const path = person?.task?.path;
    if (!path) return;
    const motion = C.settlerMotion(s, person, blend);
    if (!path.length && motion.arrived) return;
    const [col, row] = motion.point;
    const route = motion.arrived ? path : [...motion.cells.slice(motion.segment + 1), ...path];
    const x = col * T + 12, y = row * T + 12;
    const unit = Math.max(1, .6 / scale);
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.setLineDash([3 * unit, 4 * unit]);
    g.beginPath(); g.moveTo(x, y);
    for (const pos of route) g.lineTo(pos % W * T + 12, Math.floor(pos / W) * T + 12);
    g.strokeStyle = '#232e28d9'; g.lineWidth = 3.2 * unit; g.stroke();
    g.strokeStyle = color; g.lineWidth = 1.35 * unit; g.stroke();
    const end = route.at(-1);
    const ex = end % W * T + 12, ey = Math.floor(end / W) * T + 12;
    inkOval(g, '#232e28', ex, ey, 2.8 * unit, 2.8 * unit);
    inkOval(g, color, ex, ey, 1.65 * unit, 1.65 * unit);
    g.restore();
  }
  function drawDefensePlan(g, s, selected, scale, blend) {
    const defender = s.colonists.find(c => c.id === selected && c.task?.job === 'guard');
    drawSettlerRoute(g, s, defender, blend, scale, '#c6e8d7');
    if (selected !== undefined) for (const pos of C.plannedSlingCells(s, selected)) {
      inkOval(g, '#eed489ac', pos % W * T + 12, Math.floor(pos / W) * T + 12, 1.8, 1.8);
    }
    const markerScale = Math.max(1, .68 / scale);
    const shelter = s.guardPlan?.shelter;
    if (shelter !== undefined) {
      g.save();
      g.translate(shelter % W * T + 12, Math.floor(shelter / W) * T + 8);
      g.scale(markerScale, markerScale);
      inkOval(g, '#263d35', 0, 0, 7.5, 7.5);
      poly(g, '#baddc4', 0, 0, [[-5,-1],[0,-5],[5,-1],[4,-1],[4,4],[1.2,4],[1.2,1],[-1.2,1],[-1.2,4],[-4,4],[-4,-1]]);
      g.restore();
    }
    for (const { id, pos } of C.guardPlanPosts(s)) {
      const person = s.colonists.find(c => c.id === id);
      if (!person || person.dead) continue;
      const x = pos % W * T, y = Math.floor(pos / W) * T;
      const focus = id === selected;
      g.save();
      g.strokeStyle = focus ? '#f9d991' : '#b5ddca';
      g.lineWidth = focus ? 1.8 : 1.1;
      g.setLineDash(focus ? [] : [3, 2]);
      g.strokeRect(x + 2, y + 2, T - 4, T - 4);
      g.translate(x + 6, y + 6);
      g.scale(markerScale, markerScale);
      inkOval(g, '#203631', 0, 0, 6.4, 6.4);
      g.fillStyle = focus ? '#f9d991' : '#e7f2df';
      g.font = 'bold 8px system-ui';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(person.name[0], 0, .4);
      g.restore();
    }
  }
  function drawThreatMarker(g, x, y, animal, overview) {
    g.save();
    g.strokeStyle = ['waiting', 'crossing'].includes(animal.behavior) ? '#ffd28e' : '#f79178';
    g.lineWidth = overview ? 3 : 1.35;
    g.beginPath(); g.ellipse(x, y + 3, overview ? 10 : 9, overview ? 7 : 4, 0, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  const openingMark = new Path2D('M-3.4-3.5L1-2.1 3.9-3.9 2.4-.2 4.1 2.9 .2 1.8-3.7 3.4-2.3-.1Z');
  function drawAnimal(g, animal, x, y, blend, ink, track, reduced, layer, team) {
    const { kind } = animal;
    const step = reduced || animal.from === animal.pos ? 0 : Math.sin(blend * 2 * Math.PI);
    const {aim,ready=0,drive=0,follow=0}=track?.attack ?? {};
    const face = aim !== undefined && aim % W !== animal.pos % W ? Math.sign(aim % W - animal.pos % W) :
      animal.facing ?? (animal.from === animal.pos || animal.pos % W >= animal.from % W ? 1 : -1);
    const angle = attackAngle(animal.pos, aim, face);
    const fleeing = animal.behavior === 'fleeing' && animal.from !== animal.pos;
    if (animal.threat) drawThreatMarker(g, x, y, animal, false);
    if (!reduced && animal.behavior === 'crossing' && animal.crossing) {
      const angle = attackAngle(animal.pos, animal.crossing.pos, face);
      const lean = 1.6 + .85 * Math.sin(blend * 2 * Math.PI);
      x += Math.cos(angle) * lean;
      y += Math.sin(angle) * lean;
    }
    if (kind === 'raider') {
      drawFighter(g,animal,x,y,step,face,angle,track,layer,team);
    } else {
      const leap=kind==='wolf';
      const parried=track?.attack?.event.blocked || track?.attack?.event.shield;
      const reach=(parried ? 4.4 : leap ? 8 : 7)*drive-2.8*ready;
      const rise=leap ? 5.2*Math.sin(drive*Math.PI*.86) : drive*.9;
      const hurt=track?.hurt ?? 0;
      g.save();
      const airborne=!!(ready || drive || follow || hurt);
      if (airborne) objectShadow(g,x+Math.cos(angle)*reach,y+4+Math.sin(angle)*reach,10-rise*.68,2.4);
      g.translate(x+Math.cos(angle)*reach,y+Math.sin(angle)*reach-rise+1.6*ready+.64*follow);
      g.scale(face,1-.115*ready);
      g.rotate((leap ? -.058 : .133)*drive + .13*ready - .16*follow - hurt*.21);
      if (kind === 'wolf' || kind === 'boar') g.scale(.87,.98);
      animalShape(g,kind,step-drive*1.8+ready*.77,ink,airborne);
      g.restore();
    }
    if (fleeing) {
      rect(g, '#dbbc8c9b', x - face * 9, y + 3, 3, 1);
      rect(g, '#dbbc8c75', x - face * 13, y + step + 2, 2, 1);
    } else if (animal.behavior === 'resting' && !animal.order && animal.pen === undefined) {
      const top = y - Math.max(13, (animalHeights[kind] ?? 22) - 3);
      rect(g, '#e3d6b99c', x + 5, top, 3, 1);
      rect(g, '#e3d6b972', x + 8, top - 3, 2, 1);
    }
  }
  function drawAnimalStatus(g, animal, x, y, exposed) {
    const { kind } = animal;
    if (animal.threat || kind === 'wolf' || kind === 'boar' && (animal.order || animal.hp !== undefined)) {
      const top = y - (kind === 'raider' ? 38 : Math.max(21, (animalHeights[kind] ?? 20) + 1));
      rect(g, '#302a24', x - 8, top, 17, 4);
      rect(g, Colony.activeHostile(animal) ? '#e78170' : '#dcb16f', x - 7, top + 1, Math.ceil(15 * Colony.animalHP(animal) / Colony.species[kind].hp), 2);
      if (exposed) {
        g.save();
        g.translate(x + 14, top + 2);
        inkShape(g, openingMark, '#e8b47d', '#382922');
        g.restore();
      }
    } else if (animal.order) {
      poly(g, '#323d30', x, y, [[-5,-18],[0,-23],[5,-18],[0,-13]]);
      poly(g, animal.order === 'hunt' ? '#ffad85' : '#f4d889', x, y, [[-3,-18],[0,-21],[3,-18],[0,-15]]);
    } else if (animal.behavior === 'hungry') {
      inkOval(g, '#374031', x, y - 15, 4.3, 4.3);
      rect(g, '#eed190', x -.65, y - 18, 1.3, 3.2);
      rect(g, '#eed190', x -.65, y - 13.5, 1.3, 1.3);
    }
  }
  const researchNote = roundedPath(-3.2, -2.4, 6.4, 4.8, .65);
  const workAnimations = {
    clean: 'sweep', firefight: 'splash', wood: 'wood', clearPlants: 'leaves', forage: 'pluck', gather: 'pluck', farm: 'pluck', sow: 'sow', herbs: 'pluck',
    build: 'build', cook: 'steam', smelt: 'fire', cutStone: 'stone', makeGear: 'forge',
    research: 'paper', dryMeat: 'rack', butcher: 'block', fish: 'water'
  };
  const workAnimation = ({ job, craft }) => job === 'build' && craft === 'farm' ? 'soil' :
    workAnimations[job] ?? (craft === 'mine' ? 'mine' : undefined);
  const workDebris = {
    leaves: ['#5b724a', '#c4be7d'], soil: ['#765039', '#c59462'],
    build: ['#8d634b', '#e7bf8a'], stone: ['#65616b', '#d2c7af'], forge: ['#b77854', '#fff0b0']
  };
  const singleContact = [.39], doubleContact = [.29, .66], secondSwing = .48;
  const hammerContact = .36, berryContact = .48;
  const chopContact = .42, serveContact = .86;
  const pourContact = .67, quenchContact = .69, gearRelease = .9;
  const lastBlow = work => work.job==='makeGear' && work.metal && work.total && work.done===work.total;
  const axeContacts = kind => kind === 'doubleHit' ? doubleContact : singleContact;
  const woodLandingPhase = kind => mix(axeContacts(kind).at(-1), 1, .72);
  // The tool edge, recoil, debris and the target all use the same contact clock.
  // Coordinates are in the worker's local space, facing right, relative to the feet.
  const strokes = {
    wood:  { tool:'axe',    edge:[16,1],    lift:1,   twoHands:true },
    mine:  { tool:'pick',   edge:[15.4,5.6],lift:1.2, twoHands:true, contact:.46 },
    soil:  { tool:'hoe',    edge:[12,5.5],  lift:.54, twoHands:true, contact:.43 },
    build: { tool:'hammer', edge:[13.4,1],  lift:.82, contact:hammerContact },
    forge: { tool:'hammer', edge:[13.4,1],  lift:.65, contact:hammerContact }
  };
  const workEase = (t, a, b) => Battle.ease((t-a)/(b-a));
  function workContacts(activity) {
    if (activity.job === 'forage') return [berryContact];
    if (activity.job === 'cook') return [activity.output ? serveContact : chopContact];
    if (activity.job === 'smelt') return [activity.output ? pourContact : .5];
    if (lastBlow(activity)) return [hammerContact,gearRelease];
    const motion = workAnimation(activity);
    if (motion === 'wood') return axeContacts(activity.strike);
    return strokes[motion] ? [strokes[motion].contact] : [];
  }
  // The simulation has already resolved this tick. Only hold back the visible result.
  function pendingWork(s, phase, activities = C.colonies(s).flatMap(C.workActivity)) {
    const pending = new Map();
    if (phase >= 1) return pending;
    for (const activity of activities) {
      const hits = workContacts(activity);
      if (!activity.total || !hits.length || phase >= hits.at(-1)) continue;
      const done = phase < hits[0] ? activity.work : activity.afterFirst ?? activity.done;
      pending.set(activity.pos, { activity, done });
      if (activity.assisted !== undefined) pending.set(activity.assisted, { done:0 });
    }
    return pending;
  }
  function visibleWorkProgress(s, pos, pending) {
    const held = pending.get(pos) ?? pending.get(C.buildingAnchor(s, pos));
    if (!held) return C.workProgress(s, pos);
    if (!held.activity) return null;
    const { activity: { actor:id, job, total }, done } = held;
    const name = C.colonies(s).flatMap(seat => seat.colonists).find(c => c.id === id)?.name;
    return { id, name, job, done, total, fraction:Math.min(1, done / total),
      quenching:job==='makeGear' && done===total };
  }
  let heldTerrain = '';
  function workTerrain(s, pending, loads) {
    let tiles, key = '';
    for (const [pos, { activity, done }] of pending) {
      if (activity?.before) {
        // Shadow only the affected cells, including the other end of a large building.
        tiles ??= Object.create(s.tiles);
        for (const [cell, tile] of activity.before) tiles[cell] = tile;
      } else if (s.tiles[pos].buildWork && (activity?.job === 'build' || !activity)) {
        // The frame and the progress bar must both wait for hammer contact.
        tiles ??= Object.create(s.tiles);
        tiles[pos] = { ...s.tiles[pos], buildWork:done };
      } else continue;
      key += pos + ',';
    }
    for (const { item, held, site } of loads.values()) {
      if (item.cells && held) {
        tiles ??= Object.create(s.tiles);
        for (const pos of item.cells) {
          const tile = s.tiles[pos];
          tiles[pos] = { ...tile, type:tile.foundation ?? 'grass', order:undefined,
            partOf:undefined, kitchenLink:undefined, rotation:undefined };
        }
        key += 'F'+item.cells[0]+',';
      } else if (site !== undefined) {
        tiles ??= Object.create(s.tiles);
        const tile = tiles[site];
        tiles[site] = { ...tile, delivered:Math.max(0,(tile.delivered ?? 0)-item.amount) };
        key += 'D'+site+',';
      }
    }
    if (key !== heldTerrain) {
      heldTerrain = key;
      invalidateTerrain();
    }
    return tiles ? Object.assign(Object.create(s), { tiles }) : s;
  }
  function workContact(work, phase) {
    if (work.motion === 'wood') {
      const hits = axeContacts(work.strike);
      return hits.length > 1 && phase >= secondSwing ? hits[1] : hits[0];
    }
    return strokes[work.motion]?.contact ?? (work.motion === 'pluck' ? berryContact : .36);
  }
  function strokePose(work, phase) {
    const { motion, origin, aim, contact, strike } = work;
    const { tool, edge, lift, twoHands } = strokes[motion];
    const twice = strike === 'doubleHit';
    const start = twice && phase >= secondSwing ? secondSwing : 0;
    const end = twice && phase < secondSwing ? secondSwing : 1;
    const up = (phase-start)/(contact-start), after = (phase-contact)/(end-contact);
    const heavy = motion === 'mine' || motion === 'wood';
    const wind = workEase(up,0,.61);
    const swing = heavy ? Math.max(0,Math.min(1,(up-.59)/.41)) ** 1.65 : workEase(up,.63,1);
    const pull = workEase(after,.1,.6);
    const recover = workEase(after,motion === 'soil' ? .46 : .13,1);
    const raised = wind*(1-swing), reach = swing*(1-recover);
    const bounce = Math.sin(Math.PI * workEase(after,.035,.36));
    const weight = strike === 'crit' || strike === 'fell' ? 1.18 : 1;
    const row = Math.sign(Math.floor(aim/W) - Math.floor(origin/W));
    const side = aim % W !== origin % W;
    const low = motion === 'soil' || aim === origin;
    // Keep the head of a raised tool outside the face, including on an uphill strike.
    const uphill = row < 0 && !side, downhill = row > 0 && !side;
    const hitAngle = uphill ? (motion==='wood' ? -1.68 : -1.93) :
      downhill ? (motion==='mine' ? 1.07 : motion==='wood' ? 1.24 : 1.42) :
      row ? row*.76 : low ? .84 : motion === 'mine' ? -.22 : .16;
    const hitX = downhill ? (heavy ? 7.1 : 3.6) : low ? 3.9 : 7.6;
    const hitY = row ? -5 + row*3.2 : low ? -5.7 : motion === 'mine' ? -5.8 : -4.2;
    const scrape = motion === 'soil' ? pull*reach : 0;
    const recoil = heavy ? bounce*weight : 0;
    const lean = uphill ? (heavy ? -.12 : .17)*raised - .18*reach :
      -.18*raised*lift + (heavy ? .31 : .23)*reach*weight - .11*recoil - .07*scrape;
    const arc = uphill ? (heavy ? -.18 : .68) : heavy ? -1.29*lift : -Math.min(1.09,lift);
    return { tool, twoHands, lean, tilt:.12*raised - .09*reach,
      turn:heavy ? 1-.22*raised-.12*reach : 1,
      drop: reach*(low ? 2.4 : heavy ? 1.85 : 1.18) + .43*bounce - .48*raised,
      stride: (heavy ? 1.8 : 1.15)*(raised+reach), depth:.55*reach,
      hx: 5 + (heavy ? 1.2 : uphill ? 4 : 2.35)*raised + (hitX-5)*reach - 3.9*scrape - .8*bounce-.55*recoil,
      hy: -5 - (heavy ? 6.35 : 4.7)*raised*lift + (hitY+5)*reach - 1.45*bounce,
      angle: -.48 + arc*raised + (hitAngle+.48)*reach + (uphill ? .17 : -.14)*bounce,
      impactX: hitX + edge[0]*Math.cos(hitAngle) - edge[1]*Math.sin(hitAngle),
      impactY: hitY + edge[0]*Math.sin(hitAngle) + edge[1]*Math.cos(hitAngle),
      age: phase-(twice && phase<doubleContact[1] ? doubleContact[0] : contact), scrape };
  }
  const woodChip = new Path2D('M-2.8 .5-.9-1.6 2.3-1 1.2.3-.1 1.25Z');
  const barkCut = new Path2D('M-2.3-.7 2.8-1.8 1.5.15 2.6.7-2 1.05Z');
  function drawWoodImpact(g, strike, age) {
    g.save();
    if (age < .24) {
      g.save();
      g.globalAlpha *= 1 - age / .25;
      inkShape(g, barkCut, '#e0b779');
      g.restore();
    }
    const t = age / .32;
    if (t < 1) {
      const count = strike === 'crit' || strike === 'fell' ? 8 : 5;
      g.globalAlpha *= 1 - t*t;
      for (let i = 0; i < count; i++) {
        g.save();
        g.translate((i%2 ? -1 : 1)*t*(11 + i*1.6), 32*t*t - (19+i%4*6)*t);
        g.rotate((i - 2) * .65 + t * 1.8);
        g.scale(i % 3 === 0 ? .7 : .95, .8);
        inkShape(g, woodChip, i % 2 ? '#ffe19b' : '#d38746','#603419');
        g.restore();
      }
    }
    g.restore();
  }
  const mineralColors = {
    copperVein:['#d66332','#ffbe65','#ffdf81'],
    ironVein:['#608aba','#b5e7ff','#e1fbff']
  };
  const splinter = new Path2D('M0 0 2.8-.85 6 0 2.8.85Z');
  function drawSparks(g, age, colors) {
    const t = age/.29;
    if (t >= 1) return;
    g.save();
    g.globalAlpha *= 1-t*t;
    for (let i=0; i<5; i++) {
      g.save();
      g.rotate(-.16-i*.68);
      g.translate(2+t*(12+i%3*5),0);
      g.scale(1-t*.7,1);
      inkShape(g,splinter,colors[2],colors[0]);
      g.restore();
    }
    g.restore();
  }
  function workDebrisAt(g, time, colors, direction) {
    if (time < 0 || time >= 1) return;
    g.save();
    g.globalAlpha *= 1 - time*time;
    for (let i = 0; i < 6; i++) {
      const dx = (i - 2.5) * (.5 + time * 4) + direction * time * 6;
      const dy = time * time * 30 - time * (18 + i % 3 * 8);
      g.save(); g.translate(dx,dy); g.rotate(i+time*3);
      g.scale(.65,.76);
      inkShape(g,woodChip,colors[i%2],'#3e2d2b88');
      g.restore();
    }
    g.restore();
  }
  const steamCurl = new Path2D('M-2 2Q-4-1 0-3Q3-5 0-8Q-1-9 1-11');
  const flipPage = new Path2D('M0 4Q5 1 11 2L8-6Q4-6 0-3Z');
  const hammerImpact = new Path2D('M-6 2-1 .6-2-2 1.8-.8 4.5-4 4.4-.35 7.4.3 4 2.7Z');
  const workSaw = new Path2D('M-6-4H-3V-1H8L10 1 7 3 6 2 4 3 3 2 1 3 0 2-2 3-4 1H-6Z');
  const stirringSpoon = new Path2D('M-1 0L-.8-10Q-1.6-12.8 0-13Q2-13 1-10L.7 0Z');
  const servingTray = roundedPath(-10,-5.7,20,11.4,3);
  function stirPot(g, phase, reduced, handStirred=false) {
    const turn = phase * Math.PI * 2;
    const glow = g.createRadialGradient(0,1,1,0,1,18);
    glow.addColorStop(0, '#ffbe49a8'); glow.addColorStop(1, '#f0802500');
    rect(g, glow, -18,-17,36,36);
    inkOval(g,'#612e2a',0,1.3,6.8,1.9,true);
    for (let i=-1;i<2;i++) {
      const height = 1.65 + Math.sin(turn * 2 + i * 2) * .68;
      inkOval(g,'#ff9b32',i*3.3,1.5-height*.45,1.83,height);
      inkOval(g,'#fff0a3',i*3.3,1.7,1.22,height*.48);
    }
    inkOval(g,'#fbd093',0,-7.8,7.44,2.96,true);
    inkOval(g,'#873c21',0,-7.74,6.52,2.25);
    inkOval(g,'#e78e32',0,-7.38,6.14,1.82);
    for (let i=0;i<5;i++) {
      const theta = turn + i * 1.26;
      inkOval(g, ['#a2bb5e','#f3d87e','#ba4a22'][i%3], Math.sin(theta)*4.65,-7.63+Math.cos(theta),1.05,.64);
      const rise = (phase * 2 + i * .26) % 1;
      inkOval(g,'#fff3b7',(i-2)*1.8,-7.6-rise*rise*4.1,.8*(1-rise),.68*(1-rise));
    }
    if (!handStirred) {
      g.save();
      g.translate(Math.sin(turn)*3.1,-7.6+Math.cos(turn)*.7);
      g.rotate(.45+.34*Math.sin(turn));
      inkShape(g, stirringSpoon, '#d29556', '#503236');
      rect(g,'#ffda93',-.4,-11,.44,8);
      g.restore();
    }
    for (let i=0;i<3;i++) {
      const rise = reduced ? .2+i*.27 : (phase + i/3)%1;
      g.save();
      g.globalAlpha = .85*Math.sin(Math.PI * rise);
      g.translate(-4+i*3.4+Math.sin(5*rise+i)*2,-10-rise*15);
      g.scale(.55+rise*.6,.55+rise*.48);
      inkShape(g, steamCurl, null, '#fff3cb');
      g.restore();
    }
  }
  const choppingBoard = roundedPath(-9,-5,18,11,2);
  const rootSlice = new Path2D('M-3-.6-2-2 2-1.6 3 .6 0 2-2 1.4Z');
  function kitchenFrame(s,work,phase,reduced) {
    const station = workshopFrame(s,work,phase,reduced);
    const {small,vertical,facing,approach} = station;
    const t = reduced ? (work.output ? 1 : .54) : phase;
    const prep = !work.work && !work.output;
    const offset = small ? 9 : 20;
    const trayX = vertical ? 0 : -offset, trayY = vertical ? offset : small ? 6 : 0;
    const reach = prep ? 1-workEase(t,.54,1) : work.output ? workEase(t,.13,.6) : 0;
    station.dx += facing*trayX*.81*reach*approach;
    station.dy += trayY*.74*reach*approach;
    const lift = prep ? workEase(t,.04,.27)-workEase(t,.27,chopContact) : 0;
    const turn = t*Math.PI*2;
    const pour = work.output ? workEase(t,.18,.61) : 0;
    const tipX = mix(3.2*Math.sin(turn),trayX,pour);
    const tipY = mix(-7.6+Math.cos(turn),trayY-7,pour)-4*Math.sin(pour*Math.PI);
    return {...station,t,prep,lift,tipX,tipY,trayX,trayY,heat:work.done/work.total};
  }
  function drawKitchen(g,work,reduced) {
    const {x,y,facing,t,prep,trayX,trayY} = work.station;
    g.save();
    g.translate(x,y+tableTopY);
    g.scale(facing,1);
    stirPot(g,t,reduced,true);
    if (prep) {
      const meat = C.meats[work.ingredient] || work.ingredient==='jerky';
      const berry = work.ingredient==='berries';
      const milk = work.ingredient==='milk';
      const tone = meat ? '#e16758' : work.ingredient==='greens' ? '#97c551' : '#f5ac4a';
      if (!milk && !berry) {
        g.save();
        g.translate(trayX,trayY);
        inkMaterial(g,choppingBoard,'#bb7849');
        inkShape(g,roundedPath(-8.5,-5.7,17,9,2),'#f0c288','#64382f');
        if (t<chopContact) {
          g.scale(.64,.64);
          inkShape(g,meatCut,tone);
          inkShape(g,meatMarbling,null,meat?'#ffe3bd':'#8c542d');
        }
        g.restore();
      }
      if (!berry && !milk && t>=chopContact) for (let i=0;i<5;i++) {
        const toss = workEase(t,.49+i*.043,.77+i*.043);
        if (toss>=1) continue;
        g.save();
        g.translate(mix(trayX+(i-2)*2.65,0,toss),mix(trayY-i%2*2,-8,toss)-Math.sin(toss*Math.PI)*10);
        g.rotate(i+toss*4);
        inkShape(g,rootSlice,tone,'#603927');
        g.restore();
      }
    } else if (work.output && t<serveContact) {
      const n = work.output;
      for (let i=0;i<n;i++) {
        const dx = (i%2-.5)*(n>1?9:0), dy = n>2 ? Math.floor(i/2)*6-3 : 0;
        drawPortion(g,trayX+dx,trayY+dy,n>1?.62:.87,workEase(t,.49+i*.05,.65+i*.05));
      }
    }
    g.restore();
  }
  function drawCook(g,c,team,pose,work,cx,cy) {
    const {t,prep,lift,tipX,tipY,trayX,trayY,approach} = work.station;
    const skin = complexion[c.appearance.skin];
    const whole = work.ingredient==='berries' || work.ingredient==='milk';
    const hx = 7.6+.6*Math.sin(t*Math.PI*2), hy = -6.2-lift*3.4+Math.cos(t*Math.PI*2);
    const [sx,sy] = carrierArm(g,c,team,-1,pose.lean,pose.drop,1.1,-3.3);
    inkOval(g,skin,sx,sy,1.55,1.52,true);
    carrierArm(g,c,team,1,pose.lean,pose.drop,hx,hy);
    if (prep && whole && t<.82) {
      const milk = work.ingredient==='milk';
      const tip = workEase(t,.21,.56);
      const x = mix(hx+4,cx-7,tip), y = mix(hy,cy+tableTopY-14,tip);
      buildingBeam(g,hx,hy,x,y,1.9);
      g.save();
      g.translate(x,y);
      g.rotate(tip*1.24);
      inkShape(g,mealBowl,'#ad6242');
      inkOval(g,'#62352a',0,-1.5,6.85,2.77,true);
      if (milk && tip<1) inkOval(g,'#fff5cd',0,-1.55,5.9*(1-tip),2.1);
      g.restore();
      if (milk && t>=chopContact && t<.76) {
        g.beginPath(); g.moveTo(x+3,y); g.quadraticCurveTo(cx,y,cx,cy+tableTopY-7);
        g.strokeStyle='#fff3c9'; g.lineWidth=2.2; g.stroke();
      }
      if (!milk) for (let i=0;i<5;i++) {
        const roll = workEase(t,chopContact+i*.036,.62+i*.036);
        if (roll<1) inkOval(g,i%2?'#ab3861':'#ee5471',mix(x+(i-2)*1.85,cx,roll),
          mix(y-2+i%2,cy+tableTopY-7,roll),1.85,1.78,true);
      }
    } else if (prep && t<.69) {
      const dx = cx+trayX-hx, dy = cy+tableTopY+trayY-hy;
      const angle = mix(Math.atan2(dy,dx)-.21,-1.44,lift);
      g.save();
      g.translate(hx,hy);
      g.rotate(angle);
      g.scale(Math.max(.62,Math.min(1.85,Math.hypot(dx,dy)/11.6)),.88);
      drawWorkTool(g,'cleaver');
      g.restore();
    } else {
      const tx = mix(hx+7,cx+tipX,approach), ty = mix(hy-1,cy+tableTopY+tipY,approach);
      if (work.output && t>.52 && t<.79) {
        g.beginPath(); g.moveTo(tx,ty); g.lineTo(cx+trayX,cy+tableTopY+trayY);
        g.strokeStyle='#ffb543'; g.lineWidth=1.85; g.stroke();
      }
      buildingBeam(g,hx-1,hy,tx,ty,1.8);
      inkOval(g,'#753c28',tx,ty,2.95,2,true);
      inkOval(g,'#ffc058',tx,ty-.5,2.34,1.26);
    }
    inkOval(g,skin,hx,hy,1.58,1.53,true);
  }
  function slicePortions(g, activity, phase, vertical, cells, reduced) {
    const gap = cells === 1 ? 7 : 17;
    const lift = phase < .37 ? (1-Math.cos(phase/.37*Math.PI))*.5 :
      phase < .53 ? 1 - ((phase-.37)/.16)**2 : 0;
    const release = Math.max(0,Math.min(1,(phase-.53)/.41));
    const jump = Math.sin(release*Math.PI);
    g.save();
    g.translate(vertical ? 0 : gap*.67, vertical ? gap*.67 : 0);
    if (cells === 1) g.scale(.68,.72);
    inkMaterial(g, servingTray, '#829195');
    inkShape(g, roundedPath(-8.8,-4.5,17.6,9,2), '#4a565e', '#e4d3ae');
    for (let i=0;i<Math.min(3,Math.floor(activity.work)+Number(release===1));i++) {
      g.save();
      g.translate(-5+i*4.45,0); g.rotate(-.27); g.scale(.42,.71);
      inkShape(g, meatCut, '#c76a50'); inkShape(g, meatMarbling, null, '#ffe2b3');
      g.restore();
    }
    g.restore();
    g.save();
    g.translate(vertical ? 0 : -gap*.58, vertical ? -gap*.58 : 0);
    if (cells === 1) g.scale(.66,.78);
    inkMaterial(g, choppingFace, '#efbc81');
    g.save();
    g.translate(-1.6,-.75+jump*.4);
    g.scale(1-Math.min(.45,activity.work*.12),.86-jump*.13);
    inkShape(g, meatCut, '#bf5f4c');
    inkShape(g, meatMarbling, null, '#ffce90');
    g.restore();
    if (!reduced && release > 0 && release < 1) {
      g.save();
      g.translate(2+(vertical ? 0 : gap*1.12*release),(vertical ? gap*1.15*release : 0)-jump*6);
      g.rotate(release*.55); g.scale(.42,.54);
      inkShape(g, meatCut, '#cc7955'); inkShape(g, meatMarbling, null, '#ffdeb8');
      g.restore();
    }
    g.translate(4.5,-4.3-lift*9-jump*1.4);
    g.rotate(.9*lift-.14);
    inkShape(g, tableCleaver, '#9bb1ba');
    inkShape(g, cleaverEdge, '#fdf9db', null);
    inkOval(g, '#8a5541', 4.3,-.15,2.8,.84,true);
    g.restore();
  }
  const spill = new Path2D('M-8 0Q-7-3-4-2Q-4-5 1-4L3-2Q10-3 8 1L4 2Q5 5-2 4Q-4 2-7 3Z');
  const broom = new Path2D('M-1.6 3H1.6L4.1 8.6Q0 10-4.1 8.6Z');
  const urinePuddle=new Path2D('M-8 1Q-10-2-5-2.5Q-4-5 1-3L4-2Q10-2 8 1Q7 3 3 3Q0 5-4 3Z');
  const heap=new Path2D('M-7 3Q-9 0-5-1Q-6-4-2-5Q0-6-1-8Q4-8 4-4Q7-3 6 0Q10 1 7 4Q0 7-7 3Z');
  function drawGrime(g, pos, stain) {
    g.save();
    g.translate((pos%W+.5)*T, (Math.floor(pos/W)+.54)*T);
    g.rotate((pos%5-2)*(stain.kind==='feces'?.035:.17));
    const scale = .75 + stain.amount*.11;
    g.scale(scale,scale);
    if (stain.kind === 'urine') {
      inkShape(g,urinePuddle,'#eeb627ed','#684325');
      inkOval(g,'#ffdb4f',-.5,-.4,6.6,2.1);
      inkOval(g,'#fff6b8',-3,-1.3,2.7,.76);
      inkOval(g,'#fff6b8',4,.3,1.1,.64);
      inkOval(g,'#f8ca37',-6,4.7,1.7,1.1,true);
      inkOval(g,'#ffde68',7,-4,1.25,.84,true);
    } else if (stain.kind === 'feces') {
      inkOval(g,'#30304180',.6,4,8.6,2.6);
      inkShape(g,heap,'#663423','#301e22');
      inkOval(g,'#9b5330',-1,1.55,5.9,1.95);
      inkOval(g,'#aa6039',-.75,-2.36,4.15,1.56);
      inkOval(g,'#c27b46',1,-5.27,1.75,1.46);
      inkOval(g,'#efaf68',-3.6,.9,1.87,.64);
      inkOval(g,'#f2b772',-2,-2.85,1.24,.57);
      inkOval(g,'#84472e',-8,4.5,1.65,1.34,true);
    } else if (stain.kind === 'vomit') {
      inkShape(g,spill,'#a4ae49','#403b2a');
      inkOval(g,'#6e803c',1,1,4,1.8);
      inkOval(g,'#dce988',-3,-1.7,2.4,.75);
      inkOval(g,'#f8e796',3,-.6,1.1,.7);
      inkOval(g,'#98ab45',-6,4.6,1.65,1.15,true);
      inkOval(g,'#c7ce61',7,-4,1.35,1,true);
    } else if (stain.kind === 'mud') {
      for (const sign of [-1,1]) {
        g.save();
        g.translate(sign*3.4, sign*2);
        g.rotate(.22*sign);
        inkOval(g,'#50342bee',0,0,2.1,3);
        inkOval(g,'#50342be8',0,4.7,1.8,1.1);
        inkOval(g,'#b67e50',-.6,-1.4,1.1,.65);
        g.restore();
      }
    } else {
      const scraps = stain.kind === 'scraps';
      inkShape(g,spill,scraps ? '#874237e0' : '#af622cdd','#563025d9');
      inkOval(g,'#f1bc72',-3,-.6,2,.75);
      inkOval(g,scraps ? '#d28665' : '#f6c985',4,1,1.2,.9);
      inkOval(g,'#75402f',-5,5,1.7,1);
      inkOval(g,'#75402f',6,-4,1.3,.9);
    }
    g.restore();
  }

  const occupiedLock=new Path2D('M-2.6 0V-1.6A2.6 2.6 0 0 1 2.6-1.6V0');
  function drawOccupied(g,x,y,latrine,phase) {
    g.save();
    g.translate(x,y-1);
    const open=1-workEase(phase,0,.33);
    if (open) illustration.cabinDoor(g,!latrine,open);
    // The small brass lock also reads on the plumbed bathroom.
    g.translate(6,-20);
    inkOval(g,'#352932',0,0,6.1,6.1,true);
    inkShape(g,occupiedLock,null,'#fff0bc');
    rect(g,'#fca957',-3.5,-.4,7,4.3);
    inkOval(g,'#61332d',0,1.6,.9,1.15);
    g.restore();
  }
  function drawNeedsPose(g,c,x,y,facing,kind,phase,layer,team,reduced) {
    const sick=kind==='vomit', uneasy=kind==='queasy', pee=kind==='urine', outside=kind==='outdoors' || pee;
    const t=reduced ? .52 : phase;
    const dip=Math.sin(Math.PI*Math.min(1,t));
    const bob=reduced?0:Math.sin(t*4*Math.PI);
    const lean=sick ? .18+.52*dip:uneasy ? .21+.04*bob:pee ? -.08*dip:outside ? .15+.1*dip:.06*bob;
    const pose={team,lean,tilt:sick ? .3*dip:uneasy ? .12 : 0,blink:sick || outside,
      drop:pee?1.5*dip:outside?1.5+3*dip:sick?1.6*dip:uneasy?1:.5*Math.abs(bob),
      stride:outside?1.4:0,lift:!sick && !outside && !uneasy?Math.max(0,bob):0,twoHands:true};
    drawSettler(g,c,x,y,0,facing,false,false,lean,true,layer,story(),pose);
    g.save();
    g.translate(x,y); g.scale(facing,1);
    for (const side of [1,-1]) {
      const hx=lean*5+side*(outside?4:1.55),hy=outside?1:uneasy?-5.4:-3.2;
      drawWorkingArm(g,c,team,pose,side,hx,hy);
      inkOval(g,complexion[c.appearance.skin],hx,hy,1.6,1.5,true);
    }
    if (sick) {
      for (let i=0;i<6;i++) {
        const u=(t-.23-i*.064)/.33;
        if (u<0 || u>1) continue;
        inkOval(g,i%2?'#b4c85a':'#dce689',9.4+3*u-3.7*u*u+Math.sin(i*3)*u,-6+10*u*u,1.2,1.55,true);
      }
    } else if (pee) {
      for (let i=0;i<4;i++) {
        const u=(t-.2-i*.1)/.34;
        if (u>=0 && u<=1) inkOval(g,'#ffdc62',4+5*u,3+4*u*u,.92,1.15,true);
      }
    } else if (outside) {
      for (let i=0;i<3;i++) {
        const u=(t-.15-i*.1)/.7;
        if (u<0 || u>1) continue;
        g.globalAlpha=.83*Math.sin(Math.PI*u);
        inkOval(g,'#f5dfb0',-5-i*2-4*u,2-u*(5+i),1.5+u,1.2+u,true);
      }
    } else {
      inkOval(g,uneasy?'#bdde71':'#91dbff',-8,-15+bob,1.65,2.5,true);
      inkOval(g,'#fffae5',-8.4,-16+bob,.6,.8);
    }
    g.restore();
    if (sick) drawMedicalBadge(g,x-6,y-14,false);
  }
  // The footprint may run in either direction. Keep the table in three-quarter
  // view and put the worker on the side selected by the simulation.
  function workshopFrame(s,work,phase,reduced) {
    const cells = C.buildingCells(s,work.pos);
    const center = cells[Math.floor(cells.length/2)] ?? work.pos;
    const x = center%W*T+12, y = Math.floor(center/W)*T+12;
    const side = Math.sign(center%W-work.origin%W);
    const behind = Math.floor(work.origin/W)<Math.floor(center/W);
    const facing = side || (behind ? -1 : 1);
    const vertical = !!(s.tiles[work.pos].rotation & 1);
    const small = cells.length===1;
    const final = work.done===work.total;
    const t = reduced ? 1 : phase;
    const approach = reduced ? 1 : (work.work ? 1 : workEase(t,0,.29)) - (final ? workEase(t,.78,1) : 0);
    const smith = work.motion==='forge';
    const reachX = side ? 21 : 20, reachY = behind ? -21 : side ? 5 : smith ? 10 : 12;
    const heat = smith ? (t<hammerContact && !reduced ? work.work : work.done)/work.total :
      mix(work.work/work.total,final ? 1 : work.done/work.total,final ? workEase(t,0,.19) : t);
    return { x,y,small,vertical,facing,t,heat,final,approach,reachX,reachY,
      bathX:small || vertical ? 3 : 7, bathY:vertical ? 6 : behind ? -6 : -1,
      dx:(x-facing*reachX-(work.origin%W*T+12))*approach,
      dy:(y+reachY-(Math.floor(work.origin/W)*T+15))*approach };
  }
  const foundryColors = {
    copper:['#bf532a','#ffba69','#ffc03e'],
    iron:['#59749b','#c4e7f7','#fff292']
  };
  const ingot = new Path2D('M-6 1-4-2H5L7 1 4 3H-5Z');
  const ingotTop = new Path2D('M-5 .5-4-2H5L3.4.5Z');
  function hotIngot(g,metal,cool) {
    const [base,face,hot] = foundryColors[metal];
    inkShape(g,ingot,base);
    inkShape(g,ingotTop,face,null);
    g.save();
    g.globalAlpha *= 1-cool;
    inkShape(g,ingot,'#f16928','#932f2b');
    inkShape(g,ingotTop,hot,null);
    g.restore();
  }
  function drawKiln(g,work,reduced) {
    const { x,y,facing,t,heat,final,vertical,small } = work.station;
    const pour = final ? workEase(t,.16,pourContact) : 0;
    const cool = final ? workEase(t,pourContact,.99) : 0;
    const fire = (.24+.76*workEase(heat,.05,.75))*(1-pour*.67);
    const clock = reduced ? 0 : work.work+(work.done-work.work)*t;
    g.save();
    g.translate(x,y+tableTopY);
    g.scale(facing,1);
    const size = small || vertical ? .79 : 1;
    lampGlow(g,0,2,12+fire*16,.14+.41*fire);
    g.save();
    g.scale(size,size);
    inkOval(g,'#472532',0,1.3,6.45,5.6);
    for (let i=0;i<5;i++) {
      inkOval(g,i%2 ? '#f35825' : '#ffae32',i*2.35-4.7,3.8-i%2,1.65,1.5,true);
    }
    paintFlames(g,0,4,clock*5,.22+fire*.53);
    g.restore();
    if (!reduced) for (let i=0;i<4;i++) {
      const rise = (clock*.85+i*.25)%1;
      g.save();
      g.globalAlpha *= fire*(1-rise);
      inkOval(g,'#ffe492',Math.sin(7*rise+i)*5,2-15*rise,.65,1.18);
      g.restore();
    }
    // The mould sits on the free end of the bench, below the tap.
    const mx = small ? 6 : vertical ? 0 : 20, my = small ? 9 : vertical ? 21 : 2;
    g.save();
    g.translate(mx,my);
    if (small) g.scale(.75,.75);
    inkMaterial(g,roundedPath(-8.5,-5.6,17,12,2),'#65505a');
    inkShape(g,roundedPath(-7.3,-4.5,14.6,8.5,1.6),'#392b39');
    if (pour>0) {
      lampGlow(g,0,0,16,(1-cool)*.64);
      const count = work.output;
      for (let i=0;i<count;i++) {
        const fill = Math.max(0,Math.min(1,pour*count-i));
        if (!fill) break;
        g.save();
        g.translate(0,(i+.5-count/2)*8/count);
        g.scale(.93*fill,Math.min(.84,1.7/count));
        hotIngot(g,work.metal,cool);
        g.restore();
      }
    }
    g.restore();
    if (final && t>.09 && t<pourContact) {
      const reach = workEase(t,.09,.16), width = 1-workEase(t,.58,pourContact);
      g.lineCap='round';
      g.beginPath();
      g.moveTo(3,3);
      g.quadraticCurveTo(mx*.76,vertical ? 7 : -1,mix(3,mx,reach),mix(3,my,reach));
      for (const [w,color] of [[4.5,'#8e3727'],[3.2,'#ff6a20'],[1.6,'#fff78f']]) {
        g.lineWidth=w*width;
        g.strokeStyle=color;
        g.stroke();
      }
    }
    g.restore();
  }
  function drawActivity(g, s, activity, phase, reduced, time) {
    const { pos, origin, motion } = activity;
    if (motion==='fire' && activity.station) return drawKiln(g,activity,reduced);
    if (motion==='steam' && activity.station) return drawKitchen(g,activity,reduced);
    if (motion==='forge' && activity.station?.final && !reduced) {
      const {x,y,facing,bathX,bathY,t} = activity.station;
      g.save();
      g.translate(x+facing*bathX,y+bathY);
      g.globalAlpha *= workEase(t,0,.24)-workEase(t,.9,1);
      inkMaterial(g,tub,'#9b6150');
      inkOval(g,'#6cabb9',0,0,7,3.7,true);
      inkOval(g,'#bbf5ed',1,-.8,4,1.2);
      g.restore();
    }
    if (strokes[motion] || motion === 'pluck' || motion === 'sow') return;
    const tile = s.tiles[pos];
    const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 12;
    const direction = Math.sign(pos % W - origin % W) || 1;
    const swing = reduced ? 0 : Math.sin(phase * Math.PI);
    g.save();
    g.translate(x, y);
    if (tableTypes.has(tile.type) || tile.type === 'kitchen') {
      const [dx, dy] = tableAxis(tile.type, tile.rotation);
      const halfSpan = (C.buildingCells(s, pos).length - 1) * T / 2;
      g.translate(dx * halfSpan, dy * halfSpan + tableTopY);
    } else if (motion === 'fire') {
      const end = C.buildingCells(s, pos).at(-1) ?? pos;
      g.translate((end % W - pos % W) * T / 2, (Math.floor(end / W) - Math.floor(pos / W)) * T / 2);
    } else if (['rack', 'steam'].includes(motion)) {
      const cells = C.footprintSizes[tile.type] ? C.buildingCells(s, pos).length : 1;
      g.rotate((tile.rotation ?? 0) * Math.PI / 2);
      g.translate((cells - 1) * T / 2, 0);
    }
    if (motion === 'splash') {
      const fromX = (origin % W - pos % W) * 15, fromY = (Math.floor(origin / W) - Math.floor(pos / W)) * 15;
      const travel = reduced ? .7 : Math.min(1, phase * 1.3);
      for (let i = 0; i < 5; i++) {
        const t = Math.max(.12, travel - i * .12);
        const dx = fromX * (1 - t) + (i - 2) * 1.5 * t;
        const dy = fromY * (1 - t) - 5 - Math.sin(t * Math.PI) * (8 + i);
        inkOval(g, i % 2 ? '#8bb2b4' : '#cedcd0', dx, dy, 1.4, .72, true);
      }
    } else if (motion === 'sweep' && !reduced) {
      g.globalAlpha = .68 * swing;
      for (const sign of [-1,1]) inkOval(g,'#f3d9aa',sign*(4+swing*5),4-phase*5,2.3,1.3);
    } else if (motion === 'steam') {
      stirPot(g, reduced ? .3 : phase, reduced);
    } else if (motion === 'block') {
      const [, dy] = tableAxis(tile.type, tile.rotation);
      slicePortions(g, activity, reduced ? .22 : phase, !!dy, C.buildingCells(s,pos).length, reduced);
    } else if (motion === 'fire') {
      paintFlames(g, 0, 4, flamePhase(time, pos, reduced), .59);
      const drift = reduced ? .55 : phase;
      for (let i = 0; i < 2; i++) {
        const rise = (drift * .8 + i * .47) % 1;
        g.save(); g.globalAlpha = .38 + .48 * Math.sin(Math.PI * rise);
        g.translate((i - .5) * 7 + rise * 3, -9 - rise * 14);
        g.scale(.65 + rise * .57, .8 + rise * .15);
        inkShape(g, steamCurl, null, '#e5c2a0');
        g.restore();
      }
    } else if (motion === 'paper') {
      g.save(); g.scale(.44 + .24 * (1 - swing), .68);
      inkShape(g, flipPage, '#f4dfae', '#715846');
      g.restore();
    } else if (motion === 'rack') {
      for (const [i, dx] of (C.footprintSizes[tile.type] ? [-12, -4, 4, 12] : [-4, 4]).entries()) {
        g.save(); g.translate(dx, -4); g.rotate((i % 2 ? -.3 : .3) * swing);
        inkShape(g, jerkyStrip, i % 2 ? '#ba7854' : '#ab5e4d');
        g.restore();
      }
    } else if (motion === 'water') {
      g.strokeStyle = '#d1e4ce'; g.lineWidth = 1.15; g.globalAlpha = 1 - phase * .72;
      g.beginPath(); g.ellipse(2, 4, 3 + 7 * phase, 1 + 3 * phase, 0, 0, 2 * Math.PI); g.stroke();
    } else if (motion === 'stone' && tile.type === 'stonecutter') {
      g.save(); g.translate(4 * (swing - .5), -2); inkShape(g, workSaw, '#bcc8bc'); g.restore();
    }
    const colors = workDebris[motion];
    if (colors) workDebrisAt(g, (phase-activity.contact)/.55, colors, direction);
    g.restore();
  }
  const cutFace = new Path2D('M0-2.2 4.7.1 0 2.2 .6.2Z');
  const cutLip = new Path2D('M0 1.8 4.55.05 .5.25Z');
  const fissure = new Path2D('M-3-7 .6-3 -1.6-.6 2 2 .3 4 3.2 9M-1.6-.6 -4 1 -7 0');
  const fork = new Path2D('M2 2 4.6-.3 6 .5 9-2M.3 4 -3 4 -5 7');
  const workDirection = (pos,origin) => Math.sign(pos%W-origin%W) || (pos%2 ? 1 : -1);
  function drawDamage(g,pos,origin,type,fraction) {
    if (!(fraction>0)) return;
    g.save();
    const direction = workDirection(pos,origin);
    if (type==='tree') {
      g.translate((noise(pos*67+103)-.5)*3-.6-direction*2.15,treeFootY-6);
      g.scale(direction*(.33+.67*fraction),.43+.64*fraction);
      inkShape(g,cutFace,'#884421','#321f21');
      inkShape(g,cutLip,'#ffe397',null);
    } else {
      g.translate(0,12);
      const size = .26+.78*fraction;
      g.scale(direction*size,size);
      g.lineJoin = g.lineCap = 'round';
      for (const [width,color] of [[3,'#ffecbdad'],[1.65,'#201e2e']]) {
        g.lineWidth = width;
        g.strokeStyle = color;
        g.stroke(fissure);
        if (fraction>=.55) g.stroke(fork);
      }
    }
    g.restore();
  }
  function drawDust(g,t,wood) {
    g.save();
    g.globalAlpha *= .7*(1-t*t);
    for (let i=0; i<7; i++) {
      const x = (i-3)*(2.6+3*t), y = -t*(4+3*(i%3));
      const radius = (2+i%3)*(.5+1.6*t);
      inkOval(g,wood ? '#a97951' : '#746878',x,y,radius*1.35,radius);
      inkOval(g,wood ? '#eed39a' : '#d8d2c2',x,y-radius*.5,radius*1.27,radius*.81);
    }
    g.restore();
  }
  const rubble = new Path2D('M-4 1-3-2 0-4 3-2 4 1 1 3-3 3Z');
  const rubbleFacet = new Path2D('M-3-2 0-4 3-2 .4 0Z');
  function drawCollapse(g,pos,type,t) {
    const colors = mineralColors[type] ?? workDebris.stone;
    g.save();
    g.translate(pos%W*T+12,Math.floor(pos/W)*T+18);
    drawDust(g,t,false);
    g.globalAlpha *= 1-workEase(t,.45,1);
    for (let i=0; i<6; i++) {
      const drop = Math.min(1,t*(1.6+i%3*.45));
      g.save();
      g.translate((i%3-1)*(6+7*t)+(i<3?-1:1), (i<3?-10:-4)*(1-drop*drop)-4*Math.sin(drop*Math.PI)+i%3);
      g.rotate((i-2)*(.21+t));
      g.scale(1-t*.58,1-t*.58);
      inkShape(g,rubble,i%2 ? colors[0] : '#51495a');
      inkShape(g,rubbleFacet,colors[1],null);
      g.restore();
    }
    g.restore();
  }
  function drawMovingTile(g, s, activity, blend, ink, snow) {
    const { pos, origin, type } = activity;
    const tile = s.tiles[pos];
    const x = pos % W * T, y = Math.floor(pos / W) * T;
    const direction = workDirection(pos,origin);
    if (activity.pick && C.berryBush(tile)) {
      const { tug } = activity.pick;
      const ripe = blend < activity.contact || C.berriesReady(s, tile);
      berries(g, x, y, pos * 199 + s.seed, ripe, ink, snow, direction * tug);
      return;
    }
    const contacts = axeContacts(activity.strike);
    const contact = contacts.findLast(at => at <= blend) ?? contacts[0];
    const felled = type === 'tree' && tile.type !== 'tree';
    const falling = felled && blend >= contacts.at(-1);
    const at = type === 'tree' ? contact : activity.contact;
    const hit = Math.max(0, (blend-at)/(1-at));
    if (falling && tile.type==='stump') sprite(g, x, y, pos, tile, snow, ink);
    g.save();
    const pivot = type === 'tree' ? treeFootY : 20;
    g.translate(x + 12, y + pivot);
    if (falling) {
      const landing = woodLandingPhase(activity.strike);
      const fall = Math.min(1,(blend-contact)/(landing-contact));
      const settled = Math.max(0,(blend-landing)/(1-landing));
      g.globalAlpha *= 1-workEase(settled,.1,1);
      g.rotate(direction * (fall**1.67 * 1.48 - .1*Math.sin(settled*Math.PI)));
      drawTree(g, pos, activity, snow, ink);
    } else {
      const rigidity = activity.motion === 'mine' ? .16 : 1;
      const flex = Math.sin(Math.PI * hit) * rigidity;
      g.rotate(Math.sin(hit * Math.PI * 4) * (1 - hit) ** 2 * .18 * rigidity * direction);
      g.scale(1 + .07 * flex, 1 - .11 * flex);
      if (felled) drawTree(g,pos,activity,snow,ink);
      else if (C.berryBush(tile)) berries(g, -12, -20, pos * 199 + s.seed, C.berriesReady(s, tile), ink, snow);
      else sprite(g, -12, -pivot, pos, tile, snow, ink, C.crops.includes(type) ? C.cropStage(s, tile) : undefined, true);
    }
    g.restore();
  }
  function drawFishingRod(g, x, y, facing, target, progress, blend, reduced) {
    const tx = (target % W + .5) * T, ty = (Math.floor(target / W) + .58) * T;
    const angle = Math.atan2(ty - y + 5, tx - x);
    const cast = reduced ? 1 : Math.min(1, progress + blend);
    const handX = x + facing * 3, handY = y - 6;
    const tipX = handX + Math.cos(angle) * 11 * (.35 + .65 * cast);
    const tipY = handY + Math.sin(angle) * 9 - 5 * (1 - cast) - 1.5;
    const floatX = mix(tipX, tx, cast);
    const floatY = mix(tipY, ty, cast) - 8 * Math.sin(cast * Math.PI) + (reduced ? 0 : .55 * Math.sin(blend * Math.PI * 2));
    g.save();
    g.lineCap = 'round';
    g.lineWidth = 1.45;
    g.strokeStyle = '#44313a';
    g.beginPath(); g.moveTo(handX, handY); g.quadraticCurveTo(tipX, tipY - 2, tipX, tipY); g.stroke();
    g.lineWidth = .55;
    g.strokeStyle = '#c9ac73';
    g.stroke();
    inkOval(g, '#8e6344', handX, handY, 1.35, 1.1, true);
    g.strokeStyle = '#d8e6d3';
    g.beginPath(); g.moveTo(tipX, tipY);
    g.quadraticCurveTo((tipX + floatX) / 2, (tipY + floatY) / 2 + 3, floatX, floatY); g.stroke();
    inkOval(g, '#8e493c', floatX, floatY + .2, 1.25, 1.05);
    inkOval(g, '#f1dab0', floatX, floatY - .45, .8, .55);
    g.restore();
  }
  const toolShaft = new Path2D('M-3.1-.85Q3.4-.7 11-1.25L11.8.65Q5.9 1.1-2.9 1.55Q-4 1.1-3.1-.85Z');
  const toolGrain = new Path2D('M-2.6.1Q2.2.7 5.7.04m.65-.15 3.4-.3');
  const workTools = Object.fromEntries(Object.entries({
    axe: ['M8.2-1.4 11.6-2.1Q14-2.2 14.8-4.1Q16.9-.3 15.9 5.2Q13.3 4.7 10.1 3.1L8.7.55Z',
      'M14.8-4.1Q16.9-.3 15.9 5.2L14 4.7Q15.2.5 13.8-2.45Z', 'M10.9-.6l1.9-.7m-1.55 2.4 1.9-.5'],
    pick: ['M9.3-1.65Q13-4 17-2.75L19-1.55Q14.5-2.1 12.6.1Q13.2 2.9 15.4 5.65Q11.4 4.3 9.5 1Z',
      'M16.5-2.65 19-1.55 15.8-1.9ZM13.6 3.32l1.8 2.33-2.8-1.6Z', 'M11-.7l1.4-.8m-.5 2.5 1 .8'],
    hoe: ['M9-.9 11.25-1.7 12.5.4 14.9 4.6 10.1 6.05 8.9 2.6Z',
      'M10.1 6.05l4.8-1.45-.75-1.45-4.55 1.45Z', 'M10 1.2l1.4-.4'],
    hammer: ['M8.8-3.3 12.9-3.65 13.35-2.4 13.4 2.5 12.45 3.6 8.9 3.15 8.1.5Z',
      'M12.9-3.65l.45 1.25.05 4.9-.95 1.1-.35-5.8Z', 'M9.3-2.35l1.65-.23m-1.3 4.3 1.65.15'],
    chisel: ['M6-.95 12.1-1.75 16.4-.85 16 1.15 11.7 1.82 6 1.3Z',
      'M14.4-.97l2 .12-.4 2-1.85.27Z', 'M8.4.3l4.8-.5'],
    cleaver: ['M5.2-1.25 7.6-2.25 8.3-3.7 14.7-3.55 15.1 2.05 7.85 2.8 6.35.45Z',
      'M7.85 2.8l7.25-.75-.13-1.3-7.9.9Z', 'M11.5-2.3l1.5.1m.05.1v.36']
  }).map(([name, paths]) => [name, paths.map(path => new Path2D(path))]));
  function drawWorkTool(g, name, shaft) {
    const [head, bevel, scratches] = workTools[name];
    if (name === 'cleaver' || name === 'chisel') g.scale(.81, 1);
    if (shaft) {
      buildingBeam(g,-2.5,0,shaft,0,2.4);
      g.translate(shaft-11.1,0);
    } else {
      inkMaterial(g, toolShaft, '#aa7950');
      inkShape(g, toolGrain, null, '#63432d');
    }
    inkMaterial(g, head, '#778688');
    inkShape(g, bevel, '#f4f1d7', null);
    inkShape(g, scratches, null, '#414a48');
  }
  function berryPose(work, phase, seed, reduced) {
    const row = Math.sign(Math.floor(work.pos/W) - Math.floor(work.origin/W));
    const side = Math.sign(work.pos%W - work.origin%W);
    const at = work.contact;
    // Stay beside the bush between picks. Step back only after the harvest.
    const approach = work.work > 0 ? 1 : workEase(phase,.02,.36);
    const step = reduced ? 0 : approach - (work.drops ? workEase(phase,.65,.99) : 0);
    const reach = workEase(phase,.16,at) - workEase(phase,at+.05,.81);
    const bend = workEase(phase,.09,at-.04) - workEase(phase,at+.08,.89);
    const gather = workEase(phase,at,at+.09) - workEase(phase,.79,.93);
    const lean = (row < 0 ? -.08 : row ? .29 : .33)*bend;
    const drop = (row < 0 ? -.3 : row ? 2.8 : 2.1)*bend;
    // Rotate two fixed-length bones about the shoulder. The feet and torso
    // close the distance to the bush, even when it is a full row away.
    const sx = 3.6*Math.cos(lean) + 7*Math.sin(lean);
    const sy = 3.6*Math.sin(lean) - 7*Math.cos(lean) + drop;
    const upper = mix(1.94, row < 0 ? -.39 : row ? 2.13 : .64, reach);
    const forearm = mix(.29, row < 0 ? -1.42 : row ? 1.48 : -.24, reach) - .48*gather*(1-reach);
    const elbowX = sx + 3.35*Math.cos(upper), elbowY = sy + 3.35*Math.sin(upper);
    const swing = Math.sin(Math.PI*step);
    const key = work.pos * 199 + seed;
    // Approach the edge of the foliage. Leave the fruit visible above the far shoulder.
    const dx = side ? 5.7 + side*(noise(key+35)*5-2) : row < 0 ? -4.4 : 0;
    const dy = row ? (row > 0 ? 11.6 : -6.7) + noise(key+53)*5-2.5 : 0;
    return { lean, drop, tilt:.12*bend-.14*gather, gather, sx, sy, elbowX, elbowY,
      hx:elbowX+3.45*Math.cos(forearm), hy:elbowY+3.45*Math.sin(forearm),
      dx:dx*step, dy:dy*step,
      stride:Math.abs(side)*3.2*swing, depth:row*2.4*swing, lift:swing,
      tug:.15*(workEase(phase,at-.09,at)-workEase(phase,at,at+.14)) };
  }
  function fieldPose(work, phase) {
    const sow = work.motion === 'sow';
    const row = Math.sign(Math.floor(work.pos/W) - Math.floor(work.origin/W));
    const reach = workEase(phase,.06,work.contact)*(1-workEase(phase,work.contact+.06,.91));
    const gather = workEase(phase,work.contact,.72)*(1-workEase(phase,.72,1));
    const stretch = work.origin === work.pos ? 3 : row ? 2.8 : 9.7;
    const bend = row < 0 ? -.16 : sow ? .15 : .34;
    return { lean:bend*reach, tilt:.12*reach-.16*gather,
      drop:(row < 0 ? -1 : sow ? 1 : 3.1)*reach, stride:1.1*reach, depth:row*reach*3,
      hx:4.7 + stretch*reach + .9*gather, hy:-4+(sow ? -3 : row < 0 ? -12 : row ? 16 : 5)*reach-1.6*gather,
      age:phase-work.contact, gather };
  }
  function drawWorkingArm(g, c, team, pose, side, hx, hy) {
    const heavy = pose.tool === 'axe' || pose.tool === 'pick';
    // The far shoulder turns towards the handle as the hands rise together.
    const sx = pose.sx ?? (heavy && side < 0 ? Math.max(-2+7*pose.lean,hx-6.2) : side*3.6 + 7*pose.lean);
    const sy = pose.sy ?? -7 + pose.drop - (heavy ? Math.max(0,-hy-7)*.4 : 0);
    const elbowX = pose.elbowX ?? mix(sx,hx,.42) - 1.65;
    const elbowY = pose.elbowY ?? mix(sy,hy,.42) + Math.max(.65,3.8-Math.hypot(sx-hx,sy-hy)*.27);
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(sx,sy); g.lineTo(elbowX,elbowY); g.lineTo(hx,hy);
    g.strokeStyle = contour; g.lineWidth = 4.4; g.stroke();
    g.strokeStyle = armColor(c,team); g.lineWidth = 2.65; g.stroke();
    g.beginPath(); g.moveTo(elbowX,elbowY-.78); g.lineTo(hx,hy-.78);
    g.strokeStyle = '#ffdf9a8a'; g.lineWidth = .72; g.stroke();
  }
  function drawStrokeImpact(g, work, pose) {
    const { age, impactX, impactY, scrape } = pose;
    if (age < 0 || age > .48) return;
    g.save();
    g.translate(impactX-3.9*scrape,impactY);
    if (work.motion === 'wood') drawWoodImpact(g,work.strike,age);
    else {
      const mine = work.motion === 'mine', soil = work.motion === 'soil';
      const metal = mine && mineralColors[work.type];
      const colors = metal || workDebris[mine ? 'stone' : work.motion];
      workDebrisAt(g,age/.45,colors,soil ? -1 : .45);
      if (metal) drawSparks(g,age,metal);
      if (!soil && age < .17) {
        g.globalAlpha *= 1-age/.17;
        const size = work.strike === 'crit' ? 1.15 : .68;
        g.scale(size,size);
        inkShape(g,hammerImpact,metal ? metal[2] : mine ? '#e2f5fc' : '#ffe3a2',mine ? '#53636a' : '#9d592f');
      }
    }
    g.restore();
  }
  const pickedRoot = new Path2D('M-1.6-1.6Q.6-3 2.4-1.8Q3.4-.7 1.1 3.8Q-1.9 1-1.6-1.6Z');
  function drawFieldHand(g, c, work, pose) {
    const { hx, hy, age, gather } = pose;
    if (work.motion === 'sow') {
      // Each seed leaves the open palm a little later and lands in the row.
      for (let i=0;i<5;i++) {
        const t = (age-i*.035)/.31;
        if (t<0 || t>=1) continue;
        g.save();
        g.globalAlpha *= 1-workEase(t,.75,1);
        inkOval(g,'#ffe19a',7.7+(i*2.3-5)*t,-7-5*t+19*t*t,1.14,.91,true);
        g.restore();
      }
    } else if (work.pick && gather > 0) {
      g.save(); g.translate(hx,hy); g.scale(gather,gather);
      inkOval(g,'#93b74f',2.4,-3.6,1.8,.95,true);
      inkOval(g,'#dc4141',1.45,-2,1.9,1.9,true);
      inkOval(g,'#ffb486',.92,-2.61,.71,.64);
      g.restore();
    } else if (gather > 0) {
      g.save(); g.translate(hx,hy); g.scale(gather,gather);
      g.rotate(.5-gather*.9);
      const grain = work.job === 'farm' && (!work.crop || work.crop === 'grain');
      inkOval(g,grain ? '#eab760' : '#9abb58',1,-3,1.3,3,true);
      g.rotate(-.7);
      inkOval(g,grain ? '#ffe4a0' : '#64934d',0,-2.8,1.25,2.7,true);
      if (work.crop === 'roots') inkShape(g,pickedRoot,'#ed9351');
      g.restore();
    }
    inkOval(g,complexion[c.appearance.skin],hx,hy,1.8,1.55,true);
  }
  const fireShovel = new Path2D('M-5-1-3 3H4L6-2 0-3Z');
  const forgeShapes = {
    towerShield:new Path2D('M-6-4Q0-7 6-4L5 2 0 6-5 2Z'),
    warSling:new Path2D('M-7 1Q-3-7 3-3L7-2 6 2 3 3Q-3 5-7 1Z'),
    pike:new Path2D('M-8-1H-4L-2-3 8 0-2 3-4 1H-8Z'),
    greaves:new Path2D('M-7-2-5-4 5-3 7 3 2 2-4 3Z'),
    circlet:new Path2D('M-7 0Q0-5 7 0L6 3Q0-1-6 3Z'),
    staff:new Path2D('M-6-1-2-2 1-4 6 0 1 4-2 2-6 1Z'),
    surcoat:new Path2D('M-5 0-2-3H2L5 0 2 3H-2Z')
  };
  const tub = new Path2D('M-7 0Q-7 7-5 7.5Q0 10 5 7.5L7 0Z');
  const sparkColors = ['#ea6727','#ffcf69','#fff7ad'];
  function workshopPose(work,reduced) {
    const { t,heat,final } = work.station;
    if (work.motion==='steam') {
      const reach = .5+.5*Math.sin(t*Math.PI*2);
      return {lean:.08+.13*reach,tilt:-.14*reach,drop:1.2*reach,stride:reach,twoHands:true};
    }
    if (work.motion==='fire') {
      const push = reduced ? .55 : heat<.3 ? workEase(heat,.02,.23) : .74+.26*Math.cos(heat*4*Math.PI);
      return { lean:.18*push,drop:1.2*push,tilt:-.13*push,stride:push,push,twoHands:true };
    }
    const dip = final ? workEase(t,.45,quenchContact) : 0;
    const lift = reduced ? 0 : workEase(t,0,.2)-workEase(t,.2,hammerContact);
    const hit = reduced ? 0 : workEase(t,.21,hammerContact)-workEase(t,.42,.8);
    const recoil = reduced ? 0 : Math.sin(Math.PI*workEase(t,hammerContact,.55));
    return { lean:.21*hit-.13*lift+.16*dip,drop:hit+dip-.6*lift,tilt:.1*lift-.12*hit,
      stride:1.35*(lift+hit+dip),twoHands:true,dip,hit,recoil,raised:lift };
  }
  function drawKilnTool(g,c,team,pose,work) {
    const { push } = pose, { heat,final,t,reachX,reachY } = work.station;
    const pull = final ? workEase(t,.08,.36) : 0;
    const feed = push*(1-pull);
    const hx = 4+2.6*feed, hy = -4.5-1.6*feed;
    const dx = reachX-7.6, dy = 4.1-reachY;
    const length = Math.hypot(dx,dy);
    const angle = mix(.13,Math.atan2(dy,dx),feed);
    const tipX = hx+length*Math.cos(angle), tipY = hy+length*Math.sin(angle);
    const skin = complexion[c.appearance.skin];
    drawWorkingArm(g,c,team,pose,1,hx,hy);
    drawWorkingArm(g,c,team,pose,-1,hx-3,hy+1);
    buildingBeam(g,hx-4,hy+1,tipX,tipY,2.1);
    inkOval(g,skin,hx,hy,1.55,1.55,true);
    inkOval(g,skin,hx-3,hy+1,1.45,1.45,true);
    g.save();
    g.translate(tipX,tipY);
    g.rotate(-.08+.68*workEase(heat,.14,.24)-.65*workEase(heat,.24,.35));
    inkShape(g,fireShovel,'#566379');
    const ore = foundryColors[work.metal];
    for (let i=0;i<2;i++) {
      const roll = workEase(heat,.13+i*.04,.21+i*.04);
      if (roll>=1) continue;
      g.save();
      g.translate(-2+i*4+roll*4,-2.8+roll*2);
      g.scale(.64,.69);
      inkShape(g,rubble,ore[0]);
      inkShape(g,rubbleFacet,ore[1],null);
      g.restore();
    }
    g.restore();
  }
  function drawTongs(g,hx,hy,x,y) {
    const length = Math.hypot(x-hx,y-hy);
    g.save();
    g.translate(hx,hy);
    g.rotate(Math.atan2(y-hy,x-hx));
    g.lineCap = g.lineJoin = 'round';
    for (const sign of [-1,1]) {
      g.beginPath();
      g.moveTo(-2,sign*1.35);
      g.lineTo(length*.57,0);
      g.lineTo(length-2,-sign*2.35);
      g.lineTo(length,-sign*1.6);
      g.lineWidth=2.4; g.strokeStyle=contour; g.stroke();
      g.lineWidth=1.08; g.strokeStyle='#a5bacc'; g.stroke();
    }
    inkOval(g,'#ffd583',length*.57,0,1.08,1.08,true);
    g.restore();
  }
  function drawSmith(g,c,team,pose,work,cx,cy,reduced) {
    const { small,vertical,heat,t,final,approach,reachX,reachY } = work.station;
    const { dip,raised,hit,recoil } = pose;
    const skin = complexion[c.appearance.skin];
    const face = tableTopY-(story() && (small || vertical) ? 9.5 : 12);
    const top = cy+face;
    const bucketX = cx+work.station.bathX, bucketY = cy+work.station.bathY;
    const cool = final ? workEase(t,quenchContact,gearRelease) : 0;
    const age = t-hammerContact;
    const gripX = 3.25+dip*1.7, gripY = -4.4+3*dip;
    drawWorkingArm(g,c,team,{...pose,sx:-1.6},-1,gripX,gripY);
    inkOval(g,skin,gripX,gripY,1.65,1.65,true);
    if (!final || t<gearRelease) {
      const x = mix(mix(12,cx,approach),bucketX,dip);
      const y = mix(mix(-7,top,approach),bucketY,dip)-Math.sin(dip*Math.PI)*4;
      const shape = forgeShapes[C.equipment[work.gear]?.family==='staff' ? 'staff' : work.gear] ?? ingot;
      const size = .64+.36*heat;
      drawTongs(g,gripX,gripY,x-4.8*size,y);
      g.save();
      g.translate(x,y);
      lampGlow(g,0,0,13,(.36+hit*.27)*(1-cool));
      g.scale(size,1-.28*heat);
      if (heat<.45) hotIngot(g,work.metal,0);
      else {
        inkShape(g,shape,cool>.58 ? foundryColors[work.metal][0] : '#f97229');
        g.scale(.84,.5);
        inkShape(g,shape,cool>.58 ? foundryColors[work.metal][1] : '#fff19b',null);
      }
      g.restore();
    }
    if (final && t>=quenchContact && !reduced) {
      const steam = (t-quenchContact)/(1-quenchContact);
      g.save();
      g.translate(bucketX,bucketY);
      g.globalAlpha *= 1-steam*steam;
      inkOval(g,'#aefff5',0,1.6,6.6,1.1);
      for (let i=-1;i<=1;i++) {
        g.save();
        g.translate(i*(3+steam*4),-steam*(i ? 10 : 16));
        g.scale(1+steam,.35+steam);
        inkShape(g,steamCurl,null,'#fff6dd');
        g.restore();
      }
      g.restore();
    }
    // Aim the flat face of the hammer at the blank, including on a rotated bench.
    const strikeY = reachY<0 ? -6.2 : -11.2;
    const hx = 6.4+1.6*hit+.6*raised-.45*recoil, hy = -5.7-7.1*raised+(strikeY+5.7)*hit-recoil;
    const dx = reachX-8, dy = face-1-reachY-strikeY;
    const length = Math.hypot(dx,dy);
    const impact = Math.atan2(dy,dx)-Math.asin(3.4/length);
    const rest = reachY<0 ? -.38 : -1.38;
    const angle = mix(mix(rest,-1.75,raised),impact,hit)-recoil*.23;
    drawWorkingArm(g,c,team,{...pose,sy:-7.5-1.4*raised},1,hx,hy);
    g.save();
    g.translate(hx,hy);
    g.rotate(angle);
    drawWorkTool(g,'hammer',Math.sqrt(length*length-3.4*3.4));
    g.restore();
    inkOval(g,skin,hx,hy,1.65,1.65,true);
    if (!reduced && age>=0 && age<.29) {
      g.save();
      g.translate(cx,top);
      drawSparks(g,age,sparkColors);
      g.restore();
    }
  }
  function drawWorkPose(g,c,x,y,facing,work,pose,team,reduced) {
    const { hx, hy, angle, twoHands, tool } = pose;
    g.save();
    g.translate(x,y); g.scale(facing,1);
    if (work.station) {
      const cx = (work.station.x-x)*facing, cy = work.station.y-y;
      if (work.motion==='fire') drawKilnTool(g,c,team,pose,work);
      else if (work.motion==='steam') drawCook(g,c,team,pose,work,cx,cy);
      else drawSmith(g,c,team,pose,work,cx,cy,reduced);
    } else if (!tool) {
      drawWorkingArm(g,c,team,pose,1,hx,hy);
      drawFieldHand(g,c,work,pose);
    } else {
      const grip = twoHands ? 1.65 : 0;
      const dx = grip*Math.cos(angle), dy = grip*Math.sin(angle);
      drawWorkingArm(g,c,team,pose,1,hx+dx,hy+dy);
      if (twoHands) drawWorkingArm(g,c,team,pose,-1,hx-dx,hy-dy);
      g.save();
      g.translate(hx,hy); g.rotate(angle);
      drawWorkTool(g,tool);
      const skin = complexion[c.appearance.skin];
      inkOval(g,skin,-grip,0,1.58,1.53,true);
      if (twoHands) inkOval(g,skin,grip,0,1.44,1.46,true);
      g.restore();
      drawStrokeImpact(g,work,pose);
    }
    g.restore();
  }
  function workTool(g, c, x, y, swing, facing, activity, blend, reduced, team) {
    const task = c.task;
    if (!activity && (!task || task.path.length)) return;
    const job = activity?.job ?? task.job;
    if (activity?.motion === 'block' || activity?.motion === 'steam') {
      // The board and pot carry the moving tools. Keep hands in time with them.
      const chopping = activity.motion === 'block';
      const t = reduced ? .26 : blend;
      const reach = chopping ? Math.max(0, Math.sin(Math.PI * (t - .28) * 2)) : .5 + Math.sin(2 * Math.PI * t)*.5;
      g.save();
      g.translate(x, y); g.scale(facing, 1);
      const handX = 5.2 + reach*2.7;
      const handY = -7 - (chopping ? (1-reach)*4.2 : 2+Math.cos(2*Math.PI*t)*1.5);
      g.beginPath(); g.moveTo(3,-4); g.quadraticCurveTo(6,-2,handX,handY);
      g.lineCap='round';
      g.lineWidth=4.4; g.strokeStyle=contour; g.stroke();
      g.lineWidth=2.3; g.strokeStyle=armColor(c,team); g.stroke();
      inkOval(g,complexion[c.appearance.skin],handX,handY,1.8,1.78,true);
      g.restore();
      return;
    }
    if (job === 'clean') {
      g.save();
      g.translate(x + facing * 5, y - 4);
      g.scale(facing,1);
      g.rotate(-.27 + (activity && !reduced ? .52*Math.cos(2*Math.PI*blend) : 0));
      inkShape(g,roundedPath(-.86,-8,1.72,13,.8),'#ce9654');
      inkShape(g,broom,'#efc477');
      rect(g,'#9b682d',-1.9,4,3.8,1.2);
      inkOval(g,complexion[c.appearance.skin],-.4,0,1.65,1.53,true);
      g.restore();
      return;
    }
    if (job === 'firefight') {
      g.save();
      g.translate(x + facing * 6, y - 2 - (activity ? swing * 3 : 0));
      g.rotate(activity && !reduced ? facing * (.15 + swing * .38) : 0);
      inkShape(g, pailHandle, null, '#b8aa89');
      inkMaterial(g, milkPail, '#a78b63');
      inkOval(g, '#86aead', 0, -2, 4.9, 1.5, true);
      g.restore();
      return;
    }
    if (job === 'fish') {
      drawFishingRod(g, x, y, facing, activity?.pos ?? task.pos, activity?.work ?? task?.work ?? 0, blend, reduced);
      return;
    }
    if (job === 'research') {
      g.save();
      g.translate(x + facing * 5, y - 4);
      g.rotate((swing * .55 - .17) * facing);
      inkShape(g, researchNote, '#edd8ab');
      rect(g, '#977b57', -1.6, -.2, 3.2, .65);
      g.restore();
      return;
    }
    const branch = activity?.craft ?? Colony.workType(job, task?.project);
    const butchering = job === 'butcher' && (!!activity || task?.source === undefined);
    const tool = butchering ? 'cleaver' : branch === 'wood' ? 'axe' : branch === 'mine' ? 'pick' :
      job === 'build' && branch === 'farm' ? 'hoe' : job === 'cutStone' ? 'chisel' : ['makeGear', 'build'].includes(job) ? 'hammer' : null;
    if (!tool) return;
    g.save();
    g.translate(x + facing * 3, y - 6);
    g.scale(facing, 1);
    if (tool !== 'cleaver' && tool !== 'chisel') g.translate(2,1);
    g.rotate(-.48 - swing * 1.12);
    drawWorkTool(g, tool);
    inkOval(g, complexion[c.appearance.skin], .2, 0, 1.42, 1.35, true);
    g.restore();
  }
  const sparks = { hit: '#f1c591', doubleHit: '#f2d18c', crit: '#ffad69', fell: '#ffe1a0', bonus: '#ffd483',
    wood: '#bd9466', bowl: '#fff0bc', twoBowls: '#ffdc9d', ingredient: '#f5ca9d', aroma: '#efb18e',
    harvest: '#cde48e', irrigate: '#a3d8df', hammer: '#e8be89', barricade: '#f2ce8c', stone: '#d9d1b7', heal: '#b4e9cd', delivery: '#b3e4bb',
    windup: '#ffd290', meleeHit: '#fff3bf', counter: '#ff957e' };
  const bundleShape = roundedPath(-5, -4, 10.5, 6, 1.7);
  const bundleTie = new Path2D('M-1-4Q-2-1-1 2M-5-1Q0-2 5-1');
  const logBundle = new Path2D('M-7-1-4-5 5-5 7-2 5 0 7 2 4 4H-6L-7 2-4 1Z');
  const logEnds = new Path2D('M-3-4Q-6-2-3 0M-4 2Q-3 0-1 2M-2-2H5M0 2H5');
  const medicineMark = new Path2D('M0-3V2M-2-1H2');
  const mealBowl = new Path2D('M-7-1H7Q6 5 0 5T-7-1Z');
  const berryBasket = new Path2D('M-6-1H6L4 5H-4Z');
  const meatCut = new Path2D('M-7 .5Q-7-4-2-5Q.5-5.8 2-3.8Q4-2 6-2Q8-1 6.6 1.5L3.7 4.1Q.8 5.4-3 4Q-6.5 3.3-7 .5Z');
  const meatMarbling = new Path2D('M-5 .6Q-4.8-1.2-2.2-1.8Q-.9-2.4 .2-.7Q1.4 .9 3.9 .2');
  const milkPail = new Path2D('M-5-2L-3.8 4Q0 5.2 3.8 4L5-2Z');
  const pailHandle = new Path2D('M-4.4-2Q-4.2-8 0-8Q4.2-8 4.4-2');
  const cargoIllustrations = Object.fromEntries(Object.entries({
    stone: [
      ['#92958c', 'M-9 2-7-2-4-3-1-1 0-4 4-5 7-2 9 .5 7 4-7 4Z'],
      ['#c5c6b0', 'M-7.5.5-6-1.6-4-2.2-1.6-.4-4.8 1ZM.2-1.4 1.5-3.5 4-4 6.4-1.7 3.8-.9Z'],
      [null, 'M-1.3-.6.7 1.3-.5 3.5M4-.5 6 2 8.3 1', '#605f56'],
    ],
    copperOre: [
      ['#985e43', 'M-9 2-8-2-4-2.7-3-6 .1-7 2.8-4.2 6-4.6 8.8-1 8 2.4 3.3 4.4-5.8 4.6Z'],
      ['#df9f70', 'M-7.8-.5-4-1.6-2.4-5.4 0-6 1.7-3.5-1.5-.2-5.5 1ZM1.6 1.7 4-3.2 5.7-3.5 7.5-1.1 6.4 1Z'],
      ['#7aa494', 'M-6 1.2-3.7.7-1.8 2.6-4.3 3.4ZM4.4 1.7 7.1.9 6.2 2.8 3.5 3.7Z'],
    ],
    ironOre: [
      ['#5e7886', 'M-8.8 2.8-5.2-3.8-2.2-4.2-.9-1 2.3-8 5.5-7.2 6.6-4 5.7-.5 8.8-1.7 9 2 5.2 4.3-5.6 4.5Z'],
      ['#b2c8ca', 'M-7 2-4.8-2.9-2.8-3.3-4.1 1.5ZM-.6 2.2 2.8-7 4.6-6.5 2.7.7ZM5.7 2.5 8.1-.6 8.3 1.6Z'],
      [null, 'M-1.1 0-2.9 3.4M5.7-1 3.5 3.3', '#3e5460'],
    ],
    copper: [
      ['#9e563f', 'M-9 1Q-9-1-6-2L-2-2.2-2-4.6Q-2-6 .6-6.4L6.5-6.7Q9-6.4 9-4V-1.3L5.5.3 7 1.3 6.2 4-7.6 4.7Q-9 4.5-9 1Z'],
      ['#d99563', 'M-1.3-4.7Q-1.1-5.8 1-5.8L6.5-6.1Q8.3-6 8.3-4.2L2.3-2.5ZM-8.2 1-5.6-1.2.4-.9 2 .55 5.8 1.4-5.2 2.8Z'],
      [null, 'M-8 1-5.2 2.8 6.3 1.5M2.3-2.6 2.1-.3', '#683f32'],
      [null, 'M-5.5.05-1.4-.4M1.9-4.7 6.7-5.2', '#f3bd8b'],
    ],
    iron: [
      ['#5e7580', 'M-9 1.3-6.7-2.1-2.6-2.2 0-6.6 6.7-7.2 9-4.5 8.7-1.5 5.8-.5 8 1.2 6.9 4-7.8 4.8Z'],
      ['#adc4c9', 'M-1.3-2.9.4-5.9 6.4-6.5 8.2-4.5 2.3-3ZM-8.1 1.2-6.3-1.5-1.7-1.7-.8.5 4.9.3 6.9 1.6-5.8 2.6Z'],
      [null, 'M-8.1 1.2-5.8 2.6 7.1 1.5M2.3-3 2.7-.5', '#3c5059'],
      [null, 'M1.1-5.3 5.9-5.8M-5.9-.5-2.6-.7', '#d2ded9'],
    ],
    blocks: [
      ['#9c8b73', 'M-9-2-5-4.7-4-7.1 4.5-7.5 8.5-5 8.6 1.6 4.1 4.5-5.9 5-9 2.9Z'],
      ['#d8cbb1', 'M-8.4-1.8-4.4-4 1.8-3.9-1.8-1.2ZM-3.4-6.7 4.2-7 7.7-5 3.8-3.2Z'],
      [null, 'M-8.4-1.8-1.8-1.2 2.2-3.8M-1.8-1.2-1.7 4.5M3.8-3.2 7.9-5.1M3.8-3.2 4 4.1', '#625a4e'],
    ],
    grain: [
      ['#b79259', 'M-8 3Q-9 .7-5.5-3L-4.1-5.5-5.5-7 4.6-7.7 3.8-5.5 5.4-4Q8-1.8 8.5 2.5Q7.8 5-4.8 4.6Z'],
      ['#e5c27c', 'M-6 2Q-6.8.8-4-2.5L-2.6-4.6 2.8-4.6 4.2-3 2.4-2.6 1.1.1-2.2 1.7Z'],
      [null, 'M-4.2-5.6 4.1-5.8m-1 3.2-3.5 5M1 .5-.9-.05M1.9-.6 1.6-2M.4 1.6 2.5 1.1', '#71573e'],
    ],
    greens: [
      ['#6c8c57', 'M-1 4Q-9 3-9-3Q-6-3-3-.9Q-6-5-2-7.5Q.5-7.2 1.6-3.5Q4-8 7-6Q8-2.9 5.6-1.6Q9-2 8.7.9Q5.5 3.2 1.8 3.2L.3 5Z'],
      ['#b3c480', 'M-6.9-1.6Q-3.8-.4-1.3 2Q-5.8 1.1-6.9-1.6ZM-1.9-6.2Q.5-5 .55 1Q-2.8-2.8-1.9-6.2ZM5.9-5.5Q6.5-1.7 1.6 1.2Z'],
      [null, 'M-1.1 3.9 2.5 3M-5.3-.3-1.2 2.1M5-3.6 1.6 1.5', '#4b6348'],
    ],
    roots: [
      ['#738f58', 'M-6 1Q-9-1-9-5.5L-6.3-3.5Q-7-6-5.8-7.5Q-3.5-7.6-3.3-3L-2.4-6.3Q-.4-5.6-1.6-2.8Q.9-4.6 3-4.1L1.7-1.7-3.1 1.4Z'],
      ['#c58054', 'M-7.2 1Q-6.9-3-3-2.6Q.3-.8 2.2 4.5L-.1 4.8-3.6 3.4Z', '#614331'],
      ['#d39768', 'M-2.2-.6Q-.5-3.9 2.7-3.6Q5.1-2.2 8.8 2.8L6.5 2.9 3.1 1.9Z', '#614331'],
      [null, 'M-.7-.5.9-1.2M3.2 1 4.4.3M-5 1.4-3.6.7', '#e6b487'],
    ],
  }).map(([key, pieces]) => [key, pieces.map(([fill, shape, outline]) => [fill, new Path2D(shape), outline])]));
  const pikeTip = new Path2D('M-2-2.4L4 0-2 2.4-1 0Z');
  const slingCords = new Path2D('M-6 2Q-4-6 4-3M-6 2Q-2 4 3 0');
  const slingPocket = new Path2D('M2-3Q5-5 7-2L6 .5Q3 1 2-3Z');
  const healerStaff = new Path2D('M-11 .2-9.5-1.05 5.2-1.2 6.7-3.9 9.5-4.15 11.6-1.75 11.35 1.7 7.8 3.05 5 1.2-10.6 1.05Z');
  const staffGem = new Path2D('M6.85-.85 8.45-2.6 10-1.55 9.7.7 8.1 1.25Z');
  const towerRim = new Path2D('M-5.8-6Q0-9 5.8-6L5 3Q4 6 0 8Q-4 6-5 3Z');
  const towerFace = new Path2D('M-4.1-4.7Q0-6.7 4.1-4.7L3.4 2Q3 4 0 6Q-3 4-3.4 2Z');
  const sunCrown = new Path2D('M4-1L6-5 7-3 10-5 10-2 13 0 10 1 10 4 7 2 6 4 4 1Z');
  function gearMark(g, kind, x, y, size = 1, angle = -.52) {
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    const slot = C.equipment[kind]?.slot;
    if (slot === 'legs') {
      g.scale(1.37, 1.37); g.translate(-3.3,-2);
      illustration.apparel(g, kind); g.translate(5.1,0); illustration.apparel(g, kind);
    } else if (slot === 'head' || slot === 'torso') {
      g.translate(0, slot === 'head' ? 5 : 3);
      illustration.apparel(g, kind);
    } else if (kind === 'towerShield') {
      inkMaterial(g,towerRim,'#afc1d3');
      inkShape(g,towerFace,'#325977');
      inkShape(g,shieldRivet,'#ffd680','#8a562c');
      inkOval(g,'#ffe5ac',0,2,1.15,1.15,true);
    } else if (kind === 'buckler') {
      inkOval(g, '#d1a775', 0, 0, 5.5, 5, true);
      inkOval(g, '#4e7880', 0, 0, 4.1, 3.8);
      inkOval(g, '#c0d7cf', 0, -.4, 1.7, 1.55, true);
      inkOval(g, '#f2db9e', -3.5, -2.4, .5, .5);
      inkOval(g, '#f2db9e', 3.6, 2.35, .5, .5);
    } else if (kind === 'sling' || kind==='warSling') {
      g.rotate(angle);
      inkShape(g, slingCords, null, kind==='warSling' ? '#e37a49' : '#d7b181');
      inkShape(g, slingPocket, kind==='warSling' ? '#718fae' : '#79503c');
      inkOval(g, '#c6cfc5', 4.7, -2.3, 1.3, 1.05, true);
    } else if (kind === 'staff' || C.equipment[kind]?.family==='staff') {
      g.rotate(angle);
      inkMaterial(g, healerStaff, kind==='willowStaff' ? '#97683b' : '#bd8547');
      if (kind==='sunStaff') inkShape(g,sunCrown,'#ffc056');
      inkShape(g, staffGem, kind==='willowStaff' ? '#a4cd77' : '#77ffdc', '#215768');
    } else {
      g.rotate(angle);
      rect(g, inkEdge, -8, -1.3, 14, 2.6);
      rect(g, '#b48b5b', -7.5, -.5, 12, 1);
      g.translate(4.5, 0);
      inkShape(g, pikeTip, '#c0d7cf');
    }
    g.restore();
  }
  function itemArt(kind) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 72;
    canvas.className = 'equipment-icon';
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    g.setTransform(3.35, 0, 0, 3.35, 36, 36);
    gearMark(g, kind, 0, 0, C.equipment[kind]?.role==='heal' ? .85 : kind==='pike' ? .94 : 1.17);
    return canvas;
  }
  function outfitPreview(c, weather, team = C.neutralColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 192; canvas.height = 240;
    canvas.className = 'outfit-preview';
    canvas.setAttribute('aria-hidden','true');
    const g = canvas.getContext('2d');
    g.setTransform(5.8, 0, 0, 5.8, 88, 192);
    drawSettler(g, c, 0, 0, 0, 1, false, false, 0, false, wardrobeLayer(weather), true, {team});
    if (c.gear) gearMark(g, c.gear, 7, -4, .94, -1.16);
    return canvas;
  }
  const fallenCoat = new Path2D('M-8-2Q-1-5 4-3L7-1 5 3Q2 5-6 3L-9 1Z');
  const fallenLining = new Path2D('M-6.75.75Q-3.1-1 1-1.6l.45 1.65-3.1.55-3.9 1.6Z');
  const skull = new Path2D('M-2 2Q-4 1.5-4-.8C-4-5.3 4-5.3 4-.8Q4 1.5 2 2L1.8 3.8H-1.8Z');
  function drawDeathBadge(g) {
    g.save();
    g.translate(0,-8);
    inkOval(g,'#392b3e',0,0,5.2,5.2,true);
    inkShape(g,skull,'#fff0cc',null);
    for (const x of [-1.6,1.6]) inkOval(g,'#302333',x,-.4,1.05,1.2);
    rect(g,'#302333',-.45,2,.9,2);
    g.restore();
  }
  function drawSettlerBody(g, person, carried = false, layer = 'coat', team) {
    const { appearance, body } = person;
    const clothed = body ? body.apparel ? !!body.apparel.torso : body.clothed : hasCoat(person);
    const outfit = outfitFor(person);
    const gear = body ? body.gear : person.gear;
    if (!carried) objectShadow(g, -.5, 3, 10, 3.2);
    g.save();
    g.scale(person.facing === -1 ? -1 : 1, 1);
    g.rotate(-.13);
    inkMaterial(g, fallenCoat, clothed ? team ?? outfit[layer] : complexion[appearance.skin]);
    if (!clothed) {
      g.save();
      g.clip(fallenCoat);
      rect(g, team ?? C.neutralColor, -7, -5, 4.5, 10);
      if (person.id%2 === 0) rect(g,team ?? C.neutralColor,.5,-5,3,10);
      g.restore();
    }
    if (clothed) inkShape(g, fallenLining, layer === 'winter' ? '#c6b499' : outfit.cloth, null);
    inkShape(g, sleepSeam, null, clothed ? accents[appearance.accent] : '#8d8476');
    if (gear) gearMark(g, gear, -2, 0, .47, .18);
    g.translate(6.4, -.4);
    g.rotate(Math.PI / 2);
    g.scale(.7, .7);
    if (story()) drawCrewHead(g,person,true,'resting');
    else drawSettlerHead(g, appearance, 0, true);
    const hat = (body ?? person).apparel?.head;
    if (hat) illustration.apparel(g, hat.kind);
    g.restore();
  }
  const provisionCrate = new Path2D('M-8-2-5-6 4-6.6 8-4 7 4-4 6-8 2Z');
  const provisionSlats = new Path2D('M-4-2 8-4M-4 1 7 0M-4-2-3.8 6M-6-3l2-1M-2.7 3.2 4 1.8M3-3.2l-.2 7.7');
  const medicineSatchel = new Path2D('M-7.5 1-6.8-3 0-5.8 6-4 7.5-.3 5.5 4.4-3.6 4.6-6.6 3Z');
  const medicineFold = new Path2D('M-6.8-3Q-3-.8-3 3.7m6.8-7.5q1 2.8 1.6 6.2m-11.2.5 1.6.4');
  const foldedCoat = new Path2D('M-8.6.85-6.6-3.8 1.3-6.3 7.7-3.8 8.5 1.7 4.7 4.6-5.6 4.2Z');
  const foldedLining = new Path2D('M-8.1.7Q-2.6.5 1.8-2.2L7.8-.9 7.5 1.7 4.1 3.9-5.6 3.65Z');
  const foldedCollar = new Path2D('M-5.5-3.1-.65-5.35 3.25-4.35.5-2.2-.9-.45-2.75-2.1Z');
  const foldedStrap = new Path2D('M-1.8-5.4.4-6.1 2.4-3.3 1.9 3.9.4 4.5-1.1 1.8-.5-2.4Z');
  function drawCargo(g, s, item, x, y, count, ink, held = false) {
    g.save();
    g.translate(x, y);
    const cargoArt = cargoIllustrations[item.key];
    const carcass = C.carcasses[item.key];
    const gear = C.equipmentItems[item.key];
    const person = C.bodyOwner(s, item.key);
    if (story() && count && !person) g.translate(0, -1.6);
    if (person) {
      drawSettlerBody(g, person, false, wardrobeLayer(s.weather), s.color);
      if (count) drawDeathBadge(g);
    } else if (gear) {
      if (!held) objectShadow(g, 0, 3.8, 7.5, 2);
      gearMark(g, gear, 0, 0);
    } else if (carcass) {
      if (!held) inkOval(g, '#25282166', 0, 2, 8, 2);
      g.save(); g.rotate(Math.PI - .13); g.scale(.62, .57);
      animalShape(g, carcass.kind, 0, ink, held);
      g.restore();
    } else if (item.key === 'food') {
      if (!held) objectShadow(g, 0, 4, 8, 2.3);
      inkMaterial(g, provisionCrate, story() ? illustration.ramp(g,-6,-3,9,7,'#ffcb74','#c27335','#864335') : '#b78c5c');
      inkShape(g, provisionSlats, null, '#664c3a');
      inkOval(g, '#d4a84e', -1, -6.2, 2.5, 1.8, true);
      inkOval(g, '#9cc956', 3.5, -6.5, 2, 1.6, true);
      if (story()) {
        inkOval(g,'#f96138',-4.8,-5.1,2.2,2.1,true);
        inkOval(g,'#ffe38b',-5.3,-5.96,.98,.59);
        inkOval(g,'#68973d',-3.85,-7.5,1.56,.84);
      }
    } else if (item.key === 'meds') {
      if (!held) objectShadow(g, 0, 4, 8, 2.3);
      inkMaterial(g, medicineSatchel, '#eadcbe');
      inkShape(g, medicineFold, null, '#a08a6b');
      inkShape(g, medicineMark, null, '#d3363c');
    } else if (item.key === 'clothing') {
      if (!held) objectShadow(g, 0, 4, 8, 2.4);
      inkMaterial(g, foldedCoat, '#776476');
      inkShape(g, foldedLining, '#c0a184', '#655144');
      inkShape(g, foldedCollar, '#b29b8d', '#655144');
      inkShape(g, foldedStrap, '#725138', '#49372f');
      inkOval(g, '#d2ad71', .65, .05, 1.2, .85, true);
    } else if (Object.hasOwn(C.meats, item.key)) {
      if (!held) inkOval(g, '#25282165', 0, 3.2, 7.8, 2);
      inkShape(g, meatCut, '#ad5e4b');
      inkShape(g, meatMarbling, null, '#eed1aa');
    } else if (item.key === 'jerky') {
      for (const offset of [-4, 0, 4]) {
        g.save(); g.translate(offset, -1); g.scale(.65, .6); g.rotate(.5);
        inkShape(g, jerkyStrip, offset ? '#a26347' : '#c08155');
        g.restore();
      }
    } else if (item.key === 'berries') {
      for (const [dx, dy] of [[-4, -1], [-1, -3], [2, -3], [4, -1]]) inkOval(g, '#b85c68', dx, dy, 1.8, 1.6, true);
      inkShape(g, berryBasket, '#b6905e');
      rect(g, '#e0bc81', -4, 1, 8, .9);
    } else if (item.key === 'meal') {
      inkShape(g, mealBowl, '#ae6747');
      inkOval(g, '#f0cb80', 0, -1.5, 6.7, 2.7);
      inkOval(g, '#6d894a', -1.5, -2, 1.1, .6);
      inkOval(g, '#cc7847', 2, -1, 1, .65);
    } else if (item.key === 'milk') {
      inkShape(g, pailHandle, null, '#b8aa89');
      inkShape(g, milkPail, '#a78b63');
      inkOval(g, '#ebe5c9', 0, -2, 4.9, 1.5, true);
    } else if (item.key === 'wood') {
      if (!held) objectShadow(g, 0, 4, 8, 2.3);
      inkMaterial(g, logBundle, story() ? illustration.ramp(g,-4,-5,2,9,'#e69740','#b5642d','#743333') : '#a5704e');
      inkShape(g, logEnds, null, '#6d4937');
      for (const [px, py] of [[4,-2], [4,2], [-.2,.1]]) {
        inkOval(g, '#f7be6d', px, py, 2.06, 1.65, true);
        inkOval(g, '#9d6e4a', px, py, .6, .48);
      }
    } else if (cargoArt) {
      if (!held) objectShadow(g, 0, 4, 8, 2.3);
      for (const [i, [fill, shape, outline]] of cargoArt.entries()) {
        if (i === 0) inkMaterial(g, shape, fill);
        else inkShape(g, shape, fill, outline ?? null);
      }
    } else {
      inkShape(g, bundleShape, '#b8a080');
      inkShape(g, bundleTie, null, '#675348');
    }
    if (item.urgent) inkOval(g, '#f7d58e', 5, -6, 1.2, 1.3, true);
    if (count && !person) {
      g.font = 'bold 7px system-ui'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.lineWidth = 1.85; g.strokeStyle = '#211813'; g.fillStyle = '#f6e5c7';
      const label = String(item.amount);
      if (story()) illustration.pack(g, item.key, label);
      else { g.strokeText(label, 0, 9); g.fillText(label, 0, 9); }
    }
    g.restore();
  }
  const pickupAt = .32;
  // A builder can start swinging in the same tick as the last delivery.
  const deliveryContact = transfer => transfer === 'site' ? .16 : 1-pickupAt;
  function cargoFrame(s, seats, activities, phase) {
    const loads = new Map(), piles = seats.flatMap(seat => [...seat.piles, ...seat.stacks]);
    for (const seat of seats) for (const c of seat.colonists) {
      if (c.task?.job !== 'install' || !c.task.moving || c.dead) continue;
      const pos = c.task.pos, tile = s.tiles[pos];
      loads.set(c.id,{ item:{ type:tile.type, rotation:tile.rotation ?? 0, cells:C.buildingCells(s,pos) }, held:true });
    }
    if (phase>=1) return { loads, piles };
    for (const activity of activities) {
      // Only remove the new portions. The cook may have topped up a pile
      // which already held dishes, or filled two piles with one batch.
      if (activity.servings && phase<serveContact) for (const serving of activity.servings) {
        const i = piles.findIndex(p=>p.pos===serving.pos && p.key==='meal');
        if (i<0) continue;
        const amount = piles[i].amount-serving.amount;
        if (amount>0) piles[i]={...piles[i],amount};
        else piles.splice(i,1);
      }
      if (!activity.transfer) continue;
      const { actor, item, pos, job, transfer } = activity;
      const lift = job === 'haul';
      const previous = loads.get(actor);
      // A backhaul picks up a second load just after setting down the first.
      const backhaul = lift && previous?.placing;
      const at = lift ? (backhaul ? .79 : pickupAt) : deliveryContact(transfer);
      const held = lift ? phase>=at : phase<at;
      if (phase<at && (transfer==='pile' || transfer==='stack')) {
        const index = piles.findIndex(pile => pile.pos===pos && pile.key===item.key);
        const pile = piles[index];
        const amount = (pile?.amount ?? 0) + (lift ? item.amount : -item.amount);
        if (index<0 && amount>0) piles.push({ ...item, pos });
        else if (index>=0 && amount<=0) piles.splice(index,1);
        else if (index>=0) piles[index] = { ...pile, amount };
      }
      if (backhaul && phase<.7 || lift && previous?.lifting) continue;
      const release = transfer==='site' ? .23 : 1;
      if (!lift && phase>=release) continue;
      const time = lift ? (phase-at)/(1-at) : (at-phase)/at;
      const height = workEase(time,0,.8);
      const bend = held ? 1-height : lift ? workEase(phase,backhaul ? .7 : 0,at) : 1-workEase(phase,at,release);
      const aim = item.cells?.reduce((near,cell) =>
        C.distance(activity.origin,cell)<C.distance(activity.origin,near) ? cell : near, pos) ?? pos;
      loads.set(actor,{ item, held, height, bend, lifting:lift, placing:!lift,
        pos:aim, site:transfer==='site' && held ? pos : undefined });
    }
    return { loads, piles };
  }
  const basketHandle = new Path2D('M-5 0Q-5-9 0-9Q5-9 5 0');
  const basketLight = new Path2D('M-5 0Q-5-7-2-8');
  const basketWeave = new Path2D('M-5 1H5M-4.5 3H4.5M-3-.5L-2 4M2-.5L1.5 4');
  const basketKeys = new Set(['berries','grain','greens','roots']);
  const heavyKeys = new Set(['stone','blocks','copperOre','ironOre','iron','copper']);
  function harvestBasket(g,s,item,ink) {
    g.save();
    g.scale(.75,.75);
    drawCargo(g,s,item,0,-1,false,ink,true);
    g.restore();
    inkMaterial(g,berryBasket,'#bf8146');
    inkShape(g,basketWeave,null,'#75462e');
    rect(g,'#ffcb71',-5.3,-1,10.6,1.1);
    inkShape(g,basketHandle,null,'#523321');
    inkShape(g,basketLight,null,'#f1bb66');
  }
  function shoulderTimber(g,amount) {
    for (const [x,y] of (amount>1 ? [[-1,-1.7],[1,1.65]] : [[0,0]])) {
      buildingBeam(g,x-10,y,x+9,y,3.8);
      inkOval(g,'#ffca78',x+9,y,1.85,1.9,true);
      inkOval(g,'#a25c32',x+9,y,.74,.85);
    }
    if (amount>1) {
      rect(g,'#50342c',-4,-3.6,2.4,7.2);
      rect(g,'#ffcd89',-3.5,-3.4,.84,6.8);
    }
  }
  // Solve the elbow from the shoulder and grip. A passing load can be
  // farther away than the arm reaches, especially on a multi-cell bench.
  function carrierArm(g,c,team,side,lean,drop,gripX,gripY) {
    const sx = side*4*Math.cos(lean)+7*Math.sin(lean);
    const sy = side*4*Math.sin(lean)-7*Math.cos(lean)+drop;
    const dx = gripX-sx, dy = gripY-sy, distance = Math.max(.001,Math.hypot(dx,dy));
    const span = Math.min(7,distance), ux = dx/distance, uy = dy/distance;
    const curve = Math.sqrt(3.6**2-(span/2)**2)*(side<0 ? -1 : 1);
    const elbowX = sx+ux*span/2-uy*curve, elbowY = sy+uy*span/2+ux*curve;
    const hx = sx+ux*span, hy = sy+uy*span;
    drawWorkingArm(g,c,team,{sx,sy,elbowX,elbowY},side,hx,hy);
    return [hx,hy];
  }
  function drawCarrier(g,s,c,x,y,facing,frame,motion,load,layer,team,ink) {
    const { item, held=true, height=1, bend=0, pos=c.pos } = load;
    const { key, cells } = item;
    const timber = key==='wood', basket = basketKeys.has(key), animal = C.carcasses[key];
    const drag = animal && animal.kind!=='rabbit';
    const heavy = cells || heavyKeys.has(key) || timber || drag || key==='food';
    const cycle = heavy ? frame*1.5 : frame;
    const swing = Math.sin(cycle), bounce = Math.sin(cycle)**2;
    const lean = mix(drag ? .25 : timber ? .1 : heavy ? -.14 : -.055, .38, bend);
    const drop = bend*3.1 + (heavy ? .55 : 0) - bounce*.42;
    const rig = { team, twoHands:true, tilt:-lean*.5, drop, stepSize:heavy ? .65 : .92 };
    // Leave room for the pile at the worker's feet during the handoff.
    const back = (pos===c.pos ? 7.8 : pos%W===c.pos%W ? 0 : -7.5)*bend;
    const up = (pos===c.pos ? 3.6 : 8*Math.sign(Math.floor(c.pos/W)-Math.floor(pos/W)))*bend;
    x -= facing*back; y -= up;
    if (drag && held) {
      g.save();
      g.translate(x,y); g.scale(facing,1);
      const from = motion.cells[motion.segment], to = motion.cells[motion.segment+1] ?? from;
      const trail = Math.sign(Math.floor(from/W)-Math.floor(to/W));
      const tx = mix((pos%W-c.pos%W)*T*facing+back,trail ? -12 : -19.5,height);
      const ty = mix((Math.floor(pos/W)-Math.floor(c.pos/W))*T-2+up,1.3+bounce*.55+trail*13,height);
      g.save();
      g.translate(tx,ty); g.rotate(.06*swing);
      g.scale(-1.15,1.15);
      drawCargo(g,s,item,0,0,false,ink);
      g.restore();
      if (height>.4) {
        g.beginPath();
        g.moveTo(tx+6,ty); g.quadraticCurveTo(-10,1.5,-7,-2.5);
        g.lineWidth=2; g.strokeStyle=contour; g.stroke();
        g.lineWidth=.9; g.strokeStyle='#e7ae68'; g.stroke();
      }
      g.restore();
    }
    drawSettler(g,c,x,y,cycle,facing,false,false,lean,true,layer,story(),rig);
    g.save();
    g.translate(x,y); g.scale(facing,1);
    const vertical = cells && cells.length>1 && cells[0]%W===cells[1]%W;
    const centerX = timber ? -3.4 : basket ? 8 : vertical ? 7 : 3.6;
    const centerY = (timber ? -7.6 : basket ? .4 : -4.7) - bounce*.65;
    const gripX = mix(5.5,centerX,height), gripY = mix(1.6,centerY,height);
    const hands = [];
    if (drag) {
      hands.push(carrierArm(g,c,team,-1,lean,drop,mix(1,-7,height),mix(1,-2.5,height)));
      hands.push(carrierArm(g,c,team,1,lean,drop,8+1.6*swing,-2+drop));
    } else if (basket) {
      hands.push(carrierArm(g,c,team,-1,lean,drop,-5.5-swing*2,-1+drop));
      hands.push(carrierArm(g,c,team,1,lean,drop,gripX,gripY-7.3*height));
    } else {
      const span = timber ? 5.7 : vertical ? 2.5 : 4.3;
      const support = timber ? 2.1 : 2.5;
      for (const side of [-1,1]) hands.push(carrierArm(g,c,team,side,lean,drop,
        gripX+side*span+(timber ? 1.8*height : 0),gripY+(support+(timber ? side*1.6 : 0))*height));
    }
    if (held && !drag) {
      // Move from the actual source coordinates into the grip, then follow
      // the feet. Furniture stays in world orientation when the worker turns.
      const first = cells?.[0] ?? pos, last = cells?.at(-1) ?? pos;
      const gx = ((first%W+last%W)/2-c.pos%W)*T*facing+back;
      const gy = ((Math.floor(first/W)+Math.floor(last/W))/2-Math.floor(c.pos/W))*T-(cells ? 3 : 2)+up;
      const close = workEase(height,0,.68);
      g.save();
      g.translate(mix(gx,gripX,close),mix(gy,gripY,close));
      if (cells) {
        const scale = mix(1,Math.min(.76,(vertical ? 18 : 24)/(cells.length*T)),close);
        g.scale(facing*scale,scale);
        const ox = (first%W-last%W-1)*T/2, oy = (Math.floor(first/W)-Math.floor(last/W)-1)*T/2;
        if (cells.length>1) drawSizedBuilding(g,ox,oy,item.type,item.rotation,cells.length,ink,false);
        else projectArt(g,ox,oy,item.type,item.rotation,ink);
      } else if (basket) {
        g.translate(0,-7.3); g.rotate(.22*swing); g.translate(0,7.3);
        g.scale(.85,.85);
        harvestBasket(g,s,item,ink);
      } else if (timber) {
        g.rotate(.32*height+.045*swing);
        shoulderTimber(g,item.amount);
      } else {
        const scale = mix(1,animal ? 1.06 : .78,height);
        g.rotate(swing*(heavy ? .04 : .1));
        g.scale(scale,scale);
        drawCargo(g,s,item,0,0,false,ink,true);
      }
      g.restore();
    }
    for (const [hx,hy] of hands) inkOval(g,complexion[c.appearance.skin],hx,hy,1.6,1.45,true);
    g.restore();
  }
  function drawPortion(g,x,y,scale,full) {
    g.save();
    g.translate(x,y);
    g.scale(scale,scale);
    inkShape(g,mealBowl,'#b66039');
    inkOval(g,'#ffdea2',0,-1.5,6.85,2.77,true);
    inkOval(g,'#62352a',0,-1.5,5.95,2.14);
    if (full>0) {
      inkOval(g,'#f0cb80',0,-.55-full,5.8*Math.sqrt(full),1.98*full);
      if (full>.32) inkOval(g,'#759248',-1.6,-1.6,1.1,.68);
      if (full>.65) inkOval(g,'#bf482f',2,-1,1,.76);
    }
    g.restore();
  }
  // Keep the last bite on screen after eatWork has consumed the bowl.
  // A diner still waiting for company has a full bowl and never takes a bite.
  function diningFrame(s,seats,activities,reduced) {
    const diners = new Map(), tables = new Map();
    if (!reduced) for (const work of activities) if (work.job==='eat') {
      diners.set(work.actor,{pos:work.pos,ground:work.ground,finish:true});
    }
    for (const seat of seats) for (const c of seat.colonists) {
      if (c.task?.job==='eat' && c.task.eating && c.carry?.key==='meal' && !c.task.path.length) {
        diners.set(c.id,{pos:c.task.pos,ground:c.task.ground,waiting:!!c.task.tableWait});
      }
      const diner = diners.get(c.id);
      if (!diner || diner.ground || s.tiles[diner.pos]?.type!=='table' || s.tiles[c.pos]?.type!=='bench') continue;
      diner.seated = true;
      const guests = tables.get(diner.pos) ?? [];
      guests.push(c);
      tables.set(diner.pos,guests);
    }
    for (const guests of tables.values()) for (const c of guests) {
      const diner = diners.get(c.id);
      const other = guests.find(p=>p!==c && p.pos!==c.pos);
      if (!other) continue;
      diner.partner = other.pos;
      diner.reply = c.id>other.id;
      diner.laugh = !c.sick && (s.tick+c.id+other.id)%3===0;
    }
    return diners;
  }
  function drawDiner(g,c,x,y,facing,diner,phase,reduced,layer,team) {
    const {seated,finish,waiting,partner,reply} = diner;
    const t = reduced ? .55 : phase;
    const sit = !seated ? 0 : finish ? 1-workEase(t,.83,1) : waiting || reduced ? 1 : workEase(t,0,.32);
    const pulse = (a,b,d,e) => workEase(t,a,b)-workEase(t,d,e);
    const talk = partner==null || reduced ? 0 : finish ? pulse(.29,.34,.4,.46) :
      reply ? pulse(.52,.61,.77,.9) : pulse(.19,.28,.44,.53);
    const laugh = diner.laugh && talk>.38;
    const bite = finish ? pulse(0,.17,.24,.35)+pulse(.38,.54,.61,.7) : 0;
    const wipe = finish ? pulse(.7,.77,.84,.92) : 0;
    const release = finish ? workEase(t,.76,.93) : 0;
    const full = finish ? 1-.46*workEase(t,.13,.22)-.54*workEase(t,.5,.59) : 1;
    const lean = .12*bite-.09*talk+.1*wipe;
    const drop = laugh ? -.85*Math.sin(t*56)**2 : 0;
    const rig = {team,twoHands:true,sit,drop,laugh,blink:bite>.92,tilt:.08*bite-.15*talk};
    drawSettler(g,c,x,y,0,facing,false,seated,lean,true,layer,story(),rig);
    g.save();
    g.translate(x,y); g.scale(facing,1);
    const body = 3*sit+drop;
    const brace = finish || waiting || reduced ? 1 : workEase(t,.07,.45);
    const bx = 5.2-.65*bite, by = body-3.85-1.85*brace-.55*bite;
    const skin = complexion[c.appearance.skin];
    const lx = mix(bx-4,-4,release), ly = mix(by+1.6,body-2,release);
    drawWorkingArm(g,c,team,{lean,drop:body,elbowX:-4.3,elbowY:body-3.5},-1,lx,ly);
    const handX = mix(mix(9.4,7.8,bite),2.4+Math.sin(30*t),wipe);
    const handY = body-6.7-2.95*bite-1.35*talk;
    const hx = mix(handX,5,release), hy = mix(mix(handY,body-10.7,wipe),body-2,release);
    drawWorkingArm(g,c,team,{lean,drop:body,elbowX:7.1,elbowY:body-3.9-2.6*(bite+wipe)},1,hx,hy);
    if (release<1) {
      g.save(); g.globalAlpha *= 1-release;
      drawPortion(g,bx,by,.76,full);
      g.restore();
    }
    inkOval(g,skin,lx,ly,1.56,1.46,true);
    if (!waiting && (!finish || t<.7)) {
      const tipX = mix(bx,2.1+lean*11,bite), tipY = mix(by-1,body-11.05,bite);
      g.beginPath(); g.moveTo(hx+.7,hy-.5); g.lineTo(tipX,tipY);
      g.lineCap='round'; g.strokeStyle=contour; g.lineWidth=2.1; g.stroke();
      g.strokeStyle='#edbe7e'; g.lineWidth=.9; g.stroke();
      inkOval(g,bite>.12?'#ffd36d':'#cc874a',tipX,tipY,1.5,.9,true);
    }
    inkOval(g,skin,hx,hy,1.56,1.46,true);
    if (talk>.12) {
      g.globalAlpha *= talk;
      const count = laugh ? 3 : 2;
      for (let i=0;i<count;i++) {
        const px=9+i*3, py=body-16-1.2*Math.sin(i+t*24);
        inkOval(g,laugh?'#ffda79':'#fff3cf',px,py,1.23,1.23,true);
      }
    }
    g.restore();
  }
  function attackAngle(from, to, facing = 1) {
    if (to === undefined) return facing === -1 ? -Math.PI + .85 : -.85;
    return Math.atan2(Math.floor(to / W) - Math.floor(from / W), to % W - from % W);
  }
  // A combatant keeps the rear foot planted while the lead foot, torso,
  // head and weapon follow slightly different curves.
  function drawFighter(g,c,x,y,frame,facing,angle,track,layer,team) {
    const {ready=0,drive=0,follow=0,step=0,spin=0,event}=track?.attack ?? {};
    const guard=track?.guard ?? 0, hurt=track?.hurt ?? 0;
    const dx=Math.cos(angle), dy=Math.sin(angle);
    const sling=C.weaponKind(c)==='sling', staff=C.weaponKind(c)==='staff', pike=C.weaponKind(c)==='pike';
    const ranged=sling && event?.sling!==false || staff && (event?.staff || event?.kind==='staffReady');
    const reach=step*(ranged ? 1.8 : pike ? 5 : 4.2)-ready*1.9;
    const bend=(.19*drive-.15*ready+.065*follow)*Math.abs(dx) + .09*guard + (track?.dx ?? 0)*.036*facing;
    const rig={team, stride:reach*dx*facing, depth:reach*dy, lift:Math.sin(Math.PI*step),
      drop:ready*1.25+follow*.95+hurt*.7+guard, tilt:-bend*.54-hurt*.11};
    const px=x+dx*reach, py=y+dy*reach;
    const armAngle=angle+facing*((pike ? -.29 : -1.32)*ready+(pike ? .08 : .5)*follow);
    const extension=5+drive*3.1-ready*2.7;
    const hx=px+dx*extension+facing*(1.9-1.6*drive+ready*(sling?5:1.5));
    const hy=py-5+dy*extension+rig.drop-ready*4.8+follow*1.1;
    const behind=dy<-.6 && !sling && !staff;
    function paintArm() {
      const elbowX=px+facing*(2-3*ready)+dx*drive*2, elbowY=py-2.2-ready*2.7+rig.drop;
      g.save();
      g.lineJoin=g.lineCap='round';
      g.beginPath();
      g.moveTo(px+facing*(3+5*bend),py-6+rig.drop);
      g.lineTo(elbowX,elbowY); g.lineTo(hx,hy);
      g.lineWidth=4.8; g.strokeStyle=contour; g.stroke();
      g.lineWidth=2.7; g.strokeStyle=armColor(c,team); g.stroke();
      g.translate(hx,hy);
      if (staff) {
        const a=-Math.PI/2+facing*(.42-.27*ready+.7*drive);
        gearMark(g,c.gear,0,0,.92,a);
        if (ready) inkOval(g,'#acffdbab',8*Math.cos(a),8*Math.sin(a),2.3+ready,2.3+ready);
      } else if (sling) {
        const a=angle+facing*(-2.6*ready+.88*follow+spin);
        g.rotate(a);
        g.beginPath(); g.moveTo(0,0); g.quadraticCurveTo(4,-2,8.5,-1);
        g.quadraticCurveTo(6,1.9+3*drive,0,.5);
        g.lineWidth=2.5; g.strokeStyle=contour; g.stroke();
        g.lineWidth=1.1; g.strokeStyle=c.gear==='warSling' ? '#e37a49' : '#edbf86'; g.stroke();
        inkOval(g,c.gear==='warSling' ? '#718fae' : '#976443',8.4,-.8,2.6,1.55,true);
        if (drive<.93 && follow<.03) inkOval(g,'#b3c9cc',8.3,-1.7,1.65,1.4,true);
      } else {
        g.rotate(armAngle);
        const length=pike ? 15+8*drive*Math.min(1,(event?.motion.distance ?? 1)-1) : 6;
        const tail=pike ? length-30 : -3.1;
        rect(g,contour,tail,-1.45,length-tail,2.9);
        rect(g,'#cb8e55',tail+.7,-.63,length-tail-.7,1.26);
        rect(g,'#ffe19a',length-3,-1.05,1.6,2.1);
        g.translate(length,0);
        inkShape(g,pikeTip,'#e1eeec');
        poly(g,'#7795ac',0,0,[[-1,0],[3.3,0],[-1.4,1.75]]);
      }
      g.restore();
      inkOval(g,complexion[c.appearance.skin],hx,hy,1.9,1.7,true);
    }
    if (behind) paintArm();
    drawSettler(g,c,px,py,frame,facing,false,false,bend,true,layer,story(),rig);
    if (!behind) paintArm();
    if (C.weaponKind(c)==='buckler') {
      const a=track?.guardAngle ?? angle;
      gearMark(g,c.gear,px+facing*3.8+Math.cos(a)*guard*5,py-3.5+guard*(4*Math.sin(a)-3),.82+.24*guard);
    }
  }

  function drawFallenAnimal(g,event,timestamp,reduced,ink,layer) {
    if (reduced || event.motion.still) return;
    const t=Battle.sinceHit(event,timestamp);
    if (t>465) return;
    const {kind,facing}=event.fallen;
    const {angle}=event.motion;
    const fall=Battle.ease(t/280), kick=Battle.ease(t/157);
    const raider=kind==='raider';
    const x=event.pos%W*T+12, y=Math.floor(event.pos/W)*T+15;
    g.save();
    g.globalAlpha*=1-Battle.ease((t-205)/255);
    objectShadow(g,x,y+4,10,2.6);
    g.translate(x+Math.cos(angle)*kick*5,y+Math.sin(angle)*kick*5-3*Math.sin(kick*Math.PI));
    g.rotate((Math.sign(Math.cos(angle)) || facing)*fall*(raider?1.39:1.04));
    if (raider && event.fallen.appearance) {
      drawSettler(g,event.fallen,0,0,0,facing,false,false,0,false,layer,story(),{falling:true});
    } else if (!raider) {
      g.scale(facing,1);
      if (kind==='wolf'||kind==='boar') g.scale(.87,.98);
      animalShape(g,kind,0,ink,true);
    }
    g.restore();
  }
  const impactStar = new Path2D('M-10 0L-3-1-4-7 0-3 6-7 4-2 10 0 4 2 6 6 1 4-3 8-3 2Z');
  const blockShield = new Path2D('M-4-6Q0-8 4-6L4-1Q3 3 0 5Q-4 3-4-1Z');
  const shieldRivet = new Path2D('M0-4L1.4-2 0 .2-1.3-2Z');
  const tacticalMarks = {
    damage: new Path2D('M-5-3L0 2 5-3 4 1 0 5-4 1Z'),
    heal: new Path2D('M-1.6-5L1.4-5.3 1.6-1.7 5-1.6 5.2 1.3 1.7 1.6 1.4 5-1.5 5.2-1.6 1.6-5 1.3-5.1-1.4-1.7-1.7Z'),
    tank: blockShield
  };
  const tacticColors = { damage: '#e5a078', heal: '#b7dec0', tank: '#edce90' };
  function drawTacticalMark(g, x, y, role, scale = 1) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    inkShape(g, tacticalMarks[role], tacticColors[role], '#352824');
    if (role === 'tank') inkShape(g, shieldRivet, '#fff0bd', null);
    g.restore();
  }
  function drawFlight(g,e,time,x,y) {
    const m=e.motion;
    const shiftX=x-(m.to%W*T+12), shiftY=y-(Math.floor(m.to/W)*T+11);
    const sample=lag=>Battle.flightPoint(e,time,T,lag,shiftX,shiftY);
    const tail=sample(.24), mid=sample(.12), head=sample(0);
    g.save();
    g.translate(m.from%W*T+12,Math.floor(m.from/W)*T+9);
    const ink=e.staff?'#7affd9':'#ffd888';
    const trail=g.createLinearGradient(tail.x,tail.y,head.x,head.y);
    trail.addColorStop(0,ink+'00'); trail.addColorStop(1,ink);
    g.strokeStyle=trail; g.lineCap='round'; g.lineWidth=e.staff ? 3.4 : 2.45;
    g.beginPath(); g.moveTo(tail.x,tail.y); g.quadraticCurveTo(mid.x,mid.y,head.x,head.y); g.stroke();
    if (e.staff) inkOval(g,'#93f5ca40',head.x,head.y,5.1,5.1);
    else inkOval(g,'#392b3555',head.x,head.ground+10,2.4,1.1);
    inkOval(g,e.staff?'#e1ffea':'#aec2cc',head.x,head.y,2.5,2.2,true);
    inkOval(g,'#fff7d9',head.x-.65,head.y-.75,1,.7);
    g.restore();
  }

  function drawCombatImpact(g,e,x,y,time,reduced) {
    const m=e.motion, t=Battle.sinceHit(e,time);
    const still=reduced || m.still;
    if (m.prep) return;
    if (t<0) {
      if (!still && (e.staff || e.sling) && Battle.age(e,time)>=m.release) drawFlight(g,e,time,x,y);
      return;
    }
    const block=e.shield || e.blocked, heavy=e.critical || e.staggers || e.breach;
    if (t>340 || e.staff) return;
    const color=block?'#a1f2ff':heavy?'#ffbf5d':'#ffe6ae';
    const p=still ? .18 : t/340;
    g.save();
    if (!still) g.globalAlpha*=1-Battle.ease((t-70)/265);
    if (e.protector!==undefined) {
      const px=e.protector%W*T+12, py=Math.floor(e.protector/W)*T+10;
      g.strokeStyle=color; g.lineWidth=1.5;
      g.beginPath(); g.moveTo(px,py); g.lineTo(x,y); g.stroke();
      gearMark(g,'buckler',px,py,.82);
    }
    // Place the flash on the near edge of the silhouette, clear of the face.
    const edge=block ? 10 : 6;
    g.translate(x-edge*Math.cos(m.angle),y-2-edge*Math.sin(m.angle));
    if (block) {
      const scale=1+.28*Math.sin(Math.PI*Math.min(1,p*2));
      g.save(); g.scale(scale,scale);
      inkShape(g,blockShield,'#68a7bb','#183349');
      inkShape(g,shieldRivet,'#fff2c6',null);
      g.restore();
    }
    g.rotate(m.angle);
    if (!block) {
      const pop=(heavy ? .97 : .56)*(1+.22*Math.sin(Math.PI*Math.min(1,p*4)));
      g.save();
      g.globalAlpha*=1-Battle.ease((p-.14)/.45);
      g.scale(pop,pop);
      inkShape(g,impactStar,color,'#6f3726');
      g.scale(.56,.56);
      inkShape(g,impactStar,'#fffef1',null);
      g.restore();
    }
    if (!still) {
      const spread=1-(1-p)**3;
      for (let i=0;i<(heavy?7:4);i++) {
        const heading=(i%2 ? 1 : -1)*(.59+(i%3)*.65);
        const length=(heavy?15:10)+(i*7%5);
        const tip=length*spread+3;
        g.save();
        g.rotate(heading);
        if (e.breach) {
          g.translate(tip,p*p*6); g.rotate(3*p+i);
          rect(g,'#6a422d',-2,-1.25,4,2.5); rect(g,'#f1bd74',-1.6,-.6,3.3,1.3);
        } else {
          poly(g,i%2?color:'#fff9d6',tip,0,[[0,0],[-2,-.89],[-6*(1-p),0],[-2,.89]]);
        }
        g.restore();
      }
    }
    g.restore();
  }

  function signalAge(event, timestamp) {
    return event.motion ? Battle.sinceHit(event,timestamp) : (timestamp-event.start)/C.gameTimeScale;
  }
  const dustWisp = new Path2D('M-3.8 0Q-1.6-.3-1-1.4Q.2-3.7 2-2.2Q4.6-2.1 3.8-.5Q2.7.7-3.8 0Z');
  const dustCrest = new Path2D('M-1.7-1Q.1-4 1.9-2.1Q.4-2.6-.2-1.6Z');
  const brushFleck = new Path2D('M-1.9.4Q-.2-1.4 1.3-.7Q2.1.1 1 .6Q-.1 1-1.9.4Z');
  function drawDeliveryDust(g,x,y,t) {
    // Keep the contact low and leave the count in the middle of the pile clear.
    const spread = 1-(1-t)**3;
    for (const side of [-1,1]) {
      const size = (side<0 ? .86 : 1)*(.52+.75*spread);
      g.save();
      g.globalAlpha *= .9*(1-workEase(t,.2,1));
      g.translate(x+side*(7+4.4*spread),y+6.6-t*(side<0 ? 2.4 : 1.8));
      g.scale(side*size,size);
      inkShape(g,dustWisp,'#574153bb',null);
      g.translate(0,-.68);
      inkShape(g,dustWisp,'#e1bd89',null);
      inkShape(g,dustCrest,'#fff0c1',null);
      g.translate(1+2*t,-2-2.6*Math.sin(Math.PI*t));
      g.rotate(t-.65);
      g.scale(.56,.68);
      inkShape(g,brushFleck,'#ffe7b4',null);
      g.restore();
    }
  }
  function drawWorkFlecks(g,x,y,color,t,count) {
    g.save();
    g.globalAlpha *= 1-workEase(t,.12,1);
    for (let i=0;i<count;i++) {
      const angle = i*2.4;
      const radius = 3+(1-(1-t)**2)*(5+i%3*2);
      g.save();
      g.translate(x+Math.cos(angle)*radius,y+Math.sin(angle)*radius*.6-12*t+9*t*t);
      g.rotate(angle+t*1.3);
      g.scale(1-.45*t,1-.6*t);
      inkShape(g,brushFleck,color,'#49304469');
      g.restore();
    }
    g.restore();
  }
  function drawWorkEffect(g, event, timestamp, reduced, point) {
    const { kind, pos, also, start } = event;
    const age = timestamp - start;
    const x = point?.x ?? pos % W * T + 12, y = point?.y ?? Math.floor(pos / W) * T + 11;
    const signal = ColonyAbilities.signal(event);
    if (signal) ColonyAbilities.burst(g, signal, event, x, y, signalAge(event,timestamp), reduced);
    if (event.motion) {
      drawCombatImpact(g,event,x,y,timestamp,reduced);
      return;
    }
    if (kind === 'learned' || kind === 'challenge') return;
    const color = sparks[kind];
    g.save();
    if (!reduced && !event.axe && ['hit', 'doubleHit', 'crit', 'fell'].includes(kind)) {
      for (const delay of kind === 'doubleHit' ? [0, 145] : [0]) {
        const t = (age - delay) / 185;
        if (t < 0 || t > 1) continue;
        g.globalAlpha = 1 - t;
        g.strokeStyle = color;
        g.lineWidth = kind === 'crit' || kind === 'fell' ? 2.7 : 1.7;
        g.beginPath();
        g.arc(x + (delay ? 3 : -3), y - 1, kind === 'crit' ? 12 : 9, -.9 + t, 1.6 + t);
        g.stroke();
      }
    }
    if (kind === 'bowl' || kind === 'twoBowls') {
      g.globalAlpha = Math.max(0, 1 - age / 760);
      const landing = also?.[0];
      const travel = reduced ? 1 : Math.min(1, age / 440);
      const plateX = landing === undefined ? x : x + (landing % W * T + 12 - x) * travel;
      const plateY = landing === undefined ? y : y + (Math.floor(landing / W) * T + 11 - y) * travel;
      for (const dx of kind === 'twoBowls' ? [-6, 6] : [0]) {
        const rise = reduced ? 0 : landing === undefined ? age / 75 : Math.sin(Math.PI * travel) * 12;
        poly(g, '#dd9a62', plateX + dx, plateY - rise, [[-5,0],[5,0],[3,4],[-3,4]]);
        rect(g, '#fff2b4', plateX + dx - 4, plateY - rise - 1, 8, 2);
        rect(g, '#fff7df', plateX + dx - 1, plateY - rise - 6, 2, 3);
      }
    } else if (kind === 'wood' || kind === 'bonus' && (!signal || event.axe)) {
      g.globalAlpha = Math.max(0, 1 - age / 620);
      if (event.axe) {
        g.save();
        g.translate(x, y - (reduced ? 4 : 4 + Math.min(age / 22, 12)));
        g.scale(.65, .65);
        inkMaterial(g, logBundle, '#a9774d');
        inkShape(g, logEnds, null, '#674632');
        g.restore();
      } else for (const dx of [-7, 1, 8]) {
        const rise = reduced ? 0 : Math.min(age / 18, 15);
        rect(g, '#a67548', x + dx - 3, y - rise + Math.abs(dx) / 2, 7, 3);
        rect(g, '#e0bb83', x + dx + 3, y - rise + Math.abs(dx) / 2, 2, 3);
      }
    }
    const t = age / (C.gameTimeScale * (kind==='delivery' ? 460 : 580));
    if (!signal && !reduced && t >= 0 && t < 1 && (!event.axe || kind === 'wood' || kind === 'bonus')) {
      if (kind==='delivery') drawDeliveryDust(g,x,y,t);
      else drawWorkFlecks(g,x,y,color,t,event.label ? 5 : 3);
    }
    g.globalAlpha = Math.max(0, 1 - age / 700);
    if (also?.length) {
      g.strokeStyle = color;
      for (const near of also) {
        const nx = near % W * T + 12, ny = Math.floor(near / W) * T + 11;
        if (kind !== 'aroma' && kind !== 'bowl') {
          g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        }
        rect(g, color, nx - 4, ny - 3, 9, 2);
        rect(g, color, nx, ny - 7, 2, 9);
      }
    }
    g.restore();
  }
  function drawEffectLabels(g, canvas, view, effects, timestamp, reduced, tracks) {
    const labels = [];
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 12px system-ui';
    for (const event of effects) {
      const signal = ColonyAbilities.signal(event);
      const point=tracks.get(event.motion?.target)?.point;
      const cx=point?.x ?? event.pos%W*T+12, topY=point ? point.y-11 : Math.floor(event.pos/W)*T;
      if (!signal && event.motion && !event.motion.prep && (event.damage || event.blocked)) {
        const age=Battle.sinceHit(event,timestamp);
        if (age<0 || age>815 || view.scale<.67) continue;
        const x=view.x+cx*view.scale;
        const lift=reduced || event.motion.still ? 0 : 17*Battle.ease(age/610);
        const top=event.motion.target?.startsWith('animal/') ? 25 : 16;
        let y=view.y+(topY-top)*view.scale-10-lift;
        if (x<0 || x>canvas.width || y<0 || y>canvas.height) continue;
        for (const box of labels) if (x+16>box.left && x-16<box.right && Math.abs(y-box.y)<16) y=box.y-17;
        if (y<9) continue;
        labels.push({left:x-16,right:x+16,y});
        const text=event.blocked?'Блок':'−'+event.damage;
        g.save();
        g.lineJoin='round'; g.lineWidth=3.5; g.strokeStyle='#271f29';
        g.font='800 14px system-ui'; g.globalAlpha=1-Battle.ease((age-490)/325);
        g.fillStyle=event.blocked || event.shield?'#a8f4ff':event.kind==='counter'?'#ff9880':'#ffe8b1';
        g.strokeText(text,x,y); g.fillText(text,x,y);
        g.restore();
        continue;
      }
      if (signal) {
        const age = signalAge(event,timestamp);
        const duration = event.kind === 'learned' ? 1800 : 1520;
        if (age < 0 || age > duration) continue;
        const x = view.x + cx * view.scale;
        let y = view.y + (topY - 13) * view.scale - 14;
        if (x < 0 || x > canvas.width || y < -40 || y > canvas.height) continue;
        const width = Math.min(canvas.width - 6, Math.ceil(g.measureText(signal.label).width) + (event.linked ? 44 : 30));
        const left = Math.max(3, Math.min(canvas.width - width - 3, x-width/2));
        y -= reduced ? 0 : Math.min(1,age/740)*14;
        // Put simultaneous results on separate lines, even on adjacent tiles.
        for (const box of labels) {
          if (left < box.right && left+width > box.left && Math.abs(y-box.y)<23) y = box.y-23;
        }
        if (y < 12) continue;
        labels.push({left,right:left+width,y});
        ColonyAbilities.callout(g,signal,event,left,y,width,Math.min(1,(duration-age)/310));
        continue;
      }
      if (!event.label || !['crit', 'fell', 'levelUp', 'twoBowls'].includes(event.kind)) continue;
      const age = timestamp - event.start;
      const x = view.x + (event.pos % W * T + 12) * view.scale;
      const y = view.y + (Math.floor(event.pos / W) * T + 3) * view.scale - (event.stack ?? 0) * 17 - (reduced ? 0 : age / 44);
      if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) continue;
      const width = g.measureText(event.label).width + 12;
      const anchor = Math.max(width / 2 + 2, Math.min(canvas.width - width / 2 - 2, x));
      g.globalAlpha = Math.min(1, (event.duration - age) / 280);
      rect(g, '#283128ee', anchor - width / 2, y - 8, width, 17);
      g.fillStyle = event.shield ? '#b9dade' : event.staggers ? '#f5ca8f' : sparks[event.kind];
      g.fillText(event.label, anchor, y);
    }
    g.restore();
  }
  function lampGlow(g, x, y, radius, strength) {
    const light = g.createRadialGradient(x, y, 1, x, y, radius);
    light.addColorStop(0, 'rgba(255,215,150,' + strength + ')');
    light.addColorStop(.43, 'rgba(242,157,71,' + strength * .52 + ')');
    light.addColorStop(1, '#f69d4800');
    rect(g, light, x - radius, y - radius, radius * 2, radius * 2);
  }
  const scorchMark = new Path2D('M-11 2L-8-4-4-3-3-7 4-6 7-4 10-1 9 5 5 8 0 6-4 8-8 5Z');
  const fireBed = new Path2D('M-10.9 1.7-8.5-2.6-2.7-3.6.1-1.6 4.7-3.1 9.5-.25 11.6 3.25 6.1 5.2 1.7 4.4-3.9 6-9.5 4.4Z');
  const emberSeams = new Path2D('M-8.25 2.45l2.7-.85m-.9 2.26 4.6-.81m3.45.15 2.37-1.16m2.36 1.07 2.25-1.07');
  const flameCrest = new Path2D('M-7.7 2.8Q-9.1-3.4-5.3-7.5L-4.9-10Q-3-7.6-2.8-4.7Q-3.4-9-1.1-13Q.3-15.15.9-19.5Q4.55-16.2 3.85-12.5Q3.1-8.55 5.6-7.95Q6.6-9.5 6.5-11.35Q10.4-7.15 9.4-2.3Q9.2 1.4 6.1 3.4Q1.15 6.1-7.7 2.8Z');
  const flameTongue = new Path2D('M-5.5 2.55Q-6.2-1.5-3.3-4.1Q-2.7-5-2.45-7.3Q-1.7-5.8-1.9-3.7Q-.95-5.6-1.3-8.05Q-1.6-10.7 1.35-14Q1-10.6 3.1-9.2Q2.62-7.4 4.3-5.7Q7.15-2.5 5.2 1.75Q3.2 4.4-5.5 2.55Z');
  const hotCore = new Path2D('M-3.45 2.8Q-4.2 .1-1.95-2.3Q-2.2-3.4-.7-5.55Q.2-6.65.1-8.85Q2.5-6.7 1.85-4.55Q3.3-3.4 3.5-1.65Q4.65.9 2.65 2.4Q.85 3.7-3.45 2.8Z');
  const fireHatch = new Path2D('M-5.55.65Q-4.6-.25-4.4-1.6M-6.65-1q.8-1.25.95-2.8m10 3.45q1.35-1.5 1.4-2.62M4.6-6.9l.5 1.55');
  const smokePlumes = [
    new Path2D('M-5.95 3.7Q-5.7 1.3-2.8.8Q.65.15.08-1.55Q-.65-3.8 2.2-4.55Q4.25-5.05 5.4-3.1Q7.4-2.7 6.7-.58Q6.1 1.35 3.8 1.5Q2.2 4.35-1.5 3.5Q-3.45 3.2-5.95 3.7Z'),
    new Path2D('M-6 2.65Q-4.4 1.3-4.3-.1Q-5.6-2.55-3-3.5Q-.45-4.55 1.5-2.35Q3.65-3.75 5.5-2.02Q7.1-.5 4.65 1.5Q2.35 3.25-.3 2.5Q-2.3 2-6 2.65Z')
  ];
  const smokeTrace = new Path2D('M-3.9 2.5Q-1.25 1.65-.05 1.85M.6-1.7Q1.9-2.8 3.25-2.3M2.5.7l1.18-.6m-2.35 1.5 1.2-.75');
  const emberShard = new Path2D('M-.65 .38-.3-1.8.85-.15.45 1.05Z');
  const flamePhase = (time, pos, reduced) => reduced ? 0 : time / 154 + noise(pos * 53 + 17) * 6.28;
  function paintFlames(g, x, y, phase, size) {
    g.save();
    g.translate(x, y);
    g.scale(size * (1 + .085 * Math.sin(phase * 1.3)), size);
    g.save();
    g.translate(-4.3, .25);
    g.transform(.69, 0, Math.sin(phase + .75) * .17, .67 + Math.cos(phase * .87) * .095, 0, 0);
    inkShape(g, flameTongue, '#a84736', '#542e2a');
    g.restore();
    g.save();
    g.transform(.98, 0, Math.sin(phase) * .13, 1 + .13 * Math.sin(phase * 1.31), 0, 0);
    inkMaterial(g, flameCrest, '#c55239', '#653530');
    inkShape(g, flameTongue, '#ed934e', null);
    inkShape(g, fireHatch, null, '#8a433559');
    g.restore();
    g.save();
    g.translate(2.6, .35);
    g.transform(.68, 0, Math.sin(phase * 1.35 + 1.6) * .18, .64 + .14 * Math.cos(phase + .6), 0, 0);
    inkShape(g, flameTongue, '#e17643', '#9d4c37');
    g.restore();
    g.transform(1, 0, Math.sin(phase + .5) * .09, 1 + Math.cos(phase * 1.31) * .16, 0, 0);
    inkShape(g, hotCore, '#f6ca7d', null);
    g.restore();
  }
  function drawFire(g, fire, tile, time, reduced, overview, softLighting, weather) {
    const x = fire.pos % W * T + 12, y = Math.floor(fire.pos / W) * T + 17;
    if (overview) {
      g.save(); g.translate(x, y); g.scale(.67, .59);
      inkShape(g, flameCrest, '#ad4d37', '#473039');
      inkShape(g, hotCore, '#efbc72', null);
      g.restore();
      return;
    }
    const large = tile.type === 'tree' || tile.type === 'hut' || C.walls.includes(tile.type);
    const size = (large ? 1.16 : .92) * (1 - Math.min(1, (fire.work ?? 0) / 2) * .16);
    const phase = flamePhase(time, fire.pos, reduced), drift = weather === 'storm' ? 26 : 15;
    lampGlow(g, x, y - 3, (softLighting ? 23 : 31) * size, (softLighting ? .28 : .42) + .055 * Math.sin(phase * 1.6));
    for (let i = 0; i < 4; i++) {
      const age = reduced ? .19 + i * .18 : (time / 2400 + noise(fire.pos + 573) + i / 4) % 1;
      const px = x + (i % 2 - .5) * 6 + age * age * drift, py = y - 10 - age ** 1.35 * 47 * size;
      g.save();
      g.translate(px, py);
      g.rotate(-.11 + age * .24);
      g.scale(size * (.64 + age * 1.24), size * (.65 + age * .7));
      g.globalAlpha = (.36 + .39 * Math.sin(age * Math.PI)) * (1 - age);
      inkMaterial(g, smokePlumes[i % smokePlumes.length], weather === 'storm' ? '#686068' : '#695954', '#51413d');
      inkShape(g, smokeTrace, null, '#b1998359');
      g.restore();
    }
    g.save(); g.translate(x, y); g.scale(size, 1);
    inkMaterial(g, fireBed, '#603633', '#48302c');
    inkShape(g, emberSeams, null, '#d67546');
    g.restore();
    paintFlames(g, x, y, phase, size);
    for (let i = 0; i < (reduced ? 2 : 5); i++) {
      const age = reduced ? .25 + i * .2 : (time / (1100 + i * 64) + noise(fire.pos * 17 + i * 93)) % 1;
      g.save();
      g.translate(x + (noise(fire.pos + i * 47) - .5) * 13 + age * age * drift * .74, y - 4 - age * 30 * size);
      g.rotate(.25 + i * .68 + age);
      g.globalAlpha = Math.sin(age * Math.PI) * .92;
      inkShape(g, emberShard, i % 2 ? '#f5ca7a' : '#df884c', null);
      g.restore();
    }
  }
  function drawLightning(g, event, timestamp, top, reduced) {
    const age = (timestamp - event.start) / event.duration;
    const x = event.pos % W * T + 12, y = Math.floor(event.pos / W) * T + 12;
    const start = Math.min(y - 44, top);
    g.save();
    g.globalAlpha = (1 - age) ** 2 * (reduced ? .55 : 1);
    const bolt = new Path2D();
    const forks = new Path2D();
    bolt.moveTo(x - 20, start);
    for (let i = 1; i < 7; i++) {
      const px = x - 20 * (1 - i / 7) + (noise(event.pos + i * 631) - .5) * 29;
      const py = mix(start, y, i / 7);
      bolt.lineTo(px, py);
      if (i === 3 || i === 5) {
        const side = i === 3 ? -1 : 1;
        forks.moveTo(px, py);
        forks.lineTo(px + side * 12, py + 11);
        forks.lineTo(px + side * 15, py + 26);
        forks.lineTo(px + side * 25, py + 36);
      }
    }
    bolt.lineTo(x, y);
    g.lineJoin = 'round';
    g.strokeStyle = '#494260'; g.lineWidth = 6; g.stroke(bolt);
    g.strokeStyle = '#a4a8d2'; g.lineWidth = 4; g.stroke(bolt);
    g.strokeStyle = paperLight; g.lineWidth = 2; g.stroke(bolt);
    g.strokeStyle = '#c9c4e0'; g.lineWidth = 1.15; g.stroke(forks);
    if (!reduced) lampGlow(g, x, y, 46, .72 * (1 - age));
    g.restore();
  }
  function skyLight(g, sky, hour, daylight, left, top, width, height, softLighting) {
    const darkness = (softLighting ? .36 : .47) * (1 - daylight);
    if (darkness) rect(g, `rgba(37,34,53,${darkness})`, left, top, width, height);
    if (sky === 'storm') rect(g, softLighting ? '#27293428' : '#27293448', left, top, width, height);
    if (sky !== 'clear') return;
    const dawn = Math.max(0, 1 - Math.abs(hour - 6.7) / 2.4);
    const dusk = Math.max(0, 1 - Math.abs(hour - 19.8) / 2.8);
    const warmth = Math.max(dawn, dusk);
    if (!warmth) return;
    const light = g.createLinearGradient(dawn ? left : left + width, top, left + width / 2, top + height * .76);
    light.addColorStop(0, `rgba(255,177,96,${.26 * warmth})`);
    light.addColorStop(.55, `rgba(255,204,120,${.10 * warmth})`);
    light.addColorStop(1, '#ffcb7800');
    rect(g, light, left, top, width, height);
  }
  function waterRipple(g, x, y, pos, type, time, gusts, daylight) {
    const pond = type === 'pond', crossing = type === 'bridge' || type === 'wreck';
    // The full-width illustrated deck can run along either axis.
    if (story() && type === 'bridge') return;
    const scatter = story() ? illustration.sample : noise;
    const cycle = time / (gusts ? 1430 : pond ? 2600 : 1950) + scatter(pos * 71 + 25);
    const offset = scatter(pos * 89 + 43), span = scatter(pos * 113 + 73);
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = story() ? '#cbfff4' : '#c4ddd1';
    for (let band = 0; band < 2; band++) {
      const phase = (cycle + band * .48) % 1;
      g.globalAlpha = Math.sin(phase * Math.PI) * (.62 + .18 * daylight) * (band ? .55 : 1);
      g.lineWidth = crossing ? .92 : band ? .85 : 1.25;
      g.beginPath();
      if (pond) {
        const radius = 3.6 + phase * (4.8 + span);
        const centerX = x + 11 + 3 * offset, centerY = y + (band ? 14 : 9) + 2 * span;
        g.ellipse(centerX, centerY, radius, radius * .27, (offset - .5) * .2, .15, Math.PI * (1.11 + offset * .25));
      } else {
        const length = (band ? 4.5 : 6.5) + span * 6;
        const lane = .7 * (band ? 1 - offset : offset) + phase * .3;
        const px = x + 3 + lane * (T - 6 - length);
        const py = y + (crossing ? (band ? 21 : 2) + phase * 1.8 : 5 + phase * 13 + (band ? 1 : -1));
        g.moveTo(px, py);
        if (story() && !crossing) {
          g.quadraticCurveTo(px + length * .38, py - offset * 1.8, px + length * .72, py - .38);
          g.moveTo(px + length * .91, py - .7);
          g.lineTo(px + length, py - .83);
        } else g.quadraticCurveTo(px + length * .48, py - 1.45, px + length, py - .38);
      }
      g.stroke();
    }
    g.restore();
  }
  const personShade = new Path2D('M-3 0-5-6-6-12-4-15Q-8-22-1-25Q7-25 5-15L7-12 5-6 3 0Z');
  // Extrude the exposed edges once. A joined run casts one strip of shade,
  // without darkening its own top or stamping a shadow on each mineral face.
  function castLedge(brush, x, y, mask, half, dx, dy) {
    const side = dx > 0 ? wallRight : wallLeft;
    if ((mask & wallDown) && (mask & side)) return;
    const left = x - (mask & wallLeft ? 12 : half), right = x + (mask & wallRight ? 12 : half);
    const top = y - (mask & wallUp ? 12 : half), bottom = y + (mask & wallDown ? 12 : half);
    const edge = dx > 0 ? right : left, other = dx > 0 ? left : right;
    brush.beginPath();
    brush.moveTo(edge, bottom);
    if (!(mask & wallDown)) {
      brush.lineTo(other, bottom);
      brush.lineTo(other + dx, bottom + dy);
    }
    brush.lineTo(edge + dx, bottom + dy);
    if (!(mask & side)) {
      brush.lineTo(edge + dx, top + dy);
      brush.lineTo(edge, top);
    }
    brush.fill();
  }
  function sunShadows(g, s, view, width, height, bounds, hour, daylight, blend, movingTiles, canSee, actors, season) {
    const { crew, visitors, animals } = actors;
    const { left, right, top, bottom } = bounds;
    const snow = season.snow >= .5;
    ColonyLighting.sunlight(g, view, width, height, hour, season, daylight, (brush, dx, dy) => {
      brush.fillStyle = '#000';
      const wallTops = new Path2D();
      for (let row = Math.max(0, top - 1); row < bottom; row++) {
        for (let col = Math.max(0, left - 2); col < Math.min(W, right + 2); col++) {
          const pos = row * W + col, tile = s.tiles[pos];
          const x = col * T, y = row * T;
          if (tile.type === 'tree' && !movingTiles?.has(pos)) {
            brush.save();
            brush.transform(.88, 0, -dx, -dy, x + 12, y + treeFootY);
            drawTree(brush, pos, tile, snow, false);
            brush.restore();
          } else if (wallType(tile.type) && !tile.doorOpen) {
            const mask = wallMask(offset => neighboringWalls(s.tiles, pos, offset));
            castLedge(brush, x + 12, y + 15, mask, 7, dx * 16, dy * 16);
            wallTops.addPath(wallShapes[mask].rim, { e: x + 12, f: y + 9 });
          } else if (veinTypes.has(tile.type)) {
            const mask = veinConnections(s.tiles, pos);
            if (mask) castLedge(brush, x + 12, y + 12, mask, 7, dx * 9, dy * 9);
            else {
              brush.beginPath();
              brush.ellipse(x + 12 + dx * 8, y + 17 + dy * 8, 10, 5, 0, 0, 2 * Math.PI);
              brush.fill();
            }
          }
        }
      }
      // A ground shadow from the next section must stop at the raised wall top.
      brush.save();
      brush.globalCompositeOperation = 'destination-out';
      brush.fill(wallTops);
      brush.restore();
      const onScreen = (x, y) => x >= left - 2 && x <= right + 2 && y >= top - 1 && y <= bottom;
      const cast = (x, y, kind, facing = 1) => {
        if (!onScreen(x,y)) return;
        brush.save();
        brush.transform(.97 * facing, 0, -dx, -dy, x*T+12, y*T+19);
        if (!kind || kind === 'raider') brush.fill(personShade);
        else {
          brush.translate(0,-4);
          if (kind === 'boar' || kind === 'wolf') brush.scale(.87,.98);
          brush.fill(inkShapes[kind]);
          if (kind === 'deer') brush.stroke(antlers);
          if (kind !== 'rabbit') {
            brush.fillRect(-6,-2,2,6);
            brush.fillRect(4,-2,2,6);
          }
        }
        brush.restore();
      };
      const castPerson = person => {
        if (!canSee(person.pos) || person.casualty || person.task?.job === 'sleep') return;
        const [x,y] = C.settlerPoint(s, person, blend);
        const work = actors.activeWork.get(person.id);
        if (work?.station) cast(x+work.station.dx/T,y+work.station.dy/T);
        else if (work?.pick) cast(x+C.settlerFacing(person,work.pos)*work.pick.dx/T,y+work.pick.dy/T);
        else cast(x,y);
      };
      for (const person of crew) castPerson(person);
      for (const { person, raider, prisoner } of visitors) if (!raider && !prisoner) castPerson(person);
      for (const { pos, from, kind, facing } of animals) {
        if (!canSee(pos)) continue;
        const x = (from%W)*(1-blend) + pos%W*blend;
        const y = Math.floor(from/W)*(1-blend) + Math.floor(pos/W)*blend;
        cast(x, y, kind, facing ?? (pos%W >= from%W ? 1 : -1));
      }
    });
  }
  const nightWorkshops=new Set(['smelter','kitchen','gearBench','researchBench','stonecutter','butcherTable']);
  const lanternCase=new Path2D('M-3 -2 L0 -4 L3 -2 L2.4 3 Q0 4 -2.4 3 Z');
  const lanternHook=new Path2D('M-1.6 -3 Q-2 -7 0 -7 Q2 -7 1.6 -3');
  function watchLantern(g,x,y,phase) {
    g.save();
    g.translate(x,y);
    g.rotate(Math.sin(phase)*.14);
    lampGlow(g,0,0,14,.68);
    inkShape(g,lanternHook,null,'#382c30');
    inkShape(g,lanternCase,'#de8836','#382333');
    rect(g,'#fff6b8',-1.55,-1.7,3.1,3.9);
    rect(g,'#7b452e',-3,-2.8,6,1);
    rect(g,'#62372c',-2.7,2.4,5.4,1);
    g.restore();
  }
  function nightLights(g, s, view, width, height, bounds, darkness, time, reduced, canSee, extra) {
    const { left, right, top, bottom } = bounds;
    const sources = extra;
    for (let row = Math.max(0, top - 3); row < Math.min(H, bottom + 3); row++) {
      for (let col = Math.max(0, left - 3); col < Math.min(W, right + 3); col++) {
        const pos = row * W + col, type = s.tiles[pos].type;
        if ((type !== 'lamp' && !C.isLit(s.tiles[pos]) && !C.firesideLit(s,pos)) || !canSee(pos)) continue;
        const lamp = type === 'lamp', pulse = .026 * Math.sin(flamePhase(time, pos, reduced));
        sources.push({ x: col * T + 12, y: row * T + 9, radius: lamp ? 86 : 63,
          power: (lamp ? .98 : .88) + pulse });
      }
    }
    const blocked = (x, y) => {
      const t = x >= 0 && x < W && s.tiles[y * W + x];
      return !t || wallType(t.type) && !t.doorOpen || (veinTypes.has(t.type) && t.type !== 'boulder');
    };
    ColonyLighting.moonlight(g, view, width, height, darkness, sources, T, blocked);
  }
  function snowDetail(g, cover, paint) {
    if (cover <= 0 || cover >= 1) { paint(cover >= 1); return; }
    const opacity = g.globalAlpha;
    // Both sprites share the same silhouette. Keep the trunk opaque even
    // when the crown has only half its snow.
    g.globalAlpha = opacity * (1-cover*cover*cover);
    paint(false);
    g.globalAlpha = opacity * cover;
    paint(true);
    g.globalAlpha = opacity;
  }
  const gustStrength = sky => sky === 'storm' ? 1.48 : sky === 'rain' ? 1.2 : 1;
  function drawWindPlant(g, s, pos, ink, season, time, strength) {
    const col = pos % W, row = Math.floor(pos / W), tile = s.tiles[pos];
    const wind = Math.sin(time + col * .23 + row * .31) * .72 +
      Math.sin(time * 2.1 + noise(pos * 71 + 17) * 3.8) * .28;
    // Crowns at different exposures warm up at slightly different rates.
    const cover = season.snow + (noise(pos * 13 + 19) - .5) * season.snow * (1-season.snow);
    snowDetail(g, cover, snow => {
      if (tile.type === 'tree') {
        g.save();
        g.translate(col * T + 12, row * T + treeFootY);
        drawTree(g, pos, tile, snow, ink, wind * strength * .155);
        g.restore();
      } else {
        berries(g, col * T, row * T, pos * 199 + s.seed, C.berriesReady(s, tile), ink, snow, wind * strength * .34);
      }
    });
  }
  function drawWindFoliage(g, s, indoors, movingTiles, left, right, top, bottom, time, strength, ink, season) {
    const orders = [];
    for (let row = top; row < bottom; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col, tile = s.tiles[pos];
      if (movingTiles?.has(pos) || !foliageMoves(s, pos, indoors)) continue;
      drawWindPlant(g, s, pos, ink, season, time, strength);
      if (tile.order && tile.order !== 'wood') orders.push(pos);
    }
    for (const pos of orders) drawOrder(g, pos % W * T, Math.floor(pos / W) * T, s.tiles[pos].order);
  }
  // Terrain is already lit and cached. Cut the silhouettes of nearer objects
  // out of the actor instead of repainting those objects above the lighting.
  const depthLayer = document.createElement('canvas');
  const depthBrush = depthLayer.getContext('2d');
  const raisedProps = new Set(['hut','damagedHut','pantry','infirmary','beacon','oldMill','ruins','barricade',
    'smelter','stove','heater','cooler','generator','battery','powerStation','kitchen','butcherTable',
    'shelf','lamp','stonecutter','gearBench','researchBench','dryingRack','cistern','latrine','privacyScreen',
    'washstand','bathroom','table']);
  function maskForeground(g, pos, depth) {
    const { s, ink, season, movingTiles, blend, indoors, windTime, windStrength } = depth;
    const tile = s.tiles[pos], work = movingTiles?.get(pos);
    if (work) {
      snowDetail(g,season.snow,snow => drawMovingTile(g,s,work,blend,ink,snow));
    } else if (indoors && tile.type === 'tree' && foliageMoves(s,pos,indoors)) {
      drawWindPlant(g,s,pos,ink,season,windTime,windStrength);
    } else if (C.walls.includes(tile.type)) {
      const mask = wallMask(offset => neighboringWalls(s.tiles,pos,offset));
      drawWallRim(g,pos%W*T,Math.floor(pos/W)*T-(story() ? 3 : 0),mask);
    } else if (tile.type === 'fence') {
      drawFence(g,pos%W*T,Math.floor(pos/W)*T,wallMask(offset => neighboringWalls(s.tiles,pos,offset,false,true)));
    } else {
      if (tile.type === 'tree' && treeBehindStructure(s,pos)) g.globalAlpha = .58;
      drawTileObject(g,s,pos,ink,season.snow >= .5);
      g.globalAlpha = 1;
    }
  }
  function drawWithDepth(g, actor, depth) {
    if (!depth) return actor.draw(g);
    const { x, y } = actor, { s, transform, movingTiles } = depth;
    // Interpolate depth with the feet, not the destination tile. At equal
    // depth a walker crossing a tree cell is in front of its trunk.
    const first = Math.max(0, Math.floor((y-15)/T)+1);
    const left = Math.max(0, Math.floor((x-22)/T));
    const right = Math.min(W-1, Math.floor((x+22)/T));
    let ox, oy, w, h, lastAnchor;
    for (let row=first; row<Math.min(H,first+2); row++) for (let col=left; col<=right; col++) {
      const cell = row*W+col, pos = C.buildingAnchor(s,cell);
      if (pos === lastAnchor || pos === actor.strikeTarget) continue;
      const tile = s.tiles[pos], type = tile.type;
      if (type === 'tree') {
        // The cached crown extends 41 units above the trunk, plus a small
        // allowance for rotation. Most trees cannot reach across two rows.
        const top = row*T + treeFootY - 41*treeHeightScale(pos,treeKind(pos,tile)) - 2;
        if (top > y+8 && !movingTiles?.has(pos)) continue;
      } else if (movingTiles?.get(pos)?.type !== 'tree' && (row*T > y+(isCabin(type) ? 30 : 20) ||
          !(raisedProps.has(type) || veinTypes.has(type) || C.walls.includes(type) || type === 'fence'))) continue;
      lastAnchor = pos;
      if (ox === undefined) {
        // Match the main canvas pixel grid, including fractional pans and retina scaling.
        const { a, d, e, f } = transform;
        w = Math.ceil(4*T*a)+2;
        h = Math.ceil(4*T*d)+2;
        if (depthLayer.width < w) depthLayer.width = w;
        if (depthLayer.height < h) depthLayer.height = h;
        ox = Math.floor(a*(x-2*T)+e);
        oy = Math.floor(d*(y-2*T)+f);
        depthBrush.clearRect(0,0,w,h);
        depthBrush.save();
        depthBrush.setTransform(a,0,0,d,e-ox,f-oy);
        actor.draw(depthBrush);
        depthBrush.globalCompositeOperation = 'destination-out';
      }
      maskForeground(depthBrush,pos,depth);
    }
    if (ox === undefined) return actor.draw(g);
    depthBrush.restore();
    g.save();
    g.resetTransform();
    g.drawImage(depthLayer,0,0,w,h,ox,oy,w,h);
    g.restore();
  }
  const fogRaster = document.createElement('canvas');
  let fogFrame, fogTileset;
  // Only the last readable print of each unseen animal gets a pin.
  function drawGameTracks(g,s,view,mapX,mapY,visibleTile,canSee) {
    const searches=s.huntSearches ?? [];
    const prints=C.visibleTracks(s);
    const signs=C.huntSigns(s,prints);
    if (!prints.length && !searches.length) return;
    g.save();
    const tips=[...signs,...searches];
    const ends=new Map(tips.map(mark=>[mark.animal,mark.pos]));
    for (const print of prints) {
      // Fresh footprints remain legible even while the quarry is in view.
      if (ends.get(print.animal)===print.pos || !visibleTile(print.pos) ||
          !ends.has(print.animal) && s.tick-print.tick>6) continue;
      const x=mapX+(print.pos%W+.5)*T*view.scale, y=mapY+(Math.floor(print.pos/W)+.5)*T*view.scale;
      g.fillStyle=print.until>s.tick?'#ffe5ab':'#c6c1ab';
      g.strokeStyle='#352920';
      g.lineWidth=1.5;
      for (const side of [-1,1]) {
        g.beginPath(); g.ellipse(x+side*2.7,y+side*1.6,1.9,3.4,.42,0,Math.PI*2); g.fill(); g.stroke();
      }
    }
    for (const mark of tips) {
      if (!visibleTile(mark.pos) || !canSee(mark.pos)) continue;
      const active=searches.includes(mark), old=s.tick>=mark.until;
      const x=mapX+(mark.pos%W+.5)*T*view.scale, y=mapY+(Math.floor(mark.pos/W)+.5)*T*view.scale;
      g.save();
      g.translate(x,y);
      const scale=Math.min(1.45,Math.max(1,T*view.scale/29));
      g.scale(scale,scale);
      g.lineWidth=1.6;
      g.strokeStyle=active?'#aaf4dc':old?'#dcd3bd':'#ffe19b';
      g.fillStyle=active?'#164542':'#32281f';
      g.beginPath(); g.arc(0,0,9,0,Math.PI*2); g.fill(); g.stroke();
      g.fillStyle=mark.kind==='boar'?'#ff9b72':g.strokeStyle;
      const hoof=mark.kind!=='rabbit';
      for (const side of [-1,1]) {
        g.beginPath(); g.ellipse(2.65*side,0,hoof?2.1:1.55,hoof?4.7:3.9,.26*side,0,Math.PI*2); g.fill();
        if (!hoof || mark.kind==='boar') {
          g.beginPath(); g.arc(4*side,4.7,1.3,0,Math.PI*2); g.fill();
        }
      }
      g.restore();
    }
    g.restore();
  }
  function drawExploration(g, vision) {
    if (!vision) return;
    if (fogFrame !== vision || fogTileset !== activeTileset) {
      fogTileset = activeTileset;
      fogRaster.width = W; fogRaster.height = H;
      const brush = fogRaster.getContext('2d');
      const mask = brush.createImageData(W, H);
      for (let pos = 0; pos < vision.visible.length; pos++) {
        if (vision.visible[pos]) continue;
        const offset = pos * 4;
        if (story()) {
          // A separate wash independent of undiscovered terrain and resources.
          const value = groundShade(pos % W, Math.floor(pos / W), 1729);
          mask.data[offset] = 16 + value * .57;
          mask.data[offset + 1] = 29 + value;
          mask.data[offset + 2] = 43 + value;
        } else {
          mask.data[offset] = 27; mask.data[offset + 1] = 32; mask.data[offset + 2] = 31;
        }
        mask.data[offset + 3] = vision.explored[Math.floor(pos / 6)] & 1 << (pos % 6) ? 161 : 255;
      }
      brush.putImageData(mask, 0, 0);
      fogFrame = vision;
    }
    g.save();
    g.imageSmoothingEnabled = true;
    g.drawImage(fogRaster, 0, 0, WIDTH, HEIGHT);
    g.restore();
  }
  function snowfall(g, width, height, timestamp) {
    const count = Math.min(80, Math.round(width * height / 6800));
    for (let layer = 0; layer < 2; layer++) {
      g.beginPath();
      for (let i = layer; i < count; i += 2) {
        const drift = Math.sin(timestamp / 970 + i) * 5;
        const x = (noise(i * 7 + 19) * width + width + drift) % width;
        const y = (noise(i * 13 + 29) * height + timestamp / (26 + layer * 14)) % height;
        const radius = layer ? 1.57 : .88;
        g.moveTo(x + radius, y);
        g.arc(x, y, radius, 0, Math.PI * 2);
      }
      g.fillStyle = layer ? '#fffdf5e0' : '#e0f3ffad';
      g.fill();
    }
  }
  const puddle = new Path2D('M-10 .2Q-8-1-3-1L-5-1.8Q-4-2.7 3-2.3L5-1.9 1-1Q10-1 9 .3L5 1 7 1.4Q1 2.4-6 2L-2 1Z');
  const reflection = new Path2D('M-8 .3L-2 .1M-3-1.8H1M4 .2H7M-.5 1.4H2');
  function wetGround(g, s, bounds, canSee, intensity, daylight) {
    const scatter = illustration.sample;
    g.save();
    g.globalAlpha *= intensity * (.68 + .32 * daylight);
    g.lineCap = 'round';
    for (let row=bounds.top; row<bounds.bottom; row++) for (let col=bounds.left; col<bounds.right; col++) {
      const pos = row*W+col, tile = s.tiles[pos];
      if (!canSee(pos) || tile.order || tile.stockpile || tile.site) continue;
      const road = tile.type === 'path';
      const seed = pos*23;
      if ((!road && tile.type !== 'grass') || scatter(seed) > (road ? .26 : .09)) continue;
      g.save();
      g.translate(col*T+9+scatter(seed+1)*6,row*T+6+scatter(seed+2)*13);
      g.scale((.48+.65*scatter(seed+3))*(scatter(seed+4)<.5 ? -1 : 1),.55+.67*scatter(seed+5));
      g.lineWidth = .67;
      g.fillStyle = road ? '#72bace88' : '#427fa266';
      g.fill(puddle);
      g.strokeStyle = '#cef7ffc9';
      g.stroke(reflection);
      g.restore();
    }
    g.restore();
  }
  function rainImpact(g, x, y, age, water, slant, strength) {
    const phase = age / (water ? 410 : 165);
    if (phase >= 1) return;
    g.globalAlpha = strength * (1-phase);
    const radius = 1 + (water ? 8 : 4) * phase;
    g.beginPath();
    g.ellipse(x,y,radius,radius*.34,0,.18,Math.PI*1.78);
    if (water && phase>.23) {
      g.moveTo(x+radius*.55,y);
      g.ellipse(x,y,radius*.55,radius*.18,0,0,Math.PI*1.25);
    }
    g.lineWidth = .72;
    g.strokeStyle = water ? '#d2fcff' : '#c9eeffac';
    g.stroke();
    if (age >= 135) return;
    // Two beads arc away from the contact point, carried a little downwind.
    const t = age/135, h = 12*t*(1-t), drift = slant*t*2;
    g.beginPath();
    g.moveTo(x+drift-t*3,y-h*.7);
    g.lineTo(x+drift-t*2.6,y-h*.7+.65);
    g.moveTo(x+drift+t*3.6,y-h);
    g.lineTo(x+drift+t*3.2,y-h+.95);
    g.strokeStyle = '#eefcff';
    g.lineWidth = .91;
    g.stroke();
  }
  const rainSurfaces = new Set(['grass','path','bridge','platform']);
  const rainTints = ['#b2d8ec69','#c3e6fb75','#d6f3ff78'];
  function rainfall(g, s, bounds, time, storm, canSee, density, opacity) {
    const scatter = illustration.sample;
    const gust = Math.sin(time/1670) + .43*Math.sin(time/690);
    const wind = storm ? .52 + gust*.12 : .21 + gust*.055;
    const trails = [new Path2D(),new Path2D(),new Path2D()], tips = new Path2D();
    g.save();
    g.lineCap = 'round';
    // Each drop is seeded by its landing cell and cycle. Include landings
    // beyond the viewport so the whole flight stays fixed when panning.
    const lanes = storm ? 2 : 1;
    for (let row=bounds.top; row<bounds.bottom+6; row++) for (let col=bounds.left; col<bounds.right+5; col++) {
      for (let lane=0; lane<lanes; lane++) {
        const seed = ((row*(W+8)+col)*2+lane)*17;
        if (scatter(seed) > density) continue;
        const period = (storm ? 580 : 690) + 300*scatter(seed+1);
        const elapsed = time + period*scatter(seed+2);
        const cycle = Math.floor(elapsed/period), age = elapsed % period;
        const key = seed + Math.imul(cycle, 104729);
        const x = (col+scatter(key+3))*T, y = (row+scatter(key+4))*T;
        const depth = Math.floor(3*scatter(key+5));
        const fall = (storm ? 350 : 425) - depth*48;
        const slope = wind + (scatter(key+6)-.5)*.09;
        if (age >= fall) {
          if (age-fall>410 || col>=bounds.right || row>=bounds.bottom) continue;
          const pos = row*W+col;
          if (!canSee(pos)) continue;
          const tile = s.tiles[pos], water = !tile.floor && wet(tile.type) && tile.type!=='bridge' && tile.type!=='wreck';
          if (water || depth === 2 && rainSurfaces.has(tile.type)) {
            rainImpact(g,x,y,age-fall,water,slope,opacity*(water ? .77 : .83));
          }
          continue;
        }
        const distance = (1-age/fall)*(92+scatter(key+7)*36);
        const length = (4+depth*3.4+scatter(key+8)*5)*(storm ? 1.22 : 1)*Math.min(1,age/55);
        const px = x-distance*slope, py = y-distance;
        trails[depth].moveTo(px-length*slope,py-length);
        trails[depth].lineTo(px,py);
        if (depth>0) {
          tips.moveTo(px-length*slope*.31,py-length*.31);
          tips.lineTo(px,py);
        }
      }
    }
    g.restore();
    return {trails,tips};
  }
  function drawRainStreaks(g, view, {trails,tips}) {
    g.lineCap = 'round';
    const stroke = Math.max(.72,Math.min(1.7,1.3/view.scale));
    for (let i=0;i<3;i++) {
      g.lineWidth = (.45+.2*i)*stroke;
      g.strokeStyle = rainTints[i];
      g.stroke(trails[i]);
    }
    g.lineWidth = .85*stroke;
    g.strokeStyle = '#e7fcff88';
    g.stroke(tips);
  }
  const chatter = new Path2D('M-7-2Q-7-6-3-6H3Q7-6 7-2V0Q7 3 3 3H0L-3 5.5V3Q-7 3-7 0Z');
  const stressBolt = new Path2D('M.5-5L-2.6-.6H-.5L-1.6 2 2.8-2H.6L2-5Z');
  const smallHeart = new Path2D('M0 1.8Q-4-.7-3-3Q-2-5 0-3Q2-5 3-3Q4-.7 0 1.8Z');
  const vigilFlame = new Path2D('M.3-7Q.2-5 1.5-4C3-2.2 1.1-.7 0-.8Q-2.6-1-2-3.1Q-1.6-4.9.3-7Z');
  function drawPastime(g, c, x, y, phase) {
    const t = c.task, worried = C.crisis(t);
    if (t.kind === 'remembrance' && !t.path.length) {
      g.save(); g.translate(x,y-25);
      inkShape(g,chatter,'#443149','#241c2a');
      rect(g,'#f9cd91',-1.7,-.85,3.4,2.7);
      rect(g,'#fff2bf',-1.33,-.77,1.14,2.52);
      g.scale(1,1+.06*Math.sin(phase*Math.PI*2));
      inkShape(g,vigilFlame,'#ff9945',null);
      inkOval(g,'#fff7b2',0,-2.36,1.02,1.43);
      g.restore();
      return;
    }
    if (!worried && (t.partner === undefined || t.path.length || !t.work)) return;
    const support = t.kind === 'support';
    g.save();
    g.translate(x, y-25+Math.sin(phase*Math.PI)*.9);
    inkShape(g, chatter, worried ? '#823744' : support ? '#ffdcc0' : '#f8edc9', '#1d2933');
    if (worried) inkShape(g, stressBolt, '#ffdb71', null);
    else if (support) inkShape(g, smallHeart, '#af3c3b', null);
    else for (let i=-1;i<=1;i++) inkOval(g,'#23505c',i*3.2,-1.2-.84*Math.cos(phase*Math.PI*2+i*1.6),.89,.89);
    g.restore();
  }
  const temperatureBands = [
    { max:-1, label:'Мороз', range:'< 0', rgb:[77, 132, 255], opacity:159 },
    { max:15, label:'Холодно', range:'0…15', rgb:[75, 209, 250], opacity:131 },
    { max:24, label:'Комфорт', range:'16…24', rgb:[78, 223, 157], opacity:112 },
    { max:30, label:'Тепло', range:'25…30', rgb:[255, 184, 70], opacity:144 },
    { max:Infinity, label:'Жарко', range:'> 30', rgb:[250, 76, 52], opacity:159 }
  ];
  const temperatureBand = value => temperatureBands.find(band => Math.round(value) <= band.max);
  const beautyBands = [
    { max:-6, label:'Мрачно', range:'≤ −6', rgb:[237, 74, 97], opacity:161 },
    { max:-1, label:'Неуютно', range:'−5…−1', rgb:[255, 156, 74], opacity:144 },
    { max:0, label:'Нейтрально', range:'0', rgb:[129, 150, 178], opacity:86 },
    { max:5, label:'Приятно', range:'+1…+5', rgb:[166, 215, 83], opacity:113 },
    { max:Infinity, label:'Прекрасно', range:'≥ +6', rgb:[32, 225, 190], opacity:142 }
  ];
  const beautyBand = value => beautyBands.find(band => value <= band.max);
  // One pixel per map cell. Paint only newly visible chunks when panning and
  // reuse the texture across animation frames, even when the pointer moves.
  const surveyLayers = new WeakMap();
  function drawSurveyLayer(g, survey, bounds, tilePixels, sight, thermal = false) {
    // At atlas scale several cells fit beneath a single label. Sample a block
    // only on a fully revealed map; never stretch a visible cell across fog.
    const stride = sight || tilePixels >= 7 ? 1 : tilePixels >= 4 ? 2 : tilePixels >= 2 ? 4 : 8;
    let layer = surveyLayers.get(survey);
    if (!layer || layer.stride !== stride) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(W/stride); canvas.height = Math.ceil(H/stride);
      layer = { canvas, ctx:canvas.getContext('2d'), ready:new Set(), stride };
      surveyLayers.set(survey,layer);
    }
    const size = 16*stride;
    for (let y = bounds.top - bounds.top % size; y < bounds.bottom; y += size) {
      for (let x = bounds.left - bounds.left % size; x < bounds.right; x += size) {
        const key = y * W + x;
        if (layer.ready.has(key)) continue;
        const w = Math.ceil(Math.min(size, W-x)/stride), h = Math.ceil(Math.min(size, H-y)/stride);
        const block = layer.ctx.createImageData(w,h);
        let offset = 0;
        for (let j=0; j<h; j++) for (let i=0; i<w; i++,offset+=4) {
          const col = Math.min(W-1,x+i*stride+(stride>>1)), row = Math.min(H-1,y+j*stride+(stride>>1));
          const pos = row*W+col;
          if (sight && !sight.visible[pos]) continue;
          const rating = survey.read(pos);
          if (rating == null) continue;
          const band = thermal ? temperatureBand(rating) : beautyBand(rating.score);
          block.data.set(band.rgb,offset);
          block.data[offset+3] = band.opacity;
        }
        layer.ctx.putImageData(block,x/stride,y/stride);
        layer.ready.add(key);
      }
    }
    g.save();
    g.imageSmoothingEnabled = false;
    g.drawImage(layer.canvas,0,0,layer.canvas.width*stride*T,layer.canvas.height*stride*T);
    g.restore();
  }
  const temperatureBadge = roundedPath(-21,-10,42,20,6);
  function drawTemperatures(g, s, view, bounds, layer, canSee) {
    const { survey, pos, value } = layer, step = view.scale*T;
    const { left, right, top, bottom } = bounds;
    const focused = value != null && canSee(pos);
    const focusRoom = focused && survey.roomAt(pos);
    const focusX = view.x + (pos%W+.5)*step, focusY = view.y + (Math.floor(pos/W)+.5)*step;
    const size = Math.max(step,8);
    g.save();
    g.textAlign = 'center';
    const badge = (x,y,degrees,highlight) => {
      g.save();
      g.translate(x,y);
      g.fillStyle = highlight ? '#122331ed' : '#122331c9';
      g.fill(temperatureBadge);
      g.fillStyle = highlight ? '#fff3cb' : '#fff';
      g.font = 'bold ' + (highlight ? 13 : 12) + 'px system-ui';
      g.fillText(Math.round(degrees)+'°',0,4);
      g.restore();
    };
    // Reserve two adjacent visible floor cells for each label. Leave furniture legible.
    if (step >= 23) {
      const key = [left,right,top,bottom].join('/');
      if (layer.boundsKey !== key) {
        layer.boundsKey = key;
        layer.labels = new Map();
        const floor = cell => canSee(cell) && survey.covered[cell] && ['grass','path','platform'].includes(s.tiles[cell].type);
        for (let y=top; y<bottom; y++) for (let x=left; x+1<right; x++) {
          const cell = y*W+x;
          if (!floor(cell) || !floor(cell+1)) continue;
          const room = survey.roomAt(cell);
          if (room && !layer.labels.has(room)) layer.labels.set(room,cell);
        }
      }
      for (const [room,cell] of layer.labels) {
        if (room === focusRoom) continue;
        const x = view.x + (cell%W+1)*step, y = view.y + (Math.floor(cell/W)+.5)*step;
        if (focused && Math.abs(x-focusX)<44 && Math.abs(y-focusY)<size/2+34) continue;
        badge(x,y,room.temperature,false);
      }
    }
    if (focused) {
      g.lineWidth = 2;
      g.strokeStyle = '#fff3cb';
      g.strokeRect(focusX-size/2,focusY-size/2,size,size);
      badge(focusX,focusY-size/2-14,value,true);
    }
    g.restore();
  }
  function drawBeautyFocus(g, view, pos, cells, room) {
    const size = view.scale*T;
    const px = cell => Math.round(view.x+(cell%W)*size);
    const py = cell => Math.round(view.y+Math.floor(cell/W)*size);
    const x = px(pos), y = py(pos);
    g.save();
    if (room?.cells) {
      const border = new Path2D();
      for (const cell of room.cells) {
        const l = px(cell), t = py(cell), r = px(cell+1), b = py(cell+W);
        if (!room.cells.has(cell-W)) { border.moveTo(l,t); border.lineTo(r,t); }
        if (!room.cells.has(cell+W)) { border.moveTo(l,b); border.lineTo(r,b); }
        if (!room.cells.has(cell-1)) { border.moveTo(l,t); border.lineTo(l,b); }
        if (!room.cells.has(cell+1)) { border.moveTo(r,t); border.lineTo(r,b); }
      }
      g.lineWidth = 3.5; g.strokeStyle = '#12242dc9'; g.stroke(border);
      g.lineWidth = 1.6; g.strokeStyle = '#ffdb91'; g.stroke(border);
    }
    if (size >= 18) {
      for (const cell of cells) {
        const left = px(cell.pos), top = py(cell.pos);
        g.fillStyle = '#fff6ca25'; g.fillRect(left,top,size,size);
        g.strokeStyle = '#fff4bd87'; g.lineWidth = 1; g.strokeRect(left,top,size,size);
      }
    }
    const span = Math.max(9, Math.round(size));
    const box = roundedPath(x+(size-span)/2, y+(size-span)/2, span, span, 2);
    g.lineWidth = 4; g.strokeStyle = '#11202b'; g.stroke(box);
    g.lineWidth = 2; g.strokeStyle = '#fff4b1'; g.stroke(box);
    if (size >= 24) {
      g.font = 'bold ' + Math.min(15,Math.max(11,Math.floor(size*.33))) + 'px system-ui';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const cell of cells) {
        if (!cell.value) continue;
        const label = (cell.value > 0 ? '+' : '−') + Math.abs(cell.value);
        const w = Math.ceil(g.measureText(label).width)+7, h = Math.min(20,Math.max(15,size*.46));
        const cx = px(cell.pos)+size*.5, cy = py(cell.pos)+size*.67;
        const good = cell.value > 0;
        inkShape(g,roundedPath(cx-w/2,cy-h/2,w,h,4),good ? '#0c342fed' : '#501f29f5',good ? '#79edcb' : '#ff9878');
        g.fillStyle = good ? '#c1ffe4' : '#ffe3bd';
        g.fillText(label,cx,cy+.3);
      }
    }
    g.restore();
  }

  function drawWorkProgress(g, s, pos, view, pending) {
    const job = visibleWorkProgress(s, pos, pending);
    if (!job) return;
    const cells = C.buildingCells(s, pos);
    const xs = cells.map(cell => cell % W), ys = cells.map(cell => Math.floor(cell / W));
    const size = T * view.scale, width = Math.min(68,Math.max(40,size*1.22));
    const x = Math.round(view.x + (Math.min(...xs)+Math.max(...xs)+1)*.5*size - width*.5);
    const y = Math.round(view.y + Math.min(...ys)*size - (s.tiles[pos].type === 'tree' ? .66 : .27)*size - 9);
    g.save();
    inkShape(g, roundedPath(x-1,y-1,width+2,9,3.8), '#172230', '#f9d397');
    const fill = (width-2)*job.fraction;
    if (fill > 0) {
      inkShape(g, roundedPath(x+1,y+1,fill,5,Math.min(2,fill*.5)), '#57d5a8', null);
      rect(g, '#e3ffc7', x+1,y+1,fill,1.35);
    }
    for (let i=1;i<4;i++) rect(g, '#1423339c',x+width*i/4,y+1,1,5);
    g.restore();
  }

  function render(canvas, s, view, timestamp, blend, selected, target, placing, draft = [], validDraft = [], effects = [],
    reduced = false, graphics = 'pixel', { rotation, group, formation, objectSelection, showRoofs, showStockpiles, beauty, temperature, selectionBox, zoneEdit, penPreview, reinstall, walked,
      animal: selectedAnimal, cargo, body, defense, tactic, lighting = true, ambientTime = timestamp, ambientMotion = !reduced } = {}) {
    setMap(Colony.forMap(s.mapVersion));
    if (activeTileset !== graphics) {
      activeTileset = graphics;
      invalidateTerrain();
    }
    const ink = cool(graphics), layer = wardrobeLayer(s.weather);
    const season = C.seasonTransition(s, reduced ? 1 : blend);
    const skies = season.sky === 1 ? [[s.weather,1]] :
      [[season.from,1-season.sky],[season.to,season.sky]];
    const width = view.width ?? canvas.width, height = view.height ?? canvas.height;
    const viewport = { width, height };
    const g = canvas.getContext('2d');
    g.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const tilePixels = T * view.scale;
    const large = s.mapVersion === 3;
    const lowDetail = large && Math.min(W, width / tilePixels) * Math.min(H, height / tilePixels) > 2300;
    const sight = C.vision(s);
    const canSee = pos => !sight || sight.visible[pos];
    if (sight) effects = effects.filter(event => canSee(event.pos));
    const tracks = Battle.tracks(effects,timestamp,reduced);
    const tacticalIds = tactic ? new Set(tactic.targets.map(actor => actor.id)) : null;
    const combatFocus = s.colonists.find(c => c.id === selected)?.combatFocus;
    const illustratedSky = story() && lighting && !lowDetail;
    const animateFoliage = (ambientMotion || illustratedSky) && !lowDetail;
    const drawRoofs = !lowDetail && (showRoofs || C.buildLayer(placing) === 'roof');
    const drawWeather = !lowDetail && skies.some(([sky, opacity]) => opacity && ['rain','storm','cold','wind'].includes(sky));
    let cover = drawRoofs || drawWeather ? C.indoorTiles(s) : null;
    const activeWork = new Map(), movingTiles = reduced ? null : new Map();
    const seats = C.colonies(s);
    const activities = seats.flatMap(C.workActivity);
    const diners = lowDetail ? null : diningFrame(s,seats,activities,reduced);
    const pending = pendingWork(s, reduced || lowDetail ? 1 : blend, activities);
    const { loads, piles } = cargoFrame(s,seats,activities,reduced || lowDetail ? 1 : blend);
    const terrain = workTerrain(s, pending, loads);
    if (cover) {
      const current = cover;
      for (const [pos, { activity }] of pending) {
        const order = terrain.tiles[pos].order;
        if (!activity?.before || C.buildLayer(order) !== 'roof') continue;
        if (cover === current) cover = current.slice();
        cover[pos] = order === 'removeRoof';
      }
    }
    const roofOverlay = drawRoofs ? cover : null;
    const delayedDrops = new Set();
    for (const { activity } of pending.values()) {
      for (const pos of activity?.drops ?? []) delayedDrops.add(pos);
    }
    if (!lowDetail) for (const activity of activities) {
      const motion = workAnimation(activity);
      if (!motion) continue;
      const work = { ...activity, motion };
      work.contact = workContact(work, blend);
      if ((motion==='forge' || motion==='fire') && foundryColors[work.metal] && work.total) {
        work.station = workshopFrame(s,work,blend,reduced);
      }
      if (motion==='steam' && work.total) work.station = kitchenFrame(s,work,blend,reduced);
      if (work.job==='build' && activities.some(a=>a.transfer==='site' && a.actor===work.actor)) work.start = .23;
      if (work.job === 'forage') work.pick = berryPose(work, reduced ? 0 : blend, s.seed, reduced);
      work.aim = work.pos;
      if (motion === 'forge' || motion === 'build') {
        const cells = C.buildingCells(terrain, work.pos);
        for (const cell of cells) {
          if (C.distance(cell, work.origin) < C.distance(work.aim, work.origin)) work.aim = cell;
        }
      }
      activeWork.set(work.actor, work);
      if (motion === 'splash') continue;
      const tile = s.tiles[work.pos];
      if ((motion === 'wood' && work.type === 'tree') ||
          tile.type === work.type && !(veinTypes.has(tile.type) && veinConnections(s.tiles, work.pos)) &&
          (C.crops.includes(tile.type) || C.berryBush(tile) ||
          ['tree', 'rock', 'boulder', 'ironVein', 'copperVein', 'wildHerbs'].includes(tile.type))) {
        movingTiles?.set(work.pos, work);
      }
    }
    if (lowDetail) overviewTerrain(s, ink);
    else if (!large) landscape(s, ink, viewport, view, movingTiles, animateFoliage, season.snow, terrain);
    const mapX = view.x, mapY = view.y;
    const lightingPass = lighting && !lowDetail && !placing && canvas.id === 'world' ? window.ColonyLighting : null;
    if (canvas.id === 'world' && !lightingPass) window.ColonyLighting?.hide();
    const lights = [];
    const addLight = (x, y, radius, strength) => {
      if (lightingPass) lights.push({ x: mapX + x * view.scale, y: mapY + y * view.scale, radius: radius * view.scale, strength });
    };
    const mist = g.createLinearGradient(0, 0, 0, height);
    mist.addColorStop(0, ink ? '#242026' : '#231d1a');
    mist.addColorStop(.48, ink ? '#3d373f' : '#423930');
    mist.addColorStop(1, ink ? '#242028' : '#28221d');
    g.imageSmoothingEnabled = true;
    rect(g, mist, 0, 0, width, height);
    g.save();
    g.translate(mapX, mapY);
    g.scale(view.scale, view.scale);
    g.beginPath(); g.rect(0, 0, WIDTH, HEIGHT); g.clip();
    if (lowDetail) {
      g.imageSmoothingEnabled = story();
      g.drawImage(overview, 0, 0, WIDTH, HEIGHT);
      g.imageSmoothingEnabled = true;
    } else if (large) drawTerrainChunks(g, s, ink, canvas, movingTiles, animateFoliage, season.snow, terrain);
    else {
      const surface = (ground.false ?? ground.true).surface;
      drawTerrainPair(g, ground, season.snow, groundBounds[0] * T - SIDE, groundBounds[1] * T - OVERHANG,
        surface.width / rasterScale, surface.height / rasterScale);
    }
    const left = Math.max(0, Math.floor(-view.x / view.scale / T) - 1);
    const right = Math.min(W, Math.ceil((width - view.x) / view.scale / T) + 1);
    const firstRow = Math.max(0, Math.floor(-view.y / view.scale / T) - 1);
    const lastRow = Math.min(H, Math.ceil((height - view.y) / view.scale / T) + 1);
    const visibleTile = pos => pos % W >= left && pos % W < right && Math.floor(pos / W) >= firstRow && Math.floor(pos / W) < lastRow;
    const hour = ((s.tick % DAY + 12 + blend) % DAY) / 2;
    const daylight = Math.max(0, Math.min(1, (hour - 5) / 3, (23 - hour) / 4));
    const bounds = { left, right, top: firstRow, bottom: lastRow };
    // Impacts belong below the actors. Keep the matching airborne strokes
    // for the foreground, after lighting and clipping out the interiors.
    const rain = {};
    let outdoors;
    if (drawWeather) {
      outdoors = new Path2D();
      outdoors.rect(0,0,WIDTH,HEIGHT);
      for (let row=firstRow; row<lastRow; row++) for (let col=left; col<right; col++) {
        const pos = row*W+col;
        if (cover[pos] && canSee(pos)) outdoors.rect(col*T,row*T,T,T);
      }
      const density = Math.min(1, view.scale*view.scale*.75, 920*tilePixels*tilePixels/(width*height));
      for (const [sky, opacity] of skies) {
        if (!opacity || sky !== 'rain' && sky !== 'storm') continue;
        g.save();
        g.clip(outdoors,'evenodd');
        const storm = sky === 'storm';
        wetGround(g,s,bounds,canSee,opacity*(storm ? 1 : .74),daylight);
        rain[sky] = rainfall(g,s,bounds,reduced || !ambientMotion ? 0 : ambientTime,storm,canSee,density,opacity);
        g.restore();
      }
    }
    const animals = [...new Set(seats.flatMap(C.activeAnimals))], crew = C.campCrew(s), visitors = C.visibleVisitors(s);
    if (!lowDetail && s.grime) for (const key of Object.keys(s.grime)) {
      const pos = Number(key);
      if (visibleTile(pos) && canSee(pos)) drawGrime(g,pos,s.grime[pos]);
    }
    if (illustratedSky) sunShadows(g, terrain, view, width, height, bounds, hour, daylight, blend, movingTiles, canSee,
      { crew, visitors, animals, activeWork }, season);
    const indoors = animateFoliage && (large ? C.enclosedTiles(s) : landscapeRooms);
    const windTime = ambientTime / 590, windStrength = ambientMotion ?
      gustStrength(season.from) * (1-season.sky) + gustStrength(season.to) * season.sky : 0;
    if (animateFoliage) drawWindFoliage(g, s, indoors, movingTiles, left, right, firstRow, lastRow,
      windTime, windStrength, ink, season);
    if (!reduced) for (const work of activeWork.values()) {
      if (visibleTile(work.pos) && movingTiles.has(work.pos)) {
        snowDetail(g, season.snow, snow => drawMovingTile(g, s, work, blend, ink, snow));
      }
    }
    // Keep cuts through rest ticks. Only the unfinished task or the held
    // contacts own progress, so a cancelled job leaves no stale damage.
    if (!lowDetail) for (const seat of seats) for (const c of seat.colonists) {
      const work = activeWork.get(c.id);
      if (work ? work.motion !== 'wood' && work.motion !== 'mine' :
          !c.task?.work || c.task.job !== 'wood' && C.workType(c.task.job) !== 'mine') continue;
      const {pos} = work ?? c.task;
      if (!visibleTile(pos) || !canSee(pos)) continue;
      const origin = work?.origin ?? c.pos;
      const type = work?.type ?? s.tiles[pos].type;
      if (!reduced && work?.motion === 'mine' && work.before && blend>=work.contact) {
        const t = (blend-work.contact)/(1-work.contact);
        for (const [cell,tile] of work.before) {
          if (canSee(cell) && veinTypes.has(tile.type)) drawCollapse(g,cell,tile.type,t);
        }
        continue;
      }
      const x = pos%W*T+12, y = Math.floor(pos/W)*T;
      const held = pending.get(pos);
      if (s.tiles[pos].type !== type && !held) {
        if (type==='tree' && !reduced && work) {
          const landing = woodLandingPhase(work.strike);
          if (blend>=landing) {
            g.save();
            g.translate(x+workDirection(pos,origin)*23,y+treeFootY);
            drawDust(g,(blend-landing)/(1-landing),true);
            g.restore();
          }
        }
        continue;
      }
      const fraction = held?.activity ? held.done/held.activity.total :
        work?.total && c.task?.pos===pos ? c.task.work/work.total : C.workProgress(seat,pos)?.fraction;
      g.save();
      g.translate(x,y);
      drawDamage(g,pos,origin,type,fraction);
      g.restore();
    }
    for (let row = firstRow; !lowDetail && row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col;
      const tile = terrain.tiles[pos];
      if (!C.entrances.includes(tile.type)) continue;
      g.save();
      g.translate((col + .5) * T, (row + .5) * T);
      const turn = tile.rotation ?? doorRotation(terrain.tiles, pos, false);
      const open = C.doorAmount(s, pos, blend, reduced);
      if (tile.type === 'door') {
        const joinsTop = story() && C.walls.includes(terrain.tiles[pos - W]?.type);
        illustration.portal(g, !!(turn & 1), open, season.snow, joinsTop);
      } else {
        g.rotate(turn * Math.PI / 2);
        drawGateRails(g, open);
      }
      g.restore();
    }
    const litRooms=new Map(), passingLights=[];
    if (!lowDetail && s.tick > 4 && daylight<1) {
      for (const work of activeWork.values()) {
        if (nightWorkshops.has(s.tiles[work.pos]?.type) && canSee(work.pos)) litRooms.set(work.pos,'shop');
      }
      for (const person of crew) {
        if (!canSee(person.pos) || !visibleTile(person.pos)) continue;
        if (person.task?.watch) {
          const [x,y]=C.settlerMotion(s,person,blend).point;
          passingLights.push({x:x*T+12,y:y*T+12,radius:46,power:.78});
        }
        // A bedside candle is extinguished once its occupant has settled.
        const bed=person.task?.kind==='bedtime' ? person.task.bed : person.task?.job==='rest' && person.task.pos;
        if (Number.isInteger(bed) && canSee(bed) && C.regularBed(s.tiles[bed]) &&
            C.distance(person.pos,bed)<=3 && !(person.sleepRun>=2)) litRooms.set(bed,'bed');
      }
      for (const [pos,kind] of litRooms) {
        const shop=kind==='shop';
        passingLights.push({x:pos%W*T+(shop?12:5),y:Math.floor(pos/W)*T+8,
          radius:shop?50:34,power:shop ? .73 : .56});
      }
    }
    if (illustratedSky) {
      if (s.tick > 4 && daylight < 1) {
        nightLights(g, terrain, view, width, height, bounds, 1 - daylight, ambientTime, reduced, canSee, passingLights);
      }
    }
    for (const [sky, opacity] of skies) {
      g.save();
      g.globalAlpha *= opacity;
      if (illustratedSky) illustration.weatherLight(g, sky, s.tick <= 4 ? 1 : daylight, ambientMotion ? ambientTime : 0,
        -mapX / view.scale, -mapY / view.scale, width / view.scale, height / view.scale);
      if (s.tick > 4 && (!illustratedSky || sky === 'clear' && daylight > 0)) skyLight(g, sky, hour, illustratedSky ? 1 : daylight,
        -mapX / view.scale, -mapY / view.scale, width / view.scale, height / view.scale, !!lightingPass);
      g.restore();
    }
    const sun = (season.from === 'clear' ? 1-season.sky : 0) + (season.to === 'clear' ? season.sky : 0);
    if (ambientMotion && !lowDetail) for (let row = firstRow; row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col, { type, floor } = s.tiles[pos];
      if (illustratedSky && sun > 0 && !floor && (type === 'tree' || C.berryBush(s.tiles[pos]))) {
        g.save();
        g.globalAlpha *= sun;
        illustration.pollen(g, col * T, row * T, pos, ambientTime, daylight);
        g.restore();
      }
      if (!floor && wet(type)) waterRipple(g, col * T, row * T, pos, type, ambientTime, s.weather === 'storm', daylight);
    }
    for (const work of activeWork.values()) if (visibleTile(work.pos)) {
      drawActivity(g, s, work, reduced ? 0 : blend, reduced, ambientTime);
      if (lightingPass && ['fire', 'forge', 'steam'].includes(work.motion)) {
        const last = C.buildingCells(s, work.pos).at(-1) ?? work.pos;
        const x = ((work.pos % W + last % W) / 2 + .5) * T;
        const y = ((Math.floor(work.pos / W) + Math.floor(last / W)) / 2 + .4) * T;
        addLight(x, y, 42, work.station ? .3+.51*work.station.heat : .67);
      }
    }
    if (beauty) drawSurveyLayer(g,beauty.survey,bounds,tilePixels,sight);
    if (temperature) drawSurveyLayer(g,temperature.survey,bounds,tilePixels,sight,true);
    beam(g, s, ambientTime, reduced);
    const zone = zoneEdit ?? (target !== null ? C.zoneAt(s, target) : null);
    const showAllStockpiles = showStockpiles || placing === 'stockpile' || placing === 'removeStockpile' ||
      (placing === 'expandZone' && zoneEdit?.type === 'stockpile');
    if (showAllStockpiles || zone?.type === 'stockpile')
      drawStockpiles(g, s, left, right, firstRow, lastRow, showAllStockpiles ? null : zone);
    if (!lowDetail && (zone || penPreview?.size))
      outlineArea(g, zone ? pos => C.inZone(s, pos, zone) : pos => penPreview.has(pos), left, right, firstRow, lastRow);
    else if (target !== null) outlineCells(g, C.buildingCells(terrain, target), '#e7bd88');
    if (!lowDetail) {
      const workCell = target !== null && C.productionCell(s, target);
      if (Number.isInteger(workCell)) outlineCells(g, [workCell], '#9ccbb6');
      for (const plan of Object.values(s.reinstalls ?? {})) {
        if (plan.cells.some(visibleTile)) outlineCells(g, plan.cells, '#9ccbb6');
      }
      for (const { item, placing, held } of loads.values()) {
        if (placing && held && item.cells?.some(visibleTile)) outlineCells(g,item.cells,'#9ccbb6');
      }
      if (reinstall) {
        const { source, target, rotation } = reinstall;
        const cells = C.reinstallCells(s, source, target, rotation);
        if (cells.length) {
          const x = target % W * T, y = Math.floor(target / W) * T;
          const type = s.tiles[source].type;
          g.save();
          g.globalAlpha = .67;
          if (cells.length > 1) drawSizedBuilding(g, x, y, type, rotation, cells.length, ink);
          else sprite(g, x, y, target, { ...s.tiles[source], rotation }, false, ink);
          g.restore();
          outlineCells(g, cells, '#9fe4ba');
        } else outlineCells(g, [target], '#efb1a2');
      }
    }
    if (placing) {
      g.strokeStyle = '#ead5a733';
      for (let x = 0; x <= WIDTH; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HEIGHT); g.stroke(); }
      for (let y = 0; y <= HEIGHT; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(WIDTH, y); g.stroke(); }
      const validCells = new Set(validDraft);
      for (const pos of draft) {
        const valid = validCells.has(pos);
        if (zoneEdit && (placing === 'trimZone' ? !valid : C.inZone(s, pos, zoneEdit))) continue;
        const x = pos % W * T, y = Math.floor(pos / W) * T;
        if (C.buildLayer(placing)) {
          outlineCells(g, [pos], valid ? '#d9ffe3' : '#ffbcaa');
          continue;
        }
        if (C.footprintSizes[placing]) {
          const turn = C.buildRotation(s, pos, placing, rotation);
          const cells = C.buildingFootprint(pos, placing, turn);
          for (const cell of cells) rect(g, valid ? '#9fe4ba60' : '#df745e66',
            cell % W * T + 1, Math.floor(cell / W) * T + 1, T - 2, T - 2);
          if (cells.length === C.footprintSizes[placing][0] * C.footprintSizes[placing][1]) {
            g.save(); g.globalAlpha = .7;
            drawSizedBuilding(g, x, y, placing, turn, cells.length, ink);
            g.restore();
          }
          outlineCells(g, cells, valid ? '#d9ffe3' : '#ffbcaa');
          continue;
        }
        const addition = valid && placing !== 'trimZone';
        rect(g, addition ? '#9fe4ba60' : '#df745e66', x + 1, y + 1, T - 2, T - 2);
        planMark(g, x, y, addition ? zoneEdit?.type ?? placing : 'cancel', addition ? '#d9ffe3' : '#ffbcaa',
          offset => validCells.has(wallNeighbor(pos, offset)) || neighboringWalls(s.tiles, pos, offset, true, fenceType(placing)), rotation, ink);
      }
    }
    trailMarks(g, s);
    for (const site of Colony.mapSites(s)) {
      const pos = Colony.landmarkPosition(site);
      const x = pos % W * T + 18, y = Math.floor(pos / W) * T + 4;
      poly(g, '#243c35', x, y, [[0,-5],[5,0],[0,5],[-5,0]]);
      poly(g, ['pond', 'spring'].includes(site.id) ? '#a4c5b6' : '#e5c17c', x, y, [[0,-3],[3,0],[0,3],[-3,0]]);
    }
    let powerReadout;
    for (let row = firstRow; !lowDetail && row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col;
      const tile = terrain.tiles[pos];
      if ((tile.type === 'generator' || tile.type === 'powerStation' || tile.type === 'battery') && canSee(pos)) {
        const x = col*T+12, y = row*T+14;
        if (tile.type === 'battery' && C.ownerOf(s, pos) === -1) {
          const net = powerReadout ??= C.gridStatus(s);
          const lit = Math.ceil(3 * net.charge / net.capacity);
          for (let i=0; i<3; i++) rect(g, i < lit ? '#acffb6' : '#263344', x-9, y+4-i*2.35, 3.5, 1.65);
        } else if (tile.type === 'powerStation') {
          inkOval(g,'#8efaff',x,y-12.65,3.65,.91);
          addLight(x,y-6,21,.36);
        } else if (tile.fueledAt + 8 > s.tick) {
          inkOval(g,'#fff197',x+5.8,y-.9,2.35,1.55);
          addLight(x+5,y,20,.54);
        }
      }
      if ((tile.forPrisoners || tile.medical !== undefined) && canSee(pos)) {
        const x=col*T+19, y=row*T+5;
        inkOval(g,'#1b2c39',x,y,4.7,4.7,true);
        if (C.medicalBed(tile)) {
          rect(g,'#ffc4ac',x-3,y-1,6,2);
          rect(g,'#ffc4ac',x-1,y-3,2,6);
        } else {
          rect(g,'#ffe7c0',x-3,y-1,6,2);
        }
        if (tile.forPrisoners) {
          const offset=C.medicalBed(tile)?-9:0;
          rect(g,'#263242',x-4+offset,y-3,8,6);
          for (const n of [-2,0,2]) rect(g,'#ffb34e',x+offset+n-.6,y-3,1.2,6);
        }
      }
      if ((tile.type === 'heater' || tile.type === 'cooler') && canSee(pos)) {
        const hot = tile.type === 'heater', x = col*T+12, y = row*T+13;
        g.save();
        g.globalCompositeOperation = 'screen';
        const glow = g.createRadialGradient(x, y, 0, x, y, 12);
        glow.addColorStop(0, hot ? '#ff8b38' : '#58eeff');
        glow.addColorStop(1, '#00000000');
        g.globalAlpha = tile.running ? .54 : .24 * (1-daylight);
        rect(g, glow, x-12, y-12, 24, 24);
        g.restore();
        if (tile.running) {
          inkOval(g, hot ? '#ffe393' : '#ceffff', x+8, y-9, 1.4, 1.4, true);
          addLight(x,y,23,.46);
        }
      }
      if (daylight<.94 && litRooms.has(pos)) {
        const shop=litRooms.get(pos)==='shop', x=col*T+(shop?12:5), y=row*T+8;
        const pulse=1+.07*Math.sin(flamePhase(ambientTime,pos,reduced));
        lampGlow(g,x,y,shop?21:15,(1-daylight)*.6*pulse);
        addLight(x,y,shop?40:28,(1-daylight)*.57);
        if (!shop) {
          rect(g,'#593433',x-2,y+2,4,2);
          rect(g,'#ffe8b6',x-1,y-1,2,4);
          paintFlames(g,x,y-1,flamePhase(ambientTime,pos,reduced),.18);
        }
      }
      if (illustratedSky && daylight < .94 && canSee(pos) && (tile.type==='beacon' || tile.type==='infirmary' ||
          tile.type==='hut' && hour>=18 && hour<22 || tile.type==='smelter' && litRooms.has(pos))) {
        const kiln = tile.type === 'smelter', tower = tile.type === 'beacon';
        const cells = kiln ? C.buildingCells(s,pos) : null;
        const center = kiln ? cells[Math.floor(cells.length/2)] : pos;
        const x = center%W*T + (kiln || tower ? 12 : 18);
        const y = Math.floor(center/W)*T + (kiln ? 9 : tower ? -1 : 14);
        if (canSee(center)) {
          g.save();
          g.globalCompositeOperation = 'screen';
          lampGlow(g,x,y,tower ? 16 : kiln ? 11 : 7,(1-daylight)*(tower ? .9 : .65));
          g.restore();
        }
      }
      const circle=tile.type==='hearth' && canSee(pos) && C.firesideLit(s,pos);
      const brazier = C.isLit(tile) || circle;
      if (tile.type === 'lamp' || brazier) {
        const lx = col * T + 12, ly = row * T + 7;
        const phase = flamePhase(ambientTime, pos, reduced);
        if (daylight < .93 && (!illustratedSky || canSee(pos))) {
          const strength = (1 - daylight) * (brazier ? .68 : 1) * (1 + .09 * Math.sin(phase));
          if (illustratedSky) {
            g.save();
            g.globalCompositeOperation = 'screen';
            lampGlow(g, lx, ly, brazier ? 13 : 17, .51 * strength);
            g.restore();
          }
          if (!illustratedSky) lampGlow(g, lx, ly, lightingPass ? 21 : 31, (lightingPass ? .4 : .66) * strength);
          addLight(lx, ly, illustratedSky ? 20 : brazier ? 48 : 66, .33 + .59 * strength);
        }
        if (circle) {
          lampGlow(g,lx,ly+6,30,.4+.06*Math.sin(phase));
          addLight(lx,ly+5,57,.9);
          paintFlames(g,lx-1,ly+8,phase,.7);
          for (let k=0;k<4;k++) {
            const u=(phase*.085+k*.25)%1;
            inkOval(g,'#ffe093',lx+Math.sin(k*7+u*5)*(2+u*4),ly-2-u*13,.63*(1-u),1-u,true);
          }
        }
        else if (tile.type === 'hearth') paintFlames(g,lx-1,ly+8,phase,tile.fireMode === 'high' ? .48 : .34);
        else paintFlames(g, lx, ly + (brazier ? 5 : -1), phase, brazier ? .7 : .22);
      }
      if (tile.type === 'spring' && ambientMotion) {
        const x = pos % W * T + 8, y = Math.floor(pos / W) * T + 11;
        const drift = Math.floor(ambientTime / 140) % 7;
        for (const dx of [0, 5]) rect(g, '#c5e0c773', x + dx, y - drift - dx % 2, 2, 1);
      }
      // Draw the mark above both the resting tree and the animated crown.
      // The final swing still owns the order until the axe makes contact.
      if (tile.order === 'wood' && !tile.afterCut && tile.partOf === undefined || pending.get(pos)?.activity?.cutOrder) {
        g.save();
        drawOrder(g,col*T,row*T,'wood');
        g.restore();
      } else if ((tile.order === 'wood' || tile.order === 'clearPlants') && (tile.afterCut || tile.partOf !== undefined)) {
        // Keep both the blueprint and the cut visible, even under a multi-cell preview.
        g.save();
        g.translate(col * T + 6, row * T + 18);
        inkOval(g, '#26342f', 0, 0, 6, 6);
        g.scale(.48, .48);
        g.translate(-12, -12);
        g.fillStyle = g.strokeStyle = '#ffdb91';
        g.lineWidth = 2;
        g.lineJoin = 'round';
        g.fill(clearanceAxe);
        g.stroke(clearanceAxe);
        g.restore();
      }
      const buildWork = tile.buildWork;
      if (!buildWork) continue;
      if (tile.order === 'roof' && (roofOverlay || target === pos)) {
        const step = constructionStep(tile);
        const x = col*T, y = row*T;
        buildingBeam(g,x+2,y+16,x+12,y+4,2.7);
        if (step>=5) buildingBeam(g,x+12,y+4,x+22,y+16,2.7);
        if (step>=7) buildingBeam(g,x+3,y+15,x+21,y+15,2.5);
        if (step>=9) {
          g.save();
          g.beginPath(); g.rect(x,y,T,(step-7)*T/9); g.clip();
          ColonyRoofs.thumbnail(g,x,y,illustration);
          g.restore();
        }
      }
      if (constructionStep(tile) !== null && (target == null || C.buildingAnchor(s,target) !== pos)) continue;
      const x = pos % W * T + 3, y = Math.floor(pos / W) * T + 19;
      const duration = Colony.project(tile.order).time;
      rect(g, '#342c21', x, y, 18, 3);
      rect(g, '#edb574', x + 1, y + 1, Math.ceil(buildWork / duration * 16), 1);
    }
    const guard = Colony.guardStatus(s);
    if (guard) drawGuardPosts(g, guard, lowDetail, view.scale);
    if (defense) drawDefensePlan(g, s, defense.selected, view.scale, blend);
    const breach = s.threats?.active?.breach;
    if (breach) {
      const x = breach.pos % W * T + 3, y = Math.floor(breach.pos / W) * T - 4;
      rect(g, '#311f1f', x, y, 18, 3);
      rect(g, '#f2a17e', x + 1, y + 1, 16 * breach.progress / breach.required, 1);
    }
    const outsiders = new Map();
    const squad = !defense && !placing && !lowDetail && group?.size > 1;
    if (squad) {
      let i = 0;
      for (const c of crew) if (group.has(c.id) && !c.casualty) {
        const color = squadColors[i++ % squadColors.length];
        if (c.task?.job === 'move') drawSettlerRoute(g, s, c, blend, view.scale, color);
      }
    } else if (!defense && !placing && selected != null && !(group?.size > 1)) {
      const person = crew.find(c => c.id === selected && !c.casualty);
      drawSettlerRoute(g, s, person, blend, view.scale, '#f4d288');
    }
    if (!lowDetail && !placing) {
      const shooter = crew.find(c => c.id === selected && C.weaponKind(c) === 'sling');
      if (shooter) for (const pos of C.slingCells(s, shooter)) {
        const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 12;
        inkOval(g, '#ffe2a296', x, y, 1.9, 1.9);
      }
    }
    const handlers = new Map(crew.filter(person => person.task?.job === 'lead' && person.task.leading)
      .map(person => [person.task.animal, person]));
    const depth = lowDetail ? null : { s:terrain, transform:g.getTransform(), ink, season, movingTiles, blend, indoors, windTime, windStrength };
    for (const pile of piles) {
      if (!canSee(pile.pos) || delayedDrops.has(pile.pos)) continue;
      const harvest = movingTiles?.get(pile.pos);
      if (pile.key === 'wood' && harvest?.type === 'tree' && s.tiles[pile.pos].type !== 'tree' &&
          blend < woodLandingPhase(harvest.strike)) continue;
      const col = pile.pos % W, row = Math.floor(pile.pos / W);
      if (col >= left && col < right && row >= firstRow && row < lastRow) {
        const x = col * T + 12, y = row * T + 13;
        if (pile === cargo || pile.key === body || objectSelection?.cargo?.has(pile)) selectionEllipse(g, x, y + 2, 11, 7, '#f7c481');
        drawWithDepth(g,{x,y:y+2,draw:brush=>drawCargo(brush,s,pile,x,y,view.scale>=.9,ink)},depth);
      }
    }
    const actors = [];
    for (const faction of s.valley?.groups ?? []) {
      if (faction.disbanded) continue;
      const col = faction.pos % W, row = Math.floor(faction.pos / W);
      if (C.exploredCell(s, faction.pos) && visibleTile(faction.pos)) {
        const x = col * T + 12, y = row * T + 15;
        poly(g, inkEdge, x, y, [[-7,1],[-7,-18],[8,-15],[3,-11],[8,-7],[-5,-9],[-5,1]]);
        poly(g, faction.color, x, y, [[-5,-16],[5,-14],[1,-11],[5,-9],[-5,-11]]);
        inkOval(g, '#fff3c9', x - 2, y - 13, 1.4, 1.4);
      }
    }
    for (const entry of s.valley?.prisoners ?? []) {
      const {pos,person}=entry;
      if (entry.status!=='captive' || !visibleTile(pos) || !canSee(pos)) continue;
      const x=pos%W*T+12, y=Math.floor(pos/W)*T+15;
      actors.push({x,y,draw(g){
        const team = C.factionColor(s, entry.faction);
        if (entry.bed===pos) drawSleepingSettler(g,s,person,x,y,timestamp,ink,reduced,lowDetail,team);
        else drawSettler(g,person,x,y,0,1,false,true,0,false,layer,story(),{team});
        inkOval(g,'#f3b84d',x+8,y-10,3.2,3.2,true);
        g.fillStyle='#522d30';g.fillRect(x+6.6,y-11.8,1,3.6);g.fillRect(x+8.5,y-11.8,1,3.6);
      }});
    }
    for (const { person, color, raider, courier, prisoner, pos } of visitors) {
      if (raider) continue; // Already drawn by the raid actor at its current position.
      if ((courier || prisoner) && combatFocus === C.personFocus(person.id) && visibleTile(pos)) {
        drawTacticalMark(g, pos%W*T+19, Math.floor(pos/W)*T+18, 'damage', .9);
      }
      if (prisoner) {
        if (!visibleTile(pos) || effects.some(e=>e.pos===pos && e.fallen?.kind==='raider' && !reduced &&
          !e.motion.still && Battle.sinceHit(e,timestamp)<275)) continue;
        const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 15;
        actors.push({ x, y, draw(g) {
          if (person.id === selected) selectionEllipse(g, x, y + 3, 10, 5, '#f7c481');
          g.save();
          g.translate(x, y);
          drawSettlerBody(g, person, false, layer, color);
          g.restore();
          drawMedicalBadge(g, x, y - 11, false);
        } });
      } else if (courier) {
        if (lowDetail || !visibleTile(pos)) continue;
        const [col, row] = C.settlerPoint(s, person, blend);
        const x = col * T + 12, y = row * T + 15, face = C.settlerFacing(person);
        actors.push({ x, y, draw(g) {
          if (person.id === selected) selectionEllipse(g, x, y + 3, 8, 4, '#f7c481');
          drawSettler(g, person, x, y, reduced || person.from === pos ? 0 : blend * Math.PI * 2,
            face, false, false, 0, false, layer, story(), {team:color});
          drawCargo(g, s, { key: 'boxedFurniture' }, x - face * 5, y - 5, false, ink);
        } });
      } else outsiders.set(person, color);
    }
    for (const animal of animals) {
      if (!canSee(animal.pos) || lowDetail && !animal.threat) continue;
      const track=tracks.get(Battle.beast(animal.id));
      const {dx=0,dy=0}=track ?? {};
      const x = ((animal.from % W) * (1 - blend) + animal.pos % W * blend) * T + 12 + dx;
      const y = (Math.floor(animal.from / W) * (1 - blend) + Math.floor(animal.pos / W) * blend) * T + 15 + dy;
      // Follow the rendered target between ticks, before applying recoil.
      if (track) track.point={x:x-dx,y:y-dy-4};
      if (x < left * T || x > right * T || y < firstRow * T || y > lastRow * T) continue;
      const targetMark = tactic?.role !== 'heal' && tacticalIds?.has(animal.id) ? tactic.role : null;
      const orderMark = animal.id === combatFocus ? 'damage' : animal.challengeUntil > s.tick ? 'tank' : null;
      actors.push({ x, y, draw(g) {
        if (animal.id === selectedAnimal || animal.settler !== undefined && animal.settler === selected || objectSelection?.animals?.has(animal.id)) selectionEllipse(g, x, y + 3, 12, 5, '#f7c481');
        if (lowDetail) {
          drawThreatMarker(g, x, y, animal, true);
          if (targetMark || orderMark) drawTacticalMark(g, x, y - 12, targetMark ?? orderMark);
          return;
        }
        const handler = handlers.get(animal.id);
        if (handler) {
          const [col, row] = C.settlerPoint(s, handler, blend);
          const hx = col * T + 12, hy = row * T + 13;
          g.save();
          g.strokeStyle = '#d3b786'; g.lineWidth = 1.1; g.beginPath();
          g.moveTo(x, y - 6); g.quadraticCurveTo((x + hx) / 2, (y + hy) / 2 + 2, hx, hy);
          g.stroke();
          g.restore();
        }
        const team = animal.kind === 'raider' ? C.factionColor(s, animal.faction) : undefined;
        drawAnimal(g, animal, x, y, blend, ink, track, reduced, layer, team);
      }, status() {
        if (lowDetail) return;
        drawAnimalStatus(g,animal,x,y,animal.openUntil > s.tick);
        if (targetMark) drawTacticalMark(g, x + 7, y + 3, targetMark, .9);
        else if (orderMark) drawTacticalMark(g, x, y - 21, orderMark);
      } });
    }
    for (const event of effects) if (event.fallen && event.motion && !lowDetail) {
      actors.push({ x: event.pos%W*T+12, y: Math.floor(event.pos / W) * T + 15, draw: g => drawFallenAnimal(g, event, timestamp, reduced, ink, layer) });
    }
    for (const child of s.children ?? []) {
      if (!child.appearance || !visibleTile(child.pos) && !visibleTile(child.from)) continue;
      const motion = C.settlerMotion(s, child, blend);
      const x = motion.point[0]*T+12, y = motion.point[1]*T+16;
      actors.push({x,y,draw(g) {
        g.save();
        g.translate(x,y);
        drawChild(g,s,child,motion,timestamp,ink,reduced,lowDetail,layer);
        g.restore();
      }});
    }
    for (const c of [...crew, ...outsiders.keys()]) {
      const motion = C.settlerMotion(s, c, blend);
      const [col, row] = motion.point;
      if (!visibleTile(c.pos) && !visibleTile(c.from)) continue;
      let work = activeWork.get(c.id);
      // Heavy axes and hammers have rest ticks. Keep the same grip between blows.
      if (!work && c.task?.nextStrike > s.tick && !c.task.path.length && !motion.moving &&
          (c.task.job === 'wood' || c.task.job === 'build')) {
        work = { motion:c.task.job, origin:c.pos, aim:c.task.pos, contact:1, waiting:true, work:c.task.work };
      }
      const track=tracks.get(Battle.person(c.id));
      const hunting = c.task?.job === 'hunt';
      const staffWindup = c.staffCast?.at !== undefined && crew.find(person => person.id === c.staffCast.recipient);
      const hostile = c.defense && animals.find(animal => c.defense.target === undefined ?
        C.activeHostile(animal) && C.distance(c.pos, animal.pos) <= 1 :
        animal.id === c.defense.target && C.attackableHostile(animal));
      const activeHunt = hunting && !c.task.path.length;
      const combatTarget = track?.attack?.aim ?? staffWindup?.pos ?? hostile?.pos ??
        (activeHunt || c.task?.job === 'engage' ? c.task.pos : undefined);
      const byFire = (c.task?.atFire || (c.task?.warmRoom !== undefined || c.task?.fireside!=null) &&
        c.pos === c.task.pos) && motion.arrived;
      const partner = c.task?.job === 'leisure' && c.task.partner !== undefined ?
        crew.find(p => p.id === c.task.partner)?.pos : byFire ?
          crew.find(p => p !== c && p.task?.warmRoom === c.task.warmRoom && p.pos === p.task.pos)?.pos ?? c.task.warmRoom : undefined;
      const station = work && (work.motion === 'block' || work.motion === 'steam') ? C.buildingCells(s, work.pos) : null;
      const transfer = loads.get(c.id);
      const diner = diners?.get(c.id);
      const verticalStrike = !motion.moving && !track?.attack &&
        (work?.motion==='wood' || work?.motion==='mine') && Math.abs(work.aim-work.origin)===W;
      const bench = !motion.moving && !track?.attack && work?.station;
      const facing = bench ? bench.facing : verticalStrike ? workDirection(work.aim,work.origin) : motion.moving && !track?.attack ? motion.facing :
        C.settlerFacing(c, combatTarget ?? transfer?.pos ?? diner?.partner ?? diner?.pos ?? station?.[Math.floor(station.length / 2)] ?? work?.aim ?? c.task?.fireside ?? c.task?.bed ?? partner);
      const angle = attackAngle(c.pos, combatTarget, facing);
      let x = col * T + 12 + (track?.dx ?? 0) + facing*(work?.pick?.dx ?? 0);
      let y = row * T + 15 + (track?.dy ?? 0) + (work?.pick?.dy ?? 0);
      // Step beside a target in the same column so the crown leaves room
      // for the swing. Hold this stance through pauses between axe blows.
      let strikeTarget;
      if (bench) {
        x += bench.dx;
        y += bench.dy;
        strikeTarget = work.pos;
      } else if (verticalStrike) {
        const below = work.aim>work.origin;
        const finish = !work.waiting && s.tiles[work.aim].type!==work.type;
        const stance = reduced ? 1 : (work.work ? 1 : workEase(blend,0,.26)) - (finish ? workEase(blend,.69,1) : 0);
        const besideTree = below && work.motion==='wood';
        x -= facing*stance*(besideTree ? 11.8 : 7);
        if (below) {
          y += stance*(besideTree ? 10.5 : 8);
          // Keep the tool edge visible against the near side of this target.
          strikeTarget = work.aim;
        }
      }
      const team = outsiders.get(c) ?? s.color;
      if (track) track.point={x:col*T+12,y:row*T+11};
      actors.push({ x, y, strikeTarget, draw(g) {
        if (c.id === selected || group?.has(c.id)) {
          selectionEllipse(g, x, y + 3, 8, 4, '#f7c481');
        }
        if (c.casualty && track?.contact < 270) {
          const fall=Battle.ease(track.contact/280);
          g.save();
          g.translate(x-facing*fall*4,y-fall*2);
          g.rotate(fall*facing*1.41);
          drawSettler(g,c,0,0,0,facing,false,false,0,false,layer,story(),{falling:true,team});
          g.restore();
          return;
        }
        if (c.casualty) {
          if (crew.some(person => person.task?.job === 'rescue' && person.task.carrying && person.task.patient === c.id)) return;
          g.save();
          g.translate(x, y - 1);
          drawSettlerBody(g, c, false, layer, team);
          g.restore();
          drawMedicalBadge(g, x, y - 12, c.casualty.stabilizedAt !== undefined);
          return;
        }
        if (motion.rise != null && !reduced && !lowDetail && !track?.attack) {
          drawSleepingSettler(g,s,c,x,y,timestamp,ink,reduced,lowDetail,team,
            {t:1-motion.rise,rising:true,facing,layer});
          return;
        }
        const visit=c.task?.job==='toilet' && c.task.pos===c.pos && motion.arrived;
        const quick=c.lastRelief?.tick===s.tick && c.lastRelief.quick;
        const relief=c.lastRelief?.tick===s.tick && (c.lastRelief.outdoors || c.lastRelief.accident);
        const outdoorsPose=(relief ? c.lastRelief.waste==='urine' : (c.bowels ?? 0)<75)?'urine':'outdoors';
        const sick=c.lastVomit?.tick===s.tick;
        if (quick && blend<.4 && !reduced && !track?.attack && !c.defense) {
          drawNeedsPose(g,c,x,y,facing,outdoorsPose,blend/.4,layer,team,false);
          return;
        }
        if (!motion.moving && !track?.attack && !c.defense) {
          if (visit && !c.task.outdoors) {
            drawOccupied(g,x,y,s.tiles[c.pos].type==='latrine',reduced || c.task.work ? 1 : blend);
            return;
          }
          const idle=!work && !c.task && !c.carry && !c.drafted;
          const kind=sick?'vomit':(relief && (!quick || reduced)) || visit?outdoorsPose:idle && c.queasy?'queasy':
            (idle || c.task?.job==='toilet') && Math.max(c.urgency ?? 0,c.bowels ?? 0)>=75?'waiting':null;
          if (kind) { drawNeedsPose(g,c,x,y,facing,kind,blend,layer,team,reduced); return; }
        }
        g.save();
        const sleeping = !byFire && (c.task?.job==='rest' || c.task?.job==='convalesce' ||
          c.task?.job==='shelter' && c.task.asleep) && c.task.pos === c.pos && !c.task.path.length &&
          !c.defense && motion.arrived;
        if (sleeping) {
          // Finish the walk before sitting. The first stationary tick also
          // covers someone who was already standing at their assigned bed.
          const firstRest = c.lastMovedAt===s.tick-1 || c.sleepRun===1 && c.task.job!=='shelter';
          const entering = !reduced && !lowDetail && ['bed','sleepSpot','hospitalBed'].includes(s.tiles[c.pos].type);
          const t = !entering ? 1 : motion.cells.length>1 ? 0 : firstRest ? Math.min(1,blend/.72) : 1;
          drawSleepingSettler(g,s,c,x,y,timestamp,ink,reduced,lowDetail,team,t<1 ? {t,facing,layer} : null);
        }
        else {
          const eating = c.task?.job === 'eat' && c.task.eating && !c.task.path.length && motion.arrived;
          const seated = byFire || eating && !c.task.ground && s.tiles[c.pos].type === 'bench' && s.tiles[c.task.pos].type === 'table';
          const swing = work && !reduced && blend < .44 ? Math.sin(Math.PI * blend / .55) : 0;
          const frame = motion.moving && !reduced ? motion.phase * 4 * Math.PI :
            bench && !reduced ? bench.approach*2*Math.PI : 0;
          const armed = track?.attack || track?.guard || staffWindup || hunting || c.defense ||
            c.task?.job === 'engage' || c.task?.job === 'guard' || c.patrol !== undefined;
          const phase = reduced || work?.waiting ? 0 : work?.start && blend<work.contact ?
            work.contact*Math.max(0,blend-work.start)/(work.contact-work.start) : blend;
          const pose = !armed && work && !motion.moving &&
            (bench ? workshopPose(work,reduced) : strokes[work.motion] ? strokePose(work,phase) :
              work.pick ?? (work.motion === 'pluck' || work.motion === 'sow' ? fieldPose(work,phase) : null));
          const carry = !armed && !eating && !seated && (transfer ||
            (!work && c.carry && !C.isBody(c.carry.key) && { item:c.carry }));
          const dining = diner && !armed && !motion.moving;
          if (dining) drawDiner(g,c,x,y,facing,diner,blend,reduced,layer,team);
          else if (carry) drawCarrier(g,s,c,x,y,facing,frame,motion,carry,layer,team,ink);
          else if (armed) {
            drawFighter(g,c,x,y,frame,facing,angle,track,layer,team);
            if (c.task?.watch && !track?.attack && !c.defense && !lowDetail && canSee(c.pos)) {
              const lx=x+facing*8, ly=y-2;
              watchLantern(g,lx,ly,frame);
              addLight(lx,ly,38,.78);
            }
          }
          else {
            const workLean = pose ? pose.lean :
              work?.motion === 'block' && !reduced ? .18 * Math.sin((blend-.35)*Math.PI*2) : -.13 * swing;
            const rig = pose || {};
            rig.team = team;
            if (story() && ambientMotion && !reduced && !lowDetail && !motion.moving && !work && !eating && !c.carry) {
              const phase = ambientTime + (c.id+1)*1613;
              rig.breath = Math.sin(phase*.0022);
              rig.blink = phase % (4050 + (c.id%7)*217) < 126;
            }
            drawSettler(g,c,x,y,frame,facing,false,seated,workLean+(track?.dx ?? 0)*.05*facing,!!pose,layer,story(),rig);
            if (C.weaponKind(c) === 'buckler') gearMark(g,c.gear,x+facing*4,y-3,.62);
            else if (C.weaponKind(c) === 'pike') gearMark(g,c.gear,x+facing*7,y-5,.94,-Math.PI/2+.31*facing);
            else if (C.weaponKind(c) === 'sling') gearMark(g,c.gear,x+facing*5,y-3,.87);
            else if (C.weaponKind(c) === 'staff') gearMark(g,c.gear,x+facing*7,y-6,.92,-Math.PI/2+.18*facing);
          }
          if (!carry && !dining) {
            if (pose) drawWorkPose(g,c,x,y,facing,work,pose,team,reduced);
            else if (!track?.attack) workTool(g, c, x, y, swing, facing, work, blend, reduced, team);
            if (c.carry && !['steam','block'].includes(work?.motion))
              drawCargo(g,s,c.carry,x+facing*4,y+(seated ? 3 : 0)-2,false,ink);
          }
          if (c.task?.job === 'rescue' && c.task.carrying) {
            const patient = crew.find(person => person.id === c.task.patient && person.casualty);
            if (patient) {
              g.save();
              g.translate(x + facing * 4, y - 5);
              if (c.perks.includes('stretcher')) {
                rect(g, '#44352d', -12, -4, 24, 2);
                rect(g, '#c69f72', -12, 4, 24, 2);
              }
              drawSettlerBody(g, patient, true, layer, team);
              g.restore();
            }
          }
        }
        if (c.task?.job === 'capture' && c.task.carrying) {
          const captive = s.valley?.prisoners.find(entry => entry.person.id === c.task.prisoner);
          if (captive) {
            g.save();
            g.translate(x + facing * 4, y - 5);
            drawSettlerBody(g, captive.person, true, layer, C.factionColor(s, captive.faction));
            g.restore();
          }
        }
        g.restore();
        if (tactic?.role === 'heal' && tacticalIds.has(c.id)) drawTacticalMark(g, x + 7, y + 3, 'heal', .9);
        else if (!lowDetail && !tactic && C.equipment[c.gear]?.role &&
            (c.defense || c.staffCast || c.task?.job==='engage' || c.task?.job==='guard' && s.threats.active))
          drawTacticalMark(g,x-7,y+3,C.equipment[c.gear].role,.68);
        if (combatFocus === C.personFocus(c.id)) drawTacticalMark(g, x + 7, y + 3, 'damage', .9);
        if (c.sick) drawMedicalBadge(g, x + 6, y - 13, false);
      } });
    }
    if (roofOverlay) {
      const editingRoof=C.buildLayer(placing)==='roof';
      ColonyRoofs.draw(g,s,C,illustration,roofOverlay,bounds,view,terrainRevision,actors,{
        edit:placing || showAllStockpiles || beauty || temperature || zone || reinstall || penPreview,
        target,canSee,season,daylight:s.tick>4 ? daylight : 1,time:ambientMotion && !reduced ? ambientTime : 0
      });
      if (editingRoof) {
        g.save();
        g.lineWidth=2;
        outlineArea(g,pos=>roofOverlay[pos],left,right,firstRow,lastRow);
        g.strokeStyle='#c9fff1'; g.lineWidth=1; g.stroke();
        g.restore();
      }
    }
    actors.sort((a, b) => a.y - b.y);
    for (const actor of actors) {
      drawWithDepth(g,actor,depth);
      actor.status?.();
    }
    for (const [sky, opacity] of skies) if (sky === 'fog' || sky === 'cold') {
      g.save();
      g.globalAlpha *= opacity;
      if (sky === 'fog') {
        const top = -mapY / view.scale, span = height / view.scale;
        const haze = g.createLinearGradient(0, top, 0, top + span);
        haze.addColorStop(0, '#d4ddcf66'); haze.addColorStop(.56, '#b0c5b82b'); haze.addColorStop(1, '#b0c5b819');
        rect(g, haze, 0, top, WIDTH, span);
      } else rect(g, '#879fb31a', 0, 0, WIDTH, HEIGHT);
      g.restore();
    }
    for (const fire of s.fires ?? []) if (visibleTile(fire.pos) && canSee(fire.pos)) {
      drawFire(g, fire, s.tiles[fire.pos], ambientTime, reduced, lowDetail, !!lightingPass, s.weather);
      const flicker = .12 * Math.sin(flamePhase(ambientTime, fire.pos, reduced));
      addLight(fire.pos % W * T + 12, Math.floor(fire.pos / W) * T + 12, 72, .87 + flicker);
    }
    if (!lowDetail && (showRoofs || C.buildLayer(placing) === 'roof')) {
      for (let row = firstRow; row < lastRow; row++) for (let col = left; col < right; col++) {
        const pos = row * W + col;
        const plan = C.layerOrders(terrain, pos).find(order => C.buildLayer(order) === 'roof');
        if (plan) outlineCells(g, [pos], plan === 'removeRoof' ? '#efaf94' : '#b5ebd7');
      }
      if (C.buildLayer(placing) === 'roof') for (const pos of draft) {
        outlineCells(g, [pos], validDraft.includes(pos) ? '#d9ffe3' : '#ffbcaa');
      }
    }
    if (objectSelection?.tiles) for (const anchor of objectSelection.tiles) {
      outlineCells(g, C.buildingCells(s, anchor), '#ffcf7e');
    }
    for (const event of effects) {
      if (event.kind === 'lightning') drawLightning(g, event, timestamp, -mapY / view.scale, reduced);
      else drawWorkEffect(g, event, timestamp, reduced, tracks.get(event.motion?.target)?.point);
    }
    if (!lowDetail) for (const c of [...crew, ...outsiders.keys()]) {
      if (c.task?.job !== 'leisure' || !visibleTile(c.pos) || !canSee(c.pos)) continue;
      const [x,y] = C.settlerPoint(s,c,blend);
      drawPastime(g,c,(x+.5)*T,(y+.5)*T,reduced ? 0 : blend);
    }
    drawExploration(g, sight);
    if (squad) drawFormation(g, s, crew, group, formation, blend, view.scale);
    g.restore();
    lightingPass?.draw(g, {
      width, height, x: mapX, y: mapY, worldWidth: WIDTH * view.scale, worldHeight: HEIGHT * view.scale, tilePixels,
      weather: s.weather, season, daylight: s.tick > 4 ? daylight : Math.max(.64, daylight),
      time: reduced ? 0 : (s.tick + blend) * C.tickDuration(s) * C.gameTimeScale, ink, sources: lights
    });
    if (ink) {
      const vignette = g.createRadialGradient(width / 2, height / 2, Math.min(width, height) * .25,
        width / 2, height / 2, Math.hypot(width, height) * .53);
      vignette.addColorStop(0, '#24171d00');
      vignette.addColorStop(1, lightingPass ? '#2b1e2770' : '#2b1e27a3');
      rect(g, vignette, 0, 0, width, height);
    }
    if (sight && !lowDetail && !placing && tilePixels>=16 && (s.gameTracks?.length || s.huntSearches?.length))
      drawGameTracks(g,s,view,mapX,mapY,visibleTile,canSee);
    const pins = lowDetail && story() && !placing ? atlasPins(s, view) : [];
    if (lowDetail && story() && !placing) {
      const w = WIDTH * view.scale, h = HEIGHT * view.scale;
      if (view.scale <= view.min * 1.2) illustration.atlasEdge(g, mapX, mapY, w, h);
      for (const { x, y, color, own } of pins) illustration.pin(g, x, y, color, own);
    }
    if (!placing) for (const label of siteLabels(canvas, view, s, pins)) {
      if (story()) {
        const border = roundedPath(label.x, label.y, label.width, label.height, 4);
        inkShape(g, border, '#162f35f5', '#e3b970');
      } else rect(g, '#1d2a23eb', label.x, label.y, label.width, label.height);
      g.fillStyle = '#ebcf94';
      g.font = 'bold 10px system-ui';
      g.textAlign = 'center';
      g.fillText(label.name, label.x + label.width / 2, label.y + 13, label.width - 7);
    }
    if (selectionBox) {
      const { left, top, right, bottom } = selectionBox;
      rect(g, '#f7c48126', left, top, right - left, bottom - top);
      g.strokeStyle = '#f7c481';
      g.lineWidth = 1;
      g.strokeRect(left, top, right - left, bottom - top);
    }
    for (const [sky, opacity] of skies) {
      if (sky === 'heat' && daylight > 0) {
        g.save();
        g.globalAlpha = daylight * .12 * opacity;
        rect(g, '#ffa332', mapX, mapY, WIDTH * view.scale, HEIGHT * view.scale);
        g.restore();
      }
      if (!outdoors || !opacity || !['rain', 'storm', 'cold', 'wind'].includes(sky)) continue;
      g.save();
      g.globalAlpha *= opacity;
      g.translate(mapX,mapY);
      g.scale(view.scale,view.scale);
      g.clip(outdoors,'evenodd');
      if (rain[sky]) drawRainStreaks(g,view,rain[sky]);
      else g.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
      if (sky === 'wind') {
        g.strokeStyle = '#e0edf064';
        g.lineWidth = 1.1;
        const time = reduced ? 0 : timestamp * .16;
        for (let i=0; i<Math.ceil(width*height/22000); i++) {
          const x = (time * (1 + i%3*.15) + i*257) % (width+125) - 100;
          const y = (i*149 + 14*Math.sin(i+time*.01)) % height;
          g.beginPath();
          g.moveTo(x,y);
          g.quadraticCurveTo(x+31,y+4,x+76,y-6);
          g.moveTo(x+38,y+6);
          g.lineTo(x+60,y+3);
          g.stroke();
        }
      } else if (sky === 'cold') snowfall(g,width,height,reduced ? 0 : timestamp);
      g.restore();
    }
    if (beauty?.reading && visibleTile(beauty.pos)) drawBeautyFocus(g, view, beauty.pos, beauty.reading.cells, beauty.room);
    if (temperature) drawTemperatures(g,s,view,bounds,temperature,canSee);
    if (walked?.path.length > 1) drawWalkedRoute(g, walked, mapX, mapY, tilePixels);
    drawEffectLabels(g, viewport, view, effects, timestamp, reduced, tracks);
    const workTarget = selectedAnimal != null ? animals.find(a => a.id === selectedAnimal)?.pos : target;
    if (!lowDetail && !placing && workTarget != null && visibleTile(workTarget) && canSee(workTarget)) {
      drawWorkProgress(g, s, workTarget, view, pending);
    }
  }
  function drawWalkedRoute(g, {path:cells,road}, left, top, size) {
    const x = pos => left + (pos % W + .5) * size;
    const y = pos => top + (Math.floor(pos / W) + .5) * size;
    const ink = '#292a2a', gold = '#ffdc85', r = Math.max(4,Math.min(8,size*.24));
    g.save();
    g.lineJoin = g.lineCap = 'round';
    if (road) for (const pos of road.cells) {
      const a = x(pos) - size*.46, b = y(pos) - size*.46;
      g.fillStyle = '#54d5be59';
      g.fillRect(a,b,size*.92,size*.92);
      g.strokeStyle = '#92f5d6';
      g.lineWidth = 1.6;
      g.strokeRect(a,b,size*.92,size*.92);
    }
    g.beginPath();
    for (const pos of cells) g.lineTo(x(pos),y(pos));
    g.lineWidth = r;
    g.strokeStyle = ink;
    g.stroke();
    g.lineWidth = r * .56;
    g.strokeStyle = gold;
    g.setLineDash([r*.8,r]);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = ink;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x(cells[0]),y(cells[0]),r,0,Math.PI*2);
    g.fillStyle = '#9bebe0';
    g.fill();
    g.stroke();
    const end = cells.at(-1), before = cells.at(-2);
    g.translate(x(end),y(end));
    g.rotate(Math.atan2(y(end)-y(before),x(end)-x(before)));
    g.beginPath();
    g.moveTo(1.65*r,0);
    g.lineTo(-r,-1.16*r);
    g.lineTo(-r*.56,0);
    g.lineTo(-r,r*1.16);
    g.closePath();
    g.fillStyle = gold;
    g.fill();
    g.stroke();
    g.restore();
  }
  const icons = {
    flower:'M12 14c-5 5-9 0-5-3-7 0-5-7 1-5 0-6 8-6 8 0 6-2 8 5 1 5 4 3 0 8-5 3Zm0 1v7m0-1q-5 0-6-3 5-1 6 3Zm0 0q1-4 6-4-1 4-6 4ZM10 9a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
    bucket:'M5 10h14l-2 10H7L5 10Zm2 0a5 5 0 0 1 10 0M6 13h12',
    danger:'M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01',
    work:'M7 5h12M7 12h12M7 19h12M3 5h.1M3 12h.1M3 19h.1',
    hunt:'M4 20 20 4m-6 0h6v6M8 16l-4-1v5h5z',
    shield:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    pike:'M4 20 15 9m-1 4 3-1 3-8-8 3-1 3 3 3Zm-6 3 1 1',
    sling:'M4 20c1-9 6-14 12-13m-12 13c6-2 10-5 13-10m-1-3a3 3 0 1 1 3 3 3 3 0 0 1-3-3Z',
    goat:'M8 7 5 3v5l3 3v4l4 5 4-5v-4l3-3V3l-3 4zM10 13h.1m3.9 0h.1',
    stockpile:'M4 4h16v16H4zM4 10h16m-9 0v10m-1-12h4',
    mark:'M12 2c.7 4.3-4 5.8-3 10.2 1.4-.8 2.3-1.8 2.8-3.3 1.3 3 4.4 4 4.4 7.4A4.5 4.5 0 0 1 12 21c-3.7 0-6.5-2.7-6.5-6.2C5.5 9.2 10.6 8 12 2Z M3 21h18',
    settings:'M4 7h16M4 12h16M4 17h16M8 4v6m8-1v6m-6-1v6',
    wood:'M4 14l8-9c3-3 8 2 6 5l-8 9M4 14c-3 3 2 8 6 5 2-2-2-7-6-5Z M6 16l1 1m5-7 2 2m1-5 2 2',
    food:'M12 21V5m0 9c-5 0-7-3-7-6 4 0 7 2 7 6Zm0 3c5 0 7-3 7-6-4 0-7 2-7 6Zm0-7c4 0 6-3 6-6-4 0-6 2-6 6Z',
    berries:'M11 8c0-3 2-5 6-5-1 3-3 5-6 5m-1 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm10 1a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm-5 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    meds:'M5 7h14v13H5zM8 7V4h8v3m-4 3v7m-3-3.5h6',
    sun:'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-5v2m0 16v2m10-10h-2M4 12H2m17-7-2 2M7 17l-2 2m14 0-2-2M7 7 5 5',
    moon:'M19.8 16.4A8 8 0 0 1 8 4.6a8 8 0 1 0 11.8 11.8Z',
    rain:'M5 13a4 4 0 0 1 0-8c2-3 7-4 10 0a4 4 0 0 1 2 8Zm1 3-1 3m6-3-1 3m6-3-1 3',
    snow:'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3m-6 16 3-3 3 3M4 10l4-1-1-4m10 14-1-4 4-1M4 14l4 1-1 4m10-14-1 4 4 1',
    fog:'M4 6h11m-5 4h10M3 14h13m-5 4h10',
    storm:'M6 14a5 5 0 0 1 0-10c3-4 9-3 10 1a4.5 4.5 0 0 1 2 9M12 9l-5 8h5l-1 5 6-9h-5l1-4Z',
    wind:'M3 8h9a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M5 16h9a3 3 0 1 1-3 3',
    heat:'M3 13a8 8 0 0 1 16 0M1 13h20M11 1v2m-8 0 2 2m14-2-2 2M3 18q3-3 6 0t6 0 6 0M4 22q3-3 6 0t6 0 5 0',
    thermometer:'M8 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM11 9v9m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM17 5h3m-3 4h2m-2 4h3',
    play:'M8 5l11 7-11 7z',pause:'M8 5v14m8-14v14',
    center:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5m-3-11v6m-3-3h6',
    expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
    collapse:'M4 9h5V4m6 0v5h5M4 15h5v5m11-5h-5v5',
    quill:'M4 20c4-8 8-13 16-16 0 6-4 13-12 13m2-3h6m-3-3h5',
    chevron:'m9 5 7 7-7 7',camp:'M3 20 12 4l9 16H3Zm6 0 3-6 3 6m-3-6V4',
    roof:'M2 12 12 4l10 8M5 10v9h14v-9M5 14h14M9 10v4m6 0v5',
    hammer:'m5 19 8-9m0 0-4-4 3-3 8 7-3 3-4-3m-9 9 1 2 2-1',
    axe:'m5 20 9-11m-6 9-2 3-2-1 8-11m-1-4 5 1 4-3c2 4 1 8-2 11l-3-4-4-1z',
    book:'M12 6C8 3 5 4 3 5v14c4-1 6-1 9 1 3-2 5-2 9-1V5c-3-1-6-1-9 1v14',
    close:'m6 6 12 12M18 6 6 18',
    stone:'m3 15 5-9 8-1 5 7-4 6H6Zm5-9 4 8 9-2m-9 2-6 4',
    compass:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm4 5-2 6-6 2 2-6 6-2Z',
    boat:'M3 14h18l-4 5H7zm9-2V4l6 8zM2 21h20',
    hive:'m9 3-5 5-2 4 2 5 5 4h6l5-4 2-5-2-4-5-5H9ZM4 8h16M2 12h20M4 17h16',
    lookout:'m3 20 8-15 4 8 2-4 4 11H3ZM9 10l2 1 2-1'
  };
  const clearanceAxe = new Path2D(icons.axe);
  function icon(element, id) {
    illustration.emblem(element, id);
    element.style.setProperty('--icon', `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" d="' + icons[id] + '"/></svg>')}")`);
  }
  window.ColonyArt = { render, beautyBands, beautyBand, temperatureBands, temperatureBand, portrait, itemArt, outfitPreview, perkIllustration, icon, siteLabels, buildThumb, invalidateTerrain, doorRotation, setMap, axeContacts, woodLandingPhase, T,
    hammerContact, workContacts, pendingWork, visibleWorkProgress, constructionStage, deliveryContact, get WIDTH() { return WIDTH; }, get HEIGHT() { return HEIGHT; }, MARGIN };
})();
