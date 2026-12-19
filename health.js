(function(root, create) {
  const api = create();
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyHealth = api;
})(globalThis, function() {
  'use strict';
  // Each tick is half a game hour. Integer units keep save/load and both
  // clients exact even on a strenuous shift (1 unit vs 2 on light duty).
  const parts = {hand:'Кисть',leg:'Нога'};
  const heavyJobs = new Set(['mine','wood','build','haul']);
  const hasInjury = p => !!(p.injuries?.hand || p.injuries?.leg);
  function injure(p, part, ticks) {
    if (!Object.hasOwn(parts,part) || !(ticks > 0) || p.dead) return false;
    const injuries = p.injuries ??= {};
    const previous = injuries[part] ?? 0;
    injuries[part] = Math.max(previous, Math.ceil(ticks)*2);
    return !previous;
  }
  function migrate(p) {
    if (!p.dead && p.ailment === 'bruise' && p.sick > 0 && !p.trackedBruise) {
      if (!hasInjury(p)) injure(p,p.id % 2 ? 'leg' : 'hand',p.sick);
      p.trackedBruise = true;
    }
  }
  const pace = p => p.injuries?.leg ? .75 : 1;
  const capacity = (p, amount) => p.injuries?.hand ? Math.max(1,Math.floor(amount/2)) : amount;
  const heavy = skill => heavyJobs.has(skill);
  const effort = (p,skill) => p.injuries?.hand && heavy(skill) ? .75 : 1;
  function penalty(p,skill,steps) {
    if (!hasInjury(p)) return 0;
    if (p.lightDuty && heavy(skill)) return Infinity;
    return (p.injuries.hand && heavy(skill) ? 18 : 0) + (p.injuries.leg ? Math.max(0,steps-2)*1.5 : 0);
  }
  function heal(p,hand,leg) {
    const injuries = p.injuries;
    if (!injuries) return false;
    if (injuries.hand && (injuries.hand -= hand) <= 0) delete injuries.hand;
    if (injuries.leg && (injuries.leg -= leg) <= 0) delete injuries.leg;
    if (hasInjury(p)) return false;
    delete p.injuries;
    delete p.lightDuty;
    return true;
  }
  function advance(p,bedRate,worked,walked) {
    return heal(p,bedRate || (worked ? 1 : 2),bedRate || (walked ? 1 : 2));
  }
  function status(p) {
    if (!hasInjury(p)) return null;
    const symptoms = [];
    if (p.injuries.hand) symptoms.push('Кисть · груз вдвое легче, тяжёлая работа на 25% медленнее');
    if (p.injuries.leg) symptoms.push('Нога · скорость ходьбы снижена на 25%');
    const left = Math.max(p.injuries.hand ?? 0,p.injuries.leg ?? 0);
    return { symptoms, lightDuty:!!p.lightDuty, ordinary:Math.ceil(left/2), loaded:left, bed:Math.ceil(left/4),
      hospital:Math.ceil(left/6) };
  }
  return {parts,hasInjury,injure,migrate,pace,capacity,heavy,effort,penalty,advance,status,
    treat:(p,clinic) => heal(p,clinic ? 24 : 12,clinic ? 24 : 12)};
});
