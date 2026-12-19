(function (root, factory) {
  'use strict';
  const rules = factory();
  if (typeof module !== 'undefined') module.exports = rules;
  else root.ColonyCivilization = rules;
})(globalThis, function () {
  'use strict';

  const historyLimit = 24;
  function prepare(person) {
    person.generation ??= 1;
    person.history ??= [];
  }
  function remember(s, person, text) {
    prepare(person);
    person.history.unshift({ tick: s.tick, text });
    if (person.history.length > historyLimit) person.history.length = historyLimit;
  }

  const eras = ['Первобытное выживание', 'Каменный век', 'Бронзовый век', 'Железный век', 'Средневековье',
    'Индустриальная революция', 'Электрификация', 'Современная эпоха', 'Атомная эпоха', 'Высокотехнологическая эпоха'];
  // Only for expeditions that opt into a primitive start. The first metal
  // must be producible before a project can ask for it.
  const eraBuilds = {
    stoneWall: 'stonecraft', stoneFloor: 'stonecraft', stonecutter: 'stonecraft', smelter: 'stonecraft',
    lamp: 'bronze', stove: 'bronze', ironWall: 'ironwork', blockWall: 'ironwork',
    tileFloor: 'guilds', hospitalBed: 'clinics'
  };
  const projects = {
    stonecraft: { era: 1, name: 'Шлифовка камня', requires: ['preservation'], cost: { stone: 3 }, work: 36,
      text: 'Добыча камня и руды ускоряется на 25%. Камнерез получает ещё один блок за партию. Каменный пол дольше хранит тепло и прохладу.' },
    bronze: { era: 2, name: 'Бронзовые орудия', requires: ['stonecraft', 'irrigation'], cost: { copper: 2 }, work: 42,
      text: 'Каждый собранный урожай приносит ещё 2 порции. Земледельцы работают на 20% быстрее.' },
    ironwork: { era: 3, name: 'Железные инструменты', requires: ['bronze'], cost: { iron: 2 }, work: 48,
      text: 'Строители и лесорубы за каждый удар выполняют на 30% больше работы. Дрова в очагах и жаровнях горят на треть дольше.' },
    carts: { era: 3, name: 'Грузовые повозки', requires: ['bronze', 'trailcraft'], cost: { wood: 8, iron: 1 }, work: 44,
      text: 'Переносчики берут ещё 6 единиц груза и чаще делают второй шаг по дороге.' },
    guilds: { era: 4, name: 'Школы мастеров', requires: ['ironwork', 'carts'], cost: { blocks: 4 }, work: 56,
      text: 'Уроки друзей приносят 6 опыта вместо 3. Работа за столом исследователя ускоряется на 25%. Ставни в ночном режиме вдвое лучше защищают от солнца днём.' },
    clinics: { era: 4, name: 'Больничное дело', requires: ['guilds'], cost: { wood: 6 }, work: 54,
      text: 'Лекарь восстанавливает на 10 здоровья больше. Отдых на больничной кровати под крышей вдвое эффективнее.' },
    steam: { era: 5, name: 'Паровой привод', requires: ['guilds'], cost: { iron: 3, blocks: 3 }, work: 68,
      text: 'Плавка, обработка камня и изготовление снаряжения идут на 50% быстрее. Жаровни дают до 50% больше тепла. Доступен санузел со смывом.' },
    grid: { era: 6, name: 'Электросеть', requires: ['steam'], cost: { copper: 4, iron: 2 }, work: 76,
      text: 'Открывает генераторы, обогреватели, охладители и автоматические линии. Постройте генератор и выберите, кому подавать энергию в первую очередь.' },
    computing: { era: 7, name: 'Вычислительные машины', requires: ['grid'], cost: { copper: 4 }, work: 86,
      text: 'Аккумуляторы увеличивают запас энергии. Автоматика обслуживает и кухни. Исследователи выполняют ещё на 40% больше работы.' },
    medicine: { era: 7, name: 'Современная медицина', requires: ['grid', 'clinics'], cost: { blocks: 4 }, work: 82,
      text: 'Лекарство снимает ещё 30 единиц болезни. Болезнь вдвое меньше мешает работе.' },
    atomic: { era: 8, name: 'Атомная энергетика', requires: ['medicine', 'computing'], cost: { blocks: 8, iron: 4 }, work: 104,
      text: 'Открывает атомную станцию. Каждые два часа она пополняет сеть на 3 энергии без затрат древесины.' },
    accord: { era: 8, name: 'Договор о ядерном разоружении', requires: ['atomic'], work: 88,
      text: 'Отказ от ядерного оружия даёт +15 к отношениям со знакомыми лагерями и +10 настроения жителям.' },
    rockets: { era: 8, name: 'Орбитальная доставка', requires: ['atomic', 'carts'], cost: { iron: 4, copper: 2 }, work: 96,
      text: 'Грузовые ракеты привозят 12 порций сушёного мяса и 4 лекарства за сутки. Рейс стоит 6 энергии и 2 железа.' },
    robotics: { era: 9, name: 'Роботизированные цеха', requires: ['rockets', 'computing'], cost: { iron: 6, copper: 6 }, work: 128,
      text: 'Линия выпускает партию каждые два часа вместо четырёх. Ручная работа в мастерских утомляет вдвое меньше.' }
  };
  const known = (s, key) => s.research?.completed?.includes(key) ?? false;
  function workFactor(s, skill) {
    if (!s.research) return 1;
    switch (skill) {
      case 'mine': return known(s, 'stonecraft') ? 1.25 : 1;
      case 'farm': return known(s, 'bronze') ? 1.2 : 1;
      case 'wood': case 'build': return known(s, 'ironwork') ? 1.3 : 1;
      case 'craft': return known(s, 'steam') ? 1.5 : 1;
      case 'research': return (known(s, 'guilds') ? 1.25 : 1) * (known(s, 'computing') ? 1.4 : 1);
      default: return 1;
    }
  }
  // Workshop output remains on the map until someone actually hauls it.
  const lines = {
    blocks: { name: 'Каменные блоки', site: 'stonecutter', input: 'stone', amount: 3, recipe: '2 камня → 3 блока' },
    iron: { name: 'Железо', site: 'smelter', input: 'ironOre', amount: 2, recipe: '2 железной руды → 2 железа' },
    copper: { name: 'Медь', site: 'smelter', input: 'copperOre', amount: 2, recipe: '2 медной руды → 2 меди' },
    meal: { name: 'Обеды', site: 'kitchen', input: 'food', amount: 2, recipe: '2 еды → 2 блюда', requires: 'computing' }
  };
  function power(net, use, atomic) {
    // Older electrified camps keep their previous supply until the first
    // physical source is built. New stations charge independently of demand.
    const fallback = net.legacy && atomic;
    const fillReserve = use === 0 && net.fuelMode === 'reserve' && net.capacity - net.charge >= 6;
    const fuel = !fallback && (fillReserve || net.charge < use) ? 1 : 0;
    const supply = fallback && (use === 2 || net.charge < use) ? 3 : fuel * 6;
    return { fuel, supply };
  }
  return { prepare, remember, lines, power, eras, projects, known, workFactor, eraBuilds };
});
