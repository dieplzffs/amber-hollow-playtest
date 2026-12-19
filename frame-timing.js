(function(root, create) {
  'use strict';
  const api = create();
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyTiming = api;
})(globalThis, function() {
  'use strict';
  const duration = 30000;
  const percentile = values => {
    if (!values.length) return null;
    const sorted = values.slice().sort((a,b) => a-b);
    return sorted[Math.ceil(sorted.length * .95)-1];
  };

  // Measure only frames actually drawn during play. Browser callbacks can
  // run more often than the canvas refreshes, especially on 120 Hz devices.
  function start() {
    let last = null, elapsed = 0;
    const intervals = [], draws = [], ticks = [];
    return {
      get done() { return elapsed >= duration; },
      interrupt() { last = null; },
      tick(cost) { if (!this.done) ticks.push(cost); },
      draw(now,cost) {
        if (this.done) return;
        if (last !== null && now > last) {
          intervals.push(now-last);
          elapsed += now-last;
        }
        last = now;
        draws.push(cost);
      },
      report() {
        return { done:this.done, seconds:Math.floor(elapsed/1000),
          fps:elapsed ? 1000*intervals.length/elapsed : null, frames:draws.length, ticks:ticks.length,
          frameP95:percentile(intervals), drawP95:percentile(draws), tickP95:percentile(ticks) };
      }
    };
  }
  return {start};
});
