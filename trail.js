(function (root) {
  'use strict';
  const routes = {
    landing: {
      name: 'Старый причал', icon: 'boat', anchor: [0, 7], food: 3, outbound: 11, inbound: 10,
      clue: 'У переправы остались ящики и затонувшая кладь.',
      scene: 'Мостки скользкие. Два ящика лежат на берегу, а тяжёлый сундук зацепился за сваю в воде.',
      choices: [
        { name: 'Забрать ящики с берега', stock: { wood: 9, food: 4 }, risk: 0 },
        { name: 'Достать сундук из реки', stock: { wood: 12, meds: 2 }, risk: .45, injury: 22,
          setback: 'Свая не выдержала. Пришлось вытаскивать сундук из ледяной воды.' }
      ]
    },
    grove: {
      name: 'Забытая пасека', icon: 'hive', anchor: [13, 12], food: 4, outbound: 14, inbound: 12,
      clue: 'В роще ещё стоят ульи, оставленные до первых морозов.',
      scene: 'У тропы стоят опустевшие ульи с мёдом. В глубине рощи тихо гудят пчёлы.',
      choices: [
        { name: 'Собрать мёд у тропы', stock: { food: 13 }, mood: 7, risk: 0 },
        { name: 'Проверить дальние ульи', stock: { food: 22 }, mood: 7, risk: .4, injury: 16,
          setback: 'Из дальних ульев поднялся рой. Запасы удалось вынести, но путь обратно будет трудным.' }
      ]
    },
    ridge: {
      name: 'Сторожка на гребне', icon: 'lookout', anchor: [15, 2], food: 5, outbound: 18, inbound: 13,
      clue: 'У старого наблюдательного поста могли остаться бинты и лекарства.',
      find: 'Линза сигнального фонаря',
      scene: 'На столе под навесом сохранилась сумка лекаря. В кладовой видны припасы, но лестница подгнила.',
      choices: [
        { name: 'Взять сумку с навеса', stock: { meds: 3 }, risk: 0 },
        { name: 'Спуститься в кладовую', stock: { meds: 4, food: 8 }, risk: .55, injury: 28,
          setback: 'Ступень сломалась. Удалось выбраться с припасами, но без ушиба не обошлось.' }
      ]
    }
  };
  const plans = {
    quick: { name: 'Налегке', food: 0, steps: 0, safety: 0 },
    careful: { name: 'С запасом', food: 2, steps: 8, safety: .25 },
    survey: { name: 'С разметкой тропы', food: 1, steps: 4, returnPace: .6, safety: .12 }
  };
  const itemNames = { wood: 'древесины', food: 'пищи', grain: 'порций зерна', jerky: 'порций сушёного мяса', meds: 'лекарств',
    ironOre: 'железной руды', copperOre: 'медной руды' };
  const medication = new Intl.PluralRules('ru');
  const medicationForms = { one: 'лекарство', few: 'лекарства' };
  const supplies = stock => Object.entries(stock).map(([item, value]) => {
    const form = item === 'meds' ? medicationForms[medication.select(value)] : null;
    return value + ' ' + (form ?? itemNames[item]);
  }).join(' · ');
  function provisions(route, plan, guide) {
    return Math.max(1, routes[route].food + plans[plan].food - (guide.perks.includes('pack') ? 1 : 0));
  }
  function travelTime(route, plan, guide) {
    const info = routes[route];
    const pace = guide.perks.includes('trailmark') ? .8 : 1;
    return { outbound: Math.ceil((info.outbound + plans[plan].steps) * pace),
      inbound: Math.ceil(info.inbound * pace * (plans[plan].returnPace ?? 1)) };
  }
  function spoils(choice, guide) {
    const stock = { ...choice.stock };
    if (guide.perks.includes('trailfood')) stock.food = (stock.food ?? 0) + 4;
    if (choice.risk > 0 && guide.perks.includes('riskRunner')) {
      stock.wood = (stock.wood ?? 0) + 5;
      stock.food = (stock.food ?? 0) + 3;
    }
    return stock;
  }
  function odds(choice, plan, guide) {
    const reduction = plans[plan].safety + (guide.job === 'forage' ? .15 : 0);
    return Math.max(0, Math.round((choice.risk - reduction) * 100)) / 100;
  }
  const api = { routes, plans, supplies, provisions, odds, travelTime, spoils };
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyTrail = api;
})(globalThis);
