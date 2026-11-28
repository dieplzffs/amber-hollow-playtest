(() => {
  'use strict';
  const Audio = window.AudioContext || window.webkitAudioContext;
  const themes = {
    clear: [.11, .015], fog: [.15, .035], rain: [.15, .33], cold: [.28, .09]
  };
  const motifs = {
    dispatch: [[220, 0, .09, .18], [277.18, .09, .15, .16]],
    event: [[196, 0, .18, .16], [164.81, .14, .26, .13]],
    perk: [[329.63, 0, .11, .2], [392, .09, .13, .18], [523.25, .19, .32, .2]],
    build: [[123.47, 0, .055, .2], [146.83, .075, .13, .19]],
    returned: [[261.63, 0, .16, .19], [329.63, .1, .24, .16], [392, .2, .25, .16]],
    warning: [[130.81, 0, .18, .2], [116.54, .22, .3, .19]],
    win: [[261.63, 0, .28, .2], [329.63, .14, .36, .16], [392, .29, .42, .18], [523.25, .5, .66, .16]],
    loss: [[196, 0, .25, .17], [155.56, .23, .31, .16], [116.54, .43, .58, .15]]
  };
  function create(enabled) {
    let context, master, wind, drops, currentWeather = 'clear', isNight = false, lastWake = -Infinity;
    let layeredFor = '';
    function layer(buffer, type, frequency, offset) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = .7;
      const level = context.createGain();
      level.gain.value = 0;
      source.connect(filter);
      filter.connect(level);
      level.connect(master);
      source.start(0, offset);
      return level;
    }
    function initialize() {
      context = new Audio({ latencyHint: 'playback' });
      master = context.createGain();
      master.gain.value = .38;
      master.connect(context.destination);
      const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = 7419;
      for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (seed / 2147483648 - 1) * Math.min(1, i / 220, (samples.length - i - 1) / 220);
      }
      wind = layer(buffer, 'lowpass', 260, 0);
      drops = layer(buffer, 'bandpass', 3300, 1.1);
    }
    function update(weather, night) {
      currentWeather = weather;
      isNight = night;
      if (!wind || !drops || layeredFor === weather + ':' + night) return;
      layeredFor = weather + ':' + night;
      const [windGain, rainGain] = themes[weather] ?? themes.clear;
      wind.gain.setTargetAtTime(windGain * (night ? .8 : 1), context.currentTime, .8);
      drops.gain.setTargetAtTime(rainGain, context.currentTime, .5);
    }
    function wake() {
      if (!enabled || !Audio) return;
      try {
        if (!context) initialize();
        if (context.state !== 'running' && performance.now() - lastWake > 500) {
          lastWake = performance.now();
          context.resume().catch(() => {});
        }
        update(currentWeather, isNight);
      } catch (_) { /* Some devices disallow AudioContext. Gameplay is independent of audio. */ }
    }
    function suspend() {
      lastWake = -Infinity;
      if (context && context.state !== 'closed') context.suspend().catch(() => {});
    }
    function setEnabled(value) {
      enabled = value;
      if (value) wake();
      else suspend();
    }
    function cue(name) {
      if (!enabled || context?.state !== 'running' || !motifs[name]) return;
      const start = context.currentTime + .015;
      for (const [frequency, delay, duration, level] of motifs[name]) {
        const oscillator = context.createOscillator();
        oscillator.type = name === 'build' ? 'triangle' : 'sine';
        oscillator.frequency.value = frequency;
        const volume = context.createGain();
        const from = start + delay;
        volume.gain.setValueAtTime(.0001, from);
        volume.gain.linearRampToValueAtTime(level, from + .023);
        volume.gain.exponentialRampToValueAtTime(.0001, from + duration);
        oscillator.connect(volume);
        volume.connect(master);
        oscillator.addEventListener('ended', () => {
          oscillator.disconnect();
          volume.disconnect();
        }, { once: true });
        oscillator.start(from);
        oscillator.stop(from + duration + .02);
      }
    }
    return { supported: !!Audio, wake, suspend, update, cue, setEnabled };
  }
  window.ColonySound = { create };
})();
