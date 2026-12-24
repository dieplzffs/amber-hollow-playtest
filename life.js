(function(root, create) {
  const api = create();
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyLife = api;
})(globalThis, function() {
  'use strict';
  // Stable across old saves. Looking at a card must never advance the world RNG.
  function variant(seed,id,count) {
    const n = Math.imul((seed ^ id) + 71, 0x9e3779b1);
    return ((n ^ (n >>> 16)) >>> 0) % count;
  }
  const temperaments = ['Любопытный','Осторожный','Пугливый','Спокойный'];
  const tameable = kind => ['goat','rabbit','deer'].includes(kind);
  const trust = (animal,person) => animal.trust?.[person.id] ?? 0;
  function animalMind(s,animal) {
    const temperament = animal.temperament ?? variant(s.seed,animal.id,temperaments.length);
    const fear = Math.max(0,(animal.fearUntil ?? 0)-s.tick);
    const familiar = s.colonists.filter(c=>!c.dead && trust(animal,c)>0)
      .sort((a,b)=>trust(animal,b)-trust(animal,a))[0];
    return { temperament, nature:temperaments[temperament], fear, familiar,
      trust:familiar ? trust(animal,familiar) : 0, reaction:animal.reaction };
  }
  function approach(s,a,person) {
    const {temperament,fear} = animalMind(s,a);
    const before = trust(a,person), mode = a.approach ?? 'tame';
    const skill = person.skills?.tame?.level ?? 1;
    const shy = temperament === 2 || a.kind === 'deer';
    const frightened = mode === 'tame' && !before && (fear || shy || s.weather === 'storm');
    const gain = frightened ? 8 : mode === 'watch' ? 18 : mode === 'offer' ? 36 :
      45 + Math.min(skill,8)*3 + (temperament === 0 ? 14 : shy ? -6 : 3);
    const score = Math.min(mode === 'tame' ? 100 : 90, before+gain);
    (a.trust ??= {})[person.id] = Math.max(score,before);
    const bonded = mode === 'tame' && score >= 100;
    a.reaction = frightened ? 'Испуг и отступление' : bonded ? 'Узнаёт знакомый голос' :
      mode === 'watch' ? 'Привыкает к присутствию' : mode === 'offer' ? 'Принимает корм' :
      temperament === 0 ? 'С интересом подходит ближе' : 'Осторожно обнюхивает руку';
    if (frightened) a.fearUntil = s.tick + 5;
    a.nextVisit = s.tick + (frightened ? 6 : 2);
    return {bonded,frightened,score};
  }
  const habits = {
    reader:['Любит посидеть','Дольше занимает кабинку, зато успевает отдохнуть.'],
    tidy:['Чистоплотный','Убирает после себя. Грязная уборная портит настроение.'],
    messy:['Неряха','Оставляет больше грязи на полу.'],
    picky:['Брезгливый','Ищет чистую отдельную кабинку, даже если она дальше.'],
    shy:['Стеснительный','На природе ищет укрытие за деревом или ширмой. На виду теряет настроение.'],
    hardy:['Закалённый','Спокойно обходится без удобств.'],
    thirsty:['Водохлёб','Чаще нуждается в уборной.'],
    ordinary:['Неприхотливый','Выбирает ближайшее свободное место.']
  };
  const habitIds=Object.keys(habits);
  const defaultHabit=(seed,id)=>habitIds[variant(seed,id,habitIds.length)];
  const habit=(s,c)=>Object.hasOwn(habits,c.habit) ? c.habit : defaultHabit(s.seed,c.id);
  function needs(s,c) {
    const key=habit(s,c);
    // Older saves only have urgency. Keep it as the bladder gauge.
    const bladder=c.urgency ?? variant(s.seed,c.id,24), bowels=c.bowels ?? 0;
    return {key,name:habits[key][0],detail:habits[key][1],bladder,bowels,urgency:Math.max(bladder,bowels),
      hygiene:c.hygiene ?? 95};
  }
  const toilets=['latrine','bathroom'];
  const amenities=[...toilets,'washstand','privacyScreen'];
  return {variant,tameable,trust,animalMind,approach,defaultHabit,habit,needs,toilets,amenities};
});
