(function(root, create) {
  const rules = create();
  if (typeof module !== 'undefined') module.exports = rules;
  else root.ColonyGenerations = rules;
})(globalThis, function() {
  'use strict';
  // Count days spent in the simulation. Loading an old world on day 500
  // must not age its entire founding population by 500 days.
  const year = 7, senior = 60, adult = 18, childhood = 28, limit = 100;
  // Keep the original pace for wards arriving at age ten. A newborn
  // spends another 35 fed days in the household before reaching that age.
  const infancy = 7, earlyYears = 35, pregnancy = 6, courtship = 3;
  const growingDays = p => childhood + (p.bornAt != null ? earlyYears : 0);
  const infant = p => p.bornAt != null && p.raised < infancy;
  const heavyJobs = new Set(['mine','build','wood','haul']);
  const size = s => s.colonists.reduce((n, p) => n + !p.dead, 0) + (s.children?.length ?? 0);
  const places = s => size(s) + (s.expecting?.length ?? 0);
  function yearsOf(p) {
    if (p.raised !== undefined) {
      const start = p.bornAt == null ? 10 : 0;
      return Math.min(adult - 1, start + Math.floor(p.raised * (adult - start) / growingDays(p)));
    }
    return (p.startAge ?? 22 + (Math.imul(p.id, 13) >>> 0) % 21) + Math.floor((p.lifeDays ?? 0) / year);
  }
  function ageStatus(p) {
    const age = yearsOf(p);
    return { age, senior:age >= senior, stage:infant(p) ? 'Младенчество' : age < 14 ? 'Детство' : age < adult ? 'Подросток' :
      age < 35 ? 'Молодость' : age < senior ? 'Зрелость' : 'Старший' };
  }
  function birthday(p, medicine) {
    p.lifeDays = (p.lifeDays ?? 0) + 1;
    if (p.lifeDays % year) return;
    const age = yearsOf(p);
    if (age >= 78 + ((Math.imul(p.id + 19, 2654435761) >>> 0) % 13) + (medicine ? 6 : 0)) return 'oldAge';
    if (age === senior) return 'senior';
  }
  function effort(p, job) {
    return heavyJobs.has(job) && yearsOf(p) >= senior ? 1.2 : 1;
  }
  function guardianOptions(crew, children, child) {
    const assigned = new Set(children.map(c => c.mentor));
    const level = p => p.skills?.[child.job]?.level ?? 1;
    const parent = p => Number(!!child.parents?.some(q => q.id === p.id));
    return crew.filter(p => !assigned.has(p.id) && !p.dead && !p.bondage && !p.drafted && !p.casualty)
      .sort((a,b) => parent(b) - parent(a) || level(b) - level(a) || b.mood - a.mood || a.id - b.id);
  }
  // Names survive migration and loss of a parent. Keep the ancestry flat
  // and store each ancestor only once, without copying resident objects.
  function lineage(parents) {
    const relatives = new Map();
    for (const p of parents) {
      for (const q of p.ancestry ?? []) relatives.set(q.id, q);
      relatives.set(p.id, {id:p.id, name:p.name, generation:p.generation ?? 1});
    }
    return { parents:parents.map(p => relatives.get(p.id)), ancestry:[...relatives.values()],
      generation:1 + Math.max(...parents.map(p => p.generation ?? 1)) };
  }
  function related(a,b) {
    if (a.id === b.id || a.mentor === b.id || b.mentor === a.id ||
        a.pastGuardians?.includes(b.id) || b.pastGuardians?.includes(a.id)) return true;
    const ancestors = a.ancestry ?? a.parents ?? [];
    return ancestors.some(p => p.id === b.id) ||
      !!(b.ancestry ?? b.parents)?.some(p => p.id === a.id || ancestors.some(q => q.id === p.id));
  }
  // Only local residents are navigable. A parent who left is still named
  // in the child's own record, with no information about the other camp.
  function relatives(s,person) {
    const roster = [...s.colonists,...(s.children ?? [])];
    const local = new Map(roster.map(p=>[p.id,p]));
    const rows = new Map();
    const add = (p,role) => {
      if (!p || p.id === person.id || rows.has(p.id)) return;
      rows.set(p.id,{who:local.get(p.id) ?? p,role,absent:!local.has(p.id)});
    };
    add(local.get(person.spouse),'В паре');
    for (const p of person.parents ?? []) add(p,person.bornAt == null ? 'Приёмная семья' : 'Родители');
    for (const p of person.ancestry ?? []) add(p,'Предки');
    for (const p of person.familyChildren ?? []) add(p,p.adopted ? 'Приёмные дети' : 'Дети');
    for (const p of roster) {
      if (p.parents?.some(q => q.id === person.id)) add(p,p.bornAt == null ? 'Приёмные дети' : 'Дети');
      else if (p.ancestry?.some(q => q.id === person.id)) add(p,'Потомки');
      else if (p.parents?.some(q => person.parents?.some(parent => parent.id === q.id))) add(p,'Братья и сёстры');
    }
    return [...rows.values()];
  }
  // Only mutual first choices count. Resolve ties by preserving an existing
  // courtship, then by stable ID, independent of array order or save/load.
  function couples(crew, affinity) {
    const free = crew.filter(p => p.spouse == null && !p.dead && !p.bondage && !p.casualty &&
      !p.drafted && yearsOf(p) >= adult && p.mood >= 40 && p.hunger < 48);
    const choices = new Map();
    for (const a of free) {
      let best, score = 3;
      for (const b of free) {
        if (a === b) continue;
        const n = affinity(a,b);
        if (n < 4 || n < score || related(a,b)) continue;
        if (best && n === score && (best.id === a.court?.id ||
          b.id !== a.court?.id && b.id > best.id)) continue;
        best = b;
        score = n;
      }
      if (best) choices.set(a,best);
    }
    const formed = [];
    for (const a of crew) {
      const b = choices.get(a);
      if (!b || choices.get(b) !== a) { delete a.court; continue; }
      a.court = {id:b.id, days:a.court?.id === b.id ? a.court.days + 1 : 1};
      if (a.court.days >= courtship && a.id < b.id) formed.push([a,b]);
    }
    return formed;
  }
  function successors(crew, teacher) {
    return crew.filter(p => p.mentor === teacher.id && !p.inherited && !p.bondage && !p.drafted &&
      !p.casualty && !p.dead && p.id !== teacher.id && teacher.skills[p.job]?.level >= 2);
  }
  const startingExperience = record => record.raised === undefined ? 7 : 14 + Math.min(12, record.lessons ?? 0);
  // Count actual meetings in the yard. A long afternoon or a reload on
  // the same day cannot take the place of three separate visits.
  function playTogether(children, day, distance) {
    const playing = children.filter(p => p.outing?.kind === 'play' && p.pos === p.outing.pos &&
      !p.outing.path.length && !p.hungry);
    for (const p of playing) if (p.playedOn !== day) {
      p.playedOn = day;
      p.playDays = (p.playDays ?? 0) + 1;
    }
    const free = playing.filter(p => !p.playmate && p.metOn !== day).sort((a,b)=>a.id-b.id);
    const friends = [];
    for (const a of free) {
      if (a.metOn === day) continue;
      const b = free.find(q => q !== a && q.metOn !== day && distance(a.pos,q.pos) <= 1);
      if (!b) continue;
      for (const [p,q] of [[a,b],[b,a]]) {
        p.metOn = day;
        const meetings = p.meetings ??= {};
        meetings[q.id] = (meetings[q.id] ?? 0) + 1;
      }
      if (a.meetings[b.id] < 3 || b.meetings[a.id] < 3) continue;
      a.playmate = {id:b.id,name:b.name};
      b.playmate = {id:a.id,name:a.name};
      delete a.meetings;
      delete b.meetings;
      friends.push([a,b]);
    }
    return friends;
  }
  function preference(child) {
    if (child.playmate) return {kind:'friend',...child.playmate};
    if (child.lessons >= 6) return {kind:'curious',job:child.job};
    if (child.playDays >= 7) return {kind:'outside'};
  }
  function enjoys(person,kind,partner) {
    const pref = person.childhood?.preference;
    if (!pref) return false;
    if (pref.kind === 'outside') return kind === 'walk';
    if (kind !== 'talk' || !partner) return false;
    if (pref.kind === 'friend') return pref.id === partner.id;
    return pref.kind === 'curious' && partner.skills[pref.job].level > person.skills[pref.job].level;
  }
  const activities = { sleep:'Сон', shelter:'Укрытие', study:'Урок', play:'Игра', home:'В лагере', fireside:'С семьёй у огня' };
  function routine(child, teacher, clock, danger, badWeather) {
    if (danger) return 'shelter';
    if (infant(child)) return 'sleep';
    if (clock < .08 || clock >= .74) return 'sleep';
    if (badWeather) return 'shelter';
    if (child.hungry) return 'home';
    if (yearsOf(child) >= 6 && teacher && !teacher.drafted && !teacher.casualty && !teacher.task?.manual &&
        clock < .55 && !child.learnedToday && teacher.skills[child.job]?.level >= 2) return 'study';
    return 'play';
  }
  return { limit, size, places, childhood, adult, ageStatus, yearsOf, birthday, effort, guardianOptions, successors, startingExperience,
    lineage, related, relatives, couples, growingDays, infant, pregnancy, courtship, playTogether, preference, enjoys,
    activities, routine };
});
