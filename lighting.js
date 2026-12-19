(() => {
  'use strict';
  const palettes = {
    clear: [1, .995, .982], rain: [.943, .965, .995], storm: [.902, .945, .995],
    cold: [.939, .961, .987], fog: [.97, .983, .977], heat: [1, .968, .91], wind: [.934, .994, 1]
  };
  const surface = document.getElementById('world-lighting'), lightMap = document.createElement('canvas');
  const mask = lightMap.getContext('2d');
  let renderer, maskKey;
  const vertexSource = `
    attribute vec2 point;
    varying vec2 uv;
    void main() {
      uv = vec2(point.x, -point.y) * 0.5 + 0.5;
      gl_Position = vec4(point, 0.0, 1.0);
    }`;
  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec2 uv;
    uniform sampler2D lights;
    uniform vec3 tone;
    uniform vec4 view, bounds;
    uniform float night, clouds, drift, ink;
    float grain(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float softNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 t = smoothstep(0.0, 1.0, fract(p));
      return mix(mix(grain(cell), grain(cell + vec2(1.0, 0.0)), t.x),
                 mix(grain(cell + vec2(0.0, 1.0)), grain(cell + 1.0), t.x), t.y);
    }
    void main() {
      if (uv.x < bounds.x || uv.y < bounds.y || uv.x > bounds.z || uv.y > bounds.w) {
        gl_FragColor = vec4(0.0);
        return;
      }
      vec2 world = uv * view.zw + view.xy;
      float light = texture2D(lights, uv).a;
      float movingShade = softNoise(world / 6.0 + vec2(drift, drift * 0.26));
      vec2 edge = abs(uv - 0.5) * 2.0;
      float corner = smoothstep(0.48, 1.35, length(edge));
      float paper = grain(floor(world * 28.0)) - 0.5;
      vec3 shade = tone - vec3(0.041, 0.029, 0.017) * night;
      shade -= (movingShade * clouds + corner * (0.034 + ink * 0.027)) * (1.0 - light);
      shade += paper * (0.014 + ink * 0.01);
      vec3 warm = vec3(1.0, 0.966, 0.871);
      gl_FragColor = vec4(clamp(mix(shade, warm, light * (0.40 + night * 0.47)), 0.0, 1.0), 1.0);
    }`;
  const hide = () => { if (!surface.hidden) surface.hidden = true; };
  surface.addEventListener('webglcontextlost', () => { renderer = null; hide(); });
  function createRenderer() {
    if (!window.CSS?.supports('mix-blend-mode', 'multiply')) return null;
    const gl = surface.getContext('webgl', { alpha: true, antialias: false, depth: false, stencil: false,
      powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const vertex = compile(gl.VERTEX_SHADER, vertexSource), fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex); gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex); gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const point = gl.getAttribLocation(program, 'point');
    gl.enableVertexAttribArray(point);
    gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const uniforms = Object.fromEntries(['lights', 'tone', 'view', 'bounds', 'night', 'clouds', 'drift', 'ink']
      .map(name => [name, gl.getUniformLocation(program, name)]));
    gl.uniform1i(uniforms.lights, 0);
    return { gl, uniforms };
  }
  function size(canvas, width, height) {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      return true;
    }
    return false;
  }
  function drawMask(width, height, sources) {
    const w = Math.max(1, Math.ceil(width / 4)), h = Math.max(1, Math.ceil(height / 4));
    const resized = size(lightMap, w, h);
    const key = [width, height, ...sources.flatMap(({ x, y, radius, strength }) => [x, y, radius, strength])].join(',');
    if (!resized && key === maskKey) return null;
    maskKey = key;
    mask.setTransform(w / width, 0, 0, h / height, 0, 0);
    mask.clearRect(0, 0, width, height);
    for (const { x, y, radius, strength } of sources) {
      const falloff = mask.createRadialGradient(x, y, 0, x, y, radius);
      falloff.addColorStop(0, `rgba(247,173,88,${strength})`);
      falloff.addColorStop(.42, `rgba(247,173,88,${strength * .56})`);
      falloff.addColorStop(1, 'rgba(247,173,88,0)');
      mask.fillStyle = falloff;
      mask.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    return resized ? 'resized' : 'updated';
  }
  const cloudDensity = weather => weather === 'storm' ? .103 : weather === 'rain' ? .063 : .029;
  const shadowStrength = weather => weather === 'heat' ? .39 : weather === 'clear' ? .33 : weather === 'cold' ? .25 : .13;
  const skyValue = (season, read) => read(season.from)*(1-season.sky) + read(season.to)*season.sky;
  function draw(g, { width, height, x, y, worldWidth, worldHeight, tilePixels, weather, season, daylight, time, ink, sources }) {
    if (renderer === undefined) renderer = createRenderer();
    const target = palettes[weather] ?? palettes.clear;
    const previous = palettes[season?.from] ?? target;
    const tone = season && season.sky < 1 ? target.map((value,i)=>previous[i]+(value-previous[i])*season.sky) : target;
    const night = 1 - daylight;
    g.save();
    g.beginPath(); g.rect(x, y, worldWidth, worldHeight); g.clip();
    g.globalCompositeOperation = 'multiply';
    const gl = renderer?.gl;
    const usable = gl && !gl.isContextLost();
    if (!usable) {
      hide();
      if (sources.length) drawMask(width, height, sources);
      const tint = tone.map((value, i) => Math.round((value - [0.041, 0.029, 0.017][i] * night) * 255));
      g.fillStyle = 'rgb(' + tint.join(',') + ')';
      g.fillRect(0, 0, width, height);
    } else {
      const position = [width, height, x, y, tilePixels, worldWidth, worldHeight, weather, ink,
        ...sources.flatMap(light => [light.x, light.y, light.radius])].join(',');
      const now = performance.now();
      const cameraChanged = position !== renderer.position || surface.hidden;
      const atmosphereChanged = time !== renderer.time || daylight !== renderer.daylight || season?.sky !== renderer.sky;
      // The light layer moves with the camera. Slow weather effects can refresh less often than actors.
      if (cameraChanged || (atmosphereChanged && now - renderer.lastDraw >= 125)) {
        Object.assign(renderer, { position, time, daylight, sky:season?.sky, lastDraw: now });
        const { uniforms: u } = renderer;
        const scale = Math.min(1, 640 / Math.max(width, height));
        size(surface, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
        const maskChange = drawMask(width, height, sources);
        gl.viewport(0, 0, surface.width, surface.height);
        if (maskChange === 'resized' || !renderer.maskReady) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lightMap);
          renderer.maskReady = true;
        } else if (maskChange) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, lightMap);
        gl.uniform3fv(u.tone, tone);
        gl.uniform4f(u.view, -x / tilePixels, -y / tilePixels, width / tilePixels, height / tilePixels);
        gl.uniform4f(u.bounds, x / width, y / height, (x + worldWidth) / width, (y + worldHeight) / height);
        gl.uniform1f(u.night, night);
        gl.uniform1f(u.clouds, season ? skyValue(season,cloudDensity) : cloudDensity(weather));
        gl.uniform1f(u.drift, time / 26000);
        gl.uniform1f(u.ink, Number(ink));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      if (surface.hidden) surface.hidden = false;
    }
    if (sources.length) {
      g.globalCompositeOperation = 'screen';
      g.globalAlpha = .15 + night * .14;
      g.drawImage(lightMap, 0, 0, width, height);
    }
    g.restore();
  }
  // Composite a single silhouette so overlapping canopies cast one shadow.
  // The same bounded buffer becomes the moonlight wash once the sun sets.
  const wash = document.createElement('canvas'), brush = wash.getContext('2d');
  function prepareWash(view, width, height) {
    const ratio = Math.min(1, 960 / Math.max(width, height));
    const w = Math.ceil(width * ratio), h = Math.ceil(height * ratio);
    if (!size(wash, w, h)) {
      brush.resetTransform();
      brush.clearRect(0, 0, w, h);
    }
    const sx = w / width, sy = h / height;
    brush.setTransform(view.scale * sx, 0, 0, view.scale * sy, view.x * sx, view.y * sy);
    return brush;
  }
  function finishWash(g, view, width, height) {
    g.drawImage(wash, -view.x / view.scale, -view.y / view.scale, width / view.scale, height / view.scale);
  }
  function sunlight(g, view, width, height, hour, season, daylight, silhouettes) {
    if (daylight <= .03) return;
    const alpha = typeof season === 'string' ? shadowStrength(season) : skyValue(season,shadowStrength);
    const tilt = Math.max(-1, Math.min(1, (13.5 - hour) / 6));
    const dx = .14 + tilt * 1.02, dy = .29 + .22 * tilt * tilt;
    const ctx = prepareWash(view, width, height);
    ctx.save();
    silhouettes(ctx, dx, dy);
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#172d50';
    ctx.fillRect(0, 0, wash.width, wash.height);
    ctx.restore();
    g.save();
    g.globalAlpha = alpha * daylight;
    finishWash(g, view, width, height);
    g.restore();
  }

  // Traverse grid boundaries to light the inside face of a wall. A door admits light
  // as soon as its leaf is open. The lamp, wall tests and pool use world coordinates.
  const rays = Array.from({ length: 80 }, (_, i) => {
    const a = (i + .5) * Math.PI / 40;
    const dx = Math.cos(a), dy = Math.sin(a);
    return [dx, dy, Math.sign(dx), Math.sign(dy), Math.abs(1 / dx), Math.abs(1 / dy)];
  });
  function lightBoundary(x, y, radius, tile, blocked) {
    const edge = new Path2D();
    for (const [dx, dy, sx, sy, ix, iy] of rays) {
      let col = Math.floor(x / tile), row = Math.floor(y / tile);
      let tx = ((col + (sx > 0 ? 1 : 0)) * tile - x) / dx;
      let ty = ((row + (sy > 0 ? 1 : 0)) * tile - y) / dy;
      let length = radius;
      while (Math.min(tx, ty) < radius) {
        const d = Math.min(tx, ty);
        if (tx < ty) { col += sx; tx += tile * ix; }
        else { row += sy; ty += tile * iy; }
        if (blocked(col, row)) {
          length = Math.min(radius, d + tile * .4);
          break;
        }
      }
      edge.lineTo(x + length * dx, y + length * dy);
    }
    edge.closePath();
    return edge;
  }
  function moonlight(g, view, width, height, darkness, sources, tile, blocked) {
    const ctx = prepareWash(view, width, height);
    ctx.save();
    ctx.resetTransform();
    const night = ctx.createLinearGradient(0, 0, 0, wash.height);
    night.addColorStop(0, '#091d4b8c');
    night.addColorStop(.58, '#10295c7c');
    night.addColorStop(1, '#171b478e');
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, wash.width, wash.height);
    ctx.restore();
    for (const { x, y, radius, power } of sources) {
      ctx.save();
      ctx.clip(lightBoundary(x, y, radius, tile, blocked));
      const pool = ctx.createRadialGradient(x, y, 0, x, y, radius);
      pool.addColorStop(0, '#000');
      pool.addColorStop(.36, '#000e');
      pool.addColorStop(.76, '#0005');
      pool.addColorStop(1, '#0000');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = power;
      ctx.fillStyle = pool;
      ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      ctx.globalCompositeOperation = 'source-over';
      const warmth = ctx.createRadialGradient(x, y, 1, x, y, radius);
      warmth.addColorStop(0, '#ffe58249');
      warmth.addColorStop(.42, '#ff962c28');
      warmth.addColorStop(1, '#ec552900');
      ctx.fillStyle = warmth;
      ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      ctx.restore();
    }
    g.save();
    g.globalAlpha = darkness;
    finishWash(g, view, width, height);
    g.restore();
  }
  window.ColonyLighting = { draw, hide, sunlight, moonlight };
})();
