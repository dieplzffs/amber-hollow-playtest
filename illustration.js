// World-space paint for the illustrated atlas. Nothing here consumes simulation randomness.
window.ColonyIllustration = (() => {
  'use strict';
  const T = 24;
  function sample(seed) {
    let v = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  }
  function line(g, path, color, width = .65) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineJoin = g.lineCap = 'round';
    g.stroke(path);
  }
  function paint(g, path, color, edge, width) {
    g.fillStyle = color;
    g.fill(path);
    if (edge) line(g, path, edge, width);
  }
  function oval(g, x, y, rx, ry, color, angle = 0) {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    g.fill();
  }
  function ramp(g, x, y, w, h, ...stops) {
    const grad = g.createLinearGradient(x, y, x + w, y + h);
    stops.forEach((color, i) => grad.addColorStop(i / (stops.length - 1), color));
    return grad;
  }

  // A seamless repeat at double resolution keeps individual brush tips sharp on a phone.
  function paper(size, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * 2;
    const g = canvas.getContext('2d');
    g.scale(2, 2);
    draw(g, (x, y, radius, stroke) => {
      for (let u = x > size - radius ? -size : 0; u <= (x < radius ? size : 0); u += size) {
        for (let v = y > size - radius ? -size : 0; v <= (y < radius ? size : 0); v += size) {
          stroke(x + u, y + v);
        }
      }
    });
    const pattern = g.createPattern(canvas, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(.5));
    return pattern;
  }
  const pasture = paper(336, (g, wrap) => {
    // Broken brush ends let the underlying biome wash show through. Cluster
    // the short strokes along the same sweep instead of filling every tile.
    const sweep = new Path2D('M-16 1Q-12-3-3-4L-6-5Q4-6 15-3L11-2 17-.8 10 1 11 2Q5 4-6 4L-3 3-14 3-10 1Z');
    const tips = new Path2D('M-11 0-5-1-8 .5ZM-4-2 4-2 0-.8ZM2 2Q7-.5 11 0L7 1Z');
    for (let i = 0; i < 370; i++) {
      const k = 219 * i, r = 6 + 23 * sample(k + 17);
      wrap(sample(k + 1) * 336, sample(k + 2) * 336, r + 3, (x, y) => {
        const sun = sample(k + 5) > .43;
        g.save();
        g.translate(x, y); g.rotate(sample(k + 44) * .58 - .47);
        g.scale(r / 17, (.52 + sample(k + 12)) * r / 15);
        paint(g, sweep, sun ? '#ffe98d13' : '#094e5518');
        paint(g, tips, sun ? '#ffe59124' : '#083f4820');
        g.restore();
      });
    }
    const blades = new Path2D('M-3 .5Q-4-1-5-2Q-2-2-1 0L-1-3.8Q.4-3 1-.2Q3-3.8 5-4L2 .3 4.6-.4Q2 1.8-3 .5Z');
    const glints = new Path2D('M-4-1.6-2-.9-.8 .5ZM-.8-3.3.2-.8.5.3ZM1.2-.4Q3-3.5 4.8-3.7L2-.4Z');
    for (let i = 0; i < 216; i++) {
      const k = i * 41, scale = .38 + .67 * sample(k + 6);
      wrap(sample(k + 19) * 336, sample(k + 33) * 336, 11, (x, y) => {
        g.save(); g.translate(x, y); g.scale(i % 3 ? scale : -scale, scale);
        oval(g, .7, .83, 4.6, 1.12, '#18474448', -.11);
        paint(g, blades, '#275e4894');
        g.translate(-.28, -.8);
        paint(g, blades, i % 4 ? '#b5d46fa0' : '#7fc47fa6');
        paint(g, glints, i % 4 ? '#fff29bae' : '#c7ed99a6');
        oval(g, -6.4, .44, 1.86, .62, '#f8e69670', -.45);
        oval(g, 6.7, -1.32, 1.3, .61, '#265d4566', -.43);
        g.restore();
      });
    }
  });
  const skylight = paper(240, (g, wrap) => {
    const refraction = new Path2D('M-12 0Q-5-2 2-1L9-1.5 6-.4 12-.2 4 .7-2 .4-9 1-5 .3Z');
    for (let i = 0; i < 146; i++) {
      const k = i * 47, r = .3 + sample(k + 5);
      wrap(sample(k + 1) * 240, sample(k + 2) * 240, 16, (x, y) => {
        g.save(); g.translate(x, y); g.scale(r, .65 + sample(k + 3) * 1.22);
        g.rotate(sample(k + 4) * .22 - .17);
        paint(g, refraction, i % 2 ? '#92fbe14a' : '#0c385d45');
        if (i % 4 === 0) {
          oval(g, -1, -.9, 4.1, .41, '#d6ffefb5');
          oval(g, 4, 1.2, 1.8, .38, '#b5efec95');
        }
        g.restore();
      });
    }
  });
  // March between tile centres. Each edge has one shared midpoint, including at a chunk boundary.
  // Winding runs clockwise for all filled quadrants. Diagonal ponds stay separate.
  function waterPatch(fill, bank, x, y, mask) {
    const points = [[x,y],[x+T,y],[x+T,y+T],[x,y+T]];
    const mid = [[x+12,y],[x+T,y+12],[x+12,y+T],[x,y+12]];
    for (let start = 0; start < 4; start++) {
      if (!(mask & 1 << start) || (mask & 1 << ((start + 3) % 4))) continue;
      let end = start;
      const a = mid[(start + 3) % 4];
      fill.moveTo(...a);
      while (mask & (1 << (end % 4))) { fill.lineTo(...points[end % 4]); end++; }
      const b = mid[(end + 3) % 4];
      fill.lineTo(...b);
      bank.moveTo(...b);
      const n = end - start;
      const bend = n === 2 ? (sample(x * 47 + y) - .5) * 8 : 0;
      const cx = x + 12 + bend, cy = y + 12 - bend;
      fill.quadraticCurveTo(cx, cy, ...a);
      bank.quadraticCurveTo(cx, cy, ...a);
      fill.closePath();
    }
  }
  function river(g, tiles, indices, width, wet, snow, texture, reflect) {
    const fill = new Path2D(), bank = new Path2D(), accents = [];
    const top = Math.floor(indices[0] / width), left = indices[0] % width;
    const rows = tiles.length / width;
    const water = (x, y) => wet(tiles[Math.min(rows-1, Math.max(0, y)) * width + Math.max(0, Math.min(width-1, x))]);
    const depth = snow ? '#326d91' : '#175e80';
    let any = false;
    for (let j = top - 1; j <= Math.floor(indices.at(-1) / width); j++) {
      for (let i = left - 1; i <= indices.at(-1) % width; i++) {
        const mask = +water(i,j) | water(i+1,j) << 1 | water(i+1,j+1) << 2 | water(i,j+1) << 3;
        if (!mask) continue;
        any = true;
        const x = i * T + 12, y = j * T + 12;
        if (mask === 15) fill.rect(x, y, T, T);
        else {
          waterPatch(fill, bank, x, y, mask);
          const k = j * width + i;
          if (sample(k) < .51) accents.push([x, y, mask, k]);
        }
      }
    }
    if (!any) return;
    g.save();
    line(g, bank, snow ? '#dfeef2' : '#2d633f6b', 12);
    line(g, bank, snow ? '#f5fbf4' : '#e1bb70', 7.6);
    line(g, bank, snow ? '#8aadc8' : '#825034', 4.6);
    g.clip(fill);
    paint(g, fill, depth);
    // Broad shallows, with a deeper cast shadow just below the raised bank.
    for (let i=0; i<10; i++) {
      const tint = i<4 ? '#17bed31e' : i<8 ? '#27e6ca22' : snow ? '#c2f4ff44' : '#bcf6ad37';
      line(g,bank,tint,32-i*2.9);
    }
    paint(g, fill, texture);
    g.save();
    g.translate(1,2.4);
    line(g,bank,'#143a524d',5.4);
    g.restore();
    g.save();
    g.globalAlpha = .38;
    for (const pos of indices) {
      if (tiles[pos].type !== 'tree') continue;
      const col = pos % width, row = Math.floor(pos / width);
      if (water(col,row+1) || water(col-1,row+1) || water(col+1,row+1)) {
        g.save();
        g.transform(.95,0,.12,-.66,col*T+12,row*T+21);
        reflect(g, pos);
        g.restore();
      }
    }
    g.restore();
    for (const [x,y,mask,k] of accents) {
      // Place shoals in one of the submerged quadrants, inside the bank clip.
      const q = [0,1,2,3].find(i => mask & (1 << i));
      const a = x + [2,22,22,2][q], b = y + [2,2,22,22][q];
      if (!snow && sample(k+9)<.23) {
        for (let i=0; i<3; i++) {
          const px=a+i*3.9-4, py=b-3*(i%2), r=2.1+sample(k+i)*1.6;
          oval(g,px,py+1,r+.7,r*.67,'#123b4eb3');
          oval(g,px,py,r,r*.62,'#1b6350');
          oval(g,px-.4,py-.53,r*.85,r*.49,i===1?'#8fbd4c':'#76b961');
          oval(g,px-.9,py-1.25,r*.56,.42,'#e1e77d',-.23);
        }
        for (let i=-1; i<=1; i++) oval(g,a+i*1.42,b-4.7,1.02,1.95,i?'#ffced2':'#fff9e2',i*.85);
        oval(g,a,b-4.1,1.1,.73,'#ffac34');
      } else {
        for (let i=0; i<7; i++) {
          const px=a+sample(k+i)*14-7, py=b+sample(k+19+i)*14-7;
          oval(g,px,py,1.53,.81,'#10545052');
          oval(g,px-.4,py-.76,1.1,.46,'#b7eed458');
        }
      }
    }
    paint(g, fill, skylight);
    line(g,bank,'#18394a9e',2.4);
    g.translate(0,-1);
    g.setLineDash([4.1,2.2,1.5,4.3,7,5]);
    line(g,bank,'#faffd9cd',1.15);
    g.restore();
    for (const [x, y, mask, k] of accents) {
      const side = [0,1,2,3].find(i => (mask & 1 << i) && !(mask & 1 << ((i + 1) % 4)));
      const px = x + [12,24,12,0][side], py = y + [0,12,24,12][side];
      for (let i=0; i<3; i++) {
        const u = px + (i-1) * (side%2 ? 3.8 : 1.3), v = py + (i-1) * (side%2 ? 1.3 : 3.8);
        const r = i===1 ? 2.8 : 1 + 1.2 * sample(k+29+i);
        oval(g,u+.55,v+1.1,r+.5,r*.61,'#183a4299');
        oval(g,u,v,r,r*.69,'#736069');
        oval(g,u-.3,v-.62,r*.86,r*.46,snow?'#e0eff3':i===1?'#efce90':'#cfa066');
      }
      if (snow || sample(k + 83) > .52) continue;
      g.save(); g.translate(px,py);
      g.scale(sample(k + 1) > .5 ? 1 : -1, .66 + sample(k + 2) * .58);
      paint(g, reeds, '#41734c', '#284e3f');
      line(g, reedTips, '#d6d86c', .86);
      oval(g, 1, -6.9, .97, 2.09, '#713721', .19);
      oval(g, .72, -7.46, .52, 1.25, '#ec9643', .19);
      g.restore();
    }
  }
  const reeds = new Path2D('M-2 1Q-4-3-5-3L-2-2-3-7Q-.6-4 0-1L1-7V-2L4-5 2 1Z');
  const reedTips = new Path2D('M-2 .2-3-3M0-1 1-6M2 0 3-3');

  // Summer and winter share silhouettes and the same direction of light.
  const treeColors = {
    maple: ['#542f47','#bb412e','#ff8d29','#ffea84'],
    birch: ['#23554b','#709336','#d7d53b','#fff7a4'],
    alder: ['#15444c','#217a4f','#96c93c','#edf47a'],
    willow: ['#144253','#208470','#77c669','#f4e589'],
    pine: ['#123447','#16665c','#4ba26d','#cae675'],
    spruce: ['#1b2f48','#235776','#459e9d','#a9e3ac'],
    youngFir: ['#153c46','#32744e','#85b349','#ebec7b'],
    snow: ['#263e59','#437489','#abcedf','#fffde8']
  };
  // Paint the outer contour once. Branches inside the crown share shadow colours.
  const sprays = [
    new Path2D('M-8 0L-6-2-7-2Q-6-5-3-4L-3-5Q0-8 3-5L5-5 5-4 8-2 7-1 8 1 5 1Q4 4 1 3L0 4-2 3-5 4-5 2-8 2Z'),
    new Path2D('M-7 0Q-9-3-5-4L-6-5-3-5Q1-8 3-5Q6-6 6-3Q9-1 7 1L8 2 4 2Q2 5-1 3Q-3 5-5 2Q-9 2-7 0Z')
  ];
  const mapleSpray = new Path2D('M-8 1-6-2-7-4-4-4-3-6-1-5 1-7 3-4 6-5 5-3 8-2 7 0 8 2 4 2 4 4 1 3-1 5-3 3-6 4-5 1Z');
  const lace = new Path2D('M-7 0Q-6-3-4-3L-4-4-2-4Q0-7 3-4L5-4 6-2 2-3 2-1 0-2-2 0-2-2-5 1-5-1Z');
  const leafGlints = new Path2D('M-5-1Q-5-3-3-3Q-3-1-5-1ZM-2.8-3Q-1.7-5 .3-4.6Q-.2-3-2.8-3ZM-3.1-.1Q-.9-2 .6-.8Q-.8.6-3.1-.1Z');
  const frond = new Path2D('M0-2Q-4 3-2 10L-.6 7 0 13Q3 10 2 4L3 6Q3 1 1-2Z');
  const frondEdge = new Path2D('M-1.8 7Q-2.4 1 0 0L-.5 4 1 2 .3 9-.4 5Z');
  // A single outline holds the crown together even for a two-pixel branch tip.
  const pineBough = new Path2D('M0-12 Q-2-8-6-6 L-4.1-6 Q-5-4-10-2 L-7.3-2 Q-9.4.4-12 1 Q-10 2.5-6.1 2 L-7 3.2 Q-3.1 3.7-1 2 L.4 4.1 Q3 3.2 4.4 2 L4 3 Q9 3.3 12 1 Q9 0 7.4-2 L9-1.6 Q5.1-4.4 4.4-6 L6-5.8 Q1.6-8 0-12Z');
  const needles = new Path2D('M0-11Q-2-6-6-5L-4.8-5Q-6.3-3.4-9.7-2L-6.4-2.4-8 .4-4.1-1.2-5 1-1.7-.9-.4 1.6 1-1.6 4.7.7 3.1-2 7.8-.3 5.2-3.2 6.4-2.9Q1.5-6 0-11Z');
  const boughSun = new Path2D('M-.4-10Q-2.8-6-5-5.2L-3.4-5.5-7.3-3-4.4-3.6-6.5-1.3-3.2-2.6-3.5-1-1.5-3.8-.2-2.4-.7-5.1 1-4.1Z');
  const boughShade = new Path2D('M0-10Q1-6 5-4L3.8-4 8.7-.8 7-.6 10 1.5 6 1 5 1.9 1.4.8 2.7.2 1-3.2 2-2.5Z');
  function evergreen(g, kind, snow, variant, k, rim, dark, green, sun) {
    const small = kind === 'youngFir', narrow = kind === 'spruce';
    const levels = small ? 3 : narrow ? 5 : 4, profile = new Path2D(), rows = [];
    for (let i=0; i<levels; i++) {
      const t = i/(levels-1), seed=k+57*i;
      const scale = (narrow ? .89 : small ? .95 : 1.12) - (narrow ? .43 : .51)*t;
      const m = new DOMMatrix().translate((sample(seed)-.5)*2.1, -8.8-t*(small?12:narrow?18.5:16.5))
        .rotate((sample(seed+1)-.5)*12).scale(scale+.08*sample(seed+2),.9+.08*sample(seed+3));
      profile.addPath(pineBough,m);
      rows.push(m);
    }
    line(g, profile, '#152f35', 2);
    paint(g, profile, rim);
    for (const [i,m] of rows.entries()) {
      g.save();
      g.transform(m.a,m.b,m.c,m.d,m.e,m.f);
      const high = i >= levels-2;
      paint(g,pineBough,ramp(g,0,-5,2,8,dark,rim));
      paint(g,needles,ramp(g,-5,-6,8,7,high ? sun : green,green,dark));
      paint(g,boughShade,'#13274250');
      paint(g,boughSun,ramp(g,-3,-6,4,5,sun,high ? sun : green));
      for (let j=0;j<6;j++) {
        const seed=k+81*i+j*3, px=(j-2.5)*2.72, py=-2.5+Math.abs(px)*.44-sample(seed)*1.6;
        oval(g,px,py,1.66,.52,px<0 && j!==1 ? sun : green,px<0?-.63:.59);
      }
      if (!small && !snow && i===1 && variant%2) {
        for (const x of [3.7,5.6]) {
          oval(g,x,x*.5,.92,1.6,'#61392d',-.34);
          oval(g,x-.32,x*.5-.4,.5,.82,'#e39b48',-.34);
        }
      }
      g.restore();
    }
  }
  function canopy(g, kind, snow, variant) {
    const willow = kind === 'willow' || kind === 'bentWillow', birch = kind === 'birch';
    const [rim, dark, green, sun] = treeColors[snow ? 'snow' : willow ? 'willow' : kind];
    const k = 863 * variant + 43;
    const outline = '#172d33';
    if (kind === 'pine' || kind === 'spruce' || kind === 'youngFir') {
      return evergreen(g, kind, snow, variant, k, rim, dark, green, sun);
    }
    g.save();
    g.scale(birch ? .78 + sample(k)*.15 : .97, birch ? 1.05 : .92 + sample(k+9)*.1);
    const lean = (sample(k+7)-.5)*6;
    const lobes = birch ?
      [[1,-13,.86],[-6,-16,1.12],[6,-19,.98],[-1,-20,.93],
        [5,-24,.78],[-6,-23,.91],[lean,-26,1.12],[lean-1,-31,.75]] :
      [[0,-13,1.18],[-7,-16,1.04],[7,-17,1.04],[1,-18,1.14],
        [6,-22,.93],[-6,-22,1.01],[lean,-24,1.11],[lean,-28,.86]];
    const canopyEdge = new Path2D(), clusters = [];
    for (let i=0; i<lobes.length; i++) {
      if (i===7 && !birch && variant%2) continue;
      const [x,y,size] = lobes[i], seed = k + i*37;
      const branch = kind==='maple' ? mapleSpray : sprays[(variant+i)%2];
      const m = new DOMMatrix().translate(x+(sample(seed)-.5)*2.8, y+(sample(seed+3)-.5)*3)
        .rotate(32*(sample(seed+2)-.5)).scale(size,size*(.85+.22*sample(seed+1)));
      canopyEdge.addPath(branch, m);
      clusters.push({branch, m, seed});
    }
    line(g, canopyEdge, outline, 2.25);
    paint(g, canopyEdge, rim);
    if (willow) for (let i=0; i<8; i++) {
      g.save();
      g.translate((i<4?-1:1)*(6+i%4*2.6),-16-sample(k+i)*3);
      g.scale(.88, .88+sample(k+21+i)*.34);
      paint(g,frond,ramp(g,0,3,1,7,green,dark,rim),rim,.72);
      paint(g,frondEdge,i<4 ? green : dark);
      g.restore();
    }
    for (let i=0; i<clusters.length; i++) {
      const {branch,m,seed} = clusters[i];
      g.save(); g.transform(m.a,m.b,m.c,m.d,m.e,m.f);
      // The left shoulder and crown catch the light; keep the lowest leaves in shade.
      const lit = i===1 || i>=5, high = i>=5;
      paint(g,branch,ramp(g,-3,-5,4,8,green,high ? green : dark,rim));
      paint(g,lace,ramp(g,-4,-4,6,5,lit ? sun : green,high ? green : dark));
      if (lit || snow) paint(g,leafGlints,sun);
      for (let j=0; j<7; j++) {
        const x = sample(seed+8+j)*11-5, y = sample(seed+22+j)*4.5-3+Math.abs(x)*.24;
        const tint = j%3===0 && (high || x<0) ? sun : j%2 ? green : dark;
        oval(g,x,y,.81+sample(seed+15+j)*.82,.57,tint,x<1 ? -.56 : .58);
      }
      g.restore();
    }
    g.restore();
  }

  const rootLeaves = new Path2D('M-10 1Q-12 0-13-2Q-10-2-8 0L-8-4Q-5-3-4 0L-3-2 0 1 4 0Q5-3 7-4L7-1Q10-4 12-3L10 0 13-1Q11 3 6 2L0 1-5 2Z');
  const rootGlints = new Path2D('M-11-1-8 0-7-3-6 .9ZM6 .3Q8-2 11-2L8 .3Z');
  function treeShadow(g, x, y, width, snow) {
    const dapple = g.createRadialGradient(x, y, 1, x, y, width * .63);
    dapple.addColorStop(0, snow ? '#33518760' : '#153b428f');
    dapple.addColorStop(1, '#173d4800');
    oval(g, x, y, width * .63, 6, dapple);
    oval(g, x, y, width * .37, 2.7, '#13253a76');
    g.save(); g.translate(x,y); g.scale(.65 + sample(x+y*173)*.36, .86);
    paint(g, rootLeaves, snow ? '#c1dfeb' : '#2c6244', '#213b42', .58);
    paint(g, rootGlints, snow ? '#fffde8' : '#a2c157');
    g.restore();
  }
  const berryLeaf = new Path2D('M0 0Q-3.2-2-.3-5.3Q3.1-3.5 0 0Z');
  const berryLeafLight = new Path2D('M-.3-5.3Q-3-3.1 0-.3Q-.9-2.6-.3-5.3Z');
  const berryCrown = new Path2D('M-10 3Q-12-3-7-4Q-7-7-3-6Q.7-10 4-6Q8-7 8-3Q12-2 10 2L8 5 4 5Q0 8-3 5L-8 5Z');
  function bush(g, ripe, snow, variant) {
    const k = variant * 151;
    paint(g,berryCrown,ramp(g,-3,-6,3,11,snow ? '#d8edf8' : '#cbb745','#39774c','#12384a'),'#1a333b',1.34);
    for (let i=0;i<18;i++) {
      const x=(i%6-2.5)*2.87+sample(k+i)-.5, y=4.6-Math.floor(i/6)*3.75+Math.abs(x)*.17-1.4*sample(k+41+i);
      g.save();
      g.translate(x,y);
      const a = (i%2 ? .59 : -.59)+x*.035;
      g.rotate(a+(sample(k+16+i)-.5)*.62);
      paint(g,berryLeaf,i<6?'#257464':i<12?'#669744':snow?'#c9e6f4':'#acbe48','#1d4b44',.58);
      paint(g,berryLeafLight,i<6?'#7fad53':snow?'#fffde8':'#ffe477');
      g.restore();
    }
    if (!ripe) return;
    for (const [i,[x,y]] of [[-5.7,.8],[.2,-3.3],[5.3,1.1]].entries()) {
      g.save();
      g.translate(x+sample(k+i+10)*1.8-1,y+sample(k+i+19)*2-1);
      g.rotate((sample(k+i+37)-.5)*1.6);
      for (const [a,b] of [[-1.4,.15],[1.6,-.6],[.6,1.74]]) {
        oval(g,a,b,2.14,2.22,'#531e3c');
        oval(g,a-.14,b-.34,1.7,1.57,b>1?'#e42742':'#ff4c34');
        oval(g,a-.68,b-.96,.67,.59,'#ffe9a8');
      }
      g.restore();
    }
  }
  // Cracks meet the next tile at the centre of a shared edge. Inside the tile
  // the exposed facets depend on position, never on a render pass or chunk.
  const ledges = [
    new Path2D('M-14-2-12-2-8-1-5-3 1-2 6 1 12-2 14-2V15H-14Z'),
    new Path2D('M-14-2-12-2-6-4-3-1 3-3 8-3 12-2 14-2V15H-14Z'),
    new Path2D('M-14-2-12-2-6 1-2-1 1-4 5-1 12-2 14-2V15H-14Z')
  ];
  const cliffFace = new Path2D('M-11-3-7 0-5 7-9 5ZM-4-1-2-3-1 9-3 5ZM1 9 2 2 7-1 5 5 7 8Z');
  const cliffCracks = new Path2D('M-7 0-5 5-4 4-2 9M6-1 5 4 7 6M-1 4 0 7');
  const cliffCap = new Path2D('M-14-6-8-6-5-7 0-5 5-7 9-5 14-6V-14H-14Z');
  const crystal = new Path2D('M-3.1 1-1.6-3 .8-4 2.4-2.7 2 2.1-.6 3.5-2.9 2.2Z');
  const crystalFace = new Path2D('M-3.1 1-1.6-3 .8-4 1-1.6-.6 1.7-2.9 2.2Z');
  const crystalLight = new Path2D('M-2.6.7-1.5-2.7.7-3.6.51-2.4-1-1Z');
  const oreColours = {
    copperVein: ['#543238','#b74e2c','#ff8939','#ffdf85','#51b6a0'],
    ironVein: ['#273755','#466699','#78baea','#e2faff','#89def7']
  };
  function ore(g,pos,type,mask) {
    const iron = type === 'ironVein';
    const [rim,shade,base,glint,oxide] = oreColours[type];
    const k=pos*127, lean=(sample(k+3)-.5)*5;
    const vein=new Path2D();
    for (const [bit,dx,dy] of [[1,-1,0],[2,1,0],[4,0,-1],[8,0,1]]) {
      if (!(mask & bit)) continue;
      const jog=(sample(k+bit+21)>.5 ? 1 : -1)*(1.7+sample(k+bit+8)*2);
      vein.moveTo(lean,0);
      vein.lineTo(dx*5+dy*jog,dy*5+dx*jog);
      vein.lineTo(dx*8-dy*jog*.36,dy*8-dx*jog*.36);
      vein.lineTo(dx*11,dy*11);
      vein.lineTo(dx*13,dy*13);
    }
    line(g,vein,rim,2.77);
    line(g,vein,base,1.88);
    line(g,vein,glint,.48);
    // Copper gathers in rounded clusters. Iron grows in longer parallel blades.
    for(let i=0;i<5;i++){
      const n=k+i*39;
      g.save();
      g.translate((i-2)*3.2+lean*.57,(i-2)*lean*.68+(i%2?1.4:-1)+sample(n+2)*3-2);
      g.rotate(iron ? .32+sample(n+7)*.23:sample(n+7)*1.7-.85);
      const size=i===2?1.02 : .55+sample(n+9)*.3;
      g.scale((iron ? .91:1.21)*size,(iron?1.6:1.14)*size);
      paint(g,crystal,shade,rim,1.3);
      paint(g,crystalFace,base);
      paint(g,crystalLight,glint);
      g.restore();
    }
    if(mask&8) {
      oval(g,2,7.7,1.55,1.12,base,.44);
      oval(g,-2.14,9.3,.96,1.42,glint,-.28);
    }
    for(let i=0;i<5;i++){
      const x=sample(k+i+41)*13-6.5,y=sample(k+i+47)*2+3.6;
      oval(g,x,y,1.03,.55,i%2?oxide:base,-.32);
    }
  }
  function strata(g,pos,mask,snow,type,oreMask) {
    const k=pos*47, face=ledges[Math.floor(sample(k+35)*ledges.length)];
    const light=snow?'#effaff':'#fadca2';
    g.fillStyle=snow?'#b4d2df':'#827f91';
    g.fillRect(-14,-14,28,28);
    if (!(mask&4)) paint(g,cliffCap,snow?'#fff9ec':'#d7b997');
    // Fold strata across shared edges, including corners surrounded by rock.
    if(mask&4) {
      paint(g, upperFacet, snow?'#d8e6e9':'#a69b90');
      paint(g, upperSplit, snow?'#9eb1c5':'#6d6c7d');
      line(g, upperRim,light,.72);
    }
    const crest = (mask&8 ? -4 : -1) + sample(k+12)*2-1;
    for(let i=0;i<(mask&8?2:1);i++){
      g.save();
      g.translate(sample(k+i+9)*5-2.5,crest+i*10);
      g.scale((sample(k+i+17)>.5?1:-1) * (.93+sample(k+i+33)*.39), .74+sample(k+i+42)*.56);
      paint(g,slab,ramp(g,0,-6,0,10,snow?'#e7faff':'#d2b69a',snow?'#96bad3':'#898791','#555470'));
      paint(g,fracture,'#26345562');
      line(g,stoneGrain,'#cfbca575',.48);
      line(g,fissure,'#383850c2',.81);
      line(g,sample(k+i+63)>.5 ? ridge : brokenRidge,light,.83);
      g.restore();
    }
    // Keep the exposed front intact below the broken top planes. Both ends
    // of every ledge meet at the same height, even across a terrain chunk.
    if (!(mask&8)) {
      paint(g,face,ramp(g,0,-3,0,12,'#898196','#585875','#35334d'));
      g.save();g.clip(face);
      if (sample(k+77)>.5) g.scale(-1,1);
      paint(g,cliffFace,'#3030517d');
      line(g,cliffCracks,'#26293faf',.68);
      g.restore();
      line(g,face,'#403d55',.93);
      g.save();g.translate(0,-.85);line(g,face,light,.78);g.restore();
    }
    if(type==='boulder') {
      paint(g,looseRock,ramp(g,-3,-5,2,11,'#c4b391','#927f70','#494353'),'#363346',1.12);
      paint(g,looseTop,snow?'#eaf6ff':'#efd4a7');
      line(g,looseCrack,'#534748',.74);
      oval(g,-4,4,2.6,1.24,snow?'#aabfd7':'#788758');
    } else if (oreColours[type]) ore(g,pos,type,oreMask);
  }
  const upperFacet = new Path2D('M-13-4-6-10 2-8 9-9 13-4 3-2-4-4Z');
  const upperSplit = new Path2D('M-13-7-8-10-10-13-5-10-7-6 2-4 5-7 12-6 13-7 13-3-5-2Z');
  const upperRim = new Path2D('M-11-7-7-10-2-9M4-8 8-9 11-7');
  const stoneGrain = new Path2D('M-7 1-4-2M-6 2-3-1M-3.5 2-2 .4M3 3 6 .5M5 3 8 .1M-4-4 0-5');
  const slab = new Path2D('M-11 0-6-6 1-7 6-6 10-2 7 3 2 6-6 4Z');
  const fracture = new Path2D('M-9 0-3-1 0 2 4-2 10-2 7 3 2 6-6 4-4 2Z');
  const fissure = new Path2D('M-10-.2-3-1 0 2 5-2 9-2M-3-1-5 2-4 5M0 2 2 6M5-2 3-5');
  const ridge = new Path2D('M-9-2-6-5-1-6M-7-1.2-3-2-.5.6M4-3 7-3');
  const brokenRidge = new Path2D('M-6-4-2-5 1-6 5-5M-2-1 .4.95 4-2.9M5 0 8-1.3');
  const looseRock = new Path2D('M-9 1-7-5-2-7 5-6 9-1 8 4 3 6-5 5Z');
  const looseTop = new Path2D('M-8 1-6-4-2-6 4-5 6-3 0-4-4-2Z');
  const looseCrack = new Path2D('M-7 1-2 2 1-2 6-2M-2 2 0 5');


  // Timber and cut stone share the simulation's continuous joint mask.
  const beams = {
    wall: ['#ffde8c','#d9853f','#994532','#502939'],
    ironWall: ['#d3e6e5','#829ba9','#536279','#30354d'],
    stoneWall: ['#e1d6b7','#ada28e','#766e69','#444052'],
    blockWall: ['#ffe2ac','#d4ac7f','#92644e','#583d40']
  };
  function sill(g, x, y, mask, rim, type) {
    g.save();
    g.translate(x + 12, y + 12);
    // Keep the extrusion upright even at a ninety-degree turn.
    g.translate(2, 6);
    paint(g, rim, '#1c273859');
    g.translate(-2,-2);
    paint(g, rim, '#352530');
    g.translate(0,-1);
    const [, grain, shadow, deep] = beams[type];
    paint(g, rim, deep);
    // At a return, only the part behind the upright is hidden.
    const fascia = (l, r) => {
      g.fillStyle = ramp(g,0,1,0,5,deep,shadow,deep);
      g.fillRect(l,1,r-l,5.9);
      g.fillStyle = grain; g.fillRect(l,3.8,r-l,.62);
      g.fillStyle = deep; g.fillRect(l,3.04,r-l,.65);
    };
    if (mask & 8) {
      if (mask & 1) fascia(-12,-7);
      if (mask & 2) fascia(7,12);
    } else {
      fascia(mask & 1 ? -12 : -6.3, mask & 2 ? 12 : 6.3);
      if (type !== 'wall' || mask & 4 || !(mask & 1) || !(mask & 2)) {
        g.fillStyle = deep; g.fillRect(-3,0,6,6.65);
        g.fillStyle = shadow; g.fillRect(-2,0,4,6);
        g.fillStyle = grain; g.fillRect(-1.77,0,.81,5.65);
      }
    }
    g.restore();
  }
  const grainMarks = [
    new Path2D('M-8 0Q-2-2 .5-.6Q3 .4 7-.6M-5 1Q-2 0 0 .9L3 1'),
    new Path2D('M-7-.8Q-4-.8-3 0Q-1 1.6 2 .3L8 0M-2-.7Q-.4-1.8 2-.7L5-1'),
    new Path2D('M-8 .5Q-.5 0 2-1L7-1.4M-2 1Q1 .3 6 .5')
  ];
  function timber(g, type, mask, face, snow, key) {
    const [sun, grain, shadow, deep] = beams[type];
    const wood = type === 'wall';
    const vertical = mask & 12, horizontal = mask & 3;
    const tint = sample(key);
    g.save(); g.clip(face);
    const surface = (arm = 0) => {
      g.fillStyle = ramp(g, 0,-6,0,12, snow ? '#e6f4f0' : sun, wood ? '#f5ad55' : grain, grain, shadow);
      g.fillRect(-13, -5.6, 26, 11.2);
      g.fillStyle = deep; g.fillRect(-13, 4.3, 26, 1.3);
      g.fillStyle = snow ? '#ffffff' : sun; g.fillRect(-13,-5,26,.76);
      if (wood) {
        g.save();
        g.translate(arm ? arm * (6 + tint * 2) : tint * 8 - 4,-.31);
        if (arm) g.scale(.54,1);
        line(g, grainMarks[Math.floor(sample(key+1)*grainMarks.length)], '#773b29ad',.62);
        g.fillStyle = '#ffe3a57d'; g.fillRect(-6,-2.8,5+tint*4,.62);
        g.restore();
        g.fillStyle = '#71353296'; g.fillRect(-13,1.9,26,.77);
        g.fillStyle = '#ffe3a070'; g.fillRect(-13,2.7,26,.48);
      } else {
        for (const x of [-6,6]) {
          g.fillStyle = deep; g.fillRect(x,-5,.9,10);
          g.fillStyle = sun; g.fillRect(x+1,-4,.64,8);
          if (type === 'ironWall') {
            oval(g,x+3.1,-1.6,1.08,1.02,deep);
            oval(g,x+2.94,-1.95,.68,.62,sun);
          } else {
            g.fillStyle = shadow; g.fillRect(x+2,1.45-tint*2,2+tint*2,.7);
            g.fillStyle = sun; g.fillRect(x+3+tint,-2.2,2.3,.67);
          }
        }
      }
    };
    const upright = arm => {
      g.save(); g.rotate(-Math.PI/2); surface(arm); g.restore();
    };
    if (!vertical) surface();
    else if (!horizontal) upright();
    else if (vertical === 12 && horizontal !== 3) {
      surface();
      upright();
    } else if (wood && horizontal !== 3) {
      // Mitre both grain and bevels along the diagonal from outer to inner corner.
      const dx = horizontal === 2 ? 1 : -1, dy = vertical === 8 ? 1 : -1;
      upright(-dy);
      g.beginPath();
      g.moveTo(-13*dx,-13*dy); g.lineTo(13*dx,13*dy); g.lineTo(13*dx,-13*dy);
      g.clip();
      surface(dx);
      g.strokeStyle = '#713532aa'; g.lineWidth = .85;
      g.stroke();
    } else {
      upright();
      surface();
    }
    g.restore();
  }
  // Stagger the seams in world coordinates, so a plank continues across adjacent cells.
  function boards(g, x, y, type) {
    g.save();
    g.beginPath(); g.rect(x, y, T, T); g.clip();
    const stone = type === 'stoneFloor', tile = type === 'tileFloor';
    const w = stone ? 16 : tile ? 12 : 32, h = stone ? 8 : tile ? 12 : 6;
    const wood = ['#a47655','#ab805b','#a67856','#a77a57','#b1845e'];
    for (let row=y; row<y+T; row+=h) {
      const offset = (row/h % 2) * w / 2;
      for (let col=Math.floor((x-offset)/w)*w+offset; col<x+T; col+=w) {
        const key = row * 777 + col + 19;
        const tint = sample(key);
        g.fillStyle = stone ? '#56536b' : tile ? '#835d49' : '#78543e';
        g.fillRect(col, row, w, h);
        g.fillStyle = stone ? tint>.5 ? '#88919d' : '#999ca0' :
          tile ? tint>.5 ? '#dec095' : '#edcfaa' : wood[Math.floor(tint * wood.length)];
        g.fillRect(col+.39, row+.52, w-.66, h-.75);
        g.fillStyle = stone ? '#ebf1f263' : '#ffda9546';
        g.fillRect(col+.77, row+.74, w-1.6,.6);
        if (tile) {
          oval(g, col+.4, row+.5,1.73,1.73,'#895448');
          g.fillStyle = '#a7644150';
          g.fillRect(col+3,row+9,6,.63);
        } else if (!stone && tint < .76) {
          g.save(); g.translate(col+10+tint*10, row+3.3);
          line(g, grainMarks[Math.floor(sample(key+1)*grainMarks.length)], '#633b3043',.49);
          g.restore();
        }
      }
    }
    g.restore();
  }
  const stitch = new Path2D('M0-3 2.5 0 0 3-2.5 0Z');
  const cushionCreases = new Path2D('M-5-1.6-3.4-.7M-5 1.6-3.8 1M5-1.6 3.8-.8M5 1.6 3.1 .6');
  const turnedHem = new Path2D('M-6.5 1.1Q-6.1-.1-4.1.1H4.4Q6.3.1 6.5 1.1V3Q0 2.1-6.5 3Z');
  const hemGlint = new Path2D('M-4.6 .86H3.9');
  const quiltFolds = new Path2D('M-6.6 3.2-3 6-5.8 5-6.5 9ZM6.5 3 2 4.7 6.5 4.6Z');
  function bed(g, x, y, turn, cells, type) {
    const mat = type === 'sleepSpot', medic = type === 'hospitalBed';
    const length = cells === 1 ? 10 : 21, crosswise = turn % 2;
    const depth = crosswise ? 8.6 : length, width = crosswise ? length : 8.6;
    const radius = 1.9;
    const dx = [0,-1,0,1][turn], dy = [1,0,-1,0][turn], span = (cells-1)*12;
    g.save();
    g.translate(x+12+dx*span,y+12+dy*span);
    oval(g,1.8,depth*.81,width+1.4,4.9,'#29203570');
    if (!mat) {
      g.fillStyle = '#43282b';
      g.fillRect(-width,depth-3,width*2,5.6);
      g.fillStyle = '#92512e';
      g.fillRect(-width+.8,depth-1,width*2-1.6,2.5);
      for (const sign of [-1,1]) {
        const foot = sign*(width-1.5);
        g.fillStyle = '#412426'; g.fillRect(foot-1.3,depth-2,2.6,5.5);
        oval(g,foot,depth+.6,.53,.47,'#ffd77c');
      }
    }
    g.rotate(turn*Math.PI/2);
    // Project the same upper-left light onto the bed in all four orientations.
    const side = dy - dx, end = dy + dx;
    const frame = new Path2D(), pillow = new Path2D(), quilt = new Path2D();
    frame.roundRect(-8.6,-length,17.2,length*2,radius);
    const top = cells === 1 ? -2.4 : -10;
    pillow.roundRect(-6,-length+1.8,12,cells===1 ? 5 : 7,2.2);
    quilt.roundRect(-6.9,top,13.8,length-2-top,1.6);
    if(mat) {
      paint(g,frame,'#9b6036','#482c34',1.16);
      for(let j=0;j<13;j++){
        const u=j*1.27-7.5, sway=sample(15*j+2);
        stroke(g,'M'+u+' '+(-length+.8+sway)+'v'+(length*2-1.6-sway*2),j%2?'#ffcd72':'#df983e',1.15);
      }
      for(const sign of [-1,1]) {
        g.fillStyle='#774332';g.fillRect(-8.6,sign*(length-3)-.68,17.2,1.36);
      }
      const roll=new Path2D();
      roll.roundRect(-9.4,-length,18.8,6.83,2.4);
      paint(g,roll,ramp(g,0,-length+3.4-end*3.4,0,end*6.8,'#ffeeb8','#e3c587','#a66742'),contour,1.15);
      stroke(g,'M-5 '+(-length+.5)+'v6M5 '+(-length+.5)+'v6','#7d4938',1.15);
      const cloth = new Path2D();
      cloth.roundRect(-7,-length+7.5,14,length*2-12,1.36);
      paint(g,cloth,ramp(g,-7*side,0,14*side,0,'#a94f31','#ffad4b','#df7938','#98383b'),'#653431',.76);
      stroke(g,'M-6 '+(length-9)+'h12M-6 '+(length-7)+'h12','#ffce72',.94);
      g.restore();
      return;
    }
    const rails = medic ? ['#b2d8d6','#6c838b','#42516b'] : ['#ffc773','#ac5930','#713437'];
    paint(g,frame,ramp(g,-9*side,0,18*side,0,...rails),'#3f2428',1.25);
    for (const sign of [-1,1]) {
      oval(g,sign*7,-length+1.6,1.08,1.08,'#402538');
      oval(g,sign*7-.24*side,-length+1.6-.23*end,.69,.65,rails[0]);
    }
    const center = -length + (cells===1 ? 4.3 : 5.3);
    paint(g,pillow,ramp(g,0,center-3*end,side,6*end,'#fffef1','#ffedc5','#c6a48e'),'#57313b',.8);
    g.save(); g.translate(0,center);
    line(g,cushionCreases,'#89595260',.63);
    g.restore();
    paint(g,quilt,ramp(g,-7*side,0,14*side,0,...(medic ? ['#86aba7','#fcf8db','#c2dbc7','#689694'] :
      ['#26597d','#54cdd0','#2c88a5','#233963'])),'#362f3a',.91);
    g.save(); g.translate(0,top);
    paint(g,quiltFolds,'#17213b57');
    paint(g,turnedHem,medic ? '#ffeacb' : '#ffc265','#522e3a',.61);
    line(g,hemGlint,'#fff7c8',.8);
    g.restore();
    g.fillStyle = '#fffad681'; g.fillRect(-6.3,length-4.2,12.6,.76);
    g.translate(0,(top+length)/2);
    if (medic) {
      g.fillStyle = '#bc303f'; g.fillRect(-4,-1.38,8,2.76); g.fillRect(-1.38,-4,2.76,8);
    } else {
      paint(g,stitch,'#285474','#ffe398',1);
      oval(g,0,0,.83,1.19,'#ffcb64');
      if (cells>1) for (const side of [-1,1]) oval(g,0,side*6,.86,1.45,'#ffe398');
    }
    g.restore();
  }
  // Width and depth follow the footprint. Front trim, pots and tools always face the camera.
  const surfaces = {
    table: ['#ffda88','#cd8548','#884326'],
    gearBench: ['#d58d46','#974831','#5e2e33'],
    smelter: ['#c19c80','#815750','#4b3847'],
    researchBench: ['#61baaa','#276e74','#17435a'],
    kitchen: ['#9cc3c1','#50737e','#293953'],
    butcherTable: ['#f9c070','#c26d45','#8a3a33'],
    stonecutter: ['#c4cbd0','#8c9cae','#53657c']
  };
  function table(g, width, depth, front, surface, type) {
    const [sun,mid,shadow] = surfaces[type];
    const x=-width/2, y=front-depth;
    const stone = ['stonecutter','smelter','kitchen'].includes(type);
    g.save();
    g.clip(surface);
    paint(g,surface,ramp(g,x,y,width,depth,sun,mid,shadow));
    g.strokeStyle=stone?'#15253878':'#5723315a';
    g.lineWidth=.62;
    if(stone) {
      for(let i=y+6;i<front;i+=6) {
        g.fillStyle=g.strokeStyle;g.fillRect(x,i,width,.58);
        for(let j=x+((i-y)%12?6:12);j<-x;j+=12)g.fillRect(j,i-6,.58,6);
      }
    } else {
      for(let i=0;i<2;i++) {
        const shift=i?3:-3;
        g.fillStyle=g.strokeStyle;
        if(depth>width)g.fillRect(shift,y,.7,depth);
        else g.fillRect(x,front-8+shift,width,.7);
      }
    }
    if (type === 'table') {
      g.save();
      g.translate(0,front-depth/2);
      if (depth > width) g.rotate(Math.PI/2);
      for (const sign of [-1,1]) {
        g.save();
        g.translate(sign*Math.max(width,depth)*.24,-4.78*sign);
        g.scale(.62,.66);
        line(g,grainMarks[sign+1],'#7331258c',.84);
        g.restore();
      }
      g.restore();
    }
    g.fillStyle='#ffedb65e';g.fillRect(x,y,width,1.3);
    g.fillStyle=stone?'#c3d9d4':'#ffc665';
    g.fillRect(x+.56,front-1.6,width-1.12,.84);
    for(const side of [-1,1]) {
      const px=side*(width/2-2.85);
      g.fillStyle='#2c213974';g.fillRect(px-1.18,y,2.36,depth);
      for(const row of [y+2,front-3]){
        oval(g,px,row,1.05,1,contour);
        oval(g,px-.1,row-.23,.64,.59,stone?'#c0d8ed':'#ffe19b');
      }
    }
    g.restore();
    g.fillStyle=shadow;g.fillRect(x+1.54,front+.18,width-3.08,1.84);
    g.fillStyle=sun;g.fillRect(x+2,front+.24,width-4,.54);
  }
  function copperPot(g) {
    oval(g,0,4,10.8,3.83,'#2519358f');
    shape(g,'M-7-6Q-14-7-10-2L-6 0M7-6Q14-7 10-2L6 0','#f4be65');
    shape(g,'M-8-6 8-6 7 1Q6 6 0 6T-7 1Z',ramp(g,-8,0,16,0,'#ffb747','#e57831','#933333','#6e2d38'));
    stroke(g,'M-5-2-4 2-2 3','#ffcc70',1.22);
    oval(g,0,-6,9,4.35,contour);
    oval(g,0,-6.1,8.15,3.49,'#ffca66');
    oval(g,0,-5.7,7.04,2.74,'#793532');
    oval(g,0,-5.3,6.51,2.13,'#f99232');
    oval(g,-3,-5,1.19,.9,'#ffeba0');oval(g,.7,-6,1.74,.81,'#629348',-.31);
    oval(g,3,-4.7,1.09,.78,'#bd3c27');
    stroke(g,'M3-6 9-14',contour,2.48);stroke(g,'M3-6 9-14','#f9ca7a',1.04);
  }
  function kiln(g) {
    shape(g,'M1-7-1-17H7L6-5Z',burnish(g,'#bb98a0','#866167','#473943'));
    shape(g,'M-2-18H8V-15H-2Z','#db8550');
    stroke(g,'M0-12H6','#492d3f',1.08);
    shape(g,'M-11 5V-2Q-10-13 0-13Q10-13 11-2V5Z',burnish(g,'#f19756','#b7543b','#643042'));
    stroke(g,'M-8-8 7-9M-10-4H10M-10 1H10M-3-12V-8M3-9V-5M-7-9V-5M7-4V2M-8-4V2','#6c3340',.83);
    stroke(g,'M-9-5-7-9-3-11','#ffc778',1);
    shape(g,'M-7 6V-1A7 7 0 0 1 7-1V6Z','#442637','#f09855',.92);
    shape(g,'M-5 5Q-6 2-4-2L-2 1Q1-1 0-5Q4-3 3 1L5-1 5 5Z','#ff551d',null);
    shape(g,'M-3 5Q-3 2 0 1L1-2Q4 2 3 5Z','#ffeb64',null);
    shape(g,'M-11 4H11L9 7H-10Z','#564150');
    stroke(g,'M-9 5H8','#f08742',.97);
  }
  function anvil(g) {
    shape(g,'M-7-2 7-2 9 5 5 7H-7Z',burnish(g,'#f9bd6a','#ae6437','#5d2b37'));
    stroke(g,'M-6 2H7','#4c3040',1.3);
    shape(g,'M-13-10H11L9-6 5-5Q2-2 7 0L8 2H-7L-6-1Q-1-2-5-5Q-11-6-13-10Z',burnish(g,'#b7dced','#70839e','#39425d'));
    shape(g,'M-13-10-9-12 11-12 11-9-8-8Z','#c6dfe4',contour,.82);
    stroke(g,'M-9-10H4','#fff4c8',.8);
    stroke(g,'M-4-6-1-4-1-2','#c0d6df',.96);
    stroke(g,'M-6 1H6','#a5b8ca',.85);
  }
  function stoneSaw(g) {
    shape(g,'M-9 4V-1L-5-6 9-6V3L4 6Z','#6e819c');
    shape(g,'M-9-1-5-6 9-6 5-1Z','#d4e4e6');
    oval(g,0,-4,8.7,9.5,contour);
    oval(g,0,-4,7.47,8.46,ramp(g,-3,-9,6,9,'#faffe8','#a5c1d3','#566784'));
    for(let i=0;i<10;i++) {
      g.save();g.translate(0,-4);g.rotate(i*Math.PI/5);
      stroke(g,'M0-8-1-6.1','#485877',.93);g.restore();
    }
    oval(g,0,-4,3.37,3.35,contour);
    oval(g,0,-4,2.42,2.38,'#f6b751');
    shape(g,'M-11 0H11L10 3H-10Z','#38485a');
    stroke(g,'M-10 1H10','#d8bc84',.66);
  }
  function quill(g) {
    oval(g,0,3.6,4.25,2.15,'#201e3888');
    shape(g,'M-4 3-3-2-1-3 2-3 4 3Z','#594aa2');
    shape(g,'M-1-2Q-4-10 4-15Q7-10 5-8L2-6 4-6Q4-3-1-2Z','#f4fff4');
    stroke(g,'M0 0Q0-8 4-13','#61538c',.68);
    stroke(g,'M-2 0H2','#ffa647',1.09);
  }
  function station(g,type,vertical,cells) {
    const wide=cells>1;
    const place = (offset, draw, scale=1) => {
      g.save();
      g.translate(vertical?0:offset,vertical?offset:0);
      g.scale(scale,scale);
      draw(g);g.restore();
    };
    if(type==='researchBench'){
      if(wide)place(vertical?14:15,quill,.86);
      return false;
    }
    if(!['gearBench','smelter','stonecutter','kitchen'].includes(type))return false;
    if(wide) for(const side of [-1,1]) {
      const offset=side*(cells===3?21:13);
      place(offset,brush=>{
        oval(brush,0,2,7.6,3,'#20172d7a');
        if(type==='kitchen'){
          oval(brush,0,0,6.3,4.37,'#27243a');
          oval(brush,0,-.19,4.4,2.76,'#924b37');
          stroke(brush,'M-4-1H4M-4 1H4','#ff9e43',.92);
        }else if(type==='gearBench'){
          if(side<0){
            shape(brush,'M-6-6 0-9 6-6V0Q6 4 0 7Q-6 4-6 0Z','#f9c263');
            shape(brush,'M-4-5 0-7 4-5V1L0 5-4 1Z','#387088');
            shape(brush,'M0-5 2-1 0 3-2-1Z','#ffcb59',null);
          }else{
            stroke(brush,'M-4 4 4-5',contour,3.4);stroke(brush,'M-4 4 4-5','#ffc063',1.6);
            shape(brush,'M-3-6 0-10 8-4 6 0Z','#92acc9');
            stroke(brush,'M-1-6 5-2','#d8f2f4',.9);
          }
        }else if(type==='smelter'){
          shape(brush,'M-6 1-3-3 5-3 7 1 3 4-5 4Z',side<0?'#d86833':'#6682ae');
          shape(brush,'M-6 1-3-3 5-3 1 1Z',side<0?'#ffcd68':'#c3e6ee',null);
        }else{
          shape(brush,'M-7-2-3-5 6-5 7 2 3 4-7 3Z','#8293aa');
          shape(brush,'M-7-2-3-5 6-5 2-1Z','#e7e7d4',contour,.64);
          stroke(brush,'M2-1V3','#484464',.85);
        }
      },cells===3?1:.76);
    }
    const tool={gearBench:anvil,smelter:kiln,stonecutter:stoneSaw,kitchen:copperPot}[type];
    place(0,tool,wide && !vertical ? 1 : .79);
    return true;
  }


  // Three-quarter heads are painted in an 18-unit square. The open side of
  // the face is narrower, leaving room for the near ear, hair and hat ties.
  const skinTones = [
    ['#fff0bf','#ffc38d','#c46951'], ['#ffdc9e','#eea970','#ad5150'],
    ['#ffc17d','#d68759','#843f49'], ['#f5af67','#af603f','#693444'],
    ['#d98b59','#894732','#53283c'], ['#ffebc1','#f5b488','#ba605b']
  ];
  const hairTones = [
    ['#986049','#4a3041','#241b32'], ['#f59b49','#9d482e','#502039'],
    ['#fff3a0','#f4ac43','#ac4732'], ['#bc8b6a','#744846','#3b293e'],
    ['#fff3cc','#cfc4b7','#776781'], ['#ff9b4a','#c3412b','#611e37']
  ];
  const cheekShapes = [
    'M-4-1Q-4-5 1-5Q5-5 5-.5C5 1 5.7 2 4.1 3.2Q2.7 4.6 .8 4.6Q-3.9 4.6-4-1Z',
    'M-4-1Q-4-5 1-5Q4.8-5 4.8-.6L4.6 1.7Q3.4 4.4 1.4 4.8Q-1.6 4.8-3.7 1Z',
    'M-4.3-1.4Q-4-5.3 1-5Q5-5 5.25-.7L5.5 1.4C5.4 5.2-4.9 6.1-4.3-1.4Z',
    'M-4-2Q-4-5 0-5Q5-5 5-1.6L5 2Q4.65 4.8 2 4.8H.5Q-4 4.4-4-2Z',
    'M-4.5-2Q-3.9-5.2 0-5Q4.7-5 4.9-1L5 1.1Q4.7 3.9 1.6 4.6Q-3.7 4.6-4.5-2Z'
  ].map(d=>new Path2D(d));
  // Broad locks retain their shape at the smallest roster portrait size.
  const haircuts = [
    ['M-5 1Q-6-4-3-5L2-6 5-4 5.3-.9 3.2-2.6Q2-1 .2-.8L.7-2.3Q-.5-.7-2-.4L-2.5 1.6Z',
     'M-4-2Q-2.6-4 .2-4L-1-3.3 1-3.7Q-2-2.9-4-2Z'],
    ['M-5 2Q-7-3-4-5Q.5-8 4-5L5.4-1Q3.7-1.2 2-3.2Q.4-1.1-1.2-.6L-.7-1.8-2.2-.1-2.2 2.5-4 1.5Z',
     'M-4.7-.5Q-3.8-3.7 1-4.1L-.5-3.5 .2-3.6Q-3-2.2-4.7-.5Z'],
    ['M-4.6.1Q-7-4.5-.9-6L4-4.8 5-1.4Q2.7-1.7.7-3Q-.1-1.7-1.3-1.6L-.9-2.4-2.4-.7-2.8 1.2Z',
     'M-4.2-1.5Q-4-3.6-1.1-4.2L-2.4-3.3-.9-3.5Q-2.7-2.9-4.2-1.5Z'],
    ['M-5 1Q-6-1-5-4L-6.1-5.6-3.8-5-1-7 3-6 5.3-3.3 5.5-1.2 3.9-2.3 4-1.5 1.7-3.1Q1-1-.7-.5L-.4-2.1Q-2-.2-2.1 1.7Z',
     'M-5.2-2.1-4-3.7-2.4-3.1-2.8-4.1 .6-4-1.4-3.4-1-3-3.5-2.7Z'],
    ['M-5 .3Q-6-5.3-1.6-6Q4-7 5.6-1L3.7-2.6 4.1-1.6 1-2.8Q-.6-1.7-1.7-1.7Q-3.4.4-2.1 1.9Q-4.5 1-5 .3Z',
     'M-4.9-1Q-4-4-1-4L-1.8-3.4.7-3.6Q-3-2.8-4.9-1Z'],
    ['M-5.4 1Q-6.3-5-1.3-5.9L4-5Q6.3-2.5 5.2-.5L3.4-2.3Q2.2-1.8 1.1-1.8L1.7-2.5Q-1.4-2-2.9.9L-2.8 2.2-4.8.6Z',
     'M-5-.7Q-4-4.2.9-4.5L-1.7-3.7.4-3.7Q-3.3-3-5-.7Z']
  ].map(([cut,rim])=>[new Path2D(cut),new Path2D(rim)]);
  const lids = new Path2D('M-1.98 .54Q-1.1 1.38-.12 .58M2.43 .58Q3.17 1.28 3.97 .49');
  function restingEyes(g) {
    line(g,lids,'#352c27',.53);
  }
  const smiles = [
    'M.43 2.68Q1.44 3.43 2.62 2.48', 'M.56 2.82Q1.5 2.98 2.4 2.48',
    'M.17 2.46Q1.5 3.63 2.57 2.45', 'M.44 2.75Q1.31 2.45 2.46 2.72',
    'M.5 2.53Q1.21 3.19 2.26 2.61'
  ].map(d=>new Path2D(d));
  const browShapes = [
    'M-2.12-1.02Q-1.12-1.7-.21-1.07M2.56-1.14Q3.32-1.66 3.98-1.27',
    'M-2.1-1.51-.1-.83M2.56-.92 4-1.48',
    'M-2.1-.85Q-1.24-1.67-.46-1.34M2.65-1.23Q3.18-1.57 3.93-1.04',
    'M-2-1.3Q-1.1-1.35-.13-.98M2.51-.9 4.1-1.22',
    'M-2.3-1.19Q-1.28-1-.12-1.55M2.61-1.48 3.98-1.11'
  ].map(d=>new Path2D(d));
  // Use broad states so changing one hit point doesn't invalidate a portrait.
  function expression(c) {
    if (c.kind==='raider') return 'angry';
    if (c.dead) return 'quiet';
    if (c.casualty || c.sick || c.hp<55) return 'ill';
    if (c.distress || c.mood<32 || c.hungry) return 'worried';
    return c.mood>=90 ? 'happy' : 'calm';
  }
  function characterHead(g,c,feeling,pose) {
    const sleeping=feeling==='quiet', unwell=feeling==='ill', worried=unwell || feeling==='worried';
    const look=c.appearance, child=c.raised!==undefined;
    const cut=look.hair, raider=c.kind==='raider', adult=!child&&!raider;
    const beard=adult && (c.id===1 || c.id>4 && c.id%4===3);
    const [rim,tone,shadow]=hairTones[look.hairColor];
    const [light,skin,shade]=skinTones[look.skin];
    const hair=ramp(g,-3,-5,2,10,rim,tone,tone,shadow);
    const locks=cut===1 || cut===5;
    const bun=cut===4 || adult && c.id===2;
    const ink='#30202d';
    if (bun) {
      shape(g,'M-4.8-2Q-8.8-2.7-8-6.2C-7-9-1.1-8-2.1-4.6Z',ramp(g,-6,-7,1,5,rim,tone,shadow),ink,.69);
      stroke(g,'M-7.3-5Q-7.2-6.9-5.5-6.9',rim,.55);
    }
    if (adult && c.id===0) {
      // Iva's tied plait hangs outside her shoulder, even with a helmet.
      shape(g,'M-3.85-.87Q-7.94.49-6.21 2.45Q-7.97 3-6.89 4.68L-8.16 7.24Q-5.3 7.38-5.18 4.99Q-3.84 4.09-4.39 2.85Q-3.1 2.22-2.8 1.41Z',hair,ink,.68);
      stroke(g,'M-6.11 1.51Q-5.16 2-4.74 2.78M-5.28 2.64Q-6.05 2.99-6.28 3.64',rim,.55);
      stroke(g,'M-6.88 4.68-5.23 5.15',ink,1.3);
      stroke(g,'M-6.85 4.65-5.2 5.12','#ef5341',.61);
    } else if (locks && !beard) {
      shape(g,'M-3.5-3C-7.2-3.4-6.4 1.6-7.45 2.7L-6.23 2.4Q-6.53 4-7.7 5.38Q-5.2 5.95-4.2 4.7L-4.6 5.8Q-1.6 4.8-1.1 1Z',hair,ink,.68);
      stroke(g,'M-5.4-.6Q-5.4 2.1-6.68 3.8',rim,.48);
    }
    shape(g,'M-5.7 1.1Q-7-2-5.4-4.95Q-4.2-7.6.2-7Q5.75-6.9 5.5-1L5.1 1.8Q3.2 4-2.2 3.5L-3.25 4-3.5 3.13-5.8 3.6-5.4 2.4-6.7 2.7Z',hair,ink,.76);
    const face=cheekShapes[look.head];
    paint(g,face,ramp(g,-1.75,-1.1,4,5.25,light,skin,skin,shade),ink,.67);
    g.save();g.clip(face);
    const glow=g.createRadialGradient(.04,.62,.23,.04,.62,3.8);
    glow.addColorStop(0,'#ffde9559');
    glow.addColorStop(1,'#ffbc5f00');
    paint(g,face,glow);
    shape(g,'M-4-4H6L5.9 1.5Q4.3-.4 3.2-1Q.1-2-1-.5L-2 2Z','#64213844',null);
    shape(g,'M3.3-3Q5.4 3 1 4.56H6V-4Z','#69345138',null);
    oval(g,-1.86,1.58,1.32,.56,unwell?'#f34346ce':'#ed5f498a',-.13);
    oval(g,4.37,1.45,.95,.5,'#e2483f80');
    if (!beard && (c.id===0 || cut===0 || cut===4)) {
      for (const [x,y] of [[-2.23,1.36],[-1.71,1.85],[-1.21,1.42],[3.91,1.48],[4.4,1.22]])
        oval(g,x,y,.144,.144,'#87392ce5');
    }
    g.restore();
    // An angled ear and swept fringe make a turn visible without a second face.
    shape(g,'M-2.3.15Q-3.37-1.12-4.6-.42Q-4.69 1.93-2.18 2.03',ramp(g,-3,-.4,0,2.4,light,skin,shade),ink,.47);
    stroke(g,'M-3.69.42Q-3.18.39-3.01 1.12',shade,.38);
    if (c.id===2 || cut===1 || cut===4) {
      oval(g,-3.36,1.89,.59,.65,ink); oval(g,-3.38,1.8,.4,.45,'#ffd56d');
    }
    const [bangs,sheen]=haircuts[cut];
    paint(g,bangs,hair,ink,.46);
    paint(g,sheen,rim);
    stroke(g,'M-5.57-.65Q-6-3.84-3.68-5.19',rim,.43);
    if (beard) {
      shape(g,'M-2.7.9Q-1.1 2.4.14 2.29L1.3 1.9 2.18 2.15Q4.5 2.5 4.96.94Q5.35 3.95 2.16 5.5L.95 5.15.49 5.72Q-3 4.46-2.7.9Z',ramp(g,-2,2,1.1,3.8,tone,shadow),ink,.51);
      stroke(g,'M-1.94 2.37Q-1.48 3.86-.48 4.01M.05 3.9.63 4.59',rim,.32);
    }
    if (pose!=='resting' && (sleeping || pose==='blink' || pose==='laugh')) restingEyes(g);
    else if (pose!=='resting') {
      const brow=worried ? 4 : raider ? 1 : child || feeling==='happy' ? 2 : look.head;
      line(g,browShapes[brow],shadow,beard ? .61 : .43);
      for (const [x,rx] of [[-.94,.71],[3.24,.58]]) {
        const height=unwell ? .53 : child ? 1.12 : beard ? .82 : raider ? .7 : 1;
        oval(g,x,.42,rx+.15,height+.1,'#ffdea47d');
        oval(g,x+.04,.29,rx,height,ink);
        oval(g,x+.07,.29+height*.48,rx*.68,height*.31,'#874134');
        oval(g,x-.13,.31-height*.46,.27,.28,'#fff6d2');
      }
      if (unwell) shape(g,'M-3.45-1.11Q-2.09.64-3.2.9Q-4.41.98-3.45-1.11Z','#91e0f6',ink,.25);
    }
    shape(g,'M1.41.81 2.12 1.54Q1.81 1.92 1.09 1.67Z',shade,null);
    oval(g,1.46,1.21,.39,.27,light);
    if (beard) {
      shape(g,'M1.32 1.99Q.67 1.64-.04 2.37L-.82 2.72Q.21 3.41 1.37 2.63Q2.27 3.14 3.26 2.49Q2.23 1.59 1.32 1.99Z',tone,ink,.28);
      if (feeling==='happy') shape(g,'M.28 2.97Q1.41 3.25 2.65 2.83Q2.21 4.65.28 2.97Z','#ffdeaa',ink,.26);
      else stroke(g,worried?'M.75 3.47Q1.46 2.8 2.34 3.45':'M.66 3Q1.4 3.71 2.2 2.98','#ffd09b',.34);
    } else if (worried) {
      stroke(g,'M.34 3Q1.43 2.02 2.51 2.94','#511d33',.43);
    } else if (feeling==='happy') {
      shape(g,'M.19 2.43Q1.45 2.78 2.79 2.24Q2.3 3.71 1.38 3.57Q.71 3.63.19 2.43Z','#ba5449','#682234',.34);
      stroke(g,'M.71 2.69 2.16 2.6','#fff4d8',.36);
    } else {
      const mouth=smiles[sleeping ? 4 : raider ? 3 : look.head];
      if (look.skin===3 || look.skin===4) {
        g.save();g.translate(0,.27);line(g,mouth,'#ffb0759c',.4);g.restore();
      }
      line(g,mouth,'#461d34',.41);
    }
  }
  const smile = new Path2D('M-.3 2.45Q.37 2.91 1.12 2.26');
  const fringe = new Path2D('M-3.85-3.6Q-3.52-4.68-2.2-5.01M-2.4-3.9-1.6-4.6M-.88-4.68.01-4.84');
  function visage(g, gaze, sleeping) {
    line(g, fringe, '#ffe4a674', .45);
    g.save(); g.translate(gaze,0);
    oval(g,-2.16,1.21,.98,.53,'#e56a5994');
    oval(g,2.13,1.12,.62,.44,'#e56a598a');
    oval(g,-2.53,.88,.29,.2,'#ffe2a6cd');
    oval(g,.41,.83,.47,.29,'#ffe3aa97');
    line(g,smile,'#592d2b',.36);
    if (!sleeping) for (const x of [-1.34,1.63]) {
      oval(g,x,-.13,x<0 ? 1.15 : .97,1.16,'#3b2227');
      oval(g,x,.07,x<0 ? 1.06 : .91,1,'#fff0cf');
      oval(g,x+.13,-.04,.75,1,'#271b23');
      oval(g,x+.19,.43,.48,.35,'#986342');
      oval(g,x-.09,-.46,.31,.33,'#fff9df');
    }
    g.restore();
  }
  function cameo(g, frame, scarf) {
    // Let the rim and the coat color separate portraits when the roster
    // squeezes them to 31 px. The space behind the eyes stays unpatterned.
    paint(g,frame,ramp(g,1,1,16,24,'#98caaa','#3e7777','#25314b'),
      ramp(g,1,1,20,22,'#fff2b6','#eab268','#946049'),.91);
    g.save(); g.clip(frame);
    oval(g,11.8,13.3,9.37,10.36,ramp(g,10,3,3,20,'#f1cb83','#bdd293','#417478'));
    oval(g,11.9,13.6,8.85,9.98,ramp(g,4,0,9,20,'#dbe6a6','#699484','#284560'));
    shape(g,'M1 22Q12 16 24 22V26H1Z',scarf,null);
    shape(g,'M2.3 1.8 4 2.2 2.1 3.9ZM21.85 1.96 21.97 4.1 19.98 2Z','#ffeea5',null);
    g.restore();
  }
  const pelts = {
    wolf: ['#9fc3d9','#526f8a','#2e344e'],
    deer: ['#ffcc7b','#d17637','#7c3d30'],
    goat: ['#fff8ce','#e2c99e','#937868'],
    boar: ['#de9155','#894438','#492839'],
    rabbit: ['#fff3d4','#e7c39d','#ac725d']
  };
  function fur(g, kind, shape) {
    const [rim,tone,shade] = pelts[kind];
    const y = kind === 'deer' ? -13 : kind === 'rabbit' ? -8 : -11;
    paint(g,shape,ramp(g,-3,y,4,12,rim,tone,shade),'#2d2026',1.22);
    g.save(); g.clip(shape);
    g.translate(.8,1);
    line(g,shape,rim,.95);
    for (let i=0; i<12; i++) {
      const x = sample(13*i+1)*16-10, y = sample(13*i+6)*8-10;
      oval(g,x,y,1.39,.46,i%3 ? '#ffefaf5c':'#291e333f', -.49);
    }
    g.restore();
  }
  const packs = {
    wood: ['#b56329','#ffd589'], food: ['#d19738','#fae6a3'], meds: ['#ad463c','#fff6cf'],
    stone: ['#75849b','#e2dedd'], iron: ['#477593','#dcf6ff'], copper: ['#cf5731','#ffe69c']
  };
  function pack(g, key, label) {
    const [trim, ink] = packs[key] ?? ['#c8914c','#fff2c4'];
    const w = Math.max(4.5,g.measureText(label).width/2+1.6);
    const plate = new Path2D();
    plate.roundRect(-w,3.8,w*2,8.15,2.65);
    paint(g,plate,'#232133ec',trim,.53);
    g.fillStyle = ink;
    g.fillText(label,0,10.27);
  }

  function snowColor(dry,winter,cover) {
    if (!cover) return dry;
    if (cover===1 || cover===true) return winter;
    const a=parseInt(dry.slice(1),16), b=parseInt(winter.slice(1),16);
    const channel=shift=>Math.round((a>>shift & 255)*(1-cover)+(b>>shift & 255)*cover);
    return 'rgb('+channel(16)+','+channel(8)+','+channel(0)+')';
  }

  // A seamless field in map coordinates keeps the same drifts through pans,
  // zoom changes, chunk boundaries and loading a save halfway through a thaw.
  let drifts;
  function snowPattern(cover) {
    const side=192, step=Math.round(cover*256);
    if (!drifts) {
      const sheet=document.createElement('canvas');
      sheet.width=sheet.height=side;
      const ctx=sheet.getContext('2d'), pixels=ctx.createImageData(side,side);
      const thresholds=new Float32Array(side*side);
      const mix=(a,b,t)=>a+(b-a)*t*t*(3-2*t);
      function noise(x,y,n) {
        const u=x*n/side, v=y*n/side, i=Math.floor(u), j=Math.floor(v);
        const row=b=>mix(sample(n*n+(b%n)*n+i),sample(n*n+(b%n)*n+(i+1)%n),u-i);
        return mix(row(j),row(j+1),v-j);
      }
      for (let y=0;y<side;y++) for (let x=0;x<side;x++) {
        const height=.6*noise(x,y,16)+.28*noise(x,y,48)+.12*noise(x,y,96);
        thresholds[y*side+x]=Math.min(.84,Math.max(.16,.5+(height-.5)*1.6));
      }
      drifts={sheet,ctx,pixels,thresholds};
    }
    if (drifts.step!==step) {
      const {sheet,ctx,pixels,thresholds}=drifts;
      const fraction=step/256;
      for (let i=0;i<thresholds.length;i++) {
        const t=Math.max(0,Math.min(1,.5+(fraction-thresholds[i])*3));
        pixels.data[4*i+3]=255*(.24*fraction+.76*t*t*(3-2*t));
      }
      ctx.putImageData(pixels,0,0);
      drifts.pattern=ctx.createPattern(sheet,'repeat');
      drifts.pattern.setTransform({a:3,d:3});
      drifts.step=step;
    }
    return drifts.pattern;
  }

  function weatherLight(g, weather, daylight, time, x, y, w, h) {
    g.save();
    if (weather === 'storm' || weather === 'rain') {
      // Night lighting already cools the scene. Keep timber and ground distinct.
      g.globalAlpha *= .36 + .64*daylight;
      g.fillStyle = weather === 'storm'
        ? ramp(g,x,y,0,h,'#23345a65','#1a385640','#24577448')
        : ramp(g,x,y,0,h,'#34547647','#29516b2b','#38728732');
      g.fillRect(x,y,w,h);
    } else if (weather === 'fog') {
      g.fillStyle = ramp(g,x,y,0,h,'#d7e9e560','#a2d4d326','#ceeaea56');
      g.fillRect(x,y,w,h);
    } else if (weather === 'clear' && daylight > 0) {
      // Soft shafts of sunlight stay in world space while the camera pans.
      const offset = Math.sin(time/13000) * 13;
      g.globalAlpha *= daylight;
      for (let i=Math.floor((x-y*.46)/270)-2; i<=(x+w-y*.46)/270+1; i++) {
        const start = i*270+y*.46+offset;
        const sun = g.createLinearGradient(start,y,start+124,y-57);
        sun.addColorStop(0,'#ffed9200');
        sun.addColorStop(.28,'#fff2a516');
        sun.addColorStop(.42,'#fff7b006');
        sun.addColorStop(.52,'#fff9bb1a');
        sun.addColorStop(1,'#fff7b500');
        g.fillStyle=sun;
        g.fillRect(x,y,w,h);
      }
    }
    g.restore();
  }


  // Hand-painted 24-unit emblems, shared by the dock and the matching resource counters.
  const insignia = {
    camp: [
      ['#b74629','M2 19 9 5 15 4 22 18 14 21Z'], ['#ffcc6c','M2 19 9 5 15 20Z'],
      ['#4b3531','M6 19 9 12 11 19Z'], ['#ee7340','M11 5V1L20 3 12 5Z'],
      ['#ffe69f','M12 9 14 9 18 16 16 16Z']
    ],
    work: [
      ['#ac5b2d','M6 9h12l2 12H4Z'], ['#f3bf6b','M9 10V4Q12 1 15 4V10H13V5H11V10Z'],
      ['#de8950','M2 8H22L20 14H4Z'], ['#fff093','M10 12h4v5h-4Z']
    ],
    hammer: [
      ['#bc713a','M2 19 14 6 18 9 6 22 3 22Z'], ['#b3d2db','M7 6 11 2 17 4 22 11 19 15 12 9Z'],
      ['#fff1c0','M8 5 11 2 18 5 12 6Z'], ['#fcb544','M11 8 15 4 18 7 14 11Z']
    ],
    compass: [
      ['#e99735','M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2Z'],
      ['#285567','M12 5A7 7 0 1 0 12 19A7 7 0 1 0 12 5Z'],
      ['#fff0bb','M6 18 10 10 14 14Z'],['#ff5e33','M10 10 18 6 14 14Z']
    ],
    book: [
      ['#964224','M2 5H22V20L12 22 2 20Z'], ['#ffcf76','M2 4Q8 3 12 7V20Q7 17 2 17Z'],
      ['#fff4c2','M12 7Q16 3 22 4V17Q16 17 12 20Z'],['#d6422f','M16 5 19 4V13L17 11 16 13Z']
    ],
    mark: [
      ['#e39141','M12 1 15 8 22 6 18 13 22 18 15 17 12 23 9 17 2 18 6 13 2 6 9 8Z'],
      ['#fff0a3','M12 4 17 12 12 20 7 12Z'], ['#49cdb1','M12 7 15 12 12 17 9 12Z']
    ],
    wood: [
      ['#ba5f2d','M2 13 10 4 17 4 22 10 19 16 10 21 3 19Z'],
      ['#f7bc6c','M3 13 8 12 11 16 9 20 4 20 2 17ZM10 8 14 7 17 10 14 13 10 12Z'],
      ['#773d23','M5 15 8 16 7 18 5 17Z']
    ],
    stone: [
      ['#90a5bc','M1 15 7 6 15 4 23 14 18 20 5 20Z'],['#ebf3ed','M7 6 15 4 18 8 9 12 2 14Z'],
      ['#586680','M9 12 18 8 22 14 18 19 13 19Z']
    ],
    food: [
      ['#83b94a','M12 10Q11 2 22 2Q21 10 12 10Z'],['#f5ba31','M11 10C-2 3 2 22 11 21C22 23 24 4 11 10Z'],
      ['#fb7342','M12 11Q21 5 20 14Q19 22 11 21Z'],['#fff5b0','M5 12 9 11 6 15Z']
    ],
    meds: [
      ['#ded9c6','M2 9Q2 6 5 6H19Q22 6 22 9V18Q22 21 19 21H5Q2 21 2 18Z'],
      ['#df4d38','M10 8H14V12H18V16H14V20H10V16H6V12H10Z'], ['#fcd381','M8 6V3H16V6H14V5H10V6Z']
    ]
  };
  const crestImages = new Map();
  function emblem(element, key) {
    if (!Object.hasOwn(insignia, key)) {
      element.style.removeProperty('--emblem');
      return;
    }
    if (!crestImages.has(key)) {
      const paths = insignia[key].map(([color,d]) => '<path fill="' + color + '" d="' + d + '"/>').join('');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="#382531" stroke-width="1" stroke-linejoin="round">' + paths + '</svg>';
      crestImages.set(key, 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")');
    }
    element.style.setProperty('--emblem',crestImages.get(key));
  }


  const sprig = new Path2D('M0 6Q-8 7-10 3L-6 3Q-10 1-10-2Q-5-3-1 2L-2-3Q1-2 2 1Q6-4 11-3Q10 1 6 2L10 3Q7 7 0 6Z');
  const stems = new Path2D('M0 5Q-3-1-5-5M0 4Q1 2 1-9M0 5Q3 1 6-5');
  const leafLight = new Path2D('M-9-1Q-6-2-1 4L-6 1ZM3 3Q6-2 10-2L7 .4ZM-8 3.5-2 4.2-5 5ZM3 4 8 3 6 4.3Z');
  const blossom = new Path2D('M-1.6-2Q0-5.8 1.7-2Q5.4-2 2.6.9Q3.1 4.5 .2 2.8Q-3 4.7-2.5 1Q-5.7-1.6-1.6-2Z');
  function herbs(g) {
    oval(g, 1,5,10,2.4,'#1c344469');
    paint(g,sprig,ramp(g,0,-3,0,9,'#b3da56','#499848','#16505b'),'#182e38',1.2);
    paint(g,leafLight,'#d5e66c');
    line(g,stems,'#244035',1.22);
    for (const [x,y,angle] of [[-5.5,-4.5,-.4],[6,-5,.5],[.5,-8.7,0]]) {
      g.save();g.translate(x,y);g.rotate(angle);
      paint(g,blossom,ramp(g,0,-3,0,6,'#ffeaf1','#ff87b3','#ae357c'),'#44223f',1.12);
      oval(g,0,.32,1.59,1.4,'#b03b6d');
      oval(g,-.14,-.16,1.2,1.05,'#ffe66e');
      oval(g,-.49,-.55,.61,.45,'#fffada');
      g.restore();
    }
  }

  // Fireflies and drifting seeds are attached to patches of vegetation in the world.
  function pollen(g, x, y, pos, time, daylight) {
    if (sample(pos + 3771) > .27) return;
    const clock = time / 1320 + 92 * sample(pos+23);
    const pulse = .5 + Math.sin(clock * 2.8) * .5;
    const px = x + 12 + Math.cos(clock * .71) * 11;
    const py = y + 6 + Math.sin(clock * .87) * 9;
    g.save();
    g.globalAlpha *= .17 + .78 * pulse;
    if (daylight < .64) {
      oval(g,px,py,4.2,4.2,'#eeff601b');
      oval(g,px,py,2.3,2.3,'#e5ff6b54');
    }
    oval(g,px,py,1.16,.83,daylight < .64 ? '#ffff98' : '#fff8c7',clock);
    g.restore();
  }

  // Miniatures use a fixed projection. The ground contact is at (0,7),
  // the roof faces the sun to the left, and the short gable faces the player.
  const contour = '#302335';
  const shape = (g, d, fill, edge = contour, width = 1.05) => paint(g,new Path2D(d),fill,edge,width);
  const stroke = (g, d, color, width) => line(g,new Path2D(d),color,width);
  const burnish = (g, light, mid, shade) => ramp(g,-6,-8,12,12,light,mid,shade);
  const cabinRoofs = {
    hut:['#ffbd55','#db5930','#792e38'], damagedHut:['#ce9e6d','#876253','#4b3843'],
    infirmary:['#8be2c8','#35929b','#29456b'], pantry:['#ffdc7f','#bc833d','#71412b'],
    oldMill:['#ecaf63','#ac543a','#673243']
  };
  function cottage(g,snow,type) {
    const broken=type==='damagedHut', medic=type==='infirmary', storage=type==='pantry';
    const [light,mid,shade]=cabinRoofs[type];
    if(storage) g.scale(1,.82);
    shape(g,'M-9-6-4-12 9-5 9 5 3 8-9 6Z',burnish(g,'#ffdf97',broken?'#ac8661':'#dfa466','#ae6941'));
    shape(g,'M3-6 10-5 9 5 3 8Z','#825044','#462637',.87);
    stroke(g,'M-8 5 3 6 9 4M-7-4V5M2-4 2 6','#654037',1.14);
    if(type==='hut' || broken){
      shape(g,'M4-9 4-16 8-15 8-5Z','#996547');
      shape(g,'M3.3-16 4-17H9V-14H3.2Z','#e4bc88');
      stroke(g,'M4-12 7-11','#f1b269',.8);
    }
    shape(g,'M-12-3-5-14 3-13Q6-8 12-4L4-2-4-4Z',burnish(g,light,mid,shade));
    shape(g,'M-5-14Q.4-6 5-2L12-4 3-13Z',ramp(g,0,-12,7,9,mid,shade),'#49283a',.84);
    shape(g,'M-11-3-5-13 3-2Z',broken?'#966b49':'#ffcc7e','#6a3931',.8);
    stroke(g,'M-11-3-5-13 4-2M-4-13 2.6-12.4',light,1.12);
    stroke(g,'M-5-9-5-4M-8-4 0-3M1-7 6-8M3-5 9-6','#703234',.84);
    stroke(g,'M.7-8 3-8.6M3-6 5-6.4',light,.6);
    if(snow) shape(g,'M-12-3-5-15 3-14 7-9 3-10 2-9-4-12-8-6-9-7Z','#e4f2fb','#6984a2',.6);
    if(broken) {
      shape(g,'M-2-12 3-9 4-11 7-7 2-6 0-8-3-7Z','#342737');
      stroke(g,'M-7-1 0 6M-6 5 1-1','#694533',1.86);
      stroke(g,'M-7-1.6 0 5.4M-6 4.5 .4-1.5','#f1b370',.72);
    } else if (medic) {
      shape(g,'M-8-3-1-3 2-1 1 6-8 5Z','#fff2c7','#694638',.7);
      stroke(g,'M-3.5-1.3V4M-6 1.3H-1','#cc3340',2.03);
    } else if (storage) {
      shape(g,'M-10-2 2-1V6L-10 5Z','#aa642d');
      stroke(g,'M-9 0 1 5M-9 4 1 0','#ffcf69',1.26);
      stroke(g,'M-10-3-4-8 1-2','#eac176',1);
      for (let i=0;i<3;i++) oval(g,-7+i*3,-2.8,1.44,1.8,['#b93429','#f49228','#62934b'][i]);
    } else {
      shape(g,'M-6 6V1Q-3-4 0 1V7Z','#673b32');
      stroke(g,'M-4.9 1V5M-3 0V6','#ad6840',.7);
      oval(g,-1.3,3,.72,.69,'#ffe381');
      stroke(g,'M-7 7 0 8','#ffe6ab',.92);
    }
    shape(g,'M5-1 8-2 8 2 5 3Z',broken?'#382438':'#ffd66c','#452d38',.84);
    if(!broken) stroke(g,'M6-1V1','#fff9bd',.94);
    if(type==='oldMill'){
      oval(g,4,2,7.2,7.1,'#362634');
      oval(g,4,2,6,6,'#ecae57');
      oval(g,4,2,4.6,4.6,'#754a36');
      stroke(g,'M-1 2H9M4-3V7M1-1 7 5M1 5 7-1','#f5bd6d',1.12);
      oval(g,4,2,1.7,1.7,contour);
    }
  }
  function watchfire(g) {
    shape(g,'M-9 7-5-9H5L9 7H5L2-6H-2L-5 7Z',burnish(g,'#feda79','#ae6131','#804338'));
    stroke(g,'M-6 5 5-5M6 5-5-5',contour,2.4);
    stroke(g,'M-6 5 5-5M6 5-5-5','#cc8143',1.06);
    shape(g,'M-7-9V-6L-2 1 1-7 6-9Z','#bb3443');
    stroke(g,'M-4-6-2-3 0-6','#ffc455',.95);
    shape(g,'M-9-11 9-11 6-6H-6Z',burnish(g,'#ffe2a1','#b16435','#64393b'));
    shape(g,'M-6-11Q-8-15-3-18L-3-15Q1-18 0-23Q6-20 4-16L7-18 6-11Z','#ff712a');
    shape(g,'M-4-11Q-4-14-1-14L2-19 2-13 4-14 3-11Z','#fff08a',null);
    stroke(g,'M-7-9H7','#f89e46',1.12);
  }
  function logStump(g,snow) {
    shape(g,'M-6-3 6-3 6 2 10 5 5 5 4 8 1 6-4 7-5 5-10 6-7 2Z',burnish(g,'#dfa052','#aa6535','#6b3640'));
    stroke(g,'M-6 2-8 4M-3 4-4 6M2 3 3 5M5 0 7 4','#693533',.88);
    oval(g,0,-2.5,7.22,4.3,contour);
    oval(g,0,-2.8,6.12,3.36,snow?'#e7f2ef':'#ffcf77');
    oval(g,0,-2.7,4.16,2.35,'#c27f46');
    oval(g,.3,-2.7,3.23,1.57,'#eeb565');
    oval(g,.3,-2.7,1.7,.77,'#aa6538');
    stroke(g,'M3-3 6-5','#683937',.7);
  }
  function reedBed(g,snow) {
    oval(g,0,6,11,3.8,'#31595f');
    oval(g,0,5,10,2.6,'#65af9d');
    shape(g,'M-7 6-11-3-5 3-6-6 0 3 2-6 4 3 10-2 7 6Z',snow?'#bccdaf':'#7a9d42','#30523e',.9);
    for(const [x,y,a] of [[-6,-6,-.26],[-1,-10,.13],[5,-7,.35]]) {
      g.save();g.translate(x,y);g.rotate(a);
      stroke(g,'M0 0V14','#263c37',1.66);stroke(g,'M-.23 0V13','#d2cd6a',.78);
      oval(g,0,0,1.77,3.84,'#442e32');
      oval(g,-.24,-.4,1.03,2.89,'#c77d33');
      oval(g,-.6,-1.2,.46,1.6,'#ffde84');
      g.restore();
    }
    stroke(g,'M-9 5-5 6M-1 7H5','#d0edc0',.74);
  }
  function paddock(g) {
    shape(g,'M-9-5V7H-6V-5ZM6-5V7H9V-5Z','#c27d40');
    shape(g,'M-11-9-8-11 11-10 10-1-11 0Z',burnish(g,'#ffdb80','#cb8c49','#8e502d'));
    stroke(g,'M-6-8-4-5M6-8 4-5',contour,1.65);
    shape(g,'M-5-7Q0-10 5-7L2-2H-2Z','#fff2c8',contour,.83);
    oval(g,-2,-5,.68,.78,contour);oval(g,2,-5,.68,.78,contour);
    shape(g,'M-6 6-9 2-5 3-3 0 1 2 5 1 8 6Z','#f4be4e','#885031',.89);
    stroke(g,'M-5 5-3 2M0 6 2 3','#fff088',.76);
  }
  function headstone(g) {
    shape(g,'M-10 4-5-1 4-2 10 4 5 8-6 8Z','#856144','#42323a');
    shape(g,'M-6 3-7-7Q-4-15 2-12L6-9 6 4Z',burnish(g,'#e2e0cc','#a4acc0','#5b6280'));
    shape(g,'M-5 2-6-7Q-4-13 1-11L3-9 3 3Z','#bbc3bf');
    stroke(g,'M-1-8V0M-4-5H1','#4d4860',1.58);
    stroke(g,'M-7 5-4 4 2 5 6 3','#9aa74e',1.52);
    oval(g,-4,4,1.7,1.25,'#f3d683');
  }
  function reservoir(g) {
    shape(g,'M-10-5H10L8 5Q0 10-8 5Z',burnish(g,'#ecae5c','#b97137','#692f31'));
    stroke(g,'M-6-1-5 5M-2 1V7M2 1V7M6 0 5 5','#582d2f',.78);
    stroke(g,'M-9 2Q0 6 9 2',contour,2.42);
    stroke(g,'M-9 1.6Q0 5.6 9 1.6','#a5b2b8',1.22);
    oval(g,0,-4.6,10.87,5.84,contour);
    oval(g,0,-4.9,9.73,4.93,'#e8b064');
    oval(g,0,-4.61,8.52,4.1,'#493338');
    oval(g,0,-3.5,7.21,2.86,'#222338');
    shape(g,'M0-.3Q5 5 0 6Q-5 5 0-.3Z','#5ccce5');
    oval(g,-.79,3,.54,1.13,'#dcfcff',.23);
  }
  // The cached facade and the moving door share the same jamb and threshold.
  const cabinPanel = new Path2D('M-8.4 6.7V-16.7H4V6.7Z');
  function cabinDoor(g,plumbed,open=0) {
    g.save();
    g.translate(.2,-1);
    g.scale(1.12,1.15);
    if (open) {
      paint(g,cabinPanel,'#342737',contour,1.3);
      g.translate(-8.4,0);
      g.transform(1-open*.86,open*.24,0,1,0,0);
      g.translate(8.4,0);
    }
    paint(g,cabinPanel,plumbed ? ramp(g,-7,-15,4,7,'#92d6c6','#4d9d9e','#2d586d') :
      ramp(g,-7,-15,4,7,'#f0b066','#bd7241','#83403a'),contour,1.18);
    if (plumbed) {
      stroke(g,'M-6 4V-14H1V4Z','#326172',.95);
      shape(g,'M-2.4-14Q-9-6-2.4-5Q4-6-2.4-14Z','#b7faff');
      stroke(g,'M-4-8Q-4-7-3-7','#ffffff',1.1);
    } else {
      stroke(g,'M-4.5-16V6M-.1-16V6','#8c4a34',.84);
      stroke(g,'M-7-3H-4M-7 4H-4',contour,1.55);
      stroke(g,'M-6 1L-5 3M-1-4V1','#e9a15d',.87);
      shape(g,'M-.6-14Q-6-14-6-10Q-6-5-1-6Q.6-6 1-8Q-4-8-.6-14Z','#ffdf85','#653134',1);
    }
    stroke(g,'M-7-15.5H3M-7 5.4H3',plumbed?'#acdccc':'#f1ae60',1);
    oval(g,2,-1,1.8,1.9,contour);
    oval(g,2,-1.3,1.1,1.1,'#ffd77e');
    g.restore();
  }
  function outhouse(g,snow) {
    shape(g,'M-10.6 8V-21L-2-29 10-23V5L6 8Z',burnish(g,'#f1bc72','#a35d39','#633748'));
    shape(g,'M6-20L10-23V5L6 8Z','#58394b');
    stroke(g,'M8-18V4M-10-19V6','#d8874f',.94);
    cabinDoor(g,false);
    stroke(g,'M-9 7.5H4.6','#efb568',1.1);
    g.save();
    g.translate(0,-3.5);
    shape(g,'M-12-17L-3-28 4-30 12-20 7-17-2-25-10-15Z',ramp(g,-3,-28,3,-17,'#88bd97','#477466','#364357'));
    stroke(g,'M-2-27L6.7-18M1-28L9-19','#294554',.94);
    stroke(g,'M-11-17L-3-27.5 4-29.5 11-20',snow?'#e7f6fe':'#bdd890',snow?2.45:1.35);
    g.restore();
  }
  function screen(g,snow) {
    shape(g,'M-10-8L-4-12 3-9 10-12V5L3 8-4 5-10 8Z',burnish(g,'#ffdc98','#c58950','#72444b'));
    shape(g,'M-4-11L3-8V7L-4 4Z','#ac6355');
    stroke(g,'M-9-5L-4-8 3-5 9-8M-9 5L-4 2 3 5 9 2','#863e43',1.6);
    stroke(g,'M-10 8V-8M-4 6V-12M3 9V-9M10 6V-12',contour,1.7);
    stroke(g,'M-10-8L-4-11 3-8 10-11',snow?'#f4fcff':'#ffe6ae',1.35);
  }
  function washstand(g) {
    shape(g,'M-8 6V-2H8V6L5 8 4 2H-4L-5 8Z',burnish(g,'#db934b','#a55e42','#4d3448'));
    shape(g,'M-10-5Q-9 4 0 4Q9 4 10-5Z',burnish(g,'#fff5ce','#b5dddf','#537090'));
    oval(g,0,-5,10.5,4.6,contour); oval(g,0,-5,9.3,3.55,'#eeedd7'); oval(g,0,-4.6,7.6,2.5,'#3296b2');
    stroke(g,'M-6-4L0-3.5','#affafa',1.3);
    shape(g,'M3-7V-13H-2L-3-10H0V-7Z','#e7ae54');
    oval(g,-2,-7,1,1.6,'#a7ffff');
  }
  function bath(g,snow) {
    shape(g,'M-10.6-23L-4-27 10-25V5L6 8H-10.6Z',burnish(g,'#c2ffed','#468e99','#33405c'));
    shape(g,'M6-21L10-24V5L6 8Z','#324964');
    stroke(g,'M8-20V2L10 3','#cc8050',1.65);
    stroke(g,'M7-12H9M7 0H9','#ffda86',1.22);
    cabinDoor(g,true);
    shape(g,'M-11-25L-6-30H9L12-25 6-21H-11Z',ramp(g,0,-29,1,-21,'#fff5cd','#c4d9d8','#7d83a4'));
    stroke(g,'M-10-25L-6-29H8',snow?'#fff':'#fff7e2',snow?2.4:1.4);
    stroke(g,'M-10-24H5L10-26M-8 7.4H4','#ffcf81',1.3);
  }
  function stoneHearth(g,snow) {
    // Low fieldstone arch, broad hearthstone and a little terracotta flue.
    shape(g,'M1-7V-14L7-13V-5Z',burnish(g,'#de9061','#a6543b','#52313b'));
    shape(g,'M0-15L6-16 9-14 8-12 1-12Z',snow ? '#f6f7ee' : '#f1a66d');
    shape(g,'M-10 3V-2Q-8-10 1-10L7-8 10-4V4L5 7H-7Z',burnish(g,'#e5c396','#a4876f','#525368'));
    shape(g,'M6-7L10-4V4L5 7 4 0Z','#565368');
    shape(g,'M-6 5V-1Q-2-8 3-2L4 5Z','#302030');
    stroke(g,'M-9-3L-6-2M-6-7L-4-4M0-9L-1-5M4-7L2-4M4 0L9-1M-10 1H-7',contour,.97);
    stroke(g,'M-9-3Q-6-9 0-9L5-7',snow ? '#f7ffff' : '#ffe3b5',1.45);
    shape(g,'M-11 4L-6 3H5L10 5 6 8H-9Z',burnish(g,'#edc394','#ac7454','#5e454a'));
    stroke(g,'M-5 2L1 0M-3 0L2 2','#d4773b',1.55);
    stroke(g,'M-8 6L4 6','#ffce83',.88);
  }
  function furnace(g) {
    shape(g,'M-9-3H9L7 6H5L3 1H-3L-5 6H-7Z',burnish(g,'#bc8967','#6b4d45','#393243'));
    oval(g,0,-1.7,10.8,5.5,contour);
    oval(g,0,-2.14,9.95,4.38,'#dc9252');
    oval(g,0,-2,8.52,3.54,'#69283a');
    for (let i=0;i<6;i++) oval(g,-6.84+i*2.7,-1,1.4,1.13,i%2?'#bc6a42':'#8c5038');
    stroke(g,'M-6-3L4-1M-4-1L5-3','#e49f68',1.3);
    stroke(g,'M-6 3H6','#b36836',.92);
  }
  function dynamo(g,snow) {
    shape(g,'M-10 3-6 0H11V5L7 8H-10Z',burnish(g,'#ae9273','#79605a','#343045'));
    shape(g,'M3-5V-15H8V-5Z',burnish(g,'#c7cabb','#6b7291','#292942'));
    shape(g,'M2-16Q5-18 9-16V-14H2Z',snow ? '#f4fcff' : '#db9451');
    shape(g,'M-4-6Q-3-12 5-10L10-7V3L7 5H-5Z',burnish(g,'#ffb746','#c55223','#5c3040'));
    shape(g,'M2-4 9-5V2L2 3Z','#261d33');
    stroke(g,'M4 1 5-2M7 0 7.5-2','#ffb438',1.45);
    oval(g,-4,-1,7.48,7.86,contour);
    oval(g,-4,-1,6.45,6.8,burnish(g,'#fff5b4','#ffba43','#a64a1a'));
    oval(g,-4,-1,4.52,4.86,'#4e3241');
    stroke(g,'M-4-6V4M-8-3-0 1M-8 1 0-3','#e99330',1.25);
    oval(g,-4,-1,2.1,2.1,'#ffe9a7');
    stroke(g,'M-9-5Q-6-10-1-7',snow ? '#f4fcff' : '#ffed90',1.26);
  }
  function accumulators(g,snow) {
    for (const x of [-5,5]) {
      g.save(); g.translate(x,0);
      shape(g,'M-4 4V-9L-2-11H4V4Z',burnish(g,'#efffd5','#3ad6ac','#194b60'));
      shape(g,'M-4-9V-11L-2-13H4V-10L2-9Z',snow ? '#eaffff' : '#f7be52');
      stroke(g,'M0-12V-15',contour,3.8);
      stroke(g,'M0-13V-14','#ffc854',2.45);
      stroke(g,'M-2-7V-3','#ebffdb',1.21);
      g.restore();
    }
    shape(g,'M-10-1H8L10-4V5L8 8H-10Z',burnish(g,'#6d8584','#2e4550','#20233e'));
    stroke(g,'M-9 5H7V0','#9cbab3',1.2);
    shape(g,'M0-6H4L1-1H5L-3 7-1 1H-5Z','#ffe578',contour,.83);
  }
  function coolingTower(g,snow) {
    oval(g,0,5,11,3.65,contour);
    oval(g,0,4.8,10,2.56,'#465171');
    shape(g,'M-8-13Q-4-5-10 4Q0 8 10 4Q4-5 8-13Z',ramp(g,-9,0,18,0,'#e1bd91','#fff9de','#b9cee1','#627092'));
    shape(g,'M-7-8Q0-5 7-8L6.9-4Q0-1-6.9-4Z','#297fb7','#2f5681',.58);
    stroke(g,'M-6 3-5 0M-2 4-2 1M2 4 2 1M6 3 5 0','#586183',1);
    oval(g,0,-13,9.3,3.79,contour);
    oval(g,0,-13,8.35,2.97,snow ? '#f5ffff' : '#ffecc1');
    oval(g,0,-13,6.5,1.9,'#354365');
    stroke(g,'M-4-12Q0-14 4-12','#78ebff',1.1);
  }
  function radiator(g) {
    shape(g,'M-9-8 7-11 10-9V5L8 7H-8Z',burnish(g,'#f7ab4a','#a93f29','#4e2b37'));
    shape(g,'M-10-6 8-7 8 4 6 6-10 5Z','#742936');
    for(let i=0;i<4;i++){
      const x=-8.28+i*4.2;
      g.save();g.translate(x,0);
      shape(g,'M0 5V-7L2-9 4-8 2.8-6V4L2 6Z',ramp(g,0,-7,0,13,'#fff1a7','#ff9d34','#af3520'),'#562733',.83);
      stroke(g,'M.83-5V1','#ffe670',.72);
      g.restore();
    }
    stroke(g,'M-8 6V7M6 6V7',contour,2.53);
    oval(g,8,-9.6,2.4,1.8,contour);
    oval(g,8,-10,1.8,1.12,'#ffb25d');
  }
  function chiller(g) {
    shape(g,'M-10-8-5-12H10V4L6 7H-10Z',burnish(g,'#c8ffff','#5896af','#304563'));
    shape(g,'M-10-8H6V7H-10Z',burnish(g,'#e2fff7','#7ab7c6','#4c7d9c'));
    stroke(g,'M7-8 10-11M8-5V2',contour,.82);
    oval(g,-2,-.55,7.23,7.15,'#152c44');
    for(let i=0;i<4;i++){
      g.save();g.translate(-2,-.6);g.rotate(i*Math.PI/2);
      shape(g,'M0 0Q-7-5-1-6Q3-6 1-3Z',ramp(g,-3,-5,2,4,'#fffde1','#95f8ff','#36bcd6'),null);
      g.restore();
    }
    oval(g,-2,-.5,2.28,2.28,'#395884');
    oval(g,-2,-.58,1.42,1.42,'#e4ffef');
    stroke(g,'M-6-10H4','#f4f9d1',.79);
  }
  function stakeWall(g) {
    for(const x of [-7,-2,3,7]) {
      g.save();g.translate(x,0);
      shape(g,'M-3 6-2-4 1-9 3-4 2 6Z',burnish(g,'#ffc763','#a75732','#743432'));
      shape(g,'M-2-4 1-8 2-4Z','#ffe296',null);
      g.restore();
    }
    shape(g,'M-11 2 10-3 11 1-10 6Z','#844432');
    stroke(g,'M-9 2.5 9-1.6','#d79041',.76);
    oval(g,-7,3,.83,.83,'#ffcf66');oval(g,7,0,.83,.83,'#ffcf66');
  }
  function wildSpring(g,snow) {
    shape(g,'M-12 0-9-5-6-4-3-7 6-7 11-2 11 4 5 7-3 8-10 5Z',burnish(g,'#d7c289','#827971','#405469'));
    oval(g,.3,.28,9.76,5.63,'#153f51');
    oval(g,.3,.67,8.85,4.73,ramp(g,0,-4,0,9,'#276d93','#37c7c1','#94e8c8'));
    shape(g,'M-8-4-4-11 0-12 6-9 8-4 3-2-2-4Z',burnish(g,'#e1ddc2','#9290a4','#3a4962'));
    shape(g,'M-7-6-4-10 0-11 5-9 0-8-3-6Z',snow?'#f0fcff':'#a2bb5a',null);
    shape(g,'M-3-5 1-6Q1-2 4 0L1 2-4 0Z','#74e7ee','#294f62',.62);
    stroke(g,'M-2-4-2-1M-6 2Q-1 5 5 2M0 0H4','#f8fff8',.8);
    oval(g,5.53,4.33,2.4,1.22,'#548c50',-.43);
    oval(g,6.45,3.54,1.02,.91,'#ffc573');
  }
  function shoal(g) {
    for(const [x,y,a,size] of [[-2,-4,-.23,1],[2,3,.24,.8]]) {
      g.save();g.translate(x,y);g.rotate(a);g.scale(size,size);
      shape(g,'M-8 0Q-4-5 4-2L9-5 8 2 4 1Q-5 5-8 0Z',ramp(g,0,-4,0,7,'#488496','#9fdfde','#fffad3'),'#222b42',1.18);
      stroke(g,'M-4-1Q-2 1-3 2M4-2 5 1','#41677d',.73);
      oval(g,-5.24,-.26,.75,.73,'#141e33');
      stroke(g,'M-6 4Q-2 5 3 4','#a7fff5',.78);
      g.restore();
    }
  }
  function ruins(g,snow,type) {
    if(type==='ruins') {
      shape(g,'M-10 6-9-10-5-13-3-11-3-6 3-7 3-11 8-10 10 5 4 5 1 1-3 2-4 6Z',burnish(g,'#c7b99f','#908896','#48506a'));
      stroke(g,'M-8-8-3-7M-9-3H-4M2-4H9M4-1H9M6-9V-5M-6-7V-3','#514156',.72);
      stroke(g,'M-9-10-5-12-3-10M3-10 7-9',snow?'#e7f2ff':'#e5cd99',1.64);
      shape(g,'M-5 4V-1Q-5-4-2-4H3Q6-4 6 0V4Z','#b15b31');
      stroke(g,'M-5 0H6','#3c2732',1.36);
      stroke(g,'M-4-2H5M0-1V2','#ffe08c',1.22);
    } else if(type==='clearedMill'){
      shape(g,'M-9 3-7-8-4-5-3-10 0-8-2 2 6-7 9-5 5 5Z','#995633');
      stroke(g,'M-7 1-6-5M-4-1-3-7M1 1 6-5','#f0bf79',1.21);
      oval(g,4,.5,5.4,5.7,contour);
      oval(g,4,.5,4.35,4.51,'#df9345');
      oval(g,4,.5,3.2,3.17,'#614043');
      stroke(g,'M0 .5H8M4-4V5','#edb856',1.13);
    }
    for (const [x,y,k] of [[-7,5,.44],[6,5,.51],[0,6,.31]]) {
      g.save();g.translate(x,y);g.scale(k,k);
      paint(g,looseRock,'#777482',contour,1.9);
      paint(g,looseTop,snow?'#ebf3ff':'#ceb795');g.restore();
    }
    g.save();
    g.translate(-3,4);
    g.scale(.62,.67);
    paint(g,rootLeaves,snow?'#e6f4f8':'#799343','#273f32',.8);
    g.restore();
  }
  function medicinePlot(g,snow) {
    shape(g,'M-11-6H10L11 7H-11Z','#90502d');
    shape(g,'M-10-6H10L10 4H-10Z','#593236','#d29144',1.26);
    for(const [x,y] of [[-5,-3],[4,-4],[.4,2]]) {
      g.save();g.translate(x,y);g.scale(.6,.59);
      herbs(g);g.restore();
    }
    stroke(g,'M-9 5H9','#ffc766',.88);
    if(snow) stroke(g,'M-9 6H5','#e7f6ff',1.13);
  }
  const landmarks = {
    latrine:outhouse, privacyScreen:screen, washstand, bathroom:bath,
    ruins, clearedRuin:ruins, clearedMill:ruins, spring:wildSpring, fishing:shoal, herbs:medicinePlot,
    hut:cottage, damagedHut:cottage, infirmary:cottage, pantry:cottage, oldMill:cottage,
    beacon:watchfire, stump:logStump, reeds:reedBed, pen:paddock, grave:headstone, cistern:reservoir,
    heater:radiator, cooler:chiller, hearth:stoneHearth, stove:furnace, barricade:stakeWall,
    generator:dynamo, battery:accumulators, powerStation:coolingTower
  };
  function miniature(g,type,snow) {
    if(type!=='fishing'){
      oval(g,1,6.8,11.8,3.48,'#2924424d');
      oval(g,0,6.1,9.38,2.08,'#271b3483');
    }
    landmarks[type](g,snow,type);
    if(snow && type==='pen') stroke(g,'M-9-10H10','#e3f7fc',1.64);
  }

  const lampCap = new Path2D('M-6-9-3-12H3L6-9 4-8H-4Z');
  const lampGlass = new Path2D('M-4-8 4-8 3-1H-3Z');
  function lantern(g) {
    oval(g,0,6,5.6,2.2,'#392431');
    oval(g,0,5.5,4.2,1.37,'#ce7636');
    g.fillStyle='#452e2c'; g.fillRect(-1.75,-1,3.5,7);
    g.fillStyle='#f8b451'; g.fillRect(-1,-1,.91,6);
    paint(g,lampGlass,ramp(g,-3,-5,6,0,'#ff9b27','#fff5a8','#fd9a2c'),'#392631',1.2);
    paint(g,lampCap,ramp(g,-5,-11,9,0,'#ffdc6b','#cd7129','#823237'),'#392631',1.2);
    oval(g,0,-12.1,1.66,1.35,'#51282a');
    oval(g,-.3,-12.5,.87,.69,'#ffda79');
    line(g,new Path2D('M-4-.8H4M-2-8-1-2M2-8 1-2'),'#643832',.88);
  }
  function bench(g, vertical) {
    const w = vertical ? 4.2 : 10, h = vertical ? 9 : 3.4;
    oval(g,1,h*.65,w+1,3,'#39253860');
    for (const s of [-1,1]) {
      g.fillStyle='#472632'; g.fillRect(s*(w-1.6)-1.44,h-2.6,2.88,5.45);
      g.fillStyle='#d27b36'; g.fillRect(s*(w-1.6)-.74,h-.43,1,2.2);
    }
    g.fillStyle = '#46262b'; g.fillRect(-w,-h-2,2*w,2*h+2);
    g.fillStyle = ramp(g,-w,-h,2*w,h,'#ffdb86','#d48b43','#ad5d33');
    g.fillRect(-w+.87,-h-1,2*w-1.74,2*h-.57);
    g.fillStyle = '#864034';
    if (vertical) g.fillRect(-.44,-h-1,.88,h*2-.5);
    else g.fillRect(-w+1,-1.7,2*w-2,.82);
    g.fillStyle = '#ffe199'; g.fillRect(-w+1,-h-1,2*w-2,.77);
    g.fillStyle = '#a35734'; g.fillRect(-w+1,h-1.7,2*w-2,1.1);
    for (const sign of [-1,1]) {
      const x = vertical ? 0 : sign*(w-2.9), y = vertical ? sign*(h-2.7)-1.2 : -1.25;
      g.fillStyle = '#5725318c';
      if (vertical) g.fillRect(-w+1,y-.9,w*2-2,1.84);
      else g.fillRect(x-.92,-h-1,1.84,h*2-.55);
      oval(g,x,y,1.04,.98,contour);
      oval(g,x-.21,y-.25,.68,.57,'#ffde84');
    }
  }

  const pennant = new Path2D('M-9-21H9V-8L0 0-9-8Z');
  const house = new Path2D('M-5-13 0-18 5-13 4-13V-8H1V-12H-1V-8H-4V-13Z');
  function pin(g, x, y, tint, own) {
    g.save(); g.translate(Math.round(x),Math.round(y));
    line(g,pennant,'#1c1c2b',3.3);
    paint(g,pennant,tint,'#ffe19a',1.2);
    if (own) paint(g,house,'#fff4bf','#432834',.76);
    else {
      g.translate(0,-12); g.scale(1.7,1.75);
      paint(g,stitch,'#fff2bb','#2a2936',.72);
    }
    g.restore();
  }
  function atlasEdge(g,x,y,w,h) {
    g.save();
    g.strokeStyle = '#cfac6c'; g.lineWidth = 1.65;
    g.strokeRect(x+1.5,y+1.5,w-3,h-3);
    g.strokeStyle = '#263140'; g.lineWidth = 1;
    g.strokeRect(x+3,y+3,w-6,h-6);
    const corner = new Path2D('M0 0H29L19 5H10L5 10V19L0 29Z');
    for (const dx of [0,1]) for (const dy of [0,1]) {
      g.save(); g.translate(x+w*dx,y+h*dy);g.scale(dx?-1:1,dy?-1:1);
      paint(g,corner,'#b17f43','#ffe39b',.8);
      oval(g,4,4,2.5,2.5,'#193542');
      oval(g,4,4,1.48,1.48,'#ace7d6');
      g.restore();
    }
    g.restore();
  }


  // Both ends of a shelf have the same raised lip. Swap the footprint axes, never the light.
  const jar = new Path2D('M-2-4Q-4-2-2 0H2Q4-2 2-4L1-5H-1Z');
  const hanging = new Path2D('M-2-3Q0-5 2-3L1 3 2 6-1 7-2 4Z');
  function rack(g, x, y, dx, dy, drying) {
    const wide = !dy, w = wide ? 21 : 9.5, h = wide ? 8 : 20;
    g.save();
    g.translate(x+12+dx*12,y+12+dy*12);
    oval(g,1,h-1,w+1,4.4,'#291d327d');
    for (const sign of [-1,1]) {
      const px = sign * (w-1.6);
      g.fillStyle='#42242a';g.fillRect(px-1.92,-h-1,3.84,2*h+3.4);
      g.fillStyle='#c6824b';g.fillRect(px-1,-h,1.9,2*h+.6);
    }
    if (!drying) {
      g.fillStyle='#593636';
      g.fillRect(-w+3,-h,2*w-6,2*h);
    }
    const rows = wide ? 2 : 4;
    for (let row=0; row<=rows; row++) {
      const py = -h+row*(2*h/rows);
      if (drying && row%2 === 1) continue;
      g.save();g.translate(0,py);
      if (row && !drying) {
        const slots = wide ? 5 : 2;
        for (let i=0; i<slots; i++) {
          g.save();g.translate((i-(slots-1)/2)*7,-2);
          const tone = ['#d77d45','#78aba4','#e5b863','#b05c49'][(i+row)%4];
          paint(g,jar,tone,'#352129',.68);
          oval(g,-.9,-2.61,.68,1.2,'#fff0bf93');
          oval(g,0,-5,1.99,.9,'#ffda87');
          g.restore();
        }
      }
      g.fillStyle='#48262b';g.fillRect(-w-.45,-2,w*2+.9,3.94);
      g.fillStyle=ramp(g,0,-1.7,0,3,'#ffcc7c','#be6f39','#82442f');
      g.fillRect(-w,-1.24,w*2,2.38);
      for (const sign of [-1,1]) oval(g,sign*(w-1.5),-.12,.66,.63,'#46303a');
      if (drying && row<rows) {
        for (let i=0; i<(wide?6:2); i++) {
          g.save();g.translate((i-(wide?2.5:.5))*6,4.5);
          g.rotate(i%2 ? -.16 : .1);
          paint(g,hanging,i%2 ? '#c75736' : '#9d4030','#47252a',.9);
          line(g,new Path2D('M-1-3-.54 2M0-4V-6'),'#ffbc73',.68);
          g.restore();
        }
      }
      g.restore();
    }
    g.restore();
  }
  function placeSetting(g, vertical) {
    const w = vertical ? 16 : 11, h = vertical ? 10 : 15;
    g.fillStyle = '#5420369c'; g.fillRect(-w/2+.6,-h/2+.8,w,h);
    g.fillStyle = ramp(g,-w/2,-h/2,w,h,'#ed7442','#bc3735','#782739');
    g.fillRect(-w/2,-h/2,w,h);
    g.fillStyle = '#ffd685';
    for (const side of [-1,1]) g.fillRect(-w/2,side*(h*.5-1.39)-.36,w,.72);
    oval(g,.42,.93,5.5,3.33,'#552033b0');
    oval(g,0,0,5.17,3.04,'#fff0c1');
    oval(g,0,-.17,3.67,1.74,'#99532c');
    oval(g,-1.7,-.82,1.53,1.3,'#f54335');
    oval(g,1,-1.24,1.61,1.57,'#ffb328');
    oval(g,-.1,-2.46,.92,.54,'#53813f');
  }

  function furrows(g, x, y, index, mask, snow, raised) {
    const l = mask & 1 ? 0 : 1, r = mask & 2 ? T : T-1;
    const t = mask & 4 ? 0 : 1, b = mask & 8 ? T : T-1;
    g.save(); g.translate(x, y);
    if (raised) {
      g.fillStyle = '#462e30'; g.fillRect(0,0,T,T);
      g.fillStyle = snow ? '#ece8df' : '#f0bc72'; g.fillRect(.85,.76,T-1.7,T-3);
      g.fillStyle = '#83432c'; g.fillRect(.85,T-2,T-1.7,1.3);
      for (const px of [1.47,22.53]) for (const py of [1.66,21.13]) oval(g,px,py,.82,.8,'#572e2a');
      g.translate(2.35,1.73); g.scale(.805,.8);
    }
    const bed = new Path2D();
    bed.roundRect(l-.25,t-.25,r-l+.5,b-t+.5,[l&&t?3:0,r<T&&t?3:0,r<T&&b<T?3:0,l&&b<T?3:0]);
    paint(g,bed,snow ? '#94877d' : '#624035');
    g.clip(bed);
    for (let row=0; row<2; row++) {
      const y0 = row*12;
      g.fillStyle = ramp(g,0,y0,0,11,...(snow ? ['#b2a7a4','#ede6d9','#94877d'] : ['#704139','#ba8051','#90563e','#543537']));
      g.fillRect(l*2-.25,y0+1,T-(T-r+l)*2+.5,10);
      for (let i=0; i<10; i++) {
        const seed = index*59+row*23+i;
        oval(g,sample(seed)*24,y0+1+sample(seed+12)*9,1.3,.52,i%3 ? '#47293966' : '#ffde8e87',-.24);
      }
    }
    g.restore();
  }
  const seedling = new Path2D('M0 0Q-5-.8-4-4Q-.6-4 0-.8Q0-5 4-5Q5-1 0 0Z');
  const blade = new Path2D('M0 0Q-1-6-4-8Q-1-7 .4-4L1-10 1.7-5 4-7Q2-3 1 0Z');
  const ear = new Path2D('M0 0Q-2-1-1.85-3L-.8-2.8-1.6-5 0-7.5 1.4-4.9 .8-4 1.9-4Q2.2-1 0 0Z');
  const carrotTops = new Path2D('M0 0Q-4-1-4-5L-1-3Q-2-6 0-8Q2-6 1-3L4-6Q4-2 0 0Z');
  const lettuce = new Path2D('M0 0Q-5 .3-5-3Q-6-7-3-6Q0-10 3-6Q6-7 5-3Q5 .3 0 0Z');
  const lettuceHeart = new Path2D('M-3-3Q-5-7-2-5Q-1-8 1-6L1-4Q4-7 3-4Q2-1-2-1Z');
  function plants(g, index, crop, stage) {
    if (stage==='fallow') return;
    const ripe = stage==='ripe', wheat = crop==='grain';
    const count = wheat ? 4 : 3;
    for (let row=0; row<2; row++) for (let i=0; i<count; i++) {
      const seed = index * 101 + row * 37 + i * 7;
      const x = (i+.5)*T/count-12+sample(seed)-.5, y = row*12-6+sample(seed+2)*1.8;
      oval(g,x,y,3.8,1.8,'#2d1f39a8');
      if (stage==='seeded') { oval(g,x,y-.8,1.36,.79,'#ffde8e',-.45); continue; }
      g.save(); g.translate(x,y);
      const size = (.69+sample(seed+4)*.21)*(stage==='sprout' ? .61 : ripe ? 1 : .82);
      g.rotate(.48*(sample(seed + 11)-.5));
      g.scale(size,size);
      if (stage==='sprout') paint(g,seedling,'#c7e654','#244734',1.22);
      else if (wheat) {
        paint(g,blade,ripe?'#c98620':'#64933b','#533c2a');
        for (const side of [-1,1]) {
          g.save(); g.translate(side*1.2, -4-sample(seed+side)*3.7);
          g.rotate(side*(.12+sample(seed+side+3)*.35));
          paint(g,ear,ripe?'#ffb82b':'#95c543',ripe?'#874321':'#315337',.75);
          oval(g,-.46,-4.58,.74,1.83,ripe?'#fff7b5':'#daf471',.05);
          g.restore();
        }
      } else if (crop==='roots') {
        if (ripe) {
          oval(g,0,-1.7,3.7,3.1,'#532e33');
          oval(g,0,-2.16,3,2.56,'#ff751e');
          oval(g,-1.14,-2.6,.96,.58,'#ffdc6b');
          g.translate(.2,-3.3);
        }
        paint(g,carrotTops,size>.78?'#adc942':'#91bb38','#254933',.94);
        oval(g,-.3,-5.7,.67,1.67,'#ecf884',-.08);
      } else {
        if (ripe) g.scale(1.05,1.19);
        paint(g,lettuce,'#3b9854','#17483a',1.15);
        paint(g,lettuceHeart,ripe ? (size>.78?'#c5ec67':'#acd955') : '#95ce4b');
        oval(g,-1.13,-5,.74,1.28,'#ebf884',.51);
      }
      g.restore();
    }
  }

  const cable = new Path2D('M0 0Q12 4 24 0');
  function footbridge(g, x, y, mask, index, snow) {
    const vertical = !(mask & 3) && (mask & 12);
    g.save();
    g.translate(x, y);
    if (vertical) { g.translate(T, 0); g.rotate(Math.PI/2); }
    g.fillStyle = '#132c3b75'; g.fillRect(0,4,T,21);
    g.fillStyle = '#392937'; g.fillRect(0,3,T,20);
    for (let i=0; i<5; i++) {
      const px=i*4.8, py=2+sample(index*7+i)*.93;
      g.fillStyle = ramp(g,0,py,0,19,snow?'#e1e3d8':'#f7cd8b','#c58854','#e4ab67','#956346');
      g.fillRect(px+.2,py,4.4,18.3);
      g.fillStyle = '#fbe5aaaf'; g.fillRect(px+.62,py+.5,.55,16.3);
      oval(g,px+2.6,py+5+sample(index*7+i+9)*9,.57,1.82,'#7245358c',.06);
      for (const pos of [py+1.5,py+16.9]) oval(g,px+2.3,pos,.64,.62,'#472d25');
    }
    if (!vertical && (mask & 12)) { g.restore(); return; }
    if (vertical) { g.rotate(-Math.PI/2); g.translate(-T, 0); }
    for (const side of [2.4,21.6]) {
      g.save();
      g.translate(vertical ? side : 0, (vertical ? 0 : side)-4.5);
      g.save();
      if (vertical) g.rotate(Math.PI/2);
      line(g,cable,'#402732',1.8);
      line(g,cable,'#efbf75',.78);
      g.restore();
      for (const end of [0,T]) {
        const px=vertical ? 0 : end, py=vertical ? end : 0;
        g.fillStyle='#372333'; g.fillRect(px-1.96,py-1,3.92,7.3);
        g.fillStyle='#ab683f'; g.fillRect(px-1,py,2.1,5.5);
        oval(g,px,py,2.1,1.6,'#51313a');
        oval(g,px-.16,py-.33,1.47,.94,snow?'#e8fafa':'#ffce87');
      }
      g.restore();
    }
    g.restore();
  }

  const trackTuft = new Path2D('M-3 .2-5-3-1-1-.4-4L1-1 4-2 2 .8Z');
  function road(g, mask, seed, verge, soil, wear, snow) {
    // Nest filled shapes so a shared end never gets a stroke across it.
    paint(g,verge,snow?'#6c7d994d':'#63422355');
    paint(g,soil,snow?'#ad8664':'#be8751');
    paint(g,wear,snow?'#d7b78a':'#e5b373');
    g.save();
    g.clip(soil);
    const vertical = mask===12;
    if(vertical || mask===3) {
      g.save();
      if(vertical){g.translate(T,0);g.rotate(Math.PI/2);}
      for(const y of [8.9,15.1]) {
        const path = new Path2D();
        path.moveTo(0,y);
        path.quadraticCurveTo(12,y+(sample(seed)-.5)*3,T,y);
        line(g,path,'#8e4a344c',1.56);
        g.translate(0,.82);
        line(g,path,'#ffe0946a',.67);
        g.translate(0,-.82);
      }
      g.restore();
    }
    for(let i=0;i<15;i++) {
      const px=sample(seed+i+48)*T, py=sample(seed+i+65)*T;
      const r=.51+sample(seed+i+82)*1.3;
      oval(g,px,py,r,r*.61,'#804b37a3',-.22);
      oval(g,px-.22,py-.53,r*.91,r*.48,i%3 ? '#d9a369' : '#ffde9b',-.22);
    }
    g.restore();
    const upright = !(mask&3);
    for(let i=0;i<10;i++){
      const side=i%2?1:-1, u=2+sample(seed+i)*20, v=12+side*(5.48+sample(seed+30+i)*3.2);
      let x=upright?v:u,y=upright?u:v;
      if(upright ? (mask&(u>12?8:4))===0 : (mask&(u>12?2:1))===0) {
        if (mask&(side>0?8:4)) continue;
        x = 12+(u-12)*.77;
        y = 12+side*(8-Math.abs(x-12)*.47);
      } else if(!upright && mask&(side>0?8:4) && Math.abs(u-12)<7) continue;
      const r=.65+sample(seed+65+i)*1.96;
      oval(g,x,y,r,.93,'#563c3566',-.22);
      oval(g,x-.24,y-.52,r,.76,snow?'#ebf2edbd':i%4<2?'#efc176bb':'#ac824cbb',-.29);
      if(i<3 && sample(seed+i+3)>.31){
        g.save();g.translate(x,y+.67);g.scale(.67,.62);
        paint(g,trackTuft,snow?'#8497ab':'#426440');
        g.translate(-.25,-1.15);paint(g,trackTuft,snow?'#fff9e6':'#bbd769');
        g.restore();
      }
    }
  }

  // Face the camera squarely in both wall directions. The clipped oak panels
  // slide into the jambs at full size, keeping the wood grain and bands rigid.
  const panelGrain = new Path2D('M1.5-3.8 1.6-.6 2 1.1 1.8 3.9M5.2-3.6Q6-1.6 5.3.2L5.1 2.8');
  const panelGrip = new Path2D('M1.1-1.9H3.9L4.8 0 3.9 1.9H1.1Z');
  function portal(g, sideways, open, snow, joinsTop = false) {
    const ink = '#31212a';
    g.save();
    if (sideways) g.rotate(-Math.PI/2);
    const depth = sideways ? 6.9 : 8.6;
    // Leave the actual floor visible across the passage, including its material.
    g.fillStyle = ramp(g,-9,0,18,0,'#2a192a91','#2a192a17','#2a192a91');
    g.fillRect(-9,-depth,18,depth*2);
    // A slim threshold marks the floor transition even with both panels hidden.
    g.fillStyle = '#49272ac9'; g.fillRect(-8,-1.3,16,2.6);
    g.fillStyle = '#bd814d'; g.fillRect(-8,-.72,16,1.3);
    g.fillStyle = '#ffda86'; g.fillRect(-8,-.72,16,.48);
    for (const sign of [-1,1]) {
      g.save();
      g.scale(sign,1);
      if (open < 1) {
        g.save();
        g.beginPath(); g.rect(0,-depth,8.5,2*depth); g.clip();
        g.translate(8.5*open,0);
        g.fillStyle = ink; g.fillRect(0,-depth,9,2*depth);
        const wood = sideways ?
          ramp(g,0,0,8,0,sign > 0 ? '#86422b' : '#ffc166','#cd7530',sign > 0 ? '#ffc166' : '#86422b') :
          ramp(g,0,-depth,0,2*depth,'#ffbd5a','#db8236','#91472b');
        g.fillStyle = wood; g.fillRect(.6,1.2-depth,8,2*depth-2.4);
        g.fillStyle = '#64332a'; g.fillRect(3.55,1-depth,.61,2*depth-2);
        g.fillStyle = '#ffe092a8'; g.fillRect(4.16,1-depth,.52,2*depth-2);
        line(g,panelGrain,'#763124ad',.48);
        for (const y of [2.4-depth,depth-2.4]) {
          g.fillStyle = ink; g.fillRect(.35,y-1.46,8.3,2.92);
          g.fillStyle = '#41747a'; g.fillRect(.82,y-.81,8,.99);
          g.fillStyle = '#a4ddc9'; g.fillRect(.82,y-.81,8,.45);
        }
        paint(g,panelGrip,'#ffc252',ink,.8);
        g.fillStyle = '#fff3a0'; g.fillRect(1.48,-1.35,.76,2.7);
        g.restore();
      }
      // Vertical runs have their caps lifted three units towards the top.
      const end = sideways && sign > 0 && joinsTop ? 15 : 12;
      g.fillStyle = ink; g.fillRect(10,-7,end-10,14);
      g.fillStyle = '#98714f'; g.fillRect(10,-5.6,end-10,11.2);
      g.fillStyle = ink; g.fillRect(7.85,-depth-1,3.56,2*depth+2);
      g.fillStyle = sideways && sign > 0 ? '#e39348' : '#94512e'; g.fillRect(8.52,-depth,2.24,2*depth);
      g.fillStyle = snowColor('#ffcc75','#ebf6f7',snow);
      g.fillRect(8.52,-depth,2.24,sideways ? 1.24 : 2);
      g.fillStyle = '#613432'; g.fillRect(8.52,depth-2,2.24,2);
      g.restore();
    }
    g.restore();
  }

  function cornice(g, x, y, mask) {
    if (!mask) return;
    g.save(); g.translate(x+12,y+12);
    for (const [bit,turn] of [[4,0],[2,1],[8,2],[1,3]]) if (mask & bit) {
      g.save(); g.rotate(turn*Math.PI/2);
      const depth = bit===4 ? 12 : 7;
      g.fillStyle = ramp(g,0,-12,0,depth,'#281d3b65','#2c223300');
      g.fillRect(-12,-12,24,depth);
      g.restore();
    }
    g.restore();
  }
  // Back layers, jacket and far arm form one print. The near sleeve and
  // boots move separately, anchored at the shoulder and hips.
  const coatInk='#30212d';
  function bareFoot(g, skin, near) {
    const [light,base,shade]=skinTones[skin];
    shape(g,'M-1.6-2 1.26-2 1.44 1.56Q3.56 2.12 3.26 3.65Q2.84 4.68-.98 4.07Q-1.98 3.82-1.81 2.32Z',
      ramp(g,-1,-1,2.1,5,shade,base,near ? light : base,shade),coatInk,.76);
    stroke(g,'M1.96 3.98 2.14 3.41M1 4.12 1.12 3.54',shade,.34);
  }
  function bareArm(g, skin) {
    shape(g,'M-1.49-.55Q-.1-2.27 1.34-.55L1.23 3.15Q2.06 5.34.3 5.89Q-1.93 6.12-1.84 4.24L-1.67 3Z',
      ramp(g,-1.62,0,3.8,1.8,...skinTones[skin]),coatInk,.77);
    stroke(g,'M-.88 3.58Q-.17 3.61.16 4.36',skinTones[skin][2],.42);
  }
  function underclothes(g, c, team, working) {
    const skin = c.appearance.skin;
    const ink=coatInk, dye=team ?? '#aca892';
    if (!working) {
      g.save(); g.translate(4.66,-7.21); g.rotate(-.16);
      bareArm(g,skin); g.restore();
    }
    shape(g,'M-4.4-7.9Q.2-10.74 4-8L3.71-4.6 3.99-.29Q1.5 1-3.85-.1L-3.5-4Z',
      ramp(g,-3,-5,7,3,...skinTones[skin]),ink,.75);
    if (c.id % 2 === 0) {
      shape(g,'M-4.44-7.83Q0-6.57 4.19-7.75L4.04-5.22Q.1-4.13-4.24-5.13Z',
        ramp(g,-4,-7,8,1,'#fff0c1',dye,dye,'#48314a'),ink,.53);
    }
    shape(g,'M-4.02-2.82Q.15-1.8 4.03-2.81L4.37.93 1 1.43.28.13-.36 1.42-4.34 1.03Z',
      ramp(g,-4,-3,8.4,3,dye,dye,'#382442'),ink,.76);
    stroke(g,'M-3.48-1.86Q.4-1.16 3.66-1.93','#fff1bb',.51);
    stroke(g,'M.61-1.58 1.51-.49M.61-1.58.12-.54','#fff1bb',.37);
  }
  function uniform(g,c,outfit,layer,role,working,team) {
    const coat=team ?? outfit.coat, dye=team ?? outfit[layer], scarf=team ?? outfit.scarf;
    const cloth=outfit.cloth, job=c.kind==='raider'?'raider':c.job;
    const winter=layer==='winter', rain=layer==='rain';
    const infantry=job==='combat'||role==='tank', medic=job==='heal'||role==='heal';
    const travelling=['forage','research','hunt','raider'].includes(job);
    const apron=['farm','build','craft','cook','tame'].includes(job);
    const leather=ramp(g,-4,-7,4,8,'#ffb95a','#aa5936','#532638');
    const wool=ramp(g,-3,-9,6,9,coat,dye,dye,'#392b4a');
    const ink=coatInk;
    if (team || travelling || rain || winter) {
      shape(g,'M-3.6-9.28Q-7-8.1-7.34-4.96Q-8.4-1.6-10.12.16L-7.26-.26-7.85 1.14Q-2.7 2.4 3.04-1.23L3-6Z',
        ramp(g,-9,-6,5,7,coat,dye,dye,'#322445'),ink,.87);
      stroke(g,'M-8.14-.99Q-6.7-2.55-6.7-4.34M-6.8.25-5.15.09','#ffdf88',.39);
    }
    if (job==='build' || job==='wood') {
      shape(g,'M-8.6-6.61-5.73-7.91-3.74-2.46-5.13-.41-8.34-1.09Z',leather,ink,.61);
      shape(g,'M-8.42-8.6-4.81-9.63-4.24-6.34-7.98-5.58Z',job==='wood'?'#a1aa59':'#ffe6b4',ink,.6);
      oval(g,-8.32,-7.07,1.66,1.92,ink); oval(g,-8.32,-7.12,1.2,1.42,job==='wood'?'#ced76c':'#fff1c8');
      stroke(g,'M-8.51-6.3Q-9.25-7.23-8.46-7.83L-7.98-7.14','#92512f',.42);
    }
    if (job==='haul'||job==='mine'||job==='heal'||job==='forage') {
      shape(g,'M-5-9Q-9.4-9.7-9.15-7.58L-9.16-2.05Q-9-.42-5.19-.5L-2.97-3.77-3.41-8Z',leather,ink,.74);
      shape(g,'M-9.53-8.74Q-9.1-10.16-7.66-10L-4.57-9.8-4.69-6.71-8.85-6.93Q-10-7.07-9.53-8.74Z',
        job==='heal'?'#ffebc0':'#edaa53',ink,.6);
      stroke(g,'M-7.64-9.79-7.82-6.77M-9.11-4.85-6.41-4.54','#653134',.5);
    }
    if (!working) {
      shape(g,'M3.3-8.54Q6.75-8.61 7.02-4.56L6.39-2.72 3.89-3.31 2.47-6.9Z',
        ramp(g,4,-7,2,4,coat,dye,'#41283d'),ink,.79);
      shape(g,'M4.95-3.86Q7.37-4.17 7.04-1.92Q6.94-.61 5.08-1.04L4.41-1.96Z',skinTones[c.appearance.skin][1],ink,.68);
      stroke(g,'M4.79-3.63 6.72-3.95',scarf,.64);
    }
    shape(g,'M-3.41-10.26Q.5-11.12 3.63-9.17Q5.64-8 4.7-4.97L4.3-3.82 5.52-.71Q4.54.26 2.9.4L1.33-.56.6.7Q-2.75 1.14-5.33-.19L-4.54-3.49-5.71-7.21Z',wool,ink,.85);
    shape(g,'M-2.6-7.52 2.42-7.4 1.63-4.45-2.06-3.83Z','#fff2bc3e',null);
    stroke(g,'M2-6.74 1.74-4.46M-3.32-1.25Q-.55-.35.7-.64','#ffdfac91',.38);
    if (apron) {
      const fabric=team ? ['#ffe2ac',team,team,'#362543'] : job==='cook' ? ['#fff6d2','#ffdda4','#c08363'] : job==='farm' ?
        ['#87b6a2','#477f7f','#27405c'] : ['#ffc573',cloth,'#653746'];
      shape(g,'M-2.8-8.74-1.35-8.75-.91-6.02 2.46-6.26 3-8.46 4.1-8 3.76-4.69 4.62-.39Q.65.65-3.22-.33L-2.26-4.41Z',
        ramp(g,-2,-7,4,8,...fabric),ink,.51);
      shape(g,'M-.87-4.62Q.72-4.1 2.48-4.69L2.41-3.29Q1-2.12-.43-3.02Z','#39233754','#ffedb880',.33);
      stroke(g,'M-2.15-1.25Q.64-.54 3.91-1.26','#ffebaf',.39);
      if (job==='farm') {
        stroke(g,'M.83-3.07 1.29-4.89','#ffe375',.28);
        oval(g,.41,-4.11,.36,.83,'#b8e563',-.69);
        oval(g,1.63,-4.73,.41,.88,'#d7f968',.64);
      }
    } else if (infantry || job==='mine'||job==='firefight') {
      shape(g,'M-4.45-7.87 1-6.41 4.94-7.68 4.34-3.77 1.06-1.7-3.57-3.08Z',
        ramp(g,-3,-7,6,4,'#fbedd0',cloth,'#3b3856'),ink,.59);
      stroke(g,'M-2.08-5.13 1.09-4.21 3.71-5.5','#fff1b6',.53);
    }
    if (!apron || job==='build') {
      shape(g,'M-4.65-7.53-3.07-8.34 4.8-4.44 4.38-3.28Q-.11-4.11-4.65-7.53Z',leather,ink,.44);
      shape(g,'M-4.91-3.87Q.23-2.44 4.68-3.88L4.91-2.3Q1.44-1.23-4.85-2.21Z','#693731',ink,.47);
      shape(g,'M.3-3.37 2.67-3.45 2.72-1.71 .32-1.57Z','#ffcb5c',ink,.37);
      stroke(g,'M1.13-2.5 2-2.5','#7b3b33',.54);
      stroke(g,'M-2.21-6.28-1.84-5.98M-1.26-5.78-.9-5.56M-.37-5.36.09-5.09','#fff7a6',.27);
      if (job==='build' || job==='wood' || travelling) {
        shape(g,'M-3.9-3.4-1.08-3.06-.98-.36Q-1.97.22-4.02-.58Z',leather,ink,.49);
        stroke(g,'M-3.76-2.42-2.47-1.81-1.23-2.14','#713031',.46);
        oval(g,-2.46,-1.96,.4,.42,'#ffde72');
      }
    }
    if (winter) {
      shape(g,'M-5.64-1.25-3.86-.75-2.34-1.16-.99-.42.77-.91 2.38-.44 5.11-1.52 5.52-.09 2.73.89 1.21.39-.68 1.11-2.56.59-4.39.81-5.76.1Z',
        '#ecd4a7',ink,.52);
    }
    if (c.apparel?.torso && c.apparel.torso.kind !== 'workCoat') return;
    if (medic || winter) {
      shape(g,'M-6.68-7.6Q-5.63-10.71-2.32-9.44L3.66-9.86Q5.6-9.65 6.33-7.18L5.12-5.52 3.51-5.7 1.01-4.43-.45-5.08-2.7-4.76-3.57-5.31-5.27-5.32Z',
        ramp(g,-2,-9,2,3.8,'#fff6d4','#ffdfa0','#a17269'),ink,.66);
      stroke(g,'M-3.3-7.05-2.55-6.64M1.47-6.56 2.08-6.9M4.09-7.56 4.61-7.23','#fff5d9',.48);
    } else if (infantry || rain) {
      shape(g,'M-6.66-7.96Q-3.25-10.89 3.66-9.18L6.64-6.26Q4.99-6 2-6.71L-3.16-4.63-6.84-5Z',
        ramp(g,-4,-8,6,4,infantry?'#c5ecff':'#eee19e',infantry?cloth:coat,dye),ink,.69);
      stroke(g,'M-6.29-5.57Q-3.96-4.85.2-6.55','#ffe799',.49);
    }
    if (team || travelling || job==='wood' || job==='haul') {
      shape(g,'M-3.97-8.45Q-6.28-8-11.19-5.18L-9.11-4.85-10.44-3.07Q-5.09-3.57-3.45-6.43Z',scarf,ink,.57);
      stroke(g,'M-9.3-5.09-6.5-6.14','#fff1b7ab',.45);
    }
    shape(g,'M-4.86-9.52Q-.4-8.37 4.74-9.26L4.63-7.34Q3.49-6.49 1.64-6.14L.94-5.52Q-1.68-6.58-4.81-6.68Z',ramp(g,-1,-8.5,1,3.8,scarf,scarf,coat),ink,.56);
    stroke(g,'M-3.54-8Q-.49-6.61 3.14-7.37','#fff7ccac',.45);
    oval(g,-2.62,-6.84,.93,.91,ink);
    oval(g,-2.64,-6.95,.68,.67,'#ffba47');oval(g,-2.86,-7.2,.35,.28,'#fff6cc');
  }
  function sleeve(g,c,outfit,layer,armored,team) {
    const ink=coatInk, padding=layer==='winter';
    shape(g,'M-1.92-.28Q-1.01-2.4.77-1.8Q2.21-1.48 1.7 1.1L1.25 3.53-1.84 3.9Q-3.14 2.61-1.92-.28Z',
      ramp(g,-1.7,-1,2.4,5,team ?? outfit.coat,team ?? outfit[layer],'#453550'),ink,.78);
    if (armored) {
      shape(g,'M-2.9.22Q-2.17-2.53.65-2.36L2.3-.52 1.84 1.13-2.76 1.64Z',
        ramp(g,-2,-2,2,3,'#e1fdfe','#97b4ca','#4b4d79'),ink,.72);
      stroke(g,'M-2.12.81 1.61.41','#ffdf90',.42);
    } else if (padding) {
      shape(g,'M-2.65.16Q-.9-3.49 2-1.25L2.27.49 1.14.2.21.95-.52.54-1.69 1.36Z',
        ramp(g,-1,-1.84,.46,3,'#fff6cf','#facf92','#a4705b'),ink,.53);
    } else {
      stroke(g,'M-1.73.96Q-1.39-.66-.66-.85','#fff3bd89',.55);
      stroke(g,'M-1.59 1.74Q-.35 1.97.93 1.35','#34223873',.38);
      if (layer==='rain') {
        oval(g,-.62,.73,.32,.52,'#baf4fdcf',.4);
        oval(g,.19,-.26,.2,.26,'#e1fff6');
      }
    }
    shape(g,'M-1.76 3Q-.32 2.28.97 3Q2.35 4.47 1.17 5.84Q-1.87 7-2.1 4.48Z',
      ramp(g,-1.35,3.64,1.96,2.17,...skinTones[c.appearance.skin]),ink,.65);
    shape(g,'M-2.46 2.54Q-.42 2.91 1.42 2.11L1.69 3.72Q-.21 4.53-2.46 4.1Z',
      padding?'#f5d898':'#784035',ink,.51);
    stroke(g,'M-1.93 3.3Q-.63 3.57.94 3.03',padding?'#fffee6':'#f3a955',.39);
  }
  function travelBoot(g,near) {
    const ink=coatInk;
    shape(g,'M-1.82-2.34 1.61-2.39 1.8 1.31-1.83 1.38Z',near?'#504362':'#362b47',ink,.57);
    shape(g,'M-1.94.45 1.65.18 1.62 2.21Q3.96 2.58 3.27 4.23Q.68 4.97-2 4.11L-1.65 2.42Z',
      ramp(g,-1,.37,1,4,near?'#ac6541':'#815139','#763b30','#432339'),ink,.71);
    stroke(g,'M-1.72 1.26Q.25 1.5 1.3 1.09M1.41 2.79Q2 2.7 2.57 3.15',near?'#ffc278':'#bc7f54',.47);
    stroke(g,'M-1.74 3.92Q.51 4.36 3.17 3.87','#332032',.48);
  }

  // Paint headwear on the same small canvas as the face. Keep the brim
  // above the brows and reserve the sides for ties, leaves and feathers.
  function finery(g,c) {
    const ink='#30202e', job=c.job;
    const gold=ramp(g,-3,-8,3,6,'#ffec9e','#f2a13f','#a04730');
    const cloth=(d,light,base,shade)=>shape(g,d,ramp(g,-2,-8,4,6,light,base,shade),ink,.66);
    const pin=(x,y,r=.8)=>{
      oval(g,x,y,r+.25,r+.24,ink);
      oval(g,x,y,r,r,'#efa035');
      oval(g,x-.19,y-.26,r*.62,r*.49,'#fff6b8');
    };
    const feather=(x,y,red)=>{
      g.save();g.translate(x,y);
      shape(g,'M0 0Q-2-.2-3-1.6L-2.1-1.6Q-3.7-2.5-3.8-4.7Q-.64-4.45 0 0Z',
        ramp(g,-3,-4,2,4,red?'#ffdb68':'#fffad5',red?'#df4936':'#81dacf',red?'#97283c':'#38868b'),ink,.53);
      stroke(g,'M-.16.1-2.6-3.3','#ffeca2',.28);g.restore();pin(x,y,.71);
    };
    if (c.kind==='raider') {
      cloth('M-6.3-1.8-6.2-6.7-2.4-8.5 2.5-7.5 5.75-4Q1-5.3-6.3-1.8Z','#aa6061','#712947','#3c2342');
      cloth('M-3.4 1.33Q1.5 2.1 5.2 1L4.9 3.5 1 5.5-2.6 3.8Z','#b34c43','#833147','#3c2138');
      stroke(g,'M-2.8 2.2Q.25 3.4 3.3 2.2','#f28869',.43);
      return;
    }
    if (job==='wood') {
      cloth('M-6.2-2.3Q-7-5-5.3-6.8Q-4.1-8.4-1.8-8L.4-8.8Q4.6-8.1 5.6-4.23Q.8-6-6.2-2.3Z','#ffba58','#eb5430','#902538');
      cloth('M-6.6-2.6Q-.6-6.53 5.6-4.46L5.85-3.25Q-.12-4.84-6.15-.66Z','#ffde73','#ff8343','#ab3040');
      stroke(g,'M-4.72-5.5Q-4.2-6.9-2.3-7M-4-3.1l.23.52m.66-.87.25.56m.74-.8.18.47','#ffedac',.37);
      if (c.id===0) {
        shape(g,'M-5-2Q-8.3-2.6-8.4-5.28Q-6.2-5.36-5.2-3.6Q-5.7-6.48-3.8-7Q-2.87-4.3-5-2Z','#80b953',ink,.51);
        oval(g,-5.22,-1.64,1.98,1.89,ink);
        for(let i=0;i<5;i++) oval(g,-5.22+.98*Math.cos(i*1.257),-1.64+.98*Math.sin(i*1.257),.87,.86,i>2?'#fff5b3':'#ffce61');
        oval(g,-5.22,-1.6,.83,.83,'#b64430');oval(g,-5.49,-1.9,.35,.3,'#ff9b37');
      } else pin(-5.3,-2.14);
    } else if (job==='farm') {
      cloth('M-5.9-4.3-4.2-8Q-1.42-9.16 2.99-8.12L5.16-4.6Z','#ffe79a','#f7a238','#974432');
      cloth('M-5.43-6.17Q-.46-6.9 4.12-6.2L5.05-4.68-5.63-4.42Z','#bfd564','#609347','#296052');
      shape(g,'M-8.32-3.16Q-7.3-5.18-2.5-5.38Q4.7-6.19 8.29-4.17Q8.27-2.36 4.42-2.8Q1.24-3.56-3.9-2.36Q-7.13-1.45-8.32-3.16Z',gold,ink,.68);
      stroke(g,'M-7.11-3.08Q-3.4-5.18 3-4.75M-3.85-7.03l.45-.49m.69.6.4-.58m6.8 3.72.51.25','#fff1a7',.36);
      feather(-4.4,-4.47,true);
    } else if (job==='build' || job==='haul') {
      const silk=job==='build'?['#88f8ea','#1fa9b6','#244479']:['#fff382','#ffa532','#ae3931'];
      cloth('M-5.85-2.86Q-7.8-4.59-8.2-2.8L-7.4-1.57-8.6.21-6.07-.69-6.6 1.25-4.9-.76Z',...silk);
      cloth('M-6.05-3.81Q-.25-7.25 5.37-4.2L5.5-2.91Q1-4.3-5.77-1.53Z',...silk);
      stroke(g,'M-4.91-3.2Q-2-4.95 2.99-4.17','#faffc894',.46);
      if(job==='build') {
        shape(g,'M-4.57-5.07-3.25-5.9-2.4-3-3.63-2.44Z',gold,ink,.41);
        pin(-4.92,-2.45,.82);
        if(c.id===2)stroke(g,'M-6.88-5.41-6.16-6.34M-6.57-4.7-5.63-5.69','#fff7ad',.43);
      }
    } else if (job==='heal' || job==='tame') {
      if(job==='heal') {
        cloth('M-6.32-2.1Q-6.54-5.15-4.44-7.38Q-1.49-9.75 4.29-7.36L5.46-4.24Q.71-5.14-6.32-2.1Z','#fffbe0','#ffdfa0','#a76857');
        stroke(g,'M-5.1-3.68Q-2.17-5.61 4-5.13','#2f8d70',.69);
        shape(g,'M-2.36-4.06Q-5.55-3.97-5.76-6.5Q-4.15-6.8-3.21-5.33Q-3.8-7.7-1.07-8.28Q-.56-5.53-2.36-4.06Z','#79be64',ink,.46);
        pin(-2.31,-4.2,.66);
      } else {
        cloth('M-6-3.4Q-7.4-5.5-5.61-6.32Q-5.56-8.48-2.63-8Q-.41-9.68 1.45-8Q4.3-8.3 4.6-6.58Q6.56-5.9 5.52-3.8Q2-5.16-6-3.4Z','#fff5b1','#ffd886','#ac6046');
        stroke(g,'M-5-4.41Q-2-5.82 5-4.92','#f38244',.69);
      }
    } else if (job==='cook') {
      cloth('M-5-4.51C-8.86-5.42-6.99-9.1-4.06-8Q-2.54-10.52.51-8.58Q3-9.75 4.43-7.63Q7.74-7.27 4.54-4Z','#fff9d1','#fff1c1','#a6858b');
      cloth('M-5.56-4.92Q-.65-6.05 4.97-4.9L5.16-3.28Q-.4-4.27-5.6-2.86Z','#fff9c6','#ffe9ac','#c68c68');
      stroke(g,'M-3.18-6.94-2.96-5.84M2.6-6.95 2.23-5.58','#be8871',.49);
    } else if (job==='craft') {
      cloth('M-5.88-3.8Q-.42-6.71 5.62-4.35V-3.18Q.32-4.65-5.7-2.34Z','#ffb764','#a44d35','#632c32');
      for (const x of [-1.4,2.4]) {
        oval(g,x,-4.66,2.09,2.05,ink); oval(g,x,-4.66,1.67,1.63,'#f3aa4d');
        oval(g,x,-4.66,1.28,1.23,ramp(g,x,-6,1,2.4,'#c7ffe6','#45a7bf','#232a58'));
        stroke(g,'M'+(x-.77)+'-4.69l.84-.68','#fffde3',.44);
      }
    } else if (job==='hunt' || job==='forage' || job==='research') {
      const colors=job==='hunt'?['#ccdc58','#60934b','#224553']:
        job==='forage'?['#ec9ddd','#a34e9a','#532459']:['#a2b9ff','#5158ad','#342858'];
      cloth('M-6.56-4.5-5.9-6.75-7.64-8.06Q-3.3-9.77.31-7.89L5.4-4.43Z',...colors);
      cloth('M-7-4.59Q-1.69-6.48 5.53-4.43L7.16-3.32Q-.8-4.45-6.21-2.27Z',...colors);
      stroke(g,'M-5.8-4.19Q-2.1-5.5 4-4.44','#ffda7c',.41);
      if (job==='forage') {
        shape(g,'M-4.64-3Q-7.87-3.7-8.19-6.62Q-5.57-6.92-4.51-4.82Q-4.4-7.11-2.99-7.5Q-2.13-4.76-4.64-3Z','#b2d754',ink,.59);
        pin(-4.47,-3.04);
      } else feather(-4.1,-4.4,job==='hunt');
    } else if (job==='combat' || job==='mine' || job==='firefight') {
      const steel=job==='combat',mine=job==='mine';
      const colors=steel?['#d2f6ff','#789ab1','#43406b']:mine?['#fff18b','#f69928','#a04728']:['#ffd778','#ed4f28','#942740'];
      if(steel)cloth('M-4.72-7.8Q-7.86-8.28-8.03-6.18Q-7.7-9.38-3.53-9.47L.47-8.03-.57-6.7Z','#ffb970','#ed4940','#8c2544');
      cloth('M-6.44-4Q-6.66-8.5-.44-8.74Q5.29-8.69 5.95-4.02L6.71-3.07 3.07-3.66-4.09-2.69-5.34.16-6.67-.65Z',...colors);
      stroke(g,'M-5.23-4.84Q-4.47-7.42-.34-7.89','#fffad1',.51);
      shape(g,'M-6.5-3.97Q-.58-5.9 5.92-4.35L6.74-3.16Q1-4.5-6.49-2.72Z',gold,ink,.46);
      if(mine)pin(1.02,-5.36,1.7);
      else shape(g,'M.1-4.17 1.4-7.31 2.64-4.14 1.48-3.06Z',gold,ink,.5);
    }
  }

  // Common silhouettes for worn pieces, the equipment rack and loose items.
  const hatCrown = new Path2D('M-5-4-4.1-8Q-1-10 3.8-8.6L5-4Z');
  const hatBand = new Path2D('M-4.5-6Q.4-5.3 4.5-6.5L5-4.4Q1-3.1-5-4Z');
  const hatBrim = new Path2D('M-8.8-3.5Q-7-5-4.9-5.1Q1-4.2 4.7-5.6Q7.8-5.8 9-4Q8-2.2 1-2Q-8-1.6-8.8-3.5Z');
  const circlet = new Path2D('M-6.1-5-3.4-4.3-2.1-6.3.15-4.7 2-7.4 3.8-4.8 6.3-5.6 5.2-2.9 1.5-1.9-5.6-2.6Z');
  const jewel = new Path2D('M1.3-5.6 3.2-3.6 1.5-1 .1-3.4Z');
  const vest = new Path2D('M-7-6-4-8.5 0-7.3 4.5-8.4 7.3-6.3 5.7-4.5 5.4 1 1 2.5-5.3 1-5.7-4.2Z');
  const scales = new Path2D('M-5.8-4.4-2-3.5 1-4.3 4-3.6 6-4.5M-5.6-2.4-2-1.5 1-2.3 4-1.6 6-2.5M-4.2-4V-2M2.8-4V-2M-.7-2V0');
  const cape = new Path2D('M-7.8-5.6-4-8.5.8-6 4.7-8.1 7.7-5.6 5-4.7 6.3 1.2 3.9 2.1.9-1.7-1.1 2.2-6.7 1.7-5.4-4.5Z');
  const braid = new Path2D('M-6.5-6Q-3.7-3.6 1-4.6L5.8-6M.9-4-1.5 1.4-5.6 1M1.3-3.9 4.3 1.1 5.3.9');
  const shoe = new Path2D('M-2.1-.6 1.65-1 1.8 2.3Q4.1 2.7 3.85 4.7L2.6 5.2-2.15 4.95Z');
  const shin = new Path2D('M-2.15.6 1.9.4 2.1 3.2-.3 3.8-2 2.8Z');
  function apparel(g, kind, team) {
    const ink = '#2c1e2b';
    if (kind === 'workHat') {
      finery(g,{job:'wood'});
    } else if (kind === 'workCoat') {
      shape(g,'M-2.7-8.8Q0-6.1 2.7-8.8L5.5-7.9 8-3 5.2-1.6 4-4.1 4.6.7Q0 2-4.6.7L-4-4.1-5.2-1.6-8-3-5.5-7.9Z',
        ramp(g,-4,-7,7,8,'#ffb76b','#da5337','#832e46'),ink,.83);
      stroke(g,'M-2.7-8.6.2-5.7 2.7-8.6M.2-5.7V.5','#ffe1a3',.68);
      stroke(g,'M-4.1-1.8Q0-1.1 4.1-1.8','#68352c',1.45);
      oval(g,.3,-1.56,1,1,'#ffcd61');
    } else if (kind === 'workBoots') {
      travelBoot(g,true);
    } else if (kind === 'strawHat') {
      paint(g,hatCrown,ramp(g,0,-9,1,6,'#ffe7a0','#ec962c','#ad592e'),ink,.95);
      paint(g,hatBand,'#198678',ink,.55);
      paint(g,hatBrim,ramp(g,-3,-5,1,3,'#ffec92','#e99835','#bd602d'),ink,.9);
    } else if (kind === 'circlet') {
      paint(g,circlet,ramp(g,0,-7,0,6,'#fff797','#faac47','#bf522d'),ink,.92);
      paint(g,jewel,'#16d2c1',ink,.67);
      oval(g,1.3,-4,.59,.65,'#d7fff1');
    } else if (kind === 'barkVest') {
      paint(g,vest,ramp(g,-5,-7,8,7,'#ffa946',team ?? '#c24927','#772839'),ink,1);
      line(g,scales,'#622435',.8);
      g.fillStyle = '#ffd276'; g.fillRect(-5,-.4,10.6,1.1);
    } else if (kind === 'surcoat') {
      paint(g,cape,ramp(g,-4,-7,6,9,team ?? '#52ddeb',team ?? '#296bb0','#283768'),ink,1);
      line(g,braid,'#ffe69c',.85);
      oval(g,1,-4,1.45,1.36,ink);
      oval(g,.92,-4.18,1,1,'#ffbd3e');
    } else if (kind === 'bastBoots' || kind === 'greaves') {
      const metal = kind === 'greaves';
      paint(g,shoe,metal ? '#425069' : '#b66431',ink,.91);
      paint(g,shin,metal ? '#bde3ed' : '#be4332',ink,.6);
      g.fillStyle = metal ? '#ffffff' : '#ffe294';
      g.fillRect(-1.6,1,3,.75); g.fillRect(-1.2,3.8,4,.63);
    }
  }

  return { station, landmarks, miniature, cabinDoor, pasture, apparel, uniform, sleeve, travelBoot, bareFoot, bareArm, underclothes, finery, portal, cornice, footbridge, road, furrows, plants, sample, rack, placeSetting, herbs, pollen, pin, atlasEdge, lantern, bench, emblem, ramp, visage, expression, characterHead, restingEyes, cameo, fur, pack, weatherLight, snowPattern, snowColor, timber, sill, boards, bed, table, river, canopy, treeShadow, bush, strata };
})();
