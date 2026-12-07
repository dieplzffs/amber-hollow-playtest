(() => {
  'use strict';
  const palettes = {
    clear: [1, .995, .982], rain: [.943, .965, .995], storm: [.902, .945, .995],
    cold: [.939, .961, .987], fog: [.97, .983, .977]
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
  function draw(g, { width, height, x, y, worldWidth, worldHeight, tilePixels, weather, daylight, time, ink, sources }) {
    if (renderer === undefined) renderer = createRenderer();
    const tone = palettes[weather] ?? palettes.clear;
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
      const atmosphereChanged = time !== renderer.time || daylight !== renderer.daylight;
      // The light layer moves with the camera. Slow weather effects can refresh less often than actors.
      if (cameraChanged || (atmosphereChanged && now - renderer.lastDraw >= 125)) {
        Object.assign(renderer, { position, time, daylight, lastDraw: now });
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
        gl.uniform1f(u.clouds, weather === 'storm' ? .103 : weather === 'rain' ? .063 : .029);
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
  window.ColonyLighting = { draw, hide };
})();
