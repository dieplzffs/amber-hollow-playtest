(function (root, createEngine) {
  'use strict';
  const T = typeof module !== 'undefined' ? require('./trail.js') : root.ColonyTrail;
  const Civ = typeof module !== 'undefined' ? require('./civilization.js') : root.ColonyCivilization;
  const Climate = typeof module !== 'undefined' ? require('./climate.js') : root.ColonyClimate;
  const Life = typeof module !== 'undefined' ? require('./life.js') : root.ColonyLife;
  const Generations = typeof module !== 'undefined' ? require('./generations.js') : root.ColonyGenerations;
  const Health = typeof module !== 'undefined' ? require('./health.js') : root.ColonyHealth;
  const classic = createEngine(96, 72, T, Civ, Climate, Life, Generations, Health);
  let frontier;
  const forMap = version => version === 3 ? (frontier ??= createEngine(250, 250, T, Civ, Climate, Life, Generations, Health)) : classic;
  const api = { ...classic, forMap };
  for (const [key, method] of Object.entries(classic)) {
    if (typeof method === 'function') api[key] = (first, ...args) => forMap(first?.mapVersion)[key](first, ...args);
  }
  api.create = (seed, meta, options = {}) => forMap(options.mapVersion ?? 3).create(seed, meta, options);
  api.packState = state => {
    if (state.mapVersion !== 3) return state;
    const { tiles, ...saved } = state;
    const types = new Map(), palette = [], details = [], cells = new Array(tiles.length);
    for (let pos = 0; pos < tiles.length; pos++) {
      const tile = tiles[pos], { type, biome, variant } = tile;
      if (!types.has(type)) types.set(type, new Map());
      const biomes = types.get(type);
      if (!biomes.has(biome)) biomes.set(biome, new Map());
      const variants = biomes.get(biome);
      if (!variants.has(variant)) {
        variants.set(variant, String.fromCharCode(256 + palette.length));
        palette.push({ type, biome, variant });
      }
      cells[pos] = variants.get(variant);
      let extra;
      for (const prop in tile) {
        if (prop !== 'type' && prop !== 'biome' && prop !== 'variant') (extra ??= {})[prop] = tile[prop];
      }
      if (extra) details.push([pos, extra]);
    }
    return { ...saved, terrain: { palette, cells: cells.join(''), details } };
  };
  api.unpackState = state => {
    if (!state?.terrain) { if (state?.valley) api.prepareFactions(state); return state; }
    const { terrain: { palette, cells, details }, ...saved } = state;
    const tiles = Array.from(cells, cell => ({ ...palette[cell.charCodeAt(0) - 256] }));
    for (const [pos, extra] of details) Object.assign(tiles[pos], extra);
    const world = { ...saved, tiles };
    if (world.valley) api.prepareFactions(world);
    return world;
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Colony = api;
})(globalThis, function (W, H, T, Civ, Climate, Life, Generations, Health) {
  'use strict';
  const oldW = 18, oldH = 15, west = 5, north = 5;
  const coreW = 34, coreH = 25;
  const valleyW = 56, valleyH = 42;
  const DAY = 48, WINTER_DAYS = 14, SEASON_CYCLE = 28;
  const skillCurveVersion = 3;
  const largeMap = W === 250;
  const founders = { wood: 'Лесоруб', farm: 'Фермер', build: 'Плотник', heal: 'Лекарь', forage: 'Следопыт', cook: 'Повар' };
  const jobs = { ...founders, research: 'Исследователь', haul: 'Носильщик', craft: 'Ремесленник', mine: 'Горняк',
    tame: 'Пастух', hunt: 'Охотник', firefight: 'Пожарный', combat: 'Страж' };
  const workTypes = {
    firefight: { name: 'Тушение пожаров', detail: 'Срочная работа у огня. Опыт начисляется за потушенные очаги.', icon: 'bucket' },
    combat: { name: 'Бой', detail: 'Защита поселенцев и дозоры у логов', icon: 'hunt' },
    wood: { name: 'Рубка', detail: 'Деревья и расчистка перед стройкой', icon: 'wood' },
    farm: { name: 'Земледелие', detail: 'Посев полей и сбор урожая', icon: 'food' },
    mine: { name: 'Добыча', detail: 'Камень, медная и железная руда', icon: 'stone' },
    build: { name: 'Строительство', detail: 'Постройка, ремонт и разборка', icon: 'hammer' },
    haul: { name: 'Перенос', detail: 'Доставка припасов на склад и уборка помещений', icon: 'stockpile' },
    cook: { name: 'Готовка', detail: 'Разделка, приготовление блюд и сушка мяса', icon: 'food' },
    heal: { name: 'Медицина', detail: 'Спасение раненых, лечение и сбор лекарственных трав', icon: 'meds' },
    forage: { name: 'Собирательство', detail: 'Ягоды, рыбалка, стоянки и дальние походы', icon: 'compass' },
    hunt: { name: 'Охота', detail: 'Искать дичь, замечать следы, выслеживать и добывать зверей', icon: 'hunt' },
    tame: { name: 'Уход за животными', detail: 'Приручать зверей, отводить коз в загоны, кормить и доить', icon: 'goat' },
    craft: { name: 'Ремесло', detail: 'Плавка, камнеобработка и снаряжение', icon: 'hammer' },
    research: { name: 'Наука', detail: 'Работа за столом исследователя. Каждый участник получает опыт за свой вклад.', icon: 'compass' }
  };
  const trainedWork = Object.keys(workTypes);
  const workPriorities = { 1: 'Высокий', 2: 'Обычный', 3: 'Низкий', 0: 'Выключен' };
  const traits = {
    calm: ['Уравновешенная', 'Меньше тревожится в непогоду'],
    hardy: ['Выносливый', 'Дольше работает без отдыха'],
    social: ['Общительная', 'Поднимает настроение, когда рядом товарищи'],
    careful: ['Осторожный', 'Легче переносит болезнь'],
    composed: ['Собранная', 'Легче переносит пропущенные трапезы']
  };
  const people = [
    ['Ива', 'wood', 'calm', '#c68458', 'Выросла у лесопилки. Считает деревья по звуку топора.'],
    ['Тихон', 'farm', 'hardy', '#b5a36a', 'Носит семена в жестяной коробке от отца.'],
    ['Марта', 'build', 'social', '#86988e', 'Строит дома и помнит, кто в каждом жил.'],
    ['Савва', 'heal', 'careful', '#a98fac', 'Различает травы на ощупь даже в темноте.'],
    ['Рада', 'forage', 'composed', '#9e675f', 'Ушла из каравана и теперь находит дорогу по зарубкам на деревьях.']
  ];
  const perks = [
    ['grain', 'Столярный глаз', 'Обычная', 'Каждое срубленное дерево даёт ещё 1 полено.', 'wood'],
    ['doubleStrike', 'Второй взмах', 'Обычная', 'Каждый взмах с шансом 25% тут же добавляет второй полноценный удар по дереву.', 'wood'],
    ['axeCrit', 'В сердцевину', 'Редкая', 'Удар с шансом 20% становится критическим и наносит тройной урон дереву.', 'wood'],
    ['cleave', 'Удар под корень', 'Эпическая', 'Первый удар по дереву с шансом 30% валит его сразу.', 'wood'],
    ['timberCache', 'Щедрый ствол', 'Редкая', 'При падении дерево с шансом 35% выбрасывает ещё 3 полена.', 'wood'],
    ['logStacker', 'Укладка хлыстов', 'Редкая', 'С шансом 25% до 4 поленьев сразу укладываются в соседнюю ячейку склада.', 'wood'],
    ['basket', 'Полная корзина', 'Обычная', 'Каждый сбор даёт ещё 1 порцию еды.', 'farm'],
    ['seedbed', 'Рядок за рядком', 'Обычная', 'Первая горсть семян засевает половину поля, и первый урожай созревает раньше.', 'farm'],
    ['seedPocket', 'Запас семян', 'Редкая', 'После сбора с шансом 30% сразу засеивает поле выбранной культурой.', 'farm'],
    ['double', 'Двойной урожай', 'Эпическая', '35% шанс удвоить базовый урожай.', 'farm'],
    ['rowHarvest', 'Урожайная волна', 'Редкая', 'При сборе с шансом 30% захватывает одну соседнюю спелую грядку.', 'farm'],
    ['frostHarvest', 'Тёплый ряд', 'Редкая', 'Грядки и поля при сборе в мороз дают обычный летний урожай.', 'farm'],
    ['faultLine', 'По жилке', 'Обычная', 'Первый удар киркой сразу выполняет треть работы по камню или руде.', 'mine'],
    ['richSeam', 'Богатая жила', 'Редкая', 'В конце добычи с шансом 35% из породы выпадают ещё 3 куска.', 'mine'],
    ['echoPick', 'Камнепад', 'Эпическая', 'При добыче с шансом 30% рушится и соседняя отмеченная залежь того же типа.', 'mine'],
    ['oreSifter', 'Просеять породу', 'Редкая', 'При добыче меди или железа с шансом 30% остаются ещё 2 камня.', 'mine'],
    ['frugal', 'Без обрезков', 'Редкая', 'Экономит до половины древесины, максимум 3 на постройку. Нужно внести хотя бы 1 древесину.', 'build'],
    ['frame', 'Быстрый каркас', 'Обычная', 'Стройка идёт на 18% быстрее.', 'build'],
    ['brace', 'Каркас с размаха', 'Редкая', 'Первый удар молотком с шансом 25% сразу выполняет половину объёма работ.', 'build'],
    ['salvageFrame', 'Вторая жизнь', 'Эпическая', 'Разборка сохраняет все вложенные материалы вместо половины.', 'build'],
    ['joinery', 'Сборный узел', 'Редкая', 'Готовая стена или ограда с шансом 25% подготавливает соседний чертёж того же типа.', 'build'],
    ['herbal', 'Крепкий настой', 'Редкая', 'Лечение восполняет ещё 16 здоровья.', 'heal'],
    ['healingEcho', 'На двоих', 'Эпическая', 'Лекарство с шансом 40% достаётся ещё одному больному поблизости и облегчает его симптомы.', 'heal'],
    ['firstAid', 'Первая помощь', 'Обычная', 'В начале лечения пациента с 40 здоровья или меньше сразу снимает до 15 единиц болезни.', 'heal'],
    ['stretcher', 'Лёгкие носилки', 'Обычная', 'При переносе раненого проходит две клетки за ход по прямому настилу или мосткам.', 'heal'],
    ['triageSweep', 'Перевязка на ходу', 'Редкая', 'При первой перевязке также стабилизирует одного лежачего раненого на соседней безопасной клетке.', 'heal'],
    ['panScrape', 'До последней крошки', 'Обычная', 'Готовка с шансом 20% сохраняет ингредиенты. Блюдо всё равно готово.', 'cook'],
    ['doubleDish', 'Две миски', 'Редкая', 'Готовка с шансом 30% даёт две порции из одной.', 'cook'],
    ['hotTray', 'С пылу с жару', 'Редкая', 'С шансом 25% самый голодный поселенец поблизости сразу идёт за свежим блюдом к столу.', 'cook'],
    ['feastPot', 'Аромат на весь лагерь', 'Эпическая', 'Готовое блюдо с шансом 25% поднимает настроение всем поселенцам в пределах четырёх клеток от кухни.', 'cook'],
    ['cleanCuts', 'Чистая разделка', 'Редкая', 'При разделке с шансом 35% остаются ещё 2 порции мяса того же животного.', 'cook'],
    ['satchel', 'Урожайная тропа', 'Редкая', 'Собирательство приносит ещё 2 пищи.', 'forage'],
    ['pack', 'Лёгкая кладь', 'Обычная', 'Походы требуют на одну порцию меньше.', 'forage'],
    ['trailmark', 'По знакомым тропам', 'Редкая', 'Путь за пределами долины на 20% короче.', 'forage'],
    ['trailfood', 'Дорожная заначка', 'Эпическая', 'Каждое успешное возвращение приносит ещё 4 порции.', 'forage'],
    ['secondCast', 'Второй заброс', 'Редкая', 'При рыбалке с шансом 30% повторный заброс приносит ещё 4 порции пищи.', 'forage'],
    ['strongBack', 'Крепкие плечи', 'Обычная', 'За ходку поселенец поднимает 10 единиц груза вместо 8.', 'haul'],
    ['cart', 'Волокуша', 'Редкая', 'Позволяет тянуть ещё 4 единицы припасов за ходку.', 'haul'],
    ['handOff', 'Подхват по пути', 'Эпическая', 'С неполной ношей подбирает такой же груз с соседней клетки.', 'haul'],
    ['backhaul', 'Обратный рейс', 'Редкая', 'После разгрузки с шансом 30% сразу забирает подходящий груз с соседней клетки.', 'haul'],
    ['patientLure', 'Тихие руки', 'Обычная', 'Приручение требует на 1 порцию меньше.', 'tame'],
    ['familiarCall', 'Знакомый зов', 'Редкая', 'Приручение начинается с половины прогресса.', 'tame'],
    ['milkWelcome', 'Первое молоко', 'Эпическая', 'Приручённая коза сразу даёт молоко в лагере.', 'tame'],
    ['herdMilk', 'Стадный удой', 'Редкая', 'При дойке в загоне с двумя козами или больше получает ещё 2 порции молока.', 'tame'],
    ['sharedFeed', 'Общее корыто', 'Редкая', 'Одна доставка корма с шансом 40% насыщает ещё одну голодную козу в том же загоне.', 'tame'],
    ['firstLunge', 'С наскока', 'Обычная', 'Первый удар по кабану наносит ещё 2 урона, а мелкая дичь быстрее сдаётся.', 'hunt'],
    ['cleanStrike', 'Точный удар', 'Редкая', 'По кабану с шансом 25% проходит двойной урон.', 'hunt'],
    ['fieldDress', 'Разделка на месте', 'Эпическая', 'После разделки добыча охотника даёт ещё 4 порции мяса.', 'hunt'],
    ['quietStalk', 'Тихое приближение', 'Обычная', 'Заяц или олень перестаёт убегать, когда охотник подкрадывается на три клетки.', 'hunt'],
    ['trailReader', 'Чтение следов', 'Обычная', 'Шанс заметить след выше на 20 п. п. Различает старые отпечатки ещё 4 часа.', 'hunt'],
    ['ambush', 'Засада', 'Редкая', 'После выслеживания первый удар по кабану наносит ещё 3 урона. На другую дичь охота начинается с половины прогресса.', 'hunt'],
    ['braceShield', 'Встречный блок', 'Обычная', 'Щит блокирует первый удар врага. Снова готов через 8 тактов без ударов.', 'combat'],
    ['sweep', 'Круговой удар', 'Редкая', 'В ближнем бою второй враг рядом получает 3 урона.', 'combat'],
    ['rally', 'Держать строй', 'Эпическая', 'Победа над врагом даёт +10 здоровья бойцу и союзникам в радиусе 3 клеток.', 'combat'],
    ['riposte', 'Ответный выпад', 'Редкая', 'С шансом 30% отвечает на удар вблизи и наносит 3 урона даже после блока.', 'combat'],
    ['breakStride', 'Сбить шаг', 'Редкая', 'Раз в 8 тактов дальний удар останавливает врага на 2 такта и открывает на 8.', 'combat'],
    ['interpose', 'Прикрытие', 'Редкая', 'На посту или в бою готовый щит вдвое снижает урон по соседнему союзнику.', 'combat', 'interpose'],
    ['hotKiln', 'Жар в горне', 'Обычная', 'Плавка с шансом 30% обходится без расхода древесины.', 'craft'],
    ['wideChisel', 'Широкое зубило', 'Редкая', 'Резка камня с шансом 35% даёт два дополнительных блока.', 'craft'],
    ['doubleCast', 'Двойная отливка', 'Эпическая', 'Плавка с шансом 30% даёт вдвое больше металла.', 'craft'],
    ['stoneReuse', 'Полезный обрезок', 'Редкая', 'При резке блоков с шансом 30% сохраняет 1 камень.', 'craft'],
    ['bright', 'На подъёме', 'Обычная', 'При настроении от 70 работа на 35% быстрее.'],
    ['steady', 'Ровное дыхание', 'Обычная', 'Работа утомляет на 30% меньше.'],
    ['vigor', 'Второе дыхание', 'Редкая', 'Отдых восстанавливает силы на 50% быстрее.'],
    ['heart', 'Сердце лагеря', 'Эпическая', 'Во время работы настроение растёт.'],
    ['stash', 'Запас на чёрный день', 'Эпическая', 'После сбора пищи, рыбалки или похода иногда находится 1 лекарство.', 'forage', 'stash'],
    ['linings', 'Тёплая подкладка', 'Редкая', 'Уменьшает урон от ночного холода на 40%.', 'heal', 'linings'],
    ['practice', 'Мышечная память', 'Обычная', 'Каждый ранг прибавляет 4% скорости работы.'],
    ['breath', 'Свежие силы', 'Редкая', 'Восполняет запас сил и добавляет 3% к скорости отдыха за ранг.'],
    ['resolve', 'Дух долины', 'Эпическая', 'Восполняет 20 настроения и ускоряет его прирост за ранг.']
  ].map(([id, name, rarity, text, job, unlock]) => ({ id, name, rarity, text, job, unlock }));
  const specializations = [
    ['firmFootingCombat', 'Устойчивый шаг', 'Обычная', 'Первый удар в течение 3 тактов после шага наносит +1 урона.', 'combat'],
    ['catchBreath', 'Боевой вдох', 'Редкая', 'Каждая атака расходует на 1 единицу сил меньше.', 'combat'],
    ['heavyAxe', 'Тяжёлый замах', 'Редкая', 'Рубка требует больше времени между ударами. Каждый удар даёт на 80% больше работы.', 'wood'],
    ['heavyHammer', 'Кованый молот', 'Редкая', 'Строитель дольше замахивается и выполняет на 80% больше работы ударом.', 'build'],
    ['measuredThrust', 'Выверенный выпад', 'Редкая', 'Первый удар по новой цели даёт +2 урона и продлевает отдых на 1 такт.', 'combat'],
    ['mendingLight', 'Чистый свет', 'Редкая', 'Посох восстанавливает 11 здоровья вместо 7 и возвращает 5 сил.', 'combat'],
    ['coppice', 'Лесная поросль', 'Обычная', 'Пни отрастают вдвое быстрее. Расчистка по-прежнему удаляет корни.', 'wood'],
    ['timberRelay', 'От ствола к стволу', 'Редкая', 'После рубки сразу берётся за соседнее отмеченное дерево. Первые 2 единицы работы уже выполнены.', 'wood'],
    ['seedExchange', 'Севооборот', 'Обычная', 'После сбора сразу засевает новую культуру. Она созревает на 30% раньше.', 'farm'],
    ['greenManure', 'Зелёное удобрение', 'Редкая', 'После сбора зелени поле становится плодородным. Все следующие посевы на нём растут быстрее.', 'farm'],
    ['cutBlock', 'Камень по мерке', 'Обычная', 'При добыче обычного камня 2 куска сразу превращаются в 2 тёсаных блока.', 'mine'],
    ['smeltingSamples', 'Пробный слиток', 'Редкая', 'Если в лагере есть плавильня, при добыче 2 единицы руды сразу превращаются в 1 слиток того же металла.', 'mine'],
    ['scaffold', 'Общая опалубка', 'Обычная', 'Готовая стена или ограда выполняет половину работы по соседнему чертежу того же типа. Материалы для него нужны как обычно.', 'build'],
    ['roofRest', 'Первый сухой угол', 'Редкая', 'Первая законченная за день крыша или кровать под крышей возвращает поселенцам в четырёх клетках 12 сил и 5 настроения.', 'build'],
    ['trailRunner', 'Обжитая тропа', 'Обычная', 'С грузом проходит две клетки подряд по прямому участку дороги или настила при каждом шаге.', 'haul'],
    ['supplyShare', 'Пайки по дороге', 'Редкая', 'При доставке еды один сильно голодный поселенец в двух клетках от склада сразу съедает порцию из груза.', 'haul'],
    ['stewLine', 'Лагерный котёл', 'Обычная', 'Готовит одну дополнительную порцию из того же сырья, если в четырёх клетках от кухни хотя бы двое с голодом от 28.', 'cook'],
    ['smokeKnife', 'Коптильный нож', 'Редкая', 'Если есть сушилка, при разделке до 2 порций мяса сразу становятся вялеными. Действует в пределах запаса сушёного мяса.', 'cook'],
    ['fieldPoultice', 'Полевая припарка', 'Обычная', 'При спасении раненого без лекарства даёт ему на 12 больше здоровья и снимает ещё 8 единиц болезни.', 'heal'],
    ['recoveryCare', 'Уход под крышей', 'Редкая', 'После лечения лекарством под крышей заболевший дополнительно восстанавливает 18 сил.', 'heal'],
    ['berryCircuit', 'Ягодный обход', 'Обычная', 'На кустах, которые собрал этот поселенец, ягоды отрастают на 48 ходов раньше.', 'forage'],
    ['riskRunner', 'За дальним поворотом', 'Редкая', 'Рискованный выбор в походе приносит 5 древесины и 3 пищи сверх обычной добычи. Риск травмы сохраняется.', 'forage'],
    ['boarRead', 'Шаг в сторону', 'Обычная', 'Ответный удар кабана наносит вдвое меньше урона и не оставляет ушиба.', 'hunt'],
    ['trailButcher', 'Походный нож', 'Редкая', 'Охотник сразу разделывает добычу на месте. С «Разделкой на месте» получает ещё 4 порции мяса.', 'hunt'],
    ['stallRations', 'Корм на полтора дня', 'Обычная', 'Принесённый этим поселенцем корм насыщает коз на полтора дня вместо одного.', 'tame'],
    ['closeHerd', 'Парная дойка', 'Редкая', 'За одну работу доит ещё одну готовую к дойке козу того же загона, если она стоит на соседней клетке.', 'tame'],
    ['kilnCycle', 'Живой жар', 'Обычная', 'Повторная плавка в той же плавильне в течение 12 ходов даёт дополнительный слиток.', 'craft'],
    ['studiedHands', 'Чертёж с верстака', 'Редкая', 'Каждый изготовленный щит, пика или праща добавляет 3 единицы работы в активное исследование.', 'craft'],
    ['daylight', 'Утренние заметки', 'Обычная', 'С 6 до 18 часов работа за столом идёт на 25% быстрее.', 'research'],
    ['quietStudy', 'Тихий час', 'Редкая', 'При настроении от 70 исследование требует вдвое меньше сил.', 'research'],
    ['firstDraft', 'Смелая гипотеза', 'Эпическая', 'За столом начинает нетронутый проект с 5 дополнительных единиц работы.', 'research'],
    ['coverLine', 'Щит держит строй', 'Обычная', 'При полном или частичном блоке бойцы в радиусе 2 клеток получают +6 сил.', 'combat'],
    ['pikeVolley', 'Удар в просвет', 'Редкая', 'Удар по открытой цели даёт +2 урона. Снимает свою или союзную отметку.', 'combat'],
    ['wetLine', 'Мокрая полоса', 'Обычная', 'Первый ковш отодвигает предстоящее распространение этого пожара на 3 хода.', 'firefight'],
    ['waterBarrel', 'Вёдра под дождём', 'Редкая', 'Под дождём или рядом с водой поселенец тушит огонь одним ковшом вместо двух.', 'firefight'],
    ['waterRelay', 'Цепочка вёдер', 'Эпическая', 'Потушив очаг, поселенец заодно гасит один соседний очаг, не рискуя идти к нему через огонь.', 'firefight']
  ];
  for (const [id, name, rarity, text, job] of specializations) perks.push({ id, name, rarity, text, job, specialization: true });
  const skillRanks = [
    ['pace', 'Отточенный приём', 'Обычная', 'Первый ранг ускоряет работу на 5%. Следующие постепенно приближают бонус к 30%.'],
    ['focus', 'Собранность', 'Обычная', 'При настроении от 70 первый ранг даёт 10% скорости. С ростом ранга бонус приближается к 50%.'],
    ['ease', 'Без лишних движений', 'Редкая', 'Первый ранг снижает усталость на 9%. С ростом ранга экономия сил приближается к 45%.'],
    ['rhythm', 'Пойманный ритм', 'Эпическая', 'Первый ранг даёт 12% шанса на дополнительный рабочий приём. С ростом ранга шанс приближается к 48%.']
  ];
  const perkRarityWeights = { 'Обычная': 65, 'Редкая': 27, 'Эпическая': 8 };
  for (const job of trainedWork) {
    const { name } = workTypes[job];
    for (const [key, label, rarity, text] of skillRanks) {
      perks.push({ id: job + '.' + key, name: label + ' · ' + name, rarity, text, job, repeatable: true });
    }
  }
  // Pair bonuses belong to the settler. Derive them from owned perks so picking
  // either half last, loading a game and changing colonies behave identically.
  const perkById = new Map(perks.map(p => [p.id, p]));
  const links = [
    ['axeCrit', 'doubleStrike', 'Критический удар', 20, 30],
    ['seedPocket', 'seedbed', 'Повторный посев', 30, 55],
    ['richSeam', 'faultLine', 'Дополнительная добыча', 35, 55],
    ['brace', 'frame', 'Быстрый старт', 25, 45],
    ['healingEcho', 'herbal', 'Лечение второго пациента', 40, 65],
    ['doubleDish', 'stewLine', 'Лишняя порция', 30, 50],
    ['secondCast', 'satchel', 'Повторный заброс', 30, 50],
    ['backhaul', 'handOff', 'Обратный рейс', 30, 60],
    ['sharedFeed', 'stallRations', 'Корм для двух коз', 40, 70],
    ['cleanStrike', 'firstLunge', 'Двойной урон', 25, 40],
    ['riposte', 'braceShield', 'Ответный выпад', 30, 50],
    ['doubleCast', 'hotKiln', 'Двойная отливка', 30, 50],
    ['daylight', 'quietStudy', 'Скорость днём', 25, 45],
    ['wetLine', 'waterBarrel', 'Задержка огня', 3, 5, ' ход.']
  ].map(([id, partner, name, base, enhanced, unit = '%']) => ({ id, partner, name, base, enhanced, unit }));
  const linkIndex = new Map(links.flatMap(link => [[link.id, link], [link.partner, link]]));
  function perkLink(person, id) {
    const link = linkIndex.get(id);
    if (!link) return null;
    const other = link.id === id ? link.partner : link.id;
    const ready = has(person, other);
    return { ...link, other, otherName: perkById.get(other).name, ready, active: ready && has(person, id) };
  }
  function perkValue(person, id) {
    const link = linkIndex.get(id);
    if (!link) return null;
    return has(person, link.partner) && has(person, link.id) ? link.enhanced : link.base;
  }
  function linkedProc(s, person, id) {
    return proc(s, person, id, perkValue(person, id) / 100);
  }
  function ability(person, id) {
    return id ? { perk: id, linked: !!perkLink(person, id)?.active } : {};
  }
  const rankCurves = {
    pace: [.30, 5], focus: [.50, 4], ease: [.45, 4], rhythm: [.48, 3]
  };
  function rankValue(modifier, count) {
    const [limit, half] = rankCurves[modifier];
    return limit * count / (count + half);
  }
  const unlocks = [
    { id: 'stash', name: 'Запас на чёрный день', type: 'Способность', cost: 2, text: 'Новый эпический перк появляется в предложениях.' },
    { id: 'wagon', name: 'Брошенный обоз', type: 'Старт', cost: 3, text: 'Северная переправа, больше дерева и лекарств, меньше еды.' },
    { id: 'medic', name: 'Травник', type: 'Профессия', cost: 4, text: 'Савва может заменить плотника в стартовом отряде.' },
    { id: 'orchard', name: 'Долина семян', type: 'Старт', cost: 4, text: 'Южная переправа, дополнительная грядка и больше еды.' },
    { id: 'linings', name: 'Тёплая подкладка', type: 'Способность', cost: 2, text: 'Новый редкий перк защищает от холода.' },
    { id: 'interpose', name: 'Прикрытие', type: 'Способность', cost: 3, text: 'В боевой ветке появляется перк для защиты соседнего поселенца щитом.' },
    { id: 'scout', name: 'Следопыт', type: 'Профессия', cost: 4, text: 'Рада может заменить плотника и приносить больше пищи с троп.' },
    { id: 'severe', name: 'Студёный перевал', type: 'Испытание', cost: 5, text: 'Более длинные морозы и дополнительные угли за удачный забег.' }
  ];
  const builds = {
    hut: { name: 'Хижина', cost: 10, time: 9, text: '+2 места для сна' },
    plot: { name: 'Грядка', cost: 5, time: 6, text: 'Регулярный урожай' },
    field: { name: 'Посевная зона', cost: 0, time: 3, text: 'Поселенцы сами засевают и собирают урожай. Протяните, чтобы разметить участок' },
    pantry: { name: 'Амбар', cost: 12, time: 10, text: 'Защищает 16 порций и смягчает последствия разлива' },
    herbs: { name: 'Аптекарская грядка', cost: 8, time: 8, text: 'Пополняет запас лекарств' },
    infirmary: { name: 'Лазарет', cost: 14, time: 12, text: 'Более эффективное лечение' },
    beacon: { name: 'Сигнальная башня', cost: 24, time: 15, text: 'Позволяет позвать помощь с 9-го дня' },
    wall: { name: 'Деревянная стена', cost: 2, time: 3, text: 'Соединяется с соседними стенами' },
    stoneWall: { name: 'Каменная стена', cost: 3, material: 'stone', time: 5, text: 'Кладка из добытого камня. Подходит для закрытых помещений' },
    ironWall: { name: 'Железная стена', cost: 2, material: 'iron', time: 5, text: 'Каркас из выплавленного железа' },
    door: { name: 'Деревянная дверь', cost: 3, time: 4, text: 'Открывается для поселенцев и удерживает тепло, когда закрыта' },
    fence: { name: 'Деревянная ограда', cost: 1, time: 2, text: 'Удерживает домашних животных. Протяните линию или замкнутый контур' },
    fenceGate: { name: 'Калитка', cost: 2, time: 3, text: 'Пропускает поселенцев и животных на привязи' },
    barricade: { name: 'Плетёный заслон', cost: 2, time: 4, text: 'Замедляет при входе на заслон. Промежутки между заслонами усиливают задержку' },
    floor: { name: 'Дощатый пол', cost: 1, time: 2, text: 'Настил под мебелью и в проходах' },
    platform: { name: 'Платформа на воде', cost: 3, time: 4, text: 'Деревянный фундамент для построек и проходов. Строится от берега или соседней платформы.' },
    roof: { name: 'Крыша', cost: 1, time: 3, text: 'Укрытие над клеткой' },
    stoneFloor: { name: 'Каменный пол', cost: 1, material: 'stone', time: 3, text: 'Плиты под мебелью и в проходах' },
    sleepSpot: { name: 'Спальное место', cost: 0, time: 1, text: 'Место для сна на земле. Под крышей защищает от непогоды' },
    bed: { name: 'Кровать', cost: 4, time: 5, text: 'Одно место для сна в закрытом помещении' },
    table: { name: 'Обеденный стол', cost: 5, time: 5, text: 'Место для еды. Поставьте рядом лавку, чтобы поселенцы могли сесть' },
    bench: { name: 'Лавка', cost: 1, time: 2, text: 'Одно место для еды рядом с обеденным столом. Под крышей улучшает настроение' },
    smelter: { name: 'Плавильня', cost: 8, material: 'stone', time: 9, text: 'Перерабатывает руду и древесину в металл' },
    hearth: { name: 'Каменный очаг', cost: 2, material: 'stone', time: 4, text: 'В комнате даёт тепло. Вечером у очага можно собраться и во дворе. Оставьте рядом свободные места' },
    stove: { name: 'Медная жаровня', cost: 3, material: 'copper', time: 5, text: 'На тех же дровах греет большую комнату, чем очаг' },
    heater: { name: 'Обогреватель', cost: 3, material: 'iron', time: 6, text: 'Нагревает закрытую комнату до 20 °C. Нужна энергия' },
    cooler: { name: 'Охладитель', cost: 4, material: 'copper', time: 7, text: 'Охлаждает закрытую комнату до 24 °C. Нужна энергия' },
    generator: { name: 'Дровяной генератор', cost: 3, material: 'copper', time: 8, text: 'Даёт 6 энергии за 1 древесину. Между растопками проходит 4 часа' },
    battery: { name: 'Блок аккумуляторов', cost: 3, material: 'iron', time: 6, text: 'Хранит ещё 12 энергии. При разборке избыток заряда теряется' },
    powerStation: { name: 'Атомная станция', cost: 8, material: 'blocks', time: 16, text: 'Добавляет 3 энергии каждые 2 часа. Работает без древесины' },
    pen: { name: 'Метка загона', cost: 1, time: 2, text: 'Поставьте внутри замкнутой ограды с калиткой' },
    kitchen: { name: 'Плита для готовки', cost: 6, time: 6, text: 'Повар готовит здесь блюда из сырых продуктов' },
    butcherTable: { name: 'Разделочный стол', cost: 5, time: 5, text: 'Поселенцы приносят туши и разделывают их на сырое мясо' },
    shelf: { name: 'Складская полка', cost: 4, time: 4, text: 'Добавляет 8 порций к защищённому запасу в закрытой комнате' },
    hospitalBed: { name: 'Больничная кровать', cost: 7, time: 7, text: 'Под крышей ускоряет восстановление. Лекарства дают больше здоровья' },
    lamp: { name: 'Медный светильник', cost: 1, material: 'copper', time: 3, text: 'Освещает участок после заката' },
    stonecutter: { name: 'Камнерезный стол', cost: 8, time: 8, text: 'Превращает 2 камня в 3 блока для стройки' },
    gearBench: { name: 'Верстак снаряжения', cost: 7, time: 7, text: 'Здесь ремесленники делают одежду и оружие по заказам поселенцев' },
    researchBench: { name: 'Стол исследователя', cost: 6, time: 6, text: 'Исследователи изучают выбранный проект' },
    dryingRack: { name: 'Сушилка для мяса', cost: 4, time: 5, text: 'Сушит сырое мясо. В сухом месте сушёное мясо не портится' },
    cistern: { name: 'Бочка для полива', cost: 5, time: 5, text: 'Собирает дождь под открытым небом или наполняется рядом с водой. Поливает посевы в трёх клетках' },
    latrine: {name:'Уборная',cost:3,time:4,text:'Закрытая кабинка на одного человека. Дверь запирается изнутри. Умывальник в двух шагах позволяет вымыть руки.'},
    privacyScreen: {name:'Ширма',cost:2,time:2,text:'За ширмой можно уединиться на природе, если нет свободной уборной. Оставьте рядом свободную клетку.'},
    washstand: {name:'Умывальник',cost:2,material:'stone',time:4,text:'Мытьё рук после уборной и перед готовкой. Работает в двух шагах без преград.'},
    bathroom: {name:'Санузел',cost:3,material:'iron',time:7,text:'Кабинка со смывом, встроенным умывальником и водопроводом. Меньше времени на обслуживание.'},
    grave: { name: 'Могила', cost: 0, time: 4, text: 'Место для погребения одного поселенца' },
    blockWall: { name: 'Стена из блоков', cost: 2, material: 'blocks', time: 4, text: 'Ровная кладка из тёсаного камня' },
    tileFloor: { name: 'Плиточный пол', cost: 1, material: 'blocks', time: 2, text: 'Тёсаная плитка для комнат и проходов' }
  };
  const technologies = {
    preservation: { name: 'Сухие припасы', work: 24, unlock: 'dryingRack', text: 'Сушёное мясо хранится без потерь в сухом месте и остаётся обычной едой.' },
    irrigation: { name: 'Полив полей', work: 30, unlock: 'cistern', text: 'Бочка подаёт воду к ближайшим растущим посевам и ускоряет созревание.' },
    trailcraft: { name: 'Разметка троп', work: 32, plan: 'survey', text: 'Путник оставляет метки по дороге. Выход занимает больше времени, обратный путь короче, а риск травмы снижается.' },
    ...Civ.projects
  };
  const researchByBuild = Object.fromEntries(Object.entries(technologies).filter(([, tech]) => tech.unlock)
    .map(([id, tech]) => [tech.unlock, id]));
  for (const type of Object.keys(Climate.devices)) researchByBuild[type] = 'grid';
  const powerBuildings = { generator: 'grid', battery: 'computing', powerStation: 'atomic' };
  Object.assign(researchByBuild, powerBuildings);
  researchByBuild.bathroom='steam';
  const legacyBuildings = ['hut', 'pantry', 'infirmary'];
  const walls = ['wall', 'stoneWall', 'ironWall', 'blockWall'];
  const entrances = ['door', 'fenceGate'];
  const floors = ['floor', 'stoneFloor', 'tileFloor'];
  const furniture = [...entrances, ...Life.amenities, 'pen', 'sleepSpot', 'bed', 'table', 'bench', 'hearth', 'stove', 'heater', 'cooler', 'shelf', 'hospitalBed', 'lamp', 'grave', 'barricade', 'cistern'];
  const footprintSizes = { sleepSpot: [1, 2], bed: [1, 2], hospitalBed: [1, 2], table: [1, 2],
    shelf: [2, 1], kitchen: [3, 1], researchBench: [2, 1], dryingRack: [2, 1], butcherTable: [3, 1], stonecutter: [3, 1], smelter: [3, 1], gearBench: [3, 1] };
  const rotatableBuilds = [...entrances, ...Object.keys(footprintSizes)];
  const productionJobs = new Set(['smelt', 'cutStone', 'cook', 'makeGear', 'research', 'dryMeat', 'butcher']);
  const productionBuildings = new Set(['smelter', 'stonecutter', 'kitchen', 'gearBench', 'researchBench', 'dryingRack', 'butcherTable']);
  const movableBuildings = new Set([...Object.keys(footprintSizes), 'bench', 'hearth', 'stove', 'heater', 'cooler', 'lamp', 'cistern',
    ...Life.amenities, ...Object.keys(powerBuildings)]);
  const modular = [...walls, 'fence', ...floors, ...furniture];
  const crops = ['plot', 'field'];
  const fieldCrops = {
    grain: { name: 'Зерно', units: 'зерна', ticks: 30, yield: 4, cold: 3, text: 'Средний срок и надёжный урожай' },
    greens: { name: 'Зелень', units: 'зелени', ticks: 18, yield: 3, cold: 1, text: 'Созревает первой. В мороз даёт мало еды' },
    roots: { name: 'Корнеплоды', units: 'корнеплодов', ticks: 42, yield: 6, cold: 6, text: 'Созревают долго. Мороз не уменьшает урожай' }
  };
  const cropWeather = { clear: 10, rain: 12, storm: 12, fog: 8, cold: 7, heat: 6, wind: 9 };
  const rainy = s => s.weather === 'rain' || s.weather === 'storm';
  const growthRate = s => cropWeather[s.weather] ?? cropWeather.clear;
  const cropSoil = tile => tile.greenManure || ['meadow', 'springbank'].includes(tile.biome) ? 'rich' :
    ['slate', 'upland'].includes(tile.biome) ? 'poor' : 'normal';
  const cropNeedsSowing = tile => tile.cropNeed === undefined && tile.ready === undefined;
  const fieldCrop = tile => Object.hasOwn(fieldCrops, tile.fieldCrop) ? tile.fieldCrop : 'grain';
  const plantedCrop = tile => Object.hasOwn(fieldCrops, tile.plantedCrop) ? tile.plantedCrop : 'grain';
  function cropFraction(s, tile) {
    if (tile.cropNeed !== undefined) return clamp(((s.cropClock ?? 0) - tile.cropStart) / tile.cropNeed, 0, 1);
    if (tile.ready === undefined) return 0;
    return clamp(1 - (tile.ready - s.tick) / (tile.type === 'field' ? 33 : 29), 0, 1);
  }
  const cropPhase = (tile, fraction) => cropNeedsSowing(tile) ? 'fallow' : fraction >= 1 ? 'ripe' :
    fraction >= .6 ? 'green' : fraction >= .25 ? 'sprout' : 'seeded';
  const cropStage = (s, tile) => cropPhase(tile, cropFraction(s, tile));
  function cropRemaining(s, tile) {
    if (tile.cropNeed === undefined) return Math.max(0, tile.ready - s.tick);
    let work = Math.max(0, tile.cropStart + tile.cropNeed - (s.cropClock ?? 0));
    // At dawn advance() switches the weather before that tick's growth.
    let rate = growthRate(s), length = DAY - 1 - s.tick % DAY;
    let elapsed = 0, date = day(s);
    while (work > rate * length) {
      work -= rate * length;
      elapsed += length;
      length = DAY;
      rate = cropWeather[scheduledWeather(modeOf(s), ++date)] ?? cropWeather.clear;
    }
    return elapsed + Math.ceil(work / rate);
  }
  function cropStatus(s, tile) {
    const fraction = cropFraction(s, tile), stage = cropPhase(tile, fraction);
    const remaining = stage === 'fallow' ? null : cropRemaining(s, tile);
    return { stage, progress: Math.floor(fraction * 100), remaining, soil: cropSoil(tile), watered: s.tick - (tile.wateredAt ?? -Infinity) < 8 };
  }
  function plantCrop(s, tile, ticks) {
    const soil = cropSoil(tile);
    if (tile.type === 'field' && fieldCrop(tile) !== 'grain') tile.plantedCrop = fieldCrop(tile);
    tile.cropStart = s.cropClock ?? 0;
    tile.cropNeed = ticks * (soil === 'rich' ? 9 : soil === 'poor' ? 11 : 10);
    delete tile.ready;
    delete tile.wateredAt;
  }
  function clearCrop(tile) {
    delete tile.glean;
    delete tile.cropStart;
    delete tile.cropNeed;
    delete tile.ready;
    delete tile.wateredAt;
    delete tile.plantedCrop;
  }
  const cisternCapacity = 8;
  const nearWater = (s, pos) => neighbors(pos).some(cell => ['water', 'pond', 'fishing'].includes(s.tiles[cell].type));
  function cisternStatus(s, pos) {
    if (s.tiles[pos]?.type !== 'cistern') return null;
    const source = nearWater(s, pos) ? 'water' : indoorTiles(s)[pos] ? 'indoors' : 'rain';
    return { water: s.tiles[pos].storedWater ?? 0, capacity: cisternCapacity, source, frozen: s.weather === 'cold' };
  }
  function irrigate(s) {
    if (s.tick % 4 || s.weather === 'cold') return;
    for (const pos of tilePositions(s, 'cistern')) {
      const barrel = s.tiles[pos];
      if (barrel.order) continue;
      const refill = nearWater(s, pos) ? 2 : rainy(s) && !indoorTiles(s)[pos] ? 3 : 0;
      if (refill) barrel.storedWater = Math.min(cisternCapacity, (barrel.storedWater ?? 0) + refill);
      if (!barrel.storedWater) continue;
      let target, oldest = Infinity, closest = Infinity;
      for (const [cell, steps] of localDistances(s, pos, 3, true)) {
        const tile = s.tiles[cell], last = tile.wateredAt ?? -Infinity;
        if (!crops.includes(tile.type) || tile.order || cropNeedsSowing(tile) || cropFraction(s, tile) >= 1 || s.tick - last < 8) continue;
        if (last < oldest || last === oldest && steps < closest) {
          target = cell;
          oldest = last;
          closest = steps;
        }
      }
      if (target === undefined) continue;
      const crop = s.tiles[target];
      if (crop.cropNeed !== undefined) crop.cropStart -= 24;
      else crop.ready = Math.max(s.tick, crop.ready - 3);
      crop.wateredAt = s.tick;
      barrel.storedWater--;
      effect(s, target, 'irrigate', null);
    }
  }
  const zoneIds = { stockpile: ['stockpileId', 'nextStockpileId'], field: ['fieldZoneId', 'nextFieldZoneId'] };
  const repairs = {
    repair: { name: 'Ремонт мостков', cost: 6, time: 8, from: 'wreck', to: 'bridge',
      restored: 'Мостки восстановлены. По переправе снова можно ходить.' },
    mend: { name: 'Починка крыши', cost: 4, time: 7, from: 'damagedHut', to: 'hut',
      restored: 'Крышу починили. В хижине снова два сухих места.' }
  };
  const dismantle = { name: 'Разборка', cost: 0, time: 3 };
  const layerRemoval = { removeFloor: { name: 'Снять пол', cost: 0, time: 2 },
    removeRoof: { name: 'Снять крышу', cost: 0, time: 2 } };
  const project = type => type === 'dismantle' ? dismantle : Object.hasOwn(repairs, type) ? repairs[type] :
    Object.hasOwn(builds, type) ? builds[type] : Object.hasOwn(layerRemoval, type) ? layerRemoval[type] : null;
  const buildLayer = type => floors.includes(type) || type === 'removeFloor' ? 'floor' :
    type === 'roof' || type === 'removeRoof' ? 'roof' : null;
  const hasObjectOrder = tile => !!tile.order && !buildLayer(tile.order);
  const material = type => project(type)?.material ?? 'wood';
  const materials = {
    wood: ['Древесина', 'древесины'], stone: ['Камень', 'камня'],
    copperOre: ['Медная руда', 'медной руды'], ironOre: ['Железная руда', 'железной руды'],
    copper: ['Медь', 'меди'], iron: ['Железо', 'железа'], blocks: ['Каменные блоки', 'блоков']
  };
  const gathering = {
    mine: { tile: 'boulder', name: 'Добыча камня', time: 7, skill: 'mine', stock: 'stone', amount: 7 },
    mineRock: { tile: 'rock', name: 'Добыча камня', time: 4, skill: 'mine', stock: 'stone', amount: 3 },
    mineCopper: { tile: 'copperVein', name: 'Добыча меди', time: 7, skill: 'mine', stock: 'copperOre', amount: 6 },
    mineIron: { tile: 'ironVein', name: 'Добыча железа', time: 8, skill: 'mine', stock: 'ironOre', amount: 6 },
    fish: { tile: 'fishing', name: 'Рыбалка', time: 6, skill: 'forage' },
    gather: { tile: 'wildHerbs', name: 'Сбор диких трав', time: 5, skill: 'heal', log: 'собирает травы на 2 лекарства.' },
    salvage: { tile: 'ruins', name: 'Осмотр стоянки', time: 7, skill: 'forage', log: 'находит припасы на стоянке.' },
    millSalvage: { tile: 'oldMill', name: 'Осмотр мельницы', time: 7, skill: 'forage', log: 'разбирает старую мельницу на древесину, камень и блоки.' },
    springGather: { tile: 'spring', name: 'Сбор у родника', time: 5, skill: 'forage', log: 'собирает кресс и лечебные травы у родника.' }
  };
  const fishingWater = tile => ['water', 'pond', 'fishing'].includes(tile?.type);
  const fishYield = tile => tile.type === 'fishing' ? 8 : 4;
  function fishingStatus(s, pos, fromCamp) {
    const tile = s.tiles[pos];
    if (!fishingWater(tile)) return null;
    const readyIn = Math.max(0, (tile.ready ?? 0) - s.tick);
    const bank = routeEnd(fromCamp ?? paths(s, campPosition(s)), pos, neighbors(pos));
    return { bank, readyIn, portions: fishYield(tile), available: !s.result && !tile.order && !readyIn && bank !== undefined };
  }
  function workType(job, project) {
    if (job === 'install') return 'build';
    if (job === 'capture') return 'combat';
    if (job === 'patrol') return 'combat';
    if (job === 'lead' || job === 'milk' || job === 'feed') return 'tame';
    if (job === 'clearPlants') return 'wood';
    if (job === 'butcher' || job === 'dryMeat') return 'cook';
    if (job === 'sow') return 'farm';
    if (job === 'build' && project === 'field') return 'farm';
    if (Object.hasOwn(gathering, job)) return gathering[job].skill;
    if (job === 'smelt' || job === 'cutStone' || job === 'makeGear') return 'craft';
    if (job === 'herbs' || job === 'rescue') return 'heal';
    if (job === 'deliver' || job === 'clean' || bodyJobs.includes(job)) return 'haul';
    return Object.hasOwn(workTypes, job) ? job : null;
  }
  const oreJobs = Object.keys(gathering).filter(job => gathering[job].stock);
  const recipes = {
    copper: { ore: 'copperOre', name: 'Выплавить медь' },
    iron: { ore: 'ironOre', name: 'Выплавить железо' }
  };
  const equipmentSlots = { head: 'Голова', torso: 'Торс', legs: 'Ноги', weapon: 'Оружие' };
  const equipment = {
    workHat: { slot: 'head', name: 'Рабочий головной убор', item: 'рабочий головной убор', cost: { wood: 1 }, time: 3,
      detail: 'Фасон зависит от профессии поселенца.' },
    workCoat: { slot: 'torso', name: 'Рабочая куртка', item: 'рабочая куртка', cost: { wood: 2 }, time: 4,
      detail: 'Куртка в цветах поселения с отделкой по профессии.' },
    workBoots: { slot: 'legs', name: 'Походные ботинки', item: 'походные ботинки', cost: { wood: 1 }, time: 3,
      detail: 'Невысокие ботинки со шнуровкой.' },
    strawHat: { slot: 'head', name: 'Шляпа из лыка', item: 'шляпа из лыка', cost: { wood: 2 }, time: 4,
      detail: 'Широкие плетёные поля и зелёная лента.' },
    circlet: { slot: 'head', name: 'Медный венец', item: 'медный венец', cost: { copper: 2 }, time: 6,
      detail: 'Чеканный обруч с бирюзовой вставкой.' },
    barkVest: { slot: 'torso', name: 'Панцирь из коры', item: 'панцирь из коры', cost: { wood: 4 }, time: 6,
      detail: 'Крашеные пластины на широком поясе.' },
    surcoat: { slot: 'torso', name: 'Накидка поселения', item: 'накидка поселения', cost: { wood: 3, copper: 1 }, time: 7,
      detail: 'Плащ в цветах поселения с золотой застёжкой.' },
    bastBoots: { slot: 'legs', name: 'Плетёные сапоги', item: 'плетёные сапоги', cost: { wood: 2 }, time: 4,
      detail: 'Светлое лыко и красные обмотки.' },
    greaves: { slot: 'legs', name: 'Железные поножи', item: 'железные поножи', cost: { iron: 2 }, time: 6,
      detail: 'Серебристые накладки с тёмной окантовкой.' },
    buckler: { slot: 'weapon', name: 'Круглый щит', item: 'круглый щит', role: 'tank', icon: 'shield', cost: { wood: 5, stone: 2 }, time: 7,
      detail: 'Половина урона от первого удара. Снова готов к защите через 4 игровых часа.' },
    pike: { slot: 'weapon', name: 'Дозорная пика', item: 'дозорная пика', role: 'damage', icon: 'pike', cost: { wood: 4, iron: 2 }, time: 9,
      detail: 'Удар по прямой через одну свободную клетку. 4 урона издалека, 6 вплотную.' },
    sling: { slot: 'weapon', name: 'Дозорная праща', item: 'дозорная праща', role: 'damage', icon: 'sling', cost: { wood: 6, stone: 4 }, time: 10,
      detail: 'На посту или по приказу атакует на расстоянии 2–5 клеток. 4 урона издалека, 3 вплотную. Стены и союзники перекрывают бросок.' },
    staff: { slot: 'weapon', name: 'Посох лекаря', item: 'посох лекаря', role: 'heal', icon: 'meds', cost: { wood: 6, copper: 1 }, time: 8, roleResearch:'bronze',
      detail: 'Восстанавливает 7 здоровья союзнику в пределах четырёх клеток.' },
    willowStaff: { slot:'weapon', name:'Ивовый посох', item:'ивовый посох', role:'heal', family:'staff', icon:'meds',
      cost:{wood:5}, time:6, healing:5, detail:'Восстанавливает 5 здоровья союзнику в пределах четырёх клеток.' },
    towerShield: { slot:'weapon', name:'Окованный щит', item:'окованный щит', role:'tank', family:'buckler', icon:'shield',
      cost:{wood:5,iron:3}, time:11, research:'ironwork', detail:'Блокирует половину урона каждые 2,5 игровых часа. Позволяет вызвать врага на себя.' },
    warSling: { slot:'weapon', name:'Боевая праща', item:'боевая праща', role:'damage', family:'sling', icon:'sling',
      cost:{wood:4,iron:2}, time:10, research:'ironwork', detail:'Железный снаряд наносит 6 урона с 2–5 клеток. Вплотную — 3 урона. Нужна свободная линия броска.' },
    sunStaff: { slot:'weapon', name:'Янтарный посох', item:'янтарный посох', role:'heal', family:'staff', icon:'meds',
      cost:{wood:5,copper:3,iron:1}, time:12, research:'clinics', healing:10, detail:'Восстанавливает 10 здоровья союзнику в пределах четырёх клеток.' }
  };
  const weaponKind = c => equipment[c?.gear]?.family ?? c?.gear;
  const combatRoles = {
    tank:{name:'Танк',hint:'Вызывает врагов на себя и блокирует удары.',weapons:['buckler','towerShield']},
    heal:{name:'Хил',hint:'Держится за бойцами и лечит раненых с четырёх клеток.',weapons:['willowStaff','staff','sunStaff']},
    damage:{name:'ДД',hint:'По цели вызова танка наносит на 3 урона больше. Для броска нужна свободная линия.',weapons:['sling','warSling']}
  };
  const weaponPerks = { coverLine: ['buckler'], braceShield: ['buckler'], interpose: ['buckler'], riposte: ['buckler'],
    pikeVolley: ['pike', 'sling'], breakStride: ['pike', 'sling'], measuredThrust: ['pike'], mendingLight: ['staff'] };
  for (const [id, gear] of Object.entries(weaponPerks)) perkById.get(id).gear = gear;
  const slingRange = 5;
  const challengeRange = 3, staffRange = 4;
  const tactics = {
    tank: { name: 'Вызов', hint: 'Укажите врага в трёх клетках. Он переключится на щитоносца после начатого удара.' },
    damage: { name: 'Выбрать цель', hint: 'Укажите врага. Повторный выбор снимает приказ.' },
    heal: { name: 'Направить лечение', hint: 'Укажите раненого в пределах четырёх клеток. Стены перекрывают лечение.' }
  };
  const gearKey = kind => 'gear-' + kind;
  const equipmentItems = Object.fromEntries(Object.keys(equipment).map(kind => [gearKey(kind), kind]));
  const isEquipment = key => Object.hasOwn(equipmentItems, key);
  const bodyJobs = ['stripBody', 'collectBody', 'buryBody'];
  const bodyKey = person => 'body-' + person.id;
  const isBody = key => typeof key === 'string' && key.startsWith('body-');
  const bodyOwner = (s, key) => isBody(key) ? s.colonists.find(c => c.dead && c.body && bodyKey(c) === key) : undefined;
  const species = {
    rabbit: { name: 'Заяц', food: 5, interval: 3, time: 4, hp: 5 },
    deer: { name: 'Олень', food: 13, interval: 4, time: 6, hp: 14 },
    goat: { name: 'Дикая коза', food: 9, interval: 5, time: 5, hp: 10 },
    boar: { name: 'Кабан', food: 16, interval: 4, hp: 16, damage: 8 },
    wolf: { name: 'Волк', food: 6, hp: 17, damage: 8 },
    raider: { name: 'Налётчик', hp: 22, damage: 7 }
  };
  const carcassKey = (kind, dressed) => 'carcass-' + kind + (dressed ? '-dressed' : '');
  const carcassNames = { rabbit: 'зайца', deer: 'оленя', goat: 'козы', boar: 'кабана', wolf: 'волка' };
  const meatKey = kind => 'meat-' + kind;
  const meats = Object.fromEntries(Object.entries(carcassNames).map(([kind, animal]) =>
    [meatKey(kind), { name: 'Мясо ' + animal, units: 'мяса ' + animal }]));
  const carcasses = Object.fromEntries(Object.entries(carcassNames).flatMap(([kind, animal]) => [false, true].map(dressed =>
    [carcassKey(kind, dressed), { kind, food: species[kind].food + (dressed ? 4 : 0), name: 'туша ' + animal }])));
  const haulLabels = { wood: 'древесины', stone: 'камня', copperOre: 'медной руды', ironOre: 'железной руды',
    copper: 'меди', iron: 'железа', blocks: 'блоков', food: 'пищи', berries: 'ягод', meds: 'лекарств', meal: 'порций готовой еды',
    clothing: 'комплект одежды', jerky: 'сушёного мяса', milk: 'молока',
    ...Object.fromEntries(Object.entries(fieldCrops).map(([key, crop]) => [key, crop.units])),
    ...Object.fromEntries(Object.entries(carcasses).map(([key, item]) => [key, item.name])),
    ...Object.fromEntries(Object.entries(meats).map(([key, item]) => [key, item.units])),
    ...Object.fromEntries(Object.entries(equipmentItems).map(([key, kind]) => [key, equipment[kind].item])) };
  const isCarcass = key => Object.hasOwn(carcasses, key);
  const isMeat = key => Object.hasOwn(meats, key);
  const rawFoodItems = new Set([...Object.keys(fieldCrops), 'berries', 'jerky', 'milk']);
  const cargoLabel = (s, key) => isBody(key) ? 'тело · ' + (bodyOwner(s, key)?.name ?? 'поселенец') : haulLabels[key];
  // Track edible portions together for rationing while keeping their item types in storage.
  const stockKey = key => key === 'meal' || key === 'clothing' || isCarcass(key) || isEquipment(key) || isBody(key) ? null :
    isMeat(key) || rawFoodItems.has(key) ? 'food' : key;
  const stockpileFilters = { all: 'Любые припасы', food: 'Еда и блюда', materials: 'Материалы', meds: 'Лекарства',
    carcasses: 'Туши', gear: 'Снаряжение', bodies: 'Тела поселенцев',
    ingredients: 'Сырые продукты', meals: 'Готовые блюда', preserved: 'Сушёное мясо' };
  function stockpileAccepts(tile, key) {
    const filter = tile.stockpileFilter ?? 'all';
    return Array.isArray(filter) ? filter.some(choice => stockpileFilterAccepts(choice, key)) : stockpileFilterAccepts(filter, key);
  }
  function stockpileFilterAccepts(filter, key) {
    if (isBody(key) || filter === 'bodies') return isBody(key) && filter === 'bodies';
    if (filter === 'all') return true;
    if (filter === 'meals') return key === 'meal';
    if (filter === 'preserved') return key === 'jerky';
    if (filter === 'ingredients') return key !== 'jerky' && stockKey(key) === 'food';
    if (stockKey(key) === 'food' || key === 'meal') return filter === 'food';
    if (key === 'meds') return filter === 'meds';
    if (isCarcass(key)) return filter === 'carcasses';
    if (isEquipment(key) || key === 'clothing') return filter === 'gear';
    return filter === 'materials';
  }
  const stackLimit = key => isCarcass(key) || isEquipment(key) || isBody(key) || key === 'clothing' ? 1 : key === 'meal' ? 10 : key === 'meds' ? 25 : 75;
  const mealPolicies = {
    daily: { name: '1 на человека', portions: 1 },
    reserve: { name: '2 на человека', portions: 2 },
    paused: { name: 'Готовка выключена', portions: 0 }
  };
  const tameCost = 4, milkAmount = 5, milkInterval = 42;
  const fodderReserve = s => campCrew(s).length * 2;
  const fodderKey = key => Object.hasOwn(fieldCrops, key) || key === 'berries' || key === 'food';
  const mealMood = 4, mealHunger = 28;
  const landmarks = [
    { id: 'meadow', x: 26, y: 5, name: 'Цветочный луг', text: 'Открытая поляна с ягодами и лечебными травами.' },
    { id: 'rocks', x: 29, y: 8, name: 'Каменная гряда', text: 'Валуны можно разобрать на камень для кладки.' },
    { id: 'ruin', x: 2, y: 14, name: 'Брошенная стоянка', text: 'За рекой, среди вереска, под обломками остались припасы.' },
    { id: 'pond', x: 26, y: 17, name: 'Тростниковый пруд', text: 'На берегу растут травы, у камышей клюёт рыба.' }
  ];
  const valleyAreas = [
    { id: 'grove', x: 19, y: 2, type: 'tree', biome: 'birch', name: 'Берёзовая роща',
      text: 'Под светлыми кронами берёзы отрастают быстрее.' },
    { id: 'mill', x: 31, y: 13, type: 'oldMill', biome: 'amber', name: 'Старая мельница',
      text: 'Под обломками колеса лежат древесина, камень и готовые блоки.' },
    { id: 'spring', x: 19, y: 22, type: 'spring', biome: 'springbank', name: 'Тёплый родник',
      text: 'На берегу снова отрастает кресс и трава для лекарств.' }
  ];
  const frontierAreas = [
    { id: 'highpass', name: 'Сланцевый перевал', text: 'Каменные гребни прорезаны тропой. Возле перевала есть железо.' },
    { id: 'willow', name: 'Ивовая заводь', text: 'Мелкие озёра, ивы и травы. В протоках можно ловить рыбу.' },
    { id: 'pinefen', name: 'Сосновое урочище', text: 'Густой лес перемежается сухими полянами и медными жилами.' }
  ];
  const denRadius = 9;
  const outlandAreas = [
    { id: 'wolfRun', name: 'Волчий лог', unsafeRadius:denRadius, text: 'Два волка охраняют старый запас. Отправьте дозор, чтобы расчистить лог.' },
    { id: 'watchDen', name: 'Логово у дозорной тропы', unsafeRadius:denRadius, text: 'Стая из трёх волков. За победу откроются припасы дозорных.' },
    { id: 'outlandRuins', name: 'Дальний караванный двор', text: 'На развалинах за перевалом остались припасы.' }
  ];
  const signalFuel = 8, signalDay = 9;
  const modes = {
    valley: { name: 'Янтарная долина', text: 'Обычный ход зимы. Нападения усиливаются с течением времени.',
      cold: [4, 8, 10, 11, 12, 13, 14], chill: 1, food: 0, bonus: 0, threatSize: 0, threatRest: [2, 4] },
    gentle: { name: 'Тихая зима', text: 'Меньше морозов, больше еды на старте и больше времени между нападениями.',
      cold: [7, 11, 13, 14], chill: .85, food: 4, bonus: 0, threatSize: -1, threatRest: [3, 5] },
    severe: { name: 'Студёный перевал', text: 'Сильнее морозы и больше противников. Дополнительные угли за удачный забег.',
      cold: [3, 4, 7, 8, 9, 10, 11, 12, 13, 14], chill: 1.25, food: 0, bonus: 2, unlock: 'severe', threatSize: 1, threatRest: [2, 3] }
  };
  const endings = { thaw: 'Дождались оттепели', rescue: 'Дождались помощи', settled: 'Основали поселение',
    station: 'Открыли дорожную станцию',
    lost: 'Погибли в долине', retreat: 'Свернули лагерь' };
  const modeOf = s => Object.hasOwn(modes, s.mode) ? modes[s.mode] : modes.valley;
  const seasonDay = date => (date - 1) % SEASON_CYCLE + 1;
  function scheduledWeather(profile, date) {
    const phase = seasonDay(date);
    if (profile.cold.includes(phase)) return 'cold';
    if (phase === WINTER_DAYS + 1) return 'clear';
    if (phase === 6 || phase === 20) return 'storm';
    if (phase === 5 || phase === 16 || phase === 26) return 'wind';
    if (phase === 18 || phase === 19 || phase === 23) return 'heat';
    return null;
  }
  function startWeather(s, next) {
    s.weatherShift = { tick:s.tick, from:s.weather, to:next };
    s.weather = next;
  }
  const codeFor = (seed, mapVersion) => (mapVersion >= 2 ? mapVersion + '-' : '') + (seed >>> 0).toString(36).toUpperCase();
  function seedFromCode(code) {
    if (typeof code !== 'string') return null;
    const sanitized = code.trim().toUpperCase();
    if (!/^[0-9A-Z]{1,7}$/.test(sanitized)) return null;
    const seed = Number.parseInt(sanitized, 36);
    return seed <= 0xffffffff ? seed : null;
  }
  function mapFromCode(code) {
    if (typeof code !== 'string') return null;
    const cleaned = code.trim();
    const mapVersion = /^[23]-/.test(cleaned) ? Number(cleaned[0]) : 1;
    const seed = seedFromCode(mapVersion >= 2 ? cleaned.slice(2) : cleaned);
    return seed === null ? null : { seed, mapVersion };
  }
  const gameTimeScale = .125;
  const tickDuration = () => 367 / gameTimeScale;
  const speedOptions = Object.freeze([1, 3, 6]);
  function setSpeed(s, speed) {
    if (s.world || s.result || !speedOptions.includes(speed)) return false;
    s.speed = speed;
    return true;
  }
  const tempoDefaults = Object.freeze({ move: 1.5, combat: .75, wood: 1, build: 1, mine: 1, farm: 1,
    forage: 1, haul: 1, cook: 1, craft: 1, heal: 1, hunt: 1, firefight: 1, research: 1 });
  const tempo = (s, key) => worldOf(s).tempo?.[key] ?? tempoDefaults[key] ?? 1;
  function setTempo(s, key, value) {
    if (s.world || !Object.hasOwn(tempoDefaults, key) || !Number.isFinite(value)) return false;
    (s.tempo ??= {})[key] = Math.max(.25, Math.min(2.5, value));
    return true;
  }
  const weather = { clear: 'Ясно', rain: 'Дождь', storm: 'Гроза', cold: 'Похолодание', fog: 'Туман', wind: 'Ветер', heat: 'Зной' };
  const ailments = { fever: 'Лихорадка', frost: 'Обморожение', bruise: 'Ушиб', poisoning: 'Пищевое отравление' };
  const focusLabels = { balanced: 'Баланс', wood: 'Древесина', farm: 'Пища', build: 'Стройка' };
  const rations = {
    full: { name: 'Полный паёк', text: 'Три трапезы в день, четыре в мороз.' },
    light: { name: 'Беречь пищу', text: 'На одну трапезу меньше. Поселенцы устают быстрее и теряют настроение.' }
  };
  const keepsakes = [
    'Ива хочет вырезать на столбе зарубки в память о тех, кто остался за перевалом.',
    'Тихон хочет сделать полку для жестяной коробки с семенами.',
    'Марта предлагает починить старую скамью для общих ужинов.',
    'Савва хочет вырезать деревянные бирки для трав, собранных на болотах.',
    'Рада хочет вырезать на доске карту троп, которыми ходил её караван.'
  ];
  const storyCost = 4;
  const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, v));
  const day = s => Math.floor(s.tick / DAY) + 1;
  const at = (x, y) => y * W + x;
  const original = (x, y) => at(x + west, y + north);
  const distance = (a, b) => Math.abs(a % W - b % W) + Math.abs(Math.floor(a / W) - Math.floor(b / W));
  function settlerFacing(c, target) {
    if (c.from !== undefined && c.from !== c.pos) return Math.sign(c.pos % W - c.from % W) || c.facing || 1;
    const work = target ?? (c.task?.path?.length === 0 ? c.task.source ?? c.task.input?.source ?? c.task.pos : undefined);
    return (work === undefined ? 0 : Math.sign(work % W - c.pos % W)) || c.facing || 1;
  }
  const home = original(8, 7);
  const campPosition = s => s.camp ?? home;
  const starterPlot = original(10, 8);
  const layouts = {
    standard: { river: [2, 2, 3, 3, 3, 4, 4, 4, 3, 3, 2, 2, 3, 3, 2], crossing: 7 },
    wagon: { river: [3, 3, 4, 4, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 3], crossing: 5 },
    orchard: { river: [1, 1, 2, 2, 3, 3, 3, 4, 3, 3, 4, 4, 4, 3, 3], crossing: 9 }
  };
  const pioneerKits = {
    balanced: { name: 'Походные запасы', stock: { wood: 32, food: 20, meds: 2 } },
    builder: { name: 'Плотницкий груз', stock: { wood: 42, food: 14, meds: 2 } },
    provisions: { name: 'Провизия и лекарства', stock: { wood: 24, food: 26, meds: 4 } }
  };
  function random(s) {
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
    return s.rng / 4294967296;
  }
  const sample = (s, items) => items[Math.floor(random(s) * items.length)];
  const rollInt = (rng, min, max) => min + Math.floor(random(rng) * (max - min + 1));
  function prepareIncidents(s) {
    if (s.incidents) return;
    const seed = s.seed ^ 0x93ddc21b;
    const incidents = { rng: Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0 };
    incidents.next = s.tick + (s.tick === 0 ? DAY * 2 : DAY / 2) + rollInt(incidents, 2, DAY);
    s.incidents = incidents;
  }
  function prepareThreats(s) {
    if (s.threats) return;
    const seed = s.seed ^ 0x71b2f39d;
    const clock = { rng: Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0, active: null };
    clock.next = s.tick + rollInt(clock, s.tick ? DAY : DAY * 3, s.tick ? DAY * 2 : DAY * 4);
    s.threats = clock;
  }
  function settlerAppearance(seed, id) {
    const visual = { rng: (seed ^ 0xc934ea51) >>> 0 };
    // Each silhouette family deals distinct parts to the cast without consuming the game's RNG.
    const part = count => {
      const pieces = Array.from({ length: count }, (_, index) => index);
      for (let i = count - 1; i > 0; i--) {
        const swap = Math.floor(random(visual) * (i + 1));
        [pieces[i], pieces[swap]] = [pieces[swap], pieces[i]];
      }
      return pieces[id % count];
    };
    return {
      head: part(5), body: part(5), hair: part(6),
      skin: part(6), hairColor: part(6), accent: part(6)
    };
  }
  const emptyMeta = () => ({ embers: 0, runs: 0, wins: 0, best: 0, rescues: 0, unlocked: [], history: [] });
  function expandTerrain(seed, oldTiles) {
    const coast = row => oldTiles.slice(row * oldW, (row + 1) * oldW).findIndex(tile => tile.type === 'water');
    const topRiver = coast(0) + west, bottomRiver = coast(oldH - 1) + west;
    const crossing = Math.floor(oldTiles.findIndex(tile => ['bridge', 'wreck'].includes(tile.type)) / oldW) + north;
    const mix = (x, y) => {
      let hash = (seed ^ Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263)) >>> 0;
      hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
      return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
    };
    const tiles = [];
    for (let y = 0; y < coreH; y++) for (let x = 0; x < coreW; x++) {
      if (x >= west && x < west + oldW && y >= north && y < north + oldH) {
        tiles.push(oldTiles[(y - north) * oldW + x - west]);
        continue;
      }
      const roll = mix(x, y);
      const tile = { type: 'grass', variant: Math.floor(roll * 6) };
      const meadow = x >= 23 && Math.hypot((x - 26) * .85, y - 5) < 5.5 + roll;
      const rockland = x >= 23 && Math.hypot((x - 30) * .80, y - 8) < 4.1 + roll;
      const pond = Math.hypot((x - 28) * .72, y - 19);
      const river = y < north ? topRiver + Number(y < 2) :
        y >= north + oldH ? bottomRiver - Number(y >= coreH - 2) : -3;
      tile.biome = rockland ? 'ridge' : meadow ? 'meadow' : pond < 6.3 ? 'marsh' :
        x < west && Math.abs(y - 14) < 6 + roll ? 'heath' : 'forest';
      if (x === river || x === river + 1) tile.type = 'water';
      else if (pond < 2.55) tile.type = 'pond';
      else if (pond < 3.6) tile.type = roll < .3 ? 'wildHerbs' : 'reeds';
      else if (x < west && (y === crossing || (x === 3 && y >= Math.min(crossing, 14) && y <= Math.max(crossing, 14)))) tile.type = 'path';
      else if ((y === 12 && x >= 23 && x <= 28) || (x === 24 && y >= 4 && y <= 19)) tile.type = 'path';
      else if (rockland && roll > .70) tile.type = 'boulder';
      else if (meadow && roll > .72) tile.type = 'wildHerbs';
      else if (roll < (tile.biome === 'forest' ? .55 : .12)) tile.type = 'tree';
      tiles.push(tile);
    }
    const coreIndex = (x, y) => y * coreW + x;
    const set = (x, y, type, biome) => Object.assign(tiles[coreIndex(x, y)], { type, biome });
    for (let y = 3; y <= 7; y++) for (let x = 23; x <= 27; x++) {
      if (tiles[coreIndex(x, y)].type === 'tree') set(x, y, 'grass', 'meadow');
    }
    set(26, 5, 'wildHerbs', 'meadow');
    for (let x = 24; x <= 28; x++) set(x, 8, 'path', x === 28 ? 'ridge' : 'meadow');
    set(29, 8, 'boulder', 'ridge');
    set(29, 9, 'boulder', 'ridge');
    set(30, 8, 'boulder', 'ridge');
    set(2, 14, 'ruins', 'heath');
    set(26, 17, 'fishing', 'marsh');
    set(31, 19, 'fishing', 'marsh');
    return tiles;
  }
  function valleySample(seed, x, y) {
    let n = Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ seed;
    n = Math.imul(n ^ n >>> 15, 0x85ebca6b);
    return ((n ^ n >>> 13) >>> 0) / 4294967296;
  }
  function valleyNoise(seed, x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const smooth = t => t * t * (3 - 2 * t);
    const tx = smooth(x - x0), ty = smooth(y - y0);
    const a = valleySample(seed, x0, y0) * (1 - tx) + valleySample(seed, x0 + 1, y0) * tx;
    const b = valleySample(seed, x0, y0 + 1) * (1 - tx) + valleySample(seed, x0 + 1, y0 + 1) * tx;
    return a * (1 - ty) + b * ty;
  }
  function growValley(seed, core, decorateCore = false, width = coreW, height = coreH) {
    const riverStart = core.slice(-width).findIndex(tile => tile.type === 'water');
    const shift = Math.floor(valleyNoise(seed, 21, 11) * 8) - 4;
    const hills = { x: 45 + shift, y: 9 };
    const lake = { x: 35 + shift, y: 31 - Math.round(shift / 2) };
    const tiles = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (x < width && y < height) {
        const tile = core[y * width + x];
        if (decorateCore && (!tile.biome || tile.biome === 'forest') &&
            (tile.type === 'tree' || tile.type === 'grass')) {
          const canopy = valleyNoise(seed ^ 0x219a01, x / 6, y / 5);
          tile.biome = canopy > .61 ? 'pinewood' : canopy < .37 ? 'upland' : tile.biome;
          if (!tile.biome) delete tile.biome;
        }
        tiles.push(tile);
        continue;
      }
      const fine = valleySample(seed, x + 50, y + 34);
      const forest = valleyNoise(seed, x / 6, y / 5);
      const outland = x >= valleyW || y >= valleyH;
      let ridge = Math.hypot((x - hills.x - Math.sin(y / 4) * 3) * .83, (y - hills.y) * .62);
      let basin = Math.hypot((x - lake.x + Math.sin(y / 3) * 2) * .64, (y - lake.y) * .86);
      if (outland) {
        ridge = Math.min(ridge, Math.hypot((x - 74 - shift - Math.sin(y / 5) * 5) * .73, (y - 19) * .42));
        basin = Math.min(basin, Math.hypot((x - 49 - shift + Math.sin(y / 4) * 3) * .59, (y - 56) * .68));
      }
      const river = riverStart + Math.round(Math.sin((y - height + 1) / 4) * 2);
      let type = 'grass', biome;
      if (riverStart >= 0 && y >= height && x >= river && x < river + 2) {
        type = 'water'; biome = 'willow';
      } else if (basin < 5.8 + forest * 3 || y >= height && Math.abs(x - river) <= 3) {
        biome = 'willow';
        if (basin < 3.6 + forest * 2.4) type = 'pond';
        else if (fine < .34) type = 'reeds';
        else if (fine < .50) type = 'wildHerbs';
        else if (fine > .78) type = 'tree';
      } else if (ridge < 7.2 + forest * 3.2) {
        biome = 'slate';
        if (ridge < 3.4 + forest * 3 && fine < .82) type = 'rock';
        else if (fine < .40) type = 'boulder';
        else if (fine < .49) type = forest > .50 ? 'ironVein' : 'copperVein';
      } else if (forest > .50) {
        biome = 'pinewood';
        if (fine < .79) type = 'tree';
        else if (fine > .97) type = 'copperVein';
      } else {
        biome = 'upland';
        if (fine < .15) type = 'tree';
        else if (fine > .86) type = 'wildHerbs';
      }
      tiles.push({ type, biome, variant: Math.floor(fine * 6) });
    }
    return tiles;
  }
  function connectFrontier(s) {
    if (s.frontierSites) return;
    s.frontierSites = {};
    const reachable = paths(s, campPosition(s));
    const gate = at(coreW - 1, 12);
    const edge = Array.from({ length: coreH }, (_, y) => at(coreW - 1, y))
      .sort((a, b) => distance(a, gate) - distance(b, gate));
    const entry = edge.find(pos => reachable[pos] >= 0) ?? edge.find(pos => legacyWalkable.has(s.tiles[pos].type)) ?? gate;
    const offset = Math.floor(valleyNoise(s.seed, 21, 11) * 8) - 4;
    const points = [
      [frontierAreas[0], 44 + offset, 9, 'ironVein', 'slate'],
      [frontierAreas[2], 47 - offset, 33, 'copperVein', 'pinewood']
    ];
    const core = new Set(), obstacles = new Set();
    for (const [pos, tile] of s.tiles.entries()) {
      const x = pos % W, y = Math.floor(pos / W);
      if (x < coreW && y < coreH || x >= valleyW || y >= valleyH) core.add(pos);
      else if (['tree', 'rock', 'boulder', 'copperVein', 'ironVein'].includes(tile.type)) obstacles.add(pos);
    }
    let cursor = at(coreW, Math.floor(entry / W));
    function trail(goal, previous = paths(s, cursor, core, obstacles)) {
      const walk = route(previous, cursor, goal, false);
      if (!walk) return false;
      for (const pos of [cursor, ...walk]) {
        s.tiles[pos].type = 'path';
        obstacles.delete(pos);
      }
      cursor = goal;
      return true;
    }
    for (const [area, x, y, type, biome] of points) {
      const anchor = at(x + 1, y);
      const previous = paths(s, cursor, core, obstacles);
      const pos = s.tiles.flatMap((tile, pos) => previous[pos] >= 0 && pos !== cursor && tile.type !== 'path' &&
        distance(pos, anchor) <= 10 ? [pos] : [])
        .sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
      if (pos === undefined || !trail(previous[pos], previous)) continue;
      Object.assign(s.tiles[pos], { type, biome });
      obstacles.delete(pos);
      core.add(pos);
      s.frontierSites[area.id] = pos;
    }
    const basin = at(35 + offset, 36 - Math.round(offset / 2));
    const previous = paths(s, cursor, core, obstacles);
    const ponds = s.tiles.flatMap((tile, pos) => tile.type === 'pond' && !core.has(pos) && distance(pos, basin) <= 12
      ? [pos] : []).sort((a, b) => distance(a, basin) - distance(b, basin));
    for (const pond of ponds) {
      const bank = neighbors(pond).find(pos => previous[pos] >= 0);
      if (bank === undefined || !trail(bank, previous)) continue;
      s.tiles[pond].type = 'fishing';
      s.frontierSites.willow = pond;
      break;
    }
  }
  function connectOutlands(s) {
    if (s.outposts) return;
    s.outposts = {};
    const blocked = new Set(), brush = new Set(), outside = new Set();
    for (const [pos, tile] of s.tiles.entries()) {
      if (pos % W < valleyW && Math.floor(pos / W) < valleyH) blocked.add(pos);
      else {
        outside.add(pos);
        if (['tree', 'rock', 'boulder', 'copperVein', 'ironVein'].includes(tile.type)) brush.add(pos);
      }
    }
    const reachable = paths(s, campPosition(s), outside);
    const east = Array.from({ length: valleyH }, (_, y) => at(valleyW - 1, y))
      .sort((a, b) => distance(a, at(valleyW - 1, 28)) - distance(b, at(valleyW - 1, 28)));
    const south = Array.from({ length: 40 }, (_, i) => at(valleyW - 1 - i, valleyH - 1));
    const eastEntry = east.find(pos => reachable[pos] >= 0 && !['water', 'pond', 'fishing'].includes(s.tiles[pos + 1].type));
    const southEntry = south.find(pos => reachable[pos] >= 0 && !['water', 'pond', 'fishing'].includes(s.tiles[pos + W].type));
    let cursor = eastEntry !== undefined ? eastEntry + 1 : southEntry !== undefined ? southEntry + W : east[0] + 1;
    const shift = Math.floor(valleySample(s.seed, 3, 7) * 9) - 4;
    for (const [id, x, y] of [['wolfRun', 64, 27 + shift], ['outlandRuins', 84 + shift, 36], ['watchDen', 73, 58 + shift]]) {
      const anchor = at(x, y);
      const map = paths(s, cursor, blocked, brush);
      const pos = s.tiles.flatMap((tile, pos) => map[pos] >= 0 && pos !== cursor && distance(pos, anchor) <= 10 ? [pos] : [])
        .sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
      if (pos === undefined) continue;
      for (const step of [cursor, ...route(map, cursor, pos, false)]) {
        s.tiles[step].type = 'path';
        brush.delete(step);
      }
      s.outposts[id] = { pos };
      if (id === 'outlandRuins') {
        s.tiles[pos].type = 'ruins';
        blocked.add(pos);
      }
      cursor = id === 'outlandRuins' ? map[pos] : pos;
    }
  }
  const landmarkPosition = site => site.pos ?? at(site.x, site.y);
  const mapSites = s => [...(s?.landmarkSites ? landmarks.flatMap(area => {
    const pos = s.landmarkSites[area.id];
    return pos === undefined ? [] : [{ ...area, pos }];
  }) : landmarks), ...valleyAreas.flatMap(area => {
    const pos = s?.valleyAreas?.[area.id];
    return pos === undefined ? [] : [{ ...area, pos }];
  }), ...frontierAreas.flatMap(area => {
    const pos = s?.frontierSites?.[area.id];
    return pos === undefined ? [] : [{ ...area, pos }];
  }), ...outlandAreas.flatMap(area => {
    const site = s?.outposts?.[area.id];
    return site ? [{ ...area, pos: site.pos }] : [];
  })];
  function prepareResident(c) {
    Civ.prepare(c);
    Health.migrate(c);
    c.skills ??= {};
    if (!c.skills.research && c.work?.craft !== undefined) c.work.research ??= c.work.craft;
    for (const job of trainedWork) c.skills[job] ??= { level: 1, xp: 0 };
  }
  function expandSave(s) {
    for (const seat of colonies(s)) {
      for (const c of seat.colonists ?? seat.members ?? []) c.habit ??= Life.defaultHabit(seat.seed ?? s.seed,c.id);
      for (const child of seat.children ?? []) prepareChild(seat, child);
      for (const entry of seat.valley?.prisoners ?? []) prepareResident(entry.person);
      for (const entry of seat.valley?.wanderers ?? []) prepareResident(entry.person);
    }
    delete s.fuel;
    prepareIncidents(s);
    prepareThreats(s);
    if (s.result?.won && (s.result.ending === 'thaw' ||
        (!s.result.ending && s.result.survived === WINTER_DAYS)) && living(s).length) {
      s.thawCredit = s.result.embers;
      s.result = null;
      const next = scheduledWeather(modeOf(s), day(s));
      if (next && next !== s.weather) startWeather(s, next);
      note(s, 'Наступила оттепель. Лагерь может остаться в долине.', 'good');
    }
    s.piles ??= [];
    s.stacks ??= [];
    const previousSkillCurve = s.skillCurve ?? 1;
    for (const c of s.colonists) {
      prepareResident(c);
      c.appearance ??= settlerAppearance(s.seed, c.id);
      c.recreation ??= 78;
      if (previousSkillCurve < skillCurveVersion) {
        for (const skill of Object.values(c.skills)) {
          const previousTarget = previousSkillCurve === 2 ? 18 + (skill.level - 1) * 12 : skill.level * 5;
          skill.xp = Math.round(skill.xp * xpTarget(skill.level) / previousTarget);
        }
      }
    }
    for (const animal of s.animals ?? []) if (animal.kind === 'raider') prepareRaider(s, animal);
    s.skillCurve = Math.max(previousSkillCurve, skillCurveVersion);
    const legacy = s.tiles.length === oldW * oldH;
    const priorValley = s.tiles.length === valleyW * valleyH;
    if (legacy || priorValley || s.tiles.length === coreW * coreH) {
      const core = legacy ? expandTerrain(s.seed, s.tiles) : s.tiles;
      s.tiles = growValley(s.seed, core, false, priorValley ? valleyW : coreW, priorValley ? valleyH : coreH);
      const width = legacy ? oldW : priorValley ? valleyW : coreW;
      const convert = pos => legacy ? original(pos % width, Math.floor(pos / width)) : at(pos % width, Math.floor(pos / width));
      if (s.guardPoint !== undefined) s.guardPoint = convert(s.guardPoint);
      for (const post of s.guardPlan?.posts ?? []) post.pos = convert(post.pos);
      if (s.guardPlan?.shelter !== undefined) s.guardPlan.shelter = convert(s.guardPlan.shelter);
      if (s.warmRoom !== undefined) s.warmRoom = convert(s.warmRoom);
      if (s.warmCare) s.warmCare.pos = convert(s.warmCare.pos);
      for (const c of s.colonists) {
        const from = c.from ?? c.pos;
        c.pos = convert(c.pos);
        c.from = convert(from);
        if (c.body?.grave !== undefined) c.body.grave = convert(c.body.grave);
        if (c.patrol !== undefined) c.patrol = convert(c.patrol);
        if (c.task) {
          if (c.task.warmRoom !== undefined) c.task.warmRoom = convert(c.task.warmRoom);
          c.task.pos = convert(c.task.pos);
          c.task.path = c.task.path.map(convert);
          if (c.task.source !== undefined) c.task.source = convert(c.task.source);
          if (c.task.seat !== undefined) c.task.seat = convert(c.task.seat);
          if (c.task.supplyEnd !== undefined) c.task.supplyEnd = convert(c.task.supplyEnd);
          if (c.task.input?.source !== undefined) c.task.input.source = convert(c.task.input.source);
        }
      }
      for (const site of s.trails?.locations ?? []) site.pos = convert(site.pos);
      for (const pile of s.piles) pile.pos = convert(pile.pos);
      for (const stack of s.stacks) stack.pos = convert(stack.pos);
      for (const fire of s.fires ?? []) fire.pos = convert(fire.pos);
      for (const animal of s.animals ?? []) {
        for (const key of ['pos', 'from', 'origin', 'pen', 'waterSource']) {
          if (animal[key] !== undefined) animal[key] = convert(animal[key]);
        }
        if (animal.crossing) animal.crossing.pos = convert(animal.crossing.pos);
      }
      if (s.valleyAreas && !legacy) {
        for (const id of Object.keys(s.valleyAreas)) s.valleyAreas[id] = convert(s.valleyAreas[id]);
      }
      const trip = s.trails?.active;
      if (trip?.path) trip.path = trip.path.map(convert);
      if (legacy) {
        connectEasternTrail(s);
        delete s.valleyAreas;
      }
      if (priorValley && s.frontierSites) {
        for (const id of Object.keys(s.frontierSites)) s.frontierSites[id] = convert(s.frontierSites[id]);
      } else delete s.frontierSites;
      delete s.outposts;
    }
    const camp = campPosition(s), oldFire = s.tiles[camp];
    if (oldFire.type === 'fire') {
      changeTile(s, camp, 'grass');
      if (oldFire.variant === 5) oldFire.variant = 0;
    }
    connectFrontier(s);
    for (const key of Object.keys(materials)) s.stock[key] ??= 0;
    if (s.storageVersion !== 1) {
      const oldPiles = s.piles;
      s.piles = [];
      for (const pile of oldPiles) addPile(s, pile.pos, pile.key, pile.amount, pile.urgent, pile.wear, pile.badMeals);
      s.storageVersion = 1;
    }
    for (const c of s.colonists) if (c.dead && c.hp <= 0 && !c.body && s.tiles[c.pos]) leaveBody(s, c);
    prepareZoneIds(s, 'stockpile');
    prepareZoneIds(s, 'field');
    if (s.meals > 0) addPile(s, campPosition(s), 'meal', s.meals);
    delete s.meals;
    if (!s.animals) {
      addValleyLife(s);
      delete s.frontierWildlife;
      delete s.outlandWildlife;
    }
    // Introduce boars to old worlds once. An empty habitat in a current
    // save is a valid outcome and must survive the next reload.
    if (!s.wildlifeVersion && !s.animals.some(animal => animal.kind === 'boar')) {
      const occupied = new Set([...s.animals.map(animal => animal.pos), ...s.colonists.map(c => c.pos),
        ...(s.trails?.locations ?? []).map(site => site.pos)]);
      const reachable = paths(s, campPosition(s));
      const start = at(20, 15);
      const spots = s.tiles.flatMap((tile, pos) => reachable[pos] >= 0 && bareGround(tile) && !tile.floor &&
        !tile.order && !tile.stockpile && !occupied.has(pos) && distance(pos, campPosition(s)) >= 5 ? [pos] : []);
      const pos = spots.sort((a, b) => distance(a, start) - distance(b, start))[0];
      if (pos !== undefined) s.animals.push({ id: Math.max(-1, ...s.animals.map(animal => animal.id)) + 1,
        kind: 'boar', pos, from: pos, origin: pos });
    }
    s.wildlifeVersion ??= 1;
    if (!s.valleyAreas) addValleyAreas(s);
    if (!s.frontierWildlife) addFrontierWildlife(s);
    connectOutlands(s);
    if (!s.outlandWildlife) addOutlandWildlife(s);
    separateStandingPeople(s, true);
    migrateRoofs(s);
    if (!generatingMaps.has(s)) {
      if (s.valley) prepareFactions(s);
      // Older saves kept storage under blueprints until construction finished.
      for (const seat of colonies(s)) for (const pos of stockpilePositions(seat)) {
        const tile = seat.tiles[pos], plan = blueprint(tile);
        if (tile.reinstallFrom !== undefined || linkedPart(tile) || plan && !buildLayer(plan) && plan !== 'dismantle') {
          displaceStockpile(seat, pos);
        }
      }
    }
  }
  function generateWorld(s) {
    const seed = s.seed;
    const sample = key => valleySample(seed ^ 0x6e83d12a, key, 37);
    const phase = sample(1) * Math.PI * 2;
    const bank = sample(2) < .5 ? -1 : 1;
    const river = Array.from({ length: H }, (_, y) => {
      const x = Math.round(W * (.34 + sample(3) * .3) + 10 * Math.sin(y / 15 + phase) + 3 * Math.sin(y / 7 - phase));
      const width = 2 + Math.floor(valleyNoise(seed ^ 0xa72811, 1, y / 11) * 3);
      return { x, width };
    });
    const campRow = s.scenario === 'wagon' ? 15 + Math.floor(sample(4) * 16) :
      s.scenario === 'orchard' ? 41 + Math.floor(sample(4) * 15) : 17 + Math.floor(sample(4) * 35);
    const mapRow = row => largeMap ? Math.round(row * H / 72) : row;
    const campY = mapRow(campRow);
    const crossing = campY;
    const riverX = river[crossing].x;
    const campX = clamp(riverX + bank * (10 + Math.floor(sample(5) * 8)), 12, W - 13);
    const camp = s.camp = at(campX, campY);
    const styles = ['meadow', 'pinewood', 'upland', 'willow'];
    const habitat = styles[Math.floor(sample(6) * styles.length)];
    const lakes = Array.from({ length: largeMap ? 10 : 3 }, (_, index) => ({
      x: 12 + sample(10 + index * 4) * (W - 24), y: 10 + sample(11 + index * 4) * (H - 20),
      radius: 4 + sample(12 + index * 4) * 5, skew: .62 + sample(13 + index * 4) * .48
    }));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const { x: center, width } = river[y];
      const ridge = valleyNoise(seed ^ 0x782fa163, x / 19, y / 15) * .76 + valleyNoise(seed, x / 6, y / 6) * .24;
      const moisture = valleyNoise(seed ^ 0xa2f6e815, x / 14, y / 17);
      const patch = valleyNoise(seed ^ 0x8fa77e91, x / 5, y / 5);
      const fine = valleySample(seed ^ 0x3d246b9e, x, y);
      const distanceToCamp = Math.hypot(x - campX, y - campY);
      const basin = lakes.some(lake => {
        const dx = (x - lake.x) * lake.skew, dy = y - lake.y, radius = lake.radius + (patch - .5) * 5;
        return dx * dx + dy * dy < radius * radius;
      });
      let biome = ridge > .65 ? 'slate' : moisture > .65 ? 'willow' :
        moisture < .32 ? 'upland' : patch > .44 ? 'pinewood' : 'meadow';
      if (distanceToCamp < 10 + patch * 7) biome = habitat;
      let type = 'grass';
      if (x >= center && x < center + width) { type = y === crossing ? 'bridge' : 'water'; biome = 'willow'; }
      else if (basin && distanceToCamp > 8) {
        type = patch > .29 || fine > .45 ? 'pond' : 'reeds'; biome = 'willow';
      } else if (biome === 'slate' && fine < .42) {
        type = fine < .05 ? (moisture > .52 ? 'copperVein' : 'ironVein') : fine < .14 ? 'boulder' : 'rock';
      } else if (patch * .47 + fine * .53 > ({ pinewood: .43, meadow: .67, upland: .72, willow: .54 })[biome]) type = 'tree';
      else if (fine < (biome === 'willow' ? .085 : .025)) type = 'wildHerbs';
      const shelterSpace = x >= campX - 1 && x <= campX + 3 && y >= campY - 4 && y < campY;
      if ((shelterSpace || distanceToCamp <= 4.6 + patch * .6) && type !== 'water' && type !== 'bridge') type = 'grass';
      s.tiles.push({ type, biome, variant: Math.floor(fine * 6) });
    }
    // Keep the far approach connected even when the river opens directly into a lake.
    let farEnd = bank < 0 ? riverX + river[crossing].width : riverX - 1;
    let dry = 0;
    for (; farEnd > 1 && farEnd < W - 2; farEnd -= bank) {
      const type = s.tiles[at(farEnd, crossing)].type;
      dry = type === 'pond' || type === 'reeds' ? 0 : dry + 1;
      if (dry === 6) break;
    }
    for (let x = Math.min(campX, farEnd); x <= Math.max(campX, farEnd); x++) {
      const tile = s.tiles[at(x, crossing)];
      if (tile.type !== 'bridge' && Math.abs(x - campX) > 4) tile.type = 'path';
    }
    s.tiles[camp].type = 'grass';
    if (s.tiles[camp].variant === 5) s.tiles[camp].variant = 0;

    const protectedCells = new Set();
    const brush = new Set(s.tiles.flatMap((tile, pos) =>
      ['tree', 'rock', 'boulder', 'copperVein', 'ironVein'].includes(tile.type) ? [pos] : []));
    function place(anchor, type, biome, { oppositeBank = false, clearance = 8 } = {}) {
      const previous = paths(s, camp, protectedCells, brush);
      let chosen, entrance, best = Infinity;
      for (let pos = 0; pos < s.tiles.length; pos++) {
        const tile = s.tiles[pos];
        if (tile.site || protectedCells.has(pos) || distance(pos, camp) < clearance || ['water', 'bridge', 'path'].includes(tile.type)) continue;
        if (oppositeBank && (pos % W < river[Math.floor(pos / W)].x) === (bank < 0)) continue;
        const approach = previous[pos] >= 0 ? previous[pos] : neighbors(pos).find(next => previous[next] >= 0);
        if (approach === undefined || approach === pos || tile.type === 'pond' && type !== 'fishing') continue;
        const cost = distance(pos, anchor) + (type === 'fishing' && tile.type !== 'pond' ? 30 : 0) + (tile.biome === biome ? 0 : 4);
        if (cost < best) { best = cost; chosen = pos; entrance = approach; }
      }
      if (chosen === undefined) return undefined;
      for (const step of route(previous, camp, entrance, false)) {
        const tile = s.tiles[step];
        if (distance(step, camp) > 4 && tile.type !== 'bridge' && !tile.site) tile.type = 'path';
      }
      Object.assign(s.tiles[chosen], { type, biome });
      brush.delete(chosen);
      if (!legacyWalkable.has(s.tiles[chosen].type)) protectedCells.add(chosen);
      // Passable sites may be crossed, but must keep their tile and be used only once.
      s.tiles[chosen].site = true;
      return chosen;
    }
    const side = (y, offset) => at(clamp(river[y].x + bank * offset, 5, W - 6), y);
    const spread = (key, min, length) => min + Math.floor(sample(key) * length);
    const region = (key, min, length) => mapRow(spread(key, min, length));
    s.landmarkSites = {
      meadow: place(side(region(24, 8, 55), 14), 'wildHerbs', 'meadow'),
      rocks: place(side(region(25, 7, 56), 24), 'boulder', 'slate'),
      ruin: place(side(clamp(campY + spread(26, -12, 25), 5, H - 6), -13), 'ruins', 'heath'),
      pond: place(side(region(27, 8, 54), 17), 'fishing', 'marsh')
    };
    s.valleyAreas = {
      grove: place(side(region(28, 9, 52), 21), 'tree', 'birch'),
      mill: place(side(region(29, 10, 50), -23), 'oldMill', 'amber'),
      spring: place(side(region(30, 6, 58), 18), 'spring', 'springbank')
    };
    s.frontierSites = {
      highpass: place(side(region(31, 5, 22), -27), 'ironVein', 'slate'),
      willow: place(side(region(32, 41, 25), -20), 'fishing', 'willow'),
      pinefen: place(side(region(33, 37, 26), 26), 'copperVein', 'pinewood')
    };
    s.outposts = {};
    for (const [id, y, offset, type] of [['wolfRun', region(34, 5, 23), -31, 'grass'],
      ['watchDen', region(35, 43, 23), 31, 'grass'], ['outlandRuins', region(36, 28, 25), -33, 'ruins']]) {
      const pos = place(side(y, offset), type, 'upland', { clearance: 23 });
      if (pos !== undefined) s.outposts[id] = { pos };
    }
    const destinations = [['landing', side(crossing, -6), 'willow'],
      ['grove', side(clamp(campY + spread(37, 12, 8) * (campY > H / 2 ? -1 : 1), 6, H - 7), 20), 'pinewood'],
      ['ridge', side(region(38, 12, 48), largeMap ? 37 : 25), 'slate']];
    s.trails = { locations: destinations.flatMap(([id, anchor, biome]) => {
      const pos = place(anchor, 'grass', biome, { oppositeBank: id === 'landing' });
      return pos === undefined ? [] : [{ id, pos }];
    }), active: null, completed: [] };
    if (s.scenario !== 'pioneers') starterCrop(s, camp + W + 2, 16);
    if (s.scenario === 'orchard') starterCrop(s, camp + 2 * W + 2, 24);
    const forage = [camp - W - 2, camp + 2 * W - 2, camp + W + 3];
    for (const pos of forage) s.tiles[pos].variant = 5;
    const woodSide = campX > riverX ? 1 : -1;
    for (let y = -4; y <= 4; y += 2) {
      const pos = camp + y * W + woodSide * 6;
      if (!s.tiles[pos].site && ['grass', 'wildHerbs'].includes(s.tiles[pos].type)) s.tiles[pos].type = 'tree';
    }
    const reachable = paths(s, camp);
    const used = new Set();
    s.animals = [['rabbit', 6], ['rabbit', -7], ['deer', 12], ['deer', -15], ['goat', 16], ['boar', -12]].flatMap(([kind, dy]) => {
      const anchor = camp + dy * W + woodSide * 7;
      let best, distanceToAnchor = Infinity;
      for (let pos = 0; pos < s.tiles.length; pos++) {
        if (reachable[pos] < 0 || distance(pos, camp) < 6 || !bareGround(s.tiles[pos]) || s.tiles[pos].site || used.has(pos)) continue;
        const score = distance(pos, anchor);
        if (score < distanceToAnchor) { best = pos; distanceToAnchor = score; }
      }
      if (best === undefined) return [];
      used.add(best);
      return [{ id: used.size - 1, kind, pos: best, from: best, origin: best }];
    });
    for (const tile of s.tiles) delete tile.site;
  }
  function create(seed, meta = emptyMeta(), options = {}) {
    const wantedMode = Object.hasOwn(modes, options.mode) ? options.mode : 'valley';
    const mode = modes[wantedMode].unlock && !meta.unlocked.includes(modes[wantedMode].unlock) ? 'valley' : wantedMode;
    const scenario = options.scenario === 'pioneers' ? 'pioneers' :
      Object.hasOwn(layouts, options.scenario) && meta.unlocked.includes(options.scenario) ? options.scenario : 'standard';
    const s = { version: 1, roofVersion: 1, skillCurve: skillCurveVersion, seed: seed >>> 0, rng: seed >>> 0, tick: 0, cropClock: 0, color: teamColors[0],
      stock: { wood: 18, food: 16, meds: 2 },
      tiles: [], colonists: [], log: [], offers: [], bonds: {}, event: null, result: null,
      mode, scenario, profession: 'build', focus: 'balanced', rations: 'full', weather: 'clear', signal: null,
      pause: true, speed: 1, unlocked: [...meta.unlocked] };
    if (options.eraProgression === true) s.eraProgression = true;
    generatingMaps.add(s);
    if (options.mapVersion !== 1) {
      s.mapVersion = largeMap ? 3 : 2;
      generateWorld(s);
    } else {
      generateLegacyWorld(s);
    }
    if (scenario === 'pioneers') {
      s.kit = Object.hasOwn(pioneerKits, options.kit) ? options.kit : 'balanced';
      s.stock = { ...pioneerKits[s.kit].stock };
    } else if (scenario === 'wagon') s.stock = { wood: 28, food: 10, meds: 4 };
    else if (scenario === 'orchard') s.stock = { wood: 11, food: 24, meds: 2 };
    s.stock.food += modes[mode].food;
    const professions = { medic: 3, scout: 4 };
    const third = Object.hasOwn(professions, options.profession) && meta.unlocked.includes(options.profession) ? professions[options.profession] : null;
    if (third !== null) s.profession = options.profession;
    const camp = campPosition(s);
    [0, 1, third ?? 2].forEach((index, i) => {
      s.colonists.push(colonist(s.seed, index, i === 0 ? camp - 1 : camp + i * W));
    });
    prepareTrails(s);
    expandSave(s);
    if (scenario === 'pioneers') placeStarterSupplies(s);
    if (Array.isArray(options.colonySlots)) {
      s.colonySlots = factionNames.map((_, index) => options.colonySlots[index] === 'bot' ? 'bot' : 'open');
    }
    if (options.worldFactions ?? (largeMap || options.colonyCount !== undefined || !!s.colonySlots)) prepareFactions(s, options.colonyCount);
    generatingMaps.delete(s);
    const arrivals = {
      standard: 'Трое путников остановились в долине.',
      pioneers: 'Трое путников сложили припасы на поляне. Найдите место для укрытия, склада и посевов.',
      wagon: 'Следы колёс привели путников к брошенному обозу у северной переправы.',
      orchard: 'У южной переправы путники нашли оставленные грядки и запас семян.'
    };
    note(s, arrivals[scenario], 'story');
    return s;
  }
  function starterCrop(s, pos, ticks) {
    const tile = s.tiles[pos];
    tile.type = 'plot';
    plantCrop(s, tile, ticks);
  }
  function generateLegacyWorld(s) {
    const { scenario } = s;
    const { river, crossing } = layouts[scenario === 'pioneers' ? 'standard' : scenario];
    for (let y = 0; y < oldH; y++) {
      for (let x = 0; x < oldW; x++) {
        const d = Math.hypot((x - 8.5) * .87, y - 7);
        const roll = random(s);
        const tile = { type: 'grass', variant: Math.floor(random(s) * 6) };
        const crossingLane = crossing !== 7 && ((y === crossing && x <= 6) ||
          (x === 6 && y >= Math.min(crossing, 7) && y <= Math.max(crossing, 7)));
        if (x === river[y] || x === river[y] - 1) tile.type = y === crossing ? 'bridge' : 'water';
        else if ((y === 7 && x < 13) || (x === 9 && y >= 7 && y < 12) || crossingLane) tile.type = 'path';
        else if (d > 3.7 && roll < Math.min(.78, .32 + d * .045)) tile.type = 'tree';
        else if (d > 4 && roll > .95) tile.type = 'rock';
        s.tiles.push(tile);
      }
    }
    s.tiles = growValley(s.seed, expandTerrain(s.seed, s.tiles), true);
    for (let x = 18; x < 23; x++) s.tiles[at(x, 12)].type = 'path';
    for (let y = 8; y <= 11; y++) for (let x = 17; x <= 22; x++) {
      if (s.tiles[at(x, y)].type === 'grass') s.tiles[at(x, y)].biome = 'meadow';
    }
    Object.assign(s.tiles[home], { type: 'grass', variant: 0 });
    for (let y = -4; y < 0; y++) for (let x = -1; x <= 3; x++) {
      const tile = s.tiles[home + y * W + x];
      if (['tree', 'rock'].includes(tile.type)) tile.type = 'grass';
    }
    if (scenario !== 'pioneers') starterCrop(s, starterPlot, 16);
    if (scenario === 'orchard') starterCrop(s, original(11, 8), 24);
  }
  const valleyNames = ['Алёна', 'Назар', 'Мира', 'Клим', 'Тася', 'Федот', 'Лада', 'Степан', 'Веста', 'Матвей', 'Дарья', 'Аким'];
  const valleySurnames = ['Вереск', 'Ветлуга', 'Корень', 'Рябина', 'Кречет', 'Зорька', 'Роса', 'Кора'];
  function colonist(seed, id, pos) {
    const [name, job, trait, color, bio] = people[id] ?? [
      valleyNames[id % valleyNames.length] + ' ' + valleySurnames[Math.floor(id / valleyNames.length) % valleySurnames.length],
      Object.keys(founders)[id % Object.keys(founders).length], people[id % people.length][2],
      people[id % people.length][3], 'Вырос в поселении Янтарной долины.'
    ];
    const skills = Object.fromEntries(trainedWork.map(key => [key, { level: 1, xp: 0 }]));
    return { id, name, job, trait, habit:Life.defaultHabit(seed,id), color, bio, appearance: settlerAppearance(seed, id), pos, from: pos, hp: 100, mood: 78, energy: 96, recreation: 78,
      generation: 1, history: [], hunger: 0, sick: 0, dead: false, task: null, skills, perks: [] };
  }
  // Keep the text as it was at the time. Links store only local subject IDs,
  // never a living object, a route or an animal's last known coordinates.
  function note(s, text, kind = 'story', scope = 'camp', focus) {
    const entry = { tick: s.tick, text, kind, scope };
    if (focus) entry.focus = Object.fromEntries(Object.entries(focus).filter(([,value]) => value!=null));
    s.log.unshift(entry);
    s.log.length = Math.min(s.log.length, 84);
    return entry;
  }
  const effects = new WeakMap();
  const workThisTick = new WeakMap();
  const workActivity = s => s.networkActivity ?? workThisTick.get(s) ?? [];
  // Keep the visual handoff for one tick, including after the task or pile is gone.
  function transferCargo(s, c, pos, lift, item, location) {
    if (!item.amount || isBody(item.key)) return;
    workThisTick.get(s)?.push({ actor:c.id, origin:c.pos, pos, job:lift ? 'haul' : 'deliver',
      transfer:location, item:{ key:item.key, amount:item.amount } });
  }
  function effect(s, pos, kind, label, also, actor, details) {
    if (!effects.has(s)) effects.set(s, []);
    const pending = effects.get(s);
    pending.push({ pos, kind, label, also, actor, ...details });
    if (pending.length > 32) pending.shift();
  }
  function perkEffect(s, person, id, pos, kind, label, also, actor) {
    effect(s, pos, kind, label, also, actor, id ? ability(person, id) : undefined);
  }
  function takeEffects(s) {
    const pending = effects.get(s) ?? [];
    effects.delete(s);
    return pending;
  }
  function animalHit(s, hunter, animal, label, defeated, details) {
    const fallen = defeated ? { kind: animal.kind, facing: animal.facing ?? 1,
      ...(animal.kind === 'raider' ? { appearance:animal.appearance } : {}) } : undefined;
    effect(s, animal.pos, 'meleeHit', label, [hunter.pos], animal.id, { attacker: hunter.id, fallen, ...details });
  }
  const adjacentCells = Array.from({ length: W * H }, (_, pos) => {
    const x = pos % W, y = Math.floor(pos / W);
    return [x > 0 ? pos - 1 : -1, x < W - 1 ? pos + 1 : -1, y > 0 ? pos - W : -1, y < H - 1 ? pos + W : -1].filter(i => i >= 0);
  });
  const neighbors = pos => adjacentCells[pos];
  const legacyWalkable = new Set([...furniture, 'furniturePart', 'grass', 'bridge', 'platform', 'path', 'plot', 'field', 'herbs', 'stump',
    'reeds', 'wildHerbs', 'clearedRuin', 'spring', 'oldMill', 'clearedMill']);
  const crossingCosts = new Map([
    ...['tree', 'boulder', 'ruins'].map(type => [type, 4]),
    ...[...productionBuildings, 'buildingPart', 'kitchenPart', 'furniturePart', 'bed', 'hospitalBed',
      'table', 'bench', 'shelf', 'cistern', 'oldMill', 'heater', 'cooler', ...Life.amenities, ...Object.keys(powerBuildings)].map(type => [type, 3]),
    ['barricade', 2]
  ]);
  function tileTravelCost(tile, tiles) {
    if (tile?.type === 'furniturePart' && tiles?.[tile.partOf]?.type === 'sleepSpot') return 1;
    if (berryBush(tile)) return 3;
    return crossingCosts.get(tile?.type) ?? Number(legacyWalkable.has(tile?.type));
  }
  const passable = tile => tileTravelCost(tile) > 0;
  const standable = (tile, tiles) => tileTravelCost(tile, tiles) === 1;
  const stepCost = (from, to) => from > 1 ? 1 : to;
  const travelCost = (s, from, to) => stepCost(tileTravelCost(s.tiles[from], s.tiles), tileTravelCost(s.tiles[to], s.tiles));
  const penBoundary = new Set([...walls, 'fence', 'water', 'pond', 'rock', 'copperVein', 'ironVein']);
  const openEntrance = tile => entrances.includes(tile.type) && tile.doorOpen && (tile.doorHold || tile.raidOpenUntil !== undefined);
  const doorSwing = .26;
  function setDoorHold(s, pos, hold) {
    const tile = s.tiles[pos];
    if (s.result || !availableTo(s, pos) || !entrances.includes(tile?.type) || tile.order === 'dismantle') return false;
    if (hold) tile.doorHold = true;
    else delete tile.doorHold;
    invalidatePens(s);
    return true;
  }
  function doorAmount(s, pos, blend, reduced = false) {
    const tile = s.tiles[pos];
    if (tile.doorChangedAt !== s.tick || reduced) return Number(!!tile.doorOpen);
    const progress = Math.min(1, blend / doorSwing);
    return tile.doorOpen ? progress : 1 - progress;
  }
  function settlerStride(s, person, blend) {
    const tile = s.tiles[person.pos];
    return person.from !== person.pos && entrances.includes(tile.type) && tile.doorOpen && tile.doorChangedAt === s.tick ?
      Math.max(0, (blend - doorSwing) / (1 - doorSwing)) : blend;
  }
  const walkTiming = new WeakMap();
  const motionFrames = new WeakMap();
  // Keep the visual stride on confirmed ground. Its buffer only needs to cover the
  // largest fractional remainder that this pace can leave between logical steps.
  function walkBuffer(rate, credit) {
    const units = 10000;
    let quantum = units, remainder = Math.round(rate * units) % units;
    if (!remainder) return 0;
    while (remainder) [quantum, remainder] = [remainder, quantum % remainder];
    return (units - quantum + Math.round(credit * units) % quantum) / units;
  }
  function motionCells(person) {
    const start = person.from ?? person.pos;
    const via = person.stepVia ?? [];
    return start === person.pos && !via.length ? [start] : [start, ...via, person.pos];
  }
  function restingInBed(s, person) {
    if (!sleepFurniture(s.tiles[person.pos]?.type) || person.casualty || person.defense) return false;
    if (person.outing?.kind === 'sleep') return person.outing.pos === person.pos && !Generations.infant(person);
    const task = person.task;
    return task?.pos === person.pos && !task.path?.length && !task.atFire && task.warmRoom == null &&
      task.fireside == null && (task.job==='rest' || task.job==='convalesce' || task.job==='shelter' && task.asleep);
  }
  function recordSettlerMotion(s, person) {
    const cells = motionCells(person);
    const previous = motionFrames.get(person);
    const continuous = previous?.tick === s.tick - 1 && previous.cells.at(-1) === cells[0];
    const tail = continuous && previous.end < previous.cells.length - 1;
    const start = tail ? previous.end - (previous.cells.length - 2) : 0;
    if (tail) cells.unshift(previous.cells.at(-2));
    const timing = walkTiming.get(person);
    const paced = timing?.tick === s.tick && timing.pos === person.pos && timing.via === person.stepVia?.length &&
      timing.next !== undefined && ![person.from, person.pos, timing.next].some(pos => entrances.includes(s.tiles[pos]?.type));
    const buffer = paced ? Math.max(0, walkBuffer(timing.rate, person.moveCredit) - person.moveCredit) : 0;
    const end = Math.max(start, cells.length - 1 - buffer);
    const firstFacing = continuous ? previous.lastFacing : settlerFacing(person);
    const phase = continuous ? previous.phase + previous.end - previous.start : 0;
    let lastFacing = firstFacing;
    for (let i = Math.floor(start); i < Math.ceil(end); i++) {
      lastFacing = Math.sign(cells[i + 1] % W - cells[i] % W) || lastFacing;
    }
    motionFrames.set(person, { tick: s.tick, cells, start, end, phase: phase % 1, firstFacing, lastFacing });
  }
  function settlerMotion(s, person, blend) {
    // Plant both feet before the first stride, including in the position
    // used for selection and camera tracking. Keep the same end of the walk.
    let rise;
    if (person.wakeFacing && sleepFurniture(s.tiles[person.from]?.type)) {
      const duration = person.from === person.pos ? .94 : .39;
      if (blend < duration) rise = blend / duration;
      blend = Math.max(0, (blend-duration)/(1-duration));
    }
    // A brief outdoor stop fits inside the same half hour as a short walk.
    if (person.lastRelief?.quick && person.lastRelief.tick===s.tick)
      blend=Math.max(0,(blend-.4)/.6);
    const recorded = motionFrames.get(person);
    const frame = recorded?.tick === s.tick && recorded.cells.at(-1) === person.pos ? recorded : null;
    const cells = frame?.cells ?? motionCells(person);
    const start = frame?.start ?? 0, end = frame?.end ?? cells.length - 1;
    const progress = start + (end - start) * settlerStride(s, person, blend);
    const segment = Math.min(Math.max(0, cells.length - 2), Math.floor(progress));
    const fraction = progress - segment, from = cells[segment], to = cells[segment + 1] ?? from;
    let facing = frame?.firstFacing ?? settlerFacing(person);
    for (let i = Math.floor(start); i <= segment && i + 1 < cells.length; i++) {
      facing = Math.sign(cells[i + 1] % W - cells[i] % W) || facing;
    }
    return {
      point: [from % W + (to % W - from % W) * fraction,
        Math.floor(from / W) + (Math.floor(to / W) - Math.floor(from / W)) * fraction],
      moving: end > start && blend < 1, arrived: progress >= cells.length - 1, rise,
      phase: (frame?.phase ?? 0) + progress - start, facing, cells, segment
    };
  }
  function settlerPoint(s, person, blend) {
    return settlerMotion(s, person, blend).point;
  }
  // Track live actor references across colonies. Earlier moves in this same
  // tick are visible to later walkers, including a second step from a speed bonus.
  const fighting = c => !!(c.defense || c.combatFocus != null || c.task?.job === 'engage' ||
    c.task?.job === 'hunt' && distance(c.pos, c.task.pos) <= 2);
  const onMapAnimal = a => !a.defeated && a.returnAt === undefined;
  const combatAnimal = a => a.threat || a.kind === 'wolf' || a.order === 'hunt';
  function occupiedInCombat(s, actor, pos) {
    const field = runtime.get(s)?.field;
    if (!field) return false;
    const strict = fighting(actor) || field.danger.has(pos) || field.danger.has(actor.pos);
    return field.people.some(c => c !== actor && !c.dead && !c.casualty && c.pos === pos && (strict || fighting(c))) ||
      field.animals.some(a => a.pos === pos && onMapAnimal(a) && (strict || combatAnimal(a)));
  }
  function battlefield(s, people) {
    const animals = s.animals.filter(onMapAnimal);
    const danger = new Set();
    for (const a of animals) if (combatAnimal(a)) {
      danger.add(a.pos);
      for (const cell of neighbors(a.pos)) danger.add(cell);
    }
    for (const c of people) if ((fighting(c) || c.drafted || c.task?.job === 'guard') &&
        animals.some(a => combatAnimal(a) && distance(c.pos, a.pos) <= slingRange)) danger.add(c.pos);
    return { people, animals, danger };
  }

  // Repair a shared starting cell (old saves or a change from work to combat).
  // Carried patients move as part of the carrier and have no independent footprint.
  function separateFighters(s, field) {
    const { people, animals, danger } = field;
    const actors = [...animals, ...people.filter(c => !c.dead && !c.casualty)];
    const occupied = new Set(actors.map(a => a.pos));
    if (occupied.size === actors.length) return;
    const owners = new Map();
    for (const actor of actors) {
      const first = owners.get(actor.pos);
      if (!first) { owners.set(actor.pos, actor); continue; }
      if (!danger.has(actor.pos) && !fighting(actor) && !fighting(first)) continue; // Civilian transit is still shared.
      const path = freeStandingPath(s, actor.pos, occupied);
      if (!path) continue;
      const end = path.at(-1), task = actor.task;
      if (task?.path?.length) {
        const previous = [actor.pos, ...path.slice(0, -1)].reverse();
        task.path.unshift(...previous);
      }
      actor.pos = actor.from = end;
      delete actor.stepVia;
      occupied.add(end);
    }
  }

  // Rejoin a short section of the original path, or take an open side of a
  // moving target. A unit with no room to pass waits without losing its order.
  function bypassFighter(s, person, path, allows) {
    const task = person.task;
    const target = task?.job === 'engage' || task?.job === 'hunt' ? task.pos : null;
    const waypoint = task?.job === 'move' ? path.indexOf(task.waypoints?.[0]) : -1;
    const length = Math.min(12, waypoint < 0 ? path.length : waypoint + 1);
    const exits = new Map();
    for (let i = 1; i < length; i++) exits.set(path[i], i + 1);
    if (target != null && distance(person.pos, target) <= 8) {
      for (const pos of neighbors(target)) if (standable(s.tiles[pos], s.tiles)) exits.set(pos, path.length);
    }
    if (!exits.size) return false;
    const queue = [person.pos], parent = new Map([[person.pos, null]]);
    for (let i = 0; i < queue.length && i < 180; i++) {
      for (const next of neighbors(queue[i])) {
        if (parent.has(next) || !allows(next) || occupiedInCombat(s, person, next)) continue;
        parent.set(next, queue[i]);
        if (exits.has(next)) {
          const leg = [];
          for (let p = next; p !== person.pos; p = parent.get(p)) leg.push(p);
          path.splice(0, exits.get(next), ...leg.reverse());
          return true;
        }
        queue.push(next);
      }
    }
    return false;
  }
  function takeStep(person, path) {
    if (person.pos !== person.from || person.stepVia?.length) (person.stepVia ??= []).push(person.pos);
    person.pos = path.shift();
  }
  const movementFactor = person => (person.bondage ? .65 : 1) * Health.pace(person);
  function movementCredit(person, next) {
    const saved = person.moveCredit ?? 0;
    return person.slowStep === next ? saved : saved % 1;
  }
  function walkSteps(s, person, path, allows = pos => passable(s.tiles[pos]), fixedRate) {
    if (movementPaused(s,person)) return;
    const hauling = person.task?.job === 'haul' || person.task?.job === 'deliver';
    const stride = (hauling || person.task?.score!=null) && rested(s,person) ? 4/3 : 1;
    const rate = (fixedRate ?? tempo(s, 'move') * (hauling ? tempo(s, 'haul') : 1) * stride) * movementFactor(person);
    let credit = movementCredit(person, path[0]) + rate;
    let blocked;
    const whole = Math.round(credit);
    if (Math.abs(credit - whole) < 1e-10) credit = whole;
    while (credit >= 1 && path.length && allows(path[0])) {
      if (person.task?.job === 'move' && path.length === 1 && workCellTaken(s, person, path[0])) {
        const [alternative] = movementDestinations(s, [person], path[0], false);
        person.task.pos = alternative?.end ?? person.pos;
        person.task.waypoints = [person.task.pos];
        path.splice(0, 1, ...(alternative?.path ?? []));
        if (!path.length) break;
      }
      let passing;
      if (occupiedInCombat(s, person, path[0])) {
        const offer = runtime.get(s).passing?.get(path[0]);
        if (offer?.walker === person && offer.exit === person.pos && offer.raider.pos === path[0] &&
            !offer.raider.defeated && canPassRetreat(person)) passing = offer;
        else if (!bypassFighter(s, person, path, allows)) {
          if (person.pos === person.from && credit >= travelCost(s,person.pos,path[0])) blocked = path[0];
          break;
        }
      }
      const doorway = entrances.includes(s.tiles[person.pos].type) || entrances.includes(s.tiles[path[0]].type);
      if (doorway && person.pos !== person.from) break;
      const cost = travelCost(s, person.pos, path[0]);
      if (credit < cost) break;
      if (passing) {
        runtime.get(s).passing.delete(path[0]);
        stepOutOfRaid(s, passing.raider, passing.path);
        const danger = runtime.get(s).field.danger;
        for (const pos of neighbors(person.pos)) danger.add(pos);
      }
      if (doorway && (rainy(s) || person.wetDoor !== undefined)) trackMud(s,person,path[0]);
      takeStep(person, path);
      credit -= cost;
      if (doorway) break;
    }
    const next = path[0];
    const nextCost = next !== undefined && allows(next) ? travelCost(s, person.pos, next) : 1;
    person.moveCredit = nextCost > 1 ? Math.min(credit, nextCost) : credit % 1;
    if (nextCost > 1) person.slowStep = next;
    else delete person.slowStep;
    walkTiming.set(person, { tick: s.tick, rate, pos: person.pos, via: person.stepVia?.length, blocked,
      next: nextCost === 1 && next !== undefined && allows(next) && !occupiedInCombat(s, person, next) ? next : undefined });
  }
  function campGround(s) {
    const camp = campPosition(s);
    return [camp, ...neighbors(camp)].find(pos => standable(s.tiles[pos], s.tiles)) ?? campCrew(s)[0]?.pos ?? camp;
  }
  const runtime = new WeakMap();
  const generatingMaps = new WeakSet();
  // A sealed but walkable work cell can make every worker search the
  // whole valley. Label connected ground only after the first long search,
  // and share the answer until a tile opens or closes. Terrain costs still
  // belong to the weighted search, including its original tie breaking.
  function travelRegions(open) {
    const region = new Int32Array(open.length);
    const queue = new Int32Array(open.length);
    let id = 0;
    for (let start=0; start<open.length; start++) {
      if (!open[start] || region[start]) continue;
      region[start] = ++id;
      queue[0] = start;
      let end = 1;
      for (let i=0; i<end; i++) {
        for (const cell of neighbors(queue[i])) {
          if (!open[cell] || region[cell]) continue;
          region[cell] = id;
          queue[end++] = cell;
        }
      }
    }
    return region;
  }
  function paths(s, start, blocked = -1, clearing, nav = runtime.get(s)?.nav, maxSteps = Infinity) {
    const cache = blocked === -1 && !clearing && maxSteps === Infinity ? nav?.fields : null;
    if (cache?.has(start)) {
      const field = cache.get(start);
      cache.delete(start);
      cache.set(start, field);
      return field;
    }
    // A compact field maps nearby cell numbers to small typed-array slots. If
    // two visited cells ever share a slot, switch to map-sized storage. Each
    // field keeps its queue and parents, preserving weighted path tie order.
    // A threat can move next tick. Keep hazard detours out of the shared cache.
    const lazyDetour = largeMap && nav && blocked instanceof Set && !clearing && maxSteps === Infinity;
    const lazy = largeMap && (!!cache || lazyDetour) && !generatingMaps.has(s);
    const capacity = lazy ? 2048 : W * H;
    let previous = new Int32Array(capacity).fill(-1);
    let steps = new Uint16Array(capacity);
    const blockedCells = blocked instanceof Set ? blocked : null;
    let mask = lazy ? capacity - 1 : -1; // -1 preserves the full cell index.
    let slots = lazy ? new Int32Array(capacity).fill(-1) : null;
    if (lazy) slots[start & mask] = start;
    previous[start & mask] = start;
    // Keep brush-clearing routes used by existing map codes independent of how units move.
    if (generatingMaps.has(s)) {
      previous.steps = previous.costs = steps;
      const queue = [start];
      for (let i = 0; i < queue.length; i++) {
        const cell = queue[i];
        for (const near of neighbors(cell)) {
          if (previous[near] >= 0 || (blockedCells ? blockedCells.has(near) : near === blocked) ||
              !(legacyWalkable.has(s.tiles[near].type) || clearing?.has(near))) continue;
          previous[near] = cell;
          steps[near] = steps[cell] + 1;
          queue.push(near);
        }
      }
      return previous;
    }
    const open = nav?.open ?? Uint8Array.from(s.tiles, tile => tileTravelCost(tile, s.tiles));
    let costs = new Int32Array(capacity);
    let visited = 1;
    function slot(cell) {
      if (!slots) return cell;
      const i = cell & mask;
      return slots[i] === cell ? i : -1;
    }
    function expandField() {
      const parents = new Int32Array(W * H).fill(-1);
      const lengths = new Uint16Array(W * H);
      const weights = new Int32Array(W * H);
      for (let i = 0; i < slots.length; i++) {
        const cell = slots[i];
        if (cell < 0) continue;
        parents[cell] = previous[i];
        lengths[cell] = steps[i];
        weights[cell] = costs[i];
      }
      previous = parents;
      steps = lengths;
      costs = weights;
      mask = -1;
      slots = null;
    }
    const queue = travelQueue(start);
    // Resume the same queue on demand, even across a switch to full storage.
    let exhausted = false;
    function reach(goal) {
      if (exhausted || goal !== undefined && (!open[goal] && !clearing?.has(goal) || blockedCells?.has(goal))) return;
      if (goal !== undefined && lazy && nav.regions && open[start] && nav.regions[start] !== nav.regions[goal]) return;
      while (goal === undefined || !(previous[slot(goal)] >= 0) || costs[goal & mask] > queue.cost) {
        if (visited > 1024 && lazy && !nav.regions && open[start] && goal !== undefined) {
          nav.regions = travelRegions(open);
          if (nav.regions[start] !== nav.regions[goal]) return;
        }
        const cell = queue.take();
        if (cell === undefined) { exhausted = true; break; }
        const weight = queue.cost;
        if (costs[cell & mask] !== weight || weight >= maxSteps) continue;
        const nextStep = steps[cell & mask] + 1, ground = open[cell];
        for (const near of neighbors(cell)) {
          if (blockedCells ? blockedCells.has(near) : near === blocked) continue;
          const terrain = open[near];
          const cost = terrain ? stepCost(ground, terrain) : clearing?.has(near) ? 1 : 0;
          if (!cost) continue;
          const total = weight + cost;
          if (total > maxSteps) continue;
          let index = near & mask;
          if (slots && slots[index] !== near) {
            if (slots[index] >= 0) {
              expandField();
              index = near;
            } else slots[index] = near;
          }
          if (previous[index] >= 0 && costs[index] <= total) continue;
          visited++;
          previous[index] = cell;
          costs[index] = total;
          steps[index] = nextStep;
          queue.add(near, total);
        }
      }
    }
    if (!lazy) {
      reach();
      previous.steps = steps;
      previous.costs = costs;
      previous.travel = open;
    }
    // Expose map coordinates to callers, including after the field grows.
    const field = !lazy ? previous : new Proxy({
      steps: new Proxy({}, { get: (_, key) => steps[slot(Number(key))] }),
      costs: new Proxy({}, { get: (_, key) => costs[slot(Number(key))] }),
      travel: open,
      connected(goal) {
        // Connectivity is sufficient for spare shelf space, never for a detour.
        if (cache && nav.regions && open[start]) return nav.regions[start] === nav.regions[goal];
        reach(goal);
        return previous[slot(goal)] >= 0;
      },
      costAt(goal) {
        reach(goal);
        const index = slot(goal);
        return previous[index] >= 0 ? costs[index] : Infinity;
      }
    }, {
      get(target, key) {
        if (typeof key === 'string' && key >= 0) {
          const goal = Number(key);
          reach(goal);
          return previous[slot(goal)] ?? -1;
        }
        return target[key];
      }
    });
    if (cache) {
      if (cache.size >= (largeMap ? 24 : 12)) cache.delete(cache.keys().next().value);
      cache.set(start, field);
    }
    return field;
  }
  // The largest step costs four. Five buckets keep the pending costs distinct.
  function travelQueue(start) {
    const buckets = [[start], [], [], [], []];
    let remaining = 1, cost = 0, index = 0;
    return {
      get cost() { return cost; },
      add(pos, priority) { buckets[priority % buckets.length].push(pos); remaining++; },
      take() {
        if (!remaining) return undefined;
        while (index === buckets[cost % buckets.length].length) {
          buckets[cost % buckets.length].length = 0;
          cost++;
          index = 0;
        }
        remaining--;
        return buckets[cost % buckets.length][index++];
      }
    };
  }
  const clusterSize = 12, clusterColumns = Math.ceil(W / clusterSize);
  const clustersByCell = Int16Array.from({ length: W * H }, (_, pos) =>
    Math.floor(Math.floor(pos / W) / clusterSize) * clusterColumns + Math.floor((pos % W) / clusterSize));
  const navigation = new WeakMap();
  // An index built as the town grows records insertion order. Loading the
  // same tiles rebuilds it in map order. Resolve ties in map order in both
  // cases, caching the sorted view until membership changes.
  const positionLists = new WeakMap();
  function mapOrder(cells) {
    if (!cells?.size) return [];
    let list = positionLists.get(cells);
    if (!list) {
      list = [...cells].sort((a,b) => a-b);
      positionLists.set(cells,list);
    }
    return list;
  }
  function indexCell(cells, pos, present) {
    if (cells.has(pos) === present) return;
    if (present) cells.add(pos);
    else cells.delete(pos);
    positionLists.delete(cells);
  }
  function addByType(nav, type, pos) {
    if (!nav.byType.has(type)) nav.byType.set(type, new Set());
    indexCell(nav.byType.get(type), pos, true);
  }
  // A free natural site can be claimed by any colony. Structures, jobs and zones have one owner.
  const colonyId = s => s.colonyId ?? -1;
  const worldOf = s => s.world ?? s;
  const colonies = s => [worldOf(s), ...(worldOf(s).valley?.groups ?? []).filter(g => !g.disbanded)];
  const ownerOf = (s, pos) => {
    const t = s.tiles[buildingAnchor(s, pos)];
    if (!t) return null;
    return t.colony ?? (t.order || t.stockpile || t.floor || t.type === 'plot' ||
      Object.hasOwn(builds, t.type) || t.type === 'damagedHut' ? -1 : null);
  };
  function availableTo(s, pos) {
    const owner = ownerOf(s, pos);
    return owner === null || owner === colonyId(s);
  }
  function claim(s, pos) {
    if (s.world) s.tiles[pos].colony = s.colonyId;
  }
  function releaseGround(s, pos) {
    const tile = s.tiles[pos];
    if (!tile.order && tile.reinstallFrom === undefined && !s.layerQueue?.[pos]?.length && !tile.stockpile && !tile.floor && !linkedPart(tile) && !s.roofs?.[pos] &&
        !Object.hasOwn(builds, tile.type) && !crops.includes(tile.type)) delete tile.colony;
  }
  function tilePositions(s, type) {
    const all = largeMap ? mapOrder(navigationGrid(s).byType.get(type)) :
      s.tiles.flatMap((tile, pos) => tile.type === type ? [pos] : []);
    if ((!s.world && !s.valley?.groups.length) || type === 'stump') return all;
    return all.filter(pos => availableTo(s, pos));
  }
  const orderedPositions = s => largeMap ? mapOrder(navigationGrid(s).orders).filter(pos => availableTo(s, pos)) :
    s.tiles.flatMap((tile, pos) => tile.order && availableTo(s, pos) ? [pos] : []);
  function invalidateCluster(nav, pos) {
    nav.clusters.delete(clustersByCell[pos]);
    for (const near of neighbors(pos)) nav.clusters.delete(clustersByCell[near]);
  }
  function navigationGrid(s, refresh = false) {
    if (s.world) {
      const shared = navigationGrid(s.world, refresh);
      navigation.set(s, shared);
      return shared;
    }
    let nav = navigation.get(s);
    if (!nav) {
      nav = { open: Uint8Array.from(s.tiles, tile => tileTravelCost(tile, s.tiles)), clusters: new Map(), fields: new Map(), stockpiles: new Set() };
      if (largeMap) {
        nav.byType = new Map();
        nav.orders = new Set();
      }
      for (let pos = 0; pos < s.tiles.length; pos++) {
        const tile = s.tiles[pos];
        if (tile.stockpile) nav.stockpiles.add(pos);
        if (largeMap) {
          addByType(nav, tile.type, pos);
          if (tile.order) nav.orders.add(pos);
        }
      }
      navigation.set(s, nav);
    } else if (refresh) {
      for (let pos = 0; pos < s.tiles.length; pos++) {
        const open = tileTravelCost(s.tiles[pos], s.tiles);
        if (nav.open[pos] !== open) {
          if (!nav.open[pos] || !open) nav.regions = null;
          nav.open[pos] = open;
          nav.fields.clear();
          invalidateCluster(nav, pos);
        }
      }
    }
    return nav;
  }
  function changeTile(s, pos, type) {
    const tile = s.tiles[pos], before = tile.type;
    if (before === type) {
      refreshTravelCost(s, pos, navigation.get(s));
      return;
    }
    tile.type = type;
    if (s.grime?.[pos] && !bareGround(tile) && !floors.includes(type)) delete s.grime[pos];
    delete tile.beauty;
    if (crops.includes(before)) clearCrop(tile);
    if (before === 'cistern') delete tile.storedWater;
    if (before === 'generator') delete tile.fueledAt;
    if (Climate.isFireplace(before)) {
      delete tile.fuel; delete tile.burning; delete tile.fireMode;
      delete tile.firesideUntil;
    }
    if (Climate.isFireplace(type)) tile.fuel ??= 0;
    if (before === 'door') delete tile.ventMode;
    if (Climate.isDevice(before)) {
      delete tile.air; delete tile.thermostat; delete tile.paidUntil; delete tile.running;
    }
    if (before === 'smelter') {
      delete tile.lastSmeltAt;
      delete tile.smelt;
      delete tile.smeltCount;
    }
    if (sleepFurniture(before) && !sleepFurniture(type)) {
      delete tile.bedOwner; delete tile.forPrisoners; delete tile.medical;
    }
    if (before === 'grass') delete tile.bareUntil;
    if (before === 'field') { delete tile.fieldZoneId; delete tile.fieldCrop; }
    if (entrances.includes(before)) {
      delete tile.doorOpen;
      delete tile.doorHold;
      delete tile.doorChangedAt;
      delete tile.raidOpenUntil;
    }
    const live = runtime.get(s);
    live?.furniture.clear();
    if (live) live.sites = null;
    if (live && (Object.hasOwn(powerBuildings, before) || Object.hasOwn(powerBuildings, type))) live.powerSites = null;
    if (live && (walls.includes(before) || before === 'door' || sealsRoom(tile))) live.indoors = null;
    const nav = navigation.get(s);
    if (tileTravelCost({ type: before }) !== tileTravelCost(tile, s.tiles) || penBoundary.has(before) !== penBoundary.has(type) ||
        entrances.includes(before) || entrances.includes(type) || before === 'pen' || type === 'pen') invalidatePens(s);
    if (nav?.byType) {
      indexCell(nav.byType.get(before), pos, false);
      addByType(nav, type, pos);
      if (sealsRoom({ type: before }) || sealsRoom(tile)) nav.rooms = null;
    }
    if (passable({ type: before }) !== passable(tile) && live) live.indoors = null;
    if (before === 'battery' && s.grid && !s.reinstalls?.[pos]) s.grid.charge = Math.min(s.grid.charge, gridStatus(s).capacity);
    refreshTravelCost(s, pos, nav);
  }
  function refreshTravelCost(s, pos, nav) {
    if (!nav) return;
    const cost = tileTravelCost(s.tiles[pos], s.tiles);
    if (cost === nav.open[pos]) return;
    if (!cost || !nav.open[pos]) nav.regions = null;
    nav.open[pos] = cost;
    nav.fields.clear();
    invalidateCluster(nav, pos);
  }
  function clusterFor(nav, index) {
    if (nav.clusters.has(index)) return nav.clusters.get(index);
    const gates = new Map();
    const x = index % clusterColumns * clusterSize, y = Math.floor(index / clusterColumns) * clusterSize;
    const right = Math.min(W, x + clusterSize) - 1, bottom = Math.min(H, y + clusterSize) - 1;
    function border(start, length, step, across) {
      let run = [];
      function finish() {
        for (const pos of run.length >= 6 ? [run[1], run[run.length - 2]] : run.slice(run.length >> 1, (run.length >> 1) + 1)) {
          if (!gates.has(pos)) gates.set(pos, []);
          gates.get(pos).push(pos + across);
        }
        run = [];
      }
      for (let i = 0; i < length; i++) {
        const pos = start + i * step;
        if (nav.open[pos] && nav.open[pos + across]) run.push(pos);
        else finish();
      }
      finish();
    }
    if (x > 0) border(at(x, y), bottom - y + 1, W, -1);
    if (right < W - 1) border(at(right, y), bottom - y + 1, W, 1);
    if (y > 0) border(at(x, y), right - x + 1, 1, -W);
    if (bottom < H - 1) border(at(x, bottom), right - x + 1, 1, W);
    const cluster = { gates, routes: new Map() };
    nav.clusters.set(index, cluster);
    return cluster;
  }
  function clusterPaths(nav, start, shared) {
    const index = clustersByCell[start], cluster = clusterFor(nav, index);
    if (cluster.routes.has(start)) return cluster.routes.get(start);
    const queue = travelQueue(start), parents = new Map([[start, start]]), steps = new Map([[start, 0]]);
    for (let cell; (cell = queue.take()) !== undefined;) {
      if (steps.get(cell) !== queue.cost) continue;
      for (const pos of neighbors(cell)) {
        if (clustersByCell[pos] !== index || !nav.open[pos]) continue;
        const cost = queue.cost + stepCost(nav.open[cell], nav.open[pos]);
        if (cost >= (steps.get(pos) ?? Infinity)) continue;
        parents.set(pos, cell);
        steps.set(pos, cost);
        queue.add(pos, cost);
      }
    }
    const result = { parents, steps };
    if (shared) cluster.routes.set(start, result);
    return result;
  }
  function hierarchicalPath(nav, start, goal) {
    if (!nav.open[start] || !nav.open[goal]) return null;
    const open = new Map([[start, distance(start, goal)]]), parents = new Map(), costs = new Map([[start, 0]]);
    const startPaths = clusterPaths(nav, start, false);
    while (open.size) {
      let cell, best = Infinity;
      for (const [pos, score] of open) if (score < best) { best = score; cell = pos; }
      if (cell === goal) {
        const segments = [];
        while (cell !== start) {
          const from = parents.get(cell);
          const segment = [cell];
          if (clustersByCell[from] === clustersByCell[cell]) {
            const local = from === start ? startPaths : clusterPaths(nav, from, true);
            for (let prev = local.parents.get(cell); prev !== from; prev = local.parents.get(prev)) segment.push(prev);
          }
          segments.push(segment.reverse());
          cell = from;
        }
        return segments.reverse().flat();
      }
      open.delete(cell);
      const cluster = clusterFor(nav, clustersByCell[cell]);
      const local = cell === start ? startPaths : clusterPaths(nav, cell, true);
      const visit = (pos, steps) => {
        const next = costs.get(cell) + steps;
        if (next >= (costs.get(pos) ?? Infinity)) return;
        costs.set(pos, next);
        parents.set(pos, cell);
        open.set(pos, next + distance(pos, goal));
      };
      for (const gate of cluster.gates.keys()) if (local.steps.has(gate)) visit(gate, local.steps.get(gate));
      for (const across of cluster.gates.get(cell) ?? []) visit(across, stepCost(nav.open[cell], nav.open[across]));
      if (local.steps.has(goal)) visit(goal, local.steps.get(goal));
    }
    return null;
  }
  function findPath(s, start, goal, adjacent = false, previous, refresh = false) {
    const ends = adjacent ? neighbors(goal).filter(pos => standable(s.tiles[pos], s.tiles)) : [goal];
    if (!generatingMaps.has(s) && s.mapVersion >= 2 && distance(start, goal) >= clusterSize * 2) {
      const nav = navigationGrid(s, refresh);
      let best = null, bestCost = Infinity;
      for (const end of ends) {
        if (previous && previous[end] < 0) continue;
        const path = hierarchicalPath(nav, start, end);
        const cost = path?.reduce((total, pos, i) => total + stepCost(nav.open[i ? path[i - 1] : start], nav.open[pos]), 0);
        if (cost < bestCost) { best = path; bestCost = cost; }
      }
      if (best) return best;
    }
    return route(previous ?? paths(s, start), start, goal, adjacent && !generatingMaps.has(s) ? ends : adjacent);
  }
  function connectEasternTrail(s) {
    const entry = at(24, 12);
    if (paths(s, campPosition(s))[entry] >= 0) return;
    const assigned = new Set(s.colonists.flatMap(c => c.task ? [c.task.pos] : []));
    const naturalObstacles = new Set(s.tiles.flatMap((tile, pos) =>
      ['tree', 'rock'].includes(tile.type) && !tile.order && !tile.floor && !assigned.has(pos) ? [pos] : []));
    const trail = route(paths(s, campPosition(s), -1, naturalObstacles), campPosition(s), entry, false);
    for (const pos of trail ?? []) {
      if (naturalObstacles.has(pos)) s.tiles[pos].type = 'path';
    }
  }
  function addValleyAreas(s) {
    const reserved = new Set([
      ...landmarks.map(landmarkPosition), ...(s.trails?.locations ?? []).map(site => site.pos),
      ...(s.trails?.active?.path ?? []), ...s.colonists.flatMap(c => [c.pos, c.from, c.task?.pos, ...(c.task?.path ?? [])]),
      ...(s.animals ?? []).flatMap(animal => [animal.pos, animal.origin])
    ]);
    const reachable = paths(s, campPosition(s));
    s.valleyAreas = {};
    for (const [index, area] of valleyAreas.entries()) {
      const x = area.x + ((s.seed >>> (index * 3)) % 3) - 1;
      const anchor = at(x, area.y);
      const sites = s.tiles.flatMap((tile, pos) => distance(pos, anchor) <= 8 && distance(pos, campPosition(s)) >= 14 &&
        !reserved.has(pos) && !tile.order && !tile.floor &&
        (area.type === 'tree' ? tile.type === 'tree' : ['grass', 'stump'].includes(tile.type)) &&
        neighbors(pos).some(near => reachable[near] >= 0) ? [pos] : []);
      const pos = sites.sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
      if (pos === undefined) continue;
      s.valleyAreas[area.id] = pos;
      reserved.add(pos);
      Object.assign(s.tiles[pos], { type: area.type, biome: area.biome });
      for (const [near, tile] of s.tiles.entries()) {
        const radius = 3 + ((near * 23 + s.seed) % 5) / 2;
        if (near !== pos && !reserved.has(near) && !tile.floor && !tile.order && distance(pos, near) <= radius &&
            ['grass', 'tree', 'stump', 'rock'].includes(tile.type)) tile.biome = area.biome;
      }
    }
  }
  function workNeighbors(pos) {
    const adjacent = neighbors(pos);
    return [...new Set([...adjacent, ...adjacent.flatMap(neighbors).filter(next =>
      next % W !== pos % W && Math.floor(next / W) !== Math.floor(pos / W))])];
  }
  function woodApproaches(s, pos, workerPos) {
    const adjacent = neighbors(pos);
    return workNeighbors(pos).filter(cell => standable(s.tiles[cell], s.tiles) && (adjacent.includes(cell) || cell === workerPos ||
      adjacent.some(side => standable(s.tiles[side], s.tiles) && neighbors(side).includes(cell))));
  }
  function wallAccessOrigin(s, worker, removingPlatform) {
    const camp = campPosition(s);
    // A crew already cut off from camp should still be able to work on its side of the wall.
    return !removingPlatform && paths(s, camp)[worker.pos] < 0 ? worker.pos : camp;
  }
  function accessAfterWall(s, pos, origin) {
    if (largeMap && pos !== origin) {
      const { open } = navigationGrid(s);
      const exits = neighbors(pos).filter(cell => open[cell]);
      if (exits.length < 2) return paths(s, origin);
      // If the wall's neighbors can still reach one another, removing this cell cannot split the grid.
      const pending = new Set(exits.slice(1)), visited = new Set([pos, exits[0]]), queue = [exits[0]];
      for (let i = 0; i < queue.length && i < 64 && pending.size; i++) {
        for (const cell of neighbors(queue[i])) {
          if (!open[cell] || visited.has(cell)) continue;
          visited.add(cell); queue.push(cell); pending.delete(cell);
        }
      }
      if (!pending.size) return paths(s, origin);
    }
    return paths(s, origin, pos);
  }
  function routeEnd(previous, target, adjacent) {
    let best, distance = Infinity;
    const costAt = previous.costAt;
    for (const end of Array.isArray(adjacent) ? adjacent : adjacent ? neighbors(target) : [target]) {
      if (adjacent === true && previous.travel && previous.travel[end] !== 1) continue;
      const cost = costAt ? costAt(end) : previous[end] < 0 ? Infinity : previous.costs[end];
      if (cost < distance) { best = end; distance = cost; }
    }
    return best;
  }
  function route(previous, start, target, adjacent) {
    let end = routeEnd(previous, target, adjacent);
    if (end === undefined) return null;
    const path = [];
    while (end !== start) { path.push(end); end = previous[end]; }
    return path.reverse();
  }
  function addValleyLife(s) {
    const reserved = new Set([
      ...landmarks.map(landmarkPosition), ...(s.trails?.locations ?? []).map(site => site.pos),
      ...(s.trails?.active?.path ?? []),
      ...s.colonists.flatMap(c => [c.pos, c.from, c.task?.pos, ...(c.task?.path ?? [])])
    ]);
    const deposits = [];
    const oreSpots = [
      ['copperVein', 21, 12, 1], ['copperVein', 27, 6, 3],
      ['ironVein', 30, 10, 3], ['ironVein', 25, 15, 2]
    ];
    for (const [type, x, y, count] of oreSpots) {
      const anchor = at(x, y);
      const spots = s.tiles.flatMap((tile, pos) => pos % W >= 18 && distance(anchor, pos) <= 4 &&
        (['rock', 'boulder'].includes(tile.type) || (pos % W >= 24 && tile.type === 'grass' && tile.variant !== 5)) &&
        !reserved.has(pos) && !tile.floor && !tile.order ? [pos] : []);
      const score = pos => distance(pos, anchor) + (passable(s.tiles[pos]) ? 4 : 0);
      spots.sort((a, b) => score(a) - score(b) || (a + s.seed) % 7 - (b + s.seed) % 7);
      let placed = 0;
      for (const pos of spots) {
        if (placed >= count) break;
        const before = paths(s, campPosition(s));
        const after = paths(s, campPosition(s), pos);
        if (!neighbors(pos).some(n => after[n] >= 0) ||
            [...reserved].some(n => before[n] >= 0 && after[n] < 0) ||
            [...landmarks.map(landmarkPosition), ...deposits].some(n => neighbors(n).some(near => before[near] >= 0) &&
              !neighbors(n).some(near => after[near] >= 0)) ||
            deposits.some(n => !neighbors(n).some(near => after[near] >= 0))) continue;
        const tile = s.tiles[pos];
        tile.type = type;
        deposits.push(pos);
        placed++;
      }
    }
    const reachable = paths(s, campPosition(s));
    s.animals = [];
    const habitats = [
      ['rabbit', 17, 10], ['rabbit', 23, 5], ['rabbit', 25, 14],
      ['deer', 26, 4], ['deer', 28, 15], ['goat', 25, 8], ['goat', 30, 12]
    ];
    for (const [kind, x, y] of habitats) {
      const anchor = at(x, y);
      const spots = s.tiles.flatMap((tile, pos) => reachable[pos] >= 0 && bareGround(tile) &&
        !tile.floor && !tile.order && !reserved.has(pos) ? [pos] : []);
      const pos = spots.sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
      if (pos === undefined) continue;
      reserved.add(pos);
      s.animals.push({ id: s.animals.length, kind, pos, from: pos, origin: pos });
    }
  }
  function addFrontierWildlife(s) {
    s.frontierWildlife = true;
    const reachable = paths(s, campPosition(s));
    const occupied = new Set([...s.animals.map(animal => animal.pos), ...Object.values(s.frontierSites)]);
    let id = Math.max(-1, ...s.animals.map(animal => animal.id)) + 1;
    for (const [site, kinds] of [['highpass', ['goat', 'goat']], ['pinefen', ['deer', 'deer', 'deer', 'boar']],
      ['willow', ['rabbit', 'rabbit', 'deer']]]) {
      const anchor = s.frontierSites[site];
      if (anchor === undefined) continue;
      for (const kind of kinds) {
        const pos = s.tiles.flatMap((tile, pos) => reachable[pos] >= 0 && distance(anchor, pos) <= 8 &&
          bareGround(tile) && !tile.order && !tile.floor && !occupied.has(pos) ? [pos] : [])
          .sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
        if (pos === undefined) continue;
        occupied.add(pos);
        s.animals.push({ id: id++, kind, pos, from: pos, origin: pos });
      }
    }
  }
  function addOutlandWildlife(s) {
    s.outlandWildlife = true;
    const occupied = new Set(s.animals.map(animal => animal.pos));
    let id = Math.max(-1, ...s.animals.map(animal => animal.id)) + 1;
    for (const [den, count] of [['wolfRun', 2], ['watchDen', 3]]) {
      const site = s.outposts[den];
      if (!site || site.cleared) continue;
      const map = paths(s, site.pos);
      const spots = s.tiles.flatMap((tile, pos) => map[pos] >= 0 && distance(pos, site.pos) >= 2 &&
        distance(pos, site.pos) <= 8 && bareGround(tile) && !occupied.has(pos) ? [pos] : [])
        .sort((a, b) => distance(a, site.pos) - distance(b, site.pos));
      for (const pos of spots.slice(0, count)) {
        occupied.add(pos);
        s.animals.push({ id: id++, kind: 'wolf', den, pos, from: pos, origin: site.pos });
      }
    }
  }
  const ourThreat = (s, animal) => animal.threat && (animal.targetColony ?? -1) === colonyId(s);
  const activeAnimals = s => (s.animals ?? []).filter(animal => !animal.defeated && animal.returnAt === undefined &&
    (!animal.threat || ourThreat(s, animal)) && (!(animal.order || domesticated(animal)) || (animal.handler ?? -1) === colonyId(s)));
  function accessibleDeposits(s) {
    const reachable = paths(s, campPosition(s));
    const result = { copperVein: [], ironVein: [], boulder: [] };
    for (const [pos, tile] of s.tiles.entries()) {
      const category = tile.type === 'rock' ? 'boulder' : tile.type;
      if (Object.hasOwn(result, category) && neighbors(pos).some(near => reachable[near] >= 0)) result[category].push(pos);
    }
    for (const spots of Object.values(result)) spots.sort((a, b) => distance(a, campPosition(s)) - distance(b, campPosition(s)));
    return result;
  }
  const domesticated = animal => !!animal.domestic || animal.pen !== undefined;
  const animalName = animal => animal.name ?? (domesticated(animal) ?
    ({goat:'Домашняя коза',deer:'Ручной олень',rabbit:'Ручной заяц'}[animal.kind] ?? species[animal.kind].name) : species[animal.kind].name);
  const animalHP = animal => animal.hp ?? species[animal.kind].hp;
  const animalBehavior = {
    following:'Идёт на знакомый голос', companion:'Держится рядом с другом', wary:'Присматривается к гостю',
    startled:'Боится грома', seekingCover:'Идёт под крышу', sheltered:'Пережидает грозу под крышей',
    resting: 'Отдыхает в укрытии', drinking: 'Ищет воду', grazing: 'Пасётся', browsing: 'Ищет корм у камней',
    rooting: 'Роет землю в поисках корма', fleeing: 'Испугалось и убегает', guarding: 'Готовится отбиваться',
    stalking: 'Преследует поселенца', biting: 'Готовится к прыжку', roaming: 'Сторожит логово',
    led: 'Идёт на привязи', loose: 'Бродит без загона', waiting: 'Ещё не приблизилось к лагерю',
    hungry: 'Не хватает корма', fed: 'Есть корм на сутки',
    raiding: 'Продвигается к лагерю', charging: 'Бросается в атаку', withdrawing: 'Отходит от лагеря',
    staggered: 'Сбит с шага', breaching: 'Выламывает вход', crossing: 'Перебирается через препятствие'
  };
  const wildlifeHabitat = {
    rabbit: { range: 6, alert: 3, pace: 2, food: 'grazing' },
    deer: { range: 11, alert: 4, pace: 3, food: 'grazing' },
    goat: { range: 8, alert: 2, pace: 4, food: 'browsing' },
    boar: { range: 8, alert: 0, pace: 4, food: 'rooting' }
  };
  function habitatScore(s, pos, state, kind) {
    const tile = s.tiles[pos];
    const edges = neighbors(pos).map(near => s.tiles[near].type);
    const cover = Number(edges.includes('tree')) + Number(edges.includes('reeds'));
    if (state === 'drinking') return edges.some(type => type === 'pond' || type === 'water' || type === 'fishing') ? 9 : 0;
    if (state === 'resting' || kind === 'rabbit') return cover * 4;
    if (state === 'browsing') return ['ridge', 'slate'].includes(tile.biome) || edges.includes('rock') ? 6 : 0;
    if (state === 'rooting') return cover * 3 + (tile.biome === 'willow' ? 4 : 0);
    return ['meadow', 'upland'].includes(tile.biome) ? 5 : 0;
  }
  function invalidatePens(s) {
    const cache = largeMap ? navigation.get(s) : runtime.get(s);
    if (cache) cache.pens = null;
  }
  function pens(s) {
    const cache = largeMap ? navigationGrid(s) : runtime.get(s);
    if (cache?.pens) return cache.pens;
    // The navigation grid belongs to the whole valley. Cache the physical
    // enclosure once and check marker ownership when a camp wants to use it.
    const markers = largeMap ? cache.byType.get('pen') ?? [] :
      s.tiles.flatMap((tile, pos) => tile.type === 'pen' ? [pos] : []);
    const areas = new Map();
    if (cache) cache.pens = areas;
    if (!(markers.size ?? markers.length)) return areas;
    const regions = new Uint16Array(W * H);
    let region = 0;
    for (const marker of [...markers].sort((a, b) => a - b)) {
      if (areas.has(marker)) continue;
      const pending = [marker], doors = new Set(), aliases = [], cells = new Set();
      let open = false;
      regions[marker] = ++region;
      for (let i = 0; i < pending.length; i++) {
        const pos = pending[i], tile = s.tiles[pos];
        if (tile.type === 'pen') aliases.push(pos);
        if (standable(tile, s.tiles)) cells.add(pos);
        if (pos < W || pos >= W * (H - 1) || pos % W === 0 || pos % W === W - 1) open = true;
        for (const near of neighbors(pos)) {
          if (regions[near] || penBoundary.has(s.tiles[near].type)) continue;
          if (entrances.includes(s.tiles[near].type) && !openEntrance(s.tiles[near])) doors.add(near);
          else { regions[near] = region; pending.push(near); }
        }
      }
      const access = !open && [...doors].some(pos => neighbors(pos).some(near => cells.has(near)) &&
        neighbors(pos).some(near => regions[near] !== region && passable(s.tiles[near]) && !entrances.includes(s.tiles[near].type)));
      const capacity = access ? Math.floor(cells.size / 4) : 0;
      const area = { marker, cells: open ? new Set() : cells, capacity, open, access };
      if (!open) area.region = new Set(pending);
      for (const pos of aliases) areas.set(pos, area);
    }
    return areas;
  }
  function penInfo(s, pos) {
    const areas = pens(s), area = areas.get(pos);
    if (!area || !availableTo(s, pos)) return null;
    const animals = pennedAnimals(s, areas, area);
    const pasture = pastureSpaces(s, area);
    const hungry = animals.slice(pasture).filter(animal => s.tick >= (animal.fedUntil ?? 0)).length;
    const covered = penCover(s, area);
    const sheltered = animals.filter(animal => covered.includes(animal.pos)).length;
    return { ...area, animals, pasture, hungry, covered, sheltered };
  }
  function penCover(s, area) {
    if (!area?.capacity) return [];
    const roof = indoorTiles(s), unsafe = foodHazards(s);
    return [...area.cells].filter(pos => roof[pos] && availableTo(s, pos) && !unsafe.has(pos));
  }
  const pennedAnimals = (s, areas, area) => activeAnimals(s).filter(animal => areas.get(animal.pen) === area)
    .sort((a, b) => a.id - b.id);
  function pastureSpaces(s, area) {
    if (!area?.capacity || s.weather === 'cold') return 0;
    let grass = 0;
    for (const pos of area.cells) {
      const tile = s.tiles[pos];
      if (tile.type === 'grass' && !tile.floor && !tile.order) grass++;
    }
    return Math.floor(grass / 2);
  }
  function livestockFeeding(s, animal) {
    const areas = pens(s), area = areas.get(animal.pen);
    if (!localGoat(s,animal) || !area?.capacity || !availableTo(s,animal.pen) || !area.cells.has(animal.pos)) return null;
    const index = pennedAnimals(s, areas, area).indexOf(animal);
    const grazes = index >= 0 && index < pastureSpaces(s, area);
    const fed = Math.max(0, (animal.fedUntil ?? 0) - s.tick);
    return { grazes, fed, hungry: !grazes && !fed, reserve: fodderReserve(s) };
  }
  function penFor(s, animal, reachable, requireCover = false) {
    const areas = pens(s), reserved = colonies(s).flatMap(campCrew).map(person => person.task)
      .filter(task => task?.job === 'lead' && task.animal !== animal.id);
    const used = new Set(), storm = s.weather === 'storm';
    let best, refuge;
    for (const [marker, area] of areas) {
      if (!area.capacity || areas.get(animal.pen) === area || used.has(area) || !availableTo(s,marker) || reachable[marker] < 0) continue;
      used.add(area);
      const occupants = s.animals.filter(other => other !== animal && onMapAnimal(other) && areas.get(other.pen) === area);
      const incoming = reserved.filter(task => areas.get(task.pen) === area);
      if (occupants.length + incoming.length >= area.capacity) continue;
      if (!best || reachable.costs[marker] < reachable.costs[best.marker]) best = { marker };
      if (!storm && !requireCover) continue;
      const spots = penCover(s,area);
      // The herd already inside has first claim, even while walking to cover.
      if (spots.length <= occupants.length + incoming.length) continue;
      for (const pos of spots) {
        if (incoming.some(task => task.refuge === pos) || s.animals.some(a => a !== animal && onMapAnimal(a) && a.pos === pos)) continue;
        if (reachable[pos] >= 0 && (!refuge || reachable.costs[pos] < reachable.costs[refuge.refuge])) {
          refuge = { marker, refuge:pos };
        }
      }
    }
    return refuge ?? (requireCover ? null : best);
  }
  const localGoat = (s,a) => a?.kind === 'goat' && domesticated(a) && onMapAnimal(a) && (a.handler ?? -1) === colonyId(s);
  const knowsKeeper = (a,c) => Life.trust(a,c) >= 60;
  function rememberKeeper(s, goat, c, gain) {
    const familiar = knowsKeeper(goat,c);
    (goat.trust ??= {})[c.id] = Math.min(100,Life.trust(goat,c)+gain);
    if (!familiar && knowsKeeper(goat,c)) {
      note(s,'Коза узнаёт знакомый голос. '+c.name+' теперь может отвести её под крышу даже в грозу.',
        'good','people',{animal:goat.id,person:c.id});
    }
  }
  function herdRefuge(s, animal) {
    if (!localGoat(s, animal)) return null;
    const area = animal.pen === undefined ? null : pens(s).get(animal.pen);
    const sheltered = !!(area?.capacity && area.cells.has(animal.pos) && availableTo(s, animal.pen) &&
      availableTo(s,animal.pos) && indoorTiles(s)[animal.pos] && !foodHazards(s).has(animal.pos));
    const seeking = s.weather === 'storm' && !sheltered && animal.behavior === 'seekingCover';
    const exposed = s.weather === 'storm' && !sheltered && !seeking;
    const crew = exposed ? campCrew(s) : [];
    const guide = crew.find(c => c.task?.job === 'lead' && c.task.animal === animal.id);
    const keepers = crew.filter(c => knowsKeeper(animal,c) && readyKeeper(s,c))
      .sort((a,b) => Life.trust(animal,b) - Life.trust(animal,a) || distance(a.pos,animal.pos) - distance(b.pos,animal.pos));
    return { exposed, sheltered, seeking, keeper:keepers[0], keepers, guide };
  }
  function readyKeeper(s, c) {
    return controllable(s,c) && workPriority(c,'tame') && !c.carry && c.patrol === undefined && !c.recovery && !supportTask(c) &&
      !c.defense && !c.drafted && !committed(c) && !['lead','heal','rescue','recover','rest','convalesce','firefight',
        'capture','guard','hide','patrol','retreat','eat','engage'].includes(c.task?.job);
  }
  function herdReadiness(s) {
    const goats = activeAnimals(s).filter(a => a.kind === 'goat' && domesticated(a));
    if (!goats.length) return null;
    const areas = pens(s), byPen = new Map(), crew = campCrew(s).filter(c => !c.casualty && !c.drafted && workPriority(c,'tame'));
    let withoutBackup = 0, places = 0;
    for (const goat of goats) {
      if (crew.filter(c => knowsKeeper(goat,c)).length < 2) withoutBackup++;
      const area = areas.get(goat.pen);
      if (area?.capacity && area.region.has(goat.pos) && availableTo(s,goat.pen)) {
        byPen.set(area,(byPen.get(area) ?? 0)+1);
      }
    }
    // Two markers behind one fence share the same dry spots. Spare space
    // in a different pen requires a keeper to move the animal first.
    for (const [area,count] of byPen) places += Math.min(count,area.capacity,penCover(s,area).length);
    return { goats:goats.length, missing:goats.length-places, withoutBackup };
  }
  const treatReserve = s => Math.ceil(foodOutlook(s).foodPerDay);
  function keeperVisit(s, animal, id) {
    if (!localGoat(s,animal) || s.result || animal.pen === undefined) return null;
    const crew = campCrew(s), feed = livestockFeeding(s,animal);
    if (!feed) return { reason:'Сначала закройте загон и проверьте калитку.' };
    if (s.weather === 'storm' || animal.fearUntil > s.tick) return { reason:'Дождитесь, пока коза успокоится.' };
    if (animal.treatAt > s.tick) return { reason:'Сегодня коза уже получила угощение.', wait:animal.treatAt-s.tick };
    if (crew.some(c => c.task?.animal === animal.id)) return { reason:'За козой уже ухаживают.' };
    if (feed.hungry || activeAnimals(s).some(a => localGoat(s,a) && a.pen !== undefined && livestockFeeding(s,a)?.hungry)) {
      return { reason:'Сначала нужно накормить голодных коз.' };
    }
    const reserve = treatReserve(s);
    if (freeStock(s,'food') <= reserve) return { reason:'Берегут запас еды на сутки · ' + reserve + ' порц.' };
    const choices = crew.filter(c => !knowsKeeper(animal,c) && workPriority(c,'tame'));
    if (!choices.length) return { reason:crew.every(c => knowsKeeper(animal,c)) ?
      'Коза узнаёт всех жителей лагеря.' : 'Включите новому пастуху работу «Уход за животными».' };
    if (id === undefined) return { choices };
    const keeper = choices.find(c => c.id===id);
    if (!keeper || !readyKeeper(s,keeper) || ['feed','milk','tame'].includes(keeper.task?.job)) return {reason:'Пастух занят.'};
    const access = foodPaths(s,keeper.pos,paths(s,keeper.pos));
    const task = {job:'feed',treat:true,animal:animal.id,pos:animal.pen,work:0};
    if (access[task.pos] < 0 || foodHazards(s).has(animal.pos)) return { reason:'Нет безопасного прохода к козе.' };
    const supply = findRecipeInput(s,keeper,task,access);
    if (supply?.pickup === undefined) return { reason:'Нужен доступный растительный корм.' };
    task.input = supply.input;
    task.path = route(access,keeper.pos,supply.pickup,false);
    task.supplyEnd = task.pos;
    return {keeper,task};
  }
  function shelterPlan(s, animal, keeperId) {
    const status = herdRefuge(s,animal);
    if (!status?.exposed || s.result) return null;
    const { guide } = status;
    if (guide?.task.leading || guide?.task.manual) return { reason:guide.name + ' уже ведёт козу в загон.' };
    const candidates = status.keepers.filter(c => keeperId === undefined || c.id === keeperId);
    if (!candidates.length) return { reason:campCrew(s).some(c => knowsKeeper(animal,c)) ?
      'Знакомый пастух занят или отключён уход за животными.' : 'Нужно 60% доверия. Кормление и дойка помогают привыкнуть к пастуху.' };
    const unsafe = foodHazards(s);
    for (const keeper of candidates) {
      if (unsafe.has(animal.pos)) break;
      const previous = foodPaths(s,keeper.pos,paths(s,keeper.pos),unsafe);
      const path = route(previous,keeper.pos,animal.pos,true);
      if (!path) continue;
      const pen = penFor(s,animal,previous,true);
      if (!pen) return { reason:'Нужен безопасный проход в закрытый загон со свободным местом под крышей.' };
      return { keeper, guide, task:{ job:'lead', animal:animal.id, path, pos:animal.pos, pen:pen.marker, refuge:pen.refuge } };
    }
    return { reason:'К козе нет безопасного прохода.' };
  }
  function animalWorkDen(s, animal) {
    if (!animal || !onMapAnimal(animal) || animal.threat || animal.kind === 'wolf' || domesticated(animal) ||
        !exploredCell(s,animal.pos)) return null;
    return workZones(s).known.find(({pos,area}) => distance(pos,animal.pos) <= area.unsafeRadius)?.area.id ?? null;
  }
  function animalRestriction(s, animal, order) {
    if (s.result || !animal || animal.returnAt !== undefined || domesticated(animal)) return 'Животное недоступно.';
    if (order==='hunt' && !inHuntSight(s,animal)) return 'Зверь скрылся. Ищите свежие следы.';
    if (animal.threat) return 'Цель враждебна. Поселенцы с работой «Бой» могут отбиваться.';
    if (animal.kind === 'wolf') return 'На волков отправляют дозор.';
    if (order==='hunt' && distance(campPosition(s),animal.pos)>campHuntRange(s))
      return 'Добыча слишком далеко. Предел погони · '+campHuntRange(s)+' кл. от лагеря.';
    const reachable = paths(s, campPosition(s));
    if (!neighbors(animal.pos).some(pos => reachable[pos] >= 0)) return 'К животному пока нет прохода.';
    if (['tame','watch','offer'].includes(order)) {
      if (!Life.tameable(animal.kind)) return 'Этот вид не приручается.';
      const food = order === 'watch' ? 0 : order === 'offer' ? 1 :
        Math.min(tameCost, ...campCrew(s).filter(c => workPriority(c, 'tame')).map(foodToTame));
      if (freeStock(s,'food') < food) return 'Не хватает свободной пищи · нужно ' + food + '.';
    }
    return '';
  }
  function orderAnimal(s, id, order, handlerId) {
    const animal = (s.animals ?? []).find(entry => entry.id === id);
    if (!animal || s.result || animal.order && (animal.handler ?? -1) !== colonyId(s)) return false;
    if (order === 'visit') {
      const plan = keeperVisit(s,animal,handlerId);
      if (!plan?.task) return false;
      // This is a voluntary visit. Allow emergencies to recall the worker.
      plan.keeper.task = plan.task;
      return true;
    }
    if (order === 'shelter') {
      const plan = shelterPlan(s,animal,handlerId);
      if (!plan?.task) return false;
      if (plan.guide) plan.guide.task = null;
      delete animal.call;
      startManualWork(s,plan.keeper,plan.task);
      return true;
    }
    if (order === null) {
      if (!animal.order) return false;
      delete animal.order;
      delete animal.foodHunt;
      delete animal.fieldHunt;
      delete animal.lastSighting;
      delete animal.huntStarted;
      delete animal.approach;
      delete animal.preferred;
      for (const c of s.colonists) if (c.task?.animal === id && c.task.job !== 'engage') c.task = null;
      return true;
    }
    if (order === 'call') {
      const handler = campCrew(s).find(c => c.id === handlerId && !c.casualty && Life.trust(animal,c) >= 60);
      if (!handler || !domesticated(animal) || animal.pen !== undefined || (animal.handler ?? -1) !== colonyId(s) ||
          animal.returnAt !== undefined || distance(handler.pos,animal.pos)>16 ||
          s.colonists.some(c=>c.task?.job==='lead' && c.task.animal===id && (c.task.leading || c.task.manual))) return false;
      animal.call = {person:handler.id,until:s.tick+20};
      return true;
    }
    if (!['hunt','tame','watch','offer'].includes(order) || animal.order || animalRestriction(s, animal, order)) return false;
    if (order !== 'hunt') {
      if (handlerId != null && !campCrew(s).some(c=>c.id === handlerId && workPriority(c,'tame') && !c.casualty)) return false;
      animal.temperament ??= Life.animalMind(worldOf(s),animal).temperament;
      animal.approach = order;
      if (handlerId != null) animal.preferred = handlerId;
    }
    animal.order = order === 'hunt' ? order : 'tame';
    animal.handler = colonyId(s);
    if (order==='hunt' && s.visionEnabled) animal.lastSighting=sighting(s,animal);
    return true;
  }
  // A print records the cell the animal LEFT. Neither a destination nor a
  // path to an unseen animal is available to the hunter.
  const inHuntSight=(s,a)=>onMapAnimal(a) && (!s.visionEnabled || !!vision(s)?.visible[a.pos]);
  const sighting=(s,a)=>({animal:a.id,kind:a.kind,pos:a.pos,tick:s.tick,until:s.tick+12});
  const readerBonus=8;
  // Distances count steps from home, not from the last sighting. One tick
  // is half an hour. Each skill increase buys one more step and half an hour.
  function huntLimits(c) {
    const bonus=clamp((c?.skills?.hunt?.level ?? 1)-1,0,5);
    return {search:16+bonus,pursuit:28+bonus};
  }
  function campHuntRange(s,fieldOnly=false) {
    let reach=huntLimits().pursuit;
    for (const c of foodHuntWorkers(campCrew(s)).hunters)
      if (!fieldOnly || has(c,'trailButcher')) reach=Math.max(reach,huntLimits(c).pursuit);
    return reach;
  }
  function huntStop(s,c,target,pos,path) {
    const limit=c ? huntLimits(c).pursuit : campHuntRange(s,target.fieldHunt);
    const camp=campPosition(s);
    if (distance(camp,pos)>limit) return 'Добыча ушла слишком далеко';
    if (path?.some(p=>distance(camp,p)>limit)) return 'Обход уведёт слишком далеко от лагеря';
    // Let a stationary strike finish. If the quarry moves the clock still applies.
    if (c && c.task?.animal===target.id && c.task.pos===pos && distance(c.pos,pos)<=1) return '';
    if (target.huntStarted!=null && s.tick-target.huntStarted>=limit) return 'Время погони вышло';
    if (c && (c.energy<20 || c.hunger>=48)) return 'Охотнику нужен отдых';
    return '';
  }
  function hunterHome(s,c,reason) {
    const pos=campGround(s), path=route(paths(s,c.pos,foodHazards(s)),c.pos,pos,false);
    c.task=path?.length ? {job:'retreat',huntReturn:true,pos,path} : null;
    const result=!path?' не может пройти в лагерь.':path.length?' возвращается в лагерь.':' уже в лагере.';
    note(s,reason+'. '+c.name+result,path?'story':'bad','trails',{person:c.id});
  }
  function abandonGame(s,c,animal,reason) {
    orderAnimal(s,animal.id,null);
    if (c) hunterHome(s,c,reason);
    else note(s,reason+'. Охота отменена.','story','trails');
  }
  const trailReader=c=>has(c,'trailReader') && workPriority(c,'hunt') && !c.casualty && !c.drafted;
  function discoverTracks(s,crew) {
    const prints=worldOf(s).gameTracks;
    if (!s.visionEnabled || s.result || !prints?.length || guardingThreat(s)) return;
    const hunters=crew.filter(c=>workPriority(c,'hunt') && !c.casualty && !c.drafted &&
      !['rest','convalesce','shelter'].includes(c.task?.job));
    if (!hunters.length) return;
    const seat=colonyId(s), radius=sightRadius(s);
    const announced=new Set();
    for (const mark of prints) {
      if (mark.foundBy?.[seat]!=null) continue;
      for (const c of hunters) {
        const reader=has(c,'trailReader');
        if (s.tick>=mark.until && !reader) continue;
        const d2=(c.pos%W-mark.pos%W)**2+(Math.floor(c.pos/W)-Math.floor(mark.pos/W))**2;
        if (d2>radius*radius) continue;
        const tracking=c.task?.tracking===mark.animal;
        const skill=Math.min(30,6*((c.skills.hunt?.level ?? 1)-1));
        const searching=c.task?.scouting && !c.task.returning;
        const chance=(d2<=9?40:15)+skill+(reader?20:0)+(tracking?25:searching?30:0)-(s.tick-mark.tick>=4?10:0);
        // A hunter gets one fixed roll per print. Closing the distance can
        // beat it. Waiting, reloading or toggling work cannot reroll it.
        const seed=s.seed ^ Math.imul(c.id+1,374761393) ^ Math.imul(mark.animal+1,668265263);
        if (valleySample(seed,mark.pos,mark.tick)*100>=Math.min(95,chance)) continue;
        (mark.foundBy ??= {})[seat]=c.name;
        if (!s.autoColony && !tracking && !announced.has(mark.animal)) {
          announced.add(mark.animal);
          if (!s.animals.some(a=>a.id===mark.animal && inHuntSight(s,a)))
            effect(s,mark.pos,'bonus','След! · '+c.name);
        }
        break;
      }
    }
  }
  function visibleTracks(s) {
    if (!s.visionEnabled || s.result) return [];
    const prints=worldOf(s).gameTracks;
    if (!prints?.length) return [];
    const sight=vision(s), extra=campCrew(s).some(trailReader) ? readerBonus : 0;
    const readable=[];
    for (const mark of prints) {
      if (!sight.visible[mark.pos] || s.tick>=mark.until+extra) continue;
      // Clients receive only their own finder. Keep other camps' discoveries
      // out of both the projection and any orders copied from a print.
      const {foundBy,...print}=mark;
      const finder=print.finder ?? foundBy?.[colonyId(s)];
      if (finder!=null) readable.push({...print,finder});
    }
    return readable;
  }
  function huntSigns(s,prints=visibleTracks(s)) {
    const latest=new Map();
    for (const mark of prints) latest.set(mark.animal,mark);
    if (!latest.size) return [];
    for (const a of s.animals) if (latest.has(a.id) && inHuntSight(s,a)) latest.delete(a.id);
    for (const hunt of s.huntSearches ?? []) latest.delete(hunt.animal);
    return [...latest.values()].sort((a,b)=>b.tick-a.tick || a.animal-b.animal);
  }
  function finishSearch(s,hunt,reason) {
    s.huntSearches.splice(s.huntSearches.indexOf(hunt),1);
    const hunter=s.colonists.find(c=>c.task?.tracking===hunt.animal);
    if (hunter) hunter.task=null;
    if (reason) {
      const report=species[hunt.kind].name+' · '+reason;
      if (hunter) hunterHome(s,hunter,report);
      else note(s,report,'story','trails',{pos:hunt.pos});
    }
  }
  function trackGame(s,id,tick) {
    if (s.result || !Number.isInteger(id)) return false;
    const hunt=s.huntSearches?.find(h=>h.animal===id);
    if (tick===null) {
      if (!hunt) return false;
      finishSearch(s,hunt);
      return true;
    }
    if (hunt || guardingThreat(s)) return false;
    const mark=huntSigns(s).find(m=>m.animal===id && m.tick===tick);
    if (!mark || distance(campPosition(s),mark.pos)>campHuntRange(s)) return false;
    (s.huntSearches ??= []).push({...mark});
    return true;
  }
  function followTracks(s) {
    if (s.result) return;
    const crew=campCrew(s);
    for (const animal of s.animals) {
      if (animal.order!=='hunt' || (animal.handler ?? -1)!==colonyId(s)) continue;
      const hunter=crew.find(c=>c.task?.job==='hunt' && c.task.animal===animal.id);
      if (inHuntSight(s,animal)) {
        const reason=huntStop(s,hunter,animal,animal.pos);
        if (reason) {
          abandonGame(s,hunter,animal,reason);
          continue;
        }
        if (s.visionEnabled) animal.lastSighting=sighting(s,animal);
        continue;
      }
      const last=animal.lastSighting;
      const hunt=last && {...last,foodHunt:animal.foodHunt,fieldHunt:animal.fieldHunt,huntStarted:animal.huntStarted};
      orderAnimal(s,animal.id,null);
      if (!hunt) continue;
      (s.huntSearches ??= []).push(hunt);
      if (hunter) hunter.task={job:'hunt',tracking:hunt.animal,pos:hunt.pos,path:[],work:0};
      note(s,'Добыча скрылась · '+species[hunt.kind].name+'. Ищем следы.','story','trails',{pos:hunt.pos});
    }
    if (!s.huntSearches?.length) return;
    const prints=visibleTracks(s);
    for (const hunt of [...s.huntSearches]) {
      const hunter=crew.find(c=>c.task?.tracking===hunt.animal);
      if (guardingThreat(s) || hunt.foodHunt && !foodHuntEnabled(s)) {
        finishSearch(s,hunt,'поиск остановлен'); continue;
      }
      const seen=s.animals.find(a=>a.id===hunt.animal && inHuntSight(s,a));
      if (seen) {
        const path=hunter && findPath(s,hunter.pos,seen.pos,true);
        const reason=huntStop(s,hunter,hunt,seen.pos,path);
        if (reason || hunter && !path) { finishSearch(s,hunt,reason || 'путь к добыче перекрыт'); continue; }
        if (seen.order || domesticated(seen) || !orderAnimal(s,seen.id,'hunt')) {
          finishSearch(s,hunt,'охота больше недоступна'); continue;
        }
        if (hunt.foodHunt) seen.foodHunt=true;
        if (hunt.fieldHunt) seen.fieldHunt=true;
        if (hunt.huntStarted!=null) seen.huntStarted=hunt.huntStarted;
        finishSearch(s,hunt);
        if (path) {
          hunter.task={job:'hunt',animal:seen.id,pos:seen.pos,path,work:0,tracked:true};
          if (s.tick>=(hunter.nextTrackingXp ?? 0)) {
            award(s,hunter,'hunt',1);
            hunter.nextTrackingXp=s.tick+DAY;
          }
          effect(s,hunter.pos,'bonus','По следу!');
          note(s,hunter.name+' снова видит цель · '+animalName(seen)+'.','good','trails',{person:hunter.id});
        }
        continue;
      }
      if (rainy(s)) hunt.until-=s.weather==='storm'?2:1;
      for (const mark of prints) if (mark.animal===hunt.animal && mark.tick>hunt.tick) Object.assign(hunt,mark);
      const reason=huntStop(s,hunter,hunt,hunt.pos);
      if (reason) { finishSearch(s,hunt,reason); continue; }
      if (s.tick>=hunt.until) {
        if (!crew.some(trailReader) || s.tick>=hunt.until+readerBonus) {
          finishSearch(s,hunt,'след остыл'); continue;
        }
        if (hunter && !trailReader(hunter)) { hunter.task=null; continue; }
      }
      if (!hunter) continue;
      const task=hunter.task;
      if (task.pos!==hunt.pos || !task.path.length) {
        if (distance(hunter.pos,hunt.pos)<=1) { finishSearch(s,hunt,'след оборвался'); continue; }
        task.pos=hunt.pos;
        task.path=findPath(s,hunter.pos,hunt.pos,true);
        if (!task.path) finishSearch(s,hunt,'путь к следу перекрыт');
      }
    }
  }
  const foodHuntEnabled = s => s.foodHunt ?? true;
  function setFoodHunt(s, enabled) {
    if (s.result || typeof enabled !== 'boolean' || s.foodHunt === enabled) return false;
    s.foodHunt = enabled;
    if (!enabled) {
      if (s.huntOuting?.auto) setHuntOuting(s,false);
      for (const animal of s.animals) if (animal.foodHunt) orderAnimal(s, animal.id, null);
      for (const hunt of [...(s.huntSearches ?? [])]) if (hunt.foodHunt) finishSearch(s,hunt);
    }
    return true;
  }
  const nearbyFoodRadius = 16;
  function huntOutingBlock(s) {
    if (s.result || !s.visionEnabled) return 'Поиск недоступен.';
    if (guardingThreat(s)) return 'Дождитесь отбоя тревоги.';
    if (unsafeOuting(s)) return 'Для выхода нужен светлый день без грозы и сильной жары.';
    if (s.huntSearches?.length || activeAnimals(s).some(a=>a.order==='hunt')) return 'Уже есть цель для охоты.';
    if (!foodHuntWorkers(campCrew(s)).hunters.length) return 'Назначьте охотника в работах.';
    return '';
  }
  function setHuntOuting(s,enabled) {
    if (s.result || typeof enabled!=='boolean' || !!s.huntOuting===enabled) return false;
    if (!enabled) {
      if (s.huntOuting.recall) return false;
      if (s.huntOuting.hunter==null) delete s.huntOuting;
      else s.huntOuting.recall=true;
      return true;
    }
    if (huntOutingBlock(s)) return false;
    s.huntOuting={until:s.tick+16};
    return true;
  }
  // Select an edge of the hunter's own view. Score only known terrain
  // and unexplored space beyond it, never the positions of hidden prey.
  function gameLookout(s,c) {
    const radius=sightRadius(s), camp=campPosition(s), sight=vision(s);
    const range=huntLimits(c).search;
    const previous=paths(s,c.pos,foodHazards(s));
    let best, score=-Infinity;
    for (let dy=-radius;dy<=radius;dy++) for (let dx=-radius;dx<=radius;dx++) {
      const d2=dx*dx+dy*dy;
      if (d2>radius*radius || d2<9) continue;
      const pos=c.pos+dx+dy*W;
      if (!sight.visible[pos] || pos%W!==c.pos%W+dx || distance(camp,pos)>range ||
          !standable(s.tiles[pos],s.tiles) || !availableTo(s,pos) || s.tiles[pos].order ||
          previous[pos]<0 || previous.steps[pos]>10 || workCellTaken(s,c,pos)) continue;
      const edge=neighbors(pos);
      const novelty=edge.filter(p=>!exploredCell(s,p)).length;
      const cover=edge.some(p=>sight.visible[p] && ['tree','pond','fishing'].includes(s.tiles[p].type));
      const value=novelty*5+(cover?3:0)+distance(camp,pos)*.5+d2/16+
        valleySample(s.seed,pos,s.tick)-(s.lastLookout===pos?10:0);
      if (value<=score) continue;
      const path=route(previous,c.pos,pos,false);
      if (!path || path.some(p=>!sight.visible[p] || distance(camp,p)>range)) continue;
      best={path,pos};
      score=value;
    }
    return best;
  }
  function updateHuntOuting(s,group) {
    const outing=s.huntOuting;
    if (!outing) return;
    if (outing.hunter!=null && !group.some(c=>c.id===outing.hunter && c.task?.scouting)) {
      delete s.huntOuting;
      return;
    }
    if (outing.recall) return;
    const reason=huntOutingBlock(s);
    if (reason || s.tick>=outing.until) {
      if (outing.hunter==null) note(s,reason || 'Никто не успел выйти на охоту.','story','trails');
      else if (!reason) outing.timedOut=true;
      setHuntOuting(s,false);
    }
  }
  function scoutForGame(s,c,task) {
    const outing=s.huntOuting;
    if (!outing) { c.task=null; return; }
    const range=huntLimits(c).search;
    if (outing.hunter==null) {
      outing.hunter=c.id;
      outing.huntStarted=s.tick;
      outing.until=s.tick+range;
    }
    const blocked=foodHazards(s);
    const cutOff=task.path.some(p=>!passable(s.tiles[p]) || blocked.has(p) ||
      !task.returning && distance(campPosition(s),p)>range);
    if (!task.returning && !outing.recall && !cutOff && c.energy>=25 && c.hp>=50 && c.hunger<48) {
      if (takeNearbyGame(s,outing.fieldOnly,outing.auto,c)) {
        delete s.huntOuting;
        return;
      }
      if (!task.path.length && task.legs<4) {
        const next=gameLookout(s,c);
        if (next) {
          Object.assign(task,next);
          task.legs++;
          s.lastLookout=next.pos;
        }
      }
      if (task.path.length) { walkSteps(s,c,task.path); return; }
    }
    if (!task.returning || cutOff) {
      if (!task.returning) {
        const reason=outing.timedOut?'Зайцев и оленей не нашли за отведённое время':outing.recall?'Поиск остановлен':cutOff?'Дорога перекрыта':
          task.path.length?'Нужен отдых':task.legs?'Зайцев и оленей не нашли':'Нет безопасного пути для поиска';
        note(s,reason+'. '+c.name+' возвращается в лагерь.','story','trails',{person:c.id});
      }
      outing.recall=task.returning=true;
      task.pos=campGround(s);
      task.path=route(paths(s,c.pos,blocked),c.pos,task.pos,false);
      if (!task.path) note(s,c.name+' не может пройти в лагерь.','bad','trails',{person:c.id});
    }
    if (task.path?.length) walkSteps(s,c,task.path);
    if (!task.path?.length) { delete s.huntOuting; c.task=null; }
  }
  function foodHuntWorkers(crew) {
    const workers = crew.filter(c => !c.casualty && !c.drafted);
    const hunters = workers.filter(c => workPriority(c, 'hunt'));
    return { hunters, cook: workers.some(c => workPriority(c, 'cook')), fieldHunter: hunters.some(c => has(c, 'trailButcher')) };
  }
  function foodHuntStatus(s, crew, workers) {
    if (!foodHuntEnabled(s) || s.result) return 'off';
    if (guardingThreat(s)) return 'danger';
    if (s.huntOuting) return 'scouting';
    crew ??= campCrew(s);
    workers ??= foodHuntWorkers(crew);
    if (!workers.hunters.length) return 'hunter';
    if (s.huntSearches?.length || activeAnimals(s).some(animal => animal.order === 'hunt')) return 'processing';
    const camp = campPosition(s), reserve = s.stock.food + mealCount(s);
    const target = crew.length * 8;
    if (reserve >= target) return 'covered';
    const nearby = s.piles.reduce((total, pile) => total +
      (stockKey(pile.key) === 'food' && distance(camp, pile.pos) <= nearbyFoodRadius ? pile.amount : 0), 0);
    if (reserve + nearby >= target) return 'covered';
    if (s.tick < (s.foodHuntAt ?? 0)) return 'rest';
    if (unsafeOuting(s)) return 'weather';
    const dedicated=workers.hunters.some(c=>workPriority(c,'hunt')===1);
    if (!dedicated && !workers.fieldHunter && !buildings(s,'butcherTable')) {
      // When the crew has another food source, finish the first shelter
      // and bring in the next crop before sending a generalist into the woods.
      if (reserve+nearby>=crew.length && shelters(s)<crew.length &&
          [...orderedPositions(s)].some(pos=>['wall','door','roof','bed','sleepSpot'].includes(blueprint(s.tiles[pos])))) return 'building';
      if (crew.some(c=>!c.casualty && workPriority(c,'farm'))) {
        const fields=crops.flatMap(type=>[...tilePositions(s,type)]).filter(pos=>
          distance(pos,camp)<=nearbyFoodRadius && !hasObjectOrder(s.tiles[pos]));
        // A long blind search can cost a small crew the harvest. A fresh
        // print gives them a lead worth checking before it disappears.
        if (fields.length>=Math.max(2,crew.length-1) && fields.some(pos=>cropNeedsSowing(s.tiles[pos]) ||
            cropRemaining(s,s.tiles[pos])<=DAY/2) && !visibleTracks(s).some(mark=>
              ['rabbit','deer'].includes(mark.kind) && mark.until>s.tick && distance(camp,mark.pos)<=campHuntRange(s))) return 'harvest';
      }
    }
    return 'looking';
  }
  function scheduleFoodHunt(s) {
    if (!foodHuntEnabled(s) || s.result) return;
    const crew = campCrew(s), workers = foodHuntWorkers(crew), status = foodHuntStatus(s, crew, workers);
    if (status === 'danger' || status==='processing' && unsafeOuting(s)) {
      for (const animal of s.animals) if (animal.foodHunt && (status==='danger' || animal.huntStarted==null))
        orderAnimal(s, animal.id, null);
    }
    if (status !== 'looking') return;
    const fieldOnly = workers.fieldHunter && (!canProcessGame(s,workers) || carcassCount(s)>0);
    if (!takeNearbyGame(s,fieldOnly,true) && setHuntOuting(s,true)) {
      Object.assign(s.huntOuting,{auto:true,fieldOnly});
      s.foodHuntAt=s.tick+DAY;
      note(s,'Пополняем запасы. Охотник проверит окрестности лагеря.','story','trails');
    }
  }
  function canProcessGame(s,workers=foodHuntWorkers(campCrew(s))) {
    if (!workers.cook || !buildings(s,'butcherTable')) return false;
    const field=paths(s,campPosition(s));
    return [...tilePositions(s,'butcherTable')].some(pos=>!s.tiles[pos].order &&
      routeEnd(field,pos,outsideBuilding(buildingCells(s,pos)))!==undefined);
  }
  function takeNearbyGame(s,fieldOnly,auto,hunter) {
    const camp=campPosition(s), animals=activeAnimals(s);
    const reach=hunter ? huntLimits(hunter).pursuit : campHuntRange(s,fieldOnly);
    const danger = animals.filter(a=>activeHostile(a) && inHuntSight(s,a));
    let access;
    const pathTo=pos=>{
      if (!hunter) return [];
      const path=route(access ??= paths(s,hunter.pos,foodHazards(s)),hunter.pos,pos,true);
      return path && !path.some(p=>distance(camp,p)>reach) ? path : null;
    };
    const prey = animals.filter(animal => ['rabbit', 'deer'].includes(animal.kind) && !animal.order && !animal.threat &&
      !domesticated(animal) && distance(camp, animal.pos) <= reach && inHuntSight(s,animal) && !danger.some(enemy => distance(enemy.pos, animal.pos) < 5))
      .sort((a, b) => distance(camp, a.pos) - distance(camp, b.pos) || a.id - b.id);
    let path;
    const animal = prey.find(candidate => (path=pathTo(candidate.pos)) && orderAnimal(s, candidate.id, 'hunt'));
    if (!animal) {
      const mark=huntSigns(s).find(m=>['deer','rabbit'].includes(m.kind) && distance(camp,m.pos)<=reach &&
        !danger.some(enemy=>distance(enemy.pos,m.pos)<5) && (m.until>s.tick ||
          (hunter ? trailReader(hunter) : campCrew(s).some(c=>trailReader(c) && (!fieldOnly || has(c,'trailButcher'))))) &&
        (path=pathTo(m.pos)));
      if (!mark || !trackGame(s,mark.animal,mark.tick)) return false;
      Object.assign(s.huntSearches.at(-1),{foodHunt:!!auto,fieldHunt:!!fieldOnly});
      if (hunter) {
        s.huntSearches.at(-1).huntStarted=s.huntOuting.huntStarted;
        hunter.task={job:'hunt',tracking:mark.animal,pos:mark.pos,path,work:0};
      }
      if (auto) s.foodHuntAt=s.tick+DAY;
      note(s,hunter?hunter.name+' берёт след.':'Охотники ищут дичь по следам.','story','trails',{pos:mark.pos});
      return true;
    }
    if (hunter) {
      animal.huntStarted=s.huntOuting.huntStarted;
      hunter.task={job:'hunt',animal:animal.id,pos:animal.pos,path,work:0};
    }
    if (auto) { animal.foodHunt=true; s.foodHuntAt=s.tick+DAY; }
    if (fieldOnly) animal.fieldHunt = true;
    note(s,hunter?hunter.name+' замечает добычу · '+animalName(animal)+'.':'Охота для запасов · '+animalName(animal)+'.', 'story', 'trails');
    return true;
  }
  function milkReady(s, animal) {
    if (animal.kind !== 'goat' || animal.pen === undefined || s.tick < (animal.milkAt ?? 0) || s.stock.food >= protectedFood(s)) return false;
    if (s.weather === 'storm' && !herdRefuge(s,animal)?.sheltered) return false;
    const feed = livestockFeeding(s, animal);
    return !!feed && !feed.hungry;
  }
  function roamingSteps(animal, available) {
    if (animal.transitFrom === undefined) return available;
    const forward = available.filter(pos => pos !== animal.transitFrom);
    return forward.length ? forward : available;
  }
  function stepAnimal(s, animal, pos, occupied) {
    if (s.visionEnabled && pos!==animal.pos && !animal.threat && wildlifeHabitat[animal.kind] && !domesticated(animal)) {
      const mark=sighting(s,animal);
      if (s.weather==='cold') mark.until+=6;
      (s.gameTracks ??= []).push(mark);
    }
    occupied.delete(animal.pos);
    if (pos !== animal.pos) animal.facing = settlerFacing(animal, pos);
    if (standable(s.tiles[pos], s.tiles)) delete animal.transitFrom;
    else animal.transitFrom = animal.pos;
    animal.pos = pos;
    occupied.add(pos);
  }
  // A frightened goat can seek cover inside the fence, but only a keeper
  // opens a closed gate. Flood just this pen, taking a single step per tick.
  function shelterInPen(s, animal, area, occupied) {
    const cover = new Set(penCover(s,area));
    if (!cover.size) return false;
    if (cover.has(animal.pos)) {
      animal.behavior = 'sheltered';
      delete animal.fearUntil;
      return true;
    }
    for (const c of campCrew(s)) if (c.task?.job === 'lead') cover.delete(c.task.refuge);
    const blocked = foodHazards(s), queue = [animal.pos], first = new Map([[animal.pos,animal.pos]]);
    for (let i=0; i<queue.length; i++) {
      const cell = queue[i];
      for (const pos of neighbors(cell)) {
        if (first.has(pos) || !area.region.has(pos) || occupied.has(pos) || blocked.has(pos) || !passable(s.tiles[pos])) continue;
        const step = cell === animal.pos ? pos : first.get(cell);
        if (cover.has(pos)) {
          animal.behavior = 'seekingCover';
          if (crossObject(s,animal,step,1)) stepAnimal(s,animal,step,occupied);
          if (animal.pos === pos) {
            animal.behavior = 'sheltered';
            delete animal.fearUntil;
          }
          return true;
        }
        first.set(pos,step);
        queue.push(pos);
      }
    }
    return false;
  }
  // Only an actual breach or a gate held open can release a goat. A
  // keeper walking through a normal gate must never scare the herd out.
  function boltThroughGate(s, animal, occupied, released) {
    const clear = pos => !occupied.has(pos) && !foodHazards(s).has(pos) && availableTo(s,pos);
    if (animal.boltStep !== undefined) {
      const outside = animal.pos + animal.boltStep;
      delete animal.boltStep;
      if (!entrances.includes(s.tiles[animal.pos].type) || !neighbors(animal.pos).includes(outside) ||
          !standable(s.tiles[outside],s.tiles) || !clear(outside)) return false;
      stepAnimal(s,animal,outside,occupied);
      return true;
    }
    if (!released) return false;
    for (const gate of neighbors(animal.pos)) {
      if (!openEntrance(s.tiles[gate]) || !clear(gate)) continue;
      const outside = 2*gate - animal.pos;
      if (!neighbors(gate).includes(outside) || !standable(s.tiles[outside],s.tiles) || !clear(outside)) continue;
      animal.boltStep = gate - animal.pos;
      stepAnimal(s,animal,gate,occupied);
      return true;
    }
    return false;
  }
  function moveLivestock(s, animal, occupied, led, milker, startled) {
    animal.domestic = true;
    if (s.weather !== 'storm' && animal.stormAt !== undefined) {
      delete animal.stormAt;
      delete animal.fearUntil;
      delete animal.boltStep;
    }
    if (led.has(animal.id)) { animal.behavior = 'led'; return; }
    if (animal.call || animal.kind !== 'goat') {
      const person = campCrew(s).find(c=>c.id === (animal.call?.person ?? animal.bondedTo) && !c.casualty);
      if (animal.call && (!person || animal.call.until <= s.tick || animal.pen !== undefined)) delete animal.call;
      if (person && (animal.call || animal.kind !== 'goat')) {
        const dist = distance(animal.pos,person.pos);
        animal.behavior = animal.call ? 'following' : 'companion';
        if (dist <= 1) {
          if (animal.call) { person.mood = clamp(person.mood+2); delete animal.call; }
          else if ((s.tick+animal.id)%12===0) person.recreation=clamp(relaxation(person)+2);
          return;
        }
        if (dist <= 18 && (animal.call || dist > 3 && !(s.tick%2))) {
          const field = localDistances(s,person.pos,20,true);
          const next = neighbors(animal.pos).filter(p=>hostileWalkable(s.tiles[p]) && !occupied.has(p) && field.has(p))
            .sort((a,b)=>field.get(a)-field.get(b))[0];
          if (next !== undefined && field.get(next) < (field.get(animal.pos) ?? Infinity) && crossObject(s,animal,next,1)) stepAnimal(s,animal,next,occupied);
        }
        return;
      }
    }
    const area = animal.pen === undefined ? null : pens(s).get(animal.pen);
    const contained = area?.capacity && availableTo(s,animal.pen) && area.region.has(animal.pos);
    const released = !contained && animal.pen !== undefined;
    if (released) {
      delete animal.pen;
      if (s.weather !== 'storm') note(s, 'Домашняя коза осталась без закрытого загона.', 'bad', 'people', {animal:animal.id});
    }
    if (animal.kind === 'goat' && s.weather === 'storm') {
      if (contained && shelterInPen(s,animal,area,occupied)) return;
      if (animal.stormAt === undefined) {
        animal.stormAt = s.tick;
        const nature = Life.animalMind(worldOf(s),animal).temperament;
        animal.fearUntil = s.tick + [5,7,10,4][nature];
        if (!startled.has(s)) startled.set(s,[]);
        startled.get(s).push(animal);
      }
      if (animal.fearUntil > s.tick) {
        animal.behavior = 'startled';
        if (boltThroughGate(s,animal,occupied,released)) return;
        const stranger = campCrew(s).find(c => c.task?.job === 'lead' && c.task.animal === animal.id &&
          distance(c.pos,animal.pos) <= 1 && !knowsKeeper(animal,c));
        if (stranger) {
          const away = neighbors(animal.pos).find(pos => !occupied.has(pos) && standable(s.tiles[pos],s.tiles) &&
            (contained ? area.cells.has(pos) : !entrances.includes(s.tiles[pos].type)) &&
            !foodHazards(s).has(pos) && distance(pos,stranger.pos) > distance(animal.pos,stranger.pos));
          if (away !== undefined) stepAnimal(s,animal,away,occupied);
          stranger.task = null;
          effect(s,animal.pos,'bonus','Боится незнакомца');
          note(s,'Коза отступает от незнакомого пастуха. Позовите того, кому она доверяет.',
            'story','people',{animal:animal.id,person:stranger.id});
        }
        return;
      }
    }
    const feed = contained ? livestockFeeding(s, animal) : null;
    animal.behavior = !feed ? 'loose' : feed.grazes ? 'grazing' : feed.hungry ? 'hungry' : 'fed';
    if (contained && milker && distance(milker.pos, animal.pos) <= 1) return;
    if ((s.tick + animal.id) % 3) return;
    const nearby = neighbors(animal.pos).filter(pos => {
      const tile = s.tiles[pos];
      return !occupied.has(pos) && !fireAt(s,pos) && (contained ? area.region.has(pos) && passable(tile) :
        passable(tile) && (!entrances.includes(tile.type) || openEntrance(tile)));
    });
    if (!nearby.length) return;
    const pending = animal.crossing?.pos;
    const forward = roamingSteps(animal, nearby);
    const candidates = forward.filter(pos => standable(s.tiles[pos], s.tiles));
    const options = candidates.length ? candidates : forward;
    const pos = nearby.includes(pending) ? pending : options[Math.floor(valleySample(s.seed ^ animal.id, s.tick, animal.pos) * options.length)];
    if (!crossObject(s, animal, pos, 3)) return;
    stepAnimal(s, animal, pos, occupied);
  }
  function moveAnimals(s) {
    if (s.gameTracks?.length) {
      const wash=s.weather==='storm' ? 2 : s.weather==='rain' ? 1 : 0;
      if (wash) for (const mark of s.gameTracks) mark.until-=wash;
      s.gameTracks=s.gameTracks.filter(mark=>s.tick<mark.until+readerBonus);
    }
    const animals = s.animals.filter(onMapAnimal);
    const wild = animals.filter(animal => !animal.threat && !domesticated(animal));
    const occupied = new Set(animals.map(animal => animal.pos));
    const crew = colonies(s).flatMap(campCrew);
    const peopleAt = new Set(crew.map(person => person.pos));
    const led = new Set(crew.filter(person => person.task?.job === 'lead' && person.task.leading).map(person => person.task.animal));
    const milkers = new Map(crew.filter(person => person.task?.job === 'milk' || person.task?.treat).map(person => [person.task.animal, person]));
    const startled = new Map();
    for (const animal of s.animals ?? []) {
      animal.from = animal.pos;
      if (animal.threat) continue;
      if (animal.kind === 'wolf') {
        if (!animal.defeated) moveWolf(s, animal, crew, occupied, peopleAt);
        continue;
      }
      if (movementPaused(s,animal)) { animal.behavior = 'staggered'; continue; }
      if (domesticated(animal)) {
        moveLivestock(colonies(s).find(g => colonyId(g) === animal.handler) ?? s, animal, occupied, led, milkers.get(animal.id), startled);
        continue;
      }
      if (animal.returnAt !== undefined) {
        if (s.tick < animal.returnAt) continue;
        const reachable = paths(s, campPosition(s));
        const spot = s.tiles.findIndex((tile, pos) => distance(pos, animal.origin) <= 4 && reachable[pos] >= 0 &&
          bareGround(tile) && !tile.floor && !tile.order && !occupied.has(pos) && !peopleAt.has(pos));
        if (spot < 0) continue;
        animal.pos = animal.from = spot;
        occupied.add(spot);
        delete animal.returnAt;
        delete animal.hp;
        delete animal.behavior;
        delete animal.waterSource;
        delete animal.alarmUntil;
        delete animal.alertAfter;
        delete animal.trust; delete animal.reaction; delete animal.fearUntil; delete animal.nextVisit;
        continue;
      }
      const { range, alert, pace, food } = wildlifeHabitat[animal.kind];
      const worker = crew.find(c => c.task?.animal === animal.id);
      const stalking = worker?.task.job === 'hunt' && (animal.kind === 'deer' || animal.kind === 'rabbit') && has(worker, 'quietStalk');
      if (worker?.task.job === 'tame' && distance(worker.pos,animal.pos) <= 3 && !(animal.fearUntil > s.tick)) {
        animal.behavior = 'wary';
        if (animal.temperament===0 && animal.approach!=='watch' && s.weather!=='storm') {
          const closer=neighbors(animal.pos).find(pos=>!occupied.has(pos) && !peopleAt.has(pos) &&
            bareGround(s.tiles[pos]) && !s.tiles[pos].order && !fireAt(s,pos) &&
            distance(worker.pos,pos)<distance(worker.pos,animal.pos));
          if (closer!==undefined && crossObject(s,animal,closer,1)) stepAnimal(s,animal,closer,occupied);
        }
        continue;
      }
      if (worker && standable(s.tiles[animal.pos], s.tiles) && distance(worker.pos, animal.pos) <= (stalking ? 3 : 1)) {
        if (stalking && !worker.task.stalked) {
          worker.task.stalked = true;
          effect(s, animal.pos, 'bonus', 'Тихое приближение!');
        }
        animal.behavior = animal.kind === 'boar' ? 'guarding' : food;
        delete animal.waterSource;
        continue;
      }
      const threat = crew.reduce((closest, person) => !closest || distance(person.pos, animal.pos) < distance(closest.pos, animal.pos) ?
        person : closest, null);
      const threatNear = threat && distance(threat.pos, animal.pos) <= alert;
      const herd = animal.kind === 'deer' ? wild.filter(other => other !== animal && other.kind === 'deer' &&
        distance(animal.pos, other.pos) <= 8) : [];
      if (alert && s.tick >= (animal.alertAfter ?? 0) && (threatNear || herd.some(other =>
        other.alarmUntil > s.tick && distance(other.pos, animal.pos) <= 3))) {
        animal.alarmUntil = s.tick + (animal.kind === 'deer' ? 6 : 4);
        animal.alertAfter = s.tick + 16;
      }
      const hour = (s.tick % DAY + 12) % DAY;
      const nocturnal = animal.kind === 'boar';
      const dark = hour >= 40 || hour < 12;
      const behavior = s.tick < (animal.alarmUntil ?? 0) ? 'fleeing' :
        hour >= 29 && hour < 37 ? 'drinking' : dark !== nocturnal ? 'resting' : food;
      if (behavior !== animal.behavior) {
        delete animal.waterSource;
        if (behavior === 'drinking') {
          const x = animal.pos % W, y = Math.floor(animal.pos / W);
          let best = Infinity;
          for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
            if (x + dx < 0 || x + dx >= W || y + dy < 0 || y + dy >= H) continue;
            const pos = at(x + dx, y + dy);
            const steps = Math.abs(dx) + Math.abs(dy);
            const type = s.tiles[pos].type;
            if (steps < best && ['pond', 'water', 'fishing'].includes(type)) {
              animal.waterSource = pos;
              best = steps;
            }
          }
        }
      }
      animal.behavior = behavior;
      const fleeing = animal.behavior === 'fleeing';
      const period = fleeing ? 2 : animal.behavior === 'resting' ? pace + 3 : pace;
      if ((s.tick + animal.id) % period) continue;
      const standing = standable(s.tiles[animal.pos], s.tiles);
      const spots = roamingSteps(animal, neighbors(animal.pos).filter(pos => {
        const tile = s.tiles[pos];
        const accessible = hostileWalkable(tile) && (!standing || !standable(tile, s.tiles) || entrances.includes(tile.type) ||
          !tile.floor && !tile.order && !tile.stockpile && (bareGround(tile) || ['reeds', 'wildHerbs'].includes(tile.type)));
        return distance(animal.origin, pos) <= range + (fleeing ? 3 : 0) && accessible && !occupied.has(pos) && !peopleAt.has(pos);
      }));
      if (standing) spots.unshift(animal.pos);
      if (!spots.length) continue;
      const score = pos => {
        const drift = valleySample(s.seed ^ animal.id, pos % W + s.tick * 3, Math.floor(pos / W));
        const homePenalty = Math.max(0, distance(pos, animal.origin) - range + 2) * 4;
        const crossing = pos === animal.pos ? 0 : (travelCost(s, animal.pos, pos) - 1) * 2;
        if (fleeing && threat) return distance(pos, threat.pos) * 9 + habitatScore(s, pos, 'resting', animal.kind) + drift - crossing;
        const herdDistance = herd.length ? Math.min(...herd.map(other => distance(pos, other.pos))) : 0;
        const water = animal.waterSource === undefined ? 0 : -distance(pos, animal.waterSource) * 4;
        return habitatScore(s, pos, animal.behavior, animal.kind) + water +
          (herdDistance ? -Math.abs(herdDistance - 2) * 2 : 0) +
          drift * 5 - homePenalty - crossing + (pos === animal.pos && animal.behavior === 'resting' ? 2 : 0);
      };
      let choice = spots[0], best = score(choice);
      for (let i = 1; i < spots.length; i++) {
        const value = score(spots[i]);
        if (value > best) { best = value; choice = spots[i]; }
      }
      if (spots.includes(animal.crossing?.pos)) choice = animal.crossing.pos;
      if (!crossObject(s, animal, choice, period)) continue;
      stepAnimal(s, animal, choice, occupied);
    }
    for (const [seat, goats] of startled) {
      const cause = goats.some(a => a.pen === undefined) ? 'Проверьте ограду и калитку.' : 'В загоне не хватает доступной крыши.';
      const alarm = goats.length===1 ? 'Гроза напугала козу.' : 'Гроза напугала стадо. Без укрытия · ' + goats.length + '.';
      note(seat, alarm + ' ' + cause + ' Дойка под открытым небом остановлена.',
        'bad','people',{animal:goats[0].id});
    }
  }
  function moveWolf(s, wolf, crew, occupied, peopleAt) {
    const targets = crew.filter(c => !c.dead && !c.casualty && c.hp > 0 && distance(c.pos, wolf.origin) <= denRadius &&
      distance(c.pos, wolf.pos) <= 5).sort((a, b) => distance(a.pos, wolf.pos) - distance(b.pos, wolf.pos));
    const victim = challengedTarget(s, wolf, targets) ?? targets[0];
    if (victim && distance(victim.pos, wolf.pos) <= 1 && standable(s.tiles[wolf.pos], s.tiles)) {
      attackHostile(colonies(s).find(g => g.colonists.includes(victim)) ?? s, wolf, victim);
      return;
    }
    delete wolf.biteAt;
    if (movementPaused(s,wolf)) { wolf.behavior = 'staggered'; return; }
    wolf.behavior = wolf.crossing ? 'crossing' : victim ? 'stalking' : 'roaming';
    const period = victim ? 2 : 5;
    if ((s.tick + wolf.id) % period) return;
    const spots = roamingSteps(wolf, neighbors(wolf.pos).filter(pos => {
      const tile = s.tiles[pos];
      return distance(pos, wolf.origin) <= denRadius && (entrances.includes(tile.type) ? tile.doorOpen : passable(tile)) &&
        !occupied.has(pos) && !peopleAt.has(pos);
    }));
    if (standable(s.tiles[wolf.pos], s.tiles)) spots.unshift(wolf.pos);
    if (!spots.length) return;
    const focus = victim?.pos ?? wolf.origin;
    const score = pos => -distance(pos, focus) * (victim ? 5 : .55) +
      valleySample(s.seed ^ wolf.id, pos % W + s.tick, Math.floor(pos / W)) * 3 -
      (pos === wolf.pos ? 0 : (travelCost(s, wolf.pos, pos) - 1) * 2);
    const best = spots.includes(wolf.crossing?.pos) ? wolf.crossing.pos : spots.sort((a, b) => score(b) - score(a))[0];
    if (!crossObject(s, wolf, best, period)) return;
    stepAnimal(s, wolf, best, occupied);
  }
  function assignPatrol(s, id, den) {
    const site = s.outposts?.[den];
    const person = campCrew(s).find(c => c.id === id);
    if (!site || site.cleared || den === 'outlandRuins' || !person || s.result ||
        person.hp < 55 || !workPriority(person, 'combat')) return false;
    const path = findPath(s, person.pos, site.pos);
    if (!path) return false;
    clearTactics(person);
    person.patrol = site.pos;
    delete person.drafted;
    delete person.recovery;
    person.task = { job: 'patrol', pos: site.pos, path };
    return true;
  }
  function recallPatrol(s, id) {
    const person = campCrew(s).find(c => c.id === id && c.patrol !== undefined);
    if (!person) return false;
    endPatrol(s, person);
    return true;
  }
  function setDraft(s, id, enabled) {
    const person = campCrew(s).find(c => c.id === id);
    if (!person || person.casualty || s.result || journeyOf(s, person) || !!person.drafted === enabled) return false;
    if (enabled) person.drafted = true;
    else delete person.drafted;
    clearTactics(person);
    delete person.patrol;
    delete person.recovery;
    person.task = null;
    return true;
  }
  function orderMove(s, id, pos, append = false) {
    return orderMoveGroup(s, [id], pos, append) > 0;
  }
  function movementDestinations(s, crew, pos, append) {
    if (s.result || !Number.isInteger(pos) || !standable(s.tiles[pos], s.tiles) || !crew.length) return [];
    const radius = Math.max(2, Math.ceil(Math.sqrt(crew.length)) + (crew.length > 1 ? 2 : 0));
    const candidates = [...localDistances(s, pos, radius - 1, true)].filter(([cell]) => standable(s.tiles[cell], s.tiles));
    const inBattle = crew.some(fighting);
    const reserved = new Set(s.animals.filter(a => onMapAnimal(a) && (combatAnimal(a) || inBattle)).map(a => a.pos));
    const selected = new Set(crew);
    const others = inBattle ? colonies(s).flatMap(campCrew) : campCrew(s);
    for (const person of others) {
      const task = person.task;
      if (task?.workCell !== undefined) reserved.add(task.workCell);
      if (selected.has(person)) continue;
      if (!task?.path?.length) reserved.add(person.pos);
      if (task?.job === 'move') reserved.add(task.pos);
    }
    const startFor = person => append && person.task?.job === 'move' ? person.task.pos : person.pos;
    const assignments = [];
    for (const person of [...crew].sort((a, b) => distance(startFor(a), pos) - distance(startFor(b), pos))) {
      const start = startFor(person);
      const options = candidates.filter(([cell]) => !reserved.has(cell)).sort((a, b) => a[1] - b[1] ||
        distance(start, a[0]) - distance(start, b[0]));
      if (!options.length) break;
      let end = options[0][0], path = findPath(s, start, end);
      if (!path && options.length > 1) {
        const field = paths(s, start);
        end = options.find(([cell]) => field[cell] >= 0)?.[0];
        if (end !== undefined) path = route(field, start, end, false);
      }
      if (!path) continue;
      reserved.add(end);
      assignments.push({ person, end, path });
    }
    return assignments;
  }
  function planMoveGroup(s, ids, pos, append = false) {
    const crew = campCrew(s).filter(c => ids.includes(c.id) && controllable(s,c));
    return movementDestinations(s, crew, pos, append);
  }
  function orderMoveGroup(s, ids, pos, append = false) {
    const assignments = planMoveGroup(s, ids, pos, append);
    for (const { person, end, path } of assignments) {
      const prior = append && person.task?.job === 'move' ? person.task : null;
      clearTactics(person);
      delete person.patrol;
      delete person.recovery;
      const waypoints = prior ? [...(prior.waypoints ?? [prior.pos]), end] : [end];
      person.task = { job: 'move', manual: true, pos: end, waypoints, path: prior ? [...prior.path, ...path] : path };
    }
    return assignments.length;
  }
  // Animal and resident IDs overlap. Store the target's kind in the task and
  // resolve its current actor every tick, including people represented by a raid actor.
  const personFocus = id => 'person/' + id;
  const attackReputation = 15;
  function attackTarget(s, id, type) {
    const world = worldOf(s);
    if (type === 'animal') return world.animals.find(a => a.id === id && onMapAnimal(a));
    if (type !== 'person') return null;
    const local = campCrew(world).find(person => person.id === id);
    const entry = local ? { person: local, group: world, pos: local.pos } :
      visibleVisitors(world, vision(s)).find(visitor => visitor.person.id === id);
    if (!entry || entry.person.dead || entry.person.hp <= 0) return null;
    return entry.raider ?? { ...entry, id: personFocus(id) };
  }
  function attackOwner(s, enemy) {
    if (enemy.person) return enemy.group;
    const owner = domesticated(enemy) ? enemy.handler ?? -1 : enemy.faction;
    if (owner !== undefined) return colonies(s).find(seat => colonyId(seat) === owner);
  }
  function attackName(s, c) {
    const task = c.task;
    if (task?.job !== 'engage') return '';
    const enemy = task.settler !== undefined ? attackTarget(s, task.settler, 'person') : attackTarget(s, task.animal, 'animal');
    return !enemy ? '' : enemy.person?.name ?? animalName(enemy);
  }
  function stopAttack(s, ids) {
    let stopped = 0;
    for (const c of campCrew(s)) if (ids.includes(c.id) && c.task?.job === 'engage') {
      if (c.task.autoDefense && guardingThreat(s)) (s.threats.active.stoodDown ??= []).push(c.id);
      c.task = null;
      delete c.defense;
      clearTactics(c);
      stopped++;
    }
    return stopped;
  }
  function orderAttack(s, ids, targetId, type = 'animal') {
    if (s.result || !Array.isArray(ids) || targetId == null) return 0;
    const enemy = attackTarget(s, targetId, type);
    if (!enemy || !tacticVisible(s, enemy)) return 0;
    const owner = attackOwner(s, enemy);
    let ordered = 0;
    for (const c of campCrew(s)) {
      if (!ids.includes(c.id) || !canPursue(s, c) || c === enemy.person ||
          c.task?.job === 'engage' && c.task.manual && c.combatFocus === enemy.id) continue;
      const allies = weaponKind(c) === 'sling' ? alliesInLine(s, c) : null;
      const path = canStrikeHostile(s, c, enemy, allies) ? [] : findPath(s, c.pos, enemy.pos, true);
      if (!path) continue;
      dropCarried(s, c);
      clearTactics(c);
      delete c.patrol;
      delete c.recovery;
      delete c.defense;
      c.combatFocus = enemy.id;
      const target = enemy.person ? { settler: enemy.person.id } : { animal: enemy.id };
      c.task = { job: 'engage', manual: true, ...target, pos: enemy.pos, path };
      ordered++;
    }
    if (ordered && owner && owner !== s) {
      const before = relation(s, owner).reputation;
      updateRelation(s, owner, -attackReputation);
      const after = relation(s, owner).reputation;
      const name = enemy.person?.name ?? animalName(enemy);
      note(s, 'Цель атаки · ' + name + '. ' + (owner.name ?? 'Соседний лагерь') + ' · отношения ' + before + ' → ' + after + '.', 'bad', 'people');
    }
    return ordered;
  }
  const guardingThreat = s => !s.result && s.threats?.active && s.threats.active.phase !== 'retreat';
  const attackResponse = c => c.attackResponse ?? 'fight';
  const readyToFight = c => attackResponse(c)==='fight' && workPriority(c,'combat') && c.hp>=27 && c.energy>=14 && !isRecovering(c);
  function endResponse(c) {
    if (!c.task?.autoDefense) return;
    clearTactics(c);
    c.task=null;
    delete c.defense;
  }
  function setAttackResponse(s,id,response) {
    const c=living(s).find(person=>person.id===id);
    if (!c || !['fight','flee'].includes(response) || attackResponse(c)===response) return false;
    c.attackResponse=response;
    const threat=s.threats?.active;
    if (threat?.stoodDown) threat.stoodDown=threat.stoodDown.filter(person=>person!==id);
    endResponse(c);
    if (c.task?.job==='hide' || response==='flee' && c.task?.autoPost) c.task=null;
    if (!c.drafted && !committed(c) && c.task?.job!=='guard') delete c.defense;
    return true;
  }
  function canGuard(s, c) {
    return !committed(c) && !c.dead && !c.casualty && !c.drafted && !isRecovering(c) && c.patrol === undefined && !journeyOf(s, c) &&
      c.hp >= 45 && c.energy >= 24 && workPriority(c, 'combat') &&
      (c.task?.autoDefense || !['heal', 'rescue', 'recover', 'retreat', 'clearSite', 'lead', 'move', 'engage'].includes(c.task?.job));
  }
  function availableGuards(s) {
    return guardingThreat(s) ? campCrew(s).filter(c => canGuard(s, c)) : [];
  }
  function guardStatus(s) {
    if (!guardingThreat(s)) return null;
    const guards = campCrew(s).filter(c => c.task?.job === 'guard');
    if (!guards.length) return null;
    const center = guards.some(c => !c.task.plannedPost) ? s.guardPoint : undefined;
    return { pos: center ?? guards[0].task.pos, posts: guards.map(c => ({ pos: c.task.pos, ready: c.pos === c.task.pos })) };
  }
  function releaseGuard(s) {
    let released = 0;
    for (const c of s.colonists) if (c.task?.job === 'guard') {
      if (c.task.watch) c.watchRecall = Math.floor(s.tick / DAY);
      c.task = null;
      clearTactics(c);
      released++;
    }
    delete s.guardPoint;
    return released;
  }
  function standDown(s) {
    releaseGuard(s);
    for (const c of s.colonists) {
      endResponse(c);
      if (c.task?.job==='hide') c.task=null;
    }
  }
  const guardPlanPosts = s => s.guardPlan?.posts ?? [];
  const shelterGround = (s, pos, indoors) => {
    const tile = s.tiles[pos];
    return indoors[pos] && (guardGround(tile) || personalBed(tile.type) && !hasObjectOrder(tile));
  };
  function raidShelterRestriction(s, pos) {
    if (s.result || !Number.isInteger(pos) || !shelterGround(s, pos, indoorTiles(s)))
      return 'Выберите свободную клетку в закрытой комнате.';
    if (!findPath(s, campGround(s), pos)) return 'В убежище нужен доступный вход.';
    return '';
  }
  function raidShelterCells(s, anchor) {
    const indoors = indoorTiles(s);
    if (!shelterGround(s, anchor, indoors)) return [];
    const queue = [anchor], seen = new Set(queue);
    for (let i = 0; i < queue.length; i++) for (const pos of neighbors(queue[i])) {
      if (!seen.has(pos) && indoors[pos] && standable(s.tiles[pos], s.tiles)) {
        queue.push(pos);
        seen.add(pos);
      }
    }
    return queue.filter(pos => shelterGround(s, pos, indoors));
  }
  function setRaidShelter(s, pos) {
    if (s.result || (pos === null ? s.guardPlan?.shelter === undefined : raidShelterRestriction(s, pos))) return false;
    const plan = s.guardPlan ??= { posts: [], auto: false };
    if (pos === null) delete plan.shelter;
    else plan.shelter = pos;
    for (const person of campCrew(s)) if (person.task?.job === 'hide') person.task = null;
    return true;
  }
  function raidShelterStatus(s) {
    const pos = s.guardPlan?.shelter;
    if (pos === undefined) return null;
    const refugees = campCrew(s).filter(person => person.task?.job === 'hide' && !person.task.autoDefense);
    const sheltered = refugees.filter(person => person.task.pos === person.pos).length;
    return { pos, slots: raidShelterCells(s, pos).length, sheltered, moving: refugees.length - sheltered };
  }
  function routeCivilians(s, crew, directAttack) {
    const anchor = s.guardPlan?.shelter;
    if (anchor === undefined) return;
    const threat = guardingThreat(s) ? s.threats.active : null;
    const cells = threat || directAttack ? raidShelterCells(s, anchor) : [];
    const warning = threat?.phase === 'warning' ? threat.until - s.tick : 0;
    const planned = new Set(guardPlanPosts(s).map(post => post.id));
    const holdsPost = person => {
      if (person.task?.withdrew) return false;
      if (person.task?.job === 'guard') return person.hp >= 27 && person.energy >= 14 && workPriority(person, 'combat');
      return readyToFight(person) && (!planned.has(person.id) || canGuard(s,person) || person.task?.autoDefense);
    };
    const unsafe = cells.length ? rescueHazards(s) : null;
    const available = new Set(cells.filter(pos => !unsafe.has(pos)));
    for (const person of crew) if (person.drafted || person.casualty || holdsPost(person)) {
      available.delete(person.task?.pos);
      available.delete(person.pos);
    }
    for (const person of crew) if (person.task?.job === 'convalesce' || person.task?.job === 'rescue' && person.task.carrying) {
      available.delete(person.task.pos);
    }
    for (const person of crew) {
      const task = person.task;
      if (task?.job !== 'hide' || task.autoDefense) continue;
      if (holdsPost(person) || !available.has(task.pos) || task.path.some(pos => unsafe.has(pos) || !passable(s.tiles[pos]))) {
        person.task = null;
      } else available.delete(task.pos);
    }
    if (!available.size) return;
    for (const person of crew) {
      if (committed(person) || person.drafted || person.casualty || holdsPost(person) || person.patrol !== undefined || journeyOf(s, person)) continue;
      const withdrew = planned.has(person.id) || person.task?.job === 'guard';
      if (person.task?.job === 'guard') person.task = null;
      if (person.task?.autoDefense) endResponse(person);
      const onFloor = person.task?.job === 'shelter' && s.warmRoom !== undefined && bareGround(s.tiles[person.task.pos]);
      if (rescueProtectedJobs.has(person.task?.job) || person.task?.job === 'hide' ||
          person.task?.job === 'shelter' && !onFloor) continue;
      for (const pos of available) {
        if (!mayUseBed(s, pos, person)) continue;
        let path = findPath(s, person.pos, pos);
        if (path?.some(cell => unsafe.has(cell))) {
          const routes = paths(s, person.pos, unsafe, undefined, undefined, 64);
          path = route(routes, person.pos, pos, false);
        }
        if (!path) continue;
        if (warning > path.length + 4) break;
        person.task = { job: 'hide', pos, path, ...(withdrew ? { withdrew } : {}) };
        available.delete(pos);
        break;
      }
      if (!available.size) break;
    }
  }
  function escapeAttack(s,c,enemies,occupied) {
    // Keep an open escape route even when there is no designated shelter.
    const gap = pos => Math.min(...enemies.map(enemy=>distance(enemy.pos,pos)));
    if (c.task?.autoDefense && c.task.job==='hide' && gap(c.task.pos)>=6 &&
        c.task.path.every(pos=>passable(s.tiles[pos]) && gap(pos)>1)) return;
    const blocked = new Set(enemies.map(enemy=>enemy.pos));
    for (const fire of s.fires ?? []) blocked.add(fire.pos);
    const routes = localDistances(s,c.pos,8,true,blocked);
    let dest=c.pos, best=-Infinity;
    for (const [pos,steps] of routes) {
      if (!standable(s.tiles[pos],s.tiles) || pos!==c.pos && occupied.has(pos)) continue;
      const score = Math.min(7,gap(pos))*5 - steps - distance(pos,campPosition(s))*.2;
      if (score>best) { best=score; dest=pos; }
    }
    const path=[];
    for (let pos=dest; pos!==c.pos;) {
      path.push(pos);
      pos=neighbors(pos).filter(p=>routes.get(p)===routes.get(pos)-1).sort((a,b)=>gap(b)-gap(a))[0];
    }
    occupied.add(dest);
    delete c.defense;
    c.task={job:'hide',autoDefense:true,pos:dest,path:path.reverse()};
  }
  function challengedByAlly(s,enemy,crew) {
    return enemy.challengeUntil>s.tick && crew.some(ally=>ally.id===enemy.challengedBy &&
      !ally.casualty && weaponKind(ally)==='buckler' && canUseTactic(s,ally) && canChallenge(s,ally,enemy));
  }
  function respondToAttack(s,crew,hostiles) {
    const alarm = s.threats.active?.phase==='attack';
    const enemies = alarm ? hostiles.filter(a=>ourThreat(s,a) && activeHostile(a) && tacticVisible(s,a)) : [];
    // Only a deliberate attack on this colony warrants fighting a visitor.
    for (const other of colonies(s)) if (other!==s) for (const attacker of other.colonists) {
      const task=attacker.task;
      if (task?.job!=='engage' || !task.manual || task.settler==null || !crew.some(c=>c.id===task.settler) ||
          attacker.dead || attacker.casualty || !tacticVisible(s,attacker)) continue;
      const target=attackTarget(s,attacker.id,'person');
      if (target?.person===attacker) enemies.push(target);
    }
    const wolves = hostiles.filter(a=>!a.threat && a.kind==='wolf' && activeHostile(a) &&
      crew.some(c=>distance(c.pos,a.pos)<=(a.behavior==='stalking' ? 4 : 1)));
    if (alarm || enemies.length) for (const c of crew) {
      if (c.task?.watch && !readyToFight(c)) c.task=null;
    }
    for (const c of crew) if (c.task?.autoDefense && (!alarm && !enemies.length ||
        c.task.job==='engage' && (!readyToFight(c) || !enemies.some(enemy=>enemy.id===c.combatFocus)))) endResponse(c);
    routeCivilians(s,crew,enemies.length>0);
    if (!alarm && !enemies.length && !wolves.length) return;
    const occupied=new Set(crew.flatMap(c=>[c.pos,c.task?.pos]));
    for (const c of crew) {
      const task=c.task;
      if (c.drafted || c.casualty || c.patrol!==undefined || committed(c) || journeyOf(s,c) ||
          task?.carrying || ['move','rescue','heal','recover','convalesce','capture','lead','firefight','retreat'].includes(task?.job) ||
          !task?.autoDefense && (['guard','hide','engage'].includes(task?.job) || c.combatFocus!=null || c.staffCast)) continue;
      if (!readyToFight(c)) {
        const danger = enemies.concat(wolves.filter(a=>distance(c.pos,a.pos)<=1 ||
          a.behavior==='stalking' && distance(c.pos,a.pos)<=4 && tacticVisible(s,a)));
        if (danger.length) escapeAttack(s,c,danger,occupied);
        continue;
      }
      if (s.threats.active?.stoodDown?.includes(c.id)) continue;
      // In freezing weather intercept at the perimeter instead of marching out into the cold.
      if (alarm && s.weather==='cold' && enemies.length && enemies.every(enemy=>
          !enemy.person && distance(enemy.pos,campPosition(s))>5 && distance(enemy.pos,c.pos)>3)) continue;
      if (!enemies.length) {
        // The alarm is public. Do not track a raider through fog.
        if (!alarm || task?.autoDefense || distance(c.pos,campPosition(s))<=3) continue;
        const home=campGround(s);
        const post=[...localDistances(s,home,4,true).keys()].find(p=>guardGround(s.tiles[p]) && !occupied.has(p));
        if (post===undefined) continue;
        const path=findPath(s,c.pos,post);
        if (!path) continue;
        occupied.add(post);
        dropCarried(s,c);
        c.task={job:'guard',autoDefense:true,pos:post,path};
        continue;
      }
      // A threatened neighbour takes priority over a distant marked target.
      const priority=enemy=>{
        const gap=distance(c.pos,enemy.pos);
        if (gap<=1) return 0;
        const marked=equipment[c.gear]?.role==='damage' && challengedByAlly(s,enemy,crew);
        return marked ? 1 : 2;
      };
      const targets=[...enemies].sort((a,b)=>priority(a)-priority(b) || distance(c.pos,a.pos)-distance(c.pos,b.pos));
      const current=targets.find(a=>a.id===c.combatFocus);
      if (current && priority(current)<=priority(targets[0])) continue;
      for (const enemy of targets) {
        const path=canStrikeHostile(s,c,enemy,weaponKind(c)==='sling' && alliesInLine(s,c)) ? [] : findPath(s,c.pos,enemy.pos,true);
        if (!path) continue;
        dropCarried(s,c);
        clearTactics(c);
        c.combatFocus=enemy.id;
        const target=enemy.person ? {settler:enemy.person.id} : {animal:enemy.id};
        c.task={job:'engage',autoDefense:true,...target,pos:enemy.pos,path};
        break;
      }
    }
  }
  function guardPostRestriction(s, id, pos) {
    if (s.result || !living(s).some(c => c.id === id)) return 'Этот поселенец недоступен.';
    if (!Number.isInteger(pos) || !s.tiles[pos] || !guardGround(s.tiles[pos])) return 'Выберите свободную клетку или мостки.';
    if (guardPlanPosts(s).some(post => post.id !== id && post.pos === pos)) return 'На этой клетке уже назначен пост.';
    if (!findPath(s, campGround(s), pos, false, undefined, true)) return 'К посту нужен проход из лагеря.';
    return '';
  }
  function setGuardPost(s, id, pos) {
    if (guardPostRestriction(s, id, pos)) return false;
    const plan = s.guardPlan ??= { posts: [], auto: false };
    const post = plan.posts.find(entry => entry.id === id);
    if (post) post.pos = pos;
    else plan.posts.push({ id, pos });
    return true;
  }
  function recallGuardPost(s, id) {
    const c = campCrew(s).find(person => person.id === id && person.task?.job === 'guard');
    if (!c) return false;
    if (c.task.watch) c.watchRecall = Math.floor(s.tick / DAY);
    c.task = null;
    clearTactics(c);
    if (guardingThreat(s)) s.threats.active.planDispatched = true;
    return true;
  }
  function removeGuardPost(s, id) {
    const plan = s.guardPlan;
    const index = plan?.posts.findIndex(post => post.id === id) ?? -1;
    if (index < 0) return false;
    plan.posts.splice(index, 1);
    if (s.colonists.find(c => c.id === id)?.task?.plannedPost) recallGuardPost(s, id);
    return true;
  }
  function setGuardPlanAuto(s, enabled) {
    if (s.result || typeof enabled !== 'boolean' || !!s.guardPlan?.auto === enabled) return false;
    (s.guardPlan ??= { posts: [], auto: false }).auto = enabled;
    return true;
  }
  const manualGuardCells = s => new Set(campCrew(s).filter(c => c.drafted)
    .flatMap(c => c.task?.job === 'move' ? [c.pos, c.task.pos] : [c.pos]));
  function guardPlanEntry(s, c) {
    const pos = guardPlanPosts(s).find(post => post.id === c.id)?.pos;
    if (pos === undefined) return { status: 'unassigned' };
    const guarding = c.task?.job === 'guard';
    const activeHere = guarding && c.task.pos === pos;
    return { pos, guarding, status: !s.tiles[pos] || !guardGround(s.tiles[pos]) ? 'blocked' :
      activeHere ? c.pos === pos ? 'ready' : 'moving' : canGuard(s, c) ? 'planned' : 'unavailable' };
  }
  function deployGuardPlan(s, id, automatic = false) {
    if (!guardingThreat(s)) return 0;
    const posts = id === undefined ? guardPlanPosts(s) : guardPlanPosts(s).filter(post => post.id === id);
    if (!posts.length) return 0;
    s.threats.active.planDispatched = true;
    const fighters = availableGuards(s), reserved = manualGuardCells(s), assignments = [];
    if (id !== undefined) for (const c of campCrew(s)) {
      if (c.id !== id && c.task?.job === 'guard') reserved.add(c.task.pos);
    }
    for (const post of posts) {
      const { pos } = post;
      const person = fighters.find(c => c.id === post.id);
      if (!person || automatic && attackResponse(person)==='flee' || reserved.has(pos) || !s.tiles[pos] || !guardGround(s.tiles[pos])) continue;
      const path = findPath(s, person.pos, pos);
      if (path) assignments.push({ person, pos, path });
    }
    if (!assignments.length) return 0;
    if (id === undefined) releaseGuard(s);
    for (const { person, pos, path } of assignments) {
      endResponse(person);
      dropCarried(s, person);
      person.task = { job: 'guard', pos, path, plannedPost: true, ...(automatic ? {autoPost:true} : {}) };
    }
    return assignments.length;
  }
  function dispatchGuardPlan(s) {
    if (!guardingThreat(s) || !s.guardPlan?.auto || !s.guardPlan.posts.length || s.threats.active.planDispatched) return;
    const sent = deployGuardPlan(s, undefined, true);
    if (sent) note(s, 'Защитники занимают посты по плану обороны.', 'story');
  }
  function recallGuardLine(s) {
    if (guardingThreat(s)) s.threats.active.planDispatched = true;
    return releaseGuard(s);
  }
  function assignGuardFormation(s, center, threat, stations, fighters, manualPosts) {
    const x = center % W, y = Math.floor(center / W);
    const routeToCamp = localDistances(s, center, 30), approachRoute = [];
    let step = threat;
    while (routeToCamp.has(step) && routeToCamp.get(step) > 2) {
      if (routeToCamp.get(step) <= 7) approachRoute.push(step);
      const next = neighbors(step).find(cell => routeToCamp.get(cell) === routeToCamp.get(step) - 1);
      if (next === undefined) break;
      step = next;
    }
    const approachPoint = approachRoute.at(-1) ?? threat;
    const dx = approachPoint % W - x, dy = Math.floor(approachPoint / W) - y;
    if (!dx && !dy) return [];
    const forwardX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
    const forwardY = forwardX ? 0 : Math.sign(dy);
    const direction = pos => {
      const col = pos % W - x, row = Math.floor(pos / W) - y;
      return [col * forwardX + row * forwardY, col * forwardY - row * forwardX];
    };
    const approach = [];
    for (let offset = -2; offset <= 2; offset++) {
      const col = x + 4 * forwardX + offset * forwardY, row = y + 4 * forwardY - offset * forwardX;
      if (col >= 0 && col < W && row >= 0 && row < H) approach.push(at(col, row));
    }
    // Reserve the front first. Slingers can then find firing lanes, and healers can cover the line from behind.
    const roles = { buckler: 0, pike: 1, sling: 3, staff: 4 };
    const order = [...fighters].sort((a, b) => (roles[weaponKind(a)] ?? 2) - (roles[weaponKind(b)] ?? 2) ||
      distance(a.pos, center) - distance(b.pos, center) || a.id - b.id);
    const occupied = new Set(manualPosts), assignments = [];
    const forwardStep = forwardX + forwardY * W, sideStep = forwardX * W - forwardY;
    for (const person of order) {
      const shield = assignments.find(({ person: ally }) => weaponKind(ally) === 'buckler');
      const gap = shield && shield.cell + forwardStep;
      const narrow = gap !== undefined && neighbors(shield.cell).includes(gap) && hostileWalkable(s.tiles[gap]) &&
        [gap - sideStep, gap + sideStep].every(cell => !neighbors(gap).includes(cell) || !hostileWalkable(s.tiles[cell]));
      const pikePost = narrow && neighbors(shield.cell).includes(shield.cell - forwardStep) ? shield.cell - forwardStep : undefined;
      const score = cell => {
        const [front, flank] = direction(cell);
        if (weaponKind(person) === 'staff') {
          const cover = assignments.filter(({ cell: ally }) => canReachWithStaff(s, cell, ally)).length;
          return cover * 7 - Math.abs(front + 1) * 4 - Math.abs(flank) - .12 * distance(person.pos, cell);
        }
        if (weaponKind(person) !== 'sling') {
          const support = weaponKind(person) === 'pike' && cell === pikePost ? 12 : 0;
          return support - Math.abs(front - 1) * 4 - Math.abs(flank) - .12 * distance(person.pos, cell);
        }
        const canCover = target => distance(cell, target) >= 2 && distance(cell, target) <= slingRange &&
          clearSlingLine(s, cell, target, occupied);
        const lanes = approach.filter(canCover).length, incoming = approachRoute.filter(canCover).length;
        return incoming * 4 + lanes * 2 + Math.abs(flank) * 2.7 - Math.max(0, front) * 5 - Math.abs(front) - .12 * distance(person.pos, cell);
      };
      const options = stations.filter(cell => !occupied.has(cell)).map(cell => [cell, score(cell)]).sort((a, b) => b[1] - a[1]);
      if (weaponKind(person) === 'sling' && shield) {
        const [front] = direction(shield.cell);
        options.sort((a, b) => Number(direction(a[0])[0] > front) - Number(direction(b[0])[0] > front));
      }
      for (const [cell] of options) {
        const path = findPath(s, person.pos, cell);
        if (!path) continue;
        assignments.push({ person, cell, path });
        occupied.add(cell);
        break;
      }
    }
    return assignments;
  }
  function orderGuard(s, pos) {
    const tile = s.tiles[pos];
    const fighters = availableGuards(s);
    if (!fighters.length || !Number.isInteger(pos) || !tile || !guardGround(tile)) return 0;
    const manualPosts = manualGuardCells(s);
    const stations = [...localDistances(s, pos, 2).keys()].filter(cell => !manualPosts.has(cell) && guardGround(s.tiles[cell]));
    const routes = paths(s, pos, -1, undefined, navigationGrid(s, true));
    const reachable = fighters.filter(c => routes[c.pos] >= 0);
    const threat = threatStatus(s)?.pos;
    const assignments = threat !== undefined && reachable.some(c => ['buckler', 'sling', 'staff'].includes(weaponKind(c))) ?
      assignGuardFormation(s, pos, threat, stations, reachable, manualPosts) : [];
    if (!assignments.length) for (const cell of stations) {
      const nearest = reachable.sort((a, b) => distance(a.pos, cell) - distance(b.pos, cell) ||
        routes.steps[a.pos] - routes.steps[b.pos] || a.id - b.id)[0];
      if (!nearest) break;
      const path = findPath(s, nearest.pos, cell);
      if (!path) continue;
      assignments.push({ person: nearest, cell, path });
      reachable.splice(reachable.indexOf(nearest), 1);
    }
    if (!assignments.length) return 0;
    recallGuardLine(s);
    s.guardPoint = pos;
    for (const { person, cell, path } of assignments) {
      endResponse(person);
      dropCarried(s, person);
      person.task = { job: 'guard', pos: cell, path };
    }
    return assignments.length;
  }
  function endPatrol(s, c) {
    delete c.patrol;
    const path = findPath(s, c.pos, campPosition(s));
    c.task = path ? { job: 'retreat', pos: campPosition(s), path } : null;
  }
  function combatVictory(s, c, raid = false) {
    award(s, c, 'combat', 4);
    if (!has(c, 'rally')) return;
    const helped = [];
    let restored = 0;
    for (const ally of campCrew(s)) {
      if (ally.hp <= 0 || ally.hp >= 100 || distance(ally.pos,c.pos) > 3) continue;
      const gain = Math.min(10,100-ally.hp);
      restored += gain;
      ally.hp += gain;
      if (ally !== c) helped.push(ally.pos);
    }
    if (restored <= 0) return;
    perkEffect(s, c, 'rally', c.pos, 'heal', 'Держать строй!', helped, c.id);
    if (raid) recordRaidAction(s,c,{ rallied:restored });
  }
  function defeatWolf(s, c, wolf) {
    wolf.defeated = true;
    delete wolf.biteAt;
    addPile(s, wolf.pos, carcassKey('wolf'), 1);
    combatVictory(s,c);
    note(s, c.name + ' одерживает победу над волком.', 'good', 'people', { person: c.id });
    const site = s.outposts?.[wolf.den];
    if (site && !site.cleared && !s.animals.some(animal => animal.den === wolf.den && !animal.defeated)) {
      site.cleared = true;
      addPile(s, site.pos, 'iron', 4);
      addPile(s, site.pos, 'food', 16);
      note(s, 'Логово расчищено. Найден запас пищи и железа.', 'good', 'trails');
    }
  }
  function defendAgainstHostiles(s, c, hostiles) {
    if (c.task?.job === 'hide' || c.task?.job === 'move' && c.task.path.length) { delete c.defense; return false; }
    if (c.task?.job === 'engage') return pursueHostile(s, c, hostiles);
    if (committed(c) || !standable(s.tiles[c.pos], s.tiles)) { delete c.defense; return false; }
    if (attackResponse(c)==='flee' && !c.drafted && c.task?.job!=='guard' && c.patrol===undefined && c.combatFocus===undefined) {
      delete c.defense;
      return false;
    }
    if (weaponKind(c) === 'staff' && useStaff(s, c)) return true;
    if (c.combatFocus !== undefined && !hostiles.some(animal => !animal.defeated && animal.id === c.combatFocus)) delete c.combatFocus;
    const allies = weaponKind(c) === 'sling' && holdsPosition(c) && hostiles.length ? alliesInLine(s, c) : null;
    // Retreat ends automatic defense, but a player's explicit target stays valid.
    const near = hostiles.filter(animal => (animal.id === c.combatFocus || activeHostile(animal)) &&
      canStrikeHostile(s, c, animal, allies)).sort((a, b) => distance(c.pos, a.pos) - distance(c.pos, b.pos));
    if (!near.length || c.task?.job === 'retreat') { delete c.defense; return false; }
    if (c.task?.job === 'rescue') c.task = null;
    if (c.hp < 27 || c.energy < 14 || !workPriority(c, 'combat')) {
      endPatrol(s, c);
      return false;
    }
    const focus = near.find(animal => animal.id === c.combatFocus);
    const drawnTarget = weaponKind(c) === 'sling' && c.defense?.ranged && distance(c.pos, near[0].pos) > 1 ?
      near.find(animal => animal.id === c.defense.target) : undefined;
    const marked = !focus && !drawnTarget && equipment[c.gear]?.role==='damage' && distance(c.pos,near[0].pos)>1 ?
      near.find(enemy=>enemy.challengeUntil>s.tick && challengedByAlly(s,enemy,campCrew(s))) : undefined;
    const first = focus ?? drawnTarget ?? marked ?? near[0];
    return strikeTarget(s, c, first, near, focus);
  }
  // Only an active threat or an opposing fighter already attacking this
  // colony can be a secondary target. Proximity alone never starts a fight.
  function sweepTarget(s, c, first, near) {
    const intruder = near.find(a => a.id !== first.id && activeHostile(a) && distance(c.pos,a.pos) <= 1);
    if (intruder) return intruder;
    for (const group of colonies(s)) {
      if (group === s) continue;
      for (const person of group.colonists) {
        if (person === first.person || person.dead || person.casualty || person.hp <= 0 ||
            person.task?.job !== 'engage' || person.task.settler === undefined || distance(c.pos,person.pos) > 1 ||
            !s.colonists.some(ally => ally.id === person.task.settler && !ally.dead) || away(group,person) ||
            !tacticVisible(s,person)) continue;
        return {id:personFocus(person.id),person,group,pos:person.pos};
      }
    }
  }
  // Keep the mark on the actor. A person's targeting wrapper lasts only
  // one tick, and a second colony can act later in the same tick.
  function movementPaused(s,actor) {
    return s.tick < actor.staggerUntil && s.tick !== actor.staggeredAt;
  }
  function openTarget(s,c,target,close) {
    if (close || !has(c,'breakStride') || s.tick < (target.staggerReadyAt ?? 0)) return false;
    target.staggeredAt = s.tick;
    target.staggerUntil = s.tick + 3;
    target.openUntil = target.staggerReadyAt = s.tick + 8;
    return true;
  }
  function strikeTarget(s, c, first, near, focus) {
    const close = distance(c.pos, first.pos) <= 1;
    const ranged = weaponKind(c) === 'sling' && !close;
    c.facing = settlerFacing(c, first.pos);
    let defense = c.defense;
    if (!defense || !!defense.ranged !== ranged || ((ranged || focus) && defense.target !== first.id)) {
      const swingAt = Math.max(s.tick + (ranged ? 2 : 1), c.combatReadyAt ?? 0, ranged ? (c.slingReadyAt ?? 0) : 0);
      defense = c.defense = { swingAt, blocked: defense?.blocked ?? false, ranged };
    }
    defense.target = first.id;
    if (s.tick < defense.swingAt) {
      if (s.tick === Math.ceil(defense.swingAt) - (ranged ? 2 : 1)) effect(s, c.pos, 'windup', null, [first.pos], c.id, { ranged });
      return true;
    }
    const rhythm = skillRhythm(s, c, 'combat');
    const measures = weaponKind(c) === 'pike' && has(c, 'measuredThrust');
    const measured = measures && c.lastThrustTarget !== first.id;
    defense.swingAt = Math.max(s.tick - .99, defense.swingAt) + strikeInterval(s, c, 'combat', ranged ? 5 : 3, rhythm) + Number(measured);
    c.combatReadyAt = defense.swingAt;
    if (ranged) c.slingReadyAt = defense.swingAt;
    c.energy = clamp(c.energy - 3 * skillEase(c, 'combat') + Number(has(c, 'catchBreath')));
    if (measures) c.lastThrustTarget = first.id;
    const extra = close && has(c, 'sweep') && sweepTarget(s,c,first,near);
    const hits = extra ? [first, extra] : [first];
    for (const [index, animal] of hits.entries()) {
      const target = animal.person ?? animal;
      const combo = (weaponKind(c) === 'pike' || weaponKind(c) === 'sling') && (target.openUntil ?? target.staggerUntil ?? 0) > s.tick && has(c, 'pikeVolley');
      if (combo) target.openUntil = 0;
      const precise = measured && index === 0;
      const footing = !index && has(c, 'firmFootingCombat') && s.tick - (c.lastMovedAt ?? -10) <= 3 &&
        c.lastFootingMove !== c.lastMovedAt;
      if (footing) c.lastFootingMove = c.lastMovedAt;
      const assist=!index && equipment[c.gear]?.role==='damage' && animal.challengeUntil>s.tick &&
        challengedByAlly(s,animal,campCrew(s));
      const damage = (index ? 3 : close ? (weaponKind(c) === 'sling' || weaponKind(c) === 'staff' ? 3 : 6) :
        c.gear==='warSling' ? 6 : 4) +
        (combo ? 2 : 0) + (precise ? 2 : 0) + Number(footing) + (assist ? 3 : 0);
      const hp = animal.person ? target.hp : animalHP(animal);
      const defense = animal.person && defendHit(animal.group ?? s,target,damage,animal.pos,!!animal.group && !animal.prisoner);
      const impact = defense ? defense.impact : damage;
      const staggers = impact > 0 && hp - impact > (animal.person ? 22 : 0) && openTarget(s,c,target,close);
      const label = combo ? 'Удар в просвет · ' : staggers ? 'Сбит шаг · ' : assist ? 'По вызову · ' :
        index ? 'Круговой удар! ' : ranged ? 'Праща · ' : close ? '' : 'Выпад пикой · ';
      const perk = combo ? 'pikeVolley' : staggers ? 'breakStride' : index ? 'sweep' :
        precise ? 'measuredThrust' : footing ? 'firmFootingCombat' : undefined;
      const details = { sling: ranged, staggers, combo, critical: combo || precise, perk };
      if (animal.person) {
        hitPerson(s, c, animal, defense, label, details);
        if (c.casualty || c.dead) break;
        continue;
      }
      const dealt = Math.min(hp,damage);
      animal.hp = hp - dealt;
      animalHit(s, c, animal, label + '−' + dealt, !animal.hp, { ...details, damage:dealt });
      if (ourThreat(s, animal)) recordRaidAction(s, c, { damage: dealt, ...(combo || assist ? { combos: 1 } : {}), ...(staggers ? { openings: 1 } : {}) });
      if (!animal.hp) {
        if (animal.threat || animal.kind === 'wolf') defeatHostile(s, c, animal);
        else {
          releaseCombatTarget(s, animal);
          for (const seat of colonies(s)) for (const worker of seat.colonists) {
            if (worker.task?.animal === animal.id) worker.task = null;
          }
          huntFinished(s, c, animal);
          if (species[animal.kind].damage && !domesticated(animal)) combatVictory(s,c);
          if (domesticated(animal)) s.animals.splice(s.animals.indexOf(animal), 1);
        }
      }
    }
    if (!c.dead) award(s, c, 'combat', 3);
    return true;
  }
  const hostileWalkable = tile => passable(tile) && (!entrances.includes(tile.type) || tile.doorOpen);
  const clearCombatCell = tile => legacyWalkable.has(tile?.type) && (!entrances.includes(tile.type) || tile.doorOpen);
  const holdsPosition = c => c.task?.job === 'engage' || c.combatFocus !== undefined ||
    c.drafted && c.task?.job !== 'move' || c.task?.job === 'guard' && c.task.pos === c.pos;
  const alliesInLine = (s, c) => new Set(campCrew(s).filter(other => other !== c && other.hp > 0).map(other => other.pos));
  function clearSlingLine(s, from, to, allies) {
    let x = from % W, y = Math.floor(from / W);
    const endX = to % W, endY = Math.floor(to / W);
    const dx = Math.abs(endX - x), dy = Math.abs(endY - y), stepX = Math.sign(endX - x), stepY = Math.sign(endY - y);
    const open = (pos, corner = false) => {
      const tile = s.tiles[pos];
      return (corner || !allies?.has(pos)) && (clearCombatCell(tile) || ['fence', 'fenceGate', 'water', 'pond', 'fishing'].includes(tile.type));
    };
    if (!clearCombatCell(s.tiles[from])) return false;
    let ix = 0, iy = 0;
    while (ix < dx || iy < dy) {
      const cross = (1 + 2 * ix) * dy - (1 + 2 * iy) * dx;
      // Terrain closes diagonal corners. Allies block cells the shot enters.
      if (!cross && (!open(at(x + stepX, y), true) || !open(at(x, y + stepY), true))) return false;
      if (cross <= 0) { x += stepX; ix++; }
      if (cross >= 0) { y += stepY; iy++; }
      if (!open(at(x, y))) return false;
    }
    return true;
  }
  const canReachWithStaff = (s, from, to) => distance(from, to) <= staffRange && clearSlingLine(s, from, to);
  const canChallenge = (s, c, animal) => distance(c.pos, animal.pos) <= challengeRange && clearSlingLine(s, c.pos, animal.pos);
  const canPursue = (s, c) => !!(c && !s.result && controllable(s,c) && !c.task?.carrying);
  const canUseTactic = (s, c) => canPursue(s, c) && c.hp >= 27 && c.energy >= 14 && workPriority(c,'combat') && !away(s, c);
  const tacticVisible = (s, target) => {
    const sight = vision(s);
    return !sight || sight.visible[target.pos];
  };
  function supportLine(s,c,enemy) {
    if (useStaff(s,c)) return true;
    const front=campCrew(s).filter(ally=>ally!==c && !ally.casualty && weaponKind(ally)!=='staff' &&
      (ally.task?.job==='engage' || ally.task?.job==='guard' || ally.defense || ally.drafted));
    const score=ally=>distance(ally.pos,enemy.pos)-(weaponKind(ally)==='buckler' ? 3 : 0)-(ally.hp<89 ? 4 : 0);
    const anchor=front.sort((a,b)=>score(a)-score(b))[0];
    if (!anchor) return false;
    const gap=distance(c.pos,enemy.pos);
    if (gap<=2) {
      const retreat=neighbors(c.pos).find(pos=>guardGround(s.tiles[pos]) && distance(pos,enemy.pos)>gap &&
        canReachWithStaff(s,pos,anchor.pos) && !occupiedInCombat(s,c,pos));
      if (retreat!==undefined) {
        delete c.defense;
        walkSteps(s,c,[retreat]);
        return true;
      }
      if (gap===1) return false;
    }
    delete c.defense;
    c.facing=settlerFacing(c,anchor.pos);
    c.task.path=[];
    if (!canReachWithStaff(s,c.pos,anchor.pos)) {
      const path=findPath(s,c.pos,anchor.pos,true);
      if (path?.length) walkSteps(s,c,path);
    }
    return true;
  }
  function pursueHostile(s, c, hostiles) {
    const task = c.task;
    const enemy = task.settler !== undefined ? attackTarget(s, task.settler, 'person') : attackTarget(s, task.animal, 'animal');
    if (!enemy || enemy.person === c || enemy.id !== c.combatFocus || !canPursue(s, c) || !tacticVisible(s, enemy)) {
      if (task.autoDefense) endResponse(c);
      else stopAttack(s, [c.id]);
      return false;
    }
    if (task.autoDefense && weaponKind(c)==='staff' && supportLine(s,c,enemy)) return true;
    const allies = weaponKind(c) === 'sling' ? alliesInLine(s, c) : null;
    const strike = () => {
      task.pos = enemy.pos;
      task.path = [];
      return strikeTarget(s, c, enemy, hostiles.filter(activeHostile), enemy);
    };
    if (canStrikeHostile(s, c, enemy, allies)) return strike();
    if (task.autoDefense && allies && distance(c.pos,enemy.pos)<=slingRange) {
      // Step off the tank's line instead of walking into the back of their shield.
      const flank=neighbors(c.pos).find(pos=>guardGround(s.tiles[pos]) && !occupiedInCombat(s,c,pos) &&
        distance(pos,enemy.pos)>=2 && distance(pos,enemy.pos)<=slingRange && clearSlingLine(s,pos,enemy.pos,allies));
      if (flank!==undefined) {
        delete c.defense;
        task.path=[];
        walkSteps(s,c,[flank]);
        return true;
      }
    }
    if (task.pos !== enemy.pos || !passable(s.tiles[task.path[0]])) {
      task.pos = enemy.pos;
      task.path = findPath(s, c.pos, enemy.pos, true) ?? [];
    }
    if (!task.path.length) {
      if (task.autoDefense) endResponse(c);
      else stopAttack(s,[c.id]);
      return false;
    }
    walkSteps(s, c, task.path);
    // Keep an existing windup if a short step puts the same moving target back in reach.
    if (c.defense?.target === enemy.id && standable(s.tiles[c.pos], s.tiles) && canStrikeHostile(s, c, enemy, allies)) {
      return strike();
    }
    delete c.defense;
    return true;
  }
  function clearTactics(c) {
    if (c.task?.job === 'engage') delete c.defense;
    delete c.challengeOrder;
    delete c.combatFocus;
    delete c.staffCast;
  }
  function tacticalStatus(s, c) {
    const role = equipment[c?.gear]?.role;
    if (!role) return null;
    const readyAt = role === 'tank' ? c.challengeReadyAt : role === 'heal' ? c.staffReadyAt : 0;
    return { role, available: !!canUseTactic(s, c), busy: c.challengeOrder !== undefined || !!c.staffCast,
      remaining: Math.max(0, Math.ceil((readyAt ?? 0) - s.tick)) };
  }
  function tacticalTargets(s, c) {
    const status = tacticalStatus(s, c);
    if (!status?.available || status.remaining || (status.busy && status.role !== 'heal')) return [];
    const sight = vision(s);
    const visible = target => !sight || sight.visible[target.pos];
    if (status.role === 'heal') return campCrew(s).filter(person => person !== c && !person.casualty && person.hp < 100 &&
      visible(person) && canReachWithStaff(s, c.pos, person.pos));
    return activeAnimals(s).filter(animal => visible(animal) && (status.role === 'tank' ?
      activeHostile(animal) && canChallenge(s, c, animal) : attackableHostile(animal)));
  }
  function orderTactic(s, id, targetId) {
    const person = campCrew(s).find(c => c.id === id);
    if (!tacticalTargets(s, person).some(target => target.id === targetId)) return false;
    const role = equipment[person.gear].role;
    if (role === 'heal' && person.task?.job === 'engage') stopAttack(s, [person.id]);
    if (person.task?.job === 'move') person.task = null;
    if (role === 'tank') person.challengeOrder = targetId;
    else if (role === 'heal') {
      if (person.staffCast?.recipient !== targetId) person.staffCast = { recipient: targetId, origin: person.pos };
    }
    else {
      if (person.task?.job === 'engage') person.task = null;
      if (person.combatFocus === targetId) delete person.combatFocus;
      else person.combatFocus = targetId;
    }
    return true;
  }
  function useStaff(s, healer) {
    if (!healer.staffCast && !holdsPosition(healer)) return false;
    if (!canUseTactic(s, healer)) { delete healer.staffCast; return false; }
    if (s.tick < (healer.staffReadyAt ?? 0)) return false;
    const allies = campCrew(s).filter(person => person !== healer && !person.casualty && person.hp < 100 &&
      canReachWithStaff(s, healer.pos, person.pos));
    const cast = healer.staffCast;
    const patient = cast ? allies.find(person => person.id === cast.recipient) :
      allies.filter(person => person.hp < 89).sort((a, b) => a.hp - b.hp)[0];
    if (!patient || cast && cast.origin !== healer.pos) { delete healer.staffCast; return false; }
    healer.facing = settlerFacing(healer, patient.pos);
    delete healer.defense;
    if (cast?.at === undefined) {
      healer.staffCast = { recipient: patient.id, origin: healer.pos, at: s.tick + 1 };
      effect(s, healer.pos, 'staffReady', null, [patient.pos], healer.id);
      return true;
    }
    if (s.tick < cast.at) return true;
    delete healer.staffCast;
    const trained = has(healer, 'mendingLight');
    const restored = Math.min(100 - patient.hp, (equipment[healer.gear].healing ?? 7) + (trained ? 4 : 0));
    patient.hp += restored;
    if (trained) patient.energy = clamp(patient.energy + 5);
    healer.energy = clamp(healer.energy - 3);
    healer.staffReadyAt = s.tick + strikeInterval(s, healer, 'combat', 5);
    effect(s, patient.pos, 'heal', null, [healer.pos], healer.id, { staff: true, restored, perk: trained ? 'mendingLight' : undefined });
    if (s.threats.active?.wounds?.[patient.id] || patient.defense || patient.task?.job === 'guard') {
      recordRaidAction(s, healer, { healed: restored, casts: 1 });
    }
    award(s, healer, 'combat', 3);
    return true;
  }
  function applyChallenges(s, crew) {
    for (const c of crew) {
      const order=c.challengeOrder;
      delete c.challengeOrder;
      if (weaponKind(c)!=='buckler' || !canUseTactic(s,c) || s.tick<(c.challengeReadyAt ?? 0)) continue;
      let enemy;
      if (order!==undefined) enemy=s.animals.find(animal=>animal.id===order);
      // On a manually placed post leave the cooldown to the player unless
      // they have explicitly assigned this guard to tank.
      else if (s.threats.active?.phase==='attack' && readyToFight(c) && !c.drafted &&
          (c.task?.autoDefense || c.combatRole==='tank' && c.task?.job==='guard' && holdsPosition(c))) {
        enemy=s.animals.filter(a=>ourThreat(s,a) && activeHostile(a) && tacticVisible(s,a) &&
          !(a.challengeUntil>s.tick) && canChallenge(s,c,a))
          .sort((a,b)=>Number(b.victim!=null && b.victim!==c.id)-Number(a.victim!=null && a.victim!==c.id) ||
            distance(c.pos,a.pos)-distance(c.pos,b.pos))[0];
      }
      if (!enemy || !activeHostile(enemy) || !canChallenge(s,c,enemy)) continue;
      enemy.challengedBy = c.id;
      enemy.challengeUntil = s.tick + 8;
      c.challengeReadyAt = s.tick + strikeInterval(s, c, 'combat', 9);
      c.facing = settlerFacing(c, enemy.pos);
      effect(s, enemy.pos, 'challenge', null, [c.pos], c.id);
    }
  }
  function challengedTarget(s, animal, crew) {
    if (s.tick >= (animal.challengeUntil ?? 0)) return null;
    const challenger = crew.find(c => c.id === animal.challengedBy);
    if (weaponKind(challenger) !== 'buckler' || !canUseTactic(s, challenger) || !canChallenge(s, challenger, animal)) return null;
    return (animal.biteAt !== undefined && crew.find(c => c.id === animal.victim && distance(c.pos, animal.pos) <= 1)) || challenger;
  }
  function slingCells(s, c, origin = c?.pos, allies) {
    if (!c || weaponKind(c) !== 'sling' || !workPriority(c, 'combat')) return [];
    allies ??= alliesInLine(s, c);
    const x = origin % W, y = Math.floor(origin / W), cells = [];
    for (let row = Math.max(0, y - slingRange); row <= Math.min(H - 1, y + slingRange); row++) {
      for (let col = Math.max(0, x - slingRange); col <= Math.min(W - 1, x + slingRange); col++) {
        const gap = Math.abs(row - y) + Math.abs(col - x), pos = at(col, row);
        if (gap >= 2 && gap <= slingRange && clearSlingLine(s, origin, pos, allies)) cells.push(pos);
      }
    }
    return cells;
  }
  function plannedSlingCells(s, id) {
    const c = living(s).find(person => person.id === id);
    const posts = guardPlanPosts(s);
    const pos = posts.find(post => post.id === id)?.pos;
    if (weaponKind(c) !== 'sling' || pos === undefined || !guardGround(s.tiles[pos])) return [];
    return slingCells(s, c, pos, new Set(posts.filter(post => post.id !== id).map(post => post.pos)));
  }
  function canStrikeHostile(s, c, animal, allies) {
    if (animal.defeated) return false;
    const gap = distance(c.pos, animal.pos);
    if (gap <= 1) return !animal.threat || hostileWalkable(s.tiles[c.pos]);
    if (allies) return gap <= slingRange && clearSlingLine(s, c.pos, animal.pos, allies);
    if (gap !== 2 || weaponKind(c) !== 'pike' || !hostileWalkable(s.tiles[c.pos]) || !hostileWalkable(s.tiles[animal.pos])) return false;
    const offset = Math.abs(c.pos - animal.pos);
    if (offset !== 2 && offset !== W * 2) return false;
    return clearCombatCell(s.tiles[(c.pos + animal.pos) / 2]);
  }
  const guardGround = tile => !!tile && !tile.order && (bareGround(tile) || tile.type === 'bridge');
  const attackableHostile = animal => !animal.defeated && animal.returnAt === undefined &&
    (animal.threat ? animal.behavior !== 'waiting' : animal.kind === 'wolf');
  const activeHostile = animal => attackableHostile(animal) && animal.behavior !== 'withdrawing';
  function crossObject(s, animal, pos, period) {
    const delay = pos === animal.pos ? 0 : (travelCost(s, animal.pos, pos) - 1) * period;
    if (delay <= 0) { delete animal.crossing; return true; }
    if (animal.crossing?.pos !== pos) {
      animal.crossing = { pos, until: s.tick + delay };
      animal.facing = settlerFacing(animal, pos);
      if (s.tiles[pos].type === 'barricade' && activeHostile(animal)) {
        effect(s, pos, 'barricade', 'Задержан заслоном', [animal.pos], animal.id);
      }
    }
    if (animal.crossing.until <= s.tick) { delete animal.crossing; return true; }
    animal.behavior = 'crossing';
    return false;
  }
  const raidNames = ['Седой', 'Руна', 'Коршун', 'Искра', 'Костяк', 'Тень'];
  const raidCoats = ['#914d4b', '#634856', '#726047', '#81483f'];
  function prepareRaider(s, raider, variant = raider.id) {
    const index = variant % raidNames.length;
    raider.name ??= raidNames[index];
    raider.color ??= raidCoats[variant % raidCoats.length];
    raider.appearance ??= settlerAppearance(s.seed ^ 0xa871e990, index);
    raider.spriteVariant ??= variant % raidCoats.length;
  }
  function localDistances(s, start, reach, throughDoors = false, blocked) {
    // Only classic maps need the original movement rules for camp placement.
    const canEnter = !largeMap && generatingMaps.has(s) ? tile => legacyWalkable.has(tile.type) :
      throughDoors ? passable : hostileWalkable;
    const steps = new Map([[start, 0]]), queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const pos = queue[i], step = steps.get(pos) + 1;
      if (step > reach) continue;
      for (const near of neighbors(pos)) {
        if (steps.has(near) || blocked?.has(near) || !canEnter(s.tiles[near])) continue;
        steps.set(near, step);
        queue.push(near);
      }
    }
    return steps;
  }
  function threatSize(s, crew) {
    const date = day(s);
    const pressure = 1 + Number(date >= 8) + Number(date >= 12) + Number(date >= 16) + Number(crew.length >= 4);
    const healthy = crew.filter(c => !c.casualty && c.hp >= 55).length;
    const modifier = modeOf(s).threatSize;
    return clamp(pressure + modifier, 1, Math.min(5, Math.max(1, healthy + Number(date >= 12 || modifier > 0))));
  }
  function startThreat(s, crew, raid) {
    const clock = s.threats, camp = campGround(s);
    const shelter = localDistances(s, camp, 22, true);
    const wild = activeAnimals(s);
    const local = wild.filter(animal => animal.kind === 'boar' && !domesticated(animal) && shelter.has(animal.pos));
    const types = ['raid', 'pack', ...(local.length ? ['frenzy'] : [])].filter(kind => kind !== clock.last);
    const hostile = raid?.source;
    const kind = hostile ? 'raid' : sample(clock, types);
    const warning = rollInt(clock, 18, 24);
    const size = raid ? 1 : threatSize(s, crew);
    const packKind = sample(clock, ['wolf', 'boar']);
    const actors = [];
    if (kind === 'frenzy') {
      const animal = sample(clock, local);
      orderAnimal(s, animal.id, null);
      actors.push(animal);
    } else {
      const occupied = new Set([...crew, ...wild].map(actor => actor.pos));
      const entries = raid ? [raid.person.pos] : [...shelter].filter(([pos, steps]) => steps <= 20 && distance(pos, camp) >= 11 &&
        bareGround(s.tiles[pos]) && !s.tiles[pos].floor && !occupied.has(pos)).map(([pos]) => pos);
      if (!entries.length) {
        clock.next = s.tick + DAY;
        return;
      }
      const lead = sample(clock, entries);
      entries.sort((a, b) => distance(a, lead) - distance(b, lead));
      const firstId = Math.max(1000, ...s.animals.map(animal => animal.id + 1));
      const variant = rollInt(clock, 0, raidNames.length - 1);
      for (const [index, pos] of entries.slice(0, size).entries()) {
        const animal = { id: firstId + index, kind: kind === 'raid' ? 'raider' : packKind, pos, from: pos, origin: pos };
        if (kind === 'raid') {
          prepareRaider(s, animal, variant + index);
          if (raid) {
            animal.faction = colonyId(hostile);
            animal.settler = raid.person.id;
            animal.name = raid.person.name;
            animal.appearance = raid.person.appearance;
            animal.apparel = raid.person.apparel;
          }
        }
        actors.push(animal);
        s.animals.push(animal);
      }
    }
    for (const animal of actors) {
      animal.threat = true;
      animal.targetColony = colonyId(s);
      animal.behavior = 'waiting';
    }
    if (hostile) hostile.raidReadyAt = s.tick + DAY * 3;
    const name = (hostile && !hostile.world ? 'Ваш лагерь' : hostile?.name) ?? (kind === 'raid' ? 'Налётчики' : kind === 'frenzy' ? 'Взбесившийся кабан' :
      packKind === 'wolf' ? 'Волчья стая' : 'Стадо диких кабанов');
    clock.last = kind;
    clock.active = { kind, name, phase: 'warning', until: s.tick + warning, count: actors.length, pos: actors[0].pos, stolen: 0 };
    note(s, kind === 'frenzy' ? 'Дикий кабан взбесился. Скоро он бросится на поселенцев.' :
      name + ' у лагеря. Готовьтесь к нападению.', 'bad');
  }
  function threatStatus(s) {
    const threat = s.threats?.active;
    if (!threat || s.result) return null;
    const actors = activeAnimals(s).filter(animal => animal.threat);
    return { ...threat, remaining: actors.length, pos: actors[0]?.pos ?? threat.pos, time: Math.max(0, (threat.until ?? s.tick) - s.tick) };
  }
  function recordThreatHit(s, animal, victim, damage) {
    const threat = s.threats.active;
    if (!threat || !animal.threat) return;
    threat.wounds ??= {};
    const wound = threat.wounds[victim.id] ??= { damage: 0 };
    wound.damage += damage;
    wound.attacker = animal.kind;
    if (victim.hp - damage <= 22) wound.downed = true;
  }
  function recordRaidAction(s, person, changes) {
    const threat = s.threats.active;
    if (threat?.phase !== 'attack' && threat?.phase !== 'retreat') return;
    const participants = threat.combat ??= {};
    const personStats = participants[person.id] ??= { id: person.id, name: person.name };
    for (const [field, amount] of Object.entries(changes)) personStats[field] = (personStats[field] ?? 0) + amount;
  }
  function releaseCombatTarget(s, enemy) {
    for (const seat of colonies(s)) for (const c of seat.colonists) {
      if (c.combatFocus !== enemy.id) continue;
      if (c.task?.job === 'engage') c.task = null;
      if (c.defense?.target === enemy.id) delete c.defense;
      delete c.combatFocus;
    }
  }
  function finishThreat(s, text) {
    const clock = s.threats, threat = clock.active;
    for (const animal of s.animals) if (ourThreat(s, animal) && !animal.defeated) releaseCombatTarget(s, animal);
    if (threat.kind === 'frenzy') {
      const animal = s.animals.find(animal => ourThreat(s, animal));
      if (animal) {
        delete animal.threat;
        delete animal.behavior;
        delete animal.biteAt;
        delete animal.readyAt;
        delete animal.victim;
        delete animal.crossing;
        if (animal.defeated) {
          delete animal.defeated;
          animal.returnAt = s.tick + DAY * 3;
        }
      }
    } else s.animals = s.animals.filter(animal => !ourThreat(s, animal));
    clock.active = null;
    const [earliest, latest] = modeOf(s).threatRest;
    const survivors = living(s);
    const recovery = survivors.some(c => c.casualty || c.hp < 35) ||
      survivors.filter(c => c.hp < 55).length * 2 >= survivors.length ? DAY : 0;
    clock.next = s.tick + rollInt(clock, DAY * earliest, DAY * latest) + recovery;
    clock.incidentsResumeAt = s.tick + (recovery ? DAY / 2 : DAY / 4);
    standDown(s);
    const people = s.colonists.flatMap(c => {
      const wound = threat.wounds?.[c.id];
      if (!wound) return [];
      const death = wound.fatal || wound.downed && c.death?.attacker === wound.attacker ? c.death : undefined;
      return [{ id: c.id, name: c.name, damage: wound.damage, downed: !!wound.downed, ...(death ? { death } : {}) }];
    });
    const stolen = threat.stolen ?? 0, breaches = threat.breaches ?? 0;
    const combat = Object.values(threat.combat ?? {});
    clock.report = { tick: s.tick, name: threat.name, text, people, stolen, breaches, ...(combat.length ? { combat } : {}) };
    const ferry = s.ferry;
    if (ferry?.joinedAt !== undefined && !ferry.creditUsed && ferry.creditEarnedAt === undefined &&
        (stolen > 0 || people.some(person => person.downed || person.death || person.damage >= 25))) ferry.creditEarnedAt = s.tick;
    const details = [stolen ? 'унесли припасы (' + stolen + ')' : '', breaches ? 'взломов входа ' + breaches : '',
      ...people.map(part => part.name + (part.death ? ' погибает' : ' теряет ' + Math.ceil(part.damage) + ' здоровья'))].filter(Boolean);
    note(s, details.length ? 'После нападения · ' + details.join(' · ') + '.' : text, details.length ? 'story' : 'good', 'camp', { panel: 'threatReport' });
  }
  // A new target or a cancelled order must not refresh the first block.
  // Older saves kept the spent flag on the current attack animation.
  function defendHit(s, victim, hit, pos, canDefend = true) {
    const active = canDefend && !victim.casualty && victim.hp > 0;
    let blocked = false;
    if (active && weaponKind(victim) === 'buckler' && has(victim,'braceShield')) {
      blocked = victim.braceReadyAt === undefined ? !victim.defense?.blocked : s.tick >= victim.braceReadyAt;
      victim.braceReadyAt = s.tick + 8;
      if (victim.defense) victim.defense.blocked = true;
    }
    const personal = blocked ? 0 : shieldDamage(s,victim,hit);
    const protector = active && personal === hit && campCrew(s).find(ally => ally !== victim &&
      !ally.casualty && ally.hp >= 27 && weaponKind(ally) === 'buckler' && has(ally,'interpose') &&
      holdsPosition(ally) && distance(ally.pos,pos) === 1 && s.tick >= (ally.shieldReadyAt ?? 0));
    const impact = protector ? shieldDamage(s,protector,hit) : personal;
    const shield = !blocked && impact < hit;
    const perk = blocked ? 'braceShield' : protector ? 'interpose' : undefined;
    return {impact, shield, blocked, protector:protector || null, perk};
  }
  function coverAllies(s,victim,defense) {
    const blocker = defense.protector ?? victim;
    if (!(defense.blocked || defense.shield) || !has(blocker,'coverLine')) return;
    const allies = campCrew(s).filter(c => !c.casualty && c.hp > 0 && c.energy < 100 && (c.defense || holdsPosition(c)) &&
      distance(blocker.pos,c.pos) <= 2);
    for (const ally of allies) ally.energy = clamp(ally.energy + 6);
    if (allies.length) perkEffect(s,blocker,'coverLine',blocker.pos,'bonus','Щит держит строй!',allies.map(ally=>ally.pos));
  }
  function canRiposte(s,victim) {
    return weaponKind(victim) === 'buckler' && victim.hp > 0 && !victim.casualty &&
      workPriority(victim,'combat') && linkedProc(s,victim,'riposte');
  }
  function hitPerson(s, c, enemy, defense, label, details) {
    const { person, group, pos, prisoner, trip, courier } = enemy;
    const world = worldOf(s);
    const opposing = group && group !== s && !prisoner && !person.casualty;
    const dealt = Math.min(person.hp, defense.impact);
    person.hp -= dealt;
    const caption = defense.blocked ? 'Блок!' : (defense.protector ? 'Прикрытие · ' : defense.shield ? 'Щит · ' : label) + '−' + dealt;
    const event = { ...details, attacker:c.id, damage:dealt, shield:defense.shield, blocked:defense.blocked,
      protector:defense.protector?.pos, perk:details.perk === 'riposte' ? details.perk : defense.perk ?? details.perk };
    effect(s,pos,'meleeHit',caption,[c.pos],enemy.id,event);
    if (group && group !== s && !prisoner) effect(group,pos,'meleeHit',caption,[c.pos],enemy.id,event);
    if (group && !prisoner) coverAllies(group,person,defense);
    if (group === s) changeBond(s, c, person, -2);
    if (person.hp > 22 || person.casualty && person.hp > 0) {
      // Resolve one reaction to the original hit. A reaction can itself be
      // blocked, but never starts another reaction or a second attack order.
      if (opposing && !courier && details.perk !== 'riposte' && distance(c.pos,pos) <= 1 && canRiposte(group,person)) {
        const reply = { person:c, group:s, pos:c.pos, id:personFocus(c.id) };
        hitPerson(group,person,reply,defendHit(s,c,3,c.pos),'Ответный выпад! ',ability(person,'riposte'));
      }
      return;
    }
    releaseCombatTarget(s, enemy);
    if (trip || prisoner || courier) {
      // Visitors without a resident record cannot use a camp's rescue system.
      if (prisoner) world.valley.prisoners = world.valley.prisoners.filter(entry => entry !== prisoner);
      if (trip) world.valley.wanderers = world.valley.wanderers.filter(entry => entry !== trip);
      if (courier) {
        const station = world.roadStation;
        if (station.returning === person) delete station.returning;
        else {
          const kind = station.promise.kind;
          delete station.promise;
          station.missed++;
          nextStationOffer(world, station, kind, DAY * 4);
        }
      }
      note(s, person.name + ' покидает долину после нападения.', 'bad', 'people');
      return;
    }
    if (group.visit?.envoy === person.id) {
      group.visit.due = world.tick;
      advanceFactionVisit(world, group);
    }
    if (group.mission?.envoy === person.id) delete group.mission;
    if (journeyOf(group, person)) recallJourney(group);
    clearTactics(person);
    if (opposing) combatVictory(s,c);
    if (person.hp > 0) downSettler(group, person, 'settler');
    else {
      person.fatalAttack = { tick: world.tick, attacker: 'settler' };
      dieSettler(group, person, campCrew(group), []);
    }
    if (group !== s) note(s, person.name + ' выбывает из боя. Последний удар наносит ' + c.name + '.', 'story', 'people');
  }
  function defeatHostile(s, c, animal) {
    releaseCombatTarget(s, animal);
    if (!animal.threat) { defeatWolf(s, c, animal); return; }
    animal.defeated = true;
    delete animal.biteAt;
    if (animal.loot) {
      addPile(s, animal.pos, animal.loot.key, animal.loot.amount, false, animal.loot.wear, animal.loot.badMeals);
      const threat = colonies(s).find(seat => ourThreat(seat, animal))?.threats.active;
      if (threat) threat.stolen = Math.max(0, (threat.stolen ?? 0) - animal.loot.amount);
      delete animal.loot;
    }
    if (animal.kind !== 'raider') addPile(s, animal.pos, carcassKey(animal.kind), 1);
    else if (s.valley) {
      const faction = colonies(s).find(group => colonyId(group) === animal.faction);
      const combatant = faction?.colonists.find(person => person.id === animal.settler);
      const person = combatant ?? colonist(s.seed, worldOf(s).valley.nextId++, animal.pos);
      if (combatant) {
        detachResident(faction, combatant);
        if (s !== faction) updateRelation(s, faction, -8);
      }
      person.hp = 42; person.mood = 31; person.energy = 48;
      s.valley.prisoners.push({ person, faction: faction ? colonyId(faction) : undefined, pos: animal.pos, status: 'down', until: s.tick + 28 });
    }
    combatVictory(s,c,ourThreat(s,animal));
    note(s, c.name + ' отражает атаку. Противник повержен.', 'good', 'people', { person: c.id });
  }
  function attackHostile(s, animal, victim) {
    delete animal.crossing;
    animal.facing = settlerFacing(animal, victim.pos);
    if (animal.biteAt !== undefined && animal.victim === victim.id && s.tick >= animal.biteAt) {
      const hit = species[animal.kind].damage;
      const defense = defendHit(s,victim,hit,victim.pos);
      const {impact, blocked:guard, shield, protector} = defense;
      const damage = Math.min(impact, Math.max(0, victim.hp - Number(!!animal.threat)));
      if (!guard) {
        if (impact) recordThreatHit(s, animal, victim, damage);
        victim.hp -= damage;
        if (damage && !victim.hp) victim.fatalAttack = { tick: s.tick, attacker: animal.kind };
        if (damage > 0) recordBruise(s,victim,animal.threat ? 14 : 20);
      }
      effect(s, victim.pos, 'counter', guard ? 'Блок!' : (protector ? 'Прикрытие · ' : shield ? 'Щит · ' : '') + '−' + damage,
        [animal.pos], victim.id, { attacker: animal.id, damage, shield, blocked: guard, protector: protector?.pos,
          perk: guard ? 'braceShield' : protector ? 'interpose' : undefined });
      const blocker = protector ?? victim;
      if (animal.threat && (guard || shield)) recordRaidAction(s, blocker, { prevented: hit - impact, blocks: 1 });
      coverAllies(s,victim,defense);
      delete animal.biteAt;
      animal.readyAt = s.tick + (animal.threat ? animal.kind === 'raider' ? 6 : 4 : 3);
      if (impact && victim.hp > 0 && victim.hp <= 22) downSettler(s, victim, animal.kind);
      if (canRiposte(s,victim)) {
        const damage = Math.min(3, animalHP(animal));
        animal.hp = animalHP(animal) - damage;
        animalHit(s, victim, animal, 'Ответный выпад! −' + damage, !animal.hp, { damage, ...ability(victim, 'riposte') });
        if (animal.threat) recordRaidAction(s, victim, { damage });
        if (!animal.hp) { defeatHostile(s, victim, animal); return; }
      }
    } else if (s.tick >= (animal.readyAt ?? 0) && (animal.biteAt === undefined || animal.victim !== victim.id)) {
      animal.biteAt = s.tick + 1;
      animal.victim = victim.id;
      effect(s, animal.pos, 'windup', animal.kind === 'raider' ? 'Замах!' : 'Прыжок!', [victim.pos], animal.id, { hostile:true });
    }
    animal.behavior = animal.biteAt === undefined ? 'stalking' : animal.threat ? 'charging' : 'biting';
  }
  function shieldDamage(s, c, hit) {
    if (weaponKind(c) !== 'buckler' || s.tick < (c.shieldReadyAt ?? 0)) return hit;
    c.shieldReadyAt = s.tick + (c.gear==='towerShield' ? 5 : 8);
    return Math.ceil(hit / 2);
  }
  function raidEntrance(s, leader, goals, field) {
    const outside = field(leader.pos);
    const inaccessible = goals.filter(pos => !outside.has(pos) && hostileWalkable(s.tiles[pos]));
    if (!inaccessible.length) return null;
    const closed = entrances.flatMap(type => [...tilePositions(s, type)]).filter(pos => !s.tiles[pos].doorOpen);
    let nearest;
    for (const pos of closed) {
      const sides = neighbors(pos), distance = Math.min(...sides.map(cell => outside.get(cell) ?? Infinity));
      if (distance > 18 || nearest && distance >= nearest.distance) continue;
      if (inaccessible.some(goal => sides.some(cell => field(goal).has(cell)))) nearest = { pos, distance };
    }
    return nearest?.pos ?? null;
  }
  function forceEntrance(s, threat, raider) {
    const breach = threat.breach;
    if (s.tick < breach.nextAt) return false;
    breach.progress++;
    breach.nextAt = s.tick + 3;
    const { pos, progress, required } = breach, tile = s.tiles[pos];
    if (progress < required) {
      effect(s, pos, 'hammer', 'Удар по входу · ' + progress + '/' + required, [raider.pos], raider.id, { breach: true });
      return false;
    }
    tile.raidOpenUntil = s.tick + 9;
    tile.doorOpen = true;
    tile.doorChangedAt = s.tick;
    threat.breaches = (threat.breaches ?? 0) + 1;
    invalidatePens(s);
    delete threat.breach;
    effect(s, pos, 'hammer', 'Вход взломан!', [raider.pos], raider.id, { breach: true });
    note(s, 'Налётчики распахивают вход. Через несколько ходов он сможет закрыться.', 'bad');
    return true;
  }
  const onMapEdge = pos => pos < W || pos >= W * (H - 1) || pos % W === 0 || pos % W === W - 1;
  const raidRadius = 10;
  const raidExitPaths = new WeakMap();
  function hostileDistances(s, goal, reach) {
    const costs = new Map([[goal, 0]]), queue = travelQueue(goal);
    for (let pos; (pos = queue.take()) !== undefined;) {
      if (costs.get(pos) !== queue.cost) continue;
      for (const near of neighbors(pos)) {
        if (!hostileWalkable(s.tiles[near])) continue;
        const cost = queue.cost + travelCost(s, near, pos);
        if (cost > reach || cost >= (costs.get(near) ?? Infinity)) continue;
        costs.set(near, cost);
        queue.add(near, cost);
      }
    }
    return costs;
  }
  function pathToRaidExit(s, start, occupied, isExit) {
    const parents = new Int32Array(W * H).fill(-1);
    const costs = new Int32Array(W * H), queue = travelQueue(start);
    parents[start] = start;
    for (let pos; (pos = queue.take()) !== undefined;) {
      if (costs[pos] !== queue.cost) continue;
      if (isExit(pos)) {
        const path = [];
        for (let cell = pos; cell !== start; cell = parents[cell]) path.push(cell);
        return path;
      }
      for (const near of neighbors(pos)) {
        // A retreating raider inside a room may push the exit open from
        // inside. A locked entrance still blocks every approach from outside.
        if (occupied.has(near) || !hostileWalkable(s.tiles[near]) &&
            !(entrances.includes(s.tiles[near].type) && enclosedTiles(s)[pos])) continue;
        const cost = queue.cost + travelCost(s, pos, near);
        if (parents[near] !== -1 && costs[near] <= cost) continue;
        parents[near] = pos;
        costs[near] = cost;
        queue.add(near, cost);
      }
    }
    return [];
  }
  const canPassRetreat = c => !c.drafted && !c.casualty && !c.dead && !fighting(c) &&
    c.task?.job !== 'guard' && c.task?.path?.length;
  function stepOutOfRaid(s, raider, path) {
    raider.facing = settlerFacing(raider, path.at(-1));
    raider.pos = path.pop();
    const exit = s.tiles[raider.pos];
    if (entrances.includes(exit.type) && !exit.doorOpen) {
      exit.doorOpen = true;
      exit.doorChangedAt = s.tick;
      if (exit.doorHold) invalidatePens(s);
      effect(s, raider.pos, 'doorOpen', null);
    }
  }
  function withdrawRaid(s, threat, raiders, occupied, crew) {
    const escaped = new Set(), camp = campGround(s);
    for (const raider of raiders) {
      raider.behavior = 'withdrawing';
      delete raider.biteAt;
      const home = colonies(s).find(g => colonyId(g) === raider.faction);
      const person = home?.colonists.find(c => c.id === raider.settler);
      // A faction member remains a raider until leaving the camp or reaching the original approach.
      const isExit = person ? pos => pos === raider.origin || distance(pos, camp) > raidRadius : onMapEdge;
      if (person && (!living(s).length || isExit(raider.pos))) {
        person.pos = person.from = raider.pos;
        person.hp = Math.max(1, person.hp - (species.raider.hp - animalHP(raider)) * 3);
        const destination = campGround(home), path = findPath(worldOf(s), person.pos, destination);
        home.mission = { envoy: person.id, returning: true, destination, path,
          due: travelDeadline(s, path), loot: raider.loot };
        escaped.add(raider);
        continue;
      }
      if ((s.tick + raider.id) % 2 || movementPaused(s,raider)) continue;
      if (!person && isExit(raider.pos)) {
        occupied.delete(raider.pos);
        escaped.add(raider);
        continue;
      }
      let path = raidExitPaths.get(raider), next = path?.at(-1);
      if (next === undefined || occupied.has(next) || !hostileWalkable(s.tiles[next])) {
        path = pathToRaidExit(s, raider.pos, occupied, isExit);
        // A civilian entering the only door and a retreating raider can wait
        // on one another forever. Offer to exchange adjacent cells only if
        // there is no clear exit. The walker must spend a real step below.
        if (!path.length) {
          const walkers = crew.filter(canPassRetreat);
          if (walkers.length) {
            const fixed = new Set(occupied);
            // Only a walker coming towards us can share this first step.
            // A shorter lane blocked by someone walking away must not
            // hide a usable exchange at the other door.
            for (const c of walkers) {
              if (distance(c.pos,raider.pos)>1 || c.task.path[0]===raider.pos) fixed.delete(c.pos);
            }
            path = pathToRaidExit(s, raider.pos, fixed, isExit);
          }
        }
        raidExitPaths.set(raider, path);
        next = path.at(-1);
      }
      if (next === undefined) continue;
      const walker = occupied.has(next) && crew.find(c => c.pos === next && canPassRetreat(c) && c.task.path[0] === raider.pos);
      if (occupied.has(next) && !walker) continue;
      if (!crossObject(s, raider, next, 2)) { raider.behavior = 'withdrawing'; continue; }
      if (walker) {
        (runtime.get(s).passing ??= new Map()).set(raider.pos, { raider, path, walker, exit: next });
        continue;
      }
      occupied.delete(raider.pos);
      occupied.add(next);
      stepOutOfRaid(s, raider, path);
    }
    if (escaped.size) {
      for (const raider of escaped) releaseCombatTarget(s, raider);
      threat.escaped = (threat.escaped ?? 0) + escaped.size;
      s.animals = s.animals.filter(animal => !escaped.has(animal));
    }
  }
  function moveThreats(s, crew, everyone) {
    const clock = s.threats;
    if (!clock.active && s.tick >= clock.next && crew.length) {
      const recentIncident = ['illness', 'flood', 'gale'].includes(s.incidents.last);
      const recoveryUntil = recentIncident ? (s.incidents.lastAt ?? -Infinity) + DAY / 4 : -Infinity;
      if (s.tick < recoveryUntil) clock.next = recoveryUntil;
      else startThreat(s, crew);
    }
    const threat = clock.active;
    if (!threat) return;
    if (threat.phase === 'warning') {
      if (s.tick < threat.until) return;
      threat.phase = 'attack';
      threat.until = s.tick + (threat.kind === 'frenzy' ? 32 : 56);
      note(s, threat.name + '. Атака началась.', 'bad', 'camp', { panel: 'threat' });
    }
    const animals = activeAnimals(s), intruders = animals.filter(animal => animal.threat);
    const occupied = new Set([...s.animals.filter(onMapAnimal), ...everyone].map(actor => actor.pos));
    const retreat = threat.phase === 'retreat';
    if (retreat && threat.kind === 'raid') {
      withdrawRaid(s, threat, intruders, occupied, crew);
      return;
    }
    const fields = new Map();
    const routes = new Map();
    const field = pos => {
      if (!fields.has(pos)) fields.set(pos, localDistances(s, pos, 32));
      return fields.get(pos);
    };
    const camp = campGround(s);
    const leader = intruders[0];
    const supplies = threat.kind === 'raid' && !retreat && leader ? s.stacks.filter(stack =>
      (stockKey(stack.key) === 'food' || stack.key === 'meal') && distance(stack.pos, camp) <= 12 &&
      standable(s.tiles[stack.pos], s.tiles) && hostileWalkable(s.tiles[stack.pos])) : [];
    supplies.sort((a, b) => distance(a.pos, leader.pos) - distance(b.pos, leader.pos));
    const stash = supplies.find(stack => field(leader.pos).has(stack.pos));
    const nearbyCrew = crew.filter(c => !c.casualty && c.hp > 0 && hostileWalkable(s.tiles[c.pos]));
    const goals = [...new Set([camp, ...supplies.slice(0, 2).map(stack => stack.pos),
      ...nearbyCrew.filter(c => distance(c.pos, camp) <= 9).slice(0, 4).map(c => c.pos)])];
    const entrance = threat.kind === 'raid' && !retreat && leader && !stash ? raidEntrance(s, leader, goals, field) : null;
    if (entrance === null) delete threat.breach;
    else if (threat.breach?.pos !== entrance) {
      threat.breach = { pos: entrance, progress: 0, required: s.tiles[entrance].type === 'fenceGate' ? 2 : 3, nextAt: s.tick };
    }
    for (const animal of intruders) {
      const targets = nearbyCrew.filter(c => !c.casualty && distance(c.pos, animal.pos) <= (stash ? 4 : 18) && c.hp > 0)
        .sort((a, b) => distance(a.pos, animal.pos) - distance(b.pos, animal.pos) ||
          Number(weaponKind(b) === 'buckler') - Number(weaponKind(a) === 'buckler'));
      const victim = challengedTarget(s, animal, targets) ?? targets[0];
      const standing = standable(s.tiles[animal.pos], s.tiles);
      if (!retreat && standing && victim && distance(victim.pos, animal.pos) <= 1) {
        attackHostile(s, animal, victim);
        continue;
      }
      delete animal.biteAt;
      if (!retreat && movementPaused(s,animal)) { animal.behavior = 'staggered'; continue; }
      if (threat.breach && standing && distance(animal.pos, entrance) === 1) {
        animal.behavior = 'breaching';
        if (forceEntrance(s, threat, animal)) break;
        continue;
      }
      animal.behavior = retreat ? 'withdrawing' : animal.crossing ? 'crossing' : 'raiding';
      if (!retreat && stash?.amount && animal.pos === stash.pos) {
        const amount = Math.min(stash.amount, 4 + Math.max(0, threat.count - 2) * 2);
        animal.loot = { key: stash.key, amount:0 };
        animal.loot.amount=withdrawCargo(s,s.stacks,stash,amount,animal.loot);
        if (stash.key==='meal') inheritWear(animal.loot,stash.wear);
        threat.stolen += amount;
        effect(s, animal.pos, 'bonus', '−' + amount + ' припасов');
        break;
      }
      const period = threat.kind === 'frenzy' ? 1 : 2;
      if ((s.tick + animal.id) % period) continue;
      const outside = threat.breach ? field(animal.pos) : null;
      const approach = outside ? neighbors(entrance).filter(cell => outside.has(cell) && standable(s.tiles[cell], s.tiles))
        .sort((a, b) => outside.get(a) - outside.get(b)) : [];
      const backup = targets.find(c => c !== victim);
      const destinations = retreat ? [animal.origin] : [victim?.pos, backup?.pos, stash?.pos ?? camp, ...approach];
      const neighborsOpen = neighbors(animal.pos).filter(near => !occupied.has(near) && hostileWalkable(s.tiles[near]));
      let next = neighborsOpen.includes(animal.crossing?.pos) ? animal.crossing.pos : undefined;
      for (const goal of destinations) {
        if (next !== undefined) break;
        if (goal === undefined || !hostileWalkable(s.tiles[goal])) continue;
        if (!routes.has(goal)) routes.set(goal, hostileDistances(s, goal, 40));
        const steps = routes.get(goal), current = steps.get(animal.pos) ?? Infinity;
        const score = pos => steps.get(pos) + travelCost(s, animal.pos, pos);
        next = neighborsOpen.filter(near => (steps.get(near) ?? Infinity) < current).sort((a, b) => score(a) - score(b))[0];
      }
      if (!standing) next ??= neighborsOpen.find(pos => standable(s.tiles[pos], s.tiles)) ?? neighborsOpen[0];
      if (next === undefined) continue;
      if (!crossObject(s, animal, next, period)) {
        if (retreat) animal.behavior = 'withdrawing';
        continue;
      }
      occupied.delete(animal.pos);
      occupied.add(next);
      animal.facing = settlerFacing(animal, next);
      animal.pos = next;
    }
  }
  function resolveThreat(s) {
    const threat = s.threats.active;
    if (!threat || threat.phase === 'warning') return;
    const actors = activeAnimals(s).filter(animal => animal.threat);
    if (!actors.length) finishThreat(s, threat.escaped ? 'Налётчики ушли за край карты.' : 'Колония отбилась. Угроза миновала.');
    else if (threat.phase === 'retreat') {
      if (threat.kind !== 'raid' && (s.tick >= threat.until || actors.every(animal => animal.pos === animal.origin))) {
        finishThreat(s, 'Звери отступили.');
      }
    } else if (threat.kind === 'frenzy') {
      if (s.tick >= threat.until) finishThreat(s, 'Кабан успокоился и больше не атакует.');
    } else if (s.tick >= threat.until || threat.stolen || threat.kind === 'raid' && actors.length * 2 <= threat.count) {
      threat.phase = 'retreat';
      delete threat.breach;
      if (threat.kind === 'raid') delete threat.until;
      else threat.until = s.tick + 36;
      for (const animal of actors) animal.behavior = 'withdrawing';
      standDown(s);
      note(s, threat.name + '. Противники отступают.', 'story', 'camp', { panel: 'threat' });
    }
  }
  const living = s => s.colonists.filter(c => !c.dead);
  function prepareTrails(s) {
    if (s.trails) return;
    const connected = paths(s, campPosition(s));
    const claimed = new Set();
    const locations = [];
    for (const [id, info] of Object.entries(T.routes)) {
      const center = original(...info.anchor);
      const spots = s.tiles.flatMap((tile, pos) =>
        connected[pos] >= 0 && ['grass', 'path', 'stump'].includes(tile.type) && !tile.order &&
        distance(pos, campPosition(s)) >= 6 && !claimed.has(pos) ? [pos] : []);
      const pos = spots.sort((a, b) => distance(a, center) - distance(b, center) || a - b)[0];
      if (pos === undefined) continue;
      locations.push({ id, pos });
      claimed.add(pos);
    }
    s.trails = { locations, active: null, completed: [] };
  }
  const journeyOf = (s, person) => s.trails?.active?.guide === person.id ? s.trails.active : null;
  const away = (s, person) => {
    if (s.visit?.envoy === person.id || s.mission?.envoy === person.id ||
        s.animals?.some(a => a.settler === person.id && !a.defeated)) return true;
    const trip = journeyOf(s, person);
    return trip !== null && trip.stage !== 'walking';
  };
  const campCrew = s => living(s).filter(person => !away(s, person));
  const visionCache = new WeakMap();
  const sightRadius = s => s.weather === 'fog' ? 6 : 8;
  const visionAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function vision(s) {
    if (!s?.visionEnabled || s.result) return null;
    const cached = visionCache.get(s);
    if (cached?.tick === s.tick) return cached;
    const visible = new Uint8Array(W * H);
    const explored = new Uint8Array(Math.ceil(visible.length / 6));
    for (let i = 0; i < (s.explored?.length ?? 0); i++) explored[i] = Math.max(0, visionAlphabet.indexOf(s.explored[i]));
    const radius = sightRadius(s);
    let updated = false;
    const observers = campCrew(s);
    if (s.mission) observers.push(...living(s).filter(c => c.id === s.mission.envoy));
    for (const person of observers) {
      if (person.casualty) continue;
      const x = person.pos % W, y = Math.floor(person.pos / W);
      for (let row = Math.max(0, y - radius); row <= Math.min(H - 1, y + radius); row++) {
        for (let col = Math.max(0, x - radius); col <= Math.min(W - 1, x + radius); col++) {
          if ((col - x) ** 2 + (row - y) ** 2 > radius ** 2) continue;
          const pos = row * W + col, byte = Math.floor(pos / 6), bit = 1 << (pos % 6);
          visible[pos] = 1;
          if (!(explored[byte] & bit)) { explored[byte] |= bit; updated = true; }
        }
      }
    }
    if (updated) s.explored = Array.from(explored, value => visionAlphabet[value]).join('');
    const result = { tick: s.tick, visible, explored };
    visionCache.set(s, result);
    return result;
  }
  const exploredCell = (s, pos) => {
    const view = vision(s);
    return !view || !!(view.explored[Math.floor(pos / 6)] & 1 << (pos % 6));
  };
  // Use only discoveries made by this camp. Distant outposts must not
  // force a full vision pass for every bot on every simulation step.
  const knownWorkZones = new WeakMap();
  function workZones(s) {
    const live = runtime.get(s);
    if (live?.workZones) return live.workZones;
    const known = [];
    for (const area of outlandAreas) {
      const site = s.outposts?.[area.id];
      if (!area.unsafeRadius || !site || site.cleared) continue;
      if (s.visionEnabled) {
        const code = s.explored?.[Math.floor(site.pos/6)];
        const seen = code && (Math.max(0,visionAlphabet.indexOf(code)) & (1 << (site.pos%6)));
        if (!seen && (!s.colonists.some(p => !p.dead && !p.casualty && distance(p.pos,site.pos) <= 12) ||
            !exploredCell(s,site.pos))) continue;
      }
      known.push({pos:site.pos,area});
    }
    let zones = knownWorkZones.get(s);
    if (!zones || known.length !== zones.known.length ||
        known.some(({pos,area},i)=>pos !== zones.known[i].pos || area !== zones.known[i].area)) {
      const blocked = new Set();
      for (const {pos,area} of known) {
        const cx = pos % W, cy = Math.floor(pos/W), radius = area.unsafeRadius;
        for (let y=Math.max(0,cy-radius);y<=Math.min(H-1,cy+radius);y++) {
          const span = radius - Math.abs(y-cy);
          for (let x=Math.max(0,cx-span);x<=Math.min(W-1,cx+span);x++) blocked.add(at(x,y));
        }
      }
      zones = {known,blocked};
      knownWorkZones.set(s,zones);
    }
    if (live) live.workZones=zones;
    return zones;
  }
  const factionNames = ['Вересковый двор', 'Союз переправы', 'Сторожа ключей', 'Серые тропы', 'Каменщики долины',
    'Зелёный бор', 'Шиповник'];
  const teamColors = Object.freeze(['#f44343', '#4285ff', '#16e0d0', '#a765ff', '#ffe238', '#ff9126', '#72dc39', '#ff73c8']);
  const neutralColor = '#b7b7b7';
  const factionTrades = [
    { pay: 'wood', cost: 5, receive: 'food', cargo: 'grain', amount: 6 },
    { pay: 'food', cost: 5, receive: 'wood', cargo: 'wood', amount: 6 },
    { pay: 'wood', cost: 4, receive: 'meds', cargo: 'meds', amount: 2 },
    { pay: 'wood', cost: 5, receive: 'food', cargo: 'jerky', amount: 6 },
    { pay: 'food', cost: 5, receive: 'wood', cargo: 'wood', amount: 7 },
  ];
  // Shared map references are reattached after loading. Only local state is serialized per seat.
  function attachColony(world, g) {
    if (g.world === world) return;
    // Older saves used muted flag colors. Network clients receive the actual
    // seat color even when the server swaps the host and local colony IDs.
    if (!teamColors.includes(g.color)) g.color = teamColors[g.id + 1];
    if (!g.stock) {
      const seed = (world.seed ^ Math.imul(g.id + 1, 0x9e3779b9)) >>> 0;
      Object.assign(g, {
        seed, rng: seed, skillCurve: skillCurveVersion, colonyId: g.id,
        stock: { food: g.food ?? 0, wood: g.wood ?? 0, meds: g.meds ?? 0 },
        log: [], offers: [], bonds: {}, piles: [], stacks: [], event: null, result: null,
        focus: 'balanced', rations: 'full', autoColony: true, endlessBot: true,
        trails: { locations: world.trails.locations, active: null, completed: [] }
      });
      delete g.plots;
      delete g.shelters;
      for (const c of g.members) {
        c.appearance ??= settlerAppearance(world.seed, c.id);
      }
      delete g.nextRecruitAt;
      if (g.mission?.envoy === undefined) delete g.mission;
    }
    Object.defineProperty(g, 'world', { value: world, configurable: true });
    const link = (name, obj, key = name) => Object.defineProperty(g, name, {
      get: () => obj[key], set: value => { obj[key] = value; }, enumerable: false, configurable: true
    });
    // Only the world owns the clock. Never serialize a second one for a bot.
    for (const key of ['tick', 'pause', 'speed']) {
      Object.defineProperty(g, key, { get: () => world[key], configurable: true, enumerable: false });
    }
    for (const key of ['tiles', 'animals', 'weather', 'weatherShift', 'cropClock', 'roofs', 'fires', 'grime', 'mode',
      'visionEnabled', 'mapVersion', 'unlocked', 'scenario', 'kit', 'landmarkSites', 'valleyAreas', 'frontierSites', 'outposts']) link(key, world);
    link('colonists', g, 'members');
    for (const c of g.members) prepareResident(c);
    link('camp', g, 'pos');
    for (const key of ['food', 'wood', 'meds']) link(key, g.stock);
    g.valley ??= { groups: [], prisoners: [] };
    for (const key of Object.keys(materials)) g.stock[key] ??= 0;
    prepareIncidents(g);
    prepareThreats(g);
  }
  const separationSquared = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  function spreadFrontierCamps(candidates, camp, count) {
    const home = { x: camp % W, y: Math.floor(camp / W) };
    // Measure coverage across the entire map, including the edges. These samples
    // are never used as spawn coordinates. Only reachable clearings can win.
    const probes = [], divisions = 12;
    for (let y = 0; y <= divisions; y++) for (let x = 0; x <= divisions; x++) {
      probes.push({ x: (W - 1) * x / divisions, y: (H - 1) * y / divisions, nearest: Infinity });
    }
    // Scale the preferred gap with land per colony. The player's river crossing
    // is fixed, so cap the target for small matches and allow imperfect spacing.
    const target = Math.min(W * .6, 1.1 * Math.sqrt(W * H / (count + 1)));
    function crowding(spot, others) {
      let cost = 0;
      for (const other of others) {
        const d = Math.sqrt(separationSquared(spot, other));
        if (d < 11) return Infinity;
        cost += 20 * Math.max(0, target - d) ** 2;
      }
      return cost;
    }
    function bestClearing(others) {
      // Cache distance to the fixed camps once per probe, then only measure
      // the contribution of the camp being moved.
      for (const p of probes) {
        p.nearest = Infinity;
        for (const site of others) p.nearest = Math.min(p.nearest, separationSquared(p, site));
      }
      let chosen, score = Infinity;
      for (const spot of candidates) {
        const penalty = crowding(spot, others);
        if (penalty >= score) continue;
        let worst = 0, sum = 0;
        for (const p of probes) {
          const d = Math.min(p.nearest, separationSquared(p, spot));
          worst = Math.max(worst, d);
          sum += d;
        }
        // Penalize both the largest hole and the mean squared distance to a camp.
        const cost = penalty + worst + 5 * sum / probes.length;
        if (cost < score) { chosen = spot; score = cost; }
      }
      // Include fixed pairs when comparing whole layouts.
      for (let i = 1; i < others.length; i++) score += crowding(others[i], others.slice(0, i));
      return { chosen, score };
    }
    let best = [home], bestScore = Infinity;
    // Refine two different starts to avoid locking in the first greedy choice.
    for (const farthestFirst of [true, false]) {
      const sites = [home];
      while (sites.length <= count) {
        const next = farthestFirst ? roomiestClearing(candidates, sites) : bestClearing(sites).chosen;
        if (!next) break;
        sites.push(next);
      }
      let score = Infinity;
      for (let pass = 0; pass < 5; pass++) {
        let moved = false;
        for (let i = 1; i < sites.length; i++) {
          const next = bestClearing(sites.filter((_, j) => i !== j));
          if (sites[i] !== next.chosen) moved = true;
          sites[i] = next.chosen;
          score = next.score;
        }
        if (!moved) break;
      }
      if (sites.length > best.length || sites.length === best.length && score < bestScore) {
        best = sites;
        bestScore = score;
      }
    }
    return best.slice(1);
  }
  function roomiestClearing(candidates, others) {
    let chosen, best = 11 ** 2 - 1;
    for (const spot of candidates) {
      let nearest = Infinity;
      for (const site of others) {
        nearest = Math.min(nearest, separationSquared(site, spot));
        if (nearest <= best) break;
      }
      if (nearest > best) {
        chosen = spot;
        best = nearest;
      }
    }
    return chosen;
  }
  function prepareFactions(s, count) {
    if (s.world) return s.valley;
    if (!teamColors.includes(s.color)) s.color = teamColors[0];
    if (s.valley) {
      for (const g of s.valley.groups) attachColony(s, g);
      s.valley.wanderers ??= [];
      s.valley.prisoners ??= [];
      s.colonyCount ??= s.valley.groups.length + 1;
      return s.valley;
    }
    const valley = s.valley = { rng: (s.seed ^ 0x4ab35c79) >>> 0, nextId: 1000, groups: [], prisoners: [], wanderers: [] };
    const total = clamp(Number.isInteger(count) ? count : largeMap ? teamColors.length : 5, 1, teamColors.length);
    const botSlots = s.colonySlots
      ? s.colonySlots.flatMap((slot, id) => slot === 'bot' ? [id] : [])
      : Array.from({ length: total - 1 }, (_, id) => id);
    s.colonyCount = 1;
    if (!botSlots.length) return valley;
    const camp = campGround(s), candidates = [], patches = new Map();
    const inset = largeMap ? 14 : 5;
    const required = [-1, 0, W, 2 * W, W + 2, 2 * W + 2, -W - 2, 2 * W - 2, W + 3];
    // Keep the entire starting party and its initial food sources out of
    // roaming territory. Existing camps retain their saved coordinates.
    const dens = outlandAreas.filter(area => area.unsafeRadius && s.outposts?.[area.id] && !s.outposts[area.id].cleared);
    for (const [pos, steps] of localDistances(s, camp, largeMap ? Infinity : 56, true)) {
      const x = pos % W, y = Math.floor(pos / W);
      if (steps < 12 || x < inset || x >= W - inset || y < inset || y >= H - inset || !bareGround(s.tiles[pos])) continue;
      if (dens.some(area=>distance(pos,s.outposts[area.id].pos) <= area.unsafeRadius + 4)) continue;
      const clearing = [];
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const cell = pos + dy * W + dx, t = s.tiles[cell];
        if (!t.site && !t.order && !t.floor && !t.stockpile && (bareGround(t) || plantBlocksBuilding(t))) clearing.push(cell);
      }
      if (clearing.length < 50 || !required.every(offset => clearing.includes(pos + offset))) continue;
      if (!largeMap) {
        candidates.push({ pos, clearing, separation: distance(pos, camp) });
        continue;
      }
      // Keep the most buildable clearing per small patch to bound the layout search.
      const key = at(Math.floor(x / 6), Math.floor(y / 6));
      if (!patches.has(key) || clearing.length > patches.get(key).clearing.length) {
        patches.set(key, { pos, x, y, clearing });
      }
    }
    if (largeMap) candidates.push(...patches.values());
    const frontierSites = largeMap ? spreadFrontierCamps(candidates, camp, botSlots.length) : null;
    for (const [index, id] of botSlots.entries()) {
      const chosen = frontierSites ? frontierSites[index] : chooseNearbyCamp(valley, candidates);
      if (!chosen) break;
      const { pos, clearing } = chosen;
      const g = { id, pos, name: factionNames[id], members: [],
        reputation: id === 3 ? -18 : 0, links: {}, lastNews: 'Основали лагерь.', stance: 'neutral' };
      attachColony(s, g);
      for (const cell of clearing) if (plantBlocksBuilding(s.tiles[cell])) changeTile(s, cell, 'grass');
      for (const cell of [pos, pos - 1, pos + W, pos + 2 * W]) {
        if (berryBush(s.tiles[cell])) s.tiles[cell].variant = 0;
      }
      for (const cell of [pos - W - 2, pos + 2 * W - 2, pos + W + 3]) s.tiles[cell].variant = 5;
      for (const cell of [pos - 1, pos + W, pos + 2 * W]) {
        const person = colonist(s.seed, valley.nextId++, cell);
        person.job = s.colonists[g.members.length]?.job ?? person.job;
        g.members.push(person);
      }
      Object.assign(g.stock, s.stock);
      if (s.scenario === 'pioneers') placeStarterSupplies(g);
      else {
        for (const [offset, ticks] of [[W + 2, 16], ...(s.scenario === 'orchard' ? [[2 * W + 2, 24]] : [])]) {
          changeTile(g, pos + offset, 'plot');
          starterCrop(g, pos + offset, ticks);
          claim(g, pos + offset);
        }
      }
      valley.groups.push(g);
      s.colonyCount++;
    }
    return valley;
  }
  function chooseNearbyCamp(valley, candidates) {
    const spots = candidates.filter(spot => spot.separation >= 17);
    const chosen = sample(valley, spots.length ? spots : candidates.filter(spot => spot.separation >= 11));
    if (chosen) for (const spot of candidates) {
      spot.separation = Math.min(spot.separation, distance(spot.pos, chosen.pos));
    }
    return chosen;
  }
  const factionRelation = (group, other) => group.links[other.id] ?? 0;
  function relation(a, b) {
    return !a.world ? b : !b.world ? a : {
      reputation: factionRelation(a, b),
      stance: a.treaties?.[b.id] ?? 'neutral',
      nextContact: a.contacts?.[b.id] ?? 0
    };
  }
  function updateRelation(a, b, delta, stance, delay = 8) {
    const link = relation(a, b);
    link.reputation = clamp(link.reputation + delta, -100, 100);
    link.stance = stance ?? link.stance;
    link.nextContact = a.tick + delay;
    if (a.world && b.world) {
      for (const [self, other] of [[a, b], [b, a]]) {
        self.links[other.id] = link.reputation;
        (self.treaties ??= {})[other.id] = link.stance;
        (self.contacts ??= {})[other.id] = link.nextContact;
      }
    } else link.met = true;
  }
  function acquainted(a, b) {
    if (!worldOf(a).visionEnabled) return true;
    if (a.world && b.world) return a.links[b.id] !== undefined;
    const g = a.world ? a : b;
    return !!(g.met || vision(worldOf(a))?.visible[g.pos]);
  }
  // Match the identities used by the renderer, even when a different map
  // actor (a raider or a downed prisoner) supplies the position.
  function visibleVisitors(s, sight = vision(s)) {
    const visible = pos => !sight || sight.visible[pos];
    const groups = s.valley?.groups ?? [];
    const visitors = [];
    const raids = new Map();
    for (const actor of s.animals ?? []) {
      if (!actor.defeated && actor.returnAt === undefined && actor.settler !== undefined) raids.set(actor.settler, actor);
    }
    for (const group of colonies(s)) {
      for (const person of living(group)) {
        const raider = raids.get(person.id);
        const trading = person.id === group.visit?.envoy, marching = person.id === group.mission?.envoy;
        if (group === s && !raider && !trading && !marching) continue;
        if (journeyOf(group, person) && away(group, person)) continue;
        const pos = raider?.pos ?? person.pos;
        if (visible(pos)) visitors.push({ person, group, pos, raider, trading, marching, color: group.color });
      }
    }
    for (const trip of s.valley?.wanderers ?? []) {
      if (visible(trip.person.pos)) visitors.push({ person: trip.person, pos: trip.person.pos, trip, color: neutralColor });
    }
    for (const prisoner of s.valley?.prisoners ?? []) {
      if (['down', 'ordered'].includes(prisoner.status) && visible(prisoner.pos)) {
        visitors.push({ person: prisoner.person, pos: prisoner.pos, prisoner, group: groups.find(g => g.id === prisoner.faction),
          color: factionColor(s, prisoner.faction) });
      }
    }
    for (const person of stationTravelers(s)) {
      if (visible(person.pos)) visitors.push({ person, pos: person.pos, courier: true, group: groups.find(g => g.id === person.faction),
        color: factionColor(s, person.faction) });
    }
    return visitors;
  }
  function factionColor(s, id) {
    if (id == null) return neutralColor;
    if (id === -1) return s.color;
    // The prisoner's camp can still be hidden by fog of war.
    const color = teamColors[id + 1];
    return color === s.color ? teamColors[0] : color ?? neutralColor;
  }
  const knownFactions = s => (s.valley?.groups ?? []).filter(group => !group.disbanded &&
    (group.met || !s.visionEnabled || vision(s)?.visible[group.pos]));
  const canTravel = (g,person) => !person.bondage && person.hp >= 40 && !person.casualty && !person.drafted &&
    !journeyOf(g, person) && !person.task?.carrying && person.task?.survey === undefined &&
    !crisis(person.task) && !isRecovering(person);
  const factionEnvoy = g => campCrew(g).find(person => canTravel(g,person));
  // Human sellers authorize a specific request before any stock moves.
  const tradeTrust = 8;
  const oreTrades = {
    copperOre:{pay:'wood',cost:8,receive:'copperOre',cargo:'copperOre',amount:4},
    ironOre:{pay:'wood',cost:8,receive:'ironOre',cargo:'ironOre',amount:4}
  };
  // A cheap lower bound for panels and network projections. Walking time
  // may increase with terrain, detours and the chosen worker's injuries.
  function tradeRoute(buyer,seller) {
    const ticks = Math.ceil(distance(campPosition(buyer),campPosition(seller)) / tempo(buyer,'move'));
    const longWalk = ticks * 2 > DAY;
    if (longWalk && buyer.ferry?.firstParcelAt != null && seller.ferry?.firstParcelAt != null)
      return {transport:'ferry',longWalk:false,ticks:DAY};
    return {transport:'foot',longWalk,ticks};
  }
  function tradeStatus(s,other) {
    if (other.networkTrade) return other.networkTrade.status ?? null;
    const selling = !!s.visit && (s.visit.buyer ?? -1) === colonyId(other);
    const seller = selling ? s : other, buyer = selling ? other : s;
    const trip = seller.visit;
    if (!trip || trip.relief || (trip.buyer ?? -1) !== colonyId(buyer)) return null;
    const {pay,cost,cargo,amount} = trip;
    const stage = selling ? trip.delivered ? 'returning' : 'sending' : trip.delivered ? 'received' : 'incoming';
    const info = {pay,cost,cargo,amount,stage,blocked:!!trip.blocked};
    if (stage === 'received' && trip.drop != null) info.drop = trip.drop;
    if (trip.transport === 'ferry') return {...info,transport:'ferry',envoy:'Марфа',due:trip.due};
    return {...info,transport:'foot',envoy:seller.colonists.find(c=>c.id === trip.envoy)?.name,steps:trip.path?.length};
  }
  function factionTrade(s, group, action = 'trade', sellerView = false) {
    const ore = typeof action === 'string' && Object.hasOwn(oreTrades,action);
    if (group.networkTrade) return ore ? {...group.networkTrade,offer:oreTrades[action], reason:group.networkTrade.ore?.[action] ?? 'Обмен недоступен'} :
      group.networkTrade;
    const offer = ore ? oreTrades[action] : factionTrades[group.id] ?? factionTrades[0];
    if (!acquainted(s,group)) return {offer,reason:'Сначала познакомьтесь с соседями',transport:'foot',longWalk:false};
    const route = tradeRoute(s,group);
    // A public quote must not disclose a human seller's stocks or crew.
    const human = worldOf(s).multiplayer && !group.autoColony;
    const unavailable = relation(s,group).stance === 'hostile' ? 'Враждебное поселение' :
      s.autoColony && !group.autoColony ? 'Сначала нужно согласие соседей' :
      ore && !discovered(s,'stonecraft') ? 'Сначала изучите шлифовку камня' :
      freeStock(s,offer.pay) < offer.cost ? (sellerView ? 'Покупатель пока не может заплатить' : 'Не хватает припасов лагеря') : '';
    if (human && !sellerView) {
      return {offer,reason:unavailable || (s.tradeRequest ? 'Уже ждём ответа на обмен' : ''),...route};
    }
    const reserve = ore ? 2 : offer.receive === 'food' ? living(group).length * 2 : offer.receive === 'wood' ? 3 : 0;
    const envoy = group.visit ? group.colonists.find(person => person.id === group.visit.envoy) :
      route.transport === 'foot' ? factionEnvoy(group) : undefined;
    const reason = unavailable || (group.visit ? 'Обмен уже в пути' :
      ore && !group.autoColony && !human ? 'Сосед не продаёт руду' :
      ore && campCrew(group).length < 2 ? 'В лагере остался один житель' :
      freeStock(group,offer.receive) < offer.amount + reserve ?
        (sellerView ? 'Мало свободных запасов для продажи' : 'У соседей мало свободных запасов') :
      !envoy && route.transport === 'foot' ? 'Некому идти с грузом' : '');
    return {offer,envoy,reason,visit:group.visit,...route};
  }
  const proposedTo = (buyer,seller) => buyer.tradeRequest?.target === colonyId(seller);
  function tradeProposal(s,other) {
    if (other.networkTrade) return other.networkTrade.proposal;
    const selling = proposedTo(other,s);
    if (!selling && !proposedTo(s,other)) return;
    const buyer = selling ? other : s, seller = selling ? s : other;
    const {id,key,due} = buyer.tradeRequest;
    const {offer,transport,longWalk,reason,envoy} = factionTrade(buyer,seller,key,selling);
    const blocked = buyer.visit || seller.visit || buyer.mission || seller.mission ||
      asksForFood(buyer,seller) || asksForFood(seller,buyer) ? 'Дождитесь завершения другого поручения' :
      buyer.tick < (relation(buyer,seller).nextContact ?? 0) ? 'Дождитесь следующей встречи' : '';
    const info = {id,key,due,offer,transport,longWalk,stage:selling ? 'requested' : 'waiting'};
    if (selling) {
      info.envoy = transport === 'ferry' ? 'Марфа' : envoy?.name;
      info.reason = blocked || reason;
    }
    return info;
  }
  function tradeNote(camp,text,kind='story') {
    note(camp,text,kind,'trails',{panel:'factions'}).trade = true;
  }
  function closeTradeRequest(buyer,seller,text) {
    delete buyer.tradeRequest;
    tradeNote(buyer,(seller ? reliefCamp(seller)+' · ' : '')+text);
    if (seller && !seller.disbanded) tradeNote(seller,reliefCamp(buyer)+' · '+text);
  }
  function advanceTradeRequests(world,seats) {
    for (const buyer of seats) {
      const request = buyer.tradeRequest;
      if (!request) continue;
      const seller = seats.find(g=>colonyId(g)===request.target);
      if (!seller || seller.disbanded || buyer.disbanded || seller.autoColony || buyer.autoColony ||
          !living(buyer).length || !living(seller).length || relation(buyer,seller).stance==='hostile') {
        closeTradeRequest(buyer,seller,'Обмен больше недоступен.');
      } else if (world.tick >= request.due) closeTradeRequest(buyer,seller,'Срок предложения истёк. Запасы остались в лагерях.');
    }
  }
  function dispatchTrade(world,buyer,seller,key,accepted=false) {
    if (world.multiplayer && !seller.autoColony && !accepted) return false;
    const {offer,envoy,reason,transport} = factionTrade(buyer,seller,key,accepted);
    if (reason) return false;
    const visit = {...offer,buyer:colonyId(buyer),transport};
    if (transport === 'ferry') {
      visit.due = world.tick + DAY;
    } else {
      const destination = campGround(buyer), path = findPath(world,envoy.pos,destination);
      if (!path) return false;
      dropCarriedIfNeeded(seller,envoy);
      Object.assign(visit,{envoy:envoy.id,destination,path,due:travelDeadline(world,path)});
    }
    spendFreeStock(buyer,offer.pay,offer.cost);
    spendFreeStock(seller,offer.receive,offer.amount);
    seller.visit = visit;
    seller.lastNews = (transport === 'ferry' ? 'Марфа' : envoy.name) + ' везёт обменный груз.';
    updateRelation(buyer,seller,0);
    return true;
  }
  function negotiateTrade(world,a,b,action) {
    if (a.autoColony || b.autoColony) return false;
    const request = b.tradeRequest;
    if (proposedTo(a,b) && action === 'cancelTrade:'+a.tradeRequest.id) {
      closeTradeRequest(a,b,'Предложение отозвано.');
      return true;
    }
    if (proposedTo(b,a) && action === 'declineTrade:'+request.id) {
      closeTradeRequest(b,a,'Предложение отклонено.');
      return true;
    }
    if (!living(a).length || !living(b).length || relation(a,b).stance==='hostile') return false;
    if (proposedTo(b,a)) {
      if (action !== 'acceptTrade:'+request.id || world.tick >= request.due || tradeProposal(a,b).reason ||
          !dispatchTrade(world,b,a,request.key,true)) return false;
      closeTradeRequest(b,a,'Обмен согласован. '+a.lastNews);
      return true;
    }
    const key = action.slice('proposeTrade:'.length);
    if (!action.startsWith('proposeTrade:') || key !== 'trade' && !Object.hasOwn(oreTrades,key) ||
        a.tradeRequest || a.visit || b.visit || a.mission || b.mission || asksForFood(a,b) || asksForFood(b,a) ||
        world.tick < (relation(a,b).nextContact ?? 0) || factionTrade(a,b,key).reason) return false;
    a.tradeSequence = (a.tradeSequence ?? 0)+1;
    a.tradeRequest = {id:a.tradeSequence,target:colonyId(b),key,due:world.tick+DAY};
    tradeNote(a,'Ждём согласия на обмен от соседей «'+reliefCamp(b)+'».');
    tradeNote(b,reliefCamp(a)+' предлагает обмен. На ответ есть сутки.','journey');
    return true;
  }
  // Each requester can have one open appeal. The only food in transit
  // belongs to the donor's visit, never to a second copy of the appeal.
  const reliefBatch = 6;
  const reliefCamp = s => s.name ?? 'Первый лагерь';
  function reliefNote(s,text,kind='story',stage,amount) {
    const entry = note(s,text,kind,'trails',{panel:'factions'});
    if (stage) entry.relief = amount == null ? {stage} : {stage,amount};
  }
  const reliefRoute = (from,to) => from.visit?.relief && from.visit.buyer === colonyId(to) ? from.visit : null;
  const asksForFood = (from,to) => from.reliefRequest?.target === colonyId(to);
  const reliefTransport = (a,b) => a.ferry?.firstParcelAt != null && b.ferry?.firstParcelAt != null &&
    distance(campPosition(a),campPosition(b)) > tempo(a,'move') * DAY ? 'ferry' : 'foot';
  function reliefEnvoy(s) {
    return campCrew(s).find(c => breakSafe(s,c) && !c.bondage && !c.sick && !committed(c) && c.hp >= 55 &&
      !c.task?.carrying && c.task?.survey === undefined && !c.task?.input &&
      !['firefight','rescue','recover','heal','capture','lead','eat','leisure','patrol'].includes(c.task?.job));
  }
  const walkCost = (s,start,path) => path.reduce((total,cell,i) =>
    total + travelCost(s,i ? path[i-1] : start,cell),0);
  function reliefWalkStatus(donor,receiver,person) {
    // The courier can't eat from the sealed parcel. Budget the return to
    // camp as well as the outward walk from the worker's current position.
    const world = worldOf(donor), target = campGround(receiver), home = campGround(donor);
    const budget = DAY * tempo(world,'move') * movementFactor(person);
    if (distance(person.pos,target) + distance(target,home) > budget) return 'long';
    const out = findPath(world,person.pos,target), back = findPath(world,target,home);
    if (!out || !back) return 'blocked';
    return walkCost(world,person.pos,out) + walkCost(world,target,back) > budget ? 'long' : '';
  }
  function reliefOffer(donor,receiver) {
    const request = receiver.reliefRequest;
    const wanted = Math.min(request.amount,rationForecast(receiver).missing);
    // Keep a full day of rations at home, including the courier, children
    // and captives (who cannot eat prepared dishes). Never ship a portion
    // that a cook or a hungry resident has already reserved.
    let amount = Math.min(reliefBatch,wanted,freeStock(donor,'food'));
    while (amount > 0 && mealBudget(donor,donor.rations,{rawChange:-amount}).missing) amount--;
    const transport = reliefTransport(donor,receiver);
    const courier = transport === 'foot' && reliefEnvoy(donor);
    const envoy = transport === 'ferry' ? 'Марфа' : courier?.name;
    const reason = !wanted ? 'Соседям уже хватает еды' :
      donor.threats.active || receiver.threats.active ? 'Дождитесь конца тревоги' :
      donor.visit || receiver.visit || donor.mission || receiver.mission ? 'Дождитесь возвращения посланника' :
      !amount ? 'Нет свободной еды сверх суточного запаса' :
      transport === 'foot' && (campCrew(donor).length < 2 || !envoy) ? 'Нужны здоровый посланник и ещё один житель в лагере' : '';
    const walk = !reason && courier && reliefWalkStatus(donor,receiver,courier);
    return {stage:'requested',due:request.due,asked:request.amount,amount,envoy,transport,
      reason:walk === 'blocked' ? 'Путь перекрыт' : reason,longWalk:walk === 'long'};
  }
  // The multiplayer projection sends only this summary for a known
  // neighbour. No other settlement's inventory, route or resident IDs.
  function reliefStatus(s,other) {
    if (other.networkRelief) return other.networkRelief;
    if (other.networkTrade || !other.colonists || !acquainted(s,other))
      return {stage:'ready',amount:0,reason:'Сначала познакомьтесь с соседями'};
    const outgoing = reliefRoute(s,other), trip = outgoing || reliefRoute(other,s);
    if (trip) {
      const stage = trip.delivered ? outgoing ? 'returning' : 'received' : outgoing ? 'sending' : 'incoming';
      if (trip.transport === 'ferry') return {stage,amount:trip.amount,envoy:'Марфа',transport:'ferry',due:trip.due,
        blocked:!!trip.blocked,reason:''};
      const envoy = (outgoing ? s : other).colonists.find(c => c.id === trip.envoy)?.name;
      return {stage,amount:trip.amount,envoy,transport:'foot',blocked:!!trip.blocked,steps:trip.path?.length,reason:''};
    }
    if (asksForFood(s,other)) {
      const {amount,due} = s.reliefRequest;
      const reason = s.threats.active || other.autoColony && other.threats.active ? 'Ждём безопасного выхода' : '';
      return {stage:'waiting',amount,due,reason,transport:reliefTransport(s,other)};
    }
    if (asksForFood(other,s)) return reliefOffer(s,other);
    const link = relation(s,other);
    const due = Math.max(s.reliefAfter ?? 0,link.nextContact ?? 0);
    const amount = Math.min(reliefBatch,rationForecast(s).missing);
    const reason = !amount ? 'На ближайшие сутки еды хватает' :
      link.stance === 'hostile' ? 'Сначала заключите перемирие' :
      s.reliefRequest ? 'Уже обратились к соседям' :
      colonies(s).some(g => reliefRoute(g,s) && !g.visit.delivered) ? 'Помощь уже в пути' :
      s.threats.active ? 'Дождитесь конца тревоги' :
      s.visit || s.mission || other.visit || other.mission ? 'Дождитесь возвращения посланника' :
      s.tick < due ? 'Соседи пока не принимают просьбы' : '';
    return {stage:'ready',amount,reason,transport:reliefTransport(s,other),due:amount && s.tick < due ? due : undefined};
  }
  function closeRelief(receiver,donor,explanation) {
    delete receiver.reliefRequest;
    if (donor && !donor.disbanded) {
      updateRelation(receiver,donor,0);
      reliefNote(donor,reliefCamp(receiver) + ' · ' + explanation,'story','reply');
    }
    reliefNote(receiver,(donor ? reliefCamp(donor) + ' · ' : '') + explanation,'story','closed');
  }
  function reliefAction(world,a,b,action) {
    if (action === 'cancelRelief') {
      if (!asksForFood(a,b)) return false;
      closeRelief(a,b,'просьба о еде отозвана.');
      return true;
    }
    if (action === 'declineRelief') {
      if (!asksForFood(b,a)) return false;
      closeRelief(b,a,'просьба о еде отклонена. Припасы остались в лагере.');
      return true;
    }
    if (relation(a,b).stance === 'hostile' || !living(a).length || !living(b).length) return false;
    const status = reliefStatus(a,b);
    if (status.reason || !status.amount) return false;
    if (action === 'askRelief') {
      if (status.stage !== 'ready') return false;
      a.reliefRequest = {target:colonyId(b),amount:status.amount,due:world.tick + DAY};
      a.reliefLastAsk = world.tick;
      updateRelation(a,b,0,undefined,0);
      reliefNote(a,'Ждём ответа от соседей «' + reliefCamp(b) + '». Запросили еды · ' + status.amount + '.','story','asked',status.amount);
      reliefNote(b,reliefCamp(a) + ' просит еды · ' + status.amount + '. На ответ есть сутки.','bad','requested',status.amount);
      return true;
    }
    if (status.stage !== 'requested' || world.tick >= status.due) return false;
    const parcel = {relief:true,buyer:colonyId(b),amount:status.amount,cargo:'food',transport:status.transport};
    if (status.transport === 'ferry') {
      parcel.due = world.tick + DAY;
    } else {
      const envoy = reliefEnvoy(a), destination = campGround(b), path = findPath(world,envoy.pos,destination);
      if (!path) return false;
      dropCarriedIfNeeded(a,envoy);
      Object.assign(parcel,{envoy:envoy.id,destination,path,due:travelDeadline(world,path)});
    }
    spendFreeStock(a,'food',status.amount);
    a.visit = parcel;
    delete b.reliefRequest;
    reliefNote(a,status.envoy + ' везёт еду соседям «' + reliefCamp(b) + '» · −' + status.amount + '.','story','sent',status.amount);
    reliefNote(b,status.envoy + ' везёт еду из поселения «' + reliefCamp(a) + '» · ' + status.amount + '. Нужен носильщик.','good');
    return true;
  }
  function advanceRelief(world,seats) {
    for (const receiver of seats) {
      const request = receiver.reliefRequest;
      if (!request || receiver.disbanded) continue;
      const donor = seats.find(g => colonyId(g) === request.target);
      if (!donor || donor.disbanded || relation(receiver,donor).stance === 'hostile') {
        closeRelief(receiver,donor,'помощь недоступна.');
      } else if (world.tick >= request.due) {
        closeRelief(receiver,donor,'срок ответа на просьбу о еде истёк.');
      } else if (!rationForecast(receiver).missing) {
        closeRelief(receiver,donor,'просьба снята, еды уже хватает.');
      } else if (donor.autoColony) {
        // Keep the appeal open while the camp defends itself. A pantry
        // restock, withdrawal or the original deadline still ends it.
        if (donor.threats.active || receiver.threats.active) continue;
        const offer = reliefOffer(donor,receiver);
        if (offer.longWalk) {
          closeRelief(receiver,donor,'помощь не отправлена. Путь туда и обратно займёт больше суток.');
          continue;
        }
        const order = {kind:'diplomacy',target:colonyId(receiver),action:'sendRelief'};
        if (offer.reason || !colonyCommand(world,colonyId(donor),order)) {
          closeRelief(receiver,donor,'помощь не отправлена. ' + (offer.reason || 'Путь перекрыт') + '.');
        }
      }
    }
  }
  function addFactionSettler(s, person, near = campGround(s)) {
    if (Generations.places(s) >= populationLimit) return false;
    const occupied = new Set(campCrew(s).map(worker => worker.pos));
    const pos = standable(s.tiles[near], s.tiles) && !occupied.has(near) ? near :
      freeStandingPath(s,near,occupied,undefined,s.tiles[near].forPrisoners ? passable : hostileWalkable)?.at(-1);
    if (pos === undefined) return false;
    for (const other of campCrew(s)) {
      const key = bondKey(person, other), score = s.valley?.bonds?.[key];
      if (score !== undefined) s.bonds[key] = score;
    }
    s.colonists.push({ ...person, pos, from: pos, task: null, hunger: 0,
      ...(!person.bondage && {arrivedAt:s.tick}) });
    note(s, person.name + (person.bondage ? ' отправляется на принудительные работы.' : ' присоединяется к лагерю.'),
      person.bondage ? 'bad' : 'good', 'people', {person:person.id});
    return true;
  }
  function detachResident(s, c, movingTogether = false) {
    releaseSupportPartner(s,c);
    if (movingTogether) delete c.court;
    else leaveFamily(s, c);
    dropCarriedIfNeeded(s, c);
    const bed = assignedBed(s, c.id);
    if (bed !== undefined) delete s.tiles[bed].bedOwner;
    s.offers = s.offers.filter(offer => offer.id !== c.id);
    s.colonists.splice(s.colonists.indexOf(c), 1);
    if (s.children?.some(child => child.mentor === c.id)) findGuardians(s);
    delete c.drafted;
    delete c.arrivedAt;
    delete c.leisurePlan;
    delete c.waitUntil;
    delete c.patrol;
    clearTactics(c);
  }
  function dropCarriedIfNeeded(s, c) {
    if (c.carry) dropCarried(s, c);
    c.task = null;
  }
  // Invitations are voluntary moves. Never split a couple or leave a
  // dependent behind, even if one of the adults is temporarily away.
  function recruitmentPlan(home,source) {
    if (!source.autoColony || !acquainted(home,source)) return;
    const link=relation(home,source);
    if (link.stance!=='allied' || link.reputation<64) return;
    const residents=new Map(living(source).map(p=>[p.id,p]));
    const crew=campCrew(source), present=new Set(crew);
    const carers=child=>[child.mentor,...(child.parents ?? []).map(p=>p.id)].filter(id=>residents.has(id));
    const dependants=[...(source.children ?? []),...(source.expecting ?? [])];
    const responsible=new Set(dependants.flatMap(carers));
    const single=crew.find(p=>p.spouse==null && !responsible.has(p.id) && canTravel(source,p));
    let family, beds;
    for (const p of residents.values()) {
      const partner=residents.get(p.spouse);
      if (p.spouse!=null && (!partner || partner.spouse!==p.id || partner.id<p.id)) continue;
      if (!partner && !responsible.has(p.id)) continue;
      const adults=partner ? [p,partner] : [p];
      const ids=new Set(adults.map(q=>q.id));
      const follows=child=>carers(child).some(id=>ids.has(id));
      const children=(source.children ?? []).filter(follows);
      const expecting=(source.expecting ?? []).filter(follows);
      const shared=[...children,...expecting].some(child=>carers(child).some(id=>!ids.has(id)));
      const places=adults.length+children.length+expecting.length;
      const cost=welcomeCost*adults.length;
      const demand=Generations.places(home)+places;
      beds ??= shelters(home);
      const reason=shared ? 'У ребёнка есть родитель или опекун в другой семье' :
        !crew.some(q=>!ids.has(q.id) && !q.casualty && !q.bondage) ? 'В родном лагере нужен ещё один взрослый' :
        home.threats.active || source.threats.active ? 'Дождитесь конца тревоги' :
        adults.some(q=>!present.has(q) || !canTravel(source,q) || q.sick || q.carry || q.task?.input || committed(q) ||
          ['rescue','heal','capture','lead','firefight'].includes(q.task?.job)) ?
          'Дождитесь, пока вся семья сможет выехать' :
        children.some(child=>child.id===source.supperGift?.child) ? 'Дождитесь завтрака ребёнка' :
        demand>populationLimit ? 'В лагере не хватит места для всей семьи' :
        freeStock(home,'food')<cost ? 'Не хватает свободных порций' :
        beds<demand ? 'Нужны места под крышей · ещё '+(demand-beds) : '';
      // Recheck the composition on the server if the panel became stale.
      const action=['recruitFamily',...ids,'kids',...children.map(c=>c.id),'due',...expecting.map(c=>c.due)].join(':');
      const offer={action,names:adults.map(q=>q.name).join(' и '),children:children.length,
        expecting:expecting.length,places,cost,reason};
      if (!family || !reason) family={adults,children,expecting,offer};
      if (!reason) break;
    }
    return {single,family};
  }
  function recruitment(home,source) {
    if (source.networkTrade) return source.networkRecruitment;
    const plan=recruitmentPlan(home,source);
    if (plan) return {single:!!plan.single && living(source).length>1,family:plan.family?.offer};
  }
  function inviteFamily(home,source,action) {
    const family=recruitmentPlan(home,source)?.family;
    if (!family || family.offer.action!==action || family.offer.reason) return false;
    const {adults,children,expecting,offer}=family;
    const movers=[...adults,...children], spots=new Map();
    for (const person of movers) {
      const pos=newcomerSpot(home,spots.values());
      if (pos===undefined) return false;
      spots.set(person,pos);
    }
    // Nothing changes until every arrival has a separate safe tile.
    spendFreeStock(home,'food',offer.cost);
    if (children.length) {
      source.children=source.children.filter(c=>!children.includes(c));
      if (children.some(c=>c.id===source.childFirst)) delete source.childFirst;
      (home.children ??= []).push(...children);
      for (const child of children) delete child.outing;
    }
    if (expecting.length) {
      source.expecting=source.expecting.filter(c=>!expecting.includes(c));
      (home.expecting ??= []).push(...expecting);
    }
    if (adults.length===2) {
      const key=bondKey(...adults);
      (home.bonds ??= {})[key]=bond(source,...adults);
      if (source.bonds) delete source.bonds[key];
    }
    for (const adult of adults) {
      home.offers.push(...source.offers.filter(o=>o.id===adult.id));
      detachResident(source,adult,true);
      adult.arrivedAt=home.tick;
      home.colonists.push(adult);
    }
    for (const [person,pos] of spots) {
      person.pos=person.from=pos;
      Civ.remember(home,person,'Переезд всей семьёй · '+reliefCamp(home));
    }
    findGuardians(home);
    updateRelation(home,source,-10);
    note(source,'Семья переехала в поселение «'+reliefCamp(home)+'» · '+offer.names+'.','story','people');
    note(home,'Новый дом для семьи · '+movers.map(p=>p.name).join(', ')+'. Расход еды · '+offer.cost+'.',
      'good','people',{person:adults[0].id,companion:adults[1]?.id});
    return true;
  }
  function absorbColony(a, b) {
    const world = worldOf(a);
    if (Generations.places(a) + Generations.places(b) > populationLimit) return false;
    if (!b.world || b.trails.active || b.threats.active || b.visit || b.mission ||
        colonies(world).some(g => g.visit?.buyer === b.id || g.mission?.target === b.id) ||
        b.animals.some(animal => animal.faction === b.id && animal.threat)) return false;
    for (const key of ['stockpile', 'field']) prepareZoneIds(a, key);
    for (const dirt of Object.values(world.grime ?? {})) if (dirt.owner === b.id) dirt.owner = colonyId(a);
    const zones = new Map();
    for (const tile of world.tiles) if (tile.colony === b.id) {
      if (a.world) tile.colony = a.id;
      else delete tile.colony;
      for (const [key, next] of Object.values(zoneIds)) {
        const data = key === 'stockpileId' && tile.priorStorage ? tile.priorStorage : tile;
        if (data[key] === undefined) continue;
        const label = key + data[key];
        if (!zones.has(label)) zones.set(label, a[next]++);
        data[key] = zones.get(label);
      }
    }
    for (const animal of world.animals) if (animal.handler === b.id) animal.handler = colonyId(a);
    for (const [key, amount] of Object.entries(b.stock)) {
      a.stock[key] = (a.stock[key] ?? 0) + amount;
      b.stock[key] = 0;
    }
    for (const key of ['colonists', 'piles', 'stacks', 'offers']) a[key].push(...b[key].splice(0));
    if (b.children?.length) (a.children ??= []).push(...b.children.splice(0));
    if (b.expecting?.length) (a.expecting ??= []).push(...b.expecting.splice(0));
    for (const key of ['layerQueue', 'reinstalls', 'bonds']) Object.assign(a[key] ??= {}, b[key]);
    a.valley.prisoners.push(...b.valley.prisoners.splice(0));
    b.disbanded = true;
    note(a, 'Поселение «' + b.name + '» присоединилось вместе с жителями и постройками.', 'good', 'people');
    return true;
  }
  function factionAction(s, id, action) {
    if (!knownFactions(s).some(g => g.id === id)) return false;
    return colonyCommand(s, colonyId(s), { kind: 'diplomacy', target: id, action });
  }
  // Commands resolve IDs against the current world, never against client-supplied objects.
  function colonyCommand(world, issuer, order) {
    const seats = colonies(world), a = seats.find(g => colonyId(g) === issuer);
    if (!a || world.result || !order) return false;
    switch (order.kind) {
      case 'place': return Array.isArray(order.cells) && order.cells.every(pos => Number.isInteger(pos) && a.tiles[pos]) &&
        queuePlacement(a, order.cells, order.type, order.rotation);
      case 'work': return setWorkPriority(a, order.person, order.job, order.priority);
      case 'attackResponse': return setAttackResponse(a,order.person,order.response);
      case 'combatRole': return setCombatRole(a,order.person,order.role);
      case 'shift': return setShift(a, order.person, order.shift);
      case 'fireside': return setFireside(a,order.pos,order.enabled);
      case 'pledge': return answerPledge(a,order);
      case 'carry': return orderCarry(a, order);
      case 'treat': return orderTreatment(a, order.person, order.target);
      case 'clean': return prioritizeCleaning(a, order.pos, order.urgent);
      case 'leisure': return planLeisure(a, order.person, order.activity);
      case 'support': return orderSupport(a, order.person, order.friend, order.cancel);
      case 'remember': return orderRemembrance(a, order.person, order.deceased, order.cancel);
      case 'apprentice': return welcomeApprentice(a, order.person, false);
      case 'foster': return welcomeApprentice(a, order.person, true);
      case 'planChild': return planChild(a, order.person, order.partner);
      case 'guardian': return assignGuardian(a, order.person, order.child);
      case 'childFirst': return setChildFirst(a, order.child, order.dawn);
      case 'supperGift': return offerSupper(a, order);
      case 'tablePace': {
        const {pos,quick} = order;
        if (!Number.isInteger(pos) || typeof quick!=='boolean' || a.tiles[pos]?.type!=='table' ||
            !availableTo(a,pos) || hasObjectOrder(a.tiles[pos])) return false;
        if (quick) a.tiles[pos].quickMeals=true;
        else delete a.tiles[pos].quickMeals;
        return true;
      }
      case 'studyTrade': return studyTrade(a,order.person,order.child,order.job);
      case 'handover': return handover(a, order.person, order.student);
      case 'lightDuty': return setLightDuty(a, order.person, order.enabled);
      case 'rations': return setRations(a, order.plan);
      case 'research': return setResearch(a, order.topic);
      case 'industry': return setIndustry(a, order.line);
      case 'power': return setPowerPolicy(a, order);
      case 'thermostat': return setThermostat(a, order);
      case 'roomClimate': return setRoomClimate(a, order);
      case 'bedUse': return setBedUse(a,order);
      case 'reserveBed': return reserveBed(a,order.person,order.pos);
      case 'emancipate': return emancipate(a,order.person);
      case 'flight': return orderFlight(a);
      case 'smelt': return setSmelt(a, order.pos, order.metal, order.count);
      case 'cut': return Number.isInteger(order.pos) && availableTo(a, order.pos) && setCut(a, order.pos, order.enabled);
      case 'crop': return setFieldCrop(a, order.pos, order.crop);
      case 'glean': return setGlean(a, order.pos, order.enabled);
      case 'winterSowing': return winterSowing(a);
      case 'move': return orderMove(a, order.person, order.pos, !!order.append);
      case 'attack': return orderAttack(a, order.people, order.target, order.targetType) > 0;
      case 'stopAttack': return Array.isArray(order.people) && stopAttack(a, order.people) > 0;
      case 'foodHunt': return setFoodHunt(a, order.enabled);
      case 'diplomacy': break;
      default: return false;
    }
    const b = seats.find(g => colonyId(g) === order.target), action = order.action;
    if (world.multiplayer && !b?.autoColony && ['recruit', 'unite'].includes(action)) return false;
    if (!b || b === a || !acquainted(a, b)) return false;
    if (world.multiplayer && typeof action === 'string' && /^(propose|accept|decline|cancel)Trade:/.test(action))
      return negotiateTrade(world,a,b,action);
    if (['askRelief','sendRelief','declineRelief','cancelRelief'].includes(action)) return reliefAction(world,a,b,action);
    if (b.visit || a.visit || a.mission || b.mission || asksForFood(a,b) || asksForFood(b,a)) return false;
    const link = relation(a, b), rep = link.reputation, stance = link.stance;
    if (world.tick < (link.nextContact ?? 0)) return false;
    if (action === 'gift' || action === 'truce') {
      if (a.stock.food < 5 || action === 'truce' && stance !== 'hostile') return false;
      spendStock(a, 'food', 5);
      addPile(b, campGround(b), 'food', 5, true);
      updateRelation(a, b, action === 'truce' ? 30 : 14, action === 'truce' ? 'neutral' : stance);
    } else if (action === 'ally') {
      if (stance !== 'neutral' || rep < 45) return false;
      updateRelation(a, b, 0, 'allied');
    } else if (action === 'trade' || typeof action === 'string' && Object.hasOwn(oreTrades,action)) {
      if (!dispatchTrade(world,a,b,action)) return false;
    } else if (typeof action==='string' && action.startsWith('recruitFamily:')) {
      return inviteFamily(a,b,action);
    } else if (action === 'recruit') {
      if (Generations.places(a) >= populationLimit) return false;
      const recruit = recruitmentPlan(a,b)?.single;
      if (living(b).length < 2 || !recruit || freeStock(a,'food') < welcomeCost) return false;
      detachResident(b, recruit);
      a.colonists.push(recruit);
      spendFreeStock(a,'food',welcomeCost);
      updateRelation(a, b, -10);
    } else if (action === 'unite') {
      const cost = living(b).length * 5;
      if (stance !== 'allied' || rep < 80 || a.stock.food < cost || !absorbColony(a, b)) return false;
      spendStock(a, 'food', cost);
    } else if (action === 'war') {
      if (stance === 'hostile') return false;
      updateRelation(a, b, -65 - rep, 'hostile');
    } else if (action === 'raid') {
      const envoy = factionEnvoy(a);
      if (stance !== 'hostile' || !envoy || campCrew(a).length < 2 || a.threats.active || b.threats.active ||
          world.tick < (a.raidReadyAt ?? 0)) return false;
      const destination = campGround(b), path = findPath(world, envoy.pos, destination);
      if (!path) return false;
      dropCarriedIfNeeded(a, envoy);
      a.mission = { target: order.target, envoy: envoy.id, path, destination, due: travelDeadline(world, path) };
      a.raidReadyAt = world.tick + DAY * 3;
      a.lastNews = envoy.name + ' выходит в набег на ' + (b.name ?? 'ваш лагерь') + '.';
      updateRelation(a, b, -12);
    } else return false;
    if (!a.world || !b.world) note(world, action === 'raid' ? a.lastNews : action === 'trade' ? b.lastNews :
      (b.name ?? a.name) + ' · отношения ' + relation(a, b).reputation + '.', action === 'raid' ? 'bad' : 'story', 'people');
    return true;
  }
  function planSurvey(s, neighbor, food) {
    const crew = campCrew(s).filter(c => !c.casualty && !c.drafted && !journeyOf(s,c) && !c.recovery);
    if (crew.length < 3 || crew.some(c => c.task?.job === 'move' || c.mood < 32)) return;
    const scout = crew.filter(c => !c.carry && !c.bondage && !committed(c) && !c.sick &&
      c.hp > 75 && c.energy > 60 && c.hunger < 20 && c.mood >= 60 && relaxation(c) >= 35 &&
      workPriority(c,'farm') !== 1 && canPlanLeisure(s,c)).sort((a,b) => b.energy - a.energy)[0];
    if (!scout) return;
    const destination = campGround(neighbor);
    const trip = planMoveGroup(s, [scout.id], destination)[0];
    if (!trip) return;
    // Both legs must exist before committing a worker. Slow ground and injury
    // matter on valley maps where the path may be several hundred cells long.
    const back = findPath(s, trip.end, campGround(s));
    if (!back) return;
    const days = (walkCost(s,scout.pos,trip.path) + walkCost(s,trip.end,back)) / (tempo(s,'move') * Health.pace(scout) * DAY);
    const report = settlementReport(s);
    const relief = crew.length >= 5 && report.beds >= report.bedDemand &&
      !report.outlook.some(date => ['cold','heat','storm'].includes(date.weather));
    if (food < days + .5 && !relief) return;
    const previous = scout.task;
    if (!issue(s, { kind:'move', person:scout.id, pos:destination })) return;
    if (!issue(s, { kind:'move', person:scout.id, pos:campGround(s), append:true })) {
      scout.task = previous;
      return;
    }
    scout.task.survey = colonyId(neighbor);
    s.lastNews = scout.name + ' отправляется на разведку.';
  }
  function recallSurvey(s, crew, report) {
    for (const scout of crew) {
      const task = scout.task;
      if (task?.survey === undefined || task.waypoints?.length !== 2) continue;
      const target = colonies(s).find(other => colonyId(other) === task.survey);
      if (target && !acquainted(s,target) && !s.threats.active && report.foodDays >= 1 &&
          scout.energy >= 24 && scout.mood >= 35 && scout.hp >= 60 && !scout.sick) continue;
      if (issue(s, { kind:'move', person:scout.id, pos:campGround(s) })) {
        s.lastNews = scout.name + ' возвращается с разведки.';
      }
    }
  }
  function localTrade(s,other,action='trade') {
    // Keep an autonomous exchange from taking the last worker, tomorrow's
    // meals or the wood needed for fuel. Ore orders follow the same checks.
    if (!other.autoColony || s.threats.active || other.threats.active || s.mission || s.visit || other.mission ||
        other.visit || s.reliefRequest || other.reliefRequest || s.tick < (relation(s,other).nextContact ?? 0)) return false;
    const {offer,reason,envoy,transport,longWalk} = factionTrade(s,other,action);
    if (reason || longWalk) return false;
    if (offer.pay === 'wood' && freeStock(s,'wood') < offer.cost + (action === 'trade' ? 6 : 12)) return false;
    if (offer.receive === 'wood' && (freeStock(s,'wood') >= 15 || freeStock(other,'wood') < offer.amount + 6)) return false;
    if (offer.receive === 'food' && foodOutlook(s).foodDays >= 1.5 && !rationForecast(s).missing) return false;
    if (offer.receive === 'meds' && s.stock.meds >= 2) return false;
    if (offer.pay === 'food' && mealBudget(s,s.rations,{rawChange:-offer.cost}).missing) return false;
    if (offer.receive === 'food' && mealBudget(other,other.rations,{rawChange:-offer.amount}).missing) return false;
    if (transport === 'ferry') return true;
    return campCrew(other).length >= 3 && breakSafe(other,envoy) && !envoy.sick && !committed(envoy) &&
      !envoy.task?.input && !reliefWalkStatus(other,s,envoy);
  }
  function planForeignAffairs(s) {
    const world = worldOf(s);
    const turn = (colonyId(s) + 2) * 5;
    if (s.threats.active || s.visit || s.mission || s.tick < DAY * 2 || s.tick % 16 !== turn % 16 || s.reliefRequest) return;
    const others = colonies(s).filter(g => g !== s && !g.visit && !g.mission)
      .sort((a, b) => distance(campPosition(s), campPosition(a)) - distance(campPosition(s), campPosition(b)));
    const {foodDays:food,foodLoose} = foodOutlook(s);
    // Review shortages between meals. Don't keep asking when a neighbour
    // declines, an existing parcel is on the road, or hauling is enough.
    if (s.tick >= (s.reliefAfter ?? 0) && rationForecast(s).missing > foodLoose &&
        (s.reliefLastAsk == null || s.tick - s.reliefLastAsk >= DAY*2) &&
        !colonies(s).some(g => g.visit?.buyer === colonyId(s) && !g.visit.delivered && stockKey(g.visit.cargo) === 'food')) {
      for (const target of others) {
        if (!acquainted(s,target) || relation(s,target).reputation < 0) continue;
        if (issue(s,{kind:'diplomacy',target:colonyId(target),action:'askRelief'})) return;
      }
    }
    if (s.tick % DAY !== turn) return;
    const unknown = others.find(g => !acquainted(s, g));
    if (unknown && food >= 1.6 && living(s).length >= 3 && day(s) % 4 === (colonyId(s) + 1) % 4) {
      planSurvey(s, unknown, food);
      if (campCrew(s).some(c => c.task?.survey !== undefined)) return;
    }
    for (const target of others) {
      if (!acquainted(s, target)) continue;
      const { stance, reputation } = relation(s, target);
      const send = action => colonyCommand(world, colonyId(s), { kind: 'diplomacy', target: colonyId(target), action });
      // Take in a household when an ally has too few covered beds. Give
      // housing already under construction a chance to resolve the shortage.
      if (target.world && target.autoColony && stance==='allied' && reputation>=64 && food>=3 &&
          shelters(target)<Generations.places(target)) {
        const housing=settlementReport(target);
        if (housing.beds+housing.coveredQueued<housing.bedDemand) {
          const offer=recruitment(s,target)?.family;
          if (offer && !offer.reason && freeStock(s,'food')>=offer.cost+4*(Generations.places(s)+offer.places) &&
              send(offer.action)) break;
        }
      }
      if (stance === 'hostile') {
        if (living(s).length < 2 ? send('truce') : send('raid')) break;
      } else if (!target.world) {
        if (s.id === 3 && food < 1 && send('war')) break;
        if (food > 3 && reputation < 45 && send('gift')) break;
      } else if (stance === 'allied' && reputation >= 80 && food >= 3 && living(s).length >= living(target).length) {
        // A shared shift needs a feasible round trip. A distant ally is more
        // useful as a trade partner than as a second workplace days away.
        const path = findPath(world,campGround(s),campGround(target));
        if (path && path.length * 2 <= DAY * tempo(s,'move') && send('unite')) break;
      }
      else if (stance === 'neutral' && reputation >= 45 && send('ally')) break;
      else if (s.id === 3 && stance !== 'allied' && (food < 1 || day(s) > 5) && send('war')) break;
      else if (food >= 2.4 && send('gift')) break;
      else if ((food < 1.5 || s.stock.wood < 15) && localTrade(s,target) && send('trade')) break;
    }
  }
  function factionBonds(s, group) {
    return group.members.flatMap((person, i) => group.members.slice(i + 1).map(other => ({
      person: person.name, other: other.name, score: group.bonds?.[bondKey(person, other)] ?? 0
    }))).filter(pair => Math.abs(pair.score) >= 3).sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  }
  function advanceFactionVisit(world, seller) {
    const visit = seller.visit;
    if (!visit) return;
    // Abandoned camps retain their stock in case a prisoner comes home.
    // Find them too so an undelivered order can refund both accounts.
    const buyerId = visit.buyer ?? -1;
    const buyer = colonyId(world) === buyerId ? world : world.valley?.groups.find(g => colonyId(g) === buyerId);
    const ferry = visit.transport === 'ferry';
    const envoy = ferry ? null : living(seller).find(person => person.id === visit.envoy);
    // Marfa carries a single outgoing parcel on her regular crossing.
    // Allow one more day to land during a siege. After a successful
    // exchange the payment belongs to the seller even on a failed return.
    const failed = ferry ? world.tick >= visit.due + DAY || !living(seller).length : !envoy || world.tick >= visit.due;
    if (!buyer || buyer.disbanded || failed) {
      if (visit.relief) {
        if (!visit.delivered) {
          seller.stock.food += visit.amount;
          reliefNote(seller,'Доставка сорвалась. Еда возвращена в лагерь · +' + visit.amount + '.','story','refund',visit.amount);
          if (buyer) reliefNote(buyer,'Доставка сорвалась. Попросите помощи снова.','bad');
        }
      } else if (!visit.delivered) {
        if (buyer) {
          buyer.stock[visit.pay] += visit.cost;
          note(buyer,'Обмен сорвался. Оплата возвращена · ' + T.supplies({[visit.pay]:visit.cost}) + '.','bad','trails',{panel:'factions'});
        }
        seller.stock[visit.receive] += visit.amount;
        seller.lastNews = 'Обмен сорвался. Груз вернулся в лагерь.';
        note(seller,seller.lastNews,'story','trails',{panel:'factions'});
      } else {
        addPile(seller,envoy?.pos ?? campGround(seller),visit.pay,visit.cost,true);
        seller.lastNews = 'Нужно перенести оплату за обмен на склад.';
        note(seller,seller.lastNews,'story','trails',{panel:'factions'});
      }
      delete seller.visit;
      return;
    }
    if (ferry) {
      if (world.tick < visit.due) return;
      const landing = visit.delivered ? seller : buyer;
      visit.blocked = (!visit.delivered || !visit.relief) && (!!landing.threats.active || !campCrew(landing).length);
      if (visit.blocked) return;
    } else if (!walkVisitor(world, envoy, campGround(visit.delivered ? seller : buyer), visit)) return;
    if (visit.delivered) {
      if (!visit.relief) {
        seller.stock[visit.pay] += visit.cost;
        seller.lastNews = 'Оплата за обмен поступила на склад.';
        note(seller,seller.lastNews + ' ' + T.supplies({[visit.pay]:visit.cost}) + '.','good','trails',{panel:'factions'});
      }
      delete seller.visit;
      return;
    }
    const drop = addPile(buyer, campGround(buyer), visit.cargo, visit.amount, true);
    if (visit.relief) {
      const before = relation(buyer,seller).reputation;
      updateRelation(buyer,seller,2*visit.amount);
      const gain = relation(buyer,seller).reputation - before;
      buyer.reliefAfter = world.tick + DAY*2;
      recordWinterHelp(buyer,'received',visit.amount);
      if (envoy) Civ.remember(seller,envoy,'Доставка еды · ' + reliefCamp(buyer) + ' · отношения +' + gain);
      const delivery = (ferry ? 'Марфа' : envoy.name) + ' доставляет еду · +' + visit.amount + '. Отношения +' + gain + '.';
      reliefNote(buyer,reliefCamp(seller) + ' · ' + delivery + ' Перенесите припасы на склад.','good','received',visit.amount);
      reliefNote(seller,reliefCamp(buyer) + ' · ' + delivery,'good');
      effect(buyer,campGround(buyer),'harvest','Помощь +' + visit.amount);
    } else {
      visit.drop = drop;
      updateRelation(buyer, seller, tradeTrust);
      seller.lastNews = (ferry ? 'Марфа' : envoy.name) + ' доставляет обменный груз.';
      note(buyer,seller.lastNews + ' ' + T.supplies({[visit.cargo]:visit.amount}) + '. Перенесите груз на склад.','good','trails',{panel:'factions'});
    }
    visit.delivered = true;
    if (ferry) { visit.due = world.tick + DAY; return; }
    visit.destination = campGround(seller);
    visit.path = findPath(world, envoy.pos, visit.destination);
    visit.due = travelDeadline(world, visit.path);
  }
  function advanceRaid(world, source) {
    const trip = source.mission;
    if (!trip) return;
    const target = colonies(world).find(g => colonyId(g) === trip.target);
    const person = living(source).find(c => c.id === trip.envoy);
    if (!person || world.tick > trip.due) { delete source.mission; return; }
    if (!target || target.threats.active) trip.returning = true;
    if (!trip.returning && distance(person.pos, campGround(target)) <= raidRadius) {
      delete source.mission;
      startThreat(target, campCrew(target), { source, person });
    } else if (walkVisitor(world, person, campGround(trip.returning ? source : target), trip) && trip.returning) {
      if (trip.loot) addPile(source, person.pos, trip.loot.key, trip.loot.amount, true, trip.loot.wear, trip.loot.badMeals);
      delete source.mission;
    }
  }
  const departureDelay = DAY / 2;
  // A recovering resident can briefly leave the bed to fetch a meal. The
  // care order still applies until the same discharge check as updateRecovery.
  const restingPatient = c => isRecovering(c) && recoveryNeeded(c) &&
    (!c.task || c.task.job === 'convalesce' || c.task.job === 'eat' || c.task.relief);
  function departureStatus(s, c) {
    if (c.dead || c.casualty || c.bondage || c.mood > 12 || !c.distress || c.task?.carrying ||
        journeyOf(s,c) || away(s,c)) return null;
    const remaining = Math.max(0,departureDelay - c.distress);
    const paused = !!restingPatient(c);
    const help = paused ? 'Дайте закончить лечение. Трапеза рядом с товарищем поднимет настроение.' :
      c.hunger >= 22 ? 'Проверьте запас еды и доставку порций.' :
      c.sick || c.hp < 55 ? 'Проверьте лечение и место под крышей.' :
      c.energy < 24 ? 'Освободите место для сна и дайте отдохнуть.' :
      crisis(c.task) ? 'Во время срыва рядом может помочь друг.' :
      c.lastRelief?.mood < 0 && s.tick - c.lastRelief.tick < DAY ?
        'Проверьте чистоту уборной и доступ к умывальнику.' :
      guardingThreat(s) ? 'Во время тревоги найдите безопасное укрытие.' :
      relaxation(c) < 33 ? 'Запланируйте тихий отдых.' :
      'Могут помочь беседа или отдых в уютном месте.';
    return { remaining, paused, warning:c.distress >= departureDelay / 2, help };
  }
  function updateDistress(world, seat) {
    for (const c of campCrew(seat)) {
      if (c.bondage) {
        const status=c.bondage;
        if (c.casualty || journeyOf(seat,c) || c.task?.carrying) continue;
        const before=status.unrest;
        status.unrest=clamp(before+(c.hunger>=48 ? 2 : c.mood<30 ? 1 : c.mood<55 ? .35 : .08));
        if (before<75 && status.unrest>=75) note(seat,c.name+' готовится к побегу. Проверьте настроение и запасы еды.','bad','people', { person: c.id });
        if (status.unrest>=100) {
          detachResident(seat,c);
          delete c.bondage;
          Civ.remember(seat,c,'Побег из неволи');
          sendHome(seat,c,status.origin,0);
          note(seat,c.name+' сбегает из неволи.','bad','people');
        }
        continue;
      }
      if (c.casualty || journeyOf(seat, c) || c.task?.carrying || c.mood > 12) { delete c.distress; continue; }
      if (restingPatient(c)) continue;
      c.distress = (c.distress ?? 0) + 1;
      if (c.distress === departureDelay / 2) note(seat, c.name + ' может покинуть лагерь через ' +
        ((departureDelay - c.distress) * 24 / DAY) + ' ч. ' +
        departureStatus(seat,c).help, 'bad', 'people', { person: c.id });
      if (c.distress < departureDelay) continue;
      detachResident(seat, c);
      delete c.distress;
      const candidates = colonies(world).filter(g => g !== seat && relation(seat, g).stance !== 'hostile' &&
        foodOutlook(g).foodDays >= 1 && findPath(world, c.pos, campGround(g)));
      const target = candidates.length && random(world.valley) < .55 ? sample(world.valley, candidates) : null;
      Civ.remember(seat,c,'Уход из поселения · ' + (seat.name ?? 'Первый лагерь'));
      world.valley.wanderers.push({ person: c, leftAt: world.tick, origin: colonyId(seat),
        ...(target ? { target: colonyId(target) } : {}) });
      note(seat, c.name + ' не выдерживает и уходит из поселения.', 'bad', 'people');
    }
  }
  function advanceWanderers(world) {
    const valley = world.valley;
    valley.wanderers = valley.wanderers.filter(trip => {
      const c = trip.person, elapsed = world.tick - trip.leftAt;
      if (!elapsed) return true;
      const origin = colonies(world).find(g => colonyId(g) === trip.origin);
      const target = colonies(world).find(g => colonyId(g) === trip.target);
      if (target && Generations.places(target) < populationLimit && elapsed < DAY * 4 &&
          (!origin || relation(origin, target).stance !== 'hostile')) {
        if (!walkVisitor(world, c, campGround(target), trip)) return true;
        target.colonists.push(c);
        c.arrivedAt = world.tick;
        Civ.remember(target,c,'Новый дом · ' + (target.name ?? 'Первый лагерь'));
        note(target, c.name + ' нашёл приют в поселении.', 'good', 'people', { person: c.id });
        if (origin) note(origin, c.name + ' теперь живёт в поселении «' + (target.name ?? 'Ваш лагерь') + '».', 'story', 'people');
        return false;
      }
      delete trip.target;
      if (!trip.feral && elapsed >= DAY * 3) {
        trip.feral = true;
        if (origin) note(origin, c.name + ' одичал и теперь избегает людей.', 'story', 'people');
      }
      if (world.tick % 3 === 0) {
        const options = neighbors(c.pos).filter(pos => standable(world.tiles[pos], world.tiles));
        const berries = options.find(pos => berriesReady(world, world.tiles[pos]) && !world.tiles[pos].order);
        if (berries !== undefined && c.hunger > 0) {
          world.tiles[berries].bareUntil = world.tick + DAY * 3;
          c.hunger = Math.max(0, c.hunger - 27);
          c.pos = berries;
        } else if (options.length) {
          const far = options.filter(pos => colonies(world).every(g => distance(pos, campPosition(g)) > 6));
          c.pos = sample(valley, far.length ? far : options);
        }
      }
      if (world.tick % 16 === 0) c.hunger = clamp(c.hunger + 12);
      if (c.hunger === 100) c.hp -= .5;
      return c.hp > 0;
    });
  }
  function advanceFactions(s) {
    const seats = colonies(s), view = vision(s);
    if (view) for (const a of seats) for (const b of seats) {
      if (a === b || acquainted(a, b)) continue;
      const radius = s.weather === 'fog' ? 6 : 8;
      if (campCrew(a).some(c => !c.casualty && distance(c.pos, campPosition(b)) <= radius) ||
          !a.world && living(b).some(c => view.visible[c.pos])) updateRelation(a, b, 0, undefined, 0);
    }
    for (const g of seats) {
      if (g.world && view?.visible[g.pos]) g.met = true;
      if (g.disbanded) continue;
      advanceFactionVisit(s, g);
      advanceRaid(s, g);
      updateDistress(s, g);
      if (g.world && !living(g).length) {
        const threat = g.threats.active;
        if (threat?.kind === 'raid') {
          const visitors = activeAnimals(g).filter(actor => actor.threat && actor.settler !== undefined);
          if (visitors.length) withdrawRaid(g, threat, visitors, new Set());
        }
        if (threat) finishThreat(g, 'Поселение опустело.');
        g.disbanded = true;
      }
      g.valley.prisoners = g.valley.prisoners.filter(entry => entry.status === 'captive' || entry.status === 'transport' || entry.until > s.tick);
      if (g.autoColony && !g.disbanded) planForeignAffairs(g);
    }
    if (s.multiplayer) advanceTradeRequests(s,seats);
    advanceRelief(s,seats);
    advanceWanderers(s);
  }
  function fallenVisitor(s, id) {
    return visibleVisitors(s).find(entry => entry.person.id === id && !entry.raider && !entry.courier &&
      !entry.trip && !entry.marching && !entry.trading && (entry.prisoner ||
        entry.group && entry.group !== s && entry.person.casualty && !rescueWorker(entry.group,entry.person)?.task.carrying));
  }
  // Preview and execution use the same path and availability checks. Only IDs
  // cross the network. The server resolves the target again on every order.
  function carryPlan(s, { job, target, key, pos }, ids = []) {
    if (s.result || !['rescue','capture','haul'].includes(job)) return { reason:'Приказ недоступен' };
    const crew = campCrew(s);
    let subject, unsafe, prior, visitor, prisonBed;
    if (job === 'haul') {
      subject = Number.isInteger(pos) && typeof key === 'string' && pileAt(s,pos,key);
      if (!subject || subject.key !== key || !tacticVisible(s,subject)) return { reason:'Груз уже забрали' };
      if (bodyOwner(s,key)?.body.order || subject.amount <= inputReserved(s,subject,false)) return { reason:'Груз уже занят' };
      prior = crew.find(c => c.task?.job === job && c.task.pos === pos && c.task.key === key);
    } else if (job === 'rescue') {
      subject = crew.find(c => c.id === target && c.casualty);
      if (!subject) return { reason:'Помощь уже оказана' };
      unsafe = rescueHazards(s);
      if (unsafe.has(subject.pos)) return { reason:'Рядом с раненым опасно' };
      prior = rescueWorker(s,subject);
    } else {
      visitor = fallenVisitor(s,target);
      if (!visitor || !s.valley || visitor.prisoner?.until <= s.tick) return { reason:'Цель недоступна' };
      subject = visitor;
      prior = crew.find(c => c.task?.job === job && c.task.prisoner === target);
      prisonBed = findPrisonBed(s,visitor.person,visitor.pos);
      if (prisonBed===undefined) return {reason:prisonBedHint};
    }
    if (prior && (prior.task.carrying || !ids.length || ids.includes(prior.id))) {
      return { reason:prior.name + (prior.task.carrying ? ' уже несёт' : ' уже в пути') };
    }
    const branch = job === 'rescue' ? 'heal' : job === 'capture' ? 'combat' : 'haul';
    const available = crew.filter(c => (!ids.length || ids.includes(c.id)) && c !== subject && controllable(s,c) && !c.task?.carrying && !['rescue','capture','lead','heal','recover','firefight'].includes(c.task?.job));
    if (!available.length) return { reason:'Нужен свободный поселенец' };
    const workers = ids.length ? available : available.filter(c => workPriority(c,branch));
    if (!workers.length) return { reason:'Включите работу «' + workTypes[branch].name + '»' };
    let reason = 'Нет пути к цели';
    for (const worker of workers.sort((a,b) => distance(a.pos,subject.pos) - distance(b.pos,subject.pos))) {
      if (job === 'rescue' && (unsafe.has(worker.pos) || !ids.length && (worker.hp < 36 || worker.energy < 16 || worker.hunger >= 48))) {
        reason = 'Спасателю нужны силы и безопасный путь';
        continue;
      }
      if (unsafe && distance(worker.pos,subject.pos) > rescueRange) {
        reason = 'Слишком далеко для спасения · до ' + rescueRange + ' клеток';
        continue;
      }
      const field = unsafe ? rescuePaths(s,worker.pos,unsafe) : job === 'haul' ? paths(s,worker.pos) : null;
      const adjacent = job !== 'rescue' && !standable(s.tiles[subject.pos],s.tiles);
      const path = field ? route(field,worker.pos,subject.pos,adjacent) : findPath(s,worker.pos,subject.pos,adjacent);
      if (!path) continue;
      const timing = job === 'rescue' && subject.casualty.stabilizedAt === undefined ?
        rescueTiming(s, worker, subject, path, s.tick + 1) : null;
      if (timing?.late) {
        reason = 'Не успевает вовремя. Выберите того, кто ближе';
        continue;
      }
      if (job === 'haul') {
        const storage = storagePlan(s,worker,field);
        if (!storage.cells.some(p => storage.available(p,key) > 0)) {
          reason = 'Нет места на подходящем складе';
          continue;
        }
      }
      const info = job === 'rescue' ? {patient:target} : job === 'haul' ? {key} :
        {prisoner:target, foreign:!visitor.prisoner, prisonBed};
      return { worker, prior, visitor, timing, task:{job, pos:subject.pos, path, ...info} };
    }
    return {reason};
  }
  function orderCarry(s, order) {
    if (!Number.isInteger(order.person)) return false;
    const {worker,prior,visitor,task} = carryPlan(s,order,[order.person]);
    if (!worker) return false;
    if (prior) prior.task = null;
    if (task.job === 'rescue') delete s.colonists.find(c => c.id === task.patient).casualty.delay;
    if (visitor?.prisoner) Object.assign(visitor.prisoner,{status:'ordered',bed:task.prisonBed});
    startManualWork(s,worker,task);
    return true;
  }
  const prisonBedHint='Нужна свободная кровать под крышей с отметкой «Для пленников» и проходом к ней.';
  function prisonBedReady(s,pos,id) {
    const tile=s.tiles[pos];
    if (!tile?.forPrisoners || !sleepFurniture(tile.type) || !indoorTiles(s)[pos] || nearFire(s,pos)) return false;
    const use=bedUse(s,pos,id);
    return !!use && !use.locked;
  }
  function findPrisonBed(s,person,from,except) {
    const needsCare=recoveryNeeded(person);
    return allBeds(s).filter(pos=>pos!==except && prisonBedReady(s,pos,person.id))
      .sort((a,b)=>Number(medicalBed(s.tiles[b])===needsCare)-Number(medicalBed(s.tiles[a])===needsCare) ||
        distance(from,a)-distance(from,b)).find(pos=>findPath(s,from,pos));
  }
  function houseCaptives(s) {
    const inmates = s.valley?.prisoners.filter(p => p.status === 'captive');
    if (!inmates?.length) return;
    const beds = allBeds(s).filter(pos => s.tiles[pos].forPrisoners && indoorTiles(s)[pos] &&
      !hasObjectOrder(s.tiles[pos]) && !nearFire(s,pos) && !bodyOnBed(s,pos));
    const reserved = new Set();
    for (const p of inmates) {
      if (!beds.includes(p.bed) || reserved.has(p.bed) || !prisonBedReady(s,p.bed,p.person.id) ||
          p.path?.some(cell => !passable(s.tiles[cell]))) {
        delete p.bed; delete p.path;
      } else reserved.add(p.bed);
    }
    for (const p of inmates) {
      const needsCare = recoveryNeeded(p.person);
      if (p.bed === undefined || medicalBed(s.tiles[p.bed]) !== needsCare && !p.path?.length && s.tick % 8 === 0) {
        const choices = beds.filter(pos => !reserved.has(pos) && (p.bed === undefined || medicalBed(s.tiles[pos]) === needsCare))
          .sort((a,b) => Number(medicalBed(s.tiles[b]) === needsCare) - Number(medicalBed(s.tiles[a]) === needsCare) ||
            distance(p.pos,a) - distance(p.pos,b));
        for (const pos of choices) {
          if (!prisonBedReady(s,pos,p.person.id)) continue;
          const path = findPath(s,p.pos,pos);
          if (!path) continue;
          reserved.delete(p.bed);
          p.bed = pos; p.path = path; reserved.add(pos);
          break;
        }
      }
      p.person.from=p.pos;
      if (p.path?.length) p.pos = p.path.shift();
      p.person.pos=p.pos;
    }
  }
  function homeFaction(s,id) {
    const world=worldOf(s);
    return [world,...world.valley.groups].find(g=>colonyId(g)===id && g!==s);
  }
  function sendHome(s,c,id,reputation) {
    const origin=homeFaction(s,id);
    delete c.drafted; delete c.bondage; delete c.distress;
    c.task=null;
    if (!origin || Generations.places(origin) >= populationLimit) {
      worldOf(s).valley.wanderers.push({person:c,leftAt:s.tick,origin:colonyId(s)});
      return;
    }
    if (origin.disbanded && !living(origin).length) delete origin.disbanded;
    c.pos=c.from=campGround(origin);
    origin.colonists.push(c);
    if (reputation) updateRelation(s,origin,reputation);
    note(origin,c.name+' возвращается домой.','good','people', { person: c.id });
  }
  function emancipate(s,id) {
    const c=campCrew(s).find(person=>person.id===id);
    if (!c?.bondage || c.casualty || c.task?.carrying || journeyOf(s,c)) return false;
    const origin=c.bondage.origin;
    Civ.remember(s,c,'Освобождение');
    detachResident(s,c);
    sendHome(s,c,origin,12);
    note(s,c.name+' получает свободу и покидает лагерь.','good','people');
    return true;
  }
  function startForcedWork(s,p) {
    if (recoveryNeeded(p.person) || Generations.places(s)>=populationLimit) return false;
    const origin=homeFaction(s,p.faction);
    const person={...p.person,bondage:{origin:p.faction,since:s.tick,unrest:0},mood:Math.min(45,p.person.mood)};
    if (!addFactionSettler(s,person,p.pos)) return false;
    s.valley.prisoners.splice(s.valley.prisoners.indexOf(p),1);
    if (origin) updateRelation(s,origin,-24);
    Civ.remember(s,s.colonists.at(-1),'Начало принудительного труда');
    for (const other of campCrew(s)) if (!other.bondage) other.mood=clamp(other.mood-4);
    return true;
  }
  const custodyInterval=DAY/4;
  function prisonerStatus(s,p) {
    const forced=p.policy==='forced', c=p.person;
    const progress=(forced?p.submission:p.loyalty) ?? 0;
    const bed=prisonBedReady(s,p.bed,c.id);
    const settled=bed && p.pos===p.bed;
    const reason=!bed ? prisonBedHint : !settled ? 'Ждём прибытия к кровати.' :
      guardingThreat(s) ? 'Ждём отбоя тревоги.' : c.hunger>=48 ? 'Пленный голоден. Нужна пища.' :
      recoveryNeeded(c) ? 'Ждём выздоровления. Помогут лечение и лазарет.' :
      progress<100 ? '' : Generations.places(s)>=populationLimit ? 'В лагере нет места.' :
      !forced && freeStock(s,'food')<recruitCost ? 'Для вступления нужны 8 свободных порций.' :
      !forced && s.autoColony && welcomeForecast(s,'recruit',c.id)?.missing ? 'Не хватит еды на ближайшие сутки.' : '';
    const factors={base:forced?60:40,mood:forced?0:Math.floor(c.mood/5),care:p.treated?10:0,
      fed:c.hunger<20?10:0,retries:15*(p.misses??0)};
    const chance=clamp(Object.values(factors).reduce((sum,value)=>sum+value,0));
    return {bed,progress,chance,factors,gain:forced?40:25,remaining:custodyInterval-(p.elapsed??0),reason};
  }
  function advanceCustody(s,p) {
    const status=prisonerStatus(s,p);
    if (status.reason) return;
    const forced=p.policy==='forced', key=forced?'submission':'loyalty';
    if (status.progress<100) {
      p.elapsed=(p.elapsed??0)+1;
      if (p.elapsed<custodyInterval) return;
      p.elapsed=0;
      // The draw belongs to the captive and attempt, independent of saving or opening the panel.
      p.attempts=(p.attempts??0)+1;
      const success=valleySample(s.seed ^ p.since,p.person.id,p.attempts)*100<status.chance;
      p.misses=success ? 0 : (p.misses??0)+1;
      p[key]=clamp(status.progress+(success?status.gain:0));
      p.lastAttempt={tick:s.tick,success};
      const result=success ? (forced?'Подчинение':'Лояльность')+' · '+p[key]+'/100' : 'Отказ. Шанс следующей попытки выше.';
      note(s,p.person.name+' · '+result,'story','people',{panel:'factions',pos:p.pos});
      if (p[key]<100 || prisonerStatus(s,p).reason) return;
    }
    if (forced) startForcedWork(s,p);
    else if (addFactionSettler(s,p.person,p.pos)) {
      spendFreeStock(s,'food',recruitCost);
      s.valley.prisoners.splice(s.valley.prisoners.indexOf(p),1);
    }
  }
  function tendCaptives(s) {
    for (const p of s.valley?.prisoners.slice() ?? []) {
      if (p.status!=='captive') continue;
      const c=p.person, settled=p.bed!==undefined && p.pos===p.bed;
      const medical=settled && medicalBed(s.tiles[p.bed]);
      if (captiveMealtime(s.tick,p)) {
        if (freeStock(s,'food')>=1) { spendFreeStock(s,'food',1); c.hunger=clamp(c.hunger-35); }
        else c.hunger=clamp(c.hunger+27);
        c.mood=clamp(c.mood+(settled?1:-3)-(c.hunger>=48?6:0));
      }
      if (c.sick>0) c.sick--;
      if (c.injuries) Health.advance(c,medical ? 6 : settled ? 4 : 0,false,false);
      if (c.hunger<48) c.hp=clamp(c.hp+(medical?1.8:settled?1:.4));
      if (p.policy && !p.exchange) advanceCustody(s,p);
    }
  }
  function exchangeCaptive(s,p) {
    const origin=homeFaction(s,p.faction);
    if (!origin || p.policy) return false;
    if (p.exchange) { delete p.exchange; return true; }
    const match=origin.valley.prisoners.find(other=>other.status==='captive' && other.faction===colonyId(s) &&
      !other.policy && (other.exchange || origin.autoColony));
    if (!match) {
      p.exchange=true;
      note(origin,'Предложен обмен пленными. Откройте «Поселения и пленники».','story','people');
      return true;
    }
    origin.valley.prisoners.splice(origin.valley.prisoners.indexOf(match),1);
    s.valley.prisoners.splice(s.valley.prisoners.indexOf(p),1);
    sendHome(s,p.person,p.faction,10);
    sendHome(origin,match.person,match.faction,0);
    return true;
  }
  function prisonerAction(s, id, action) {
    const prisoners = s.valley?.prisoners;
    const prisoner = prisoners?.find(entry => entry.person.id === id);
    if (!prisoner || s.result) return false;
    if (action === 'capture') {
      if (prisoner.status !== 'down' || !tacticVisible(s,prisoner) ||
          !campCrew(s).some(person => !person.casualty && workPriority(person,'combat'))) return false;
      const bed=findPrisonBed(s,prisoner.person,prisoner.pos);
      if (bed===undefined) return false;
      prisoner.bed=bed;
      prisoner.status = 'ordered';
      return true;
    }
    if (prisoner.status!=='captive') return false;
    if (action==='transfer') {
      if (prisoner.bed===undefined || prisoner.path?.length) return false;
      const pos=findPrisonBed(s,prisoner.person,prisoner.pos,prisoner.bed);
      if (pos===undefined) return false;
      prisoner.path=findPath(s,prisoner.pos,pos);
      prisoner.bed=pos;
      return true;
    }
    if (action==='exchange') return exchangeCaptive(s,prisoner);
    if (action==='treat') {
      if (!recoveryNeeded(prisoner.person) || freeStock(s,'meds')<1 || prisoner.treated ||
          !campCrew(s).some(c=>!c.casualty && workPriority(c,'heal'))) return false;
      spendFreeStock(s,'meds',1);
      prisoner.person.hp=clamp(prisoner.person.hp+24);
      prisoner.person.sick=Math.max(0,prisoner.person.sick-24);
      prisoner.treated=true;
      return true;
    }
    if (action==='forced' || action==='recruit') {
      if (prisoner.exchange || prisoner.policy || !prisonBedReady(s,prisoner.bed,id)) return false;
      prisoner.policy=action;
      delete prisoner[action==='forced'?'loyalty':'submission'];
      return true;
    }
    if (action==='cancelForced' && prisoner.policy==='forced' || action==='cancelRecruit' && prisoner.policy==='recruit') {
      delete prisoner.policy;
      delete prisoner.lastAttempt;
      delete prisoner.misses;
      delete prisoner.elapsed;
      return true;
    }
    if (action === 'release') {
      sendHome(s,prisoner.person,prisoner.faction,17);
    } else return false;
    prisoners.splice(prisoners.indexOf(prisoner), 1);
    return true;
  }
  function captureWork(s, worker, task) {
    let prisoner = s.valley?.prisoners.find(entry => entry.person.id === task.prisoner);
    const visitor = task.foreign && fallenVisitor(s,task.prisoner);
    if (task.foreign ? !visitor || visitor.prisoner || visitor.pos !== task.pos ||
        visitor.person.casualty.stabilizedAt === undefined && visitor.person.casualty.deadline <= s.tick :
        !prisoner || prisoner.status === 'captive' || prisoner.status !== 'transport' && prisoner.until <= s.tick) {
      worker.task = null;
      return;
    }
    if (activeAnimals(s).some(animal => activeHostile(animal) && distance(worker.pos, animal.pos) <= 2)) {
      if (prisoner && !task.carrying) prisoner.status = 'ordered';
      worker.task = null;
      return;
    }
    if (task.path.length) {
      if (!passable(s.tiles[task.path[0]])) {
        if (prisoner && !task.carrying) prisoner.status = 'ordered';
        worker.task = null;
        return;
      }
      walkSteps(s, worker, task.path);
      if (task.carrying) prisoner.pos = worker.pos;
      return;
    }
    if (!task.carrying) {
      if (distance(worker.pos,visitor?.pos ?? prisoner.pos) > 1) { worker.task = null; return; }
      const person=visitor?.person ?? prisoner.person;
      const reserved=prisoner?.bed ?? task.prisonBed;
      const bed=prisonBedReady(s,reserved,person.id) && findPath(s,worker.pos,reserved) ?
        reserved : findPrisonBed(s,person,worker.pos);
      if (bed===undefined) {
        if (prisoner) { prisoner.status='down'; delete prisoner.bed; }
        worker.task=null;
        note(s,prisonBedHint,'bad','people',{panel:'factions'});
        return;
      }
      const path=findPath(s,worker.pos,bed);
      if (visitor) {
        // The home camp can still rescue this person until physical pickup.
        const { group } = visitor;
        const medic = rescueWorker(group,person);
        if (medic) medic.task = null;
        detachResident(group,person);
        delete person.casualty;
        prisoner = {person, faction:colonyId(group), pos:worker.pos, until:s.tick+28};
        s.valley.prisoners.push(prisoner);
        delete task.foreign;
        updateRelation(s,group,-attackReputation);
        note(group, person.name + ' попадает в плен.', 'bad', 'people');
      }
      task.path = path;
      task.carrying = true;
      task.prisonBed=prisoner.bed=bed;
      prisoner.status = 'transport';
      prisoner.pos = worker.pos;
      return;
    }
    prisoner.status = 'captive';
    prisoner.person.pos=prisoner.person.from=prisoner.pos;
    delete prisoner.person.bondage;
    delete prisoner.person.recovery;
    prisoner.person.task=null;
    prisoner.since = s.tick;
    worker.task = null;
    note(s, worker.name + ' ведёт пленника в лагерь.', 'story', 'people');
  }
  function freeStandingPath(s, start, occupied, avoid, canEnter=hostileWalkable) {
    const parents = new Map([[start, null]]), queue = [start];
    let fallback;
    for (let i = 0; i < queue.length; i++) {
      for (const pos of neighbors(queue[i])) {
        if (parents.has(pos) || !canEnter(s.tiles[pos])) continue;
        parents.set(pos, queue[i]);
        if (!occupied.has(pos) && standable(s.tiles[pos], s.tiles)) {
          const path = [pos];
          for (let cell = queue[i]; cell !== start; cell = parents.get(cell)) path.push(cell);
          path.reverse();
          if (!avoid?.has(pos)) return path;
          fallback ??= path;
          continue;
        }
        queue.push(pos);
      }
    }
    return fallback;
  }
  function separateStandingPeople(s, loaded = false) {
    const crew = campCrew(s);
    const raiders = activeAnimals(s).filter(animal => animal.kind === 'raider');
    const occupied = new Set([...raiders, ...crew].map(actor => actor.pos));
    const standing = new Set(raiders.filter(actor => actor.pos === actor.from).map(actor => actor.pos));
    // At pickup the two people share a cell for one tick. Separating them here
    // would move the responder off the patient, including on save restoration.
    const paired = new Set();
    for (const c of crew) if (c.task?.job === 'rescue') {
      if (c.task.carrying) paired.add(c.task.patient);
      else if (!c.task.standby && !c.task.path.length && c.pos === c.task.pos) paired.add(c.id);
    }
    const stationary = crew.filter(c => !paired.has(c.id) && !c.task?.path?.length && !journeyOf(s, c)?.path?.length);
    const positionPriority = c => c.casualty ? 3 : c.drafted && !c.task ||
      ['guard', 'recover', 'rest', 'convalesce', 'shelter'].includes(c.task?.job) ? 2 :
      c.task && !['move', 'clearSite', 'retreat'].includes(c.task.job) ? 1 : 0;
    stationary.sort((a, b) => positionPriority(b) - positionPriority(a) || Number(b.pos === b.from) - Number(a.pos === a.from));
    for (const c of stationary) {
      const tile = s.tiles[c.pos], job = c.task?.job;
      const usingFurniture = job === 'toilet' || (c.drafted || bedReservations.has(job)) && (personalBed(tile.type) || tile.type === 'hospitalBed') ||
        job === 'eat' && tile.type === 'bench' || job === 'rescue';
      if (!loaded && !c.casualty && !usingFurniture && !journeyOf(s, c) && !standable(tile, s.tiles) &&
          (!job || job === 'move' || job === 'clearSite')) {
        const exit = freeStandingPath(s, c.pos, occupied);
        if (exit) {
          c.task = { job: 'clearSite', pos: exit.at(-1), path: exit };
          occupied.add(c.task.pos);
          continue;
        }
      }
      if (!standing.has(c.pos)) { standing.add(c.pos); continue; }
      const avoid = new Set([c.from, ...(c.stepVia ?? [])]);
      const path = freeStandingPath(s, c.pos, occupied, avoid);
      if (!path) continue;
      const free = path.at(-1);
      if (loaded) {
        c.pos = c.from = free;
        delete c.stepVia;
      } else {
        while (path.length) takeStep(c, path);
        c.facing = settlerFacing(c);
      }
      if (c.task?.job === 'rescue' && c.task.carrying) {
        const patient = crew.find(person => person.id === c.task.patient);
        if (patient) Object.assign(patient, { pos: c.pos, from: c.from });
      } else if (['guard', 'rest', 'shelter', 'convalesce', 'hide'].includes(c.task?.job)) c.task = null;
      occupied.add(free);
      standing.add(free);
    }
  }
  function journeyQuote(s, id, guide, plan) {
    const location = s.trails?.locations.find(entry => entry.id === id);
    const person = living(s).find(c => c.id === guide);
    if (!location || !person || !Object.hasOwn(T.plans, plan)) return null;
    const food = T.provisions(id, plan, person);
    const walk = findPath(s, person.pos, location.pos);
    let reason = '';
    if (s.result) reason = 'Экспедиция завершена.';
    else if (plan === technologies.trailcraft.plan && !discovered(s, 'trailcraft')) reason = 'Нужно исследование «Разметка троп».';
    else if (signalPending(s)) reason = 'Лагерь ждёт эвакуации.';
    else if (s.trails.active) reason = 'Кто-то уже в пути.';
    else if (s.trails.completed.some(entry => entry.site === id)) reason = 'Место уже осмотрено.';
    else if (living(s).length < 2) reason = 'Кто-то должен остаться в лагере.';
    else if (person.casualty) reason = 'Поселенцу нужна помощь.';
    else if (person.drafted || person.task?.job === 'engage') reason = 'Поселенец занят боем.';
    else if (isRecovering(person)) reason = 'Закончите восстановление перед походом.';
    else if (person.hp < 55 || person.sick || person.hunger >= 48) reason = 'Поселенцу нужно восстановиться.';
    else if (!walk) reason = 'Путь к тропе перекрыт.';
    else if (s.stock.food < food) reason = 'Мало пищи на дорогу.';
    const times = T.travelTime(id, plan, person);
    const steps = (walk?.length || 0) + times.outbound + times.inbound;
    return { location, person, food, walk, steps, inbound: times.inbound, reason };
  }
  function sendJourney(s, id, guide, plan) {
    const quote = journeyQuote(s, id, guide, plan);
    if (!quote || quote.reason || s.event) return false;
    const { person, food, walk } = quote;
    dropCarried(s, person);
    delete person.patrol;
    spendStock(s, 'food', food);
    person.task = null;
    s.trails.active = { site: id, guide, plan, food, path: walk, stage: 'walking', departed: s.tick };
    note(s, `${person.name} отправляется в путь. Цель — ${T.routes[id].name}.`, 'story', 'trails', { person: person.id });
    return true;
  }
  function walkToTrail(s, person, trip) {
    const location = s.trails.locations.find(entry => entry.id === trip.site);
    if (person.pos !== location.pos) {
      if (!trip.path.length || !passable(s.tiles[trip.path[0]])) {
        trip.path = findPath(s, person.pos, location.pos);
        if (!trip.path) {
          s.stock.food += trip.food;
          s.trails.active = null;
          note(s, 'Тропа перекрыта. Запасы вернули в лагерь.', 'bad', 'trails');
          return;
        }
      }
      walkSteps(s, person, trip.path);
      if (person.pos !== location.pos) return;
    }
    trip.stage = 'outbound';
    trip.due = s.tick + T.travelTime(trip.site, trip.plan, person).outbound;
  }
  function recallJourney(s) {
    const trip = s.trails?.active;
    if (!trip || s.result || s.event || !['walking', 'outbound'].includes(trip.stage)) return false;
    const person = s.colonists.find(c => c.id === trip.guide);
    if (trip.stage === 'walking') {
      s.stock.food += trip.food;
      s.trails.active = null;
      note(s, `${person.name} отменяет выход и возвращает дорожные припасы.`, 'story', 'trails', { person: person.id });
    } else {
      trip.stage = 'returning';
      trip.due = s.tick + Math.ceil(T.travelTime(trip.site, trip.plan, person).inbound / 2);
      note(s, `${person.name} поворачивает назад.`, 'story', 'trails', { person: person.id });
    }
    return true;
  }
  function updateJourney(s) {
    const trip = s.trails?.active;
    if (!trip) return;
    const person = s.colonists.find(c => c.id === trip.guide);
    if (person.dead) {
      s.trails.active = null;
      return;
    }
    if (trip.stage === 'outbound' && s.tick >= trip.due && !s.event) {
      trip.stage = 'encounter';
      s.event = 'journey';
    } else if (trip.stage === 'returning' && s.tick >= trip.due) {
      const name = T.routes[trip.site].name;
      person.energy = clamp(person.energy - 12);
      const camp = campGround(s);
      if (paths(s, person.pos)[camp] < 0) {
        person.from = person.pos = camp;
        note(s, `${person.name} возвращается в лагерь обходной тропой.`, 'story', 'trails', { person: person.id });
      }
      if (trip.loot) {
        for (const [key, amount] of Object.entries(trip.loot)) s.stock[key] += amount;
        s.trails.completed.push({ site: trip.site, guide: person.name, loot: trip.loot, tick: s.tick, injured: trip.injured });
        note(s, `${person.name} возвращается с добычей. ${name}: ${T.supplies(trip.loot)}.`, 'journey', 'trails', { person: person.id });
        if (T.routes[trip.site].find) note(s, T.routes[trip.site].find + ' теперь в лагере.', 'good', 'trails');
        award(s, person, 'forage', 5);
      } else note(s, `${person.name} возвращается в лагерь.`, 'story', 'trails', { person: person.id });
      s.trails.active = null;
    }
  }
  function describeJourney(s) {
    const trip = s.trails.active;
    const info = T.routes[trip.site];
    const guide = s.colonists.find(c => c.id === trip.guide);
    return { info, guide, returnTicks: T.travelTime(trip.site, trip.plan, guide).inbound, choices: info.choices.map(choice => ({
      name: choice.name, stock: T.spoils(choice, guide), odds: T.odds(choice, trip.plan, guide), injury: choice.injury
    })) };
  }
  function resolveJourney(s, choice) {
    const trip = s.trails?.active;
    if (trip?.stage !== 'encounter') return false;
    const info = T.routes[trip.site];
    const person = s.colonists.find(c => c.id === trip.guide);
    const result = info.choices[choice];
    const risk = T.odds(result, trip.plan, person);
    const injured = risk > 0 && random(s) < risk;
    if (injured) {
      person.hp = Math.max(1, person.hp - result.injury);
      person.mood = clamp(person.mood - 13);
      note(s, person.name + ' получает травму. ' + result.setback, 'bad', 'trails', { person: person.id });
    } else if (result.mood) person.mood = clamp(person.mood + result.mood);
    trip.injured = injured;
    trip.loot = T.spoils(result, person);
    trip.stage = 'returning';
    trip.due = s.tick + T.travelTime(trip.site, trip.plan, person).inbound;
    return true;
  }
  const buildings = (s, type) => largeMap ? [...tilePositions(s, type)].length :
    s.tiles.filter((tile, pos) => tile.type === type && availableTo(s, pos)).length;
  const sealsRoom = tile => walls.includes(tile.type) || tile.type === 'door';
  function updateDoors(s, crew) {
    const doors = entrances.flatMap(type => [...tilePositions(s, type)]);
    if (!doors.length) return;
    const crossing = new Set();
    for (const person of [...crew, ...(s.children ?? []), ...stationTravelers(s)]) if (!person.dead) {
      crossing.add(person.pos);
      crossing.add(person.from);
    }
    for (const animal of activeAnimals(s)) {
      if (s.tiles[animal.pos]?.doorOpen) crossing.add(animal.pos);
      if (s.tiles[animal.from]?.doorOpen) crossing.add(animal.from);
    }
    for (const pos of doors) {
      const tile = s.tiles[pos];
      if (s.tick >= (tile.raidOpenUntil ?? Infinity)) {
        delete tile.raidOpenUntil;
        invalidatePens(s);
      }
      const open = crossing.has(pos) || !!(tile.doorOpen && tile.doorHold) || tile.raidOpenUntil !== undefined;
      if (open === !!tile.doorOpen) continue;
      if (open) tile.doorOpen = true;
      else delete tile.doorOpen;
      if (tile.doorHold) invalidatePens(s);
      tile.doorChangedAt = s.tick;
      effect(s, pos, open ? 'doorOpen' : 'doorClose', null);
    }
  }
  function roomBounds(s, nav) {
    let left = W, right = -1, top = H, bottom = -1;
    const include = pos => {
      const x = pos % W, y = Math.floor(pos / W);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    };
    if (nav) {
      for (const type of [...walls, 'door']) for (const pos of nav.byType.get(type) ?? []) include(pos);
    } else for (let pos = 0; pos < s.tiles.length; pos++) {
      if (sealsRoom(s.tiles[pos])) include(pos);
    }
    return right < 0 ? null : {
      left: Math.max(0, left - 1), right: Math.min(W - 1, right + 1),
      top: Math.max(0, top - 1), bottom: Math.min(H - 1, bottom + 1)
    };
  }
  function enclosedTiles(s) {
    const live = runtime.get(s);
    if (live?.indoors) return live.indoors;
    const nav = largeMap ? navigationGrid(s) : null;
    if (nav?.rooms) return nav.rooms;
    const bounds = roomBounds(s, nav);
    const inside = bounds || !nav ? new Array(s.tiles.length).fill(false) : [];
    if (nav) nav.rooms = inside;
    if (live) live.indoors = inside;
    if (!bounds) return inside;
    // Every cell beyond the wall bounds communicates with the exterior. The margin supplies its flood seeds.
    const { left, right, top, bottom } = bounds;
    const width = right - left + 1, height = bottom - top + 1;
    const open = new Uint16Array(width * height), outside = new Uint8Array(open.length);
    let length = 0;
    const visit = (cell, pos) => {
      if (outside[cell] || sealsRoom(s.tiles[pos])) return;
      outside[cell] = 1;
      open[length++] = cell;
    };
    for (let x = 0; x < width; x++) {
      visit(x, top * W + left + x);
      visit((height - 1) * width + x, bottom * W + left + x);
    }
    for (let y = 1; y < height - 1; y++) {
      visit(y * width, (top + y) * W + left);
      visit(y * width + width - 1, (top + y) * W + right);
    }
    for (let i = 0; i < length; i++) {
      const cell = open[i], x = cell % width, y = Math.floor(cell / width);
      const pos = (top + y) * W + left + x;
      if (x > 0) visit(cell - 1, pos - 1);
      if (x < width - 1) visit(cell + 1, pos + 1);
      if (y > 0) visit(cell - width, pos - W);
      if (y < height - 1) visit(cell + width, pos + W);
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const pos = (top + y) * W + left + x;
      inside[pos] = !outside[y * width + x] && !sealsRoom(s.tiles[pos]);
    }
    return inside;
  }
  // Freeze the implicit roofs of older saves once. Explicit openings stay open.
  function migrateRoofs(s) {
    if (s.roofVersion) return;
    const enclosed = enclosedTiles(s);
    const roofs = { ...s.roofs };
    for (let pos = enclosed.indexOf(true); pos >= 0; pos = enclosed.indexOf(true, pos + 1)) {
      if (!layerOrders(s, pos).includes('roof')) roofs[pos] ??= true;
    }
    s.roofs = roofs;
    s.roofVersion = 1;
  }
  const roofCache = new WeakMap();
  function indoorTiles(s) {
    const cached = roofCache.get(s);
    if (cached && cached.roofs === s.roofs && cached.covered.length === s.tiles.length) return cached.covered;
    const covered = new Array(s.tiles.length).fill(false);
    for (const [pos, hasRoof] of Object.entries(s.roofs ?? {})) covered[pos] = hasRoof;
    roofCache.set(s, { roofs: s.roofs, covered });
    return covered;
  }
  function indoorFurniture(s, ...types) {
    const cache = runtime.get(s)?.furniture, key = types.join('|');
    if (cache?.has(key)) return cache.get(key);
    const eligible = largeMap ? types.flatMap(type => [...tilePositions(s, type)]).sort((a, b) => a - b) :
      s.tiles.flatMap((tile, pos) => types.includes(tile.type) && availableTo(s, pos) ? [pos] : []);
    const indoors = eligible.length ? indoorTiles(s) : null;
    const reachable = eligible.some(pos => indoors[pos]) ? paths(s, campPosition(s)) : null;
    const result = reachable ? eligible.filter(pos => indoors[pos] && reachable[pos] >= 0) : [];
    cache?.set(key, result);
    return result;
  }
  const indoorBeds = s => indoorFurniture(s,'bed','hospitalBed').filter(pos => regularBed(s.tiles[pos]) && !bodyOnBed(s,pos));
  const indoorSleeping = s => indoorFurniture(s,...sleepTypes).filter(pos => regularBed(s.tiles[pos]) && !bodyOnBed(s,pos))
    .sort((a, b) => Number(s.tiles[a].type === 'sleepSpot') - Number(s.tiles[b].type === 'sleepSpot'));
  function temperatureRange(s, date, sky) {
    return Climate.range(seasonDay(date), WINTER_DAYS, sky, modeOf(s).chill);
  }
  function currentRange(s) {
    const date = day(s), next = temperatureRange(s, date, s.weather);
    const { from, air } = Climate.transition(s);
    if (air === 1) return next;
    const previous = temperatureRange(s, date - 1, from);
    return { low: previous.low + air * (next.low - previous.low),
      high: previous.high + air * (next.high - previous.high) };
  }
  function outsideTemperature(s, range = currentRange(s)) {
    return Climate.outside(range, (s.tick % DAY) / DAY);
  }
  function temperatureSurvey(s) {
    const world = worldOf(s), live = runtime.get(world);
    if (live?.air) return live.air;
    const range = currentRange(world);
    const air = Climate.survey(world, outsideTemperature(world,range), enclosedTiles(world), indoorTiles(world), neighbors, sealsRoom, range.low);
    air.ventilating = room => [...room.vents].some(cell =>
      Climate.ventOpen(world.tiles[cell].ventMode,room,air.outdoor,ventNight(world)));
    if (live) live.air = air;
    return air;
  }
  const temperatureAt = (s, pos) => temperatureSurvey(s).read(pos);
  const ventNight = s => s.tick % DAY >= DAY / 2; // 18:00–06:00
  function exteriorRoom(s, pos, air) {
    if (s.tiles[pos]?.type !== 'door') return null;
    for (const cell of neighbors(pos)) {
      const room = air.roomAt(cell);
      if (room?.vents.has(pos)) return room;
    }
    return null;
  }
  function setRoomClimate(s, {pos, mode}) {
    const tile = s.tiles[pos];
    if (!Number.isInteger(pos) || !tile || !availableTo(s,pos) || tile.order === 'dismantle') return false;
    if (Climate.isFireplace(tile.type)) {
      if (!['off','low','high'].includes(mode) || mode === Climate.fireMode(tile)) return false;
      tile.fireMode = mode;
      if (mode === 'off') {
        tile.burning = false;
        if (s.fireside?.pos===pos) closeEvening(s);
      }
      return true;
    }
    if (tile.type !== 'door' || !['closed','open','night'].includes(mode) ||
        (tile.ventMode ?? 'closed') === mode) return false;
    if (mode === 'closed') delete tile.ventMode;
    else {
      if (!exteriorRoom(s,pos,temperatureSurvey(s))) return false;
      tile.ventMode = mode;
    }
    return true;
  }
  function roomClimateControl(s,pos) {
    const tile = s.tiles[pos];
    if (!tile || !availableTo(s,pos)) return null;
    const air = temperatureSurvey(s), vent = tile.type === 'door';
    const room = vent ? exteriorRoom(s,pos,air) : air.roomAt(pos);
    const editable = !s.result && tile.order !== 'dismantle';
    const temperature = room?.temperature, outdoor = air.outdoor;
    if (vent) {
      if (!room && !tile.ventMode) return null;
      const mode = tile.ventMode ?? 'closed';
      const open = room && Climate.ventOpen(mode,room,outdoor,ventNight(s));
      const reason = !room ? 'Нужна наружная дверь' : room.gaps ? 'В крыше есть проём' :
        room.draft ? 'Открытая дверь пропускает воздух' :
        open ? (outdoor > temperature ? 'С улицы поступает тёплый воздух' : 'Идёт проветривание') :
        mode === 'closed' ? 'Заслонка закрыта' : !ventNight(s) ? 'Днём ставни сохраняют прохладу' :
        temperature <= 18 ? 'В комнате уже прохладно' : 'На улице не прохладнее';
      return {vent, mode, editable, temperature, outdoor, reason};
    }
    if (!Climate.isFireplace(tile.type)) return null;
    const mode = Climate.fireMode(tile), rate = Climate.burnRate(mode);
    const units = Climate.burnTime(discovered(s,'ironwork'));
    const reason = !rate ? 'Погашен' : !room ? 'Замкните стены комнаты' : room.gaps ? 'Закройте всю крышу' :
      room.draft ? 'Сквозняк уносит тепло' : tile.burning ? 'Горит' :
      temperature >= Math.min(Climate.fireTarget(mode),room.coolingLimit) || outdoor >= 18 ? 'Достаточно тепло' :
      !tile.fuel && freeStock(s,'wood') < 1 ? 'Нет свободных дров' : 'Ожидает растопки';
    return {vent, mode, editable, temperature, outdoor, reason, fuel:tile.fuel ?? 0, rate, units};
  }
  function setThermostat(s, { pos, enabled, target }) {
    const tile = s.tiles[pos];
    if (!Number.isInteger(pos) || !Climate.isDevice(tile?.type) || !availableTo(s, pos) || !discovered(s, 'grid')) return false;
    const limits = Climate.devices[tile.type], current = Climate.settings(tile);
    if (target !== undefined && (!Number.isInteger(target) || target < limits.min || target > limits.max) ||
        enabled !== undefined && typeof enabled !== 'boolean') return false;
    if ((target ?? current.target) === current.target && (enabled ?? current.enabled) === current.enabled) return false;
    tile.thermostat = { target: target ?? current.target, enabled: enabled ?? current.enabled };
    delete tile.running;
    return true;
  }
  function deviceStatus(s, pos) {
    const tile = s.tiles[pos];
    if (!Climate.isDevice(tile?.type)) return null;
    const air = temperatureSurvey(s), room = air.roomAt(pos);
    const { target, enabled } = Climate.settings(tile), { min, max, direction } = Climate.devices[tile.type];
    const owner = colonies(s).find(seat => colonyId(seat) === ownerOf(s, pos));
    const temperature = air.read(pos);
    const powered = owner && discovered(owner, 'grid');
    const idle = (target - temperature) * direction <= 0;
    const reason = !enabled ? 'Выключен' : !room ? 'Нужно замкнуть стены комнаты' : room.gaps ? 'Закройте всю крышу' :
      !powered ? 'Нужна электросеть' :
      direction > 0 && target > room.coolingLimit ? 'Охладитель ограничивает нагрев до ' + room.coolingLimit + ' °C' :
      idle ? (tile.running ? 'Поддерживает температуру' : 'Цель достигнута') :
      tile.running ? (direction > 0 ? 'Нагревает' : 'Охлаждает') :
      !(tile.paidUntil > s.tick) && powerOffer(owner, 1).reason || 'Ожидание';
    return { enabled, target, min, max, temperature, reason, draft: !!room?.draft, area: room?.area, charge: owner?.grid?.charge ?? 0,
      editable: !!powered && availableTo(s, pos) && !s.result };
  }
  const ensureGrid = s => s.grid ??= { line: null, charge: 0, batches: 0 };
  function setPowerPolicy(s, { priority, fuelMode }) {
    if (s.result || !discovered(s, 'grid') ||
        priority !== undefined && !['climate', 'industry'].includes(priority) ||
        fuelMode !== undefined && !['demand', 'reserve', 'off'].includes(fuelMode)) return false;
    const grid = ensureGrid(s);
    if ((priority ?? grid.priority ?? 'climate') === (grid.priority ?? 'climate') &&
        (fuelMode ?? grid.fuelMode ?? 'demand') === (grid.fuelMode ?? 'demand')) return false;
    if (priority !== undefined) grid.priority = priority;
    if (fuelMode !== undefined) grid.fuelMode = fuelMode;
    return true;
  }
  function powerSites(s) {
    const live = runtime.get(s);
    if (live?.powerSites) return live.powerSites;
    const sites = {};
    for (const [type, technology] of Object.entries(powerBuildings)) {
      sites[type] = discovered(s, technology) ? [...tilePositions(s, type)] : [];
    }
    if (live) live.powerSites = sites;
    return sites;
  }
  function gridStatus(s) {
    if (s.networkPower) return s.networkPower;
    const grid = s.grid ?? {};
    const { generator, battery, powerStation } = powerSites(s);
    const ready = generator.filter(pos => generatorReady(s, pos));
    const legacy = discovered(s, 'grid') && !grid.installed && !generator.length && !powerStation.length;
    return {
      charge: grid.charge ?? 0, capacity: 12 * (1 + battery.length),
      generators: generator.length, batteries: battery.length, stations: powerStation.length,
      ready: ready.length, legacy, priority: grid.priority ?? 'climate', fuelMode: grid.fuelMode ?? 'demand',
      meter: grid.meter?.day === day(s) ? grid.meter : null
    };
  }
  function dailyPower(s) {
    const grid = ensureGrid(s);
    if (grid.meter?.day !== day(s)) {
      grid.meter = { day: day(s), generated: 0, wood: 0, climate: 0, industry: 0, flight: 0 };
    }
    return grid.meter;
  }
  const generatorReady = (s, pos) => s.tick >= (s.tiles[pos].fueledAt ?? -8) + 8;
  function powerOffer(s, use) {
    const net = gridStatus(s);
    const { fuel, supply } = Civ.power(net, use, discovered(s, 'atomic'));
    const reason = !fuel ? '' :
      !net.legacy && !net.generators ? (net.stations ? 'Ожидание энергии от станции' : 'Постройте дровяной генератор или атомную станцию') :
      net.fuelMode === 'off' ? 'Генераторы отключены' :
      !net.legacy && !net.ready ? 'Генератор остывает' :
      freeStock(s, 'wood') < 1 ? 'Нет энергии · нужна 1 древесина для генератора' : '';
    return { ...net, fuel, supply, use, reason };
  }
  function applyPower(s, plan, consumer) {
    if (plan.reason) return false;
    const grid = ensureGrid(s), meter = dailyPower(s);
    if (plan.fuel) {
      if (!plan.legacy) {
        const pos = powerSites(s).generator.find(p => generatorReady(s, p));
        if (pos === undefined) return false;
        s.tiles[pos].fueledAt = s.tick;
      }
      spendFreeStock(s, 'wood', 1);
      meter.wood++;
    }
    const gain = Math.min(plan.capacity - grid.charge, plan.supply);
    meter.generated += gain;
    grid.charge += gain - plan.use;
    if (consumer) meter[consumer] += plan.use;
    return true;
  }
  function preparePower(s) {
    if (!discovered(s, 'grid')) return;
    const net = gridStatus(s);
    if (!s.grid && net.legacy) return;
    const grid = ensureGrid(s);
    if (net.generators || net.stations) grid.installed = true;
    grid.charge = Math.min(net.capacity, grid.charge);
    if (net.stations && s.tick % 4 === 0) {
      const gain = Math.min(net.capacity - grid.charge, net.stations * 3);
      grid.charge += gain;
      dailyPower(s).generated += gain;
    }
    // Reserve mode buys only whole loads of fuel, after passive generation.
    if (net.fuelMode === 'reserve' && net.capacity - grid.charge >= 6 &&
        (net.ready || net.legacy && s.tick % 8 === 0 && !discovered(s, 'atomic'))) {
      applyPower(s, powerOffer(s, 0));
    }
  }
  function drawClimatePower(s) {
    if (!s || !discovered(s, 'grid')) return false;
    ensureGrid(s);
    return applyPower(s, powerOffer(s, 1), 'climate');
  }
  function regulateRooms(s, seats) {
    const byType = runtime.get(s).nav.byType;
    // Closed rooms have thermal inertia too, even before a first fire is lit.
    const positions = byType ? ['heater','cooler','hearth','stove','door'].flatMap(type => [...(byType.get(type) ?? [])]) : [];
    if (!byType) for (let i = 0; i < s.tiles.length; i++) {
      const tile = s.tiles[i];
      if (Climate.isDevice(tile.type) || Climate.isFireplace(tile.type) || tile.type === 'door') positions.push(i);
    }
    if (!positions.length && !s.roomAir) return;
    const owners = new Map(seats.map(seat => [colonyId(seat), seat]));
    const owner = cell => owners.get(ownerOf(s,cell));
    Climate.regulate(s, positions.sort((a,b) => a - b), temperatureSurvey(s),
      cell => drawClimatePower(owner(cell)), {
        night: ventNight(s),
        shade: cell => owner(cell) && discovered(owner(cell),'guilds') ? .5 : .25,
        steam: cell => owner(cell) && discovered(owner(cell),'steam'),
        refuel(cell) {
          const seat = owner(cell);
          if (!seat || freeStock(seat,'wood') < 1) return 0;
          spendFreeStock(seat,'wood',1);
          return Climate.burnTime(discovered(seat,'ironwork'));
        }
      });
  }
  const warmAir = (air, room) => !room.gaps && room.temperature > air.outdoor &&
    room.temperature >= 8 && room.temperature > room.passive + .1;
  function heatedInterior(s, indoors = indoorTiles(s)) {
    const warm = new Set();
    let air;
    const stored = worldOf(s).roomAir;
    const sources = ['hearth','stove','heater','cooler'].map(type => tilePositions(s,type));
    if (stored) sources.push(Object.keys(stored).map(Number));
    for (const cells of sources) for (const cell of cells) {
      if (!indoors[cell] || warm.has(cell)) continue;
      air ??= temperatureSurvey(s);
      const room = air.roomAt(cell);
      if (room && warmAir(air,room)) for (const pos of room.cells) warm.add(pos);
    }
    return warm;
  }
  function heatedBeds(s) {
    const warm = heatedInterior(s);
    return indoorSleeping(s).filter(pos => warm.has(pos));
  }
  function doorDrafts(s) {
    const open = new Set([...tilePositions(s, 'door')].filter(pos => s.tiles[pos].doorOpen));
    if (!open.size) return null;
    const indoors = indoorTiles(s);
    const pending = [...open].filter(pos => neighbors(pos).some(cell => !indoors[cell] && !sealsRoom(s.tiles[cell])));
    const draft = new Set(pending);
    for (let i = 0; i < pending.length; i++) for (const pos of neighbors(pending[i])) {
      if ((indoors[pos] || open.has(pos)) && !draft.has(pos)) {
        draft.add(pos);
        pending.push(pos);
      }
    }
    return draft;
  }
  const legacyBeds = s => buildings(s, 'hut') * 2 + buildings(s, 'damagedHut');
  const shelters = s => legacyBeds(s) + indoorSleeping(s).length;
  const frostHours = s => s.weather === 'cold' && (s.tick % DAY >= 37 || s.tick % DAY < 3);
  const hotHours = s => s.weather === 'heat' && outsideTemperature(s) >= 33;
  const shelterHours = s => hotHours(s) || s.weather === 'cold' && (s.tick % DAY >= 33 || s.tick % DAY < 3);
  function roomClimate(s) {
    const indoors = indoorTiles(s);
    return { indoors, warm: heatedInterior(s, indoors), drafts: doorDrafts(s) };
  }
  function shelterAt(s, pos, climate) {
    if (!climate) {
      const indoors = indoorTiles(s);
      if (!indoors[pos] && s.tiles[pos]?.type !== 'door') return 'outside';
      climate = roomClimate(s);
    }
    const { indoors, warm, drafts } = climate;
    if (drafts?.has(pos)) return warm.has(pos) ? 'heatedDraft' : 'draft';
    if (!indoors[pos]) return 'outside';
    return warm.has(pos) ? 'heated' : 'covered';
  }
  const exposureRate = { outside: 1.22, covered: .24, draft: .54, heated: 0, heatedDraft: .24 };
  // This is a meeting place for people who would otherwise wait on a cold
  // floor. A seat is never counted towards sleeping or hospital capacity.
  function warmRoomContext(s, inspection=false) {
    const unsafe = new Set([...rescueHazards(s), ...workZones(s).blocked]);
    for (const fire of s.fires ?? []) {
      unsafe.add(fire.pos);
      for (const pos of neighbors(fire.pos)) unsafe.add(pos);
    }
    const occupied = new Map(), crew = campCrew(s);
    for (const child of s.children ?? []) {
      occupied.set(child.pos, child);
      if (child.outing) occupied.set(child.outing.pos, child);
    }
    for (const c of crew) {
      if (!c.task?.path?.length) occupied.set(c.pos,c);
      if (reservesRestSpot(c.task) || c.task?.job === 'hide') occupied.set(c.task.pos,c);
    }
    return { air:temperatureSurvey(s), unsafe, occupied, crew, visible:inspection ? vision(s)?.visible : null };
  }
  function localRoom(s,room) {
    return room.cells.every(cell => availableTo(s,cell) &&
      neighbors(cell).every(near => !sealsRoom(s.tiles[near]) || availableTo(s,near)));
  }
  // Roof coverage is shared by the whole map. An unclaimed patch of dirt
  // inside another settlement's walls is not a spare sleeping place.
  function restArea(s) {
    const live=runtime.get(s);
    if (live?.restArea) return live.restArea;
    const camps=colonies(s), rooms=new Map();
    let air;
    const accepts=pos=>{
      if (!availableTo(s,pos) || !localSite(s,pos,camps)) return false;
      if (camps.length===1 && !s.multiplayer) return true;
      const room=(air ??= temperatureSurvey(s)).roomAt(pos);
      if (!room) return true;
      if (!rooms.has(room)) rooms.set(room,localRoom(s,room));
      return rooms.get(room);
    };
    if (live) live.restArea=accepts;
    return accepts;
  }
  function inspectWarmRoom(s,pos,ctx) {
    const {air,unsafe,occupied,crew,visible} = ctx;
    const room = air.roomAt(pos);
    // The projected client only knows the local owner IDs and cells in view.
    // Use real ownership of walls, floors and heating, never camp proximity.
    const hidden = visible && (!visible[pos] || room?.cells.some(cell => !visible[cell]));
    const local = !hidden && room && localRoom(s,room);
    if (!local) {
      const blocked = hidden ? 'Нужен обзор всей комнаты.' : !room ? 'Замкните стены комнаты.' :
        'Выберите комнату своего лагеря.';
      return { cells:[], status:{pos,selected:pos===s.warmRoom,active:false,ready:false,blocked,reason:blocked,
        slots:0,available:0,moving:0,sheltered:0,names:[]} };
    }
    const heaters = [...room.fireplaces, ...room.devices.filter(cell => s.tiles[cell].type === 'heater')];
    const sources = heaters.filter(cell => s.tiles[cell].order !== 'dismantle');
    let blocked = room.gaps ? 'Закройте просветы в крыше.' : !sources.length ? 'Поставьте очаг, печь или обогреватель.' : '';
    const cells = [];
    if (!blocked) {
      const floor = room.cells.filter(cell => {
        const t = s.tiles[cell];
        return bareGround(t) && !t.stockpile && !t.order && !linkedPart(t);
      });
      if (!floor.length) blocked = 'Освободите хотя бы одну клетку пола от мебели, склада и работ.';
      else if (room.cells.some(cell => fireAt(s,cell))) blocked = 'В комнате пожар. Сначала потушите огонь.';
      else {
        ctx.routes ??= paths(s,campGround(s),unsafe.size ? unsafe : -1,undefined,navigationGrid(s));
        for (const cell of floor) if (!unsafe.has(cell) && ctx.routes[cell] >= 0) cells.push(cell);
        if (!cells.length) blocked = 'Нет безопасного прохода из лагеря. Проверьте двери и путь к ним.';
      }
    }
    const lit = !blocked && warmAir(air,room);
    const held = !blocked && [...room.vents].some(cell => openEntrance(s.tiles[cell]));
    const ready = lit && !held;
    let reason = blocked;
    if (!reason && held) reason = 'Уберите подпорку наружной двери. Сквозняк уносит тепло.';
    if (!reason && !lit) {
      const fire = sources.filter(cell => Climate.isFireplace(s.tiles[cell].type));
      const electric = sources.some(cell => s.tiles[cell].type === 'heater' && Climate.settings(s.tiles[cell]).enabled);
      const enabled = fire.filter(cell => Climate.fireMode(s.tiles[cell]) !== 'off');
      reason = !electric && !enabled.length ? 'Включите отопление. Для сбора нужно хотя бы +8 °C.' :
        !electric && freeStock(s,'wood') < 1 && !enabled.some(cell => s.tiles[cell].fuel) ? 'На складе нет свободных дров.' :
        !enabled.length && !sources.some(cell => s.tiles[cell].running) ? 'Проверьте питание и цель обогревателя.' :
        'В комнате пока прохладно. Для сбора нужно хотя бы +8 °C.';
    }
    const selected = room.cells.includes(s.warmRoom);
    const active = selected && ready && !guardingThreat(s) && s.weather === 'cold' && shelterHours(s);
    const guests = selected ? crew.filter(c => c.task?.warmRoom === s.warmRoom && cells.includes(c.task.pos)) : [];
    const sheltered = guests.filter(c => c.pos === c.task.pos).length;
    const available = cells.filter(cell => !occupied.has(cell)).length;
    return { cells, status:{ pos, selected, active, ready, blocked, reason, slots:cells.length, available,
      sheltered, moving:guests.length-sheltered, names:guests.map(c=>c.name), temperature:room?.temperature,
      draft:room.draft, source:sources[0] } };
  }
  function warmRoomStatus(s,pos=s.warmRoom) {
    if (!Number.isInteger(pos) || !s.tiles[pos]) return null;
    return inspectWarmRoom(s,pos,warmRoomContext(s,true)).status;
  }
  function suggestWarmRoom(s) {
    const sources = ['hearth','stove','heater'].flatMap(type => [...tilePositions(s,type)]);
    if (!sources.length) return null;
    const ctx = warmRoomContext(s,true), seen = new Set();
    let best;
    for (const pos of sources) {
      const room = ctx.air.roomAt(pos);
      if (!room || seen.has(room) || s.tiles[pos].order === 'dismantle') continue;
      seen.add(room);
      const info = inspectWarmRoom(s,pos,ctx).status;
      if (info.blocked) continue;
      const score = Number(info.ready)*1000 + Math.min(ctx.crew.length,info.available)*4 +
        info.temperature - distance(pos,campPosition(s))*.4;
      if (!best || score > best.score) best = {info,score};
    }
    return best?.info ?? null;
  }
  function setWarmRoom(s,pos) {
    if (s.result || s.warmRoom === pos || (pos === null ? s.warmRoom === undefined :
        !Number.isInteger(pos) || !s.tiles[pos] || warmRoomStatus(s,pos).blocked)) return false;
    for (const c of campCrew(s)) if (c.task?.warmRoom !== undefined) {
      if (c.task.path.length) c.task = null;
      else delete c.task.warmRoom;
    }
    if (pos === null) delete s.warmRoom;
    else s.warmRoom = pos;
    return true;
  }
  function legacyShelter(s, c, index, capacity) {
    return index < capacity && !c.drafted && c.patrol === undefined && c.task?.job !== 'guard' &&
      distance(c.pos, campPosition(s)) <= 3;
  }
  const protectedFood = s => 30 + buildings(s, 'pantry') * 16 + indoorFurniture(s, 'shelf').length * 8;
  const floodLoss = s => buildings(s, 'pantry') || indoorFurniture(s, 'shelf').length ? 2 : 8;
  const hasLens = s => !!s.trails?.completed.some(entry => entry.site === 'ridge');
  const discovered = Civ.known;
  function eraIndex(s) {
    return (s.research?.completed ?? []).reduce((era, id) => Math.max(era, technologies[id]?.era ?? 0), 0);
  }
  function flightStatus(s) {
    if (!discovered(s, 'rockets')) return 'Нужна орбитальная доставка';
    if (s.flight) return 'Прибытие через ' + Math.ceil((s.flight.due - s.tick) / 2) + ' ч.';
    if ((s.grid?.charge ?? 0) < 6) return 'Накопите 6 энергии в сети';
    return freeStock(s, 'iron') < 2 ? 'Нужно 2 свободных железа' : '';
  }
  function orderFlight(s) {
    if (flightStatus(s)) return false;
    s.grid.charge -= 6;
    dailyPower(s).flight += 6;
    spendFreeStock(s, 'iron', 2);
    s.flight = { due: s.tick + DAY };
    note(s, 'Грузовая ракета в пути. Припасы прибудут через сутки.', 'story', 'construction');
    return true;
  }
  function setIndustry(s, line) {
    if (s.result || !discovered(s, 'grid') || (s.grid?.line ?? null) === line) return false;
    if (line !== null && (!Object.hasOwn(Civ.lines, line) ||
        Civ.lines[line].requires && !discovered(s, Civ.lines[line].requires))) return false;
    // Release uncollected materials. A loaded carrier still finishes the
    // delivery even when the player switches the machinery off.
    for (const c of s.colonists) if (c.task?.job === 'haul' && c.task.freight) c.task = null;
    ensureGrid(s).line = line;
    return true;
  }
  const workshopPaths = s => paths(s,campGround(s),-1,undefined,runtime.get(s)?.nav ?? navigationGrid(s,!largeMap));
  function workshops(s,type,access) {
    const stations = [...tilePositions(s,type)].filter(pos => !linkedPart(s.tiles[pos]));
    if (stations.length < 2) return stations;
    const field = access ?? workshopPaths(s);
    const cost = pos => {
      const cell = productionCell(s,pos);
      return cell !== undefined && field[cell] >= 0 ? field.steps[cell] : Infinity;
    };
    return stations.sort((a,b) => cost(a)-cost(b) || a-b);
  }
  const workshopReach = 12;
  // An unplaced reserve belongs to the camp. The rest of the total already
  // lives on shelves, including those inherited from another settlement.
  function workshopLots(s, key) {
    const lots = [];
    for (const item of s.stacks) {
      if (stockKey(item.key) !== key || !availableTo(s,item.pos)) continue;
      const amount = item.amount - inputReserved(s,item,true);
      if (amount > 0) lots.push({pos:item.pos,key:item.key,amount});
    }
    const loose = unplacedStock(s,key) - virtualInputsReserved(s,key);
    if (loose > 0) lots.push({pos:campGround(s),key,amount:loose,virtual:true});
    return lots;
  }
  function workshopArea(s, output) {
    const unsafe = foodHazards(s);
    return unsafe.has(output) ? new Map() : localDistances(s,output,workshopReach,true,unsafe);
  }
  function localBatch(area, lots) {
    const nearby = lots.filter(lot=>area.has(lot.pos));
    nearby.sort((a,b)=>Number(a.key==='jerky')-Number(b.key==='jerky') ||
      area.get(a.pos)-area.get(b.pos) || a.pos-b.pos);
    const inputs = [];
    let missing = 2;
    for (const lot of nearby) {
      const amount = Math.min(missing,lot.amount);
      inputs.push({...lot,amount});
      missing -= amount;
      if (!missing) break;
    }
    return {inputs,missing};
  }
  function workshopTransfer(s, output, area, lots, missing) {
    const unsafe = foodHazards(s);
    const nav = runtime.get(s)?.nav ?? navigationGrid(s,!largeMap);
    const field = paths(s,output,unsafe.size ? unsafe : -1,undefined,nav);
    const storage = storagePlan(s,null,field);
    const sources = lots.filter(item=>!area.has(item.pos) && !unsafe.has(item.pos) && field[item.pos]>=0);
    sources.sort((a,b)=>field.steps[a.pos]-field.steps[b.pos] || a.pos-b.pos);
    if (!sources.length) return {status:'blocked'};
    for (const source of sources) {
      let dest;
      for (const pos of storage.cells) {
        if (pos===output || !area.has(pos) || !storage.available(pos,source.key)) continue;
        const rank = storage.rank(pos,source.key);
        if (dest===undefined || rank>storage.rank(dest,source.key) ||
            rank===storage.rank(dest,source.key) && area.get(pos)<area.get(dest)) dest=pos;
      }
      if (dest===undefined) continue;
      const amount = Math.min(missing,source.amount,storage.available(dest,source.key));
      const haulers = campCrew(s).filter(c=>workPriority(c,'haul') && !c.casualty && !c.drafted);
      if (!haulers.length) return {status:'disabled'};
      if (!haulers.some(c=>!unsafe.has(c.pos) && field[c.pos]>=0)) {
        return {status:'isolated',worker:haulers[0].id};
      }
      return {status:'ready',source:source.pos,key:source.key,amount,virtual:!!source.virtual,dest};
    }
    const spot = placementCells(s,[...area.keys()].filter(pos=>pos!==output && !s.tiles[pos].stockpile &&
      !stackAt(s,pos) && !pileAt(s,pos) && availableTo(s,pos)), 'stockpile')[0];
    return {status:'warehouse',spot};
  }
  // Shelter, retreat and other interruptions can replace a work order while
  // the carrier still holds the goods. The load keeps its destination.
  const workshopFreight = c => c.task?.freight ?? c.carry?.freight;
  function industryStatus(s) {
    if (s.networkIndustry) return {...gridStatus(s),...s.networkIndustry};
    const line = s.grid?.line, spec = Civ.lines[line];
    const power = { ...powerOffer(s, 2), interval: discovered(s, 'robotics') ? 4 : 8 };
    if (!spec || !discovered(s, 'grid')) return { ...power, reason: 'Линия выключена' };
    const access = workshopPaths(s);
    const stations = workshops(s,spec.site,access);
    const busy = new Set(s.colonists.filter(c => c.task).map(c => c.task.pos));
    const idle = stations.filter(pos => {
      const tile = s.tiles[pos];
      return !busy.has(pos) && !tile.order && !tile.smelt && !tile.cutNow;
    });
    const reachable = idle.filter(pos => {
      const cell = productionCell(s,pos);
      return cell !== undefined && access[cell] >= 0;
    });
    const clear = reachable.filter(pos => {
      const cell = productionCell(s, pos);
      return !pileAt(s, cell) && !stackAt(s, cell);
    });
    const carrier = campCrew(s).find(c=>workshopFreight(c)?.line===line);
    const lots = clear.length ? workshopLots(s,spec.input) : [];
    let station, output, local, area;
    // A ready workshop in the joined district beats an empty one by the
    // original camp. Ties keep the usual walking distance and tile order.
    for (const pos of clear) {
      const cell = productionCell(s,pos);
      const range = workshopArea(s,cell);
      if (!range.size || foodHazards(s).has(pos)) continue;
      const batch = localBatch(range,lots);
      if (!local || batch.missing<local.missing) {
        station=pos;
        output=cell;
        local=batch;
        area=range;
      }
      if (!batch.missing) break;
    }
    let supplyRun;
    if (local?.missing && carrier) {
      const t = carrier.task;
      supplyRun = {...workshopFreight(carrier),status:t?.freight ? t.job : 'paused',worker:carrier.id,
        steps:t?.freight ? t.path.length : undefined,amount:carrier.carry?.amount ?? t?.input?.amount ?? 0};
    } else if (local?.missing && freeStock(s,spec.input)>=2) {
      supplyRun = workshopTransfer(s,output,area,lots,local.missing);
    }
    const messages = {warehouse:'Нужен склад рядом с цехом',blocked:'Нет безопасного пути к сырью',
      isolated:'Переносчики не могут добраться до сырья',disabled:'Нужен переносчик',paused:'Переносчик прервал доставку',
      ready:'Сырьё ожидает перевозки',haul:'Переносчик идёт за сырьём',deliver:'Сырьё в пути'};
    const reason = !stations.length ? 'Нужна постройка «' + builds[spec.site].name + '»' :
      !idle.length ? 'Рабочее место занято' :
      !reachable.length ? 'Откройте проход от лагеря к рабочей клетке' :
      !clear.length ? 'Освободите место для выгрузки у станка' :
      output === undefined ? 'Рабочая клетка в опасности' :
      line === 'meal' && mealCount(s) >= kitchenMealTarget(s, station) ? 'Запас блюд готов' :
      supplyRun ? messages[supplyRun.status] :
      local.missing || freeStock(s,spec.input)<2 ? 'Нужно 2 ед. ' + (materials[spec.input]?.[1] ?? 'еды') + ' без брони' :
      power.reason;
    const outlet = !clear.length && reachable.length ? productionCell(s,reachable[0]) : undefined;
    return { ...power, line, output, outlet, station:station ?? reachable[0] ?? stations[0], reason,
      inputs:local?.inputs, nearby:local && 2-local.missing, supplyRun, reach:workshopReach };
  }
  function runIndustry(s) {
    if (s.flight && s.tick >= s.flight.due) {
      const pos = campGround(s);
      addPile(s, pos, 'jerky', 12, true);
      addPile(s, pos, 'meds', 4, true);
      delete s.flight;
      note(s, 'У лагеря ждут переносчика 12 порций сушёного мяса и 4 лекарства.', 'good', 'construction');
    }
    if (!s.grid?.line || s.tick % 4) return;
    const plan = industryStatus(s);
    if (plan.reason || s.tick % plan.interval) return;
    const spec = Civ.lines[plan.line];
    if (!applyPower(s, plan, 'industry')) return;
    for (const input of plan.inputs) {
      if (input.virtual) s.stock[spec.input] -= input.amount;
      else withdrawCargo(s,s.stacks,stackAt(s,input.pos),input.amount);
    }
    s.grid.batches++;
    addPile(s, plan.output, plan.line, spec.amount);
    effect(s, plan.output, 'bonus', spec.name + ' +' + spec.amount);
  }
  function researchStatus(s, id) {
    if (!Object.hasOwn(technologies, id)) return null;
    const tech = technologies[id], progress = s.research?.progress ?? {};
    const missing = (tech.requires ?? []).filter(key => !discovered(s, key));
    const cost = Object.hasOwn(progress, id) || discovered(s, id) ? {} : tech.cost ?? {};
    const stock = Object.fromEntries(Object.keys(cost).map(key => [key, freeStock(s, key)]));
    const shortage = Object.keys(cost).filter(key => stock[key] < cost[key]);
    return { era: 0, ...tech, active: s.research?.active === id, completed: discovered(s, id),
      progress: progress[id] ?? 0, cost, stock, missing, shortage, available: !missing.length && !shortage.length };
  }
  // Resolve only the first unpaid input. A button can open the same map
  // object the player would inspect manually, without reserving any goods.
  function researchSupply(s, project) {
    const key = !project?.missing.length && project?.shortage[0];
    if (!key) return null;
    const spec = Civ.lines[key];
    const site = spec && workshops(s,spec.site).find(pos => !s.tiles[pos].order);
    const inspect = (pos, label, detail) => ({pos,label,detail});
    const delivery = item => {
      const pile = s.piles.find(p => p.key === item && p.amount > inputReserved(s,p,false) && exploredCell(s,p.pos));
      if (pile) return inspect(pile.pos,'Показать груз · ' + materials[item][0],
        pile.amount + ' ' + materials[item][1] + ' на земле. Можно ускорить переноску');
      const carrier = campCrew(s).find(p => p.carry?.key === item && !p.task?.input);
      if (carrier) return inspect(carrier.pos,'Груз в пути · ' + carrier.name,materials[item][0] + ' ещё не на складе');
    };
    const cargo = delivery(key);
    if (cargo) return cargo;
    if (spec && site === undefined) {
      const placed = [...orderedPositions(s)].find(pos => blueprint(s.tiles[pos]) === spec.site);
      if (placed !== undefined) return inspect(placed,'Показать стройку · ' + builds[spec.site].name,spec.recipe);
      return {tool:spec.site,label:'Построить · ' + builds[spec.site].name,detail:spec.recipe};
    }
    if (spec && freeStock(s,spec.input) >= 2) {
      const line = s.grid?.line === key && industryStatus(s);
      const detail = productionCell(s,site) === undefined ? 'Освободите место сбоку от станка' :
        line ? line.reason || 'Работает автоматическая линия' :
        spec.site === 'smelter' && !freeStock(s,'wood') ? 'Для ручной плавки нужна древесина' : spec.recipe;
      return inspect(line?.station ?? site,'Открыть · ' + builds[spec.site].name,detail);
    }
    const input = spec?.input ?? key;
    const onGround = spec && delivery(input);
    if (onGround) return onGround;
    const order = [...orderedPositions(s)].find(pos => gathering[s.tiles[pos].order]?.stock === input);
    if (order !== undefined) return inspect(order,'Показать добычу · ' + materials[input][0],'Проверьте подход и назначение горняков');
    return {tool:input === 'wood' ? 'chopArea' : 'mineArea',label:'Добыть · ' + materials[input][0],
      detail:spec?.recipe ?? 'Нужно ещё ' + (project.cost[key] - project.stock[key]) + ' ' + materials[key][1]};
  }
  // Keep the search on visible ground. A shortcut must never issue orders
  // beyond the player's sight or reveal a deposit through a ridge.
  function nearbyVein(s,ore) {
    const job = oreJobs.find(key => gathering[key].stock === ore);
    const {tile,amount} = gathering[job], home = campGround(s);
    const sight = vision(s)?.visible, blocked = workZones(s).blocked;
    const seen = new Set([home]), queue = [{pos:home,steps:0}];
    for (let i=0; i<queue.length; i++) {
      const {pos,steps} = queue[i];
      for (const cell of neighbors(pos)) {
        if (seen.has(cell) || blocked.has(cell) || sight && !sight[cell]) continue;
        const t = s.tiles[cell];
        if (t.type === tile && !t.order && !linkedPart(t) && availableTo(s,cell) && standable(s.tiles[pos],s.tiles))
          return {pos:cell,steps,amount};
        if (steps < 12 && passable(t)) {
          seen.add(cell);
          queue.push({pos:cell,steps:steps+1});
        }
      }
    }
    return null;
  }
  // A plan quotes the next unpaid metal. Only actual stock can pay for a
  // project. A cargo changes hands, lands, travels, then enters stock.
  function foundryPlan(s,id) {
    const project = researchStatus(s,id);
    if (!project || project.missing.length) return null;
    const metal = project.shortage.find(key => Object.hasOwn(recipes,key));
    if (!metal) return {project};
    const deficit = project.cost[metal] - project.stock[metal];
    const quote = smeltQuote(s,metal,Math.min(smeltLimit,Math.ceil(deficit / 2)));
    const {ore,oreFree,oreNeeded,woodFree,woodNeeded} = quote;
    const sites = workshops(s,'smelter').filter(pos => exploredCell(s,pos));
    const busy = sites.find(pos => s.tiles[pos].smelt === metal);
    const station = busy ?? sites.find(pos => !s.tiles[pos].smelt && !hasObjectOrder(s.tiles[pos]) &&
      productionCell(s,pos) !== undefined) ?? sites[0];
    const order = station === undefined ? null : smeltStatus(s,station);
    const planned = station === undefined ? [...orderedPositions(s)].find(pos => blueprint(s.tiles[pos]) === 'smelter') : undefined;
    const result = {project,metal,deficit,quote,station,order,planned,
      line:s.grid?.line === metal && industryStatus(s)};
    if (oreFree >= oreNeeded) return result;
    const crew = campCrew(s);
    const loose = s.piles.filter(p => p.key === ore && p.amount > 0 && exploredCell(s,p.pos));
    const carriers = crew.filter(c => c.carry?.key === ore && !c.task?.input);
    const waiting = loose.reduce((n,p) => n+p.amount,0);
    const carried = carriers.reduce((n,c) => n+c.carry.amount,0);
    const camps = knownFactions(s);
    const incoming = [];
    let pendingTrade;
    for (const camp of camps) {
      const trip = tradeStatus(s,camp);
      if (trip?.cargo === ore && trip.stage === 'incoming') incoming.push({id:camp.id,name:camp.name,...trip});
      const request = tradeProposal(s,camp);
      if (request?.stage==='waiting' && request.key===ore) pendingTrade={id:camp.id,name:camp.name,due:request.due};
    }
    const missing = Math.max(0,oreNeeded-oreFree-waiting-carried-incoming.reduce((n,x) => n+x.amount,0));
    const haul = {waiting,carried,pile:loose[0]?.pos,urgent:loose[0]?.urgent,carrier:carriers[0]?.name,
      staffed:crew.some(c => workPriority(c,'haul'))};
    const mining = [...orderedPositions(s)].find(pos => gathering[s.tiles[pos].order]?.stock === ore && exploredCell(s,pos));
    const vein = missing && mining === undefined ? nearbyVein(s,ore) : null;
    const offers = [];
    if (missing) for (const g of camps) {
      const {offer,reason,transport,longWalk,ticks} = factionTrade(s,g,ore);
      if (reason || tradeProposal(s,g) || s.visit || s.mission || g.mission || s.tick < (g.nextContact ?? 0) ||
          reliefStatus(s,g).stage !== 'ready') continue;
      const {reputation,stance}=relation(s,g);
      const trust=Math.min(100,reputation+tradeTrust);
      offers.push({id:g.id,name:g.name,human:g.human,cost:offer.cost,amount:offer.amount,transport,longWalk,ticks,
        trust,alliance:stance==='neutral' && reputation<45 && trust>=45,
        after:woodFree-offer.cost-woodNeeded});
    }
    offers.sort((a,b) => Number(a.longWalk)-Number(b.longWalk) || a.ticks-b.ticks);
    return {...result,haul,incoming,pendingTrade,missing,vein,mining,offers};
  }
  function setResearch(s, id) {
    const project = researchStatus(s, id);
    if (s.result || id !== null && (typeof id !== 'string' || !project?.available || project.completed) ||
        (s.research?.active ?? null) === id) return false;
    const research = s.research ??= { active: null, progress: {}, completed: [] };
    research.progress ??= {};
    research.completed ??= [];
    if (id !== null) {
      for (const [key, amount] of Object.entries(project.cost)) spendFreeStock(s, key, amount);
      research.progress[id] ??= 0;
    }
    research.active = id;
    for (const c of s.colonists) if (c.task?.job === 'research') c.task = null;
    return true;
  }
  function buildTopic(s, type) {
    return researchByBuild[type] ?? (worldOf(s).eraProgression ? Civ.eraBuilds[type] : undefined);
  }
  function buildRestriction(s, type) {
    if (s.result) return 'Экспедиция завершена.';
    if (legacyBuildings.includes(type)) return 'Эта постройка встречается в старых сохранениях.';
    const topic = buildTopic(s, type);
    if (topic && !discovered(s, topic)) return 'Нужно исследование «' + technologies[topic].name + '».';
    if (type !== 'beacon') return '';
    if (!hasLens(s)) return 'Нужна линза из сторожки на гребне.';
    if (buildings(s, 'beacon') || [...orderedPositions(s)].some(pos => blueprint(s.tiles[pos]) === 'beacon')) return 'Одной башни достаточно.';
    return '';
  }
  const signalPending = s => !!s.signal && s.tick < s.signal.due;
  function signalStatus(s) {
    if (s.result) return { reason: 'Экспедиция завершена.' };
    if (signalPending(s)) return { remaining: s.signal.due - s.tick };
    if (s.signal) return { arrived: true, reason: s.trails?.active ? 'Дождитесь поселенца из похода.' : '' };
    let reason = '';
    if (!buildings(s, 'beacon')) reason = 'Постройте сигнальную башню.';
    else if (day(s) < signalDay) reason = 'Помощь будет возле долины с 9-го дня.';
    else if (s.trails?.active) reason = 'Дождитесь поселенца из похода.';
    else if (s.stock.wood < signalFuel) reason = 'Нужно 8 древесины для сигнала.';
    return { reason, wood: signalFuel, ticks: DAY };
  }
  function lightSignal(s) {
    const check = signalStatus(s);
    if (check.reason || s.signal || s.event) return false;
    spendStock(s, 'wood', signalFuel);
    s.signal = { lit: s.tick, due: s.tick + DAY };
    note(s, 'Огонь на башне виден с перевала. Помощь придёт через сутки.', 'good');
    return true;
  }
  function evacuate(s, meta) {
    const status = signalStatus(s);
    if (!status.arrived || status.reason || s.event || !living(s).length) return false;
    return finish(s, meta, true);
  }
  const settlementStability = DAY * 2;
  function settlementStatus(s) {
    const thaw = day(s) > WINTER_DAYS;
    const people = living(s).length;
    const beds = shelters(s);
    const indoors = indoorTiles(s);
    const foodInRooms = s.stacks.filter(item => indoors[item.pos] && (stockKey(item.key) === 'food' || item.key === 'meal'));
    const reach = foodInRooms.length ? paths(s, campPosition(s)) : null;
    const pantry = foodInRooms.reduce((n, item) => n + (reach[item.pos] >= 0 ? item.amount : 0), 0);
    const foodNeeded = people * 8;
    const critical = healthAlerts(s).length;
    const project = s.homestead;
    const result = project?.completedAt;
    const ready = thaw && people > 0 && beds >= people && pantry >= foodNeeded && !critical;
    const stable = result !== undefined ? settlementStability : project?.since !== undefined && ready ? s.tick - project.since : 0;
    return { thaw, people, beds, pantry, foodNeeded, critical, started: !!project, ready, stable, duration: settlementStability,
      completedAt: result, finishReason: s.trails?.active ? 'Дождитесь возвращения из похода.' : s.threats.active ?
        'Дождитесь конца нападения.' : s.event ? 'Сначала решите текущее событие.' :
          result !== undefined && !ready ? 'Восстановите запас, укрытие и здоровье.' : '' };
  }
  function startSettlement(s) {
    if (s.result || s.homestead || day(s) <= WINTER_DAYS || !living(s).length) return false;
    const ready = settlementStatus(s).ready;
    s.homestead = { startedAt: s.tick, ...(ready ? { since: s.tick } : {}) };
    note(s, 'Поселенцы готовят лагерь для постоянной жизни в долине.', 'story');
    return true;
  }
  function updateSettlement(s) {
    const project = s.homestead;
    if (!project || project.completedAt !== undefined) return;
    if (!settlementStatus(s).ready) { delete project.since; return; }
    project.since ??= s.tick;
    if (s.tick - project.since < settlementStability) return;
    project.completedAt = s.tick;
    note(s, 'Лагерь удержал запас и укрытие. Янтарная долина стала домом.', 'good');
  }
  function settle(s, meta) {
    if (s.homestead?.completedAt === undefined || !living(s).length || settlementStatus(s).finishReason) return false;
    return finishWithEnding(s, meta, 'settled');
  }
  function settlementReport(s) {
    const group = campCrew(s);
    const today = day(s), phase = seasonDay(today);
    const profile = modeOf(s);
    const nextCold = profile.cold.find(date => date > phase) ?? SEASON_CYCLE + profile.cold[0];
    const occupied = group.length;
    const orders = new Map();
    let bedsQueued = 0, coveredQueued = 0;
    for (const pos of orderedPositions(s)) {
      const planned = blueprint(s.tiles[pos]);
      if (!planned) continue;
      orders.set(planned, (orders.get(planned) ?? 0) + 1);
      // Replacing a mat with a bed improves comfort but adds no capacity.
      if (personalBed(planned) && !sleepFurniture(s.tiles[pos].type)) {
        bedsQueued++;
        if (indoorTiles(s)[pos] && siteAccessible(s, pos)) coveredQueued++;
      }
    }
    const queueCount = type => orders.get(type) ?? 0;
    return {
      occupied, bedDemand: occupied + (s.children?.length ?? 0) + (s.expecting?.length ?? 0), beds: shelters(s),
      bedsQueued: queueCount('hut') * 2 + queueCount('mend') + bedsQueued,
      coveredQueued: queueCount('hut') * 2 + queueCount('mend') + coveredQueued,
      ...foodOutlook(s, occupied), protectedFood: protectedFood(s),
      sick: group.filter(person => person.sick).length, storage: storageCount(s),
      fields: crops.reduce((count, type) => count + buildings(s, type) + queueCount(type), 0),
      herbBeds: buildings(s, 'herbs') + queueCount('herbs'),
      nextCold: s.weather === 'cold' ? today : today + nextCold - phase,
      outlook: Array.from({ length: 4 }, (_, offset) => {
        const date = today + offset;
        const sky = offset === 0 ? s.weather : scheduledWeather(profile, date);
        return { day: date, weather: sky, ...temperatureRange(s, date, sky) };
      })
    };
  }
  const fieldTarget = (s, people) => people ? people + (s.mode === 'severe' ? 3 : 1) : 0;
  const dependentRations = s => (s.children?.length ?? 0) +
    (s.valley?.prisoners?.filter(p=>p.status==='captive').length ?? 0) * (DAY/16);
  function foodOutlook(s, people = campCrew(s).length) {
    const foodPerDay = people * ((s.weather === 'cold' ? 4 : 3) - Number(s.rations === 'light')) + dependentRations(s);
    const foodReserve = s.stock.food + mealCount(s);
    const foodDays = foodPerDay ? foodReserve / foodPerDay : null;
    const foodLoose = s.piles.reduce((total, pile) => total + (stockKey(pile.key) === 'food' ? pile.amount : 0), 0);
    return { foodPerDay, foodReserve, foodDays, foodLoose };
  }
  const extraMealtime = (tick, sky) => sky === 'cold' && tick % DAY === 40;
  const regularMealtime = (tick, sky) => tick % 16 === 0 || extraMealtime(tick,sky);
  const skipLunch = (tick, plan) => plan === 'light' && tick % DAY === 16;
  const captiveMealtime = (tick, prisoner) => (tick-prisoner.since)%16 === 0;
  const eatsOnRoad = (s,c) => c.id === s.mission?.envoy || c.id === s.visit?.envoy;

  // Budget the next 24 hours, starting after the last simulated meal.
  // Only free supplies already in storage count. A delivery, harvest or
  // emergency snack can still change the result before the next meal.
  function rationForecast(s, plan = s.rations, delivery = null, loadLimit = Infinity) {
    return mealBudget(s, plan, {delivery, loadLimit});
  }
  // Keep the baseline on the shelf. Compare each potential delivery
  // independently, conditional on arrival before the shortage.
  function winterPlan(s) {
    const budget = rationForecast(s);
    const ifDelivered = amount => {
      if (!amount || !budget.firstGap) return null;
      const after = mealBudget(s,s.rations,{rawChange:amount});
      return {missing:after.missing,firstGap:after.firstGap,atRisk:after.schedule.find(row=>
        row.tick===budget.firstGap.tick)?.short ?? 0};
    };
    const options = gleanOptions(s);
    const field = options[0];
    const neighbors = knownFactions(s).map(group=>{
      const status = reliefStatus(s,group);
      const ferry = status.transport==='ferry';
      const eta = ferry && status.stage==='incoming' ? status.due : null;
      const inTime = !ferry || !budget.firstGap || eta!=null && eta<budget.firstGap.tick && !status.blocked;
      return {id:group.id,name:group.name,...status,
        after:inTime && ['incoming','waiting','ready'].includes(status.stage) && !status.reason ? ifDelivered(status.amount) : null};
    });
    const room = warmRoomStatus(s) ?? suggestWarmRoom(s);
    return {budget,room,neighbors,offers:supperOptions(s,budget),
      field:field && {...field,after:ifDelivered(field.amount),count:options.length}};
  }
  const welcomeCost = 6, recruitCost = 8;
  // A new ward joins the back of the breakfast queue. A newborn starts
  // eating the dawn after birth, beyond the first day of family planning.
  function welcomeForecast(s, kind, id) {
    let joining;
    if (kind === 'recruit') {
      joining = s.valley?.prisoners?.find(p=>p.person.id===id && p.status==='captive');
      if (!joining || joining.policy==='forced' || joining.exchange ||
          Generations.places(s)>=populationLimit || freeStock(s,'food') < recruitCost) return null;
    } else if (!['apprentice','foster','planChild'].includes(kind) || freeStock(s,'food') < welcomeCost) return null;
    const {available,needed,missing,firstGap} = mealBudget(s,s.rations,{welcome:kind,joining});
    return {available,needed,missing,firstGap:firstGap && {tick:firstGap.tick,short:firstGap.short}};
  }
  function mealBudget(s, plan, {delivery, loadLimit, welcome, joining, beforeSupper=false, rawChange=0}) {
    // A recruit switches from a personal ration every eight hours to the
    // settlement's meal times, including winter meals and reduced lunches.
    let adults = living(s).filter(c => !away(s,c) || eatsOnRoad(s,c)).length + Number(welcome === 'apprentice' || !!joining);
    const children = (s.children?.length ?? 0) + Number(welcome === 'foster');
    const prisoners = s.valley?.prisoners?.filter(p => p.status === 'captive' && p !== joining) ?? [];
    let raw = freeStock(s,'food') + rawChange - (joining ? recruitCost : welcome ? welcomeCost : 0);
    let meals = 0;
    for (const item of s.stacks) if (item.key === 'meal') {
      meals += Math.max(0, item.amount - inputReserved(s,item,true));
    }
    // The player can preview a particular pickup. Never credit another
    // camp's cargo, food already on the shelf or a reserved portion.
    if (delivery && s.piles.includes(delivery)) {
      const portions = Math.max(0,Math.min(loadLimit,delivery.amount - inputReserved(s,delivery,false)));
      if (delivery.key === 'meal') meals += portions;
      else if (stockKey(delivery.key) === 'food') raw += portions;
    }
    // A portion already set aside for a child cannot be spent on a
    // different meal. A promise alone never adds food to the forecast.
    const packed = s.supperGift?.packed && s.supperGift.dawn === day(s)*DAY &&
      s.children?.find(child=>child.id===s.supperGift.child);
    const available = raw + meals + Number(!!packed), schedule = [];
    let needed = 0, missing = 0, sky = s.weather;
    for (let tick=s.tick+(beforeSupper ? 0 : 1); tick<=s.tick+DAY; tick++) {
      const dawn = tick % DAY === 0;
      if (dawn) sky = scheduledWeather(modeOf(s), Math.floor(tick/DAY)+1);
      const diners = regularMealtime(tick,sky) && !skipLunch(tick,plan) ? adults : 0;
      const dependents = dawn ? children : 0;
      let captives = 0;
      // When checking at supper, today's captive rations have already gone out.
      if (tick !== s.tick) for (const p of prisoners) if (captiveMealtime(tick,p)) captives++;
      const portions = diners + dependents + captives;
      if (!portions) continue;
      // Match the order in stepColony. Captives use raw rations only,
      // children prefer those rations, adults can take prepared dishes.
      const served = Math.min(raw,captives);
      raw -= served;
      const saved = dawn && packed ? 1 : 0;
      const childRaw = Math.min(raw,dependents-saved);
      raw -= childRaw;
      const rest = diners + dependents - childRaw - saved;
      const dishes = Math.min(meals,rest);
      meals -= dishes;
      const adultRaw = Math.min(raw,rest-dishes);
      raw -= adultRaw;
      const short = portions-served-childRaw-dishes-adultRaw-saved;
      missing += short;
      needed += portions;
      const row = {tick,portions,short,captives,children:dependents,
        cold:diners>0 && extraMealtime(tick,sky),rawShort:captives-served};
      if (dependents && s.children?.length) {
        let free = childRaw + dishes;
        row.childMeals = childMealQueue(s).map(child => {
          const fed = child === packed || free > 0;
          if (fed && child !== packed) free--;
          // A graduate has had breakfast. Count them only at subsequent meals.
          if (fed && child.raised + 1 >= Generations.growingDays(child) && !s.threats.active) adults++;
          return {id:child.id, name:child.name, fed, ...(child===packed ? {packed:true} : {})};
        });
      }
      schedule.push(row);
    }
    return {available,needed,missing,schedule,firstGap:schedule.find(row=>row.short>0) ?? null};
  }
  function foodReserveTicks(s, report) {
    if (!report.occupied) return null;
    const profile = modeOf(s), meals = 3 - Number(s.rations === 'light');
    const extra = dependentRations(s);
    const today = day(s), cycleCost = DAY * (report.occupied * (meals * SEASON_CYCLE + profile.cold.length) + extra * SEASON_CYCLE);
    let budget = report.foodReserve * DAY;
    let elapsed = 0, date = today, length = DAY - s.tick % DAY;
    while (budget > 0) {
      const forecast = date === today ? s.weather : scheduledWeather(profile, date);
      const rate = report.occupied * (meals + Number(forecast === 'cold')) + extra;
      if (budget <= rate * length) return elapsed + Math.floor(budget / rate);
      budget -= rate * length;
      elapsed += length;
      const cycles = Math.floor(budget / cycleCost);
      budget -= cycles * cycleCost;
      elapsed += cycles * SEASON_CYCLE * DAY;
      date += cycles * SEASON_CYCLE + 1;
      length = DAY;
    }
    return elapsed;
  }
  function campReadiness(s, report = settlementReport(s)) {
    const crew = campCrew(s);
    const active = branch => crew.some(c => !c.casualty && !c.drafted && workPriority(c, branch));
    let harvest;
    for (const type of crops) for (const pos of tilePositions(s, type)) {
      const tile = s.tiles[pos];
      if (tile.order) continue;
      const { remaining } = cropStatus(s, tile);
      if (remaining !== null && (harvest === undefined || remaining < harvest.remaining)) harvest = { pos, remaining };
    }
    const remainingFood = foodReserveTicks(s, report);
    const provisions = rationForecast(s);
    const shelterMissing = Math.max(0, report.bedDemand - report.beds);
    const housing = shelterMissing ? housingStatus(s, report) : null;
    return { frostDay: report.nextCold, frostIn: Math.max(0, (report.nextCold - 1) * DAY - s.tick),
      shelterMissing, outdoorBeds: housing?.outdoor.length ?? 0, housing, builders: active('build'), farmers: active('farm'),
      remainingFood, foodLoose: report.foodLoose, harvest, provisions,
      respite: Math.max(0, (s.threats.incidentsResumeAt ?? 0) - s.tick),
      foodGap: provisions.missing > 0 || remainingFood !== null && (remainingFood < DAY || !!harvest && harvest.remaining > remainingFood) };
  }
  const edibleCargo = key => key === 'meal' || stockKey(key) === 'food';
  const foodTrip = c => c.task?.job === 'haul' ? !c.task.relocate && edibleCargo(c.task.key) :
    c.task?.job === 'deliver' && edibleCargo(c.carry?.key);
  const haulCapacity = (s,c,key) => isCarcass(key) || isBody(key) ? 1 : Health.capacity(c,
    8 + (has(c, 'strongBack') ? 2 : 0) + (has(c, 'cart') ? 4 : 0) + (discovered(s, 'carts') ? 6 : 0));
  function foodHazards(s) {
    const live = runtime.get(s);
    if (live?.foodHazards) return live.foodHazards;
    const danger = workZones(s).blocked;
    const occupied = routeHazards(s);
    const blocked = danger.size ? new Set([...danger,...occupied]) : occupied;
    if (live) live.foodHazards = blocked;
    return blocked;
  }
  function routeHazards(s) {
    const live = runtime.get(s);
    if (live?.routeHazards) return live.routeHazards;
    // Avoid occupied cells without closing a whole lane when a threat
    // passes nearby. Ordinary defence and retreat still take precedence.
    const blocked = new Set(activeAnimals(s).filter(activeHostile).map(a => a.pos));
    for (const fire of s.fires ?? []) blocked.add(fire.pos);
    if (live) live.routeHazards = blocked;
    return blocked;
  }
  function foodPaths(s,start,previous,unsafe = foodHazards(s)) {
    return unsafe.size ? paths(s,start,unsafe,undefined,navigationGrid(s)) : previous;
  }
  // Report existing trips separately from the next actionable pickup. All
  // values are derived from live orders, including after reload or reconnect.
  function foodDelivery(s,crew,haulers,origin) {
    const active = crew.filter(foodTrip);
    const carrier = active.find(c => c.task.job === 'deliver') ?? active[0];
    let shipment, queued, blocked;
    if (carrier) {
      const {task,carry} = carrier;
      shipment = {status:task.job, worker:carrier.id, pos:task.pos, steps:task.path.length,
        key:carry?.key ?? task.key, amount:carry ? Math.min(carry.amount,task.amount ?? carry.amount) : 0};
    } else {
      const waiting = crew.find(c => c.carry && edibleCargo(c.carry.key) &&
        !c.task?.input && ['shelter','hide','rest','convalesce',undefined].includes(c.task?.job));
      if (waiting) shipment = {status:'paused', worker:waiting.id, pos:waiting.pos,
        key:waiting.carry.key, amount:waiting.carry.amount};
    }
    const candidates = s.piles.filter(item => edibleCargo(item.key) && distance(item.pos,origin) <= 10 &&
      !active.some(c => c.task.job === 'haul' && c.task.pos === item.pos && c.task.key === item.key));
    if (!candidates.length) return {shipment};
    const nav = navigationGrid(s,!largeMap && !runtime.has(s));
    const normal = paths(s,origin,-1,undefined,nav), unsafe = foodHazards(s);
    const access = foodPaths(s,origin,normal,unsafe);
    const storage = storagePlan(s,null,access);
    const workers = haulers.filter(c => access[c.pos] >= 0);
    const capacity = workers.reduce((best,c) => Math.max(best,haulCapacity(s,c,'food')),0);
    let loose, amount, best = Infinity, unprotected;
    for (const item of candidates) {
      const {pos,key} = item;
      const free = item.amount - inputReserved(s,item,false);
      const adjacent = !standable(s.tiles[pos],s.tiles);
      const end = routeEnd(access,pos,adjacent);
      const limit = free > 0 ? storage.space(key,Math.min(free,capacity || free)) : 0;
      let reason;
      if (free <= 0) reason = 'reserved';
      else if (routeEnd(normal,pos,adjacent) === undefined) reason = 'access';
      else if (unsafe.has(pos) || end === undefined) reason = 'danger';
      else if (!limit) {
        unprotected ??= access === normal ? storage : storagePlan(s,null,normal);
        reason = unprotected.space(key,1) ? 'danger' : 'storage';
      }
      else if (haulers.length && !workers.length) reason = haulers.some(c => normal[c.pos] >= 0) ? 'danger' : 'access';
      if (reason) {
        if (!blocked || blocked.status === 'reserved') blocked = {status:reason,pos,key,amount:item.amount};
        continue;
      }
      if (access.steps[end] > 10) continue;
      if (item.urgent) {
        const status = !workers.length ? 'disabled' :
          workers.every(c => c.task?.job === 'shelter') ? 'shelter' : 'queued';
        queued ??= {status,pos,key,amount:limit};
      } else if (access.steps[end] < best || access.steps[end] === best && limit > amount) {
        best = access.steps[end];
        loose = item;
        amount = limit;
      }
    }
    return {loose, amount, shipment:shipment ?? queued ?? (loose ? undefined : blocked)};
  }
  // On some older maps even the camp marker is in range. Start logistics
  // at the nearest safe ground without moving the actual camp or its stores.
  function workOrigin(s,blocked) {
    const home = campGround(s);
    if (!blocked.has(home)) return home;
    const nearby = localDistances(s,home,denRadius*2+2,true);
    return [...nearby.keys()].find(pos=>!blocked.has(pos) && standable(s.tiles[pos],s.tiles)) ?? home;
  }
  function foodRecovery(s, planning = false) {
    const {blocked} = workZones(s);
    const origin = workOrigin(s,blocked), nearby = localDistances(s,origin,10,true);
    const berry = s.weather !== 'cold' && !s.threats.active ? [...nearby.keys()].find(pos => {
      const tile = s.tiles[pos];
      return !blocked.has(pos) && !tile.order && berriesReady(s, tile);
    }) : undefined;
    // Keep an urgent order on the pile even if its first carrier is called
    // away. Dispatch checks free portions, storage and danger at job time.
    if (planning) {
      const loose = s.piles.filter(item => !item.urgent && nearby.has(item.pos) && !blocked.has(item.pos) && edibleCargo(item.key))
        .sort((a,b) => nearby.get(a.pos) - nearby.get(b.pos) || b.amount - a.amount)[0];
      return {berry,loose};
    }
    const crew = campCrew(s);
    const workers = crew.filter(c => !c.casualty && !c.drafted && !crisis(c.task));
    const haulers = workers.filter(c => workPriority(c,'haul'));
    const canForage = workers.some(c => workPriority(c, 'forage'));
    return { ...foodDelivery(s,crew,haulers,origin), berry, canHaul:!!haulers.length, canForage };
  }
  function setRations(s, plan) {
    if (s.result || !Object.hasOwn(rations, plan)) return false;
    if ((s.rations ?? 'full') !== plan) {
      s.rations = plan;
      note(s, plan === 'light' ? 'Лагерь временно отказывается от дневной трапезы.' : 'В лагере восстановили полный паёк.');
    }
    return true;
  }
  function placementNearCamp(s, type) {
    const camp = campPosition(s), reachable = paths(s, camp, -1, undefined, navigationGrid(s, !largeMap));
    const occupied = new Set([...campCrew(s), ...(s.trails?.locations ?? [])].map(entry => entry.pos));
    let best, lowest = Infinity;
    for (let pos = 0; pos < s.tiles.length; pos++) {
      const tile = s.tiles[pos];
      if (reachable[pos] < 0 || !bareGround(tile) || tile.type === 'path' || tile.order || linkedPart(tile) || occupied.has(pos)) continue;
      const score = distance(camp, pos) * 2 + Number(tile.variant === 5);
      if (score >= lowest || !neighbors(pos).some(neighbor => reachable[neighbor] >= 0)) continue;
      if (type === 'field' && (tile.stockpile || !canPlace(s, pos, type))) continue;
      best = pos;
      lowest = score;
    }
    return best;
  }
  function campSuggestion(s) {
    if (s.result) return null;
    const report = settlementReport(s);
    let type, reason;
    if (report.beds < report.bedDemand) {
      const roof = [...tilePositions(s, 'damagedHut')].find(pos => !s.tiles[pos].order &&
        route(paths(s, campPosition(s)), campPosition(s), pos, true));
      if (roof !== undefined) return { type: 'mend', pos: roof, reason: 'Вернётся сухое место для сна.' };
      if (report.beds + report.coveredQueued < report.bedDemand) {
        const { space, obstructed, roofSite } = housingStatus(s, report);
        if (obstructed.length) return { type: 'body', pos: obstructed[0], reason: 'Перенесите тело, чтобы освободить спальное место.' };
        if (!space && roofSite !== undefined) return { type:'roof', pos:roofSite, reason:'Закажите крышу над спальней. На клетку нужна 1 древесина.' };
        return space ? { type: 'sleepSpot', reason: 'Отметьте место для сна в закрытой комнате.' } :
          { type: 'wall', reason: 'Проведите контур стен и поставьте дверь.' };
      }
    }
    if (report.fields < fieldTarget(s, report.occupied) && report.foodReserve < report.foodPerDay * 2) {
      type = s.scenario === 'pioneers' || largeMap ? 'field' : 'plot';
      reason = 'Урожая будет больше к холодам.';
    } else if (!report.herbBeds && s.stock.meds < 2) {
      type = 'herbs'; reason = 'Травы пополнят запас лекарств.';
    } else return null;
    const pos = placementNearCamp(s, type);
    return pos === undefined ? null : { type, pos, reason };
  }
  function landingPlan(s) {
    const group = campCrew(s);
    const readyBeds = shelters(s);
    const fields = crops.reduce((count, type) => count + buildings(s, type), 0);
    const storage = storageCount(s);
    const targetFields = fieldTarget(s, group.length);
    return { people: group.length, readyBeds, fields, storage, targetFields,
      done: Number(readyBeds >= group.length) + Number(fields >= targetFields) + Number(storage >= 3) };
  }
  const bondKey = (a, b) => Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id);
  const bond = (s, a, b) => s.bonds?.[bondKey(a, b)] ?? 0;
  const bondLabel = score => score >= 3 ? 'Дружба' : score <= -3 ? 'Напряжение' : 'Знакомство';
  function changeBond(s, a, b, amount, table) {
    if (a === b) return;
    const old = bond(s, a, b);
    const next = clamp(old + amount, -6, 6);
    if (next === old) return;
    (s.bonds ??= {})[bondKey(a, b)] = next;
    if (old < 3 && next >= 3) {
      const place = table == null ? '' : ' за общим столом';
      note(s, `${a.name} и ${b.name} сдружились${place}.`, 'good', 'people',
        { person:a.id, companion:b.id, ...(table != null && {pos:table}) });
      Civ.remember(s, a, 'Новая дружба · ' + b.name);
      Civ.remember(s, b, 'Новая дружба · ' + a.name);
    }
    if (old > -3 && next <= -3) note(s, `${a.name} и ${b.name} избегают разговоров друг с другом.`, 'bad', 'people', { person: a.id, companion: b.id });
  }
  const populationLimit = Generations.limit;
  function rememberChild(parent,child) {
    const children = parent.familyChildren ??= [];
    if (!children.some(p => p.id === child.id)) children.push({
      id:child.id, name:child.name, generation:child.generation, adopted:child.bornAt == null
    });
  }
  const expectedChild = (s,id) => s.expecting?.find(baby => baby.parents.some(p => p.id === id));
  function leaveFamily(s, person) {
    delete person.court;
    if (person.spouse == null) return;
    const other = s.colonists.find(p => p.id === person.spouse && p.spouse === person.id);
    delete person.spouse;
    if (!other) return;
    delete other.spouse;
    Civ.remember(s,other,(person.dead ? 'Утрата близкого человека · ' : 'Разлука · ') + person.name);
    if (!person.dead) Civ.remember(s,person,'Разлука · ' + other.name);
  }
  function updateCouples(s) {
    const present = campCrew(s);
    for (const p of s.colonists) {
      if (p.court && !present.includes(p)) delete p.court;
      if (p.spouse == null || p.id > p.spouse) continue;
      const partner = s.colonists.find(q => q.id === p.spouse);
      if (partner && bond(s,p,partner) <= -3) {
        leaveFamily(s,p);
        note(s,p.name + ' и ' + partner.name + ' расстались после ссор.','bad','people', { person: p.id, companion: partner.id });
      }
    }
    for (const [a,b] of Generations.couples(present,(p,q)=>bond(s,p,q))) {
      for (const [person,other] of [[a,b],[b,a]]) {
        delete person.court;
        person.spouse = other.id;
        Civ.remember(s,person,'Начало совместной жизни · ' + other.name);
      }
      note(s,a.name + ' и ' + b.name + ' теперь пара. Планы семьи доступны в карточке жителя.','good','people', { person: a.id, companion: b.id });
    }
  }
  // Both panels and both kinds of controller use the same eligibility check.
  // An expected child reserves a place, but starts eating after birth.
  function familyPlan(s,id) {
    const person = s.colonists.find(p => p.id === id && !p.dead);
    if (!person) return {reason:'Житель недоступен'};
    const expected = expectedChild(s,id);
    const partner = s.colonists.find(p => p.id === person.spouse && p.spouse === id && !p.dead);
    const court = person.court && s.colonists.find(p => p.id === person.court.id && !p.dead);
    if (expected) return {partner,expected,reason:'Семья ждёт ребёнка'};
    if (!partner) return {court,reason:court ? 'Взаимная симпатия · ' + court.name + ' · ' +
      person.court.days + ' из ' + Generations.courtship + ' дней' :
      'Пары складываются за три утра взаимной симпатии. Друзьям помогает время вместе.'};
    const pair = [person,partner];
    const waiting = pair.some(p => s.children?.some(child => child.mentor === p.id ||
      child.parents?.some(q => q.id === p.id)));
    const reason = pair.some(p => p.bondage || p.drafted || p.casualty || away(s,p) || journeyOf(s,p)) ?
      'Оба партнёра должны быть свободны и в лагере' :
      pair.some(p => Generations.yearsOf(p) < 18) || pair.every(p => Generations.yearsOf(p) >= 50) ?
      'Для рождения ребёнка нужен взрослый до 50 лет' :
      Generations.related(person,partner) || bond(s,person,partner) < 4 ? 'Сначала нужно укрепить отношения' :
      waiting || expectedChild(s,partner.id) ? 'Семья уже растит или ждёт ребёнка' :
      pair.some(p => p.sick || p.mood < 50 || p.hunger >= 28) ? 'Обоим нужны здоровье, еда и хорошее настроение' :
      pair.some(p => s.tick < (p.nextWelcome ?? 0)) ? 'Дайте семье освоиться после пополнения' : '';
    if (reason) return {partner,reason};
    const choices = pair.map(p => ({person:p,...household(s,p.id)})).sort((a,b) =>
      b.person.skills[b.job].level - a.person.skills[a.job].level || a.person.id - b.person.id);
    const mentor = choices[0];
    return {partner,mentor:mentor.person,job:mentor.job,reason:mentor.reason};
  }
  function planChild(s,id,otherId) {
    const {partner,mentor,job,reason} = familyPlan(s,id);
    if (reason || partner.id !== otherId) return false;
    const person = s.colonists.find(p => p.id === id);
    const pair = [person,partner].sort((a,b)=>a.id-b.id);
    const due = day(s) + Generations.pregnancy;
    spendFreeStock(s,'food',welcomeCost);
    (s.expecting ??= []).push({...Generations.lineage(pair), due, job, mentor:mentor.id, guardian:mentor.name});
    for (const p of pair) {
      p.nextWelcome = s.tick + 2 * DAY;
      Civ.remember(s,p,'Ожидание ребёнка · день ' + due);
    }
    note(s,person.name + ' и ' + partner.name + ' ждут ребёнка. Срок — день ' + due + '.','good','people', { person: person.id, companion: partner.id });
    return true;
  }
  function childIdentity(s,pos) {
    const world = worldOf(s), registry = world.valley ?? s;
    registry.nextId ??= world.valley ? 1000 : 10;
    const id = registry.nextId++;
    const base = colonist(s.seed, id, pos).name;
    const used = [...s.colonists, ...(s.children ?? [])].some(p => p.name === base);
    return {id,name:used ? base + ' · ' + id : base};
  }
  function welcomeBirths(s) {
    for (const baby of [...s.expecting]) {
      if (day(s) < baby.due) continue;
      const parents = living(s).filter(p => baby.parents.some(q => q.id === p.id));
      const pos = newcomerSpot(s) ?? campGround(s);
      const identity = childIdentity(s,pos);
      const child = {...baby,...identity,bornAt:s.tick,raised:0,pos,from:pos};
      delete child.due;
      s.expecting.splice(s.expecting.indexOf(baby),1);
      if (!parents.some(p => p.id === child.mentor && !p.bondage) ||
          s.children?.some(p => p.mentor === child.mentor)) child.mentor = null;
      prepareChild(s,child);
      (s.children ??= []).push(child);
      const names = baby.parents.map(p=>p.name).join(' и ');
      Civ.remember(s,child,'Рождение · ' + names);
      for (const p of parents) {
        rememberChild(p,child);
        Civ.remember(s,p,'Рождение ребёнка · ' + child.name);
        p.mood = clamp(p.mood + 6);
      }
      note(s,'В семье ' + names + ' родился ребёнок · ' + child.name + '. Со следующего утра нужна порция в день.','good','people', { person: child.id });
    }
    findGuardians(s);
  }
  function familyStatus(s, id) {
    const crew = campCrew(s), teacher = crew.find(p => p.id === id);
    const child = s.children?.find(p => p.id === id);
    const guardian = child && crew.find(p=>p.id === child.mentor && !p.casualty && !p.bondage && !p.drafted);
    const subjects = guardian ? trainedWork.filter(job => guardian.skills[job].level >= 2).map(job => ({
      job, level:guardian.skills[job].level, lessons:job === child.job ? child.lessons ?? 0 : child.lessonBook?.[job] ?? 0
    })).sort((a,b)=>b.level-a.level) : [];
    return {
      subjects,
      guardians: child ? Generations.guardianOptions(crew, s.children, child).filter(p => !expectedChild(s,p.id)) : [],
      successors: teacher && !teacher.bondage && !teacher.casualty && !teacher.drafted ?
        Generations.successors(crew, teacher) : []
    };
  }
  function studyTrade(s,teacherId,childId,job) {
    const child = s.children?.find(p=>p.id === childId);
    if (!child || child.mentor !== teacherId || job === child.job || s.result) return false;
    const subject = familyStatus(s,childId).subjects.find(item=>item.job === job);
    if (!subject) return false;
    // Bank only the old subject. learnedToday is shared across subjects
    // and guardians, so switching never grants an extra lesson.
    (child.lessonBook ??= {})[child.job] = child.lessons ?? 0;
    child.lessons = subject.lessons;
    child.job = job;
    delete child.lessonBook[job];
    Civ.remember(s,child,'Выбор ремесла · ' + workTypes[job].name);
    note(s,child.name + ' учится у ' + child.guardian + ' · ' + workTypes[job].name + '.','story','people', { person: child.id, companion: child.mentor });
    return true;
  }
  function assignGuardian(s, id, childId) {
    const child = s.children?.find(p => p.id === childId);
    const teacher = child && familyStatus(s, childId).guardians.find(p => p.id === id);
    if (!teacher || s.result) return false;
    const old = s.colonists.find(p => p.id === child.mentor);
    if (old) Civ.remember(s, old, 'Передача опеки · ' + child.name + ' → ' + teacher.name);
    if (child.mentor != null && !child.pastGuardians?.includes(child.mentor))
      (child.pastGuardians ??= []).push(child.mentor);
    child.mentor = id;
    child.guardian = teacher.name;
    Civ.remember(s, child, 'Новый опекун · ' + teacher.name);
    Civ.remember(s, teacher, 'Под опекой · ' + child.name);
    note(s, teacher.name + ' принимает опеку. Подопечный · ' + child.name + '.', 'story', 'people', { person: child.id, companion: teacher.id });
    if (s.autoColony && !child.lessons && teacher.skills[child.job].level < 2) {
      const subject = familyStatus(s,child.id).subjects[0];
      if (subject) issue(s,{kind:'studyTrade',person:id,child:child.id,job:subject.job});
    }
    return true;
  }
  function findGuardians(s) {
    const adults = living(s);
    for (const child of s.children ?? []) {
      if (adults.some(p => p.id === child.mentor && !p.bondage)) continue;
      const teacher = familyStatus(s, child.id).guardians[0];
      if (teacher) assignGuardian(s, teacher.id, child.id);
      else if (child.mentor != null) {
        if (!child.pastGuardians?.includes(child.mentor)) (child.pastGuardians ??= []).push(child.mentor);
        child.mentor = null;
        note(s, child.name + ' остался без опекуна. Питание продолжает обеспечивать лагерь.', 'bad', 'people', { person: child.id });
      }
    }
  }
  function handover(s, id, studentId) {
    if (s.result) return false;
    const student = familyStatus(s, id).successors.find(p => p.id === studentId);
    if (!student) return false;
    const teacher = s.colonists.find(p => p.id === id), job = student.job;
    const previous = teacher.inherited?.job === job ? teacher.inherited.teachers ?? [] : [];
    student.inherited = { from:id, job, tick:s.tick, teachers:[...previous,teacher.name] };
    setWorkPriority(s, studentId, job, 1);
    if (workPriority(teacher, job) === 1) setWorkPriority(s, id, job, 2);
    award(s, student, job, 6);
    changeBond(s, teacher, student, 1);
    Civ.remember(s, teacher, 'Передача дела · ' + student.name);
    Civ.remember(s, student, 'Дело наставника · ' + teacher.name + ' · +6 опыта');
    note(s, teacher.name + ' передаёт дело. Преемник · ' + student.name + ' · ' + workTypes[job].name, 'good', 'people', { person: student.id, companion: teacher.id });
    return true;
  }
  function ageResidents(s) {
    const group = living(s);
    for (const person of group) {
      const event = Generations.birthday(person, discovered(s,'medicine'));
      if (event === 'senior') {
        Civ.remember(s, person, '60 лет · старшее поколение');
        note(s, person.name + ' исполняется 60 лет. Можно передать дело ученику.', 'story', 'people', { person: person.id });
      }
      if (event === 'oldAge') person.finalYear = true;
      // Resolve an off-map trip or a carried patient before placing a body.
      if (person.finalYear && !away(s,person) && !journeyOf(s,person) && !person.casualty && !person.task?.carrying) {
        person.hp = 0;
        dieSettler(s, person, group, ['oldAge']);
      } else if (s.autoColony && Generations.yearsOf(person) >= 60) {
        const student = familyStatus(s, person.id).successors[0];
        if (student) issue(s, {kind:'handover', person:person.id, student:student.id});
      }
    }
  }
  function household(s, id) {
    const mentor = campCrew(s).find(p => p.id === id);
    const child = s.children?.find(p => p.mentor === id);
    const population = Generations.places(s);
    const job = mentor && trainedWork.reduce((best, key) =>
      mentor.skills[key].level > mentor.skills[best].level ? key : best, mentor.job);
    const reason = !mentor || mentor.casualty || mentor.drafted || mentor.bondage ? 'Наставник недоступен' :
      s.threats.active ? 'Сначала переживите нападение' :
      population >= populationLimit ? 'Все 100 мест заняты' :
      mentor.skills[job].level < 2 ? 'Нужен навык 2-го уровня' :
      mentor.mood < 50 || mentor.hunger >= 28 ? 'Наставнику нужны еда и хорошее настроение' :
      s.tick < (mentor.nextWelcome ?? 0) ? 'Следующая встреча в день ' + (1 + Math.floor(mentor.nextWelcome / DAY)) :
      freeStock(s, 'food') < welcomeCost + population * 3 ? 'Нужно 6 еды сверх трёх порций на человека' :
      shelters(s) <= population ? 'Нужно свободное место для сна под крышей' : '';
    return { job, reason, child, population: Generations.size(s), season: child ? Generations.growingDays(child) : Generations.childhood };
  }
  function newcomerSpot(s,reserved) {
    const occupied = new Set(reserved);
    for (const seat of colonies(s)) {
      for (const p of campCrew(seat)) occupied.add(p.pos);
      for (const child of seat.children ?? []) occupied.add(child.pos);
    }
    for (const fire of s.fires ?? []) {
      occupied.add(fire.pos);
      for (const near of neighbors(fire.pos)) occupied.add(near);
    }
    return freeStandingPath(s, campGround(s), occupied)?.at(-1);
  }
  function joinHousehold(s, record, pos) {
    const person = colonist(s.seed, record.id, pos);
    const { name, mentor, job, generation, guardian } = record;
    Object.assign(person, { name, job, mentor, generation, bio: (record.raised !== undefined ?
      'Детство прошло в долине. Опекун' : 'Прибыл на обучение. Наставник') + ' · ' + guardian + '.' });
    if (record.raised !== undefined) {
      if (record.parents) person.parents = record.parents;
      if (record.ancestry) person.ancestry = record.ancestry;
      if (record.pastGuardians) person.pastGuardians = record.pastGuardians;
      if (record.bornAt != null) person.bornAt = record.bornAt;
      person.startAge = Generations.adult;
      person.history = record.history ?? [];
      person.appearance = record.appearance ?? person.appearance;
      person.color = record.color ?? person.color;
      person.childhood = { guardian, lessons:record.lessons ?? 0, graduated:s.tick };
      const preference = Generations.preference(record);
      if (preference) person.childhood.preference = preference;
      if (record.playDays) person.childhood.playDays = record.playDays;
      if (record.lessonBook) person.childhood.lessonBook = { ...record.lessonBook, [job]:record.lessons ?? 0 };
    }
    person.skills[job].xp = Generations.startingExperience(record);
    person.work = { [job]: 1 };
    s.colonists.push(person);
    const teacher = living(s).find(p => p.id === mentor);
    if (teacher) changeBond(s, person, teacher, record.raised !== undefined ? 4 : 2);
    if (record.playmate) {
      const friend = living(s).find(p=>p.id === record.playmate.id);
      if (friend && bond(s,person,friend) < 3) changeBond(s,person,friend,3-bond(s,person,friend));
    }
    for (const p of living(s)) if (p !== teacher && record.parents?.some(q => q.id === p.id)) {
      changeBond(s,person,p,4);
      Civ.remember(s,p,'Взросление · ' + name);
    }
    const text = record.raised !== undefined ? 'Взросление · ' : 'Начало обучения · ';
    Civ.remember(s, person, text + workTypes[job].name);
    if (teacher) Civ.remember(s, teacher, text + name);
    note(s, text + name + ' · ' + jobs[job] + '.', 'good', 'people', { person: person.id, companion: mentor });
  }
  function welcomeApprentice(s, id, foster) {
    const { job, reason, child } = household(s, id);
    if (reason || foster && (child || expectedChild(s,id))) return false;
    const pos = newcomerSpot(s);
    if (pos === undefined) return false;
    const mentor = s.colonists.find(c => c.id === id);
    const {id:next,name} = childIdentity(s,pos);
    const record = { id: next, name, job, mentor: id, guardian: mentor.name, generation: 1 };
    spendFreeStock(s, 'food', welcomeCost);
    mentor.nextWelcome = s.tick + 2 * DAY;
    if (foster) {
      const ward = { ...record, ...Generations.lineage([mentor]), raised:0, pos, from:pos,
        appearance:settlerAppearance(s.seed,next), color:mentor.color };
      Civ.remember(s, ward, 'Начало опеки · ' + mentor.name);
      rememberChild(mentor,ward);
      (s.children ??= []).push(ward);
      Civ.remember(s, mentor, 'Под опекой · ' + name);
      note(s, mentor.name + ' берёт под опеку ребёнка. В семье теперь ' + name + '.', 'good', 'people', { person: ward.id, companion: mentor.id });
    } else joinHousehold(s, record, pos);
    return true;
  }
  function prepareChild(s, child) {
    // Older wards only recorded their guardian. Keep that foster connection
    // if the guardian is still identifiable, without changing their age.
    if (!child.parents && child.bornAt == null && child.mentor != null) {
      const guardian = s.colonists.find(p => p.id === child.mentor);
      if (guardian) {
        const family = Generations.lineage([guardian]);
        child.parents = family.parents;
        child.ancestry = family.ancestry;
        child.generation ??= family.generation;
        rememberChild(guardian,child);
      }
    }
    if (!Number.isInteger(child.pos) || !s.tiles[child.pos]) {
      child.pos = child.from = newcomerSpot(s) ?? campPosition(s);
      delete child.outing;
    }
    child.from ??= child.pos;
    child.color ??= s.colonists.find(p => p.id === child.mentor)?.color ?? '#bc8457';
    child.appearance ??= settlerAppearance(s.seed, child.id);
    child.history ??= [];
    child.lessons ??= 0;
  }
  const restingChild = kind => kind === 'sleep' || kind === 'shelter';
  function childSheltered(s,child) {
    const pos = child.outing?.pos ?? child.pos;
    if (indoorTiles(s)[pos]) return true;
    const index = s.children?.indexOf(child) ?? -1;
    return index >= 0 && legacyShelter(s,{pos},campCrew(s).length+index,legacyBeds(s));
  }
  function childAtRest(s, pos) {
    return s.children?.find(child => child.outing?.pos === pos && restingChild(child.outing.kind));
  }
  function childRoute(s, child, kind, teacher, claimed, unsafe, indoors) {
    const home = campGround(s);
    const resting=restingChild(kind) && restArea(s);
    const clear = cell => availableTo(s,cell) && !unsafe.has(cell) && !claimed.has(cell) &&
      !hasObjectOrder(s.tiles[cell]) && !entrances.includes(s.tiles[cell].type);
    const field = paths(s, child.pos);
    const open = cell => clear(cell) && standable(s.tiles[cell],s.tiles) && bareGround(s.tiles[cell]) &&
      !linkedPart(s.tiles[cell]) && !s.tiles[cell].stockpile && (!resting || resting(cell));
    const near = pos => neighbors(pos).filter(open);
    const choices = [];
    if (restingChild(kind)) {
      const beds = indoorSleeping(s).filter(pos => clear(pos) && !bedOwner(s,pos));
      if (kind === 'shelter' && s.guardPlan?.shelter != null)
        choices.push(raidShelterCells(s,s.guardPlan.shelter).filter(pos => open(pos) || beds.includes(pos)));
      choices.push(beds);
      const floor = [];
      for (let p = indoors.indexOf(true); p >= 0; p = indoors.indexOf(true,p+1))
        if (open(p)) floor.push(p);
      choices.push(floor);
    }
    const lesson = kind === 'study' && distance(home,teacher.pos) <= 14 ? near(teacher.pos) : null;
    if (lesson) choices.push(lesson);
    const freeYard = radius => [...localDistances(s,home,radius,true).keys()].filter(p=>open(p) && field[p]>=0);
    let yard = freeYard(4);
    // Mature towns often fill the original courtyard with beds and stores.
    // Keep a short walk to the nearest available block as a fallback.
    const active = kind === 'play' || kind === 'study';
    if (active && !yard.length) yard = freeYard(10);
    if (restingChild(kind) && legacyBeds(s) > campCrew(s).length + s.children.indexOf(child))
      choices.push(yard.filter(p => distance(p,campPosition(s)) <= 3));
    if (active && yard.length) {
      const friend = s.children.find(q=>q !== child && q.outing?.kind === 'play' &&
        (!child.playmate || q.id === child.playmate.id) && yard.some(p=>distance(p,q.outing.pos) === 1));
      if (friend) choices.push(yard.filter(p=>distance(p,friend.outing.pos) === 1));
      choices.push([yard[(Math.floor(s.tick / 8) + child.id) % yard.length]]);
    }
    choices.push(yard);
    for (const cells of choices) {
      if (!cells.length) continue;
      let path = route(field, child.pos, home, cells);
      if (path?.some(pos => unsafe.has(pos))) {
        const detour = paths(s, child.pos, unsafe, undefined, undefined, 40);
        path = route(detour, child.pos, home, cells);
      }
      if (path) {
        const playInstead = kind === 'study' && cells !== lesson;
        return {kind:playInstead ? 'play' : kind, ...(playInstead && {intent:'study'}),
          pos:path.at(-1) ?? child.pos, path, planned:s.tick};
      }
    }
    return {kind:'home',pos:child.pos,path:[],planned:s.tick};
  }
  // A fire can start on the current cell. Only in that case, find a two-step
  // exit beyond the hot perimeter. Never walk onto a flame or into a threat.
  function exitBurningCell(s, child, claimed, unsafe) {
    const danger = rescueHazards(s);
    for (const step of neighbors(child.pos)) {
      if (danger.has(step) || fireAt(s,step) || !standable(s.tiles[step],s.tiles)) continue;
      const end = neighbors(step).find(p => !unsafe.has(p) && !claimed.has(p) && standable(s.tiles[p],s.tiles));
      if (end === undefined) continue;
      child.outing = { kind:'shelter', pos:end, path:[step,end], planned:s.tick };
      walkSteps(s,child,child.outing.path,p => !fireAt(s,p) && !danger.has(p) && standable(s.tiles[p],s.tiles),1);
      claimed.add(end);
      return true;
    }
    return false;
  }
  function stepChildren(s, crew) {
    const indoors = indoorTiles(s), unsafe = new Set(rescueHazards(s));
    for (const fire of s.fires ?? []) for (const pos of [fire.pos, ...neighbors(fire.pos)]) unsafe.add(pos);
    const claimed = new Set();
    for (const p of crew) if (!p.dead) {
      claimed.add(p.pos);
      if (reservesRestSpot(p.task) || p.task?.job === 'hide') claimed.add(p.task.pos);
    }
    for (const child of s.children) {
      prepareChild(s,child);
      if (fireAt(s,child.pos) && exitBurningCell(s,child,claimed,unsafe)) continue;
      const teacher = crew.find(p => p.id === child.mentor && !p.dead && !journeyOf(s,p));
      const danger = s.threats.active || unsafe.has(child.pos) || nearFire(s,child.pos);
      let kind = Generations.routine(child,teacher,s.tick%DAY/DAY,danger,shelterHours(s) || s.weather === 'storm');
      const circle=s.fireside, hour=s.tick%DAY;
      if (!danger && child.lastFireDay===day(s) && hour>=32 && hour<36) kind='sleep';
      if (circle?.pair && hour<32 && !danger && !child.hungry && !Generations.infant(child) &&
          firesideLit(s,circle.pos) && circle.pair.some(id=>child.mentor===id || child.parents?.some(p=>p.id===id)) &&
          circle.pair.every(id=>crew.some(p=>p.id===id && p.task?.fireside===circle.pos && p.task.pos===p.pos))) {
        const places=firesidePlaces(s,circle.pos).filter(p=>!claimed.has(p) && !unsafe.has(p) && bareGround(s.tiles[p]));
        if (places.length && distance(child.pos,circle.pos)<=6) {
          const path=route(paths(s,child.pos,unsafe),child.pos,circle.pos,places);
          if (path && path.length<=Math.floor((32-hour)*.85)) {
            kind='fireside';
            child.outing={kind,pos:path.at(-1) ?? child.pos,path,planned:s.tick};
          }
        }
      }
      let plan = child.outing;
      const tile = s.tiles[plan?.pos];
      const invalid = !tile || hasObjectOrder(tile) || claimed.has(plan.pos) || unsafe.has(plan.pos) ||
        !passable(tile) || sleepFurniture(tile.type) && (!regularBed(tile) || bedOwner(s,plan.pos) || bodyOnBed(s,plan.pos)) ||
        (plan.path.length && (!passable(s.tiles[plan.path[0]]) || unsafe.has(plan.path[0])));
      const lostBed = restingChild(kind) && tile && (regularBed(tile) ?
        !indoors[plan.pos] || !availableTo(s,plan.pos) : !restArea(s)(plan.pos));
      const rethink = !plan || (plan.intent ?? plan.kind) !== kind || invalid || lostBed ||
        plan.intent === 'study' && s.tick-plan.planned >= 4 ||
        kind === 'study' && plan.kind === 'study' && distance(plan.pos,teacher.pos)>1 && s.tick-plan.planned >= 3 ||
        s.tick - plan.planned >= 8 && (!restingChild(kind) || !indoors[plan.pos]);
      if (rethink) plan = child.outing = childRoute(s,child,kind,teacher,claimed,unsafe,indoors);
      claimed.add(plan.pos);
      if (plan.path.length) walkSteps(s,child,plan.path,pos => passable(s.tiles[pos]) && !unsafe.has(pos),.85);
      if (child.pos !== child.from) { child.facing = settlerFacing(child); child.lastMovedAt = s.tick; }
      if (kind==='fireside' && child.pos===plan.pos && child.lastFireDay!==day(s)) {
        child.lastFireDay=day(s);
        Civ.remember(s,child,'Вечер у огня · '+circle.pair.map(id=>crew.find(p=>p.id===id).name).join(' и '));
      }
      if (kind !== 'study' || child.learnedToday || distance(child.pos,teacher.pos)>1 ||
          teacher.hunger>=28 || teacher.mood<40 || teacher.sick || teacher.task?.job==='rest') continue;
      child.learnedToday = true;
      child.lessons += Generations.ageStatus(teacher).senior ? 2 : 1;
      if (child.lessons === 1 || child.lessons === 2 && Generations.ageStatus(teacher).senior)
        Civ.remember(s,child,'Первый урок · ' + workTypes[child.job].name);
    }
    for (const [a,b] of Generations.playTogether(s.children,day(s),distance)) {
      Civ.remember(s,a,'Дружба с детства · ' + b.name);
      Civ.remember(s,b,'Дружба с детства · ' + a.name);
      note(s,a.name + ' и ' + b.name + ' подружились во дворе. Они запомнят эти игры.','good','people', { person: a.id, companion: b.id });
    }
  }
  // The last scheduled meal is later on a freezing night. Put aside
  // exactly one free raw ration at that meal, only if still needed.
  const supperTime = s => day(s)*DAY - (s.weather==='cold' ? 8 : 16);
  function supperReason(s, adult, child, row) {
    if (!child || !adult || child.mentor !== adult.id || adult.dead || away(s,adult) || adult.bondage)
      return 'Опекуна нет рядом';
    if (!row || row.fed) return 'По прогнозу завтрак уже есть';
    if (adult.casualty || adult.sick || adult.hp < 70 || adult.hunger >= 32 || adult.mood < 35 ||
        adult.distress || adult.drafted || adult.task?.job === 'eat') return 'Опекуну нужен свой ужин';
    if (!freeStock(s,'food')) return 'Нужна свободная порция продуктов на складе';
    return null;
  }
  function supperOptions(s, budget = rationForecast(s)) {
    const meal = supperTime(s), dawn = day(s)*DAY;
    if (s.result || s.supperGift || s.tick >= meal || !s.children?.length) return [];
    const rows = budget.schedule.find(row=>row.tick===dawn)?.childMeals ?? [];
    return rows.filter(row=>!row.fed).map(row=>{
      const child = s.children.find(c=>c.id===row.id);
      const adult = s.colonists.find(c=>c.id===child.mentor);
      return {meal,dawn,child:child.id,name:child.name,person:adult?.id,guardian:adult?.name,
        reason:supperReason(s,adult,child,row)};
    });
  }
  function offerSupper(s, {person,child,dawn,cancel}) {
    if (s.result || dawn!==day(s)*DAY || !Number.isSafeInteger(child) || !Number.isSafeInteger(person)) return false;
    if (cancel===true) {
      const gift = s.supperGift;
      if (!gift || gift.packed || gift.person!==person || gift.child!==child || gift.dawn!==dawn) return false;
      delete s.supperGift;
      return true;
    }
    if (cancel!=null && cancel!==false) return false;
    const offer = supperOptions(s).find(row=>row.child===child && row.person===person && !row.reason);
    if (!offer) return false;
    s.supperGift = {person,child,dawn,meal:offer.meal,guardian:offer.guardian,name:offer.name};
    return true;
  }
  function packSupper(s) {
    const gift = s.supperGift;
    if (!gift || gift.packed || gift.meal!==s.tick) return;
    const adult = s.colonists.find(c=>c.id===gift.person);
    const child = s.children?.find(c=>c.id===gift.child);
    const row = mealBudget(s,s.rations,{beforeSupper:true}).schedule.find(meal=>meal.tick===gift.dawn)
      ?.childMeals?.find(c=>c.id===gift.child);
    const reason = supperReason(s,adult,child,row);
    recordWinterHelp(s,'supper',{guardian:gift.guardian,name:gift.name,reason});
    if (reason) {
      note(s,gift.guardian + ' → ' + gift.name + ' · ужин не отложен. ' + reason + '.', 'story','people',{panel:'foodPlan'});
      delete s.supperGift;
      return;
    }
    spendFreeStock(s,'food',1);
    gift.packed = true;
    note(s,adult.name + ' уступает ужин. Завтрак получит ' + child.name + '.', 'story','people',
      {person:adult.id,companion:child.id});
    return adult;
  }
  function setChildFirst(s, id, dawn) {
    if (s.result || dawn !== undefined && dawn !== day(s) * DAY) return false;
    if (id === null) {
      if (s.childFirst == null) return false;
      delete s.childFirst;
      return true;
    }
    if (!Number.isSafeInteger(id) || id === s.childFirst || !s.children ||
        s.children.findIndex(child => child.id === id) <= 0) return false;
    s.childFirst = id;
    return true;
  }
  function childMealQueue(s) {
    const children = [...s.children];
    const selected = children.findIndex(child => child.id === s.childFirst);
    if (selected > 0) children.unshift(...children.splice(selected,1));
    return children;
  }
  function childMealOutcome(s, id) {
    if (s.childMeals?.tick === s.tick) return s.childMeals.outcomes.find(row => row.id === id)?.fed;
  }
  function feedChild(s) {
    if (freeStock(s,'food') >= 1) {
      spendFreeStock(s,'food',1);
      return true;
    }
    for (const items of [s.stacks,s.piles]) {
      const meal = items.find(item => item.key === 'meal' && item.amount - inputReserved(s,item,items === s.stacks) >= 1);
      if (meal) return withdrawCargo(s,items,meal,1) === 1;
    }
    return false;
  }
  function growChildren(s) {
    const queue = childMealQueue(s);
    delete s.childFirst;
    const outcomes = [];
    const gift = s.supperGift;
    delete s.supperGift;
    for (const child of queue) {
      const packed = gift?.packed && gift.dawn===s.tick && gift.child===child.id;
      const fed = packed || feedChild(s);
      outcomes.push({id:child.id, fed, ...(packed ? {from:gift.person} : {})});
      if (packed) {
        Civ.remember(s,child,'Завтрак из рук опекуна · ' + gift.guardian);
        const guardian = s.colonists.find(c=>c.id===gift.person && !c.dead);
        if (guardian) Civ.remember(s,guardian,'Мой ужин на завтрак · ' + child.name);
        note(s,child.name + ' завтракает. Вчера свою порцию уступил опекун · ' + gift.guardian + '.',
          'good','people',{person:child.id,companion:gift.person});
      }
      if (fed) delete child.hungry;
      else {
        if (!child.hungry) note(s, child.name + ' · на рассвете не хватило еды. Взросление приостановлено до следующей порции.', 'bad', 'people', { person: child.id });
        child.hungry = true;
      }
    }
    // Keep family, sleeping and graduation order independent of the meal queue.
    s.childMeals = {tick:s.tick, outcomes};
    for (const child of [...s.children]) {
      delete child.learnedToday;
      prepareChild(s,child);
      if (child.hungry) continue;
      const goal = Generations.growingDays(child);
      child.raised = Math.min(goal, child.raised + 1);
      if (child.raised < goal || s.threats.active) continue;
      const pos = standable(s.tiles[child.pos], s.tiles) && !nearFire(s,child.pos) &&
        !campCrew(s).some(p => p.pos === child.pos) && !s.children.some(p => p !== child && p.pos === child.pos) ?
        child.pos : newcomerSpot(s);
      if (pos === undefined) continue;
      joinHousehold(s, child, pos);
      s.children.splice(s.children.indexOf(child), 1);
    }
  }
  function exchangeExperience(s, a, b) {
    if (bond(s, a, b) < 3) return;
    for (const [teacher, student] of [[a, b], [b, a]]) {
      if (s.tick < (student.lessonAt ?? 0) || student.hunger >= 28 || teacher.mood < 50) continue;
      const gap = job => workPriority(student, job) ? teacher.skills[job].level - student.skills[job].level : 0;
      const job = trainedWork.reduce((best, key) => gap(key) > gap(best) ? key : best, teacher.job);
      if (gap(job) <= 0) continue;
      student.lessonAt = s.tick + DAY;
      const points = (discovered(s, 'guilds') ? 6 : 3) + (Generations.ageStatus(teacher).senior ? 2 : 0);
      award(s, student, job, points);
      const text = workTypes[job].name + ' · +' + points + ' опыта';
      Civ.remember(s, student, 'Урок от ' + teacher.name + ' · ' + text);
      Civ.remember(s, teacher, 'Урок для ' + student.name + ' · ' + workTypes[job].name);
      note(s, teacher.name + ' делится опытом. ' + student.name + ' · ' + text, 'good', 'people', { person: student.id, companion: teacher.id });
    }
  }
  function nearbyBonds(s, c, group) {
    const scores = group.filter(other => other !== c && distance(c.pos, other.pos) <= 2).map(other => bond(s, c, other));
    return { friend: scores.some(score => score >= 3), tension: scores.some(score => score <= -3), company: scores.length > 0 };
  }
  // A single multi-cell object contributes once. Floors, clutter and plants still
  // count on their own cells. Looking through a closed room wall is not allowed.
  const beauty = {
    grass:0, path:0, water:2, pond:3, fishing:2, spring:5, bridge:1, platform:0, rock:0, boulder:-1,
    ironVein:0, copperVein:1, tree:2, stump:-2, berries:2, wildHerbs:3, reeds:1,
    ruins:-4, clearedRuin:-1, wreck:-4, damagedHut:-5, oldMill:-2, clearedMill:-1,
    hut:2, pantry:0, infirmary:2, beacon:3, plot:1, field:1, herbs:2,
    wall:0, stoneWall:0, ironWall:1, blockWall:2, door:1, fence:0, fenceGate:0, barricade:-2,
    floor:1, stoneFloor:1, tileFloor:2, roof:0, sleepSpot:-1, bed:3, hospitalBed:2, table:3, bench:1,
    smelter:-4, hearth:2, stove:3, heater:1, cooler:1, generator:-3, battery:0, powerStation:-2, pen:0, kitchen:1, butcherTable:-4, shelf:2, lamp:4, stonecutter:-3,
    gearBench:-1, researchBench:2, dryingRack:-1, cistern:1, grave:-2, latrine:-2, bathroom:2, privacyScreen:1, washstand:2
  };
  for (const [type, spec] of Object.entries(builds)) spec.beauty = beauty[type] ?? 0;
  const wildlifeBeauty = { rabbit:1, deer:3, goat:1, boar:0, wolf:-2, raider:-3 };
  for (const [kind, value] of Object.entries(wildlifeBeauty)) species[kind].beauty = value;
  function cargoBeauty(s, item, stored = false) {
    if (stored && s.tiles[buildingAnchor(s, item.pos)]?.type === 'shelf') return 0;
    return item.beauty ?? (isBody(item.key) ? -12 : isCarcass(item.key) ? -6 : stored ? -1 : -2);
  }
  function objectBeauty(tile) {
    return tile?.beauty ?? (berryBush(tile) ? beauty.berries : builds[tile?.type]?.beauty ?? beauty[tile?.type] ?? 0);
  }
  // A room is one contiguous interior. A roof over a path is shelter, but
  // doesn't merge houses. A door remains a boundary while someone crosses it.
  function roomReport(s, pos, visible = vision(s)?.visible) {
    if (!s.tiles[pos] || visible && !visible[pos]) return null;
    const inside = enclosedTiles(s);
    if (!inside[pos]) return null;
    const covered = indoorTiles(s), cells = new Set([pos]), furniture = new Set();
    const counts = {}, patches = [];
    let free = 0, roof = 0, decor = 0, soil = 0, storage = false;
    let beds=0, clinic=false, custody=false;
    for (const cell of cells) {
      if (visible && !visible[cell]) return { partial:true };
      const tile = s.tiles[cell], root = partBuilt(tile) ? buildingAnchor(s, cell) : cell;
      if (visible && !visible[root]) return { partial:true };
      if (!furniture.has(root)) {
        const object = s.tiles[root];
        furniture.add(root);
        counts[object.type] = (counts[object.type] ?? 0) + 1;
        if (sleepFurniture(object.type)) {
          if (regularBed(object)) beds++;
          if (medicalBed(object)) clinic=true;
          if (object.forPrisoners) custody=true;
        }
        decor += objectBeauty(object);
      }
      if (tile.floor && !floors.includes(tile.type)) decor += beauty[tile.floorKind ?? 'floor'] ?? 0;
      if (bareGround(tile) || floors.includes(tile.type)) free++;
      if (tile.stockpile) storage = true;
      if (covered[cell]) roof++;
      if (s.grime?.[cell]) {
        patches.push(cell);
        soil += s.grime[cell].amount;
      }
      for (const near of neighbors(cell)) if (inside[near]) cells.add(near);
    }
    for (const colony of colonies(s)) {
      for (const item of colony.piles) if (cells.has(item.pos)) decor += cargoBeauty(s,item);
      for (const item of colony.stacks) if (cells.has(item.pos)) decor += cargoBeauty(s,item,true);
    }
    const roles = [];
    if (clinic) roles.push('Лазарет');
    if (custody) roles.push('Для пленников');
    if (counts.latrine || counts.bathroom) roles.push('Уборная');
    if (beds) roles.push(beds === 1 ? 'Спальня' : 'Общая спальня');
    if (counts.table) roles.push('Столовая');
    if (counts.kitchen || counts.butcherTable || counts.dryingRack) roles.push('Кухня');
    if (counts.researchBench) roles.push('Кабинет');
    if (counts.gearBench || counts.stonecutter || counts.smelter) roles.push('Мастерская');
    if (!roles.length && (storage || counts.shelf)) roles.push('Склад');
    if (!roles.length) roles.push('Комната');
    const area = cells.size;
    const cleanliness = clamp(100 - Math.ceil(180 * soil / area));
    const space = clamp(Math.round(100 * free / Math.max(6, area * .55, beds * 4)));
    const appeal = clamp(Math.round(30 + 32 * decor / area));
    // Keep a clean, spacious, furnished starter room attainable. A crowded
    // bunkhouse or a missing roof can't be completely offset by adding lamps.
    const comfort = clean => Math.round((.40 * clean + .30 * space + .30 * appeal) * roof / area *
      (.55 + .45 * Math.min(clean,space,appeal) / 100));
    const score = comfort(cleanliness);
    const grade = score >= 85 ? 4 : score >= 68 ? 3 : score >= 45 ? 2 : score >= 25 ? 1 : 0;
    const label = ['Уныло','Неуютно','Обычно','Уютно','Превосходно'][grade];
    const hint = !roof ? 'Комната без крыши. В дождь пол и вещи промокнут.' :
      roof < area ? 'Закройте просветы в крыше.' :
      cleanliness < 100 && cleanliness <= Math.min(space,appeal) ? 'Уберите грязь с пола.' :
      space < 100 && space <= appeal ? 'Освободите место или расширьте комнату.' :
      appeal < 100 ? 'Постелите пол, поставьте светильник или уберите припасы на полку.' :
      soil ? 'Уберите грязь с пола.' : 'Здесь хватает места, чисто и красиво.';
    return { cells, roles, area, free, roof, cleanliness, patches, decor, score, label, hint,
      cleanScore: comfort(100),
      research: counts.researchBench ? 1 - (100 - cleanliness) / 400 : 1,
      recovery: clinic ? 1 - (100 - cleanliness) / 250 : 1,
      sleep: beds ? [-6,-3,0,3,6][grade] - (beds > 1 ? 1 : 0) : null,
      meal: counts.table ? [-4,-2,0,2,4][grade] : null };
  }
  // Reuse a report only within one decision. A delivery or a sweep can
  // change the same room before the next settler acts on this tick.
  function roomPreference(s,kind) {
    const values = new Map();
    return pos => {
      if (!values.has(pos)) {
        const room = roomReport(s,pos,null);
        if (!room) return 0;
        // A better room can justify up to six extra steps.
        for (const cell of room.cells) values.set(cell,room[kind] ?? 0);
      }
      return values.get(pos);
    };
  }
  function hygieneRate(s,pos,kind) {
    return s.grime && Object.keys(s.grime).length ? roomReport(s,pos,null)?.[kind] ?? 1 : 1;
  }
  function rememberRoom(s,c,kind,pos) {
    const room = roomReport(s,pos,null);
    if (room?.[kind] == null) return;
    const duration = kind === 'sleep' ? DAY : DAY / 2;
    (c.roomThoughts ??= {})[kind] = { label:room.label, mood:room[kind], until:s.tick + duration };
  }
  function roomMood(s,c,at = s.tick) {
    const thoughts = c.roomThoughts;
    if (!thoughts) return 0;
    let rate = 0;
    for (const kind of ['sleep','meal']) {
      const t = thoughts[kind];
      if (t && at < t.until) rate += t.mood / (kind === 'sleep' ? DAY : DAY / 2);
    }
    return rate;
  }

  // Only dirty cells need storage. All settlements read the same physical
  // stains. When ownership changes the new occupant takes over housekeeping.
  const reliefStain=kind=>kind==='urine' || kind==='feces';
  const softSoil=tile=>!tile.floor && (tile.type==='grass' || tile.type==='stump');
  function leaveGrime(s,pos,kind,amount) {
    const tile = s.tiles[pos];
    if (!bareGround(tile) && !floors.includes(tile.type)) return;
    if (!reliefStain(kind) && kind !== 'vomit' && !tile.floor && !indoorTiles(s)[pos]) return;
    const dirt = (s.grime ??= {})[pos] ??= { kind, amount:0, owner:colonyId(s) };
    // A puddle soaking in must never erase an older, solid mess.
    if (kind!=='mud' && kind!=='urine' && dirt.kind!=='vomit' && dirt.kind!=='feces') dirt.kind=kind;
    else if (kind==='mud' && dirt.kind==='urine') dirt.kind='mud';
    if (reliefStain(dirt.kind) && dirt.kind===kind) dirt.since=s.tick;
    else if (!reliefStain(dirt.kind)) delete dirt.since;
    dirt.amount = Math.min(3, dirt.amount + amount);
  }
  function absorbable(s,pos) {
    return softSoil(s.tiles[pos]) && !indoorTiles(s)[pos];
  }
  function weatherGrime(s) {
    const rain=rainy(s) && s.tick%8===0;
    // Runs before per-colony caches exist. Only check roofs on rain or expiry.
    let cover;
    for (const [pos,dirt] of Object.entries(s.grime)) {
      let expires=false;
      if (reliefStain(dirt.kind) && softSoil(s.tiles[pos])) {
        dirt.since ??= s.tick;
        expires=s.tick-dirt.since>=(dirt.kind==='urine'?4:2*DAY);
      }
      if ((!rain && !expires) || (cover ??= indoorTiles(s))[pos]) continue;
      if (expires || --dirt.amount<=0) delete s.grime[pos];
    }
  }
  function trackMud(s,c,next) {
    const from = s.tiles[c.pos], to = s.tiles[next];
    if (from.type === 'door' && to.floor && indoorTiles(s)[next] && c.wetDoor === c.pos) {
      leaveGrime(s,next,'mud',1);
      c.cleanBootsUntil = s.tick + 12;
    }
    if (rainy(s) && to.type === 'door' && !from.floor && !indoorTiles(s)[c.pos] && s.tick >= (c.cleanBootsUntil ?? 0)) c.wetDoor = next;
    else delete c.wetDoor;
  }
  const ownsGrime = (s,pos) => !!s.grime?.[pos] && (ownerOf(s,pos) ?? s.grime[pos].owner) === colonyId(s);
  function washstandSites(s,pos,planning = false) {
    const close = neighbors(pos);
    const reaches = close.filter(cell => (!planning || !hasObjectOrder(s.tiles[cell])) &&
      (bareGround(s.tiles[cell]) || floors.includes(s.tiles[cell].type)));
    return [...new Set([...close, ...reaches.flatMap(neighbors)])].filter(cell => cell !== pos);
  }
  function kitchenSafety(s,pos,cook) {
    const cells=buildingCells(s,pos);
    const dirty=outsideBuilding(cells).filter(p=>s.grime?.[p]);
    const soil=dirty.reduce((sum,p)=>sum+s.grime[p].amount,0);
    const sink=cells.some(cell=>washstandSites(s,cell).some(p=>s.tiles[p].type==='washstand' &&
      availableTo(s,p) && !hasObjectOrder(s.tiles[p])));
    const hands=!!cook && !sink && cook.hygiene<35;
    const input=cook?.task?.input;
    const old=!!(input && !input.virtual && input.source==null && cook.carry && cargoCondition(s,cook.carry,cook.pos)?.percent<=15);
    const risk=Math.min(35,Math.min(18,soil*4)+(hands?16:0)+(old?10:0));
    const reasons=[];
    if (soil) reasons.push('грязь у плиты');
    if (hands) reasons.push('немытые руки');
    if (old) reasons.push('несвежие продукты');
    return {dirty,sink,hands,old,risk,cause:reasons.join(', ')};
  }
  function tasteBowl(s,c,bowl) {
    if (c.queasy || s.tick<(c.lastVomit?.tick ?? -DAY)+DAY) return;
    let cause=bowl.badMeals?.[0];
    if (!cause && (bowl.wear ?? 0)>=cargoLife('meal')*.9 && valleySample(s.seed,c.id,s.tick)<.08)
      cause='несвежее блюдо';
    if (cause) c.queasy={due:s.tick+2,cause};
  }
  function stomachUpset(s,c,crew) {
    const episode=c.queasy;
    if (!episode || s.tick<episode.due) return false;
    if (s.tick-episode.due>12) { delete c.queasy; return false; }
    if (c.drafted || c.defense || guardingThreat(s) ||
        committed(c) || ['rescue','firefight','engage','retreat','guard','hide','toilet'].includes(c.task?.job)) return false;
    delete c.queasy;
    const pos=[c.pos,...neighbors(c.pos)].find(p=>(bareGround(s.tiles[p]) || floors.includes(s.tiles[p].type)) &&
      !fireAt(s,p) && availableTo(s,p));
    if (pos!=null) leaveGrime(s,pos,'vomit',2);
    c.lastVomit={tick:s.tick,cause:episode.cause};
    c.hunger=clamp(c.hunger+12);
    c.energy=clamp(c.energy-6);
    c.mood=clamp(c.mood-5);
    c.hygiene=clamp(c.hygiene-8);
    if (!c.sick) { c.sick=6; c.ailment='poisoning'; }
    for (const other of crew) if (other!==c && !other.casualty && distance(other.pos,c.pos)<=2 &&
        s.tick>=(other.disgustAt ?? -DAY)+DAY) {
      other.mood=clamp(other.mood-(Life.habit(s,other)==='picky'?4:1));
      other.disgustAt=s.tick;
    }
    note(s,c.name+' · Пищевое отравление. Причина — '+episode.cause+'.'+(pos!=null?' Нужна уборка.':''),
      'bad','people',{person:c.id,pos});
    return true;
  }
  function toiletStatus(s,pos) {
    const tile=s.tiles[pos];
    if (!tile || !Life.toilets.includes(tile.type) || !availableTo(s,pos)) return null;
    const close=neighbors(pos), plumbing=tile.type==='bathroom';
    const sink=plumbing || washstandSites(s,pos).some(cell=>s.tiles[cell].type==='washstand' &&
      availableTo(s,cell) && !hasObjectOrder(s.tiles[cell]));
    const dirt=close.reduce((sum,cell)=>sum+(s.grime?.[cell]?.amount ?? 0),0);
    const occupant=s.colonists.find(c=>!c.dead && c.task?.job==='toilet' && c.task.pos===pos);
    return {pos,privacy:true,plumbing,sink,dirt,occupant:occupant?.name};
  }
  function conveniences(s) {
    const live=runtime.get(s);
    if (live?.toilets) return live.toilets;
    const cells=Life.toilets.flatMap(type=>[...tilePositions(s,type)]).filter(pos=>!hasObjectOrder(s.tiles[pos]) && !fireAt(s,pos));
    if (live) live.toilets=cells;
    return cells;
  }
  function sanitationReport(s) {
    const rooms=conveniences(s).map(pos=>toiletStatus(s,pos));
    const crew=campCrew(s);
    return {total:rooms.length,private:rooms.length,washed:rooms.filter(r=>r.sink).length,busy:rooms.filter(r=>r.occupant).length,
      waiting:crew.filter(c=>Math.max(c.urgency ?? 0,c.bowels ?? 0)>=80 && !c.casualty && c.task?.job!=='toilet').length,
      dirty:crew.filter(c=>c.hygiene<35).length};
  }
  function relieve(c) {
    if (c.bowels>=75) {
      c.bowels=0;
      // Both needs can be met on one visit when both are due.
      if (c.urgency>=75) c.urgency=0;
      return 'feces';
    }
    c.urgency=0;
    return 'urine';
  }
  function fieldStain(s,pos,kind,amount) {
    const options=[pos,...neighbors(pos)].filter(p=>availableTo(s,p) && !fireAt(s,p) &&
      (bareGround(s.tiles[p]) || floors.includes(s.tiles[p].type)));
    const spot=options.find(p=>!s.grime?.[p]) ?? options[0];
    if (spot==null) return;
    const tile=s.tiles[spot], smooth=['tileFloor','stoneFloor'].includes(tile.floorKind ?? tile.type);
    leaveGrime(s,spot,kind,smooth?Math.min(amount,kind==='urine'?1:2):amount);
  }
  function outdoorPrivacy(s,pos) {
    return neighbors(pos).some(cell=>s.tiles[cell].type==='tree' ||
      s.tiles[cell].type==='privacyScreen' && availableTo(s,cell) && !hasObjectOrder(s.tiles[cell]));
  }
  function toiletTask(s,c,previous) {
    const urgency=Math.max(c.urgency,c.bowels ?? 0);
    if (!(urgency>=75) || c.hunger>=48 || c.casualty || c.recovery==='requested' || s.threats.active) return null;
    const habit=Life.habit(s,c), picky=habit==='picky', shy=picky || habit==='shy';
    let best,score=Infinity;
    for (const pos of conveniences(s)) {
      if (!(previous[pos]>=0)) continue;
      const info=toiletStatus(s,pos);
      if (info.occupant) continue;
      const cost=previous.steps[pos]+info.dirt*(picky?12:2)-(info.sink?3:0);
      if (cost < score) { best=info; score=cost; }
    }
    if (best && (urgency>=94 || !picky || !best.dirt)) {
      return {job:'toilet',pos:best.pos,path:route(previous,c.pos,best.pos,false),work:0};
    }
    // Let others finish while the resident continues ordinary work.
    if (urgency < 96 && !(habit==='shy' && urgency>=85 && !conveniences(s).length)) return null;
    const roof=indoorTiles(s), taken=new Set(campCrew(s).filter(p=>p!==c).map(p=>p.task?.job==='toilet'?p.task.pos:p.pos));
    let outside, value=Infinity;
    for (const [pos,steps] of localDistances(s,c.pos,4,true)) {
      if (roof[pos] || taken.has(pos) || !bareGround(s.tiles[pos]) || hasObjectOrder(s.tiles[pos]) || s.tiles[pos].floor || s.tiles[pos].stockpile ||
          foodHazards(s).has(pos) ||
          !availableTo(s,pos) || !(previous[pos]>=0) || fireAt(s,pos)) continue;
      const penalty=steps+(distance(pos,campPosition(s))<3?6:0)-(outdoorPrivacy(s,pos)?(shy?6:2):0);
      if (penalty<value && previous.steps[pos]<=4 &&
          !route(previous,c.pos,pos,false)?.some(p=>foodHazards(s).has(p))) { outside=pos; value=penalty; }
    }
    if (outside===undefined) {
      if (urgency>=100) {
        const waste=relieve(c);
        c.hygiene=clamp(c.hygiene-12); c.mood=clamp(c.mood-4);
        c.lastRelief={tick:s.tick,kind:'Не нашлось места',waste,washed:false,mood:-4,accident:true};
        fieldStain(s,c.pos,waste,2);
        note(s,c.name+' не успевает в уборную '+(waste==='urine'?'по-маленькому':'по-большому')+'. Настроение −4.','bad','people',{person:c.id,pos:c.pos});
      }
      return null;
    }
    return {job:'toilet',pos:outside,outdoors:true,path:route(previous,c.pos,outside,false),work:0};
  }
  function toiletWork(s,c,task) {
    const {pos,outdoors,path}=task, tile=s.tiles[pos];
    if (fireAt(s,pos) || hasObjectOrder(tile) || !availableTo(s,pos) ||
        (outdoors ? !bareGround(tile) || indoorTiles(s)[pos] : !Life.toilets.includes(tile.type)) ||
        path.length && !passable(s.tiles[path[0]])) { c.task=null; return; }
    if (path.length) { walkSteps(s,c,path); return; }
    if (c.pos!==pos) { c.task=null; return; }
    const habit=Life.habit(s,c), info=toiletStatus(s,pos);
    if (++task.work < (info?.plumbing || outdoors ? 1 : 2)+(habit==='reader'?2:0)) return;
    const waste=relieve(c);
    if (habit==='reader') c.recreation=clamp(relaxation(c)+10);
    if (habit==='tidy') {
      const dirt=neighbors(pos).find(cell=>ownsGrime(s,cell));
      if (dirt!==undefined) delete s.grime[dirt];
    } else if (outdoors || (!info?.plumbing && (!info?.sink || habit==='messy'))) {
      fieldStain(s,pos,waste,habit==='messy'?3:waste==='feces'?2:1);
    }
    const privateUse=info?.privacy || outdoors && outdoorPrivacy(s,pos);
    const washed=info?.sink || outdoors && nearWater(s,pos);
    c.hygiene=clamp(c.hygiene+(washed?50:info?10:-12));
    const bothered=habit==='shy'||habit==='picky';
    const mood=(privateUse?2:bothered?-6:habit==='hardy'?0:-1) + (washed?2:0) -
      (info?.dirt && (habit==='tidy'||habit==='picky')?4:0);
    c.mood=clamp(c.mood+mood);
    c.lastRelief={tick:s.tick,waste,kind:outdoors?'На природе':privateUse?'В уединении':'Без уединения',washed:!!washed,mood,outdoors:!!outdoors};
    c.task=null;
  }
  function dailyNeeds(s,c) {
    const needs=Life.needs(s,c);
    c.habit ??= needs.key;
    c.urgency=clamp(needs.bladder+(needs.key==='thirsty'?2.8:2));
    c.bowels=clamp(needs.bowels+1);
    const urgency=Math.max(c.urgency,c.bowels);
    c.hygiene=clamp(needs.hygiene-(needs.key==='messy' ? .55 : .32));
    // Legacy huts already bundled sleeping and shelter. Their occupants also
    // have a basic wash area until the player installs a separate latrine.
    if (urgency>=75 && !conveniences(s).length) {
      const live=runtime.get(s);
      const spaces=live.hutSpaces ??= legacyBeds(s);
      if (spaces && s.colonists.indexOf(c)<spaces && !c.casualty && !away(s,c)) {
        c.hygiene=clamp(c.hygiene+24);
        c.lastRelief={tick:s.tick,waste:relieve(c),kind:'При хижине',washed:true,mood:0};
      } else if (urgency>=85 && !indoorTiles(s)[c.pos] && !c.casualty && !away(s,c) &&
          !c.drafted && !committed(c) && !guardingThreat(s) &&
          (c.task || needs.key!=='shy' || outdoorPrivacy(s,c.pos)) &&
          !['rest','recover','convalesce','toilet','rescue','firefight','retreat','engage','guard','hide','eat'].includes(c.task?.job)) {
        // A field break fits in the current half-hour. Avoid walking back
        // and forth across a building site that has no facilities yet.
        const water=nearWater(s,c.pos);
        const secluded=outdoorPrivacy(s,c.pos);
        const mood=!secluded && ['shy','picky'].includes(needs.key) ? -3 : 0;
        const waste=relieve(c);
        if (needs.key!=='tidy') fieldStain(s,c.pos,waste,needs.key==='messy'?3:waste==='feces'?2:1);
        c.hygiene=clamp(c.hygiene+(water?25:-5)); c.mood=clamp(c.mood+mood);
        c.lastRelief={tick:s.tick,waste,kind:'На природе',washed:water,mood,outdoors:true,quick:true};
      }
    }
    if (c.hygiene<35) c.mood=clamp(c.mood-(needs.key==='tidy' ? .09 : .025));
    if (Math.max(c.urgency,c.bowels)>=100 && c.task?.job!=='toilet') {
      const bedside=c.casualty || c.task?.job==='convalesce' && c.pos===c.task.pos;
      if (bedside || c.drafted || away(s,c) || c.task?.manual) {
        const helper=bedside && campCrew(s).find(p=>p!==c && !p.casualty && workPriority(p,'heal') && distance(p.pos,c.pos)<=5);
        c.hygiene=clamp(c.hygiene+(helper?20:-8));
        c.lastRelief={tick:s.tick,waste:relieve(c),kind:helper?'Помогает '+helper.name:bedside?'У постели':'На привале',washed:!!helper,mood:0};
      } else if (c.task?.job!=='rest') c.mood=clamp(c.mood-.08);
    }
  }
  function prioritizeCleaning(s,pos,urgent) {
    if (!Number.isInteger(pos) || !s.tiles[pos] || typeof urgent !== 'boolean') return false;
    const visible = s.world ? null : vision(s)?.visible;
    if (visible && !visible[pos]) return false;
    const room = roomReport(s,pos,visible);
    if (room?.partial && !ownsGrime(s,pos)) return false;
    let changed = false;
    for (const cell of room?.patches ?? [pos]) if (ownsGrime(s,cell) && !!s.grime[cell].urgent !== urgent) {
      s.grime[cell].urgent = urgent;
      changed = true;
    }
    return changed;
  }

  // Surveying the map and updating a settler's mood use the same neighbourhood
  // and scoring rules. A survey indexes mobile objects once for the current tick.
  function visitBeautySources(s, add) {
    for (const colony of colonies(s)) {
      for (const item of colony.piles ?? []) add(item.pos, 0, cargoBeauty(s, item));
      for (const item of colony.stacks ?? []) add(item.pos, 0, cargoBeauty(s, item, true));
    }
    for (const a of s.animals) if (onMapAnimal(a)) add(a.pos, a.beauty ?? species[a.kind]?.beauty ?? 0, 0);
  }
  function beautySurvey(s) {
    const visible = vision(s)?.visible;
    const sources = new Map();
    visitBeautySources(s, (pos, decor, clutter) => {
      if (visible && !visible[pos]) return;
      const value = sources.get(pos) ?? { decor:0, clutter:0 };
      value.decor += decor;
      value.clutter += clutter;
      sources.set(pos, value);
    });
    function read(pos, details = false) {
      if (!s.tiles[pos] || visible && !visible[pos]) return null;
      return surroundings(s, pos, sources, visible, details);
    }
    return { read };
  }
  function surroundings(s, pos, sources, visible, details = false) {
    // At most thirteen cells in a two-step diamond. Keep the queue itself as
    // the visited list, including solid boundary tiles but never looking through them.
    const queue = [pos], objects = [], cells = details ? [] : null;
    let decor = 0, clutter = 0, partial = false;
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i], tile = s.tiles[cell];
      const root = partBuilt(tile) ? buildingAnchor(s, cell) : cell;
      const extra = sources?.get(cell);
      let value = extra?.decor ?? 0;
      const mess = (extra?.clutter ?? 0) - (fireAt(s, cell) ? 10 : 0) - 3 * (s.grime?.[cell]?.amount ?? 0);
      if (visible && !visible[root]) partial = true;
      else if (!objects.includes(root)) {
        value += objectBeauty(s.tiles[root]);
        objects.push(root);
      }
      if (tile.floor && !floors.includes(tile.type)) value += beauty[tile.floorKind ?? 'floor'] ?? 0;
      decor += value;
      clutter += mess;
      if (details) cells.push({ pos:cell, value:value+mess });
      if (distance(pos, cell) >= 2 || cell !== pos && (sealsRoom(tile) || tile.type === 'rock')) continue;
      for (const next of neighbors(cell)) {
        if (visible && !visible[next]) partial = true;
        else if (!queue.includes(next)) queue.push(next);
      }
    }
    if (!sources) visitBeautySources(s, (cell, value, mess) => {
      if (queue.includes(cell)) { decor += value; clutter += mess; }
    });
    const score = decor + clutter;
    const result = { decor, clutter, score, mood:clamp(score, -16, 16) * .015 };
    return details ? { ...result, cells, partial } : result;
  }

  const pastimes = { talk:'Беседует', walk:'Гуляет', explore:'Исследует окрестности', view:'Любуется видом', breather:'Делает передышку',
    support:'Поддерживает друга', confide:'Делится переживаниями', remembrance:'Вспоминает близкого человека',
    bedtime:'Укладывает ребёнка', quiet:'Срыв · уединение', restless:'Срыв · беспокойная прогулка' };
  const relaxation = c => c.recreation ?? 78;
  // A direct order belongs to its task, never to the worker's permanent priorities.
  const controllable = (s,c) => !c.dead && !c.casualty && !journeyOf(s,c) && !crisis(c.task);
  const committed = c => c.task?.manual || crisis(c.task);
  const crisis = t => t?.job === 'leisure' && (t.kind === 'quiet' || t.kind === 'restless');
  const breakSafe = (s, c) => !c.dead && !c.casualty && !c.drafted && !c.defense && !c.carry &&
    c.patrol === undefined && !journeyOf(s, c) && !c.recovery && c.hp >= 32 && c.hunger < 46 && c.energy >= 24;
  const leisureDanger = (s, pos) => fireAt(s, pos) ||
    s.animals.some(a => activeHostile(a) && distance(a.pos, pos) <= 3);
  const unsafeOuting = s => shelterHours(s) || s.weather === 'storm' || s.tick % DAY >= 37 || s.tick % DAY < 5;
  function canPlanLeisure(s, c) {
    return !s.result && breakSafe(s, c) && !away(s, c) && !guardingThreat(s) &&
      !['guard', 'engage', 'hide', 'retreat', 'firefight', 'rescue', 'recover', 'heal', 'capture',
        'eat', 'lead', 'patrol', 'convalesce', 'rest', 'shelter', 'leisure'].includes(c.task?.job);
  }
  function planLeisure(s, id, kind) {
    const c = campCrew(s).find(p => p.id === id);
    if (!c || s.result) return false;
    if (kind === null && c.leisurePlan) {
      if (c.task?.inviting) c.task = null;
      delete c.leisurePlan;
      delete c.waitUntil;
      return true;
    }
    if (!canPlanLeisure(s, c) || !['talk', 'view', 'walk', 'explore'].includes(kind)) return false;
    if (kind === 'talk' && !campCrew(s).some(p => p !== c)) return false;
    delete c.waitUntil;
    c.leisurePlan = kind;
    return true;
  }
  function timeOff(s, c, kind, path, duration, partner) {
    const pos = path.at(-1) ?? c.pos;
    const task = { job:'leisure', kind, pos, path, work:0, duration, until:s.tick + path.length * 3 + duration + 5 };
    if (partner) { task.partner = partner.id; task.withName = partner.name; }
    return task;
  }

  const remembranceWindow = 3*DAY, recoveryBudget = 24, remembranceDuration = 4;
  const freshLoss = (s,c) => c.grief && s.tick < c.grief.tick + remembranceWindow ? c.grief : null;
  const mourners = (s,id) => living(s).filter(c => !c.bondage && freshLoss(s,c)?.id === id && !c.grief.visit);
  const memorialMood = loss => Math.min(8,recoveryBudget - (loss.comfort ?? 0));
  function sharedMemory(c, other, partner) {
    const childhood = c.childhood?.preference;
    if (childhood?.kind === 'friend' && childhood.id === other.id) return 'Вместе играли в детстве';
    if (c.inherited?.from === other.id) return 'Дело наставника · ' + workTypes[c.inherited.job].name;
    if (other.inherited?.from === c.id) return 'Передача дела · ' + workTypes[other.inherited.job].name;
    const memory = c.memory?.partner === other.id ? c.memory : other.memory?.partner === c.id ? other.memory : null;
    if (memory?.topic) return 'Последняя беседа · ' + memory.topic;
    return partner ? 'Совместная жизнь' : 'Дружба в лагере';
  }
  function rememberLoss(s, deceased, group) {
    releaseSupportPartner(s,deceased);
    // The mood shock applies to the original group. A friend on a trip can
    // still remember the loss and come to the grave after returning home.
    const affected = new Set(group);
    for (const c of s.colonists) {
      if (c.dead || c === deceased) continue;
      const partner = c.spouse === deceased.id && deceased.spouse === c.id;
      const close = partner || bond(s,c,deceased) >= 3;
      // Retain the single-death penalty while capping a cluster of losses
      // in any rolling day. Grief itself adds no recurring mood drain.
      if (affected.has(c)) {
        const recent = (c.recentLosses ?? []).filter(entry=>s.tick-entry.tick < DAY);
        const shock = Math.min(close ? 27 : 19,27-recent.reduce((sum,e)=>sum+e.amount,0));
        if (shock > 0) {
          recent.push({tick:s.tick,amount:shock});
          c.mood = clamp(c.mood-shock);
        }
        c.recentLosses = recent;
      }
      if (!close) continue;
      if (!partner) Civ.remember(s,c,'Утрата друга · ' + deceased.name);
      const prior = freshLoss(s,c);
      if (prior) {
        prior.count++;
        if (prior.partner || !partner || prior.visit) continue;
      }
      c.grief = {id:deceased.id,name:deceased.name,tick:s.tick,partner,story:sharedMemory(c,deceased,partner),
        count:prior?.count ?? 1, comfort:prior?.comfort ?? 0};
    }
  }

  // Both visits preempt only routine work. The departure timer keeps running
  // on the way and while talking or spending time by the grave.
  const supportDuration = 3, supportEffort = 4, supportRange = 8;
  const supportChores = new Set(['build','wood','farm','sow','forage','research','haul','herbs','mine',
    'mineRock','mineCopper','mineIron','clearPlants','clean']);
  const supportMood = (score,loss) => Math.min(score >= 5 ? 20 : 16,
    loss && !loss.comfort ? recoveryBudget - (loss.visit?.mood ?? 0) : 20);
  const supportWait = (s,c) => Math.max(0, (c.lastSupport?.tick ?? -DAY) + DAY - s.tick);
  const supportTask = c => c?.task?.job === 'leisure' && c.task.visit;
  function visitBlock(s, c, {helper=false, active=false, memorial=false} = {}) {
    if (c.dead || c.bondage || away(s,c) || journeyOf(s,c)) return 'Нет возможности прийти в лагерь';
    if (c.casualty || c.recovery || c.hp < (helper ? 55 : 36) || helper && c.sick) return 'Сначала нужно лечение';
    if (c.drafted || c.defense || c.patrol !== undefined || guardingThreat(s)) return 'Сначала нужно закончить оборону';
    if (c.hunger >= 28) return 'Сначала нужно поесть';
    if (c.energy < 24 + (helper ? (supportDuration - (active ? c.task.work : 0)) * supportEffort : 0))
      return 'Мало сил для разговора';
    if (helper && c.mood < 40) return 'Настроение ниже 40';
    if (!memorial && supportWait(s,c)) return 'Нужен перерыв после поддержки';
    if (c.carry) return 'Сначала нужно отнести груз';
    if (active || !c.task) return '';
    const t = c.task;
    if (t.partner !== undefined) return 'Уже идёт беседа';
    if (crisis(t)) return helper || memorial ? 'Сначала нужно прийти в себя' : t.path.length ? 'Дождитесь остановки во время срыва' : '';
    if (t.manual || t.input || t.kind === 'remembrance' || t.emergencyGather || s.tiles[t.pos]?.urgent || s.grime?.[t.pos]?.urgent ||
        !(supportChores.has(t.job) || t.job === 'leisure' && !t.returning)) return 'Нельзя прервать текущее дело';
    return '';
  }
  function visitGround(s) {
    const { blocked } = workZones(s), indoors = unsafeOuting(s) ? indoorTiles(s) : null;
    return pos => standable(s.tiles[pos],s.tiles) && availableTo(s,pos) && !blocked.has(pos) &&
      (!indoors || indoors[pos]) && !nearFire(s,pos) && !leisureDanger(s,pos);
  }
  // Never walk over furniture to take a shortcut. Look for an unoccupied
  // adjacent cell even when the nearest side of the destination is blocked.
  function visitPath(s, target, walker, safe, range) {
    if (distance(target,walker.pos) > range+1 || !safe(walker.pos)) return;
    const previous = new Map([[walker.pos,null]]), queue = [walker.pos];
    for (let i=0, depth=0; depth<=range; depth++) {
      const end = queue.length;
      for (; i<end; i++) {
        const cell = queue[i], tile = s.tiles[cell];
        if (distance(cell,target) === 1 && !tile.order && !entrances.includes(tile.type) &&
            !workCellTaken(s,walker,cell)) {
          const path = [];
          for (let p=cell; p!==walker.pos; p=previous.get(p)) path.push(p);
          return path.reverse();
        }
        for (const p of neighbors(cell)) if (p!==target && !previous.has(p) && safe(p)) {
          previous.set(p,cell);
          queue.push(p);
        }
      }
    }
  }
  function visitTime(s, walker, path, duration) {
    const speed = tempo(s,'move') * movementFactor(walker);
    let credit = movementCredit(walker,path[0]);
    if (speed <= 1) return duration + Math.max(0,Math.ceil((path.length-credit-1e-10)/speed));
    // visitGround only allows unit-cost steps. At higher speeds walkSteps
    // still spends a separate tick entering a doorway and another exiting it.
    let ticks = duration, from = walker.pos, spare = 0;
    for (const pos of path) {
      const door = entrances.includes(s.tiles[from].type) || entrances.includes(s.tiles[pos].type);
      if (door || !spare) {
        const slots = Math.floor(speed + credit + 1e-10);
        credit = Math.max(0,speed + credit - slots);
        spare = door ? 0 : slots - 1;
        ticks++;
      } else spare--;
      from = pos;
    }
    return ticks;
  }
  function visitTask(s,walker,kind,offer,duration,partner) {
    const task = timeOff(s,walker,kind,offer.path,duration,partner);
    // A slow walker can need more than the standard three ticks per cell.
    task.until = Math.max(task.until,s.tick + offer.eta + 5);
    return task;
  }
  function visitBlocked(s, walker, t, safe) {
    return !safe(walker.pos) || s.tiles[t.pos]?.order || workCellTaken(s,walker,t.pos) ||
      t.path.some((pos,i) => distance(i ? t.path[i-1] : walker.pos,pos) !== 1 || !safe(pos));
  }
  const remembranceTask = c => c.task?.job === 'leisure' && c.task.kind === 'remembrance';
  function localGrave(s, deceased) {
    const pos = deceased?.body?.grave, tile = s.tiles[pos];
    if (tile?.type === 'grave' && tile.buried === deceased.id && availableTo(s,pos)) return pos;
  }
  function remembrance(s,c) {
    if (!s.colonists.includes(c)) return null;
    const loss = freshLoss(s,c);
    if (!loss || c.dead || c.bondage || s.result) return null;
    const status = {loss,remaining:loss.tick+remembranceWindow-s.tick,duration:remembranceDuration,
      mood:memorialMood(loss)};
    const deceased = s.colonists.find(p => p.dead && p.id === loss.id);
    if (!deceased?.body) return {...status,reason:'Место погребения находится за пределами лагеря'};
    if (deceased.body.grave === undefined) {
      status.body = bodyKey(deceased);
      status.order = deceased.body.order;
      if (!bodyLocation(s,status.body)) status.reason = 'Тело не найдено';
      return status;
    }
    status.grave = localGrave(s,deceased);
    if (status.grave === undefined) return {...status,reason:'Могила недоступна этому лагерю'};
    if (loss.visit) return status;
    if (remembranceTask(c) && c.task.deceased === loss.id) {
      status.active = {steps:c.task.path.length,work:c.task.work};
      return status;
    }
    status.reason = visitBlock(s,c,{memorial:true});
    if (status.reason) return status;
    const safe = visitGround(s);
    if (safe(status.grave)) status.path = visitPath(s,status.grave,c,safe,16);
    if (!status.path) status.reason = unsafeOuting(s) ? 'Дождитесь светлого времени и хорошей погоды' :
      'Нужны свободное место рядом и безопасный путь до 16 шагов';
    else {
      status.eta = visitTime(s,c,status.path,remembranceDuration);
      const risk = departureStatus(s,c);
      if (risk && status.eta > risk.remaining) status.reason = 'Не успеет до ухода';
      else if (status.eta >= status.remaining) status.reason = 'На дорогу и прощание уже не хватит времени';
    }
    return status;
  }
  function orderRemembrance(s,id,deceased,cancel=false) {
    const person = campCrew(s).find(p=>p.id === id);
    if (!person || typeof cancel !== 'boolean') return false;
    if (cancel) {
      if (!remembranceTask(person) || person.task.deceased !== deceased) return false;
      person.task = null;
      return true;
    }
    const offer = remembrance(s,person);
    if (!offer?.path || offer.reason || offer.loss.id !== deceased) return false;
    const t = visitTask(s,person,'remembrance',offer,remembranceDuration);
    person.task = {...t,workCell:t.pos,deceased,withName:offer.loss.name};
    return true;
  }
  function remembranceWork(s,c,t) {
    const loss = freshLoss(s,c);
    const deceased = s.colonists.find(p=>p.dead && p.id === t.deceased);
    const grave = localGrave(s,deceased), safe = visitGround(s);
    if (!loss || loss.id !== t.deceased || loss.visit || grave === undefined || !safe(grave) ||
        s.tick >= t.until || visitBlock(s,c,{memorial:true,active:true}) || visitBlocked(s,c,t,safe)) {
      c.task = null;
      return;
    }
    if (t.path.length) { walkSteps(s,c,t.path,safe); return; }
    if (c.pos !== t.pos || distance(c.pos,grave) !== 1) { c.task = null; return; }
    if (++t.work < remembranceDuration) return;
    const mood = Math.min(memorialMood(loss),100-c.mood);
    loss.visit = {tick:s.tick,mood};
    c.mood = clamp(c.mood+mood);
    c.memory = {kind:'remembrance',topic:'У могилы',name:loss.name,mood,pos:c.pos,tick:s.tick};
    c.nextLeisure = Math.max(c.nextLeisure ?? 0,s.tick+9);
    c.task = null;
    Civ.remember(s,c,'Прощание · ' + loss.name + '. ' + loss.story + '.');
    // Keep an individual record, but publish only the first visit per grave.
    const body = deceased.body;
    body.visits = (body.visits ?? 0) + 1;
    if (body.visits === 1) {
      Civ.remember(s,deceased,'Первый визит к могиле · ' + c.name);
      note(s,c.name + ' проводит время у могилы. В памяти · ' + loss.name + '. ' + loss.story + '.',
        'story','people',{person:c.id,companion:deceased.id});
    }
  }
  function supportChoice(s, person, friend, safe) {
    const score = bond(s,person,friend);
    const choice = { id:friend.id, name:friend.name, energy:friend.energy, score, mood:supportMood(score,freshLoss(s,person)) };
    choice.reason = visitBlock(s,friend,{helper:true});
    if (choice.reason) return choice;
    const path = visitPath(s,person.pos,friend,safe,supportRange);
    if (!path) choice.reason = 'Нет безопасного пути в пределах ' + supportRange + ' шагов';
    else {
      choice.path = path;
      choice.eta = visitTime(s,friend,path,supportDuration);
      const risk = departureStatus(s,person);
      if (risk && choice.eta > risk.remaining) choice.reason = 'Не успеет до ухода';
    }
    return choice;
  }
  function friendSupport(s, c, only) {
    if (s.result || !s.colonists.includes(c) || c.dead || c.bondage || c.casualty || away(s,c) || journeyOf(s,c)) return null;
    const effort = supportDuration * supportEffort;
    const status = { choices:[], effort, duration:supportDuration };
    if (supportTask(c)) {
      const partner = campCrew(s).find(p => p.id === c.task.partner);
      const [person,friend] = c.task.kind === 'support' ? [partner,c] : [c,partner];
      if (supportTask(partner) && partner.task.partner === c.id) status.active = {
        person:person.id, friend:friend.id, name:friend.name, recipient:person.name, work:friend.task.work,
        steps:friend.task.path.length, mood:supportMood(bond(s,person,friend),freshLoss(s,person))
      };
      else status.reason = 'Встреча прервалась';
      return status;
    }
    if (supportWait(s,c)) return { ...status, recent:c.lastSupport, remaining:supportWait(s,c) };
    const loss = freshLoss(s,c);
    if (c.mood >= (loss && !loss.comfort ? 40 : 27) && !crisis(c.task)) return null;
    status.reason = visitBlock(s,c);
    if (status.reason) return status;
    const trusted = living(s).filter(p => p !== c && (only === undefined || p.id === only) && bond(s,c,p) >= 3);
    if (!trusted.length) return { ...status, reason:'Нужна дружба от +3. Беседы укрепляют отношения.' };
    const safe = visitGround(s);
    if (!safe(c.pos) || entrances.includes(s.tiles[c.pos].type)) {
      status.reason = unsafeOuting(s) ? 'Сейчас можно встретиться только под крышей' : 'Здесь небезопасно. Нужна свободная клетка';
      return status;
    }
    status.choices = trusted.map(friend => supportChoice(s,c,friend,safe)).sort((a,b) =>
      Number(!!a.reason) - Number(!!b.reason) || a.eta-b.eta || b.score-a.score || b.energy-a.energy || a.id-b.id);
    return status;
  }
  function orderSupport(s, personId, friendId, cancel = false) {
    const crew = campCrew(s), person = crew.find(p=>p.id === personId), friend = crew.find(p=>p.id === friendId);
    if (!person || !friend || friend === person || typeof cancel !== 'boolean') return false;
    if (cancel) {
      if (!supportTask(person) || person.task.partner !== friendId || !supportTask(friend) ||
          friend.task.kind !== 'support' || friend.task.partner !== personId) return false;
      stopSupport(s,person,friend);
      return true;
    }
    const choice = friendSupport(s,person,friendId)?.choices[0];
    if (!choice || choice.reason) return false;
    const original = crisis(person.task) ? person.task : null;
    friend.task = visitTask(s,friend,'support',choice,supportDuration,person);
    person.task = timeOff(s,person,original?.kind ?? 'confide',[],supportDuration,friend);
    if (original) person.task.interrupted = original;
    for (const c of [person,friend]) {
      c.task.visit = true;
      c.task.workCell = c.task.pos;
    }
    return true;
  }
  function stopSupport(s, person, friend, reason) {
    for (const c of [person,friend]) if (supportTask(c)) c.task = c.task.interrupted ?? null;
    if (reason && person && friend) note(s,person.name + ' и ' + friend.name +
      ' прерывают встречу. ' + reason + '.', 'bad','people',{person:person.id,companion:friend.id});
  }
  function releaseSupportPartner(s, leaving) {
    // Death or relocation can happen after the partner has already acted.
    // Release that half of the meeting before the next save or command.
    for (const c of s.colonists) if (supportTask(c) && c.task.partner === leaving.id)
      c.task = c.task.interrupted ?? null;
  }
  function supportWork(s, c, t) {
    const other = campCrew(s).find(p => p.id === t.partner);
    const [person,friend] = t.kind === 'support' ? [other,c] : [c,other];
    if (!supportTask(other) || other.task.partner !== c.id) {
      c.task = t.interrupted ?? null;
      if (other) note(s,person.name + ' и ' + friend.name + ' прерывают встречу из-за других дел.',
        'story','people',{person:person.id,companion:friend.id});
      return;
    }
    if (c !== friend) return; // Only the helper advances the shared clock.
    const safe = visitGround(s), score = bond(s,person,friend);
    const reason = visitBlock(s,person,{active:true}) || visitBlock(s,friend,{helper:true,active:true}) ||
      (score < 3 ? 'Утрачено доверие' : s.tick >= t.until ? 'Не удалось встретиться вовремя' :
        person.pos !== person.task.pos || !safe(person.pos) || visitBlocked(s,friend,t,safe) ?
          'Место встречи недоступно' : '');
    if (reason) { stopSupport(s,person,friend,reason); return; }
    if (t.path.length) { walkSteps(s,friend,t.path,safe); return; }
    if (friend.pos !== t.pos || distance(person.pos,friend.pos) !== 1) {
      stopSupport(s,person,friend,'Не удалось подойти рядом');
      return;
    }
    friend.energy -= supportEffort;
    person.task.work = ++t.work;
    if (t.work < supportDuration) return;
    const loss = freshLoss(s,person), mood = supportMood(score,loss), effort = supportDuration * supportEffort;
    person.mood = clamp(person.mood + mood);
    person.composedUntil = Math.max(person.composedUntil ?? 0,s.tick + DAY/2);
    delete person.strain;
    delete person.distress;
    person.lastSupport = { tick:s.tick, name:friend.name, partner:friend.id, mood };
    friend.lastSupport = { tick:s.tick, name:person.name, partner:person.id, effort };
    person.memory = { ...person.lastSupport, kind:'support', topic:'Поддержка друга', pos:person.pos };
    if (loss && !loss.comfort) {
      loss.comfort = mood;
      person.memory.topic = 'Вспоминали вместе · ' + loss.name;
    }
    friend.task = person.task = null;
    for (const participant of [person,friend]) participant.nextLeisure = Math.max(participant.nextLeisure ?? 0,s.tick+9);
    changeBond(s,person,friend,1);
    Civ.remember(s,person,'Поддержка в трудную минуту · ' + friend.name + ' · настроение +' + mood);
    Civ.remember(s,friend,'Помощь другу · ' + person.name + ' · силы −' + effort);
    note(s,friend.name + ' находит время выслушать друга. ' + person.name + ' · настроение +' + mood +
      '. ' + friend.name + ' · силы −' + effort + '.', 'good','people',{person:person.id,companion:friend.id});
  }
  // A meeting uses the hearth without changing the thermostat. A reservation
  // is not a fire: spend fuel only after both people have actually arrived.
  const firesideLit = (s,pos) => s.tiles[pos]?.type==='hearth' && s.tiles[pos].firesideUntil>s.tick;
  function closeEvening(s) {
    const event=s.fireside;
    if (!event) return;
    for (const c of s.colonists) if (c.task?.fireside===event.pos) c.task=null;
    if (s.tiles[event.pos]) delete s.tiles[event.pos].firesideUntil;
    delete event.pair;
    delete event.together;
  }
  function setFireside(s,pos,enabled) {
    if (typeof enabled!=='boolean' || !Number.isInteger(pos) || s.tiles[pos]?.type!=='hearth' ||
        !availableTo(s,pos) || (s.fireside?.pos===pos)===enabled || s.tiles[pos].order==='dismantle') return false;
    closeEvening(s);
    s.fireside=enabled ? {pos} : null;
    return true;
  }
  function firesidePlaces(s,pos) {
    const covered=rainy(s) || s.weather==='cold' ? indoorTiles(s) : null;
    return neighbors(pos).filter(p=>{
      const tile=s.tiles[p];
      return (bareGround(tile) || tile.type==='bench') && !tile.stockpile && !hasObjectOrder(tile) &&
        availableTo(s,p) && !nearFire(s,p) && !leisureDanger(s,p) && (!covered || covered[p]);
    });
  }
  function firesideBlock(s,pos) {
    const tile=s.tiles[pos];
    if (tile?.type!=='hearth' || !availableTo(s,pos) || hasObjectOrder(tile)) return 'Очаг недоступен.';
    if (Climate.fireMode(tile)==='off') return 'Включите слабый или сильный огонь.';
    if (guardingThreat(s) || s.fires?.length || leisureDanger(s,pos)) return 'Встреча отложена из-за опасности.';
    if ((rainy(s) || s.weather==='cold') && !indoorTiles(s)[pos]) return 'В непогоду нужен очаг под крышей.';
    if (!firesideLit(s,pos) && !Climate.isLit(tile) && freeStock(s,'wood')<1) return 'Нет свободной древесины.';
    if (firesidePlaces(s,pos).length<2) return 'Освободите две клетки рядом с очагом.';
    return '';
  }
  function firesideStatus(s,pos) {
    const event=s.fireside, enabled=event?.pos===pos, reason=firesideBlock(s,pos);
    if (reason) return reason;
    if (!enabled) return event ? 'Здесь можно собираться вместо прежнего очага.' : 'Нужны два места рядом, для ребёнка ещё одно.';
    if (event.pair) return event.pair.map(id=>s.colonists.find(c=>c.id===id)?.name).join(' и ')+
      (firesideLit(s,pos)?' у огня.':' идут к огню.');
    if (event.date===day(s)) return event.completed?'Сегодня уже собирались.':'Сегодня встреча прервалась.';
    if (s.tick%DAY<24 || s.tick%DAY>28) return 'Следующая встреча в 18:00.';
    if (s.stock.food<campCrew(s).length) return 'Сначала нужны запасы на ужин.';
    return 'До 20:00 ждём двух свободных жителей поблизости.';
  }
  function planEvening(s,crew) {
    const hour=s.tick%DAY;
    if (hour===24 && s.autoColony && s.fireside===undefined && freeStock(s,'wood')>=12) {
      const pos=tilePositions(s,'hearth').find(p=>!firesideBlock(s,p));
      if (pos!=null) issue(s,{kind:'fireside',pos,enabled:true});
    }
    const event=s.fireside;
    if (!event) return;
    const {pos}=event;
    if (s.tiles[pos]?.type!=='hearth' || !availableTo(s,pos)) {
      closeEvening(s);
      delete s.fireside;
      return;
    }
    if (event.pair) {
      if (hour<24 || hour>32 || firesideBlock(s,pos) ||
          !event.pair.every(id=>crew.some(c=>c.id===id && c.task?.fireside===pos))) closeEvening(s);
      return;
    }
    if (hour<24 || hour>28 || s.lastEvening===day(s) || s.stock.food<crew.length ||
        crew.some(c=>c.casualty || c.hunger>=48) || firesideBlock(s,pos)) return;
    const free=crew.filter(c=>canPlanLeisure(s,c) && !committed(c) && !c.bondage && !c.leisurePlan &&
      !c.sick && c.energy>=36 && c.hunger<28 && !tired(c) && !sleepHours(s,c) &&
      distance(c.pos,pos)<=6 && (!c.task || c.task.job==='research' ||
        c.task.score!=null && !c.task.work && !s.tiles[c.task.pos]?.urgent &&
        ['wood','clean','mine'].includes(c.task.job)));
    if (free.length<2) return;
    const spots=firesidePlaces(s,pos).filter(p=>!crew.some(c=>!free.includes(c) && (c.pos===p || c.task?.pos===p)));
    if (spots.length<2) return;
    const pairs=[];
    for (const a of free) for (const b of free) if (a.id<b.id && bond(s,a,b)>-3) {
      const family=a.spouse===b.id || Generations.related(a,b);
      const score=(family?24:0)+bond(s,a,b)-distance(a.pos,pos)-distance(b.pos,pos)-
        (a.lastFireDay===day(s)-1?8:0)-(b.lastFireDay===day(s)-1?8:0);
      pairs.push({a,b,family,score});
    }
    const routes=new Map();
    const seat=(c,except)=>{
      if (!routes.has(c)) routes.set(c,paths(s,c.pos,rescueHazards(s)));
      const path=route(routes.get(c),c.pos,pos,spots.filter(p=>p!==except && !workCellTaken(s,c,p)));
      return path && path.length<=Math.min(6,30-hour) && !path.some(p=>nearFire(s,p) || leisureDanger(s,p)) ? path : null;
    };
    for (const {a,b,family} of pairs.sort((a,b)=>b.score-a.score)) {
      const first=seat(a);
      if (!first) continue;
      const second=seat(b,first.at(-1) ?? a.pos);
      if (!second) continue;
      Object.assign(event,{pair:[a.id,b.id],date:day(s),together:0,completed:false});
      s.lastEvening=day(s);
      for (const [c,other,path] of [[a,b,first],[b,a,second]]) {
        c.task={...timeOff(s,c,'talk',path,2,other),fireside:pos,
          topic:family?'Семейный вечер у огня':bond(s,a,b)>=3?'Вечер с другом':'Знакомство у огня'};
      }
      return;
    }
  }
  function meetAtFire(s,c,t) {
    if (!breakSafe(s,c) || !s.fireside?.pair || s.fireside.pos!==t.fireside ||
        leisureDanger(s,c.pos) || !firesidePlaces(s,t.fireside).includes(t.pos)) { c.task=null; return; }
    if (!t.path.length) { if (c.pos!==t.pos) c.task=null; return; }
    if (!passable(s.tiles[t.path[0]]) || t.path.some(p=>nearFire(s,p) || leisureDanger(s,p))) { c.task=null; return; }
    walkSteps(s,c,t.path);
  }
  function tuckIn(s,c,task) {
    const child=s.children?.find(p=>p.id===task.child);
    if (!child || child.outing?.kind!=='sleep' || child.outing.pos!==task.bed || s.tick>=task.until ||
        !breakSafe(s,c) || guardingThreat(s) || s.fires?.length || leisureDanger(s,c.pos) ||
        task.path.some(p=>!passable(s.tiles[p]) || leisureDanger(s,p))) { c.task=null; return; }
    if (task.path.length) { walkSteps(s,c,task.path); return; }
    if (child.pos!==task.bed || !outsideBuilding(buildingCells(s,task.bed)).includes(c.pos)) return;
    c.mood=clamp(c.mood+2);
    Civ.remember(s,child,'Сказка на ночь · '+c.name);
    note(s,c.name+' укладывает спать ребёнка · '+child.name+'. Настроение +2.','good','people',
      {person:c.id,companion:child.id,pos:child.pos});
    c.task=null;
  }
  function bedtime(s,people) {
    for (const child of s.children ?? []) {
      const bed=child.outing?.pos;
      if (child.lastFireDay!==day(s) || child.outing?.kind!=='sleep' || !regularBed(s.tiles[bed]) ||
          child.outing.path.length>3 || !indoorTiles(s)[bed]) continue;
      const parent=people.find(c=>c.task?.fireside!=null && (child.mentor===c.id || child.parents?.some(p=>p.id===c.id)) &&
        c.shift!=='watch' && !tired(c) && breakSafe(s,c));
      if (!parent) continue;
      const seats=outsideBuilding(buildingCells(s,bed)).filter(p=>bareGround(s.tiles[p]) && !workCellTaken(s,parent,p) &&
        !hasObjectOrder(s.tiles[p]) && !leisureDanger(s,p) && availableTo(s,p));
      const blocked=new Set(rescueHazards(s));
      blocked.add(bed);
      const path=route(paths(s,parent.pos,blocked),parent.pos,bed,seats);
      if (path && path.length<=6) parent.task={...timeOff(s,parent,'bedtime',path,1),
        child:child.id,bed,until:s.tick+8,withName:child.name};
    }
  }
  function finishEvening(s,crew) {
    const event=s.fireside;
    if (!event?.pair) return;
    const {pos}=event, people=event.pair.map(id=>crew.find(c=>c.id===id));
    if (s.tick%DAY===32 && event.completed && people.every(c=>c?.task?.fireside===pos) && !firesideBlock(s,pos))
      bedtime(s,people);
    if (s.tick%DAY>=32 || people.some(c=>c?.task?.fireside!==pos || !breakSafe(s,c)) || firesideBlock(s,pos)) {
      closeEvening(s);
      return;
    }
    if (!people.every(c=>c.pos===c.task.pos && c.pos===c.from && !c.task.path.length)) return;
    const [a,b]=people, tile=s.tiles[pos];
    if (!event.together) {
      if (!Climate.isLit(tile)) spendFreeStock(s,'wood',1);
      tile.firesideUntil=s.tick+33-s.tick%DAY;
    }
    if (++event.together!==2) return;
    event.completed=true;
    changeBond(s,a,b,1);
    for (const [c,friend] of [[a,b],[b,a]]) {
      c.lastFireDay=day(s);
      c.mood=clamp(c.mood+5);
      c.recreation=clamp(relaxation(c)+30);
      c.memory={kind:'talk',tick:s.tick,pos,partner:friend.id,name:friend.name,mood:5,topic:c.task.topic};
      c.nextLeisure=s.tick+9;
      Civ.remember(s,c,c.task.topic+' · '+friend.name);
    }
    note(s,a.task.topic+' · '+a.name+' и '+b.name+'. Настроение +5, отношения +1.','good','people',
      {person:a.id,companion:b.id,pos});
  }
  function startConversation(s, c, previous, nearby, requested, help) {
    const candidates = nearby.filter(p => p !== c && breakSafe(s, p) && distance(c.pos, p.pos) <= 6 &&
      (!help || crisis(p.task) && bond(s, c, p) >= 3) &&
      standable(s.tiles[p.pos], s.tiles) && !leisureDanger(s, p.pos) &&
      (crisis(p.task) && !p.task.path.length && p.task.partner === undefined ||
        !p.task && (!p.leisurePlan || p.leisurePlan === 'talk') ||
        p.task?.job === 'leisure' && p.task.kind === 'view' && !p.task.path.length) &&
      (requested || bond(s, c, p) > -3));
    const affinity = p => (crisis(p.task) ? 20 : p.leisurePlan === 'talk' ? 10 : 0) + bond(s, c, p) +
      (Generations.enjoys(c,'talk',p) ? 3 : 0) + (p.trait === 'social' ? 2 : 0) -
      (c.memory?.partner === p.id ? 4 : 0) - distance(c.pos, p.pos);
    candidates.sort((a, b) => affinity(b) - affinity(a));
    for (const other of candidates) {
      const spots = neighbors(other.pos).filter(pos => standable(s.tiles[pos], s.tiles) && !s.tiles[pos].order &&
        !workCellTaken(s, c, pos) && !leisureDanger(s, pos));
      const path = route(previous, c.pos, other.pos, spots);
      if (!path || path.length > 6 || path.some(cell => leisureDanger(s, cell))) continue;
      const helping = crisis(other.task);
      const kind = helping ? 'support' : 'talk';
      if (helping) {
        other.task.partner = c.id;
        other.task.withName = c.name;
      } else {
        other.task = timeOff(s, other, kind, [], 3, c);
        other.task.until += path.length * 3;
        delete other.leisurePlan;
      }
      const task = timeOff(s, c, kind, path, helping ? 2 : 3, other);
      const topic = helping ? 'Дружеская поддержка' : bond(s, c, other) < 0 ? 'Примирение' :
        [c, other].some(p => p.memory?.kind === 'explore') ? 'Рассказ о разведке' :
        s.weather === 'cold' ? 'Планы на оттепель' : c.mood < 35 || other.mood < 35 ? 'Разговор по душам' :
        bond(s, c, other) >= 3 ? 'Воспоминания друзей' : 'Знакомство';
      task.topic = other.task.topic = topic;
      return task;
    }
  }

  // Evaluate a few nearby scenic spots, or choose a direction whose far edge
  // has not yet been seen. The walk itself reveals terrain via normal vision.
  function outing(s, c, previous, kind) {
    const forced = kind === 'restless' || kind === 'quiet';
    const explore = kind === 'explore', quiet = kind === 'quiet';
    const radius = explore ? 10 : kind === 'view' || quiet ? 3 : 5;
    const closed = unsafeOuting(s);
    const indoors = closed || rainy(s) ? indoorTiles(s) : null;
    const sight = explore && vision(s);
    let best, bestScore = -Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = Math.abs(dy) - radius; dx <= radius - Math.abs(dy); dx++) {
        const pos = c.pos + dx + dy * W, tile = s.tiles[pos];
        if (!tile || previous[pos] < 0 || previous.steps[pos] > radius || distance(c.pos, pos) > radius ||
            !standable(tile, s.tiles) || tile.order || entrances.includes(tile.type) || !availableTo(s, pos) ||
            workCellTaken(s, c, pos) || closed && !indoors[pos] && pos !== c.pos || leisureDanger(s, pos)) continue;
        const steps = previous.steps[pos];
        const novel = sight && !(sight.explored[Math.floor(pos / 6)] & 1 << (pos % 6));
        let score = (explore ? steps * 2 + (novel ? 12 : 0) : (kind === 'view' || quiet ? -steps : steps)) +
          (indoors?.[pos] ? 7 : 0) + (c.memory?.pos === pos ? -6 : 0) +
          ((pos * 17 + c.id * 31 + s.tick * 7) % 23) / 10;
        if (kind === 'view' || quiet) score += surroundings(s, pos).score * .55;
        if (quiet && campCrew(s).some(p => p !== c && distance(pos, p.pos) < 2)) score -= 4;
        if (score <= bestScore) continue;
        const path = route(previous, c.pos, pos, false);
        if (!path || path.some(cell => leisureDanger(s, cell) || closed && !indoors[cell])) continue;
        bestScore = score;
        best = path;
      }
    }
    const task = timeOff(s, c, kind, best ?? [], forced ? 6 : explore ? 2 : 3);
    if (explore && best?.length) task.trail = [c.pos, ...best.slice(0, -1)].reverse();
    return task;
  }
  function chooseLeisure(s, c, workTask, previous, nearby) {
    if (!breakSafe(s, c) || leisureDanger(s, c.pos) ||
        ['capture','equip','heal','stripBody','collectBody'].includes(workTask?.job) ||
        workTask?.job === 'clean' && s.grime[workTask.pos].urgent) return null;
    // On large maps an alert can last several days before the danger arrives.
    // Take turns between jobs, without leaving the work site or delaying food.
    const urgent = s.tiles[workTask?.pos]?.urgent;
    if (!urgent && !c.leisurePlan && relaxation(c) < 15 && c.hunger < 20 && s.tick >= (c.nextLeisure ?? 0) &&
        s.stock.food >= nearby.length && !nearby.some(p => p.task?.kind === 'breather') &&
        !nearFire(s,c.pos) && standable(s.tiles[c.pos],s.tiles) && (!unsafeOuting(s) || indoorTiles(s)[c.pos])) {
      return timeOff(s,c,'breather',[],2);
    }
    if (guardingThreat(s) || urgent) return null;
    const requested = c.leisurePlan, low = relaxation(c) <= 28 || c.mood < 32;
    const busy = workTask && (workTask.job === 'build' || workPriority(c, workType(workTask.job)) === 1 ||
      s.stock.food < nearby.length * 3);
    const help = nearby.some(p => crisis(p.task) && p.task.partner === undefined && distance(c.pos, p.pos) <= 6 && bond(s, c, p) >= 3);
    const invitation = nearby.some(p => p !== c && p.leisurePlan === 'talk' && (!p.task || p.task.inviting) && distance(p.pos,c.pos) <= 6);
    if ((requested === 'walk' || requested === 'explore') && unsafeOuting(s)) return null;
    if (!requested && !help && !invitation &&
        (s.tick < (c.nextLeisure ?? 0) || unsafeOuting(s) ||
        (workTask ? !low || busy && c.mood >= 32 : relaxation(c) >= 64))) return null;
    const wantsWalk = Generations.enjoys(c,'walk') && c.memory?.kind !== 'walk' && !rainy(s);
    const likesCompany = !wantsWalk && (c.trait === 'social' || c.memory?.kind !== 'talk');
    if (help || invitation || requested === 'talk' || !requested && likesCompany) {
      const conversation = startConversation(s, c, previous, nearby, requested === 'talk', help);
      if (conversation) { delete c.leisurePlan; return conversation; }
    }
    if (requested === 'talk') {
      // Hold the invitation while the others finish their current chores.
      if ((c.waitUntil ?? 0) <= s.tick && nearby.some(p => p !== c && distance(p.pos,c.pos) <= 6)) {
        c.waitUntil = s.tick + 12;
        const seat = timeOff(s, c, 'view', [], 4);
        seat.inviting = true;
        return seat;
      }
      return null;
    }
    if ((help || invitation) && !requested) return null;
    const calm = c.trait === 'calm' || c.trait === 'careful';
    const kinds = calm ? ['view', 'walk', 'explore'] : ['walk', 'explore', 'view'];
    const index = kinds.indexOf(c.memory?.kind);
    let kind = requested ?? (wantsWalk ? 'walk' : kinds[(index + 1) % kinds.length]);
    if (!requested && rainy(s) && c.trait !== 'calm') kind = 'view';
    // Stay close if a crop will ripen before a round trip can finish.
    const harvestSoon = !requested && !workTask && workPriority(c, 'farm') && kind !== 'view' &&
      [...tilePositions(s, 'field')].some(pos => previous[pos] >= 0 && previous.steps[pos] <= 12 &&
        cropStage(s, s.tiles[pos]) === 'green' && cropRemaining(s, s.tiles[pos]) <= (kind === 'explore' ? 22 : 10));
    const short = harvestSoon || !requested && workTask && (busy || s.stock.food < nearby.length * 5 || kind === 'view');
    if (kind === 'explore' && !requested && s.tick % DAY > 23) kind = 'walk';
    delete c.leisurePlan;
    return short ? timeOff(s, c, 'view', [], 2) : outing(s, c, previous, kind);
  }
  function finishLeisure(s, c, task, partner) {
    const kind = task.kind;
    const repeated = c.memory?.kind === kind && s.tick - c.memory.tick < DAY;
    const social = !!partner, scenic = surroundings(s, c.pos).score >= 6;
    const gain = (repeated ? 22 : 38) + (social && c.trait === 'social' ? 12 : 0) + (scenic ? 6 : 0);
    const base = clamp(relaxation(c) + gain);
    const bonus = Generations.enjoys(c,kind,partner) ? Math.min(8,100-base) : 0;
    c.recreation = base + bonus;
    const mood = (crisis(task) ? 9 : repeated ? 1 : 4) + (social ? 3 : 0) + (scenic ? 2 : 0);
    c.mood = clamp(c.mood + mood);
    c.memory = { kind, tick:s.tick, pos:c.pos, mood, ...(partner && { topic:task.topic }), ...(partner && { partner:partner.id, name:partner.name }) };
    if (bonus) c.memory.childhoodBonus = bonus;
    c.nextLeisure = s.tick + 9;
    if (crisis(task)) {
      c.composedUntil = s.tick + DAY;
      delete c.strain;
      note(s, c.name + (partner ? ' приходит в себя благодаря поддержке. Рядом ' + partner.name + '.' :
        ' приходит в себя после срыва.'), 'good', 'people', { person: c.id, companion: partner?.id });
    }
    c.task = null;
  }
  function leisureWork(s, c, t) {
    if (t.fireside!=null) { meetAtFire(s,c,t); return; }
    if (t.kind==='bedtime') { tuckIn(s,c,t); return; }
    if (t.visit) { supportWork(s,c,t); return; }
    if (t.kind === 'remembrance') { remembranceWork(s,c,t); return; }
    const other = t.partner === undefined ? null : campCrew(s).find(p => p.id === t.partner && p.task?.partner === c.id &&
      p.task.job === 'leisure' && !p.casualty && !p.drafted);
    const troubled = crisis(t);
    if (!breakSafe(s, c) || (t.kind === 'breather' ? nearFire(s,c.pos) : guardingThreat(s)) ||
        s.tick >= t.until || leisureDanger(s,c.pos) ||
        t.partner !== undefined && !other && !troubled) { c.task = null; return; }
    if (t.path.length) {
      if (!passable(s.tiles[t.path[0]]) || leisureDanger(s, t.path[0]) ||
          !t.returning && (workCellTaken(s, c, t.pos) || unsafeOuting(s) && !indoorTiles(s)[t.pos])) {
        c.task = null;
        return;
      }
      walkSteps(s, c, t.path, cell => passable(s.tiles[cell]) && !leisureDanger(s, cell));
      if (t.returning && !t.path.length) c.task = null;
      return;
    }
    if (t.returning || c.pos !== t.pos) { c.task = null; return; }
    c.energy = clamp(c.energy + 2);
    if (other) {
      if (other.task.path.length) return;
      if (distance(c.pos, other.pos) !== 1) { c.task = null; return; }
      // One clock and one relationship change for both participants.
      if (troubled || t.kind === 'talk' && c.id > other.id) return;
      other.task.work = ++t.work;
      if (t.work < t.duration) return;
      const restored = bond(s, c, other) < 0 || t.kind === 'support';
      changeBond(s, c, other, restored ? 2 : 1);
      if (t.kind === 'talk') exchangeExperience(s, c, other);
      finishLeisure(s, other, other.task, c);
      finishLeisure(s, c, t, other);
      return;
    }
    if (t.partner !== undefined) { delete t.partner; delete t.withName; }
    if (++t.work < t.duration) return;
    finishLeisure(s, c, t);
    if (t.trail?.length) {
      c.task = timeOff(s, c, t.kind, t.trail, 0);
      c.task.returning = true;
    }
  }

  function updateStrain(s, c, friend) {
    if (c.mood >= 27 || c.casualty || journeyOf(s, c)) { delete c.strain; return; }
    if (crisis(c.task) || s.tick < (c.composedUntil ?? 0)) return;
    c.strain = (c.strain ?? 0) + 1;
    if (c.strain === 4) note(s, c.name + ' на грани срыва. ' +
      (c.hunger >= 35 ? 'Нужна еда.' : relaxation(c) < 35 ? 'Нужен досуг.' : 'Помогут разговор и уютное место.'), 'bad', 'people', { person: c.id });
    if (c.strain < (friend ? 15 : 10) || !canPlanLeisure(s, c) || leisureDanger(s, c.pos) ||
        c.task && !['build','wood','farm','sow','forage','research','haul','herbs','mine','mineRock','cutStone','makeGear','smelt','clearPlants'].includes(c.task.job)) return;
    const pacing = !unsafeOuting(s) && ['hardy','social'].includes(c.trait);
    delete c.leisurePlan;
    c.task = outing(s, c, paths(s, c.pos), pacing ? 'restless' : 'quiet');
    note(s, c.name + (pacing ? ' бросает дела и бесцельно бродит.' : ' замыкается и ищет тишины.') +
      ' Рядом может помочь друг.', 'bad', 'people', { person: c.id });
  }
  function moodFromLeisure(c) {
    return relaxation(c) < 15 ? -.24 : relaxation(c) < 33 ? -.12 : relaxation(c) > 85 ? .055 : 0;
  }

  function updateBonds(s, group) {
    group.forEach((a, i) => {
      for (const b of group.slice(i + 1)) {
        if (distance(a.pos, b.pos) > 3) continue;
        if (a.hunger >= 46 || b.hunger >= 46) changeBond(s, a, b, -1);
        else if (Math.min(a.mood, b.mood) >= 50) changeBond(s, a, b, 1);
      }
    });
  }
  function beginStory(s, group, rng) {
    const pairs = group.flatMap((a, i) => group.slice(i + 1).map(b => [a, b]));
    if (!pairs.length) return;
    const fresh = pairs.filter(([a, b]) => bondKey(a, b) !== s.lastStoryPair);
    const pool = fresh.length ? fresh : pairs;
    const stressed = pool.filter(([a, b]) => Math.min(a.mood, b.mood) < 60 || bond(s, a, b) < 0);
    const candidates = stressed.length ? stressed : pool;
    const shortOnFood = s.stock.food < group.length * 4;
    const [a, b] = sample(rng, candidates);
    const initiator = random(rng) < .5 ? b : a;
    s.story = { kind: stressed.length || shortOnFood ? 'quarrel' : 'hearth', ids: [initiator.id, initiator === a ? b.id : a.id] };
    s.lastStoryPair = bondKey(a, b);
    s.event = 'story';
  }
  function describeStory(s) {
    const [first, second] = s.story.ids.map(id => s.colonists.find(c => c.id === id));
    const quarrel = s.story.kind === 'quarrel';
    const stock = quarrel ? 'food' : 'wood';
    return {
      first, second, stock, affordable: s.stock[stock] >= storyCost,
      title: quarrel ? 'Спор у склада' : 'Вечер в мастерской',
      text: quarrel ? `${first.name} предлагает отложить провизию на холодные ночи. ${second.name} считает, что людям уже пора дать больше еды.` :
        `${keepsakes[first.id] ?? first.name + ' приносит к огню вещи из прежнего лагеря.'} ${second.name} предлагает вечером вместе починить походное снаряжение.`,
      options: quarrel ? ['Устроить общий ужин', 'Оставить еду в запасе'] : ['Дать древесину для работы', 'Оставить древесину в запасе'],
      effects: [
        `−${storyCost} ${quarrel ? 'пищи' : 'древесины'} · настроение и доверие растут`,
        quarrel ? 'Еда остаётся в запасе · доверие падает' : 'Древесина остаётся в запасе · настроение немного падает'
      ]
    };
  }
  function resolveStory(s, choice) {
    const { first, second, stock, affordable } = describeStory(s);
    const atOdds = s.story.kind === 'quarrel';
    if (choice === 0) {
      if (!affordable) return false;
      spendStock(s, stock, storyCost);
      for (const person of [first, second]) person.mood = clamp(person.mood + 12);
      changeBond(s, first, second, 3);
      note(s, atOdds ? `${first.name} и ${second.name} выслушали друг друга за общей трапезой.` :
        `${first.name} и ${second.name} провели вечер за совместной работой.`, 'good', 'people', { person: first.id, companion: second.id });
    } else {
      for (const person of [first, second]) person.mood = clamp(person.mood - (atOdds ? 6 : 3));
      if (atOdds) changeBond(s, first, second, -2);
      note(s, atOdds ? `Припасы оставили на холодные ночи. ${first.name} и ${second.name} разошлись в молчании.` :
        `${first.name} и ${second.name} отложили свою затею до оттепели.`, 'story', 'people', { person: first.id, companion: second.id });
    }
    s.story = null;
    return true;
  }
  const has = (c, id) => c.perks.includes(id);
  const proc = (s, c, id, chance) => has(c, id) && random(s) < chance;
  const rank = (c, id) => c.perks.filter(perk => perk === id).length;
  const workPriority = (c, job) => c.work?.[job] ?? 2;
  const foodToTame = c => tameCost - Number(has(c, 'patientLure'));
  function rankBonus(c, job, modifier) {
    return rankValue(modifier, rank(c, job + '.' + modifier));
  }
  const skillPace = (c, job) => 1 + rankBonus(c, job, 'pace') + (c.mood >= 70 ? rankBonus(c, job, 'focus') : 0);
  function strikeInterval(s, c, job, base = job === 'combat' ? 3 : 2, rhythm = false) {
    const levelBonus = Math.min(.65, Math.max(0, (c.skills?.[job]?.level ?? 1) - 1) * .10);
    return Math.max(1, (base - Number(rhythm)) / ((skillPace(c, job) + levelBonus) * tempo(s, job)));
  }
  const skillEase = (c, job) => 1 - rankBonus(c, job, 'ease');
  const skillRhythm = (s, c, job) => {
    const chance = rankBonus(c, job, 'rhythm');
    return chance > 0 && random(s) < chance;
  };
  function setWorkPriority(s, id, job, value) {
    const c = s.colonists.find(person => person.id === id && !person.dead);
    if (!c || !Object.hasOwn(workTypes, job) || !Number.isInteger(value) || !Object.hasOwn(workPriorities, value)) return false;
    const previous = workPriority(c, job);
    if (previous === value) return false;
    (c.work ??= {})[job] = value;
    if (committed(c)) return true;
    if (job === 'combat' && value === 0) clearTactics(c);
    if (job === 'combat' && value === 0 && c.patrol !== undefined) {
      endPatrol(s, c);
      return true;
    }
    const task = c.task;
    const branch = workType(task?.job, task?.project ?? s.tiles[task?.pos]?.order);
    const replan = branch && branch !== 'firefight' && branch !== job && task.path.length && (task.work ?? 0) === 0 &&
      value > 0 && value < (previous || Infinity) && value < workPriority(c, branch);
    // A carrier finishes the delivery already in hand. New pickups use the new setting.
    if (task?.job !== 'deliver' && ((value === 0 && branch === job) || replan)) {
      if (task.job === 'heal') {
        const patient = s.colonists.find(person => person.id === task.patient);
        if (patient?.task?.healer === c.id) patient.task = null;
      }
      c.task = null;
    }
    return true;
  }
  function cost(tile, c) {
    const price = project(tile.order).cost;
    const saving = material(tile.order) === 'wood' && has(c, 'frugal') ? Math.min(3, Math.floor(price / 2)) : 0;
    return price - saving;
  }
  const bareGround = ({ type }) => type === 'grass' || type === 'stump' || type === 'path' || type === 'platform';
  const berryBush = tile => tile?.type === 'grass' && tile.variant === 5 && !tile.floor;
  const berriesReady = (s, tile) => berryBush(tile) && s.weather !== 'cold' && s.tick >= (tile.bareUntil ?? 0);
  const plantBlocksBuilding = tile => tile?.type === 'tree' || tile?.type === 'wildHerbs' || tile?.type === 'reeds';
  const plantJob = tile => tile?.type === 'tree' ? 'wood' :
    plantBlocksBuilding(tile) || tile?.type === 'stump' || berryBush(tile) ? 'clearPlants' : null;
  const clearanceJob = tile => plantJob(tile) ?? miningJob(tile);
  const needsClearance = tile => !!clearanceJob(tile);
  const queuedClearance = tile => !!tile.order && tile.order === clearanceJob(tile) && !tile.afterCut;
  const queuedHarvest = tile => tile.order === 'forage' && berryBush(tile) ||
    tile.order === 'gather' && tile.type === 'wildHerbs';
  const queuedGroundWork = tile => queuedClearance(tile) || queuedHarvest(tile);
  const clearingForBuild = (s, pos) => !!s.tiles[pos].afterCut || linkedPart(s.tiles[pos]) ||
    s.layerQueue?.[pos]?.some(plan => floors.includes(plan.order));
  function canUproot(s, pos) {
    const tile = s.tiles[pos];
    return !!plantJob(tile) && tile.reinstallFrom === undefined && availableTo(s, pos) && !clearingForBuild(s, pos) &&
      (!tile.order || queuedHarvest(tile) || tile.order === 'wood' && !tile.uproot);
  }
  function markUproot(s, pos) {
    prepareGround(s, pos);
    if (s.tiles[pos].type === 'tree') s.tiles[pos].uproot = true;
  }
  function prepareGround(s, pos, floorPlan) {
    const tile = s.tiles[pos], job = clearanceJob(tile);
    if (!job || tile.order && !queuedHarvest(tile)) return;
    // Clearing yields ripe berries and herbs itself. Retire a pending harvest
    // before assigning the cut so a second worker cannot harvest the same plant.
    if (tile.order) {
      for (const c of s.colonists) if (c.task?.pos === pos && c.task.job === tile.order) c.task = null;
    }
    if (floorPlan) floorPlan.autoClear = true;
    setTileOrder(s, pos, job);
  }
  const platformWater = tile => fishingWater(tile) || tile?.type === 'reeds';
  const objectFoundation = tile => tile.type === 'path' || tile.type === 'platform' ? tile.type : 'grass';
  const wallProject = type => walls.includes(type) || type === 'fence';
  const replacesBarrier = (type, old) => (type === 'door' && walls.includes(old)) || (type === 'fenceGate' && old === 'fence');
  const removable = tile => Object.hasOwn(builds, tile.type) || tile.type === 'damagedHut' || (bareGround(tile) && tile.floor);
  const blueprint = tile => {
    const order = tile?.afterCut ?? tile?.order;
    return project(order) ? order : null;
  };
  function constructionQueue(s, details = false) {
    const queue = [];
    const crew = details && campCrew(s);
    const builders = details && crew.filter(c => !c.casualty && !c.drafted && workPriority(c, 'build'));
    let from;
    for (const pos of orderedPositions(s)) {
      const tile = s.tiles[pos], type = blueprint(tile);
      if (!type) continue;
      const site = { pos, type, urgent: !!tile.urgent,
        clearing: !!tile.afterCut || Object.hasOwn(footprintSizes, type) && !footprintReady(s, pos),
        progress: Math.floor((tile.buildWork ?? 0) / project(type).time * 100), supply: buildingSupply(s, pos, type) };
      queue.push(site);
      if (!details) continue;
      from ??= paths(s, campPosition(s), -1, undefined, navigationGrid(s, !largeMap));
      const worker = crew.find(c => c.task?.job === 'build' && c.task.pos === pos);
      if (worker) site.worker = worker.id;
      else if (workZones(s).blocked.has(pos)) {
        site.blocked = 'wildlife';
        site.den = workZones(s).known.find(zone=>distance(zone.pos,pos)<=zone.area.unsafeRadius).area.id;
      }
      else if (!siteAccessible(s, pos, from)) site.blocked = 'access';
      else if (!site.clearing) {
        const key = material(type), spec = project(type);
        if (!builders.length) site.blocked = 'builder';
        else if (!builders.some(c => !buildDue(tile, c) || (spec.cost < 4 ? s.stock[key] >= buildDue(tile, c) :
          findBuildInput(s, c, { pos, project:type, end:pos }, from, tile, null)))) {
          site.blocked = s.stock[key] >= Math.min(...builders.map(c => buildDue(tile, c))) ? 'supply' :
            s.piles.some(item => item.key === key && item.amount > 0) ? 'haul' : 'shortage';
        }
      }
    }
    for (const [pos, plans] of Object.entries(s.layerQueue ?? {})) {
      for (const plan of plans) queue.push({ pos: Number(pos), type: plan.order, waiting: true, urgent: !!plan.urgent,
        supply: buildingSupply(s, Number(pos), plan.order) });
    }
    return queue.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.pos - b.pos);
  }
  const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const normalizeTurn = rotation => Number.isInteger(rotation) ? (rotation % 4 + 4) % 4 : 0;
  function buildingFootprint(pos, type, rotation = 0) {
    const [width, height] = Object.hasOwn(footprintSizes, type) ? footprintSizes[type] : [1, 1];
    const [dx, dy] = directions[normalizeTurn(rotation)];
    const cells = [];
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
      const x = pos % W + col * dx - row * dy, y = Math.floor(pos / W) + col * dy + row * dx;
      if (x >= 0 && x < W && y >= 0 && y < H) cells.push(at(x, y));
    }
    return cells;
  }
  const kitchenFootprint = (pos, rotation) => buildingFootprint(pos, 'kitchen', rotation);
  const linkedPart = tile => tile?.partOf !== undefined || tile?.kitchenLink !== undefined;
  function buildingAnchor(s, pos) {
    const owner = s.tiles[pos]?.partOf;
    if (owner !== undefined) return owner;
    const link = s.tiles[pos]?.kitchenLink;
    return link === undefined ? pos : kitchenFootprint(pos, link + 2)[1] ?? pos;
  }
  function buildingCells(s, pos) {
    pos = buildingAnchor(s, pos);
    const tile = s.tiles[pos];
    const type = blueprint(tile) === 'bed' && tile?.type === 'sleepSpot' ? 'bed' :
      Object.hasOwn(footprintSizes, tile?.type) ? tile.type : blueprint(tile);
    if (!Object.hasOwn(footprintSizes, type)) return [pos];
    return buildingFootprint(pos, type, tile.orderRotation ?? tile.rotation)
      .filter(cell => buildingAnchor(s, cell) === pos);
  }
  const outsideBuilding = cells => cells.flatMap(neighbors).filter(pos => !cells.includes(pos));
  function stationSides(cells, rotation) {
    const center = cells[Math.floor(cells.length / 2)];
    const [dx, dy] = directions[normalizeTurn(rotation)];
    const side = dx * W - dy;
    return [center + side, center - side].filter(cell => neighbors(center).includes(cell));
  }
  const stationGround = (s, cell) => standable(s.tiles[cell], s.tiles) && !entrances.includes(s.tiles[cell].type);
  function productionCell(s, pos) {
    pos = buildingAnchor(s, pos);
    if (!productionBuildings.has(s.tiles[pos]?.type)) return undefined;
    return stationSides(buildingCells(s, pos), s.tiles[pos].rotation).find(cell => stationGround(s, cell));
  }
  function researchAccess(s) {
    const desks = [...tilePositions(s, 'researchBench')];
    if (!desks.length) return { count:0 };
    const from = paths(s, campPosition(s), -1, undefined, navigationGrid(s, !largeMap));
    const usable = desks.some(pos => {
      const cell = productionCell(s, pos);
      return cell !== undefined && from[cell] >= 0;
    });
    return { count:desks.length, blocked:usable ? undefined : desks[0] };
  }
  function workCellTaken(s, worker, cell, standing = true) {
    return campCrew(s).some(other => other !== worker && (other.task?.workCell === cell ||
      standing && other.pos === cell && !other.task?.path?.length));
  }
  function workPosition(s, worker, pos) {
    const cell = productionCell(s, pos);
    return cell !== undefined && !workCellTaken(s, worker, cell) ? cell : undefined;
  }
  function reinstallReason(s, source) {
    const tile = s.tiles[buildingAnchor(s, source)];
    if (s.result || !availableTo(s, source) || !movableBuildings.has(tile?.type)) return null;
    return hasObjectOrder(tile) ? 'Сначала отмените текущий приказ' : '';
  }
  const canReinstall = (s, source) => reinstallReason(s, source) === '';
  function reinstallCells(s, source, target, rotation) {
    if (!canReinstall(s, source)) return [];
    source = buildingAnchor(s, source);
    const old = buildingCells(s, source), type = s.tiles[source].type;
    const cells = buildingFootprint(target, type, rotation).slice(0, old.length);
    return cells.length === old.length && cells.every(pos => {
      const tile = s.tiles[pos];
      return availableTo(s, pos) && !old.includes(pos) && bareGround(tile) && !tile.order &&
        !linkedPart(tile) && tile.reinstallFrom === undefined;
    }) ? cells : [];
  }
  function queueReinstall(s, source, target, rotation) {
    if (!Number.isInteger(target) || !s.tiles[target]) return false;
    source = buildingAnchor(s, source);
    const turn = normalizeTurn(rotation ?? s.tiles[source]?.rotation);
    const cells = reinstallCells(s, source, target, turn);
    if (!cells.length) return false;
    (s.reinstalls ??= {})[source] = { target, cells, rotation: turn };
    for (const pos of cells) {
      claim(s, pos);
      s.tiles[pos].reinstallFrom = source;
      displaceStockpile(s, pos);
    }
    setTileOrder(s, source, 'reinstall');
    return true;
  }
  function cancelReinstall(s, source) {
    const plan = s.reinstalls?.[source];
    if (!plan) return false;
    for (const pos of plan.cells) {
      delete s.tiles[pos].reinstallFrom;
      restoreStockpile(s, pos);
      releaseGround(s, pos);
    }
    delete s.reinstalls[source];
    setTileOrder(s, source);
    for (const person of s.colonists) {
      if (person.task?.job === 'install' && person.task.pos === source) person.task = null;
    }
    return true;
  }
  function reinstallWork(s, worker, task) {
    const plan = s.reinstalls?.[task.pos], original = s.tiles[task.pos];
    if (!plan || original.order !== 'reinstall') {
      if (plan) cancelReinstall(s, task.pos);
      worker.task = null;
      return;
    }
    if (task.path.length) {
      if (passable(s.tiles[task.path[0]])) walkSteps(s, worker, task.path);
      else worker.task = null;
      return;
    }
    if (!task.moving) {
      const path = route(paths(s, worker.pos), worker.pos, plan.target, outsideBuilding(plan.cells));
      if (!path) { worker.task = null; return; }
      task.path = path;
      task.moving = true;
      workThisTick.get(s).push({ actor:worker.id, origin:worker.pos, pos:task.pos, job:'haul',
        transfer:'furniture', item:{ type:original.type, rotation:original.rotation ?? 0, cells:buildingCells(s,task.pos) } });
      return;
    }
    if (campCrew(s).some(person => !person.dead && plan.cells.includes(person.pos)) ||
        activeAnimals(s).some(animal => plan.cells.includes(animal.pos))) return;
    if (plan.cells.some(pos => s.tiles[pos].reinstallFrom !== task.pos || !bareGround(s.tiles[pos]) || hasObjectOrder(s.tiles[pos]))) {
      cancelReinstall(s, task.pos);
      return;
    }
    const type = original.type, old = buildingCells(s, task.pos), stores = {};
    workThisTick.get(s).push({ actor:worker.id, origin:worker.pos, pos:plan.target, job:'deliver',
      transfer:'furniture', item:{ type, rotation:plan.rotation, cells:plan.cells } });
    for (const key of ['builtCost', 'bedOwner', 'forPrisoners', 'medical', 'mealPolicy', 'quickMeals', 'smelt', 'smeltCount', 'cutNow', 'storedWater', 'thermostat', 'paidUntil', 'fueledAt','fireMode','fuel']) {
      if (original[key] !== undefined) stores[key] = original[key];
      delete original[key];
    }
    for (const pos of old) {
      const tile = s.tiles[pos];
      changeTile(s, pos, tile.foundation ?? 'grass');
      delete tile.foundation; delete tile.partOf; delete tile.kitchenLink; delete tile.rotation;
    }
    const destination = s.tiles[plan.target];
    destination.foundation = destination.type;
    Object.assign(destination, stores, { rotation: plan.rotation });
    claim(s, plan.target);
    changeTile(s, plan.target, type);
    for (const pos of plan.cells.slice(1)) {
      const tile = s.tiles[pos];
      tile.foundation = tile.type;
      tile.partOf = plan.target;
      changeTile(s, pos, type === 'kitchen' ? 'kitchenPart' : furniture.includes(type) ? 'furniturePart' : 'buildingPart');
    }
    for (const pos of plan.cells) removeStockpile(s, pos);
    cancelReinstall(s, task.pos);
    award(s, worker, 'build', 1);
    effect(s, plan.target, 'delivery');
  }
  const partBuilt = tile => ['kitchenPart', 'buildingPart', 'furniturePart'].includes(tile.type);
  function footprintReady(s, pos) {
    return buildingCells(s, pos).slice(1).every(cell => !s.tiles[cell].order);
  }
  function buildRotation(s, pos, type, rotation) {
    const tile = s.tiles[pos];
    return type === 'bed' && tile?.type === 'sleepSpot' && buildingCells(s, pos).length > 1 ?
      tile.rotation ?? 0 : normalizeTurn(rotation);
  }
  function placeBuildingParts(s, pos, type) {
    for (const cell of buildingCells(s, pos).slice(1)) {
      const part = s.tiles[cell];
      part.foundation ??= part.type;
      changeTile(s, cell, type === 'kitchen' ? 'kitchenPart' : furniture.includes(type) ? 'furniturePart' : 'buildingPart');
      removeStockpile(s, cell);
    }
  }
  function reserveBuilding(s, pos, type, rotation) {
    const turn = buildRotation(s, pos, type, rotation);
    s.tiles[pos].orderRotation = turn;
    for (const cell of buildingFootprint(pos, type, turn).slice(1)) {
      const part = s.tiles[cell];
      if (buildLayer(part.order)) parkLayerOrder(s, cell);
      part.partOf = pos;
      prepareGround(s, cell);
      displaceStockpile(s, cell);
    }
  }
  function setTileOrder(s, pos, order) {
    if (order) { claim(s, pos); s.tiles[pos].order = order; }
    else delete s.tiles[pos].order;
    const orders = navigation.get(s)?.orders;
    if (orders) {
      indexCell(orders, pos, !!order);
      const live = runtime.get(s);
      if (live) live.sites = null;
    }
  }
  function clearOrder(s, pos) {
    const tile = s.tiles[pos];
    setTileOrder(s, pos);
    delete tile.orderFloor; delete tile.afterCut;
    delete tile.orderRotation;
    delete tile.urgent; delete tile.delivered; delete tile.buildWork; delete tile.buildCost;
    delete tile.fieldKeepsClearance;
    delete tile.uproot;
    if (tile.type !== 'field') { delete tile.fieldZoneId; delete tile.fieldCrop; }
    releaseGround(s, pos);
  }
  function layerOrders(s, pos) {
    const active = s.tiles[pos]?.order;
    return [...(buildLayer(active) ? [active] : []), ...(s.layerQueue?.[pos] ?? []).map(plan => plan.order)];
  }
  function parkLayerOrder(s, pos) {
    const tile = s.tiles[pos];
    const plan = { order: tile.order };
    for (const key of ['delivered', 'buildCost', 'buildWork', 'urgent']) if (Object.hasOwn(tile, key)) plan[key] = tile[key];
    ((s.layerQueue ??= {})[pos] ??= []).unshift(plan);
    clearOrder(s, pos);
  }
  function promoteLayerOrders(s) {
    for (const [index, plans] of Object.entries(s.layerQueue ?? {})) {
      const pos = Number(index), tile = s.tiles[pos];
      if (tile.order || linkedPart(tile) && !partBuilt(tile)) continue;
      if (floors.includes(plans[0]?.order) && needsClearance(tile)) {
        prepareGround(s, pos, plans[0]);
        continue;
      }
      const plan = plans.shift();
      setTileOrder(s, pos, plan.order);
      delete plan.autoClear;
      Object.assign(tile, plan);
      if (!plans.length) delete s.layerQueue[pos];
    }
  }
  function cancelLayerOrder(s, pos, order) {
    if (s.result || !buildLayer(order) || !s.tiles[pos]) return false;
    if (s.tiles[pos].order === order) return setOrder(s, pos, null);
    const plans = s.layerQueue?.[pos], index = plans?.findIndex(plan => plan.order === order) ?? -1;
    if (index < 0) return false;
    const [plan] = plans.splice(index, 1);
    if (plan.delivered) {
      const key = material(order);
      if (plan.buildCost !== undefined) addPile(s, pos, key, plan.delivered);
      else s.stock[key] += plan.delivered;
    }
    if (!plans.length) delete s.layerQueue[pos];
    const tile = s.tiles[pos];
    if (plan.autoClear && queuedClearance(tile) && !linkedPart(tile)) {
      for (const c of s.colonists) if (c.task?.pos === pos && c.task.job === tile.order) c.task = null;
      clearOrder(s, pos);
    }
    return true;
  }
  function prioritizeOrder(s, pos) {
    pos = buildingAnchor(s, pos);
    const tile = s.tiles[pos];
    if (s.result || !availableTo(s, pos) || !tile || !blueprint(tile)) return false;
    if (tile.urgent) delete tile.urgent;
    else tile.urgent = true;
    return true;
  }
  function expandingWorkArea(s, cells, reachable, inProgress) {
    const pending = new Set(cells);
    for (const pos of orderedPositions(s)) if (inProgress(s.tiles[pos])) pending.add(pos);
    const ready = [...pending].filter(pos => neighbors(pos).some(cell =>
      reachable[cell] >= 0 && standable(s.tiles[cell], s.tiles)));
    for (const pos of ready) pending.delete(pos);
    for (let i = 0; i < ready.length; i++) {
      for (const pos of neighbors(ready[i])) if (pending.delete(pos)) ready.push(pos);
    }
    const connected = new Set(ready);
    return cells.filter(pos => connected.has(pos));
  }
  function placementCells(s, cells, type, rotation) {
    cells = cells.filter(pos => availableTo(s, pos));
    if (type === 'cancel') return cells.filter(pos => s.tiles[pos]?.order || layerOrders(s, pos).length ||
      s.tiles[buildingAnchor(s, pos)]?.order);
    // Wall plans can wait for an approach. Each builder checks access from their own position.
    if (walls.includes(type)) return cells.filter(pos => canPlace(s, pos, type, rotation));
    const pathsFromCamp = paths(s, campPosition(s), -1, undefined, navigationGrid(s, !largeMap));
    if (type === 'fish') return [...new Set(cells)].filter(pos => fishingStatus(s, pos, pathsFromCamp)?.available);
    if (type === 'berryArea') return cells.filter(pos => {
      const tile = s.tiles[pos];
      return berriesReady(s, tile) && !tile.order && !linkedPart(tile) && pathsFromCamp[pos] >= 0;
    });
    if (type === 'gather') return cells.filter(pos => {
      const tile = s.tiles[pos];
      return tile?.type === gathering.gather.tile && !tile.order && !linkedPart(tile) &&
        !(s.tick < tile.ready) && routeEnd(pathsFromCamp, pos, true) !== undefined;
    });
    if (type === 'stockpile' || type === 'removeStockpile') return cells.filter(pos => {
      const tile = s.tiles[pos];
      if (!tile) return false;
      return type === 'stockpile' ? !tile.stockpile && storageGround(tile) && pathsFromCamp[pos] >= 0 : !!tile.stockpile;
    });
    if (type === 'platform') {
      const platforms = [...new Set(cells)].filter(pos => canPlace(s, pos, type));
      return expandingWorkArea(s, platforms, pathsFromCamp, tile => tile.order === type);
    }
    if (type === 'clearArea' || type === 'chopArea') {
      const plants = cells.filter(pos => {
        const tile = s.tiles[pos];
        return type === 'clearArea' ? canUproot(s, pos) : tile?.type === 'tree' && !tile.order && !linkedPart(tile);
      });
      const trees = new Set(plants.filter(pos => s.tiles[pos].type === 'tree'));
      let opened;
      let crews;
      return plants.filter(pos => {
        const approaches = trees.has(pos) ? woodApproaches(s, pos) : false;
        if (type === 'clearArea' && trees.has(pos) && routeEnd(pathsFromCamp, pos, neighbors(pos)) !== undefined) return true;
        if (routeEnd(pathsFromCamp, pos, approaches) !== undefined) return true;
        crews ??= campCrew(s).filter(person => !person.casualty && !person.drafted)
          .map(person => ({ pos: person.pos, reachable: paths(s, person.pos) }));
        if (crews.some(crew => routeEnd(crew.reachable, pos, trees.has(pos) ? woodApproaches(s, pos, crew.pos) : false) !== undefined)) return true;
        if (!trees.size || (trees.size === 1 && trees.has(pos))) return false;
        opened ??= paths(s, campPosition(s), -1, trees);
        return opened[pos] >= 0;
      });
    }
    if (type === 'mineArea') {
      const rocks = [...new Set(cells)].filter(pos => {
        const tile = s.tiles[pos];
        return miningJob(tile) && !tile.order && !linkedPart(tile);
      });
      return expandingWorkArea(s, rocks, pathsFromCamp, tile => !!tile.order && tile.order === miningJob(tile) && !tile.afterCut);
    }
    return cells.filter(pos => {
      if (!canPlace(s, pos, type, rotation)) return false;
      const approaches = buildLayer(type) ? [...neighbors(pos), pos] :
        Object.hasOwn(footprintSizes, type) ? outsideBuilding(buildingFootprint(pos, type, buildRotation(s, pos, type, rotation))) :
        type === 'dismantle' ? outsideBuilding(buildingCells(s, pos)) :
        wallProject(type) ? workNeighbors(pos) : plantJob(s.tiles[pos]) ? neighbors(pos) : true;
      return routeEnd(pathsFromCamp, pos, approaches) !== undefined;
    });
  }
  function footprintRestriction(s, pos, type, rotation) {
    const upgrading = type === 'bed' && s.tiles[pos]?.type === 'sleepSpot';
    const [width, height] = footprintSizes[type];
    const cells = buildingFootprint(pos, type, buildRotation(s, pos, type, rotation));
    if (cells.length !== width * height) return 'Контур выходит за край карты';
    for (const cell of cells) {
      const space = s.tiles[cell];
      if (!availableTo(s, cell)) return 'Здесь территория другого поселения';
      if (upgrading && !space.order && (cell === pos || (partBuilt(space) && buildingAnchor(s, cell) === pos))) continue;
      if (space.reinstallFrom !== undefined) return 'Клетка занята переносом мебели';
      if (linkedPart(space) || !bareGround(space) && !needsClearance(space)) return 'Часть контура занята';
      if (space.order && !queuedGroundWork(space) && !buildLayer(space.order)) return 'Здесь уже есть задание';
      if (s.trails?.locations.some(location => location.pos === cell)) return 'Здесь начинается маршрут';
    }
    return '';
  }
  function canPlace(s, pos, type, rotation) {
    const tile = s.tiles[pos];
    if (s.result || !availableTo(s, pos) || !tile || tile.reinstallFrom !== undefined || buildRestriction(s, type)) return false;
    if (buildLayer(type)) {
      if (tile.order === 'dismantle' && tile.type === 'platform' && !tile.floor) return false;
      if (layerOrders(s, pos).some(order => buildLayer(order) === buildLayer(type))) return false;
      if (type === 'removeFloor') return !!tile.floor;
      if (type === 'removeRoof') return !!indoorTiles(s)[pos];
      const surface = bareGround(tile) || Object.hasOwn(builds, tile.type) || linkedPart(tile) || tile.type === 'damagedHut' ||
        floors.includes(type) && needsClearance(tile);
      return surface && (type === 'roof' ? s.roofs?.[pos] !== true : !tile.floor);
    }
    if (s.trails?.locations.some(location => location.pos === pos)) return false;
    if (type === 'platform') return platformWater(tile) && !linkedPart(tile) && !tile.order && !tile.floor;
    if (type === 'field' && tile.stockpile) return false;
    if (linkedPart(tile)) {
      const anchor = s.tiles[buildingAnchor(s, pos)];
      return type === 'dismantle' && partBuilt(tile) && !anchor.order;
    }
    if (Object.hasOwn(footprintSizes, type)) return !footprintRestriction(s, pos, type, rotation);
    if (tile.order && !queuedGroundWork(tile) && !buildLayer(tile.order)) return replacesBarrier(type, blueprint(tile));
    if (type === 'dismantle') {
      if (tile.type === 'platform' && !tile.floor && (tile.stockpile || s.roofs?.[pos] === true || layerOrders(s, pos).length)) return false;
      return !!removable(tile) && tile.buried === undefined && !(tile.type === 'beacon' && signalPending(s));
    }
    if (Object.hasOwn(repairs, type)) return tile.type === repairs[type].from;
    if (type === 'field' || type === 'plot' || type === 'herbs') {
      if (tile.platformWater || tile.type === 'platform') return false;
    }
    if (Object.hasOwn(builds, type) && needsClearance(tile)) return true;
    if (type === 'field') return !tile.floor && ['grass', 'stump'].includes(tile.type);
    if (replacesBarrier(type, tile.type)) return true;
    if (modular.includes(type)) return bareGround(tile);
    return Object.hasOwn(builds, type) && (['grass', 'stump', 'platform'].includes(tile.type) ||
      (['smelter', 'pen'].includes(type) && tile.type === 'path'));
  }
  function setOrder(s, pos, type, rotation) {
    if (s.result || !availableTo(s, pos) || !Number.isInteger(pos) || !s.tiles[pos]) return false;
    if (buildLayer(type) || type === 'fish' || type === 'gather') return queuePlacement(s, [pos], type) > 0;
    if (type === 'dismantle' || type === null && !buildLayer(s.tiles[pos].order) && !s.layerQueue?.[pos]) pos = buildingAnchor(s, pos);
    const tile = s.tiles[pos];
    if (type === null) {
      if (tile.reinstallFrom !== undefined || tile.order === 'reinstall') return cancelReinstall(s, tile.reinstallFrom ?? pos);
      if (!tile.order) return s.layerQueue?.[pos]?.length ? cancelLayerOrder(s, pos, s.layerQueue[pos][0].order) : false;
      if (tile.delivered) {
        const key = material(tile.order);
        if (tile.buildCost !== undefined) addPile(s, pos, key, tile.delivered);
        else s.stock[key] += tile.delivered;
      }
      for (const c of s.colonists) {
        if (c.task?.pos === pos && (c.task.job === 'build' || c.task.job === tile.order)) c.task = null;
      }
      if (Object.hasOwn(footprintSizes, blueprint(tile))) {
        for (const cell of buildingCells(s, pos).slice(1)) {
          const part = s.tiles[cell];
          if (partBuilt(part)) continue;
          for (const c of s.colonists) {
            if (c.task?.pos === cell && c.task.job === part.order) c.task = null;
          }
          delete part.kitchenLink;
          delete part.partOf;
          clearOrder(s, cell);
          restoreStockpile(s, cell);
        }
      }
      if (queuedClearance(tile)) {
        for (const order of layerOrders(s, pos).filter(order => floors.includes(order))) cancelLayerOrder(s, pos, order);
      }
      clearOrder(s, pos);
      restoreStockpile(s, pos);
      return true;
    }
    if (linkedPart(tile)) return false;
    if (type === 'clearPlants') return queuePlacement(s, [pos], 'clearArea') > 0;
    if (tile.order) return (buildLayer(tile.order) || entrances.includes(type) ||
      queuedGroundWork(tile) && Object.hasOwn(builds, type)) &&
      queuePlacement(s, [pos], type, rotation) > 0;
    if (type === 'forage') return queuePlacement(s, [pos], 'berryArea') > 0;
    if (type === 'wood' && tile.type === 'tree') { setTileOrder(s, pos, type); return true; }
    if (Object.hasOwn(gathering, type)) {
      if (tile.type !== gathering[type].tile || s.tick < tile.ready || !route(paths(s, campPosition(s)), campPosition(s), pos, true)) return false;
      setTileOrder(s, pos, type);
      return true;
    }
    return queuePlacement(s, [pos], type, rotation) > 0;
  }
  function fieldCommands(s, pos, ids) {
    const tile = s.tiles[pos];
    if (s.result || !availableTo(s, pos) || !tile || linkedPart(tile) || tile.reinstallFrom !== undefined) return [];
    const uproot = canUproot(s, pos);
    const marked = ids.length && (['wood','forage','clearPlants'].includes(tile.order) || Object.hasOwn(gathering,tile.order));
    if (tile.order && !uproot && !marked) return [];
    const jobs = marked ? [tile.order] : [];
    if (!tile.order && berriesReady(s, tile)) jobs.push('forage');
    if (!tile.order && tile.type === 'tree') jobs.push('wood');
    if (uproot && !jobs.includes('clearPlants')) jobs.push('clearPlants');
    if (crops.includes(tile.type) && !fireAt(s,pos)) {
      if (cropNeedsSowing(tile)) jobs.push('sow');
      else if (cropFraction(s, tile) >= 1) jobs.push('farm');
    }
    if (tile.type === 'herbs' && s.tick >= (tile.ready ?? 0)) jobs.push('herbs');
    if (!tile.order && s.tick >= (tile.ready ?? 0)) {
      if (fishingWater(tile)) jobs.push('fish');
      else jobs.push(...Object.keys(gathering).filter(job => gathering[job].tile === tile.type));
    }
    if (!jobs.length) return [];
    const crew = campCrew(s).filter(c => (!ids.length || ids.includes(c.id)) && controllable(s,c) && !c.task?.carrying);
    return jobs.flatMap(job => {
      const approaches = from => {
        if (berryBush(tile) && job === 'clearPlants') {
          const sides = neighbors(pos);
          return sides.some(cell => standable(s.tiles[cell], s.tiles)) ? true : sides;
        }
        if (tile.type !== 'tree') return berryBush(tile) || Object.hasOwn(gathering, job);
        const open = woodApproaches(s, pos, from);
        return job === 'clearPlants' && !open.length ? neighbors(pos) : open;
      };
      if (!ids.length && !['farm', 'sow', 'herbs'].includes(job)) {
        const camp = campPosition(s);
        if (routeEnd(paths(s, camp), pos, approaches(camp)) !== undefined) return [{ job }];
      }
      let best;
      for (const person of crew) {
        if (!ids.length && !workPriority(person, workType(job))) continue;
        const field = paths(s, person.pos);
        const path = route(field, person.pos, pos, approaches(person.pos));
        if (path && (!best || path.length < best.path.length)) best = { job, person, path };
      }
      return best ? [best] : [];
    });
  }
  function buildApproaches(s, pos, order) {
    if (buildLayer(order)) return [...neighbors(pos), pos];
    const footprint = buildingCells(s, pos);
    if (footprint.length > 1) return outsideBuilding(footprint);
    if (wallProject(order)) return workNeighbors(pos);
    return furniture.includes(order) ? [...neighbors(pos), pos] : neighbors(pos);
  }
  // Measure access from camp, including clearance work on the far end of furniture.
  function siteAccessible(s, pos, from = paths(s, campPosition(s), -1, undefined, navigationGrid(s))) {
    const tile = s.tiles[pos];
    for (const cell of buildingCells(s, pos)) {
      const order = s.tiles[cell].order;
      if (oreJobs.includes(order) && routeEnd(from, cell, true) === undefined) return false;
      // Builders can work diagonally. A berry bush beneath their blueprint
      // must first be cleared from a side, even when the wall itself is in reach.
      if ((order === 'wood' || order === 'clearPlants' && berryBush(s.tiles[cell])) &&
          routeEnd(from, cell, neighbors(cell)) === undefined) return false;
    }
    return routeEnd(from, pos, buildApproaches(s, pos, blueprint(tile))) !== undefined;
  }
  function directBuildTask(s,c,pos,tile = s.tiles[pos]) {
    const order = tile.order, spec = project(order);
    if (!spec || Object.hasOwn(footprintSizes,order) && !footprintReady(s,pos)) return null;
    const field = paths(s,c.pos);
    let ends = buildApproaches(s,pos,order);
    const removing = order === 'dismantle' && tile.type === 'platform' && !tile.floor;
    if (wallProject(order) || removing) {
      const after = accessAfterWall(s,pos,wallAccessOrigin(s,c,removing));
      ends = ends.filter(cell => after[cell] >= 0);
    }
    const end = routeEnd(field,pos,ends.filter(cell => standable(s.tiles[cell],s.tiles))) ??
      (removing || order === 'platform' ? undefined : routeEnd(field,pos,ends));
    if (end === undefined) return null;
    const task = {job:'build', manual:true, pos, project:order, work:tile.buildWork ?? 0};
    let destination = end;
    if (spec.cost >= 4 && buildDue(tile,c)) {
      const supply = findBuildInput(s,c,{pos,project:order,end},field,tile);
      if (!supply) return null;
      task.input = supply.input;
      if (supply.pickup !== undefined) {
        destination = supply.pickup;
        task.supplyEnd = end;
      }
    } else if (!buildInputReady(s,c,task,tile)) return null;
    task.path = route(field,c.pos,destination,false);
    return task.path ? task : null;
  }
  function orderConstruction(s, ids, pos, order) {
    const tile = s.tiles[pos];
    if (s.result || !tile || !availableTo(s,pos) || !project(order) || !Array.isArray(ids)) return false;
    const crew = campCrew(s);
    const workers = crew.filter(c => ids.includes(c.id) && controllable(s,c) && !c.task?.carrying)
      .sort((a,b) => distance(a.pos,pos) - distance(b.pos,pos));
    if (!workers.length) return false;
    // Plan the route and reserve supplies before creating a new layer or repair.
    const fresh = !tile.order;
    if (fresh ? (!buildLayer(order) && !Object.hasOwn(repairs,order)) || !canPlace(s,pos,order) ||
        linkedPart(tile) && !partBuilt(tile) || floors.includes(order) && clearanceJob(tile) : tile.order !== order) return false;
    const site = fresh ? {...tile,order} : tile;
    const previous = crew.find(c => c.task?.job === 'build' && c.task.pos === pos);
    if (previous && workers.includes(previous)) {
      previous.task.manual = true;
      return true;
    }
    // Release the old reservation for planning only. A failed transfer keeps the original job.
    const old = previous?.task;
    if (previous) previous.task = null;
    for (const c of workers) {
      const task = directBuildTask(s,c,pos,site);
      if (!task) continue;
      if (fresh && !setOrder(s,pos,order)) break;
      if (previous) dropCarriedIfNeeded(s,previous);
      startManualWork(s,c,task);
      return true;
    }
    if (previous) previous.task = old;
    return false;
  }
  function orderSiteWork(s,ids,pos,job) {
    const fire = job === 'firefight';
    if (s.result || !s.tiles[pos] || !availableTo(s,pos) || !ids.length) return false;
    if (fire ? !fireAt(s,pos) : !ownsGrime(s,pos) || s.tiles[pos].order || leisureDanger(s,pos)) return false;
    const unsafe = fire ? fireHazards(s) : new Set();
    const ends = (fire ? neighbors(pos) : [pos,...neighbors(pos)]).filter(cell =>
      standable(s.tiles[cell],s.tiles) && !unsafe.has(cell) && !fireAt(s,cell));
    const crew = campCrew(s);
    const previous = crew.find(c => c.task?.job === job && c.task.pos === pos);
    let best;
    for (const c of crew) {
      if (!ids.includes(c.id) || !controllable(s,c) || c.task?.carrying || unsafe.has(c.pos)) continue;
      const path = route(paths(s,c.pos,unsafe),c.pos,pos,ends);
      if (path && (!best || path.length < best.path.length)) best = {c,path};
    }
    if (!best) return false;
    const {c,path} = best;
    const work = previous?.task.work ?? 0;
    if (previous) previous.task = null;
    startManualWork(s,c,{job,pos,path,work});
    return true;
  }
  function startManualWork(s,c,task) {
    dropCarriedIfNeeded(s,c);
    clearTactics(c);
    delete c.patrol;
    delete c.recovery;
    delete c.defense;
    task.manual = true;
    c.task = task;
  }
  function orderFieldWork(s, ids, pos, job) {
    if (job === 'clean' || job === 'firefight') return orderSiteWork(s,ids,pos,job);
    const choice = fieldCommands(s, pos, ids).find(entry => entry.job === job);
    if (!choice) return false;
    if (job === 'clearPlants' && s.tiles[pos].order !== job) {
      markUproot(s, pos);
      job = s.tiles[pos].order; // Trees still use the wood job, its skills and its yield.
    } else if (s.tiles[pos].order !== job && !['farm', 'sow', 'herbs'].includes(job)) setTileOrder(s, pos, job);
    const { person, path } = choice;
    if (person) {
      // Hand over the work already being done here instead of starting a second copy.
      const other = campCrew(s).find(c => c !== person && c.task?.pos === pos && c.task.job === job);
      const work = (other?.task ?? (person.task?.pos === pos && person.task.job === job ? person.task : null))?.work ?? 0;
      if (other) other.task = null;
      startManualWork(s,person,{job,pos,path,work});
    }
    return true;
  }
  function queuePlacement(s, cells, type, rotation, zone) {
    if (s.result || (zone && zone.type !== type)) return 0;
    const turn = rotatableBuilds.includes(type) && Number.isInteger(rotation) ? (rotation % 4 + 4) % 4 : undefined;
    const placements = zone ? zoneEditCells(s, cells, zone, true) : placementCells(s, cells, type, turn);
    let zoneId, settings;
    if (placements.length && Object.hasOwn(zoneIds, type)) {
      if (zone) {
        zoneId = zone.id;
        settings = s.tiles[zoneCells(s, zone)[0]];
      } else {
        const [, nextKey] = zoneIds[type];
        prepareZoneIds(s, type);
        zoneId = s[nextKey]++;
      }
    }
    let count = 0;
    for (const cell of placements) {
      const pos = type === 'dismantle' ? buildingAnchor(s, cell) : cell;
      const tile = s.tiles[pos];
      if (!availableTo(s, pos)) continue;
      if (type === 'cancel') count += Number(setOrder(s, pos, null));
      else if (type === 'fish') {
        setTileOrder(s, pos, type);
        count++;
      }
      else if (buildLayer(type)) {
        const plan = { order: type };
        if (floors.includes(type)) prepareGround(s, pos, plan);
        if (tile.order || linkedPart(tile) && !partBuilt(tile)) ((s.layerQueue ??= {})[pos] ??= []).push(plan);
        else setTileOrder(s, pos, type);
        count++;
      }
      else if (type === 'stockpile') {
        markStockpile(s, pos, zoneId, settings);
        count++;
      }
      else if (type === 'removeStockpile') {
        removeStockpile(s, pos, false);
        count++;
      }
      else if (type === 'clearArea' && canUproot(s, pos)) {
        markUproot(s, pos);
        count++;
      }
      else if (type === 'chopArea' && !tile.order) {
        setTileOrder(s, pos, 'wood');
        count++;
      }
      else if (type === 'mineArea') {
        if (!tile.order) { setTileOrder(s, pos, miningJob(tile)); count++; }
      }
      else if (type === 'berryArea' || type === 'gather') {
        if (!tile.order) { setTileOrder(s, pos, type === 'gather' ? 'gather' : 'forage'); count++; }
      }
      else if (canPlace(s, pos, type, turn)) {
        if (buildLayer(tile.order)) parkLayerOrder(s, pos);
        if (tile.order && !queuedGroundWork(tile)) {
          if (tile.afterCut) {
            tile.afterCut = type;
            if (type === 'field') {
              tile.fieldZoneId = zoneId;
              if (settings?.fieldCrop) tile.fieldCrop = settings.fieldCrop;
            }
            else {
              delete tile.fieldZoneId;
              delete tile.fieldCrop;
              delete tile.fieldKeepsClearance;
            }
            if (turn === undefined) delete tile.orderRotation;
            else tile.orderRotation = turn;
            count++;
            continue;
          }
          setOrder(s, pos, null);
        }
        if (type === 'field' && queuedClearance(tile)) tile.fieldKeepsClearance = true;
        markProject(s, pos, type);
        if (type === 'field') {
          tile.fieldZoneId = zoneId;
          if (settings?.fieldCrop) tile.fieldCrop = settings.fieldCrop;
        }
        if (Object.hasOwn(footprintSizes, type)) {
          reserveBuilding(s, pos, type, turn);
          if (type === 'sleepSpot' && tile.order === type && footprintReady(s, pos)) placeSleepingSpot(s, pos);
        } else if (turn !== undefined) tile.orderRotation = turn;
        count++;
      }
    }
    if (count && type === 'removeStockpile') pruneStockpileNames(s);
    return count;
  }
  const miningJob = tile => oreJobs.find(job => gathering[job].tile === tile?.type);
  const smeltLimit = 4;
  const smeltable = (s, metal) => Object.hasOwn(recipes,metal) &&
    freeStock(s,recipes[metal].ore) >= 2 && freeStock(s,'wood') >= 1;
  const batchSize = count => Number.isInteger(count) && count >= 1 && count <= smeltLimit;
  // A legacy smelt string still represents one pour. The counter includes
  // the current one and never reserves stock ahead of the actual work.
  const poursLeft = tile => !tile.smelt ? 0 : batchSize(tile.smeltCount) ? tile.smeltCount : 1;
  function smeltQuote(s,metal,count=1) {
    if (!batchSize(count) || typeof metal !== 'string' || !Object.hasOwn(recipes,metal)) return null;
    const {ore,name} = recipes[metal];
    return {metal,name,remaining:count,ore,oreNeeded:2*count,woodNeeded:count,
      oreFree:freeStock(s,ore),woodFree:freeStock(s,'wood')};
  }
  function smeltStatus(s,pos) {
    const tile = s.tiles[pos];
    if (!Number.isInteger(pos) || tile?.type !== 'smelter' || !availableTo(s,pos)) return null;
    const quote = smeltQuote(s,tile.smelt,poursLeft(tile));
    if (!quote) return null;
    const crew = campCrew(s), cell = productionCell(s,pos);
    const active = crew.find(c => c.task?.job === 'smelt' && c.task.pos === pos && c.task.metal === tile.smelt);
    const report = (stage,reason) => ({...quote,pos,worker:active?.id ?? null,stage,reason});
    // Floor and roof work delay the next task but don't interrupt a pour already in progress.
    if (tile.order && (!active || hasObjectOrder(tile))) return report('blocked','Завершите или отмените стройку у плавильни');
    if (cell === undefined) return report('blocked','Освободите рабочее место сбоку от плавильни');
    const danger = workZones(s).blocked;
    if (danger.has(pos) || danger.has(cell)) return report('blocked','У плавильни опасно. Расчистите логово');
    const missing = [];
    if (quote.oreFree < 2) missing.push((2-quote.oreFree) + ' ' + materials[quote.ore][1]);
    if (quote.woodFree < 1) missing.push('1 древесины');
    if (missing.length) return report('materials','Для следующей плавки не хватает ' + missing.join(' и '));
    if (active) return report('working',null);
    const craft = crew.filter(c => workPriority(c,'craft'));
    if (!craft.length) return report('craft','Включите «Ремесло» хотя бы одному жителю');
    const available = craft.filter(c => !c.casualty && !c.drafted && !isRecovering(c) && c.patrol === undefined);
    if (!available.length) return report('craft','Ремесленники на лечении или в дозоре. Назначьте ещё одного');
    if (!available.some(c => !workCellTaken(s,c,cell))) return report('blocked','Рабочее место занято. Освободите клетку сбоку');
    const access = paths(s,cell,danger.size ? danger : -1,undefined,runtime.get(s)?.nav ?? navigationGrid(s,!largeMap));
    if (!available.some(c => access[c.pos] >= 0)) return report('blocked','Нет пути к рабочему месту. Откройте проход');
    return report('waiting','Ждёт свободного ремесленника');
  }
  function setSmelt(s, pos, metal, count=1) {
    const tile = s.tiles[pos];
    if (s.result || !Number.isInteger(pos) || tile?.type !== 'smelter' || !availableTo(s,pos) ||
        hasObjectOrder(tile) || !batchSize(count) || (metal === null ? count !== 1 :
          typeof metal !== 'string' || !Object.hasOwn(recipes,metal))) return false;
    for (const c of s.colonists) if (c.task?.job === 'smelt' && c.task.pos === pos && c.task.metal !== metal) c.task = null;
    if (count > 1) tile.smeltCount = count;
    else delete tile.smeltCount;
    if (metal === null) delete tile.smelt;
    else tile.smelt = metal;
    return true;
  }
  function smeltingDemand(s, sites) {
    const need = { copper: 0, iron: 0 };
    for (const pos of sites) {
      const tile = s.tiles[pos];
      const plan = blueprint(tile);
      const key = material(plan);
      if (Object.hasOwn(need, key)) need[key] += queuedSupply(tile, plan);
    }
    if (buildings(s, 'gearBench')) for (const [kind, amount] of Object.entries(outstandingGear(s))) {
      for (const key of Object.keys(need)) need[key] += Math.max(0, amount) * (equipment[kind].cost[key] ?? 0);
    }
    return Object.keys(need).filter(key => need[key] > s.stock[key] && smeltable(s, key));
  }
  function setCut(s, pos, enabled) {
    const tile = s.tiles[pos];
    if (s.result || !availableTo(s, pos) || tile?.type !== 'stonecutter' || tile.order) return false;
    if (enabled) tile.cutNow = true;
    else {
      delete tile.cutNow;
      for (const c of s.colonists) if (c.task?.job === 'cutStone' && c.task.pos === pos) c.task = null;
    }
    return true;
  }
  function markProject(s, pos, type) {
    const tile = s.tiles[pos];
    if (type !== 'platform' && needsClearance(tile)) {
      prepareGround(s, pos);
      tile.afterCut = type;
    } else setTileOrder(s, pos, type);
    if (type !== 'dismantle') displaceStockpile(s, pos);
  }
  function placeSleepingSpot(s, pos) {
    const tile = s.tiles[pos];
    tile.foundation = objectFoundation(tile);
    tile.rotation = tile.orderRotation;
    // The second cell reads its anchor to distinguish a mat from a raised bed.
    changeTile(s, pos, 'sleepSpot');
    placeBuildingParts(s, pos, 'sleepSpot');
    removeStockpile(s, pos);
    clearOrder(s, pos);
  }
  function finishPlantOrder(s, pos) {
    const tile = s.tiles[pos], next = tile.afterCut;
    delete tile.afterCut;
    delete tile.fieldKeepsClearance;
    delete tile.uproot;
    setTileOrder(s, pos, next);
    if (!next) releaseGround(s, pos);
  }
  const illnessWorkRate = (s,c) => c.sick ? discovered(s,'medicine') ? .84 : .68 : 1;
  const treating = (crew, patient) => crew.find(c => c.task?.job === 'heal' && c.task.patient === patient.id);
  function medicalPlan(s, id, ids = []) {
    const crew = campCrew(s), patient = crew.find(c => c.id === id);
    if (s.result || !patient?.sick || patient.casualty) return {reason:'Лечение сейчас не требуется'};
    const current = treating(crew,patient);
    if (current) return {reason:'Лечит · ' + current.name};
    const free = c => canRecover(s,c) && !crisis(c.task) && !c.task?.carrying &&
      !['guard','rescue','capture','lead','heal','recover','firefight','eat'].includes(c.task?.job);
    if (!free(patient)) return {reason:'Пациент сейчас занят'};
    if (!s.stock.meds) return {reason:'Нет лекарств. Соберите травы или назначьте отдых'};
    if (s.stock.meds <= crew.filter(c => c.task?.job === 'heal').length) return {reason:'Все лекарства нужны другим больным'};
    const candidates = crew.filter(c => (ids.length ? ids.includes(c.id) : workPriority(c,'heal')) && free(c))
      .sort((a,b) => Number(a === patient) - Number(b === patient) ||
        workPriority(a,'heal') - workPriority(b,'heal') || Number(b.job === 'heal') - Number(a.job === 'heal') ||
        b.skills.heal.level - a.skills.heal.level || distance(a.pos,patient.pos) - distance(b.pos,patient.pos));
    for (const worker of candidates) {
      const task = treatment(s,worker,patient,paths(s,worker.pos));
      if (task) return {worker,patient,task};
    }
    return {reason:candidates.length ? 'Нет доступного места для лечения' : 'Нужен свободный поселенец с работой «Медицина»'};
  }
  function meetForTreatment(patient,healer,task) {
    if (patient !== healer) patient.task = {job:'recover', healer:healer.id, pos:task.pos, path:task.patientWalk};
    delete task.patientWalk;
  }
  function orderTreatment(s, person, target) {
    if (!Number.isInteger(person) || !Number.isInteger(target)) return false;
    const {worker,patient,task} = medicalPlan(s,target,[person]);
    if (!worker) return false;
    for (const c of new Set([worker,patient])) {
      dropCarriedIfNeeded(s,c);
      clearTactics(c);
    }
    task.manual = true;
    meetForTreatment(patient,worker,task);
    if (worker !== patient) patient.task.manual = true;
    worker.task = task;
    return true;
  }
  function treatment(s, healer, patient, healerPaths) {
    const patientPaths = patient === healer ? healerPaths : paths(s, patient.pos);
    const consulting = [...tilePositions(s, 'infirmary')].flatMap(neighbors);
    const hospital = indoorFurniture(s,...sleepTypes).filter(pos => medicalBed(s.tiles[pos]) && mayUseBed(s,pos,patient) && !s.colonists.some(c => c !== patient && !c.dead &&
      reservesRestSpot(c.task) && c.task.pos === pos));
    const camp = campPosition(s);
    const grounds = passable(s.tiles[camp]) ? [camp] : neighbors(camp);
    const indoors = indoorTiles(s);
    const bedside = ['rest', 'shelter', 'convalesce'].includes(patient.task?.job) && indoors[patient.task.pos] ? patient.task.pos : null;
    const places = new Set([...hospital, ...consulting, ...grounds, ...(bedside === null ? [] : [bedside])]);
    const choices = [];
    for (const pos of places) {
      if (!passable(s.tiles[pos])) continue;
      const healerWalk = route(healerPaths, healer.pos, pos, healer !== patient);
      const patientWalk = route(patientPaths, patient.pos, pos, false);
      if (!healerWalk || !patientWalk) continue;
      const clinic = consulting.includes(pos);
      const bed = hospital.includes(pos);
      const comfort = bed ? 12 : clinic || pos === bedside ? 5 : 0;
      const frost = shelterHours(s) && !indoors[pos] ? 10 : 0;
      choices.push({ pos, healerWalk, patientWalk, clinic, bed, score: Math.max(healerWalk.length, patientWalk.length) - comfort + frost });
    }
    const place = choices.sort((a, b) => a.score - b.score)[0];
    if (!place) return null;
    return { job: 'heal', patient: patient.id, pos: place.pos, path: place.healerWalk, work: 0,
      clinic: place.clinic, hospital: place.bed, rendezvous: true, patientWalk: place.patientWalk };
  }
  const storageGround = tile => bareGround(tile) && !linkedPart(tile) && tile.reinstallFrom === undefined && !hasObjectOrder(tile);
  const storageCell = tile => tile.stockpile && storageGround(tile);
  const preferredStorageRank = 3;
  const stockpileRank = (tile, key) => storageCell(tile) && stockpileAccepts(tile, key) ?
    (tile.stockpilePriority === 'reserve' ? 1 : tile.stockpilePriority ? preferredStorageRank : 2) : 0;
  const stockpilePositions = s => mapOrder(navigationGrid(s).stockpiles).filter(pos => availableTo(s, pos));
  function prepareZoneIds(s, type) {
    const [idKey, nextKey] = zoneIds[type];
    if (s[nextKey] !== undefined) return;
    s[nextKey] = 1;
    const unassigned = new Set();
    s.tiles.forEach((tile, pos) => {
      if (!availableTo(s, pos)) return;
      if (type === 'stockpile' ? tile.stockpile : tile.type === 'field' || blueprint(tile) === 'field') unassigned.add(pos);
    });
    for (const start of unassigned) {
      const id = s[nextKey]++, cells = [start];
      unassigned.delete(start);
      for (let i = 0; i < cells.length; i++) {
        const pos = cells[i];
        s.tiles[pos][idKey] = id;
        for (const near of neighbors(pos)) if (unassigned.delete(near)) cells.push(near);
      }
    }
  }
  function zoneAt(s, pos) {
    const tile = s.tiles[pos];
    if (!availableTo(s, pos)) return null;
    if (tile?.stockpileId !== undefined) return { type: 'stockpile', id: tile.stockpileId };
    if (tile?.fieldZoneId !== undefined) return { type: 'field', id: tile.fieldZoneId };
    return null;
  }
  function inZone(s, pos, zone) {
    const key = zoneIds[zone?.type]?.[0];
    return availableTo(s, pos) && !!key && zone.id !== undefined && s.tiles[pos]?.[key] === zone.id;
  }
  function zoneCells(s, zone) {
    if (!zone || !Number.isInteger(zone.id) || !Object.hasOwn(zoneIds, zone.type)) return [];
    if (zone.type === 'stockpile') return [...stockpilePositions(s)].filter(pos => inZone(s, pos, zone));
    if (largeMap) {
      const nav = navigationGrid(s);
      return [...new Set([...tilePositions(s, 'field'), ...mapOrder(nav.orders)])].filter(pos => inZone(s, pos, zone));
    }
    return s.tiles.flatMap((tile, pos) => availableTo(s, pos) && tile.fieldZoneId === zone.id ? [pos] : []);
  }
  function stockpileCells(s, pos) {
    const zone = zoneAt(s, pos);
    return zone?.type === 'stockpile' ? zoneCells(s, zone) : [];
  }
  function setFieldCrop(s, pos, crop) {
    const zone = zoneAt(s, pos);
    if (s.result || zone?.type !== 'field' || !Object.hasOwn(fieldCrops, crop)) return false;
    for (const cell of zoneCells(s, zone)) {
      if (crop === 'grain') delete s.tiles[cell].fieldCrop;
      else s.tiles[cell].fieldCrop = crop;
    }
    return true;
  }
  function winterSowing(s) {
    let changed = false;
    for (const zone of fieldDirectory(s)) {
      if (zone.crop !== 'roots' && setFieldCrop(s,zone.pos,'roots')) changed = true;
    }
    return changed;
  }
  // The mark belongs to one standing crop, never to the zone's next sowing.
  // Judge both ripeness and frost on the tick the farmer finishes the work.
  function earlyYield(s,tile) {
    const crop = fieldCrops[plantedCrop(tile)];
    return Math.min(Math.ceil(crop.yield / 2), s.weather === 'cold' ? crop.cold : crop.yield);
  }
  function gleanDanger(s,pos) {
    return workZones(s).blocked.has(pos) || nearFire(s,pos) || leisureDanger(s,pos);
  }
  function gleanStatus(s,pos) {
    const worker = campCrew(s).find(c => c.task?.job === 'farm' && c.task.pos === pos);
    return inspectGlean(s,pos,worker);
  }
  function inspectGlean(s,pos,worker) {
    if (!Number.isInteger(pos)) return null;
    const tile = s.tiles[pos];
    if (tile?.type !== 'field' || tile.fieldZoneId === undefined || !availableTo(s,pos)) return null;
    const {stage,progress,remaining} = cropStatus(s,tile);
    const crop = plantedCrop(tile), {yield:ripe,cold} = fieldCrops[crop];
    const ordered = !!tile.glean;
    const reason = s.result ? 'Игра завершена' : hasObjectOrder(tile) ? 'На клетке уже есть заказ' :
      stage === 'fallow' ? 'Грядка пуста' : stage === 'ripe' ? 'Урожай уже созрел' :
      stage !== 'green' ? 'Ранний сбор доступен с 60% роста' :
      worker && !ordered ? 'Земледелец уже собирает урожай' :
      gleanDanger(s,pos) ? 'У грядки опасно' : null;
    const early = earlyYield(s,tile);
    const amount = stage === 'ripe' ? (s.weather === 'cold' ? cold : ripe) : early;
    const ripeByDawn = remaining !== null && remaining <= DAY - s.tick % DAY;
    return {pos,zone:tile.fieldZoneId,crop,progress,remaining,early,ripe,cold,amount,ripeByDawn,
      ordered,reason,worker:worker?.id ?? null};
  }
  function gleanOptions(s) {
    // A city can have hundreds of standing crops. Index the active farmers
    // once when refreshing the forecast, without scanning the roster per row.
    const options = [], workers = new Map();
    for (const c of campCrew(s)) if (c.task?.job === 'farm') workers.set(c.task.pos,c);
    for (const pos of tilePositions(s,'field')) {
      const tile = s.tiles[pos];
      if (!tile.glean && cropStage(s,tile) !== 'green') continue;
      const row = inspectGlean(s,pos,workers.get(pos));
      if (row && (row.ordered || !row.reason)) options.push(row);
    }
    // Keep cancellations reachable even when another plant is more attractive.
    return options.sort((a,b) => b.ordered-a.ordered || (b.early-b.cold)-(a.early-a.cold) ||
      b.remaining-a.remaining || a.pos-b.pos);
  }
  function setGlean(s,pos,enabled) {
    if (s.result || typeof enabled !== 'boolean') return false;
    const status = gleanStatus(s,pos);
    if (!status || status.ordered === enabled || enabled && status.reason) return false;
    if (enabled) s.tiles[pos].glean = true;
    else {
      delete s.tiles[pos].glean;
      for (const c of campCrew(s))
        if (c.task?.job === 'farm' && c.task.glean && c.task.pos === pos) c.task = null;
    }
    return true;
  }
  function canFinishHarvest(s,task,tile) {
    if (task.glean && (!tile.glean || !availableTo(s,task.pos) || gleanDanger(s,task.pos))) return false;
    const stage = cropStage(s,tile);
    if (stage === 'ripe') return true;
    if (stage !== 'green' || tile.type !== 'field' || tile.fieldZoneId === undefined) return false;
    return task.glean || (task.emergencyGather || task.ripening) && plantedCrop(tile) === 'roots';
  }
  function recordGlean(s,c,pos,amount,label,early) {
    const field = s.tiles[pos].fieldZoneId;
    const title = early ? 'ранний сбор с поля ' + field : 'поле ' + field + ' успело созреть';
    const entry = note(s,c.name + ' · ' + title + ' · ' + label + '. В запасе учтём после доставки.',
      early ? 'story' : 'good','camp',{person:c.id});
    entry.glean = {amount,pos,person:c.id,early};
    recordWinterHelp(s,early?'early':'ripe',amount);
  }
  function fieldDirectory(s) {
    const zones = new Map();
    for (const pos of new Set([...tilePositions(s, 'field'), ...orderedPositions(s)])) {
      const tile = s.tiles[pos], id = tile.fieldZoneId;
      if (id === undefined) continue;
      let zone = zones.get(id);
      if (!zone) {
        zone = { id, pos, crop: fieldCrop(tile), cells: 0, queued: 0, ripe: 0, empty: 0, next: null, nextCrop: null };
        zones.set(id, zone);
      }
      zone.cells++;
      if (tile.type !== 'field') { zone.queued++; continue; }
      const growing = cropStatus(s, tile);
      if (growing.stage === 'ripe') zone.ripe++;
      else if (growing.stage === 'fallow') zone.empty++;
      else if (zone.next === null || growing.remaining < zone.next) {
        zone.next = growing.remaining;
        zone.nextCrop = plantedCrop(tile);
      }
    }
    return [...zones.values()].sort((a, b) => a.id - b.id);
  }
  function renameStockpile(s, pos, label) {
    const zone = zoneAt(s, pos);
    if (s.result || zone?.type !== 'stockpile' || typeof label !== 'string') return false;
    const name = [...label.trim().replace(/\s+/g, ' ')].slice(0, 30).join('');
    if ((s.stockpileNames?.[zone.id] ?? '') === name) return false;
    if (name) (s.stockpileNames ??= {})[zone.id] = name;
    else delete s.stockpileNames[zone.id];
    return true;
  }
  function stockpileDirectory(s) {
    const entries = new Map();
    for (const pos of stockpilePositions(s)) {
      const tile = s.tiles[pos], id = tile.stockpileId;
      if (id === undefined) continue;
      let zone = entries.get(id);
      if (!zone) {
        zone = { id, pos, name: s.stockpileNames?.[id] ?? '', filter: tile.stockpileFilter ?? 'all',
          priority: tile.stockpilePriority ?? false, cells: 0, occupied: 0, incoming: 0 };
        entries.set(id, zone);
      }
      zone.cells++;
    }
    for (const { pos } of s.stacks) {
      const zone = entries.get(s.tiles[pos]?.stockpileId);
      if (zone) zone.occupied++;
    }
    for (const { task } of campCrew(s)) {
      if (task?.job !== 'deliver') continue;
      const zone = entries.get(s.tiles[task.pos]?.stockpileId);
      if (zone) zone.incoming++;
    }
    return [...entries.values()].sort((a, b) => a.id - b.id);
  }
  function pruneStockpileNames(s) {
    if (!s.stockpileNames) return;
    const remaining = new Set([...stockpilePositions(s)].map(pos => s.tiles[pos].stockpileId));
    for (const id of Object.keys(s.stockpileNames)) if (!remaining.has(Number(id))) delete s.stockpileNames[id];
    if (!Object.keys(s.stockpileNames).length) delete s.stockpileNames;
  }
  function zoneEditCells(s, cells, zone, expand) {
    if (s.result || !cells.length || !zone || !Number.isInteger(zone.id) || !Object.hasOwn(zoneIds, zone.type)) return [];
    const selected = [...new Set(cells)];
    if (!expand) return selected.filter(pos => inZone(s, pos, zone));
    const candidates = new Set(placementCells(s, selected, zone.type));
    const added = [];
    for (const pos of candidates) {
      if (!neighbors(pos).some(near => inZone(s, near, zone))) continue;
      added.push(pos);
      candidates.delete(pos);
    }
    for (let i = 0; i < added.length; i++) {
      for (const near of neighbors(added[i])) if (candidates.delete(near)) added.push(near);
    }
    return added;
  }
  function editZone(s, cells, zone, expand) {
    if (!zone) return 0;
    if (expand) return queuePlacement(s, cells, zone.type, undefined, zone);
    const removed = zoneEditCells(s, cells, zone, false);
    for (const pos of removed) {
      if (zone.type === 'stockpile') removeStockpile(s, pos, false);
      else {
        const tile = s.tiles[pos];
        if (tile.fieldKeepsClearance && tile.afterCut === 'field') {
          delete tile.afterCut;
          delete tile.fieldKeepsClearance;
        } else if (tile.order) setOrder(s, pos, null);
        if (tile.type === 'field') {
          changeTile(s, pos, tile.foundation ?? 'grass');
          delete tile.foundation;
          delete tile.builtCost;
          for (const c of s.colonists) if (c.task?.pos === pos && ['farm', 'sow'].includes(c.task.job)) c.task = null;
        }
        delete tile.fieldZoneId;
        delete tile.fieldCrop;
      }
    }
    if (removed.length && zone.type === 'stockpile') pruneStockpileNames(s);
    return removed.length;
  }
  function setStockpileRules(s, pos, filter, priority) {
    if (s.result || typeof priority !== 'boolean' && priority !== 'reserve') return false;
    const choices = new Set(Array.isArray(filter) ? filter : [filter]);
    if ([...choices].some(choice => typeof choice !== 'string' || !Object.hasOwn(stockpileFilters, choice))) return false;
    const ordered = Object.keys(stockpileFilters).filter(choice => choices.has(choice));
    const selection = ordered.length === 1 ? ordered[0] : ordered;
    const cells = stockpileCells(s, pos);
    if (!cells.length) return false;
    for (const cell of cells) {
      const tile = s.tiles[cell];
      if (selection === 'all') delete tile.stockpileFilter;
      else tile.stockpileFilter = selection;
      if (priority) tile.stockpilePriority = priority;
      else delete tile.stockpilePriority;
    }
    const affected = new Set(cells);
    for (const person of campCrew(s)) {
      const task = person.task;
      if (task?.job === 'deliver' && person.carry && affected.has(task.pos) &&
          !stockpileAccepts(s.tiles[task.pos], person.carry.key)) person.task = null;
    }
    return true;
  }
  function markStockpile(s, pos, id, settings) {
    const tile = s.tiles[pos];
    claim(s, pos);
    tile.stockpile = true;
    tile.stockpileId = id;
    if (settings?.stockpileFilter) tile.stockpileFilter = settings.stockpileFilter;
    if (settings?.stockpilePriority) tile.stockpilePriority = settings.stockpilePriority;
    const nav = navigation.get(s);
    if (nav) indexCell(nav.stockpiles, pos, true);
    const pile = pileAt(s, pos);
    if (pile && stockpileAccepts(tile, pile.key)) {
      s.piles.splice(s.piles.indexOf(pile), 1);
      storeCargo(s, pos, pile.key, pile.amount, pile.wear, pile.badMeals);
    }
  }
  function displaceStockpile(s, pos) {
    const tile = s.tiles[pos];
    if (!tile.stockpile) return;
    const { stockpileId, stockpileFilter, stockpilePriority } = tile;
    const name = s.stockpileNames?.[stockpileId];
    removeStockpile(s, pos);
    // Keep only the zoning data. The goods remain real piles that workers can take.
    tile.priorStorage = { stockpileId, stockpileFilter, stockpilePriority, name };
  }
  function restoreStockpile(s, pos) {
    const tile = s.tiles[pos], prior = tile.priorStorage;
    if (!prior) return;
    delete tile.priorStorage;
    if (!storageGround(tile)) return;
    const id = prior.stockpileId;
    const other = stockpilePositions(s).find(cell => s.tiles[cell].stockpileId === id);
    if (other === undefined && prior.name) (s.stockpileNames ??= {})[id] = prior.name;
    markStockpile(s, pos, id, s.tiles[other] ?? prior);
  }
  function removeStockpile(s, pos, pruneName = true) {
    const tile = s.tiles[pos];
    const named = s.stockpileNames?.[tile.stockpileId];
    delete tile.priorStorage;
    delete tile.stockpile;
    delete tile.stockpileId;
    delete tile.stockpileFilter;
    delete tile.stockpilePriority;
    const nav = navigation.get(s);
    if (nav) indexCell(nav.stockpiles, pos, false);
    releaseGround(s, pos);
    emptyStorage(s, pos);
    if (pruneName && named) pruneStockpileNames(s);
    for (const person of s.colonists) {
      if (person.task?.job === 'deliver' && person.task.pos === pos) person.task = null;
    }
  }
  function storageCount(s) {
    let count = 0;
    for (const pos of stockpilePositions(s)) if (storageCell(s.tiles[pos])) count++;
    return count;
  }
  function placeStarterSupplies(s) {
    const camp = campPosition(s), occupied = new Set(s.colonists.map(person => person.pos));
    const nearby = new Set([camp + 1, camp + W + 1, camp + 2 * W + 1, ...neighbors(camp), ...neighbors(camp).flatMap(neighbors)]);
    const cells = [...nearby].filter(pos => pos !== camp && !occupied.has(pos) && bareGround(s.tiles[pos]) &&
      !s.trails.locations.some(site => site.pos === pos));
    for (const key of ['wood', 'food', 'meds']) {
      const pos = cells.shift();
      if (pos !== undefined && s.stock[key] > 0) s.stacks.push({ pos, key, amount: s.stock[key] });
    }
  }
  const pileAt = (s, pos, key) => s.piles.find(pile => pile.pos === pos && (key === undefined ? !isBody(pile.key) : pile.key === key));
  const stackAt = (s, pos) => s.stacks.find(stack => stack.pos === pos);
  // Only stacks containing a bad bowl need a parallel queue. Null slots
  // preserve serving order when a clean and a contaminated batch meet.
  function takeBowls(item,count) {
    if (!item.badMeals) return;
    const bowls=item.badMeals.splice(0,count);
    if (!item.badMeals.some(Boolean)) delete item.badMeals;
    if (bowls.some(Boolean)) return bowls;
  }
  function appendBowls(item,bowls) {
    if (!bowls?.some(Boolean)) return;
    const queue=item.badMeals ??= [];
    while (queue.length<item.amount) queue.push(null);
    queue.push(...bowls);
  }
  function withdrawCargo(s, items, item, amount, destination) {
    const taken = Math.min(item.amount, amount);
    if (taken <= 0) return 0;
    const bowls=takeBowls(item,taken);
    if (destination && bowls) appendBowls(destination,bowls);
    item.amount -= taken;
    if (!item.amount) items.splice(items.indexOf(item), 1);
    const resource = stockKey(item.key);
    if (items === s.stacks && resource) s.stock[resource] -= taken;
    return taken;
  }
  function takeItem(s, pos, key) {
    const pile = pileAt(s, pos, key);
    const item = pile ?? stackAt(s, pos);
    if (!item || item.key!==key) return null;
    const bowl=key==='meal'?inheritWear({key,amount:0},item.wear):null;
    if (!withdrawCargo(s,pile?s.piles:s.stacks,item,1,bowl)) return null;
    if (bowl) bowl.amount=1;
    return bowl ?? item;
  }
  // Weapons keep their original fields for old saves and tactical orders.
  const equipped = (c, slot) => slot === 'weapon' ? c.gear : c.apparel?.[slot]?.kind;
  const equipmentOrder = (c, slot) => slot === 'weapon' ? c.gearOrder : c.apparelOrders?.[slot];
  const ordersFor = c => [c.gearOrder, ...Object.values(c.apparelOrders ?? {})].filter(kind => Object.hasOwn(equipment, kind));
  function clearEquipmentOrder(c, slot) {
    if (slot === 'weapon') delete c.gearOrder;
    else if (c.apparelOrders) delete c.apparelOrders[slot];
  }
  function roleWeapon(s,role) {
    return combatRoles[role].weapons.findLast(kind => {
      const research=equipment[kind].roleResearch ?? equipment[kind].research;
      return !research || discovered(s,research);
    });
  }
  function updateRoleWeapon(s,c) {
    const role=c.combatRole;
    if (!role) return;
    const target=roleWeapon(s,role), weapons=combatRoles[role].weapons;
    if (target===c.gearOrder || weapons.indexOf(c.gear)>=weapons.indexOf(target)) return;
    // An order already being crafted or carried still belongs to this resident.
    if (c.gearOrder && !['bench','materials','queued'].includes(gearStatus(s,c))) return;
    // Keep serviceable equipment until the replacement has been collected.
    c.gearOrder=target;
  }
  function setCombatRole(s,id,role) {
    const c=living(s).find(person=>person.id===id);
    if (!c || s.result || role!==null && (typeof role!=='string' || !Object.hasOwn(combatRoles,role)) ||
        (c.combatRole ?? null)===role) return false;
    if (c.gearOrder) setEquipmentOrder(s,id,null);
    if (role===null) delete c.combatRole;
    else {
      c.combatRole=role;
      updateRoleWeapon(s,c);
    }
    return true;
  }
  function setEquipmentOrder(s, id, kind, slot = equipment[kind]?.slot ?? 'weapon') {
    const c = living(s).find(person => person.id === id);
    if (!c || s.result || !Object.hasOwn(equipmentSlots, slot) ||
        kind !== null && (equipment[kind]?.slot !== slot || equipped(c, slot) === kind) ||
        (equipmentOrder(c, slot) ?? null) === kind ||
        equipment[kind]?.research && !discovered(s,equipment[kind].research)) return false;
    if (slot==='weapon') delete c.combatRole;
    if (c.task?.job === 'equip' && c.task.key === gearKey(equipmentOrder(c, slot))) c.task = null;
    if (kind === null) clearEquipmentOrder(c, slot);
    else if (slot === 'weapon') c.gearOrder = kind;
    else (c.apparelOrders ??= {})[slot] = kind;
    return true;
  }
  function dropEquipment(s, c, slot) {
    const kind = equipped(c, slot);
    if (!kind) return;
    if (slot !== 'weapon') {
      addPile(s, c.pos, gearKey(kind), 1, undefined, c.apparel[slot].wear);
      delete c.apparel[slot];
      return;
    }
    addPile(s, c.pos, gearKey(kind), 1, undefined, c.gearWear);
    delete c.gear;
    delete c.gearWear;
    delete c.shieldReadyAt;
    delete c.slingReadyAt;
    clearTactics(c);
  }
  function leaveBody(s, c) {
    c.body = { clothed: !!Object.keys(c.apparel ?? {}).length };
    if (c.body.clothed) c.body.apparel = c.apparel;
    delete c.apparel;
    delete c.apparelOrders;
    if (c.gear) c.body.gear = c.gear;
    if (c.gearWear) c.body.gearWear = c.gearWear;
    delete c.gear;
    delete c.gearWear;
    delete c.shieldReadyAt;
    delete c.slingReadyAt;
    clearTactics(c);
    addPile(s, c.pos, bodyKey(c), 1);
  }
  function bodyLocation(s, key) {
    const item = s.piles.find(pile => pile.key === key);
    if (item) return { item, pos: item.pos };
    const stored = s.stacks.find(stack => stack.key === key);
    if (stored) return { item: stored, pos: stored.pos, stored: true };
    const carrier = campCrew(s).find(person => person.carry?.key === key);
    return carrier ? { carrier, pos: carrier.pos } : null;
  }
  function setBodyOrder(s, key, order) {
    const body = bodyOwner(s, key)?.body;
    if (s.result || !body || body.grave !== undefined || ![null, 'strip', 'bury'].includes(order) ||
        (body.order ?? null) === order || order === 'strip' && !body.clothed && !body.gear) return false;
    if (order === null) delete body.order;
    else body.order = order;
    for (const c of campCrew(s)) {
      if (c.carry?.key === key) { dropCarried(s, c); c.task = null; }
      else if (c.task?.key === key && (c.task.job === 'haul' || bodyJobs.includes(c.task.job))) c.task = null;
    }
    return true;
  }
  const emptyGrave = tile => tile.type === 'grave' && tile.buried === undefined && !tile.order;
  const hasOpenGrave = s => [...tilePositions(s, 'grave')].some(pos => emptyGrave(s.tiles[pos]));
  function burialDestination(s, c, previous, key) {
    const reserved = new Set(campCrew(s).filter(worker => worker !== c && worker.task?.job === 'buryBody')
      .map(worker => worker.task.pos));
    let pos;
    for (const cell of tilePositions(s, 'grave')) {
      if (emptyGrave(s.tiles[cell]) && !reserved.has(cell) && previous[cell] >= 0 &&
          (pos === undefined || previous.steps[cell] < previous.steps[pos])) pos = cell;
    }
    return pos === undefined ? null : { job: 'buryBody', pos, key, path: route(previous, c.pos, pos, false) };
  }
  function bodyAt(s, pos, key) {
    return !!pileAt(s, pos, key) || stackAt(s, pos)?.key === key;
  }
  function finishBodyWork(s, c, task, person) {
    const { job, pos, key } = task, body = person.body;
    c.task = null;
    if (job === 'stripBody') {
      // Only legacy saves have a generic outfit instead of individual items.
      if (body.clothed && !body.apparel) addPile(s, pos, 'clothing', 1);
      if (body.gear) addPile(s, pos, gearKey(body.gear), 1, undefined, body.gearWear);
      for (const item of Object.values(body.apparel ?? {})) addPile(s, pos, gearKey(item.kind), 1, undefined, item.wear);
      delete body.apparel;
      body.clothed = false;
      delete body.gear;
      delete body.gearWear;
      note(s, c.name + ' снимает вещи с тела. Погибший поселенец · ' + person.name + '.', 'story', 'people', { person: person.id, companion: c.id });
    } else if (job === 'collectBody') {
      const destination = burialDestination(s, c, paths(s, c.pos), key);
      if (!destination || !takeItem(s, pos, key)) return;
      c.carry = { key, amount: 1 };
      c.task = destination;
      return;
    } else {
      s.tiles[pos].buried = person.id;
      body.grave = pos;
      delete c.carry;
      note(s, c.name + ' завершает погребение. Погибший поселенец · ' + person.name + '.', 'story', 'people', { person: person.id, companion: c.id });
    }
    delete body.order;
    award(s, c, 'haul', 2);
  }
  function unequip(s, id, slot = 'weapon') {
    const c = campCrew(s).find(person => person.id === id);
    if (!c || !Object.hasOwn(equipmentSlots, slot) || !equipped(c, slot) || s.result || c.drafted || c.defense || c.task?.job === 'guard' || journeyOf(s, c)) return false;
    if (slot==='weapon' && c.combatRole) setCombatRole(s,id,null);
    dropEquipment(s, c, slot);
    return true;
  }
  const gearAffordable = (s, kind) => Object.hasOwn(equipment, kind) &&
    Object.entries(equipment[kind].cost).every(([material, amount]) => s.stock[material] >= amount);
  function outstandingGear(s) {
    const pending = {};
    const people = living(s);
    for (const c of people) for (const kind of ordersFor(c)) pending[kind] = (pending[kind] ?? 0) + 1;
    if (!Object.keys(pending).length) return pending;
    for (const item of [...s.piles, ...s.stacks, ...people.map(c => c.carry)]) {
      const kind = equipmentItems[item?.key];
      if (Object.hasOwn(pending, kind)) pending[kind] -= item.amount;
    }
    return pending;
  }
  function gearStatus(s, c, slot = 'weapon') {
    const kind = equipmentOrder(c, slot);
    if (!Object.hasOwn(equipment, kind)) return null;
    const key = gearKey(kind);
    if (c.task?.job === 'equip' && c.task.key === key) return 'pickup';
    const reserved = new Set(campCrew(s).filter(person => person.task?.job === 'equip' && person.task.key === key)
      .map(person => person.task.pos));
    if (s.piles.some(item => item.key === key && !reserved.has(item.pos)) ||
        s.stacks.some(item => item.key === key && !reserved.has(item.pos))) return 'ready';
    if ((outstandingGear(s)[kind] ?? 0) <= 0) return 'claimed';
    if (campCrew(s).some(person => person.task?.job === 'makeGear' && person.task.gear === kind)) return 'crafting';
    if (!buildings(s, 'gearBench')) return 'bench';
    if (!gearAffordable(s, kind)) return 'materials';
    return 'queued';
  }
  function gearBenchPlanned(s) {
    if (buildings(s, 'gearBench')) return true;
    return [...orderedPositions(s)].some(pos => blueprint(s.tiles[pos]) === 'gearBench');
  }
  function carcassCount(s) {
    return [...s.piles, ...s.stacks, ...living(s).map(person => person.carry)]
      .reduce((count, item) => count + (isCarcass(item?.key) ? item.amount : 0), 0);
  }
  function carcassReserved(s, pos, worker) {
    return campCrew(s).some(person => person !== worker && person.task?.job === 'butcher' && person.task.source === pos);
  }
  function mealCount(s) {
    const count = items => items.reduce((total, item) => total + (item?.key === 'meal' ? item.amount : 0), 0);
    return count(s.piles) + count(s.stacks) + count(living(s).map(person => person.carry));
  }
  function meatStock(s) {
    const totals = {};
    for (const { key, amount } of s.stacks) if (isMeat(key)) totals[key] = (totals[key] ?? 0) + amount;
    return totals;
  }
  const driedCount = items => items.reduce((total, item) => total + (item.key === 'jerky' ? item.amount : 0), 0);
  const driedStock = s => driedCount(s.stacks);
  const driedReserve = 8;
  const driedSpace = s => driedReserve - driedStock(s) - driedCount(s.piles) -
    driedCount(living(s).flatMap(c => c.carry ? [c.carry] : []));
  const dryingRoom = s => Math.min(s.stock.food - campCrew(s).length * 2, driedSpace(s));
  const canDryMeat = s => dryingRoom(s) > 0 && s.stacks.some(stack => isMeat(stack.key) && stack.amount > 0);
  function finishDrying(s, c, task) {
    const raw = task.input ? c.carry : s.stacks.find(stack => isMeat(stack.key) && stack.amount > 0);
    const amount = Math.min(2, raw?.amount ?? 0, task.input ? driedSpace(s) : dryingRoom(s));
    if (amount <= 0) return;
    if (task.input) {
      raw.amount -= amount;
      if (!raw.amount) delete c.carry;
    } else withdrawCargo(s, s.stacks, raw, amount);
    addPile(s, c.pos, 'jerky', amount);
    effect(s, task.pos, 'harvest', '+' + amount + ' сушёного мяса');
  }
  function inputReserved(s, item, stored, worker) {
    return s.colonists.reduce((amount, person) => {
      if (person === worker || person.dead) return amount;
      const task = person.task;
      if (task?.job === 'eat' && task.source === item.pos && (task.key ?? 'meal') === item.key) return amount + 1;
      const input = task?.input;
      return input?.source === item.pos && input.key === item.key && input.stored === stored ?
        amount + input.amount : amount;
    }, 0);
  }
  function unplacedStock(s, key) {
    return s.stock[key] - s.stacks.reduce((total, item) => total + (stockKey(item.key) === key ? item.amount : 0), 0);
  }
  // Long-term projects and machinery only draw from stock that no resident
  // has reserved for a pickup. Cargo in hand is already outside the stock.
  function freeStock(s, key) {
    let remaining = s.stock[key] ?? 0;
    for (const c of s.colonists) {
      const input = c.task?.input;
      if (!c.dead && (input?.virtual || input?.stored) && stockKey(input.key) === key) remaining -= input.amount;
    }
    return Math.max(0, remaining);
  }
  function spendFreeStock(s, key, amount) {
    const stock = s.stacks.filter(item => stockKey(item.key) === key);
    if (key === 'food') stock.sort((a,b) => Number(a.key === 'jerky') - Number(b.key === 'jerky'));
    for (const item of stock) {
      const free = item.amount - inputReserved(s, item, true);
      if (free > 0) amount -= withdrawCargo(s, s.stacks, item, Math.min(amount, free));
      if (!amount) return;
    }
    s.stock[key] -= amount;
  }
  const foodJob = job => job === 'cook' || job === 'dryMeat';
  function findRecipeInput(s, c, task, previous) {
    const drying = task.job === 'dryMeat', feeding = task.job === 'feed';
    if (feeding && s.stock.food <= fodderReserve(s)) return null;
    const limit = drying ? Math.min(2, dryingRoom(s)) : task.job==='cook' ? cookingBatch(s,task.pos) : 1;
    if (limit <= 0) return null;
    let best = null, bestScore = Infinity;
    for (const items of drying ? [s.stacks] : [s.stacks, s.piles]) {
      const stored = items === s.stacks;
      for (const item of items) {
        const gap = distance(item.pos, task.pos);
        const acceptable = drying ? isMeat(item.key) : feeding ? fodderKey(item.key) : stockKey(item.key) === 'food';
        if (!acceptable || !stored && gap > 6) continue;
        const amount = Math.min(limit, item.amount - inputReserved(s, item, stored, c));
        if (amount <= 0) continue;
        const pickup = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
        if (pickup === undefined) continue;
        const score = previous.steps[pickup] + gap + (item.key === 'jerky' ? 16 : isMeat(item.key) ? 0 : 6);
        if (score >= bestScore) continue;
        bestScore = score;
        best = { input: { key: item.key, amount, source: item.pos, stored }, pickup, gap };
      }
    }
    if (best || drying) return best;
    const available = unplacedStock(s,'food') - virtualInputsReserved(s,'food',c);
    return available>0 ? { input: { key:'food', amount:Math.min(limit,available), virtual:true } } : null;
  }
  function virtualInputsReserved(s, key, worker) {
    return campCrew(s).reduce((total, person) => {
      const input = person.task?.input;
      return person !== worker && input?.virtual && input.key === key ? total + input.amount : total;
    }, 0);
  }
  const inputSource = (s, input) => input.stored ? stackAt(s, input.source) : pileAt(s, input.source, input.key);
  function recipeInputReady(s, c, task) {
    const { input, job } = task;
    if (!input) return job === 'cook' ? s.stock.food > 0 : job === 'dryMeat' && canDryMeat(s);
    if (job === 'feed' && (input.virtual || input.source !== undefined) && s.stock.food <= fodderReserve(s)) return false;
    if (input.virtual) return unplacedStock(s, 'food') >= input.amount;
    if (input.source === undefined) return c.carry?.key === input.key && (job !== 'dryMeat' || driedSpace(s) > 0);
    const item = inputSource(s, input);
    return item?.key === input.key && item.amount > 0 && (job !== 'dryMeat' || dryingRoom(s) > 0);
  }
  function pickWorkInput(s, c, task) {
    const { input } = task;
    const items = input.stored ? s.stacks : s.piles;
    const item = inputSource(s, input);
    const destination = task.workCell ?? task.supplyEnd;
    const path = task.treat ? route(foodPaths(s,c.pos,paths(s,c.pos)),c.pos,destination,false) :
      destination !== undefined ? findPath(s, c.pos, destination) :
      route(paths(s, c.pos), c.pos, task.pos, outsideBuilding(buildingCells(s, task.pos)));
    const amount = Math.min(input.amount, item?.amount ?? 0, task.job === 'dryMeat' ? dryingRoom(s) : input.amount);
    if (!path || item?.key !== input.key || amount <= 0 || c.carry) { c.task = null; return; }
    c.carry = inheritWear({ key: input.key, amount: withdrawCargo(s, items, item, amount) }, item.wear);
    transferCargo(s,c,item.pos,true,c.carry,input.stored ? 'stack' : 'pile');
    input.amount = amount;
    delete input.source;
    delete input.stored;
    task.path = path;
  }
  const queuedSupply = (tile, plan) => Math.max(0, (tile.buildCost ?? tile.delivered ?? project(plan)?.cost ?? 0) - (tile.delivered ?? 0));
  const buildCost = (tile, c) => tile.buildCost ?? tile.delivered ?? cost(tile, c);
  const buildDue = (tile, c) => Math.max(0, buildCost(tile, c) - (tile.delivered ?? 0));
  function buildingSupply(s, pos, type) {
    // Layer orders can already have deliveries when a new blueprint takes
    // priority on the same cell. Read the materials belonging to that order.
    const queued = type && s.layerQueue?.[pos]?.find(plan => plan.order === type);
    const tile = queued || (type && blueprint(s.tiles[pos]) === type ? s.tiles[pos] : s.tiles[buildingAnchor(s, pos)]);
    const plan = tile && blueprint(tile);
    return plan && (!type || type === plan) ?
      { received: tile.delivered ?? 0, required: tile.buildCost ?? tile.delivered ?? project(plan).cost ?? 0 } : null;
  }
  function findBuildInput(s, c, task, previous, tile = s.tiles[task.pos], exclude = c) {
    const due = buildDue(tile, c), key = material(task.project);
    let best = null, shortest = Infinity;
    for (const items of [s.stacks, s.piles]) {
      const stored = items === s.stacks;
      for (const item of items) {
        if (item.key !== key || !stored && distance(item.pos, task.pos) > 8) continue;
        const amount = Math.min(due, 8, item.amount - inputReserved(s, item, stored, exclude));
        if (amount <= 0) continue;
        const pickup = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
        if (pickup === undefined) continue;
        const steps = previous.steps[pickup] + distance(item.pos, task.end);
        if (steps >= shortest) continue;
        shortest = steps;
        best = { input: { source: item.pos, stored, key, amount }, pickup, steps };
      }
    }
    if (best) return best;
    const available = unplacedStock(s, key) - virtualInputsReserved(s, key, exclude);
    return available >= due ? { input: { virtual: true, key, amount: due } } : null;
  }
  function buildInputReady(s, c, task, tile) {
    const due = buildDue(tile, c);
    if (!due) return true;
    const { input } = task;
    if (!input) return s.stock[material(tile.order)] >= due;
    if (input.key !== material(tile.order)) return false;
    if (input.virtual) return unplacedStock(s, input.key) >= due;
    if (input.source === undefined) return c.carry?.key === input.key && c.carry.amount > 0;
    const source = inputSource(s, input);
    return source?.key === input.key && source.amount > 0;
  }
  function supplyConstruction(s, c, task, tile) {
    const need = buildDue(tile, c), key = material(tile.order);
    if (task.input && !task.input.virtual && need) {
      const amount = Math.min(need, c.carry.amount);
      transferCargo(s,c,task.pos,false,{ key, amount },'site');
      tile.buildCost ??= buildCost(tile, c);
      tile.delivered = (tile.delivered ?? 0) + amount;
      c.carry.amount -= amount;
      if (!c.carry.amount) delete c.carry;
      effect(s, task.pos, 'delivery', '+' + amount + ' ' + haulLabels[key]);
      return !buildDue(tile, c);
    }
    if (need || tile.delivered === undefined) {
      tile.delivered = (tile.delivered ?? 0) + need;
      if (task.input?.virtual) s.stock[key] -= need;
      else spendStock(s, key, need);
    }
    return true;
  }
  const firmFooting = tile => tile.floor || tile.type === 'path' || tile.type === 'bridge';
  // Count both directions across a shared edge. A slow crossing, a turn
  // in place, or a pause to pick up a load must not inflate traffic.
  const freightEdge = (a,b) => Math.min(a,b) * 2 + Number(Math.abs(a-b) === W);
  function freightPlan(s) {
    const example = s.dayReport?.trips.freight;
    if (s.result || !example || example.path.length < 5) return null;
    const {path,traffic} = example;
    const sight = vision(s);
    const supports = path.map(pos => {
      const tile = s.tiles[pos];
      if (!tile || !availableTo(s,pos) || tile.order || entrances.includes(tile.type) ||
          sight && !sight.visible[pos] && ownerOf(s,pos) !== colonyId(s) || fireAt(s,pos)) return false;
      return firmFooting(tile) || bareGround(tile) && canPlace(s,pos,'floor');
    });
    let best;
    // Transport stride needs three consecutive level cells, in a straight
    // line. Prefer links that connect several busy stretches with less wood.
    for (let i=0;i+4<path.length;i++) {
      const cells = [];
      let passes = Infinity, gain = 0;
      for (let j=i;j<path.length && j<i+9;j++) {
        const pos = path[j];
        if (!supports[j] || j>i && distance(pos,path[j-1]) !== 1 ||
            j>i+1 && pos !== 2*path[j-1]-path[j-2]) break;
        if (!firmFooting(s.tiles[pos])) cells.push(pos);
        if (j>i) passes = Math.min(passes,traffic?.[j-1] ?? 1);
        if (j>i+1 && cells.length && [pos,path[j-1],path[j-2]].some(cell=>!firmFooting(s.tiles[cell]))) {
          gain += Math.min(traffic?.[j-1] ?? 1,traffic?.[j-2] ?? 1);
        }
        if (j<i+4 || !gain || best && (gain<best.gain || gain===best.gain && cells.length>=best.cells.length)) continue;
        best = {cells:cells.slice(),passes,gain};
      }
    }
    if (!best || placementCells(s,best.cells,'floor').length !== best.cells.length) return null;
    return { day:s.dayReport.day, cells:best.cells, passes:best.passes, cost:best.cells.length*builds.floor.cost };
  }
  function transportStride(s, c, task, hauling) {
    const next = task.path[0];
    if (next === undefined || occupiedInCombat(s, c, next)) return;
    const straight = next === c.pos * 2 - c.from && passable(s.tiles[next]) && travelCost(s, c.pos, next) === 1;
    const stretch = straight && [c.from, c.pos, next].every(pos => !entrances.includes(s.tiles[pos].type));
    const paved = stretch && [c.from, c.pos, next].every(pos => firmFooting(s.tiles[pos]));
    if (paved && hauling && c.carry && has(c, 'trailRunner')) {
      takeStep(c, task.path);
      return;
    }
    task.stride = Math.min(1.75, (task.stride ?? 0) + (hauling ? skillPace(c, 'haul') - 1 : 0) +
      (paved ? hauling && discovered(s, 'carts') ? .8 : .4 : 0));
    if (!stretch || (task.stride < 1 && (!hauling || !skillRhythm(s, c, 'haul')))) return;
    if (task.stride >= 1) task.stride--;
    takeStep(c, task.path);
  }
  const berryStock = s => s.stacks.reduce((total, stack) => total + (stack.key === 'berries' ? stack.amount : 0), 0);
  const milkStock = s => s.stacks.reduce((total, stack) => total + (stack.key === 'milk' ? stack.amount : 0), 0);
  function cropStock(s) {
    const stored = {};
    for (const { key, amount } of s.stacks) if (Object.hasOwn(fieldCrops, key)) stored[key] = (stored[key] ?? 0) + amount;
    return stored;
  }
  function kitchenMealTarget(s, pos, people = campCrew(s).length) {
    const policy = s.tiles[buildingAnchor(s, pos)]?.mealPolicy ?? 'daily';
    return (mealPolicies[policy]?.portions ?? 1) * people;
  }
  function setMealPolicy(s, pos, policy) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    if (s.result || !availableTo(s, pos) || tile?.type !== 'kitchen' || !Object.hasOwn(mealPolicies, policy)) return false;
    if (policy === 'daily') delete tile.mealPolicy;
    else tile.mealPolicy = policy;
    return true;
  }
  function inheritWear(item, wear) {
    if (wear > (item.wear ?? 0)) item.wear = wear;
    return item;
  }
  function addPile(s, pos, key, amount, urgent, wear, badMeals, deposits) {
    if (isBody(key)) {
      const body = { pos, key, amount: 1 };
      if (urgent) body.urgent = true;
      s.piles.push(body);
      return;
    }
    let first;
    const place = cell => {
      const pile = pileAt(s, cell);
      if (!stackAt(s, cell) && (!pile || pile.key === key)) {
        const placed = Math.min(amount, stackLimit(key) - (pile?.amount ?? 0));
        if (placed > 0) {
          first ??= cell;
          const stack = pile ?? { pos: cell, key, amount: 0 };
          if (!pile) s.piles.push(stack);
          deposits?.push({pos:cell,amount:placed});
          if (badMeals) appendBowls(stack,badMeals.splice(0,placed));
          stack.amount += placed;
          inheritWear(stack, wear);
          if (urgent) stack.urgent = true;
          amount -= placed;
        }
      }
    };
    const cells = [pos], visited = new Set(cells);
    for (let i = 0; amount > 0 && i < cells.length; i++) {
      const cell = cells[i];
      place(cell);
      for (const neighbor of neighbors(cell)) {
        if (!visited.has(neighbor) && passable(s.tiles[neighbor])) {
          cells.push(neighbor);
          visited.add(neighbor);
        }
      }
    }
    for (let cell = 0; amount > 0 && cell < s.tiles.length; cell++) {
      if (!visited.has(cell) && passable(s.tiles[cell])) place(cell);
    }
    return first;
  }
  function storeCargo(s, pos, key, amount, wear, badMeals) {
    let stack = stackAt(s, pos);
    if (!stack) s.stacks.push(stack={pos,key,amount:0});
    appendBowls(stack,badMeals);
    stack.amount += amount;
    inheritWear(stack,wear);
    const resource = stockKey(key);
    if (resource) s.stock[resource] += amount;
  }
  function spendStock(s, key, amount, keep) {
    if (key === 'food' && keep === undefined && s.stock.food - amount >= driedStock(s)) keep = 'jerky';
    s.stock[key] -= amount;
    for (let i = 0; amount > 0 && i < s.stacks.length;) {
      const stack = s.stacks[i];
      if (stockKey(stack.key) !== key || stack.key === keep) { i++; continue; }
      const spent = Math.min(amount, stack.amount);
      stack.amount -= spent;
      amount -= spent;
      if (!stack.amount) s.stacks.splice(i, 1);
      else i++;
    }
  }
  const spoilable = item => stockKey(item.key) === 'food' && item.key !== 'jerky';
  function roofedFood(s) {
    if (!s.stacks.length) return 0;
    const indoors = indoorTiles(s);
    return s.stacks.reduce((amount, item) => amount + (indoors[item.pos] && spoilable(item) ? item.amount : 0), 0);
  }
  function spoilUnplacedFood(s) {
    const surplus = unplacedStock(s, 'food') - protectedFood(s);
    if (surplus <= 8) return;
    const spoiled = Math.ceil(surplus / 5);
    s.stock.food -= spoiled;
    note(s, 'Часть открытых припасов испортилась: ' + spoiled + ' пищи.', 'bad', 'camp', { panel: 'foodPlan' });
  }
  const freshnessDays = { milk: 2, meal: 3, berries: 5, greens: 5, roots: 11, food: 16 };
  const dampDays = { grain: 12, jerky: 6, meds: 8, clothing: 12, wood: 24,
    [gearKey('buckler')]: 20, [gearKey('pike')]: 24, [gearKey('sling')]: 12 };
  const cargoLife = key => 4 * DAY * (freshnessDays[key] ?? dampDays[key] ?? (isMeat(key) || isCarcass(key) ? 3 : 0));
  function cargoWearRate(s, key, pos) {
    const wet = rainy(s) ? 4 : s.weather === 'fog' ? 2 : 0;
    if (Object.hasOwn(dampDays, key)) return wet && !indoorTiles(s)[pos] ? wet : 0;
    if (s.weather === 'cold') return 1;
    if (indoorTiles(s)[pos]) return 2;
    return 4 + wet / 2;
  }
  function cargoCondition(s, item, pos = item.pos) {
    const life = cargoLife(item.key);
    if (!life) return null;
    const rate = cargoWearRate(s, item.key, pos);
    const left = Math.max(0, life - (item.wear ?? 0));
    return { percent: Math.ceil(left * 100 / life), remaining: rate ? Math.ceil(left / rate) : null };
  }
  function ageCargo(s, crew) {
    const spoiled = new Map();
    const expired = (item, pos) => {
      const life = cargoLife(item.key);
      if (!life) return false;
      const rate = cargoWearRate(s, item.key, pos);
      if (!rate) return false;
      item.wear = (item.wear ?? 0) + rate;
      if (item.wear < life) return false;
      spoiled.set(item.key, (spoiled.get(item.key) ?? 0) + item.amount);
      return true;
    };
    for (const items of [s.piles, s.stacks]) for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (expired(item, item.pos)) withdrawCargo(s, items, item, item.amount);
    }
    for (const c of crew) if (c.carry && expired(c.carry, c.pos)) {
      delete c.carry;
      if (c.task?.job === 'deliver') c.task = null;
    }
    if (spoiled.size) {
      const losses = [...spoiled].map(([key, amount]) => amount + ' × ' + cargoLabel(s, key));
      note(s, 'Потери от порчи: ' + losses.join(', ') + '.', 'bad', 'camp', { panel: 'stockpiles' });
    }
  }
  function emptyStorage(s, pos) {
    const stack = stackAt(s, pos);
    if (!stack) return;
    s.stacks.splice(s.stacks.indexOf(stack), 1);
    const resource = stockKey(stack.key);
    if (resource) s.stock[resource] -= stack.amount;
    const target = passable(s.tiles[pos]) ? pos : neighbors(pos).find(near => passable(s.tiles[near])) ?? pos;
    addPile(s, target, stack.key, stack.amount, undefined, stack.wear,stack.badMeals);
  }
  function dropCarried(s, person) {
    if (!person.carry) return;
    const { key, amount, wear } = person.carry;
    addPile(s, person.pos, key, amount, undefined, wear,person.carry.badMeals);
    delete person.carry;
  }
  function prioritizePile(s, pos, key) {
    if (s.result) return false;
    const piles = s.piles.filter(pile => pile.pos === pos && (key === undefined || key === pile.key));
    for (const pile of piles) pile.urgent = true;
    return piles.length > 0;
  }
  const campStorage = (s, pos) => availableTo(s, pos) && distance(pos, campPosition(s)) <= 3 && bareGround(s.tiles[pos]) &&
    !s.tiles[pos].order && s.tiles[pos].reinstallFrom === undefined && !linkedPart(s.tiles[pos]);
  function storagePlan(s, c, previous, foodAccess = previous, crew = campCrew(s)) {
    const marked = stockpilePositions(s);
    const zones = marked.filter(pos => storageCell(s.tiles[pos]));
    const allowed = new Map();
    const canOverflow = key => {
      if (key !== 'meal' && stockKey(key) !== 'food') return false;
      if (!allowed.has(key)) allowed.set(key, zones.some(pos => stockpileAccepts(s.tiles[pos], key)));
      return allowed.get(key);
    };
    const foodOverflow = ['food', 'meal', 'jerky'].some(canOverflow);
    const camp = campPosition(s);
    const campCells = !marked.length || foodOverflow ? [...new Set([camp, ...workNeighbors(camp).flatMap(pos => [pos, ...neighbors(pos)])])]
      .filter(pos => campStorage(s, pos) && !s.tiles[pos].stockpile) : [];
    const overflow = new Set(foodOverflow ? campCells : []);
    const cells = [...zones, ...campCells];
    const occupied = new Set(s.piles.map(pile => pile.pos));
    const fixed = new Map(s.stacks.map(stack => [stack.pos, stack]));
    const reservations = new Map();
    for (const other of crew) {
      const task = other.task;
      if (other === c || !other.carry || task?.job !== 'deliver') continue;
      const pending = reservations.get(task.pos);
      if (pending) pending.amount += task.amount ?? other.carry.amount;
      else reservations.set(task.pos, { key: other.carry.key, amount: task.amount ?? other.carry.amount });
    }
    const rank = (pos, key) => !marked.length ? Number(!isBody(key)) : overflow.has(pos) && canOverflow(key) ? .5 : stockpileRank(s.tiles[pos], key);
    const maximum = !marked.length ? 1 : zones.some(pos =>
      s.tiles[pos].stockpilePriority && s.tiles[pos].stockpilePriority !== 'reserve') ? preferredStorageRank : 2;
    const available = (pos, key, above = 0) => {
      if (occupied.has(pos) || rank(pos, key) <= above) return 0;
      const stack = fixed.get(pos), pending = reservations.get(pos);
      if (stack && stack.key !== key || pending && pending.key !== key) return 0;
      const free = stackLimit(key) - (stack?.amount ?? 0) - (pending?.amount ?? 0);
      const access = foodAccess !== previous && edibleCargo(key) ? foodAccess : previous;
      return free > 0 && (access.connected ? access.connected(pos) : access[pos] >= 0) ? free : 0;
    };
    const space = (key, limit = Infinity) => {
      let total = 0;
      for (const pos of cells) {
        total += available(pos,key);
        if (total >= limit) return limit;
      }
      return total;
    };
    return { cells, available, rank, fixed, space, maximum, camp: !marked.length };
  }
  function storageDestination(s, c, previous, plan = storagePlan(s, c, previous), cargo = c.carry) {
    const { key, amount } = cargo;
    let best = null, bestScore = Infinity, bestRank = 0;
    for (const pos of plan.cells) {
      const rank = plan.rank(pos, key);
      if (!rank || rank < bestRank) continue;
      const bonus = (plan.fixed.has(pos) ? 8 : 0) + (plan.camp && pos === campPosition(s) ? 8 : 0);
      // Even a straight walk cannot beat the earlier shelf at an equal score.
      if (rank === bestRank && distance(c.pos, pos) - bonus >= bestScore) continue;
      const free = plan.available(pos, key);
      if (free <= 0 || previous[pos] < 0) continue;
      const score = previous.steps[pos] - bonus;
      if (rank > bestRank || (rank === bestRank && score < bestScore)) {
        bestRank = rank;
        bestScore = score;
        best = { job: 'deliver', pos, amount: Math.min(free, amount) };
      }
    }
    if (best) best.path = route(previous, c.pos, best.pos, false);
    return best;
  }
  // The farmer has just finished a row as the crew starts heading indoors.
  // Check a single short trip before touching the harvest or committing a load.
  function carryWinterHarvest(s,c,pos,key) {
    const hour = s.tick % DAY, priority = workPriority(c,'haul');
    if (hour < 32 || hour >= 37 || !priority || priority > 2 || !breakSafe(s,c) ||
        c.hp < 64 || c.energy < 48 || c.sick || c.injuries || distance(c.pos,pos) > 1 ||
        !availableTo(s,pos) || guardingThreat(s)) return;
    const crew = campCrew(s);
    if (crew.some(foodTrip) || s.stock.food + mealCount(s) >= crew.length * 2 + (s.children?.length ?? 0)) return;
    const pile = pileAt(s,pos,key);
    if (!pile) return;
    const amount = Math.min(haulCapacity(s,c,key),pile.amount - inputReserved(s,pile,false,c));
    if (amount <= 0) return;
    const unsafe = foodHazards(s);
    const safe = cell => !unsafe.has(cell) && !nearFire(s,cell) && !leisureDanger(s,cell);
    if (!safe(pos) || !safe(c.pos)) return;
    const access = foodPaths(s,c.pos,paths(s,c.pos),unsafe);
    const trip = storageDestination(s,c,access,storagePlan(s,c,access),{key,amount});
    if (!trip || trip.path.length > 3 || hour + trip.path.length + 1 >= 40 || !trip.path.every(safe)) return;
    c.carry = inheritWear({key,amount:0},pile.wear);
    c.carry.amount=withdrawCargo(s,s.piles,pile,trip.amount,c.carry);
    trip.winterHarvest = true;
    c.task = trip;
  }
  function backhaulCargo(s, c, pos) {
    if (!workPriority(c, 'haul') || !has(c, 'backhaul')) return false;
    const crew = campCrew(s).filter(other => other !== c && other.task?.job === 'haul');
    const candidates = s.piles.filter(item => distance(pos, item.pos) === 1 && item.key !== 'meal' && !isCarcass(item.key) && !isBody(item.key) &&
      !crew.some(other => other.task.pos === item.pos));
    if (!candidates.length) return false;
    const plan = storagePlan(s, c, paths(s, c.pos));
    const next = candidates.find(item => plan.cells.some(cell => plan.available(cell, item.key) > 0));
    if (!next || !linkedProc(s, c, 'backhaul')) return false;
    haulWork(s, c, { job: 'haul', pos: next.pos, key: next.key });
    if (!c.carry) return false;
    perkEffect(s, c, 'backhaul', next.pos, 'delivery', 'Обратный рейс!');
    return true;
  }
  function workshopPickup(s,c,plan,previous) {
    const run = plan.supplyRun;
    if (run?.status!=='ready' || plan.line==='meal' && mealCount(s)>=kitchenMealTarget(s,plan.station)) return null;
    const {source,key,dest,virtual} = run;
    const amount = Math.min(run.amount,haulCapacity(s,c,key));
    if (!amount || previous[source]<0) return null;
    const accessible = foodPaths(s,c.pos,previous);
    const path = route(accessible,c.pos,source,false);
    if (!path) return null;
    return {job:'haul',pos:source,key,end:source,relocate:true,path,
      freight:{line:plan.line,station:plan.station,key,source,dest},
      input:virtual ? {key,amount,virtual:true} : {key,amount,source,stored:true},
      score:38 - path.length*.5};
  }
  function workshopDelivery(s,c,freight,amount,previous) {
    const {line,station,key,dest} = freight;
    if (!availableTo(s,station) || s.tiles[station]?.type!==Civ.lines[line]?.site || s.tiles[station].order) return null;
    const cell = productionCell(s,station);
    if (cell===undefined || cell===dest || !workshopArea(s,cell).has(dest)) return null;
    const field = foodPaths(s,c.pos,previous);
    const storage = storagePlan(s,c,field);
    if (!storage.cells.includes(dest) || storage.available(dest,key)<amount) return null;
    const path = route(field,c.pos,dest,false);
    return path && {job:'deliver',pos:dest,path,amount,freight};
  }
  function collectWorkshopInput(s,c,task) {
    const {input,freight} = task;
    const {line,key,source} = freight;
    c.task = null;
    // Recheck both ends before debiting anything. Storage may have filled
    // up, been rezoned or become unreachable while the carrier was walking.
    if (c.carry || c.pos!==source || s.grid?.line!==line) return;
    const item = !input.virtual && stackAt(s,source);
    const free = input.virtual ? unplacedStock(s,key)-virtualInputsReserved(s,key) :
      item?.key===key ? item.amount-inputReserved(s,item,true) : 0;
    if (free<input.amount) return;
    const delivery = workshopDelivery(s,c,freight,input.amount,paths(s,source));
    if (!delivery) return;
    if (input.virtual) s.stock[key] -= input.amount;
    else withdrawCargo(s,s.stacks,item,input.amount);
    c.carry = inheritWear({key,amount:input.amount,freight},item?.wear);
    transferCargo(s,c,source,true,c.carry,input.virtual ? 'camp' : 'stack');
    c.task = delivery;
  }
  function haulWork(s, c, task) {
    const { pos, key } = task;
    if (task.job==='haul' && task.freight) return collectWorkshopInput(s,c,task);
    if (task.job === 'deliver') {
      if (c.carry) {
        const { key } = c.carry;
        const plan = storagePlan(s, c, paths(s, c.pos));
        const amount = plan.cells.includes(pos) ? Math.min(plan.available(pos, key), task.amount ?? c.carry.amount, c.carry.amount) : 0;
        if (amount > 0) {
          const edible = key === 'meal' || stockKey(key) === 'food';
          const nearby = edible && has(c, 'supplyShare') ? localDistances(s, c.pos, 2, true) : null;
          const diner = nearby && campCrew(s).filter(person => !person.casualty &&
            person.hunger >= 48 && nearby.has(person.pos)).sort((a, b) => b.hunger - a.hunger)[0];
          const stored = amount - Number(!!diner);
          if (stored) {
            transferCargo(s,c,pos,false,{ key, amount:stored },'stack');
            storeCargo(s, pos, key, stored, c.carry.wear,takeBowls(c.carry,stored));
          }
          if (diner && key==='meal') {
            tasteBowl(s,diner,c.carry);
            takeBowls(c.carry,1);
          }
          c.carry.amount -= amount;
          if (stored) effect(s, pos, 'delivery', '+' + stored + ' ' + cargoLabel(s, key));
          if (diner) {
            eatPortion(s, diner, key);
            if (diner.task?.job === 'eat' && !diner.carry) diner.task = null;
            perkEffect(s, c, 'supplyShare', diner.pos, 'bonus', 'Паёк по дороге!');
          }
          if (!c.carry.amount) delete c.carry;
          award(s, c, 'haul', 2);
          if (!c.carry && !task.winterHarvest && backhaulCargo(s, c, pos)) return;
        }
      }
      c.task = null;
      return;
    }
    const source = task.relocate ? stackAt(s, pos) : pileAt(s, pos, key);
    if (source?.key === key && !bodyOwner(s, key)?.body.order && (!isCarcass(key) || !carcassReserved(s, pos, c))) {
      const safePickup = !task.manual && !task.relocate && edibleCargo(key);
      const normal = paths(s, c.pos);
      const reachable = safePickup ? foodPaths(s,c.pos,normal) : normal;
      if (safePickup && foodHazards(s).has(pos)) { c.task = null; return; }
      if (task.relocate) {
        const plan = storagePlan(s, c, reachable);
        const current = plan.rank(pos, key);
        if (plan.camp || !plan.cells.some(cell => plan.rank(cell, key) > current && plan.available(cell, key) > 0)) {
          c.task = null;
          return;
        }
      }
      // Another carrier may have taken the last shelf on our walk here.
      // Leave excess portions at the source, preserving their age and orders.
      const plan = !task.relocate && edibleCargo(key) ? storagePlan(s,c,reachable) : null;
      const limit = haulCapacity(s,c,key);
      const capacity = plan ? plan.space(key,limit) : limit;
      if (!capacity) { c.task = null; return; }
      c.carry = { key, amount: 0 };
      const pickup = (source, stored = false) => {
        const reserved = inputReserved(s, source, stored, c);
        const amount = withdrawCargo(s, stored ? s.stacks : s.piles, source, Math.min(capacity - c.carry.amount, source.amount - reserved),c.carry);
        transferCargo(s,c,source.pos,true,{ key, amount },stored ? 'stack' : 'pile');
        if (amount > 0) inheritWear(c.carry, source.wear).amount += amount;
      };
      pickup(source, task.relocate);
      if (c.carry.amount < capacity && has(c, 'handOff')) {
        const next = s.piles.find(source => source.key === key && source.pos !== pos && distance(c.pos, source.pos) <= 1 &&
          (!safePickup || !foodHazards(s).has(source.pos)) &&
          source.amount > inputReserved(s, source, false, c) &&
          !campCrew(s).some(person => person !== c && person.task?.job === 'haul' &&
            person.task.pos === source.pos && person.task.key === key));
        if (next) {
          pickup(next);
          perkEffect(s, c, 'handOff', next.pos, 'delivery', 'Подхват по пути!');
        }
      }
      if (!c.carry.amount) delete c.carry;
      c.task = c.carry ? storageDestination(s, c, reachable, plan ?? undefined) : null;
      if (c.task && task.manual) c.task.manual = true;
      if (c.task && task.winterRun) c.task.winterRun = true;
      return;
    }
    c.task = null;
  }
  function huntFinished(s, c, animal) {
    const world=worldOf(s);
    if (world.gameTracks) world.gameTracks=world.gameTracks.filter(m=>m.animal!==animal.id);
    const dressed = has(c, 'fieldDress');
    const rough = animal.foodHunt && !has(c,'trailButcher') && !canProcessGame(s);
    if (rough) {
      const amount=Math.ceil(species[animal.kind].food/2)+(dressed?4:0);
      addPile(s,animal.pos,meatKey(animal.kind),amount);
      effect(s,animal.pos,'harvest','Разделка в поле · +'+amount+' мяса');
    } else if (has(c, 'trailButcher')) {
      const key = meatKey(animal.kind), amount = carcasses[carcassKey(animal.kind, dressed)].food;
      addPile(s, animal.pos, key, amount);
      perkEffect(s, c, 'trailButcher', animal.pos, 'harvest', 'Походный нож · +' + amount + ' ' + cargoLabel(s, key));
    } else addPile(s, animal.pos, carcassKey(animal.kind, dressed), 1);
    animal.returnAt = s.tick + DAY * 2;
    delete animal.order;
    delete animal.foodHunt;
    delete animal.fieldHunt;
    delete animal.lastSighting;
    delete animal.huntStarted;
    note(s, c.name + (rough ? ' разделывает добычу в поле. За столом получится больше мяса.' :
      has(c, 'trailButcher') ? ' разделывает добычу прямо на месте.' : ' заканчивает охоту. Тушу можно разделать на мясо.'), 'good', 'trails', { person: c.id });
  }
  function fightBoar(s, c, task, animal) {
    if (task.swingAt === undefined) {
      const speed = skillPace(c, 'hunt') * tempo(s, 'hunt');
      task.swingAt = s.tick + Math.max(1, Math.ceil(1 / speed));
      effect(s, c.pos, 'windup', null, [animal.pos], c.id);
      task.windup = Math.max(0, (task.windup ?? 0) + speed - 1);
      if (task.windup < 1 && !skillRhythm(s, c, 'hunt')) return;
      if (task.windup >= 1) task.windup--;
      task.swingAt = s.tick;
    }
    if (s.tick < task.swingAt) return;
    const first = animalHP(animal) === species.boar.hp && has(c, 'firstLunge');
    const critical = linkedProc(s, c, 'cleanStrike');
    const ambush=task.tracked && has(c,'ambush');
    delete task.tracked;
    const damage = ((c.job === 'forage' ? 5 : 4) + (first ? 2 : 0) + (ambush ? 3 : 0)) * (critical ? 2 : 1);
    animal.hp = Math.max(0, animalHP(animal) - damage);
    c.energy = clamp(c.energy - 3 * skillEase(c, 'hunt'));
    animalHit(s, c, animal, (ambush ? 'Засада! ' : '') + (critical ? 'Точный удар! ' : '') + '−' + damage, !animal.hp,
      { damage, critical, ...(ambush ? ability(c,'ambush') : critical ? ability(c, 'cleanStrike') : first ? ability(c, 'firstLunge') : {}) });
    if (!animal.hp) {
      huntFinished(s, c, animal);
      award(s, c, 'hunt', 3);
      c.task = null;
      return;
    }
    delete task.swingAt;
    if (animal.hp > species.boar.hp / 2) return;
    const dodge = has(c, 'boarRead');
    const impact = shieldDamage(s, c, species.boar.damage);
    const counterDamage = dodge ? Math.ceil(impact / 2) : impact;
    c.hp = Math.max(1, c.hp - counterDamage);
    if (!dodge && counterDamage > 0) recordBruise(s,c,16);
    const shield = impact < species.boar.damage;
    effect(s, c.pos, 'counter', (dodge ? 'Шаг в сторону · ' : shield ? 'Щит · ' : '') + '−' + counterDamage,
      [animal.pos], c.id, { attacker: animal.id, shield, damage:counterDamage });
    if (c.hp > 27 && c.energy > 16) return;
    delete animal.order;
    delete animal.huntStarted;
    const retreat = findPath(s, c.pos, campPosition(s));
    c.task = retreat ? { job: 'retreat', pos: campPosition(s), path: retreat } : null;
    note(s, `${c.name} отступает от кабана. Охота остановлена.`, 'bad', 'people', { person: c.id });
  }
  const workSites = ['kitchen', 'smelter', 'stonecutter', 'gearBench', 'researchBench', 'dryingRack', 'herbs', ...crops];
  const campWork = tile => tile.type === 'tree' || (tile.type === 'grass' && tile.variant === 5);
  function jobSites(s, camp, nav) {
    if (!largeMap) {
      const sites = [];
      for (let pos = 0; pos < s.tiles.length; pos++) {
        const tile = s.tiles[pos];
        if ((tile.order || workSites.includes(tile.type) || (campWork(tile) && distance(pos, camp) <= 13)) &&
            availableTo(s, pos)) sites.push(pos);
      }
      return sites;
    }
    const sites = new Set(orderedPositions(s)), x = camp % W, y = Math.floor(camp / W);
    for (const type of workSites) for (const pos of tilePositions(s, type)) sites.add(pos);
    for (let row = Math.max(0, y - 13); row <= Math.min(H - 1, y + 13); row++) {
      const radius = 13 - Math.abs(y - row);
      for (let col = Math.max(0, x - radius); col <= Math.min(W - 1, x + radius); col++) {
        const pos = at(col, row);
        if (availableTo(s, pos) && campWork(s.tiles[pos])) sites.add(pos);
      }
    }
    return [...sites].sort((a, b) => a - b);
  }
  const personalBed = type => type === 'bed' || type === 'sleepSpot';
  const sleepTypes = ['hospitalBed','bed','sleepSpot'];
  const sleepFurniture = type => sleepTypes.includes(type);
  const medicalBed = tile => tile.medical ?? (tile.type === 'hospitalBed');
  const regularBed = tile => sleepFurniture(tile.type) && !tile.forPrisoners && !medicalBed(tile);
  const allBeds = s => sleepTypes.flatMap(type => [...tilePositions(s,type)]);
  const personalBeds = s => allBeds(s).filter(pos => regularBed(s.tiles[pos]));
  // Death leaves a pile on the exact cell, including the foot of a rotated bed.
  // A body already being carried no longer blocks the bed.
  function bodyOnBed(s, pos) {
    const anchor = buildingAnchor(s,pos);
    if (!sleepFurniture(s.tiles[anchor]?.type)) return;
    const onBed = item => isBody(item.key) && buildingAnchor(s,item.pos) === anchor;
    return (s.piles.find(onBed) ?? s.stacks.find(onBed))?.key;
  }
  function bedUse(s,pos,exceptPrisoner) {
    if (!Number.isInteger(pos) || !s.tiles[pos]) return null;
    pos = buildingAnchor(s,pos);
    const tile = s.tiles[pos];
    if (!sleepFurniture(tile.type) || !availableTo(s,pos)) return null;
    const used = s.colonists.find(c => !c.dead && reservesRestSpot(c.task) && c.task.pos === pos);
    const inmate = s.valley?.prisoners.find(p => p.person.id!==exceptPrisoner &&
      (p.bed === pos || p.status==='captive' && p.pos===pos));
    const escort=s.colonists.find(c=>!c.dead && c.task?.job==='capture' && c.task.prisoner!==exceptPrisoner && c.task.prisonBed===pos);
    const occupant = inmate?.person.name ?? (escort?'Конвой · '+escort.name:undefined) ?? used?.name ?? childAtRest(s, pos)?.name;
    const body = bodyOnBed(s,pos);
    return {pos,medical:medicalBed(tile),forPrisoners:!!tile.forPrisoners,occupant,body,
      locked:!!body || !!occupant || hasObjectOrder(tile) || !!s.result};
  }
  function setBedUse(s,{pos,field,value}) {
    const use = bedUse(s,pos);
    if (!use || use.locked || !['medical','forPrisoners'].includes(field) ||
        typeof value !== 'boolean' || use[field] === value) return false;
    const tile = s.tiles[use.pos];
    tile[field] = value;
    if (!regularBed(tile)) delete tile.bedOwner;
    return true;
  }
  function assignedBed(s, id) {
    return personalBeds(s).find(pos => s.tiles[pos].bedOwner === id);
  }
  function bedOwner(s, pos) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    return tile && regularBed(tile) && tile.bedOwner !== undefined ? living(s).find(person => person.id === tile.bedOwner) : undefined;
  }
  const nearFire = (s,pos) => s.fires?.some(fire=>distance(fire.pos,pos)<=1);
  function bedBlocker(s, pos, person) {
    pos = buildingAnchor(s,pos);
    if (!availableTo(s,pos)) return 'reserved';
    if (s.tiles[pos].forPrisoners) return 'reserved';
    if (nearFire(s,pos)) return 'fire';
    if (bodyOnBed(s,pos)) return 'body';
    const child = childAtRest(s,pos);
    if (child) return child.pos === pos ? 'occupied' : 'reserved';
    const owner = bedOwner(s, pos);
    return owner && owner !== person ? 'reserved' : null;
  }
  const mayUseBed = (s,pos,person) => !bedBlocker(s,pos,person);
  function setBedOwner(s, pos, id) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    // An owner change applies to the next sleep. It never evicts the current occupant.
    if (s.result || !availableTo(s, pos) || !tile || !regularBed(tile) || hasObjectOrder(tile) || childAtRest(s,pos) || (tile.bedOwner ?? null) === id ||
        id !== null && !living(s).some(c => c.id === id)) return false;
    if (id === null) delete tile.bedOwner;
    else {
      const current = assignedBed(s, id);
      if (current !== undefined) delete s.tiles[current].bedOwner;
      tile.bedOwner = id;
    }
    return true;
  }
  function restBlocker(s, c, previous) {
    const claimed = new Map();
    for (const other of campCrew(s)) if (other !== c && reservesRestSpot(other.task)) {
      const {pos} = other.task;
      if (other.pos === pos) claimed.set(pos,'occupied');
      else if (!claimed.has(pos)) claimed.set(pos,'reserved');
    }
    const unsafe = workZones(s).blocked;
    return pos => unsafe.has(pos) ? 'danger' : claimed.get(pos) ||
      (hasObjectOrder(s.tiles[pos]) ? 'order' : nearFire(s,pos) ? 'fire' : previous[pos] >= 0 ? null : 'path');
  }
  function preferredBed(s,previous,sheltered,c) {
    if (sheltered.length < 2) return sheltered[0];
    const preference = roomPreference(s,'sleep');
    const spouse = c.spouse!=null && campCrew(s).find(p=>p.id===c.spouse);
    const bed = spouse && (spouse.task?.job==='rest' ? spouse.task.pos : assignedBed(s,spouse.id));
    const shared = spouse && Number.isInteger(bed) && regularBed(s.tiles[bed]) && roomReport(s,bed,null)?.cells;
    const cost = pos => previous.steps[pos] - preference(pos) * .45 - (shared && shared.has(pos) ? 5 : 0);
    return sheltered.reduce((best,pos) => cost(pos) < cost(best) ? pos : best);
  }
  function restSpot(s, c, previous, { coveredOnly = false, care = false, hot = false } = {}) {
    const indoors = indoorTiles(s);
    const local=restArea(s);
    const blocker = restBlocker(s,c,previous), eligible = pos => !blocker(pos);
    const beds = personalBeds(s).filter(pos => mayUseBed(s, pos, c) && eligible(pos));
    if (hot) {
      const air = temperatureSurvey(s), current = air.read(c.pos);
      let best, cost = Infinity;
      const consider = pos => {
        const temp = air.read(pos), score = previous.steps[pos] + Math.max(0, temp - 24) * 4;
        if (temp < current && score < cost) { cost = score; best = pos; }
      };
      for (const pos of beds) if (indoors[pos]) consider(pos);
      for (let pos = indoors.indexOf(true); pos >= 0; pos = indoors.indexOf(true, pos + 1)) {
        if (bareGround(s.tiles[pos]) && local(pos) && eligible(pos)) consider(pos);
      }
      return best;
    }
    const own = beds.find(pos => s.tiles[pos].bedOwner === c.id);
    const closest = cells => cells.reduce((best, pos) => best === undefined || previous.steps[pos] < previous.steps[best] ? pos : best, undefined);
    if (care) {
      const hospital = closest(allBeds(s).filter(pos => medicalBed(s.tiles[pos]) && mayUseBed(s,pos,c) && indoors[pos] && eligible(pos)));
      if (hospital !== undefined) return hospital;
    }
    if (indoors[own]) return own;
    const sheltered = beds.filter(pos => indoors[pos]);
    if (sheltered.length) return care ? closest(sheltered) : preferredBed(s,previous,sheltered,c);
    let floor;
    for (let pos = indoors.indexOf(true); pos >= 0; pos = indoors.indexOf(true, pos + 1)) {
      // Reject other settlements before expanding the worker's route field.
      if (!bareGround(s.tiles[pos]) || !local(pos) || !eligible(pos)) continue;
      if (floor === undefined || previous.steps[pos] < previous.steps[floor]) floor = pos;
    }
    if (floor !== undefined || coveredOnly) return floor;
    if (beds.length) return own ?? closest(beds);
    // Reserve separate patches of ground too. Sending the entire night shift
    // to the landing cell blocks both sleepers and the morning supply routes.
    const camp=campPosition(s);
    const ground=pos=>bareGround(s.tiles[pos]) && local(pos) && eligible(pos);
    if (distance(c.pos,camp)<=3 && ground(c.pos)) return c.pos;
    const spots=[];
    for (let dy=-3;dy<=3;dy++) for (let dx=-3;dx<=3;dx++) {
      const pos=camp+dy*W+dx;
      if (s.tiles[pos] && distance(pos,camp)<=3 && ground(pos)) spots.push(pos);
    }
    return closest(spots) ?? [c.pos,...neighbors(c.pos)].find(ground);
  }
  function recordBruise(s,c,ticks) {
    if (!c.sick || c.ailment === 'bruise') {
      c.ailment = 'bruise';
      c.sick = Math.max(c.sick,ticks);
      c.trackedBruise = true;
    }
    const part = (c.id + Math.floor(s.tick / 8)) % 2 ? 'leg' : 'hand';
    if (Health.injure(c,part,ticks+8)) Civ.remember(s,c,'Травма · ' + Health.parts[part]);
  }
  function setLightDuty(s,id,enabled) {
    const person = campCrew(s).find(p => p.id === id);
    if (typeof enabled !== 'boolean' || !canRecover(s,person) || !Health.hasInjury(person) ||
        crisis(person.task) || !!person.lightDuty === enabled) return false;
    if (enabled) person.lightDuty = true;
    else delete person.lightDuty;
    // Keep an item already in transit and all explicit orders. Construction
    // progress is stored on the blueprint when a new worker takes over.
    const task = person.task;
    if (enabled && task && !committed(person) && !person.carry && !task.carrying &&
        Health.heavy(workType(task.job,task.project))) person.task = null;
    return true;
  }
  const recoveryNeeded = c => c.hp < 78 || c.sick > 0 || Health.hasInjury(c);
  const isRecovering = c => c.recovery === 'requested' || c.recovery === 'auto';
  const mayFinishFirst = new Set(['heal', 'rescue', 'capture', 'recover', 'eat', 'clearSite', 'retreat', 'hide', 'move']);
  const rescueProtectedJobs = new Set(['heal', 'eat', 'recover', 'convalesce', 'guard', 'retreat', 'lead', 'clearSite', 'rescue', 'capture', 'move', 'engage']);
  const bedReservations = new Set(['rest', 'shelter', 'recover', 'convalesce', 'heal']);
  const reservesRestSpot = task => bedReservations.has(task?.job) || task?.job === 'rescue' && task.carrying;
  const rescueRange = 20, rescueWindow = 42;
  function downSettler(s, c, attacker) {
    if (c.casualty) return;
    c.casualty = { deadline: s.tick + rescueWindow, attacker };
    c.task = null;
    delete c.drafted;
    delete c.patrol;
    delete c.defense;
    delete c.recovery;
    dropCarried(s, c);
    note(s, c.name + ' не может идти. Нужна помощь.', 'bad', 'people', { person: c.id });
  }
  const deathCauses = { oldAge:'Старость', hunger: 'Голод', cold: 'Переохлаждение', frost: 'Обморожение', fever: 'Лихорадка',
    bruise: 'Травмы', illness: 'Болезнь', untreated: 'Ранения без своевременной помощи' };
  const deathAttacks = { raider: 'Нападение налётчика', wolf: 'Нападение волка', boar: 'Нападение кабана', settler: 'Нападение поселенца' };
  function settlerDeath(s, c) {
    if (c.death) return c.death;
    const entry = s.log?.find(item => item.text === c.name + ' погибает.');
    return { tick: entry?.tick, causes: [] };
  }
  function deathReason(death) {
    const labels = death.causes.map(cause => deathCauses[cause]).filter(Boolean);
    if (deathAttacks[death.attacker]) labels.push(deathAttacks[death.attacker]);
    return labels.join(' · ') || 'Причина не записана';
  }
  function dieSettler(s, c, group, causes) {
    const attack = c.fatalAttack?.tick === s.tick ? c.fatalAttack.attacker : undefined;
    const attacker = attack ?? c.casualty?.attacker;
    c.death = { tick: s.tick, causes: attack ? [] : causes, ...(attacker ? { attacker } : {}) };
    Civ.remember(s, c, 'Гибель. ' + deathReason(c.death) + '.');
    delete c.fatalAttack;
    dropCarried(s, c);
    leaveBody(s, c);
    c.dead = true;
    rememberLoss(s,c,group);
    leaveFamily(s, c);
    if (s.children?.some(child => child.mentor === c.id)) findGuardians(s);
    c.task = null;
    delete c.patrol;
    delete c.defense;
    delete c.gearOrder;
    delete c.casualty;
    const bed = assignedBed(s, c.id);
    if (bed !== undefined) delete s.tiles[bed].bedOwner;
    removeGuardPost(s, c.id);
    s.offers = s.offers.filter(offer => offer.id !== c.id);
    note(s, `${c.name} погибает. ${deathReason(c.death)}.`, 'bad', 'people', { person: c.id });
  }
  function rescueHazards(s) {
    const live = runtime.get(s);
    if (live?.rescueHazards) return live.rescueHazards;
    const unsafe = new Set(activeAnimals(s).filter(activeHostile)
      .flatMap(animal => [...localDistances(s, animal.pos, 2).keys()]));
    if (live) live.rescueHazards = unsafe;
    return unsafe;
  }
  const rescueWorker = (s, c) => campCrew(s).find(person => person.task?.job === 'rescue' && person.task.patient === c.id);
  function casualtyStatus(s, c) {
    if (!c.casualty || c.dead) return null;
    const worker = rescueWorker(s, c);
    const status = { worker: worker?.name, carrying: !!worker?.task.carrying, urgent: !!c.casualty.urgent,
      unsafe: rescueHazards(s).has(c.pos),
      remaining: c.casualty.stabilizedAt === undefined ? Math.max(0, c.casualty.deadline - s.tick) : null };
    if (worker?.task.standby) status.standby = true;
    else if (!status.unsafe && status.remaining !== null) {
      if (worker?.task.blockedTicks >= 2) status.stuck = true;
      else if (worker) Object.assign(status, rescueTiming(s, worker, c, worker.task.path, s.tick + 1));
      else if (c.casualty.delay) status.delay = c.casualty.delay;
    }
    return status;
  }
  const healthAlertLabels = { downed: 'Срочно нужна помощь', hunger: 'Сильный голод', critical: 'Мало здоровья',
    cold: 'Мёрзнет без укрытия', illness: 'Тяжёлая болезнь', ...ailments };
  function healthAlerts(s) {
    if (s.result) return [];
    const cold = frostHours(s);
    let indoors, oldBeds;
    return campCrew(s).flatMap((c, i) => {
      const reasons = [];
      if (c.casualty && c.casualty.stabilizedAt === undefined) reasons.push('downed');
      if (c.hunger >= 48) reasons.push('hunger');
      if (c.hp < 36) reasons.push('critical');
      if (c.sick && (c.ailment === 'frost' || c.hp < 55)) reasons.push(c.ailment ?? 'illness');
      if (cold && c.hp < 65 && !c.casualty) {
        indoors ??= indoorTiles(s);
        oldBeds ??= legacyBeds(s);
        if (!indoors[c.pos] && !legacyShelter(s, c, i, oldBeds)) reasons.push('cold');
      }
      return reasons.length ? [{ id: c.id, reasons }] : [];
    });
  }
  function prioritizeRescue(s, id) {
    const patient = campCrew(s).find(c => c.id === id && c.casualty);
    if (!patient || s.result) return false;
    patient.casualty.urgent = !patient.casualty.urgent;
    return true;
  }
  const rescuePaths = (s, start, unsafe) => paths(s, start, unsafe, undefined, undefined, rescueRange);
  const rescueDeadline = patient => patient.casualty.stabilizedAt === undefined ? patient.casualty.deadline : Infinity;
  // Dispatch can move this tick. Orders from the UI start next tick. A normal pickup
  // needs a separate action, but urgent aid can be given on reaching the last edge.
  function rescueTiming(s, worker, patient, path, firstTick) {
    const budget = rescueDeadline(patient) - firstTick;
    let cost = 0, from = worker.pos, last = 0;
    for (const pos of path) {
      last = travelCost(s, from, pos);
      cost += last;
      from = pos;
    }
    const credit = movementCredit(worker, path[0]), rate = movementFactor(worker);
    const ticks = weight => Math.max(0, Math.ceil((weight - credit - 1e-10) / rate));
    const normal = ticks(cost) + 1;
    const emergency = normal > budget;
    const eta = emergency ? Math.max(1, ticks(cost - last)) : normal;
    return { eta, emergency, late: eta > budget };
  }
  // Only after a confirmed jam, treat occupied cells as temporary walls.
  // A second responder can have a clear approach even when both shortest
  // paths lead through the same blocked doorway.
  function rescueDetours(s,c,unsafe) {
    const blocked = new Set(unsafe);
    const {people,animals} = runtime.get(s).field;
    for (const actors of [people,animals]) for (const {pos} of actors) {
      if (distance(c.pos,pos) <= rescueRange && occupiedInCombat(s,c,pos)) blocked.add(pos);
    }
    for (const fire of s.fires ?? []) blocked.add(fire.pos);
    return rescuePaths(s,c.pos,blocked);
  }
  function assignRescue(s, c, pending, unsafe) {
    const options = [];
    let field, detours;
    for (const [patient, prior] of pending) {
      if (distance(c.pos, patient.pos) > rescueRange) continue;
      // Avoid allocating a search field per resident for a sealed room.
      // Someone already at the patient's side can still perform the pickup.
      if (c.pos !== patient.pos && neighbors(patient.pos).every(pos => unsafe.has(pos) || !passable(s.tiles[pos]))) {
        if (patient.casualty.delay === 'range') patient.casualty.delay = 'blocked';
        continue;
      }
      field ??= rescuePaths(s, c.pos, unsafe);
      let access = field, path = route(field, c.pos, patient.pos, false);
      if (prior?.task.blockedTicks >= 2 && path?.some(pos => occupiedInCombat(s,c,pos))) {
        access = detours ??= rescueDetours(s,c,unsafe);
        path = route(access,c.pos,patient.pos,false);
      }
      if (!path) {
        if (patient.casualty.delay === 'range') patient.casualty.delay = 'blocked';
        continue;
      }
      if (rescueTiming(s, c, patient, path, s.tick).late) {
        if (!prior && patient.casualty.delay !== 'busy') patient.casualty.delay = 'late';
        continue;
      }
      // If this responder takes a more urgent call, the route was still viable.
      if (!prior) patient.casualty.delay = 'busy';
      options.push({ patient, prior, path, cost:access.costs[patient.pos] });
    }
    if (!options.length) return;
    const { patient, prior, path } = options.sort(({patient:a,cost:costA}, {patient:b,cost:costB}) =>
      Number(!!b.casualty.urgent) - Number(!!a.casualty.urgent) ||
      rescueDeadline(a) - rescueDeadline(b) || costA - costB)[0];
    dispatchRescue(s, c, patient, prior, path);
    pending.delete(patient);
  }
  function dispatchRescue(s, c, patient, prior, path) {
    if (prior) {
      prior.task = null;
      note(s, `${prior.name} задерживается. ${c.name} спешит на помощь (${patient.name}).`, 'story', 'people', { person: patient.id, companion: c.id });
    }
    delete patient.casualty.delay;
    dropCarried(s, c);
    c.task = { job: 'rescue', patient: patient.id, pos: patient.pos, path };
  }
  const canRespond = (s, c, unsafe) => !committed(c) && !c.casualty && c.hp >= 36 &&
    c.energy >= 16 && c.hunger < 48 && !c.drafted && c.patrol === undefined && !journeyOf(s, c) &&
    !isRecovering(c) && workPriority(c, 'heal') && !unsafe.has(c.pos);
  const medicOrder = (a, b) => workPriority(a, 'heal') - workPriority(b, 'heal') ||
    Number(b.job === 'heal') - Number(a.job === 'heal');
  // Give short-lived hazards time to clear. Priority calls start staging earlier.
  // The actual order ends on safe ground, short of the unsafe part of the route.
  function prepareRescue(s, patient, medics, unsafe) {
    const nearby = medics.filter(c => c.task?.job !== 'rescue' && c.task?.job !== 'hide' &&
      distance(c.pos, patient.pos) <= rescueRange);
    nearby.sort((a, b) => medicOrder(a,b) || distance(a.pos,patient.pos) - distance(b.pos,patient.pos));
    for (const c of nearby) {
      const field = rescuePaths(s, c.pos, -1);
      const approach = route(field, c.pos, patient.pos, false);
      if (!approach || rescueTiming(s, c, patient, approach, s.tick).late) continue;
      const path = [];
      for (const pos of approach) {
        if (unsafe.has(pos) || distance(pos, patient.pos) < 4) break;
        path.push(pos);
      }
      while (path.length && !standable(s.tiles[path.at(-1)], s.tiles)) path.pop();
      if (!path.length && distance(c.pos, patient.pos) > 5) continue;
      dropCarried(s, c);
      c.task = { job: 'rescue', patient: patient.id, pos: path.at(-1) ?? c.pos, path, standby: true };
      return;
    }
  }
  function assignRescues(s, crew) {
    const injured = crew.filter(c => c.casualty);
    if (!injured.length) return;
    const unsafe = rescueHazards(s);
    const pending = new Map(), waiting = [], reserves = [];
    for (const patient of injured) {
      delete patient.casualty.delay;
      let prior = rescueWorker(s, patient);
      const remaining = rescueDeadline(patient) - s.tick;
      const prepare = unsafe.has(patient.pos) && remaining > 1 &&
        remaining <= rescueWindow * (patient.casualty.urgent ? 2 / 3 : 1 / 2);
      if (prior?.task.standby && (!prepare || !canRespond(s, prior, unsafe) || prior.task.path.some(pos => unsafe.has(pos)))) {
        prior.task = null;
        prior = undefined;
      }
      if (prior?.task.standby) reserves.push(prior);
      if (prepare && !prior) waiting.push(patient);
      if (unsafe.has(patient.pos) || remaining <= 0) continue;
      if (prior) {
        if (prior.task.manual || prior.task.carrying || patient.casualty.stabilizedAt !== undefined) continue;
        const stuck = prior.task.blockedTicks >= 2 && occupiedInCombat(s, prior, prior.task.path[0]);
        if (!stuck && !rescueTiming(s, prior, patient, prior.task.path, s.tick).late) continue;
        if (stuck && passable(s.tiles[patient.pos])) {
          // A bystander trying to clear the same jam may already be on the
          // patient's side. Never take over a player's move or treatment.
          const local = crew.filter(c => c !== prior && distance(c.pos,patient.pos) <= 1 &&
            (c.task?.job === 'clearSite' || !rescueProtectedJobs.has(c.task?.job) && c.task?.job !== 'firefight') &&
            canRespond(s, c, unsafe) && (c.pos === patient.pos || !occupiedInCombat(s,c,patient.pos)))
            .sort(medicOrder)[0];
          if (local) {
            dispatchRescue(s, local, patient, prior, local.pos === patient.pos ? [] : [patient.pos]);
            continue;
          }
          const detour = route(rescueDetours(s,prior,unsafe),prior.pos,patient.pos,false);
          if (detour && !rescueTiming(s,prior,patient,detour,s.tick).late) {
            prior.task.path = detour;
            delete prior.task.blockedTicks;
            continue;
          }
        }
      }
      pending.set(patient, prior);
    }
    if (!pending.size && !waiting.length) return;
    const enabled = crew.filter(c => !c.casualty && workPriority(c, 'heal'));
    const medics = enabled.filter(c => canRespond(s, c, unsafe) && c.task?.job !== 'firefight' && !rescueProtectedJobs.has(c.task?.job));
    for (const [patient, prior] of pending) {
      if (!prior) patient.casualty.delay = !enabled.length ? 'disabled' : !medics.length && !reserves.length ? 'busy' : 'range';
    }
    medics.sort(medicOrder);
    // A reachable patient can claim a waiting responder when everyone else is busy.
    for (const c of medics.concat(reserves.sort(medicOrder))) {
      if (!pending.size) break;
      assignRescue(s, c, pending, unsafe);
    }
    waiting.sort((a, b) => Number(!!b.casualty.urgent) - Number(!!a.casualty.urgent) || rescueDeadline(a) - rescueDeadline(b));
    for (const patient of waiting) prepareRescue(s, patient, medics, unsafe);
  }
  function rescueShelter(s, c, patient, unsafe) {
    const reserved = new Set(campCrew(s).filter(person => person !== c && reservesRestSpot(person.task)).map(person => person.task.pos));
    const indoors = indoorTiles(s);
    const field = rescuePaths(s, c.pos, unsafe);
    const priority = tile => medicalBed(tile) ? 0 : tile.bedOwner === patient.id ? 1 : tile.type === 'sleepSpot' ? 3 : 2;
    const bed = allBeds(s).filter(pos => indoors[pos] && !hasObjectOrder(s.tiles[pos]) && !reserved.has(pos) &&
      field[pos] >= 0 && mayUseBed(s,pos,patient))
      .sort((a,b) => priority(s.tiles[a]) - priority(s.tiles[b]) || field.steps[a] - field.steps[b])[0];
    if (bed !== undefined) return {pos:bed,path:route(field,c.pos,bed,false)};
    const local=restArea(s);
    let pos = c.pos, steps = indoors[c.pos] && local(c.pos) ? 0 : 13;
    for (let cell = indoors.indexOf(true); cell >= 0; cell = indoors.indexOf(true, cell + 1)) {
      if (!bareGround(s.tiles[cell]) || !local(cell) || field[cell] < 0 || field.steps[cell] >= steps ||
          reserved.has(cell) || s.tiles[cell].order || nearFire(s,cell)) continue;
      pos = cell;
      steps = field.steps[cell];
    }
    return { pos, path: route(field, c.pos, pos, false) };
  }
  function finishRescue(s, patient, worker) {
    const pos = patient.pos;
    const covered = !!indoorTiles(s)[pos];
    const hospital = covered && medicalBed(s.tiles[pos]);
    const medicine = worker && s.stock.meds > 0;
    const poultice = worker && !medicine && has(worker, 'fieldPoultice');
    if (medicine) spendStock(s, 'meds', 1);
    const medicineBenefit = medicine ? 6 + (has(worker, 'herbal') ? 16 : 0) : poultice ? 12 : 0;
    patient.hp = Math.max(patient.hp, (hospital ? 38 : covered ? 33 : 30) + medicineBenefit);
    patient.sick = Math.max(0, patient.sick - (medicine ? 18 : poultice ? 14 : 6));
    if (medicine || poultice) Health.treat(patient,hospital);
    if (medicine && covered) recoveryCare(s, worker, patient);
    patient.recovery = 'requested';
    patient.task = { job: 'convalesce', pos, path: [], covered };
    delete patient.casualty;
    if (worker) {
      worker.task = null;
      award(s, worker, 'heal', hospital ? 4 : 3);
      changeBond(s, worker, patient, 2);
      Civ.remember(s,patient,'Спасение · ' + worker.name + (hospital ? ' · лазарет' : covered ? ' · укрытие' : ' · помощь на месте'));
      rememberDeed(s, { deed: 'rescue', actor: worker.id, patient: patient.id });
      if (medicine) shareMedicine(s, worker, patient, pos);
    }
    perkEffect(s, worker, poultice ? 'fieldPoultice' : null, pos, 'heal', poultice ? 'Полевая припарка!' : hospital ? 'В лазарете' : 'Первая помощь', [], patient.id);
    note(s, worker ? `${worker.name} оказывает помощь. ${patient.name} восстанавливается.` : `${patient.name} приходит в себя после первой помощи.`, 'good', 'people', { person: patient.id, companion: worker?.id });
  }
  function recoveryCare(s, worker, patient) {
    if (has(worker, 'recoveryCare') && patient.energy < 100) {
      patient.energy = clamp(patient.energy + 18);
      perkEffect(s, worker, 'recoveryCare', patient.pos, 'heal', 'Уход под крышей!', [], patient.id);
    }
  }
  function firstAid(s, worker, patient) {
    if (patient.hp > 40 || patient.sick <= 1 || !has(worker, 'firstAid')) return;
    patient.sick = Math.max(1, patient.sick - 15);
    perkEffect(s, worker, 'firstAid', patient.pos, 'heal', 'Первая помощь!');
  }
  function shareMedicine(s, worker, patient, pos) {
    const second = campCrew(s).find(c => c !== patient && c.sick && distance(c.pos, pos) <= 4);
    if (!second || !linkedProc(s, worker, 'healingEcho')) return;
    second.sick = Math.max(0, second.sick - 22);
    second.hp = clamp(second.hp + 8);
    perkEffect(s, worker, 'healingEcho', pos, 'heal', 'Лекарство на двоих!', [second.pos]);
  }
  function stabilizeCasualty(s, worker, patient, unsafe) {
    if (patient.casualty.stabilizedAt !== undefined) return;
    patient.casualty.stabilizedAt = s.tick;
    delete patient.casualty.delay;
    firstAid(s, worker, patient);
    if (!has(worker, 'triageSweep')) return;
    const second = campCrew(s).filter(c => c !== patient && c.casualty && c.casualty.stabilizedAt === undefined &&
      c.casualty.deadline > s.tick && distance(c.pos, patient.pos) <= 1 && distance(c.pos, worker.pos) <= 1 &&
      !unsafe.has(c.pos)).sort((a, b) => a.casualty.deadline - b.casualty.deadline)[0];
    if (!second) return;
    second.casualty.stabilizedAt = s.tick;
    delete second.casualty.delay;
    firstAid(s, worker, second);
    perkEffect(s, worker, 'triageSweep', second.pos, 'heal', 'Перевязка на ходу!', [], second.id);
  }
  const stretcherGround = tile => (tile.floor || tile.type === 'bridge') && !entrances.includes(tile.type) && passable(tile);
  function emergencyAid(s, worker, patient, unsafe) {
    if (distance(worker.pos, patient.pos) > 1 || patient.casualty.stabilizedAt !== undefined) return false;
    stabilizeCasualty(s, worker, patient, unsafe);
    note(s, `${worker.name} успевает оказать первую помощь. ${patient.name} вне опасности.`, 'good', 'people', { person: patient.id, companion: worker.id });
    return true;
  }
  function rescueWork(s, c, task) {
    const patient = s.colonists.find(person => person.id === task.patient && !person.dead && person.hp > 0 && person.casualty);
    const unsafe = rescueHazards(s);
    if (task.standby) {
      const safe = pos => passable(s.tiles[pos]) && !unsafe.has(pos);
      if (!patient || !canRespond(s, c, unsafe) || !unsafe.has(patient.pos) || !task.path.every(safe)) c.task = null;
      else if (task.path.length) walkSteps(s, c, task.path, safe, 1);
      return;
    }
    if (!patient || rescueDeadline(patient) <= s.tick || patient.pos !== (task.carrying ? c.pos : task.pos) ||
        unsafe.has(c.pos) || unsafe.has(patient.pos)) {
      c.task = null;
      return;
    }
    const blocked = task.path.some(pos => unsafe.has(pos)) || task.path.length && !passable(s.tiles[task.path[0]]);
    if (task.carrying) {
      if (blocked || hasObjectOrder(s.tiles[task.pos]) || !indoorTiles(s)[task.pos] || !mayUseBed(s, task.pos, patient)) {
        Object.assign(task, rescueShelter(s, c, patient, unsafe));
      }
    } else if (blocked || !task.path.length && c.pos !== patient.pos) {
      c.task = null;
      return;
    }
    if (task.path.length) {
      const urgent = !task.carrying && patient.casualty.stabilizedAt === undefined &&
        rescueTiming(s, c, patient, task.path, s.tick).emergency;
      if (urgent && emergencyAid(s, c, patient, unsafe)) return;
      const from = c.pos, nextCell = task.path[0];
      walkSteps(s, c, task.path, pos => passable(s.tiles[pos]) && !unsafe.has(pos), 1);
      // Route costs account for terrain, but not a queue of stationary people.
      // Do not count walking credit accumulated on a slow tile as a traffic jam.
      if (!task.carrying && patient.casualty.stabilizedAt === undefined && c.pos === from &&
          task.path[0] === nextCell && occupiedInCombat(s,c,nextCell) &&
          (c.slowStep !== nextCell || c.moveCredit >= travelCost(s,c.pos,nextCell))) {
        task.blockedTicks = (task.blockedTicks ?? 0) + 1;
      } else delete task.blockedTicks;
      if (urgent) emergencyAid(s, c, patient, unsafe);
      if (task.carrying) {
        const next = task.path[0];
        if (c.pos !== from && has(c, 'stretcher') && next === 2 * c.pos - from && stretcherGround(s.tiles[c.pos]) &&
            stretcherGround(s.tiles[next]) && travelCost(s, c.pos, next) === 1 && !occupiedInCombat(s, c, next)) {
          takeStep(c, task.path);
        }
        patient.pos = c.pos;
        patient.facing = settlerFacing(c);
        c.energy = clamp(c.energy - .65);
      }
      return;
    }
    if (task.carrying) { finishRescue(s, patient, c); return; }
    stabilizeCasualty(s, c, patient, unsafe);
    const destination = rescueShelter(s, c, patient, unsafe);
    if (!destination.path.length) { finishRescue(s, patient, c); return; }
    patient.pos = c.pos;
    Object.assign(task, destination, { carrying: true });
    effect(s, c.pos, 'bonus', 'Спасение', [], patient.id);
  }
  function canRecover(s, c) {
    return !!c && !s.result && !c.dead && !c.casualty && !c.drafted && c.patrol === undefined && !journeyOf(s, c);
  }
  function setRecovery(s, id, enabled) {
    const c = campCrew(s).find(person => person.id === id);
    if (!canRecover(s, c) || crisis(c.task) || isRecovering(c) === enabled || enabled && !recoveryNeeded(c)) return false;
    if (enabled) {
      c.recovery = 'requested';
      updateRecovery(s, c);
    } else {
      if (c.hp < 36) c.recovery = 'deferred';
      else delete c.recovery;
      if (c.task?.job === 'convalesce') c.task = null;
    }
    return true;
  }
  // When the whole crew is in care, waiting for discharge can become fatal
  // before the next meal. One mobile patient may gather a nearby ripe crop.
  // The ordinary work loop owns the harvest, time, XP and return to bed.
  const youngRoots = (s,tile) => tile.type === 'field' && tile.fieldZoneId !== undefined &&
    plantedCrop(tile) === 'roots' && cropStage(s,tile) === 'green';
  const emptyPantry = s => !s.stock.food && !mealCount(s) && !s.piles.some(item => stockKey(item.key) === 'food');
  const starving = group => group.some(c => !c.casualty && c.hunger >= 70);
  // A ripe crop or fresh berries always beat digging a row up early. Check
  // both the path and the work cell before interrupting an ordinary task.
  function gatherBeforeStarvation(s,group) {
    if (s.tick % 4 || !starving(group) || !emptyPantry(s) || shelterHours(s) || guardingThreat(s) ||
        group.some(c => ['farm','forage','fish','butcher'].includes(c.task?.job))) return;
    const volunteers = group.filter(c => !c.casualty && !c.drafted && !committed(c) && !isRecovering(c) &&
      !c.carry && c.patrol === undefined && !journeyOf(s,c) && c.hp >= 40 && c.energy >= 24 &&
      [undefined,'rest','sow','wood','research'].includes(c.task?.job) && !c.task?.input);
    let best;
    for (const c of volunteers) {
      const close = localDistances(s,c.pos,14,true);
      for (const [pos,steps] of close) {
        const tile = s.tiles[pos];
        const early = youngRoots(s,tile);
        const job = crops.includes(tile.type) && !hasObjectOrder(tile) && (early || cropFraction(s,tile) >= 1) ?
          'farm' : berriesReady(s,tile) && (!tile.order || tile.order === 'forage') ? 'forage' : null;
        if (!job || !workPriority(c,job) || !availableTo(s,pos) || workZones(s).blocked.has(pos) || nearFire(s,pos) || leisureDanger(s,pos) ||
            Health.penalty(c,job,steps) === Infinity || group.some(other => other !== c && other.task?.pos === pos)) continue;
        const path = route(paths(s,c.pos),c.pos,pos,job === 'forage');
        if (!path || path.length > 14 || path.some(cell => workZones(s).blocked.has(cell) || nearFire(s,cell) || leisureDanger(s,cell))) continue;
        const cost = path.length + (early ? 15 : 0);
        if (!best || cost < best.cost) best = {c,job,pos,path,cost,early};
      }
    }
    if (!best) return;
    const {c,job,pos,path,early} = best;
    c.task = {job,pos,path,work:0,emergencyGather:true};
    if (job === 'farm' && s.tiles[pos].glean) c.task.glean = true;
    note(s,c.name + (early ? ' идёт за молодыми корнеплодами. Ранний сбор даст меньше еды.' :
      ' прерывает работу, чтобы собрать еду для голодающих.'),'story','people');
  }
  function gatherForPatients(s, group) {
    if (s.tick % 4 || s.stock.food || guardingThreat(s) || !group.some(c => c.hunger >= 22) ||
        group.some(c => !c.casualty && !isRecovering(c) || c.task?.relief) || mealCount(s) ||
        s.piles.some(item => stockKey(item.key) === 'food')) return;
    const volunteers = group.filter(c => c.recovery === 'auto' && c.task?.job === 'convalesce' &&
      !committed(c) && !c.drafted && !c.casualty && c.hp >= 32 && c.energy >= 24 &&
      !c.carry && c.patrol === undefined && !journeyOf(s,c)).sort((a,b) => b.hp - a.hp);
    for (const c of volunteers) {
      const safe = pos => !workZones(s).blocked.has(pos) && !nearFire(s,pos) && !leisureDanger(s,pos);
      if (!safe(c.pos)) continue;
      // A room may be near the crops but have its only exit on the far
      // side. Only a mobile patient with enough daylight can go farther.
      const hour = s.tick % DAY;
      const reach = c.hp >= 48 && c.energy >= 36 && hour >= 3 ?
        Math.max(12, Math.min(22, 33 - hour - 4)) : 12;
      const close = localDistances(s,c.pos,reach,true);
      for (const pos of close.keys()) {
        const tile = s.tiles[pos];
        const ripening = youngRoots(s,tile) && cropRemaining(s,tile) <= reach;
        const job = crops.includes(tile.type) && !hasObjectOrder(tile) && (ripening || cropFraction(s,tile) >= 1) ? 'farm' :
          berriesReady(s,tile) && (!tile.order || tile.order === 'forage') ? 'forage' : null;
        if (!job || !workPriority(c,job) || !availableTo(s,pos) || !safe(pos)) continue;
        const end = job === 'farm' ? pos : neighbors(pos).filter(cell => close.has(cell) && standable(s.tiles[cell],s.tiles))
          .sort((a,b) => close.get(a) - close.get(b))[0];
        if (end === undefined || Health.penalty(c,job,close.get(end)) === Infinity) continue;
        const path = findPath(s,c.pos,end);
        if (!path || path.length > reach || ripening && cropRemaining(s,tile) > path.length || !path.every(safe)) continue;
        c.task = { job, pos, path, work:0, relief:true };
        if (ripening) c.task.ripening = true;
        note(s,c.name + ' ненадолго прерывает лечение за едой. В лагере некому собрать урожай.', 'story','people', { person: c.id });
        return;
      }
    }
  }
  function updateRecovery(s, c) {
    if (c.recovery === 'deferred') {
      if (c.hp >= 50) delete c.recovery;
      return;
    }
    const active = isRecovering(c);
    const job = c.task?.job;
    if ((!active && (c.hp >= 36 || job === 'guard')) || !canRecover(s, c)) return;
    if (!recoveryNeeded(c)) { setRecovery(s, c.id, false); return; }
    if (c.task?.relief) {
      if (c.hp >= 24 && c.energy >= 12 && !guardingThreat(s) && !nearFire(s,c.pos) &&
          !leisureDanger(s,c.pos) && !nearFire(s,c.task.pos) && !leisureDanger(s,c.task.pos)) return;
      c.task = null;
    }
    if (job === 'convalesce' && !nearFire(s,c.task.pos) &&
        (sleepFurniture(s.tiles[c.task.pos].type) || (s.tick+c.id)%4)) return;
    if (mayFinishFirst.has(job)) return;
    const coveredOnly = c.recovery !== 'requested';
    if (coveredOnly && !indoorTiles(s).includes(true)) return;
    const previous = paths(s, c.pos);
    const pos = restSpot(s, c, previous, { coveredOnly, care: true });
    if (pos === undefined) return;
    c.recovery ??= 'auto';
    c.task = { job: 'convalesce', pos, path: route(previous, c.pos, pos, false), covered: !!indoorTiles(s)[pos] };
  }
  function wantsShelter(s, c, indoors) {
    const task = c.task;
    if (!indoors.length || c.drafted || c.patrol !== undefined || indoors[task?.pos] ||
        ['guard', 'shelter', 'convalesce', 'heal', 'rescue', 'capture', 'recover', 'eat', 'clearSite', 'hide', 'move', 'firefight'].includes(task?.job)) return false;
    const cargo = task?.job === 'deliver' ? c.carry?.key : task?.job === 'haul' && !task.relocate ? task.key : null;
    const provisions = cargo === 'meal' || stockKey(cargo) === 'food';
    const urgentFood = s.stock.food <= campCrew(s).length * 2 && c.hp >= 64 &&
      (task?.path?.length ?? Infinity) <= (provisions ? 8 : 3) &&
      (provisions || ['farm', 'forage', 'butcher'].includes(task.job));
    return !urgentFood;
  }
  function seekShelter(s, c, indoors) {
    if (!wantsShelter(s,c,indoors)) return;
    const hot = hotHours(s);
    if (hot && (c.energy > 65 && c.hp > 60 || temperatureAt(s, c.pos) < 30)) return;
    const previous = paths(s, c.pos);
    const pos = restSpot(s, c, previous, { coveredOnly: true, hot });
    if (pos !== undefined) c.task = { job: 'shelter', pos, path: route(previous, c.pos, pos, false) };
  }
  const needsWarmCare = c => c.hp < 64 || c.sick > 0 || Health.hasInjury(c);
  function gatherForWarmth(s,crew,indoors,hutBeds) {
    if (s.autoColony && indoors && s.weather === 'cold' && s.tick % DAY === 33) {
      const best = suggestWarmRoom(s);
      if (best?.ready && !best.selected) setWarmRoom(s,best.pos);
    }
    if (s.warmRoom === undefined) return;
    const ctx = indoors && s.weather === 'cold' && !guardingThreat(s) ? warmRoomContext(s) : null;
    const plan = ctx && inspectWarmRoom(s,s.warmRoom,ctx);
    for (const c of crew) if (c.task?.warmRoom !== undefined) {
      const task = c.task;
      if (!plan?.cells.includes(task.pos) || task.path.some(p => ctx.unsafe.has(p) || !passable(s.tiles[p]))) c.task = null;
      else if (!plan.status.active) delete task.warmRoom;
    }
    if (!plan?.status.active) return;
    // Reserve scarce places by need before the normal work loop, independent
    // of roster order. Keep explicit orders, urgent work and usable beds.
    const waiting = crew.filter((c,i) => {
      if (c.task?.warmRoom !== undefined || !canRecover(s,c) || committed(c) || c.hp<36 || isRecovering(c) ||
          c.task?.wildlife != null || c.task?.job === 'lead' || c.task?.job === 'engage' || legacyShelter(s,c,i,hutBeds)) return false;
      if (c.task?.job === 'shelter') return bareGround(s.tiles[c.task.pos]);
      return wantsShelter(s,c,indoors);
    }).sort((a,b) => Number(needsWarmCare(b))-Number(needsWarmCare(a)) || a.hp-b.hp || a.id-b.id);
    if (!waiting.length) return;
    const beds = personalBeds(s).filter(pos => indoors[pos]);
    for (const c of waiting) {
      const free = plan.cells.filter(pos => !ctx.occupied.has(pos) || ctx.occupied.get(pos) === c);
      if (!free.length) continue;
      const pathsHere = paths(s,c.pos,ctx.unsafe.size ? ctx.unsafe : -1);
      if (beds.length) {
        const blocked = restBlocker(s,c,pathsHere);
        if (beds.some(pos => mayUseBed(s,pos,c) && !blocked(pos))) continue;
      }
      const path = route(pathsHere,c.pos,s.warmRoom,free);
      if (!path) continue;
      const pos = path.at(-1) ?? c.pos;
      ctx.occupied.set(pos,c);
      c.task = {job:'shelter',pos,path,warmRoom:s.warmRoom};
    }
  }
  // The cold night straddles the 06:00 day boundary. Changing rooms or
  // briefly running out of fuel cannot award another visit that night.
  const warmNight = tick => Math.floor((tick - 33) / DAY);
  function shareWarmth(s,crew) {
    if (s.warmRoom === undefined || !shelterHours(s) || s.weather !== 'cold' ||
        s.warmCare && warmNight(s.warmCare.tick) === warmNight(s.tick)) return;
    const guests = crew.filter(c => !c.dead && c.task?.warmRoom === s.warmRoom &&
      c.pos === c.from && c.pos === c.task.pos && !c.task.path.length);
    if (guests.length < 2) return;
    const person = guests.filter(needsWarmCare).sort((a,b) => a.hp-b.hp)[0];
    if (!person) return;
    const helper = guests.filter(c => !needsWarmCare(c) && c.hunger < 48 && bond(s,person,c) > -3)
      .sort((a,b) => bond(s,person,b)-bond(s,person,a))[0];
    if (!helper) return;
    const climate = roomClimate(s);
    if (shelterAt(s,person.pos,climate) !== 'heated' || shelterAt(s,helper.pos,climate) !== 'heated') return;
    const mood = person.mood, relation = bond(s,person,helper);
    person.mood = clamp(person.mood+5);
    changeBond(s,person,helper,1);
    s.warmCare = {tick:s.tick,pos:s.warmRoom,person:person.id,helper:helper.id,
      mood:Math.round(person.mood-mood), relation:bond(s,person,helper)-relation};
    Civ.remember(s,person,'Поддержка в мороз · ' + helper.name);
    Civ.remember(s,helper,'Вместе у огня · ' + person.name);
    note(s,helper.name + ' и ' + person.name + ' вместе согрелись. Поддержка в мороз · ' + person.name +
      ' · настроение +' + s.warmCare.mood + '.', 'good','people',{person:person.id,companion:helper.id,pos:s.warmRoom});
  }
  function decisionReason(s, c) {
    const task = c.task;
    if (!task || c.dead) return '';
    if (task.manual) return 'Выполняет ваш приказ';
    if (task.autoDefense) return task.job==='engage' ? 'Защищает поселение · перехватывает нападающего' :
      task.job==='guard' ? 'Возвращается защищать лагерь' : 'Уходит от нападающих в безопасное место';
    if (task.fireside!=null) return task.path.length?'Идёт к очагу · '+task.withName:task.topic+' · до 22:00';
    if (task.kind==='bedtime') return 'Провожает до постели · '+task.withName;
    if (task.watch) return 'Ночной караул на своём посту до 06:00';
    if (task.earlyWalk && task.path.length) return 'Вышел заранее · до постели далеко';
    if (task.catchUp) return 'Отсыпается после пропущенного сна';
    if (task.wildlife != null) return 'Работы у логова приостановлены. Возвращается в лагерь';
    if (task.freight) return 'Подвоз сырья · ' + Civ.lines[task.freight.line].name;
    if (task.winterSowing) return 'Последняя грядка опустела. Сеет на месте, пока не ударил мороз';
    if (task.glean) return task.job === 'deliver' ? 'Несёт урожай с грядки в запас лагеря' :
      cropStage(s,s.tiles[task.pos]) === 'ripe' ? 'Урожай успел созреть. Собирает без потерь' :
      'Ранний сбор · ' + earlyYield(s,s.tiles[task.pos]) + ' порц. Ещё нужно донести до склада';
    if (task.emergencyGather) return youngRoots(s,s.tiles[task.pos]) ?
      'В лагере голодают. Молодые корнеплоды дадут половину урожая' : 'Собирает еду для голодающих';
    if (task.winterHarvest) return 'До утра может не хватить еды. Несёт свежий урожай к ночной трапезе';
    if (task.winterRun) return 'До утренней трапезы может не хватить еды. Спешит до ночного мороза';
    if (task.ripening && youngRoots(s,s.tiles[task.pos])) return 'К приходу на поле корнеплоды должны созреть';
    if (task.relief) return task.job === 'deliver' ? 'Доставляет урожай для больных' :
      'В лагере все на лечении. Собирает еду до возвращения в постель';
    if (task.job==='toilet') return task.outdoors ? 'Нет подходящей свободной уборной' : 'Занимает кабинку для себя';
    if (task.warmRoom !== undefined) return task.path.length ? 'Нет свободной постели. Идёт в общую тёплую комнату' :
      'Греется в общей комнате. Здесь можно поддержать ослабевшего соседа';
    if (task.job === 'shelter') return hotHours(s) ? 'Ищет прохладу в зной' : 'Прячется от мороза';
    if (task.job === 'rest' || task.job === 'convalesce') {
      const tile = s.tiles[task.pos];
      if (medicalBed(tile)) return 'В лазарете до выздоровления';
      if (task.earlyNight && indoorTiles(s)[task.pos]) return 'Лагерь обещал постель. Сегодня можно лечь пораньше.';
      if (tile.bedOwner === c.id) return indoorTiles(s)[task.pos] ? 'Своя кровать под крышей' :
        'Своё место под открытым небом · нет свободной постели под крышей';
      if (!sleepFurniture(tile.type)) return 'Нет свободной доступной кровати под крышей';
      if (task.job === 'convalesce') return 'Восстановление на свободной кровати';
      return c.energy < 24 ? 'Мало сил' : 'Сон по распорядку';
    }
    if (task.job === 'eat') return c.hunger >= 48 ? 'Сильный голод' : task.tableWait ? 'Ждёт соседа за столом' : 'Время трапезы';
    if (remembranceTask(c)) return task.path.length ? 'Идёт к могиле' : 'Хочет попрощаться с близким человеком';
    if (supportTask(c)) return task.kind === 'support' ? 'У друга тяжёлый день' : 'Рядом человек, которому можно довериться';
    if (task.job === 'leisure') return task.partner !== undefined ? 'Встреча с товарищем' : 'Восстанавливает настроение';
    if (task.score === undefined) return '';
    const branch = workType(task.job, task.project);
    if (!branch) return '';
    const reasons = [workPriorities[workPriority(c, branch)] + ' приоритет'];
    if (s.tiles[task.pos]?.urgent) reasons.push('срочный приказ');
    if (c.job === branch) reasons.push('профессия');
    if (task.expertise) reasons.push('навык ур. ' + task.expertise);
    if (task.topic) reasons.push(technologies[task.topic].name);
    return reasons.join(' · ');
  }
  const protectedTravel = new Set(['move','guard','hide','engage','patrol','rescue','heal','recover',
    'capture','lead','firefight','retreat']);
  function returnFromDanger(s,c,zones) {
    const task = c.task;
    if (committed(c) || c.drafted || c.casualty || c.patrol !== undefined || journeyOf(s,c) ||
        protectedTravel.has(task?.job) && task.wildlife == null) return;
    const {known,blocked} = zones;
    const inside = blocked.has(c.pos);
    if (task?.wildlife != null) {
      if (!known.some(site => site.pos === task.wildlife)) { c.task=null; return; }
      if (task.path.length && task.path.every(pos=>passable(s.tiles[pos]) && !routeHazards(s).has(pos))) return;
    } else if (!inside) {
      if (!task) return;
      if (blocked.has(task.pos)) {
        if (task.job === 'build') note(s,c.name + ' откладывает стройку рядом с логовом. Заказ сохранён.','bad','people', { person: c.id });
        c.task=null;
      }
      else if (task.path?.some(p=>blocked.has(p))) {
        const end = task.path.at(-1);
        const detour = route(paths(s,c.pos,foodHazards(s)),c.pos,end,false);
        if (detour) task.path=detour;
        else c.task=null;
      }
      return;
    }
    let home = campGround(s);
    // The exclusion zone must be traversable on the way out. Prefer a wide
    // berth around animals, falling back to a gap between them if necessary.
    const avoid = new Set([...rescueHazards(s),...routeHazards(s)]);
    let path;
    for (const obstacles of [avoid,routeHazards(s)]) {
      if (blocked.has(home)) break;
      path = route(paths(s,c.pos,obstacles),c.pos,home,false);
      if (path) break;
    }
    // A new wall or fire may have cut off camp. Get out of range first.
    if (!path && inside) {
      const obstacles = routeHazards(s);
      const exits = localDistances(s,c.pos,denRadius*2+2,true,obstacles);
      const exit = [...exits.keys()].find(pos=>!blocked.has(pos) && standable(s.tiles[pos],s.tiles));
      if (exit !== undefined) {
        home = exit;
        path = route(paths(s,c.pos,obstacles),c.pos,home,false);
      }
    }
    if (!path?.length) { c.task=null; return; }
    const site = known.find(({pos,area})=>distance(pos,c.pos)<=area.unsafeRadius || task?.wildlife === pos);
    if (!site) { c.task=null; return; }
    if (task?.wildlife == null) {
      const message = 'Путь к работе опасен · ' + site.area.name;
      Civ.remember(s,c,message);
      note(s,c.name + ' возвращается в лагерь. ' + message + '.','bad','people', { person: c.id });
    }
    c.task = {job:'retreat',pos:home,path,wildlife:site.pos};
  }
  // Half-hours since 06:00. Energy covers exertion, sleep pressure also builds
  // on quiet days. An uninterrupted night clears some prior sleep debt too.
  const shifts = {
    day:   {name:'Дневная', start:32},
    late:  {name:'Поздняя', start:40},
    night: {name:'Ночная', start:0},
    watch: {name:'Караул', start:0}
  };
  const sleepSchedule = Object.freeze({start:shifts.day.start,end:DAY,duration:16,day:24,night:72,promised:90,
    bedtime:20, tired:44, catchUp:60});
  const shiftOf = c => Object.hasOwn(shifts,c.shift) ? c.shift : 'day';
  const sleepHours = (s,c) => (s.tick + DAY - shifts[shiftOf(c)].start) % DAY < sleepSchedule.duration;
  const tired = c => c.sleepPressure >= sleepSchedule.tired;
  const rested = (s,c) => c.restedUntil>s.tick && !tired(c);
  // A full stomach and an uninterrupted night's sleep help a shaken settler
  // recover. The effect fades towards neutral and stops after a missed meal.
  const restMood = (s,c) => rested(s,c) && c.hunger === 0 ? Math.max(0, 60 - c.mood) / (2 * DAY) : 0;
  function sleepDue(s,c) {
    if (c.sleepPressure>=sleepSchedule.catchUp) return true;
    if (!(c.sleepPressure>=sleepSchedule.bedtime) || !sleepHours(s,c)) return false;
    // Keep food moving before the next meal. After prolonged wakefulness
    // even the last carrier gets a recovery break.
    if (!tired(c) && workPriority(c,'haul') && s.piles.some(p=>edibleCargo(p.key) &&
        distance(c.pos,p.pos)<=2 && !inputReserved(s,p,false,c))) return false;
    return true;
  }
  function setShift(s,id,key) {
    const c = s.colonists.find(person=>person.id===id && !person.dead);
    if (s.result || !c || typeof key!=='string' || !Object.hasOwn(shifts,key) || shiftOf(c)===key) return false;
    c.shift=key;
    if (c.task?.watch && !guardingThreat(s)) c.task=null;
    return true;
  }
  function watchPost(s,c) {
    if (c.shift!=='watch' || s.tick%DAY < shifts.day.start || c.watchRecall===Math.floor(s.tick/DAY) ||
        !canGuard(s,c) || c.carry || c.hunger>=48 || guardingThreat(s)) return;
    const pos=guardPlanPosts(s).find(post=>post.id===c.id)?.pos;
    if (pos!=null && guardGround(s.tiles[pos]) && !nearFire(s,pos)) return pos;
  }
  function updateSleep(s,c,asleep) {
    c.sleepPressure=clamp((c.sleepPressure ?? 0)+(asleep ? -3 : 1),0,64);
    if (asleep) {
      c.sleepRun=(c.sleepRun ?? 0)+1;
      if (c.sleepRun>=8) c.restedUntil=s.tick+32;
    } else delete c.sleepRun;
    if (!asleep && tired(c)) c.mood=clamp(c.mood-.1);
  }
  const promisedBed = (s,c) => s.pledge?.type==='bed' && s.pledge.target===c.id && s.pledge.accepted!=null;
  function chooseTask(s, c) {
    const previous = paths(s, c.pos);
    const {blocked} = workZones(s);
    if (c.carry) {
      if (c.carry.freight) {
        const resume = workshopDelivery(s,c,c.carry.freight,c.carry.amount,previous);
        if (resume) return resume;
        // A removed or unreachable shelf must not strand the goods.
        delete c.carry.freight;
      }
      if (bodyOwner(s, c.carry.key)?.body.order === 'bury') {
        const burial = burialDestination(s, c, previous, c.carry.key);
        if (burial) return burial;
        dropCarried(s, c);
        return null;
      }
      if (isCarcass(c.carry.key)) {
        const butcher = butcherTask(s, c, previous);
        if (butcher) return { job: butcher.job, pos: butcher.pos, path: route(previous, c.pos, butcher.end, false), work: 0 };
      }
      const access = edibleCargo(c.carry.key) ? foodPaths(s,c.pos,previous) :
        blocked.size ? paths(s,c.pos,blocked) : previous;
      const delivery = storageDestination(s,c,access);
      if (delivery) return delivery;
      dropCarried(s, c);
    }
    const night = sleepHours(s,c);
    const nearby = campCrew(s);
    const due = sleepDue(s,c);
    const earlyNight = !due && night && c.energy>=sleepSchedule.night && c.energy<sleepSchedule.promised && promisedBed(s,c);
    if (due || c.energy < (night ? sleepSchedule.night : sleepSchedule.day) || earlyNight) {
      const pos = restSpot(s, c, previous);
      if (!earlyNight) {
        if (pos === undefined) return null;
        return { job: 'rest', pos, path: route(previous, c.pos, pos, false) || [],
          ...(due ? night ? {scheduledSleep:true} : {catchUp:true} : {}) };
      }
      if (pos!=null && regularBed(s.tiles[pos]) && indoorTiles(s)[pos])
        return {job:'rest',pos,path:route(previous,c.pos,pos,false),earlyNight:true};
    }
    const toilet=toiletTask(s,c,previous);
    if (toilet) return toilet;
    const post=watchPost(s,c);
    if (post!=null) {
      const path=route(previous,c.pos,post,false);
      if (path) return {job:'guard',pos:post,path,plannedPost:true,watch:true};
    }
    // Reserve a distant bedroom in time to walk there before the sleep
    // window opens. Finish immediate personal needs and watch duty first.
    const untilBed=(shifts[shiftOf(c)].start+DAY-s.tick%DAY)%DAY;
    if (untilBed>0 && untilBed<=8 && c.sleepPressure>=sleepSchedule.bedtime &&
        c.hunger<28 && s.stock.food>=nearby.length*2 && !guardingThreat(s)) {
      const pos=restSpot(s,c,previous,{coveredOnly:true});
      if (pos!=null && regularBed(s.tiles[pos]) && previous.steps[pos]>=Math.max(10,untilBed*tempo(s,'move'))) {
        const path=route(previous,c.pos,pos,false);
        if (path) return {job:'rest',pos,path,scheduledSleep:true,earlyWalk:true};
      }
    }
    const others = nearby.filter(person => person !== c && person.task);
    const taken = new Set(others.filter(p => !['rest', 'heal', 'recover', 'clearSite', 'eat'].includes(p.task.job)).map(p => p.task.pos));
    // A roof protects stored food, but a small pantry must not stop a large
    // settlement from harvesting enough for two cold days.
    const coldDay = nearby.length * (4 - Number(s.rations === 'light')) + (s.children?.length ?? 0);
    const foodTarget = Math.max(protectedFood(s), coldDay * 2) + (s.focus === 'farm' ? 32 : 0);
    const meals = mealCount(s);
    const urgentFood = s.stock.food <= nearby.length && s.stock.food + meals <= nearby.length;
    const lowFood = s.stock.food < nearby.length * 4;
    const needsFirstMeal = !meals && s.stock.food >= nearby.length && !others.some(person => person.task.job === 'cook');
    const candidates = [];
    if (workPriority(c, 'combat')) for (const prisoner of s.valley?.prisoners ?? []) {
      if (!['ordered', 'transport'].includes(prisoner.status) ||
          others.some(person => person.task?.job === 'capture' && person.task.prisoner === prisoner.person.id)) continue;
      const end = routeEnd(previous, prisoner.pos, !standable(s.tiles[prisoner.pos], s.tiles));
      if (end !== undefined) candidates.push({ job: 'capture', pos: prisoner.pos, prisoner: prisoner.person.id,
        end, score: 44 - previous.steps[end] * .9 });
    }
    if (workPriority(c, 'build')) for (const source of Object.keys(s.reinstalls ?? {}).map(Number)) {
      if (taken.has(source)) continue;
      const end = routeEnd(previous, source, outsideBuilding(buildingCells(s, source)));
      const destination = s.reinstalls[source];
      if (end !== undefined && routeEnd(previous, destination.target, outsideBuilding(destination.cells)) !== undefined)
        candidates.push({ job: 'install', pos: source, end, score: 22 - previous.steps[end] * .9 });
    }
    const butcher = butcherTask(s, c, previous);
    if (butcher) candidates.push({ ...butcher, score: butcher.score + (urgentFood ? 12 : 0) });
    const carePriority = workPriority(c, 'heal');
    if (carePriority && s.stock.meds > others.filter(person => person.task.job === 'heal').length) {
      const patients = nearby.filter(p => !committed(p) && !p.casualty && p.sick && (p.hp < 92 || p.sick > 20) &&
        (c.job === 'heal' || carePriority === 1 || p.hp < 68) &&
        !p.drafted && p.patrol === undefined && !journeyOf(s, p) && p.task?.job !== 'guard' &&
        p.task?.job !== 'heal' && p.task?.job !== 'recover' &&
        !others.some(other => other.task.job === 'heal' && other.task.patient === p.id)).sort((a, b) => a.hp - b.hp);
      for (const patient of patients) {
        const care = treatment(s, c, patient, previous);
        if (!care) continue;
        candidates.push({ ...care, score: Infinity });
        break;
      }
    }
    const camp = campPosition(s), live = runtime.get(s);
    live.sites ??= jobSites(s, camp, live.nav);
    const settling = s.scenario === 'pioneers' && day(s) <= 4;
    const needsShelter = (settling || (live.plannedBeds ??= personalBeds(s).length>0 ||
      [...orderedPositions(s)].some(pos=>['bed','sleepSpot'].includes(blueprint(s.tiles[pos]))))) &&
      (live.earlyBeds ??= shelters(s)) < nearby.length;
    const hauling = workPriority(c, 'haul');
    let linePlan;
    if (hauling && s.grid?.line && !nearby.some(p=>workshopFreight(p)?.line===s.grid.line)) {
      linePlan = live.industryPlan ??= industryStatus(s);
      const pickup = workshopPickup(s,c,linePlan,previous);
      if (pickup) candidates.push(pickup);
    }
    if (hauling) for (const person of s.colonists) {
      const order = person.body?.order, key = bodyKey(person);
      if (!order || others.some(worker => worker.task.key === key)) continue;
      const item = bodyLocation(s, key)?.item;
      if (!item) continue;
      const end = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
      if (end === undefined || order === 'bury' && !burialDestination(s, c, previous, item.key)) continue;
      candidates.push({ job: order === 'strip' ? 'stripBody' : 'collectBody', pos: item.pos, end, key: item.key,
        score: 43 - previous.steps[end] });
    }
    const requestedItems = ordersFor(c).map(gearKey);
    for (const gear of requestedItems) {
      const reserved = new Set(others.filter(person => person.task.job === 'equip').map(person => person.task.pos));
      const items = [...s.piles, ...s.stacks].filter(item => item.key === gear && !reserved.has(item.pos));
      let pickup;
      for (const item of items) {
        const end = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
        if (end === undefined) continue;
        const score = 46 - previous.steps[end];
        if (!pickup || score > pickup.score) pickup = { job: 'equip', pos: item.pos, end, key: gear, score };
      }
      if (pickup) candidates.push(pickup);
    }
    const loose = hauling ? s.piles : [];
    // At dusk the crew will shelter until after breakfast. Give one short
    // delivery a head start while there is still daylight for the round trip.
    const hour = s.tick % DAY;
    const winterRun = loose.length && s.weather === 'cold' && hour >= 16 && hour < 33 &&
      s.stock.food + meals < nearby.length * (hour < 32 ? 3 : 2) + (s.children?.length ?? 0) &&
      workPriority(c,'haul') <= 2 && c.hp >= 64 && !c.sick && !others.some(foodTrip);
    const relocating = hauling && live.nav.stockpiles.size ? s.stacks : [];
    const piles = relocating.length ? [...loose, ...relocating] : loose;
    const queuedWood = loose.some(pile => pile.key === 'wood') ? live.sites.reduce((total, pos) => {
      const tile = s.tiles[pos], plan = blueprint(tile);
      return total + (plan && material(plan) === 'wood' ? queuedSupply(tile, plan) : 0);
    }, 0) : 0;
    const spareWood = queuedWood > 0 && s.stock.wood >= queuedWood;
    let suppliesReachable;
    const unsafe = loose.some(item => edibleCargo(item.key)) ? foodHazards(s) : null;
    const foodAccess = unsafe?.size ? foodPaths(s,c.pos,previous,unsafe) : previous;
    const storage = piles.length ? storagePlan(s, c, previous, foodAccess, nearby) : null;
    // On a joined frontier, merely asking about the far shelf can expand a
    // worker's search across the entire map. Reject reserved jobs and equal
    // priority relocations before probing any routes.
    const destinations = new Map();
    const canStore = (key,current) => {
      const id = key+'/'+current;
      if (!destinations.has(id)) destinations.set(id,storage.cells.some(pos =>
        storage.available(pos,key,current)>0));
      return destinations.get(id);
    };
    let remotePickup;
    for (let i = 0; i < piles.length; i++) {
      const pile = piles[i], relocate = i >= loose.length;
      if (relocate && linePlan?.inputs?.some(item=>!item.virtual && item.pos===pile.pos)) continue;
      const current = relocate ? storage.rank(pile.pos, pile.key) : 0;
      // No relocation can outrank this stack, even before checking its route.
      if (current >= storage.maximum) continue;
      if (bodyOwner(s, pile.key)?.body.order) continue;
      if (pile.amount <= inputReserved(s, pile, relocate, c)) continue;
      if (isCarcass(pile.key) && carcassReserved(s, pile.pos, c)) continue;
      if (isEquipment(pile.key) && (requestedItems.includes(pile.key) || others.some(person => person.task.job === 'equip' && person.task.pos === pile.pos))) continue;
      const claimant = others.find(person=>person.task.job==='haul' &&
        person.task.pos===pile.pos && person.task.key===pile.key);
      if (claimant) {
        // A carrier by the outlet may have been resting when a distant
        // worker first claimed it. Only hand off an automatic, empty trip.
        if (relocate || pile.pos!==linePlan?.outlet || committed(claimant) || claimant.carry ||
            claimant.task.relocate || claimant.task.path.length<=2*workshopReach ||
            distance(c.pos,pile.pos)>workshopReach || previous[pile.pos]<0 ||
            previous.steps[pile.pos]>workshopReach) continue;
        remotePickup=claimant;
      }
      if (!canStore(pile.key,current)) continue;
      const adjacent = !standable(s.tiles[pile.pos], s.tiles);
      suppliesReachable ??= paths(s, camp);
      if (!(adjacent ? neighbors(pile.pos) : [pile.pos]).some(pos => suppliesReachable[pos] >= 0)) continue;
      const food = !relocate && edibleCargo(pile.key);
      if (food && unsafe.has(pile.pos)) continue;
      const access = food ? foodAccess : previous;
      const end = routeEnd(access, pile.pos, adjacent);
      const beforeFrost = food && winterRun && end !== undefined && access.steps[end] <= 8 &&
        suppliesReachable[end] >= 0 && suppliesReachable.steps[end] <= 8;
      const urgentPickup = (urgentFood || beforeFrost) && food;
      if (end !== undefined) candidates.push({ job: 'haul', key: pile.key, pos: pile.pos, end, ...(relocate ? { relocate } : {}),
        ...(beforeFrost ? {winterRun:true} : {}),
        score: (pile.urgent ? 47 : relocate ? 4 : pile.key === 'wood' && spareWood ? 8 : 34) +
          (urgentPickup ? 18 : 0) - access.steps[end] * .5 });
    }
    if (s.grime && workPriority(c,'haul')) for (const key of Object.keys(s.grime)) {
      const pos = Number(key), dirt = s.grime[pos];
      if (!ownsGrime(s,pos) || taken.has(pos) || s.tiles[pos].order || leisureDanger(s,pos)) continue;
      // Pick up outdoor messes locally between jobs. A puddle on soil
      // will soak in before a hauler can get there and finish sweeping.
      const outside=!dirt.urgent && reliefStain(dirt.kind) && !s.tiles[pos].floor &&
        bareGround(s.tiles[pos]) && !indoorTiles(s)[pos];
      if (outside && (distance(pos,camp)>3 || previous.steps[pos]>4 ||
          dirt.kind==='urine' && softSoil(s.tiles[pos]))) continue;
      const end = routeEnd(previous,pos,[pos,...neighbors(pos)].filter(cell => standable(s.tiles[cell],s.tiles) && !fireAt(s,cell)));
      if (end === undefined) continue;
      const score=dirt.urgent ? 53 : dirt.kind==='vomit' ? 34 : (outside ? -34 : 6) + 5*dirt.amount;
      candidates.push({job:'clean',pos,end,work:0,score:score-previous.steps[end]*.7});
    }
    const demand = buildings(s, 'smelter') ? smeltingDemand(s, live.sites) : [];
    const gearDemand = workPriority(c, 'craft') && buildings(s, 'gearBench') ? outstandingGear(s) : {};
    const gearKind = Object.keys(gearDemand).find(kind => gearAffordable(s, kind) && gearDemand[kind] >
      others.filter(person => person.task.job === 'makeGear' && person.task.gear === kind).length);
    const topic = s.research?.active;
    const blocksNeeded = s.stock.stone >= 2 && buildings(s, 'stonecutter') &&
      live.sites.reduce((sum, pos) => {
        const tile = s.tiles[pos];
        const plan = blueprint(tile);
        return sum + (material(plan) === 'blocks' ? queuedSupply(tile, plan) : 0);
      }, 0) > s.stock.blocks;
    if (s.huntOuting && s.huntOuting.hunter==null && workPriority(c,'hunt') && c.energy>=35 && c.hp>=60 &&
        c.hunger<48 && !c.sick && distance(campPosition(s),c.pos)<=huntLimits(c).search &&
        (!s.huntOuting.fieldOnly || has(c,'trailButcher'))) {
      candidates.push({job:'hunt',scouting:true,legs:0,pos:c.pos,end:c.pos,work:0,score:35});
    }
    if (s.huntSearches?.length && workPriority(c,'hunt')) for (const mark of s.huntSearches) {
      if (distance(campPosition(s),mark.pos)>huntLimits(c).pursuit) continue;
      if (others.some(other=>other.task.tracking===mark.animal) || mark.fieldHunt && !has(c,'trailButcher') ||
          mark.kind==='boar' && c.hp<=27 || s.tick>=mark.until && !trailReader(c)) continue;
      const end=routeEnd(previous,mark.pos,true);
      if (end===undefined) continue;
      candidates.push({job:'hunt',tracking:mark.animal,pos:mark.pos,end,work:0,
        score:36+(has(c,'trailReader')?6:0)-previous.steps[end]*.9});
    }
    for (const animal of activeAnimals(s)) {
      const needsFeed = domesticated(animal) && animal.pen !== undefined && livestockFeeding(s, animal)?.hungry;
      const relocate = s.weather === 'storm' && animal.pen !== undefined && animal.stormAt !== undefined &&
        animal.behavior !== 'seekingCover' && animal.behavior !== 'sheltered' && knowsKeeper(animal,c);
      const job = !domesticated(animal) ? animal.order : animal.kind !== 'goat' || animal.call ? null :
        animal.pen === undefined ? 'lead' : needsFeed ? 'feed' : relocate ? 'lead' : milkReady(s, animal) ? 'milk' : null;
      if (!job || !workPriority(c, workType(job)) || others.some(other => other.task.animal === animal.id)) continue;
      if (job === 'lead' && animal.fearUntil > s.tick) continue;
      if (job === 'hunt' && animal.fieldHunt && !has(c, 'trailButcher')) continue;
      if (job === 'hunt' && distance(campPosition(s),animal.pos)>huntLimits(c).pursuit) continue;
      if (animal.kind === 'boar' && c.hp <= 27) continue;
      if (job === 'tame' && (s.tick < animal.nextVisit || freeStock(s,'food') < approachFood(c,animal) ||
          animal.preferred != null && animal.preferred !== c.id && nearby.some(other=>other.id===animal.preferred && !other.casualty && workPriority(other,'tame')))) continue;
      const pos = job === 'feed' ? animal.pen : animal.pos;
      const end = routeEnd(previous, pos, job !== 'feed');
      if (end === undefined) continue;
      const pen = job === 'lead' ? penFor(s, animal, foodPaths(s,c.pos,previous), relocate) : null;
      if (job === 'lead' && !pen) continue;
      const task = { job, animal: animal.id, pos, end, work: 0, ...(pen ? { pen: pen.marker } : {}),
        score: (pen ? 40 : job === 'milk' ? 28 : 33) + (c.job === 'forage' ? 6 : 0) + (s.focus === 'farm' ? 6 : 0) - previous.steps[end] * .9 };
      if (pen?.refuge !== undefined) task.refuge = pen.refuge;
      if (job === 'feed') {
        const input = findRecipeInput(s, c, task, previous);
        if (!input) continue;
        task.input = input.input;
        if (input.pickup !== undefined) {
          task.supplyPickup = input.pickup;
          task.score -= Math.max(0, previous.steps[input.pickup] + input.gap - previous.steps[end]) * .55;
        }
      }
      if (job === 'tame') task.score += Life.trust(animal,c) * .3;
      candidates.push(task);
    }
    let gleanAccess;
    for (const pos of live.sites) {
      const tile = s.tiles[pos];
      if (taken.has(pos) || blocked.has(pos)) continue;
      if (crops.includes(tile.type) && fireAt(s,pos)) continue;
      const spec = project(tile.order);
      let job, priority, metal;
      if (Object.hasOwn(gathering, tile.order)) {
        job = tile.order; priority = oreJobs.includes(job) ? 29 : 23;
      } else if (spec && (!Object.hasOwn(footprintSizes, tile.order) || footprintReady(s, pos)) &&
          (spec.cost >= 4 || s.stock[material(tile.order)] >= buildDue(tile, c))) {
        job = 'build'; priority = Object.hasOwn(repairs, tile.order) || tile.order === 'dismantle' ? 19 : 13;
        if (entrances.includes(tile.order)) priority += 3;
        if (needsShelter && (walls.includes(tile.order) || ['door', 'bed', 'sleepSpot', 'roof'].includes(tile.order))) priority += 19;
        if (tile.order==='floor' && regularBed(tile)) priority += 19;
        if (tile.order==='beacon' && tile.urgent && hasLens(s)) priority += 24;
        // Once sheltered, finish the first plots before hauling every berry from the site.
        if (settling && !needsShelter && tile.order === 'field' &&
            (live.earlyFields ??= buildings(s, 'field')) < fieldTarget(s, nearby.length)) priority += 10;
        if (tile.order === 'hut' && shelters(s) < nearby.length) priority += 6;
        if (tile.order === 'butcherTable' && carcassCount(s)) priority += 14;
      } else if (tile.type === 'smelter' && !tile.order && (metal = tile.smelt ?? demand[0]) && smeltable(s, metal)) {
        job = 'smelt'; priority = tile.smelt ? 27 : 21;
      } else if (tile.type === 'stonecutter' && !tile.order && (tile.cutNow || blocksNeeded) && freeStock(s,'stone')>=2) {
        job = 'cutStone'; priority = tile.cutNow ? 26 : 21;
      } else if (tile.type === 'gearBench' && !tile.order && gearKind) {
        job = 'makeGear'; priority = 27;
      } else if (tile.type === 'researchBench' && !tile.order && topic) {
        job = 'research'; priority = urgentFood ? 6 : 19;
      } else if (tile.type === 'dryingRack' && !tile.order && (live.canDry ??= canDryMeat(s))) {
        job = 'dryMeat'; priority = lowFood ? 8 : 18;
      } else if (tile.type === 'kitchen' && !tile.order && meals < kitchenMealTarget(s, pos, nearby.length)) {
        job = 'cook'; priority = (c.skills.cook?.level > 1 ? 22 : 17) + (needsFirstMeal ? 24 : 0);
      } else if (crops.includes(tile.type) && cropNeedsSowing(tile)) {
        // A winter harvest often occupies several shifts. Start the next
        // crop while still on the plot, unless the next meal is at risk.
        const resow = pos === c.pos && tile.type === 'field' && s.weather === 'cold' && !urgentFood;
        job = 'sow'; priority = resow ? 40 : lowFood ? 34 : 12;
      } else if (tile.glean && tile.type === 'field' && !hasObjectOrder(tile)) {
        if (gleanDanger(s,pos)) continue;
        job = 'farm'; priority = 46;
      } else if (crops.includes(tile.type) && cropFraction(s, tile) >= 1 && s.stock.food < foodTarget) {
        job = 'farm'; priority = urgentFood ? 44 : lowFood ? 38 : 13;
      } else if (tile.type === 'herbs' && s.tick >= tile.ready && s.stock.meds < 6) {
        job = 'herbs'; priority = s.stock.meds < 2 ? 15 : 6;
      } else if (tile.type === 'tree' && (tile.order ||
          (distance(pos, camp) <= 13 && (s.stock.wood < 32 || (s.focus === 'wood' && s.stock.wood < 65))))) {
        job = 'wood'; priority = tile.order ? 21 : s.stock.wood < 12 ? 16 : 8;
      } else if (tile.order === 'clearPlants') {
        // A single uncut plant can hold up the entire footprint.
        job = 'clearPlants';
        priority = linkedPart(tile) || Object.hasOwn(footprintSizes, tile.afterCut) ? 29 : 21;
      } else if (berriesReady(s, tile) && (tile.order === 'forage' || (!tile.order && s.stock.food < 18 && distance(pos, camp) <= 12))) {
        job = 'forage'; priority = urgentFood ? 32 : tile.order === 'forage' ? 27 : s.stock.food < 7 ? 18 : 7;
      } else continue;
      const branch = workType(job, tile.order);
      if (!workPriority(c, branch)) continue;
      const urgent = tile.urgent || (linkedPart(tile) && s.tiles[buildingAnchor(s, pos)]?.urgent);
      if (urgent && ['build', 'wood', 'clearPlants'].includes(job)) priority += 12;
      const station = productionJobs.has(job);
      const workCell = station ? workPosition(s, c, pos) : undefined;
      if (station && workCell === undefined) continue;
      const approaches = station ? [workCell] : job === 'wood' ? woodApproaches(s, pos, c.pos) :
        job === 'fish' || job === 'forage' || job === 'clearPlants' && berryBush(tile) ? neighbors(pos) :
        job === 'build' ? buildApproaches(s,pos,tile.order) : Object.hasOwn(gathering, job);
      const endpoints = Array.isArray(approaches) ? approaches : approaches ? neighbors(pos) : [pos];
      let end = routeEnd(previous, pos, endpoints.filter(cell => !blocked.has(cell) && standable(s.tiles[cell], s.tiles)));
      if (end === undefined && job === 'build' && tile.order !== 'platform') end = routeEnd(previous, pos, endpoints);
      if (end === undefined && (job === 'clearPlants' || job === 'wood' && (tile.uproot || clearingForBuild(s, pos)))) {
        // Work from an adjacent passable cell in dense brush. Never cut the
        // surrounding plants just to make space for the worker.
        end = routeEnd(previous, pos, neighbors(pos));
      }
      if (end === undefined) continue;
      if (branch === c.job || (job === 'forage' && c.job === 'farm')) priority += 6;
      if (s.focus === job || (s.focus === 'farm' && ['forage', 'sow'].includes(job))) priority += 10;
      const task = { job, pos, end, work: job === 'build' ? tile.buildWork ?? 0 : 0, score: priority - previous.steps[end] * .9 };
      if (job === 'farm' && tile.glean) {
        gleanAccess ??= unsafe ? foodAccess : foodPaths(s,c.pos,previous);
        const path = route(gleanAccess,c.pos,pos,false);
        if (!path) continue;
        task.glean = true;
        task.path = path;
      }
      if (station) task.workCell = workCell;
      if (foodJob(job)) {
        const recipe = findRecipeInput(s, c, task, previous);
        if (!recipe) continue;
        task.input = recipe.input;
        if (recipe.pickup !== undefined) {
          task.end = recipe.pickup;
          task.score -= Math.max(0, previous.steps[recipe.pickup] + recipe.gap - previous.steps[end]) * .55;
        }
      }
      if (job === 'build') {
        task.project = tile.order;
        if (spec.cost >= 4 && buildDue(tile, c)) {
          const supply = findBuildInput(s, c, task, previous);
          if (!supply) continue;
          task.input = supply.input;
          if (supply.pickup !== undefined) {
            task.supplyPickup = supply.pickup;
            task.score -= Math.max(0, supply.steps - previous.steps[end]) * .55;
          }
        }
      }
      if (job === 'smelt') task.metal = metal;
      if (job === 'research') task.topic = topic;
      if (job === 'makeGear') task.gear = gearKind;
      candidates.push(task);
    }
    // At most the equivalent of five steps. Player priorities still sort first.
    for (const candidate of candidates) {
      const branch = workType(candidate.job, candidate.project);
      if (c.injuries) {
        const penalty = Health.penalty(c,branch,previous.steps[candidate.end] ?? 0);
        if (penalty === Infinity) { candidate.restricted = true; continue; }
        candidate.score -= penalty;
      }
      const level = c.skills[branch]?.level;
      if (level > 1 && Number.isFinite(candidate.score)) {
        candidate.expertise = level;
        candidate.score += Math.min(5, level - 1) * .9;
      }
    }
    // When the pantry is empty and people are already taking hunger damage,
    // treat a nearby harvest like an emergency food pickup. Disabled jobs
    // and low-priority opt-outs still take precedence over this promotion.
    const shortage = urgentFood && nearby.some(person=>person.hunger >= 48) && emptyPantry(s);
    const priority = task => {
      if (task.job === 'clean' && s.grime[task.pos].urgent) return 1;
      if (task.job === 'equip' || bodyJobs.includes(task.job)) return 1;
      const level = workPriority(c, workType(task.job, task.project));
      const mealPickup = task.job === 'haul' && !task.relocate && (task.key === 'meal' || stockKey(task.key) === 'food');
      if (shortage && level === 2 && (task.job === 'farm' || task.job === 'forage') && previous.steps[task.end] <= 12) return 1;
      return (urgentFood || task.winterRun) && mealPickup && level === 2 ? 1 : level;
    };
    candidates.sort((a, b) => priority(a) - priority(b) || b.score - a.score);
    const candidatePath = candidate => candidate.freight ? candidate.path : candidate.job === 'haul' && !candidate.relocate &&
      edibleCargo(candidate.key) && foodAccess !== previous ? route(foodAccess,c.pos,candidate.end,false) :
      findPath(s, c.pos, candidate.supplyPickup ?? candidate.end, false, previous);
    let task = null, detours;
    for (const candidate of candidates) {
      if (candidate.restricted) continue;
      if (blocked.size && !protectedTravel.has(candidate.job) &&
          (blocked.has(candidate.pos) || blocked.has(candidate.supplyPickup))) continue;
      if (task && (priority(candidate) > priority(task) || candidate.score <= task.score)) break;
      const target = s.tiles[candidate.pos];
      const removesPlatform = candidate.project === 'dismantle' && target.type === 'platform' && !target.floor;
      if (candidate.job === 'build' && (wallProject(candidate.project) || removesPlatform)) {
        const after = accessAfterWall(s, candidate.pos, wallAccessOrigin(s, c, removesPlatform));
        const approaches = removesPlatform ? neighbors(candidate.pos).filter(pos => standable(s.tiles[pos], s.tiles)) :
          workNeighbors(candidate.pos);
        const end = routeEnd(previous, candidate.pos, approaches.filter(next => after[next] >= 0));
        if (end === undefined) continue;
        candidate.score -= (previous.steps[end] - previous.steps[candidate.end]) * .9;
        candidate.end = end;
      }
      if (blocked.size && candidate.end !== undefined && !protectedTravel.has(candidate.job)) {
        if (blocked.has(candidate.end)) continue;
        const end = candidate.supplyPickup ?? candidate.end;
        const path = candidatePath(candidate);
        if (!path) continue;
        if (path.some(pos=>blocked.has(pos))) {
          detours ??= paths(s,c.pos,foodHazards(s));
          const safe = route(detours,c.pos,end,false);
          if (!safe) continue;
          candidate.path=safe;
        } else candidate.path=path;
      }
      if (!task || candidate.score > task.score) task = candidate;
    }
    const leisure = chooseLeisure(s, c, task, previous, nearby);
    if (leisure) return leisure;
    if (task?.end !== undefined) {
      if (task.supplyPickup !== undefined) task.supplyEnd = task.end;
      task.path ??= candidatePath(task);
      delete task.supplyPickup;
      delete task.end;
    }
    if (remotePickup && task?.job==='haul' && !task.relocate && task.pos===remotePickup.task?.pos &&
        task.key===remotePickup.task.key) {
      if (!task.path || task.path.length>workshopReach) return null;
      remotePickup.task=null;
    }
    if (task?.job === 'heal') meetForTreatment(nearby.find(person => person.id === task.patient),c,task);
    return task;
  }
  function xpTarget(level) {
    const levelsEarned = level - 1;
    return 28 + 26 * levelsEarned + 3 * levelsEarned * (levelsEarned - 1);
  }
  function weightedIndex(s, items, weight) {
    let roll = random(s) * items.reduce((total, item) => total + weight(item), 0);
    return items.findIndex(item => (roll -= weight(item)) < 0);
  }
  function rollPerks(s, c, job, previous) {
    const rng = s.perkRng ??= { rng: (s.seed ^ 0x26b59a61) >>> 0 };
    const owned = new Set([...c.perks, ...s.offers.filter(offer => offer.id === c.id).flatMap(offer => offer.cards)]);
    const pool = perks.filter(perk => perk.job === job && (!perk.unlock || s.unlocked.includes(perk.unlock)) &&
      (!perk.gear || perk.gear.includes(weaponKind(c))) &&
      (perk.repeatable || !owned.has(perk.id)));
    const cards = [];
    let epic = false;
    for (let slot = 0; slot < 3; slot++) {
      let available = epic ? pool.filter(perk => perk.rarity !== 'Эпическая') : pool;
      if (previous) {
        const fresh = available.filter(perk => !previous.includes(perk.id));
        if (fresh.length) available = fresh;
      }
      const specialties = slot === 0 ? available.filter(perk => perk.specialization) : [];
      const signatures = slot < 2 ? available.filter(perk => !perk.repeatable) : [];
      const candidates = specialties.length ? specialties : signatures.length ? signatures : available;
      const tiers = Object.entries(perkRarityWeights).flatMap(([rarity, weight]) => {
        const matching = candidates.filter(perk => perk.rarity === rarity);
        return matching.length ? [{ weight, matching }] : [];
      });
      const { matching } = tiers[weightedIndex(rng, tiers, tier => tier.weight)];
      const card = matching[weightedIndex(rng, matching, perk => perk.repeatable ? 1 : 4)];
      cards.push(card.id);
      pool.splice(pool.indexOf(card), 1);
      epic ||= card.rarity === 'Эпическая';
    }
    for (let i = cards.length - 1; i > 0; i--) {
      const next = Math.floor(random(rng) * (i + 1));
      [cards[i], cards[next]] = [cards[next], cards[i]];
    }
    return cards;
  }
  function award(s, c, job, points) {
    if (points && job === 'forage' && proc(s, c, 'stash', .18)) s.stock.meds++;
    const skill = c.skills[job] ?? (c.skills[job] = { level: 1, xp: 0 });
    skill.xp += points;
    if (skill.xp < xpTarget(skill.level) || s.offers.some(offer => offer.id === c.id && offer.job === job)) return;
    skill.xp -= xpTarget(skill.level);
    skill.level++;
    const cards = rollPerks(s, c, job);
    s.offers.push({ id: c.id, job, level: skill.level, cards });
    Civ.remember(s, c, workTypes[job].name + ' · уровень ' + skill.level);
    note(s, `${c.name} повышает уровень навыка «${workTypes[job].name}».`, 'good', 'people', { person: c.id });
  }
  function redraw(s, offer = s.offers[0]) {
    if (!offer || offer.redrawn || !s.offers.includes(offer)) return false;
    const person = s.colonists.find(c => !c.dead && c.id === offer.id);
    if (!person || !trainedWork.includes(offer.job)) return false;
    offer.cards = rollPerks(s, person, offer.job, offer.cards);
    offer.redrawn = true;
    return true;
  }
  function pick(s, id, offer = s.offers[0]) {
    const index = s.offers.indexOf(offer);
    if (index < 0 || !offer.cards.includes(id)) return false;
    const person = s.colonists.find(c => c.id === offer.id);
    person.perks.push(id);
    Civ.remember(s, person, 'Новая способность · ' + perkById.get(id).name);
    if (id === 'breath') person.energy = 100;
    if (id === 'resolve') person.mood = clamp(person.mood + 20);
    s.offers.splice(index, 1);
    award(s, person, offer.job, 0);
    return true;
  }
  function axeStrike(s, c, task, speed, required, activity) {
    const firstStrike = !task.work || task.relayFirst;
    delete task.relayFirst;
    if (firstStrike && proc(s, c, 'cleave', .30)) {
      activity.strike = 'fell';
      effect(s, task.pos, 'fell', 'Под корень!', undefined, c.id, { axe: true, perk: 'cleave' });
      return required;
    }
    const critical = linkedProc(s, c, 'axeCrit');
    const first = speed * (critical ? 3 : 1);
    const repeat = !critical && task.work + first < required && proc(s, c, 'doubleStrike', .25);
    activity.strike = repeat ? 'doubleHit' : critical ? 'crit' : 'hit';
    if (repeat) activity.afterFirst = task.work + first;
    effect(s, task.pos, activity.strike, repeat ? 'Двойной удар!' : critical ? 'Крит ×3!' : null,
      undefined, c.id, { axe: true, ...ability(c, repeat ? 'doubleStrike' : critical ? 'axeCrit' : null) });
    return first + (repeat ? speed : 0);
  }
  function finishCooking(s, c, task, activity) {
    const { input, pos } = task;
    const safety=kitchenSafety(s,pos,c);
    if (safety.sink) c.hygiene=Math.max(c.hygiene ?? 0,65);
    // At most one affected serving per cook per day, even for double portions.
    const bad=safety.risk>0 && s.tick>=(c.badBatchAt ?? -DAY)+DAY &&
      valleySample(s.seed ^ 0x51b7,c.id,s.tick)*100<safety.risk;
    if (bad) c.badBatchAt=s.tick;
    const nearby = campCrew(s).filter(person => distance(person.pos, pos) <= 4);
    const hungry = nearby.filter(person => person.hunger >= 28).sort((a, b) => b.hunger - a.hunger);
    const doubled = linkedProc(s, c, 'doubleDish');
    const ladle = hungry.length >= 2 && has(c, 'stewLine');
    const portions = input?.amount === 2 && (input.virtual || c.carry?.amount>=2) ? 2 : 1;
    const bowls = portions + Number(doubled) + Number(ladle);
    const saved = !doubled && proc(s, c, 'panScrape', .20);
    const used = portions - Number(saved);
    if (used) {
      if (input?.virtual) s.stock.food-=used;
      else if (input) {
        c.carry.amount-=used;
        if (!c.carry.amount) delete c.carry;
      }
      else {
        const meat = s.stacks.find(stack => isMeat(stack.key));
        if (!meat || !takeItem(s, meat.pos, meat.key)) spendStock(s, 'food', 1);
      }
    }
    activity.output = bowls;
    activity.servings = [];
    addPile(s, c.pos, 'meal', bowls,false,undefined,bad?[safety.cause]:undefined,activity.servings);
    const perk = doubled ? 'doubleDish' : ladle ? 'stewLine' : saved ? 'panScrape' : null;
    perkEffect(s, c, perk, pos, bowls > 1 ? 'twoBowls' : 'bowl', ladle ? 'Лагерный котёл · +' + bowls :
      doubled ? 'Две миски!' : saved ? 'Ингредиенты сбережены' : portions===2 ? '+2 блюда' : '+1 блюдо');
    if (hungry[0] && proc(s, c, 'hotTray', .25) && beginMeal(s, hungry[0])) {
      perkEffect(s, c, 'hotTray', pos, 'bowl', 'С пылу с жару!', [hungry[0].pos]);
    }
    if (proc(s, c, 'feastPot', .25)) {
      for (const person of nearby) person.mood = clamp(person.mood + 7);
      perkEffect(s, c, 'feastPot', pos, 'aroma', 'Аромат на весь лагерь!', nearby.map(person => person.pos));
    }
  }
  function butcherTask(s, c, previous) {
    if (!workPriority(c, 'cook')) return null;
    const carrying = isCarcass(c.carry?.key);
    const sources = carrying ? [] : [...s.piles, ...s.stacks].filter(item => isCarcass(item.key));
    if (!carrying && !sources.length) return null;
    const crew = campCrew(s).filter(person => person !== c);
    let table, seat;
    for (const pos of tilePositions(s, 'butcherTable')) {
      if (hasObjectOrder(s.tiles[pos]) || crew.some(person => person.task?.job === 'butcher' && person.task.pos === pos)) continue;
      const end = workPosition(s, c, pos);
      if (end === undefined || previous[end] < 0) continue;
      if (end !== undefined && (seat === undefined || previous.steps[end] < previous.steps[seat])) {
        table = pos; seat = end;
      }
    }
    if (seat === undefined) return null;
    if (carrying) return { job: 'butcher', pos: table, end: seat, workCell: seat };
    let best = null;
    for (const item of sources) {
      if (crew.some(({ task }) => (task?.job === 'butcher' && task.source === item.pos) ||
          (task?.job === 'haul' && task.pos === item.pos))) continue;
      const end = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
      if (end === undefined) continue;
      const score = (item.urgent ? 49 : 40) - previous.steps[end] * .5 + (c.job === 'cook' ? 6 : 0);
      if (!best || score > best.score) best = { job: 'butcher', pos: table, workCell: seat, source: item.pos, key: item.key, end, score, work: 0 };
    }
    return best;
  }
  const openDiningBench = tile => tile.type === 'bench' && !hasObjectOrder(tile);
  // A pair of bowls still takes two ingredients and two portions of work.
  // Share the walk to the pantry only when there is room to eat together.
  function cookingBatch(s,pos) {
    const live = runtime.get(s);
    if (live?.pairedCook===1 || s.rations==='light' || s.stock.food < 2 || mealCount(s)>0) return 1;
    const crew = campCrew(s).length;
    if (crew<2 || kitchenMealTarget(s,pos,crew)<2 ||
        freeStock(s,'food') < crew*(s.weather==='cold'?4:3)+dependentRations(s)+2) return 1;
    if (live?.pairedCook===2) return 2;
    const ready = indoorFurniture(s,'table').some(at=>{
      if (hasObjectOrder(s.tiles[at]) || nearFire(s,at)) return false;
      const seats = outsideBuilding(buildingCells(s,at)).filter(p=>openDiningBench(s.tiles[p]) &&
        availableTo(s,p) && indoorTiles(s)[p] && !nearFire(s,p));
      if (seats.length<2) return false;
      const access = paths(s,campPosition(s));
      return seats.filter(p=>access[p]>=0).length>=2;
    });
    if (live) live.pairedCook=ready ? 2 : 1;
    return ready ? 2 : 1;
  }
  function diningPlan(s, pos) {
    if (!Number.isInteger(pos) || s.tiles[pos]?.type !== 'table' || !availableTo(s,pos)) return null;
    const table = s.tiles[pos];
    const rooms = indoorTiles(s);
    const places = [...new Set(outsideBuilding(buildingCells(s,pos)))];
    const seats = places.filter(p=>availableTo(s,p) && openDiningBench(s.tiles[p]));
    const planned = places.filter(p=>availableTo(s,p) && blueprint(s.tiles[p])==='bench' && rooms[p]);
    const blocked = hasObjectOrder(table) || nearFire(s,pos);
    const covered = rooms[pos] && !blocked;
    const access = !blocked && paths(s,campPosition(s));
    const ready = covered ? seats.filter(p=>rooms[p] && access[p]>=0 && !nearFire(s,p)) : [];
    let suggestion;
    let cover=[];
    if (!blocked && ready.length + planned.length < 2) {
      const occupied = stationAccess(s);
      const danger = workZones(s).blocked;
      const candidates = places.filter(p=>access[p]>=0 && !occupied.has(p) && !danger.has(p) &&
        !nearFire(s,p) && !s.tiles[p].stockpile && !s.tiles[p].order && bareGround(s.tiles[p]) &&
        exploredCell(s,p) && canPlace(s,p,'bench'));
      // Keep doorways clear when there is another place to sit.
      const entrance = p=>neighbors(p).some(n=>entrances.includes(s.tiles[n].type));
      candidates.sort((a,b)=>Number(rooms[b])-Number(rooms[a]) || Number(entrance(a))-Number(entrance(b)));
      if (covered) suggestion = candidates.find(p=>rooms[p]);
      const potential = [...seats.filter(p=>access[p]>=0 && !nearFire(s,p)), ...planned, ...candidates]
        .sort((a,b)=>Number(rooms[b])-Number(rooms[a])).slice(0,2);
      if (potential.length===2) cover = [...buildingCells(s,pos),...potential].filter(p=>
        !rooms[p] && !s.tiles[p].order && !nearFire(s,p) && exploredCell(s,p) && canPlace(s,p,'roof'));
    }
    return {seats:seats.length, ready:ready.length, planned:planned.length, suggestion, cover,
      reason:blocked ? 'Стол недоступен' : !rooms[pos] ? 'Нужна крыша над столом' :
        ready.length>=2 ? '' : planned.length ? 'Лавки в очереди на строительство' :
        seats.length>=2 ? 'Проверьте проход и крышу над лавками' :
        'Нужны две лавки под крышей рядом со столом'};
  }
  const canChat = (s,p)=>!p.casualty && !p.bondage && !p.drafted && s.tick >= (p.lastTableTalk ?? -DAY) + DAY;
  const diningCompanion = (s,a,b) => bond(s,a,b)>=3 || bond(s,a,b)>-3 &&
    (a.spouse===b.id || Generations.related(a,b));
  function waitAtTable(s,c,task) {
    if (s.tiles[task.pos].quickMeals || task.tableGuest || task.tableWait>=2 || c.hunger>=28 ||
        c.energy<32 || c.hp<60 || c.sick || !canChat(s,c) || regularMealtime(s.tick+1,s.weather) ||
        s.threats.active || s.fires?.length || !openDiningBench(s.tiles[c.pos])) return false;
    const rooms = indoorTiles(s);
    if (!rooms[c.pos] || !rooms[task.pos] || !availableTo(s,c.pos) || !availableTo(s,task.pos)) return false;
    // Both diners already have food. Only the early arrival pauses, for up
    // to an hour, and only if a companion is a few steps from their bench.
    const coming = campCrew(s).some(p=>p!==c && canChat(s,p) && p.task?.job==='eat' && p.task.pos===task.pos &&
      !p.task.ground && p.task.seat!=null && p.task.seat!==c.pos && p.task.seat!==p.pos &&
      p.task.source===undefined && p.task.path?.length>0 && p.task.path.length<=3 && p.carry?.key==='meal' &&
      rooms[p.task.seat] && availableTo(s,p.task.seat) && openDiningBench(s.tiles[p.task.seat]));
    if (coming) task.tableWait=(task.tableWait ?? 0)+1;
    return coming;
  }
  // Both bowls must have been eaten. A diner at the next bench can still
  // be finishing their portion when the first one gets up. Keep this brief
  // overlap on the meal task so interruptions and a reload work naturally.
  function tableConversation(s,c,task) {
    const pos = task.pos;
    if (!canChat(s,c) || !availableTo(s,pos) || nearFire(s,pos)) return;
    const rooms = indoorTiles(s);
    if (!rooms[pos]) return;
    const places = outsideBuilding(buildingCells(s,pos));
    const seat = p=>places.includes(p) && rooms[p] && availableTo(s,p) && openDiningBench(s.tiles[p]) && !nearFire(s,p);
    if (!seat(c.pos)) return;
    const crew = campCrew(s), first = task.tableGuest;
    const other = first && s.tick - first.tick <= 1 && first.seat !== c.pos && seat(first.seat) &&
      crew.find(p=>p.id===first.id && p!==c && canChat(s,p));
    if (other) {
      const score = bond(s,c,other);
      c.lastTableTalk=other.lastTableTalk=s.tick;
      c.recreation = clamp(relaxation(c)+6);
      other.recreation = clamp(relaxation(other)+6);
      c.mood = clamp(c.mood+2);
      other.mood = clamp(other.mood+2);
      if (score<3) changeBond(s,c,other,1,pos);
      const book = s.routineHours;
      book.tableTalks = (book.tableTalks ?? 0)+1;
      s.tableTalk = {tick:s.tick,pos,one:c.id,two:other.id,before:score,after:bond(s,c,other)};
      if (book.tableTalks===1 && score<2) note(s,c.name+' и '+other.name+
        ' разговорились за общим столом. Отношения +1.','good','people',{person:c.id,companion:other.id,pos});
      return;
    }
    const diners = crew.filter(p=>p!==c && canChat(s,p) && p.pos!==c.pos && p.task?.job==='eat' &&
      !p.task.ground && p.task.pos===pos && p.task.seat===p.pos && p.task.source===undefined &&
      p.carry?.key==='meal' && !p.task.tableGuest && seat(p.pos));
    const neighbor = diners.find(p=>diningCompanion(s,c,p)) ?? diners[0];
    if (neighbor) neighbor.task.tableGuest={id:c.id,tick:s.tick,seat:c.pos};
  }
  function shelteredDining(s) {
    const tables = indoorFurniture(s, 'table');
    if (!tables.length) return false;
    const indoors = indoorTiles(s);
    return tables.some(pos => !hasObjectOrder(s.tiles[pos]) && outsideBuilding(buildingCells(s, pos))
      .some(seat => indoors[seat] && openDiningBench(s.tiles[seat])));
  }
  function diningSeat(s, c, previous, pickup) {
    const reserved = new Set(), working = new Set();
    const company = [];
    const indoors = indoorTiles(s);
    for (const person of campCrew(s)) {
      const task = person.task;
      if (person === c || !task) continue;
      if (task.job === 'eat' && !task.ground) {
        const seat = task.seat ?? (task.source === undefined ? task.path.at(-1) ?? person.pos : undefined);
        reserved.add(seat);
        if (c.hunger<28 && indoors[seat] && openDiningBench(s.tiles[seat]) && diningCompanion(s,c,person)) {
          company.push({pos:task.pos,seat});
        }
      } else if (task.job === 'cook' && task.input?.source === undefined) {
        working.add(task.path.at(-1) ?? person.pos);
      }
    }
    const preference = roomPreference(s,'meal');
    let best, lowest = Infinity;
    for (const type of ['table', 'kitchen']) for (const pos of tilePositions(s, type)) {
      if (hasObjectOrder(s.tiles[pos])) continue;
      const comfort = type === 'table' && indoors[pos] ? preference(pos) * .75 : 0;
      for (const seat of outsideBuilding(buildingCells(s, pos))) {
        const tile = s.tiles[seat];
        const bench = tile.type === 'bench';
        if (previous[seat] < 0 || (!standable(tile, s.tiles) && tile.type !== 'bench') || entrances.includes(tile.type) || reserved.has(seat) ||
            bench && (type !== 'table' || !openDiningBench(tile))) continue;
        // A short detour for a familiar face, only at a usable shared table.
        let together = 0;
        if (bench && indoors[seat] && indoors[pos] && availableTo(s,seat) && !nearFire(s,seat) && !nearFire(s,pos)) {
          for (const guest of company) if (guest.pos===pos) together = Math.max(together,5-distance(guest.seat,seat));
        }
        const score = (pickup === c.pos ? previous.steps[seat] : distance(pickup, seat)) - (type === 'table' ? 7 : 0) -
          (indoors[seat] ? 4 : 0) - comfort - (bench ? 8 : 0) + (working.has(seat) ? 7 : 0) - together;
        if (score >= lowest) continue;
        lowest = score;
        best = { pos, seat };
      }
    }
    return best ?? { pos: pickup, seat: pickup, ground: true };
  }
  function mealTask(s, c, urgent = false) {
    const looseFood = !s.stock.food && s.piles.some(item => stockKey(item.key) === 'food');
    const carriedKey = c.carry?.key;
    const carried = carriedKey === 'meal' || (urgent || c.task?.job === 'eat') && stockKey(carriedKey) === 'food';
    if (!carried && !looseFood && !mealCount(s)) return null;
    const previous = paths(s, c.pos);
    let source, pickup = c.pos, best = Infinity, key = carried ? carriedKey : 'meal';
    if (!carried) {
      for (const items of [s.piles, s.stacks]) for (const item of items) {
        const stored = items === s.stacks, prepared = item.key === 'meal';
        if (!prepared && (stored || !looseFood || stockKey(item.key) !== 'food')) continue;
        if (workZones(s).blocked.has(item.pos)) continue;
        if (item.amount <= inputReserved(s, item, stored, c)) continue;
        const end = routeEnd(previous, item.pos, !standable(s.tiles[item.pos], s.tiles));
        if (end === undefined) continue;
        const score = previous.steps[end] + (prepared || urgent ? 0 : 6);
        if (score >= best) continue;
        source = item.pos; pickup = end; best = score; key = item.key;
      }
      if (source === undefined) return null;
    }
    const seat = urgent || key !== 'meal' ? { pos: pickup, seat: pickup, ground: true } : diningSeat(s, c, previous, pickup);
    return { job: 'eat', ...seat, ...(source === undefined ? {} : { source }), ...(key === 'meal' ? {} : { key }),
      path: route(previous, c.pos, source === undefined ? seat.seat : pickup, false) };
  }
  function beginMeal(s, c, urgent = false) {
    // Once a prisoner is in hand, use the same ration fallback as a rescue.
    if (committed(c) || c.task?.carrying || c.drafted || c.patrol !== undefined || journeyOf(s, c) ||
        ['eat', 'heal', 'rescue', 'recover', 'retreat', 'clearSite', 'lead', 'guard', 'hide', 'move', 'engage'].includes(c.task?.job)) return false;
    const sheltering = c.task?.job === 'shelter';
    if ((sheltering || c.task?.earlyWalk || c.task?.fireside!=null && firesideLit(s,c.task.fireside)) && s.stock.food) return false;
    if (!urgent && (c.task?.job === 'firefight' || c.carry && c.task?.input || c.task?.job === 'convalesce' && s.stock.food)) return false;
    const task = mealTask(s, c, urgent || sheltering);
    if (!task) return false;
    // At night a short trip is preferable to missing both cold-weather meals.
    // Raid shelters (hide) and orders issued by the player remain protected.
    if (sheltering && (task.path.length > (urgent ? 16 : 8) || task.path.some(pos => nearFire(s,pos)))) return false;
    if (c.carry && (task.source !== undefined || c.carry.key !== (task.key ?? 'meal'))) dropCarried(s, c);
    if (regularMealtime(s.tick,s.weather) && !skipLunch(s.tick,s.rations)) task.scheduled = true;
    c.task = task;
    return true;
  }
  function nearbyRation(s, c, urgent) {
    const carried = c.carry?.key;
    if (carried === 'meal' || stockKey(carried) === 'food' && (urgent || !c.task?.input)) {
      if (carried==='meal') { tasteBowl(s,c,c.carry); takeBowls(c.carry,1); }
      if (--c.carry.amount === 0) delete c.carry;
      return carried;
    }
    // Both emergency and scheduled meals must respect an occupied passage.
    const accessible = localDistances(s, c.pos, 2, true, {has:pos=>occupiedInCombat(s,c,pos)});
    for (const items of [s.stacks, s.piles]) {
      const item = items.find(item => item.key === 'meal' && accessible.has(item.pos) &&
        item.amount > inputReserved(s, item, items === s.stacks, c));
      if (item) { tasteBowl(s,c,item); withdrawCargo(s, items, item, 1); return item.key; }
    }
    const raw = s.piles.find(item => stockKey(item.key) === 'food' && accessible.has(item.pos) &&
      item.amount > inputReserved(s, item, false, c));
    if (raw && withdrawCargo(s, s.piles, raw, 1)) return raw.key;
    if (s.stock.food) return null;
    // A neighbor can share an extra portion from a delivery, including one
    // interrupted by the weather. Keep the last portion for the carrier.
    const donor = campCrew(s).find(p => p !== c && p.carry?.amount > 1 && accessible.has(p.pos) &&
      !p.casualty && !committed(p) && !p.task?.input && ['deliver','shelter','eat','convalesce',undefined].includes(p.task?.job) &&
      (p.carry.key === 'meal' || stockKey(p.carry.key) === 'food'));
    if (!donor) return null;
    if (donor.carry.key==='meal') { tasteBowl(s,c,donor.carry); takeBowls(donor.carry,1); }
    donor.carry.amount--;
    return donor.carry.key;
  }
  function eatPortion(s, c, key, atTable = false, animated = false) {
    // Count the bite, even when a carrier shares it or the diner arrives
    // after the next dawn. An unfinished walk to food is not a meal.
    if (!away(s,c)) {
      const row = routineRow(s,c);
      const type = key === 'meal' ? 'cooked' : 'simple';
      row[type] = (row[type] ?? 0) + 1;
      if (atTable) row.table = (row.table ?? 0) + 1;
    }
    const hungry = c.hunger >= 48;
    c.hunger = Math.max(0, c.hunger - (key === 'meal' ? mealHunger : 22));
    // A meal that actually relieves severe hunger can interrupt a spiral
    // towards departure. Splitting a ration cannot repeat the mood gain.
    if (hungry && c.hunger < 48 && c.mood <= 12 && s.tick >= (c.fedAt ?? -DAY) + DAY) {
      c.fedAt = s.tick;
      c.mood = clamp(c.mood + 16);
      note(s,c.name + ' утоляет сильный голод. Настроение +16.','good','people', { person: c.id });
    }
    if (key === 'meal' && !animated) effect(s, c.pos, 'bowl', null);
    if (c.arrivedAt !== undefined && (s.tick - c.arrivedAt >= DAY ||
        s.tick < (c.welcomedAt ?? -DAY * 7) + DAY * 7)) delete c.arrivedAt;
    const welcome = c.arrivedAt !== undefined;
    const bedside = c.mood < 32 && restingPatient(c) && s.tick >= (c.comfortedAt ?? -DAY) + DAY;
    if ((!welcome && !bedside) || away(s,c)) return;
    const host = campCrew(s).find(other => other !== c && !other.casualty && other.arrivedAt === undefined &&
      distance(other.pos,c.pos) <= 2 && other.hunger < 48 && bond(s,c,other) > -3);
    if (!host) return;
    if (welcome) {
      delete c.arrivedAt;
      c.welcomedAt = s.tick;
    }
    c.comfortedAt = s.tick;
    c.mood = clamp(c.mood + 12);
    changeBond(s,c,host,1);
    Civ.remember(s,c,(welcome ? 'Первая совместная трапеза' : 'Поддержка во время лечения') + ' · ' + host.name);
    note(s,host.name + (welcome ? ' встречает за трапезой нового жителя' : ' навещает за трапезой') +
      ' · ' + c.name + '. Настроение +12.', 'good','people', {person:c.id,companion:host.id});
  }
  function eatAvailableRation(s, c, warmMeal, urgent = false) {
    const nearby = (urgent || !s.stock.food) && nearbyRation(s, c, urgent);
    if (!nearby) {
      if (!s.stock.food) return false;
      spendStock(s, 'food', 1);
      if (warmMeal) c.mood = clamp(c.mood + 3);
    }
    eatPortion(s, c, nearby || 'food');
    return true;
  }
  function missMeal(s,c,traveling=false) {
    c.hunger = clamp(c.hunger + (c.trait === 'composed' ? 22 : 27));
    if (!traveling) {
      const row = routineRow(s,c);
      row.missed = (row.missed ?? 0) + 1;
    }
  }
  function eatWork(s, c, task) {
    const table = s.tiles[task.pos], key = task.key ?? 'meal';
    // A settler sheltering on a bed can finish a ration in hand. Replanning
    // from that same bed would otherwise pick the invalid seat indefinitely.
    const inPlace = task.source === undefined && c.carry?.key === key && c.pos === task.seat && c.pos === task.pos;
    const valid = task.ground ? standable(table, s.tiles) || inPlace && passable(table) :
      (table?.type === 'table' || table?.type === 'kitchen') && !hasObjectOrder(table) &&
      (task.seat === undefined || passable(s.tiles[task.seat]));
    if (valid) {
      if (task.path.length && passable(s.tiles[task.path[0]])) {
        walkSteps(s, c, task.path);
        const timing = walkTiming.get(c);
        if (timing?.tick !== s.tick || timing.blocked == null) delete task.blockedTicks;
        else {
          task.blockedTicks = (task.blockedTicks ?? 0)+1;
          if (task.blockedTicks < 4) return;
          // Two hours of failed steps. Release the seat and pickup before
          // using a ration. A bowl behind a fighter is still out of reach.
          c.task = null;
          const ate = eatAvailableRation(s,c,false,true);
          if (!ate && task.scheduled) missMeal(s,c);
          if (ate || task.scheduled) note(s,c.name + (ate ? ' ест на месте. Проход занят.' :
            ' остаётся без еды. Проход занят.'),ate?'story':'bad','people',{person:c.id,pos:timing.blocked});
        }
        return;
      }
      if (!task.path.length) c.facing = settlerFacing(c);
      if (!task.path.length && task.source !== undefined) {
        const inReach = c.pos === task.source || !standable(s.tiles[task.source], s.tiles) && distance(c.pos, task.source) === 1;
        const ration = inReach && takeItem(s, task.source, key);
        if (ration) {
          c.carry = key==='meal' ? ration : inheritWear({ key, amount: 1 }, ration.wear);
          const path = task.seat !== undefined && route(paths(s, c.pos), c.pos, task.seat, false);
          if (path) { delete task.source; task.path = path; return; }
        }
      } else if (!task.path.length && c.carry?.key === key && (task.seat === undefined ?
          outsideBuilding(buildingCells(s, task.pos)).includes(c.pos) : c.pos === task.seat)) {
        if (!task.eating) { task.eating = true; return; }
        if (key==='meal' && !task.ground && table.type==='table' && waitAtTable(s,c,task)) return;
        if (key==='meal') { tasteBowl(s,c,c.carry); takeBowls(c.carry,1); }
        if (--c.carry.amount === 0) delete c.carry;
        eatPortion(s, c, key, !task.ground && table.type === 'table', true);
        if (key === 'meal') {
          workThisTick.get(s).push({actor:c.id,origin:c.pos,pos:task.pos,job:'eat',ground:!!task.ground});
          const comfort = task.ground ? -3 : table.type === 'table' && openDiningBench(s.tiles[c.pos]) && indoorTiles(s)[c.pos] ? 4 : 0;
          c.mood = clamp(c.mood + mealMood + comfort);
          if (!task.ground && table.type === 'table') {
            rememberRoom(s,c,'meal',task.pos);
            tableConversation(s,c,task);
          }
        }
        c.task = null;
        return;
      }
    }
    c.task = mealTask(s, c, c.hunger >= 48);
    if (c.task && task.scheduled) c.task.scheduled = true;
    if (!c.task) eatAvailableRation(s, c, shelteredDining(s));
  }
  function harvestPlot(s, pos, amount) {
    const tile = s.tiles[pos];
    const key = tile.type === 'field' && tile.fieldZoneId !== undefined ? plantedCrop(tile) : null;
    if (key) addPile(s, pos, key, amount, s.stock.food < campCrew(s).length * 2);
    else s.stock.food += amount;
    clearCrop(tile);
    return key ? '+' + amount + ' ' + haulLabels[key] : null;
  }
  function cropYield(s, tile, c) {
    const cold = s.weather === 'cold' && !has(c, 'frostHarvest');
    if (tile.type !== 'field') return cold ? 4 : 7;
    const crop = fieldCrops[plantedCrop(tile)];
    return cold ? crop.cold : crop.yield;
  }
  function harvestWithRotation(s, c, pos, amount) {
    const tile = s.tiles[pos], harvested = plantedCrop(tile);
    const label = harvestPlot(s, pos, amount);
    if (tile.type !== 'field') return label;
    if (harvested === 'greens' && has(c, 'greenManure') && cropSoil(tile) !== 'rich') {
      tile.greenManure = true;
      perkEffect(s, c, 'greenManure', pos, 'harvest', 'Плодородная почва!');
    }
    const next = fieldCrop(tile);
    if (harvested !== next && has(c, 'seedExchange')) {
      plantCrop(s, tile, Math.round(fieldCrops[next].ticks * .7));
      perkEffect(s, c, 'seedExchange', pos, 'harvest', 'Севооборот!');
    }
    return label;
  }
  function clearToGrass(s, pos) {
    // Variant 5 means a shrub on grass. Finalize it before computing the
    // new movement cost so a cleared tree or mine leaves no hidden obstacle.
    if (s.tiles[pos].variant === 5) s.tiles[pos].variant = 0;
    changeTile(s, pos, 'grass');
  }
  function extract(s, pos, resource, amount) {
    clearToGrass(s, pos);
    addPile(s, pos, resource.stock, amount);
    finishPlantOrder(s, pos);
  }
  function addResearchProgress(s, c, pos, topic, amount) {
    const tech = technologies[topic], { progress, completed } = s.research;
    const before = progress[topic] ?? 0;
    progress[topic] = Math.min(tech.work, before + amount);
    // Keep fractional contributions across projects and never pay for excess work.
    const credit = (c.studyCredit ?? 0) + (progress[topic] - before);
    const xp = Math.floor(credit / 4);
    c.studyCredit = credit - xp * 4;
    if (xp) award(s, c, 'research', xp);
    if (progress[topic] < tech.work) return;
    const priorEra = eraIndex(s);
    completed.push(topic);
    if (topic === 'grid') ensureGrid(s).installed = true;
    if (eraIndex(s) > priorEra) note(s, 'Новая эпоха · ' + Civ.eras[eraIndex(s)], 'good', 'construction', { panel: 'research' });
    if (topic === 'accord') {
      for (const seat of colonies(s)) if (seat !== s && acquainted(s, seat)) updateRelation(s, seat, 15);
      for (const person of living(s)) person.mood = clamp(person.mood + 10);
    }
    setResearch(s, null);
    Civ.remember(s, c, 'Открытие · ' + tech.name);
    effect(s, pos, 'bonus', 'Открытие!');
    note(s, 'Исследование завершено. ' + tech.name + '.', 'good', 'construction', { panel: 'research' });
  }
  function stopLeading(s, c, animal, reason) {
    if (c.task.manual && localGoat(s,animal)) {
      note(s,c.name+' останавливает перегон. '+reason,'bad','people',{animal:animal.id,person:c.id});
    }
    c.task = null;
  }
  function leadLivestock(s, c, task, animal) {
    const areas = pens(s), area = areas.get(task.pen);
    const destination = task.refuge ?? task.pen, unsafe = foodHazards(s);
    if (!localGoat(s,animal) || !area?.capacity || !availableTo(s,task.pen) ||
        (animal.pen !== undefined && (task.refuge === undefined || !knowsKeeper(animal,c))) ||
        (task.refuge !== undefined && !penCover(s,area).includes(task.refuge))) {
      return stopLeading(s,c,animal,'Укрытие недоступно. Проверьте ограду и крышу.');
    }
    if (task.leading && distance(c.pos,animal.pos) > 1) return stopLeading(s,c,animal,'Коза отстала от пастуха.');
    if (!task.leading && distance(c.pos, animal.pos) <= 1) {
      if (animal.from !== animal.pos) return;
      if (animal.fearUntil > s.tick && !knowsKeeper(animal,c)) { c.task = null; return; }
      task.path = route(foodPaths(s,c.pos,paths(s,c.pos),unsafe),c.pos,destination,false);
      if (!task.path) return stopLeading(s,c,animal,'Нет безопасного пути к загону.');
      task.leading = true;
      task.pos = destination;
      animal.domestic = true;
      delete animal.fearUntil;
      delete animal.crossing;
      animal.behavior = 'led';
      if (task.refuge !== undefined && knowsKeeper(animal,c)) effect(s,animal.pos,'bonus','Узнаёт голос · '+c.name);
    } else if (!task.leading && (task.pos !== animal.pos || !task.path.length)) {
      task.path = route(foodPaths(s,c.pos,paths(s,c.pos),unsafe),c.pos,animal.pos,true);
      if (!task.path) return stopLeading(s,c,animal,'Нет безопасного пути к козе.');
      task.pos = animal.pos;
    }
    if (task.path.length) {
      const step = task.path[0];
      if (!passable(s.tiles[step]) || unsafe.has(step) || distance(c.pos,step) !== 1) {
        return stopLeading(s,c,animal,'Путь перекрыт.');
      }
      if (task.leading) {
        if (c.pos % W !== animal.pos % W) animal.facing = c.pos % W > animal.pos % W ? 1 : -1;
        animal.pos = c.pos;
        if (animal.pen !== undefined && !areas.get(animal.pen)?.region?.has(animal.pos)) delete animal.pen;
      }
      walkSteps(s, c, task.path, pos => passable(s.tiles[pos]) && !unsafe.has(pos), 1);
      return;
    }
    if (!task.leading || c.pos !== destination || !area.cells.has(c.pos) ||
        s.animals.filter(a => a!==animal && onMapAnimal(a) && areas.get(a.pen) === area).length >= area.capacity ||
        (task.refuge !== undefined && s.animals.some(a => a!==animal && onMapAnimal(a) && a.pos===destination))) {
      return stopLeading(s,c,animal,'В загоне больше нет свободного места.');
    }
    c.task = null;
    animal.pos = c.pos;
    animal.pen = task.pen;
    animal.behavior = task.refuge !== undefined && s.weather === 'storm' ? 'sheltered' : 'grazing';
    animal.milkAt ??= s.tick + milkInterval;
    if (animal.firstMilk) {
      addPile(s, animal.pos, 'milk', milkAmount);
      perkEffect(s, c, 'milkWelcome', animal.pos, 'bonus', '+' + milkAmount + ' · Первое молоко');
      delete animal.firstMilk;
    }
    const text = task.refuge !== undefined ? c.name+' приводит козу под крышу.' : c.name+' приводит козу в загон.';
    note(s,text,'good','people',{animal:animal.id,person:c.id});
  }
  const approachFood = (c,a) => a.approach === 'watch' ? 0 : a.approach === 'offer' ? 1 : foodToTame(c);
  function visitWildlife(s,c,a) {
    const result = Life.approach(s,a,c);
    if (result.frightened) {
      for (const other of activeAnimals(s)) if (other.kind === a.kind && !domesticated(other) && distance(other.pos,a.pos)<=4) {
        other.alarmUntil = other.fearUntil = s.tick + 5;
      }
    }
    if (a.approach === 'offer' || result.bonded) spendFreeStock(s,'food',approachFood(c,a));
    if (result.bonded) {
      a.domestic=true; a.bondedTo=c.id;
      if (a.kind === 'goat' && has(c,'milkWelcome')) a.firstMilk=true;
      Civ.remember(s,c,'Доверие · '+animalName(a));
      note(s,c.name+' завоёвывает доверие животного · '+animalName(a)+'.','good','people', { animal: a.id, person: c.id });
    } else effect(s,a.pos,'bonus',a.reaction+' · '+result.score+'%');
    if (result.bonded || ['watch','offer'].includes(a.approach)) {
      delete a.order; delete a.preferred; delete a.approach;
    }
    c.task=null;
    award(s,c,'tame',result.bonded ? 3 : 1);
  }
  function workRequired(s, task, tile, animal) {
    if (task.job === 'tame') return animal?.approach === 'watch' ? 2 : 3;
    if (task.job === 'cook' && task.input?.amount===2) return 6;
    const { job } = task;
    if (job === 'clean') return 1 + (s.grime?.[task.pos]?.amount ?? 0);
    return gathering[job]?.time ?? (job === 'milk' ? 3 : animal ? species[animal.kind].time : job === 'build' ? project(task.project ?? tile.order)?.time :
      job === 'wood' ? (s.mapVersion >= 2 ? 8 : 5) : job === 'makeGear' ? equipment[task.gear]?.time :
      { clearPlants: 2, farm: 4, sow: 2, forage: 4, heal: 3, herbs: 5, smelt: 5, cutStone: 5, cook: 3, dryMeat: 5, butcher: 4 }[job]);
  }
  function workProgress(s, pos) {
    const anchor = buildingAnchor(s, pos);
    for (const c of campCrew(s)) {
      const t = c.task;
      if (!t || c.casualty || t.pos !== pos && t.pos !== anchor || t.job === 'leisure') continue;
      const tile = s.tiles[t.pos];
      const animal = t.animal === undefined ? null : s.animals.find(a => a.id === t.animal);
      const research = t.job === 'research', fire = t.job === 'firefight';
      const total = research ? technologies[t.topic]?.work : fire ? fireWork : workRequired(s, t, tile, animal);
      if (!total) continue;
      const done = (research ? s.research.progress[t.topic] : fire ? fireAt(s, t.pos)?.work : t.work) ?? 0;
      return { id:c.id, name:c.name, job:t.job, done, total, fraction:clamp(done / total, 0, 1) };
    }
    const tile = s.tiles[anchor], total = project(tile?.order)?.time;
    if (total && tile.buildWork) return { job:'build', done:tile.buildWork, total, fraction:clamp(tile.buildWork / total, 0, 1) };
    return null;
  }
  function work(s, c, friend, crewIndex) {
    if (c.patrol !== undefined) {
      const entry = Object.entries(s.outposts).find(([, site]) => site.pos === c.patrol);
      if (entry?.[1].cleared) { endPatrol(s, c); return; }
      if (c.task?.job !== 'patrol') {
        const path = findPath(s, c.pos, c.patrol);
        if (!path) { endPatrol(s, c); return; }
        c.task = { job: 'patrol', pos: c.patrol, path };
      } else if (!c.task.path.length) {
        const reachable = paths(s, c.pos);
        const wolf = activeAnimals(s).filter(animal => animal.den === entry?.[0])
          .sort((a, b) => distance(a.pos, c.pos) - distance(b.pos, c.pos))[0];
        const approach = wolf && route(reachable, c.pos, wolf.pos, true);
        if (approach?.length) c.task.path = approach;
        else if (!wolf || !approach) endPatrol(s, c);
        return;
      }
    }
    // Stagger ordinary searches across the roster. Emergency dispatch, direct
    // orders, meals, rest, conversations and pending deliveries run every tick.
    const stagger = runtime.get(s).shifts;
    const watch = watchPost(s,c)!=null;
    const due = sleepDue(s,c) || watch;
    // Research progress is stored at the bench. Finish deliveries, direct
    // orders, care and other work in progress before leaving for the night.
    if (due && c.task?.job==='research' && !committed(c) && !c.carry) c.task=null;
    if (watch && c.task?.score!=null && ['wood','clean','mine','build'].includes(c.task.job) &&
        !c.task.work && !s.tiles[c.task.pos]?.urgent) c.task=null;
    const mayPlan = stagger === 1 || (c.id + s.tick) % stagger === 0 || c.carry || c.leisurePlan || due ||
      c.energy < sleepSchedule.day || c.hunger >= 28 || c.mood < 32 || sleepHours(s,c) && c.energy < sleepSchedule.night;
    // Recheck old saves and routes whose destination changed while walking.
    const rest=c.task;
    if (['rest','shelter','convalesce'].includes(rest?.job) &&
        (!mayUseBed(s,rest.pos,c) || !rest.path.length && c.pos!==rest.pos ||
         bareGround(s.tiles[rest.pos]) && rest.warmRoom==null && !restArea(s)(rest.pos))) c.task=null;
    const task = c.task || (!c.drafted && mayPlan && (c.task = chooseTask(s, c)));
    // Keep the job for the current half-hour even when it finishes this tick.
    runtime.get(s).routineTask = task;
    if (!task) { c.energy = clamp(c.energy + 1.8); return; }
    const { job } = task;
    if (task.scouting) { scoutForGame(s,c,task); return; }
    if (task.huntReturn && task.path.some(p=>!passable(s.tiles[p]) || foodHazards(s).has(p))) {
      task.path=route(paths(s,c.pos,foodHazards(s)),c.pos,task.pos,false);
      if (!task.path) {
        c.task=null;
        note(s,c.name+' не может пройти в лагерь.','bad','trails',{person:c.id});
        return;
      }
    }
    if (task.tracking!=null) {
      const mark=s.huntSearches?.find(h=>h.animal===task.tracking);
      if (!mark || !workPriority(c,'hunt')) { c.task=null; return; }
      mark.huntStarted ??= s.tick;
      const reason=huntStop(s,c,mark,mark.pos,task.path);
      if (reason) { finishSearch(s,mark,reason); return; }
      if (!task.path.length) { finishSearch(s,mark,'след оборвался'); return; }
      if (!passable(s.tiles[task.path[0]]) || task.path.some(pos=>foodHazards(s).has(pos))) {
        finishSearch(s,mark,'путь к следу опасен или перекрыт'); return;
      }
      walkSteps(s,c,task.path);
      return;
    }
    if (task.emergencyGather && (!emptyPantry(s) || !starving(campCrew(s)) || guardingThreat(s) ||
        nearFire(s,task.pos) || leisureDanger(s,task.pos) ||
        task.path.some(pos => nearFire(s,pos) || leisureDanger(s,pos)))) {
      c.task = null;
      return;
    }
    if (!task.manual && (foodTrip(c) || task.freight || task.glean)) {
      const unsafe = foodHazards(s);
      if (unsafe.size && (unsafe.has(task.pos) || task.path.some(pos => unsafe.has(pos)))) {
        // A fire or a moving threat has cut the route. The next planning
        // pass finds a detour, keeping any previously collected load.
        c.task = null;
        return;
      }
    }
    if (job === 'leisure') { leisureWork(s, c, task); return; }
    if (job === 'toilet') { toiletWork(s,c,task); return; }
    if (job === 'install') { reinstallWork(s, c, task); return; }
    if (job === 'capture') { captureWork(s, c, task); return; }
    if (job === 'firefight') { firefightWork(s, c, task); return; }
    if (job === 'rescue') { rescueWork(s, c, task); return; }
    if (job === 'hide') {
      if (task.path.length && passable(s.tiles[task.path[0]])) walkSteps(s, c, task.path);
      else c.energy = clamp(c.energy + 1.5);
      return;
    }
    if (job === 'shelter' && (!shelterHours(s) || !indoorTiles(s)[task.pos] || !passable(s.tiles[task.pos]))) { c.task = null; return; }
    if (job === 'convalesce' && (!passable(s.tiles[task.pos]) || task.covered && !indoorTiles(s)[task.pos])) { c.task = null; return; }
    if (job === 'guard') {
      if (c.hp < 27 || !workPriority(c, 'combat') || !guardGround(s.tiles[task.pos])) { c.task = null; return; }
      if (task.watch && !task.path.length && c.pos===task.pos && [36,42].includes(s.tick%DAY) &&
          !s.threats.active && !s.fires?.length && s.weather!=='storm') {
        // Walk a short circuit around the assigned post, never through a door
        // or across a neighbour's work area. Alarms recall the guard immediately.
        const directions=[1,W,-1,-W], start=(c.id+day(s)+(s.tick%DAY===42?2:0))%4;
        for (let i=0;i<4;i++) {
          const a=directions[(start+i)%4], b=directions[(start+i+1)%4];
          const loop=[c.pos+a,c.pos+a+b,c.pos+b,c.pos];
          if (loop.every((p,j)=>guardGround(s.tiles[p]) && availableTo(s,p) &&
              distance(p,loop[j-1] ?? c.pos)===1 && !workCellTaken(s,c,p) && !leisureDanger(s,p))) {
            task.path=loop;
            task.round=true;
            break;
          }
        }
      }
      if (task.round && !task.path.length) delete task.round;
      if (task.path.length && (!passable(s.tiles[task.path[0]]) || task.round &&
          (guardingThreat(s) || leisureDanger(s,task.path[0]) || nearFire(s,task.path[0])))) {
        delete task.round;
        const path = findPath(s, c.pos, task.pos);
        if (!path) { c.task = null; return; }
        task.path = path;
      }
    }
    if (job === 'eat') { eatWork(s, c, task); return; }
    const animal = task.animal === undefined ? null : s.animals.find(entry => entry.id === task.animal);
    if (job === 'lead') { leadLivestock(s, c, task, animal); return; }
    if (job === 'feed') {
      const feed = animal && livestockFeeding(s,animal);
      if (!feed || animal.pen !== task.pos || !recipeInputReady(s,c,task) || (!task.treat && !feed.hungry)) {
        c.task = null; return;
      }
      if (task.treat) {
        const unsafe = foodHazards(s);
        if (s.weather === 'storm' || animal.treatAt > s.tick || feed.hungry || freeStock(s,'food') < treatReserve(s) ||
            unsafe.has(animal.pos) || task.path.some(pos=>unsafe.has(pos))) { c.task = null; return; }
        if (task.input.source === undefined && !task.path.length && distance(c.pos,animal.pos) > 1) {
          const cells = pens(s).get(animal.pen).cells;
          task.path = route(foodPaths(s,c.pos,paths(s,c.pos)),c.pos,animal.pos,neighbors(animal.pos).filter(pos=>cells.has(pos)));
          if (!task.path) { c.task = null; return; }
        }
      }
    } else if (task.animal !== undefined) {
      if (!animal || (job === 'milk' ? !milkReady(s, animal) : animal.order !== job) ||
          (job === 'tame' && (freeStock(s,'food') < approachFood(c,animal) || s.tick < animal.nextVisit))) {
        c.task = null; return;
      }
      if (animal.pos !== task.pos) {
        const path = findPath(s, c.pos, animal.pos, true);
        if (!path && job==='hunt') { abandonGame(s,c,animal,'Путь к добыче перекрыт'); return; }
        if (!path) { c.task = null; return; }
        task.pos = animal.pos;
        task.path = path;
        task.work = 0;
        delete task.huntReady;
      }
      if (job==='hunt') {
        animal.huntStarted ??= s.tick;
        if (task.path.length) {
          const reason=huntStop(s,c,animal,animal.pos,task.path);
          if (reason || !passable(s.tiles[task.path[0]]) || task.path.some(p=>foodHazards(s).has(p))) {
            abandonGame(s,c,animal,reason || 'Путь к добыче опасен или перекрыт');
            return;
          }
        }
      }
    }
    if (job === 'tame' && animal.approach === 'watch' && task.path.length === 1 && distance(c.pos,animal.pos) <= 2) task.path.length=0;
    const { pos } = task;
    const tile = s.tiles[pos];
    const patient = job === 'heal' ? s.colonists.find(p => p.id === task.patient) : null;
    if (job === 'heal' && (!patient || patient.dead || patient.casualty || !patient.sick || !s.stock.meds ||
        (task.rendezvous && patient !== c && patient.task?.healer !== c.id))) { c.task = null; return; }
    if (job === 'recover') {
      const healer = s.colonists.find(p => p.id === task.healer && !p.dead && !journeyOf(s, p));
      if (!healer || healer.task?.patient !== c.id) { c.task = null; return; }
    }
    const resource = gathering[job];
    const deceased = bodyJobs.includes(job) ? bodyOwner(s, task.key) : null;
    if (bodyJobs.includes(job) && (!deceased || deceased.body.order !== (job === 'stripBody' ? 'strip' : 'bury') ||
        (job === 'buryBody' ? c.carry?.key !== task.key || !emptyGrave(tile) : !bodyAt(s, pos, task.key)))) {
      c.task = null;
      return;
    }
    if (job === 'clean' && (!ownsGrime(s,pos) || tile.order || leisureDanger(s,pos) ||
        !task.path.length && distance(c.pos,pos) > 1)) { c.task = null; return; }
    if ((job === 'wood' && tile.type !== 'tree') ||
        (job === 'clearPlants' && (tile.order !== job || plantJob(tile) !== job)) ||
        (job === 'build' && (!project(tile.order) || (Object.hasOwn(footprintSizes, tile.order) && !footprintReady(s, pos)) ||
        (task.project && task.project !== tile.order) || !buildInputReady(s, c, task, tile))) ||
        (resource && (tile.order !== job || (job === 'fish' ? !fishingWater(tile) : tile.type !== resource.tile))) ||
        (job === 'smelt' && (tile.type !== 'smelter' || hasObjectOrder(tile) ||
          tile.smelt && tile.smelt !== task.metal || !smeltable(s, task.metal))) ||
        (job === 'cutStone' && (tile.type !== 'stonecutter' || hasObjectOrder(tile) || freeStock(s,'stone') < 2)) ||
        (job === 'makeGear' && (tile.type !== 'gearBench' || hasObjectOrder(tile) || !gearAffordable(s, task.gear) ||
          (outstandingGear(s)[task.gear] ?? 0) <= campCrew(s).filter(person => person !== c &&
            person.task?.job === 'makeGear' && person.task.gear === task.gear).length)) ||
        (job === 'equip' && !ordersFor(c).includes(equipmentItems[task.key])) ||
        (job === 'cook' && (tile.type !== 'kitchen' || hasObjectOrder(tile) || mealCount(s) >= kitchenMealTarget(s, pos) || !recipeInputReady(s, c, task))) ||
        (job === 'research' && (tile.type !== 'researchBench' || hasObjectOrder(tile) || !task.topic || s.research?.active !== task.topic)) ||
        (job === 'dryMeat' && (tile.type !== 'dryingRack' || hasObjectOrder(tile) || !recipeInputReady(s, c, task))) ||
        (job === 'butcher' && (tile.type !== 'butcherTable' || hasObjectOrder(tile) || (task.source === undefined && !isCarcass(c.carry?.key)))) ||
        ((job === 'farm' || job === 'sow') && (!crops.includes(tile.type) || hasObjectOrder(tile) || fireAt(s,pos) ||
          (job === 'farm' ? !canFinishHarvest(s,task,tile) : !cropNeedsSowing(tile)))) ||
        (job === 'herbs' && (tile.type !== 'herbs' || s.tick < tile.ready)) ||
        (job === 'forage' && (!berriesReady(s, tile) || (tile.order && tile.order !== 'forage')))) { c.task = null; return; }
    if (task.path.length) {
      if (job === 'move' && (!passable(s.tiles[task.path[0]]) || !standable(s.tiles[task.path.at(-1)], s.tiles))) {
        const stops = task.waypoints ?? [task.pos];
        const path = [];
        let start = c.pos;
        for (const stop of stops) {
          const leg = findPath(s, start, stop, !standable(s.tiles[stop], s.tiles));
          if (!leg) { c.task = null; return; }
          path.push(...leg);
          start = leg.at(-1) ?? start;
        }
        task.path = path;
        task.pos = start;
        if (!path.length) { c.task = null; return; }
      }
      if (passable(s.tiles[task.path[0]])) {
        walkSteps(s, c, task.path);
        if (job === 'move' && task.waypoints) {
          const visited = [c.from, ...(c.stepVia ?? []), c.pos];
          while (visited.includes(task.waypoints[0])) task.waypoints.shift();
        }
        const hauling = job === 'haul' || job === 'deliver';
        if (hauling) c.energy = clamp(c.energy - .5 * skillEase(c, 'haul'));
        if (c.pos !== c.from && (hauling || task.input && c.carry)) transportStride(s, c, task, hauling);
        return;
      }
      c.task = null; return;
    }
    c.facing = settlerFacing(c);
    if (job === 'guard') { if (task.watch) c.energy=clamp(c.energy-.5); return; }
    if (job === 'clearSite' || job === 'retreat' || job === 'move') { c.task = null; return; }
    if (job === 'haul' || job === 'deliver') { haulWork(s, c, task); return; }
    // Faster walkers can arrive early. Wait for actual maturity before
    // allowing work or granting the full yield.
    if (task.ripening && youngRoots(s,tile)) return;
    if (task.input?.source !== undefined) { pickWorkInput(s, c, task); return; }
    if (job === 'feed') {
      if (task.input.virtual) s.stock.food--;
      else delete c.carry;
      if (task.treat) {
        animal.treatAt = s.tick + DAY;
        rememberKeeper(s,animal,c,20);
        effect(s,animal.pos,'bonus','Доверие · '+Life.trust(animal,c)+'%');
        if (!knowsKeeper(animal,c)) note(s,c.name+' приносит козе угощение. Доверие · '+Life.trust(animal,c)+'%.',
          'story','people',{animal:animal.id,person:c.id});
        c.task = null;
        return;
      }
      const extra = has(c, 'sharedFeed') && penInfo(s, animal.pen).animals.find(other => other !== animal &&
        livestockFeeding(s, other)?.hungry && !campCrew(s).some(person => person.task?.job === 'feed' && person.task.animal === other.id));
      const served = extra && linkedProc(s, c, 'sharedFeed') ? [animal, extra] : [animal];
      for (const goat of served) {
        goat.fedUntil = s.tick + DAY * (has(c, 'stallRations') ? 1.5 : 1);
        goat.behavior = 'fed';
        rememberKeeper(s,goat,c,20);
      }
      perkEffect(s, c, served.length > 1 ? 'sharedFeed' : has(c, 'stallRations') ? 'stallRations' : null, pos, 'harvest', served.length > 1 ? 'Корм на двоих!' : has(c, 'stallRations') ? 'Запас на полтора дня!' : 'Корм для козы',
        served.map(goat => goat.pos));
      award(s, c, 'tame', 1);
      c.task = null;
      return;
    }
    if (deceased) { finishBodyWork(s, c, task, deceased); return; }
    if (job === 'equip') {
      const item = takeItem(s, pos, task.key);
      if (item) {
        const kind = equipmentItems[task.key], slot = equipment[kind].slot;
        dropEquipment(s, c, slot);
        if (slot === 'weapon') {
          c.gear = kind;
          if (item.wear) c.gearWear = item.wear;
        } else (c.apparel ??= {})[slot] = { kind, wear: item.wear ?? 0 };
        clearEquipmentOrder(c, slot);
        effect(s, c.pos, 'bonus', equipment[kind].name);
        note(s, c.name + ' забирает снаряжение. ' + equipment[kind].name + '.', 'good', 'people', { person: c.id });
      }
      c.task = null;
      return;
    }
    if (productionJobs.has(job) && task.source === undefined && task.input?.source === undefined) {
      const cell = workPosition(s, c, pos);
      if (cell === undefined) { c.task = null; return; }
      task.workCell = cell;
      if (c.pos !== cell) {
        task.path = findPath(s, c.pos, cell);
        if (!task.path) c.task = null;
        return;
      }
    }
    if (job === 'butcher' && task.source !== undefined) {
      const cell = workPosition(s, c, pos);
      const path = cell === undefined ? null : findPath(s, c.pos, cell);
      const location = pileAt(s,task.source,task.key) ? 'pile' : 'stack';
      const carcass = path && takeItem(s, task.source, task.key);
      if (!carcass) { c.task = null; return; }
      c.carry = inheritWear({ key: task.key, amount: 1 }, carcass.wear);
      transferCargo(s,c,task.source,true,c.carry,location);
      delete task.source;
      task.workCell = cell;
      task.path = path;
      return;
    }
    if (job === 'hunt' && animal?.kind === 'boar') { fightBoar(s, c, task, animal); return; }
    if (job === 'rest' || job === 'shelter' || job === 'convalesce') {
      const sheltered = indoorTiles(s)[pos];
      const recovery = sheltered ? (tile.type === 'bed' ? 9 : 8) : 6;
      // Sleeping in a sheltered bed on a cold night restores energy just
      // like regular sleep. Waiting in the shade or on the floor does not
      // satisfy the promise, nor does staying under cover when fully rested.
      const sleepingInShelter = job==='shelter' && sheltered && regularBed(tile) && sleepHours(s,c) &&
        (c.energy<96 || c.sleepPressure>0 && (task.asleep || sleepDue(s,c)));
      if (job==='shelter') task.asleep=!!sleepingInShelter;
      if (sleepingInShelter) runtime.get(s).routineTask={job:'rest'};
      if (c.pos===pos && (job==='rest' || sleepingInShelter || job==='convalesce')) runtime.get(s).asleep=c;
      if ((job === 'rest' || sleepingInShelter) && c.pos === pos) observeRest(s,c,crewIndex,pos,sheltered);
      c.energy = clamp(c.energy + recovery * (has(c, 'vigor') ? 1.5 : 1) * (1 + rank(c, 'breath') * .03));
      if (sheltered && tile.bedOwner === c.id) c.mood = clamp(c.mood + .24);
      if (job === 'rest' && c.energy >= 96 && !(sleepHours(s,c) && (c.sleepPressure>3 ||
          task.scheduledSleep && (c.sleepRun ?? 0)<13) || task.catchUp && c.sleepPressure>43)) {
        if (sheltered && personalBed(tile.type)) rememberRoom(s,c,'sleep',pos);
        c.task = null;
      }
      return;
    }
    if (job === 'recover') { c.energy = clamp(c.energy + 2); return; }
    if (job === 'heal' && task.rendezvous) {
      if (patient.task?.path.length) return;
      if (distance(c.pos, patient.pos) > 1) {
        const occupied = new Set(campCrew(s).filter(person => person !== c).map(person => person.pos));
        const approaches = neighbors(patient.pos).filter(cell => !occupied.has(cell));
        task.path = route(paths(s, c.pos), c.pos, patient.pos, approaches) ?? [];
        return;
      }
    }
    if (job === 'build' && !supplyConstruction(s, c, task, tile)) {
      c.task = task.manual ? directBuildTask(s,c,pos) : null;
      return;
    }
    const craft = workType(job, task.project ?? tile.order);
    const impact = job === 'wood' || job === 'build' && craft === 'build';
    const heavy = impact && has(c, job === 'wood' ? 'heavyAxe' : 'heavyHammer');
    if (impact && s.tick < (task.nextStrike ?? 0)) return;
    if (impact) task.nextStrike = Math.max(s.tick - .99, task.nextStrike ?? s.tick) + strikeInterval(s, c, craft) + Number(heavy);
    const activity = { actor: c.id, origin: c.pos, pos, job, craft, work: task.work, type: tile.type, biome: tile.biome, variant: tile.variant };
    // The last harvest frame can outlive the crop or show a newly sown row.
    if (job === 'farm') activity.crop = plantedCrop(tile);
    workThisTick.get(s).push(activity);
    const specialist = craft === c.job || (craft === 'hunt' && c.job === 'forage');
    const experience = 1 + Math.min(.38, ((c.skills?.[craft]?.level ?? 1) - 1) * .045);
    if (c.injuries?.hand && Health.heavy(craft)) (runtime.get(s).handWork ??= new Set()).add(c);
    let speed = (specialist ? 1.25 : 1) * illnessWorkRate(s,c) * Health.effort(c,craft) * (rainy(s) ? .83 : 1) *
      Civ.workFactor(s, craft) *
      experience * (1 + rank(c, 'practice') * .04) * skillPace(c, craft) *
      (impact ? (heavy ? 2.85 : 1.6) : tempo(s, job === 'research' ? job : craft));
    if (skillRhythm(s, c, craft)) {
      speed *= 2;
      perkEffect(s, c, craft + '.rhythm', pos, 'bonus', 'Ритм ×2');
    }
    if (friend) speed *= 1.1;
    if (tired(c)) speed *= .85;
    else if (rested(s,c)) speed *= 1.25;
    if (has(c, 'bright') && c.mood >= 70) speed *= 1.35;
    if (has(c, 'frame') && craft === 'build') speed *= 1.18;
    if (has(c, 'heart')) c.mood = clamp(c.mood + .65);
    c.energy = clamp(c.energy - (c.trait === 'hardy' ? 1.2 : 1.7) * (has(c, 'steady') ? .7 : 1) *
      (s.rations === 'light' ? 1.16 : 1) * skillEase(c, craft) * Generations.effort(c, craft) *
      (job === 'research' && has(c, 'quietStudy') && c.mood >= 70 || craft === 'craft' && discovered(s, 'robotics') ? .5 : 1));
    if (job === 'research') {
      const rate = hygieneRate(s,pos,'research');
      // Tick zero is 06:00 on the settlement clock.
      if (has(c, 'daylight') && s.tick % DAY < DAY / 2)
        speed *= 1 + perkValue(c, 'daylight') / 100;
      if (has(c, 'firstDraft') && !s.research.progress[task.topic]) {
        speed += 5;
        perkEffect(s, c, 'firstDraft', pos, 'bonus', 'Гипотеза · +5');
      }
      addResearchProgress(s, c, pos, task.topic, speed * rate);
      if (c.energy < 16) c.task = null;
      return;
    }
    const required = workRequired(s, task, tile, animal);
    if (job === 'wood') speed = axeStrike(s, c, task, speed, required, activity);
    if (job === 'build' && craft === 'build') {
      const critical = heavy || proc(s, c, 'brace', .16);
      activity.strike = critical ? 'crit' : 'hit';
      if (critical) {
        speed *= heavy ? 1 : 1.7;
        effect(s, pos, 'crit', null, undefined, c.id, { hammer: true });
      }
    }
    if (!task.work && craft === 'mine' && has(c, 'faultLine')) {
      speed += required / 3;
      perkEffect(s, c, 'faultLine', pos, 'crit', 'По жилке!');
    }
    if (!task.work && job === 'tame' && has(c, 'familiarCall')) {
      speed += required / 2;
      perkEffect(s, c, 'familiarCall', pos, 'heal', 'Знакомый зов!');
    }
    if (!task.work && job === 'heal') firstAid(s, c, patient);
    if (job === 'hunt' && animal) {
      if (!task.work && task.tracked && has(c,'ambush')) {
        speed+=required/2;
        delete task.tracked;
        perkEffect(s,c,'ambush',pos,'bonus','Засада!');
      }
      if (!task.work && has(c, 'firstLunge')) speed += required / 3;
      if (!task.huntReady && task.work + speed * 2 >= required) {
        task.huntReady = true;
        effect(s, c.pos, 'windup', null, [animal.pos], c.id);
      }
    }
    if (craft === 'farm' && (job === 'build' || job === 'sow') && !task.work && has(c, 'seedbed')) {
      speed += required / 2;
      perkEffect(s, c, 'seedbed', pos, 'harvest', 'Рядок за рядком!');
    }
    if (craft === 'build' && !task.work && Object.hasOwn(builds, tile.order) && linkedProc(s, c, 'brace')) {
      speed = Math.max(speed, required / 2);
      perkEffect(s, c, 'brace', pos, 'hammer', 'Каркас с размаха!');
    }
    // Keep the last swing drawable even when this tick removes the task and its blueprint.
    if (impact || job === 'build' || craft === 'mine' || job === 'forage') activity.total = required;
    // The last pour or blow outlives the task, even in a batch or an automatic order.
    if (job === 'smelt' || job === 'makeGear' || job === 'cook') {
      activity.total = required;
      activity.done = Math.min(required,task.work + speed);
      if (job === 'cook') activity.ingredient = task.input?.key ?? s.stacks.find(stack=>isMeat(stack.key))?.key ?? 'food';
      else if (job === 'smelt') activity.metal = task.metal;
      else {
        activity.gear = task.gear;
        const cost = equipment[task.gear].cost;
        if (cost.iron || cost.copper) activity.metal = cost.iron ? 'iron' : 'copper';
      }
    }
    if (task.work + speed >= required && (job === 'build' || craft === 'mine')) {
      activity.before = buildingCells(s, pos).map(cell => [cell, { ...s.tiles[cell] }]);
    }
    task.work += speed;
    if (job === 'build') tile.buildWork = Math.min(task.work, required);
    if (task.work < required) return;
    const harvestedCrop = job === 'farm' && tile.type === 'field' && tile.fieldZoneId !== undefined && plantedCrop(tile);
    if (job === 'clean') {
      delete s.grime[pos];
      award(s,c,'haul',1);
      c.task = null;
      return;
    }
    if (animal) {
      if (job === 'milk') {
        const herd = has(c, 'herdMilk') || has(c, 'closeHerd') ? penInfo(s, animal.pen).animals : [];
        const bonus = has(c, 'herdMilk') && herd.length >= 2;
        const amount = milkAmount + (bonus ? 2 : 0);
        addPile(s, animal.pos, 'milk', amount, s.stock.food < fodderReserve(s));
        animal.milkAt = s.tick + milkInterval;
        rememberKeeper(s,animal,c,10);
        perkEffect(s, c, bonus ? 'herdMilk' : null, animal.pos, 'harvest', (bonus ? 'Стадный удой · +' : '+') + amount + ' молока');
        const partner = has(c, 'closeHerd') && herd.find(goat => goat !== animal && distance(goat.pos, animal.pos) === 1 && milkReady(s, goat) &&
          !campCrew(s).some(person => person.task?.job === 'milk' && person.task.animal === goat.id));
        if (partner) {
          addPile(s, partner.pos, 'milk', amount, s.stock.food < fodderReserve(s));
          partner.milkAt = s.tick + milkInterval;
          rememberKeeper(s,partner,c,10);
          perkEffect(s, c, 'closeHerd', partner.pos, 'harvest', 'Парная дойка · +' + amount + ' молока');
        }
      } else if (job === 'hunt') {
        animalHit(s, c, animal, 'Добыча!', true);
        if (animal.foodHunt) task.takeGame=true;
        huntFinished(s, c, animal);
      } else {
        visitWildlife(s,c,animal);
        return;
      }
      delete animal.order;
    } else if (job === 'smelt') {
      spendFreeStock(s, recipes[task.metal].ore, 2);
      if (proc(s, c, 'hotKiln', .30)) perkEffect(s, c, 'hotKiln', pos, 'bonus', 'Без дров!');
      else spendFreeStock(s, 'wood', 1);
      const doubled = linkedProc(s, c, 'doubleCast');
      const hot = has(c, 'kilnCycle') && s.tick - (tile.lastSmeltAt ?? -Infinity) <= 12;
      tile.lastSmeltAt = s.tick;
      const amount = (doubled ? 4 : 2) + Number(hot);
      activity.output = amount;
      s.stock[task.metal] += amount;
      if (doubled) perkEffect(s, c, 'doubleCast', pos, 'bonus', 'Двойная отливка!');
      if (hot) perkEffect(s, c, 'kilnCycle', pos, 'bonus', 'Живой жар · +1 слиток');
      const remaining = Math.max(0,poursLeft(tile)-1);
      if (remaining > 1) tile.smeltCount = remaining;
      else delete tile.smeltCount;
      if (!remaining) delete tile.smelt;
      const tail = remaining ? ' Осталось плавок · ' + remaining + '.' : '';
      note(s, `${c.name} заканчивает плавку. В запасе +${amount} ${materials[task.metal][1]}.` + tail, 'construction', 'camp', { person: c.id });
    } else if (job === 'cutStone') {
      const saved = proc(s, c, 'stoneReuse', .30);
      spendFreeStock(s, 'stone', saved ? 1 : 2);
      if (saved) perkEffect(s, c, 'stoneReuse', pos, 'bonus', 'Полезный обрезок!');
      const wide = proc(s, c, 'wideChisel', .35);
      const amount = (wide ? 5 : 3) + Number(discovered(s, 'stonecraft'));
      s.stock.blocks += amount;
      if (wide) perkEffect(s, c, 'wideChisel', pos, 'bonus', '+2 блока');
      delete tile.cutNow;
      note(s, `${c.name} вырезает каменные блоки (+${amount}).`, 'construction', 'camp', { person: c.id });
    } else if (job === 'makeGear') {
      const item = equipment[task.gear];
      for (const [material, amount] of Object.entries(item.cost)) spendStock(s, material, amount);
      const start = s.piles.length;
      addPile(s, c.pos, gearKey(task.gear), 1);
      activity.drops = s.piles.slice(start).map(pile => pile.pos);
      effect(s, pos, 'hammer', item.name);
      if (s.research?.active && has(c, 'studiedHands')) {
        addResearchProgress(s, c, pos, s.research.active, 3);
        perkEffect(s, c, 'studiedHands', pos, 'bonus', 'Чертёж с верстака · +3 к исследованию');
      }
      note(s, c.name + ' заканчивает снаряжение. ' + item.name + ' ждёт у верстака.', 'construction', 'camp', { person: c.id });
    } else if (job === 'wood') {
      if (tile.order==='wood' && !tile.afterCut && tile.partOf===undefined) activity.cutOrder=true;
      const bonus = Number(has(c, 'grain')) + (proc(s, c, 'timberCache', .35) ? 3 : 0);
      const coppice = has(c, 'coppice');
      const uproot = tile.uproot || clearingForBuild(s, pos);
      if (uproot) {
        clearToGrass(s, pos);
        delete tile.regrow;
      } else {
        changeTile(s, pos, 'stump');
        tile.regrow = s.tick + (tile.biome === 'birch' ? 90 : 140) / (coppice ? 2 : 1);
      }
      let stocked = 0;
      if (proc(s, c, 'logStacker', .25)) {
        const storage = storagePlan(s, c, paths(s, c.pos));
        const near = !storage.camp ? neighbors(pos).find(cell => storage.cells.includes(cell) && storage.available(cell, 'wood') > 0) : undefined;
        if (near !== undefined) {
          stocked = Math.min(4, storage.available(near, 'wood'));
          storeCargo(s, near, 'wood', stocked);
          perkEffect(s, c, 'logStacker', near, 'delivery', 'Укладка хлыстов · +' + stocked);
        }
      }
      addPile(s, pos, 'wood', 5 + bonus - stocked);
      effect(s, pos, bonus ? 'bonus' : 'wood', bonus ? '+' + (5 + bonus) + ' древесины' : null,
        undefined, c.id, { perk: bonus >= 3 ? 'timberCache' : bonus ? 'grain' : null, axe: true, strike: activity.strike });
      finishPlantOrder(s, pos);
      if (coppice && !uproot && !tile.order) effect(s, pos, 'harvest', 'Лесная поросль!', undefined, c.id, { perk: 'coppice', axe: true, strike: activity.strike });
      if (c.energy >= 16 && has(c, 'timberRelay')) {
        const next = neighbors(pos).find(cell => availableTo(s, cell) && s.tiles[cell].type === 'tree' && s.tiles[cell].order === 'wood' &&
          !campCrew(s).some(person => person !== c && person.task?.job === 'wood' && person.task.pos === cell));
        const path = next === undefined ? null : findPath(s, c.pos, next, true);
        if (path) {
          c.task = { job: 'wood', pos: next, path, work: 2, relayFirst: true };
          effect(s, next, 'wood', 'От ствола к стволу!', undefined, c.id, { perk: 'timberRelay', axe: true, strike: activity.strike });
        }
      }
    } else if (job === 'clearPlants') {
      if (tile.type === 'wildHerbs' && !(s.tick < tile.ready)) addPile(s, pos, 'meds', 2);
      if (berriesReady(s, tile)) addPile(s, pos, 'berries', 3);
      delete tile.bareUntil; delete tile.ready; delete tile.regrow;
      clearToGrass(s, pos);
      effect(s, pos, 'harvest', null);
      finishPlantOrder(s, pos);
    } else if (job === 'cook') {
      finishCooking(s, c, task, activity);
      leaveGrime(s,c.pos,'food',1);
    } else if (job === 'dryMeat') {
      finishDrying(s, c, task);
    } else if (job === 'butcher') {
      leaveGrime(s,c.pos,'scraps',2);
      const { kind, food } = carcasses[c.carry.key];
      const key = meatKey(kind);
      const extra = proc(s, c, 'cleanCuts', .35);
      const wear = c.carry.wear;
      delete c.carry;
      const amount = food + (extra ? 2 : 0);
      const dried = has(c, 'smokeKnife') && buildings(s, 'dryingRack') ? Math.min(2, Math.max(0, driedSpace(s))) : 0;
      addPile(s, pos, key, amount - dried, undefined, wear);
      if (dried) {
        addPile(s, c.pos, 'jerky', dried);
        perkEffect(s, c, 'smokeKnife', c.pos, 'harvest', 'Коптильный нож · +' + dried + ' сушёного мяса');
      }
      effect(s, pos, 'harvest', '+' + (amount - dried) + ' ' + haulLabels[key]);
      if (extra) perkEffect(s, c, 'cleanCuts', pos, 'bonus', 'Чистая разделка!');
    } else if (resource) {
      if (resource.stock) {
        const bonus = linkedProc(s, c, 'richSeam') ? 3 : 0;
        const masonry = resource.stock === 'stone' && has(c, 'cutBlock');
        const metal = { copperOre: 'copper', ironOre: 'iron' }[resource.stock];
        const sample = metal && has(c, 'smeltingSamples') && buildings(s, 'smelter') > 0;
        const amount = resource.amount + bonus - (masonry || sample ? 2 : 0);
        const start = s.piles.length;
        extract(s, pos, resource, amount);
        if (masonry || sample) {
          addPile(s, pos, masonry ? 'blocks' : metal, masonry ? 2 : 1);
          perkEffect(s, c, masonry ? 'cutBlock' : 'smeltingSamples', pos, 'harvest', masonry ? 'Камень по мерке · +2 блока' : 'Пробный слиток!');
        }
        if ((resource.stock === 'copperOre' || resource.stock === 'ironOre') && proc(s, c, 'oreSifter', .30)) {
          addPile(s, pos, 'stone', 2);
          perkEffect(s, c, 'oreSifter', pos, 'stone', 'Просеять породу · +2 камня');
        }
        if (bonus) perkEffect(s, c, 'richSeam', pos, 'bonus', 'Богатая жила! +' + bonus);
        else effect(s, pos, 'stone', null);
        const adjacent = neighbors(pos).find(near => availableTo(s, near) && s.tiles[near].order === job && s.tiles[near].type === resource.tile &&
          !campCrew(s).some(person => person.task?.job === job && person.task.pos === near));
        if (adjacent !== undefined && proc(s, c, 'echoPick', .30)) {
          activity.before.push([adjacent, { ...s.tiles[adjacent] }]);
          activity.assisted = adjacent;
          extract(s, adjacent, resource, resource.amount);
          perkEffect(s, c, 'echoPick', adjacent, 'crit', 'Камнепад!');
        }
        activity.drops = s.piles.slice(start).map(pile => pile.pos);
        note(s, `${c.name} добывает ${amount} ${materials[resource.stock][1]}.`, 'journey', 'trails', { person: c.id });
      } else if (job === 'salvage') {
        s.stock.wood += 8; s.stock.food += 6; s.stock.stone += 4; s.stock.meds++;
        changeTile(s, pos, 'clearedRuin');
      } else if (job === 'millSalvage') {
        s.stock.wood += 10; s.stock.stone += 3; s.stock.blocks += 2;
        changeTile(s, pos, 'clearedMill');
      } else if (job === 'springGather') {
        s.stock.food += 5; s.stock.meds++;
        tile.ready = s.tick + 75;
      } else if (job === 'fish') {
        const secondCast = linkedProc(s, c, 'secondCast');
        const portions = fishYield(tile) + (secondCast ? 4 : 0);
        s.stock.food += portions;
        tile.ready = s.tick + 64;
        perkEffect(s, c, secondCast ? 'secondCast' : null, pos, 'harvest', (secondCast ? 'Второй заброс · ' : 'Улов · ') + '+' + portions);
        note(s, c.name + ' приносит улов в лагерь. Пища +' + portions + '.', 'journey', 'trails', { person: c.id });
      } else {
        s.stock.meds += 2;
        tile.ready = s.tick + 88;
      }
      if (!resource.stock) setTileOrder(s, pos);
      if (resource.log) note(s, c.name + ' ' + resource.log, 'journey', 'trails', { person: c.id });
    } else if (job === 'sow') {
      plantCrop(s, tile, tile.type === 'field' ? fieldCrops[fieldCrop(tile)].ticks : 26);
      effect(s, pos, 'harvest', null);
    } else if (job === 'farm' || job === 'forage') {
      if (task.glean && cropStage(s,tile) === 'green' || task.emergencyGather && youngRoots(s,tile)) {
        // Consume this crop once. A row that ripens while the worker is
        // walking gets the normal harvest and its usual skill bonuses.
        const amount = earlyYield(s,tile);
        const label = harvestPlot(s,pos,amount);
        effect(s,pos,'harvest',label);
        if (task.glean) recordGlean(s,c,pos,amount,label,true);
      } else if (job === 'farm') {
        const doubled = proc(s, c, 'double', .35);
        const basket = Number(has(c, 'basket')) + (discovered(s, 'bronze') ? 2 : 0);
        const amount = cropYield(s, tile, c) * (doubled ? 2 : 1) + basket;
        const yieldLabel = harvestWithRotation(s, c, pos, amount);
        if (task.glean) recordGlean(s,c,pos,amount,yieldLabel,false);
        perkEffect(s, c, doubled ? 'double' : s.weather === 'cold' && has(c, 'frostHarvest') ? 'frostHarvest' : null, pos, 'harvest', doubled ? 'Двойной урожай!' : s.weather === 'cold' && has(c, 'frostHarvest') ? 'Тёплый ряд!' : yieldLabel);
        const adjacent = neighbors(pos).find(near => availableTo(s, near) && crops.includes(s.tiles[near].type) && !s.tiles[near].order &&
          cropFraction(s, s.tiles[near]) >= 1 && !s.colonists.some(person => person.task?.job === 'farm' && person.task.pos === near));
        if (adjacent !== undefined && proc(s, c, 'rowHarvest', .30)) {
          harvestWithRotation(s, c, adjacent, cropYield(s, s.tiles[adjacent], c) + basket);
          perkEffect(s, c, 'rowHarvest', pos, 'harvest', 'Урожайная волна!', [adjacent]);
        }
        if (tile.type === 'field' && cropNeedsSowing(tile) && linkedProc(s, c, 'seedPocket')) {
          plantCrop(s, tile, fieldCrops[fieldCrop(tile)].ticks);
          perkEffect(s, c, 'seedPocket', pos, 'bonus', 'Посеяно сразу!');
        }
      } else {
        const amount = 3 + Number(c.job === 'forage') + (has(c, 'satchel') ? 2 : 0);
        const start = s.piles.length;
        addPile(s, pos, 'berries', amount);
        activity.drops = s.piles.slice(start).map(pile => pile.pos);
        if (tile.order === 'forage') clearOrder(s, pos);
        const renewal = has(c, 'berryCircuit');
        tile.bareUntil = s.tick + 130 - (renewal ? DAY : 0);
        perkEffect(s, c, renewal ? 'berryCircuit' : null, pos, 'harvest', (renewal ? 'Ягодный обход · +' : '+') + amount + ' ягод');
      }
    } else if (job === 'herbs') {
      s.stock.meds++;
      tile.ready = s.tick + (s.weather === 'cold' ? 105 : 72);
      note(s, `${c.name} заготавливает лекарство из трав.`, 'good', 'camp', { person: c.id });
    } else if (job === 'build') {
      const order = tile.order;
      const cells = buildingCells(s, pos);
      const removingPlatform = order === 'dismantle' && tile.type === 'platform' && !tile.floor;
      if (Object.hasOwn(footprintSizes, order) && !furniture.includes(order) && cells.length > 1) {
        const occupant = campCrew(s).find(person => cells.includes(person.pos));
        if (occupant) {
          const exits = outsideBuilding(cells);
          const path = route(paths(s, occupant.pos), occupant.pos, pos, exits);
          if (path) occupant.task = { job: 'clearSite', pos: path.at(-1), path };
          return;
        }
      }
      if (wallProject(order) || removingPlatform) {
        const origin = wallAccessOrigin(s, c, removingPlatform);
        const before = paths(s, origin), after = accessAfterWall(s, pos, origin);
        for (const person of campCrew(s)) {
          if (before[person.pos] < 0 || (person.pos !== pos && after[person.pos] >= 0)) continue;
          const exit = route(paths(s, person.pos), person.pos, origin, false);
          if (exit) {
            if (!journeyOf(s, person)) person.task = { job: 'clearSite', pos: origin, path: exit };
            c.task = c.task.job === 'clearSite' ? c.task : null;
            return;
          }
        }
        if (campCrew(s).some(person => person.pos === pos)) { c.task = null; return; }
      }
      const restoring = Object.hasOwn(repairs, order) ? repairs[order] : null;
      if (order === 'platform') {
        tile.platformWater = tile.type;
        tile.platformCost = tile.delivered;
        delete tile.ready;
        changeTile(s, pos, 'platform');
      } else if (removingPlatform) {
        const seats = colonies(s);
        if (seats.some(seat => living(seat).some(person => person.pos === pos)) ||
            s.animals?.some(animal => animal.pos === pos && !animal.defeated) ||
            worldOf(s).valley?.wanderers?.some(entry => entry.person.pos === pos)) { c.task = null; return; }
        const landing = neighbors(pos).find(cell => standable(s.tiles[cell], s.tiles));
        if (landing === undefined) { c.task = null; return; }
        const invested = tile.platformCost ?? builds.platform.cost;
        s.stock.wood += has(c, 'salvageFrame') ? invested : Math.floor(invested / 2);
        changeTile(s, pos, tile.platformWater ?? 'water');
        delete tile.platformWater;
        delete tile.platformCost;
        for (const seat of seats) {
          for (const pile of seat.piles) if (pile.pos === pos) pile.pos = landing;
          emptyStorage(seat, pos);
        }
      } else if (floors.includes(order)) {
        tile.floor = true;
        tile.floorKind = order;
        tile.floorCost = tile.delivered;
        if (tile.type === 'stump') changeTile(s, pos, 'grass');
      }
      else if (order === 'removeFloor') {
        const type = tile.floorKind ?? 'floor';
        s.stock[material(type)] += Math.floor((tile.floorCost ?? builds[type].cost) / 2);
        delete tile.floor; delete tile.floorCost; delete tile.floorKind;
      }
      else if (order === 'roof' || order === 'removeRoof') {
        s.roofs = { ...s.roofs, [pos]: order === 'roof' };
        runtime.get(s)?.furniture.clear();
      }
      else if (order === 'dismantle') {
        const type = bareGround(tile) ? tile.floorKind ?? 'floor' : tile.type === 'damagedHut' ? 'hut' : tile.type;
        const invested = (floors.includes(type) ? tile.floorCost : tile.builtCost) ?? builds[type].cost;
        s.stock[material(type)] += has(c, 'salvageFrame') ? invested : Math.floor(invested / 2);
        if (floors.includes(type)) { delete tile.floor; delete tile.floorCost; delete tile.floorKind; }
        else {
          for (const cell of cells.slice(1)) {
            const extension = s.tiles[cell];
            changeTile(s, cell, extension.foundation ?? 'grass');
            delete extension.foundation; delete extension.kitchenLink;
            delete extension.partOf;
          }
          changeTile(s, pos, tile.foundation ?? 'grass');
          delete tile.foundation; delete tile.builtCost; delete tile.smelt; delete tile.cutNow; delete tile.rotation;
          delete tile.mealPolicy;
          delete tile.quickMeals;
        }
      } else {
        if (!restoring) {
          tile.foundation ??= objectFoundation(tile);
          if (replacesBarrier(order, tile.type)) {
            s.stock[material(tile.type)] += Math.floor((tile.builtCost ?? builds[tile.type].cost) / 2);
          }
          tile.builtCost = tile.delivered;
          if (tile.orderRotation === undefined) delete tile.rotation;
          else tile.rotation = tile.orderRotation;
        }
        if (tile.orderFloor && !tile.floor) { tile.floor = true; tile.floorCost = 0; }
        changeTile(s, pos, restoring?.to ?? order);
        if (order === 'generator' || order === 'powerStation') ensureGrid(s).installed = true;
        if (Object.hasOwn(footprintSizes, order)) placeBuildingParts(s, pos, order);
        removeStockpile(s, pos);
        if (order === 'repair') rememberDeed(s, { deed: 'bridge', actor: c.id, pos });
      }
      refreshTravelCost(s, pos, navigation.get(s));
      clearOrder(s, pos);
      const scaffold = has(c, 'scaffold');
      if (wallProject(order) && (scaffold || has(c, 'joinery'))) {
        const crew = campCrew(s);
        const next = neighbors(pos).find(cell => availableTo(s, cell) && s.tiles[cell].order === order && s.tiles[cell].buildWork === undefined &&
          !crew.some(person => person.task?.job === 'build' && person.task.pos === cell));
        if (next !== undefined) {
          const frame = project(order).time, joint = proc(s, c, 'joinery', .25);
          const progress = Math.min(frame - .5, (scaffold ? frame / 2 : 0) + Number(joint));
          if (progress) {
            s.tiles[next].buildWork = progress;
            activity.assisted = next;
            perkEffect(s, c, scaffold ? 'scaffold' : 'joinery', next, 'hammer', scaffold ? 'Общая опалубка!' : 'Сборный узел!');
          }
        }
      }
      if (has(c, 'roofRest') && s.tick >= (c.shelterRestAt ?? 0) && (order === 'roof' ||
          ['bed', 'hospitalBed'].includes(order) && indoorTiles(s)[pos])) {
        c.shelterRestAt = (Math.floor(s.tick / DAY) + 1) * DAY;
        const crew = campCrew(s).filter(person => !person.casualty && distance(pos, person.pos) <= 4);
        for (const person of crew) {
          person.energy = clamp(person.energy + 12);
          person.mood = clamp(person.mood + 5);
        }
        perkEffect(s, c, 'roofRest', pos, 'bonus', 'Первый сухой угол!', crew.map(person => person.pos));
      }
      if (modular.includes(order)) effect(s, pos, 'hammer', null);
      if (crops.includes(tile.type)) {
        const firstSowing = tile.type === 'field' ?
          Math.round(fieldCrops[fieldCrop(tile)].ticks * (has(c, 'seedbed') ? 17 : 23) / fieldCrops.grain.ticks) : 18;
        plantCrop(s, tile, firstSowing);
      }
      if (tile.type === 'herbs') tile.ready = s.tick + 28;
      if (!modular.includes(order)) note(s, restoring ? restoring.restored :
        `Постройка «${project(order).name}» завершена.`, 'construction');
    } else {
      spendStock(s, 'meds', 1);
      const hospital = task.hospital && medicalBed(tile) && !tile.forPrisoners && indoorTiles(s)[pos];
      const clinic = hospital || (task.rendezvous ? task.clinic : buildings(s, 'infirmary') > 0);
      patient.sick = Math.max(0, patient.sick - (c.job === 'heal' || clinic ? 64 : 44) - (discovered(s, 'medicine') ? 30 : 0));
      Health.treat(patient,clinic);
      patient.hp = clamp(patient.hp + 15 + (hospital ? 12 : clinic ? 6 : 0) + (has(c, 'herbal') ? 16 : 0) +
        (discovered(s, 'clinics') ? 10 : 0));
      if (has(c, 'recoveryCare') && indoorTiles(s)[patient.pos]) recoveryCare(s, c, patient);
      if (patient !== c && patient.task?.healer === c.id) patient.task = null;
      changeBond(s, c, patient, 2);
      shareMedicine(s, c, patient, pos);
      Civ.remember(s,patient,(ailments[patient.ailment] ?? 'Болезнь') + ' · ' +
        (patient === c ? 'самолечение' : 'лечение · ' + c.name));
      note(s, `${patient.name} получает лекарство.`, 'good', 'people', { person: patient.id, companion: c.id });
    }
    const xp = job === 'build' ? (modular.includes(task.project) || task.project === 'dismantle' ? 1 : 3) :
      job === 'heal' || job === 'tame' ? 3 : 2;
    if (job !== 'sow') award(s, c, craft, xp);
    if (c.task === task) c.task = null;
    if (task.takeGame && !c.carry && !c.task && workPriority(c,'haul') && distance(c.pos,pos)<=1) {
      const key=meatKey(animal.kind);
      if (pileAt(s,pos,key)) haulWork(s,c,{job:'haul',pos,key});
    }
    // A volunteer is already standing at the harvest. Use the normal haul
    // reservation and capacity rules instead of making a second round trip.
    const bringHome = harvestedCrop && s.weather!=='cold' && c.pos===pos && cropNeedsSowing(tile) &&
      s.stock.food<campCrew(s).length*3 && c.energy>=32 && c.hp>=40 && !c.sick &&
      workPriority(c,'haul')<=2 && !guardingThreat(s) && !nearFire(s,pos) && !leisureDanger(s,pos);
    const urgentHarvest = (job === 'farm' || job === 'forage') && !task.manual &&
      (!s.stock.food && c.hunger>=48 || bringHome);
    if ((task.glean || task.emergencyGather || task.relief || urgentHarvest) && !c.carry && !c.task && workPriority(c,'haul')) {
      const food = s.piles.find(item => item.pos === pos && edibleCargo(item.key) && (!task.glean || item.key === harvestedCrop));
      if (food) {
        haulWork(s,c,{job:'haul',pos,key:food.key});
        if (task.glean && c.task?.job === 'deliver') {
          c.task.glean = true;
          c.task.gleanFrom = pos;
        }
        // Keep the trip to a nearby stockpile part of the relief mission.
        // Otherwise recovery cancels it even one step from the shelf.
        if (task.relief && c.task?.job === 'deliver' && c.task.path.length <= 3 &&
            c.task.path.every(cell=>!nearFire(s,cell) && !leisureDanger(s,cell))) c.task.relief = true;
      }
    } else if (harvestedCrop && s.weather === 'cold' && !task.manual && !c.task && !c.carry) carryWinterHarvest(s,c,pos,harvestedCrop);
    // Before the first cold night, a long round trip to bed can leave all
    // fields fallow for a day. Start one ordinary sowing job on the spot.
    if (job === 'farm' && !task.manual && !task.relief && !task.emergencyGather && !c.task && !c.carry &&
        c.pos === pos && tile.type === 'field' && tile.fieldZoneId !== undefined && cropNeedsSowing(tile) &&
        s.weather !== 'cold' && scheduledWeather(modeOf(s),day(s)+1) === 'cold' &&
        c.hp >= 40 && c.energy >= 32 && c.hunger < 48 && workPriority(c,'farm') && !nearFire(s,pos) &&
        !leisureDanger(s,pos) && !guardingThreat(s) &&
        s.stock.food + (s.piles.find(item=>item.pos===pos && edibleCargo(item.key))?.amount ?? 0) >= campCrew(s).length &&
        !tilePositions(s,'field').some(cell=>!cropNeedsSowing(s.tiles[cell]))) {
      c.task = {job:'sow',pos,path:[],work:0,winterSowing:true};
    } else if (harvestedCrop && s.weather!=='cold' && !task.manual && !c.task && !c.carry && c.pos===pos &&
        cropNeedsSowing(tile) && workPriority(c,'farm') && c.energy>=32 && c.hunger<28 &&
        !guardingThreat(s) && !nearFire(s,pos) && !leisureDanger(s,pos) && !sleepDue(s,c)) {
      c.task = {job:'sow',pos,path:[],work:0};
    }
  }
  const ferryParcels = { join: { jerky: 8, meds: 1 }, food: { jerky: 12 }, medicine: { meds: 2 } };
  const ferryIntroduction = 'Марфа может познакомить вас с одним или двумя участниками переправы. Вы узнаете, где стоят лагеря друг друга.';
  function ferryStatus(s) {
    const ferry = s.ferry;
    if (!ferry) return null;
    const joined = ferry.joinedAt !== undefined;
    const credit = joined && !ferry.creditUsed && ferry.creditEarnedAt !== undefined;
    const fee = s.mode === 'severe' ? 10 : s.mode === 'gentle' ? 6 : 8;
    const wood = credit ? 0 : fee;
    const shipment = ferry.shipment;
    const next = Math.max(0, (ferry.nextAt ?? 0) - s.tick);
    let reason = '';
    if (s.result) reason = 'Экспедиция завершена.';
    else if (s.threats.active) reason = 'Марфа пережидает угрозу.';
    else if (s.event && s.event !== 'ferry') reason = 'Сначала решите текущее событие.';
    else if (shipment) reason = 'Посылка уже в пути.';
    else if (next && !credit) reason = 'Переправа ещё готовится к следующему выходу.';
    else if (s.stock.wood < wood) reason = 'Нужно ' + wood + ' древесины.';
    const introduction = !joined && worldOf(s).colonyCount > 1 ? ferryIntroduction : '';
    return { joined, credit, wood, shipment, next, reason, parcels: ferryParcels, introduction, neighbor:ferry.neighbors?.join(' · ') };
  }
  function sendFerryParcel(s, kind) {
    const ferry = s.ferry, terms = ferryStatus(s);
    if (!terms || terms.reason || !Object.hasOwn(ferryParcels, kind) || terms.joined === (kind === 'join')) return false;
    const goods = ferryParcels[kind];
    const first = !terms.joined;
    if (first) ferry.joinedAt = s.tick;
    if (terms.credit) ferry.creditUsed = true;
    if (terms.wood) spendStock(s, 'wood', terms.wood);
    ferry.shipment = { due: s.tick + DAY, goods: { ...goods } };
    if (terms.introduction) ferry.shipment.introduce = true;
    note(s, (first ? 'Лагерь даёт Марфе древесину для ремонта причала.' : terms.credit ?
      'Марфа возвращает долг лагерю после нападения.' : 'Марфа принимает заказ на переправе.') +
      ' Через сутки ждут ' + T.supplies(goods) + '.', 'story', 'trails');
    return true;
  }
  // Both parties have paid for the landing and received a real shipment.
  // Only one introduction per first parcel. A third camp can still meet
  // one of the first pair. Nobody learns the whole list of ferry users.
  // Old contracts made without this agreement never reveal the camp.
  function meetAtFerry(s) {
    s.ferry.firstParcelAt = s.tick;
    const other = colonies(s).filter(g => g !== s && g.ferry?.firstParcelAt != null && (g.ferry.neighbors?.length ?? 0) < 2 &&
        !acquainted(s,g) && living(g).length)
      .sort((a,b) => distance(campPosition(s),campPosition(a)) - distance(campPosition(s),campPosition(b)))[0];
    if (!other) return;
    updateRelation(s,other,0,undefined,0);
    for (const [home,neighbor] of [[s,other],[other,s]]) {
      (home.ferry.neighbors ??= []).push(reliefCamp(neighbor));
      reliefNote(home,'Марфа познакомила нас с поселением «' + reliefCamp(neighbor) +
        '». Оба лагеря помогли с ремонтом причала. Теперь можно торговать и просить еды.','good','met');
    }
  }
  function deliverFerryParcel(s) {
    const ferry = s.ferry, shipment = ferry?.shipment;
    if (!shipment || shipment.due > s.tick || s.threats.active || !campCrew(s).length) return;
    const pos = campGround(s);
    for (const [key, count] of Object.entries(shipment.goods)) addPile(s, pos, key, count, true);
    delete ferry.shipment;
    ferry.nextAt = s.tick + DAY * 3;
    note(s, 'Посылка с переправы у лагеря · ' + T.supplies(shipment.goods) + '. Нужна переноска.', 'good', 'trails', { panel: 'ferry' });
    if (shipment.introduce) meetAtFerry(s);
  }
  const stationContracts = {
    ridge: { name: 'Арсен с Верхней тропы', faction: 0, landmark: 'highpass', request: 'Нужны припасы, которые выдержат дорогу.',
      goods: [{ label: 'Зерно, корнеплоды или сушёное мясо', amount: 8, keys: ['grain', 'roots', 'jerky'] }] },
    quarry: { name: 'Лада с Каменной гряды', faction: 2, landmark: 'pinefen', request: 'На гряде чинят навес и перевязывают раненых.',
      goods: [{ label: 'Древесина', amount: 4, keys: ['wood'] }, { label: 'Лекарства', amount: 2, keys: ['meds'] }] }
  };
  const stationTarget = 3;
  const stationEnabled = s => s.mapVersion >= 2 && s.scenario === 'pioneers';
  const stationTravelers = s => [s.roadStation?.promise?.courier, s.roadStation?.returning].filter(Boolean);
  function stationCourier(s, kind) {
    const { name, faction, landmark } = stationContracts[kind];
    const group = s.valley?.groups.find(other => other.id === faction && !other.disbanded);
    const site = group?.pos ?? s.frontierSites?.[landmark] ?? campGround(s);
    const origin = standable(s.tiles[site], s.tiles) ? site : neighbors(site).find(cell => standable(s.tiles[cell], s.tiles)) ?? campGround(s);
    const person = colonist(s.seed, kind === 'ridge' ? 951 : 952, origin);
    return { ...person, name, origin, faction: group?.id };
  }
  function travelDeadline(s, path) {
    return s.tick + Math.max(DAY * 5, (path?.length ?? 0) * 4 + DAY);
  }
  function walkVisitor(s, courier, destination, trip = courier) {
    if (destination === undefined) { trip.blocked = true; return false; }
    if (courier.pos === destination) return true;
    if (trip.destination !== destination || !passable(s.tiles[trip.path?.[0]]) || distance(courier.pos, trip.path[0]) !== 1) {
      trip.destination = destination;
      const triesAgain = !trip.blocked || s.tick % 4 === 0;
      if (!triesAgain) return false;
      trip.path = findPath(s, courier.pos, destination);
      trip.blocked = !trip.path;
    }
    if (!trip.path?.length) return false;
    walkSteps(s, courier, trip.path);
    courier.facing = settlerFacing(courier);
    return courier.pos === destination;
  }
  function stationWarehouses(s) {
    if (!stationEnabled(s)) return [];
    const indoors = indoorTiles(s);
    const covered = [...stockpilePositions(s)].filter(pos => indoors[pos] && storageCell(s.tiles[pos]) &&
      s.tiles[pos].stockpileId !== undefined);
    if (!covered.length) return [];
    const reach = paths(s, campPosition(s), -1, undefined, navigationGrid(s, !largeMap));
    const warehouses = new Map();
    for (const pos of covered) {
      if (reach[pos] < 0) continue;
      const id = s.tiles[pos].stockpileId;
      const warehouse = warehouses.get(id) ?? { id, pos, cells: [], name: s.stockpileNames?.[id] || 'Склад ' + id };
      warehouse.cells.push(pos);
      warehouses.set(id, warehouse);
    }
    return [...warehouses.values()].sort((a, b) => a.id - b.id);
  }
  function stationStock(s, warehouse, contract) {
    const cells = new Set(warehouse?.cells);
    return contract.goods.map(good => {
      const stacks = s.stacks.filter(item => cells.has(item.pos) && good.keys.includes(item.key)).map(item => ({
        item, available: Math.max(0, item.amount - inputReserved(s, item, true))
      }));
      const available = stacks.reduce((sum, item) => sum + item.available, 0);
      return { label: good.label, amount: good.amount, available, stacks };
    });
  }
  function stationSetupReason(s) {
    if (s.result || !stationEnabled(s)) return 'Здесь дорожную станцию открыть нельзя.';
    if (day(s) <= WINTER_DAYS) return 'Станция откроется после первой оттепели.';
    if (s.ferry?.joinedAt === undefined) return 'Сначала договоритесь с Марфой о переправе.';
    return '';
  }
  function assignStation(s, warehouseId) {
    if (stationSetupReason(s) || s.roadStation?.warehouse === warehouseId ||
        !stationWarehouses(s).some(warehouse => warehouse.id === warehouseId)) return false;
    const station = s.roadStation ??= { receipts: { ridge: 0, quarry: 0 }, missed: 0, next: 'ridge', readyAt: s.tick };
    station.warehouse = warehouseId;
    note(s, 'Марфа передала соседям, где лагерь принимает гонцов.', 'story', 'trails');
    return true;
  }
  function stationStatus(s) {
    if (!stationEnabled(s)) return null;
    const station = s.roadStation;
    const warehouse = station && stationWarehouses(s).find(entry => entry.id === station.warehouse);
    const promise = station?.promise;
    const kind = promise?.kind ?? station?.next ?? 'ridge';
    const contract = stationContracts[kind];
    const goods = stationStock(s, warehouse, contract);
    const foodNeeded = (kind === 'ridge' ? contract.goods[0].amount : 0) + living(s).length * 4;
    let handling = '';
    if (!warehouse) handling = 'Нужен доступный склад под крышей.';
    else if (goods.some(good => good.available < good.amount)) handling = 'На складе станции не хватает припасов.';
    else if (kind === 'ridge' && foodOutlook(s).foodReserve < foodNeeded) handling = 'Оставьте лагерю еду на одни морозные сутки.';
    else if (kind === 'quarry' && s.stock.meds < 3) handling = 'Оставьте лагерю хотя бы одно лекарство.';
    else if (!campCrew(s).some(c => !c.casualty && !c.drafted && !isRecovering(c) && c.hp >= 27 && c.task?.job !== 'guard' &&
        workPriority(c, 'haul'))) handling = 'Нужен переносчик, свободный от обороны и восстановления.';
    const setup = stationSetupReason(s);
    const waiting = Math.max(0, (station?.readyAt ?? s.tick) - s.tick);
    const receipts = station?.receipts ?? { ridge: 0, quarry: 0 };
    const delivered = receipts.ridge + receipts.quarry;
    const open = !!station && !setup && !!warehouse && !promise && !waiting && !s.threats.active && !s.event;
    const finishReason = s.result ? 'Экспедиция завершена.' : !warehouse ? 'Восстановите крытый склад станции.' :
      s.threats.active ? 'Дождитесь конца нападения.' : s.trails?.active ? 'Дождитесь возвращения из похода.' :
        s.event ? 'Сначала решите текущее событие.' : promise ? 'Сначала исполните текущее обещание.' : '';
    return { setup, started: !!station, warehouse, promise, contract, goods, handling, waiting, open, receipts, delivered,
      missed: station?.missed ?? 0, winterDelivery: station?.winterDelivery, completedAt: station?.completedAt,
      courier: promise?.courier ?? station?.returning, lastContact: station?.contacts?.[kind], target: stationTarget, finishReason };
  }
  function nextStationOffer(s, station, kind, delay) {
    station.next = kind === 'ridge' ? 'quarry' : 'ridge';
    station.readyAt = s.tick + delay;
  }
  function answerStation(s, accept) {
    if (typeof accept !== 'boolean' || !stationStatus(s)?.open) return false;
    const station = s.roadStation, kind = station.next;
    const name = stationContracts[kind].name;
    if (accept) {
      station.promise = { kind, pickup: s.tick + DAY / 4, due: s.tick + DAY * 2, courier: stationCourier(s, kind) };
      note(s, name + ' ждёт обещанные припасы на дорожной станции.', 'story', 'trails', { panel: 'station' });
    } else {
      (station.contacts ??= {})[kind] = 'declined';
      nextStationOffer(s, station, kind, DAY * 2);
      note(s, name + ' ищет припасы в другом лагере.', 'story', 'trails', { panel: 'station' });
    }
    return true;
  }
  function updateStation(s) {
    const station = s.roadStation, promise = station?.promise;
    if (!station || !living(s).length) return;
    const returning = station.returning;
    if (s.threats.active) {
      if (promise) {
        if (s.tick <= promise.pickup) promise.pickup++;
        promise.due++;
      }
      return;
    }
    if (returning) {
      if (walkVisitor(s, returning, returning.origin)) {
        const group = s.valley?.groups.find(other => other.id === returning.faction && !other.disbanded);
        if (group && returning.goods) {
          group.food += returning.goods.food ?? 0;
          group.wood += returning.goods.wood ?? 0;
          group.meds = (group.meds ?? 0) + (returning.goods.meds ?? 0);
          group.lastNews = 'Караван привёз припасы с дорожной станции.';
        }
        delete station.returning;
      }
    }
    if (!promise) return;
    const courier = promise.courier ??= stationCourier(s, promise.kind);
    const status = stationStatus(s);
    const arrived = walkVisitor(s, courier, status.warehouse?.pos);
    if (arrived && s.tick < promise.pickup) return;
    const waiting = !arrived || status.handling;
    if (waiting && s.tick < promise.due) return;
    delete station.promise;
    station.returning = courier;
    const group = s.valley?.groups.find(other => other.id === courier.faction && !other.disbanded);
    if (waiting) {
      (station.contacts ??= {})[promise.kind] = 'missed';
      station.missed++;
      if (group) group.reputation = clamp(group.reputation - 12, -100, 100);
      nextStationOffer(s, station, promise.kind, DAY * 4);
      note(s, status.contract.name + ' ушёл с дорожной станции без обещанных припасов.', 'bad', 'trails', { panel: 'station' });
      return;
    }
    (station.contacts ??= {})[promise.kind] = 'fulfilled';
    if (group) {
      group.met = true;
      group.reputation = clamp(group.reputation + 12, -100, 100);
    }
    courier.goods = promise.kind === 'ridge' ? { food: 8 } : { wood: 4, meds: 2 };
    for (const good of status.goods) {
      let remaining = good.amount;
      for (const { item, available } of good.stacks) {
        remaining -= withdrawCargo(s, s.stacks, item, Math.min(available, remaining));
        if (!remaining) break;
      }
    }
    station.receipts[promise.kind]++;
    if (day(s) > SEASON_CYCLE && seasonDay(day(s)) <= WINTER_DAYS) station.winterDelivery ??= s.tick;
    nextStationOffer(s, station, promise.kind, DAY * 2);
    note(s, 'Дорожная станция передала припасы. ' + status.contract.name + ' продолжает путь.', 'good', 'trails', { panel: 'station' });
    const { ridge, quarry } = station.receipts;
    if (station.completedAt === undefined && ridge && quarry && ridge + quarry >= stationTarget && station.winterDelivery !== undefined) {
      station.completedAt = s.tick;
      note(s, 'Соседи рассчитывают на дорожную станцию и зимой. Путь через долину открыт.', 'good', 'trails', { panel: 'station' });
    }
  }
  function finishStation(s, meta) {
    if (s.roadStation?.completedAt === undefined || !living(s).length || stationStatus(s)?.finishReason) return false;
    return finishWithEnding(s, meta, 'station');
  }
  function rememberDeed(s, deed) {
    const list = (s.incidents.followups ??= []);
    if (list.some(entry => entry.deed === deed.deed && (entry.patient ?? entry.pos) === (deed.patient ?? deed.pos))) return;
    list.push({ ...deed, after: s.tick + DAY, until: s.tick + 7 * DAY });
    if (list.length > 6) list.shift();
  }
  function beginDeedFollowup(s, clock, group) {
    if (!clock.followups?.length) return false;
    const people = living(s), present = new Set(group.filter(c => !c.casualty).map(c => c.id));
    clock.followups = clock.followups.filter(entry => entry.until >= s.tick && people.some(c => c.id === entry.actor) &&
      (entry.deed === 'rescue' ? people.some(c => c.id === entry.patient) : s.tiles[entry.pos]?.type === 'bridge'));
    const index = clock.followups.findIndex(entry => entry.after <= s.tick && present.has(entry.actor) &&
      (entry.deed !== 'rescue' || present.has(entry.patient)));
    if (index < 0) return false;
    const [entry] = clock.followups.splice(index, 1);
    s.event = 'deed';
    clock.active = { kind: 'deed', ...entry };
    clock.last = s.event;
    clock.lastAt = s.tick;
    clock.next = s.tick + DAY;
    return true;
  }
  function describeDeed(s) {
    const entry = incidentDetails(s);
    const actor = living(s).find(c => c.id === entry.actor);
    const patient = living(s).find(c => c.id === entry.patient);
    if (!actor || entry.deed === 'rescue' && !patient) return { title: 'Несостоявшаяся встреча', text: 'Участники встречи разошлись.',
      options: [{ name: 'Вернуться к лагерю', disabled: true }, { name: 'Закрыть' }] };
    if (patient) return { title: 'После спасения', people: [actor, patient],
      text: patient.name + ' помнит, как удалось добраться до укрытия. ' + actor.name + ' предлагает разобрать спасение вместе.', options: [
        { name: 'Разобрать первую помощь', detail: 'Спасатель получает 8 опыта медицины, спасённый получает 4' },
        { name: 'Поговорить после смены', detail: 'Обоим возвращаются силы, отношения становятся теплее' }
      ] };
    return { title: 'Снова через реку', people: [actor], text: 'После ремонта у мостков снова остановился торговый обоз. ' + actor.name + ' встречает купцов.',
      options: [{ name: 'Помочь обозу переправиться', detail: '4 зерна у мостков · 4 опыта строительства · 6 сил на дорогу' },
        { name: 'Устроить отдых у переправы', detail: 'По 6 настроения всем в лагере' }] };
  }
  function resolveDeed(s, data, choice) {
    const actor = living(s).find(c => c.id === data.actor), patient = living(s).find(c => c.id === data.patient);
    if (!actor || data.deed === 'rescue' && !patient) return choice === 1;
    if (patient) {
      if (choice === 0) {
        award(s, actor, 'heal', 8);
        award(s, patient, 'heal', 4);
        changeBond(s, actor, patient, 2);
        note(s, actor.name + ' передаёт опыт первой помощи. ' + patient.name + ' помогает разобрать спасение.', 'good', 'people', { person: patient.id, companion: actor.id });
      } else {
        for (const person of [actor, patient]) {
          person.energy = clamp(person.energy + 14);
          person.mood = clamp(person.mood + 6);
        }
        changeBond(s, actor, patient, 4);
        note(s, patient.name + ' благодарит за спасение. ' + actor.name + ' остаётся поговорить после смены.', 'good', 'people', { person: patient.id, companion: actor.id });
      }
    } else if (choice === 0) {
      award(s, actor, 'build', 4);
      actor.energy = clamp(actor.energy - 6);
      addPile(s, data.pos, 'grain', 4, true);
      note(s, actor.name + ' проводит обоз по открытой переправе. У мостков оставили зерно.', 'good', 'trails', { person: actor.id, pos: data.pos });
    } else {
      for (const person of campCrew(s)) person.mood = clamp(person.mood + 6);
      note(s, 'Поселенцы устраивают передышку у переправы. ' + actor.name + ' показывает, как восстановили мостки.', 'good', 'people', { person: actor.id, pos: data.pos });
    }
    return true;
  }
  function rollIncident(s, traveling) {
    const clock = s.incidents;
    const threat = s.threats;
    if (s.signal && s.tick < s.signal.due + DAY / 2) clock.next = Math.max(clock.next, s.signal.due + DAY / 2);
    // Keep an ordinary encounter from interrupting a warning, attack, or retreat.
    if (threat.active) return;
    if (threat.incidentsResumeAt > clock.next) clock.next = threat.incidentsResumeAt;
    if (s.tick < clock.next) return;
    if (s.event || traveling) {
      clock.next = s.tick + DAY / 2;
      return;
    }
    const group = campCrew(s);
    if (!group.length) return;
    if (!s.ferry && s.scenario === 'pioneers' && s.mapVersion >= 2 && threat.report) {
      s.ferry = { offeredAt: s.tick };
      s.event = 'ferry';
      clock.last = s.event;
      clock.lastAt = s.tick;
      clock.next = s.tick + rollInt(clock, DAY, DAY * 3);
      return;
    }
    if (beginDeedFollowup(s, clock, group)) return;
    const shortOnFood = s.stock.food < group.length * 4;
    const wetWeather = rainy(s) || s.weather === 'fog';
    const strained = group.some(c => c.mood < 60 || c.hunger >= 36);
    const indoors = s.weather === 'cold' ? indoorTiles(s) : null;
    const legacy = indoors && legacyBeds(s);
    const exposed = indoors ? group.filter((c, index) => !c.sick && !indoors[c.pos] && !legacyShelter(s, c, index, legacy)) : [];
    const healthy = group.filter(c => !c.sick);
    const visitors = [3, 4].filter(id => !s.colonists.some(c => c.id === id));
    const crossing = rainy(s) && !buildings(s, 'wreck') ? [...tilePositions(s, 'bridge')] : [];
    const roof = wetWeather ? [...tilePositions(s, 'hut')] : [];
    const weights = {
      traveler: !clock.visitorSeen && visitors.length && Generations.places(s) < populationLimit ? shortOnFood ? 2 : 6 : 0,
      cache: shortOnFood ? 7 : 4,
      merchant: s.stock.wood >= 6 ? s.stock.meds < 3 ? 5 : 3 : 0,
      story: group.length >= 2 ? strained || shortOnFood ? 7 : 5 : 0,
      flood: crossing.length ? s.mode === 'severe' ? 5 : 3 : 0,
      gale: roof.length ? 4 : 0,
      illness: healthy.length === group.length ? exposed.length ? 6 : wetWeather || strained ? 4 : 1 : 0
    };
    const eligible = Object.keys(weights).filter(kind => weights[kind] > 0);
    const fresh = eligible.filter(kind => kind !== clock.last);
    const pool = fresh.length ? fresh : eligible;
    const kind = pool[weightedIndex(clock, pool, event => weights[event])];
    clock.last = kind;
    clock.lastAt = s.tick;
    clock.next = s.tick + rollInt(clock, DAY, DAY * 3);
    if (kind === 'illness') {
      const frost = exposed.length > 0;
      const patient = sample(clock, frost ? exposed : healthy);
      patient.sick = frost ? rollInt(clock, 36, 52) : rollInt(clock, 48, 68);
      patient.ailment = frost ? 'frost' : 'fever';
      note(s, frost ? `${patient.name} получает обморожение, оставшись без укрытия.` :
        `${patient.name} заболевает болотной лихорадкой.`, 'bad', 'people', { person: patient.id });
      return;
    }
    if (kind === 'story') {
      beginStory(s, group, clock);
      return;
    }
    const data = { kind };
    if (kind === 'traveler') {
      data.visitor = sample(clock, visitors);
      data.meds = rollInt(clock, 1, 3);
    } else if (kind === 'flood') {
      data.target = sample(clock, crossing);
      data.wood = rollInt(clock, 6, 9);
    } else if (kind === 'gale') {
      data.target = sample(clock, roof);
      data.wood = rollInt(clock, 4, 7);
    } else if (kind === 'merchant') {
      const goods = s.stock.meds < 2 ? 'meds' : sample(clock, ['meds', 'food']);
      data.wood = rollInt(clock, 6, Math.min(11, s.stock.wood));
      data.stock = goods === 'meds' ? { meds: rollInt(clock, 1, 4) } : { food: rollInt(clock, 7, 14) };
    } else {
      const goods = shortOnFood ? 'food' : sample(clock, ['food', 'food', 'wood', 'meds']);
      data.stock = goods === 'meds' ? { meds: rollInt(clock, 2, 4) } : { [goods]: rollInt(clock, 7, 13) };
      data.effort = rollInt(clock, 8, 14);
    }
    s.event = kind;
    clock.active = data;
  }
  function incidentDetails(s) {
    const active = s.incidents?.active;
    if (active && active.kind === s.event) return active;
    // Older saves store just the event name. Keep their original terms until resolved.
    if (s.event === 'traveler') return { visitor: 3, meds: 2 };
    if (s.event === 'flood') return { wood: 8, target: s.tiles.findIndex(tile => tile.type === 'bridge') };
    if (s.event === 'gale') return { wood: 6, target: s.tiles.findIndex(tile => tile.type === 'hut') };
    if (s.event === 'merchant') return { wood: 10, stock: { meds: 2 } };
    if (s.event === 'cache') return { stock: { food: 8 }, effort: 12 };
    return {};
  }
  function describeIncident(s) {
    if (s.event === 'deed') return describeDeed(s);
    if (s.event === 'ferry') {
      const terms = ferryStatus(s);
      return { title: 'Договор с переправой', text: 'После нападения лодочница Марфа пришла проверить тропу. ' +
        'Ей нужны доски для причала. За помощь Марфа привезёт первую посылку и откроет обмен с лагерем.' +
        (terms.introduction ? ' ' + terms.introduction : ''), options: [
        { name: 'Послать древесину', detail: terms.wood + ' древесины · через сутки ' + T.supplies(terms.parcels.join), disabled: !!terms.reason },
        { name: 'Отложить договор', detail: 'Можно вернуться к договору через двое суток' }
      ] };
    }
    const { wood, visitor, meds, stock, effort } = incidentDetails(s);
    const disabled = wood !== undefined && s.stock.wood < wood;
    switch (s.event) {
      case 'traveler': {
        const [name, job, , , bio] = people[visitor];
        return { title: 'Путник на переправе', text: bio, options: [
          { name: name === 'Савва' ? 'Принять Савву' : 'Принять Раду', detail: jobs[job] + ' присоединится к лагерю',
            disabled: s.colonists.some(c => c.id === visitor) },
          { name: 'Принять припасы', detail: T.supplies({ meds }) }
        ] };
      }
      case 'flood': return { title: 'Река поднимается', text: 'После дождя вода уже у склада и мостков.', options: [
        { name: 'Укрепить склад и мостки', detail: wood + ' древесины', disabled },
        { name: 'Переждать половодье', detail: 'До ' + floodLoss(s) + ' пищи и повреждение переправы' }
      ] };
      case 'gale': return { title: 'Ветер с перевала', text: 'Первый порыв раскачивает крыши. Можно укрепить настил.', options: [
        { name: 'Укрепить крыши', detail: wood + ' древесины', disabled },
        { name: 'Сберечь древесину', detail: 'Одна хижина потеряет место для сна' }
      ] };
      case 'merchant': return { title: 'Меняла в лагере', text: 'Путник предлагает обменять припасы на древесину.', options: [
        { name: 'Отдать ' + wood + ' древесины', detail: 'Получить ' + T.supplies(stock), disabled },
        { name: 'Оставить древесину' }
      ] };
      case 'cache': return { title: 'Тропа за перевалом', text: 'На тропе нашли оставленные припасы. Поиски займут силы.', options: [
        { name: 'Искать припасы', detail: '+' + T.supplies(stock) + ' · −' + effort + ' сил у поселенцев в лагере' },
        { name: 'Остаться в лагере', detail: '+10 настроения у поселенцев в лагере' }
      ] };
      default: return null;
    }
  }
  function chooseEvent(s, choice) {
    if (!s.event || ![0, 1].includes(choice)) return false;
    prepareIncidents(s);
    const data = incidentDetails(s);
    if (choice === 0 && data.wood !== undefined && s.stock.wood < data.wood) return false;
    if (s.event === 'journey') {
      if (!resolveJourney(s, choice)) return false;
    } else if (s.event === 'deed') {
      if (!resolveDeed(s, data, choice)) return false;
    } else if (s.event === 'story') {
      if (!resolveStory(s, choice)) return false;
    } else if (s.event === 'ferry') {
      if (choice === 0) {
        if (!sendFerryParcel(s, 'join')) return false;
      } else {
        s.ferry.nextAt = s.tick + DAY * 2;
        note(s, 'Марфа возвращается на переправу. К разговору можно вернуться через двое суток.', 'story', 'trails');
      }
    } else if (s.event === 'traveler') {
      const [name] = people[data.visitor];
      if (choice === 0) {
        if (s.colonists.some(c => c.id === data.visitor) || Generations.places(s) >= populationLimit) return false;
        const visitor = colonist(s.seed, data.visitor, campGround(s));
        if (s.world) visitor.id = s.world.valley.nextId++;
        s.colonists.push(visitor);
        note(s, name + ' присоединяется к лагерю.', 'good', 'people');
      } else {
        s.stock.meds += data.meds;
        note(s, 'Путник продолжает путь. Лагерь получает ' + T.supplies({ meds: data.meds }) + '.', 'good', 'people');
      }
      s.incidents.visitorSeen = true;
    } else if (s.event === 'flood') {
      if (choice === 0) {
        spendStock(s, 'wood', data.wood);
        const builder = campCrew(s).filter(c => !c.casualty && workPriority(c, 'build'))
          .sort((a, b) => b.skills.build.level - a.skills.build.level || workPriority(a, 'build') - workPriority(b, 'build'))[0];
        if (builder && s.tiles[data.target]?.type === 'bridge') rememberDeed(s, { deed: 'bridge', actor: builder.id, pos: data.target });
        note(s, 'Лагерь укрепил склад и мостки перед разливом.');
      } else {
        const loss = Math.min(s.stock.food, floodLoss(s));
        spendStock(s, 'food', loss);
        note(s, loss ? 'Вода унесла припасы: ' + loss + ' пищи.' : 'Вода ушла. Потерь припасов нет.', loss ? 'bad' : 'story');
        if (s.tiles[data.target]?.type === 'bridge') {
          changeTile(s, data.target, 'wreck');
          note(s, 'Половодье размыло мостки. Переправу можно восстановить.', 'bad');
        }
      }
    } else if (s.event === 'merchant') {
      if (choice === 0) {
        spendStock(s, 'wood', data.wood);
        for (const [key, amount] of Object.entries(data.stock)) s.stock[key] += amount;
        note(s, 'Торговля принесла припасы · ' + T.supplies(data.stock) + '.', 'good');
      } else note(s, 'Меняла ушёл по тропе. Древесину оставили в запасе.');
    } else if (s.event === 'gale') {
      if (choice === 0) {
        spendStock(s, 'wood', data.wood);
        note(s, 'Поселенцы укрепили крыши до первого порыва.');
      } else {
        if (s.tiles[data.target]?.type === 'hut') {
          changeTile(s, data.target, 'damagedHut');
          note(s, 'Ветер сорвал часть крыши. В хижине осталось одно сухое место.', 'bad');
        }
      }
    } else if (s.event === 'cache') {
      if (choice === 0) {
        for (const [key, amount] of Object.entries(data.stock)) s.stock[key] += amount;
        for (const c of campCrew(s)) c.energy = clamp(c.energy - data.effort);
        note(s, 'В старом тайнике нашли припасы · ' + T.supplies(data.stock) + '.', 'good');
      } else {
        for (const c of campCrew(s)) c.mood = clamp(c.mood + 10);
        note(s, 'Тихий день в лагере вернул бодрость.', 'good');
      }
    } else return false;
    delete s.incidents.active;
    s.event = null;
    return true;
  }
  const timberFireTiles = new Set(['tree', 'stump', 'wildHerbs', 'reeds', 'hut', 'wall', 'door', 'fence', 'fenceGate', 'barricade']);
  const fireAt = (s, pos) => s.fires?.find(fire => fire.pos === pos);
  const fireFuel = tile => tile && !linkedPart(tile) &&
    (timberFireTiles.has(tile.type) || crops.includes(tile.type) || berryBush(tile));
  const canBurn = (s, pos) => fireFuel(s.tiles[pos]) && !fireAt(s, pos);
  const fireWork = 2;
  const fireProtectedJobs = new Set([...rescueProtectedJobs, 'hide']);
  const fireWater = (s, person, pos) => has(person, 'waterBarrel') && (rainy(s) ||
    neighbors(pos).some(cell => ['water', 'pond', 'fishing'].includes(s.tiles[cell].type)));
  function canFightFire(s, person) {
    if (person.task?.manual && person.task.job === 'firefight') return controllable(s,person);
    return !committed(person) && !person.dead && !person.casualty && !person.drafted && !person.defense && person.task?.job !== 'engage' &&
      person.patrol === undefined && !journeyOf(s, person) && !isRecovering(person) &&
      person.hp >= 36 && person.energy >= 16 && person.hunger < 48 && workPriority(person, 'firefight') > 0;
  }
  function fireStatus(s, pos) {
    const fire = fireAt(s, pos);
    if (!fire) return null;
    const worker = campCrew(s).find(person => person.task?.job === 'firefight' && person.task.pos === pos && canFightFire(s, person));
    return { worker: worker?.name, working: !!worker && distance(worker.pos, pos) === 1,
      progress: fire.work ?? 0, required: fireWork, urgent: !!fire.urgent };
  }
  function prioritizeFire(s, pos) {
    const fire = fireAt(s, pos);
    if (s.result || !fire || fire.urgent) return false;
    fire.urgent = true;
    return true;
  }
  function fireHazards(s) {
    return new Set([...rescueHazards(s), ...s.fires.map(fire => fire.pos)]);
  }
  function assignFirefighters(s, crew) {
    if (!s.fires?.length) return;
    const unsafe = fireHazards(s);
    const assigned = new Set(), available = [];
    for (const person of crew) {
      if (person.task?.job === 'firefight') {
        const { pos, path } = person.task;
        if (canFightFire(s, person) && fireAt(s, pos) && !assigned.has(pos) && !unsafe.has(person.pos) &&
            (path.length ? !unsafe.has(path[0]) && passable(s.tiles[path[0]]) : distance(person.pos, pos) === 1)) {
          assigned.add(pos);
          continue;
        }
        person.task = null;
      }
      if (canFightFire(s, person) && !unsafe.has(person.pos) && !fireProtectedJobs.has(person.task?.job)) {
        available.push(person);
      }
    }
    const fires = s.fires.filter(fire => !assigned.has(fire.pos))
      .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || (a.spreadAt ?? a.until) - (b.spreadAt ?? b.until));
    const fields = new Map(), range = Math.max(0, ...fires.map(fire => fire.until - s.tick - 1));
    for (const fire of fires) {
      if (!available.length) break;
      const approaches = neighbors(fire.pos).filter(pos => !unsafe.has(pos) && standable(s.tiles[pos], s.tiles));
      let best;
      for (const person of available) {
        const timeLeft = fire.until - s.tick;
        const workLeft = fireWork - (fire.work ?? 0), pace = skillPace(person, 'firefight');
        const budget = pos => timeLeft - (fireWater(s, person, pos) ? 1 : Math.ceil(workLeft / pace));
        const feasible = approaches.filter(pos => distance(person.pos, pos) <= budget(pos));
        if (!feasible.length) continue;
        if (!fields.has(person)) fields.set(person, paths(s, person.pos, unsafe, undefined, undefined, range));
        const field = fields.get(person), end = routeEnd(field, fire.pos, feasible.filter(pos => field.steps[pos] <= budget(pos)));
        if (end === undefined) continue;
        const priority = workPriority(person, 'firefight'), steps = field.steps[end];
        if (!best || priority < best.priority || priority === best.priority && steps < best.steps) {
          best = { person, field, end, priority, steps };
        }
      }
      if (!best) continue;
      const { person, field, end } = best;
      dropCarried(s, person);
      person.task = { job: 'firefight', pos: fire.pos, path: route(field, person.pos, end, false) };
      available.splice(available.indexOf(person), 1);
    }
  }
  function firefightWork(s, person, task) {
    const fire = fireAt(s, task.pos);
    if (!fire || !canFightFire(s, person)) { person.task = null; return; }
    const unsafe = fireHazards(s);
    if (unsafe.has(person.pos) || (task.path.length ?
      unsafe.has(task.path[0]) || !passable(s.tiles[task.path[0]]) : distance(person.pos, fire.pos) !== 1)) {
      person.task = null;
      return;
    }
    if (task.path.length) {
      walkSteps(s, person, task.path, pos => passable(s.tiles[pos]) && !unsafe.has(pos));
      return;
    }
    workThisTick.get(s).push({ actor: person.id, origin: person.pos, pos: fire.pos, job: 'firefight', type: s.tiles[fire.pos].type });
    const bucket = fireWater(s, person, person.pos);
    const pace = skillPace(person, 'firefight') * tempo(s, 'firefight') * (skillRhythm(s, person, 'firefight') ? 2 : 1);
    person.energy = clamp(person.energy - skillEase(person, 'firefight'));
    const progress = (fire.work ?? 0) + (bucket ? fireWork : pace);
    if (progress < fireWork) {
      const delay = !fire.work && fire.spreadAt > s.tick && has(person, 'wetLine');
      const next = delay ? { ...fire, work: progress, spreadAt: fire.spreadAt + perkValue(person, 'wetLine') } : { ...fire, work: progress };
      s.fires = s.fires.map(entry => entry === fire ? next : entry);
      if (delay) perkEffect(s, person, 'wetLine', fire.pos, 'irrigate', 'Мокрая полоса!');
      return;
    }
    const next = has(person, 'waterRelay') && s.fires.find(entry => distance(entry.pos, fire.pos) === 1);
    s.fires = s.fires.filter(entry => entry !== fire && entry !== next);
    person.task = null;
    award(s, person, 'firefight', next ? 9 : 7);
    perkEffect(s, person, bucket ? 'waterBarrel' : null, fire.pos, 'irrigate', bucket ? 'Один ковш!' : null);
    if (next) perkEffect(s, person, 'waterRelay', next.pos, 'irrigate', 'Цепочка вёдер!');
    note(s, `${person.name} завершает тушение пожара.`, 'good', 'camp', { person: person.id, pos: task.pos });
  }
  function burnTile(s, pos) {
    const tile = s.tiles[pos];
    const type = tile.type;
    if (tile.order) setOrder(s, pos, null);
    if (crops.includes(type)) clearCrop(tile);
    else if (type === 'tree') {
      changeTile(s, pos, 'stump');
      tile.regrow = s.tick + 140;
    } else if (type === 'hut') {
      changeTile(s, pos, 'damagedHut');
    } else if (timberFireTiles.has(type) || berryBush(tile)) {
      tile.variant = 0;
      changeTile(s, pos, tile.foundation ?? 'grass');
      delete tile.foundation;
      delete tile.builtCost;
      delete tile.rotation;
    }
    tile.scorchedUntil = s.tick + DAY * 2;
  }
  function strikeLightning(s) {
    const camp = campPosition(s), x = camp % W, y = Math.floor(camp / W);
    const candidates = [], ground = [];
    for (let dy = -6; dy <= 6; dy++) for (let dx = -5; dx <= 5; dx++) {
      if (Math.abs(dx) + Math.abs(dy) < 2 || x + dx < 0 || x + dx >= W || y + dy < 0 || y + dy >= H) continue;
      const pos = at(x + dx, y + dy);
      if (canBurn(s, pos)) candidates.push(pos);
      else if (bareGround(s.tiles[pos])) ground.push(pos);
    }
    const sites = candidates.length ? candidates : ground;
    if (!sites.length) return;
    const pos = sites[(Math.imul(s.seed ^ s.tick, 1640531527) >>> 0) % sites.length];
    effect(s, pos, 'lightning', null);
    if (!candidates.length) return;
    s.fires = [...(s.fires ?? []), { pos, until: s.tick + 20, spreadAt: s.tick + 8 }];
    note(s, 'Молния вызвала пожар! Откройте сводку погоды, чтобы найти огонь.', 'bad', 'camp', { pos });
  }
  function updateFires(s) {
    if (s.fires?.length) {
      const spreading = [];
      const surviving = s.fires.filter(fire => {
        if (!fireFuel(s.tiles[fire.pos])) return false;
        if (s.tick >= fire.until) {
          burnTile(colonies(s).find(g => colonyId(g) === ownerOf(s, fire.pos)) ?? s, fire.pos);
          return false;
        }
        if (s.tick === fire.spreadAt) spreading.push(fire);
        return true;
      });
      if (surviving.length !== s.fires.length) s.fires = surviving;
      for (const fire of spreading) {
        const next = neighbors(fire.pos).find(pos => canBurn(s, pos));
        if (next !== undefined) s.fires = [...s.fires, { pos: next, until: s.tick + 14 }];
      }
    }
    if (s.weather === 'storm' && [12, 32].includes(s.tick % DAY)) for (const seat of colonies(s)) strikeLightning(seat);
  }
  function canJoinFerry(s) {
    if (!s.ferry || s.ferry.joinedAt != null || worldOf(s).colonyCount <= 1) return false;
    const {wood,reason} = ferryStatus(s);
    return !reason && freeStock(s,'wood') >= wood + 6;
  }
  function autoEvent(s) {
    const accept = s.event === 'cache' || s.event === 'flood' || s.event === 'gale' ||
      (s.event === 'ferry' && canJoinFerry(s)) ||
      (s.event === 'traveler' && foodOutlook(s).foodDays >= 1.5) ||
      (s.event === 'merchant' && s.stock.meds < 2 && s.stock.wood >= 16) ||
      (s.event === 'journey' && s.trails.active?.site === 'ridge');
    return accept ? chooseEvent(s, 0) || chooseEvent(s, 1) : chooseEvent(s, 1) || chooseEvent(s, 0);
  }
  const issue = (s, order) => colonyCommand(worldOf(s), colonyId(s), order);
  const placeForBot = (s, cells, type, rotation) => issue(s, { kind: 'place', cells, type, rotation });
  const plannedStationGround = (s, cell) => stationGround(s, cell) && !linkedPart(s.tiles[cell]) &&
    (!blueprint(s.tiles[cell]) || buildLayer(blueprint(s.tiles[cell])) || blueprint(s.tiles[cell]) === 'field');
  // Keep the worker's side of both finished and planned stations free.
  function stationAccess(s) {
    const keep = new Set(runtime.get(s)?.pasture);
    for (const type of productionBuildings) for (const pos of tilePositions(s, type)) {
      const cell = productionCell(s, pos);
      if (cell !== undefined) keep.add(cell);
    }
    for (const pos of orderedPositions(s)) if (productionBuildings.has(blueprint(s.tiles[pos]))) {
      const cell = stationSides(buildingCells(s, pos), s.tiles[pos].orderRotation).find(p => plannedStationGround(s, p));
      if (cell !== undefined) keep.add(cell);
    }
    return keep;
  }
  function autoBuild(s, sites, type, rotation) {
    // Prefer a ready footprint, but keep sites needing an actual cut or mining
    // order as fallbacks when there is no clear space nearby.
    const clearable = [], keep = s.endlessBot ? stationAccess(s) : runtime.get(s)?.pasture;
    for (const cell of sites) {
      if (!canPlace(s, cell, type, rotation) || s.tiles[cell].stockpile) continue;
      const cells = buildingFootprint(cell, type, rotation);
      if (keep && (cells.some(pos => keep.has(pos) || s.tiles[pos].stockpile) ||
          productionBuildings.has(type) && !stationSides(cells, rotation).some(p => plannedStationGround(s, p)))) continue;
      if (cells.some(pos => needsClearance(s.tiles[pos]))) clearable.push(cell);
      else if (placeForBot(s, [cell], type, rotation)) return true;
    }
    return clearable.some(cell => placeForBot(s, [cell], type, rotation));
  }
  function localSite(s, pos, camps = colonies(s)) {
    const d = distance(campPosition(s), pos);
    return camps.every(g => g === s || distance(campPosition(g), pos) > d);
  }
  const styles = [
    { name: 'Земледельцы', size: [5, 4], crop: 'grain', facilities: ['cistern', 'shelf', 'table'] },
    { name: 'Травники', size: [4, 5], crop: 'greens', facilities: ['herbs', 'hospitalBed', 'shelf'] },
    { name: 'Ремесленники', size: [6, 4], crop: 'roots', facilities: ['stonecutter', 'shelf', 'table'] },
    { name: 'Охотники', size: [4, 4], crop: 'greens', facilities: ['butcherTable', 'dryingRack', 'table'] },
    { name: 'Хранители запасов', size: [5, 5], crop: 'roots', facilities: ['shelf', 'herbs', 'table'] }
  ];
  const strategy = s => styles[(worldOf(s).seed + colonyId(s) + 1) % styles.length];
  function assignTrades(s, crew, report, ordered) {
    const lowFood = report.foodDays < 1.5;
    const collect = report.foodLoose >= crew.length && report.foodDays < 2;
    const construction = report.beds + report.coveredQueued < report.bedDemand;
    const framing = construction && s.bunkRoom && s.stock.wood >= 5;
    const study = s.research?.active && buildings(s, 'researchBench');
    const mining = ordered.some(pos => oreJobs.includes(s.tiles[pos].order));
    const craft = buildings(s,'gearBench') && crew.some(c => ordersFor(c).length) ||
      [...tilePositions(s,'smelter')].some(pos => s.tiles[pos].smelt) ||
      [...tilePositions(s,'stonecutter')].some(pos => s.tiles[pos].cutNow);
    const project = study ? 'research' : mining ? 'mine' : craft ? 'craft' : 'build';
    const jobs = lowFood ? [collect ? 'haul' : 'farm', collect ? 'farm' : 'forage', framing ? 'build' : collect ? 'wood' : 'haul'] :
      construction ? [framing || s.stock.wood >= 30 ? 'build' : 'wood', collect ? 'haul' : 'farm', framing ? 'wood' : 'haul'] :
      [project, collect ? 'haul' : 'farm', s.stock.wood < 15 ? 'wood' : project !== 'build' ? 'build' : 'haul', 'farm', 'haul'];
    const free = new Set(crew);
    for (const job of new Set(jobs)) {
      const best = [...free].sort((a, b) => Number(b.job === job) - Number(a.job === job) ||
        (b.skills[job]?.level ?? 1) - (a.skills[job]?.level ?? 1) || b.energy - a.energy)[0];
      if (!best) break;
      free.delete(best);
      for (const type of ['wood', 'farm', 'haul', 'build', 'forage', 'research', 'mine', 'craft']) {
        // A single farmer or carrier can be asleep, wounded or defending camp.
        // Let the rest of the shift finish both halves of the harvest.
        const priority = type === job || lowFood && (type === 'farm' || type === 'haul') ? 1 : 2;
        if (workPriority(best, type) !== priority) issue(s, { kind: 'work', person: best.id, job: type, priority });
      }
    }
    // Take turns resting before the first breakdown. Leave a worker available
    // to bring in food, and use the same leisure requests as the player.
    const resting = crew.some(c => c.leisurePlan || c.task?.job === 'leisure');
    const tired = !resting && report.foodDays >= .5 && crew.filter(c =>
      (c.mood < 55 || relaxation(c) < 38) && !(s.tick < c.nextLeisure) && canPlanLeisure(s,c))
      .sort((a,b) => a.mood - b.mood || relaxation(a) - relaxation(b))[0];
    if (tired) issue(s, { kind:'leisure', person:tired.id, activity:'view' });
    s.plan = { style: strategy(s).name, goal: guardingThreat(s) ? 'Защита' : collect ? 'Сбор припасов' : lowFood ? 'Поиск еды' :
      construction ? s.stock.wood < 30 ? 'Заготовка леса' : 'Строительство жилья' :
      study ? 'Исследование · ' + technologies[s.research.active].name : mining ? 'Добыча сырья' : 'Обустройство' };
  }
  function sourceMinerals(s, sites, key) {
    const {blocked} = workZones(s);
    const home = workOrigin(s,blocked);
    const routes = paths(s,home,blocked.size ? blocked : -1);
    const accessible = cell => !blocked.has(cell) && standable(s.tiles[cell],s.tiles) && routes[cell] >= 0;
    const matches = pos => !blocked.has(pos) && gathering[miningJob(s.tiles[pos])]?.stock === key;
    // Neither a sealed order nor a suspended order can supply a workshop.
    if ([...orderedPositions(s)].some(pos => matches(pos) && neighbors(pos).some(accessible))) return;
    const supply = s.piles.find(p => p.key === key && !blocked.has(p.pos) && p.amount > inputReserved(s,p,false) &&
      routeEnd(routes,p.pos,!standable(s.tiles[p.pos],s.tiles)) !== undefined);
    if (supply) { prioritizePile(s,supply.pos,key); return; }
    if (campCrew(s).some(p => p.carry?.key === key && p.task?.job === 'deliver')) return;
    const open = pos => !blocked.has(pos) && availableTo(s,pos) && !s.tiles[pos].order && !linkedPart(s.tiles[pos]);
    // Sites are in walking order from camp. Avoid allocating the full list
    // of neighboring cells for each search on a late-game frontier map.
    let seam;
    for (const cell of sites) {
      if (!accessible(cell)) continue;
      for (const pos of neighbors(cell)) {
        if (!open(pos)) continue;
        if (matches(pos) && placeForBot(s,[pos],'mineArea')) return;
        if (!seam && key !== 'stone' && s.tiles[pos].type === 'rock') {
          const behind = neighbors(pos).find(near => open(near) && matches(near));
          if (behind !== undefined) seam = [pos,behind];
        }
      }
    }
    if (seam && placeForBot(s,seam,'mineArea')) return;
    if (!Object.hasOwn(oreTrades,key) || freeStock(s,'wood') < oreTrades[key].cost + 12) return;
    const camps = colonies(s);
    if (camps.some(g => g.visit?.buyer === colonyId(s) && !g.visit.delivered && g.visit.cargo === key)) return;
    for (const seller of camps.filter(g => g !== s && g.autoColony && acquainted(s,g))
      .sort((a,b) => distance(home,campPosition(a)) - distance(home,campPosition(b)))) {
      if (localTrade(s,seller,key) && issue(s,{kind:'diplomacy',target:colonyId(seller),action:key})) return;
    }
  }
  function planScience(s, sites, style) {
    const topics = [style.facilities.includes('dryingRack') ? 'preservation' : 'irrigation', ...Object.keys(technologies)];
    const choices = topics.filter(id => !discovered(s, id)).map(id => ({ id, ...researchStatus(s, id) }))
      .filter(project => !project.missing.length);
    if (!s.research?.active) {
      const next = choices.find(project => project.available);
      if (next) issue(s, { kind: 'research', topic: next.id });
    }
    const net = discovered(s, 'grid') && gridStatus(s);
    const needSource = net && !net.legacy && !net.generators && !net.stations;
    const material = needSource && freeStock(s, 'copper') < builds.generator.cost ?
      'copper' : choices.find(project => project.shortage.length)?.shortage[0];
    if (discovered(s, 'grid') && s.grid?.line && s.grid.line !== material) issue(s, { kind: 'industry', line: null });
    if (!material || material === 'wood') return [];
    const spec = Civ.lines[material];
    const needStone = spec?.site === 'smelter' && !buildings(s, 'smelter') && s.stock.stone < builds.smelter.cost &&
      ![...orderedPositions(s)].some(pos => blueprint(s.tiles[pos]) === 'smelter' && queuedSupply(s.tiles[pos],'smelter') <= s.stock.stone);
    if (!needStone && spec && freeStock(s,spec.input) >= 2) {
      const pos = workshops(s,spec.site).find(p => !s.tiles[p].order && !s.tiles[p].smelt);
      if (pos !== undefined) {
        if (net && !needSource) {
          issue(s, { kind: 'industry', line: material });
          const line = industryStatus(s);
          if (line.supplyRun) {
            const {status,spot} = line.supplyRun;
            if (status==='warehouse' && spot!==undefined) placeForBot(s,[spot],'stockpile');
            return [spec.site];
          }
          const outlet = productionCell(s,pos);
          const pile = line.output === undefined && outlet !== undefined && pileAt(s,outlet);
          if (pile) prioritizePile(s,pile.pos,pile.key);
          if (!line.reason || pile) return [spec.site];
        }
        // A stopped generator or blocked outlet still allows manual work.
        if (material === 'blocks') issue(s, { kind: 'cut', pos, enabled: true });
        else issue(s, { kind: 'smelt', pos, metal: material });
      }
    } else {
      sourceMinerals(s,sites,needStone ? 'stone' : spec?.input ?? material);
    }
    return spec ? [spec.site] : [];
  }
  function improveSanitation(s, sites, report) {
    const toilets = conveniences(s);
    const capacity = Math.ceil(report.bedDemand / 6);
    const pending = new Set(orderedPositions(s).map(pos => blueprint(s.tiles[pos])));
    let space;
    const ready = cell => !s.tiles[cell].stockpile && !s.tiles[cell].order && (space ??= new Set(sites)).has(cell);
    if (toilets.length < capacity && !pending.has('latrine') && !pending.has('bathroom')) {
      const suitable = sites.filter(pos => ready(pos) && washstandSites(s,pos,true).some(cell =>
        ready(cell) && canPlace(s,cell,'washstand')));
      if (autoBuild(s,suitable,'latrine') || !toilets.length && autoBuild(s,sites,'latrine')) return true;
    }
    if (pending.has('washstand')) return false;
    for (const pos of toilets) {
      if (!toiletStatus(s,pos).sink && autoBuild(s,washstandSites(s,pos,true).filter(ready),'washstand')) return true;
    }
    return false;
  }
  function expandVillage(s, sites, report, builtOrQueued) {
    const style = strategy(s);
    if (report.foodDays < 1 || report.beds < report.bedDemand || s.stock.wood < 12) return;
    if (report.foodDays >= 2 && report.beds > report.bedDemand && s.tick % DAY === 1) {
      const crew = campCrew(s);
      // Small camps can stall below three days of food. After the first
      // thaw, allow a worker if a full day and one spare meal still fit.
      const ample = report.foodDays >= 3;
      const canAfford = kind => {
        const budget = welcomeForecast(s,kind);
        return budget && !budget.missing && (ample || budget.available >= budget.needed + crew.length + 1);
      };
      // A village needs enough working hands before taking on a long
      // dependency. Prefer a new household when a trained pupil is ready.
      const canRaise = ample && crew.length >= 5 && !s.expecting?.length &&
        (s.children?.length ?? 0) < Math.ceil(crew.length / 5);
      const generations = canRaise && new Map(crew.map(p => [p.id,p.generation]));
      const familyGeneration = p => Math.max(p.generation,generations.get(p.spouse) ?? 1);
      const planned = canRaise && canAfford('planChild') && crew.filter(p => p.spouse != null && p.id < p.spouse)
        .sort((a,b) => familyGeneration(b) - familyGeneration(a))
        .some(p => issue(s,{kind:'planChild',person:p.id,partner:p.spouse}));
      const small = crew.length < 5 && day(s) > WINTER_DAYS && !report.sick && s.rations !== 'light';
      if (!planned && (ample || small)) {
        const mentor = crew.find(c => !household(s, c.id).reason);
        if (mentor) {
          const kind = !ample || day(s) % 3 || household(s, mentor.id).child ||
            expectedChild(s,mentor.id) ? 'apprentice' : 'foster';
          if (canAfford(kind)) issue(s, { kind, person: mentor.id });
        }
      }
    }
    const facilities = planScience(s, sites, style);
    if (style.facilities.includes('stonecutter') && s.stock.stone < 6 && !builtOrQueued('mine')) {
      const stone = sites.flatMap(neighbors).find(pos => ['rock', 'boulder'].includes(s.tiles[pos].type) && !s.tiles[pos].order);
      if (stone !== undefined) placeForBot(s, [stone], 'mineArea');
    }
    const rooms = indoorTiles(s);
    const climate = discovered(s, 'grid') ? [seasonDay(day(s)) <= WINTER_DAYS ? 'heater' : 'cooler'] : [];
    const energy = climate.length ? ['powerStation', ...(!builtOrQueued('powerStation') ? ['generator'] : []), 'battery'] : [];
    if (!climate.length && !builtOrQueued('stove') && freeStock(s,'wood') >= 12 &&
        report.outlook.some(day => day.low < 5)) climate.push('hearth');
    // Order one piece at a time once food, beds and building timber are covered.
    const wardrobe = report.foodDays >= 2 && freeStock(s,'wood') >= 16;
    if (wardrobe && buildings(s,'gearBench')) {
      const crew = campCrew(s);
      if (!crew.some(c => ordersFor(c).length)) {
        const defender=crew.find(c=>!c.combatRole && !c.gear && readyToFight(c) && !c.casualty);
        const lineup=['tank','heal','damage'];
        const role=lineup.find(role=>!crew.some(c=>(c.combatRole ?? equipment[c.gear]?.role)===role)) ?? 'damage';
        if (defender && gearAffordable(s,roleWeapon(s,role))) setCombatRole(s,defender.id,role);
        else for (const kind of ['workCoat','workBoots','workHat']) {
          const wearer = crew.find(c => !equipped(c,equipment[kind].slot) && !c.casualty);
          if (wearer && setEquipmentOrder(s,wearer.id,kind)) break;
        }
      }
    }
    for (const type of ['researchBench', ...energy, ...facilities, ...climate, ...style.facilities, ...(wardrobe ? ['gearBench'] : []), 'table', 'bench', 'shelf']) {
      if (builtOrQueued(type) || buildRestriction(s, type)) continue;
      if ((energy.includes(type) || climate.includes(type)) && freeStock(s, material(type)) < builds[type].cost) continue;
      let eligible = sites;
      if (type === 'cistern') {
        const fields = [...tilePositions(s, 'field')];
        eligible = sites.filter(pos => !rooms[pos] && fields.some(field => distance(field, pos) <= 3));
      } else if (type === 'bench') eligible = [...tilePositions(s, 'table')].flatMap(pos => buildingCells(s, pos).flatMap(neighbors));
      else if (['shelf', 'hospitalBed', ...climate].includes(type)) eligible = sites.filter(pos => rooms[pos]);
      if (autoBuild(s, eligible, type, 0) || autoBuild(s, eligible, type, 1)) break;
    }
    improveSanitation(s,sites,report);
    if (s.tick%DAY===1 && report.foodDays>=2 && freeStock(s,'wood')>=16 && buildings(s,'kitchen')) {
      for (const pos of tilePositions(s,'table')) {
        const plan = diningPlan(s,pos);
        if (!plan) continue;
        if (plan.cover.length && placeForBot(s,plan.cover,'roof')) break;
        if (plan.suggestion!==undefined && sites.includes(plan.suggestion) && autoBuild(s,[plan.suggestion],'bench')) break;
      }
    }
  }
  function autoRoom(s, sites, pending) {
    const {blocked} = workZones(s);
    const [width, height] = strategy(s).size;
    const roomCost = (2 * (width + height) - 5) * builds.wall.cost + builds.door.cost;
    if (s.stock.wood < roomCost || pending('platform') || [...orderedPositions(s)].some(pos =>
      ['wall', 'door'].includes(blueprint(s.tiles[pos])) && !blocked.has(pos) && siteAccessible(s, pos))) return;
    const keep = s.endlessBot ? stationAccess(s) : runtime.get(s)?.pasture;
    let shoreline;
    for (const anchor of sites) {
      const col = anchor % W, row = Math.floor(anchor / W);
      if (col + width > W || row + height > H) continue;
      const rim = [], floor = [];
      const edge = campPosition(s) < anchor ? 0 : height - 1;
      let door = anchor + Math.floor(width / 2) + edge * W;
      for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
        const pos = anchor + dx + dy * W;
        if (pos === door) continue;
        (dy === 0 || dy === height - 1 || dx === 0 || dx === width - 1 ? rim : floor).push(pos);
      }
      const footprint = [...rim, ...floor, door];
      if (blocked.size && footprint.some(pos=>blocked.has(pos))) continue;
      if (keep && footprint.some(pos => keep.has(pos))) continue;
      const water = footprint.filter(pos => fishingWater(s.tiles[pos]));
      if (footprint.filter(pos => needsClearance(s.tiles[pos])).length > 7 || !footprint.every(pos => {
        const tile = s.tiles[pos];
        return availableTo(s, pos) && localSite(s, pos) &&
          (bareGround(tile) || needsClearance(tile) || fishingWater(tile)) &&
          tile.type !== 'path' && !tile.order && !tile.stockpile && !linkedPart(tile) && !tile.site;
      })) continue;
      if (water.length) {
        if (s.endlessBot && water.length <= 4 && (!shoreline || water.length < shoreline.length) &&
            s.stock.wood >= roomCost + water.length * builds.platform.cost &&
            placementCells(s, water, 'platform').length === water.length) shoreline = water;
        continue;
      }
      if (!canPlace(s, door, 'door', 0) || rim.some(pos => !canPlace(s, pos, 'wall'))) continue;
      if (s.endlessBot) {
        // A corner deposit must remain accessible to a miner. Brush can
        // be cleared while the frame is open. If a later closure blocks
        // that order, siteAccessible lets the camp start another room.
        const start = campGround(s);
        if (rim.includes(start) || rim.includes(campPosition(s))) continue;
        let access = localDistances(s, start, distance(start, door) + 16, true, new Set(rim));
        // A door facing a lake or another house can cost most of the cold
        // night just getting inside. Check the other walls before building.
        const middle = anchor + Math.floor(height / 2) * W;
        const opposite = anchor + Math.floor(width / 2) + (height - 1 - edge) * W;
        const alternatives = [middle, middle + width - 1, opposite];
        const original = access.get(door) ?? Infinity;
        const obstruction = original > distance(start,door) + 6;
        if (obstruction || alternatives.some(pos=>distance(start,pos)+4 <= original)) {
          for (const option of alternatives) {
            if (!rim.includes(option) || !canPlace(s, option, 'door', 0) || !canPlace(s, door, 'wall')) continue;
            const walls = rim.map(pos => pos === option ? door : pos);
            const reach = localDistances(s, start, distance(start,option) + 16, true, new Set(walls));
            if (!reach.has(option) || reach.get(option) >= (access.get(door) ?? Infinity) ||
                !obstruction && reach.get(option)+4 > original ||
                walls.some(pos => miningJob(s.tiles[pos]) &&
                  !neighbors(pos).some(cell => reach.has(cell) && standable(s.tiles[cell],s.tiles)))) continue;
            rim[rim.indexOf(option)] = door;
            door = option;
            access = reach;
          }
        }
        if (!access.has(door) || rim.some(pos => miningJob(s.tiles[pos]) &&
          !neighbors(pos).some(cell => access.has(cell) && standable(s.tiles[cell], s.tiles)))) continue;
      }
      if (!placementCells(s, [door], 'door', 0).length || placementCells(s, rim, 'wall').length !== rim.length) continue;
      placeForBot(s, [door], 'door', 0);
      placeForBot(s, rim, 'wall');
      placeForBot(s, floor, 'clearArea');
      placeForBot(s, floor, 'mineArea');
      if (s.endlessBot) s.bunkRoom = floor;
      return;
    }
    if (shoreline) placeForBot(s, shoreline, 'platform');
  }
  function housingStatus(s, report = settlementReport(s)) {
    const rooms = indoorTiles(s), ready = new Set(indoorSleeping(s));
    const outdoor = [], inaccessible = [], obstructed = [];
    for (const pos of personalBeds(s)) {
      if (ready.has(pos)) continue;
      if (!rooms[pos]) outdoor.push(pos);
      else if (bodyOnBed(s,pos)) obstructed.push(pos);
      else inaccessible.push(pos);
    }
    const missing = Math.max(0, report.bedDemand - report.beds);
    let space, roofSite;
    if (missing > report.coveredQueued) {
      const sites = [], local=restArea(s);
      for (let pos = rooms.indexOf(true); pos >= 0; pos = rooms.indexOf(true, pos + 1)) {
        if (bareGround(s.tiles[pos]) && local(pos)) sites.push(pos);
      }
      const camp = campPosition(s);
      space = sleepSite(s, sites.sort((a,b) => distance(camp,a) - distance(camp,b)), !s.world);
      if (!space) {
        const enclosed = enclosedTiles(s);
        for (let pos = enclosed.indexOf(true); pos >= 0; pos = enclosed.indexOf(true, pos + 1)) {
          if (!rooms[pos] && local(pos) && exploredCell(s,pos) && canPlace(s,pos,'roof') &&
              (roofSite === undefined || distance(camp,pos) < distance(camp,roofSite))) roofSite = pos;
        }
      }
    }
    return { missing, outdoor, inaccessible, obstructed, space, roofSite };
  }
  function sleepSite(s, sites, exploredOnly = false) {
    const rooms = indoorTiles(s);
    for (const rotation of [0, 1]) for (const pos of sites) {
      if (!rooms[pos] || !canPlace(s, pos, 'sleepSpot', rotation)) continue;
      const cells = buildingFootprint(pos, 'sleepSpot', rotation);
      if (cells.every(cell => rooms[cell] && (!exploredOnly || exploredCell(s, cell)) && !s.tiles[cell].stockpile && !s.tiles[cell].order &&
          !needsClearance(s.tiles[cell])) && placementCells(s, [pos], 'sleepSpot', rotation).length) return { pos, rotation };
    }
  }
  function autoShelter(s, report, sites, pending, target = report.bedDemand) {
    if (report.beds + report.coveredQueued >= target) return;
    const damaged = [...tilePositions(s, 'damagedHut')].find(pos => !s.tiles[pos].order);
    if (damaged !== undefined && placeForBot(s, [damaged], 'mend')) return;
    const rooms = indoorTiles(s), local=restArea(s);
    if (s.bunkRoom) {
      const trees = s.bunkRoom.filter(pos => plantJob(s.tiles[pos]) && !s.tiles[pos].order);
      if (trees.length) placeForBot(s, trees, 'clearArea');
    }
    if (s.bunkRoom) sites = [...new Set([...s.bunkRoom, ...sites])];
    const enclosed = enclosedTiles(s);
    const uncovered = sites.filter(pos => enclosed[pos] && !rooms[pos] && local(pos) && canPlace(s, pos, 'roof'));
    if (uncovered.length && placeForBot(s, uncovered, 'roof')) return;
    // A roofed room can be used while a corner or a different building is unfinished.
    const sheltered = sites.filter(pos => rooms[pos] && local(pos));
    const space = sleepSite(s, sheltered);
    if (space && placeForBot(s, [space.pos], 'sleepSpot', space.rotation)) return;
    for (const turn of [0, 1]) {
      const indoorSites = sheltered.filter(pos => buildingFootprint(pos, 'sleepSpot', turn).every(cell =>
        rooms[cell] && local(cell) && !s.tiles[cell].stockpile && !s.tiles[cell].order && !miningJob(s.tiles[cell])));
      if (autoBuild(s, indoorSites, 'sleepSpot', turn)) return;
    }
    if (!pending('roof')) autoRoom(s, sites.filter(pos => !rooms[pos]), pending);
  }
  // The planner can start a workshop before the builders finish a pen.
  // Reserve its interior and the standing cell outside each gate, counting
  // queued walls. An isolated marker must not reserve the entire valley.
  function plannedPasture(s, nearby) {
    let reserved;
    for (const pos of nearby.keys()) {
      const marker = s.tiles[pos];
      if ((marker.type!=='pen' && (marker.afterCut ?? marker.order)!=='pen') || reserved?.has(pos) || !availableTo(s,pos)) continue;
      const inside = new Set([pos]), gates = new Set();
      let open = false;
      for (const cell of inside) {
        if (cell<W || cell>=W*(H-1) || cell%W===0 || cell%W===W-1) { open=true; break; }
        for (const next of neighbors(cell)) {
          if (inside.has(next)) continue;
          const tile = s.tiles[next], type = blueprint(tile) ?? tile.type;
          if (penBoundary.has(type)) continue;
          if (entrances.includes(type)) { gates.add(next); continue; }
          if (!nearby.has(next)) { open=true; break; }
          inside.add(next);
        }
        if (open) break;
      }
      if (open) continue;
      reserved ??= new Set();
      for (const cell of inside) reserved.add(cell);
      for (const gate of gates) for (const near of neighbors(gate)) if (nearby.has(near)) reserved.add(near);
    }
    return reserved;
  }
  function prepareHerd(s, crew) {
    for (const animal of activeAnimals(s)) {
      if (!localGoat(s,animal) || animal.pen === undefined) continue;
      const area = penInfo(s,animal.pen);
      if (!area?.capacity) continue;
      if (s.stock.wood > 0 && area.covered.length < area.animals.length) {
        const cells = [...area.cells];
        const planned = cells.filter(pos => layerOrders(s,pos).includes('roof')).length;
        if (area.covered.length + planned < area.animals.length) {
          const pos = cells.find(pos => !area.covered.includes(pos) && canPlace(s,pos,'roof') && !foodHazards(s).has(pos));
          if (pos !== undefined) placeForBot(s,[pos],'roof');
        }
      }
      if (animal.treatAt > s.tick || crew.filter(c => knowsKeeper(animal,c) && workPriority(c,'tame') && !c.casualty).length >= 2) continue;
      const available = keeperVisit(s,animal)?.choices?.filter(c => !c.task && readyKeeper(s,c)) ?? [];
      available.sort((a,b) => Life.trust(animal,b)-Life.trust(animal,a));
      if (available.some(c => orderAnimal(s,animal.id,'visit',c.id))) break;
    }
  }
  function planRemembrance(s,crew,sites,nearby,pending,foodDays) {
    if (guardingThreat(s) || s.fires?.length || crew.some(remembranceTask) || crew.some(c=>c.casualty || c.hunger>=48)) return;
    const mourners = crew.filter(c => {
      const loss = freshLoss(s,c);
      return loss && !loss.visit;
    }).sort((a,b) => a.mood-b.mood);
    for (const c of mourners) {
      const offer = remembrance(s,c);
      if (!offer || offer.reason) continue;
      if (offer.path && !crew.some(supportTask) &&
          issue(s,{kind:'remember',person:c.id,deceased:offer.loss.id})) return;
      if (!offer.body || offer.order === 'strip') continue;
      const location = bodyLocation(s,offer.body);
      if (!location || location.carrier || !nearby.has(location.pos) || !availableTo(s,location.pos) ||
          foodHazards(s).has(location.pos) || nearFire(s,location.pos)) continue;
      if (hasOpenGrave(s)) {
        if (!offer.order && setBodyOrder(s,offer.body,'bury')) return;
        continue;
      }
      if (pending('grave')) continue;
      const cell = sites.find(pos => nearby.get(pos) >= 4 && nearby.get(pos) <= 8 && bareGround(s.tiles[pos]) &&
        !s.tiles[pos].floor && !s.tiles[pos].order && !nearFire(s,pos) && !leisureDanger(s,pos) &&
        canPlace(s,pos,'grave') && neighbors(pos).some(p => standable(s.tiles[p],s.tiles) && availableTo(s,p)));
      if (cell !== undefined && placeForBot(s,[cell],'grave')) {
        if (foodDays >= 2 && !s.tiles[cell].urgent) prioritizeOrder(s,cell);
        return;
      }
    }
  }
  function planChildMeals(s) {
    if (s.childFirst != null || !s.children || s.children.length < 2) return;
    const promised = s.pledge?.type === 'food' && s.pledge.accepted != null ? s.pledge.target : null;
    if (promised == null && !s.children.some(child=>child.hungry)) return;
    const queue = rationForecast(s).schedule.find(meal=>meal.children)?.childMeals;
    if (!queue?.some(child=>!child.fed)) return;
    // Keep an accepted promise if supplies fell short after the offer.
    if (queue.some(child=>child.id === promised)) {
      if (s.children[0].id !== promised) issue(s,{kind:'childFirst',child:promised});
      return;
    }
    // Rotate among children who missed breakfast. A fixed tie-breaker can
    // repeatedly skip the youngest when only one portion arrives each day.
    const previous = s.childMeals?.outcomes[0];
    const index = s.children.findIndex(child=>child.id === previous?.id);
    // A completely empty dawn must not consume a turn.
    const start = index < 0 ? 0 : previous.fed ? index + 1 : index;
    for (let i=0; i<s.children.length; i++) {
      const child = s.children[(start+i) % s.children.length];
      if (!child.hungry) continue;
      if (child !== s.children[0]) issue(s,{kind:'childFirst',child:child.id});
      return;
    }
  }
  function planEarlyHarvest(s,report,crew,nearby) {
    // The last planning turn before frost. Only sacrifice one nearby row
    // when waiting would miss breakfast and there is no ripe substitute.
    if (s.tick % DAY !== DAY - 7 || s.weather === 'cold' || report.outlook[1].weather !== 'cold' ||
        report.foodLoose || crew.some(foodTrip) || guardingThreat(s) || report.foodDays >= .5) return;
    const gap = rationForecast(s).firstGap;
    if (gap?.tick !== s.tick + 7) return;
    const options = gleanOptions(s);
    if (!options.length || options.some(row=>row.ordered) || crops.some(type =>
        tilePositions(s,type).some(pos => nearby.get(pos) <= 4 && cropStage(s,s.tiles[pos]) === 'ripe'))) return;
    const row = options.find(row => row.remaining >= 7 && nearby.get(row.pos) <= 3 &&
      crew.some(c => breakSafe(s,c) && workPriority(c,'farm') && distance(c.pos,row.pos) <= 3));
    if (row) issue(s,{kind:'glean',pos:row.pos,enabled:true});
  }
  function autoCamp(s, meta) {
    if (s.offers.length) pick(s, s.offers[0].cards[0]);
    if (!s.endlessBot && s.signal && signalStatus(s).arrived && evacuate(s, meta)) return;
    if (s.tick % 8 !== 1) return;
    const crew = campCrew(s);
    if (!crew.length) return;
    if (!s.event && canJoinFerry(s)) sendFerryParcel(s,'join');
    if (s.tick % DAY === DAY - 7) planChildMeals(s);
    if (s.children?.length && !s.supperGift && s.tick === supperTime(s)-7) {
      const offers = supperOptions(s).filter(option=>!option.reason);
      const choice = offers.find(o=>s.pledge?.type==='food' && s.pledge.target===o.child) ??
        offers.find(o=>s.children.some(c=>c.id===o.child && c.hungry)) ?? offers[0];
      if (choice) issue(s,{kind:'supperGift',person:choice.person,child:choice.child,dawn:choice.dawn});
    }
    if (!s.threats.active) for (const person of crew) if (person.drafted) setDraft(s, person.id, false);
    const workers = crew.filter(person => !person.casualty && !person.drafted && person.task?.job !== 'move');
    // Keep someone available after supper once the camp can house its crew.
    // Explicit schedules, including a return to the day shift, stay intact.
    if (s.tick%DAY===1 && workers.length>=3 && !s.colonists.some(c=>!c.dead && c.shift) && shelters(s)>=crew.length) {
      const carrier=workers.find(c=>workPriority(c,'haul') && !c.bondage);
      if (carrier) issue(s,{kind:'shift',person:carrier.id,shift:'late'});
    }
    for (const job of ['build', 'farm', 'wood', 'haul', 'forage']) {
      if (!workers.length || workers.some(person => workPriority(person, job))) continue;
      const person = workers.find(person => person.job === job) ?? workers[0];
      issue(s, { kind: 'work', person: person.id, job, priority: 2 });
    }
    const radius = s.endlessBot ? Math.min(W + H, 16 + Math.floor(day(s) / 2)) : 14;
    const nearby = localDistances(s, campGround(s), radius, true);
    const {blocked} = workZones(s);
    const pasture = runtime.get(s).pasture = plannedPasture(s,nearby);
    if (s.bunkRoom?.some(pos=>blocked.has(pos) || pasture?.has(pos))) delete s.bunkRoom;
    const camps = colonies(s), occupied = new Set(crew.map(person => person.pos));
    for (const pos of s.bunkRoom ?? []) occupied.add(pos);
    const sites = [];
    for (const pos of nearby.keys()) {
      if (!blocked.has(pos) && !occupied.has(pos) && !pasture?.has(pos) && availableTo(s, pos) && localSite(s, pos, camps)) sites.push(pos);
    }
    const ordered = [...orderedPositions(s)].filter(pos=>!blocked.has(pos));
    const pending = type => ordered.some(pos => s.tiles[pos].order === type || blueprint(s.tiles[pos]) === type);
    const builtOrQueued = type => buildings(s, type) || pending(type);
    let report = settlementReport(s);
    if (s.endlessBot) recallSurvey(s, crew, report);
    if (s.stock.food && report.foodDays >= 2 && s.weather !== 'storm' && !s.threats.active && !s.fires?.length &&
        report.outlook.some(date => date.weather === 'storm') && !crew.some(c => c.task?.treat)) prepareHerd(s,crew);
    if (report.foodDays >= .5 && !crew.some(supportTask)) {
      const strained = crew.filter(c => c.mood <= 12 || c.strain >= 4 ||
        c.mood < 40 && freshLoss(s,c)).sort((a,b) => a.mood - b.mood);
      for (const person of strained) {
        const friend = friendSupport(s,person)?.choices.find(choice => !choice.reason);
        if (friend && issue(s,{kind:'support',person:person.id,friend:friend.id})) break;
      }
    }
    if (report.foodDays >= .5 && crew.some(c=>freshLoss(s,c))) planRemembrance(s,crew,sites,nearby,pending,report.foodDays);
    if (s.weather === 'heat') for (const pos of tilePositions(s,'door')) {
      if (!s.tiles[pos].ventMode) issue(s,{kind:'roomClimate',pos,mode:'night'});
    }
    if (report.beds > report.bedDemand) delete s.bunkRoom;
    if (s.endlessBot) assignTrades(s, workers, report, ordered);
    if (s.pledge && s.pledge.accepted == null && !s.threats.active && !s.fires?.length) {
      const {asked,target,type} = s.pledge;
      // The next free bed can help this person before the whole dormitory
      // is finished. Keep the children's capacity free and leave beds shared.
      const ready = type === 'food' ? !rationForecast(s).firstGap && report.foodDays >= 2 :
        report.foodDays>=1 && report.beds > (s.children?.length ?? 0) && pledgeBed(s)?.usable;
      if (ready) issue(s,{kind:'pledge',asked,target,action:'accept'});
    }
    // Consider a short stretch once per dawn, after reserving for housing
    // and survival. Never divert a crew from an existing building queue.
    if (s.endlessBot && s.tick % DAY === 1 && report.foodDays >= 2 && s.stock.wood >= 60 &&
        report.beds >= report.bedDemand && !s.threats.active && !s.fires?.length &&
        !ordered.some(pos => blueprint(s.tiles[pos])) && !crew.some(c => c.casualty || c.hunger>=48)) {
      const road = freightPlan(s);
      if (road && road.passes>=3 && road.cells.every(pos=>nearby.has(pos) && !blocked.has(pos) && localSite(s,pos,camps))) {
        placeForBot(s,road.cells,'floor');
      }
    }
    // Keep room for a different crop, ore or finished product even when
    // many small stacks of different goods have filled the original stores.
    const storageNeed = (s.endlessBot ? Math.max(4, crew.length * 2, Math.min(20, s.stacks.length + 2)) : 3) - report.storage;
    if (storageNeed > 0) placeForBot(s, sites.filter(pos => !s.tiles[pos].stockpile && !s.tiles[pos].order &&
      bareGround(s.tiles[pos]) && s.tiles[pos].type !== 'path').slice(0, storageNeed + 1), 'stockpile');
    planEarlyHarvest(s,report,crew,nearby);
    const frost = s.endlessBot && report.outlook.some(day => day.weather === 'cold');
    // More portions per trip while rebuilding reserves. Keep standing crops intact.
    const nextCrop = frost || report.foodDays < 2 ? 'roots' : strategy(s).crop;
    // Winter roots can take longer than a day to grow. Start a bounded
    // second sowing before the first missed meal, even on reduced rations.
    // Credit loose food here because the crew can still bring it inside.
    const fullDay = frost ? rationForecast(s,'full') : null;
    const reservePlots = fullDay && fullDay.missing > report.foodLoose ? Math.min(3,crew.length) : 0;
    const goalFields = report.foodDays < 1.5 || frost ? crew.length * 2 + 2 + reservePlots : crew.length + 3;
    const needFields = goalFields - report.fields;
    if (needFields > 0) {
      // Repeated walks for sowing, harvesting and delivery can outweigh a
      // distant meadow's growing bonus. Keep edible bushes if space permits.
      const fields = sites.filter(pos => canPlace(s, pos, 'field') && bareGround(s.tiles[pos]) && !s.tiles[pos].order);
      const cost = new Map(fields.map(pos => {
        const soil = cropSoil(s.tiles[pos]);
        return [pos, nearby.get(pos) + (soil === 'rich' ? -3 : soil === 'poor' ? 3 : 0) +
          (berryBush(s.tiles[pos]) ? 8 : 0)];
      }));
      fields.sort((a,b) => cost.get(a) - cost.get(b));
      const origin = fields[0];
      if (s.endlessBot && origin !== undefined) fields.sort((a,b) =>
        cost.get(a) + distance(a,origin) - cost.get(b) - distance(b,origin));
      const beds = fields.slice(0, needFields);
      if (placeForBot(s, beds, 'field') && s.endlessBot) {
        issue(s, { kind: 'crop', pos: beds[0], crop: nextCrop });
      }
    }
    if (s.endlessBot && s.tick % DAY === 1) {
      // Changing the next sowing leaves the current harvest intact.
      if (frost) issue(s, { kind:'winterSowing' });
      else for (const zone of fieldDirectory(s)) {
        if (zone.crop !== nextCrop) issue(s, { kind:'crop', pos:zone.pos, crop:nextCrop });
      }
    }
    // Restore lunch once there are two meals in store. Skipping it costs
    // morale every day, even when today's harvest is already on its way.
    if (s.endlessBot && s.rations === 'light' && report.foodReserve >= crew.length * 2) issue(s, { kind:'rations', plan:'full' });
    if (report.foodDays < 1.5) {
      const { berry, loose } = foodRecovery(s,true);
      if (loose) prioritizePile(s, loose.pos, loose.key);
      const gather = !s.endlessBot || report.foodLoose < crew.length * 2;
      if (gather && berry !== undefined && !pending('forage')) placeForBot(s, [berry], 'berryArea');
      if (gather && !pending('fish') && !guardingThreat(s)) {
        const water = [...new Set([...nearby.keys()].flatMap(neighbors))].filter(pos =>
          !blocked.has(pos) && fishingWater(s.tiles[pos]) && !s.tiles[pos].order && !(s.tick < s.tiles[pos].ready));
        if (water.length) {
          const fish = placementCells(s, water, 'fish')[0];
          if (fish !== undefined) placeForBot(s, [fish], 'fish');
        }
      }
      if ((s.endlessBot ? report.foodReserve < crew.length : report.foodDays < .65) && !loose && berry === undefined &&
          (!s.endlessBot || report.foodReserve + report.foodLoose < crew.length * 2)) issue(s, { kind: 'rations', plan: 'light' });
    } else if (report.foodDays >= 1.8 && s.rations === 'light') issue(s, { kind: 'rations', plan: 'full' });
    if (s.stock.wood < 32) {
      const timber = s.piles.find(item => item.key === 'wood' && !item.urgent && !blocked.has(item.pos) && nearby.has(item.pos));
      if (timber) prioritizePile(s, timber.pos, 'wood');
    }
    const woodJobs = ordered.filter(pos => s.tiles[pos].order === 'wood').length;
    if (s.stock.wood < 52 && woodJobs < 5) {
      const lumber = s.stock.wood < 28 ? [...localDistances(s, campGround(s), 23, true).keys()] : sites;
      const trees = [...new Set(lumber.flatMap(neighbors))].filter(pos => !blocked.has(pos) && s.tiles[pos].type === 'tree' && !s.tiles[pos].order);
      placeForBot(s, trees.slice(0, 7 - woodJobs), 'chopArea');
    }
    for (const person of crew) if (person.casualty && !person.casualty.urgent) prioritizeRescue(s, person.id);
    if (s.endlessBot && report.foodDays >= .75 && report.beds < report.bedDemand) {
      const frame = ordered.find(pos => ['wall', 'door'].includes(blueprint(s.tiles[pos])) && siteAccessible(s, pos));
      if (frame !== undefined && !s.tiles[frame].urgent) prioritizeOrder(s, frame);
    }
    if (s.endlessBot && strategy(s).facilities.includes('butcherTable') && !builtOrQueued('butcherTable') &&
        s.stock.wood >= 18 && report.foodDays < 1.5) autoBuild(s, sites, 'butcherTable');
    if (report.beds < report.bedDemand) {
      autoShelter(s, report, sites, pending);
    }
    // Leave timber for the first roof before starting a kitchen.
    if (report.beds > 0 && report.foodDays >= 1.5 && s.stock.wood >= 30 && !builtOrQueued('kitchen')) autoBuild(s, sites, 'kitchen');
    if (s.stock.meds < 2 && s.stock.wood >= 12 && !report.herbBeds) autoBuild(s, sites, 'herbs');
    if (s.endlessBot) {
      if (!guardingThreat(s)) {
        for (const prisoner of s.valley?.prisoners?.slice() ?? []) {
          if (prisoner.status === 'down') {
            if (report.beds>report.bedDemand && findPrisonBed(s,prisoner.person,prisoner.pos)===undefined) {
              const spare=indoorSleeping(s).find(pos=>s.tiles[pos].bedOwner==null && !bedUse(s,pos).locked &&
                !nearFire(s,pos) && findPath(s,prisoner.pos,pos));
              if (spare!==undefined && setBedUse(s,{pos:spare,field:'forPrisoners',value:true})) report=settlementReport(s);
            }
            prisonerAction(s, prisoner.person.id, 'capture');
          }
          else if (report.foodDays >= 1.1 && welcomeForecast(s,'recruit',prisoner.person.id)?.missing === 0 &&
              prisonerAction(s, prisoner.person.id, 'recruit')) report = settlementReport(s);
        }
        expandVillage(s, sites, report, builtOrQueued);
      }
      if (report.beds === report.bedDemand && s.stock.wood >= 32) {
        autoShelter(s, report, sites, pending, report.bedDemand + 1);
      } else if (report.beds > report.bedDemand && s.stock.wood >= 32 && !pending('bed')) {
        const keep = stationAccess(s);
        const spot = indoorSleeping(s).find(pos => s.tiles[pos].type === 'sleepSpot' && !bedUse(s, pos).locked &&
          !buildingCells(s, pos).some(cell => keep.has(cell)));
        if (spot !== undefined) placeForBot(s, [spot], 'bed', s.tiles[spot].rotation);
      }
      return;
    }
    if (hasLens(s)) {
      if (s.stock.wood >= 24 && !builtOrQueued('beacon')) autoBuild(s, sites, 'beacon');
      const tower = [...orderedPositions(s)].find(pos => blueprint(s.tiles[pos]) === 'beacon');
      if (tower !== undefined && !s.tiles[tower].urgent) prioritizeOrder(s, tower);
      lightSignal(s);
    } else if (day(s) >= 5 && s.stock.food >= crew.length * 3 + 4 && !s.trails.active && !s.threats.active) {
      const guides = [...crew].sort((a, b) => Number(b.job === 'forage') - Number(a.job === 'forage') || b.hp - a.hp);
      guides.some(person => sendJourney(s, 'ridge', person.id, 'careful'));
    }
  }
  function setAutoColony(s, enabled, endless = true) {
    if (s.result || !!s.autoColony === !!enabled) return false;
    s.autoColony = !!enabled;
    if (enabled) {
      s.endlessBot = endless;
      if (endless) prepareFactions(s);
    }
    return true;
  }
  function advance(s, meta) {
    if (s.world || s.pause || s.result || s.event && !s.multiplayer && (!s.autoColony || !autoEvent(s))) return false;
    if (s.valley) prepareFactions(s);
    const seats = colonies(s), nav = navigationGrid(s, !largeMap);
    s.tick++;
    if (s.tick % DAY === 0) {
      const forecast = scheduledWeather(modeOf(s), day(s));
      const localWeather = !forecast || ['storm', 'wind', 'heat'].includes(forecast) ? sample(s, ['clear', 'clear', 'rain', 'fog']) : forecast;
      startWeather(s, forecast ?? localWeather);
    }
    if (s.grime) weatherGrime(s);
    for (const seat of seats) {
      navigation.set(seat, nav);
      workThisTick.set(seat, []);
      runtime.set(seat, { nav, furniture: new Map(), indoors: null, sites: null });
      promoteLayerOrders(seat);
      if (s.tick % DAY === 0) {
        if (day(s) >= 5 && s.weather !== 'cold') spoilUnplacedFood(seat);
        if (s.weather === 'cold') note(seat, 'Холодная ночь. Укрытия особенно важны.', 'bad', 'camp', { panel: 'mission' });
        if (s.weather === 'heat') note(seat, 'Днём до 40 °C. В зной жители быстрее устают, а посевы растут медленнее.', 'bad', 'camp', { panel: 'mission' });
        if (s.weather === 'wind') note(seat, 'Ветер усиливает сквозняки. Закройте наружные двери.', 'story', 'camp', { panel: 'mission' });
        if (seasonDay(day(s)) === WINTER_DAYS + 1) note(seat, 'Наступила оттепель. Лагерь может остаться в долине.', 'good', 'camp', { panel: 'mission' });
      }
      if (seat.autoColony) autoCamp(seat, meta);
    }
    if (!s.result) {
      updateFires(s);
      for (const seat of seats) {
        preparePower(seat);
        if (seat.grid?.priority === 'industry') runIndustry(seat);
      }
      regulateRooms(s, seats);
      s.cropClock = (s.cropClock ?? 0) + growthRate(s);
      const everyone = seats.flatMap(campCrew);
      let cover;
      for (const pos of [...tilePositions(s, 'stump')]) {
        const tile = s.tiles[pos];
        if (tile.regrow <= s.tick && !tile.order && !linkedPart(tile) && !tile.floor && !tile.stockpile &&
            !(cover ??= indoorTiles(s))[pos] &&
            !everyone.some(c => c.pos === pos)) changeTile(s, pos, 'tree');
      }
      // A person may leave a work crew, join a caravan or change factions during
      // this tick. Record one stride per person across all movement phases.
      const walkers = seats.flatMap(seat => [...living(seat), ...(seat.children ?? []), ...stationTravelers(seat)]);
      for (const trip of s.valley?.wanderers ?? []) walkers.push(trip.person);
      const sleepers = [];
      for (const person of walkers) {
        // A walker who only reached the pillow last tick hasn't lain down yet.
        if ((person.from === person.pos || person.outing) && restingInBed(s,person))
          sleepers.push([person,person.facing || 1]);
        delete person.wakeFacing;
        person.from = person.pos;
        delete person.stepVia;
      }
      separateFighters(s, battlefield(s, everyone));
      moveAnimals(s);
      for (const seat of seats) if (!seat.disbanded) stepColony(seat, everyone);
      if (s.valley) advanceFactions(s);
      separateFighters(s, battlefield(s, seats.flatMap(campCrew)));
      for (const [person,facing] of sleepers) {
        if (person.dead || person.defense || person.casualty || restingInBed(s,person) ||
            person.lastRelief?.tick === s.tick && person.lastRelief.quick) continue;
        person.wakeFacing = facing;
      }
      for (const person of walkers) recordSettlerMotion(s, person);
      if (!living(s).length && !s.multiplayer) finish(s, meta, false);
    }
    for (const seat of seats) runtime.delete(seat);
    return true;
  }
  // A day's observations stay with the camp. Visitors on a mission, children
  // and prisoners outside the work roster do not contribute to crew time.
  const travelFor = {
    haul:'freight', deliver:'freight', rest:'bed', convalesce:'bed', recover:'bed',
    toilet:'wash', eat:'meal', leisure:'visit', shelter:'safety', retreat:'safety'
  };
  function routineBook(s, tick=s.tick) {
    const day = Math.ceil(tick / DAY);
    if (s.routineHours?.day !== day) s.routineHours = { day, start:tick, people:{}, trips:{},
      freight:{steps:0,paved:0,waiting:0} };
    return s.routineHours;
  }
  function routineRow(s, c) {
    return routineBook(s).people[c.id] ??= { travel:{} };
  }
  function recordWinterHelp(s,kind,value) {
    // Visitors arrive after breakfast and the daily report. An arrival
    // exactly at dawn belongs to the next report, never the meal just eaten.
    const after = kind==='received' && s.tick % DAY===0;
    const book = routineBook(s,s.tick+Number(after));
    const winter = book.winter ??= {};
    if (kind==='supper') winter.supper=value;
    else winter[kind]=(winter[kind] ?? 0)+value;
  }
  function recordRoutine(s, c, task) {
    const row = routineRow(s,c);
    const book = s.routineHours;
    const job = task?.job ?? null;
    const moving = !c.casualty && (c.pos !== c.from || walkTiming.get(c)?.tick === s.tick);
    if (moving) {
      const purpose = travelFor[job] ?? 'field';
      row.travel[purpose] = (row.travel[purpose] ?? 0) + 1;
      // Keep just the longest example of each type. A door or a slow
      // crossing can use several ticks, without adding a cell every time.
      let trip = row.trip;
      if (!trip || trip.job !== job || trip.last !== s.tick - 1 || trip.path.at(-1) !== c.from) {
        trip = row.trip = { person:c.id, job, ticks:0, path:[c.from] };
      }
      trip.last = s.tick;
      trip.ticks++;
      const start = trip.path.length;
      for (const cell of c.stepVia ?? []) if (cell !== trip.path.at(-1)) trip.path.push(cell);
      if (c.pos !== trip.path.at(-1)) trip.path.push(c.pos);
      if (purpose === 'freight') {
        const traffic = book.traffic ??= {};
        const stats = book.freight;
        const timing = walkTiming.get(c);
        const stopped = timing?.tick === s.tick && c.from === c.pos ? timing.blocked : undefined;
        if (stats && stopped != null) {
          stats.waiting++;
          const ticks = trip.wait?.pos === stopped ? trip.wait.ticks+1 : 1;
          trip.wait = {pos:stopped,ticks};
          if (ticks > (stats.delay?.ticks ?? 0)) stats.delay = {person:c.id,pos:stopped,ticks};
        } else delete trip.wait;
        for (let i=start;i<trip.path.length;i++) {
          const edge = freightEdge(trip.path[i-1],trip.path[i]);
          traffic[edge] = (traffic[edge] ?? 0) + 1;
          if (stats) {
            stats.steps++;
            if (firmFooting(s.tiles[trip.path[i]])) stats.paved++;
          }
        }
      }
      // Use value copies. A save/load can detach two references to one trip.
      const current = book.trips[purpose];
      if (!current || current.ticks < trip.ticks) book.trips[purpose] =
        {person:c.id, ticks:trip.ticks, path:trip.path.slice()};
      return;
    }
    delete row.trip;
    const purpose = travelFor[job];
    const kind = c.casualty || purpose === 'bed' ? 'rest' :
      purpose === 'wash' || purpose === 'meal' || purpose === 'visit' || purpose === 'safety' ? 'personal' :
      job || c.drafted ? 'work' : 'idle';
    row[kind] = (row[kind] ?? 0) + 1;
  }
  function sumRoutine(people) {
    const totals = { travel:{}, work:0, personal:0, rest:0, idle:0, walking:0, total:0,
      meals:{simple:0,cooked:0,table:0,missed:0,cut:0},
      sleep:{own:0,shared:0,hut:0,onFloor:0,outside:0} };
    for (const row of people) {
      for (const key of ['work','personal','rest','idle']) totals[key] += row[key] ?? 0;
      for (const key of ['simple','cooked','table','missed','cut']) totals.meals[key] += row[key] ?? 0;
      for (const key of ['own','hut','onFloor','outside']) totals.sleep[key] += row[key] ?? 0;
      totals.sleep.shared += (row.bedded ?? 0) - (row.own ?? 0);
      for (const [purpose, ticks] of Object.entries(row.travel)) {
        totals.travel[purpose] = (totals.travel[purpose] ?? 0) + ticks;
        totals.walking += ticks;
      }
    }
    totals.total = totals.work + totals.personal + totals.rest + totals.idle + totals.walking;
    return totals;
  }
  function observeRest(s,c,index,pos,sheltered) {
    // This branch is reached only while actually regaining energy. A bed
    // reservation, delivery to a clinic or passing through a room is not rest.
    const tile = s.tiles[pos];
    if (medicalBed(tile) || tile.forPrisoners) return;
    const bed = sheltered && regularBed(tile);
    const row = routineRow(s,c);
    if (!bed) {
      const live = runtime.get(s);
      if (legacyShelter(s,c,index,live.hutSpaces ??= legacyBeds(s))) {
        row.hut = (row.hut ?? 0) + 1;
        return;
      }
    }
    if (bed && tile.bedOwner === c.id) row.own = (row.own ?? 0) + 1;
    const place = bed ? 'bedded' : sheltered ? 'onFloor' : 'outside';
    row[place] = (row[place] ?? 0) + 1;
    const request = s.pledge;
    if (bed && request?.type === 'bed' && request.target === c.id && request.accepted != null) {
      request.progress++;
    }
  }
  const pledgeEffects = { kept:6, missed:-4, withdrawn:-2 };
  function pledgeStatus(s) {
    const p = s.pledge;
    if (!p || s.result) return null;
    const speaker = s.colonists.find(c => !c.dead && c.id === p.speaker && !c.bondage);
    const child = p.type === 'food' && s.children?.find(c => c.id === p.target);
    const graduate = p.type === 'food' && s.colonists.find(c => !c.dead && c.id === p.target);
    if (!speaker || p.type === 'food' && !child && !graduate) return null;
    const target = child || graduate || speaker;
    const waiting = !!s.threats.active || p.type === 'bed' && (!!speaker.casualty || away(s,speaker));
    return {...p, name:target.name, by:speaker.name, waiting, active:p.accepted != null, effects:pledgeEffects};
  }
  function pledgeFocus(p) {
    return { person:p.target, companion:p.speaker === p.target ? null : p.speaker };
  }
  const bedReasons = {
    fire:'Рядом с постелью огонь.', danger:'Постель в опасной зоне.',
    body:'На постели лежит тело. Нужен перенос или погребение.',
    occupied:'Место сейчас занято.', reserved:'Место уже заняли для отдыха или лечения.',
    order:'Здесь запланированы работы.', outside:'Постель под открытым небом.',
    path:'К постели нет прохода.'
  };
  function bedAdvice(s,id) {
    if (s.result || s.world?.result || !Number.isSafeInteger(id)) return null;
    const c = campCrew(s).find(person=>person.id === id);
    if (!c || c.casualty) return null;
    const beds = personalBeds(s).filter(pos=>availableTo(s,pos) && exploredCell(s,pos));
    const advice = {assigned:null, alternative:null, promised:promisedBed(s,c), reason:'Нет свободного места для сна под крышей.'};
    if (!beds.length) return advice;
    const cover = indoorTiles(s);
    const previous = paths(s,c.pos,-1,undefined,runtime.get(s)?.nav ?? navigationGrid(s,!largeMap));
    const blocked = restBlocker(s,c,previous);
    // A fallen resident can be waiting for rescue without a task. Never
    // suggest reserving the bed under them, even if it is still unowned.
    const occupied = new Set(s.colonists.filter(p=>!p.dead && p.casualty).map(p=>buildingAnchor(s,p.pos)));
    for (const p of s.valley?.prisoners ?? []) if (p.status === 'captive') {
      occupied.add(buildingAnchor(s,p.pos));
      if (p.bed != null) occupied.add(p.bed);
    }
    const problem = pos => bedBlocker(s,pos,c) || (occupied.has(pos) ? 'occupied' : blocked(pos)) ||
      (cover[pos] ? null : 'outside');
    const own = beds.find(pos=>s.tiles[pos].bedOwner===id);
    if (own != null) {
      const blocker = problem(own);
      advice.reason = bedReasons[blocker] ?? '';
      advice.assigned = {pos:own,usable:!blocker,covered:!!cover[own],blocker,reason:advice.reason};
      if (!blocker) return advice;
    }
    const free = beds.filter(pos=>cover[pos] && s.tiles[pos].bedOwner == null && !problem(pos));
    const pos = preferredBed(s,previous,free,c);
    if (pos != null) {
      advice.alternative = {pos};
      if (!advice.assigned) advice.reason = 'Место для сна пока не закреплено.';
    }
    return advice;
  }
  function reserveBed(s,id,pos) {
    // An ordinary owner change can reassign a bed. This shortcut can only
    // accept a still-current suggestion on behalf of this camp's resident.
    return Number.isInteger(pos) && bedAdvice(s,id)?.alternative?.pos === pos && setBedOwner(s,pos,id);
  }
  function pledgeBed(s) {
    const p = pledgeStatus(s);
    if (p?.type !== 'bed') return null;
    const advice = bedAdvice(s,p.target);
    if (advice?.alternative) return {pos:advice.alternative.pos,usable:true,assigned:false};
    if (!advice?.assigned) return null;
    const {pos,usable,covered} = advice.assigned;
    return usable ? {pos,usable,assigned:true} : {pos,usable,assigned:true,covered};
  }
  function resolvePledge(s,outcome) {
    const p = s.pledge;
    const speaker = s.colonists.find(c => !c.dead && c.id === p.speaker);
    delete s.pledge;
    s.nextPledge = s.tick + DAY * (outcome === 'passed' ? 2 : 5);
    if (outcome === 'passed') return;
    if (outcome === 'left' || !speaker) {
      if (p.accepted != null) note(s,'Обещание снято. Семья или состав лагеря изменились.','story','people',pledgeFocus(p));
      return;
    }
    const delta = pledgeEffects[outcome];
    const child = p.type === 'food' && (s.children?.find(c=>c.id===p.target) ?? s.colonists.find(c=>c.id===p.target));
    const what = p.type === 'bed' ? 'час сна под крышей' : 'завтраки · ' + child.name;
    const status = outcome === 'kept' ? 'Обещание сдержано' : outcome === 'missed' ? 'Срок обещания истёк' : 'Обещание отозвано';
    const label = status + ' · ' + what;
    const before = Math.round(speaker.mood);
    speaker.mood = clamp(speaker.mood + delta);
    Civ.remember(s,speaker,label);
    const entry = note(s,speaker.name + ' · ' + label + '. Настроение ' + before + ' → ' + Math.round(speaker.mood) + '.',
      delta>0?'good':'bad','people',pledgeFocus(p));
    entry.pledge = { type:p.type, asked:p.asked, outcome };
  }
  function answerPledge(s,order) {
    const p = pledgeStatus(s);
    if (!p || p.asked !== order.asked || p.target !== order.target) return false;
    if (order.action === 'accept' && !p.active && s.tick < p.due) {
      s.pledge.accepted = s.tick;
      s.pledge.due = (Math.floor(s.tick / DAY)+3)*DAY;
      note(s,p.name + ' · Лагерь обещает ' + (p.type === 'bed' ? 'час сна в постели под крышей.' :
        'завтрак на два рассвета подряд.'),'story','people',pledgeFocus(p));
      return true;
    }
    if (order.action === 'pass' && !p.active) { resolvePledge(s,'passed'); return true; }
    if (order.action === 'assign' && p.active && p.type === 'bed') return reserveBed(s,p.target,order.pos);
    if (order.action === 'withdraw' && p.active) { resolvePledge(s,'withdrawn'); return true; }
    return false;
  }
  function proposePledge(s) {
    if (s.pledge || s.result || s.threats.active || s.tick < (s.nextPledge ?? 0)) return;
    const crew = campCrew(s).filter(c => !c.casualty && !c.bondage);
    const request = {asked:s.tick,due:s.tick+DAY,progress:0};
    for (const child of s.children ?? []) {
      if (childMealOutcome(s,child.id)!==false || !crew.some(c=>c.id===child.mentor)) continue;
      s.pledge = {...request,type:'food',target:child.id,speaker:child.mentor};
      note(s,child.name + ' · Не хватило завтрака. Опекун просит помочь с едой.','story','people',pledgeFocus(s.pledge));
      return;
    }
    let resident, worst = 1;
    for (const c of crew) {
      const row = s.dayReport?.people[c.id];
      if (!row || row.bedded || row.hut) continue;
      const poor = (row.outside ?? 0) + (row.onFloor ?? 0);
      if (poor > worst || poor === worst && resident && c.mood < resident.mood) { resident=c; worst=poor; }
    }
    if (!resident) return;
    const outside = !!s.dayReport.people[resident.id].outside;
    s.pledge = {...request,type:'bed',target:resident.id,speaker:resident.id,outside};
    note(s,resident.name + (outside?' ночует под открытым небом.':' спит на полу.') +
      ' Просит место под крышей.','story','people',pledgeFocus(s.pledge));
  }
  function updatePledge(s) {
    const dawn = s.tick % DAY === 0;
    if (s.pledge) {
      const p = pledgeStatus(s);
      if (!p) return resolvePledge(s,'left');
      if (!p.active) {
        if (s.tick>=p.due || p.type==='bed' && s.routineHours?.people[p.target]?.bedded) resolvePledge(s,'passed');
        return;
      }
      if (dawn && p.type==='food') {
        const fed=childMealOutcome(s,p.target);
        const grown=!s.children?.some(c=>c.id===p.target);
        if (grown && !fed) return resolvePledge(s,'left');
        s.pledge.progress=(!fed ? 0 : grown ? 2 : p.progress+1);
      }
      if (s.pledge.progress>=2) return resolvePledge(s,'kept');
      if (dawn && p.waiting) s.pledge.due+=DAY;
      if (s.tick>=s.pledge.due) resolvePledge(s,'missed');
    } else if (dawn) proposePledge(s);
  }
  function closeRoutine(s) {
    const book = s.routineHours;
    if (!book || book.day !== Math.floor(s.tick / DAY)) { delete s.dayReport; return; }
    const rows = Object.values(book.people);
    for (const row of rows) delete row.trip;
    const freight = book.trips.freight;
    if (freight) freight.traffic = freight.path.slice(1).map((cell,i) =>
      book.traffic?.[freightEdge(freight.path[i],cell)] ?? 1);
    const prior = s.dayReport;
    const totals = sumRoutine(rows);
    s.dayReport = { day:book.day, observed:s.tick - book.start + 1, people:book.people, trips:book.trips,
      walking:totals.walking, total:totals.total };
    if (book.tableTalks) s.dayReport.tableTalks = book.tableTalks;
    if (book.winter) s.dayReport.winter=book.winter;
    if (s.warmCare && s.warmCare.tick>=book.start-1 && s.warmCare.tick<s.tick) {
      (s.dayReport.winter ??= {}).warmth={...s.warmCare};
    }
    // Track real distance on both legs, including extra steps from a cart.
    // The surface is sampled on the walk, before any subsequent construction.
    if (book.freight && totals.travel.freight) {
      s.dayReport.freight = {...book.freight,ticks:totals.travel.freight};
    }
    if (prior?.day === book.day - 1 && prior.observed === DAY && s.dayReport.observed === DAY) {
      s.dayReport.previous = { walking:prior.walking, total:prior.total };
      if (s.dayReport.freight?.steps && prior.freight?.steps) {
        s.dayReport.priorFreight = {steps:prior.freight.steps,ticks:prior.freight.ticks};
      }
    }
    delete s.routineHours;
  }
  function routineReport(s, id) {
    const book = s.dayReport;
    if (!book || id != null && !Object.hasOwn(book.people,id)) return null;
    const totals = sumRoutine(id == null ? Object.values(book.people) : [book.people[id]]);
    if (id == null && book.tableTalks) totals.meals.talks = book.tableTalks;
    return { day:book.day, observed:book.observed, ...totals,
      freight:id == null ? book.freight : undefined, priorFreight:id == null ? book.priorFreight : undefined,
      previous:id == null ? book.previous : undefined, trips:id == null ? book.trips : undefined };
  }
  function stepColony(s, everyone) {
    houseCaptives(s);
    tendCaptives(s);
    if (s.tick % DAY === 0) {
      ageResidents(s);
      if (s.children?.length) { findGuardians(s); growChildren(s); }
      if (s.expecting?.length) welcomeBirths(s);
      updateCouples(s);
    }
    if (s.grid?.priority !== 'industry') runIndustry(s);
    const profile = modeOf(s), group = campCrew(s);
    runtime.get(s).shifts = Math.min(4, Math.max(1, Math.ceil(group.length / 30)));
    irrigate(s);
    ageCargo(s, group);
    for (const c of group) if (c.combatRole) updateRoleWeapon(s,c);
    applyChallenges(s, group);
    moveThreats(s, group, everyone);
    runtime.get(s).foodHazards = null;
    runtime.get(s).routeHazards = null;
    runtime.get(s).field = battlefield(s, everyone);
    discoverTracks(s,group);
    followTracks(s);
    updateHuntOuting(s,group);
    scheduleFoodHunt(s);
    const hostiles = activeAnimals(s).filter(attackableHostile);
    const zones = workZones(s);
    for (const c of group) if (zones.blocked.size || c.task?.wildlife != null) returnFromDanger(s,c,zones);
    const cold = frostHours(s);
    const heat = s.weather === 'heat' ? temperatureSurvey(s) : null;
    const climate = cold ? roomClimate(s) : null;
    const shelter = shelterHours(s) ? climate?.indoors ?? indoorTiles(s) : null;
    const hasRoof = shelter?.includes(true);
    const hutBeds = shelter || s.tick % DAY >= 37 ? legacyBeds(s) : 0;
    const roof = s.tick % DAY >= 37 ? climate?.indoors ?? indoorTiles(s) : null;
    const skipped = [];
    const rationedMeal = skipLunch(s.tick,s.rations);
    const mealtime = regularMealtime(s.tick,s.weather);
    const warmMeal = mealtime && !rationedMeal && shelteredDining(s);
    assignRescues(s, group);
    dispatchGuardPlan(s);
    respondToAttack(s,group,hostiles);
    assignFirefighters(s, group);
    gatherForPatients(s, group);
    gatherBeforeStarvation(s,group);
    gatherForWarmth(s,group,shelter,hutBeds);
    planEvening(s,group);
    // Visitors still need meals and shelter while their trip replaces normal work.
    const travelers = living(s).filter(c => eatsOnRoad(s,c));
    const sharing = packSupper(s);
    for (const [i, c] of [...group, ...travelers].entries()) {
      if (c.dead) continue;
      const travelingOnMap = i >= group.length;
      if (c.task?.watch) {
        if (guardingThreat(s)) delete c.task.watch;
        else if (watchPost(s,c)!==c.task.pos || sleepDue(s,c)) c.task=null;
      }
      dailyNeeds(s,c);
      if (c.casualty) {
        if (!travelingOnMap) recordRoutine(s,c,null);
        const { deadline, stabilizedAt } = c.casualty;
        if (c.hp <= 0 || stabilizedAt === undefined && s.tick >= deadline) {
          c.hp = 0;
          dieSettler(s, c, group, ['untreated']);
        }
        else if (stabilizedAt !== undefined && s.tick >= stabilizedAt + 12 && !rescueWorker(s, c) && !rescueHazards(s).has(c.pos)) {
          finishRescue(s, c);
        }
        continue;
      }
      const urgentMeal = c.hunger >= 48 && (mealtime || s.tick % 4 === 0 || c.hp <= 3);
      const ate = c.childhood?.graduated === s.tick ||
        urgentMeal && eatAvailableRation(s, c, warmMeal && !travelingOnMap, true);
      if (ate && c.task?.job === 'eat') c.task = null;
      if (!travelingOnMap && urgentMeal && !ate) beginMeal(s, c, true);
      if ((rationedMeal || sharing===c) && !ate) {
        c.hunger = clamp(c.hunger + 12);
        c.mood = clamp(c.mood - 8);
        if (rationedMeal && !travelingOnMap) routineRow(s,c).cut = 1;
      } else if (mealtime && !ate && c.task?.job !== 'eat' && (travelingOnMap || !beginMeal(s, c)) && !eatAvailableRation(s, c, warmMeal && !travelingOnMap)) {
        missMeal(s,c,travelingOnMap);
        skipped.push(c.name);
      }
      const oldHut = legacyShelter(s, c, i, hutBeds);
      const exposed = roof && !roof[c.pos] && !oldHut;
      const { friend, tension, company } = nearbyBonds(s, c, group.filter(other => !other.dead));
      const companyMood = (c.trait === 'social' && company ? .17 : 0) + (friend ? .16 : 0) - (tension ? .2 : 0);
      const scenery = travelingOnMap ? 0 : surroundings(s, c.pos).mood;
      const overheating = heat ? Math.max(0, heat.read(c.pos) - 30) : 0;
      if (overheating) c.energy = clamp(c.energy - overheating * .14);
      // Shared meals and time spent together indoors provide some respite even
      // while a shortage makes a longer outing impossible.
      const sheltering = c.task?.job === 'shelter' && !c.task.path.length;
      const dining = c.task?.job === 'eat' && c.task.eating;
      const restingIndoors = ['rest','convalesce'].includes(c.task?.job) && c.task.pos === c.pos &&
        relaxation(c) < 33 && indoorTiles(s)[c.pos] && sleepFurniture(s.tiles[c.pos].type);
      if (sheltering || dining) c.recreation = clamp(relaxation(c) + (company ? 2.4 : 1.2));
      else if (restingIndoors) c.recreation = Math.min(33,relaxation(c) + 1.2);
      else if (!travelingOnMap && !['rest','recover','leisure','convalesce'].includes(c.task?.job)) {
        c.recreation = clamp(relaxation(c) - (c.trait === 'social' ? .74 : .62));
      }
      c.mood = clamp(c.mood + .17 + restMood(s,c) + scenery + roomMood(s,c,s.tick-1) + moodFromLeisure(c) + companyMood + rank(c, 'resolve') * .06 - c.hunger / 125 - (c.sick ? .24 : 0) -
        (exposed ? .55 : 0) - (rainy(s) && c.trait !== 'calm' ? .13 : 0) - overheating * .055);
      if (c.sick) c.sick--;
      if (!c.sick && c.trackedBruise) delete c.trackedBruise;
      const room = cold ? shelterAt(s, c.pos, climate) : null;
      const exposure = cold ? profile.chill * exposureRate[oldHut && room === 'outside' ? 'covered' : room] *
        (has(c, 'linings') ? .6 : 1) : 0;
      const atRest = c.task?.job === 'convalesce' && c.task.pos === c.pos && !c.task.path.length;
      const protectedRest = atRest && (climate?.indoors ?? indoorTiles(s))[c.pos];
      const bedRest = atRest ? protectedRest ? (medicalBed(s.tiles[c.pos]) ?
        (discovered(s, 'clinics') ? 1.8 : .9) * hygieneRate(s,c.pos,'recovery') : .54) : .14 : 0;
      const hungerLoss = c.hunger >= 48 ? .76 + (c.hunger - 48) * .017 : 0;
      const recovery = c.sick ? (c.trait === 'careful' ? -.29 : -.52) - (c.ailment === 'frost' ? .24 : 0) : .29;
      c.hp = clamp(c.hp + recovery + bedRest - exposure - hungerLoss);
      const shift = runtime.get(s);
      shift.routineTask = null;
      if (c.hp <= 0 || c.fatalAttack?.tick === s.tick) {
        c.hp = 0;
        const causes = [];
        if (hungerLoss) causes.push('hunger');
        if (exposure) causes.push('cold');
        if (recovery < 0) causes.push(c.ailment ?? 'illness');
        dieSettler(s, c, group, causes);
      }
      else if (travelingOnMap) continue;
      else if (journeyOf(s, c)) walkToTrail(s, c, journeyOf(s, c));
      else if (!defendAgainstHostiles(s, c, hostiles)) {
        if (!committed(c)) {
          updateRecovery(s, c);
          if (hasRoof && !oldHut && c.task?.wildlife == null) seekShelter(s, c, shelter);
        }
        updateStrain(s, c, friend);
        if (c.lastRelief?.tick===s.tick || !stomachUpset(s,c,group)) work(s, c, friend, i);
      }
      if (!c.dead) {
        const task=shift.routineTask || c.task;
        updateSleep(s,c,shift.asleep===c);
        recordRoutine(s,c,task);
      }
      if (!c.dead && c.injuries) {
        const walked = c.pos !== c.from;
        const loaded = runtime.get(s).handWork?.has(c) || walked && !!c.carry;
        const sleeping = atRest || c.task?.job === 'rest' && c.task.pos === c.pos;
        const bed = sleeping && !walked && sleepFurniture(s.tiles[c.pos].type) && indoorTiles(s)[c.pos];
        if (Health.advance(c,bed ? medicalBed(s.tiles[c.pos]) ? 6 : 4 : 0,loaded,walked))
          Civ.remember(s,c,'Снова в строю · ограничения сняты');
      }
      if (c.pos !== c.from) {
        c.facing = settlerFacing(c);
        c.lastMovedAt = s.tick;
      }
    }
    if (s.tick % DAY === 0) closeRoutine(s);
    updatePledge(s);
    if (s.children?.length) stepChildren(s, group);
    finishEvening(s,group);
    separateStandingPeople(s);
    resolveThreat(s);
    deliverFerryParcel(s);
    updateStation(s);
    updateDoors(s, group);
    shareWarmth(s,group);
    if (skipped.length) {
      const warning = 'Без трапезы остались: ' + skipped.join(', ') + '.';
      if (!s.log.some(entry => entry.tick > s.tick - DAY && entry.text === warning)) note(s, warning, 'bad', 'camp', { panel: 'foodPlan' });
    }
    if (s.tick % DAY === 35) updateBonds(s, campCrew(s));
    const traveling = !!s.trails?.active;
    updateJourney(s);
    if (traveling && !s.trails.active) separateStandingPeople(s);
    updateSettlement(s);
    if (!s.world) vision(s);
    if (living(s).length) {
      if (s.tick === s.signal?.due) note(s, 'Помощь прибыла. Эвакуироваться можно через меню экспедиции.', 'good', 'camp', { panel: 'mission' });
      rollIncident(s, traveling);
    }
    if (s.autoColony && s.event && !s.result) autoEvent(s);
  }
  function finish(s, meta, won = false, abandoned = false) {
    return finishWithEnding(s, meta, won ? 'rescue' : abandoned ? 'retreat' : 'lost');
  }
  function finishWithEnding(s, meta, ending) {
    if (s.world || s.result) return false;
    releaseGuard(s);
    const won = ['rescue', 'settled', 'station'].includes(ending), abandoned = ending === 'retreat';
    const survived = Math.floor(s.tick / DAY);
    const bonus = won || (!abandoned && survived >= 7) ? modeOf(s).bonus : 0;
    const totalEmbers = abandoned && survived === 0 ? 0 : 1 + Math.floor(survived / 3) + (won ? 3 : 0) + bonus;
    const embers = Math.max(0, totalEmbers - (s.thawCredit ?? 0));
    const trip = s.trails?.active;
    if (trip) {
      const guide = s.colonists.find(c => c.id === trip.guide && !c.dead);
      if (guide) note(s, guide.name + ' не успевает вернуться с похода к концу экспедиции.', 'story', 'trails');
      s.trails.active = null;
    }
    s.result = { won, survived, embers, ending };
    s.offers = []; s.event = null; s.story = null; s.pause = true;
    if (s.incidents) delete s.incidents.active;
    meta.embers += embers; meta.runs++; meta.wins += Number(won);
    meta.best = Math.max(meta.best, survived);
    meta.rescues = (meta.rescues ?? 0) + Number(ending === 'rescue');
    const history = meta.history ??= [];
    const party = s.colonists.map(c => ({ name: c.name, job: c.job, dead: c.dead, perks: c.perks.length,
      ...(c.dead ? { death: settlerDeath(s, c) } : {}) }));
    const trail = (s.trails?.completed ?? []).map(({site, guide, loot, injured}) => ({ site, guide, loot: { ...loot }, injured }));
    const highlights = new Set([
      ...s.log.filter(entry => entry.kind === 'journey' || entry.scope === 'people').slice(0, 5),
      ...s.log.filter(entry => entry.kind === 'bad' && entry.scope === 'camp').slice(0, 3)
    ]);
    const notable = (highlights.size ? s.log.filter(entry => highlights.has(entry)) : s.log.slice(0, 4)).reverse();
    history.unshift({
      number: meta.runs, seed: s.seed, ...(s.mapVersion ? { mapVersion: s.mapVersion } : {}), mode: s.mode ?? 'valley', scenario: s.scenario ?? 'standard',
      profession: s.profession ?? 'build', kit: s.kit ?? 'balanced', ending, survived, embers, party, trail, highlights: notable,
      colonyCount: s.colonyCount,
      ...(s.colonySlots ? { colonySlots: [...s.colonySlots] } : {}),
      ...(s.eraProgression ? { eraProgression: true } : {}),
      ...(s.roadStation ? { station: { ...s.roadStation.receipts, missed: s.roadStation.missed, winterDelivery: s.roadStation.winterDelivery } } : {})
    });
    if (history.length > 24) history.length = 24;
    return true;
  }
  function unlock(meta, id) {
    const item = unlocks.find(u => u.id === id);
    if (!item || meta.unlocked.includes(id) || meta.embers < item.cost) return false;
    meta.embers -= item.cost; meta.unlocked.push(id);
    return true;
  }
  return { W, H, DAY, WINTER_DAYS, home, campPosition, settlerFacing, jobs, workTypes, workPriorities, workType, workPriority, setWorkPriority,
    traits, perks, perkRarityWeights, perkLink, perkValue, rankValue, redraw, unlocks, builds, weather, ailments, focusLabels, fireAt, fireStatus, prioritizeFire, setAutoColony,
    emptyMeta, create, advance, pick, chooseEvent, describeStory, describeIncident, bond, bondLabel, setOrder, unlock, finish, day, living, shelters, xpTarget, decisionReason,
    settlerDeath, deathReason, healthAlerts, healthAlertLabels, departureStatus, friendSupport, remembrance, mourners,
    prepareTrails, campCrew, away, journeyOf, journeyQuote, sendJourney, recallJourney, describeJourney, ferryStatus, sendFerryParcel,
    buildings, protectedFood, roofedFood, floodLoss, hasLens, buildRestriction, buildingSupply, constructionQueue, signalStatus, lightSignal, evacuate,
    settlementStatus, startSettlement, settle, stationEnabled, stationStatus, stationWarehouses, stationTravelers, assignStation, answerStation, finishStation,
    campReadiness, housingStatus, foodRecovery,
    modes, modeOf, endings, codeFor, seedFromCode, mapFromCode, gameTimeScale, tickDuration, speedOptions, setSpeed, tempoDefaults, tempo, setTempo, strikeInterval,
    project, settlementReport, foodOutlook, rationForecast, winterPlan, welcomeForecast, campSuggestion, rations, setRations,
    modular, migrateRoofs, enclosedTiles, indoorTiles, indoorBeds, indoorFurniture, shelterAt, canPlace, removable, legacyBuildings, assignedBed, bedOwner, setBedOwner, bedUse, bedAdvice, sleepSchedule, shifts, shiftOf, sleepHours, tired, rested, restMood, medicalBed, regularBed,
    outsideTemperature, temperatureSurvey, temperatureAt, seasonTransition:Climate.transition,
    warmRoomStatus, suggestWarmRoom, setWarmRoom,
    deviceStatus, roomClimateControl, isLit:Climate.isLit, firesideLit, firesideStatus,
    footprintSizes, footprintRestriction, buildingFootprint, buildingAnchor, buildingCells, buildRotation, productionCell,
    canReinstall, reinstallReason, reinstallCells, queueReinstall, cancelReinstall, carryPlan,
    kitchenFootprint, kitchenAnchor: buildingAnchor, kitchenCells: buildingCells,
    plantJob, canUproot, berryBush, berriesReady, berryStock, crops, fieldCrops, fieldCrop, plantedCrop, setFieldCrop, fieldDirectory, cropStock,
    cropStage, cropStatus, cisternStatus, gleanStatus, gleanOptions, setGlean,
    technologies, researchByBuild, buildTopic, researchStatus, researchSupply, foundryPlan, researchAccess, setResearch, driedStock, driedReserve, household, populationLimit,
    familyStatus, familyPlan, childSheltered, childMealOutcome, supperOptions, ageStatus:Generations.ageStatus, population:Generations.size, childActivities:Generations.activities,
    growingDays:Generations.growingDays, infant:Generations.infant, pregnancyDays:Generations.pregnancy, relatives:Generations.relatives,
    childhoodPreference:Generations.preference,
    childhoodDays:Generations.childhood, startingExperience:Generations.startingExperience,
    lines: Civ.lines, industryStatus, flightStatus, eras: Civ.eras, eraIndex, powerBuildings, gridStatus,
    roomReport, roomMood, ownsGrime, absorbable, kitchenSafety, workProgress, beauty, cargoBeauty, objectBeauty, beautySurvey, surroundings, relaxation, pastimes, canPlanLeisure, planLeisure, moodFromLeisure, crisis,
    expandSave, landmarks, mapSites, landmarkPosition, gathering, fishingStatus, materials, material, blueprint, prioritizeOrder, placementCells, queuePlacement,
    vision, exploredCell, teamColors, neutralColor, factionColor, prepareFactions, knownFactions, visibleVisitors, factionRelation, factionBonds, recruitment, factionTrade, tradeStatus, tradeProposal, oreTrades, factionAction, prisonerAction, prisonerStatus, findPrisonBed, prisonBedHint,
    colonyCommand, ownerOf, colonyId, colonies, relation, acquainted, reliefStatus,
    buildLayer, layerOrders, cancelLayerOrder,
    walls, entrances, floors, furniture, rotatableBuilds, heatedBeds, setDoorHold, doorAmount, settlerStride, settlerPoint, settlerMotion,
    recipes, smeltable, smeltLimit, smeltQuote, smeltStatus, setSmelt, setCut, equipment, equipmentSlots, equipmentItems, equipped, equipmentOrder, setEquipmentOrder, unequip, gearStatus, gearBenchPlanned,
    tactics, tacticalStatus, tacticalTargets, orderTactic, combatRoles, weaponKind, roleWeapon,
    species, activeAnimals, domesticated, penInfo, herdRefuge, shelterPlan, herdReadiness, keeperVisit, livestockFeeding, milkStock, animalName, animalWorkDen, animalRestriction, orderAnimal,
    dailyHabits:Life.needs, amenities:Life.amenities, toiletStatus, sanitationReport, routineReport, freightPlan, pledgeStatus, pledgeBed,
    animalMind:Life.animalMind, tameable:Life.tameable,
    setFoodHunt, foodHuntEnabled, foodHuntStatus, visibleTracks, huntSigns, trackGame, setHuntOuting, huntOutingBlock, huntLimits, campHuntRange, diningPlan, cookingBatch,
    tameCost, milkAmount, takeEffects, workActivity, landingPlan, pioneerKits, haulLabels, prioritizePile, cargoCondition, stockpileFilters, stockpileCells, setStockpileRules,
    renameStockpile, stockpileDirectory,
    zoneAt, zoneCells, inZone, zoneEditCells, editZone,
    animalHP, animalBehavior, activeHostile, attackableHostile, threatStatus, meats, meatStock, mealPolicies, kitchenMealTarget, setMealPolicy,
    accessibleDeposits, distance, findPath: (s, start, goal, adjacent) => findPath(s, start, goal, adjacent, undefined, true),
    assignPatrol, recallPatrol, setDraft, orderMove, planMoveGroup, orderMoveGroup, canPursue, orderAttack, fieldCommands, orderFieldWork, orderConstruction, passable, standable,
    attackName, attackReputation, personFocus, onMapAnimal,
    availableGuards, orderGuard, releaseGuard: recallGuardLine, guardStatus, slingCells,
    attackResponse, guardPlanPosts, guardPlanEntry, guardPostRestriction, setGuardPost, removeGuardPost, recallGuardPost,
    raidShelterStatus, raidShelterRestriction, setRaidShelter,
    setGuardPlanAuto, deployGuardPlan, plannedSlingCells,
    recoveryNeeded, isRecovering, canRecover, setRecovery, casualtyStatus, prioritizeRescue, illnessWorkRate, medicalPlan,
    injuryStatus:Health.status,
    stackAt, stackLimit, mealCount, carcasses, carcassCount, isBody, bodyKey, bodyOwner, bodyLocation, setBodyOrder, hasOpenGrave, cargoLabel };
});
