(() => {
  'use strict';
  const { W, H, DAY } = Colony;
  const T = 24, WIDTH = W * T, HEIGHT = H * T, MARGIN = 12 * T;
  const OVERHANG = 18, SIDE = 3;
  const surroundings = document.createElement('canvas');
  surroundings.width = WIDTH + MARGIN * 2;
  surroundings.height = HEIGHT + MARGIN * 2;
  const ground = document.createElement('canvas');
  ground.width = WIDTH + SIDE * 2; ground.height = HEIGHT + OVERHANG + SIDE;
  const ctx = ground.getContext('2d');
  ctx.translate(SIDE, OVERHANG);
  const rect = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const poly = (g, color, x, y, points) => {
    g.fillStyle = color; g.beginPath();
    points.forEach(([dx, dy], i) => i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy));
    g.closePath(); g.fill();
  };
  function noise(i) { return ((Math.imul(i ^ 24717, 1327217885) ^ (i << 16)) >>> 0) / 4294967296; }
  const grass = ['#566847', '#586b46', '#536443', '#586846', '#4f6143', '#5a6b47'];
  const frostedGrass = ['#64745d', '#627361', '#61705d', '#667460', '#5e6e5b', '#65745e'];
  const paths = ['#8b7954', '#897553', '#827453', '#917d57', '#826f50', '#8c7958'];
  const water = ['#3d6462','#426d6a','#3c6666'];
  const flecks = {
    grass: ['#63764d','#4b5e40','#6c7a50'],
    frost: ['#758472','#586b5a','#849482'],
    path: ['#9b865f','#76664b','#a18b61'],
    water: ['#497574','#517c78','#396260']
  };
  const wet = type => ['water', 'bridge', 'wreck', 'pond', 'fishing'].includes(type);
  const biomes = {
    meadow: ['#6c7a48', '#73834d', '#687748'],
    marsh: ['#536d55', '#5c7357', '#526b52'],
    ridge: ['#766e59', '#716f5f', '#686954'],
    heath: ['#727350', '#777854', '#6e7051'],
    birch: ['#777c51', '#7f8254', '#73774e'],
    amber: ['#8c7651', '#947d57', '#826e51'],
    springbank: ['#547971', '#597e73', '#5b7568']
  };
  const biomeFlecks = {
    birch: ['#8a8d5e', '#656a46', '#a09b69'],
    amber: ['#a78a5f', '#736348', '#b28f59'],
    springbank: ['#6d8a79', '#4c695e', '#7f9884'],
    ridge: ['#87806c', '#5e604d', '#99917d']
  };
  function terrain(g, x, y, key, variant, type, snow, biome) {
    const surface = wet(type) ? 'water' : type === 'path' || type === 'fire' ? 'path' : snow ? 'frost' : 'grass';
    const palette = surface === 'water' ? water : surface === 'path' ? paths : snow ? frostedGrass : biomes[biome] ?? grass;
    rect(g, palette[variant % palette.length], x, y, T, T);
    const details = surface === 'grass' ? biomeFlecks[biome] ?? flecks.grass : flecks[surface];
    for (let n = 0; n < 21; n++) {
      const roll = key + n * 31;
      const px = Math.floor(noise(roll) * 22);
      const py = Math.floor(noise(roll + 3) * 23);
      rect(g, details[n % 3], x + px, y + py, surface === 'water' ? 2 + n % 5 : n % 3 + 1, 1);
    }
  }
  function banks(g, x, y, left, right) {
    if (!left) { rect(g, '#5d795d', x, y, 3, T); rect(g, '#65918a', x + 3, y, 1, T); }
    if (!right) { rect(g, '#5d795d', x + 21, y, 3, T); rect(g, '#65918a', x + 20, y, 1, T); }
  }
  function groundSnow(g, x, y, key) {
    const roll = noise(key + 29);
    const drift = noise(Math.floor(x / 48) * 173 + Math.floor(y / 48) * 271);
    if (roll + drift * .65 < .83) return;
    const px = x + Math.floor(noise(key + 31) * 12);
    const py = y + Math.floor(noise(key + 37) * 16);
    const width = 7 + Math.floor(drift * 11);
    poly(g, '#849382', px, py, [[1,3],[width - 4,0],[width,2],[width - 2,6],[4,7],[0,5]]);
    poly(g, '#aab7a8', px, py, [[1,3],[width - 4,0],[width,2],[width - 4,4],[4,3],[1,5]]);
    if (roll > .58) rect(g, '#c0cbbd', px + 3, py + 2, Math.max(2, width - 9), 1);
  }
  let surroundingsKey;
  function forest({ seed, tiles, weather, scenario }) {
    const snow = weather === 'cold';
    const stamp = seed + ':' + snow + ':' + scenario;
    if (surroundingsKey === stamp) return;
    surroundingsKey = stamp;
    const g = surroundings.getContext('2d');
    const edge = MARGIN / T;
    const north = tiles.slice(0, W).findIndex(t => t.type === 'water');
    const south = tiles.slice(-W).findIndex(t => t.type === 'water');
    const bridge = Math.floor(tiles.findIndex(t => t.type === 'bridge' || t.type === 'wreck') / W);
    const riverBends = [0, 0, 1, 1, 2, 2, 2, 1, 1, 0, 0, 0];
    const trees = [];
    g.clearRect(0, 0, surroundings.width, surroundings.height);
    for (let y = -edge; y < H + edge; y++) {
      for (let x = -edge; x < W + edge; x++) {
        if (x >= 0 && y >= 0 && x < W && y < H) continue;
        const px = MARGIN + x * T, py = MARGIN + y * T;
        const cell = (y + edge) * (W + edge * 2) + x + edge;
        const key = cell * 313 + seed;
        const river = y < 0 ? north + riverBends[-y - 1] : y >= H ? south - riverBends[y - H] : -edge - 2;
        const type = x === river || x === river + 1 ? 'water' : y === bridge && x < 0 && x > -9 ? 'path' : 'grass';
        const variant = Math.floor(noise(key + 3) * 6);
        terrain(g, px, py, key, variant, type, snow);
        if (type === 'water') banks(g, px, py, x === river + 1, x === river);
        if (snow && type === 'grass') groundSnow(g, px, py, key);
        if (type === 'grass' && noise(key + 53) < .76) trees.push({ px, py, cell, variant });
      }
    }
    for (const { px, py, cell, variant } of trees) sprite(g, px, py, cell, { type: 'tree', variant }, 0, snow);
  }
  function sprite(g, x, y, index, tile, tick, snow = false) {
    const v = tile.variant;
    if (tile.type === 'tree' && ['birch', 'amber'].includes(tile.biome)) {
      const birch = tile.biome === 'birch';
      rect(g, '#353b2c70', x + 5, y + 19, 18, 4);
      rect(g, birch ? '#b8ad8d' : '#6c4835', x + 10, y + 2, 4, 20);
      rect(g, birch ? '#e4dcc2' : '#96704a', x + 11, y + 4, 2, 15);
      for (const [dx, dy] of [[10,10],[12,14],[10,18]]) rect(g, '#605445', x + dx, y + dy, 2, 1);
      poly(g, birch ? '#686d41' : '#674538', x, y, [[0,3],[1,-3],[6,-7],[10,-13],[17,-12],[21,-7],[24,-2],[22,6],[17,10],[7,10]]);
      poly(g, birch ? '#ada457' : '#ba7446', x, y, [[2,1],[4,-4],[8,-7],[11,-12],[17,-11],[22,-4],[22,2],[16,7],[7,7]]);
      poly(g, snow ? '#c8cdb4' : birch ? '#d6c772' : '#db9656', x, y, [[5,-3],[10,-11],[15,-11],[18,-7],[16,-3],[10,0],[6,3]]);
      rect(g, birch ? '#cbc17a' : '#c7884e', x + 14, y + 3, 6, 2);
    } else if (tile.type === 'tree') {
      const tall = (index * 17 % 9);
      const autumn = v === 1 || v === 5;
      const dark = autumn ? '#584932' : '#273f33';
      const mid = autumn ? '#8b7545' : '#3a5740';
      const light = autumn ? '#af8b4f' : '#4f6c49';
      const top = autumn ? '#c3a162' : '#648354';
      rect(g, '#354332', x + 5, y + 19, 20, 4);
      rect(g, '#473c2c', x + 10, y + 10, 4, 12);
      rect(g, '#846143', x + 10, y + 15, 2, 6);
      poly(g, dark, x, y, [[12,-8-tall],[18,-1],[18,2],[22,8],[24,15],[20,18],[5,18],[0,14],[5,6],[7,0]]);
      poly(g, mid, x, y, [[12,-9-tall],[17,-3],[17,2],[22,11],[20,14],[12,16],[3,13],[5,7],[8,2],[8,-2]]);
      poly(g, light, x, y, [[12,-9-tall],[15,-3],[17,4],[13,7],[8,7],[4,12],[6,6],[8,1],[8,-3]]);
      poly(g, top, x, y, [[12,-9-tall],[14,-6],[13,-2],[10,2],[8,3],[9,-3]]);
      rect(g, light, x + 7, y + 10, 4, 1);
      rect(g, light, x + 15, y + 10, 4, 2);
      rect(g, mid, x + 19, y + 15, 3, 1);
      if (snow) {
        poly(g, '#bac7b1', x, y, [[12,-10-tall],[14,-7-tall],[13,-5-tall],[10,-5-tall]]);
        rect(g, '#a4b6a2', x + 7, y + 4, 7, 2);
        rect(g, '#8caa95', x + 14, y + 10, 6, 2);
      }
    } else if (tile.type === 'hut' || tile.type === 'damagedHut') {
      rect(g, '#252f27', x + 1, y + 20, 24, 4);
      rect(g, '#4d392b', x + 3, y + 6, 19, 16);
      rect(g, '#ae8053', x + 4, y + 8, 17, 13);
      for (let row = 10; row <= 19; row += 4) rect(g, '#785437', x + 4, y + row, 17, 1);
      rect(g, '#493329', x + 10, y + 13, 6, 9);
      rect(g, '#f1c479', x + 5, y + 12, 4, 4);
      rect(g, '#f1c479', x + 17, y + 12, 3, 4);
      rect(g, '#584740', x + 17, y - 8, 5, 11);
      rect(g, '#a1826d', x + 16, y - 8, 7, 2);
      poly(g, '#412b26', x, y, [[0,6],[12,-8],[14,-8],[25,6],[24,9],[0,9]]);
      poly(g, '#bd6947', x, y, [[1,6],[12,-7],[13,-7],[13,6]]);
      poly(g, '#8d4934', x, y, [[13,-7],[24,6],[13,6]]);
      rect(g, '#e39867', x + 7, y + 1, 6, 1);
      rect(g, '#d38056', x + 4, y + 4, 9, 1);
      rect(g, '#cb7a53', x + 13, y + 4, 9, 1);
      if (tile.type === 'damagedHut') {
        poly(g, '#392a28', x, y, [[13,-6],[20,2],[18,5],[14,4],[11,7],[8,4],[11,3],[10,0]]);
        rect(g, '#d6a66f', x + 10, y + 1, 7, 2);
        rect(g, '#d6a66f', x + 10, y + 4, 5, 1);
        rect(g, '#a36e4b', x + 20, y + 17, 5, 2);
      }
      if (snow) {
        poly(g, '#d6d8c0', x, y, [[2,5],[12,-7],[13,-7],[13,-5],[10,-3],[6,5]]);
      }
    } else if (tile.type === 'infirmary') {
      rect(g, '#293532', x + 1, y + 20, 24, 4);
      poly(g, '#334845', x, y, [[0,21],[1,6],[5,-4],[19,-4],[24,7],[24,21]]);
      poly(g, '#6ba398', x, y, [[1,8],[6,-4],[18,-4],[23,8]]);
      poly(g, '#b5d1bb', x, y, [[4,4],[7,-3],[17,-3],[20,4]]);
      rect(g, '#6ea697', x + 2, y + 8, 21, 12);
      rect(g, '#b9cdb7', x + 4, y + 11, 5, 7);
      rect(g, '#314c48', x + 16, y + 12, 5, 9);
      rect(g, '#f2e7cc', x + 8, y + 1, 9, 9);
      rect(g, '#a94e47', x + 9, y + 4, 7, 3);
      rect(g, '#a94e47', x + 11, y + 2, 3, 7);
      rect(g, '#d2c9a6', x + 2, y + 19, 7, 2);
    } else if (tile.type === 'pantry') {
      rect(g, '#293129', x, y + 20, 26, 4);
      rect(g, '#543e2e', x + 1, y + 5, 23, 16);
      rect(g, '#b78951', x + 2, y + 7, 21, 13);
      rect(g, '#503d2e', x + 6, y + 9, 13, 12);
      rect(g, '#8b643c', x + 7, y + 10, 11, 10);
      rect(g, '#d9a768', x + 8, y + 13, 9, 2);
      rect(g, '#553b29', x + 12, y + 10, 1, 10);
      poly(g, '#4b4030', x, y, [[0,8],[4,-2],[20,-2],[25,7],[25,9],[0,9]]);
      poly(g, '#ccaa59', x, y, [[1,7],[5,-2],[20,-2],[24,7]]);
      rect(g, '#f0cc75', x + 5, y, 15, 2);
      rect(g, '#a58149', x + 3, y + 5, 20, 1);
      poly(g, '#e5c58d', x, y, [[0,15],[5,15],[7,17],[7,21],[6,22],[0,22]]);
      rect(g, '#f4dba5', x + 1, y + 16, 4, 2);
      rect(g, '#6a4732', x + 18, y + 16, 6, 6);
      rect(g, '#c98d56', x + 19, y + 17, 4, 4);
      rect(g, '#e0b87b', x + 20, y + 18, 2, 2);
    } else if (tile.type === 'beacon') {
      rect(g, '#3b4534', x + 1, y + 20, 23, 4);
      poly(g, '#4d3c31', x, y, [[2,22],[7,-8],[17,-8],[22,22],[18,22],[14,-4],[10,-4],[6,22]]);
      poly(g, '#9d7850', x, y, [[4,20],[8,-6],[10,-6],[6,20]]);
      poly(g, '#826244', x, y, [[16,-5],[20,20],[18,20],[14,-5]]);
      rect(g, '#b38957', x + 6, y + 12, 12, 2);
      rect(g, '#907255', x + 8, y + 4, 8, 2);
      rect(g, '#443c2c', x + 4, y - 11, 16, 5);
      rect(g, '#cfaa64', x + 6, y - 11, 12, 3);
      poly(g, '#635035', x, y, [[6,-12],[7,-17],[17,-17],[18,-12],[15,-9],[9,-9]]);
      poly(g, '#f2c877', x, y, [[9,-16],[15,-16],[17,-13],[15,-10],[9,-10],[7,-13]]);
      rect(g, '#fff0ac', x + 10, y - 15, 4, 3);
    } else if (tile.type === 'field') {
      const ripe = tick >= tile.ready;
      rect(g, '#5c4634', x, y + 2, 24, 21);
      for (let row = 4; row < 22; row += 6) {
        rect(g, '#896747', x, y + row + 1, 24, 2);
        for (let col = 3; col < 23; col += 5) {
          rect(g, ripe ? '#cbaf61' : '#7f9857', x + col, y + row - (ripe ? 1 : 0), 2, ripe ? 4 : 2);
          if (ripe) rect(g, '#ebcb79', x + col - 1, y + row - 1, 3, 1);
        }
      }
    } else if (tile.type === 'plot' || tile.type === 'herbs') {
      const herbs = tile.type === 'herbs';
      rect(g, '#353b2a', x, y + 3, 24, 20);
      rect(g, herbs ? '#baa2ac' : '#c5a46b', x + 1, y + 4, 22, 17);
      rect(g, herbs ? '#5a5349' : '#674d37', x + 2, y + 5, 20, 15);
      const ripe = tick >= tile.ready;
      if (herbs) {
        for (const [dx, dy] of [[6,9],[12,9],[18,9],[6,16],[12,16],[18,16]]) {
          rect(g, '#a3ba75', x + dx - 2, y + dy, 5, 2);
          rect(g, ripe ? '#e3aacd' : '#9cb786', x + dx - 1, y + dy - 2, 3, 3);
          if (ripe) rect(g, '#f3d0df', x + dx, y + dy - 2, 1, 1);
        }
      } else {
        for (let row = 7; row <= 17; row += 5) {
          rect(g, '#8e6848', x + 3, y + row + 1, 18, 2);
          for (let col = 4; col < 20; col += 5) {
            rect(g, ripe ? '#e3bd65' : '#b4b86e', x + col, y + row - 1, 2, 3);
            rect(g, '#8c9a56', x + col + 2, y + row, 1, 2);
          }
        }
      }
    } else if (['boulder', 'copperVein', 'ironVein'].includes(tile.type)) {
      poly(g, '#414a43', x, y, [[0,17],[3,8],[8,3],[18,4],[23,11],[23,17],[18,22],[4,21]]);
      poly(g, '#797d6d', x, y, [[3,12],[8,3],[18,4],[22,10],[16,15],[7,16]]);
      poly(g, '#a6a08a', x, y, [[8,4],[17,5],[19,7],[14,9],[6,10]]);
      rect(g, '#596252', x + 5, y + 17, 9, 2);
      rect(g, '#b0a888', x + 15, y + 11, 3, 2);
      if (tile.type !== 'boulder') {
        const copper = tile.type === 'copperVein';
        poly(g, copper ? '#6c4436' : '#444450', x, y, [[5,11],[10,8],[13,9],[16,5],[20,9],[17,13],[12,12],[8,17],[5,16]]);
        poly(g, copper ? '#d68e5a' : '#c2bec6', x, y, [[5,11],[10,8],[13,9],[16,5],[19,8],[16,11],[12,11],[8,15],[5,15]]);
        rect(g, copper ? '#91af86' : '#9b7881', x + 11, y + 15, 5, 2);
        rect(g, copper ? '#edbb89' : '#ebe3de', x + 14, y + 8, 3, 1);
      }
    } else if (tile.type === 'oldMill' || tile.type === 'clearedMill') {
      rect(g, '#36362e', x + 1, y + 19, 23, 4);
      if (tile.type === 'oldMill') {
        rect(g, '#90694b', x + 2, y + 8, 14, 13);
        poly(g, '#684536', x, y, [[0,9],[3,2],[8,-4],[16,4],[18,11],[12,11],[11,8]]);
        poly(g, '#b98155', x, y, [[1,8],[8,-3],[14,3],[11,8]]);
        rect(g, '#4c3b2f', x + 5, y + 11, 5, 10);
      }
      poly(g, '#684a33', x, y, [[13,9],[20,9],[23,13],[23,19],[19,22],[13,21],[10,17],[10,13]]);
      poly(g, '#b99669', x, y, [[13,10],[20,10],[22,14],[22,18],[18,21],[13,20],[11,17],[11,13]]);
      rect(g, '#604634', x + 13, y + 12, 7, 7);
      rect(g, '#c1a073', x + 16, y + 10, 2, 11);
      rect(g, '#c1a073', x + 11, y + 15, 11, 2);
    } else if (tile.type === 'spring') {
      poly(g, '#425c57', x, y, [[0,16],[1,9],[7,5],[17,4],[23,9],[24,16],[18,22],[6,22]]);
      poly(g, '#698b7c', x, y, [[1,14],[4,8],[9,6],[17,6],[22,10],[21,16],[16,20],[7,19]]);
      poly(g, '#518e8b', x, y, [[4,12],[9,8],[17,8],[20,11],[18,16],[13,19],[6,17]]);
      rect(g, '#a9cbbc', x + 9, y + 10, 7, 1);
      rect(g, '#8bc7b5', x + 7, y + 14, 10, 1);
      rect(g, '#b3be8c', x + 2, y + 13, 2, 4);
      rect(g, '#a4bd89', x + 19, y + 12, 2, 5);
    } else if (tile.type === 'stonecutter') {
      rect(g, '#3e4537', x + 2, y + 19, 21, 4);
      rect(g, '#7a5e43', x + 3, y + 12, 17, 9);
      rect(g, '#a6a28b', x + 2, y + 8, 20, 7);
      rect(g, '#d3c8ab', x + 2, y + 8, 20, 2);
      rect(g, '#6e7b75', x + 5, y + 3, 8, 7);
      rect(g, '#b5bbaa', x + 6, y + 3, 7, 2);
      poly(g, '#c9cbc2', x, y, [[12,10],[17,4],[19,5],[15,11]]);
      rect(g, '#4f4d3d', x + 7, y + 17, 9, 2);
      rect(g, '#9b9b86', x + 16, y + 17, 6, 4);
    } else if (tile.type === 'kitchen') {
      rect(g, '#29322a', x + 1, y + 20, 24, 4);
      rect(g, '#795642', x + 2, y + 13, 20, 9);
      rect(g, '#ce9f69', x + 1, y + 13, 22, 3);
      rect(g, '#f3d3a0', x + 2, y + 13, 5, 2);
      rect(g, '#f3d3a0', x + 18, y + 13, 4, 2);
      poly(g, '#303a36', x, y, [[4,6],[20,6],[19,11],[16,15],[8,15],[5,11]]);
      rect(g, '#98a295', x + 3, y + 6, 18, 2);
      rect(g, '#ebc981', x + 8, y + 8, 8, 2);
      rect(g, '#f4deaa', x + 9, y + 3, 2, 2);
      rect(g, '#f4deaa', x + 13, y, 2, 4);
      rect(g, '#493229', x + 8, y + 17, 9, 4);
      rect(g, '#f1a261', x + 10, y + 18, 5, 2);
    } else if (tile.type === 'smelter') {
      rect(g, '#2d322e', x + 1, y + 20, 24, 4);
      poly(g, '#485259', x, y, [[2,21],[2,9],[7,2],[16,2],[22,9],[22,21]]);
      poly(g, '#8c9290', x, y, [[3,10],[8,3],[16,3],[21,10]]);
      rect(g, '#475056', x + 11, y - 8, 8, 13);
      rect(g, '#9b9c8e', x + 10, y - 8, 10, 3);
      rect(g, '#6d7779', x + 5, y + 10, 14, 9);
      poly(g, '#3c3030', x, y, [[6,20],[6,14],[8,11],[16,11],[18,14],[18,20]]);
      poly(g, '#c76645', x, y, [[8,19],[8,14],[10,13],[14,13],[16,15],[16,19]]);
      rect(g, '#ffc17a', x + 9, y + 17, 6, 2);
      rect(g, '#b7b9a0', x + 17, y + 20, 7, 2);
    } else if (tile.type === 'pen') {
      rect(g, '#343d2e', x, y + 3, 24, 21);
      rect(g, '#a78d5d', x + 3, y + 6, 18, 15);
      rect(g, '#68523c', x + 5, y + 7, 10, 4);
      rect(g, '#bdc28a', x + 6, y + 8, 8, 2);
      rect(g, '#dcb375', x + 2, y + 5, 20, 2);
      rect(g, '#bd905b', x + 2, y + 19, 7, 2);
      rect(g, '#bd905b', x + 15, y + 19, 7, 2);
      for (const dx of [1, 21]) {
        rect(g, '#79573d', x + dx, y + 4, 3, 18);
        for (const dy of [3, 12, 19]) rect(g, '#e0bf83', x + dx, y + dy, 3, 3);
      }
      rect(g, '#dad7a0', x + 15, y + 13, 4, 2);
    } else if (tile.type === 'ruins' || tile.type === 'clearedRuin') {
      rect(g, '#4e4940', x + 1, y + 6, 22, 16);
      rect(g, '#847459', x + 4, y + 8, 16, 12);
      poly(g, '#8b8a74', x, y, [[1,10],[1,3],[6,3],[6,6],[13,6],[13,9],[6,9],[6,17],[2,17],[2,10]]);
      rect(g, '#b9ad85', x + 3, y + 4, 3, 2);
      rect(g, '#766852', x + 18, y + 15, 5, 5);
      if (tile.type === 'ruins') {
        rect(g, '#6b4830', x + 9, y + 11, 9, 8);
        rect(g, '#b18b56', x + 9, y + 11, 9, 4);
        rect(g, '#d8b774', x + 13, y + 14, 1, 2);
      }
    } else if (tile.type === 'reeds' || tile.type === 'wildHerbs') {
      const herb = tile.type === 'wildHerbs';
      const bloom = !herb || !(tick < tile.ready);
      for (const [dx, dy, h] of [[4,16,9],[10,19,12],[15,20,8],[19,14,9]]) {
        rect(g, '#405b43', x + dx, y + dy - h, 2, h);
        rect(g, '#788855', x + dx - 2, y + dy - 4, 4, 2);
        if (bloom) rect(g, herb ? '#c8a66e' : '#ac8961', x + dx - 1, y + dy - h, 3, 3);
      }
    } else if (tile.type === 'fishing' && !(tick < tile.ready)) {
      rect(g, '#8cb4aa', x + 4, y + 9, 7, 1);
      rect(g, '#a8c8b7', x + 10, y + 14, 9, 1);
      rect(g, '#f0c785', x + 13, y + 11, 2, 3);
    } else if (tile.type === 'rock') {
      poly(g, '#485343', x, y, [[2,17],[4,11],[9,7],[15,8],[21,13],[21,19],[14,22],[5,21]]);
      poly(g, '#78806a', x, y, [[4,13],[9,8],[15,9],[19,13],[15,16],[7,17]]);
      rect(g, '#938e74', x + 9, y + 10, 5, 2);
    } else if (tile.type === 'stump') {
      rect(g, '#3d4734', x + 6, y + 16, 13, 4);
      rect(g, '#69533b', x + 8, y + 12, 9, 6);
      rect(g, '#af8d5f', x + 9, y + 11, 7, 3);
      rect(g, '#796246', x + 12, y + 12, 3, 1);
    } else if (tile.type === 'fire') {
      poly(g, '#aa8c56', x, y, [[3,7],[8,4],[17,4],[23,9],[23,17],[17,22],[7,22],[2,16]]);
      poly(g, '#62523c', x, y, [[6,9],[10,6],[16,6],[20,10],[20,16],[16,19],[8,19],[5,15]]);
      rect(g, '#4b382b', x + 8, y + 14, 10, 3);
      for (const [dx, dy] of [[6,9],[9,7],[17,9],[19,14],[14,17],[7,16]]) rect(g, '#a09a7b', x + dx, y + dy, 3, 2);
    }
  }
  let groundKey = '';
  function furniture(g, tile, x, y, index, tiles, snow) {
    const stone = tile.type === 'stoneWall';
    const block = tile.type === 'blockWall';
    const iron = tile.type === 'ironWall';
    const wall = Colony.walls.includes(tile.type);
    if (wall || tile.type === 'door') {
      const joined = pos => Colony.walls.includes(tiles[pos]?.type) || tiles[pos]?.type === 'door';
      const connections = [
        index % W > 0 && joined(index - 1), index % W < W - 1 && joined(index + 1),
        joined(index - W), joined(index + W)
      ];
      const [left, right, up, down] = connections;
      if (wall) {
        const timber = (dx, dy, w, h) => {
          rect(g, iron ? '#353c45' : block ? '#5b5247' : stone ? '#484c47' : '#48372a', x + dx, y + dy, w, h);
          rect(g, iron ? '#647d8e' : block ? '#aa9981' : stone ? '#8d8d7d' : '#a1734e', x + dx, y + dy, w, h - 3);
          rect(g, iron ? '#abc1ca' : block ? '#e0cbb0' : snow || stone ? '#c2c2ad' : '#dbad78', x + dx, y + dy, w, 2);
          if (stone || block) {
            rect(g, '#626957', x + dx, y + dy + 5, w, 1);
            for (let i = 4; i < w - 2; i += block ? 6 : 7) {
              rect(g, '#666c5e', x + dx + i, y + dy + 2, 1, 3);
              if (block) rect(g, '#7e7564', x + dx + i - 2, y + dy + 6, 1, 3);
            }
          } else if (iron) {
            for (let i = 3; i < w - 2; i += 8) rect(g, '#c5d2d4', x + dx + i, y + dy + 4, 2, 2);
          } else {
            rect(g, '#725038', x + dx, y + dy + 5, w, 1);
          }
        };
        timber(left ? 0 : 6, 6, (right ? 24 : 18) - (left ? 0 : 6), 12);
        if (up) timber(6, 0, 12, 8);
        if (down) timber(6, 16, 12, 8);
        if (!block) rect(g, iron ? '#cad3c8' : stone ? '#666b63' : '#674a34', x + 11, y + 8, 2, iron ? 2 : 5);
        return;
      }
      const vertical = (up || down) && !left && !right;
      const plank = (dx, dy, w, h, color) => rect(g, color, x + (vertical ? dy : dx), y + (vertical ? dx : dy),
        vertical ? h : w, vertical ? w : h);
      plank(0, 7, 24, 10, '#523b2a');
      plank(2, 8, 20, 7, '#bb8a58');
      plank(4, 8, 15, 1, '#e4b777');
      plank(2, 8, 3, 8, '#e7ba7a');
      plank(19, 8, 3, 8, '#e7ba7a');
      plank(14, 11, 3, 2, '#fff0aa');
    } else if (tile.type === 'stove') {
      rect(g, '#43362c', x + 5, y + 18, 14, 4);
      poly(g, '#975338', x, y, [[3,9],[21,9],[18,16],[14,18],[10,18],[6,16]]);
      rect(g, '#eaad75', x + 3, y + 9, 18, 3);
      rect(g, '#54382c', x + 6, y + 12, 12, 3);
      poly(g, '#f2ac69', x, y, [[8,12],[10,6],[12,8],[13,4],[16,12]]);
      rect(g, '#ffe1a0', x + 11, y + 9, 3, 3);
    } else if (tile.type === 'lamp') {
      rect(g, '#5e4732', x + 7, y + 19, 10, 3);
      rect(g, '#a56a4a', x + 11, y + 12, 2, 8);
      poly(g, '#b17f48', x, y, [[6,8],[9,4],[15,4],[18,8],[16,14],[8,14]]);
      rect(g, '#624733', x + 8, y + 8, 8, 5);
      rect(g, '#f2cd83', x + 10, y + 8, 4, 4);
      rect(g, '#fff0ab', x + 11, y + 8, 2, 3);
    } else if (tile.type === 'shelf') {
      rect(g, '#4c392c', x + 2, y + 4, 20, 17);
      rect(g, '#b88758', x + 3, y + 5, 18, 2);
      rect(g, '#bd9260', x + 3, y + 12, 18, 2);
      rect(g, '#d6ba85', x + 4, y + 9, 5, 3);
      rect(g, '#be9c67', x + 13, y + 8, 5, 4);
      rect(g, '#a9754d', x + 4, y + 15, 7, 4);
      rect(g, '#a9754d', x + 13, y + 15, 5, 4);
      rect(g, '#ceab76', x + 2, y + 5, 2, 17);
      rect(g, '#ceab76', x + 20, y + 5, 2, 17);
    } else if (tile.type === 'bed' || tile.type === 'hospitalBed') {
      const medical = tile.type === 'hospitalBed';
      rect(g, '#544338', x + 4, y + 20, 16, 3);
      rect(g, '#b88c5b', x + 4, y + 2, 15, 19);
      rect(g, '#e9dac0', x + 6, y + 4, 11, 5);
      rect(g, medical ? '#a0b9a4' : '#526f8b', x + 6, y + 10, 11, 9);
      rect(g, medical ? '#d6debf' : '#9fbbcc', x + 6, y + 10, 11, 2);
      if (medical) {
        rect(g, '#a2554c', x + 9, y + 14, 5, 1);
        rect(g, '#a2554c', x + 11, y + 12, 1, 5);
      } else rect(g, '#7799ad', x + 6, y + 16, 11, 1);
      rect(g, '#645445', x + 4, y + 1, 15, 2);
    } else if (tile.type === 'table') {
      rect(g, '#4f3a2a', x + 4, y + 13, 15, 5);
      rect(g, '#b68d62', x + 3, y + 5, 18, 9);
      rect(g, '#d2a778', x + 4, y + 5, 16, 2);
      rect(g, '#6e503a', x + 5, y + 18, 14, 4);
      rect(g, '#9a724c', x + 5, y + 18, 14, 2);
      rect(g, '#efe2b4', x + 6, y + 8, 4, 3);
      rect(g, '#efe2b4', x + 14, y + 8, 4, 3);
      rect(g, '#b5714d', x + 7, y + 9, 2, 1);
      rect(g, '#b5714d', x + 15, y + 9, 2, 1);
    }
  }
  function floorArt(g, x, y, index, type) {
    if (type === 'tileFloor') {
      rect(g, '#5c564d', x, y, T, T);
      for (let row = 0; row < T; row += 6) for (let col = 0; col < T; col += 6) {
        rect(g, (row + col) % 12 ? '#a28f76' : '#c3b499', x + col, y + row, 5, 5);
        rect(g, '#d2c3a9', x + col + 1, y + row, 3, 1);
      }
    } else if (type === 'stoneFloor') {
      rect(g, '#51564e', x, y, T, T);
      for (let row = 0; row < T; row += 8) for (let col = 0; col < T; col += 8) {
        rect(g, (row + col + index) % 3 === 0 ? '#929181' : '#797c70', x + col, y + row, 7, 7);
        rect(g, '#acac99', x + col + 1, y + row + 1, 4, 1);
      }
    } else for (let board = 0; board < T; board += 6) {
      rect(g, (board + index) % 4 === 0 ? '#a28660' : '#927852', x, y + board, T, 5);
      rect(g, '#6f573e', x, y + board + 5, T, 1);
      rect(g, '#b79970', x + (board * 3 + index) % 15, y + board + 1, 7, 1);
    }
  }
  const artTiles = {};
  function projectArt(g, x, y, type) {
    const tile = artTiles[type] ?? (artTiles[type] = { type, variant: 0, ready: 0 });
    if (Colony.floors.includes(type)) floorArt(g, x, y, 0, type);
    else {
      sprite(g, x, y, 0, tile, 0);
      const sides = Colony.walls.includes(type) ? { 0: tile, 2: tile } : {};
      furniture(g, tile, x, y, 1, sides, false);
    }
  }
  function buildThumb(type) {
    const canvas = document.createElement('canvas');
    canvas.className = 'build-art';
    canvas.width = 32; canvas.height = 34;
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    if (Object.hasOwn(Colony.roomTemplates, type)) {
      rect(g, '#b88a60', 2, 4, 28, 27);
      rect(g, '#5f4e3d', 5, 7, 22, 20);
      for (const [index, furniture] of Colony.roomTemplates[type].furniture.entries()) {
        g.save();
        g.translate(6 + 10 * index, 10);
        g.scale(.38, .55);
        projectArt(g, 0, 0, furniture);
        g.restore();
      }
      rect(g, '#dfb17a', 11, 26, 8, 5);
    } else {
      if (type === 'beacon') { g.translate(6, 15); g.scale(.8, .8); }
      else g.translate(4, 9);
      projectArt(g, 0, 0, type);
    }
    return canvas;
  }
  function planMark(g, x, y, type, color, connected = () => false) {
    g.strokeStyle = color;
    g.fillStyle = color;
    const outline = (dx, dy, w, h) => g.strokeRect(x + dx + .5, y + dy + .5, w, h);
    if (Colony.walls.includes(type)) {
      outline(7, 7, 9, 9);
      if (connected(-1)) g.fillRect(x, y + 11, 7, 2);
      if (connected(1)) g.fillRect(x + 17, y + 11, 7, 2);
      if (connected(-W)) g.fillRect(x + 11, y, 2, 7);
      if (connected(W)) g.fillRect(x + 11, y + 17, 2, 7);
    } else if (type === 'bed') {
      outline(6, 3, 11, 17); outline(8, 5, 7, 4);
    } else if (type === 'door') {
      outline(4, 8, 15, 7); g.fillRect(x + 15, y + 11, 2, 2);
    } else if (Colony.floors.includes(type)) {
      outline(4, 4, 15, 15);
      g.fillRect(x + 5, y + 9, 14, 1); g.fillRect(x + 5, y + 14, 14, 1);
    } else if (type === 'table') {
      outline(4, 6, 15, 7); outline(7, 16, 9, 2);
    } else if (type === 'stockpile') {
      outline(3, 5, 17, 13);
      g.fillRect(x + 7, y + 9, 10, 1); g.fillRect(x + 11, y + 13, 2, 4);
    } else if (type === 'clearArea') {
      g.beginPath(); g.moveTo(x + 7, y + 20); g.lineTo(x + 17, y + 6); g.stroke();
      rect(g, color, x + 11, y + 5, 8, 4);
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
  function neighboringPlans(tiles, pos, offset) {
    if ((offset === -1 && pos % W === 0) || (offset === 1 && pos % W === W - 1)) return false;
    const tile = tiles[pos + offset];
    const type = Colony.blueprint(tile) ?? tile?.type;
    return Colony.walls.includes(type) || type === 'door';
  }
  function landscape(s) {
    const snow = s.weather === 'cold';
    const key = s.seed + ':' + snow + ':' + s.tiles.map(t => t.type + (t.biome ?? '') + (t.floor ? t.floorKind ?? '=' : '') + (t.order || '') +
      (t.stockpile ? 'S' : '') + (t.afterCut || '') + (t.urgent ? '!' : '') + (t.delivered !== undefined ? '*' : '') +
      (s.tick >= t.ready ? '+' : '') + (s.tick < t.bareUntil ? '-' : '')).join('|');
    if (key === groundKey) return;
    groundKey = key;
    const indoors = s.tiles.some(tile => Colony.walls.includes(tile.type)) ? Colony.indoorTiles(s) : [];
    ctx.clearRect(-SIDE, -OVERHANG, ground.width, ground.height);
    s.tiles.forEach((tile, index) => {
      const x = index % W * T, y = Math.floor(index / W) * T;
      const variation = index * 199 + s.seed;
      terrain(ctx, x, y, variation, tile.variant, tile.type, snow, tile.biome);
      if (indoors[index]) rect(ctx, '#72614b', x, y, T, T);
      if (tile.floor) floorArt(ctx, x, y, index, tile.floorKind);
      else if (!indoors[index] && snow && ['grass', 'tree', 'rock', 'stump'].includes(tile.type)) groundSnow(ctx, x, y, variation);
      if (wet(tile.type)) {
        const left = index % W > 0 && wet(s.tiles[index - 1].type);
        const right = index % W < W - 1 && wet(s.tiles[index + 1].type);
        banks(ctx, x, y, left, right);
        if (['pond', 'fishing'].includes(tile.type)) {
          if (!s.tiles[index - W] || !wet(s.tiles[index - W].type)) rect(ctx, '#749177', x, y, T, 2);
          if (!s.tiles[index + W] || !wet(s.tiles[index + W].type)) rect(ctx, '#809378', x, y + 22, T, 2);
        }
        if (tile.type === 'bridge') {
          rect(ctx, '#524532', x, y + 6, T, 14);
          for (let dx = 0; dx < T; dx += 4) rect(ctx, '#9b7851', x + dx, y + 7, 3, 11);
          rect(ctx, '#b39667', x, y + 7, T, 1);
        } else if (tile.type === 'wreck') {
          poly(ctx, '#725d42', x, y, [[0,7],[10,7],[8,10],[9,12],[6,14],[8,17],[0,19]]);
          poly(ctx, '#a98054', x, y, [[13,16],[21,20],[20,22],[12,17]]);
          rect(ctx, '#839f90', x + 9, y + 7, 5, 1);
          rect(ctx, '#77998c', x + 13, y + 13, 6, 1);
        }
      } else if (!snow && ['meadow', 'heath'].includes(tile.biome) && tile.type === 'grass' && !tile.floor && !indoors[index]) {
        for (let n = 0; n < 4; n++) {
          const fx = x + Math.floor(noise(variation + n * 13) * 19);
          const fy = y + Math.floor(noise(variation + n * 19 + 2) * 18);
          rect(ctx, '#76904f', fx + 1, fy + 1, 1, 3);
          rect(ctx, tile.biome === 'heath' ? (n % 2 ? '#b8899c' : '#a27487') : (n % 2 ? '#e0bd67' : '#b9adab'), fx, fy, 3, 2);
        }
      } else if (!tile.floor && !indoors[index] && !snow && tile.type === 'grass' && tile.variant === 5 && !(s.tick < tile.bareUntil)) {
        rect(ctx, '#3e553b', x + 15, y + 15, 7, 4);
        rect(ctx, '#b89172', x + 16, y + 15, 2, 2);
        rect(ctx, '#c5a17a', x + 20, y + 17, 2, 1);
      }
      if (tile.stockpile) {
        rect(ctx, '#8dd6bd38', x + 1, y + 1, 22, 22);
        planMark(ctx, x, y, 'stockpile', '#b5e2ccad');
      }
    });
    s.tiles.forEach((tile, index) => {
      const x = index % W * T, y = Math.floor(index / W) * T;
      const behind = s.tiles[index - W];
      if (tile.type === 'tree' && behind && (Object.hasOwn(Colony.builds, behind.type) ||
          behind.type === 'damagedHut' || Colony.blueprint(behind))) ctx.globalAlpha = .58;
      sprite(ctx, x, y, index, tile, s.tick, snow);
      ctx.globalAlpha = 1;
      furniture(ctx, tile, x, y, index, s.tiles, snow && !indoors[index]);
      const blueprint = Colony.blueprint(tile);
      if (blueprint) {
        const color = blueprint === 'dismantle' ? '#f1a68c' : tile.delivered !== undefined ? '#edbe7b' : '#b2e5cd';
        rect(ctx, '#1e382ccf', x + 1, y + 1, T - 2, T - 2);
        planMark(ctx, x, y, blueprint, color, offset => neighboringPlans(s.tiles, index, offset));
        if (tile.urgent) { rect(ctx, '#f8bd73', x + 20, y + 2, 2, 5); rect(ctx, '#f8bd73', x + 20, y + 8, 2, 2); }
      } else if (tile.order) {
        ctx.strokeStyle = '#f2c689'; ctx.setLineDash([3, 2]);
        ctx.strokeRect(x + 2.5, y + 3.5, 19, 17);
        ctx.setLineDash([]);
        if (tile.order !== 'wood') {
          rect(ctx, '#c8a374', x + 6, y + 9, 12, 2);
          rect(ctx, '#917047', x + 8, y + 13, 11, 2);
        }
      }
    });
  }
  const hair = ['#513b31','#735138','#493b33','#55544a','#4f302b'];
  function person(g, c, x, y, frame, face = false) {
    const skin = ['#d9a57a','#ca9d74','#d8b390','#c39772','#ba8b6d'][c.id];
    const coat = c.color;
    const swing = frame % 2;
    if (face) {
      rect(g, '#30382e', 0, 0, 24, 26);
      rect(g, '#44493a', 2, 2, 20, 22);
      rect(g, coat, 4, 19, 16, 7);
      rect(g, '#33352b', 7, 17, 10, 4);
      rect(g, skin, 7, 6, 11, 12);
      rect(g, hair[c.id], 6, 5, 12, 5);
      rect(g, hair[c.id], 6, 9, 2, c.id % 2 ? 4 : 9);
      if (c.id === 2) rect(g, '#778f7b', 6, 6, 13, 2);
      if (c.id === 3) rect(g, '#686356', 9, 15, 9, 3);
      rect(g, '#382d25', 10, 12, 1, 1); rect(g, '#382d25', 15, 12, 1, 1);
      rect(g, '#a76d54', 12, 15, 3, 1);
    } else {
      rect(g, '#30372c', x - 5, y + 2, 11, 3);
      rect(g, '#302f25', x - 3, y + swing, 2, 4);
      rect(g, '#39342a', x + 2, y + (1 - swing), 2, 4);
      rect(g, '#34342b', x - 5, y - 7, 10, 8);
      rect(g, coat, x - 4, y - 7, 8, 7);
      rect(g, '#253329', x - 4, y - 13, 8, 7);
      rect(g, skin, x - 3, y - 12, 6, 5);
      rect(g, hair[c.id], x - 3, y - 13, 6, 2);
      rect(g, '#40382e', x + 1, y - 10, 1, 1);
    }
  }
  function portrait(c) {
    const canvas = document.createElement('canvas');
    canvas.width = 24; canvas.height = 26; canvas.className = 'portrait';
    canvas.setAttribute('aria-hidden', 'true');
    person(canvas.getContext('2d'), c, 0, 0, 0, true);
    return canvas;
  }
  const perkScenes = {
    grain: [['log', 4, 4], ['star', -11, -10]],
    doubleStrike: [['axe', -11, -8], ['axe', 10, 8]],
    axeCrit: [['log', 9, 10], ['axe', -7, -7], ['star', 15, -12]],
    cleave: [['pine', 9, -5], ['axe', -9, 8], ['star', 17, 12]],
    timberCache: [['log', -7, 1], ['log', 9, 10], ['log', 10, -11]],
    basket: [['leaf', -8, -10], ['leaf', 8, -9], ['satchel', 0, 8]],
    double: [['leaf', -9, 3], ['leaf', 9, -3], ['star', -15, -13]],
    rowHarvest: [['crop', 0, 7], ['leaf', -11, -5], ['leaf', 11, -10]],
    frugal: [['beam', -6, 8], ['beam', 8, -4], ['star', -13, -10]],
    frame: [['house', 0, 4], ['star', 14, -11]],
    brace: [['house', 7, 7], ['hammer', -8, -9]],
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
    wood: ['#3b281e', '#e9a972'], farm: ['#29321f', '#c5d585'], build: ['#362b21', '#e6bc84'],
    heal: ['#1c3430', '#b5e5c5'], cook: ['#3c2a22', '#ffd094'], forage: ['#273625', '#c0cda0'],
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
    star: [['#fae4a6', [[0,-8],[2,-2],[8,0],[2,2],[0,8],[-2,2],[-8,0],[-2,-2]]]]
  };
  function perkIllustration(perk, rarity) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.className = 'perk-art';
    canvas.setAttribute('aria-hidden', 'true');
    const g = canvas.getContext('2d');
    const [shade, color] = perkColors[perk.job ?? rarity];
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
    const labels = [];
    for (const site of Colony.mapSites(state)) {
      const pos = Colony.landmarkPosition(site);
      const x = view.x + (pos % W * T + 12) * view.scale;
      const y = view.y + (Math.floor(pos / W) * T + 12) * view.scale;
      if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) continue;
      const width = site.name.length * 6 + 13;
      const left = Math.max(4, Math.min(canvas.width - width - 4, x - width / 2));
      const offsets = site.pos === undefined ? [site.id === 'ruin' ? 8 : -25] : [-25, 8, -47, 30];
      const top = offsets.map(offset => y + offset).find(candidate => labels.every(label =>
        left + width + 4 <= label.x || left >= label.x + label.width + 4 ||
        candidate + 22 <= label.y || candidate >= label.y + 23));
      if (top !== undefined) labels.push({ pos, name: site.name, x: left, y: top, width, height: 19 });
    }
    return labels;
  }
  function drawAnimal(g, animal, x, y, timestamp) {
    const { kind } = animal;
    const step = animal.from === animal.pos ? 0 : Math.floor(timestamp / 95) % 2;
    const face = animal.from === animal.pos || animal.pos % W >= animal.from % W ? 1 : -1;
    g.save();
    g.translate(x, y);
    g.scale(face, 1);
    rect(g, '#26332870', -8, 2, 16, 3);
    if (kind === 'boar') {
      rect(g, '#47352b', -6, -1, 3, 5 + step);
      rect(g, '#47352b', 3, -1, 3, 6 - step);
      poly(g, '#50352e', 0, 0, [[-10,-2],[-10,-10],[-6,-13],[3,-13],[10,-7],[12,-3],[10,1],[-7,2]]);
      poly(g, '#845d42', 0, 0, [[-9,-7],[-7,-11],[3,-11],[7,-7],[4,-3],[-7,-2]]);
      rect(g, '#3e2d29', 2, -14, 3, 6);
      rect(g, '#cca17b', 8, -6, 5, 4);
      rect(g, '#f3dcb0', 9, -3, 2, 3);
      rect(g, '#ffdc9a', 5, -7, 1, 1);
    } else if (kind === 'rabbit') {
      rect(g, '#705b4f', -5, -4, 9, 6);
      rect(g, '#b9987a', -4, -5, 7, 5);
      rect(g, '#b9987a', 2, -7, 4, 5);
      rect(g, '#ddc2a1', 2, -11, 2, 5);
      rect(g, '#3a332d', 4, -6, 1, 1);
      rect(g, '#deccae', -6, -4, 2, 2);
    } else {
      const deer = kind === 'deer';
      const fur = deer ? '#b98459' : '#dfd5b4';
      const dark = deer ? '#5a4937' : '#625847';
      rect(g, dark, -6, -1, 2, 5 + step);
      rect(g, dark, 3, -1, 2, 6 - step);
      rect(g, fur, -8, -6, 14, 7);
      rect(g, deer ? '#e1b587' : '#f4e7c4', -6, -6, 10, 2);
      rect(g, fur, 3, -12, 5, 9);
      rect(g, fur, 6, -11, 5, 4);
      rect(g, dark, 8, -10, 1, 1);
      rect(g, dark, 4, -15, 2, 4);
      if (deer) {
        rect(g, dark, 2, -17, 2, 4);
        rect(g, dark, 6, -17, 2, 4);
        rect(g, '#e7c9a1', -3, -3, 2, 1);
      } else rect(g, dark, 9, -7, 1, 3);
    }
    g.restore();
    if (kind === 'boar' && (animal.order || animal.hp !== undefined)) {
      rect(g, '#302a24', x - 8, y - 19, 17, 4);
      rect(g, '#dcb16f', x - 7, y - 18, Math.ceil(15 * Colony.animalHP(animal) / Colony.species.boar.hp), 2);
    } else if (animal.order) {
      poly(g, '#323d30', x, y, [[-5,-18],[0,-23],[5,-18],[0,-13]]);
      poly(g, animal.order === 'hunt' ? '#ffad85' : '#f4d889', x, y, [[-3,-18],[0,-21],[3,-18],[0,-15]]);
    }
  }
  const sparks = { hit: '#f1c591', doubleHit: '#f2d18c', crit: '#ffad69', fell: '#ffe1a0', bonus: '#ffd483',
    wood: '#bd9466', bowl: '#fff0bc', twoBowls: '#ffdc9d', ingredient: '#f5ca9d', aroma: '#efb18e',
    harvest: '#cde48e', hammer: '#e8be89', heal: '#b4e9cd', delivery: '#b3e4bb',
    windup: '#ffd290', meleeHit: '#fff3bf', counter: '#ff957e' };
  function drawCargo(g, item, x, y) {
    const color = ({ food: '#c48070', wood: '#bd8a57', copperOre: '#ba8468', ironOre: '#a8a9a2' })[item.key] ?? '#abb297';
    rect(g, '#382f27', x - 5, y - 4, 11, 7);
    rect(g, color, x - 4, y - 3, 9, 4);
    rect(g, '#e6c7a0', x - 2, y - 4, 5, 1);
    rect(g, '#705748', x - 1, y - 3, 2, 5);
    if (item.urgent) rect(g, '#f7d58e', x + 4, y - 7, 2, 3);
  }
  function recoil(actor, pos, kind, effects, timestamp, reduced) {
    if (reduced || !effects.length) return [0, 0];
    const impact = effects.find(event => event.actor === actor && event.pos === pos && event.kind === kind && timestamp - event.start < 200);
    if (!impact?.also?.length) return [0, 0];
    const origin = impact.also[0];
    const power = (1 - (timestamp - impact.start) / 200) * (kind === 'windup' ? 3 : 5);
    return [Math.sign(pos % W - origin % W) * power, Math.sign(Math.floor(pos / W) - Math.floor(origin / W)) * power];
  }
  function drawWorkEffect(g, event, timestamp, reduced) {
    const { kind, pos, also, start } = event;
    const age = timestamp - start;
    const x = pos % W * T + 12, y = Math.floor(pos / W) * T + 11;
    const color = sparks[kind];
    g.save();
    const combat = ['windup', 'meleeHit', 'counter'].includes(kind);
    if (combat && age < 280) {
      const t = age / 280;
      const origin = also[0];
      const angle = Math.atan2(Math.floor(pos / W) - Math.floor(origin / W), pos % W - origin % W);
      g.globalAlpha = 1 - t;
      g.strokeStyle = color;
      g.lineWidth = kind === 'windup' ? 1.5 : 3;
      g.beginPath(); g.arc(x, y, kind === 'counter' ? 8 : 11, angle - .9, angle + .9); g.stroke();
      if (kind !== 'windup') {
        rect(g, color, x - 2, y - 5, 4, 10);
        rect(g, color, x - 5, y - 2, 10, 4);
      }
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
      g.fillStyle = sparks[event.kind];
      g.fillText(event.label, anchor, y);
    }
    g.restore();
  }
  function render(canvas, s, view, timestamp, blend, selected, target, placing, draft = [], validDraft = [], effects = [],
    reduced = false, roomDraft = null) {
    forest(s);
    landscape(s);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    rect(g, '#27362d', 0, 0, canvas.width, canvas.height);
    g.save();
    g.translate(Math.round(view.x), Math.round(view.y));
    g.scale(view.scale, view.scale);
    g.drawImage(surroundings, -MARGIN, -MARGIN);
    g.drawImage(ground, -SIDE, -OVERHANG);
    const hour = ((s.tick % DAY + 12 + blend) % DAY) / 2;
    const daylight = Math.max(0, Math.min(1, (hour - 5) / 3, (23 - hour) / 4));
    const fx = Colony.home % W * T + 12, fy = Math.floor(Colony.home / W) * T + 12;
    const flicker = Math.floor(timestamp / 125) % 4;
    if (s.tick > 4 && daylight < 1) {
      rect(g, `rgba(18, 35, 55, ${.48 * (1 - daylight)})`, -MARGIN, -MARGIN, surroundings.width, surroundings.height);
    }
    const embers = s.weather === 'cold' && !s.fuel && (hour >= 23 || hour < 6);
    const radius = embers ? 12 : Math.round(29 + (1 - daylight) * 14) + flicker;
    const glow = g.createRadialGradient(fx, fy, 1, fx, fy, radius);
    glow.addColorStop(0, embers ? '#edab5a50' : '#ffc76d89'); glow.addColorStop(1, '#ff9d4800');
    g.fillStyle = glow; g.fillRect(fx - radius, fy - radius, radius * 2, radius * 2);
    poly(g, '#e58143', fx, fy, [[-3,3],[-4,-1],[-1,-4],[0,embers ? -3 : -8-flicker],[3,-3],[4,1],[3,4]]);
    poly(g, '#ffce73', fx, fy, [[-1,3],[-1,-1],[1,embers ? -2 : -5],[2,-1],[2,3]]);
    if (!embers) {
      for (let i = 0; i < 4; i++) {
        const rise = (Math.floor(timestamp / 100) + i * 7) % 28;
        rect(g, rise < 11 ? '#eab977' : '#d6d4b650',
          fx + Math.round(rise / 4) - 2 + i % 2, fy - 10 - rise, 1 + Number(rise > 14), 1 + Number(rise > 14));
      }
    }
    beam(g, s, timestamp);
    if (target !== null) {
      const tx = (target % W) * T, ty = Math.floor(target / W) * T;
      g.strokeStyle = '#e7bd88'; g.strokeRect(tx + .5, ty + .5, T - 1, T - 1);
    }
    if (placing) {
      g.strokeStyle = '#ead5a733';
      for (let x = 0; x <= WIDTH; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HEIGHT); g.stroke(); }
      for (let y = 0; y <= HEIGHT; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(WIDTH, y); g.stroke(); }
      const validCells = new Set(validDraft);
      const furniture = roomDraft?.length ? new Map(roomDraft.map(item => [item.pos, item.type])) : null;
      for (const pos of draft) {
        const valid = validCells.has(pos);
        const x = pos % W * T, y = Math.floor(pos / W) * T;
        rect(g, valid ? '#9fe4ba60' : '#df745e66', x + 1, y + 1, T - 2, T - 2);
        planMark(g, x, y, valid ? furniture?.get(pos) ?? placing : 'cancel', valid ? '#d9ffe3' : '#ffbcaa',
          offset => (furniture ? ['wall', 'door'].includes(furniture.get(pos + offset)) : validCells.has(pos + offset)) ||
            neighboringPlans(s.tiles, pos, offset));
      }
    }
    trailMarks(g, s);
    for (const site of Colony.mapSites(s)) {
      const pos = Colony.landmarkPosition(site);
      const x = pos % W * T + 18, y = Math.floor(pos / W) * T + 4;
      poly(g, '#243c35', x, y, [[0,-5],[5,0],[0,5],[-5,0]]);
      poly(g, ['pond', 'spring'].includes(site.id) ? '#a4c5b6' : '#e5c17c', x, y, [[0,-3],[3,0],[0,3],[-3,0]]);
    }
    for (const [pos, tile] of s.tiles.entries()) {
      if (!reduced && ['water', 'pond', 'fishing'].includes(tile.type) && pos % 3 === 0) {
        const x = pos % W * T, y = Math.floor(pos / W) * T;
        const shimmer = (Math.floor(timestamp / 260) + pos * 3) % 12;
        rect(g, '#afe0cf30', x + 5 + shimmer, y + 5 + pos % 11, 3 + pos % 4, 1);
      }
      if (tile.type === 'lamp' && daylight < .93) {
        const lx = pos % W * T + 12, ly = Math.floor(pos / W) * T + 10;
        const light = g.createRadialGradient(lx, ly, 2, lx, ly, 31);
        light.addColorStop(0, `rgba(255, 197, 110, ${.64 * (1 - daylight)})`);
        light.addColorStop(1, '#ffab5600');
        rect(g, light, lx - 31, ly - 31, 62, 62);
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
    const animals = Colony.activeAnimals(s);
    for (const pile of s.piles) drawCargo(g, pile, pile.pos % W * T + 12, Math.floor(pile.pos / W) * T + 17);
    for (const animal of animals) {
      const [dx, dy] = animal.kind === 'boar' ? recoil(animal.id, animal.pos, 'meleeHit', effects, timestamp, reduced) : [0, 0];
      const x = Math.round(((animal.from % W) * (1 - blend) + animal.pos % W * blend) * T + 12 + dx);
      const y = Math.round((Math.floor(animal.from / W) * (1 - blend) + Math.floor(animal.pos / W) * blend) * T + 15 + dy);
      if (animal.pen === undefined) drawAnimal(g, animal, x, y, timestamp);
      else {
        const first = animals.find(other => other.pen === animal.pen) === animal;
        g.save(); g.translate(x + (first ? -4 : 5), y - (first ? 1 : 4)); g.scale(.55, .55);
        drawAnimal(g, animal, 0, 0, timestamp);
        g.restore();
      }
    }
    for (const c of Colony.campCrew(s).sort((a, b) => a.pos - b.pos)) {
      const [rx, ry] = recoil(c.id, c.pos, 'counter', effects, timestamp, reduced);
      const [wx, wy] = c.task?.job === 'hunt' ? recoil(c.id, c.pos, 'windup', effects, timestamp, reduced) : [0, 0];
      const x = Math.round(((c.from % W) * (1 - blend) + (c.pos % W) * blend) * T + 12 + rx + wx);
      const y = Math.round((Math.floor(c.from / W) * (1 - blend) + Math.floor(c.pos / W) * blend) * T + 15 + ry + wy);
      if (c.id === selected) {
        g.strokeStyle = '#f7c481'; g.beginPath(); g.ellipse(x, y + 3, 8, 4, 0, 0, Math.PI * 2); g.stroke();
      }
      person(g, c, x, y, c.pos === c.from ? 0 : Math.floor(timestamp / 90));
      if (c.carry) drawCargo(g, c.carry, x + 4, y - 2);
      if (c.sick) { rect(g, '#773f39', x + 2, y - 15, 7, 7); rect(g, '#f2b59a', x + 5, y - 14, 1, 5); rect(g, '#f2b59a', x + 3, y - 12, 5, 1); }
    }
    if (s.weather === 'fog' || s.weather === 'cold') {
      rect(g, s.weather === 'fog' ? '#b4bbb728' : '#819bb12c', -MARGIN, -MARGIN, surroundings.width, surroundings.height);
    }
    for (const event of effects) drawWorkEffect(g, event, timestamp, reduced);
    g.restore();
    if (!placing) for (const label of siteLabels(canvas, view, s)) {
      rect(g, '#1d2a23eb', label.x, label.y, label.width, label.height);
      g.fillStyle = '#ebcf94';
      g.font = 'bold 10px system-ui';
      g.textAlign = 'center';
      g.fillText(label.name, label.x + label.width / 2, label.y + 13, label.width - 7);
    }
    if (s.weather === 'rain' || s.weather === 'cold') {
      const rain = s.weather === 'rain';
      const count = Math.min(rain ? 70 : 36, Math.round(canvas.width * canvas.height / (rain ? 6400 : 11000)));
      for (let i = 0; i < count; i++) {
        const x = (noise(i * 7) * canvas.width + timestamp / (rain ? 50 : 100)) % canvas.width;
        const y = (noise(i * 13) * canvas.height + timestamp / (rain ? 7 : 36)) % canvas.height;
        rect(g, rain ? '#a9c5be77' : '#d1dadf8e', x | 0, y | 0, 1 + Number(!rain && i % 3 === 0), rain ? 5 : 2);
      }
    }
    drawEffectLabels(g, canvas, view, effects, timestamp, reduced);
  }
  const icons = {
    stockpile:'M4 4h16v16H4zM4 10h16m-9 0v10m-1-12h4',
    mark:'M12 2c.7 4.3-4 5.8-3 10.2 1.4-.8 2.3-1.8 2.8-3.3 1.3 3 4.4 4 4.4 7.4A4.5 4.5 0 0 1 12 21c-3.7 0-6.5-2.7-6.5-6.2C5.5 9.2 10.6 8 12 2Z M3 21h18',
    settings:'M4 7h16M4 12h16M4 17h16M8 4v6m8-1v6m-6-1v6',
    wood:'M4 14l8-9c3-3 8 2 6 5l-8 9M4 14c-3 3 2 8 6 5 2-2-2-7-6-5Z M6 16l1 1m5-7 2 2m1-5 2 2',
    food:'M12 21V5m0 9c-5 0-7-3-7-6 4 0 7 2 7 6Zm0 3c5 0 7-3 7-6-4 0-7 2-7 6Zm0-7c4 0 6-3 6-6-4 0-6 2-6 6Z',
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
  window.ColonyArt = { render, portrait, perkIllustration, icon, siteLabels, buildThumb, T, WIDTH, HEIGHT, MARGIN };
})();
