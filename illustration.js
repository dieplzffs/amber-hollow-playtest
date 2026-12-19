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
    for (let i = 0; i < 540; i++) {
      const k = 219 * i, r = 3 + 19 * sample(k + 17);
      wrap(sample(k + 1) * 336, sample(k + 2) * 336, r + 5, (x, y) => {
        const color = i % 3 ? '#ffdf8610' : '#10505312';
        oval(g, x, y, r, r * .44, color, sample(k + 44) * .69 - .52);
        oval(g, x + 3, y - 2, r * .77, r * .21, color, -.28);
      });
    }
    const blades = new Path2D('M-3 .5Q-4-1-5-2Q-2-2-1 0L-1-3.8Q.4-3 1-.2Q2-2 4.1-2.6L2 .3Z');
    for (let i = 0; i < 740; i++) {
      const k = i * 41, scale = .31 + .57 * sample(k + 6);
      wrap(sample(k + 19) * 336, sample(k + 33) * 336, 6, (x, y) => {
        if (i % 4) {
          oval(g, x, y, 2.45 * scale, .64 * scale, i % 2 ? '#f8e6965c' : '#265d4536', -.36);
        } else {
          g.save(); g.translate(x, y); g.scale(scale, scale);
          paint(g, blades, '#32634b80');
          g.translate(-.55, -.85);
          paint(g, blades, i % 12 ? '#dae98593' : '#94d9929a');
          g.restore();
        }
      });
    }
  });
  const skylight = paper(240, (g, wrap) => {
    for (let i = 0; i < 200; i++) {
      const k = i * 47, r = 1.8 + sample(k + 5) * 11;
      wrap(sample(k + 1) * 240, sample(k + 2) * 240, r, (x, y) => {
        oval(g, x, y, r, .34 + sample(k + 3) * .81, i % 2 ? '#9aeede42' : '#0a446033', -.12);
        if (i % 11 === 0) oval(g, x + 1, y - 2, r * .34, .42, '#f2ffdfaa', -.12);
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
      const cx = n === 2 ? x + 14 : x + 12, cy = n === 2 ? y + 10 : y + 12;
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
    const depth = snow ? '#397e96' : '#226f86';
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
          if (sample(k) < .44) accents.push([x, y, mask, k]);
        }
      }
    }
    if (!any) return;
    g.save();
    line(g, bank, snow ? '#e0edeb' : '#457e4466', 11);
    line(g, bank, snow ? '#9eb6c4' : '#d1ac69', 6.4);
    line(g, bank, snow ? '#a7ccd2' : '#795941', 3.9);
    g.clip(fill);
    paint(g, fill, depth);
    paint(g, fill, texture);
    for (let i=0; i<10; i++) line(g,bank,i<5 ? '#1eded21c' : '#a9ecab27', 27-i*2.35);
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
      if (!snow && sample(k+9)<.19) {
        for (let i=0; i<3; i++) {
          const px=a+i*3.9-4, py=b-3*(i%2), r=2.1+sample(k+i)*1.6;
          oval(g,px,py+.9,r,r*.62,'#143c4b95');
          oval(g,px,py,r,r*.58,'#296955');
          oval(g,px-.52,py-.38,r*.84,r*.42,'#94bf53');
        }
        for (let i=-1; i<=1; i++) oval(g,a+i*1.1,b-4.1,.84,1.58,'#ffecdb',i*.78);
        oval(g,a,b-3.63,.88,.57,'#ffac34');
      } else {
        for (let i=0; i<7; i++) {
          const px=a+sample(k+i)*14-7, py=b+sample(k+19+i)*14-7;
          oval(g,px,py,1.53,.81,'#10545052');
          oval(g,px-.4,py-.76,1.1,.46,'#b7eed458');
        }
      }
    }
    line(g,bank,'#1c534fa3',4.2);
    g.setLineDash([6.7,1.3,1,2,13,4]);
    line(g,bank,'#fffad4d9',1.45);
    paint(g, fill, skylight);
    g.restore();
    for (const [x, y, mask, k] of accents) {
      const side = [0,1,2,3].find(i => (mask & 1 << i) && !(mask & 1 << ((i + 1) % 4)));
      const px = x + [12,24,12,0][side], py = y + [0,12,24,12][side];
      oval(g, px + .6, py + 1.1, 3.2, 1.85, '#183a4299');
      oval(g, px, py, 2.2, 1.6, '#736958');
      oval(g, px - .4, py - .55, 1.7, .85, snow ? '#e0eff3' : '#eed193');
      if (snow || sample(k + 83) > .67) continue;
      g.save(); g.translate(px,py);
      g.scale(sample(k + 1) > .5 ? 1 : -1, .7 + sample(k + 2) * .4);
      paint(g, reeds, '#41734c', '#284e3f');
      line(g, reedTips, '#d6d86c', .86);
      oval(g, 1, -6.9, .74, 1.86, '#994b28', .19);
      g.restore();
    }
  }
  const reeds = new Path2D('M-2 1Q-4-3-5-3L-2-2-3-7Q-.6-4 0-1L1-7V-2L4-5 2 1Z');
  const reedTips = new Path2D('M-2 .2-3-3M0-1 1-6M2 0 3-3');

  // Summer and winter share silhouettes and the same direction of light.
  const treeColors = {
    maple: ['#6c3643','#ca5531','#f99338','#ffe375'],
    birch: ['#30504a','#869934','#cad33b','#fff49c'],
    alder: ['#164646','#37824c','#93bf43','#e4ec72'],
    willow: ['#144950','#36835a','#8bc85f','#e6e787'],
    pine: ['#133745','#21645a','#3e9570','#a0d26c'],
    spruce: ['#182f44','#295671','#34897e','#91d395'],
    youngFir: ['#193d42','#38714d','#71a849','#dae771'],
    snow: ['#294658','#487475','#9fc6d7','#fffee8']
  };
  // Paint the outer contour once. Branches inside the crown share shadow colours.
  const sprays = [
    new Path2D('M-8 0L-6-2-7-2Q-6-5-3-4L-3-5Q0-8 3-5L5-5 5-4 8-2 7-1 8 1 5 1Q4 4 1 3L0 4-2 3-5 4-5 2-8 2Z'),
    new Path2D('M-7 0Q-9-3-5-4L-6-5-3-5Q1-8 3-5Q6-6 6-3Q9-1 7 1L8 2 4 2Q2 5-1 3Q-3 5-5 2Q-9 2-7 0Z')
  ];
  const lace = new Path2D('M-7-1Q-6-4-4-3L-2-5 0-5.3 2-4.5 4-4 6-2 2-3 2-2 0-2.5-2-.5-2-2-5 0-5-1.6Z');
  const frond = new Path2D('M0 0Q-4 5-2 10L0 7 0 12Q4 8 2-1Z');
  // A single outline holds the crown together even for a two-pixel branch tip.
  const pineBough = new Path2D('M0-12 Q-2-8-6-6 L-4.1-6 Q-5-4-10-2 L-7.3-2 Q-9.4.4-12 1 Q-10 2.5-6.1 2 L-7 3.2 Q-3.1 3.7-1 2 L.4 4.1 Q3 3.2 4.4 2 L4 3 Q9 3.3 12 1 Q9 0 7.4-2 L9-1.6 Q5.1-4.4 4.4-6 L6-5.8 Q1.6-8 0-12Z');
  const needles = new Path2D('M0-11Q-2-6-6-5L-4.8-5Q-6.3-3.4-9.7-2L-6.4-2.4-8 .4-4.1-1.2-5 1-1.7-.9-.4 1.6 1-1.6 4.7.7 3.1-2 7.8-.3 5.2-3.2 6.4-2.9Q1.5-6 0-11Z');
  const boughSun = new Path2D('M-.4-10Q-2.8-6-5-5.2L-3.4-5.5-7.3-3-4.4-3.6-6.5-1.3-3.2-2.6-3.5-1-1.5-3.8-.2-2.4-.7-5.1 1-4.1Z');
  const boughShade = new Path2D('M0-10Q1-6 5-4L3.8-4 8.7-.8 7-.6 10 1.5 6 1 5 1.9 1.4.8 2.7.2 1-3.2 2-2.5Z');
  function evergreen(g, kind, snow, variant, k, rim, dark, green, sun) {
    const small = kind === 'youngFir', narrow = kind === 'spruce';
    const levels = small ? 3 : 4, profile = new Path2D(), rows = [];
    for (let i=0; i<levels; i++) {
      const t = i/(levels-1), seed=k+57*i;
      const scale = (narrow ? .99 : small ? .95 : 1.12) - .51*t;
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
      paint(g,pineBough,ramp(g,0,-6,2,9,dark,rim));
      paint(g,needles,ramp(g,-6,-5,9,7,green,dark));
      paint(g,boughShade,'#10294542');
      paint(g,boughSun,ramp(g,-3,-6,5,4,sun,green));
      for (let j=0;j<7;j++) {
        const seed=k+81*i+j*3, px=(j-3)*2.42, py=-2.2+Math.abs(px)*.44-sample(seed)*1.6;
        oval(g,px,py,1.3,.46,px<0 && j%2===0 ? sun : green,px<0?-.63:.59);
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
    const lobes = [[0,-13,1.28],[-7,-16,1.08],[7,-17,1.04],[0,-17,.98],
      [6,-22,1],[-6,-22,.99],[lean,-24,1.08],[lean,-28,.86]];
    const canopyEdge = new Path2D(), clusters = [];
    for (let i=0; i<lobes.length; i++) {
      if (i===7 && !birch && variant%2) continue;
      const [x,y,size] = lobes[i], seed = k + i*37;
      const branch = sprays[(variant+i)%2];
      const m = new DOMMatrix().translate(x+(sample(seed)-.5)*2.8, y+(sample(seed+3)-.5)*3)
        .rotate(32*(sample(seed+2)-.5)).scale(size,size*(.85+.22*sample(seed+1)));
      canopyEdge.addPath(branch, m);
      clusters.push({branch, m, seed});
    }
    line(g, canopyEdge, outline, 2.25);
    paint(g, canopyEdge, rim);
    if (willow) for (let i=0; i<7; i++) {
      g.save();
      g.translate((i<4?-1:1)*(9+i%4*1.52),-16-sample(k+i)*3);
      g.scale(.74, .82+sample(k+21+i)*.37);
      paint(g,frond,ramp(g,0,3,1,7,green,dark,rim),rim,.72);
      oval(g,-.97,5,.54,3,green,.14);
      g.restore();
    }
    for (let i=0; i<clusters.length; i++) {
      const {branch,m,seed} = clusters[i];
      g.save(); g.transform(m.a,m.b,m.c,m.d,m.e,m.f);
      paint(g,branch,ramp(g,-3,-5,3,8,i<2 ? dark : green, i>4 ? green : dark,rim));
      paint(g,lace,i<3 ? green : ramp(g,-3,-4,4,4,sun,green));
      for (let j=0; j<14; j++) {
        const x = sample(seed+8+j)*12-6, y = sample(seed+22+j)*6-4.8+Math.abs(x)*.25;
        oval(g,x,y, .56+sample(seed+15+j)*.78, .54, j%4===0 ? sun : j%3 ? green : dark, x<1 ? -.56 : .58);
      }
      g.restore();
    }
    g.restore();
  }

  const rootLeaves = new Path2D('M-10 1-13-3-8-1-7-5-4 0-3-2 0 1 5-1 5-4 7-2 10-4 10-1 13-1 9 2 4 2 0 1-5 2Z');
  function treeShadow(g, x, y, width, snow) {
    const dapple = g.createRadialGradient(x, y, 1, x, y, width * .63);
    dapple.addColorStop(0, snow ? '#33518760' : '#153b428f');
    dapple.addColorStop(1, '#173d4800');
    oval(g, x, y, width * .63, 6, dapple);
    oval(g, x, y, width * .37, 2.7, '#13253a76');
    g.save(); g.translate(x,y); g.scale(.65 + sample(x+y*173)*.36, .86);
    paint(g, rootLeaves, snow ? '#d9eff6' : '#37633a', '#263e39', .4);
    g.restore();
  }
  const berryLeaf = new Path2D('M0 0Q-2.8-2.1-.1-5Q2.6-3.5 0 0Z');
  const berryCrown = new Path2D('M-10 2Q-12-3-7-4Q-7-7-3-6Q.7-10 4-6Q8-7 8-3Q12-2 10 2L8 4 4 4Q0 7-3 5L-8 5Z');
  function bush(g, ripe, snow, variant) {
    const k = variant * 151;
    paint(g,berryCrown,ramp(g,-3,-6,2,11,'#b2b84f','#39774c','#193d3b'),'#203733',1.25);
    for (let i=0;i<18;i++) {
      const x=(i%6-2.5)*3.3+sample(k+i)-.5, y=4.4-Math.floor(i/6)*3.6+Math.abs(x)*.25-1.5*sample(k+41+i);
      g.save();
      g.translate(x,y);
      const a = i%2 ? .51 : -.78;
      g.rotate(a+(sample(k+16+i)-.5)*.8);
      paint(g,berryLeaf,i<6?'#397052':i<12?'#79a546':snow?'#d8eef2':'#b8cc61');
      oval(g,-.45,-3,.43,1.44,i<6?'#5e9353':snow?'#f8f6df':'#efd862',.23);
      g.restore();
    }
    if (!ripe) return;
    for (const [i,[x,y]] of [[-5.7,.8],[.2,-3.3],[5.3,1.1]].entries()) {
      g.save();
      g.translate(x+sample(k+i+10)*1.8-1,y+sample(k+i+19)*2-1);
      g.rotate((sample(k+i+37)-.5)*1.6);
      for (const [a,b] of [[-1.4,.15],[1.6,-.6],[.6,1.74]]) {
        oval(g,a,b,1.93,2,'#632634');
        oval(g,a-.18,b-.38,1.58,1.42,b>1?'#de3840':'#ff623f');
        oval(g,a-.65,b-.91,.6,.54,'#ffdea0');
      }
      g.restore();
    }
  }
  // Cracks meet the next tile at the centre of a shared edge. Inside the tile
  // the exposed facets depend on position, never on a render pass or chunk.
  const ledges = [
    new Path2D('M-14-2-9-3-7-6 2-4 5-6 9-4 14-2V15H-14Z'),
    new Path2D('M-14-2-7-1-3-4 1-3 6-5 9-3 14-2V15H-14Z'),
    new Path2D('M-14-2-8-4-3-2 2-6 8-5 10-2 14-2V15H-14Z')
  ];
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
    const light=snow?'#effaff':'#e9c792';
    g.fillStyle=snow?'#b4d2df':'#8c8a93';
    g.fillRect(-14,-14,28,28);
    // Use a continuous shelf on the south edge and broad, cool broken planes above.
    if (!(mask&8)) {
      paint(g,face,ramp(g,0,-3,0,12,'#858697','#545875','#2f334d'));
      line(g,face,'#3f4057',.96);
      g.save();g.translate(0,-.83);line(g,face,light,.87);g.restore();
    }
    if (!(mask&4)) paint(g,new Path2D('M-14-6-8-6-5-7 0-5 5-7 9-5 14-6V-14H-14Z'),snow?'#fff9ec':'#d7b997');
    // Fold strata across shared edges, including corners surrounded by rock.
    if(mask&4) {
      paint(g, upperFacet, snow?'#d8e6e9':'#a69b90');
      paint(g, upperSplit, snow?'#9eb1c5':'#6d6c7d');
      line(g, upperRim,light,.72);
    }
    const crest = (mask&8 ? -4 : 0) + sample(k+12)*1.6-.8;
    for(let i=0;i<(mask&8?2:1);i++){
      g.save();
      g.translate(sample(k+i+9)*5-2.5,crest+i*10);
      g.scale((sample(k+i+17)>.5?1:-1) * (1.01+sample(k+i+33)*.39), .82+sample(k+i+42)*.48);
      paint(g,slab,ramp(g,-8,-6,9,10,snow?'#e7faff':'#c6af94',snow?'#96bad3':'#898791','#585b74'));
      paint(g,fracture,'#26345562');
      line(g,stoneGrain,'#cfbca575',.48);
      line(g,fissure,'#383850c2',.81);
      line(g,ridge,light,.95);
      g.restore();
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
  const ridge = new Path2D('M-9-2-6-5-1-6M-7-1.2-3-2-.5.6 4-3 7-3');
  const looseRock = new Path2D('M-9 1-7-5-2-7 5-6 9-1 8 4 3 6-5 5Z');
  const looseTop = new Path2D('M-8 1-6-4-2-6 4-5 6-3 0-4-4-2Z');
  const looseCrack = new Path2D('M-7 1-2 2 1-2 6-2M-2 2 0 5');


  // Timber and cut stone share the simulation's continuous joint mask.
  const beams = {
    wall: ['#ffda82','#d28840','#99502e','#552e29'],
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
    if (!(mask & 8)) {
      const l = mask & 1 ? -12 : -6.3, r = mask & 2 ? 12 : 6.3;
      g.fillStyle = ramp(g,0,1,0,5,deep,shadow,deep);
      g.fillRect(l,1,r-l,5.9);
      g.fillStyle = grain; g.fillRect(l,3.8,r-l,.62);
      g.fillStyle = deep; g.fillRect(l,3.04,r-l,.65);
      if (type !== 'wall' || mask & 4 || !(mask & 1) || !(mask & 2)) {
        g.fillStyle = deep; g.fillRect(-3,0,6,6.65);
        g.fillStyle = shadow; g.fillRect(-2,0,4,6);
        g.fillStyle = grain; g.fillRect(-1.77,0,.81,5.65);
      }
    }
    g.restore();
  }
  const knot = new Path2D('M-7 0Q-2-2 .5-.6Q3 .4 7-.6M-5 1Q-2 0 0 .9L3 1');
  function timber(g, type, mask, face, snow, key) {
    const [sun, grain, shadow, deep] = beams[type];
    const wood = type === 'wall';
    const vertical = mask & 12, horizontal = mask & 3;
    g.save(); g.clip(face);
    const surface = () => {
      g.fillStyle = ramp(g, 0,-6,0,12, snow ? '#e6f4f0' : sun, grain, grain, shadow);
      g.fillRect(-13, -6, 26, 12);
      g.fillStyle = deep; g.fillRect(-13, 4.3, 26, 1.3);
      g.fillStyle = snow ? '#ffffff' : sun; g.fillRect(-13,-5,26,.76);
      if (wood) {
        line(g, knot, '#773b29a8',.52);
        g.fillStyle = '#71353296'; g.fillRect(-13,1.9,26,.77);
        g.fillStyle = '#ffe3a070'; g.fillRect(-13,2.7,26,.48);
        if (sample(key) < .54) { g.fillStyle = '#ffe39e99'; g.fillRect(3,-2.65,5,.43); }
      } else {
        for (const x of [-8,4]) {
          g.fillStyle = deep; g.fillRect(x,-5,.9,10);
          g.fillStyle = sun; g.fillRect(x+1,-4,.64,8);
          if (type !== 'ironWall') {
            g.fillStyle = shadow; g.fillRect(x+3,.6,3,.56);
            g.fillStyle = sun; g.fillRect(x+6,-1.7,1.9,.55);
          }
        }
      }
    };
    if (vertical) {
      g.save(); g.rotate(-Math.PI/2); surface(); g.restore();
    }
    if (horizontal || !vertical) surface();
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
        } else if (!stone) {
          g.save(); g.translate(col+10+tint*10, row+3.3);
          line(g, knot, '#633b302e',.42);
          g.restore();
          oval(g, col+1.9,row+3,.49,.43,'#70443177');
          oval(g, col+w-2,row+3,.49,.43,'#70443177');
        }
      }
    }
    g.restore();
  }
  const stitch = new Path2D('M0-3 2.5 0 0 3-2.5 0Z');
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
      paint(g,roll,ramp(g,0,-length,0,6.8,'#ffeeb8','#e3c587','#a66742'),contour,1.15);
      stroke(g,'M-5 '+(-length+.5)+'v6M5 '+(-length+.5)+'v6','#7d4938',1.15);
      const cloth = new Path2D();
      cloth.roundRect(-7,-length+7.5,14,length*2-12,1.36);
      paint(g,cloth,ramp(g,-7,0,14,0,'#a94f31','#e68438','#ad4f32'),'#653431',.76);
      stroke(g,'M-6 '+(length-9)+'h12M-6 '+(length-7)+'h12','#ffce72',.94);
      g.restore();
      return;
    }
    paint(g,frame,medic?'#6c838b':'#a15934','#3f2428',1.25);
    line(g,new Path2D('M-7 1V-7H6'), '#fbc976', .84);
    paint(g,pillow,ramp(g,0,-length,1,9,'#fffada','#ffedc5','#c6a687'),'#71433b',.8);
    paint(g,quilt,ramp(g,-7,0,14,1,...(medic ? ['#86aba7','#f2f4d5','#c2dbc7','#689694'] :
      ['#244f73','#4db4bc','#30889f','#263f6a'])),'#362f3a',.91);
    g.fillStyle = medic ? '#ffeacb' : '#ffcc75'; g.fillRect(-6.7,top+1,13.4,1.4);
    g.fillStyle = '#fffad681'; g.fillRect(-6.3,length-4.2,12.6,.76);
    g.translate(0,(top+length)/2);
    if (medic) {
      g.fillStyle = '#bc303f'; g.fillRect(-4,-1.38,8,2.76); g.fillRect(-1.38,-4,2.76,8);
    } else {
      line(g,stitch,'#ffe398',.9);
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


  // The head is drawn once per appearance and reused by the roster and every map pose.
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
    paint(g,frame,ramp(g,2,4,19,23,'#fbd687','#c47440','#593749'),'#ffd791',.98);
    g.save(); g.clip(frame);
    oval(g,12,14,10.6,11.5,'#4d3832');
    oval(g,12,14,10.1,10.98,'#ffecb7');
    oval(g,12,14,9.7,10.6,ramp(g,4,3,7,18,'#8dc9c2','#51798a','#30324a'));
    const rays = new Path2D();
    for (let i=0; i<20; i++) {
      const t = i*Math.PI/10;
      rays.moveTo(12+7*Math.cos(t),14+7*Math.sin(t));
      rays.lineTo(12+9.3*Math.cos(t),14+10*Math.sin(t));
    }
    line(g,rays,'#fff8c777',.56);
    for (const side of [-1,1]) {
      oval(g,12+9*side,3.8,1.3,1.37,'#573036');
      oval(g,12+9*side,3.7,.91,.98,scarf);
      oval(g,12+9*side-.18,3.43,.44,.47,'#fffbd3');
    }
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
      g.fillStyle = weather === 'storm' ? '#213d6028' : '#29516b1b';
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


  const sprig = new Path2D('M0 5Q-11 5-10-2Q-4-3 0 3Q4-5 10-4Q10 1 4 3L8 4Q3 7 0 5Z');
  const stems = new Path2D('M0 5Q-3-1-5-5M0 4Q1 2 1-9M0 5Q3 1 6-5');
  function herbs(g) {
    oval(g, 0,5,10,2.4,'#1c344455');
    paint(g,sprig,ramp(g,0,-4,0,9,'#d7e462','#67ac4b','#20615b'),'#182e38',1.2);
    line(g,stems,'#254134',1);
    for (const [x,y] of [[-5,-4],[1,-8],[6,-5]]) {
      oval(g,x,y,3.54,3.46,'#3d283b');
      for (let i=0; i<5; i++) {
        const a = i*1.257;
        oval(g,x+Math.cos(a)*1.3,y+Math.sin(a)*1.3,1.52,1.33,i>2?'#ffb0ca':'#d7599b');
      }
      oval(g,x,y,1.22,1.15,'#ffec90');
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
  function outhouse(g,snow) {
    shape(g,'M-8-7L-3-13 8-7V5L3 8H-8Z',burnish(g,'#f1bc72','#a35d39','#633748'));
    shape(g,'M3-6L9-8V5L3 8Z','#593c4c');
    shape(g,'M-7 7V-6H1V7Z',burnish(g,'#dfa05a','#b46d41','#774337'));
    stroke(g,'M-4-5V6M-1-5V6','#8c5238',.8);
    shape(g,'M-11-6L-4-15 6-16 11-8 3-6-4-11-9-4Z',burnish(g,'#88bd97','#477466','#364357'));
    stroke(g,'M-10-6L-4-14 6-15 10-9',snow?'#e7f6fe':'#c3dca1',1.45);
    shape(g,'M-2-5Q-6-4-5-1Q-4 1-1 0Q-4-1-2-5Z','#ffe495');
    oval(g,0,3,1,1,'#ffdc86');
    stroke(g,'M-7 7H2','#f1b66b',1.2);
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
    shape(g,'M-9-8L-4-12 9-10V5L4 8H-9Z',burnish(g,'#c2ffed','#468e99','#33405c'));
    shape(g,'M4-7L9-10V5L4 8Z','#324964');
    shape(g,'M-11-9L-6-14H8L11-10 4-6H-11Z',burnish(g,'#fff5cd','#c4d9d8','#7d83a4'));
    stroke(g,'M-9-10L-5-13H8',snow?'#fff':'#fff7e2',1.4);
    shape(g,'M-3-5Q-9 2-3 4Q3 3-3-5Z','#b7faff');
    stroke(g,'M-8 6H3M2-3V2','#ffcf81',1.35);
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
    g.fillStyle = '#975235';
    if (vertical) g.fillRect(-.44,-h-1,.88,h*2-.5);
    else g.fillRect(-w+1,-1.7,2*w-2,.82);
  }

  const pennant = new Path2D('M-9-21H9V-8L0 0-9-8Z');
  const house = new Path2D('M-5-13 0-18 5-13 4-13V-8H1V-12H-1V-8H-4V-13Z');
  function pin(g, x, y, tint, own) {
    g.save(); g.translate(Math.round(x),Math.round(y));
    line(g,pennant,'#1c1c2b',3.3);
    paint(g,pennant,own ? '#994835' : tint,'#ffe19a',1.2);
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
    const w = vertical ? 15 : 8, h = vertical ? 8 : 11;
    g.fillStyle = '#9b3930'; g.fillRect(-w/2,-h/2,w,h);
    g.fillStyle = '#f5cb79';
    for (const side of [-1,1]) g.fillRect(-w/2,side*(h*.5-1),w,.64);
    oval(g,.3,.85,4.8,2.66,'#592d2c');
    oval(g,0,0,4.68,2.49,'#fce5a2');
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
  const ear = new Path2D('M0 0Q-2-2-1.6-3L-.8-2.8-1.2-5 0-7 1-4.9 .8-4 1.7-4Q2-1 0 0Z');
  function plants(g, index, crop, stage) {
    if (stage==='fallow') return;
    const ripe = stage==='ripe', wheat = crop==='grain';
    const count = wheat ? 4 : 3;
    for (let row=0; row<2; row++) for (let i=0; i<count; i++) {
      const seed = index * 101 + row * 37 + i * 7;
      const x = (i+.5)*T/count-12+sample(seed)-.5, y = row*12-6+sample(seed+2)*1.8;
      oval(g,x,y,3.8,1.8,'#2d1f39a8');
      if (stage==='seeded') { oval(g,x,y-.8,1.07,.6,'#ffd688',-.45); continue; }
      g.save(); g.translate(x,y);
      const size = (.69+sample(seed+4)*.21)*(stage==='sprout' ? .61 : ripe ? 1 : .82);
      g.rotate(.48*(sample(seed + 11)-.5));
      g.scale(size,size);
      if (stage==='sprout') paint(g,seedling,'#95c944','#254c31');
      else if (wheat) {
        paint(g,blade,ripe?'#c98620':'#64933b','#533c2a');
        for (const side of [-1,1]) {
          g.save(); g.translate(side*1.3, -4-sample(seed+side)*4);
          g.rotate(side*(.12+sample(seed+side+3)*.35));
          paint(g,ear,ripe?'#ffbf35':'#97c83a',ripe?'#8a4921':'#385532',.61);
          oval(g,-.45,-4,.56,1.98,ripe?'#fff39c':'#d7f870',-.2);
          g.restore();
        }
      } else {
        const root = crop==='roots';
        if (ripe && root) {
          oval(g,0,-1.7,3.45,2.7,'#5b3327');
          oval(g,0,-2.16,2.82,2.36,'#ff7623');
          oval(g,-1.14,-2.6,.89,.53,'#ffdf73');
          g.translate(.2,-3.3);
        }
        if (ripe && !root) g.scale(1.13,1.24);
        paint(g,seedling,'#348448','#213e2b',1.31);
        g.translate(.15,-.68);
        paint(g,seedling,root?'#89b53e':'#64c64b');
        oval(g,-.46,-3.38,1.79,3.43,'#295638',-.17);
        oval(g,-.83,-3.98,1.33,2.57,ripe?'#d8eb71':'#92c858',-.27);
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
  function road(g, mask, seed, soil, wear) {
    // All four edges use the same path width. Grass can creep onto the
    // shoulders, but stays out of the junctions and the travelled centre.
    paint(g,soil,'#bc8b59');
    line(g,soil,'#996e4366',2.2);
    paint(g,wear,'#e3b576');
    g.save();
    g.clip(soil);
    const vertical = mask===12;
    if(vertical || mask===3) {
      g.save();
      if(vertical){g.translate(T,0);g.rotate(Math.PI/2);}
      for(const y of [8.6,15.4]) {
        const path = new Path2D();
        path.moveTo(0,y);
        path.quadraticCurveTo(12,y+(sample(seed)-.5)*3,T,y);
        line(g,path,'#955f373a',1.56);
        g.translate(0,.82);
        line(g,path,'#ffe0946a',.67);
        g.translate(0,-.82);
      }
      g.restore();
    }
    for(let i=0;i<19;i++) {
      const px=sample(seed+i+48)*T, py=sample(seed+i+65)*T;
      const r=.4+sample(seed+i+82)*1.12;
      oval(g,px,py,r,r*.56,'#7c583369',-.22);
      oval(g,px-.22,py-.46,r*.91,r*.43,i%3 ? '#d5ac71' : '#efd59d',-.22);
    }
    g.restore();
    const upright = !(mask&3);
    for(let i=0;i<14;i++){
      const side=i%2?1:-1, u=2+sample(seed+i)*20, v=12+side*(5.48+sample(seed+30+i)*3.2);
      let x=upright?v:u,y=upright?u:v;
      if(upright ? (mask&(u>12?8:4))===0 : (mask&(u>12?2:1))===0) {
        if (mask&(side>0?8:4)) continue;
        x = 12+(u-12)*.77;
        y = 12+side*(8-Math.abs(x-12)*.47);
      } else if(!upright && mask&(side>0?8:4) && Math.abs(u-12)<7) continue;
      const r=.57+sample(seed+65+i)*1.96;
      oval(g,x,y,r,.74,i%4<2?'#ecc076a8':'#92644073',-.29);
      if(i<2 && sample(seed+i+3)>.36){
        g.save();g.translate(x,y+.67);g.scale(.67,.62);
        paint(g,trackTuft,'#597644b2');
        g.translate(-.25,-.9);paint(g,trackTuft,'#b1c960');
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
  const cloak = new Path2D('M-3-10Q-8-10-9-5L-11 .2-8 0-9 2.7Q-4 3-1 .9L3-6Z');
  const fold = new Path2D('M-10-.6-7-6Q-4-10-1-8L-5-3-6 .1-7-1-8-.6Z');
  const collar = new Path2D('M-5-8Q.2-6 5-7.5L4-5.3Q1-4-2-4.9L-4.5-2.5-6-3.1-9-1.6-7-5-4-6Z');
  const hatPin = new Path2D('M-4-4.5Q-4-10-9-11L-8-8-9-8.6Q-8-5.4-4-4.5Z');
  const roseLeaf = new Path2D('M-5-1Q-9-3-8-6Q-5-6-5-3Q-6-7-3-7Q-2-3-5-1Z');
  function mantle(g, coat, trim, front) {
    if (!front) {
      paint(g,cloak,ramp(g,-8,-9,6,9,coat,coat,'#442738'),'#2d1f29',1.25);
      paint(g,fold,coat);
      return;
    }
    paint(g,collar,ramp(g,0,-7,1,6,'#ffe384',trim,coat),'#392337',.78);
    oval(g,-3.96,-5,1.63,1.54,'#532c2c');
    oval(g,-3.91,-5.27,1.26,1.08,'#ffb836');
    oval(g,-4.21,-5.57,.7,.58,'#fffada');
    oval(g,.66,-1.03,1.43,.93,'#f8bc54');
    oval(g,.73,-1.01,.85,.46,'#653922');
  }
  // Flat tints stay visible at roster size. Equipped headwear takes precedence.
  const insigniaByJob = {
    wood: [
      ['#b73734','M-6-2Q-8-6-3-8L2-9 6-5 2-5-4-4Z'],
      ['#fb9c49','M-6-5Q0-8 5-6L6-4-5-3Z']
    ],
    farm: [
      ['#c97e2c','M-5-5-4-8 2-9 5-5Z'],
      ['#ffda79','M-9-5Q-1-6 8-5L9-4Q0-2-9-3Z'],
      ['#568a47','M-5-6H4L5-5H-5Z']
    ],
    build: [
      ['#338da8','M-7-4Q-4-7 0-6L6-5 5-3Q1-5-6-2Z'],
      ['#ffd179','M-6-6-4-7-3-4-5-3Z']
    ],
    forage: [
      ['#994c96','M-7-4-6-9 1-7 7-5 2-3-3-4-5-1Z'],
      ['#c3e45a','M-5-4Q-9-6-8-10L-5-9-4-6-1-8Q-1-5-5-4Z']
    ],
    cook: [
      ['#f8e9c4','M-5-3-5-5Q-9-9-4-9Q-1-12 2-9Q8-9 5-5V-3Z'],
      ['#e38656','M-5-5H5V-3H-5Z']
    ],
    heal: [
      ['#fff0c8','M-5-4-3-8H4L5-4Z'],
      ['#d63b43','M-.7-8H.7V-7H2V-5.8H.7V-4.5H-.7V-5.8H-2V-7H-.7Z']
    ],
    research: [
      ['#596ac8','M-6-5Q-4-11 0-9L5-7 5-4 0-5Z'],
      ['#ffd365','M-2-7 0-9 2-7 0-5Z'],
      ['#e6f4f3','M-4-5Q-10-6-8-11L-6-9-5-10Z']
    ],
    haul: [
      ['#42b9c9','M-6-5Q0-3 5-5L5-3Q0-1-6-3Z'],
      ['#75e4c8','M-5-5-9-4-8-2-6-3-8 1-5 0Z']
    ],
    craft: [
      ['#935235','M-6-6Q0-8 5-6V-4H-6Z'],
      ['#f7b653','M-5-7-3-8-1-7V-4H-5ZM0-7 2-8 4-7V-4H0Z'],
      ['#84e1ec','M-4-6H-2V-5H-4ZM1-6H3V-5H1Z']
    ],
    mine: [
      ['#c77928','M-7-4Q-6-10 0-9Q6-9 6-4Z'],
      ['#ffc04a','M-7-5H7V-3.1H-7Z'],
      ['#fff8b6','M-2-8H2V-4H-2Z']
    ],
    tame: [
      ['#edc589','M-6-3Q-7-9-2-8Q2-11 4-6L5-4Z'],
      ['#fff0c1','M-7-5Q-5-7-3-6Q0-8 2-6Q6-7 6-4L-6-3Z']
    ],
    hunt: [
      ['#638c38','M-6-3Q-5-7-7-9L1-8 6-4Z'],
      ['#aacc55','M-6-5Q-1-5 6-6L8-4-6-3Z'],
      ['#eb9951','M-4-4-8-7-8-10-5-8Z']
    ],
    firefight: [
      ['#d3442a','M-6-3Q-7-9 0-9Q6-9 6-4L8-3H-8Z'],
      ['#ffc659','M-6-5H6L7-3H-7Z'],
      ['#ffe392','M-2-8H2L1-5 0-4-1-5Z']
    ],
    combat: [
      ['#8baace','M-7-4Q-6-10-.5-9Q5-9 6-4L5 0 4-3H-4L-6 0Z'],
      ['#c74456','M-2-8-5-11H1L2-8Z'],
      ['#efbc65','M-6-5-1-5 0-8 1-5H6V-4H-6Z']
    ]
  };
  // Bake a light upper edge and a cool lower edge once per profession.
  const hatPrints = new Map();
  for (const [job, pieces] of Object.entries(insigniaByJob)) {
    const canvas = document.createElement('canvas');
    canvas.width = 80; canvas.height = 56;
    const brush = canvas.getContext('2d');
    brush.setTransform(4,0,0,4,40,48);
    for (const [tint,d] of pieces) {
      const path = new Path2D(d);
      paint(brush,path,tint);
      paint(brush,path,ramp(brush,-4,-9,7,5,'#fff5b579','#fffdaa04','#3b224573'));
      line(brush,path,contour,.78);
    }
    hatPrints.set(job,canvas);
  }
  function finery(g, c) {
    if (c.kind==='raider') return;
    const signature = (c.id===0 && c.job==='wood') || (c.id===1 && c.job==='farm') || (c.id===2 && c.job==='build');
    const accessory = signature ? null : hatPrints.get(c.job);
    if (accessory) {
      g.drawImage(accessory,-10,-11.4,20,13.4);
      return;
    }
    if (c.id===1 || c.id===3) {
      paint(g,hatPin,ramp(g,-8,-11,2,6,'#ffe588','#ff7548','#9b2541'),'#3c2531',.84);
      oval(g,-4.5,-5.34,.99,.9,'#ffea8b');
    } else if (c.id===0) {
      paint(g,roseLeaf,'#7dc565','#332b23',.74);
      for (let i=0; i<5; i++) oval(g,-5+1.25*Math.cos(i*1.26),-2+1.19*Math.sin(i*1.26),.88,.83,'#ffdc7f');
      oval(g,-5,-2,1.09,1,'#c54b32');
    } else if (c.id===2) {
      paint(g,new Path2D('M-5-4.4-3-3.1Q1-5 5-3L5-2Q.5-3.4-3-1.7L-5-2.2Z'),'#1a9fba','#35222d',.54);
      oval(g,-3.62,-2.31,1.09,1.06,'#ffce5f');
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
  function apparel(g, kind) {
    const ink = '#2c1e2b';
    if (kind === 'strawHat') {
      paint(g,hatCrown,ramp(g,0,-9,1,6,'#ffe7a0','#ec962c','#ad592e'),ink,.95);
      paint(g,hatBand,'#198678',ink,.55);
      paint(g,hatBrim,ramp(g,-3,-5,1,3,'#ffec92','#e99835','#bd602d'),ink,.9);
    } else if (kind === 'circlet') {
      paint(g,circlet,ramp(g,0,-7,0,6,'#fff797','#faac47','#bf522d'),ink,.92);
      paint(g,jewel,'#16d2c1',ink,.67);
      oval(g,1.3,-4,.59,.65,'#d7fff1');
    } else if (kind === 'barkVest') {
      paint(g,vest,ramp(g,-5,-7,8,7,'#ffa946','#c24927','#772839'),ink,1);
      line(g,scales,'#622435',.8);
      g.fillStyle = '#ffd276'; g.fillRect(-5,-.4,10.6,1.1);
    } else if (kind === 'surcoat') {
      paint(g,cape,ramp(g,-4,-7,6,9,'#52ddeb','#296bb0','#283768'),ink,1);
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

  return { station, landmarks, miniature, pasture, apparel, mantle, finery, portal, cornice, footbridge, road, furrows, plants, sample, rack, placeSetting, herbs, pollen, pin, atlasEdge, lantern, bench, emblem, ramp, visage, cameo, fur, pack, weatherLight, snowPattern, snowColor, timber, sill, boards, bed, table, river, canopy, treeShadow, bush, strata };
})();
