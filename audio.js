(() => {
  'use strict';
  const Audio = window.AudioContext || window.webkitAudioContext;
  const themes = {
    clear: [.11, .015], fog: [.15, .035], rain: [.15, .33], storm: [.24, .38], cold: [.28, .09],
    wind: [.42, .015], heat: [.055, .004]
  };
  const motifs = {
    dispatch: [[220, 0, .09, .18], [277.18, .09, .15, .16]],
    event: [[196, 0, .18, .16], [164.81, .14, .26, .13]],
    perk: [[329.63, 0, .11, .2], [392, .09, .13, .18], [523.25, .19, .32, .2]],
    perkChoose: [[392, 0, .08, .14], [587.33, .05, .13, .13]],
    build: [[123.47, 0, .055, .2], [146.83, .075, .13, .19]],
    returned: [[261.63, 0, .16, .19], [329.63, .1, .24, .16], [392, .2, .25, .16]],
    warning: [[130.81, 0, .18, .2], [116.54, .22, .3, .19]],
    win: [[261.63, 0, .28, .2], [329.63, .14, .36, .16], [392, .29, .42, .18], [523.25, .5, .66, .16]],
    loss: [[196, 0, .25, .17], [155.56, .23, .31, .16], [116.54, .43, .58, .15]]
  };
  const scores = {
    dawn: {
      tempo: 72,
      chords: [[38,57,62,65], [46,53,60,65], [41,57,60,65], [48,55,62,64],
        [43,58,62,67], [46,53,60,65], [45,55,60,64], [38,57,62,64]],
      melody: [[74,null,77,76], [72,null,69,null], [72,74,77,81], [79,76,null,null],
        [77,74,79,null], [77,null,72,74], [76,72,69,null], [64,null,74,null]]
    },
    hearth: {
      tempo: 76,
      chords: [[45,57,60,64], [41,53,57,60], [48,55,60,64], [43,55,59,62],
        [45,57,60,64], [41,53,57,60], [38,53,57,62], [43,55,59,62]],
      melody: [[69,null,72,76], [77,76,72,null], [67,null,72,74], [71,69,null,67],
        [69,72,76,null], [77,null,81,79], [77,74,72,69], [71,null,67,null]]
    },
    dusk: {
      tempo: 62,
      chords: [[45,52,57,60], [43,50,55,59], [41,53,57,60], [40,52,55,59]],
      melody: [[64,null,null,60], [62,null,59,null], [60,null,57,null], [59,null,null,null]]
    },
    danger: {
      tempo: 96,
      chords: [[45,52,57,60], [46,53,58,61], [45,52,57,60], [43,50,55,59]],
      melody: [[57,null,60,64], [58,61,null,65], [60,null,57,64], [62,59,null,55]]
    }
  };
  const impact = {
    lightning: [160, 1.1, .32, 54],
    hit: [670, .075, .19, 138], doubleHit: [770, .12, .20, 175],
    crit: [1180, .12, .23, 205], fell: [390, .42, .30, 74], wood: [460, .16, .15, 96],
    hammer: [1500, .085, .14, 250], stone: [2340, .18, .16, 220], barricade: [560, .21, .17, 84],
    doorOpen: [690, .17, .10, 102], doorClose: [420, .10, .14, 79],
    meleeHit: [1120, .105, .24, 110], sling: [1780, .16, .22, 240], counter: [410, .17, .24, 82], windup: [1130, .15, .10],
    parry: [2850, .19, .17, 740], heavyHit: [660, .17, .27, 128],
    harvest: [1880, .19, .085], delivery: [530, .12, .14, 101],
    bowl: [960, .075, .10, 525], twoBowls: [1380, .13, .13, 659],
    ingredient: [1200, .08, .085, 392], aroma: [1300, .18, .06, 330],
    heal: [1580, .16, .075, 392], bonus: [850, .13, .12, 294]
  };
  const hz = midi => 440 * 2 ** ((midi - 69) / 12);
  function create(enabled, musicEnabled = false) {
    let context, effects, music, buffer, wind, drops, currentWeather = 'clear', timeOfDay = 'dawn', danger = false;
    let active = false, resumePending, timer = null, bar = 0, beat = 0, nextBeat = null, score;
    const lastImpact = new Map();
    let layeredFor = '', currentSeason;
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
      level.connect(effects);
      source.start(0, offset);
      return level;
    }
    function initialize() {
      context = new Audio({ latencyHint: 'playback' });
      const master = context.createGain();
      master.gain.value = .48;
      master.connect(context.destination);
      effects = context.createGain();
      effects.gain.value = enabled ? .9 : 0;
      effects.connect(master);
      music = context.createGain();
      music.gain.value = musicEnabled ? .58 : 0;
      music.connect(master);
      buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = 7419;
      for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (seed / 2147483648 - 1) * Math.min(1, i / 220, (samples.length - i - 1) / 220);
      }
      wind = layer(buffer, 'lowpass', 260, 0);
      drops = layer(buffer, 'bandpass', 3300, 1.1);
      context.addEventListener('statechange', syncClock);
    }
    function update(weather, period, fighting = false, season) {
      currentWeather = weather;
      currentSeason = season;
      timeOfDay = period;
      danger = fighting;
      const night = period === 'night';
      const sky = season?.sky ?? 1;
      const previous = sky === 1 ? weather : season.from;
      const key = [weather,previous,sky,night].join(':');
      if (!wind || !drops || layeredFor === key) return;
      layeredFor = key;
      const before = themes[previous] ?? themes.clear, after = themes[weather] ?? themes.clear;
      const windGain = before[0] + (after[0] - before[0]) * sky;
      const rainGain = before[1] + (after[1] - before[1]) * sky;
      wind.gain.setTargetAtTime(windGain * (night ? .8 : 1), context.currentTime, .8);
      drops.gain.setTargetAtTime(rainGain, context.currentTime, .5);
    }
    function wake() {
      if ((!enabled && !musicEnabled) || !Audio) return;
      active = true;
      try {
        if (!context) initialize();
        if (context.state !== 'running' && !resumePending) {
          resumePending = context.resume().then(() => {
            if (!active) return context.suspend();
            syncClock();
          }).catch(() => {}).finally(() => { resumePending = null; });
        }
        update(currentWeather, timeOfDay, danger, currentSeason);
        syncClock();
      } catch (_) { /* Some devices disallow AudioContext. Gameplay is independent of audio. */ }
    }
    function suspend() {
      active = false;
      syncClock();
      if (context && context.state !== 'closed') context.suspend().catch(() => {});
    }
    function mix() {
      if (context && effects && music) {
        effects.gain.setTargetAtTime(enabled ? .9 : 0, context.currentTime, .045);
        music.gain.setTargetAtTime(musicEnabled ? .58 : 0, context.currentTime, .07);
      }
      if (enabled || musicEnabled) wake();
      else suspend();
    }
    function setEnabled(value) {
      enabled = value;
      mix();
    }
    function setMusic(value) {
      musicEnabled = value;
      mix();
    }
    function voice(out, pitch, from, duration, level, type = 'sine', attack = .02, target = pitch) {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(pitch, from);
      if (target !== pitch) oscillator.frequency.exponentialRampToValueAtTime(target, from + duration);
      const volume = context.createGain();
      volume.gain.setValueAtTime(.0001, from);
      volume.gain.linearRampToValueAtTime(level, from + attack);
      volume.gain.exponentialRampToValueAtTime(.0001, from + duration);
      oscillator.connect(volume);
      volume.connect(out);
      oscillator.addEventListener('ended', () => {
        oscillator.disconnect();
        volume.disconnect();
      }, { once: true });
      oscillator.start(from);
      oscillator.stop(from + duration + .02);
    }
    function schedule() {
      if (!active || !musicEnabled || context?.state !== 'running') return;
      const now = context.currentTime;
      if (nextBeat === null || nextBeat < now - .15) nextBeat = now + .045;
      while (nextBeat < now + .22) {
        if (beat === 0 || !score) {
          const nextScore = danger ? scores.danger : timeOfDay === 'night' || currentWeather === 'cold' ? scores.dusk :
            timeOfDay === 'dawn' ? scores.dawn : scores.hearth;
          if (score !== nextScore) {
            score = nextScore;
            bar = 0;
          }
        }
        const length = 60 / score.tempo;
        const chord = score.chords[bar], lead = score.melody[bar][beat];
        if (beat === 0) {
          for (const [index, note] of chord.entries()) {
            voice(music, hz(note), nextBeat, length * 3.88, index ? .042 : .059, 'sine', length * .38);
          }
        }
        const pluck = chord[beat === 0 ? 0 : beat === 1 ? 2 : beat === 2 ? 1 : 3];
        voice(music, hz(pluck), nextBeat, length * .9, .062, 'triangle', .026);
        if (lead !== null) {
          voice(music, hz(lead), nextBeat + .055, length * 1.3, .064, 'triangle', .04);
          voice(music, hz(lead), nextBeat + length * .49, length * .75, .016);
        }
        if (beat === 3) bar = (bar + 1) % score.chords.length;
        beat = (beat + 1) % 4;
        nextBeat += length;
      }
    }
    function syncClock() {
      if (active && musicEnabled && context?.state === 'running') {
        if (timer === null) {
          schedule();
          timer = setInterval(schedule, 100);
        }
      } else if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    }
    function cue(name) {
      if (!enabled || context?.state !== 'running' || !motifs[name]) return;
      const start = context.currentTime + .015;
      for (const [frequency, delay, duration, level] of motifs[name]) {
        voice(effects, frequency, start + delay, duration, level, name === 'build' ? 'triangle' : 'sine', .023);
      }
    }
    function playEffect(kind, intensity = 1) {
      const spec = impact[kind];
      if (!enabled || context?.state !== 'running' || !spec || intensity <= 0) return;
      const now = context.currentTime;
      if (now - (lastImpact.get(kind) ?? -Infinity) < .075) return;
      lastImpact.set(kind, now);
      const [frequency, duration, level, pitch] = spec;
      const from = now + .012;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = kind === 'fell' || kind === 'lightning' ? 'lowpass' : 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = .8;
      const volume = context.createGain();
      volume.gain.setValueAtTime(.0001, from);
      volume.gain.linearRampToValueAtTime(level * intensity, from + .015);
      volume.gain.exponentialRampToValueAtTime(.0001, from + duration);
      source.connect(filter);
      filter.connect(volume);
      volume.connect(effects);
      source.addEventListener('ended', () => {
        source.disconnect();
        filter.disconnect();
        volume.disconnect();
      }, { once: true });
      source.start(from, (now * 3.7) % 2, duration);
      if (pitch) voice(effects, pitch, from, duration, level * intensity * .44, 'triangle', .012, pitch * .69);
    }
    return { supported: !!Audio, wake, suspend, update, cue, playEffect, setEnabled, setMusic };
  }
  window.ColonySound = { create };
})();
