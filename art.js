(() => {
  'use strict';
  let C = Colony.forMap(), { W, H } = C;
  const { DAY } = Colony;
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
  const OVERHANG = 18, SIDE = 3;
  const ground = document.createElement('canvas');
  const ctx = ground.getContext('2d');
  const rect = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const poly = (g, color, x, y, points) => {
    g.fillStyle = color; g.beginPath();
    points.forEach(([dx, dy], i) => i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy));
    g.closePath(); g.fill();
  };
  function noise(i) { return ((Math.imul(i ^ 24717, 1327217885) ^ (i << 16)) >>> 0) / 4294967296; }
  const grass = ['#596b47', '#64784b', '#526641'];
  const frostedGrass = ['#819383', '#a2b1a2', '#77887b'];
  const paths = ['#a28760', '#af9569', '#987d56'];
  const water = ['#3d676a', '#487877', '#315960'];
  const wet = type => type === 'water' || type === 'pond' || type === 'fishing' || type === 'bridge' || type === 'wreck';
  const track = type => type === 'path' || type === 'bridge' || type === 'wreck';
  const biomes = {
    meadow: ['#6c7a48', '#73834d', '#687748'],
    marsh: ['#536d55', '#5c7357', '#526b52'],
    ridge: ['#766e59', '#716f5f', '#686954'],
    heath: ['#727350', '#777854', '#6e7051'],
    birch: ['#777c51', '#7f8254', '#73774e'],
    amber: ['#8c7651', '#947d57', '#826e51'],
    springbank: ['#547971', '#597e73', '#5b7568'],
    slate: ['#676975', '#6a6d7a', '#747380'],
    willow: ['#4f7770', '#587f73', '#608579'],
    pinewood: ['#405b49', '#476451', '#486652'],
    upland: ['#787d49', '#919052', '#6d7447']
  };
  const valleyPalettes = { ...biomes, grass, frost: frostedGrass, path: paths, water };
  const inkEdge = '#292321';
  const inkPalettes = {
    grass: ['#73715c', '#76755e', '#7c785e'],
    frost: ['#96948a', '#a49d8e', '#9c9f96'],
    path: ['#ab885d', '#a18156', '#a68a67'],
    water: ['#495856', '#4c5d5c', '#525f5c'],
    birch: ['#81775d', '#898261', '#81765d'],
    amber: ['#8d6b50', '#977a56', '#8b704a'],
    ridge: ['#8a7c66', '#807463', '#7d7462'],
    heath: ['#80705d', '#7a6b60', '#887561'],
    meadow: ['#85805b', '#8d885d', '#909063'],
    marsh: ['#646d59', '#6d725d', '#637262'],
    springbank: ['#5f7a6e', '#657e71', '#6b8170'],
    slate: ['#757386', '#696d7f', '#7d7b87'],
    willow: ['#59726b', '#647d71', '#6d8277'],
    pinewood: ['#505e50', '#536451', '#516653'],
    upland: ['#9a895a', '#9b8f5b', '#a29262']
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
  const valleyRamps = shadeRamps(valleyPalettes), inkRamps = shadeRamps(inkPalettes);
  function groundShade(col, row, seed) {
    const spacing = 7, x = Math.floor(col / spacing), y = Math.floor(row / spacing);
    const smooth = f => f * f * (3 - 2 * f);
    const fx = smooth(col / spacing - x), fy = smooth(row / spacing - y);
    const at = (dx, dy) => noise(seed ^ Math.imul(x + dx, 374761393) ^ Math.imul(y + dy, 668265263));
    return Math.round(mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fy) * shadeSteps);
  }
  function terrain(g, x, y, key, isWater, snow, biome, ink, shade) {
    const ramps = ink ? inkRamps : valleyRamps;
    const family = isWater ? 'water' : snow ? 'frost' : biome;
    rect(g, (ramps[family] ?? ramps.grass)[shade], x, y, T, T);
    if (noise(key + 241) > (isWater ? .75 : .64)) return;
    g.lineWidth = .55;
    g.lineCap = 'round';
    g.strokeStyle = isWater ? '#c8ded435' : (snow ? '#dce4d566' : '#343b2637');
    g.beginPath();
    for (let i = 0; i < (isWater ? 3 : 4); i++) {
      const roll = key + i * 73;
      const px = x + 2 + noise(roll) * 17, py = y + 3 + noise(roll + 8) * 15;
      g.moveTo(px - (isWater ? 2 : 0), py);
      g.quadraticCurveTo(px + 1, py - (isWater ? .8 : 1.7), px + (isWater ? 4 : 1.7), py - (isWater ? 0 : 2.8));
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
    willow: new Path2D('M-12 5 Q-16 -4 -10 -10 Q-6 -18 0 -18 Q8 -19 13 -11 Q17 -3 12 6 L10 -2 L7 7 L6 -2 L2 3 L0 -3 L-4 7 L-5 -2 L-8 7 L-9 -3Z'),
    cliff: new Path2D('M-12 7 L-13 -1 L-9 -9 L-7 -17 L3 -13 L10 -15 L14 -5 L13 7 L5 9 L-5 8Z'),
    strata: new Path2D('M-12 2 L-8 -2 L6 -1 L12 -5 M-11 5 L-4 3 L5 4 L12 0 M-8 -7 L0 -10 L7 -7 L10 -10'),
    spruce: new Path2D('M-2 -21 Q-5 -14 -10 -11 L-4 -11 Q-9 -6 -12 -4 L-5 -5 Q-7 -2 -13 1 Q-4 2 0 -1 Q5 2 13 -1 Q8 -2 5 -6 L10 -5 Q5 -10 3 -13 L6 -12 Q1 -16 -2 -21Z'),
    brush: new Path2D('M-9 -3 Q-13 -8 -8 -11 Q-9 -14 -5 -16 Q-3 -21 1 -17 Q6 -19 8 -15 Q13 -12 10 -8 Q14 -4 8 -2 L0 -1Z'),
    deadwood: new Path2D('M-4 8 Q-1 3 -1 -3 L-9 -8 L-6 -8 L-8 -14 L-6 -13 L-4 -9 L-1 -8 L-1 -13 L-3 -18 L-1 -22 L1 -15 L3 -13 L6 -16 L9 -17 L8 -15 L4 -11 L3 -6 L7 -7 L10 -11 L11 -11 L10 -7 L8 -5 L3 -3 Q1 3 4 7 L1 6Z'),
    pine: new Path2D('M-1 -22 Q-4 -15 -7 -13 L-3 -13 Q-7 -8 -9 -6 L-4 -6 Q-8 -2 -11 1 Q-3 2 0 0 Q7 3 11 0 L5 -6 L9 -5 Q5 -10 3 -13 L6 -13 Q2 -17 -1 -22Z'),
    needles: new Path2D('M-1-20Q-3-14-6-12L-1-13Q-5-8-8-6Q-3-7 1-9L-2-13 1-13ZM-2-5Q-4-2-9 0Q-4 0-1-2Q3 0 7-1L3-3 3-5Z'),
    needleShade: new Path2D('M0-17Q3-13 5-12H2L7-7 3-8 9-1Q5 0 0-2L3-4 0-7 2-10Z'),
    winterNeedles: new Path2D('M-1-20Q-2-16-6-13L-1-14 3-13 1-17ZM-2-10Q-5-7-7-6L-3-7 0-7 2-8 5-7 2-10ZM-3-4L-8-1Q-5-1-2-2Q3 0 7-1L3-3 1-2Z'),
    broadLight: new Path2D('M-8-11Q-10-15-5-17Q-4-21 0-19Q5-23 8-17Q8-14 4-15Q1-10-1-12Q-5-9-8-11Z'),
    broadShade: new Path2D('M-8-6Q-4-7-1-5Q3-7 5-6Q9-9 11-9Q12-6 8-4Q5-1 1-3Q-5-1-8-6Z'),
    willowLines: new Path2D('M-8 2Q-9-7-5-10M-4 2Q-7-5-2-11M3-1Q2-8 0-12M7 2Q8-5 5-11M11 1Q13-4 8-10'),
    barkLines: new Path2D('M-2 5Q0 1-2-4M-4-5L-2-3M0 3L1 5'),
    birch: new Path2D('M-8 -3 Q-14 -8 -10 -13 Q-12 -18 -5 -19 Q-3 -23 2 -22 Q8 -25 10 -17 Q15 -16 12 -10 Q15 -7 8 -4 Q6 0 1 -2 Q-6 1 -8 -3Z'),
    trunk: new Path2D('M-4 7 Q-1 -2 -4 -8 L-8 -14 L-3 -11 L-1 -7 Q1 -13 2 -17 L3 -16 Q4 -9 1 -5 L5 -8 L7 -8 L2 -2 Q1 2 3 7 L0 6 L-3 8Z'),
    rock: new Path2D('M-10 4 L-11 0 L-8 -7 L1 -10 L8 -6 L11 0 L7 5 L-5 7Z'),
    cracks: new Path2D('M-8 -6 L-3 -1 L2 -4 L4 -2 L8 -5 M-3 -1 L-5 6 M4 -2 L7 3 M-8 2 L-7 4'),
    rockLight: new Path2D('M-10-1-8-6 1-9 7-6 4-3 1-5-3-1-7-4Z'),
    rockShade: new Path2D('M-10 3-7 2-4 3-4 6ZM-4 6-2 1 4-2 7 1 10 0 7 4Z'),
    oreVein: new Path2D('M-8-3-5-5-2-4-1-1 1 0 4-3 7-3 8-1 5 1 3 1 1 4-2 5-4 2-4-1-7-1Z'),
    oreGlints: new Path2D('M-7-3-5-5-3-4-5-3ZM2 0 4-2 7-2 5-1ZM-3 2-2 0 0 2-1 3Z'),
    cabin: new Path2D('M-9 -5 L9 -5 L10 7 L-10 7 Z M-11 -5 L-4 -15 L5 -14 L12 -4 L3 -6 Z'),
    roofHatch: new Path2D('M-7 -6 L-1 -14 M-3 -6 L2 -14 M1 -5 L5 -12 M5 -5 L8 -8 M-8 -3 L8 -2 M-8 1 L8 2 M-8 5 L9 6'),
    roof: new Path2D('M-12 -5 L-4 -16 L5 -15 L12 -5 L3 -6 Z'),
    roofBreak: new Path2D('M2 -14 L1 -11 L5 -10 L5 -6'),
    field: new Path2D('M-10 6Q-12-1-9-6Q-1-8 9-6Q12 0 10 6Q0 8-10 6Z'),
    furrows: new Path2D('M-7-4Q-4 1-7 5M-2-5Q1 1-2 6M3-5Q6 0 3 5M7-4Q9 0 8 4'),
    wheatStalk: new Path2D('M0 5Q0 0-1-5M0 3Q2 1 3 1M0 1Q-2 0-3-2'),
    wheatHead: new Path2D('M-1-1Q-4-3-2-6Q1-6 1-3Q0 0-1-1Z'),
    goat: new Path2D('M-10-5-12-8-8-8Q-7-11 0-10L4-9 6-12 9-11 12-8 11-5 8-5 7-1 5-3Q1 1-7 0Z'),
    goatCoat: new Path2D('M-9-5Q-7-9-2-9L2-8 5-9 7-7 6-5 3-7 2-5-1-6Q-6-4-9-5Z'),
    boar: new Path2D('M-12-3Q-12-10-3-11Q4-12 7-7L12-7 13-4 11-1 7-1 5 1Q-4 2-9 0Z'),
    boarCoat: new Path2D('M-9-6Q-8-10 0-10L4-7 3-5Q0-7-3-5L-5-6-7-4Z'),
    wolf: new Path2D('M-16-1Q-15-5-10-7Q-7-11 0-9L4-10 6-14 8-10 11-13 11-8 15-5 12-2 6-3Q2 2-5 0L-10-2Q-13 1-16-1Z'),
    wolfRuff: new Path2D('M-9-6Q-3-9 4-7L7-5 4-3 2-4-2-2Z'),
    deer: new Path2D('M-10 -5 Q-12 -10 -4 -10 L3 -9 Q7 -12 6 -15 Q10 -17 11 -14 L15 -13 L13 -10 L10 -10 Q10 -5 6 -3 L-5 -1Z'),
    deerBib: new Path2D('M5-9 7-13 9-12 8-8 8-5 5-4 3-4Q5-6 5-9Z'),
    rabbit: new Path2D('M-8 1Q-12 0-9-3Q-8-4-6-5Q-3-9 1-6Q-1-13 2-14Q5-15 4-7Q9-7 8-1Q6 2 2 1Z'),
    rabbitEar: new Path2D('M2-7Q1-11 2-13Q3-13 3-9Z')
  };
  function inkShape(g, path, fill, outline = inkEdge) {
    if (fill) { g.fillStyle = fill; g.fill(path); }
    if (outline) {
      g.strokeStyle = outline;
      g.lineWidth = 1.05;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.stroke(path);
    }
  }
  function inkOval(g, fill, x, y, rx, ry, outline = false) {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill; g.fill();
    if (outline) { g.strokeStyle = inkEdge; g.lineWidth = .9; g.stroke(); }
  }
  function roundedPath(x, y, w, h, radius) {
    const p = new Path2D();
    p.moveTo(x + radius, y); p.lineTo(x + w - radius, y);
    p.quadraticCurveTo(x + w, y, x + w, y + radius); p.lineTo(x + w, y + h - radius);
    p.quadraticCurveTo(x + w, y + h, x + w - radius, y + h); p.lineTo(x + radius, y + h);
    p.quadraticCurveTo(x, y + h, x, y + h - radius); p.lineTo(x, y + radius);
    p.quadraticCurveTo(x, y, x + radius, y); p.closePath();
    return p;
  }
  const treeTones = {
    amber: ['#ac7042', '#e6a958', '#794d42'],
    birch: ['#819753', '#b2b96a', '#596e49'],
    willow: ['#678c65', '#94ad71', '#456657'],
    ink: ['#59674f', '#828a64', '#44483b'],
    pine: ['#38634f', '#689369', '#284f42'],
    spruce: ['#4e724d', '#7b9660', '#355740'],
    winter: ['#617a6b', '#9cae9a', '#3e5d53']
  };
  function drawTree(g, index, tile, snow, ink) {
    g.scale(index % 2 ? 1 : -1, .81 + .26 * noise(index * 29));
    g.rotate((noise(index * 43) - .5) * .24);
    const broadleaf = tile.biome === 'amber' || tile.biome === 'birch' || tile.biome === 'willow';
    const dead = !broadleaf && tile.variant === 4 && index % 3 === 0;
    inkOval(g, '#25352766', 1, 8, 11.5, 3.1);
    inkShape(g, dead ? inkShapes.deadwood : inkShapes.trunk, tile.biome === 'birch' ? '#c9bca1' : '#806047');
    inkShape(g, inkShapes.barkLines, null, '#473a33a2');
    if (dead) return;
    const tones = snow ? treeTones.winter : broadleaf ? treeTones[tile.biome] : ink ? treeTones.ink :
      tile.variant < 2 ? treeTones.spruce : treeTones.pine;
    const [leaves, light, shade] = tones;
    const willow = tile.biome === 'willow';
    const crown = willow ? inkShapes.willow : broadleaf ? inkShapes.birch : tile.variant === 0 ? inkShapes.brush :
      tile.variant < 3 ? inkShapes.spruce : inkShapes.pine;
    g.save();
    inkShape(g, crown, leaves, null);
    g.clip(crown);
    if (willow) inkShape(g, inkShapes.willowLines, null, light + 'a0');
    else {
      inkShape(g, broadleaf ? inkShapes.broadShade : inkShapes.needleShade, shade, null);
      inkShape(g, broadleaf ? inkShapes.broadLight : inkShapes.needles, light, null);
    }
    if (snow) inkShape(g, broadleaf ? inkShapes.broadLight : inkShapes.winterNeedles, '#d3dbca', null);
    g.restore();
    inkShape(g, crown, null, ink ? '#302c27' : '#27392e');
  }
  function drawRock(g, type, biome, snow, index) {
    const cliff = type === 'rock' && biome === 'slate';
    const ore = type === 'ironVein' || type === 'copperVein';
    g.scale(index % 2 ? -1 : 1, 1);
    if (type === 'rock' && !cliff) g.scale(.59 + .13 * noise(index), .58);
    inkOval(g, '#252a2c66', 1, 7, 12.3, 3.2);
    const shape = cliff ? inkShapes.cliff : inkShapes.rock;
    inkShape(g, shape, snow ? '#9ba4a0' : cliff ? '#7e798b' : '#827e71', null);
    if (cliff) inkShape(g, inkShapes.strata, null, '#494656');
    else {
      inkShape(g, inkShapes.rockLight, snow ? '#d1d7cb' : '#aaa48f', null);
      inkShape(g, inkShapes.rockShade, '#514f486f', null);
      inkShape(g, inkShapes.cracks, null, '#453f3783');
    }
    if (ore) {
      const iron = type === 'ironVein';
      inkShape(g, inkShapes.oreVein, iron ? '#7998a8' : '#c47f58', iron ? '#38535d' : '#6d493a');
      inkShape(g, inkShapes.oreGlints, iron ? '#c3d9d9' : '#f4b07c', null);
      if (!iron) inkOval(g, '#6a9f83', 4, 2, 1.7, .9);
    }
    inkShape(g, shape, null, '#373730');
  }
  function sprite(g, x, y, index, tile, tick, snow, ink, crop = 'ripe') {
    const type = tile.type;
    if (!['tree', 'boulder', 'rock', 'copperVein', 'ironVein', 'hut', 'damagedHut', 'plot', 'field', 'herbs'].includes(type)) {
      drawProp(g, x, y, type, tick, tile.ready, tile.rotation);
      if (type === 'cistern' && tile.storedWater) inkOval(g, '#79aab5', x + 12, y + 9.5, 6, 2);
      if (type === 'grave' && tile.buried !== undefined) {
        inkOval(g, '#9a936c', x + 12, y + 15, 2.2, 1.7, true);
        inkOval(g, '#d9c388', x + 11.5, y + 14.8, .9, .75);
      }
      return;
    }
    g.save();
    g.translate(x + 12, y + 14);
    if (type === 'tree') {
      drawTree(g, index, tile, snow, ink);
    } else if (type === 'hut' || type === 'damagedHut') {
      inkOval(g, '#291e255b', 1, 7, 13, 3);
      inkShape(g, inkShapes.cabin, type === 'hut' ? '#b58561' : '#947153');
      inkShape(g, inkShapes.roof, snow ? '#c2b9a2' : type === 'hut' ? '#a66449' : '#795346');
      inkShape(g, inkShapes.roofHatch, null, '#503630ae');
      inkOval(g, '#3a2b23', -2, 4, 2, 3);
      inkShape(g, roundedPath(3, 0, 3.5, 3.5, .6), '#f2be79');
      if (type === 'damagedHut') inkShape(g, inkShapes.roofBreak, null, '#3c2923');
    } else if (C.crops.includes(type)) {
      inkShape(g, inkShapes.field, type === 'plot' ? '#85674a' : '#8c644a');
      inkShape(g, inkShapes.furrows, null, '#4b3e34');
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
        } else {
          if (plant === 'roots' && ripe) inkOval(g, '#bb7455', 0, 3, 2.4, 2.05, true);
          const tint = plant === 'greens' && ripe ? (snow ? '#b7cc8e' : '#a3b85e') : '#728c51';
          inkOval(g, tint, -1.05, -1, 1.65, 2.7, true);
          inkOval(g, tint, 1.05, -.6, 1.55, 2.24, true);
          inkOval(g, '#c2ca83', 0, -1.8, .75, 1.8);
        }
        g.restore();
      }
    } else if (type === 'herbs') {
      inkOval(g, '#5a4337', 0, 2, 11, 8, true);
      for (const dx of [-6, 0, 6]) {
        inkOval(g, '#3a302a', dx, 4, 2.2, 1.1);
        inkOval(g, snow ? '#b4ad83' : '#8f9b62', dx, 1, 2.7, 3.7, true);
        inkOval(g, '#d4b7c3', dx + 1, -2, 1.35, 1.55);
      }
    } else {
      drawRock(g, type, tile.biome, snow, index);
    }
    g.restore();
  }
  const wallLeft = 1, wallRight = 2, wallUp = 4, wallDown = 8;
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
      const type = neighbor(tiles, col + dc, row + dr)?.type;
      if (wet(type)) continue;
      const { edge, fill } = shoreProfiles[Math.floor(noise(variation + i * 123) * shoreProfiles.length)];
      g.save();
      g.translate(x + dx, y + dy);
      g.rotate(angle);
      g.scale(1, 2.2);
      inkShape(g, fill, snow ? '#a0b2a348' : '#79b0a368', null);
      g.scale(1, 1 / 2.2);
      inkShape(g, fill, snow ? '#b4bfaf' : ink ? '#a39872' : '#9aa675', null);
      inkShape(g, edge, null, snow ? '#ebede1a3' : '#dce0b077');
      g.restore();
    }
  }
  function trackFootprint(mask, radius) {
    const p = new Path2D(), half = T / 2;
    p.ellipse(half, half, radius + 1.5, radius + 1, 0, 0, Math.PI * 2);
    if (mask & wallLeft) p.rect(0, half - radius, half, 2 * radius);
    if (mask & wallRight) p.rect(half, half - radius, half, 2 * radius);
    if (mask & wallUp) p.rect(half - radius, 0, 2 * radius, half);
    if (mask & wallDown) p.rect(half - radius, half, 2 * radius, half);
    return p;
  }
  const trackArt = Array.from({ length: 16 }, (_, mask) => ({
    verge: trackFootprint(mask, 8.5), soil: trackFootprint(mask, 6.4)
  }));
  function drawTrack(g, x, y, col, row, tiles, variation, shade, ink) {
    const mask = (track(neighbor(tiles, col - 1, row)?.type) ? wallLeft : 0) |
      (track(neighbor(tiles, col + 1, row)?.type) ? wallRight : 0) |
      (track(neighbor(tiles, col, row - 1)?.type) ? wallUp : 0) |
      (track(neighbor(tiles, col, row + 1)?.type) ? wallDown : 0);
    const { verge, soil } = trackArt[mask];
    const offset = noise(variation + 44) * 5;
    g.save();
    g.translate(x, y);
    inkShape(g, verge, ink ? '#ad8b635b' : '#c7af6c65', null);
    inkShape(g, soil, (ink ? inkRamps : valleyRamps).path[shade], null);
    g.strokeStyle = '#59463850';
    g.lineWidth = .62;
    g.beginPath();
    g.moveTo(7 + offset, 11); g.lineTo(9 + offset, 10.2);
    g.moveTo(11 + offset, 14); g.lineTo(13 + offset, 13.7);
    g.stroke();
    g.restore();
  }
  function fadeEdge(g, x, y, [dx, dy, , dc, dr], depth, start, end) {
    const innerX = x + dx - dc * depth, innerY = y + dy - dr * depth;
    const gradient = g.createLinearGradient(x + dx, y + dy, innerX, innerY);
    gradient.addColorStop(0, start);
    gradient.addColorStop(1, end);
    rect(g, gradient, Math.min(x + dx, innerX), Math.min(y + dy, innerY), dc ? depth : T, dc ? T : depth);
  }
  function biomeEdges(g, x, y, col, row, tiles, biome, shade, ink) {
    const ramps = ink ? inkRamps : valleyRamps;
    for (const edge of edges) {
      const [, , , dc, dr] = edge;
      const next = neighbor(tiles, col + dc, row + dr);
      if (!next || wet(next.type) || next.biome === biome) continue;
      const color = (ramps[next.biome] ?? ramps.grass)[shade].slice(4, -1);
      fadeEdge(g, x, y, edge, 8, 'rgba(' + color + ',.48)', 'rgba(' + color + ',0)');
    }
  }
  const bridgeDeck = roundedPath(-.5, 6, 25, 13, 2);
  const bridgeLines = new Path2D('M1 8H23M1 17H23M5 7V18M10 7V18M15 7V18M20 7V18');
  const wreckDeck = new Path2D('M0 6H9L10 9 7 13 9 17H0ZM13 16L21 15 23 18 16 21Z');
  function drawBridge(g, x, y, type) {
    g.save();
    g.translate(x, y);
    inkShape(g, type === 'bridge' ? bridgeDeck : wreckDeck, '#a3835f');
    if (type === 'bridge') inkShape(g, bridgeLines, null, '#6f5741');
    g.restore();
  }
  function groundSnow(g, x, y, key) {
    const roll = noise(key + 29);
    if (roll < .59) return;
    const px = x + 7 + noise(key + 31) * 10;
    const py = y + 5 + noise(key + 37) * 14;
    inkOval(g, '#dce7d54c', px, py, 4 + roll * 3, 2 + roll);
    inkOval(g, '#ecf0df68', px - .9, py - .75, 3.1 + roll * 2, 1.5);
  }
  const berryLeaves = new Path2D('M-6 1Q-8-2-4-3Q-3-6 0-4Q2-6 4-3Q8-3 6 1Q3 4-3 4Q-6 3-6 1Z');
  const berryShine = new Path2D('M-5-1Q-3-3-1-2M1-3Q3-4 4-1M-2 1L0 0');
  function berries(g, x, y, ripe, ink) {
    g.save();
    g.translate(x + 15, y + 15);
    inkOval(g, '#29352740', 0, 3, 7, 2);
    inkShape(g, berryLeaves, ink ? '#627158' : '#4f7750', '#354537');
    inkShape(g, berryShine, null, '#b8c88a76');
    if (ripe) {
      inkOval(g, '#c97867', -3, -1.5, 1.25, 1.25);
      inkOval(g, '#de8e76', 2, -1, 1.2, 1.2);
      inkOval(g, '#ad645b', 0, 1.6, 1.15, 1.15);
    }
    g.restore();
  }
  function flowerPatch(g, x, y, variant, biome, shade) {
    if (noise(variant + 28) > .22 + shade / (shadeSteps * 2.8)) return;
    const px = x + 4 + noise(variant + 9) * 13, py = y + 4 + noise(variant + 3) * 13;
    const petals = biome === 'heath' ? '#b58c9c' : biome === 'upland' ? '#e6c77c' : '#e6d7a8';
    for (let i = 0; i < 3; i++) {
      const dx = (i - 1) * 2.45, dy = noise(variant + i * 73) * 3;
      inkOval(g, '#556f43', px + dx, py + dy + 1.5, .55, 1.65);
      inkOval(g, petals, px + dx - .3, py + dy, i === 1 ? 1.15 : .8, .75);
    }
  }
  const props = {
    cistern: [
      ['#8d674a', 'M-9-5Q0-10 9-5L8 6Q0 11-8 6Z'],
      ['#413f34', 'M-9-5Q0-10 9-5Q8 0 0 0Q-8 0-9-5Z'],
      ['#776f5c', 'M-8 1Q0 5 8 1L8 4Q0 8-8 4Z'],
      [null, 'M-5 0-4 3M5 0 4 3M0 5V8']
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
      ['#c5bda7', 'M-10 7L-9-6 0-15 10-6 10 7Z'],
      ['#778677', 'M-11-5 0-15 11-5 6-5 0-9-6-5Z'],
      ['#a2584c', 'M-2-3H1V0H4V3H1V6H-2V3H-5V0H-2Z']
    ],
    pantry: [
      ['#98734e', 'M-10 7V-6L-6-12H6L10-6V7Z'],
      ['#b48755', 'M-11-5-6-12H6L11-5Z'],
      ['#67513e', 'M-4 7V-3H4V7Z'],
      [null, 'M-2-2L2 6M2-2L-2 6']
    ],
    beacon: [
      ['#7d6151', 'M-8 8-4-21H4L8 8H4L1-17H-1L-4 8Z'],
      [null, 'M-6-2L5-12M-5-12L6-2'],
      ['#916847', 'M-7-23H7L5-18H-5Z'],
      ['#ebbf79', 'M-4-23Q-5-26-1-27L1-31 3-27 5-23Z']
    ],
    pen: [
      ['#7b6048', 'M-2-9H2V8H-2Z'],
      ['#b69c63', 'M-7-12H7V-4H-7Z'],
      [null, 'M-4-9H4M-4-6H4M-2-10V-6M2-10V-6']
    ],
    smelter: [
      ['#5d6461', 'M2-10V-18H8V-7Z'],
      ['#8c9484', 'M1-19H9V-16H1Z'],
      ['#6b746b', 'M-9 7V-5Q-9-12 0-13 8-13 10-5V7Z'],
      ['#9ea18b', 'M-7-6Q-5-11 1-11Q5-11 7-8L4-7Z'],
      ['#443b34', 'M-6 7V1Q-5-5 0-5 5-5 6 1V7Z'],
      ['#e58952', 'M-4 6Q-4 3-1 1L0 3 2 0 4 6Z'],
      ['#f7cf86', 'M-2 6L1 3 2 6Z'],
      [null, 'M-8-4H8M-8 1H-6M6 1H9M-9 7H10']
    ],
    stonecutter: [
      ['#715b48', 'M-10 0H10V8H7V5H-7V8H-10Z'],
      ['#a68b6a', 'M-11 0-8-5H10L11 0V3H-11Z'],
      ['#8b9da0', 'M-8-3-6-9-1-10 4-8 3-2-3 0Z'],
      ['#bbc9c5', 'M-6-8-1-10 3-8-3-6Z'],
      ['#597987', 'M4-1V-6H6V-2L10-3V0H7V2H4Z'],
      [null, 'M1-5L-3-3M8-3V-7']
    ],
    gearBench: [
      ['#604a40', 'M-10 0H10V8H6V4H-6V8H-10Z'],
      ['#c5a176', 'M-11-1-8-6H9L11-1V2H-11Z'],
      ['#574b42', 'M-2-3H3V-8L6-10 9-9 7-5H5V0H-2Z'],
      ['#b1b9ad', 'M5-10H9L8-7 4-6 3-8Z'],
      [null, 'M-8-3H-4M-8 0H-2']
    ],
    grave: [
      ['#695846', 'M-9 2Q-8-3-1-4Q6-4 9 0L8 6Q2 9-7 6Z'],
      ['#947c5a', 'M-7 3Q-5-1 0-1Q4-1 7 2L5 5Q-2 7-7 3Z'],
      ['#888981', 'M-3 1V-6Q-3-9 0-9Q3-9 3-6V1Z'],
      [null, 'M0-7V-2M-1.5-5H1.5M-7 3L-4 4M5 3L7 2']
    ],
    butcherTable: [
      ['#694a3b', 'M-10-4H10V8H7V3H-7V8H-10Z'],
      ['#b18763', 'M-11 0-9-7H9L11 0V3H-11Z'],
      ['#e3b388', 'M-9-5H0L1 1H-10Z'],
      ['#b96854', 'M-8-3Q-7-6-3-4Q1-5 0-1Q-4 1-8-1Z'],
      ['#e29e82', 'M-8-3Q-5-4-3-2L-1-2Q-6 0-8-2Z'],
      ['#bbcac0', 'M1-3L5-8H10L9-4 4-1Z'],
      [null, 'M0 1L3-3M6-6L8-6']
    ],
    kitchen: [
      ['#865b44', 'M-10 0H10V8H7V5H-7V8H-10Z'],
      ['#bb8d5f', 'M-11 1-9-5H9L11 1V3H-11Z'],
      ['#e3bb82', 'M-8-3H-2V0H-9Z'],
      ['#8ba7a4', 'M1-6H9L8-2Q5 0 2-2Z'],
      ['#ced8c3', 'M1-6Q1-9 5-9T9-6Q5-4 1-6Z'],
      [null, 'M4-9V-11H6V-9M0-5H1M9-5H11']
    ],
    stove: [
      ['#a66348', 'M-9 2H9L5 7H-5Z'],
      ['#8c5b49', 'M-10-4Q0-1 10-4L7 3Q0 7-7 3Z'],
      ['#e6a85f', 'M-4-3Q-5-6-1-8L0-6 2-10Q5-5 4-3Z']
    ],
    lamp: [
      ['#94734e', 'M-4 7H4L2 5 1-2H-1L-2 5Z'],
      ['#d4a965', 'M-5-5-3-10H3L5-5 3-1H-3Z'],
      ['#fff1ba', 'M-1-2V-7Q1-8 2-5L1-2Z']
    ],
    shelf: [
      ['#976c4b', 'M-10 8V-9H10V8H7V-6H-7V8Z'],
      ['#64615a', 'M-7 5V-6H7V5Z'],
      ['#c09c6b', 'M-6 3V-1H-1V3ZM1 3V-3H5V3Z'],
      [null, 'M-8 5H8']
    ],
    table: [
      ['#795c46', 'M-8 7V3H8V7Z'],
      ['#bb946c', 'M-10-6Q-10-8-7-8H7Q10-8 10-6V1H-10Z'],
      ['#e6d9b0', 'M-7-6Q-5-8-3-6V-3H-7ZM3-6Q5-8 7-6V-3H3Z'],
      [null, 'M-8 5H8']
    ],
    stump: [
      ['#745540', 'M-7 6-5 1-4-2H4L5 1 7 5 3 4 2 7-1 6-4 7Z'],
      ['#c19967', 'M-5-2Q0-6 5-2V0Q0 4-5 0Z'],
      [null, 'M-2-1Q0-2 2-1']
    ],
    spring: [
      ['#58857e', 'M-10 3Q-12-3-5-5 2-8 8-3Q13 3 8 7L-5 8Z'],
      [null, 'M-7 2Q-3-2 1 0T7 1M-3 5Q1 2 5 4']
    ],
    fishing: [
      ['#c5d0ae', 'M-8 2Q-3-5 3 0L8-3V4L3 2Q-2 7-8 2Z'],
      [null, 'M-10 7Q-5 5-2 7T6 7']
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
  const wideKitchen = [
    ['#865b44', 'M-20-2H20V8H16V5H-16V8H-20Z'],
    ['#bb8d5f', 'M-22 0-19-7H19L22 0V3H-22Z'],
    ['#e3bb82', 'M-18-5H-6V0H-19Z'],
    ['#7a9c6a', 'M-17-3Q-13-5-9-3L-10-1H-16Z'],
    ['#61918b', 'M5-6H18L17-2Q12 1 7-2Z'],
    ['#b8c9a4', 'M5-6Q6-10 12-10T18-6Q12-4 5-6Z'],
    ['#b26e51', 'M-3-2V-7Q1-9 4-7L3-2Z'],
    [null, 'M11-10V-12H13V-10M4-5H6M17-5H19M-3 1V3M-18 5H-5M0 5H16'],
    ['#dfb477', 'M-3-7Q1-9 4-7Q1-5-3-7Z']
  ].map(([fill, shape]) => [fill, new Path2D(shape)]);
  function drawWideKitchen(g, x, y, rotation = 0) {
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.rotate(rotation * Math.PI / 2);
    g.translate(T / 2, 0);
    inkOval(g, '#291e254a', 0, 7, 21, 2.5);
    for (const [fill, shape] of wideKitchen) inkShape(g, shape, fill);
    g.restore();
  }
  const bedShape = roundedPath(-7, -10, 14, 18, 2);
  const pillowShape = roundedPath(-5, -8, 10, 4.5, 1.5);
  const quiltShape = roundedPath(-5, -3, 10, 9, 1.5);
  const quiltFold = new Path2D('M-4-1H4M-2-1V5M3-1V5');
  const medicalCross = new Path2D('M-1-1H1V1H3V3H1V5H-1V3H-3V1H-1Z');
  function drawProp(g, x, y, type, tick, ready, rotation) {
    const art = propPaths[type], bed = type === 'bed' || type === 'hospitalBed';
    if ((!art && !bed) || type === 'fishing' && tick < ready) return;
    g.save();
    g.translate(x + 12, y + 14);
    if (rotation) g.rotate(rotation * Math.PI / 2);
    if (bed) {
      const medical = type === 'hospitalBed';
      inkOval(g, '#312b2a61', 1, 7, 7.5, 2.8);
      inkShape(g, bedShape, '#a77755');
      inkShape(g, pillowShape, '#ede1c8');
      inkShape(g, quiltShape, medical ? '#a8bca3' : '#6f96a8');
      if (medical) inkShape(g, medicalCross, '#a6564c', null);
      else inkShape(g, quiltFold, null, '#b8ccd077');
    } else {
      if (Object.hasOwn(C.builds, type) && type !== 'fishing') inkOval(g, '#312b2a58', 1, 7.3, 10, 2.7);
      for (const [fill, shape] of art) inkShape(g, shape, fill);
    }
    g.restore();
  }
  const longBed = roundedPath(-8, -20, 16, 40, 2);
  const longPillow = roundedPath(-5.5, -17, 11, 6, 1.7);
  const longQuilt = roundedPath(-6, -9, 12, 25, 2);
  const benchSurface = roundedPath(-33, -8, 66, 16, 2);
  const benchLegs = new Path2D('M-31 3H31V11H27V7H-27V11H-31Z');
  const benchGrain = new Path2D('M-30-4H-12M12-4H30M-30 1H-13M13 1H30M-29 5H29');
  const writingTop = roundedPath(-20, -8, 40, 16, 2);
  const writingLegs = new Path2D('M-18 4H18V11H14V8H-14V11H-18Z');
  const openNotes = new Path2D('M-13 3V-5Q-4-7 0-3Q5-6 10-4V3Q5 1 0 5Q-6 1-13 3Z');
  const rackFrame = new Path2D('M-20 8V-8H20V8H17V-4H-17V8Z');
  const jerkyStrip = new Path2D('M-3-3Q0-5 3-3L2 2 3 6-1 7-3 3Z');
  function drawSizedBuilding(g, x, y, type, rotation = 0) {
    if (type === 'kitchen') { drawWideKitchen(g, x, y, rotation); return; }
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
      inkShape(g, longQuilt, floorMat ? '#c7a66b' : medical ? '#a8bca3' : '#6f96a8');
      if (medical) inkShape(g, medicalCross, '#a6564c', null);
      else inkShape(g, quiltFold, null, '#d7caa277');
    } else if (type === 'researchBench') {
      inkOval(g, '#312b2a61', 0, 9, 20, 3.2);
      inkShape(g, writingLegs, '#735844');
      inkShape(g, writingTop, '#bc9464');
      inkShape(g, openNotes, '#efd6a5');
      rect(g, '#9d7657', -9, -1, 6, .7);
      rect(g, '#9d7657', 3, 0, 4, .7);
      inkOval(g, '#3f4a48', 15, 2, 2.7, 2.2, true);
      poly(g, '#d6e0cb', 15, 0, [[-3,1],[0,-5],[3,-5],[1,-1]]);
    } else if (type === 'dryingRack') {
      inkOval(g, '#312b2a61', 0, 8, 20, 3);
      inkShape(g, rackFrame, '#b08859');
      for (const [i, offset] of [-12, -4, 4, 12].entries()) {
        g.save(); g.translate(offset, i % 2 ? 1 : 0); g.rotate(i % 2 ? -.16 : .11);
        inkShape(g, jerkyStrip, i % 2 ? '#ad6949' : '#9a4e42');
        g.restore();
      }
    } else if (width === 3) {
      const furnace = type === 'smelter';
      inkOval(g, '#312b2a61', 1, 8, 31, 4);
      inkShape(g, benchLegs, furnace ? '#565954' : '#715b48');
      inkShape(g, benchSurface, furnace ? '#848575' : '#b38d67');
      inkShape(g, benchGrain, null, '#5447388e');
      drawProp(g, -12, -15, type, 0);
      if (furnace || type === 'stonecutter') {
        inkOval(g, '#a1a496', -22, -1, 6, 3, true);
        inkOval(g, '#8c948a', 22, 1, 5, 3, true);
      }
      if (type === 'gearBench') {
        gearMark(g, 'buckler', -21, -2, 1.1);
        gearMark(g, 'pike', 20, -1, 1.25);
        gearMark(g, 'sling', 10, 3, .62, .12);
      }
    } else if (type === 'shelf') {
      drawProp(g, -23, -13, type, 0);
      drawProp(g, -1, -13, type, 0);
    } else {
      g.scale(1, 1.9);
      drawProp(g, -12, -13, type, 0);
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
    inkShape(g, fenceRails[mask], '#b48d5e');
    inkShape(g, fencePost, '#8d694b');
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
    ironWall: ['#75888f', '#b5c4c3', '#4c626c'],
    door: ['#98714f', '#c6a17a', '#694836']
  };
  const doorFrame = roundedPath(-7.3, -5.1, 14.6, 10.2, 1.1);
  const doorLeaf = roundedPath(-6.6, -4.4, 6.6, 8.8, .6);
  const doorBoards = new Path2D('M-4.8-3V3M-2.9-3V3');
  const doorVertical = mask => Number(!!(mask & wallUp)) + Number(!!(mask & wallDown)) >
    Number(!!(mask & wallLeft)) + Number(!!(mask & wallRight));
  function drawWallRim(g, x, y, mask) {
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.fillStyle = inkEdge;
    g.fill(wallShapes[mask].rim);
    g.restore();
  }
  function drawDoorLeaves(g, open) {
    g.save();
    g.clip(doorFrame);
    for (const side of [1, -1]) {
      g.save();
      g.scale(side, 1);
      g.translate(-5.4 * open, 0);
      inkShape(g, doorLeaf, '#c19465');
      inkShape(g, doorBoards, null, wallFinish.door[2]);
      inkOval(g, '#ead39a', -1.4, .1, .64, .88, true);
      g.restore();
    }
    g.restore();
  }
  function drawWallFace(g, type, x, y, mask, snow, rotation, leaves = true) {
    const [face, light, dark] = wallFinish[type];
    g.save();
    g.translate(x + T / 2, y + T / 2);
    g.fillStyle = face;
    g.fill(wallShapes[mask].face);
    if (type === 'door') {
      g.rotate((rotation ?? Number(doorVertical(mask))) * Math.PI / 2);
      inkShape(g, doorFrame, '#514438');
      if (leaves) drawDoorLeaves(g, 0);
    } else {
      const horizontal = !mask || (mask & (wallLeft | wallRight)) !== 0;
      const vertical = mask & (wallUp | wallDown);
      const left = mask & wallLeft ? -T / 2 : -4, right = mask & wallRight ? T / 2 : 4;
      const top = mask & wallUp ? -T / 2 : -4, bottom = mask & wallDown ? T / 2 : 4;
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
      if (type === 'ironWall') {
        inkOval(g, light, -2, 0, .75, .7);
        inkOval(g, light, 2, 0, .75, .7);
      } else if (type === 'wall') {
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
    const tiled = type === 'tileFloor', stone = type === 'stoneFloor';
    const spacing = tiled ? 6 : stone ? 8 : 5;
    rect(g, tiled ? '#b6a48c' : stone ? '#8d9082' : '#a98762', x, y, T, T);
    g.save();
    g.translate(x, y);
    if (!tiled && !stone) {
      rect(g, '#ddb68a38', 0, 1, T, 4);
      rect(g, '#684a3245', 0, 10, T, 4);
      rect(g, '#ddb68a31', 0, 16, T, 4);
    }
    g.lineWidth = .65;
    g.strokeStyle = tiled || stone ? '#51493e87' : '#72523b';
    g.beginPath();
    for (let row = 0; row < T; row += spacing) {
      g.moveTo(0, row + .4); g.lineTo(T, row + .4);
      if (tiled || stone) {
        for (let column = (stone && row % 16 ? 4 : 0); column < T; column += spacing) {
          g.moveTo(column + .3, row); g.lineTo(column + .3, row + spacing);
        }
      } else {
        const start = 2 + (row + index) % 11;
        g.moveTo(start, row + 2); g.quadraticCurveTo(start + 4, row + 2.5, start + 8, row + 2);
      }
    }
    g.stroke(); g.restore();
  }
  function roomEdges(g, x, y, col, row, tiles) {
    for (const edge of edges) {
      const [, , , dc, dr] = edge;
      if (wallType(neighbor(tiles, col + dc, row + dr)?.type)) {
        fadeEdge(g, x, y, edge, 7, '#382d2596', '#382d2500');
      }
    }
  }
  let groundKey = '';
  const artTiles = {};
  function projectArt(g, x, y, type, rotation) {
    const tile = artTiles[type] ?? (artTiles[type] = { type, variant: 0, ready: 0 });
    if (type === 'fence') drawFence(g, x, y, wallLeft | wallRight);
    else if (type === 'fenceGate') drawGateFrame(g, x, y, rotation ?? 0, true);
    else if (Colony.floors.includes(type)) paintFloor(g, x, y, 0, type);
    else {
      sprite(g, x, y, 0, rotation === undefined ? tile : { ...tile, rotation }, 0);
      if (wallType(type)) {
        const mask = type === 'door' ? 0 : wallLeft | wallRight;
        drawWallRim(g, x, y, mask);
        drawWallFace(g, type, x, y, mask, false, rotation);
      }
    }
  }
  function buildThumb(type) {
    const canvas = document.createElement('canvas');
    canvas.className = 'build-art';
    canvas.width = 64; canvas.height = 68;
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    if (C.footprintSizes[type]) {
      const [width, height] = C.footprintSizes[type];
      const scale = Math.min(60 / (width * T), 57 / (height * T));
      g.translate((64 - width * T * scale) / 2, (68 - height * T * scale) / 2);
      g.scale(scale, scale);
      drawSizedBuilding(g, 0, 0, type);
      return canvas;
    }
    g.scale(2, 2);
    if (type === 'beacon') { g.translate(6, 15); g.scale(.8, .8); }
    else g.translate(4, 9);
    projectArt(g, 0, 0, type);
    return canvas;
  }
  function planMark(g, x, y, type, color, connected = () => false, rotation) {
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
      projectArt(g, x, y, type, rotation);
      g.restore();
      outline(1, 1, 21, 21);
    } else if (type === 'barricade') {
      projectArt(g, x, y, type);
      outline(2, 2, 19, 19);
    } else if (type === 'bed') {
      outline(6, 3, 11, 17); outline(8, 5, 7, 4);
    } else if (Colony.floors.includes(type)) {
      outline(4, 4, 15, 15);
      g.fillRect(x + 5, y + 9, 14, 1); g.fillRect(x + 5, y + 14, 14, 1);
    } else if (type === 'table') {
      outline(4, 6, 15, 7); outline(7, 16, 9, 2);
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
    } else if (type === 'mineArea') {
      g.beginPath(); g.moveTo(x + 7, y + 18); g.lineTo(x + 15, y + 8);
      g.moveTo(x + 9, y + 7); g.lineTo(x + 15, y + 8); g.lineTo(x + 19, y + 13); g.stroke();
    } else if (type === 'dismantle' || type === 'cancel' || type === 'removeStockpile') {
      g.beginPath(); g.moveTo(x + 5, y + 5); g.lineTo(x + 19, y + 19);
      g.moveTo(x + 19, y + 5); g.lineTo(x + 5, y + 19); g.stroke();
    } else if (Object.hasOwn(Colony.builds, type)) {
      g.save();
      g.globalAlpha = .82;
      projectArt(g, x, y, type);
      g.restore();
      outline(1, 1, 21, 21);
    } else {
      outline(5, 5, 13, 13); outline(9, 9, 5, 5);
    }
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
    const snow = s.weather === 'cold';
    if (overviewState === s && overviewTick === s.tick && overviewInk === ink && overviewSnow === snow) return;
    if (overview.width !== W || overview.height !== H) { overview.width = W; overview.height = H; }
    const image = overviewContext.createImageData(W, H), palette = ink ? inkPalettes : valleyPalettes;
    const symbols = { tree: ink ? '#405042' : '#43593c', ironVein: '#7d8c9a', copperVein: '#ac7757', rock: '#8a8980',
      boulder: '#76786f', path: '#ab885d', bridge: '#c5a77a', wreck: '#765642', field: '#947647' };
    const frost = snow ? palette.frost[1] : null;
    const colors = new Map();
    for (let pos = 0; pos < s.tiles.length; pos++) {
      const tile = s.tiles[pos];
      const land = wet(tile.type) ? palette.water[0] : frost ?? (palette[tile.biome] ?? palette.grass)[0];
      const built = wallType(tile.type) || Object.hasOwn(C.builds, tile.type);
      const color = tile.order ? '#c0cdb0' : tile.floor ? '#b0936f' : symbols[tile.type] ?? (built ? '#b88963' : land);
      if (!colors.has(color)) colors.set(color, parseInt(color.slice(1), 16));
      const rgb = colors.get(color), offset = pos * 4;
      image.data[offset] = rgb >> 16;
      image.data[offset + 1] = rgb >> 8 & 255;
      image.data[offset + 2] = rgb & 255;
      image.data[offset + 3] = 255;
    }
    overviewContext.putImageData(image, 0, 0);
    overviewState = s; overviewTick = s.tick; overviewInk = ink; overviewSnow = snow;
  }
  const stockpileColors = { all: '#b5e2cc', food: '#ecd190', materials: '#a9c8df', meds: '#dbb9e5', carcasses: '#e8ae9a',
    gear: '#e3bd79', bodies: '#cab7aa' };
  function terrainKey(tile, s) {
    const status = C.crops.includes(tile.type) ? C.cropStage(s, tile) : s.tick >= tile.ready ? '+' : '';
    return tile.type + (tile.biome ?? '') + tile.variant + (tile.floor ? tile.floorKind ?? '=' : '') + (tile.order || '') +
      (tile.stockpile ? 'S' + (tile.stockpileFilter ?? '') : '') + (tile.afterCut || '') + (tile.urgent ? '!' : '') + (tile.delivered !== undefined ? '*' : '') +
      (tile.rotation ?? '-') + (tile.orderRotation ?? '-') + (tile.kitchenLink ?? '-') + (tile.partOf ?? '-') + (tile.buried ?? '-') +
      status + (tile.plantedCrop ?? '') + (s.tick < tile.bareUntil ? '-' : '') + (tile.storedWater ? '~' : '') +
      (tile.buildCost !== undefined ? 'D' + tile.delivered : '');
  }
  // An even gutter keeps tiles aligned to whole raster pixels at 1.5×.
  const chunkSize = 8, chunkGutter = 4, terrainChunks = new Map();
  let chunkState, chunkInk, chunkScale;
  function drawTerrainChunks(g, s, ink, canvas) {
    const { a: zoomX, d: zoomY, e: mapX, f: mapY } = g.getTransform();
    const density = Math.max(zoomX, zoomY);
    const scale = density >= 2.6 ? 3 : density >= 1.7 ? 2 : density >= 1.15 ? 1.5 : 1;
    if (chunkState !== s || chunkInk !== ink || chunkScale !== scale) {
      chunkState = s; chunkInk = ink; chunkScale = scale;
      terrainChunks.clear();
    }
    const left = Math.max(0, -mapX / (zoomX * T));
    const top = Math.max(0, -mapY / (zoomY * T));
    const right = Math.min(W, (canvas.width - mapX) / (zoomX * T));
    const bottom = Math.min(H, (canvas.height - mapY) / (zoomY * T));
    const snow = s.weather === 'cold', rooms = C.indoorTiles(s);
    const visible = [], dirty = [];
    for (let y = Math.floor(top / chunkSize) * chunkSize; y < bottom; y += chunkSize) {
      for (let x = Math.floor(left / chunkSize) * chunkSize; x < right; x += chunkSize) {
        const id = y * W + x;
        const chunk = terrainChunks.get(id) ?? { x, y, width: Math.min(chunkSize, W - x), height: Math.min(chunkSize, H - y) };
        terrainChunks.delete(id); terrainChunks.set(id, chunk);
        visible.push(chunk);
        if (chunk.tick !== s.tick || chunk.revision !== terrainRevision) {
          const cells = [];
          let signature = String(snow);
          // Include overhanging art in the gutter, even when a three-cell building starts in another chunk.
          for (let row = Math.max(0, y - 3); row < Math.min(H, y + chunk.height + 3); row++) {
            for (let col = Math.max(0, x - 3); col < Math.min(W, x + chunk.width + 3); col++) {
              const pos = row * W + col;
              cells.push(pos);
              signature += (rooms[pos] ? 'I' : 'O') + terrainKey(s.tiles[pos], s) + '|';
            }
          }
          Object.assign(chunk, { signature, cells, tick: s.tick, revision: terrainRevision });
        }
        if (chunk.painted !== chunk.signature) dirty.push(chunk);
      }
    }
    if (dirty.length) {
      const distance = chunk => Math.abs(chunk.x + chunk.width / 2 - (left + right) / 2) +
        Math.abs(chunk.y + chunk.height / 2 - (top + bottom) / 2);
      const chunk = dirty.sort((a, b) => distance(a) - distance(b))[0];
      chunk.surface ??= document.createElement('canvas');
      chunk.surface.width = (chunk.width * T + chunkGutter * 2) * scale;
      chunk.surface.height = (chunk.height * T + chunkGutter * 2) * scale;
      const ctx = chunk.surface.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, (chunkGutter - chunk.x * T) * scale, (chunkGutter - chunk.y * T) * scale);
      paintLandscape(ctx, s, chunk.cells, ink, snow, rooms);
      chunk.painted = chunk.signature;
      chunk.snow = snow;
    }
    if (visible.some(chunk => !chunk.surface || chunk.snow !== snow)) {
      overviewTerrain(s, ink);
      g.imageSmoothingEnabled = false;
      g.drawImage(overview, 0, 0, WIDTH, HEIGHT);
      g.imageSmoothingEnabled = true;
    }
    g.save();
    g.resetTransform();
    for (const chunk of visible) {
      const { x, y, width, height, surface } = chunk;
      if (!surface || chunk.snow !== snow) continue;
      const x0 = mapX + x * T * zoomX, y0 = mapY + y * T * zoomY;
      const x1 = mapX + (x + width) * T * zoomX, y1 = mapY + (y + height) * T * zoomY;
      const clipX = Math.round(x0), clipY = Math.round(y0);
      // Clip neighbors to the same physical pixel and sample their gutter through the shared camera transform.
      g.save();
      g.beginPath();
      g.rect(clipX, clipY, Math.round(x1) - clipX, Math.round(y1) - clipY);
      g.clip();
      g.drawImage(surface, x0 - chunkGutter * zoomX, y0 - chunkGutter * zoomY,
        surface.width / scale * zoomX, surface.height / scale * zoomY);
      g.restore();
    }
    g.restore();
    const maxCached = Math.min(72, Math.floor(10_000_000 / ((chunkSize * T + 2 * chunkGutter) * scale) ** 2));
    while (terrainChunks.size > Math.max(maxCached, visible.length)) terrainChunks.delete(terrainChunks.keys().next().value);
  }
  function landscape(s, ink, canvas, view) {
    const bound = (value, size) => Math.max(0, Math.min(size, value));
    const x0 = bound(Math.floor(-view.x / (view.scale * T)), W);
    const x1 = bound(Math.ceil((canvas.width - view.x) / (view.scale * T)), W);
    const y0 = bound(Math.floor(-view.y / (view.scale * T)), H);
    const y1 = bound(Math.ceil((canvas.height - view.y) / (view.scale * T)), H);
    const fits = groundBounds && x0 >= groundBounds[0] + Number(groundBounds[0] > 0) &&
      y0 >= groundBounds[1] + Number(groundBounds[1] > 0) &&
      x1 <= groundBounds[2] - Number(groundBounds[2] < W) && y1 <= groundBounds[3] - Number(groundBounds[3] < H);
    const scale = Math.min(3, Math.max(.5, Math.round(view.scale * (view.ratio ?? 1) * 2) / 2));
    if (fits && rasterScale === scale && landscapeState === s && landscapeTick === s.tick && landscapeInk === ink) return;
    if (!fits) groundBounds = [bound(x0 - 5, W), bound(y0 - 5, H), bound(x1 + 5, W), bound(y1 + 5, H)];
    landscapeState = s;
    landscapeTick = s.tick;
    landscapeInk = ink;
    rasterScale = scale;
    const snow = s.weather === 'cold';
    const visible = [];
    const [left, top, right, bottom] = groundBounds;
    let key = s.seed + ':' + s.mapVersion + ':' + snow + ':' + ink + ':' + rasterScale + ':' + groundBounds.join(',') + ':';
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const index = y * W + x, tile = s.tiles[index];
      visible.push(index);
      key += terrainKey(tile, s) + '|';
    }
    // A wall outside the visible band can still enclose a room inside it.
    for (let index = 0; index < s.tiles.length; index++) {
      const type = s.tiles[index].type;
      if (wallType(type) || fenceType(type)) key += index + ',';
    }
    if (key === groundKey) return;
    groundKey = key;
    const indoors = s.tiles.some(tile => C.walls.includes(tile.type)) ? C.indoorTiles(s) : [];
    const width = Math.ceil(((groundBounds[2] - groundBounds[0]) * T + 2 * SIDE) * rasterScale);
    const height = Math.ceil(((groundBounds[3] - groundBounds[1]) * T + OVERHANG + SIDE) * rasterScale);
    if (ground.width !== width || ground.height !== height) {
      ground.width = width;
      ground.height = height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(rasterScale, 0, 0, rasterScale, (SIDE - groundBounds[0] * T) * rasterScale,
      (OVERHANG - groundBounds[1] * T) * rasterScale);
    paintLandscape(ctx, s, visible, ink, snow, indoors);
  }
  function paintLandscape(ctx, s, visible, ink, snow, indoors) {
    for (const index of visible) {
      const tile = s.tiles[index];
      const col = index % W, row = Math.floor(index / W);
      const x = col * T, y = row * T;
      const variation = index * 199 + s.seed;
      const shade = groundShade(col, row, s.seed), isWater = wet(tile.type);
      terrain(ctx, x, y, variation, isWater, snow, tile.biome, ink, shade);
      if (indoors[index]) rect(ctx, ink ? '#a38a69' : '#887252', x, y, T, T);
      else if (!isWater && !snow) biomeEdges(ctx, x, y, col, row, s.tiles, tile.biome, shade, ink);
      if (tile.floor) paintFloor(ctx, x, y, index, tile.floorKind);
      else if (isWater) {
        banks(ctx, x, y, col, row, s.tiles, variation, snow, ink);
        if (tile.type === 'bridge' || tile.type === 'wreck') drawBridge(ctx, x, y, tile.type);
      } else if (tile.type === 'path') {
        drawTrack(ctx, x, y, col, row, s.tiles, variation, shade, ink);
      } else if (!indoors[index]) {
        if (C.berryBush(tile)) berries(ctx, x, y, C.berriesReady(s, tile), ink);
        else if (snow && ['grass', 'tree', 'rock', 'stump'].includes(tile.type)) groundSnow(ctx, x, y, variation);
        else if (tile.type === 'grass' && ['meadow', 'heath', 'upland'].includes(tile.biome)) {
          flowerPatch(ctx, x, y, variation, tile.biome, shade);
        }
      }
      if (indoors[index] && !wallType(tile.type)) roomEdges(ctx, x, y, col, row, s.tiles);
      if (tile.stockpile) {
        const tint = stockpileColors[tile.stockpileFilter] ?? stockpileColors.all;
        rect(ctx, tint + '38', x + 1, y + 1, 22, 22);
        planMark(ctx, x, y, 'stockpile', tint + 'ad');
      }
    }
    const wallsOnScreen = [], ordersOnScreen = [];
    for (const index of visible) {
      const tile = s.tiles[index];
      const x = index % W * T, y = Math.floor(index / W) * T;
      const behind = s.tiles[index - W];
      if (tile.type === 'tree' && behind && (Object.hasOwn(Colony.builds, behind.type) || C.buildingAnchor(s, index - W) !== index - W ||
          behind.type === 'damagedHut' || Colony.blueprint(behind))) ctx.globalAlpha = .58;
      if (C.footprintSizes[tile.type] && C.buildingCells(s, index).length > 1) drawSizedBuilding(ctx, x, y, tile.type, tile.rotation);
      else sprite(ctx, x, y, index, tile, s.tick, snow, ink, C.crops.includes(tile.type) ? C.cropStage(s, tile) : undefined);
      ctx.globalAlpha = 1;
      if (wallType(tile.type)) {
        const mask = wallMask(offset => neighboringWalls(s.tiles, index, offset));
        wallsOnScreen.push({ type: tile.type, x, y, mask, snow: snow && !indoors[index], rotation: tile.rotation });
      }
      if (tile.type === 'fence') drawFence(ctx, x, y, wallMask(offset => neighboringWalls(s.tiles, index, offset, false, true)));
      else if (tile.type === 'fenceGate') drawGateFrame(ctx, x, y, tile.rotation ?? doorRotation(s.tiles, index, false));
      if (tile.order) ordersOnScreen.push(index);
    }
    // Lay down the complete rim before any wall faces so no rim covers a joint.
    for (const { x, y, mask } of wallsOnScreen) drawWallRim(ctx, x, y, mask);
    for (const wall of wallsOnScreen) drawWallFace(ctx, wall.type, wall.x, wall.y, wall.mask, wall.snow, wall.rotation, false);
    for (const index of ordersOnScreen) {
      const tile = s.tiles[index];
      const x = index % W * T, y = Math.floor(index / W) * T;
      const blueprint = Colony.blueprint(tile);
      if (blueprint) {
        const color = blueprint === 'dismantle' ? '#f1a68c' : tile.delivered !== undefined ? '#edbe7b' : '#b2e5cd';
        const cells = C.buildingCells(s, index);
        for (const pos of cells) rect(ctx, '#1e382ccf', pos % W * T + 1, Math.floor(pos / W) * T + 1, T - 2, T - 2);
        if (C.footprintSizes[blueprint] && cells.length > 1) {
          drawSizedBuilding(ctx, x, y, blueprint, tile.orderRotation);
          outlineCells(ctx, cells, color);
        } else for (const pos of cells) {
          planMark(ctx, pos % W * T, Math.floor(pos / W) * T, blueprint, color,
            offset => neighboringWalls(s.tiles, index, offset, true, fenceType(blueprint)), tile.orderRotation);
        }
        if (tile.buildCost !== undefined && tile.delivered) {
          drawCargo(ctx, s, { key: C.material(blueprint), amount: tile.delivered }, x + 17, y + 15, false, ink);
        }
        if (tile.urgent) { rect(ctx, '#f8bd73', x + 20, y + 2, 2, 5); rect(ctx, '#f8bd73', x + 20, y + 8, 2, 2); }
      } else if (tile.order) {
        ctx.strokeStyle = '#f2c689'; ctx.setLineDash([3, 2]);
        ctx.strokeRect(x + 2.5, y + 3.5, 19, 17);
        ctx.setLineDash([]);
        if (tile.order === 'wood' || tile.order === 'clearPlants') planMark(ctx, x, y, 'chopArea', '#f2c689');
        else if (tile.order === 'forage') planMark(ctx, x, y, 'berryArea', '#f2bfad');
        else {
          rect(ctx, '#c8a374', x + 6, y + 9, 12, 2);
          rect(ctx, '#917047', x + 8, y + 13, 11, 2);
        }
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
  const complexion = ['#f0c79c', '#d8a67c', '#b87f5c', '#985d47', '#805040', '#e6b590'];
  const hairDye = ['#412f2c', '#895539', '#c09457', '#615146', '#a6a39a', '#723c34'];
  const accents = ['#e7c374', '#aebbcf', '#bfc999', '#d8a4a1', '#e4c7a2', '#82b1a6'];
  const closedEyes = new Path2D('M-2.2 .1Q-1.2 1-.2 .1M.8 .1Q1.8 1 2.8 .1');
  const sleepGlyph = new Path2D('M0 0H4L0 4H4');
  const sleepRoll = new Path2D('M-4.5 1Q-3-2.7 1-2Q4.7-1.6 4.8 2.4L5.7 6.4Q5.6 11 2 11.2L-1 10.2Q-5.4 9.2-5.5 5Z');
  const shortCover = roundedPath(-5, -2, 10, 9, 2);
  const longCover = new Path2D('M-5.8 3Q-5.7 .2-3 .5Q-.1 1.1 2.6 .4Q5.6-.1 5.9 3L6.2 25Q6 27.5 3.5 27.5L-3.8 27.3Q-6.1 27.1-6.2 24.8Z');
  const sleepSeam = new Path2D('M-3.6 0Q-.4 .7 3.5-.2');
  function settlerLayer(g, points, fill, ink, outline = true) {
    g.beginPath();
    for (const [i, [x, y]] of points.entries()) {
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (!outline) return;
    g.strokeStyle = ink ? inkEdge : '#272922';
    g.lineJoin = ink ? 'round' : 'miter';
    g.lineWidth = ink ? .9 : .7;
    g.stroke();
  }
  function drawSettler(g, c, x, y, frame, ink, facing = 1, portrait = false) {
    const look = c.appearance;
    const body = bodies[look.body];
    g.save();
    g.translate(x, y);
    if (!portrait) {
      g.scale(facing, 1);
      if (ink) inkOval(g, '#291e2556', 0, 4, 7, 2);
      else rect(g, '#30372c', -6, 3, 12, 2);
      const step = frame ? (frame % 3) - 1 : 0;
      rect(g, '#292520', -4 + step, 0, 2, 4 + step);
      rect(g, '#292520', 2 - step, 0, 2, 4 - step);
    }
    settlerLayer(g, body.coat, c.color, ink);
    settlerLayer(g, body.trim, accents[look.accent], ink, false);
    g.translate(0, -11 + body.lift);
    drawSettlerHead(g, look, ink, portrait ? 0 : .8);
    g.restore();
  }
  function drawSettlerHead(g, look, ink, gaze, sleeping = false) {
    const hair = hairstyles[look.hair], tint = hairDye[look.hairColor];
    if (hair.back) settlerLayer(g, hair.back, tint, ink);
    settlerLayer(g, heads[look.head], complexion[look.skin], ink);
    settlerLayer(g, hair.front, tint, ink, !hair.cropped);
    if (sleeping) inkShape(g, closedEyes, null, '#352c27');
    else if (ink) {
      inkOval(g, inkEdge, -1.2 + gaze, .2, .45, .85);
      inkOval(g, inkEdge, 2.1 + gaze, .2, .43, .85);
    } else {
      rect(g, '#352c27', -2 + gaze, 0, 1, 1);
      rect(g, '#352c27', 2 + gaze, 0, 1, 1);
    }
    rect(g, '#784637', gaze, 2, 1.4, .55);
  }
  function drawSleepingSettler(g, s, c, x, y, timestamp, ink, reduced, lowDetail) {
    const tile = s.tiles[c.pos];
    const bed = ['bed', 'sleepSpot', 'hospitalBed'].includes(tile.type);
    const long = bed && C.buildingCells(s, c.pos).length > 1;
    const phase = timestamp + c.id * 410;
    const breath = reduced ? 0 : (1 - Math.cos(phase * Math.PI / 1350)) / 2;
    const turn = bed ? tile.rotation ?? 0 : -1;
    const cover = bed ? (long ? longCover : shortCover) : sleepRoll;
    const color = tile.type === 'bed' ? '#6f96a8' : tile.type === 'hospitalBed' ? '#a8bca3' :
      tile.type === 'sleepSpot' ? '#c7a66b' : c.color;
    g.save();
    g.translate(x, y - (bed && !long ? 1 : 3));
    g.rotate(turn * Math.PI / 2);
    if (!bed) inkOval(g, '#29272065', .75, 3, 6, 12);
    g.save();
    g.translate(0, long ? -3 : -5);
    g.scale(.78, .8);
    drawSettlerHead(g, c.appearance, ink, 0, true);
    g.restore();
    g.scale(1 + .09 * breath, 1);
    inkShape(g, cover, color);
    g.translate(0, long ? 3.5 : 1.3);
    inkShape(g, sleepSeam, null, accents[c.appearance.accent]);
    g.restore();

    if (lowDetail) return;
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
  function portrait(c, graphics) {
    const canvas = document.createElement('canvas');
    canvas.width = 72; canvas.height = 78; canvas.className = 'portrait';
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    g.scale(3, 3);
    const ink = graphics === 'ink';
    if (ink) {
      rect(g, '#514236', 0, 0, 24, 26);
      inkOval(g, '#695342', 12, 13, 11, 12);
    } else {
      rect(g, '#30382e', 0, 0, 24, 26);
      rect(g, '#44493a', 2, 2, 20, 22);
    }
    g.translate(12, 25);
    g.scale(1.45, 1.19);
    drawSettler(g, c, 0, 0, 0, ink, 1, true);
    return canvas;
  }
  const perkScenes = {
    logStacker: [['log', 5, 7], ['log', 2, -3], ['chest', -12, 11]],
    frostHarvest: [['crop', 0, 9], ['sun', 6, -10], ['star', -13, -11]],
    oreSifter: [['hammer', -8, -4], ['beam', 8, 11], ['star', 14, -7]],
    joinery: [['beam', -7, 9], ['beam', 6, -3], ['hammer', 4, -10]],
    backhaul: [['chest', -7, 9], ['wind', 11, 0], ['satchel', 7, -9]],
    cleanCuts: [['axe', -5, -5], ['dish', 6, 10]],
    firstAid: [['flask', -10, 4], ['heart', 8, -4], ['star', 17, 10]],
    stretcher: [['beam', 0, 8], ['heart', -7, -3], ['wind', 11, -6]],
    triageSweep: [['heart', -9, 5], ['heart', 10, -3], ['star', 0, -13]],
    secondCast: [['leaf', 12, 5], ['wind', -10, 9], ['star', 3, -12]],
    quietStalk: [['cloak', 2, 0], ['pine', -12, -5], ['leaf', 13, 10]],
    herdMilk: [['flask', -9, 7], ['flask', 8, -2], ['sun', 8, -12]],
    riposte: [['axe', 6, 1], ['bolt', -9, -3], ['star', 12, 10]],
    stoneReuse: [['hammer', -6, -4], ['beam', 8, 8], ['star', -14, 12]],
    grain: [['log', 4, 4], ['star', -11, -10]],
    doubleStrike: [['axe', -11, -8], ['axe', 10, 8]],
    axeCrit: [['log', 9, 10], ['axe', -7, -7], ['star', 15, -12]],
    cleave: [['pine', 9, -5], ['axe', -9, 8], ['star', 17, 12]],
    timberCache: [['log', -7, 1], ['log', 9, 10], ['log', 10, -11]],
    basket: [['leaf', -8, -10], ['leaf', 8, -9], ['satchel', 0, 8]],
    seedbed: [['crop', 5, 8], ['satchel', -9, -9]],
    seedPocket: [['satchel', -8, 2], ['leaf', 9, -6], ['star', 11, 12]],
    double: [['leaf', -9, 3], ['leaf', 9, -3], ['star', -15, -13]],
    rowHarvest: [['crop', 0, 7], ['leaf', -11, -5], ['leaf', 11, -10]],
    frugal: [['beam', -6, 8], ['beam', 8, -4], ['star', -13, -10]],
    frame: [['house', 0, 4], ['star', 14, -11]],
    brace: [['house', 7, 7], ['hammer', -8, -9]],
    salvageFrame: [['beam', -8, 6], ['beam', 8, -5], ['star', 13, 10]],
    faultLine: [['hammer', -7, -6], ['star', 10, 7]],
    richSeam: [['beam', -6, 7], ['star', 9, -4], ['star', 15, 12]],
    echoPick: [['hammer', -8, -7], ['bolt', 9, 1], ['star', 15, 14]],
    strongBack: [['chest', 0, 5], ['star', -12, -11]],
    cart: [['chest', 8, 3], ['wind', -10, 3]],
    handOff: [['satchel', -9, -2], ['chest', 8, 9]],
    firstLunge: [['axe', 6, 4], ['wind', -11, -6]],
    cleanStrike: [['star', 12, -9], ['axe', -6, 6]],
    fieldDress: [['dish', 4, 6], ['axe', -9, -8]],
    patientLure: [['leaf', -7, 6], ['satchel', 7, 1]],
    familiarCall: [['wind', -7, -4], ['leaf', 8, 5]],
    milkWelcome: [['flask', 3, 4], ['star', -12, -8]],
    sharedFeed: [['dish', -8, 5], ['dish', 9, 6], ['leaf', 0, -13]],
    hotKiln: [['sun', 4, -5], ['beam', -5, 10]],
    wideChisel: [['hammer', -7, -6], ['beam', 7, 11]],
    doubleCast: [['beam', -8, 4], ['beam', 8, -4], ['star', 14, 10]],
    braceShield: [['beam', -5, 3], ['star', 8, -10]],
    breakStride: [['wind', -7, 4], ['bolt', 8, -4]],
    interpose: [['shield', 4, 1], ['star', -11, -9]],
    sweep: [['axe', 0, 1], ['wind', -11, 10]],
    rally: [['heart', 0, 1], ['star', 13, -9]],
    herbal: [['leaf', -8, -5], ['flask', 9, 5]],
    healingEcho: [['flask', -9, 5], ['flask', 10, -3], ['star', -1, -14]],
    panScrape: [['dish', 1, 7], ['leaf', -4, -9], ['star', 13, -13]],
    doubleDish: [['dish', -10, -3], ['dish', 10, 10]],
    hotTray: [['wind', -12, -6], ['dish', 9, 6], ['star', 15, -12]],
    feastPot: [['dish', 0, 11], ['wind', -7, -3], ['wind', 8, -13]],
    satchel: [['satchel', 4, 8], ['leaf', -9, -7]],
    pack: [['satchel', 4, 3], ['wind', -9, -10]],
    trailmark: [['compass', 1, 2], ['star', 14, -12]],
    trailfood: [['satchel', -6, 4], ['dish', 10, 10]],
    bright: [['sun', 0, 0]],
    steady: [['wind', 2, -7], ['wind', -4, 7]],
    vigor: [['bolt', 3, 0], ['wind', -12, 6]],
    heart: [['heart', 0, 2], ['star', 13, -12]],
    stash: [['chest', 0, 7], ['flask', 7, -7]],
    linings: [['cloak', 0, 4], ['star', -12, -7]],
    practice: [['hammer', -7, -6], ['beam', 9, 10]],
    breath: [['wind', -5, -2], ['star', 11, -10], ['leaf', 10, 11]],
    resolve: [['pine', -7, 2], ['pine', 8, 8], ['sun', 7, -12]]
  };
  const perkColors = {
    combat: ['#472d2c', '#e5a192'],
    wood: ['#3b281e', '#e9a972'], farm: ['#29321f', '#c5d585'], build: ['#362b21', '#e6bc84'],
    heal: ['#1c3430', '#b5e5c5'], cook: ['#3c2a22', '#ffd094'], forage: ['#273625', '#c0cda0'],
    mine: ['#293442', '#bec9e1'], haul: ['#34351e', '#dae58b'], hunt: ['#492923', '#efa083'],
    tame: ['#303923', '#cfe3a4'], craft: ['#412f2a', '#f3ac8c'],
    common: ['#313525', '#ded095'], rare: ['#202f3e', '#b1d8ec'], epic: ['#33273d', '#edc3ec']
  };
  const perkShapes = {
    axe: [['#956443', [[-13,13],[-16,10],[10,-17],[14,-14]]],
      ['#819c9b', [[9,-18],[18,-13],[19,-7],[12,1],[7,-4],[1,-8]]], ['#e1e7d4', [[18,-13],[19,-7],[12,1],[10,-2]]]],
    log: [['#9a633b', [[-16,4],[-12,-4],[11,-11],[17,-6],[15,2],[-8,10]]],
      ['#e8b37a', [[11,-11],[17,-6],[15,2],[9,2],[5,-3]]], ['#aa6a3e', [[11,-7],[14,-5],[13,-1],[10,-2]]]],
    pine: [['#947251', [[-2,14],[-2,0],[3,0],[3,14]]],
      ['#86aa83', [[0,-18],[9,-5],[5,-5],[13,6],[-13,6],[-6,-5],[-9,-5]]],
      ['#b6c991', [[0,-18],[4,-11],[-4,-9]]]],
    leaf: [['#9bbb75', [[-9,10],[-8,-1],[-2,-10],[12,-15],[11,-4],[6,5]]],
      ['#d7dc95', [[-9,12],[-11,10],[8,-10],[9,-8]]]],
    crop: [['#b99062', [[-18,6],[5,-10],[20,1],[-2,16]]],
      ['#e8bc79', [[-14,6],[8,-8],[11,-6],[-11,9]], [[-6,12],[15,-3],[18,-1],[-3,14]]]],
    beam: [['#a77850', [[-16,3],[11,-13],[18,-8],[18,-1],[-9,15],[-16,10]]],
      ['#eac08b', [[-16,3],[11,-13],[18,-8],[-9,8]]], ['#805b42', [[-9,8],[18,-8],[18,-4],[-9,13]]]],
    house: [['#b1835c', [[-12,13],[-12,-2],[0,-15],[13,-2],[13,13]]],
      ['#f0c58b', [[-15,-1],[0,-17],[16,-1],[12,1],[0,-12],[-11,1]]],
      ['#494136', [[-4,13],[-4,3],[4,3],[4,13]]]],
    hammer: [['#a67b50', [[-11,15],[-15,12],[7,-12],[11,-8]]],
      ['#98ada8', [[-6,-10],[1,-18],[17,-5],[11,2]]], ['#ced2b8', [[-6,-10],[1,-18],[4,-15],[-3,-7]]]],
    flask: [['#c7e2cf', [[-6,-15],[6,-15],[6,-4],[12,3],[11,12],[6,16],[-6,16],[-11,12],[-12,3],[-6,-4]]],
      ['#679a83', [[-9,4],[9,4],[8,11],[5,13],[-5,13],[-8,11]]], ['#a37751', [[-7,-16],[7,-16],[7,-12],[-7,-12]]]],
    dish: [['#a86442', [[-16,-1],[16,-1],[12,7],[6,12],[-6,12],[-12,7]]],
      ['#f5ce8b', [[-16,-1],[-10,-5],[10,-5],[16,-1],[10,3],[-10,3]]],
      ['#fbe5b6', [[-4,-9],[-3,-12],[-6,-15],[-2,-15],[1,-12],[0,-8]], [[3,-9],[6,-13],[5,-17],[9,-14],[9,-10]]]],
    satchel: [['#79583e', [[-15,12],[-15,-5],[-9,-11],[-7,-16],[7,-16],[9,-11],[15,-5],[15,12]]],
      ['#c4a06d', [[-13,-3],[-6,-12],[6,-12],[13,-3],[10,2],[-10,2]]],
      ['#ead198', [[-3,0],[3,0],[3,6],[-3,6]]]],
    wind: [['#b8d6ce', [[-18,4],[-12,0],[8,0],[12,-4],[9,-8],[4,-8],[6,-11],[12,-11],[16,-7],[16,-3],[10,3],[-12,3]], [[-13,10],[12,6],[18,8],[19,11],[15,13],[13,10],[-13,13]]]],
    compass: [['#d7b97e', [[0,-17],[12,-12],[17,0],[12,12],[0,17],[-12,12],[-17,0],[-12,-12]]],
      ['#485e58', [[0,-13],[9,-9],[13,0],[9,9],[0,13],[-9,9],[-13,0],[-9,-9]]],
      ['#f3d296', [[7,-8],[3,4],[-7,8],[-3,-4]]]],
    sun: [['#c18e4d', [[0,-20],[5,-13],[14,-15],[13,-6],[20,0],[13,5],[15,14],[5,13],[0,20],[-5,13],[-14,15],[-13,5],[-20,0],[-13,-5],[-15,-14],[-5,-13]]],
      ['#f1ca85', [[-5,-10],[5,-10],[10,-5],[10,5],[5,10],[-5,10],[-10,5],[-10,-5]]]],
    bolt: [['#efd998', [[-5,-18],[9,-18],[4,-5],[15,-5],[-6,20],[-3,5],[-12,5]]]],
    heart: [['#cb7880', [[0,16],[-17,0],[-17,-9],[-11,-14],[-5,-14],[0,-9],[5,-14],[11,-14],[17,-9],[17,0]]],
      ['#ebb3a4', [[-13,-8],[-8,-11],[-3,-8],[-8,-7],[-11,-3]]]],
    chest: [['#805738', [[-17,11],[-17,-3],[-12,-10],[12,-10],[17,-3],[17,11]]],
      ['#ca9b59', [[-17,-2],[17,-2],[17,2],[-17,2]], [[-3,-3],[4,-3],[4,7],[-3,7]]]],
    cloak: [['#7c899c', [[-6,-13],[6,-13],[12,-6],[17,12],[10,16],[-10,16],[-17,12],[-12,-6]]],
      ['#e6dbc3', [[-6,-13],[6,-13],[9,-8],[0,-4],[-9,-8]]], ['#bec3bd', [[-2,-5],[2,-5],[2,-1],[-2,-1]]]],
    star: [['#fae4a6', [[0,-8],[2,-2],[8,0],[2,2],[0,8],[-2,2],[-8,0],[-2,-2]]]],
    shield: [['#d0a56f', [[-8,-13],[5,-14],[13,-6],[13,6],[4,14],[-8,12],[-14,4],[-14,-6]]],
      ['#567e84', [[-6,-10],[4,-11],[10,-5],[10,5],[3,10],[-6,9],[-11,3],[-11,-4]]],
      ['#c9d9ca', [[-2,-4],[4,-4],[6,0],[3,4],[-2,4],[-5,0]]]]
  };
  function perkIllustration(perk, rarity) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.className = 'perk-art';
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    const [shade, color] = perkColors[perk.job] ?? perkColors[rarity];
    const halo = g.createRadialGradient(32, 30, 4, 32, 32, 46);
    halo.addColorStop(0, shade); halo.addColorStop(1, '#151b18');
    rect(g, halo, 0, 0, 64, 64);
    g.lineWidth = 1;
    g.strokeStyle = color + '39';
    g.beginPath(); g.arc(32, 31, 23, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 24; i++) {
      const x = 3 + Math.floor(noise(i * 137 + perk.id.length) * 58);
      const y = 3 + Math.floor(noise(i * 127 + 61) * 58);
      rect(g, color + (i % 3 ? '30' : '66'), x, y, 1 + Number(i % 5 === 0), 1);
    }
    for (const [shape, dx, dy] of perkScenes[perk.id] ?? [['star', 0, 0]]) {
      for (const [fill, ...polygons] of perkShapes[shape]) for (const points of polygons) {
        poly(g, fill, 32 + dx, 31 + dy, points);
      }
    }
    return canvas;
  }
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
  function beam(g, state, now) {
    if (!state.signal) return;
    const pos = state.tiles.findIndex(tile => tile.type === 'beacon');
    if (pos < 0) return;
    const x = pos % W * T + 12, y = Math.floor(pos / W) * T - 14;
    const sheen = .6 + Math.sin(now / 310) * .19;
    const glow = g.createRadialGradient(x, y, 1, x, y, 43);
    glow.addColorStop(0, `rgba(255,224,151,${sheen})`);
    glow.addColorStop(1, '#ffca7600');
    g.fillStyle = glow; g.fillRect(x - 43, y - 43, 86, 86);
    poly(g, '#f2d38426', x, y, [[0,1],[-38,-90],[38,-90]]);
    rect(g, '#fff4b9', x - 2, y - 3, 4, 5);
    rect(g, '#edb776', x, y - 8 - Math.floor(now / 180) % 3, 1, 2);
  }
  function siteLabels(canvas, view, state) {
    if (view.scale > view.min * 1.2) return [];
    const viewportWidth = view.width ?? canvas.width, viewportHeight = view.height ?? canvas.height;
    const map = Colony.forMap(state?.mapVersion), { W } = map;
    const labels = [];
    for (const site of map.mapSites(state)) {
      const pos = map.landmarkPosition(site);
      const x = view.x + (pos % W * T + 12) * view.scale;
      const y = view.y + (Math.floor(pos / W) * T + 12) * view.scale;
      if (x < 0 || x > viewportWidth || y < 0 || y > viewportHeight) continue;
      const width = site.name.length * 6 + 13;
      const left = Math.max(4, Math.min(viewportWidth - width - 4, x - width / 2));
      const offsets = site.id === 'ruin' ? [8, -25, 30, -47, 52] : [-25, 8, -47, 30, 52, -69];
      const top = offsets.map(offset => y + offset).find(candidate => labels.every(label =>
        left + width + 4 <= label.x || left >= label.x + label.width + 4 ||
        candidate + 22 <= label.y || candidate >= label.y + 23) && candidate >= 3 && candidate + 19 < viewportHeight);
      if (top !== undefined) labels.push({ pos, name: site.name, x: left, y: top, width, height: 19 });
    }
    return labels;
  }
  function animalShape(g, kind, step, ink) {
    inkOval(g, '#282d285f', 0, 4, kind === 'rabbit' ? 8.5 : 11, 2.3);
    if (kind === 'rabbit') {
      inkShape(g, inkShapes.rabbit, '#b8957d');
      inkShape(g, inkShapes.rabbitEar, '#d6998a', null);
      inkOval(g, '#debd9d', -4, -3, 2.9, 1.4);
      inkOval(g, '#e4d2bb', -8.5, -1.1, 1.65, 1.25);
      inkOval(g, inkEdge, 5, -4.3, .65, .7);
      return;
    }
    const boar = kind === 'boar', deer = kind === 'deer';
    g.strokeStyle = inkEdge;
    g.lineWidth = 1.25;
    g.beginPath();
    g.moveTo(-3, -.5); g.lineTo(-3 + step, 3);
    g.moveTo(6, -1); g.lineTo(7 - step, 3.5);
    g.moveTo(-6, -1); g.lineTo(-6 - step, 4);
    g.moveTo(4, -1); g.lineTo(5 + step, 4);
    g.stroke();
    if (kind === 'wolf') {
      inkShape(g, inkShapes.wolf, ink ? '#747872' : '#657f88');
      inkShape(g, inkShapes.wolfRuff, '#aebdb4', null);
      inkOval(g, '#dda770', 9.5, -6.6, .75, .68, true);
      return;
    }
    inkShape(g, deer ? inkShapes.deer : boar ? inkShapes.boar : inkShapes.goat, boar ? '#80584e' : deer ? '#ae8057' : '#bcb398');
    if (boar) {
      inkShape(g, inkShapes.boarCoat, '#b48164', null);
      poly(g, '#3d2927', 0, 0, [[-9,-8],[-7,-12],[-5,-9],[-3,-13],[0,-10],[4,-12],[5,-8]]);
      inkOval(g, '#ba8c79', 10.5, -4.1, 1.8, 1.2);
      poly(g, '#f0d0aa', 0, 0, [[8.5,-2],[12.5,-3],[11,1],[10,2]]);
      inkOval(g, '#f6bb79', 6, -6, .75, .62);
    } else if (deer) {
      inkShape(g, inkShapes.deerBib, '#dbc7a0', null);
      inkOval(g, '#cfa476', -3, -6.5, 4, .85);
      g.beginPath(); g.moveTo(8, -14); g.lineTo(7, -20); g.lineTo(5, -22);
      g.moveTo(7, -18); g.lineTo(4, -18); g.moveTo(10, -14); g.lineTo(11, -20); g.lineTo(14, -22);
      g.stroke();
      inkOval(g, inkEdge, 10, -13, .6, .7);
    } else {
      inkShape(g, inkShapes.goatCoat, '#e1d1ae', null);
      g.beginPath(); g.moveTo(6, -10); g.quadraticCurveTo(4, -13, 7, -15);
      g.moveTo(9, -10); g.quadraticCurveTo(8, -13, 11, -14); g.stroke();
      inkOval(g, inkEdge, 9.5, -8.6, .6, .65);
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
  function drawSettlerRoute(g, s, person, blend, scale, color) {
    const path = person?.task?.path;
    if (!path?.length) return;
    const stride = C.settlerStride(s, person, blend);
    const x = (person.from % W * (1 - stride) + person.pos % W * stride) * T + 12;
    const y = (Math.floor(person.from / W) * (1 - stride) + Math.floor(person.pos / W) * stride) * T + 12;
    const unit = Math.max(1, .6 / scale);
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.setLineDash([3 * unit, 4 * unit]);
    g.beginPath(); g.moveTo(x, y);
    if (stride < 1) g.lineTo(person.pos % W * T + 12, Math.floor(person.pos / W) * T + 12);
    for (const pos of path) g.lineTo(pos % W * T + 12, Math.floor(pos / W) * T + 12);
    g.strokeStyle = '#232e28d9'; g.lineWidth = 3.2 * unit; g.stroke();
    g.strokeStyle = color; g.lineWidth = 1.35 * unit; g.stroke();
    const end = path[path.length - 1];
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
  function drawAnimal(g, animal, x, y, timestamp, ink, effects, reduced) {
    const { kind } = animal;
    const step = animal.from === animal.pos ? 0 : Math.floor(timestamp / 95) % 2;
    const face = animal.facing ?? (animal.from === animal.pos || animal.pos % W >= animal.from % W ? 1 : -1);
    const fleeing = animal.behavior === 'fleeing' && animal.from !== animal.pos;
    if (animal.threat) drawThreatMarker(g, x, y, animal, false);
    if (!reduced && animal.behavior === 'crossing' && animal.crossing) {
      const angle = attackAngle(animal.pos, animal.crossing.pos, face);
      const lean = 1.6 + .85 * Math.sin(timestamp / 65);
      x += Math.cos(angle) * lean;
      y += Math.sin(angle) * lean;
    }
    if (kind === 'raider') {
      const windup = effects.find(event => event.kind === 'windup' && event.pos === animal.pos && event.actor === animal.id && timestamp - event.start < 280);
      const hit = effects.find(event => ((event.kind === 'counter' && event.also[0] === animal.pos) ||
        (event.breach && event.actor === animal.id)) && timestamp - event.start < 240);
      const angle = attackAngle(animal.pos, hit?.pos ?? windup?.also[0], face);
      const thrust = hit && !reduced ? Math.sin((timestamp - hit.start) / 240 * Math.PI) : 0;
      drawSettler(g, animal, x + Math.cos(angle) * thrust * 4, y + Math.sin(angle) * thrust * 4,
        reduced || animal.pos === animal.from ? 0 : Math.floor(timestamp / 90), ink, face);
      drawCombatWeapon(g, x, y, angle, windup && !hit && !reduced ? .8 : 0, thrust, face);
    } else {
      g.save();
      g.translate(x, y);
      g.scale(face, 1);
      animalShape(g, kind, step, ink);
      g.restore();
    }
    if (fleeing) {
      rect(g, '#dbbc8c9b', x - face * 9, y + 3, 3, 1);
      rect(g, '#dbbc8c75', x - face * 13, y + step + 2, 2, 1);
    } else if (animal.behavior === 'resting' && !animal.order && animal.pen === undefined) {
      rect(g, '#e3d6b99c', x + 5, y - 13, 3, 1);
      rect(g, '#e3d6b972', x + 8, y - 16, 2, 1);
    }
    if (animal.threat || kind === 'wolf' || kind === 'boar' && (animal.order || animal.hp !== undefined)) {
      const top = y - (kind === 'raider' ? 24 : 20);
      rect(g, '#302a24', x - 8, top, 17, 4);
      rect(g, Colony.activeHostile(animal) ? '#e78170' : '#dcb16f', x - 7, top + 1, Math.ceil(15 * Colony.animalHP(animal) / Colony.species[kind].hp), 2);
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
  function workTool(g, c, x, y, phase, facing) {
    if (!c.task || c.task.path.length) return;
    if (c.task.job === 'research') {
      g.save();
      g.translate(x + facing * 5, y - 4);
      g.rotate((phase ? .15 : -.15) * facing);
      inkShape(g, researchNote, '#edd8ab');
      rect(g, '#977b57', -1.6, -.2, 3.2, .65);
      g.restore();
      return;
    }
    const branch = Colony.workType(c.task.job, c.task.project);
    const butchering = c.task.job === 'butcher' && c.task.source === undefined;
    if (!butchering && c.task.job !== 'makeGear' && !['wood', 'mine', 'build'].includes(branch)) return;
    g.save();
    g.translate(x + facing * 3, y - 6);
    g.scale(facing, 1);
    g.rotate(phase ? .24 : -.43);
    rect(g, '#352825', 0, -1, 8, 3);
    rect(g, '#c19862', 1, 0, 7, 1);
    if (butchering) poly(g, '#bac3bc', 5, -1, [[0,0],[2,-4],[6,-4],[6,1]]);
    else if (branch === 'wood') poly(g, '#b2b9aa', 6, -1, [[-1,0],[3,-4],[4,2],[-1,3]]);
    else if (branch === 'mine') poly(g, '#bcc4b9', 7, -1, [[-1,1],[1,-4],[3,-3],[4,2],[2,0]]);
    else rect(g, '#ced1c0', 6, -3, 3, 6);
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
  const stoneBundle = new Path2D('M-7 2-5-3-2-4 0-2 2-6 5-5 7-1 6 3 1 4-2 3-5 4Z');
  const stoneFaces = new Path2D('M-5-2-2 1 0-1M1-1 3 1 6-1M3 1 2 3');
  const metalBundle = new Path2D('M-7 2-5-1H0L-1-5H5L7-1H3L7 4H-6Z');
  const medicineMark = new Path2D('M0-3V2M-2-1H2');
  const mealBowl = new Path2D('M-7-1H7Q6 5 0 5T-7-1Z');
  const berryBasket = new Path2D('M-6-1H6L4 5H-4Z');
  const meatCut = new Path2D('M-7 .5Q-7-4-2-5Q.5-5.8 2-3.8Q4-2 6-2Q8-1 6.6 1.5L3.7 4.1Q.8 5.4-3 4Q-6.5 3.3-7 .5Z');
  const meatMarbling = new Path2D('M-5 .6Q-4.8-1.2-2.2-1.8Q-.9-2.4 .2-.7Q1.4 .9 3.9 .2');
  const milkPail = new Path2D('M-5-2L-3.8 4Q0 5.2 3.8 4L5-2Z');
  const pailHandle = new Path2D('M-4.4-2Q-4.2-8 0-8Q4.2-8 4.4-2');
  const cargoColors = { food: '#cd8d75', wood: '#bb875c', stone: '#94978d', copperOre: '#c68661', ironOre: '#a1b2ba',
    copper: '#d49b76', iron: '#a9bcc2', blocks: '#c0ab87', meds: '#b6c7ad', clothing: '#b8a080',
    grain: '#dab56c', greens: '#8fa65b', roots: '#b87154' };
  const pikeTip = new Path2D('M-2-2.4L4 0-2 2.4-1 0Z');
  const slingCords = new Path2D('M-6 2Q-4-6 4-3M-6 2Q-2 4 3 0');
  const slingPocket = new Path2D('M2-3Q5-5 7-2L6 .5Q3 1 2-3Z');
  function gearMark(g, kind, x, y, size = 1, angle = -.52) {
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    if (kind === 'buckler') {
      inkOval(g, '#d1a775', 0, 0, 5.5, 5, true);
      inkOval(g, '#4e7880', 0, 0, 4.1, 3.8);
      inkOval(g, '#c0d7cf', 0, -.4, 1.7, 1.55, true);
      inkOval(g, '#f2db9e', -3.5, -2.4, .5, .5);
      inkOval(g, '#f2db9e', 3.6, 2.35, .5, .5);
    } else if (kind === 'sling') {
      g.rotate(angle);
      inkShape(g, slingCords, null, '#d7b181');
      inkShape(g, slingPocket, '#79503c');
      inkOval(g, '#c6cfc5', 4.7, -2.3, 1.3, 1.05, true);
    } else {
      g.rotate(angle);
      rect(g, inkEdge, -8, -1.3, 14, 2.6);
      rect(g, '#b48b5b', -7.5, -.5, 12, 1);
      g.translate(4.5, 0);
      inkShape(g, pikeTip, '#c0d7cf');
    }
    g.restore();
  }
  const fallenCoat = new Path2D('M-8-2Q-1-5 4-3L7-1 5 3Q2 5-6 3L-9 1Z');
  function drawSettlerBody(g, person, ink, carried = false) {
    const { appearance, body } = person;
    const clothed = body?.clothed ?? true;
    const gear = body ? body.gear : person.gear;
    if (!carried) inkOval(g, '#25282175', -.5, 3, 10, 3.2);
    g.save();
    g.scale(person.facing === -1 ? -1 : 1, 1);
    g.rotate(-.13);
    inkShape(g, fallenCoat, clothed ? person.color : '#c6b9a2');
    inkShape(g, sleepSeam, null, clothed ? accents[appearance.accent] : '#8d8476');
    if (gear) gearMark(g, gear, -2, 0, .47, .18);
    g.translate(6.4, -.4);
    g.rotate(Math.PI / 2);
    g.scale(.7, .7);
    drawSettlerHead(g, appearance, ink, 0, true);
    g.restore();
  }
  function drawCargo(g, s, item, x, y, count, ink) {
    g.save();
    g.translate(x, y);
    const color = cargoColors[item.key];
    const carcass = C.carcasses[item.key];
    const gear = C.equipmentItems[item.key];
    const person = C.bodyOwner(s, item.key);
    if (person) {
      drawSettlerBody(g, person, ink);
    } else if (gear) {
      inkOval(g, '#25282166', 0, 2.8, 7.5, 2);
      gearMark(g, gear, 0, 0);
    } else if (carcass) {
      inkOval(g, '#25282166', 0, 2, 8, 2);
      g.save(); g.rotate(Math.PI - .13); g.scale(.62, .57);
      animalShape(g, carcass.kind, 0, ink);
      g.restore();
    } else if (Object.hasOwn(C.meats, item.key)) {
      inkOval(g, '#25282165', 0, 3.2, 7.8, 2);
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
      inkShape(g, logBundle, color);
      inkShape(g, logEnds, null, '#775439');
    } else if (['stone', 'copperOre', 'ironOre'].includes(item.key)) {
      inkShape(g, stoneBundle, color);
      inkShape(g, stoneFaces, null, '#605b53');
    } else if (['copper', 'iron', 'blocks'].includes(item.key)) {
      inkShape(g, metalBundle, color);
    } else {
      inkShape(g, bundleShape, color);
      inkShape(g, item.key === 'meds' ? medicineMark : bundleTie, null, '#675348');
    }
    if (item.urgent) inkOval(g, '#f7d58e', 5, -6, 1.2, 1.3, true);
    if (count && !person) {
      g.font = 'bold 7px system-ui'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.lineWidth = 1.65; g.strokeStyle = '#252521'; g.fillStyle = '#fff1d4';
      const label = String(item.amount);
      g.strokeText(label, 0, 9); g.fillText(label, 0, 9);
    }
    g.restore();
  }
  function drawHeldCargo(g, s, c, x, y, facing, eating, timestamp, reduced, ink) {
    if (!eating || c.carry.key !== 'meal') {
      drawCargo(g, s, c.carry, x + facing * 4, y - 2, false, ink);
      return;
    }
    const bite = reduced || Math.floor(timestamp / 180) % 2 === 1;
    g.save();
    g.translate(x + facing * (bite ? 4 : 6), y - (bite ? 8 : 3));
    g.scale(.67, .67);
    drawCargo(g, s, c.carry, 0, 0, false, ink);
    g.restore();
  }
  function recoil(actor, pos, kind, effects, timestamp, reduced) {
    if (reduced || !effects.length) return [0, 0];
    const impact = effects.find(event => event.actor === actor && event.pos === pos && event.kind === kind && timestamp - event.start < 200);
    if (!impact?.also?.length) return [0, 0];
    const origin = impact.also[0];
    const power = (1 - (timestamp - impact.start) / 200) * (kind === 'windup' ? 3 : 5);
    return [Math.sign(pos % W - origin % W) * power, Math.sign(Math.floor(pos / W) - Math.floor(origin / W)) * power];
  }
  function attackAngle(from, to, facing = 1) {
    if (to === undefined) return facing === -1 ? -Math.PI + .85 : -.85;
    return Math.atan2(Math.floor(to / W) - Math.floor(from / W), to % W - from % W);
  }
  function drawCombatWeapon(g, x, y, angle, windup, thrust, facing, gear) {
    if (gear === 'sling') {
      const swing = angle + facing * (windup * -1.7 + thrust * 1.15);
      gearMark(g, 'sling', x + 5 * Math.cos(swing), y - 6 + 3 * Math.sin(swing), 1 + windup * .14, swing);
      return;
    }
    g.save();
    g.translate(x + Math.cos(angle) * 3, y - 6 + Math.sin(angle) * 2);
    g.rotate(angle - .55 * windup * facing);
    const reach = gear === 'pike' ? 15 + thrust * 7 : 9 + thrust * 4;
    rect(g, '#3d3028', -2, -1.3, reach + 2, 2.6);
    rect(g, '#bd8b5d', -2, -.5, reach + 2, 1);
    if (gear === 'pike') {
      g.translate(reach, 0);
      inkShape(g, pikeTip, '#c0d7cf');
    } else poly(g, '#d7d3bf', reach, 0, [[-2,-2],[4,0],[-2,2]]);
    g.restore();
  }
  function drawFallenAnimal(g, event, timestamp, reduced, ink) {
    const age = (timestamp - event.start) / 520;
    if (reduced || age >= 1) return;
    const { kind, facing } = event.fallen;
    const angle = attackAngle(event.also[0], event.pos);
    const offset = 4 * Math.min(1, age * 3);
    g.save();
    g.globalAlpha = Math.min(1, (1 - age) * 2);
    g.translate(event.pos % W * T + 12 + Math.cos(angle) * offset,
      Math.floor(event.pos / W) * T + 15 + Math.sin(angle) * offset);
    g.rotate(facing * Math.min(1, age * 3) * 1.25);
    g.scale(facing, 1);
    animalShape(g, kind, 0, ink);
    g.restore();
  }
  function drawWorkEffect(g, event, timestamp, reduced) {
    const { kind, pos, also, start } = event;
    const age = timestamp - start;
    const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 11;
    const color = event.shield ? '#b9dade' : event.staggers ? '#f5ca8f' : sparks[kind];
    g.save();
    const combat = event.breach || ['windup', 'meleeHit', 'counter'].includes(kind);
    if (combat && age < 280) {
      const t = age / 280;
      const origin = also[0];
      const angle = attackAngle(origin, pos);
      g.globalAlpha = 1 - t;
      g.strokeStyle = color;
      g.lineWidth = kind === 'windup' ? 1.5 : 3;
      g.beginPath(); g.arc(x, y, kind === 'counter' ? 8 : 11, angle - .9, angle + .9); g.stroke();
      if (kind !== 'windup') {
        rect(g, color, x - 2, y - 5, 4, 10);
        rect(g, color, x - 5, y - 2, 10, 4);
      }
    }
    if (event.shield && age < 280) {
      const angle = attackAngle(also[0], pos);
      g.globalAlpha = 1 - age / 280;
      g.strokeStyle = color;
      g.lineWidth = 2.5;
      g.beginPath(); g.arc(x, y + 2, 11, angle - 2.15, angle - .95); g.stroke();
      if (event.protector !== undefined) {
        const px = event.protector % W * T + 12, py = Math.floor(event.protector / W) * T + 10;
        g.lineWidth = 1.25;
        g.beginPath(); g.moveTo(px, py); g.lineTo(x, y + 1); g.stroke();
        gearMark(g, 'buckler', px, py, .8);
      }
    }
    if (event.sling && age < 250 && !reduced) {
      const from = also[0], ox = from % W * T + 12, oy = Math.floor(from / W) * T + 8;
      const step = Math.min(1, age / 180), tail = Math.max(0, step - .23);
      const height = t => Math.sin(Math.PI * t) * 11;
      const px = mix(ox, x, step), py = mix(oy, y, step) - height(step);
      g.strokeStyle = '#f2e2b6';
      g.globalAlpha = 1 - age / 270;
      g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(mix(ox, x, tail), mix(oy, y, tail) - height(tail)); g.lineTo(px, py); g.stroke();
      inkOval(g, '#e0e2cd', px, py, 2.3, 1.8, true);
    }
    if (!reduced && ['hit', 'doubleHit', 'crit', 'fell'].includes(kind)) {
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
      if (kind === 'fell' && age < 370) {
        g.globalAlpha = 1 - age / 370;
        g.translate(x, y + 10);
        g.rotate(age / 370 * 1.5);
        rect(g, '#a37b50', -2, -18, 4, 19);
        poly(g, '#8b9a60', 0, -10, [[-8,3],[0,-15],[8,3]]);
        g.rotate(-age / 370 * 1.5);
        g.translate(-x, -y - 10);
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
    } else if (kind === 'bonus' || kind === 'wood') {
      g.globalAlpha = Math.max(0, 1 - age / 620);
      for (const dx of [-7, 1, 8]) {
        const rise = reduced ? 0 : Math.min(age / 18, 15);
        rect(g, '#a67548', x + dx - 3, y - rise + Math.abs(dx) / 2, 7, 3);
        rect(g, '#e0bb83', x + dx + 3, y - rise + Math.abs(dx) / 2, 2, 3);
      }
    }
    const t = age / 490;
    if (!reduced && t < 1) {
      g.globalAlpha = 1 - t;
      for (let n = 0; n < (event.label ? 8 : 3); n++) {
        const angle = n * 2.4;
        const radius = 3 + t * (n % 3 + 2) * 7;
        rect(g, color, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius - t * 8, 2, 2);
      }
    }
    g.globalAlpha = Math.max(0, 1 - age / 700);
    if (also?.length && !combat) {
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
  function drawEffectLabels(g, canvas, view, effects, timestamp, reduced) {
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 12px system-ui';
    for (const event of effects) {
      if (!event.label) continue;
      const age = timestamp - event.start;
      const x = view.x + (event.pos % W * T + 12) * view.scale;
      const y = view.y + (Math.floor(event.pos / W) * T + 3) * view.scale - event.stack * 17 - (reduced ? 0 : age / 44);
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
  function waterRipple(g, x, y, pos, timestamp) {
    const phase = (timestamp / 2900 + noise(pos * 71)) % 1;
    const px = x + 5 + phase * 8, py = y + 6 + pos % 12;
    g.lineWidth = .75;
    g.strokeStyle = 'rgba(182,221,208,' + Math.sin(phase * Math.PI) * .42 + ')';
    g.beginPath();
    g.moveTo(px, py);
    g.bezierCurveTo(px + 1.7, py - 1.3, px + 4.7, py + .5, px + 6.1, py - .1);
    g.stroke();
  }
  function precipitation(g, width, height, rain, timestamp) {
    const count = Math.min(rain ? 80 : 42, Math.round(width * height / (rain ? 5800 : 9900)));
    for (let layer = 0; layer < 2; layer++) {
      g.beginPath();
      for (let i = layer; i < count; i += 2) {
        const drift = rain ? timestamp / (15 + layer * 2) : Math.sin(timestamp / 970 + i) * 5;
        const x = (noise(i * 7 + 19) * width + width + drift) % width;
        const y = (noise(i * 13 + 29) * height + timestamp / (rain ? 5 + layer * 2.5 : 26 + layer * 14)) % height;
        if (rain) {
          g.moveTo(x, y);
          g.lineTo(x + 2.7, y + 7 + layer * 4);
        } else {
          const radius = layer ? 1.15 : .75;
          g.moveTo(x + radius, y);
          g.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      if (rain) {
        g.lineWidth = layer ? 1 : .65;
        g.lineCap = 'round';
        g.strokeStyle = layer ? '#c8dcd58a' : '#b3cfc757';
        g.stroke();
      } else {
        g.fillStyle = layer ? '#f0eee2a6' : '#e0e7db6b';
        g.fill();
      }
    }
  }
  function render(canvas, s, view, timestamp, blend, selected, target, placing, draft = [], validDraft = [], effects = [],
    reduced = false, graphics = 'pixel', { rotation, group, selectionBox, zoneEdit, penPreview, animal: selectedAnimal, cargo, body, defense } = {}) {
    setMap(Colony.forMap(s.mapVersion));
    const ink = graphics === 'ink';
    const width = view.width ?? canvas.width, height = view.height ?? canvas.height;
    const viewport = { width, height };
    const g = canvas.getContext('2d');
    g.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const tilePixels = T * view.scale;
    const large = s.mapVersion === 3;
    const lowDetail = large && Math.min(W, width / tilePixels) * Math.min(H, height / tilePixels) > 1600;
    if (lowDetail) overviewTerrain(s, ink);
    else if (!large) landscape(s, ink, viewport, view);
    const mapX = Math.round(view.x), mapY = Math.round(view.y);
    const mist = g.createLinearGradient(0, 0, 0, height);
    mist.addColorStop(0, ink ? '#252125' : '#212b2b');
    mist.addColorStop(.48, ink ? '#403a3d' : '#394947');
    mist.addColorStop(1, ink ? '#262226' : '#222d2d');
    g.imageSmoothingEnabled = true;
    rect(g, mist, 0, 0, width, height);
    g.save();
    g.translate(mapX, mapY);
    g.scale(view.scale, view.scale);
    g.beginPath(); g.rect(0, 0, WIDTH, HEIGHT); g.clip();
    if (lowDetail) {
      g.imageSmoothingEnabled = false;
      g.drawImage(overview, 0, 0, WIDTH, HEIGHT);
      g.imageSmoothingEnabled = true;
    } else if (large) drawTerrainChunks(g, s, ink, canvas);
    else g.drawImage(ground, groundBounds[0] * T - SIDE, groundBounds[1] * T - OVERHANG,
      ground.width / rasterScale, ground.height / rasterScale);
    const left = Math.max(0, Math.floor(-view.x / view.scale / T) - 1);
    const right = Math.min(W, Math.ceil((width - view.x) / view.scale / T) + 1);
    const firstRow = Math.max(0, Math.floor(-view.y / view.scale / T) - 1);
    const lastRow = Math.min(H, Math.ceil((height - view.y) / view.scale / T) + 1);
    for (let row = firstRow; !lowDetail && row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col;
      const tile = s.tiles[pos];
      if (!C.entrances.includes(tile.type)) continue;
      g.save();
      g.translate((col + .5) * T, (row + .5) * T);
      g.rotate((tile.rotation ?? doorRotation(s.tiles, pos, false)) * Math.PI / 2);
      const open = C.doorAmount(s, pos, blend, reduced);
      if (tile.type === 'fenceGate') drawGateRails(g, open);
      else drawDoorLeaves(g, open);
      g.restore();
    }
    const hour = ((s.tick % DAY + 12 + blend) % DAY) / 2;
    const daylight = Math.max(0, Math.min(1, (hour - 5) / 3, (23 - hour) / 4));
    if (s.tick > 4 && daylight < 1) {
      rect(g, `rgba(24, 33, 60, ${.51 * (1 - daylight)})`, 0, 0, WIDTH, HEIGHT);
    }
    beam(g, s, timestamp);
    const zone = zoneEdit ?? (target !== null ? C.zoneAt(s, target) : null);
    if (!lowDetail && (zone || penPreview?.size))
      outlineArea(g, zone ? pos => C.inZone(s, pos, zone) : pos => penPreview.has(pos), left, right, firstRow, lastRow);
    else if (target !== null) outlineCells(g, C.buildingCells(s, target), '#e7bd88');
    if (placing) {
      g.strokeStyle = '#ead5a733';
      for (let x = 0; x <= WIDTH; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HEIGHT); g.stroke(); }
      for (let y = 0; y <= HEIGHT; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(WIDTH, y); g.stroke(); }
      const validCells = new Set(validDraft);
      for (const pos of draft) {
        const valid = validCells.has(pos);
        if (zoneEdit && (placing === 'trimZone' ? !valid : C.inZone(s, pos, zoneEdit))) continue;
        const x = pos % W * T, y = Math.floor(pos / W) * T;
        if (C.footprintSizes[placing]) {
          const turn = C.buildRotation(s, pos, placing, rotation);
          const cells = C.buildingFootprint(pos, placing, turn);
          for (const cell of cells) rect(g, valid ? '#9fe4ba60' : '#df745e66',
            cell % W * T + 1, Math.floor(cell / W) * T + 1, T - 2, T - 2);
          if (cells.length === C.footprintSizes[placing][0] * C.footprintSizes[placing][1]) {
            g.save(); g.globalAlpha = .7;
            drawSizedBuilding(g, x, y, placing, turn);
            g.restore();
          }
          outlineCells(g, cells, valid ? '#d9ffe3' : '#ffbcaa');
          continue;
        }
        const addition = valid && placing !== 'trimZone';
        rect(g, addition ? '#9fe4ba60' : '#df745e66', x + 1, y + 1, T - 2, T - 2);
        planMark(g, x, y, addition ? zoneEdit?.type ?? placing : 'cancel', addition ? '#d9ffe3' : '#ffbcaa',
          offset => validCells.has(wallNeighbor(pos, offset)) || neighboringWalls(s.tiles, pos, offset, true, fenceType(placing)), rotation);
      }
    }
    trailMarks(g, s);
    for (const site of Colony.mapSites(s)) {
      const pos = Colony.landmarkPosition(site);
      const x = pos % W * T + 18, y = Math.floor(pos / W) * T + 4;
      poly(g, '#243c35', x, y, [[0,-5],[5,0],[0,5],[-5,0]]);
      poly(g, ['pond', 'spring'].includes(site.id) ? '#a4c5b6' : '#e5c17c', x, y, [[0,-3],[3,0],[0,3],[-3,0]]);
    }
    for (let row = firstRow; !lowDetail && row < lastRow; row++) for (let col = left; col < right; col++) {
      const pos = row * W + col;
      const tile = s.tiles[pos];
      if (!reduced && ['water', 'pond', 'fishing'].includes(tile.type) && pos % 3 === 0) {
        waterRipple(g, col * T, row * T, pos, timestamp);
      }
      if (tile.type === 'lamp' && daylight < .93) {
        const lx = col * T + 12, ly = row * T + 10;
        lampGlow(g, lx, ly, 31, .66 * (1 - daylight));
        rect(g, '#ffe7b0', lx - 1, ly - 2, 2, 3);
      }
      if (tile.type === 'spring' && !reduced) {
        const x = pos % W * T + 8, y = Math.floor(pos / W) * T + 11;
        const drift = Math.floor(timestamp / 140) % 7;
        for (const dx of [0, 5]) rect(g, '#c5e0c773', x + dx, y - drift - dx % 2, 2, 1);
      }
      if (!tile.buildWork) continue;
      const x = pos % W * T + 3, y = Math.floor(pos / W) * T + 19;
      const duration = Colony.project(tile.order).time;
      rect(g, '#342c21', x, y, 18, 3);
      rect(g, '#edb574', x + 1, y + 1, Math.ceil(tile.buildWork / duration * 16), 1);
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
    const animals = Colony.activeAnimals(s), crew = Colony.campCrew(s);
    if (!defense && !placing && selected != null && !(group?.size > 1)) {
      const person = crew.find(c => c.id === selected && !c.casualty);
      drawSettlerRoute(g, s, person, blend, view.scale, '#f4d288');
    }
    if (!lowDetail && !placing) {
      const shooter = crew.find(c => c.id === selected && c.gear === 'sling' && (c.drafted || c.task?.job === 'guard'));
      if (shooter) for (const pos of C.slingCells(s, shooter)) {
        const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 12;
        inkOval(g, '#ffe2a296', x, y, 1.9, 1.9);
      }
    }
    const handlers = new Map(crew.filter(person => person.task?.job === 'lead' && person.task.leading)
      .map(person => [person.task.animal, person]));
    for (const pile of [...s.piles, ...s.stacks]) {
      const col = pile.pos % W, row = Math.floor(pile.pos / W);
      if (col >= left && col < right && row >= firstRow && row < lastRow) {
        const x = col * T + 12, y = row * T + 13;
        if (pile === cargo || pile.key === body) selectionEllipse(g, x, y + 2, 11, 7, '#f7c481');
        drawCargo(g, s, pile, x, y, view.scale >= .9, ink);
      }
    }
    for (const animal of animals) {
      if (lowDetail && !animal.threat) continue;
      const [dx, dy] = recoil(animal.id, animal.pos, 'meleeHit', effects, timestamp, reduced);
      const x = Math.round(((animal.from % W) * (1 - blend) + animal.pos % W * blend) * T + 12 + dx);
      const y = Math.round((Math.floor(animal.from / W) * (1 - blend) + Math.floor(animal.pos / W) * blend) * T + 15 + dy);
      if (x < left * T || x > right * T || y < firstRow * T || y > lastRow * T) continue;
      if (animal.id === selectedAnimal) selectionEllipse(g, x, y + 3, 12, 5, '#f7c481');
      if (lowDetail) { drawThreatMarker(g, x, y, animal, true); continue; }
      const handler = handlers.get(animal.id);
      if (handler) {
        const stride = C.settlerStride(s, handler, blend);
        const hx = ((handler.from % W) * (1 - stride) + (handler.pos % W) * stride) * T + 12;
        const hy = (Math.floor(handler.from / W) * (1 - stride) + Math.floor(handler.pos / W) * stride) * T + 13;
        g.save();
        g.strokeStyle = '#d3b786'; g.lineWidth = 1.1; g.beginPath();
        g.moveTo(x, y - 6); g.quadraticCurveTo((x + hx) / 2, (y + hy) / 2 + 2, hx, hy);
        g.stroke();
        g.restore();
      }
      drawAnimal(g, animal, x, y, timestamp, ink, effects, reduced);
    }
    for (const event of effects) if (event.fallen) drawFallenAnimal(g, event, timestamp, reduced, ink);
    for (const c of crew.sort((a, b) => a.pos - b.pos)) {
      const [rx, ry] = recoil(c.id, c.pos, 'counter', effects, timestamp, reduced);
      const hunting = c.task?.job === 'hunt';
      const windup = effects.find(event => event.kind === 'windup' && event.pos === c.pos && event.actor === c.id &&
        timestamp - event.start < 280);
      const hit = effects.find(event => event.kind === 'meleeHit' && event.attacker === c.id && event.also[0] === c.pos &&
        timestamp - event.start < 240);
      const hostile = c.defense && animals.find(animal => C.activeHostile(animal) &&
        (c.defense.target === undefined ? C.distance(c.pos, animal.pos) <= 1 : animal.id === c.defense.target));
      const activeHunt = hunting && !c.task.path.length;
      const combatTarget = hit?.pos ?? windup?.also[0] ?? hostile?.pos ?? (activeHunt ? c.task.pos : undefined);
      const facing = C.settlerFacing(c, combatTarget);
      const angle = attackAngle(c.pos, combatTarget, facing);
      const thrust = hit && !reduced ? Math.sin((timestamp - hit.start) / 240 * Math.PI) : 0;
      const preparing = (activeHunt && (c.task.huntReady || c.task.swingAt !== undefined)) ||
        (hostile && c.defense.swingAt <= s.tick + (c.defense.ranged ? 2 : 1));
      const drawBack = !hit && !reduced && (windup || preparing) ? .5 + .5 * blend : 0;
      const lean = thrust * 5 - drawBack * 3;
      const stride = C.settlerStride(s, c, blend);
      const x = Math.round(((c.from % W) * (1 - stride) + (c.pos % W) * stride) * T + 12 + rx + Math.cos(angle) * lean);
      const y = Math.round((Math.floor(c.from / W) * (1 - stride) + Math.floor(c.pos / W) * stride) * T + 15 + ry + Math.sin(angle) * lean);
      if (c.id === selected || group?.has(c.id) || c.drafted) {
        selectionEllipse(g, x, y + 3, 8, 4, c.drafted ? '#a9dccc' : '#f7c481');
      }
      if (c.casualty) {
        if (crew.some(person => person.task?.job === 'rescue' && person.task.carrying && person.task.patient === c.id)) continue;
        g.save();
        g.translate(x, y - 1);
        drawSettlerBody(g, c, ink);
        g.restore();
        const stable = c.casualty.stabilizedAt !== undefined;
        rect(g, stable ? '#355749' : '#773f39', x - 4, y - 15, 8, 8);
        rect(g, '#fff0d9', x - 1, y - 14, 2, 6);
        rect(g, '#fff0d9', x - 3, y - 12, 6, 2);
        continue;
      }
      const sleeping = ['rest', 'shelter', 'convalesce'].includes(c.task?.job) && c.task.pos === c.pos && !c.task.path.length &&
        !c.drafted && !c.defense && (c.pos === c.from || stride > .9);
      if (sleeping) drawSleepingSettler(g, s, c, x, y, timestamp, ink, reduced, lowDetail);
      else {
        drawSettler(g, c, x, y, !stride || c.pos === c.from || reduced ? 0 : Math.floor(timestamp / 90), ink, facing);
        const armed = hit || windup || hunting || c.defense || c.drafted || c.task?.job === 'guard' || c.patrol !== undefined;
        if (armed) drawCombatWeapon(g, x, y, angle, drawBack, thrust, facing, c.gear);
        if (c.gear === 'buckler') gearMark(g, c.gear, x + facing * (armed ? 5 : 4), y - 3, armed ? .8 : .62);
        else if (c.gear === 'pike' && !armed) gearMark(g, c.gear, x - facing * 4, y - 5, .68, -.95 * facing);
        else if (c.gear === 'sling' && !armed) gearMark(g, c.gear, x - facing * 4, y - 3, .64);
        workTool(g, c, x, y, reduced || c.pos !== c.from ? 0 : Math.floor(timestamp / 185) % 2, facing);
        if (c.carry) {
          const eating = c.task?.job === 'eat' && c.task.eating && !c.task.path.length && (c.from === c.pos || stride > .9);
          drawHeldCargo(g, s, c, x, y, facing, eating, timestamp, reduced, ink);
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
            drawSettlerBody(g, patient, ink, true);
            g.restore();
          }
        }
      }
      if (c.sick) { rect(g, '#773f39', x + 2, y - 15, 7, 7); rect(g, '#f2b59a', x + 5, y - 14, 1, 5); rect(g, '#f2b59a', x + 3, y - 12, 5, 1); }
    }
    if (s.weather === 'fog' || s.weather === 'cold') {
      if (s.weather === 'fog') {
        const top = -mapY / view.scale, span = height / view.scale;
        const haze = g.createLinearGradient(0, top, 0, top + span);
        haze.addColorStop(0, '#d4ddcf66'); haze.addColorStop(.56, '#b0c5b82b'); haze.addColorStop(1, '#b0c5b819');
        rect(g, haze, 0, top, WIDTH, span);
      } else rect(g, '#879fb326', 0, 0, WIDTH, HEIGHT);
    }
    for (const event of effects) drawWorkEffect(g, event, timestamp, reduced);
    g.restore();
    if (ink) {
      const vignette = g.createRadialGradient(width / 2, height / 2, Math.min(width, height) * .25,
        width / 2, height / 2, Math.hypot(width, height) * .53);
      vignette.addColorStop(0, '#24171d00'); vignette.addColorStop(1, '#2b1e27a3');
      rect(g, vignette, 0, 0, width, height);
    }
    if (!placing) for (const label of siteLabels(canvas, view, s)) {
      rect(g, '#1d2a23eb', label.x, label.y, label.width, label.height);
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
    if (!lowDetail && (s.weather === 'rain' || s.weather === 'cold')) {
      g.save();
      g.beginPath(); g.rect(mapX, mapY, WIDTH * view.scale, HEIGHT * view.scale); g.clip();
      precipitation(g, width, height, s.weather === 'rain', reduced ? 0 : timestamp);
      g.restore();
    }
    drawEffectLabels(g, viewport, view, effects, timestamp, reduced);
  }
  const icons = {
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
    play:'M8 5l11 7-11 7z',pause:'M8 5v14m8-14v14',
    center:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5m-3-11v6m-3-3h6',
    expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
    collapse:'M4 9h5V4m6 0v5h5M4 15h5v5m11-5h-5v5',
    quill:'M4 20c4-8 8-13 16-16 0 6-4 13-12 13m2-3h6m-3-3h5',
    chevron:'m9 5 7 7-7 7',camp:'M3 20 12 4l9 16H3Zm6 0 3-6 3 6m-3-6V4',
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
  function icon(element, id) {
    element.style.setProperty('--icon', `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" d="' + icons[id] + '"/></svg>')}")`);
  }
  window.ColonyArt = { render, portrait, perkIllustration, icon, siteLabels, buildThumb, invalidateTerrain, doorRotation, setMap, T,
    get WIDTH() { return WIDTH; }, get HEIGHT() { return HEIGHT; }, MARGIN };
})();
