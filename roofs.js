(function(root, make) {
  const api=make();
  if (typeof module!=='undefined') module.exports=api;
  else root.ColonyRoofs=api;
})(globalThis, function() {
  'use strict';
  const unit=12, tile=unit*2, pitch=.42;
  const dx=[0,1,1,0], dy=[0,0,1,1]; // NW, NE, SE, SW

  // Model the eaves on a half-tile grid. Walls carry the roof to their
  // centreline, including corners. An explicitly open cell stays open.
  function footprint(covered,tiles,roofs,w,h,wall) {
    const stride=2*w+2, size=stride*(2*h+2);
    const depth=new Uint16Array(size);
    const support=p=>roofs?.[p]!==false && wall(tiles[p]?.type);
    for(let i=0;i<covered.length;i++) if(covered[i]) {
      const col=i%w, row=Math.floor(i/w);
      const left=col && support(i-1), right=col<w-1 && support(i+1);
      const up=row && support(i-w), down=row<h-1 && support(i+w);
      const start=(row*2+1)*stride+col*2+1;
      for(let y=up?-1:0;y<=(down?2:1);y++) for(let x=left?-1:0;x<=(right?2:1);x++) {
        if ((x<0 || x>1) && (y<0 || y>1) && !support(i+(y<0?-w:w)+(x<0?-1:1))) continue;
        depth[start+y*stride+x]=1;
      }
    }
    // Chessboard distance makes all four planes meet on straight hips,
    // including the valleys of concave rooms. The zero border is the outside.
    for(let i=stride;i<size-stride;i++) if(depth[i]) {
      depth[i]=1+Math.min(depth[i-1],depth[i-stride-1],depth[i-stride],depth[i-stride+1]);
    }
    let maxDepth=0;
    for(let i=size-stride-1;i>=stride;i--) if(depth[i]) {
      depth[i]=Math.min(depth[i],1+Math.min(depth[i+1],depth[i+stride-1],depth[i+stride],depth[i+stride+1]));
      maxDepth=Math.max(maxDepth,depth[i]);
    }
    const corner=p=>Math.min(depth[p],depth[p-1],depth[p-stride],depth[p-stride-1]);
    return {depth,stride,w,h,corner,maxDepth};
  }

  // At a cell's centre the height is a half-integer, at vertices it is
  // integral. The four triangles therefore slope exactly N, E, S or W.
  function mesh(field,bounds,emit) {
    const {depth,stride,corner}=field;
    const offsets=[-stride,1,stride,-1];
    const vertices=[0,1,1+stride,stride];
    const z=[], face=[], points=[];
    const vertex=(x,y,d)=>[x*unit,(y-pitch*d)*unit];
    for(let y=bounds.top*2;y<bounds.bottom*2;y++) for(let x=bounds.left*2;x<bounds.right*2;x++) {
      const p=(y+1)*stride+x+1;
      if (!depth[p]) continue;
      const height=depth[p]-.5, middle=vertex(x+.5,y+.5,height);
      for(let i=0;i<4;i++) {
        z[i]=corner(p+vertices[i]);
        points[i]=vertex(x+dx[i],y+dy[i],z[i]);
      }
      for(let i=0;i<4;i++) {
        const j=(i+1)%4;
        const outward=z[i]===z[j] ? (height>z[i]?0:2) : (z[i]>z[j]?1:3);
        face[i]=(i+outward)%4;
        emit.face(face[i],points[i],points[j],middle);
        const adjacent=depth[p+offsets[i]];
        if (!adjacent) emit.eave(i,points[i],points[j]);
        else if (i<2 && adjacent===depth[p] && z[i]===z[j]) {
          emit.seam(z[i]>height,points[i],points[j]);
        }
      }
      for(let i=0;i<4;i++) if(face[i]!==face[(i+3)%4]) {
        emit.seam(face[i]===i || face[i]===(i+1)%4,points[i],middle);
      }
    }
  }
  // Back, shaded right, front and sunlit left. Scallops, grain and
  // highlights stay in world space while the camera pans or zooms.
  const colours=[
    ['#502735','#a14532','#ce633b','#ee9253'],
    ['#402338','#783045','#9a4250','#c06b5a'],
    ['#592633','#ba4930','#df6937','#ffab58'],
    ['#693132','#ce5930','#ee853e','#ffca68']
  ];
  const textures=new Map();
  function shingles(g,side,weather,art) {
    const key=side+weather;
    if (!textures.has(key)) {
      const canvas=document.createElement('canvas');
      const width=10, height=7, size=3;
      canvas.width=width*6*size; canvas.height=height*8*size;
      const b=canvas.getContext('2d');
      b.scale(size,size);
      const snow=weather==='cold', wet=weather==='rain';
      const shade=side===1 || side===0;
      const [edge,dark,base,light]=snow ? (shade ?
        ['#576687','#7586a0','#8498b0','#b6cadd'] : ['#687896','#819bb2','#b3c7d7','#dbebf3']) : colours[side];
      b.fillStyle=edge; b.fillRect(0,0,width*6,height*8);
      b.lineJoin=b.lineCap='round';
      const piece=new Path2D('M.3-.7H9.8L9.55 5.5Q9.2 7.5 6.1 7.9L3.2 7.7Q.3 7.3.15 5.2Z');
      const lip=new Path2D('M1.5 5.6Q3.4 7.4 7.95 6.1');
      const grain=new Path2D('M1.9 1.1L2.3 4.4M7.5 2.4L7.25 4.7');
      const cap=new Path2D('M.25-.5H10.2V5.8Q8.9 6.9 6 7.1 2 7.6.25 5.6Z');
      const drift=new Path2D('M-.4-1H10.3V3.8Q8.6 6.3 6.1 4.9Q4 4 3 6Q1 8-.4 5.4Z');
      for(let y=-1;y<8;y++) for(let x=-1;x<6;x++) {
        const seed=((y+8)%8)*193+(x+6)%6+271*side;
        const tint=art.sample(seed);
        b.save();
        b.translate(x*width+(y&1)*width/2,y*height);
        b.fillStyle=art.ramp(b,0,-1,1.3,9,dark,tint<.17?dark:base,tint>.73?light:base);
        b.fill(piece); b.strokeStyle=edge; b.lineWidth=.85; b.stroke(piece);
        b.strokeStyle=light; b.lineWidth=.92; b.stroke(lip);
        b.strokeStyle='#64263762'; b.lineWidth=.58; b.stroke(grain);
        if (tint>.44) {
          b.strokeStyle=wet?'#ffe9c2c9':'#ffdd8a80'; b.lineWidth=.74;
          b.beginPath(); b.moveTo(3.2,2+tint); b.lineTo(3.5,4.4+tint); b.stroke();
        }
        if (snow) {
          b.fillStyle=shade ?
            art.ramp(b,0,0,1.3,7,'#90aec9',tint>.44?'#a1c3de':'#96b6ce','#d3e6ee') :
            art.ramp(b,0,0,1.3,7,'#cadcea',tint>.65?'#edf7ff':'#e0eff5','#fff9e6');
          b.fill(tint>.31?cap:drift);
          if (tint>.8) {
            b.strokeStyle='#ffffffbc'; b.lineWidth=.85; b.stroke(lip);
          }
        }
        b.restore();
      }
      if(wet) { b.fillStyle='#24244b39'; b.fillRect(0,0,60,56); }
      textures.set(key,canvas);
    }
    const pattern=g.createPattern(textures.get(key),'repeat');
    // Keep courses parallel to the eaves on the foreshortened side slopes.
    const transform=[[1,0,0,-.68],[0,-1,1,pitch],[1,0,0,1.06],[0,1,-1,pitch]][side];
    pattern.setTransform(new DOMMatrix([...transform,0,0].map(n=>n/3)));
    return pattern;
  }

  function paths(field,bounds) {
    const faces=Array.from({length:4},()=>new Path2D());
    const outline=new Path2D(), eaves=new Path2D(), front=new Path2D(), sides=new Path2D();
    const ridges=new Path2D(), valleys=new Path2D(), bands=new Path2D(), pins=new Path2D(), snowLip=new Path2D();
    const segment=(path,a,b)=>{path.moveTo(...a); path.lineTo(...b);};
    let count=0;
    mesh(field,bounds,{
      face(i,a,b,c) {
        const path=faces[i];
        segment(path,a,b); path.lineTo(...c); path.closePath();
        segment(outline,a,b); outline.lineTo(...c); outline.closePath();
        count++;
      },
      eave(i,a,b) {
        segment(eaves,a,b);
        if (i===2) {
          segment(front,a,b);
          const [x,y]=b;
          const sag=2+1.6*Math.sin(x*5+y);
          snowLip.moveTo(x,y-1.6); snowLip.lineTo(x+12,y-1.6);
          snowLip.lineTo(x+12,y+1.6);
          snowLip.quadraticCurveTo(x+7,y+sag+1,x+6,y+1.7);
          snowLip.quadraticCurveTo(x+3,y+sag,x,y+1.6);
          snowLip.closePath();
        }
        if (i%2) segment(sides,a,b);
      },
      seam(ridge,a,b) {
        segment(ridge?ridges:valleys,a,b);
        if(!ridge) return;
        const x=(a[0]+b[0])/2, y=(a[1]+b[1])/2;
        const scale=1.65/Math.hypot(b[0]-a[0],b[1]-a[1]);
        const nx=(b[1]-a[1])*scale, ny=(a[0]-b[0])*scale;
        bands.moveTo(x-nx,y-ny); bands.lineTo(x+nx,y+ny);
        if(a[1]===b[1] || a[0]===b[0]) {
          pins.moveTo(x+3,y); pins.lineTo(x+3.4,y);
        }
      }
    });
    return {count,faces,outline,eaves,front,sides,ridges,valleys,bands,pins,snowLip};
  }

  function paint(g,shape,weather,art) {
    const {faces,outline,eaves,front,sides,ridges,valleys,bands,pins}=shape;
    const snow=weather==='cold', edge='#2d1f32';
    const stroke=(path,color,width,x=0,y=0)=>{
      g.save(); g.translate(x,y); g.lineCap='round'; g.lineJoin='round';
      g.strokeStyle=color; g.lineWidth=width; g.stroke(path); g.restore();
    };
    g.save();
    // Cast the shadow onto the walls, then stack the timber fascia, tile
    // courses and raised copper ridge caps in the same three-quarter view.
    stroke(eaves,'#1c1d3940',12,3,7);
    stroke(front,'#21152a5c',8.5,0,5);
    stroke(eaves,edge,10,0,2);
    stroke(eaves,'#844232',7.4,0,2);
    stroke(eaves,'#ffb457',1.8,0,4.25);
    stroke(eaves,edge,7);
    stroke(eaves,snow?'#b8d7e6':'#c05b34',4.6);
    stroke(sides,'#ffd181',1.25,-1.25);
    g.fillStyle='#502439'; g.fill(outline);
    for(let i=0;i<4;i++) {
      g.fillStyle=shingles(g,i,weather,art);
      g.fill(faces[i]);
    }
    g.save(); g.clip(outline);
    stroke(eaves,'#46193724',13);
    stroke(eaves,'#381b3835',5);
    stroke(ridges,snow?'#ffffff31':'#ffbc5025',11,-1,-1.8);
    g.restore();
    stroke(front,'#552534',1.35,0,1.25);
    stroke(front,snow?'#fff9e9':'#ffb553',1.22,0,.2);
    if (snow) {
      g.fillStyle='#8099b2'; g.translate(0,.82); g.fill(shape.snowLip);
      g.fillStyle='#fffcec'; g.translate(0,-.82); g.fill(shape.snowLip);
    }
    stroke(valleys,'#392332a8',4.1);
    stroke(valleys,'#f9b46b',.83,-.5);
    stroke(ridges,'#461f3285',6.2,1.4,1.9);
    stroke(ridges,'#442034',5.15);
    stroke(ridges,snow?'#9cbace':'#cc6435',3.65);
    stroke(ridges,snow?'#fbffff':'#ffd072',1.5,-.51,-.78);
    stroke(bands,snow?'#65849f':'#78362bc9',.8);
    stroke(pins,'#fff0aa',1.35,0,-.83);
    g.restore();
  }
  function chimney(g,x,y,cap) {
    g.save();
    g.translate(x,y);
    g.strokeStyle='#352135'; g.lineWidth=1.35; g.lineJoin='round';
    g.fillStyle='#37203466';
    g.fill(new Path2D('M-5 1L4-4 12 3 6 6Z'));
    function brick(path,fill) {
      const p=new Path2D(path);
      g.fillStyle=fill; g.fill(p); g.stroke(p);
    }
    brick('M-5 1V-13H5V0L2 2Z','#bd6952');
    brick('M2-12H5V0L2 2Z','#7c3d40');
    g.fillStyle='#f8b872';
    g.fillRect(-4.3,-9,5.6,1.15); g.fillRect(-4.3,-5,3.8,1);
    brick('M-6-10V-14L-3-16H6V-12L3-10Z',cap);
    g.fillStyle='#452938'; g.fillRect(-3,-14,7,1.9);
    g.restore();
  }

  function porch(g,x,y,cap,ridge,night) {
    g.save();
    g.translate(x,y);
    g.lineJoin=g.lineCap='round';
    const fill=(d,color)=>{
      const p=new Path2D(d);
      g.fillStyle=color; g.fill(p);
      g.strokeStyle='#342133'; g.lineWidth=1.1; g.stroke(p);
    };
    fill('M-10 2L-.5-9 10 2 7 3H-7Z',night?'#8f5043':'#d48a4a');
    fill('M-12 .6L-.6-11 5.2-10 12 1 9 2-.4-7.5-9 2Z',cap);
    g.beginPath();
    g.moveTo(-10,.2); g.lineTo(-.5,-9.6); g.lineTo(9,.2);
    g.strokeStyle=ridge; g.lineWidth=1.55; g.stroke();
    fill('M-3.5 1L-3.4-1.6Q0-6 3.4-1.6V1Z','#25404b');
    g.fillStyle=night?'#ffd577':'#74b9aa';
    g.fillRect(-2.2,-1.7,1.35,2.1); g.fillRect(.75,-1.7,1.35,2.1);
    g.fillStyle=night?'#bd7349':'#ffbc5c';
    g.fillRect(-7,1.5,14,.86);
    g.restore();
  }

  // Compute heights for the whole map so ridges never shift on pan. Rasterise
  // only the visible band with a margin for panning and a fixed pixel budget.
  let cache;
  function geometry(covered,s,engine,revision) {
    if (cache?.tiles===s.tiles && cache.revision===revision && cache.covered===covered &&
        cache.roofs===s.roofs) return cache;
    const {W,H}=engine;
    const wall=type=>type==='door'||engine.walls.includes(type);
    const previous=cache?.W===W && cache.H===H ? cache : null;
    const mask=previous?.mask ?? new Uint8Array(W*H);
    let changed=!previous;
    for(let i=0;i<mask.length;i++) {
      const value=(covered[i]?1:0) | (wall(s.tiles[i].type) && s.roofs?.[i]!==false ? 2:0);
      if(mask[i]!==value) { mask[i]=value; changed=true; }
    }
    if(changed) cache={W,H,mask,field:footprint(covered,s.tiles,s.roofs,W,H,wall)};
    Object.assign(cache,{tiles:s.tiles,covered,roofs:s.roofs,revision});
    return cache;
  }

  function sheet(data,bounds,weather,scale,art,dark,slot='sheet',aligned=null) {
    const last=data[slot];
    if (last && (!aligned || last.area===aligned) && last.weather===weather && last.scale===scale && last.dark===dark &&
        bounds.left>=last.area.left && bounds.right<=last.area.right &&
        bounds.top>=last.area.top && bounds.bottom<=last.area.bottom) return last;
    const area=aligned ?? {left:Math.max(0,bounds.left-3),right:Math.min(data.W,bounds.right+3),
      top:Math.max(0,bounds.top-3),bottom:Math.min(data.H,bounds.bottom+3)};
    const extra=Math.ceil((data.field.maxDepth*pitch*unit+9)/tile);
    const shape=paths(data.field,{...area,bottom:Math.min(data.H,area.bottom+extra)});
    const result=data[slot]={area,scale,weather,dark};
    if (!shape.count) return result;
    const w=(area.right-area.left)*tile, h=(area.bottom-area.top)*tile;
    const resolution=Math.min(scale,Math.sqrt(3000000/(w*h)),4096/Math.max(w,h));
    const canvas=last?.canvas ?? document.createElement('canvas');
    canvas.width=Math.ceil(w*resolution); canvas.height=Math.ceil(h*resolution);
    const brush=canvas.getContext('2d');
    const x=tile*area.left, y=tile*area.top;
    brush.scale(canvas.width/w,canvas.height/h);
    brush.translate(-x,-y-9);
    paint(brush,shape,weather,art);
    if (dark) {
      brush.globalCompositeOperation='source-atop';
      brush.fillStyle='rgba(20,33,66,'+dark*.087+')';
      brush.fillRect(x,y+9,w,h);
    }
    return Object.assign(result,{canvas,x,y,w,h});
  }

  let cutaway, cutLayer, cutKey, cutCoat;
  const roofWeather=sky=>sky==='cold'?'cold':['rain','storm'].includes(sky)?'rain':'dry';
  function draw(g,s,engine,art,covered,bounds,view,revision,actors,options) {
    const {W,H}=engine;
    const data=geometry(covered,s,engine,revision);
    const {season}=options;
    const target=roofWeather(s.weather), previous=roofWeather(season?.from ?? s.weather);
    const amount=target===previous ? 1 : target==='cold' ? season.snow : previous==='cold' ? 1-season.snow : season.sky;
    const weather=amount===1 ? target : previous;
    const scale=Math.min(3,Math.max(1,Math.ceil(view.scale*(view.ratio || 1))));
    const dark=Math.round((1-options.daylight)*5);
    const layer=sheet(data,bounds,weather,scale,art,dark);
    if (amount===1) delete data.coat;
    if (!layer.canvas) return;
    const {canvas,x,y,w,h}=layer;
    // Both sheets must share the same bounds even after panning.
    const coat=amount>0 && amount<1 ? sheet(data,bounds,target,scale,art,dark,'coat',layer.area) : null;
    const holes=[];
    const expose=(px,py,radius)=>{
      const col=Math.floor(px/tile), row=Math.floor(py/tile);
      if(col>=0 && col<W && row>=0 && row<H && data.mask[row*W+col]) holes.push([px,py-8,radius]);
    };
    if (!options.edit) {
      for (const actor of actors) expose(actor.x,actor.y,33);
      if (options.target!=null) expose(options.target%W*tile+12,Math.floor(options.target/W)*tile+12,40);
    }
    g.save();
    if(options.edit) g.globalAlpha*=.28;
    if(holes.length || coat) {
      cutaway ??= document.createElement('canvas');
      const key=amount+'|'+holes.join('|');
      if (layer!==cutLayer || coat!==cutCoat || key!==cutKey) {
        cutLayer=layer; cutCoat=coat; cutKey=key;
        if(cutaway.width!==canvas.width || cutaway.height!==canvas.height) {
          cutaway.width=canvas.width; cutaway.height=canvas.height;
        }
        const brush=cutaway.getContext('2d');
        brush.save();
        brush.globalCompositeOperation='copy';
        if (coat?.canvas && (target==='cold' || previous==='cold')) {
          brush.drawImage(target==='cold' ? coat.canvas : canvas,0,0);
          brush.save();
          brush.globalCompositeOperation='destination-in';
          brush.scale(canvas.width/w,canvas.height/h);
          brush.translate(-x,-y);
          brush.fillStyle=art.snowPattern(season.snow);
          brush.fillRect(x,y,w,h);
          brush.restore();
          brush.globalCompositeOperation='destination-over';
          brush.drawImage(target==='cold' ? canvas : coat.canvas,0,0);
        } else {
          brush.drawImage(canvas,0,0);
        }
        if (coat?.canvas && target!=='cold' && previous!=='cold') {
          brush.globalCompositeOperation='source-atop';
          brush.globalAlpha=amount;
          brush.drawImage(coat.canvas,0,0);
          brush.globalAlpha=1;
        }
        brush.globalCompositeOperation='destination-out';
        brush.scale(canvas.width/w,canvas.height/h);
        brush.translate(-x,-y);
        for(const [cx,cy,r] of holes) {
          const fade=brush.createRadialGradient(cx,cy,0,cx,cy,r);
          fade.addColorStop(0,'#000'); fade.addColorStop(.55,'#000'); fade.addColorStop(1,'#0000');
          brush.fillStyle=fade;
          brush.fillRect(cx-r,cy-r,2*r,2*r);
        }
        brush.restore();
      }
      g.drawImage(cutaway,x,y,w,h);
    } else g.drawImage(canvas,x,y,w,h);
    g.restore();
    if (options.edit) return;
    const snow=season?.snow ?? Number(weather==='cold'), night=dark>2;
    const porchCap=art.snowColor(night?'#8c4544':'#ae422f','#dceffc',snow);
    const ridge=art.snowColor(night?'#dda774':'#ffce78','#ffffff',snow);
    const chimneyCap=art.snowColor('#e9ad74','#e4f6fd',snow);
    const wet=Number(previous==='rain')*(1-amount)+Number(target==='rain')*amount;
    const {corner,stride}=data.field;
    for(let row=bounds.top;row<bounds.bottom;row++) for(let col=bounds.left;col<bounds.right;col++) {
      const pos=row*W+col, t=s.tiles[pos];
      if (t.type==='door' && covered[pos-W] && !covered[pos+W] && s.roofs?.[pos]!==false && options.canSee(pos)) {
        const x=col*tile+12, y=row*tile+3;
        if (!holes.some(([u,v,r])=>Math.hypot(u-x,v-y)<r*.82)) porch(g,x,y,porchCap,ridge,night);
      }
      if(!covered[pos] || (t.type!=='hearth' && t.type!=='stove') || !options.canSee(pos)) continue;
      const cx=col*tile+12, cy=row*tile+3-pitch*unit*corner((2*row+2)*stride+2*col+2);
      if (holes.some(([u,v,r])=>Math.hypot(u-cx,v-cy)<r*.82)) continue;
      chimney(g,cx,cy,chimneyCap);
      if (!engine.isLit(t)) continue;
      for(let i=0;i<3;i++) {
        const age=((options.time/2250+i/3+art.sample(pos))%1);
        const drift=age*(7+10*wet)+Math.sin(age*7)*1.6;
        g.fillStyle='rgba(227,221,214,'+(.66*(1-age))+')';
        g.beginPath(); g.ellipse(cx+drift,cy-16-19*age,1.5+age*4,2+age*3,-.4,0,Math.PI*2); g.fill();
      }
    }
  }

  function thumbnail(g,x,y,art) {
    const field=footprint([true,true],[{},{}],null,2,1,()=>false);
    g.save();
    g.translate(x+2.25,y+6.6);
    g.scale(.405,.495);
    paint(g,paths(field,{left:0,top:0,right:2,bottom:1}),'dry',art);
    g.restore();
  }
  return {draw,thumbnail,footprint,mesh};
});
