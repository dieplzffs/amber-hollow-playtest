(function (root, createEngine) {
  'use strict';
  const T = typeof module !== 'undefined' ? require('./trail.js') : root.ColonyTrail;
  const classic = createEngine(96, 72, T);
  let frontier;
  const forMap = version => version === 3 ? (frontier ??= createEngine(250, 250, T)) : classic;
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
    if (!state?.terrain) return state;
    const { terrain: { palette, cells, details }, ...saved } = state;
    const tiles = Array.from(cells, cell => ({ ...palette[cell.charCodeAt(0) - 256] }));
    for (const [pos, extra] of details) Object.assign(tiles[pos], extra);
    return { ...saved, tiles };
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Colony = api;
})(globalThis, function (W, H, T) {
  'use strict';
  const oldW = 18, oldH = 15, west = 5, north = 5;
  const coreW = 34, coreH = 25;
  const valleyW = 56, valleyH = 42;
  const DAY = 48, WINTER_DAYS = 14, SEASON_CYCLE = 28;
  const skillCurveVersion = 3;
  const largeMap = W === 250;
  const jobs = { wood: 'Лесоруб', farm: 'Фермер', build: 'Плотник', heal: 'Лекарь', forage: 'Следопыт', cook: 'Повар' };
  const workTypes = {
    firefight: { name: 'Тушение пожаров', detail: 'Срочная работа у огня. Опыт начисляется за потушенные очаги.', icon: 'bucket' },
    combat: { name: 'Бой', detail: 'Защита поселенцев и дозоры у логов', icon: 'hunt' },
    wood: { name: 'Рубка', detail: 'Деревья и расчистка перед стройкой', icon: 'wood' },
    farm: { name: 'Земледелие', detail: 'Посев полей и сбор урожая', icon: 'food' },
    mine: { name: 'Добыча', detail: 'Камень, медная и железная руда', icon: 'stone' },
    build: { name: 'Строительство', detail: 'Постройка, ремонт и разборка', icon: 'hammer' },
    haul: { name: 'Перенос', detail: 'Доставка припасов на склад', icon: 'stockpile' },
    cook: { name: 'Готовка', detail: 'Разделка, приготовление блюд и сушка мяса', icon: 'food' },
    heal: { name: 'Медицина', detail: 'Спасение раненых, лечение и сбор лекарственных трав', icon: 'meds' },
    forage: { name: 'Собирательство', detail: 'Ягоды, рыбалка, стоянки и дальние походы', icon: 'compass' },
    hunt: { name: 'Охота', detail: 'Охота на отмеченных зверей', icon: 'hunt' },
    tame: { name: 'Уход за животными', detail: 'Приручать коз, отводить в загоны, кормить и доить', icon: 'goat' },
    craft: { name: 'Ремесло', detail: 'Плавка, камнеобработка, снаряжение и исследования', icon: 'hammer' }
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
    ['braceShield', 'Встречный блок', 'Обычная', 'Первый укус в каждом бою с волком полностью блокируется.', 'combat'],
    ['sweep', 'Круговой удар', 'Редкая', 'Каждый удар задевает второго волка рядом на 3 урона.', 'combat'],
    ['rally', 'Держать строй', 'Эпическая', 'Победа над волком восстанавливает 10 здоровья бойцу и его товарищам рядом.', 'combat'],
    ['riposte', 'Ответный выпад', 'Редкая', 'После укуса волка с шансом 30% боец отвечает ударом на 3 урона.', 'combat'],
    ['breakStride', 'Сбить шаг', 'Редкая', 'Дальний удар пикой или пращой задерживает движение выжившей цели на два хода и открывает её для «Удара в просвет» на восемь. Повторно действует на ту же цель через восемь ходов.', 'combat'],
    ['interpose', 'Прикрытие', 'Редкая', 'Боец на посту или в боевом режиме может прикрыть поселенца на соседней клетке готовым щитом.', 'combat', 'interpose'],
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
    ['firmFootingCombat', 'Устойчивый шаг', 'Обычная', 'Первый удар после перемещения наносит на 1 урон больше.', 'combat'],
    ['catchBreath', 'Ровное дыхание', 'Редкая', 'После удара поселенец возвращает себе 1 единицу сил.', 'combat'],
    ['heavyAxe', 'Тяжёлый замах', 'Редкая', 'Рубка требует больше времени между ударами. Каждый удар даёт на 80% больше работы.', 'wood'],
    ['heavyHammer', 'Кованый молот', 'Редкая', 'Строитель дольше замахивается и выполняет на 80% больше работы ударом.', 'build'],
    ['measuredThrust', 'Выверенный выпад', 'Редкая', 'Первый удар пикой по новой цели наносит на 2 урона больше. После усиленного выпада нужно на один такт больше для восстановления.', 'combat'],
    ['mendingLight', 'Чистый свет', 'Редкая', 'Посох лечит на 4 здоровья больше и дополнительно восстанавливает силы.', 'combat'],
    ['coppice', 'Лесная поросль', 'Обычная', 'Срубленное дерево вырастает из пня вдвое раньше. Расчищенный под стройку участок остаётся свободным.', 'wood'],
    ['timberRelay', 'От ствола к стволу', 'Редкая', 'После рубки сразу берётся за соседнее отмеченное дерево. Первые 2 единицы работы уже выполнены.', 'wood'],
    ['seedExchange', 'Севооборот', 'Обычная', 'Если назначили другую культуру, после сбора фермер сразу засевает её. Новый урожай созревает на 30% раньше.', 'farm'],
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
    ['coverLine', 'Щит держит строй', 'Обычная', 'Когда поселенец смягчает удар щитом или полностью блокирует его, бойцы в двух клетках восстанавливают 6 сил.', 'combat'],
    ['pikeVolley', 'Удар в просвет', 'Редкая', 'Пика или праща использует открывшийся после «Сбить шаг» просвет и наносит на 2 урона больше. Один усиленный удар на каждый просвет.', 'combat'],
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
    barricade: { name: 'Плетёный заслон', cost: 2, time: 4, text: 'Пропускает поселенцев и задерживает наступающих врагов на два такта' },
    floor: { name: 'Дощатый пол', cost: 1, time: 2, text: 'Настил под мебелью и в проходах' },
    roof: { name: 'Крыша', cost: 1, time: 3, text: 'Укрытие над клеткой' },
    stoneFloor: { name: 'Каменный пол', cost: 1, material: 'stone', time: 3, text: 'Плиты под мебелью и в проходах' },
    sleepSpot: { name: 'Спальное место', cost: 0, time: 1, text: 'Место для сна на земле. Под крышей защищает от непогоды' },
    bed: { name: 'Кровать', cost: 4, time: 5, text: 'Одно место для сна в закрытом помещении' },
    table: { name: 'Обеденный стол', cost: 5, time: 5, text: 'Место для еды. Поставьте рядом лавку, чтобы поселенцы могли сесть' },
    bench: { name: 'Лавка', cost: 1, time: 2, text: 'Одно место для еды рядом с обеденным столом. Под крышей улучшает настроение' },
    smelter: { name: 'Плавильня', cost: 8, material: 'stone', time: 9, text: 'Перерабатывает руду и древесину в металл' },
    stove: { name: 'Медная жаровня', cost: 3, material: 'copper', time: 5, text: 'Греет спящих в закрытой комнате' },
    pen: { name: 'Метка загона', cost: 1, time: 2, text: 'Поставьте внутри замкнутой ограды с калиткой' },
    kitchen: { name: 'Плита для готовки', cost: 6, time: 6, text: 'Повар готовит здесь блюда из сырых продуктов' },
    butcherTable: { name: 'Разделочный стол', cost: 5, time: 5, text: 'Поселенцы приносят туши и разделывают их на сырое мясо' },
    shelf: { name: 'Складская полка', cost: 4, time: 4, text: 'Добавляет 8 порций к защищённому запасу в закрытой комнате' },
    hospitalBed: { name: 'Больничная кровать', cost: 7, time: 7, text: 'Под крышей ускоряет восстановление. Лекарства дают больше здоровья' },
    lamp: { name: 'Медный светильник', cost: 1, material: 'copper', time: 3, text: 'Освещает участок после заката' },
    stonecutter: { name: 'Камнерезный стол', cost: 8, time: 8, text: 'Превращает 2 камня в 3 блока для стройки' },
    gearBench: { name: 'Верстак снаряжения', cost: 7, time: 7, text: 'Ремесленник изготовит щиты, пики и пращи для выбранных поселенцев' },
    researchBench: { name: 'Стол исследователя', cost: 6, time: 6, text: 'Ремесленники изучают выбранный проект' },
    dryingRack: { name: 'Сушилка для мяса', cost: 4, time: 5, text: 'Сушит сырое мясо. В сухом месте сушёное мясо не портится' },
    cistern: { name: 'Бочка для полива', cost: 5, time: 5, text: 'Собирает дождь под открытым небом или наполняется рядом с водой. Поливает посевы в трёх клетках' },
    grave: { name: 'Могила', cost: 0, time: 4, text: 'Место для погребения одного поселенца' },
    blockWall: { name: 'Стена из блоков', cost: 2, material: 'blocks', time: 4, text: 'Ровная кладка из тёсаного камня' },
    tileFloor: { name: 'Плиточный пол', cost: 1, material: 'blocks', time: 2, text: 'Тёсаная плитка для комнат и проходов' }
  };
  const technologies = {
    preservation: { name: 'Сухие припасы', work: 24, unlock: 'dryingRack', text: 'Сушёное мясо хранится без потерь в сухом месте и остаётся обычной едой.' },
    irrigation: { name: 'Полив полей', work: 30, unlock: 'cistern', text: 'Бочка подаёт воду к ближайшим растущим посевам и ускоряет созревание.' },
    trailcraft: { name: 'Разметка троп', work: 32, plan: 'survey', text: 'Путник оставляет метки по дороге. Выход занимает больше времени, обратный путь короче, а риск травмы снижается.' }
  };
  const researchByBuild = Object.fromEntries(Object.entries(technologies).filter(([, tech]) => tech.unlock)
    .map(([id, tech]) => [tech.unlock, id]));
  const legacyBuildings = ['hut', 'pantry', 'infirmary'];
  const walls = ['wall', 'stoneWall', 'ironWall', 'blockWall'];
  const entrances = ['door', 'fenceGate'];
  const floors = ['floor', 'stoneFloor', 'tileFloor'];
  const furniture = [...entrances, 'pen', 'sleepSpot', 'bed', 'table', 'bench', 'stove', 'shelf', 'hospitalBed', 'lamp', 'grave', 'barricade', 'cistern'];
  const footprintSizes = { sleepSpot: [1, 2], bed: [1, 2], hospitalBed: [1, 2], table: [1, 2],
    shelf: [2, 1], kitchen: [3, 1], researchBench: [2, 1], dryingRack: [2, 1], butcherTable: [3, 1], stonecutter: [3, 1], smelter: [3, 1], gearBench: [3, 1] };
  const rotatableBuilds = [...entrances, ...Object.keys(footprintSizes)];
  const productionJobs = new Set(['smelt', 'cutStone', 'cook', 'makeGear', 'research', 'dryMeat', 'butcher']);
  const productionBuildings = new Set(['smelter', 'stonecutter', 'kitchen', 'gearBench', 'researchBench', 'dryingRack', 'butcherTable']);
  const movableBuildings = new Set([...Object.keys(footprintSizes), 'bench', 'stove', 'lamp', 'cistern']);
  const modular = [...walls, 'fence', ...floors, ...furniture];
  const crops = ['plot', 'field'];
  const fieldCrops = {
    grain: { name: 'Зерно', units: 'зерна', ticks: 30, yield: 4, cold: 3, text: 'Средний срок и надёжный урожай' },
    greens: { name: 'Зелень', units: 'зелени', ticks: 18, yield: 3, cold: 1, text: 'Созревает первой. В мороз даёт мало еды' },
    roots: { name: 'Корнеплоды', units: 'корнеплодов', ticks: 42, yield: 6, cold: 6, text: 'Созревают долго. Мороз не уменьшает урожай' }
  };
  const cropWeather = { clear: 10, rain: 12, storm: 12, fog: 8, cold: 7 };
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
    let rate = growthRate(s), length = DAY - s.tick % DAY;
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
    if (job === 'smelt' || job === 'cutStone' || job === 'makeGear' || job === 'research') return 'craft';
    if (job === 'herbs' || job === 'rescue') return 'heal';
    if (job === 'deliver' || bodyJobs.includes(job)) return 'haul';
    return Object.hasOwn(workTypes, job) ? job : null;
  }
  const oreJobs = Object.keys(gathering).filter(job => gathering[job].stock);
  const recipes = {
    copper: { ore: 'copperOre', name: 'Выплавить медь' },
    iron: { ore: 'ironOre', name: 'Выплавить железо' }
  };
  const equipment = {
    buckler: { name: 'Круглый щит', item: 'круглый щит', role: 'tank', icon: 'shield', cost: { wood: 5, stone: 2 }, time: 7,
      detail: 'Половина урона от первого удара. Снова готов к защите через 4 игровых часа.' },
    pike: { name: 'Дозорная пика', item: 'дозорная пика', role: 'damage', icon: 'pike', cost: { wood: 4, iron: 2 }, time: 9,
      detail: 'Удар по прямой через одну свободную клетку. 4 урона издалека, 6 вплотную.' },
    sling: { name: 'Дозорная праща', item: 'дозорная праща', role: 'damage', icon: 'sling', cost: { wood: 6, stone: 4 }, time: 10,
      detail: 'Боец на посту или в боевом режиме бросает на 2–5 клеток. 4 урона издалека, 3 вплотную. Стены и союзники перекрывают бросок.' },
    staff: { name: 'Посох лекаря', item: 'посох лекаря', role: 'heal', icon: 'meds', cost: { wood: 6, copper: 1 }, time: 8,
      detail: 'На посту или в боевом режиме лечит раненого союзника в пределах четырёх клеток.' }
  };
  const weaponPerks = { coverLine: ['buckler'], braceShield: ['buckler'], interpose: ['buckler'], riposte: ['buckler'],
    pikeVolley: ['pike', 'sling'], breakStride: ['pike', 'sling'], measuredThrust: ['pike'], mendingLight: ['staff'] };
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
    rabbit: { name: 'Заяц', food: 5, interval: 3, time: 4 },
    deer: { name: 'Олень', food: 13, interval: 4, time: 6 },
    goat: { name: 'Дикая коза', food: 9, interval: 5, time: 5 },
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
  const outlandAreas = [
    { id: 'wolfRun', name: 'Волчий лог', text: 'Два волка охраняют старый запас. Отправьте дозор, чтобы расчистить лог.' },
    { id: 'watchDen', name: 'Логово у дозорной тропы', text: 'Стая из трёх волков. За победу откроются припасы дозорных.' },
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
    return null;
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
  const tempoDefaults = Object.freeze({ move: 1.5, combat: .75, wood: 1, build: 1, mine: 1, farm: 1,
    forage: 1, haul: 1, cook: 1, craft: 1, heal: 1, hunt: 1, firefight: 1, research: 1 });
  const tempo = (s, key) => s.tempo?.[key] ?? tempoDefaults[key] ?? 1;
  function setTempo(s, key, value) {
    if (!Object.hasOwn(tempoDefaults, key) || !Number.isFinite(value)) return false;
    (s.tempo ??= {})[key] = Math.max(.25, Math.min(2.5, value));
    return true;
  }
  const weather = { clear: 'Ясно', rain: 'Дождь', storm: 'Гроза', cold: 'Похолодание', fog: 'Туман' };
  const ailments = { fever: 'Лихорадка', frost: 'Обморожение', bruise: 'Ушиб' };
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
    const entry = edge.find(pos => reachable[pos] >= 0) ?? edge.find(pos => passable(s.tiles[pos])) ?? gate;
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
  function expandSave(s) {
    delete s.fuel;
    prepareIncidents(s);
    prepareThreats(s);
    if (s.result?.won && (s.result.ending === 'thaw' ||
        (!s.result.ending && s.result.survived === WINTER_DAYS)) && living(s).length) {
      s.thawCredit = s.result.embers;
      s.result = null;
      s.weather = scheduledWeather(modeOf(s), day(s)) ?? s.weather;
      note(s, 'Наступила оттепель. Лагерь может остаться в долине.', 'good');
    }
    s.piles ??= [];
    s.stacks ??= [];
    const previousSkillCurve = s.skillCurve ?? 1;
    for (const c of s.colonists) {
      c.appearance ??= settlerAppearance(s.seed, c.id);
      for (const job of trainedWork) c.skills[job] ??= { level: 1, xp: 0 };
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
      for (const c of s.colonists) {
        const from = c.from ?? c.pos;
        c.pos = convert(c.pos);
        c.from = convert(from);
        if (c.body?.grave !== undefined) c.body.grave = convert(c.body.grave);
        if (c.patrol !== undefined) c.patrol = convert(c.patrol);
        if (c.task) {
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
      for (const pile of oldPiles) addPile(s, pile.pos, pile.key, pile.amount, pile.urgent, pile.wear);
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
    if (!s.animals.some(animal => animal.kind === 'boar')) {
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
    if (!s.valleyAreas) addValleyAreas(s);
    if (!s.frontierWildlife) addFrontierWildlife(s);
    connectOutlands(s);
    if (!s.outlandWildlife) addOutlandWildlife(s);
    separateStandingPeople(s, true);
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
      if (!passable(s.tiles[chosen])) protectedCells.add(chosen);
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
    const s = { version: 1, skillCurve: skillCurveVersion, seed: seed >>> 0, rng: seed >>> 0, tick: 0, cropClock: 0,
      stock: { wood: 18, food: 16, meds: 2 },
      tiles: [], colonists: [], log: [], offers: [], bonds: {}, event: null, result: null,
      mode, scenario, profession: 'build', focus: 'balanced', rations: 'full', weather: 'clear', signal: null,
      pause: true, speed: 1, unlocked: [...meta.unlocked] };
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
    if (options.worldFactions ?? largeMap) prepareFactions(s);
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
      Object.keys(jobs)[id % Object.keys(jobs).length], people[id % people.length][2],
      people[id % people.length][3], 'Вырос в поселении Янтарной долины.'
    ];
    const skills = Object.fromEntries(trainedWork.map(key => [key, { level: 1, xp: 0 }]));
    return { id, name, job, trait, color, bio, appearance: settlerAppearance(seed, id), pos, from: pos, hp: 100, mood: 78, energy: 96,
      hunger: 0, sick: 0, dead: false, task: null, skills, perks: [] };
  }
  function note(s, text, kind = 'story', scope = 'camp') {
    s.log.unshift({ tick: s.tick, text, kind, scope });
    s.log.length = Math.min(s.log.length, 84);
  }
  const effects = new WeakMap();
  const workThisTick = new WeakMap();
  const workActivity = s => workThisTick.get(s) ?? [];
  function effect(s, pos, kind, label, also, actor, details) {
    if (!effects.has(s)) effects.set(s, []);
    const pending = effects.get(s);
    pending.push({ pos, kind, label, also, actor, ...details });
    if (pending.length > 32) pending.shift();
  }
  function takeEffects(s) {
    const pending = effects.get(s) ?? [];
    effects.delete(s);
    return pending;
  }
  function animalHit(s, hunter, animal, label, defeated, details) {
    const fallen = defeated && animal.kind !== 'raider' ? { kind: animal.kind, facing: animal.facing ?? 1 } : undefined;
    effect(s, animal.pos, 'meleeHit', label, [hunter.pos], animal.id, { attacker: hunter.id, fallen, ...details });
  }
  const adjacentCells = Array.from({ length: W * H }, (_, pos) => {
    const x = pos % W, y = Math.floor(pos / W);
    return [x > 0 ? pos - 1 : -1, x < W - 1 ? pos + 1 : -1, y > 0 ? pos - W : -1, y < H - 1 ? pos + W : -1].filter(i => i >= 0);
  });
  const neighbors = pos => adjacentCells[pos];
  const walkable = new Set([...furniture, 'furniturePart', 'grass', 'bridge', 'path', 'plot', 'field', 'herbs', 'stump',
    'reeds', 'wildHerbs', 'clearedRuin', 'spring', 'oldMill', 'clearedMill']);
  const passable = tile => walkable.has(tile?.type);
  const penBoundary = new Set([...walls, 'fence', 'water', 'pond', 'rock', 'boulder', 'copperVein', 'ironVein']);
  const openEntrance = tile => entrances.includes(tile.type) && tile.doorOpen && (tile.doorHold || tile.raidOpenUntil !== undefined);
  const doorSwing = .26;
  function setDoorHold(s, pos, hold) {
    const tile = s.tiles[pos];
    if (s.result || !entrances.includes(tile?.type) || tile.order === 'dismantle') return false;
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
      moving: end > start && blend < 1, arrived: progress >= cells.length - 1,
      phase: (frame?.phase ?? 0) + progress - start, facing, cells, segment
    };
  }
  function settlerPoint(s, person, blend) {
    return settlerMotion(s, person, blend).point;
  }
  function takeStep(person, path) {
    if (person.pos !== person.from || person.stepVia?.length) (person.stepVia ??= []).push(person.pos);
    person.pos = path.shift();
  }
  function walkSteps(s, person, path, allows = pos => passable(s.tiles[pos])) {
    const hauling = person.task?.job === 'haul' || person.task?.job === 'deliver';
    const rate = tempo(s, 'move') * (hauling ? tempo(s, 'haul') : 1);
    let credit = (person.moveCredit ?? 0) + rate;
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
      const doorway = entrances.includes(s.tiles[person.pos].type) || entrances.includes(s.tiles[path[0]].type);
      if (doorway && person.pos !== person.from) break;
      takeStep(person, path);
      credit--;
      if (doorway) break;
    }
    person.moveCredit = credit % 1;
    const next = path[0];
    walkTiming.set(person, { tick: s.tick, rate, pos: person.pos, via: person.stepVia?.length,
      next: next !== undefined && allows(next) ? next : undefined });
  }
  function campGround(s) {
    const camp = campPosition(s);
    return [camp, ...neighbors(camp)].find(pos => passable(s.tiles[pos])) ?? campCrew(s)[0]?.pos ?? camp;
  }
  const runtime = new WeakMap();
  function paths(s, start, blocked = -1, clearing, nav = runtime.get(s)?.nav, maxSteps = Infinity) {
    const cache = blocked === -1 && !clearing && maxSteps === Infinity ? nav?.fields : null;
    if (cache?.has(start)) {
      const field = cache.get(start);
      cache.delete(start);
      cache.set(start, field);
      return field;
    }
    const previous = new Int32Array(W * H).fill(-1);
    const steps = previous.steps = new Uint16Array(W * H);
    const blockedCells = blocked instanceof Set ? blocked : null;
    const open = nav?.open;
    previous[start] = start;
    const queue = new Uint16Array(W * H);
    queue[0] = start;
    let length = 1;
    if (open && !clearing && !blockedCells && maxSteps === Infinity) {
      for (let i = 0; i < length; i++) {
        const cell = queue[i], adjacent = neighbors(cell);
        for (let j = 0; j < adjacent.length; j++) {
          const n = adjacent[j];
          if (!open[n] || previous[n] >= 0 || n === blocked) continue;
          previous[n] = cell; steps[n] = steps[cell] + 1; queue[length++] = n;
        }
      }
    } else {
      for (let i = 0; i < length && steps[queue[i]] < maxSteps; i++) {
        const cell = queue[i];
        for (const n of neighbors(cell)) {
          if ((blockedCells ? blockedCells.has(n) : n === blocked) ||
              previous[n] >= 0 || (!(open ? open[n] : passable(s.tiles[n])) && !clearing?.has(n))) continue;
          previous[n] = cell; steps[n] = steps[cell] + 1; queue[length++] = n;
        }
      }
    }
    if (cache) {
      if (cache.size >= (largeMap ? 24 : 12)) cache.delete(cache.keys().next().value);
      cache.set(start, previous);
    }
    return previous;
  }
  const clusterSize = 12, clusterColumns = Math.ceil(W / clusterSize);
  const clustersByCell = Int16Array.from({ length: W * H }, (_, pos) =>
    Math.floor(Math.floor(pos / W) / clusterSize) * clusterColumns + Math.floor((pos % W) / clusterSize));
  const navigation = new WeakMap();
  function addByType(nav, type, pos) {
    if (!nav.byType.has(type)) nav.byType.set(type, new Set());
    nav.byType.get(type).add(pos);
  }
  function tilePositions(s, type) {
    if (largeMap) return navigationGrid(s).byType.get(type) ?? [];
    return s.tiles.flatMap((tile, pos) => tile.type === type ? [pos] : []);
  }
  const orderedPositions = s => largeMap ? navigationGrid(s).orders :
    s.tiles.flatMap((tile, pos) => tile.order ? [pos] : []);
  function invalidateCluster(nav, pos) {
    nav.clusters.delete(clustersByCell[pos]);
    for (const near of neighbors(pos)) nav.clusters.delete(clustersByCell[near]);
  }
  function navigationGrid(s, refresh = false) {
    let nav = navigation.get(s);
    if (!nav) {
      nav = { open: Uint8Array.from(s.tiles, tile => Number(passable(tile))), clusters: new Map(), fields: new Map(), stockpiles: new Set() };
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
        const open = Number(passable(s.tiles[pos]));
        if (nav.open[pos] !== open) { nav.open[pos] = open; nav.fields.clear(); invalidateCluster(nav, pos); }
      }
    }
    return nav;
  }
  function changeTile(s, pos, type) {
    const tile = s.tiles[pos], before = tile.type;
    if (before === type) return;
    tile.type = type;
    if (crops.includes(before)) clearCrop(tile);
    if (before === 'cistern') delete tile.storedWater;
    if (before === 'smelter') delete tile.lastSmeltAt;
    if (personalBed(before) && !personalBed(type)) delete tile.bedOwner;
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
    if (live && (walls.includes(before) || before === 'door' || sealsRoom(tile))) live.indoors = null;
    const nav = navigation.get(s);
    if (walkable.has(before) !== passable(tile) || penBoundary.has(before) !== penBoundary.has(type) ||
        entrances.includes(before) || entrances.includes(type) || before === 'pen' || type === 'pen') invalidatePens(s);
    if (nav?.byType) {
      nav.byType.get(before).delete(pos);
      addByType(nav, type, pos);
      if (sealsRoom({ type: before }) || sealsRoom(tile)) nav.rooms = null;
    }
    if (walkable.has(before) === passable(tile)) return;
    if (live) live.indoors = null;
    if (nav) { nav.open[pos] = Number(passable(tile)); nav.fields.clear(); invalidateCluster(nav, pos); }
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
    const queue = [start], parents = new Map([[start, start]]), steps = new Map([[start, 0]]);
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i];
      for (const pos of neighbors(cell)) {
        if (clustersByCell[pos] !== index || !nav.open[pos] || parents.has(pos)) continue;
        parents.set(pos, cell);
        steps.set(pos, steps.get(cell) + 1);
        queue.push(pos);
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
      for (const across of cluster.gates.get(cell) ?? []) visit(across, 1);
      if (local.steps.has(goal)) visit(goal, local.steps.get(goal));
    }
    return null;
  }
  function findPath(s, start, goal, adjacent = false, previous, refresh = false) {
    if (s.mapVersion >= 2 && distance(start, goal) >= clusterSize * 2) {
      const nav = navigationGrid(s, refresh);
      let best = null;
      for (const end of adjacent ? neighbors(goal) : [goal]) {
        if (previous && previous[end] < 0) continue;
        const path = hierarchicalPath(nav, start, end);
        if (path && (!best || path.length < best.length)) best = path;
      }
      if (best) return best;
    }
    return route(previous ?? paths(s, start), start, goal, adjacent);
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
    return [pos, ...workNeighbors(pos).filter(cell => adjacent.includes(cell) || cell === workerPos ||
      adjacent.some(side => passable(s.tiles[side]) && neighbors(side).includes(cell)))];
  }
  function accessAfterWall(s, pos) {
    const camp = campPosition(s);
    if (largeMap && pos !== camp) {
      const { open } = navigationGrid(s);
      const exits = neighbors(pos).filter(cell => open[cell]);
      if (exits.length < 2) return paths(s, camp);
      // If the wall's neighbors can still reach one another, removing this cell cannot split the grid.
      const pending = new Set(exits.slice(1)), visited = new Set([pos, exits[0]]), queue = [exits[0]];
      for (let i = 0; i < queue.length && i < 64 && pending.size; i++) {
        for (const cell of neighbors(queue[i])) {
          if (!open[cell] || visited.has(cell)) continue;
          visited.add(cell); queue.push(cell); pending.delete(cell);
        }
      }
      if (!pending.size) return paths(s, camp);
    }
    return paths(s, camp, pos);
  }
  function routeEnd(previous, target, adjacent) {
    let best, distance = Infinity;
    for (const end of Array.isArray(adjacent) ? adjacent : adjacent ? neighbors(target) : [target]) {
      if (previous[end] < 0) continue;
      if (previous.steps[end] < distance) { best = end; distance = previous.steps[end]; }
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
  const activeAnimals = s => (s.animals ?? []).filter(animal => !animal.defeated && animal.returnAt === undefined);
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
  const animalName = animal => animal.name ?? (domesticated(animal) ? 'Домашняя коза' : species[animal.kind].name);
  const animalHP = animal => animal.hp ?? species[animal.kind].hp;
  const animalBehavior = {
    resting: 'Отдыхает в укрытии', drinking: 'Ищет воду', grazing: 'Пасётся', browsing: 'Ищет корм у камней',
    rooting: 'Роет землю в поисках корма', fleeing: 'Испугалось и убегает', guarding: 'Готовится отбиваться',
    stalking: 'Преследует поселенца', biting: 'Готовится к прыжку', roaming: 'Сторожит логово',
    led: 'Идёт на привязи', loose: 'Бродит без загона', waiting: 'Ещё не приблизилось к лагерю',
    hungry: 'Не хватает корма', fed: 'Есть корм на сутки',
    raiding: 'Продвигается к лагерю', charging: 'Бросается в атаку', withdrawing: 'Отходит от лагеря',
    staggered: 'Сбит с шага', breaching: 'Выламывает вход', crossing: 'Перебирается через заслон'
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
    const markers = tilePositions(s, 'pen'), areas = new Map();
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
        if (passable(tile)) cells.add(pos);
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
      for (const pos of aliases) areas.set(pos, area);
    }
    return areas;
  }
  function penInfo(s, pos) {
    const areas = pens(s), area = areas.get(pos);
    if (!area) return null;
    const animals = pennedAnimals(s, areas, area);
    const pasture = pastureSpaces(s, area);
    const hungry = animals.slice(pasture).filter(animal => s.tick >= (animal.fedUntil ?? 0)).length;
    return { ...area, animals, pasture, hungry };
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
    if (!area?.capacity || !area.cells.has(animal.pos)) return null;
    const index = pennedAnimals(s, areas, area).indexOf(animal);
    const grazes = index >= 0 && index < pastureSpaces(s, area);
    const fed = Math.max(0, (animal.fedUntil ?? 0) - s.tick);
    return { grazes, fed, hungry: !grazes && !fed, reserve: fodderReserve(s) };
  }
  function penFor(s, animal, reachable) {
    const areas = pens(s), reserved = campCrew(s).map(person => person.task)
      .filter(task => task?.job === 'lead' && task.animal !== animal.id);
    let best = null;
    for (const area of new Set(areas.values())) {
      if (!area.capacity) continue;
      const occupants = s.animals.filter(other => other !== animal && areas.get(other.pen) === area).length;
      const incoming = reserved.filter(task => areas.get(task.pen) === area).length;
      if (occupants + incoming >= area.capacity) continue;
      if (reachable[area.marker] >= 0 && (!best || reachable.steps[area.marker] < reachable.steps[best.marker])) best = area;
    }
    return best;
  }
  function animalRestriction(s, animal, order) {
    if (s.result || !animal || animal.returnAt !== undefined || domesticated(animal)) return 'Животное недоступно.';
    if (animal.threat) return 'Цель враждебна. Поселенцы с работой «Бой» могут отбиваться.';
    if (animal.kind === 'wolf') return 'На волков отправляют дозор.';
    const reachable = paths(s, campPosition(s));
    if (!neighbors(animal.pos).some(pos => reachable[pos] >= 0)) return 'К животному пока нет прохода.';
    if (order === 'tame') {
      if (animal.kind !== 'goat') return 'В долине приручают коз.';
      const food = Math.min(tameCost, ...campCrew(s).filter(c => workPriority(c, 'tame')).map(foodToTame));
      if (s.stock.food < food) return 'Для приручения нужно пищи: ' + food + '.';
    }
    return '';
  }
  function orderAnimal(s, id, order) {
    const animal = (s.animals ?? []).find(entry => entry.id === id);
    if (!animal || s.result) return false;
    if (order === null) {
      if (!animal.order) return false;
      delete animal.order;
      delete animal.foodHunt;
      delete animal.fieldHunt;
      for (const c of s.colonists) if (c.task?.animal === id) c.task = null;
      return true;
    }
    if (!['hunt', 'tame'].includes(order) || animal.order || animalRestriction(s, animal, order)) return false;
    animal.order = order;
    return true;
  }
  function setFoodHunt(s, enabled) {
    if (s.result || typeof enabled !== 'boolean' || !!s.foodHunt === enabled) return false;
    s.foodHunt = enabled;
    if (!enabled) for (const animal of s.animals) if (animal.foodHunt) orderAnimal(s, animal.id, null);
    return true;
  }
  const foodHuntRadius = 16;
  function foodHuntWorkers(crew) {
    const workers = crew.filter(c => !c.casualty && !c.drafted);
    const hunters = workers.filter(c => workPriority(c, 'hunt'));
    return { hunters, cook: workers.some(c => workPriority(c, 'cook')), fieldHunter: hunters.some(c => has(c, 'trailButcher')) };
  }
  function foodHuntStatus(s, crew, workers) {
    if (!s.foodHunt || s.result) return 'off';
    if (guardingThreat(s)) return 'danger';
    crew ??= campCrew(s);
    workers ??= foodHuntWorkers(crew);
    if (!workers.fieldHunter && !buildings(s, 'butcherTable')) return 'butcher';
    if (!workers.hunters.length) return 'hunter';
    if (!workers.fieldHunter && !workers.cook) return 'cook';
    if (activeAnimals(s).some(animal => animal.order === 'hunt') || !workers.fieldHunter && carcassCount(s)) return 'processing';
    const camp = campPosition(s), reserve = s.stock.food + mealCount(s);
    if (reserve >= crew.length * 2) return 'covered';
    const nearby = s.piles.reduce((total, pile) => total +
      (stockKey(pile.key) === 'food' && distance(camp, pile.pos) <= foodHuntRadius ? pile.amount : 0), 0);
    if (reserve + nearby >= crew.length * 2) return 'covered';
    return s.tick < (s.foodHuntAt ?? 0) ? 'rest' : 'looking';
  }
  function scheduleFoodHunt(s) {
    if (!s.foodHunt || s.result) return;
    const crew = campCrew(s), workers = foodHuntWorkers(crew), status = foodHuntStatus(s, crew, workers);
    if (status === 'danger') for (const animal of s.animals) if (animal.foodHunt) orderAnimal(s, animal.id, null);
    if (status !== 'looking') return;
    const camp = campPosition(s), field = paths(s, camp), animals = activeAnimals(s);
    const butcher = workers.cook && [...tilePositions(s, 'butcherTable')].some(pos => !s.tiles[pos].order &&
      routeEnd(field, pos, outsideBuilding(buildingCells(s, pos))) !== undefined);
    const fieldOnly = !butcher || workers.fieldHunter && carcassCount(s) > 0;
    if (fieldOnly && !workers.fieldHunter) return;
    const danger = animals.filter(activeHostile);
    const prey = animals.filter(animal => ['rabbit', 'deer'].includes(animal.kind) && !animal.order && !animal.threat &&
      !domesticated(animal) && distance(camp, animal.pos) <= foodHuntRadius && !danger.some(enemy => distance(enemy.pos, animal.pos) < 5))
      .sort((a, b) => distance(camp, a.pos) - distance(camp, b.pos) || a.id - b.id);
    const animal = prey.find(candidate => orderAnimal(s, candidate.id, 'hunt'));
    if (!animal) return;
    animal.foodHunt = true;
    if (fieldOnly) animal.fieldHunt = true;
    s.foodHuntAt = s.tick + DAY;
    note(s, 'Запас пищи мал. Отмечена охота рядом с лагерем.', 'story', 'trails');
  }
  function milkReady(s, animal) {
    if (animal.kind !== 'goat' || animal.pen === undefined || s.tick < (animal.milkAt ?? 0) || s.stock.food >= protectedFood(s)) return false;
    const feed = livestockFeeding(s, animal);
    return !!feed && !feed.hungry;
  }
  function moveLivestock(s, animal, occupied, led, milker) {
    animal.domestic = true;
    if (led.has(animal.id)) { animal.behavior = 'led'; return; }
    const area = animal.pen === undefined ? null : pens(s).get(animal.pen);
    const contained = area?.capacity && area.cells.has(animal.pos);
    if (!contained && animal.pen !== undefined) {
      delete animal.pen;
      note(s, 'Домашняя коза осталась без закрытого загона.', 'bad', 'people');
    }
    const feed = contained ? livestockFeeding(s, animal) : null;
    animal.behavior = !feed ? 'loose' : feed.grazes ? 'grazing' : feed.hungry ? 'hungry' : 'fed';
    if (contained && milker && distance(milker.pos, animal.pos) <= 1) return;
    if ((s.tick + animal.id) % 3) return;
    const nearby = neighbors(animal.pos).filter(pos => {
      const tile = s.tiles[pos];
      return !occupied.has(pos) && (contained ? area.cells.has(pos) :
        passable(tile) && (!entrances.includes(tile.type) || openEntrance(tile)));
    });
    if (!nearby.length) return;
    const pos = nearby[Math.floor(valleySample(s.seed ^ animal.id, s.tick, animal.pos) * nearby.length)];
    occupied.delete(animal.pos);
    if (pos % W !== animal.pos % W) animal.facing = pos % W > animal.pos % W ? 1 : -1;
    animal.pos = pos;
    occupied.add(pos);
  }
  function moveAnimals(s) {
    const animals = activeAnimals(s), wild = animals.filter(animal => !animal.threat && !domesticated(animal));
    const occupied = new Set(animals.map(animal => animal.pos));
    const crew = campCrew(s);
    const peopleAt = new Set(crew.map(person => person.pos));
    const led = new Set(crew.filter(person => person.task?.job === 'lead' && person.task.leading).map(person => person.task.animal));
    const milkers = new Map(crew.filter(person => person.task?.job === 'milk').map(person => [person.task.animal, person]));
    for (const animal of s.animals ?? []) {
      animal.from = animal.pos;
      if (animal.threat) continue;
      if (animal.kind === 'wolf') {
        if (!animal.defeated) moveWolf(s, animal, crew, occupied, peopleAt);
        continue;
      }
      if (domesticated(animal)) {
        moveLivestock(s, animal, occupied, led, milkers.get(animal.id));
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
        continue;
      }
      const { range, alert, pace, food } = wildlifeHabitat[animal.kind];
      const worker = crew.find(c => c.task?.animal === animal.id);
      const stalking = worker?.task.job === 'hunt' && (animal.kind === 'deer' || animal.kind === 'rabbit') && has(worker, 'quietStalk');
      if (worker && distance(worker.pos, animal.pos) <= (stalking ? 3 : 1)) {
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
      const spots = [animal.pos, ...neighbors(animal.pos).filter(pos => {
        const tile = s.tiles[pos];
        const accessible = entrances.includes(tile.type) ? tile.doorOpen : !tile.floor && !tile.order && !tile.stockpile &&
          (bareGround(tile) || tile.type === 'reeds' || tile.type === 'wildHerbs');
        return distance(animal.origin, pos) <= range + (fleeing ? 3 : 0) && accessible && !occupied.has(pos) && !peopleAt.has(pos);
      })];
      const score = pos => {
        const drift = valleySample(s.seed ^ animal.id, pos % W + s.tick * 3, Math.floor(pos / W));
        const homePenalty = Math.max(0, distance(pos, animal.origin) - range + 2) * 4;
        if (fleeing && threat) return distance(pos, threat.pos) * 9 + habitatScore(s, pos, 'resting', animal.kind) + drift;
        const herdDistance = herd.length ? Math.min(...herd.map(other => distance(pos, other.pos))) : 0;
        const water = animal.waterSource === undefined ? 0 : -distance(pos, animal.waterSource) * 4;
        return habitatScore(s, pos, animal.behavior, animal.kind) + water +
          (herdDistance ? -Math.abs(herdDistance - 2) * 2 : 0) +
          drift * 5 - homePenalty + (pos === animal.pos && animal.behavior === 'resting' ? 2 : 0);
      };
      let choice = spots[0], best = score(choice);
      for (let i = 1; i < spots.length; i++) {
        const value = score(spots[i]);
        if (value > best) { best = value; choice = spots[i]; }
      }
      occupied.delete(animal.pos);
      if (choice % W !== animal.pos % W) animal.facing = choice % W > animal.pos % W ? 1 : -1;
      animal.pos = choice;
      occupied.add(animal.pos);
    }
  }
  function moveWolf(s, wolf, crew, occupied, peopleAt) {
    const targets = crew.filter(c => !c.dead && !c.casualty && c.hp > 0 && distance(c.pos, wolf.origin) <= 9 &&
      distance(c.pos, wolf.pos) <= 5).sort((a, b) => distance(a.pos, wolf.pos) - distance(b.pos, wolf.pos));
    const victim = challengedTarget(s, wolf, targets) ?? targets[0];
    if (victim && distance(victim.pos, wolf.pos) <= 1) {
      attackHostile(s, wolf, victim);
      return;
    }
    delete wolf.biteAt;
    if (s.tick < (wolf.staggerUntil ?? 0)) { wolf.behavior = 'staggered'; return; }
    wolf.behavior = wolf.crossing ? 'crossing' : victim ? 'stalking' : 'roaming';
    if ((s.tick + wolf.id) % (victim ? 2 : 5)) return;
    const spots = [wolf.pos, ...neighbors(wolf.pos).filter(pos => {
      const tile = s.tiles[pos];
      return distance(pos, wolf.origin) <= 9 && (entrances.includes(tile.type) ? tile.doorOpen : passable(tile)) &&
        !occupied.has(pos) && !peopleAt.has(pos);
    })];
    const focus = victim?.pos ?? wolf.origin;
    const score = pos => -distance(pos, focus) * (victim ? 5 : .55) +
      valleySample(s.seed ^ wolf.id, pos % W + s.tick, Math.floor(pos / W)) * 3;
    const best = spots.sort((a, b) => score(b) - score(a))[0];
    if (best !== wolf.pos && !crossBarricade(s, wolf, best)) return;
    delete wolf.crossing;
    occupied.delete(wolf.pos);
    if (best % W !== wolf.pos % W) wolf.facing = best % W > wolf.pos % W ? 1 : -1;
    wolf.pos = best;
    occupied.add(best);
  }
  function assignPatrol(s, id, den) {
    const site = s.outposts?.[den];
    const person = campCrew(s).find(c => c.id === id);
    if (!site || site.cleared || den === 'outlandRuins' || !person || s.result ||
        person.hp < 55 || !workPriority(person, 'combat')) return false;
    const path = findPath(s, person.pos, site.pos);
    if (!path) return false;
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
    if (s.result || !Number.isInteger(pos) || !passable(s.tiles[pos]) || !crew.length) return [];
    const radius = Math.max(2, Math.ceil(Math.sqrt(crew.length)));
    const candidates = [...localDistances(s, pos, radius - 1, true)];
    const reserved = new Set(activeAnimals(s).filter(animal => animal.threat).map(animal => animal.pos));
    const selected = new Set(crew);
    const others = campCrew(s);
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
  function orderMoveGroup(s, ids, pos, append = false) {
    const crew = campCrew(s).filter(c => ids.includes(c.id) && !c.casualty && !journeyOf(s, c));
    const assignments = movementDestinations(s, crew, pos, append);
    for (const { person, end, path } of assignments) {
      const prior = append && person.task?.job === 'move' ? person.task : null;
      clearTactics(person);
      delete person.patrol;
      delete person.recovery;
      const waypoints = prior ? [...(prior.waypoints ?? [prior.pos]), end] : [end];
      person.task = { job: 'move', pos: end, waypoints, path: prior ? [...prior.path, ...path] : path };
    }
    return assignments.length;
  }
  function orderAttack(s, ids, targetId) {
    const enemy = activeAnimals(s).find(animal => animal.id === targetId && activeHostile(animal));
    if (s.result || !enemy || !tacticVisible(s, enemy)) return 0;
    let ordered = 0;
    for (const c of campCrew(s)) {
      if (!ids.includes(c.id) || !canPursue(s, c)) continue;
      const allies = c.gear === 'sling' ? alliesInLine(s, c) : null;
      const path = canStrikeHostile(s, c, enemy, allies) ? [] : findPath(s, c.pos, enemy.pos, true);
      if (!path) continue;
      clearTactics(c);
      c.combatFocus = enemy.id;
      c.task = { job: 'engage', animal: enemy.id, pos: enemy.pos, path };
      ordered++;
    }
    return ordered;
  }
  const guardingThreat = s => !s.result && s.threats?.active && s.threats.active.phase !== 'retreat';
  function canGuard(s, c) {
    return !c.dead && !c.casualty && !c.drafted && !isRecovering(c) && c.patrol === undefined && !journeyOf(s, c) &&
      c.hp >= 45 && c.energy >= 24 && workPriority(c, 'combat') &&
      !['heal', 'rescue', 'recover', 'retreat', 'clearSite', 'lead', 'move'].includes(c.task?.job);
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
      c.task = null;
      clearTactics(c);
      released++;
    }
    delete s.guardPoint;
    return released;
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
      if (!seen.has(pos) && indoors[pos] && passable(s.tiles[pos])) {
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
    const refugees = campCrew(s).filter(person => person.task?.job === 'hide');
    const sheltered = refugees.filter(person => person.task.pos === person.pos).length;
    return { pos, slots: raidShelterCells(s, pos).length, sheltered, moving: refugees.length - sheltered };
  }
  function routeCivilians(s, crew) {
    const anchor = s.guardPlan?.shelter;
    if (anchor === undefined) return;
    const threat = guardingThreat(s) ? s.threats.active : null;
    const cells = threat ? raidShelterCells(s, anchor) : [];
    const warning = threat?.phase === 'warning' ? threat.until - s.tick : 0;
    const planned = new Set(guardPlanPosts(s).map(post => post.id));
    const holdsPost = person => {
      if (person.task?.withdrew) return false;
      if (person.task?.job === 'guard') return person.hp >= 27 && person.energy >= 14 && workPriority(person, 'combat');
      return planned.has(person.id) && canGuard(s, person);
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
      if (task?.job !== 'hide') continue;
      if (holdsPost(person) || !available.has(task.pos) || task.path.some(pos => unsafe.has(pos) || !passable(s.tiles[pos]))) {
        person.task = null;
      } else available.delete(task.pos);
    }
    if (!available.size) return;
    for (const person of crew) {
      if (person.drafted || person.casualty || holdsPost(person) || person.patrol !== undefined || journeyOf(s, person)) continue;
      const withdrew = planned.has(person.id) || person.task?.job === 'guard';
      if (person.task?.job === 'guard') person.task = null;
      if (rescueProtectedJobs.has(person.task?.job) || person.task?.job === 'hide' || person.task?.job === 'shelter') continue;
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
  function deployGuardPlan(s, id) {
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
      if (!person || reserved.has(pos) || !s.tiles[pos] || !guardGround(s.tiles[pos])) continue;
      const path = findPath(s, person.pos, pos);
      if (path) assignments.push({ person, pos, path });
    }
    if (!assignments.length) return 0;
    if (id === undefined) releaseGuard(s);
    for (const { person, pos, path } of assignments) {
      dropCarried(s, person);
      person.task = { job: 'guard', pos, path, plannedPost: true };
    }
    return assignments.length;
  }
  function dispatchGuardPlan(s) {
    if (!guardingThreat(s) || !s.guardPlan?.auto || !s.guardPlan.posts.length || s.threats.active.planDispatched) return;
    const sent = deployGuardPlan(s);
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
    const order = [...fighters].sort((a, b) => (roles[a.gear] ?? 2) - (roles[b.gear] ?? 2) ||
      distance(a.pos, center) - distance(b.pos, center) || a.id - b.id);
    const occupied = new Set(manualPosts), assignments = [];
    const forwardStep = forwardX + forwardY * W, sideStep = forwardX * W - forwardY;
    for (const person of order) {
      const shield = assignments.find(({ person: ally }) => ally.gear === 'buckler');
      const gap = shield && shield.cell + forwardStep;
      const narrow = gap !== undefined && neighbors(shield.cell).includes(gap) && hostileWalkable(s.tiles[gap]) &&
        [gap - sideStep, gap + sideStep].every(cell => !neighbors(gap).includes(cell) || !hostileWalkable(s.tiles[cell]));
      const pikePost = narrow && neighbors(shield.cell).includes(shield.cell - forwardStep) ? shield.cell - forwardStep : undefined;
      const score = cell => {
        const [front, flank] = direction(cell);
        if (person.gear === 'staff') {
          const cover = assignments.filter(({ cell: ally }) => canReachWithStaff(s, cell, ally)).length;
          return cover * 7 - Math.abs(front + 1) * 4 - Math.abs(flank) - .12 * distance(person.pos, cell);
        }
        if (person.gear !== 'sling') {
          const support = person.gear === 'pike' && cell === pikePost ? 12 : 0;
          return support - Math.abs(front - 1) * 4 - Math.abs(flank) - .12 * distance(person.pos, cell);
        }
        const canCover = target => distance(cell, target) >= 2 && distance(cell, target) <= slingRange &&
          clearSlingLine(s, cell, target, occupied);
        const lanes = approach.filter(canCover).length, incoming = approachRoute.filter(canCover).length;
        return incoming * 4 + lanes * 2 + Math.abs(flank) * 2.7 - Math.max(0, front) * 5 - Math.abs(front) - .12 * distance(person.pos, cell);
      };
      const options = stations.filter(cell => !occupied.has(cell)).map(cell => [cell, score(cell)]).sort((a, b) => b[1] - a[1]);
      if (person.gear === 'sling' && shield) {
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
    const assignments = threat !== undefined && reachable.some(c => ['buckler', 'sling', 'staff'].includes(c.gear)) ?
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
  function defeatWolf(s, c, wolf) {
    wolf.defeated = true;
    delete wolf.biteAt;
    addPile(s, wolf.pos, carcassKey('wolf'), 1);
    award(s, c, 'combat', 4);
    if (has(c, 'rally')) {
      for (const person of campCrew(s)) {
        if (person.hp > 0 && distance(person.pos, c.pos) <= 3) person.hp = clamp(person.hp + 10);
      }
      effect(s, c.pos, 'heal', 'Держать строй!');
    }
    note(s, c.name + ' одерживает победу над волком.', 'good', 'people');
    const site = s.outposts?.[wolf.den];
    if (site && !site.cleared && !s.animals.some(animal => animal.den === wolf.den && !animal.defeated)) {
      site.cleared = true;
      addPile(s, site.pos, 'iron', 4);
      addPile(s, site.pos, 'food', 16);
      note(s, 'Логово расчищено. Найден запас пищи и железа.', 'good', 'trails');
    }
  }
  function defendAgainstHostiles(s, c, hostiles) {
    if (['hide', 'move'].includes(c.task?.job) && c.task.path.length) { delete c.defense; return false; }
    if (c.task?.job === 'engage' && pursueHostile(s, c, hostiles)) return true;
    if (c.gear === 'staff' && useStaff(s, c)) return true;
    if (c.combatFocus !== undefined && !hostiles.some(animal => !animal.defeated && animal.id === c.combatFocus)) delete c.combatFocus;
    const allies = c.gear === 'sling' && holdsPosition(c) && hostiles.length ? alliesInLine(s, c) : null;
    const near = hostiles.filter(animal => canStrikeHostile(s, c, animal, allies)).sort((a, b) => distance(c.pos, a.pos) - distance(c.pos, b.pos));
    if (!near.length || c.task?.job === 'retreat') { delete c.defense; return false; }
    if (c.task?.job === 'rescue') c.task = null;
    if (c.hp < 27 || c.energy < 14 || !workPriority(c, 'combat')) {
      endPatrol(s, c);
      return false;
    }
    const focus = near.find(animal => animal.id === c.combatFocus);
    const drawnTarget = c.gear === 'sling' && c.defense?.ranged && distance(c.pos, near[0].pos) > 1 ?
      near.find(animal => animal.id === c.defense.target) : undefined;
    const first = focus ?? drawnTarget ?? near[0];
    const close = distance(c.pos, first.pos) <= 1;
    const ranged = c.gear === 'sling' && !close;
    c.facing = settlerFacing(c, first.pos);
    let defense = c.defense;
    if (!defense || !!defense.ranged !== ranged || ((ranged || focus) && defense.target !== first.id)) {
      const swingAt = Math.max(s.tick + (ranged ? 2 : 1), c.combatReadyAt ?? 0, ranged ? (c.slingReadyAt ?? 0) : 0);
      defense = c.defense = { swingAt, blocked: defense?.blocked ?? false, ranged };
    }
    defense.target = first.id;
    if (s.tick < defense.swingAt) {
      if (s.tick === Math.ceil(defense.swingAt) - (ranged ? 2 : 1)) effect(s, c.pos, 'windup', null, [first.pos], c.id);
      return true;
    }
    const rhythm = skillRhythm(s, c, 'combat');
    const measures = c.gear === 'pike' && has(c, 'measuredThrust');
    const measured = measures && c.lastThrustTarget !== first.id;
    defense.swingAt = Math.max(s.tick - .99, defense.swingAt) + strikeInterval(s, c, 'combat', ranged ? 5 : 3, rhythm) + Number(measured);
    c.combatReadyAt = defense.swingAt;
    if (ranged) c.slingReadyAt = defense.swingAt;
    c.energy = clamp(c.energy - 3 * skillEase(c, 'combat') + Number(has(c, 'catchBreath')));
    if (measures) c.lastThrustTarget = first.id;
    const extra = close && has(c, 'sweep') && near.find(animal => animal !== first && distance(c.pos, animal.pos) <= 1);
    const hits = extra ? [first, extra] : [first];
    for (const [index, animal] of hits.entries()) {
      const combo = (c.gear === 'pike' || c.gear === 'sling') && (animal.openUntil ?? animal.staggerUntil ?? 0) > s.tick && has(c, 'pikeVolley');
      if (combo) animal.openUntil = 0;
      const precise = measured && index === 0;
      const footing = !index && has(c, 'firmFootingCombat') && s.tick - (c.lastMovedAt ?? -10) <= 3 &&
        c.lastFootingMove !== c.lastMovedAt;
      if (footing) c.lastFootingMove = c.lastMovedAt;
      const damage = (index ? 3 : close ? (c.gear === 'sling' || c.gear === 'staff' ? 3 : 6) : 4) +
        (combo ? 2 : 0) + (precise ? 2 : 0) + Number(footing);
      const dealt = Math.min(animalHP(animal), damage);
      animal.hp = animalHP(animal) - dealt;
      const staggers = !close && animal.hp > 0 && has(c, 'breakStride') && s.tick >= (animal.staggerReadyAt ?? 0);
      if (staggers) {
        animal.staggerUntil = s.tick + 3;
        animal.openUntil = s.tick + 8;
        animal.staggerReadyAt = s.tick + 8;
      }
      const label = combo ? 'Удар в просвет · ' : staggers ? 'Сбит шаг · ' :
        index ? 'Круговой удар! ' : ranged ? 'Праща · ' : close ? '' : 'Выпад пикой · ';
      animalHit(s, c, animal, label + '−' + damage, !animal.hp, { sling: ranged, staggers, combo, critical: combo || precise, damage: dealt });
      if (animal.threat) recordRaidAction(s, c, { damage: dealt, ...(combo ? { combos: 1 } : {}), ...(staggers ? { openings: 1 } : {}) });
      if (!animal.hp) defeatHostile(s, c, animal);
    }
    award(s, c, 'combat', 3);
    return true;
  }
  const hostileWalkable = tile => passable(tile) && (!entrances.includes(tile.type) || tile.doorOpen);
  const holdsPosition = c => c.drafted && c.task?.job !== 'move' || c.task?.job === 'guard' && c.task.pos === c.pos;
  const alliesInLine = (s, c) => new Set(campCrew(s).filter(other => other !== c && other.hp > 0).map(other => other.pos));
  function clearSlingLine(s, from, to, allies) {
    let x = from % W, y = Math.floor(from / W);
    const endX = to % W, endY = Math.floor(to / W);
    const dx = Math.abs(endX - x), dy = Math.abs(endY - y), stepX = Math.sign(endX - x), stepY = Math.sign(endY - y);
    const open = (pos, corner = false) => {
      const tile = s.tiles[pos];
      return (corner || !allies?.has(pos)) && (hostileWalkable(tile) || ['fence', 'fenceGate', 'water', 'pond', 'fishing'].includes(tile.type));
    };
    if (!hostileWalkable(s.tiles[from])) return false;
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
  const canUseTactic = (s, c) => !s.result && c && !c.dead && !c.casualty && !away(s, c) && holdsPosition(c) &&
    c.hp >= 27 && c.energy >= 14 && workPriority(c, 'combat');
  const canPursue = (s, c) => c.drafted && !c.casualty && !journeyOf(s, c) && c.hp >= 27 && c.energy >= 14 && workPriority(c, 'combat');
  const tacticVisible = (s, target) => {
    const sight = vision(s);
    return !sight || sight.visible[target.pos];
  };
  function pursueHostile(s, c, hostiles) {
    const task = c.task;
    const enemy = hostiles.find(animal => animal.id === task.animal && !animal.defeated);
    if (!enemy || !canPursue(s, c)) {
      c.task = null;
      delete c.combatFocus;
      return false;
    }
    const allies = c.gear === 'sling' ? alliesInLine(s, c) : null;
    if (canStrikeHostile(s, c, enemy, allies)) {
      task.path = [];
      return false;
    }
    if (task.pos !== enemy.pos || !passable(s.tiles[task.path[0]])) {
      task.pos = enemy.pos;
      task.path = findPath(s, c.pos, enemy.pos, true) ?? [];
    }
    if (!task.path.length) { c.task = null; delete c.combatFocus; return false; }
    delete c.defense;
    walkSteps(s, c, task.path);
    return true;
  }
  function clearTactics(c) {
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
    return activeAnimals(s).filter(animal => activeHostile(animal) && visible(animal) &&
      (status.role !== 'tank' || canChallenge(s, c, animal)));
  }
  function orderTactic(s, id, targetId) {
    const person = campCrew(s).find(c => c.id === id);
    if (!tacticalTargets(s, person).some(target => target.id === targetId)) return false;
    const role = equipment[person.gear].role;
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
    const restored = Math.min(100 - patient.hp, trained ? 11 : 7);
    patient.hp += restored;
    if (trained) patient.energy = clamp(patient.energy + 5);
    healer.energy = clamp(healer.energy - 3);
    healer.staffReadyAt = s.tick + strikeInterval(s, healer, 'combat', 5);
    effect(s, patient.pos, 'heal', null, [healer.pos], healer.id, { staff: true });
    if (s.threats.active?.wounds?.[patient.id] || patient.defense || patient.task?.job === 'guard') {
      recordRaidAction(s, healer, { healed: restored, casts: 1 });
    }
    award(s, healer, 'combat', 3);
    return true;
  }
  function applyChallenges(s, crew) {
    for (const c of crew) {
      if (c.challengeOrder === undefined) continue;
      const enemy = s.animals.find(animal => animal.id === c.challengeOrder);
      delete c.challengeOrder;
      if (c.gear !== 'buckler' || !canUseTactic(s, c) || !enemy || enemy.defeated || !activeHostile(enemy) || !canChallenge(s, c, enemy)) continue;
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
    if (challenger?.gear !== 'buckler' || !canUseTactic(s, challenger) || !canChallenge(s, challenger, animal)) return null;
    return (animal.biteAt !== undefined && crew.find(c => c.id === animal.victim && distance(c.pos, animal.pos) <= 1)) || challenger;
  }
  function slingCells(s, c, origin = c?.pos, allies) {
    if (!c || c.gear !== 'sling' || !workPriority(c, 'combat')) return [];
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
    if (c?.gear !== 'sling' || pos === undefined || !guardGround(s.tiles[pos])) return [];
    return slingCells(s, c, pos, new Set(posts.filter(post => post.id !== id).map(post => post.pos)));
  }
  function canStrikeHostile(s, c, animal, allies) {
    if (animal.defeated) return false;
    const gap = distance(c.pos, animal.pos);
    if (gap <= 1) return !animal.threat || hostileWalkable(s.tiles[c.pos]);
    if (allies) return gap <= slingRange && clearSlingLine(s, c.pos, animal.pos, allies);
    if (gap !== 2 || c.gear !== 'pike' || !hostileWalkable(s.tiles[c.pos]) || !hostileWalkable(s.tiles[animal.pos])) return false;
    const offset = Math.abs(c.pos - animal.pos);
    if (offset !== 2 && offset !== W * 2) return false;
    return hostileWalkable(s.tiles[(c.pos + animal.pos) / 2]);
  }
  const guardGround = tile => !!tile && !tile.order && (bareGround(tile) || tile.type === 'bridge');
  const activeHostile = animal => animal.threat ? !['waiting', 'withdrawing'].includes(animal.behavior) : animal.kind === 'wolf';
  function crossBarricade(s, animal, pos) {
    if (s.tiles[pos].type !== 'barricade') return true;
    if (animal.crossing?.pos !== pos) {
      animal.crossing = { pos, until: s.tick + 2 };
      animal.facing = settlerFacing(animal, pos);
      effect(s, pos, 'barricade', 'Задержан заслоном', [animal.pos], animal.id);
    }
    if (animal.crossing.until <= s.tick) return true;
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
  function localDistances(s, start, reach, throughDoors = false) {
    const steps = new Map([[start, 0]]), queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const pos = queue[i], step = steps.get(pos) + 1;
      if (step > reach) continue;
      for (const near of neighbors(pos)) {
        if (steps.has(near) || !(throughDoors ? passable(s.tiles[near]) : hostileWalkable(s.tiles[near]))) continue;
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
  function startThreat(s, crew) {
    const clock = s.threats, camp = campGround(s);
    const shelter = localDistances(s, camp, 22, true);
    const wild = activeAnimals(s);
    const local = wild.filter(animal => animal.kind === 'boar' && !domesticated(animal) && shelter.has(animal.pos));
    const types = ['raid', 'pack', ...(local.length ? ['frenzy'] : [])].filter(kind => kind !== clock.last);
    const hostile = s.valley?.groups.find(group => group.stance === 'hostile' && !group.disbanded &&
      group.members.length >= 2 && s.tick >= (group.raidReadyAt ?? 0));
    const kind = hostile ? 'raid' : sample(clock, types);
    const warning = rollInt(clock, 18, 24);
    const fighters = hostile?.members.filter(person => person.hp >= 45);
    const size = fighters?.length ? Math.min(fighters.length, threatSize(s, crew)) : threatSize(s, crew);
    const packKind = sample(clock, ['wolf', 'boar']);
    const actors = [];
    if (kind === 'frenzy') {
      const animal = sample(clock, local);
      orderAnimal(s, animal.id, null);
      actors.push(animal);
    } else {
      const occupied = new Set([...crew, ...wild].map(actor => actor.pos));
      const entries = [...shelter].filter(([pos, steps]) => steps <= 20 && distance(pos, camp) >= 11 &&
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
          if (fighters?.[index]) {
            animal.faction = hostile.id;
            animal.settler = fighters[index].id;
            animal.name = fighters[index].name;
          }
        }
        actors.push(animal);
        s.animals.push(animal);
      }
    }
    for (const animal of actors) {
      animal.threat = true;
      animal.behavior = 'waiting';
    }
    if (hostile) hostile.raidReadyAt = s.tick + DAY * 3;
    const name = hostile?.name ?? (kind === 'raid' ? 'Налётчики' : kind === 'frenzy' ? 'Взбесившийся кабан' :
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
    if (threat?.phase !== 'attack') return;
    const participants = threat.combat ??= {};
    const personStats = participants[person.id] ??= { id: person.id, name: person.name };
    for (const [field, amount] of Object.entries(changes)) personStats[field] = (personStats[field] ?? 0) + amount;
  }
  function finishThreat(s, text) {
    const clock = s.threats, threat = clock.active;
    if (threat.kind === 'frenzy') {
      const animal = s.animals.find(animal => animal.threat);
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
    } else s.animals = s.animals.filter(animal => !animal.threat);
    clock.active = null;
    const [earliest, latest] = modeOf(s).threatRest;
    const survivors = living(s);
    const recovery = survivors.some(c => c.casualty || c.hp < 35) ||
      survivors.filter(c => c.hp < 55).length * 2 >= survivors.length ? DAY : 0;
    clock.next = s.tick + rollInt(clock, DAY * earliest, DAY * latest) + recovery;
    clock.incidentsResumeAt = s.tick + (recovery ? DAY / 2 : DAY / 4);
    releaseGuard(s);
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
    note(s, details.length ? 'После нападения · ' + details.join(' · ') + '.' : text, details.length ? 'story' : 'good');
  }
  function defeatHostile(s, c, animal) {
    if (!animal.threat) { defeatWolf(s, c, animal); return; }
    animal.defeated = true;
    delete animal.biteAt;
    if (animal.kind !== 'raider') addPile(s, animal.pos, carcassKey(animal.kind), 1);
    else if (s.valley) {
      const faction = s.valley.groups.find(group => group.id === animal.faction);
      const combatant = faction?.members.find(person => person.id === animal.settler);
      const person = combatant ?? colonist(s.seed, s.valley.nextId++, animal.pos);
      if (combatant) {
        faction.members = faction.members.filter(member => member !== combatant);
        faction.reputation = clamp(faction.reputation - 8, -100, 100);
      }
      person.hp = 42; person.mood = 31; person.energy = 48;
      s.valley.prisoners.push({ person, faction: faction?.id, pos: animal.pos, status: 'down', until: s.tick + 28 });
    }
    award(s, c, 'combat', 4);
    note(s, c.name + ' отражает атаку. Противник повержен.', 'good', 'people');
  }
  function attackHostile(s, animal, victim) {
    delete animal.crossing;
    animal.facing = settlerFacing(animal, victim.pos);
    if (animal.biteAt !== undefined && animal.victim === victim.id && s.tick >= animal.biteAt) {
      const hit = species[animal.kind].damage;
      const guard = victim.gear === 'buckler' && has(victim, 'braceShield') && victim.defense && !victim.defense.blocked;
      const personal = guard ? 0 : shieldDamage(s, victim, hit);
      const protector = personal === hit ? campCrew(s).find(c => c !== victim && c.hp >= 27 && c.gear === 'buckler' &&
        has(c, 'interpose') && holdsPosition(c) && distance(c.pos, victim.pos) === 1 && s.tick >= (c.shieldReadyAt ?? 0)) : null;
      const impact = protector ? shieldDamage(s, protector, hit) : personal;
      const damage = Math.min(impact, Math.max(0, victim.hp - Number(!!animal.threat)));
      if (guard) victim.defense.blocked = true;
      else {
        if (impact) recordThreatHit(s, animal, victim, damage);
        victim.hp -= damage;
        if (damage && !victim.hp) victim.fatalAttack = { tick: s.tick, attacker: animal.kind };
        if (!victim.sick || victim.ailment === 'bruise') {
          victim.ailment = 'bruise';
          victim.sick = Math.max(victim.sick, animal.threat ? 14 : 20);
        }
      }
      const shield = !guard && impact < hit;
      effect(s, victim.pos, 'counter', guard ? 'Блок!' : (protector ? 'Прикрытие · ' : shield ? 'Щит · ' : '') + '−' + damage,
        [animal.pos], victim.id, { attacker: animal.id, shield, blocked: guard, protector: protector?.pos });
      const blocker = protector ?? victim;
      if (animal.threat && (guard || shield)) recordRaidAction(s, blocker, { prevented: hit - impact, blocks: 1 });
      if ((guard || shield) && has(blocker, 'coverLine')) {
        const allies = campCrew(s).filter(c => !c.casualty && c.hp > 0 && c.energy < 100 && (c.defense || holdsPosition(c)) &&
          distance(blocker.pos, c.pos) <= 2);
        for (const ally of allies) ally.energy = clamp(ally.energy + 6);
        if (allies.length) effect(s, blocker.pos, 'bonus', 'Щит держит строй!', allies.map(ally => ally.pos));
      }
      delete animal.biteAt;
      animal.readyAt = s.tick + (animal.threat ? animal.kind === 'raider' ? 6 : 4 : 3);
      if (impact && victim.hp > 0 && victim.hp <= 22) downSettler(s, victim, animal.kind);
      if (victim.gear === 'buckler' && victim.hp > 0 && !victim.casualty && workPriority(victim, 'combat') && proc(s, victim, 'riposte', .30)) {
        const damage = Math.min(3, animalHP(animal));
        animal.hp = animalHP(animal) - damage;
        animalHit(s, victim, animal, 'Ответный выпад! −3', !animal.hp, { damage });
        if (animal.threat) recordRaidAction(s, victim, { damage });
        if (!animal.hp) { defeatHostile(s, victim, animal); return; }
      }
    } else if (s.tick >= (animal.readyAt ?? 0) && (animal.biteAt === undefined || animal.victim !== victim.id)) {
      animal.biteAt = s.tick + 1;
      animal.victim = victim.id;
      effect(s, animal.pos, 'windup', animal.kind === 'raider' ? 'Замах!' : 'Прыжок!', [victim.pos], animal.id);
    }
    animal.behavior = animal.biteAt === undefined ? 'stalking' : animal.threat ? 'charging' : 'biting';
  }
  function shieldDamage(s, c, hit) {
    if (c.gear !== 'buckler' || s.tick < (c.shieldReadyAt ?? 0)) return hit;
    c.shieldReadyAt = s.tick + 8;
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
  const raidExitPaths = new WeakMap();
  function pathToMapEdge(s, start, occupied) {
    const parents = new Int32Array(W * H).fill(-1);
    const queue = [start];
    parents[start] = start;
    for (let i = 0; i < queue.length; i++) {
      const pos = queue[i];
      if (onMapEdge(pos)) {
        const path = [];
        for (let cell = pos; cell !== start; cell = parents[cell]) path.push(cell);
        return path;
      }
      for (const near of neighbors(pos)) {
        if (parents[near] !== -1 || occupied.has(near) || !hostileWalkable(s.tiles[near])) continue;
        parents[near] = pos;
        queue.push(near);
      }
    }
    return [];
  }
  function withdrawRaid(s, threat, raiders, occupied) {
    const escaped = new Set();
    for (const raider of raiders) {
      raider.behavior = 'withdrawing';
      delete raider.biteAt;
      delete raider.crossing;
      if ((s.tick + raider.id) % 2 || s.tick < (raider.staggerUntil ?? 0)) continue;
      if (onMapEdge(raider.pos)) {
        occupied.delete(raider.pos);
        escaped.add(raider);
        continue;
      }
      let path = raidExitPaths.get(raider), next = path?.at(-1);
      if (next === undefined || occupied.has(next) || !hostileWalkable(s.tiles[next])) {
        path = pathToMapEdge(s, raider.pos, occupied);
        raidExitPaths.set(raider, path);
        next = path.at(-1);
      }
      if (next === undefined) continue;
      occupied.delete(raider.pos);
      occupied.add(next);
      raider.facing = settlerFacing(raider, next);
      raider.pos = path.pop();
    }
    if (escaped.size) {
      threat.escaped = (threat.escaped ?? 0) + escaped.size;
      s.animals = s.animals.filter(animal => !escaped.has(animal));
    }
  }
  function moveThreats(s, crew) {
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
      note(s, threat.name + '. Атака началась.', 'bad');
    }
    const animals = activeAnimals(s), intruders = animals.filter(animal => animal.threat);
    const occupied = new Set([...animals, ...crew].map(actor => actor.pos));
    const retreat = threat.phase === 'retreat';
    if (retreat && threat.kind === 'raid') {
      withdrawRaid(s, threat, intruders, occupied);
      return;
    }
    const fields = new Map();
    const field = pos => {
      if (!fields.has(pos)) fields.set(pos, localDistances(s, pos, 32));
      return fields.get(pos);
    };
    const camp = campGround(s);
    const leader = intruders[0];
    const supplies = threat.kind === 'raid' && !retreat && leader ? s.stacks.filter(stack =>
      (stockKey(stack.key) === 'food' || stack.key === 'meal') && distance(stack.pos, camp) <= 12 &&
      hostileWalkable(s.tiles[stack.pos])) : [];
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
          Number(b.gear === 'buckler') - Number(a.gear === 'buckler'));
      const victim = challengedTarget(s, animal, targets) ?? targets[0];
      if (!retreat && victim && distance(victim.pos, animal.pos) <= 1) {
        attackHostile(s, animal, victim);
        continue;
      }
      delete animal.biteAt;
      if (!retreat && s.tick < (animal.staggerUntil ?? 0)) { animal.behavior = 'staggered'; continue; }
      if (threat.breach && distance(animal.pos, entrance) === 1) {
        animal.behavior = 'breaching';
        if (forceEntrance(s, threat, animal)) break;
        continue;
      }
      if (retreat) delete animal.crossing;
      animal.behavior = retreat ? 'withdrawing' : animal.crossing ? 'crossing' : 'raiding';
      if (!retreat && stash?.amount && animal.pos === stash.pos) {
        const amount = Math.min(stash.amount, 4 + Math.max(0, threat.count - 2) * 2);
        stash.amount -= amount;
        if (stockKey(stash.key) === 'food') s.stock.food -= amount;
        if (!stash.amount) s.stacks.splice(s.stacks.indexOf(stash), 1);
        threat.stolen += amount;
        effect(s, animal.pos, 'bonus', '−' + amount + ' припасов');
        break;
      }
      if ((s.tick + animal.id) % 2 && threat.kind !== 'frenzy') continue;
      const outside = threat.breach ? field(animal.pos) : null;
      const approach = outside ? neighbors(entrance).filter(cell => outside.has(cell)).sort((a, b) => outside.get(a) - outside.get(b)) : [];
      const backup = targets.find(c => c !== victim);
      const destinations = retreat ? [animal.origin] : [victim?.pos, backup?.pos, stash?.pos ?? camp, ...approach];
      let next;
      for (const goal of destinations) {
        if (goal === undefined || !hostileWalkable(s.tiles[goal])) continue;
        const steps = field(goal), current = steps.get(animal.pos) ?? Infinity;
        const score = pos => steps.get(pos) + (!retreat && s.tiles[pos].type === 'barricade' && animal.crossing?.pos !== pos ? .5 : 0);
        next = neighbors(animal.pos).filter(near => !occupied.has(near) && hostileWalkable(s.tiles[near]) &&
          (steps.get(near) ?? Infinity) < current).sort((a, b) => score(a) - score(b))[0];
        if (next !== undefined) break;
      }
      if (next !== undefined && !retreat && !crossBarricade(s, animal, next)) continue;
      delete animal.crossing;
      if (next === undefined) continue;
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
      releaseGuard(s);
      note(s, threat.name + '. Противники отступают.', 'story');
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
    const trip = journeyOf(s, person);
    return trip !== null && trip.stage !== 'walking';
  };
  const campCrew = s => living(s).filter(person => !away(s, person));
  const visionCache = new WeakMap();
  const visionAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function vision(s) {
    if (!s?.visionEnabled || s.result) return null;
    const cached = visionCache.get(s);
    if (cached?.tick === s.tick) return cached;
    const visible = new Uint8Array(W * H);
    const explored = new Uint8Array(Math.ceil(visible.length / 6));
    for (let i = 0; i < (s.explored?.length ?? 0); i++) explored[i] = Math.max(0, visionAlphabet.indexOf(s.explored[i]));
    const radius = s.weather === 'fog' ? 6 : 8;
    let updated = false;
    for (const person of campCrew(s)) {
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
  const factionNames = ['Вересковый двор', 'Союз переправы', 'Сторожа ключей', 'Серые тропы', 'Каменщики долины'];
  const factionColors = ['#b77f63', '#b9a671', '#87aaa5', '#aa8496', '#9ea780'];
  const factionDailyRation = 3, factionRecruitCost = 8, factionRecruitLimit = 6;
  const factionRecruitInterval = DAY * 5;
  const factionTrades = [
    { pay: 'wood', cost: 5, receive: 'food', cargo: 'grain', amount: 6 },
    { pay: 'food', cost: 5, receive: 'wood', cargo: 'wood', amount: 6 },
    { pay: 'wood', cost: 4, receive: 'meds', cargo: 'meds', amount: 2 },
    { pay: 'wood', cost: 5, receive: 'food', cargo: 'jerky', amount: 6 },
    { pay: 'food', cost: 5, receive: 'wood', cargo: 'wood', amount: 7 },
  ];
  function prepareFactions(s) {
    if (s.valley) return s.valley;
    const valley = s.valley = { rng: (s.seed ^ 0x4ab35c79) >>> 0, nextId: 1000, groups: [], prisoners: [] };
    const camp = campGround(s);
    const candidates = [...localDistances(s, camp, largeMap ? 63 : 37, true)].filter(([pos, length]) =>
      length >= 12 && bareGround(s.tiles[pos]) && !s.tiles[pos].floor && !s.tiles[pos].order &&
      neighbors(pos).filter(cell => passable(s.tiles[cell])).length >= 3);
    for (let id = 0; id < (largeMap ? 5 : 4); id++) {
      const spots = candidates.filter(([pos, length]) => length <= 27 + id * 8 &&
        valley.groups.every(group => distance(group.pos, pos) >= 11));
      if (!spots.length) break;
      const [pos] = sample(valley, spots);
      const group = { id, pos, name: factionNames[id], color: factionColors[id], food: 14, wood: 12, meds: id === 2 ? 3 : 0, plots: 1,
        shelters: 1, reputation: id === 3 ? -18 : 0, links: {}, members: [], lastNews: 'Основали лагерь.', stance: 'neutral' };
      for (const home of neighbors(pos).filter(cell => passable(s.tiles[cell])).slice(0, 2)) {
        group.members.push(colonist(s.seed, valley.nextId++, home));
      }
      valley.groups.push(group);
    }
    return valley;
  }
  const factionRelation = (group, other) => group.links[other.id] ?? 0;
  function changeFactionRelation(a, b, delta) {
    const value = clamp(factionRelation(a, b) + delta, -100, 100);
    a.links[b.id] = b.links[a.id] = value;
    return value;
  }
  const knownFactions = s => (s.valley?.groups ?? []).filter(group => !group.disbanded &&
    (group.met || vision(s)?.visible[group.pos]));
  const factionEnvoy = group => group.members.find((person, i) => person.hp >= 40 && (!group.mission || i > 0));
  function factionTrade(s, group) {
    const offer = factionTrades[group.id] ?? factionTrades[0];
    const reserve = offer.receive === 'food' ? group.members.length * 2 : offer.receive === 'wood' ? 3 : 0;
    const envoy = group.visit ? group.members.find(person => person.id === group.visit.envoy) : factionEnvoy(group);
    const reason = group.stance === 'hostile' ? 'Враждебное поселение' : group.visit ? 'Обмен уже в пути' :
      s.stock[offer.pay] < offer.cost ? 'Не хватает припасов лагеря' :
        (group[offer.receive] ?? 0) < offer.amount + reserve ? 'У соседей мало свободных запасов' : !envoy ? 'Некому идти с грузом' : '';
    return { offer, envoy, reason, visit: group.visit };
  }
  function addFactionSettler(s, person, near = campGround(s)) {
    const occupied = new Set(campCrew(s).map(worker => worker.pos));
    const pos = passable(s.tiles[near]) && !occupied.has(near) ? near : freeStandingPath(s, near, occupied)?.at(-1);
    if (pos === undefined) return false;
    for (const other of campCrew(s)) {
      const key = bondKey(person, other), score = s.valley?.bonds?.[key];
      if (score !== undefined) s.bonds[key] = score;
    }
    s.colonists.push({ ...person, pos, from: pos, task: null, hunger: 0 });
    note(s, person.name + ' присоединяется к лагерю.', 'good', 'people');
    return true;
  }
  function factionAction(s, id, action) {
    const group = knownFactions(s).find(candidate => candidate.id === id);
    if (!group || s.result || group.visit || s.tick < (group.nextContact ?? 0)) return false;
    if (action === 'gift' || action === 'truce') {
      if (s.stock.food < 5 || action === 'truce' && group.stance !== 'hostile') return false;
      spendStock(s, 'food', 5);
      group.food += 5;
      group.reputation = clamp(group.reputation + (action === 'truce' ? 30 : 14), -100, 100);
      if (action === 'truce') group.stance = 'neutral';
    } else if (action === 'ally') {
      if (group.stance !== 'neutral' || group.reputation < 45) return false;
      group.stance = 'allied';
    } else if (action === 'trade') {
      const { offer, envoy, reason } = factionTrade(s, group);
      if (reason) return false;
      const destination = campGround(s), path = findPath(s, envoy.pos, destination);
      if (!path) return false;
      spendStock(s, offer.pay, offer.cost);
      group[offer.receive] -= offer.amount;
      group.visit = { ...offer, envoy: envoy.id, destination, path, due: s.tick + DAY * 5 };
      group.lastNews = envoy.name + ' везёт обменный груз к лагерю.';
    } else if (action === 'recruit') {
      if (group.stance !== 'allied' || group.reputation < 64 || group.members.length < 2 || s.stock.food < 6 ||
          !addFactionSettler(s, group.members.at(-1))) return false;
      group.members.pop(); spendStock(s, 'food', 6); group.reputation -= 10;
    } else if (action === 'unite') {
      if (group.stance !== 'allied' || group.reputation < 80 || s.stock.food < group.members.length * 5) return false;
      const members = group.members.filter(person => !addFactionSettler(s, person, person.pos));
      spendStock(s, 'food', (group.members.length - members.length) * 5);
      if (members.length === group.members.length) return false;
      group.members = members;
      if (!members.length) group.disbanded = true;
    } else if (action === 'war') {
      group.stance = 'hostile'; group.reputation = -65;
    } else return false;
    group.met = true;
    group.nextContact = s.tick + 8;
    note(s, group.name + ' · ' + (action === 'trade' ? group.lastNews : 'отношения ' + group.reputation + '.'), 'story', 'people');
    return true;
  }
  function factionDay(s, valley, group, groups) {
    group.nextRecruitAt ??= s.tick + DAY * (3 + group.id % 3);
    const farmers = group.members.filter(person => (person.job === 'farm' || person.job === 'forage') && person.mood >= 35).length;
    group.food += group.plots * 4 + farmers * 2 - group.members.length * factionDailyRation;
    group.wood += group.members.filter(person => person.job === 'wood' || person.job === 'build').length + 2;
    if (group.wood >= 8 && (group.id === 2 || group.members.some(person => person.job === 'heal')) && (group.meds ?? 0) < 8) {
      group.wood -= 2;
      group.meds = (group.meds ?? 0) + 1;
    }
    if (group.food < 0) {
      group.food = 0;
      const sick = group.members.find(person => person.hp < 42) ?? group.members.at(-1);
      if (sick) {
        sick.hp -= 18;
        if (sick.hp <= 0) group.members = group.members.filter(person => person !== sick);
      }
      group.lastNews = 'Не хватает пищи.';
      if (group.wood >= 3) { group.plots++; group.wood -= 3; }
    } else if (group.wood >= 9 && group.shelters * 3 < group.members.length + 2) {
      group.shelters++; group.wood -= 9; group.lastNews = 'Построили новое укрытие.';
    } else if (group.members.length && group.members.length < Math.min(factionRecruitLimit, group.shelters * 3) &&
        s.tick >= group.nextRecruitAt && group.food >= factionRecruitCost + (group.members.length + 1) * factionDailyRation) {
      group.members.push(colonist(s.seed, valley.nextId++, group.pos));
      group.food -= factionRecruitCost;
      group.nextRecruitAt = s.tick + factionRecruitInterval;
      group.lastNews = 'Приняли путника.';
    }
    if (!group.members.length) { group.disbanded = true; return; }
    for (const [i, person] of group.members.entries()) {
      const other = group.members[(i + 1) % group.members.length];
      if (person === other) continue;
      const key = bondKey(person, other);
      const affinity = person.trait === other.trait ? 2 : 0;
      const change = group.food < 4 ? -5 + affinity : 2 + affinity;
      const score = (valley.bonds ??= {})[key] = clamp((valley.bonds[key] ?? 0) + change, -20, 20);
      person.mood = clamp(person.mood + (score >= 3 ? 2 : score <= -3 ? -3 : 0) + (group.food < 4 ? -4 : 1));
      if (group.food >= 4) person.hp = clamp(person.hp + (person.job === 'heal' ? 8 : 3));
    }
    for (const other of groups) {
      if (other.id <= group.id || other.disbanded || distance(group.pos, other.pos) > 42) continue;
      const hungry = group.food < 6 || other.food < 6;
      const shock = group.members.some(person => person.mood < 32) || other.members.some(person => person.mood < 32);
      const delta = hungry ? -9 : shock ? -3 : 6;
      const relation = changeFactionRelation(group, other, delta);
      if (relation >= 42 && hungry) {
        const supported = group.food <= other.food ? group : other, donor = supported === group ? other : group;
        if (donor.food > 13) {
          donor.food -= 4; supported.food += 4;
          changeFactionRelation(group, other, 5);
          supported.lastNews = 'Получили припасы от дружественного поселения.';
        }
      } else if (relation <= -28) {
        const aggressor = group.food <= other.food ? group : other, defender = aggressor === group ? other : group;
        if (!aggressor.mission && !aggressor.visit && aggressor.members.length >= 2 && defender.food >= 4)
          aggressor.mission = { target: defender.id, kind: 'raid' };
        group.lastNews = 'Конфликт с поселением «' + other.name + '».';
      } else if (relation >= 18 && !group.mission && !group.visit && group.food >= 9 && other.food >= 9) {
        group.mission = { target: other.id, kind: 'trade' };
      }
      if (relation >= 65 && !group.visit && !other.visit && group.members.length + other.members.length <= 8 && other.food <= group.food) {
        group.members.push(...other.members);
        group.food += other.food; group.wood += other.wood;
        group.meds = (group.meds ?? 0) + (other.meds ?? 0);
        other.members = []; other.disbanded = true;
        group.lastNews = 'Объединились с поселением «' + other.name + '».';
      }
    }
  }
  function factionBonds(s, group) {
    return group.members.flatMap((person, i) => group.members.slice(i + 1).map(other => ({
      person: person.name, other: other.name, score: s.valley?.bonds?.[bondKey(person, other)] ?? 0
    }))).filter(pair => Math.abs(pair.score) >= 3).sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  }
  function advanceFactionVisit(s, group) {
    const visit = group.visit;
    if (!visit) return;
    const envoy = group.members.find(person => person.id === visit.envoy);
    const expired = s.tick >= visit.due;
    if (!envoy || group.disbanded || expired) {
      if (!visit.delivered) {
        s.stock[visit.pay] += visit.cost;
        group[visit.receive] += visit.amount;
        note(s, group.name + ' сообщает, что обмен сорвался. Припасы остаются у лагеря.', 'story', 'trails');
      }
      delete group.visit;
      return envoy;
    }
    if (s.threats.active) {
      envoy.from = envoy.pos;
      visit.due += 3;
      return envoy;
    }
    if (!walkVisitor(s, envoy, visit.delivered ? group.pos : campGround(s), visit)) return envoy;
    if (visit.delivered) {
      group[visit.pay] += visit.cost;
      delete group.visit;
      return envoy;
    }
    addPile(s, campGround(s), visit.cargo, visit.amount, true);
    group.reputation = clamp(group.reputation + 8, -100, 100);
    group.lastNews = envoy.name + ' доставляет обменный груз.';
    note(s, group.lastNews + ' ' + T.supplies({ [visit.cargo]: visit.amount }) + '.', 'good', 'trails');
    visit.delivered = true;
    visit.due = s.tick + DAY * 5;
    return envoy;
  }
  function advanceFactions(s) {
    const valley = s.valley;
    if (!valley) return;
    const groups = valley.groups;
    if (s.tick % 3) {
      for (const group of groups) for (const person of group.members) person.from = person.pos;
      return;
    }
    const occupied = new Set([...campCrew(s), ...groups.flatMap(group => group.members)].map(person => person.pos));
    const raiding = new Set(activeAnimals(s).map(animal => animal.settler).filter(Number.isInteger));
    const view = vision(s);
    for (const group of groups) {
      if (group.disbanded) { advanceFactionVisit(s, group); continue; }
      if (view?.visible[group.pos] || group.members.some(person => view?.visible[person.pos])) group.met = true;
      if (s.tick % DAY === 0) factionDay(s, valley, group, groups);
      const courier = advanceFactionVisit(s, group);
      if (s.tick % DAY === 0 && group.stance === 'allied' && group.food >= 15) {
        group.food -= 3;
        s.stock.food += 3;
        group.lastNews = 'Отправили припасы союзникам.';
      }
      const envoy = group.members.find(person => person !== courier), mission = group.mission;
      if (!envoy) continue;
      const destination = mission && groups.find(other => other.id === mission.target && !other.disbanded);
      if (mission && !destination) delete group.mission;
      if (destination && !mission.path) mission.path = findPath(s, envoy.pos, destination.pos, true) ?? [];
      if (destination && !mission.path.length) {
        if (distance(envoy.pos, destination.pos) <= 1) {
          if (mission.kind === 'trade') {
            const seller = group.food >= destination.food ? group : destination, buyer = seller === group ? destination : group;
            if (seller.food >= 9 && buyer.wood >= 3) {
              seller.food -= 3; buyer.food += 3;
              buyer.wood -= 3; seller.wood += 3;
              changeFactionRelation(group, destination, 7);
              group.lastNews = 'Обменялись запасами с поселением «' + destination.name + '».';
            }
          } else {
            const guard = destination.members[0];
            if (guard) guard.hp -= group.members.length >= destination.members.length ? 28 : 14;
            envoy.hp -= guard ? 20 : 6;
            if (guard?.hp <= 0) destination.members.shift();
            if (envoy.hp <= 0) group.members.shift();
            const loot = Math.min(7, destination.food);
            group.food += loot; destination.food -= loot; changeFactionRelation(group, destination, -12);
            group.lastNews = 'Вернулись с добычей после стычки.';
          }
        }
        delete group.mission;
      }
      for (const person of group.members) {
        if (raiding.has(person.id) || person === courier) continue;
        person.from = person.pos;
        const next = person === envoy && group.mission?.path?.length ? group.mission.path[0] :
          sample(valley, neighbors(person.pos).filter(pos => Math.abs(pos % W - group.pos % W) +
            Math.abs(Math.floor(pos / W) - Math.floor(group.pos / W)) <= 5 && passable(s.tiles[pos])));
        if (next === undefined || occupied.has(next) || !passable(s.tiles[next])) {
          if (person === envoy && group.mission?.path?.length) delete group.mission.path;
          continue;
        }
        if (person === envoy && group.mission?.path?.length) group.mission.path.shift();
        occupied.delete(person.pos);
        person.pos = next;
        occupied.add(next);
      }
      if (!group.mission && distance(envoy.pos, group.pos) > 5 && group.members.includes(envoy)) {
        const way = findPath(s, envoy.pos, group.pos);
        if (way?.length && !occupied.has(way[0])) envoy.pos = way[0];
      }
    }
    valley.prisoners = valley.prisoners.filter(entry => entry.status === 'captive' || entry.status === 'transport' || entry.until > s.tick);
  }
  function prisonerAction(s, id, action) {
    const prisoners = s.valley?.prisoners;
    const prisoner = prisoners?.find(entry => entry.person.id === id);
    if (!prisoner || s.result) return false;
    if (action === 'capture') {
      if (prisoner.status !== 'down' || campCrew(s).every(person => person.casualty ||
          distance(person.pos, prisoner.pos) > 6)) return false;
      prisoner.status = 'ordered';
      return true;
    }
    if (action === 'recruit') {
      if (prisoner.status !== 'captive' || s.tick - prisoner.since < DAY || s.stock.food < 8 ||
          !addFactionSettler(s, prisoner.person)) return false;
      spendStock(s, 'food', 8);
    } else if (action === 'release') {
      const origin = s.valley.groups.find(group => group.id === prisoner.faction && !group.disbanded);
      if (origin) {
        origin.members.push({ ...prisoner.person, pos: origin.pos, from: origin.pos });
        origin.reputation = clamp(origin.reputation + 17, -100, 100);
      }
    } else return false;
    prisoners.splice(prisoners.indexOf(prisoner), 1);
    return true;
  }
  function captureWork(s, worker, task) {
    const prisoner = s.valley?.prisoners.find(entry => entry.person.id === task.prisoner);
    if (!prisoner || prisoner.status === 'captive') { worker.task = null; return; }
    if (activeAnimals(s).some(animal => activeHostile(animal) && distance(worker.pos, animal.pos) <= 2)) {
      prisoner.status = 'ordered';
      worker.task = null;
      return;
    }
    if (task.path.length) {
      if (!passable(s.tiles[task.path[0]])) {
        prisoner.status = 'ordered'; worker.task = null;
        return;
      }
      walkSteps(s, worker, task.path);
      if (task.carrying) prisoner.pos = worker.pos;
      return;
    }
    if (!task.carrying) {
      const path = findPath(s, worker.pos, campGround(s));
      if (!path) { worker.task = null; return; }
      task.path = path;
      task.carrying = true;
      prisoner.status = 'transport';
      prisoner.pos = worker.pos;
      return;
    }
    prisoner.status = 'captive';
    prisoner.since = s.tick;
    worker.task = null;
    note(s, worker.name + ' ведёт пленника в лагерь.', 'story', 'people');
  }
  function freeStandingPath(s, start, occupied, avoid) {
    const parents = new Map([[start, null]]), queue = [start];
    let fallback;
    for (let i = 0; i < queue.length; i++) {
      for (const pos of neighbors(queue[i])) {
        if (parents.has(pos) || !passable(s.tiles[pos])) continue;
        parents.set(pos, queue[i]);
        if (!occupied.has(pos)) {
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
    const carried = new Set(crew.filter(c => c.task?.job === 'rescue' && c.task.carrying).map(c => c.task.patient));
    const stationary = crew.filter(c => !carried.has(c.id) && !c.task?.path?.length && !journeyOf(s, c)?.path?.length);
    const positionPriority = c => c.casualty ? 3 : c.drafted && !c.task ||
      ['guard', 'recover', 'rest', 'convalesce', 'shelter'].includes(c.task?.job) ? 2 :
      c.task && !['move', 'clearSite', 'retreat'].includes(c.task.job) ? 1 : 0;
    stationary.sort((a, b) => positionPriority(b) - positionPriority(a) || Number(b.pos === b.from) - Number(a.pos === a.from));
    for (const c of stationary) {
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
      if (carried.has(c.task?.patient)) {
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
    else if (person.drafted) reason = 'Снимите боевой режим перед походом.';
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
    note(s, `${person.name} отправляется в путь. Цель — ${T.routes[id].name}.`, 'story', 'trails');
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
      note(s, `${person.name} отменяет выход и возвращает дорожные припасы.`, 'story', 'trails');
    } else {
      trip.stage = 'returning';
      trip.due = s.tick + Math.ceil(T.travelTime(trip.site, trip.plan, person).inbound / 2);
      note(s, `${person.name} поворачивает назад.`, 'story', 'trails');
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
        note(s, `${person.name} возвращается в лагерь обходной тропой.`, 'story', 'trails');
      }
      if (trip.loot) {
        for (const [key, amount] of Object.entries(trip.loot)) s.stock[key] += amount;
        s.trails.completed.push({ site: trip.site, guide: person.name, loot: trip.loot, tick: s.tick, injured: trip.injured });
        note(s, `${person.name} возвращается с добычей. ${name}: ${T.supplies(trip.loot)}.`, 'journey', 'trails');
        if (T.routes[trip.site].find) note(s, T.routes[trip.site].find + ' теперь в лагере.', 'good', 'trails');
        award(s, person, 'forage', 5);
      } else note(s, `${person.name} возвращается в лагерь.`, 'story', 'trails');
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
      note(s, person.name + ' получает травму. ' + result.setback, 'bad', 'trails');
    } else if (result.mood) person.mood = clamp(person.mood + result.mood);
    trip.injured = injured;
    trip.loot = T.spoils(result, person);
    trip.stage = 'returning';
    trip.due = s.tick + T.travelTime(trip.site, trip.plan, person).inbound;
    return true;
  }
  const buildings = (s, type) => largeMap ? navigationGrid(s).byType.get(type)?.size ?? 0 : s.tiles.filter(t => t.type === type).length;
  const sealsRoom = tile => walls.includes(tile.type) || tile.type === 'door';
  function updateDoors(s, crew) {
    const doors = entrances.flatMap(type => [...tilePositions(s, type)]);
    if (!doors.length) return;
    const crossing = new Set();
    for (const person of [...crew, ...stationTravelers(s)]) if (!person.dead) {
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
  const roofCache = new WeakMap();
  function indoorTiles(s) {
    const enclosed = enclosedTiles(s);
    if (!s.roofs) return enclosed;
    const cached = roofCache.get(s);
    if (cached?.enclosed === enclosed && cached.roofs === s.roofs) return cached.covered;
    const covered = enclosed.slice();
    for (const [pos, hasRoof] of Object.entries(s.roofs)) covered[pos] = hasRoof;
    roofCache.set(s, { enclosed, roofs: s.roofs, covered });
    return covered;
  }
  function indoorFurniture(s, ...types) {
    const cache = runtime.get(s)?.furniture, key = types.join('|');
    if (cache?.has(key)) return cache.get(key);
    const eligible = largeMap ? types.flatMap(type => [...tilePositions(s, type)]).sort((a, b) => a - b) :
      s.tiles.flatMap((tile, pos) => types.includes(tile.type) ? [pos] : []);
    const indoors = eligible.length ? indoorTiles(s) : null;
    const reachable = eligible.some(pos => indoors[pos]) ? paths(s, campPosition(s)) : null;
    const result = reachable ? eligible.filter(pos => indoors[pos] && reachable[pos] >= 0) : [];
    cache?.set(key, result);
    return result;
  }
  const indoorBeds = s => indoorFurniture(s, 'bed');
  const indoorSleeping = s => indoorFurniture(s, 'bed', 'sleepSpot')
    .sort((a, b) => Number(s.tiles[a].type === 'sleepSpot') - Number(s.tiles[b].type === 'sleepSpot'));
  function heatedInterior(s, indoors = indoorTiles(s)) {
    const warm = new Set();
    const pending = [...tilePositions(s, 'stove')].filter(pos => indoors[pos]);
    for (const pos of pending) warm.add(pos);
    for (let i = 0; i < pending.length; i++) for (const pos of neighbors(pending[i])) {
      if (indoors[pos] && !sealsRoom(s.tiles[pos]) && !warm.has(pos)) {
        warm.add(pos);
        pending.push(pos);
      }
    }
    return warm;
  }
  function heatedBeds(s) {
    if (!buildings(s, 'stove')) return [];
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
  const shelterHours = s => s.weather === 'cold' && (s.tick % DAY >= 33 || s.tick % DAY < 3);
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
  function legacyShelter(s, c, index, capacity) {
    return index < capacity && !c.drafted && c.patrol === undefined && c.task?.job !== 'guard' &&
      distance(c.pos, campPosition(s)) <= 3;
  }
  const protectedFood = s => 30 + buildings(s, 'pantry') * 16 + indoorFurniture(s, 'shelf').length * 8;
  const floodLoss = s => buildings(s, 'pantry') || indoorFurniture(s, 'shelf').length ? 2 : 8;
  const hasLens = s => !!s.trails?.completed.some(entry => entry.site === 'ridge');
  const discovered = (s, id) => s.research?.completed.includes(id) ?? false;
  function researchStatus(s, id) {
    return Object.hasOwn(technologies, id) ? { ...technologies[id], active: s.research?.active === id, completed: discovered(s, id),
      progress: s.research?.progress[id] ?? 0 } : null;
  }
  function setResearch(s, id) {
    if (s.result || id !== null && (!Object.hasOwn(technologies, id) || discovered(s, id)) || (s.research?.active ?? null) === id) return false;
    const research = s.research ??= { active: null, progress: {}, completed: [] };
    research.active = id;
    for (const c of s.colonists) if (c.task?.job === 'research') c.task = null;
    return true;
  }
  function buildRestriction(s, type) {
    if (s.result) return 'Экспедиция завершена.';
    if (legacyBuildings.includes(type)) return 'Эта постройка встречается в старых сохранениях.';
    const topic = researchByBuild[type];
    if (topic && !discovered(s, topic)) return 'Нужно исследование «' + technologies[topic].name + '».';
    if (type !== 'beacon') return '';
    if (!hasLens(s)) return 'Нужна линза из сторожки на гребне.';
    if (s.tiles.some(t => t.type === 'beacon' || t.order === 'beacon')) return 'Одной башни достаточно.';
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
    let bedsQueued = 0;
    for (const pos of orderedPositions(s)) {
      const tile = s.tiles[pos];
      orders.set(tile.order, (orders.get(tile.order) ?? 0) + 1);
      if (['bed', 'sleepSpot'].includes(blueprint(tile))) bedsQueued++;
    }
    const queueCount = type => orders.get(type) ?? 0;
    return {
      occupied, beds: shelters(s), bedsQueued: queueCount('hut') * 2 + queueCount('mend') + bedsQueued,
      ...foodOutlook(s, occupied), protectedFood: protectedFood(s),
      sick: group.filter(person => person.sick).length, storage: storageCount(s),
      fields: crops.reduce((count, type) => count + buildings(s, type) + queueCount(type), 0),
      herbBeds: buildings(s, 'herbs') + queueCount('herbs'),
      nextCold: s.weather === 'cold' ? today : today + nextCold - phase,
      outlook: Array.from({ length: 4 }, (_, offset) => {
        const date = today + offset;
        return { day: date, weather: offset === 0 ? s.weather : scheduledWeather(profile, date) };
      })
    };
  }
  const fieldTarget = (s, people) => people ? people + (s.mode === 'severe' ? 3 : 1) : 0;
  function foodOutlook(s, people = campCrew(s).length) {
    const foodPerDay = people * ((s.weather === 'cold' ? 4 : 3) - Number(s.rations === 'light'));
    const foodReserve = s.stock.food + mealCount(s);
    const foodDays = foodPerDay ? foodReserve / foodPerDay : null;
    const foodLoose = s.piles.reduce((total, pile) => total + (stockKey(pile.key) === 'food' ? pile.amount : 0), 0);
    return { foodPerDay, foodReserve, foodDays, foodLoose };
  }
  function foodReserveTicks(s, report) {
    if (!report.occupied) return null;
    const profile = modeOf(s), meals = 3 - Number(s.rations === 'light');
    const today = day(s), cycleCost = DAY * report.occupied * (meals * SEASON_CYCLE + profile.cold.length);
    let budget = report.foodReserve * DAY;
    let elapsed = 0, date = today, length = DAY - s.tick % DAY;
    while (budget > 0) {
      const forecast = date === today ? s.weather : scheduledWeather(profile, date);
      const rate = report.occupied * (meals + Number(forecast === 'cold'));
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
    const shelterMissing = Math.max(0, report.occupied - report.beds);
    const outdoorBeds = shelterMissing ? Math.max(0, buildings(s, 'bed') + buildings(s, 'sleepSpot') - indoorSleeping(s).length) : 0;
    return { frostDay: report.nextCold, frostIn: Math.max(0, (report.nextCold - 1) * DAY - s.tick),
      shelterMissing, outdoorBeds, builders: active('build'), farmers: active('farm'),
      remainingFood, foodLoose: report.foodLoose, harvest,
      respite: Math.max(0, (s.threats.incidentsResumeAt ?? 0) - s.tick),
      foodGap: remainingFood !== null && (remainingFood < DAY || !!harvest && harvest.remaining > remainingFood) };
  }
  function foodRecovery(s) {
    const workers = campCrew(s).filter(c => !c.casualty && !c.drafted);
    const nearby = localDistances(s, campGround(s), 10, true);
    const canHaul = workers.some(c => workPriority(c, 'haul'));
    const canForage = workers.some(c => workPriority(c, 'forage'));
    const loose = s.piles.filter(item => !item.urgent && nearby.has(item.pos) &&
      (stockKey(item.key) === 'food' || item.key === 'meal')).sort((a, b) => nearby.get(a.pos) - nearby.get(b.pos) || b.amount - a.amount)[0];
    const berry = s.weather !== 'cold' && !s.threats.active ? [...nearby.keys()].find(pos => {
      const tile = s.tiles[pos];
      return !tile.order && berriesReady(s, tile);
    }) : undefined;
    return { loose, berry, canHaul, canForage };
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
    if (report.beds < report.occupied) {
      const roof = s.tiles.findIndex(tile => tile.type === 'damagedHut' && !tile.order);
      if (roof >= 0 && route(paths(s, campPosition(s)), campPosition(s), roof, true)) return { type: 'mend', pos: roof, reason: 'Вернётся сухое место для сна.' };
      if (report.beds + report.bedsQueued < report.occupied) {
        const indoors = indoorTiles(s), reachable = paths(s, campPosition(s));
        const space = s.tiles.some((tile, pos) => indoors[pos] && reachable[pos] >= 0 &&
          [0, 1].some(turn => canPlace(s, pos, 'sleepSpot', turn) &&
            buildingFootprint(pos, 'sleepSpot', turn).every(cell => indoors[cell])));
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
  function changeBond(s, a, b, amount) {
    if (a === b) return;
    const old = bond(s, a, b);
    const next = clamp(old + amount, -6, 6);
    if (next === old) return;
    (s.bonds ??= {})[bondKey(a, b)] = next;
    if (old < 3 && next >= 3) note(s, `${a.name} и ${b.name} сдружились.`, 'good', 'people');
    if (old > -3 && next <= -3) note(s, `${a.name} и ${b.name} избегают разговоров друг с другом.`, 'bad', 'people');
  }
  function nearbyBonds(s, c, group) {
    const scores = group.filter(other => other !== c && distance(c.pos, other.pos) <= 2).map(other => bond(s, c, other));
    return { friend: scores.some(score => score >= 3), tension: scores.some(score => score <= -3), company: scores.length > 0 };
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
        `${first.name} и ${second.name} провели вечер за совместной работой.`, 'good', 'people');
    } else {
      for (const person of [first, second]) person.mood = clamp(person.mood - (atOdds ? 6 : 3));
      if (atOdds) changeBond(s, first, second, -2);
      note(s, atOdds ? `Припасы оставили на холодные ночи. ${first.name} и ${second.name} разошлись в молчании.` :
        `${first.name} и ${second.name} отложили свою затею до оттепели.`, 'story', 'people');
    }
    s.story = null;
    return true;
  }
  const has = (c, id) => c.perks.includes(id);
  const proc = (s, c, id, chance) => has(c, id) && random(s) < chance;
  const rank = (c, id) => c.perks.filter(perk => perk === id).length;
  const workPriority = (c, job) => c.work?.[job] ?? 2;
  const foodToTame = c => tameCost - Number(has(c, 'patientLure'));
  function rankBonus(c, job, modifier, limit, half) {
    const count = rank(c, job + '.' + modifier);
    return limit * count / (count + half);
  }
  const skillPace = (c, job) => 1 + rankBonus(c, job, 'pace', .30, 5) + (c.mood >= 70 ? rankBonus(c, job, 'focus', .50, 4) : 0);
  function strikeInterval(s, c, job, base = job === 'combat' ? 3 : 2, rhythm = false) {
    const levelBonus = Math.min(.65, Math.max(0, (c.skills?.[job]?.level ?? 1) - 1) * .10);
    return Math.max(1, (base - Number(rhythm)) / ((skillPace(c, job) + levelBonus) * tempo(s, job)));
  }
  const skillEase = (c, job) => 1 - rankBonus(c, job, 'ease', .45, 4);
  const skillRhythm = (s, c, job) => {
    const chance = rankBonus(c, job, 'rhythm', .48, 3);
    return chance > 0 && random(s) < chance;
  };
  function setWorkPriority(s, id, job, value) {
    const c = s.colonists.find(person => person.id === id && !person.dead);
    if (!c || !Object.hasOwn(workTypes, job) || !Number.isInteger(value) || !Object.hasOwn(workPriorities, value)) return false;
    const previous = workPriority(c, job);
    if (previous === value) return false;
    (c.work ??= {})[job] = value;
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
  const bareGround = ({ type }) => type === 'grass' || type === 'stump' || type === 'path';
  const berryBush = tile => tile?.type === 'grass' && tile.variant === 5 && !tile.floor;
  const berriesReady = (s, tile) => berryBush(tile) && s.weather !== 'cold' && s.tick >= (tile.bareUntil ?? 0);
  const plantBlocksBuilding = tile => tile?.type === 'tree' || tile?.type === 'wildHerbs' || tile?.type === 'reeds';
  const plantJob = tile => tile?.type === 'tree' ? 'wood' :
    plantBlocksBuilding(tile) || berryBush(tile) ? 'clearPlants' : null;
  const queuedPlantClearance = tile => !!tile.order && tile.order === plantJob(tile) && !tile.afterCut;
  const wallProject = type => walls.includes(type) || type === 'fence';
  const replacesBarrier = (type, old) => (type === 'door' && walls.includes(old)) || (type === 'fenceGate' && old === 'fence');
  const removable = tile => Object.hasOwn(builds, tile.type) || tile.type === 'damagedHut' || (bareGround(tile) && tile.floor);
  const blueprint = tile => {
    const order = tile?.afterCut ?? tile?.order;
    return project(order) ? order : null;
  };
  function constructionQueue(s) {
    const queue = [];
    for (const pos of orderedPositions(s)) {
      const tile = s.tiles[pos], type = blueprint(tile);
      if (type) queue.push({ pos, type, urgent: !!tile.urgent,
        clearing: !!tile.afterCut || Object.hasOwn(footprintSizes, type) && !footprintReady(s, pos),
        progress: Math.floor((tile.buildWork ?? 0) / project(type).time * 100), supply: buildingSupply(s, pos) });
    }
    for (const [pos, plans] of Object.entries(s.layerQueue ?? {})) {
      for (const plan of plans) queue.push({ pos: Number(pos), type: plan.order, waiting: true, urgent: !!plan.urgent });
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
  function productionCell(s, pos) {
    pos = buildingAnchor(s, pos);
    if (!productionBuildings.has(s.tiles[pos]?.type)) return undefined;
    const cells = buildingCells(s, pos), center = cells[Math.floor(cells.length / 2)];
    const [dx, dy] = directions[normalizeTurn(s.tiles[pos].rotation)];
    const side = dx * W - dy;
    return [center + side, center - side].find(cell => neighbors(center).includes(cell) &&
      passable(s.tiles[cell]) && !entrances.includes(s.tiles[cell].type));
  }
  function workCellTaken(s, worker, cell, standing = true) {
    return campCrew(s).some(other => other !== worker && (other.task?.workCell === cell ||
      standing && other.pos === cell && !other.task?.path?.length));
  }
  function workPosition(s, worker, pos) {
    const cell = productionCell(s, pos);
    return cell !== undefined && !workCellTaken(s, worker, cell) ? cell : undefined;
  }
  function canReinstall(s, source) {
    const tile = s.tiles[buildingAnchor(s, source)];
    return !s.result && movableBuildings.has(tile?.type) && !hasObjectOrder(tile);
  }
  function reinstallCells(s, source, target, rotation) {
    if (!canReinstall(s, source)) return [];
    source = buildingAnchor(s, source);
    const old = buildingCells(s, source), type = s.tiles[source].type;
    const cells = buildingFootprint(target, type, rotation).slice(0, old.length);
    return cells.length === old.length && cells.every(pos => {
      const tile = s.tiles[pos];
      return !old.includes(pos) && bareGround(tile) && !tile.order && !tile.stockpile &&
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
    for (const pos of cells) s.tiles[pos].reinstallFrom = source;
    setTileOrder(s, source, 'reinstall');
    return true;
  }
  function cancelReinstall(s, source) {
    const plan = s.reinstalls?.[source];
    if (!plan) return false;
    for (const pos of plan.cells) delete s.tiles[pos].reinstallFrom;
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
      return;
    }
    if (campCrew(s).some(person => !person.dead && plan.cells.includes(person.pos)) ||
        activeAnimals(s).some(animal => plan.cells.includes(animal.pos))) return;
    if (plan.cells.some(pos => s.tiles[pos].reinstallFrom !== task.pos || !bareGround(s.tiles[pos]) || hasObjectOrder(s.tiles[pos]))) {
      cancelReinstall(s, task.pos);
      return;
    }
    const type = original.type, old = buildingCells(s, task.pos), stores = {};
    for (const key of ['builtCost', 'bedOwner', 'mealPolicy', 'smelt', 'cutNow', 'storedWater']) {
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
    changeTile(s, plan.target, type);
    for (const pos of plan.cells.slice(1)) {
      const tile = s.tiles[pos];
      tile.foundation = tile.type;
      tile.partOf = plan.target;
      changeTile(s, pos, type === 'kitchen' ? 'kitchenPart' : furniture.includes(type) ? 'furniturePart' : 'buildingPart');
    }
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
      if (!part.order && plantBlocksBuilding(part)) setTileOrder(s, cell, plantJob(part));
    }
  }
  function setTileOrder(s, pos, order) {
    if (order) s.tiles[pos].order = order;
    else delete s.tiles[pos].order;
    const orders = navigation.get(s)?.orders;
    if (orders) {
      if (order) orders.add(pos);
      else orders.delete(pos);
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
    if (tile.type !== 'field') { delete tile.fieldZoneId; delete tile.fieldCrop; }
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
      const plan = plans.shift();
      setTileOrder(s, pos, plan.order);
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
    return true;
  }
  function prioritizeOrder(s, pos) {
    pos = buildingAnchor(s, pos);
    const tile = s.tiles[pos];
    if (s.result || !tile || !blueprint(tile)) return false;
    if (tile.urgent) delete tile.urgent;
    else tile.urgent = true;
    return true;
  }
  function placementCells(s, cells, type, rotation) {
    if (type === 'cancel') return cells.filter(pos => s.tiles[pos]?.order || layerOrders(s, pos).length ||
      s.tiles[buildingAnchor(s, pos)]?.order);
    const pathsFromCamp = paths(s, campPosition(s), -1, undefined, navigationGrid(s, !largeMap));
    if (type === 'fish') return [...new Set(cells)].filter(pos => fishingStatus(s, pos, pathsFromCamp)?.available);
    if (type === 'berryArea') return cells.filter(pos => {
      const tile = s.tiles[pos];
      return berriesReady(s, tile) && !tile.order && !linkedPart(tile) && pathsFromCamp[pos] >= 0;
    });
    if (type === 'stockpile' || type === 'removeStockpile') return cells.filter(pos => {
      const tile = s.tiles[pos];
      if (!tile) return false;
      return type === 'stockpile' ? bareGround(tile) && !tile.order && !tile.stockpile && tile.reinstallFrom === undefined &&
        !linkedPart(tile) && pathsFromCamp[pos] >= 0 :
        !!tile.stockpile;
    });
    if (type === 'clearArea' || type === 'chopArea') {
      const plants = cells.filter(pos => {
        const tile = s.tiles[pos], job = plantJob(tile);
        return job && (type === 'clearArea' || job === 'wood') && !tile.order && !linkedPart(tile);
      });
      const trees = new Set(plants.filter(pos => !passable(s.tiles[pos])));
      let opened;
      let crews;
      return plants.filter(pos => {
        const approaches = trees.has(pos) ? woodApproaches(s, pos) : false;
        if (routeEnd(pathsFromCamp, pos, approaches) !== undefined) return true;
        crews ??= campCrew(s).filter(person => !person.casualty && !person.drafted)
          .map(person => ({ pos: person.pos, reachable: paths(s, person.pos) }));
        if (crews.some(crew => routeEnd(crew.reachable, pos, trees.has(pos) ? woodApproaches(s, pos, crew.pos) : false) !== undefined)) return true;
        if (!trees.size || (trees.size === 1 && trees.has(pos))) return false;
        opened ??= paths(s, campPosition(s), -1, trees);
        return opened[pos] >= 0;
      });
    }
    if (type === 'mineArea') return cells.filter(pos => {
      const tile = s.tiles[pos];
      return miningJob(tile) && !tile.order && neighbors(pos).some(n => pathsFromCamp[n] >= 0);
    });
    return cells.filter(pos => {
      if (!canPlace(s, pos, type, rotation)) return false;
      const approaches = buildLayer(type) ? [...neighbors(pos), pos] :
        Object.hasOwn(footprintSizes, type) ? outsideBuilding(buildingFootprint(pos, type, buildRotation(s, pos, type, rotation))) :
        type === 'dismantle' ? outsideBuilding(buildingCells(s, pos)) :
        wallProject(type) ? workNeighbors(pos) : true;
      return routeEnd(pathsFromCamp, pos, approaches) !== undefined;
    });
  }
  function canPlace(s, pos, type, rotation) {
    const tile = s.tiles[pos];
    if (s.result || !tile || tile.reinstallFrom !== undefined || buildRestriction(s, type)) return false;
    if (buildLayer(type)) {
      if (layerOrders(s, pos).some(order => buildLayer(order) === buildLayer(type))) return false;
      if (type === 'removeFloor') return !!tile.floor;
      if (type === 'removeRoof') return !!indoorTiles(s)[pos];
      const surface = bareGround(tile) || Object.hasOwn(builds, tile.type) || linkedPart(tile) || tile.type === 'damagedHut';
      return surface && (type === 'roof' ? s.roofs?.[pos] !== true : !tile.floor);
    }
    if (s.trails?.locations.some(location => location.pos === pos)) return false;
    if (type === 'field' && tile.stockpile) return false;
    if (linkedPart(tile)) {
      const anchor = s.tiles[buildingAnchor(s, pos)];
      return type === 'dismantle' && partBuilt(tile) && !anchor.order;
    }
    if (Object.hasOwn(footprintSizes, type)) {
      const upgrading = type === 'bed' && tile.type === 'sleepSpot';
      const [width, height] = footprintSizes[type];
      const cells = buildingFootprint(pos, type, buildRotation(s, pos, type, rotation));
      return cells.length === width * height && cells.every(cell => {
        const space = s.tiles[cell];
        if (upgrading && !space.order && (cell === pos || (partBuilt(space) && buildingAnchor(s, cell) === pos))) return true;
        return space.reinstallFrom === undefined && (bareGround(space) || plantBlocksBuilding(space)) &&
          (!space.order || queuedPlantClearance(space) || buildLayer(space.order)) &&
          !space.stockpile && !linkedPart(space) &&
          !s.trails?.locations.some(location => location.pos === cell);
      });
    }
    if (tile.order && !queuedPlantClearance(tile) && !buildLayer(tile.order)) return replacesBarrier(type, blueprint(tile));
    if (type === 'dismantle') return !!removable(tile) && tile.buried === undefined && !(tile.type === 'beacon' && signalPending(s));
    if (Object.hasOwn(repairs, type)) return tile.type === repairs[type].from;
    if (Object.hasOwn(builds, type) && (plantBlocksBuilding(tile) || queuedPlantClearance(tile))) return true;
    if (type === 'field') return !tile.floor && ['grass', 'stump'].includes(tile.type);
    if (replacesBarrier(type, tile.type)) return true;
    if (modular.includes(type)) return bareGround(tile);
    return Object.hasOwn(builds, type) && (['grass', 'stump'].includes(tile.type) ||
      (['smelter', 'pen'].includes(type) && tile.type === 'path'));
  }
  function setOrder(s, pos, type, rotation) {
    if (s.result || !Number.isInteger(pos) || !s.tiles[pos]) return false;
    if (buildLayer(type) || type === 'fish') return queuePlacement(s, [pos], type) > 0;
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
          clearOrder(s, cell);
          delete part.kitchenLink;
          delete part.partOf;
        }
      }
      clearOrder(s, pos);
      return true;
    }
    if (linkedPart(tile)) return false;
    if (tile.order) return (buildLayer(tile.order) || entrances.includes(type) || queuedPlantClearance(tile) && Object.hasOwn(builds, type)) &&
      queuePlacement(s, [pos], type, rotation) > 0;
    if (type === 'clearPlants') return plantJob(tile) === type && queuePlacement(s, [pos], 'clearArea') > 0;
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
    if (s.result || !tile || tile.order || linkedPart(tile) || tile.reinstallFrom !== undefined) return [];
    const jobs = [];
    if (berriesReady(s, tile)) jobs.push('forage');
    const plants = plantJob(tile);
    if (plants) jobs.push(plants);
    if (crops.includes(tile.type)) {
      if (cropNeedsSowing(tile)) jobs.push('sow');
      else if (cropFraction(s, tile) >= 1) jobs.push('farm');
    }
    if (tile.type === 'herbs' && s.tick >= (tile.ready ?? 0)) jobs.push('herbs');
    if (s.tick >= (tile.ready ?? 0)) {
      if (fishingWater(tile)) jobs.push('fish');
      else jobs.push(...Object.keys(gathering).filter(job => gathering[job].tile === tile.type));
    }
    if (!jobs.length) return [];
    const crew = campCrew(s).filter(c => (!ids.length || ids.includes(c.id)) && !c.drafted && !c.casualty && !journeyOf(s, c) &&
      !['rescue', 'lead', 'capture'].includes(c.task?.job));
    return jobs.flatMap(job => {
      const approaches = from => job === 'wood' ? woodApproaches(s, pos, from) : job === 'fish' || Object.hasOwn(gathering, job);
      if (!ids.length && !['farm', 'sow', 'herbs'].includes(job)) {
        const camp = campPosition(s);
        if (routeEnd(paths(s, camp), pos, approaches(camp)) !== undefined) return [{ job }];
      }
      let best;
      for (const person of crew) {
        if (!workPriority(person, workType(job))) continue;
        const field = paths(s, person.pos);
        const path = route(field, person.pos, pos, approaches(person.pos));
        if (path && (!best || path.length < best.path.length)) best = { job, person, path };
      }
      return best ? [best] : [];
    });
  }
  function orderFieldWork(s, ids, pos, job) {
    const choice = fieldCommands(s, pos, ids).find(entry => entry.job === job);
    if (!choice) return false;
    if (!['farm', 'sow', 'herbs'].includes(job)) setTileOrder(s, pos, job);
    const { person, path } = choice;
    if (person) {
      // Hand over the work already being done here instead of starting a second copy.
      const other = campCrew(s).find(c => c !== person && c.task?.pos === pos && c.task.job === job);
      const work = (other?.task ?? (person.task?.pos === pos && person.task.job === job ? person.task : null))?.work ?? 0;
      if (other) other.task = null;
      dropCarried(s, person);
      clearTactics(person);
      delete person.patrol;
      delete person.recovery;
      person.task = { job, pos, path, work };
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
      if (type === 'cancel') count += Number(setOrder(s, pos, null));
      else if (type === 'fish') {
        setTileOrder(s, pos, type);
        count++;
      }
      else if (buildLayer(type)) {
        if (tile.order || linkedPart(tile) && !partBuilt(tile)) ((s.layerQueue ??= {})[pos] ??= []).push({ order: type });
        else setTileOrder(s, pos, type);
        count++;
      }
      else if (type === 'stockpile') {
        tile.stockpile = true;
        tile.stockpileId = zoneId;
        if (settings?.stockpileFilter) tile.stockpileFilter = settings.stockpileFilter;
        if (settings?.stockpilePriority) tile.stockpilePriority = settings.stockpilePriority;
        navigation.get(s)?.stockpiles.add(pos);
        const pile = pileAt(s, pos);
        if (pile && stockpileAccepts(tile, pile.key)) {
          s.piles.splice(s.piles.indexOf(pile), 1);
          storeCargo(s, pos, pile.key, pile.amount, pile.wear);
        }
        count++;
      }
      else if (type === 'removeStockpile') {
        removeStockpile(s, pos);
        count++;
      }
      else if (type === 'clearArea' || type === 'chopArea') {
        if (!tile.order) { setTileOrder(s, pos, plantJob(tile)); count++; }
      }
      else if (type === 'mineArea') {
        if (!tile.order) { setTileOrder(s, pos, miningJob(tile)); count++; }
      }
      else if (type === 'berryArea') {
        if (!tile.order) { setTileOrder(s, pos, 'forage'); count++; }
      }
      else if (canPlace(s, pos, type, turn)) {
        if (buildLayer(tile.order)) parkLayerOrder(s, pos);
        if (tile.order && !queuedPlantClearance(tile)) {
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
        if (type === 'field' && queuedPlantClearance(tile)) tile.fieldKeepsClearance = true;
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
  const smeltable = (s, metal) => s.stock[recipes[metal].ore] >= 2 && s.stock.wood >= 1;
  function setSmelt(s, pos, metal) {
    const tile = s.tiles[pos];
    if (s.result || tile?.type !== 'smelter' || hasObjectOrder(tile) || (metal !== null && !Object.hasOwn(recipes, metal))) return false;
    for (const c of s.colonists) if (c.task?.job === 'smelt' && c.task.pos === pos && c.task.metal !== metal) c.task = null;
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
    if (s.result || tile?.type !== 'stonecutter' || tile.order) return false;
    if (enabled) tile.cutNow = true;
    else {
      delete tile.cutNow;
      for (const c of s.colonists) if (c.task?.job === 'cutStone' && c.task.pos === pos) c.task = null;
    }
    return true;
  }
  function markProject(s, pos, type) {
    const tile = s.tiles[pos];
    if (plantBlocksBuilding(tile) || queuedPlantClearance(tile)) {
      if (!tile.order) setTileOrder(s, pos, plantJob(tile));
      tile.afterCut = type;
    } else setTileOrder(s, pos, type);
  }
  function placeSleepingSpot(s, pos) {
    const tile = s.tiles[pos];
    tile.foundation = tile.type === 'path' ? 'path' : 'grass';
    tile.rotation = tile.orderRotation;
    placeBuildingParts(s, pos, 'sleepSpot');
    changeTile(s, pos, 'sleepSpot');
    emptyStorage(s, pos);
    clearOrder(s, pos);
  }
  function finishPlantOrder(s, pos) {
    const tile = s.tiles[pos], next = tile.afterCut;
    delete tile.afterCut;
    delete tile.fieldKeepsClearance;
    setTileOrder(s, pos, next);
  }
  function treatment(s, healer, patient, healerPaths) {
    const patientPaths = patient === healer ? healerPaths : paths(s, patient.pos);
    const consulting = [...tilePositions(s, 'infirmary')].flatMap(neighbors);
    const hospital = indoorFurniture(s, 'hospitalBed').filter(pos => !s.colonists.some(c => c !== patient && !c.dead &&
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
  const storageCell = tile => tile.stockpile && bareGround(tile) && (!tile.order || floors.includes(tile.order));
  const preferredStorageRank = 3;
  const stockpileRank = (tile, key) => storageCell(tile) && stockpileAccepts(tile, key) ?
    (tile.stockpilePriority === 'reserve' ? 1 : tile.stockpilePriority ? preferredStorageRank : 2) : 0;
  const stockpilePositions = s => navigationGrid(s).stockpiles;
  function prepareZoneIds(s, type) {
    const [idKey, nextKey] = zoneIds[type];
    if (s[nextKey] !== undefined) return;
    s[nextKey] = 1;
    const unassigned = new Set();
    s.tiles.forEach((tile, pos) => {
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
    if (tile?.stockpileId !== undefined) return { type: 'stockpile', id: tile.stockpileId };
    if (tile?.fieldZoneId !== undefined) return { type: 'field', id: tile.fieldZoneId };
    return null;
  }
  function inZone(s, pos, zone) {
    const key = zoneIds[zone?.type]?.[0];
    return !!key && zone.id !== undefined && s.tiles[pos]?.[key] === zone.id;
  }
  function zoneCells(s, zone) {
    if (!zone || !Number.isInteger(zone.id) || !Object.hasOwn(zoneIds, zone.type)) return [];
    if (zone.type === 'stockpile') return [...stockpilePositions(s)].filter(pos => inZone(s, pos, zone));
    if (largeMap) {
      const nav = navigationGrid(s);
      return [...new Set([...tilePositions(s, 'field'), ...nav.orders])].filter(pos => inZone(s, pos, zone));
    }
    return s.tiles.flatMap((tile, pos) => tile.fieldZoneId === zone.id ? [pos] : []);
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
      if (zone.type === 'stockpile') removeStockpile(s, pos);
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
  function removeStockpile(s, pos) {
    const tile = s.tiles[pos];
    delete tile.stockpile;
    delete tile.stockpileId;
    delete tile.stockpileFilter;
    delete tile.stockpilePriority;
    navigation.get(s)?.stockpiles.delete(pos);
    emptyStorage(s, pos);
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
  function withdrawCargo(s, items, item, amount) {
    const taken = Math.min(item.amount, amount);
    if (taken <= 0) return 0;
    item.amount -= taken;
    if (!item.amount) items.splice(items.indexOf(item), 1);
    const resource = stockKey(item.key);
    if (items === s.stacks && resource) s.stock[resource] -= taken;
    return taken;
  }
  function takeItem(s, pos, key) {
    const pile = pileAt(s, pos, key);
    const item = pile ?? stackAt(s, pos);
    return item && item.key === key && withdrawCargo(s, pile ? s.piles : s.stacks, item, 1) === 1 ? item : null;
  }
  function setEquipmentOrder(s, id, kind) {
    const c = living(s).find(person => person.id === id);
    if (!c || s.result || kind !== null && (!Object.hasOwn(equipment, kind) || c.gear === kind) ||
        (c.gearOrder ?? null) === kind) return false;
    if (kind === null) delete c.gearOrder;
    else c.gearOrder = kind;
    if (c.task?.job === 'equip') c.task = null;
    return true;
  }
  function dropEquipment(s, c) {
    if (!c.gear) return;
    addPile(s, c.pos, gearKey(c.gear), 1, undefined, c.gearWear);
    delete c.gear;
    delete c.gearWear;
    delete c.shieldReadyAt;
    delete c.slingReadyAt;
    clearTactics(c);
  }
  function leaveBody(s, c) {
    c.body = { clothed: true };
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
      if (body.clothed) addPile(s, pos, 'clothing', 1);
      if (body.gear) addPile(s, pos, gearKey(body.gear), 1, undefined, body.gearWear);
      body.clothed = false;
      delete body.gear;
      delete body.gearWear;
      note(s, c.name + ' снимает вещи с тела. Погибший поселенец · ' + person.name + '.', 'people');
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
      note(s, c.name + ' завершает погребение. Погибший поселенец · ' + person.name + '.', 'story');
    }
    delete body.order;
    award(s, c, 'haul', 2);
  }
  function unequip(s, id) {
    const c = campCrew(s).find(person => person.id === id);
    if (!c?.gear || s.result || c.drafted || c.defense || c.task?.job === 'guard' || journeyOf(s, c)) return false;
    dropEquipment(s, c);
    return true;
  }
  const gearAffordable = (s, kind) => Object.hasOwn(equipment, kind) &&
    Object.entries(equipment[kind].cost).every(([material, amount]) => s.stock[material] >= amount);
  function outstandingGear(s) {
    const pending = {};
    const people = living(s);
    for (const c of people) if (Object.hasOwn(equipment, c.gearOrder)) pending[c.gearOrder] = (pending[c.gearOrder] ?? 0) + 1;
    if (!Object.keys(pending).length) return pending;
    for (const item of [...s.piles, ...s.stacks, ...people.map(c => c.carry)]) {
      const kind = equipmentItems[item?.key];
      if (Object.hasOwn(pending, kind)) pending[kind] -= item.amount;
    }
    return pending;
  }
  function gearStatus(s, c) {
    const kind = c.gearOrder;
    if (!Object.hasOwn(equipment, kind)) return null;
    if (c.task?.job === 'equip') return 'pickup';
    const key = gearKey(kind);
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
    return largeMap ? [...navigationGrid(s).orders].some(pos => blueprint(s.tiles[pos]) === 'gearBench') :
      s.tiles.some(tile => blueprint(tile) === 'gearBench');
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
  const foodJob = job => job === 'cook' || job === 'dryMeat';
  function findRecipeInput(s, c, task, previous) {
    const drying = task.job === 'dryMeat', feeding = task.job === 'feed';
    if (feeding && s.stock.food <= fodderReserve(s)) return null;
    const limit = drying ? Math.min(2, dryingRoom(s)) : 1;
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
        const pickup = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
        if (pickup === undefined) continue;
        const score = previous.steps[pickup] + gap + (item.key === 'jerky' ? 16 : isMeat(item.key) ? 0 : 6);
        if (score >= bestScore) continue;
        bestScore = score;
        best = { input: { key: item.key, amount, source: item.pos, stored }, pickup, gap };
      }
    }
    if (best || drying) return best;
    return unplacedStock(s, 'food') > virtualInputsReserved(s, 'food', c) ? { input: { key: 'food', amount: 1, virtual: true } } : null;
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
    const path = destination !== undefined ? findPath(s, c.pos, destination) :
      route(paths(s, c.pos), c.pos, task.pos, outsideBuilding(buildingCells(s, task.pos)));
    const amount = Math.min(input.amount, item?.amount ?? 0, task.job === 'dryMeat' ? dryingRoom(s) : input.amount);
    if (!path || item?.key !== input.key || amount <= 0 || c.carry) { c.task = null; return; }
    c.carry = inheritWear({ key: input.key, amount: withdrawCargo(s, items, item, amount) }, item.wear);
    input.amount = amount;
    delete input.source;
    delete input.stored;
    task.path = path;
  }
  const queuedSupply = (tile, plan) => Math.max(0, (tile.buildCost ?? tile.delivered ?? project(plan)?.cost ?? 0) - (tile.delivered ?? 0));
  const buildCost = (tile, c) => tile.buildCost ?? tile.delivered ?? cost(tile, c);
  const buildDue = (tile, c) => Math.max(0, buildCost(tile, c) - (tile.delivered ?? 0));
  function buildingSupply(s, pos) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    const plan = tile && blueprint(tile);
    return plan ? { received: tile.delivered ?? 0, required: tile.buildCost ?? tile.delivered ?? project(plan).cost } : null;
  }
  function findBuildInput(s, c, task, previous) {
    const tile = s.tiles[task.pos], due = buildDue(tile, c), key = material(task.project);
    let best = null, shortest = Infinity;
    for (const items of [s.stacks, s.piles]) {
      const stored = items === s.stacks;
      for (const item of items) {
        if (item.key !== key || !stored && distance(item.pos, task.pos) > 8) continue;
        const amount = Math.min(due, 8, item.amount - inputReserved(s, item, stored, c));
        if (amount <= 0) continue;
        const pickup = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
        if (pickup === undefined) continue;
        const steps = previous.steps[pickup] + distance(item.pos, task.end);
        if (steps >= shortest) continue;
        shortest = steps;
        best = { input: { source: item.pos, stored, key, amount }, pickup, steps };
      }
    }
    if (best) return best;
    const available = unplacedStock(s, key) - virtualInputsReserved(s, key, c);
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
  function transportStride(s, c, task, hauling) {
    const next = task.path[0];
    const straight = next === c.pos * 2 - c.from && passable(s.tiles[next]);
    const stretch = straight && [c.from, c.pos, next].every(pos => !entrances.includes(s.tiles[pos].type));
    const paved = stretch && [c.from, c.pos, next].every(pos => firmFooting(s.tiles[pos]));
    if (paved && hauling && c.carry && has(c, 'trailRunner')) {
      takeStep(c, task.path);
      return;
    }
    task.stride = Math.min(1.75, (task.stride ?? 0) + (hauling ? skillPace(c, 'haul') - 1 : 0) + (paved ? .4 : 0));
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
    if (s.result || tile?.type !== 'kitchen' || !Object.hasOwn(mealPolicies, policy)) return false;
    if (policy === 'daily') delete tile.mealPolicy;
    else tile.mealPolicy = policy;
    return true;
  }
  function inheritWear(item, wear) {
    if (wear > (item.wear ?? 0)) item.wear = wear;
    return item;
  }
  function addPile(s, pos, key, amount, urgent, wear) {
    if (isBody(key)) {
      const body = { pos, key, amount: 1 };
      if (urgent) body.urgent = true;
      s.piles.push(body);
      return;
    }
    const place = cell => {
      const pile = pileAt(s, cell);
      if (!stackAt(s, cell) && (!pile || pile.key === key)) {
        const placed = Math.min(amount, stackLimit(key) - (pile?.amount ?? 0));
        if (placed > 0) {
          const stack = pile ?? { pos: cell, key, amount: 0 };
          if (!pile) s.piles.push(stack);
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
  }
  function storeCargo(s, pos, key, amount, wear) {
    const stack = stackAt(s, pos);
    if (stack) {
      stack.amount += amount;
      inheritWear(stack, wear);
    } else s.stacks.push(inheritWear({ pos, key, amount }, wear));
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
    note(s, 'Часть открытых припасов испортилась: ' + spoiled + ' пищи.', 'bad');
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
      note(s, 'Потери от порчи: ' + losses.join(', ') + '.', 'bad');
    }
  }
  function emptyStorage(s, pos) {
    const stack = stackAt(s, pos);
    if (!stack) return;
    s.stacks.splice(s.stacks.indexOf(stack), 1);
    const resource = stockKey(stack.key);
    if (resource) s.stock[resource] -= stack.amount;
    const target = passable(s.tiles[pos]) ? pos : neighbors(pos).find(near => passable(s.tiles[near])) ?? pos;
    addPile(s, target, stack.key, stack.amount, undefined, stack.wear);
  }
  function dropCarried(s, person) {
    if (!person.carry) return;
    const { key, amount, wear } = person.carry;
    addPile(s, person.pos, key, amount, undefined, wear);
    delete person.carry;
  }
  function prioritizePile(s, pos, key) {
    if (s.result) return false;
    const piles = s.piles.filter(pile => pile.pos === pos && (key === undefined || key === pile.key));
    for (const pile of piles) pile.urgent = true;
    return piles.length > 0;
  }
  const campStorage = (s, pos) => distance(pos, campPosition(s)) <= 3 && bareGround(s.tiles[pos]) &&
    !s.tiles[pos].order && s.tiles[pos].reinstallFrom === undefined && !linkedPart(s.tiles[pos]);
  function storagePlan(s, c, previous) {
    const marked = [...stockpilePositions(s)].sort((a, b) => a - b);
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
    for (const other of campCrew(s)) {
      const task = other.task;
      if (other === c || !other.carry || task?.job !== 'deliver') continue;
      const pending = reservations.get(task.pos);
      if (pending) pending.amount += task.amount ?? other.carry.amount;
      else reservations.set(task.pos, { key: other.carry.key, amount: task.amount ?? other.carry.amount });
    }
    const rank = (pos, key) => !marked.length ? Number(!isBody(key)) : overflow.has(pos) && canOverflow(key) ? .5 : stockpileRank(s.tiles[pos], key);
    const available = (pos, key) => {
      if (previous[pos] < 0 || occupied.has(pos) || !rank(pos, key)) return 0;
      const stack = fixed.get(pos), pending = reservations.get(pos);
      if (stack && stack.key !== key || pending && pending.key !== key) return 0;
      return stackLimit(key) - (stack?.amount ?? 0) - (pending?.amount ?? 0);
    };
    return { cells, available, rank, fixed, camp: !marked.length };
  }
  function storageDestination(s, c, previous, plan = storagePlan(s, c, previous)) {
    const { key, amount } = c.carry;
    let best = null, bestScore = Infinity, bestRank = 0;
    for (const pos of plan.cells) {
      const free = plan.available(pos, key);
      if (free <= 0) continue;
      const rank = plan.rank(pos, key);
      const score = previous.steps[pos] - (plan.fixed.has(pos) ? 8 : 0) - (plan.camp && pos === campPosition(s) ? 8 : 0);
      if (rank > bestRank || (rank === bestRank && score < bestScore)) {
        bestRank = rank;
        bestScore = score;
        best = { job: 'deliver', pos, amount: Math.min(free, amount) };
      }
    }
    if (best) best.path = route(previous, c.pos, best.pos, false);
    return best;
  }
  function backhaulCargo(s, c, pos) {
    if (!workPriority(c, 'haul') || !has(c, 'backhaul')) return false;
    const crew = campCrew(s).filter(other => other !== c && other.task?.job === 'haul');
    const candidates = s.piles.filter(item => distance(pos, item.pos) === 1 && item.key !== 'meal' && !isCarcass(item.key) && !isBody(item.key) &&
      !crew.some(other => other.task.pos === item.pos));
    if (!candidates.length) return false;
    const plan = storagePlan(s, c, paths(s, c.pos));
    const next = candidates.find(item => plan.cells.some(cell => plan.available(cell, item.key) > 0));
    if (!next || !proc(s, c, 'backhaul', .30)) return false;
    haulWork(s, c, { job: 'haul', pos: next.pos, key: next.key });
    if (!c.carry) return false;
    effect(s, next.pos, 'delivery', 'Обратный рейс!');
    return true;
  }
  function haulWork(s, c, task) {
    const { pos, key } = task;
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
          if (stored) storeCargo(s, pos, key, stored, c.carry.wear);
          c.carry.amount -= amount;
          if (stored) effect(s, pos, 'delivery', '+' + stored + ' ' + cargoLabel(s, key));
          if (diner) {
            eatPortion(s, diner, key);
            if (diner.task?.job === 'eat' && !diner.carry) diner.task = null;
            effect(s, diner.pos, 'bonus', 'Паёк по дороге!');
          }
          if (!c.carry.amount) delete c.carry;
          award(s, c, 'haul', 2);
          if (!c.carry && backhaulCargo(s, c, pos)) return;
        }
      }
      c.task = null;
      return;
    }
    const source = task.relocate ? stackAt(s, pos) : pileAt(s, pos, key);
    if (source?.key === key && !bodyOwner(s, key)?.body.order && (!isCarcass(key) || !carcassReserved(s, pos, c))) {
      const reachable = paths(s, c.pos);
      if (task.relocate) {
        const plan = storagePlan(s, c, reachable);
        const current = plan.rank(pos, key);
        if (plan.camp || !plan.cells.some(cell => plan.rank(cell, key) > current && plan.available(cell, key) > 0)) {
          c.task = null;
          return;
        }
      }
      const capacity = isCarcass(key) || isBody(key) ? 1 : 8 + (has(c, 'strongBack') ? 2 : 0) + (has(c, 'cart') ? 4 : 0);
      c.carry = { key, amount: 0 };
      const pickup = (source, stored = false) => {
        const reserved = inputReserved(s, source, stored, c);
        const amount = withdrawCargo(s, stored ? s.stacks : s.piles, source, Math.min(capacity - c.carry.amount, source.amount - reserved));
        if (amount > 0) inheritWear(c.carry, source.wear).amount += amount;
      };
      pickup(source, task.relocate);
      if (c.carry.amount < capacity && has(c, 'handOff')) {
        const next = s.piles.find(source => source.key === key && source.pos !== pos && distance(c.pos, source.pos) <= 1 &&
          source.amount > inputReserved(s, source, false, c) &&
          !campCrew(s).some(person => person !== c && person.task?.job === 'haul' &&
            person.task.pos === source.pos && person.task.key === key));
        if (next) {
          pickup(next);
          effect(s, next.pos, 'delivery', 'Подхват по пути!');
        }
      }
      if (!c.carry.amount) delete c.carry;
      c.task = c.carry ? storageDestination(s, c, reachable) : null;
      return;
    }
    c.task = null;
  }
  function huntFinished(s, c, animal) {
    const dressed = has(c, 'fieldDress');
    if (has(c, 'trailButcher')) {
      const key = meatKey(animal.kind), amount = carcasses[carcassKey(animal.kind, dressed)].food;
      addPile(s, animal.pos, key, amount);
      effect(s, animal.pos, 'harvest', 'Походный нож · +' + amount + ' ' + cargoLabel(s, key));
    } else addPile(s, animal.pos, carcassKey(animal.kind, dressed), 1);
    animal.returnAt = s.tick + DAY * 2;
    delete animal.order;
    delete animal.foodHunt;
    delete animal.fieldHunt;
    note(s, c.name + (has(c, 'trailButcher') ? ' разделывает добычу прямо на месте.' : ' заканчивает охоту. Тушу можно разделать на мясо.'), 'good', 'trails');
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
    const critical = proc(s, c, 'cleanStrike', .25);
    const damage = ((c.job === 'forage' ? 5 : 4) + (first ? 2 : 0)) * (critical ? 2 : 1);
    animal.hp = Math.max(0, animalHP(animal) - damage);
    c.energy = clamp(c.energy - 3 * skillEase(c, 'hunt'));
    animalHit(s, c, animal, (critical ? 'Точный удар! ' : '') + '−' + damage, !animal.hp);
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
    if (!dodge && (!c.sick || c.ailment === 'bruise')) {
      c.ailment = 'bruise';
      c.sick = Math.max(c.sick, 16);
    }
    const shield = impact < species.boar.damage;
    effect(s, c.pos, 'counter', (dodge ? 'Шаг в сторону · ' : shield ? 'Щит · ' : '') + '−' + counterDamage,
      [animal.pos], c.id, { attacker: animal.id, shield });
    if (c.hp > 27 && c.energy > 16) return;
    delete animal.order;
    const retreat = findPath(s, c.pos, campPosition(s));
    c.task = retreat ? { job: 'retreat', pos: campPosition(s), path: retreat } : null;
    note(s, `${c.name} отступает от кабана. Охота остановлена.`, 'bad', 'people');
  }
  const workSites = ['kitchen', 'smelter', 'stonecutter', 'gearBench', 'researchBench', 'dryingRack', 'herbs', ...crops];
  const campWork = tile => tile.type === 'tree' || (tile.type === 'grass' && tile.variant === 5);
  function jobSites(s, camp, nav) {
    if (!largeMap) {
      const sites = [];
      for (let pos = 0; pos < s.tiles.length; pos++) {
        const tile = s.tiles[pos];
        if (tile.order || workSites.includes(tile.type) || (campWork(tile) && distance(pos, camp) <= 13)) sites.push(pos);
      }
      return sites;
    }
    const sites = new Set(nav.orders), x = camp % W, y = Math.floor(camp / W);
    for (const type of workSites) for (const pos of tilePositions(s, type)) sites.add(pos);
    for (let row = Math.max(0, y - 13); row <= Math.min(H - 1, y + 13); row++) {
      const radius = 13 - Math.abs(y - row);
      for (let col = Math.max(0, x - radius); col <= Math.min(W - 1, x + radius); col++) {
        const pos = at(col, row);
        if (campWork(s.tiles[pos])) sites.add(pos);
      }
    }
    return [...sites].sort((a, b) => a - b);
  }
  const personalBed = type => type === 'bed' || type === 'sleepSpot';
  const personalBeds = s => ['bed', 'sleepSpot'].flatMap(type => [...tilePositions(s, type)]);
  function assignedBed(s, id) {
    return personalBeds(s).find(pos => s.tiles[pos].bedOwner === id);
  }
  function bedOwner(s, pos) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    return tile && personalBed(tile.type) && tile.bedOwner !== undefined ? living(s).find(person => person.id === tile.bedOwner) : undefined;
  }
  function mayUseBed(s, pos, person) {
    const owner = bedOwner(s, pos);
    return !owner || owner === person;
  }
  function setBedOwner(s, pos, id) {
    const tile = s.tiles[buildingAnchor(s, pos)];
    if (s.result || !tile || !personalBed(tile.type) || hasObjectOrder(tile) || (tile.bedOwner ?? null) === id ||
        id !== null && !living(s).some(c => c.id === id)) return false;
    if (id === null) delete tile.bedOwner;
    else {
      const current = assignedBed(s, id);
      if (current !== undefined) delete s.tiles[current].bedOwner;
      tile.bedOwner = id;
    }
    return true;
  }
  function restSpot(s, c, previous, { coveredOnly = false, care = false } = {}) {
    const indoors = indoorTiles(s);
    const claimed = new Set(campCrew(s).filter(person => person !== c && reservesRestSpot(person.task)).map(person => person.task.pos));
    const eligible = pos => previous[pos] >= 0 && !claimed.has(pos) && !s.tiles[pos].order;
    const beds = personalBeds(s).filter(pos => eligible(pos) && mayUseBed(s, pos, c));
    const own = beds.find(pos => s.tiles[pos].bedOwner === c.id);
    const closest = cells => cells.reduce((best, pos) => best === undefined || previous.steps[pos] < previous.steps[best] ? pos : best, undefined);
    if (care) {
      const hospital = closest([...tilePositions(s, 'hospitalBed')].filter(pos => indoors[pos] && eligible(pos)));
      if (hospital !== undefined) return hospital;
    }
    const insideBed = indoors[own] ? own : closest(beds.filter(pos => indoors[pos]));
    if (insideBed !== undefined) return insideBed;
    let floor;
    for (let pos = indoors.indexOf(true); pos >= 0; pos = indoors.indexOf(true, pos + 1)) {
      if (!eligible(pos) || !bareGround(s.tiles[pos])) continue;
      if (floor === undefined || previous.steps[pos] < previous.steps[floor]) floor = pos;
    }
    if (floor !== undefined || coveredOnly) return floor;
    const camp = campPosition(s);
    return own ?? closest(beds) ?? (previous[camp] >= 0 ? camp : c.pos);
  }
  const recoveryNeeded = c => c.hp < 78 || c.sick > 0;
  const isRecovering = c => c.recovery === 'requested' || c.recovery === 'auto';
  const mayFinishFirst = new Set(['heal', 'rescue', 'recover', 'eat', 'clearSite', 'retreat', 'hide', 'move']);
  const rescueProtectedJobs = new Set(['heal', 'eat', 'recover', 'convalesce', 'guard', 'retreat', 'lead', 'clearSite', 'rescue', 'move']);
  const bedReservations = new Set(['rest', 'shelter', 'recover', 'convalesce', 'heal']);
  const reservesRestSpot = task => bedReservations.has(task?.job) || task?.job === 'rescue' && task.carrying;
  const rescueRange = 20;
  function downSettler(s, c, attacker) {
    if (c.casualty) return;
    c.casualty = { deadline: s.tick + 42, attacker };
    c.task = null;
    delete c.drafted;
    delete c.patrol;
    delete c.defense;
    delete c.recovery;
    dropCarried(s, c);
    note(s, c.name + ' не может идти. Нужна помощь.', 'bad', 'people');
  }
  const deathCauses = { hunger: 'Голод', cold: 'Переохлаждение', frost: 'Обморожение', fever: 'Лихорадка',
    bruise: 'Травмы', illness: 'Болезнь', untreated: 'Ранения без своевременной помощи' };
  const deathAttacks = { raider: 'Нападение налётчика', wolf: 'Нападение волка', boar: 'Нападение кабана' };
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
    delete c.fatalAttack;
    dropCarried(s, c);
    leaveBody(s, c);
    c.dead = true;
    c.task = null;
    delete c.patrol;
    delete c.defense;
    delete c.gearOrder;
    delete c.casualty;
    const bed = assignedBed(s, c.id);
    if (bed !== undefined) delete s.tiles[bed].bedOwner;
    removeGuardPost(s, c.id);
    s.offers = s.offers.filter(offer => offer.id !== c.id);
    group.forEach(other => { other.mood = clamp(other.mood - (bond(s, c, other) >= 3 ? 27 : 19)); });
    note(s, `${c.name} погибает. ${deathReason(c.death)}.`, 'bad', 'people');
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
    return { worker: worker?.name, carrying: !!worker?.task.carrying, urgent: !!c.casualty.urgent,
      unsafe: rescueHazards(s).has(c.pos),
      remaining: c.casualty.stabilizedAt === undefined ? Math.max(0, c.casualty.deadline - s.tick) : null };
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
  function assignRescue(s, c, injured, unsafe) {
    const candidates = injured.filter(patient => patient.casualty && !patient.dead &&
      distance(c.pos, patient.pos) <= rescueRange && !unsafe.has(patient.pos) && !rescueWorker(s, patient));
    if (!candidates.length) return;
    const field = rescuePaths(s, c.pos, unsafe);
    const expires = patient => patient.casualty.stabilizedAt === undefined ? patient.casualty.deadline : Infinity;
    const patient = candidates.filter(person => field[person.pos] >= 0 && s.tick + field.steps[person.pos] < expires(person))
      .sort((a, b) => Number(!!b.casualty.urgent) - Number(!!a.casualty.urgent) ||
        expires(a) - expires(b) || field.steps[a.pos] - field.steps[b.pos])[0];
    if (!patient) return;
    dropCarried(s, c);
    c.task = { job: 'rescue', patient: patient.id, pos: patient.pos, path: route(field, c.pos, patient.pos, false) };
  }
  function assignRescues(s, crew) {
    const injured = crew.filter(c => c.casualty);
    if (!injured.length) return;
    const unsafe = rescueHazards(s);
    const medics = crew.filter(c => !c.casualty && c.hp >= 36 && c.energy >= 16 && c.hunger < 48 && !c.drafted &&
      c.patrol === undefined && !journeyOf(s, c) && !isRecovering(c) && workPriority(c, 'heal') &&
      !unsafe.has(c.pos) && !rescueProtectedJobs.has(c.task?.job));
    medics.sort((a, b) => workPriority(a, 'heal') - workPriority(b, 'heal') || Number(b.job === 'heal') - Number(a.job === 'heal'));
    for (const c of medics) assignRescue(s, c, injured, unsafe);
  }
  function rescueShelter(s, c, patient, unsafe) {
    const reserved = new Set(campCrew(s).filter(person => person !== c && reservesRestSpot(person.task)).map(person => person.task.pos));
    const indoors = indoorTiles(s);
    const field = rescuePaths(s, c.pos, unsafe);
    for (const type of ['hospitalBed', 'bed', 'sleepSpot']) {
      const pos = [...tilePositions(s, type)].filter(pos => indoors[pos] && !hasObjectOrder(s.tiles[pos]) && !reserved.has(pos) && field[pos] >= 0 &&
          (type === 'hospitalBed' || mayUseBed(s, pos, patient)))
        .sort((a, b) => field.steps[a] - field.steps[b])[0];
      if (pos !== undefined) return { pos, path: route(field, c.pos, pos, false) };
    }
    let pos = c.pos, steps = indoors[c.pos] ? 0 : 13;
    for (let cell = indoors.indexOf(true); cell >= 0; cell = indoors.indexOf(true, cell + 1)) {
      if (field[cell] < 0 || field.steps[cell] >= steps || reserved.has(cell) || s.tiles[cell].order || !bareGround(s.tiles[cell])) continue;
      pos = cell;
      steps = field.steps[cell];
    }
    return { pos, path: route(field, c.pos, pos, false) };
  }
  function finishRescue(s, patient, worker) {
    const pos = patient.pos;
    const covered = !!indoorTiles(s)[pos];
    const hospital = covered && s.tiles[pos].type === 'hospitalBed';
    const medicine = worker && s.stock.meds > 0;
    const poultice = worker && !medicine && has(worker, 'fieldPoultice');
    if (medicine) spendStock(s, 'meds', 1);
    const medicineBenefit = medicine ? 6 + (has(worker, 'herbal') ? 16 : 0) : poultice ? 12 : 0;
    patient.hp = Math.max(patient.hp, (hospital ? 38 : covered ? 33 : 30) + medicineBenefit);
    patient.sick = Math.max(0, patient.sick - (medicine ? 18 : poultice ? 14 : 6));
    if (medicine && covered) recoveryCare(s, worker, patient);
    patient.recovery = 'requested';
    patient.task = { job: 'convalesce', pos, path: [], covered };
    delete patient.casualty;
    if (worker) {
      worker.task = null;
      award(s, worker, 'heal', hospital ? 4 : 3);
      changeBond(s, worker, patient, 2);
      rememberDeed(s, { deed: 'rescue', actor: worker.id, patient: patient.id });
      if (medicine) shareMedicine(s, worker, patient, pos);
    }
    effect(s, pos, 'heal', poultice ? 'Полевая припарка!' : hospital ? 'В лазарете' : 'Первая помощь', [], patient.id);
    note(s, worker ? `${worker.name} оказывает помощь. ${patient.name} восстанавливается.` : `${patient.name} приходит в себя после первой помощи.`, 'good', 'people');
  }
  function recoveryCare(s, worker, patient) {
    if (has(worker, 'recoveryCare') && patient.energy < 100) {
      patient.energy = clamp(patient.energy + 18);
      effect(s, patient.pos, 'heal', 'Уход под крышей!', [], patient.id);
    }
  }
  function firstAid(s, worker, patient) {
    if (patient.hp > 40 || patient.sick <= 1 || !has(worker, 'firstAid')) return;
    patient.sick = Math.max(1, patient.sick - 15);
    effect(s, patient.pos, 'heal', 'Первая помощь!');
  }
  function shareMedicine(s, worker, patient, pos) {
    const second = campCrew(s).find(c => c !== patient && c.sick && distance(c.pos, pos) <= 4);
    if (!second || !proc(s, worker, 'healingEcho', .40)) return;
    second.sick = Math.max(0, second.sick - 22);
    second.hp = clamp(second.hp + 8);
    effect(s, pos, 'heal', 'Лекарство на двоих!', [second.pos]);
  }
  function stabilizeCasualty(s, worker, patient, unsafe) {
    if (patient.casualty.stabilizedAt !== undefined) return;
    patient.casualty.stabilizedAt = s.tick;
    firstAid(s, worker, patient);
    if (!has(worker, 'triageSweep')) return;
    const second = campCrew(s).filter(c => c !== patient && c.casualty && c.casualty.stabilizedAt === undefined &&
      distance(c.pos, patient.pos) <= 1 && !unsafe.has(c.pos)).sort((a, b) => a.casualty.deadline - b.casualty.deadline)[0];
    if (!second) return;
    second.casualty.stabilizedAt = s.tick;
    firstAid(s, worker, second);
    effect(s, second.pos, 'heal', 'Перевязка на ходу!', [], second.id);
  }
  const stretcherGround = tile => (tile.floor || tile.type === 'bridge') && !entrances.includes(tile.type) && passable(tile);
  function rescueWork(s, c, task) {
    const patient = s.colonists.find(person => person.id === task.patient && !person.dead && person.hp > 0 && person.casualty);
    const unsafe = rescueHazards(s);
    if (!patient || patient.pos !== (task.carrying ? c.pos : task.pos) || unsafe.has(c.pos) || unsafe.has(patient.pos)) {
      c.task = null;
      return;
    }
    const blocked = task.path.some(pos => unsafe.has(pos)) || task.path.length && !passable(s.tiles[task.path[0]]);
    if (task.carrying) {
      if (blocked || hasObjectOrder(s.tiles[task.pos]) || !indoorTiles(s)[task.pos] || !mayUseBed(s, task.pos, patient)) {
        Object.assign(task, rescueShelter(s, c, patient, unsafe));
      }
    } else if (blocked) {
      c.task = null;
      return;
    }
    if (task.path.length) {
      const from = c.pos;
      takeStep(c, task.path);
      if (task.carrying) {
        const next = task.path[0];
        if (has(c, 'stretcher') && next === 2 * c.pos - from && stretcherGround(s.tiles[c.pos]) && stretcherGround(s.tiles[next])) {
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
    if (!canRecover(s, c) || isRecovering(c) === enabled || enabled && !recoveryNeeded(c)) return false;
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
  function updateRecovery(s, c) {
    if (c.recovery === 'deferred') {
      if (c.hp >= 50) delete c.recovery;
      return;
    }
    const active = isRecovering(c);
    const job = c.task?.job;
    if ((!active && (c.hp >= 36 || job === 'guard')) || !canRecover(s, c)) return;
    if (!recoveryNeeded(c)) { setRecovery(s, c.id, false); return; }
    if (job === 'convalesce' || mayFinishFirst.has(job)) return;
    const coveredOnly = c.recovery !== 'requested';
    if (coveredOnly && !indoorTiles(s).includes(true)) return;
    const previous = paths(s, c.pos);
    const pos = restSpot(s, c, previous, { coveredOnly, care: true });
    if (pos === undefined) return;
    c.recovery ??= 'auto';
    c.task = { job: 'convalesce', pos, path: route(previous, c.pos, pos, false), covered: !!indoorTiles(s)[pos] };
  }
  function seekShelter(s, c, indoors) {
    const task = c.task;
    if (!indoors.length || c.drafted || c.patrol !== undefined || indoors[task?.pos] ||
        ['guard', 'shelter', 'convalesce', 'heal', 'rescue', 'recover', 'eat', 'clearSite', 'hide', 'move', 'firefight'].includes(task?.job)) return;
    const urgentFood = s.stock.food <= campCrew(s).length * 2 && c.hp >= 64 && (task?.path?.length ?? Infinity) <= 3 &&
      (['farm', 'forage', 'butcher'].includes(task.job) || task.job === 'deliver' && stockKey(c.carry?.key) === 'food');
    if (urgentFood) return;
    const previous = paths(s, c.pos);
    const pos = restSpot(s, c, previous, { coveredOnly: true });
    if (pos !== undefined) c.task = { job: 'shelter', pos, path: route(previous, c.pos, pos, false) };
  }
  function chooseTask(s, c) {
    const previous = paths(s, c.pos);
    if (c.carry) {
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
      const delivery = storageDestination(s, c, previous);
      if (delivery) return delivery;
      dropCarried(s, c);
    }
    const night = s.tick % DAY >= 37 || s.tick % DAY < 5;
    const nearby = campCrew(s);
    if (c.energy < 24 || (night && c.energy < 72)) {
      const pos = restSpot(s, c, previous);
      return { job: 'rest', pos, path: route(previous, c.pos, pos, false) || [] };
    }
    const others = nearby.filter(person => person !== c && person.task);
    const taken = new Set(others.filter(p => !['rest', 'heal', 'recover', 'clearSite', 'eat'].includes(p.task.job)).map(p => p.task.pos));
    const foodTarget = protectedFood(s) + (s.focus === 'farm' ? 32 : 0);
    const meals = mealCount(s);
    const urgentFood = s.stock.food <= nearby.length && s.stock.food + meals <= nearby.length;
    const lowFood = s.stock.food < nearby.length * 4;
    const needsFirstMeal = !meals && s.stock.food >= nearby.length && !others.some(person => person.task.job === 'cook');
    const candidates = [];
    if (workPriority(c, 'combat')) for (const prisoner of s.valley?.prisoners ?? []) {
      if (!['ordered', 'transport'].includes(prisoner.status) ||
          others.some(person => person.task?.job === 'capture' && person.task.prisoner === prisoner.person.id)) continue;
      const end = routeEnd(previous, prisoner.pos, !passable(s.tiles[prisoner.pos]));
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
      const patients = nearby.filter(p => !p.casualty && p.sick && (p.hp < 92 || p.sick > 20) &&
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
    const needsShelter = s.scenario === 'pioneers' && day(s) <= 4 && (live.earlyBeds ??= shelters(s)) < nearby.length;
    const hauling = workPriority(c, 'haul');
    if (hauling) for (const person of s.colonists) {
      const order = person.body?.order, key = bodyKey(person);
      if (!order || others.some(worker => worker.task.key === key)) continue;
      const item = bodyLocation(s, key)?.item;
      if (!item) continue;
      const end = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
      if (end === undefined || order === 'bury' && !burialDestination(s, c, previous, item.key)) continue;
      candidates.push({ job: order === 'strip' ? 'stripBody' : 'collectBody', pos: item.pos, end, key: item.key,
        score: 43 - previous.steps[end] });
    }
    const gear = Object.hasOwn(equipment, c.gearOrder) ? gearKey(c.gearOrder) : null;
    if (gear) {
      const reserved = new Set(others.filter(person => person.task.job === 'equip').map(person => person.task.pos));
      const items = [...s.piles, ...s.stacks].filter(item => item.key === gear && !reserved.has(item.pos));
      let pickup;
      for (const item of items) {
        const end = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
        if (end === undefined) continue;
        const score = 46 - previous.steps[end];
        if (!pickup || score > pickup.score) pickup = { job: 'equip', pos: item.pos, end, key: gear, score };
      }
      if (pickup) candidates.push(pickup);
    }
    const loose = hauling ? s.piles : [];
    const relocating = hauling && live.nav.stockpiles.size ? s.stacks : [];
    const piles = relocating.length ? [...loose, ...relocating] : loose;
    const queuedWood = loose.some(pile => pile.key === 'wood') ? live.sites.reduce((total, pos) => {
      const tile = s.tiles[pos], plan = blueprint(tile);
      return total + (plan && material(plan) === 'wood' ? queuedSupply(tile, plan) : 0);
    }, 0) : 0;
    const spareWood = queuedWood > 0 && s.stock.wood >= queuedWood;
    let suppliesReachable;
    const storage = piles.length ? storagePlan(s, c, previous) : null;
    const bestRank = new Map();
    for (const key of new Set(piles.map(pile => pile.key))) {
      let rank = 0;
      for (const pos of storage.cells) {
        const candidate = storage.rank(pos, key);
        if (candidate > rank && storage.available(pos, key) > 0) rank = candidate;
        if (rank === preferredStorageRank) break;
      }
      bestRank.set(key, rank);
    }
    for (let i = 0; i < piles.length; i++) {
      const pile = piles[i], relocate = i >= loose.length;
      const current = relocate ? storage.rank(pile.pos, pile.key) : 0;
      if (bestRank.get(pile.key) <= current) continue;
      if (bodyOwner(s, pile.key)?.body.order) continue;
      if (pile.amount <= inputReserved(s, pile, relocate, c)) continue;
      if (isCarcass(pile.key) && carcassReserved(s, pile.pos, c)) continue;
      if (isEquipment(pile.key) && (gear === pile.key || others.some(person => person.task.job === 'equip' && person.task.pos === pile.pos))) continue;
      if (others.some(person => person.task.job === 'haul' && person.task.pos === pile.pos && person.task.key === pile.key)) continue;
      const adjacent = !passable(s.tiles[pile.pos]);
      suppliesReachable ??= paths(s, camp);
      if (!(adjacent ? neighbors(pile.pos) : [pile.pos]).some(pos => suppliesReachable[pos] >= 0)) continue;
      const end = routeEnd(previous, pile.pos, adjacent);
      const urgentPickup = urgentFood && !relocate && (pile.key === 'meal' || stockKey(pile.key) === 'food');
      if (end !== undefined) candidates.push({ job: 'haul', key: pile.key, pos: pile.pos, end, ...(relocate ? { relocate } : {}),
        score: (pile.urgent ? 47 : relocate ? 4 : pile.key === 'wood' && spareWood ? 8 : 34) +
          (urgentPickup ? 18 : 0) - previous.steps[end] * .5 });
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
    for (const animal of activeAnimals(s)) {
      const needsFeed = domesticated(animal) && animal.pen !== undefined && livestockFeeding(s, animal)?.hungry;
      const job = !domesticated(animal) ? animal.order : animal.pen === undefined ? 'lead' : needsFeed ? 'feed' : milkReady(s, animal) ? 'milk' : null;
      if (!job || !workPriority(c, workType(job)) || others.some(other => other.task.animal === animal.id)) continue;
      if (job === 'hunt' && animal.fieldHunt && !has(c, 'trailButcher')) continue;
      if (animal.kind === 'boar' && c.hp <= 27) continue;
      if (job === 'tame' && s.stock.food < foodToTame(c)) continue;
      const pos = job === 'feed' ? animal.pen : animal.pos;
      const end = routeEnd(previous, pos, job !== 'feed');
      if (end === undefined) continue;
      const pen = job === 'lead' ? penFor(s, animal, previous) : null;
      if (job === 'lead' && !pen) continue;
      const task = { job, animal: animal.id, pos, end, work: 0, ...(pen ? { pen: pen.marker } : {}),
        score: (pen ? 40 : job === 'milk' ? 28 : 33) + (c.job === 'forage' ? 6 : 0) + (s.focus === 'farm' ? 6 : 0) - previous.steps[end] * .9 };
      if (job === 'feed') {
        const input = findRecipeInput(s, c, task, previous);
        if (!input) continue;
        task.input = input.input;
        if (input.pickup !== undefined) {
          task.supplyPickup = input.pickup;
          task.score -= Math.max(0, previous.steps[input.pickup] + input.gap - previous.steps[end]) * .55;
        }
      }
      candidates.push(task);
    }
    for (const pos of live.sites) {
      const tile = s.tiles[pos];
      if (taken.has(pos)) continue;
      const spec = project(tile.order);
      let job, priority, metal;
      if (Object.hasOwn(gathering, tile.order)) {
        job = tile.order; priority = oreJobs.includes(job) ? 29 : 23;
      } else if (spec && (!Object.hasOwn(footprintSizes, tile.order) || footprintReady(s, pos)) &&
          (spec.cost >= 4 || s.stock[material(tile.order)] >= buildDue(tile, c))) {
        job = 'build'; priority = Object.hasOwn(repairs, tile.order) || tile.order === 'dismantle' ? 19 : 13;
        if (entrances.includes(tile.order)) priority += 3;
        if (needsShelter && (walls.includes(tile.order) || ['door', 'bed', 'sleepSpot'].includes(tile.order))) priority += 19;
        if (tile.order === 'hut' && shelters(s) < nearby.length) priority += 6;
        if (tile.order === 'butcherTable' && carcassCount(s)) priority += 14;
      } else if (tile.type === 'smelter' && !tile.order && (metal = tile.smelt ?? demand[0]) && smeltable(s, metal)) {
        job = 'smelt'; priority = tile.smelt ? 27 : 21;
      } else if (tile.type === 'stonecutter' && !tile.order && s.stock.stone >= 2 && (tile.cutNow || blocksNeeded)) {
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
        job = 'sow'; priority = lowFood ? 34 : 12;
      } else if (crops.includes(tile.type) && cropFraction(s, tile) >= 1 && s.stock.food < foodTarget) {
        job = 'farm'; priority = urgentFood ? 44 : lowFood ? 38 : 13;
      } else if (tile.type === 'herbs' && s.tick >= tile.ready && s.stock.meds < 6) {
        job = 'herbs'; priority = s.stock.meds < 2 ? 15 : 6;
      } else if (tile.type === 'tree' && (tile.order ||
          (distance(pos, camp) <= 13 && (s.stock.wood < 32 || (s.focus === 'wood' && s.stock.wood < 65))))) {
        job = 'wood'; priority = tile.order ? 21 : s.stock.wood < 12 ? 16 : 8;
      } else if (tile.order === 'clearPlants') {
        job = 'clearPlants'; priority = 21;
      } else if (berriesReady(s, tile) && (tile.order === 'forage' || (!tile.order && s.stock.food < 18 && distance(pos, camp) <= 12))) {
        job = 'forage'; priority = urgentFood ? 32 : tile.order === 'forage' ? 27 : s.stock.food < 7 ? 18 : 7;
      } else continue;
      const branch = workType(job, tile.order);
      if (!workPriority(c, branch)) continue;
      const urgent = tile.urgent || (linkedPart(tile) && s.tiles[buildingAnchor(s, pos)]?.urgent);
      if (urgent && ['build', 'wood', 'clearPlants'].includes(job)) priority += 12;
      const wall = job === 'build' && wallProject(tile.order);
      const station = productionJobs.has(job);
      const workCell = station ? workPosition(s, c, pos) : undefined;
      if (station && workCell === undefined) continue;
      const layer = job === 'build' && buildLayer(tile.order);
      const footprint = !layer && (job === 'build' || station) ? buildingCells(s, pos) : [pos];
      const approaches = station ? [workCell] : job === 'wood' ? woodApproaches(s, pos, c.pos) :
        job === 'fish' ? neighbors(pos) : footprint.length > 1 ? outsideBuilding(footprint) : wall ? workNeighbors(pos) :
        layer || (job === 'build' && furniture.includes(tile.order)) ? [...neighbors(pos), pos] :
        station || ['wood', 'build'].includes(job) || Object.hasOwn(gathering, job);
      const end = routeEnd(previous, pos, approaches);
      if (end === undefined) continue;
      if (branch === c.job || (job === 'forage' && c.job === 'farm')) priority += 6;
      if (s.focus === job || (s.focus === 'farm' && ['forage', 'sow'].includes(job))) priority += 10;
      const task = { job, pos, end, work: job === 'build' ? tile.buildWork ?? 0 : 0, score: priority - previous.steps[end] * .9 };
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
    const priority = task => {
      if (task.job === 'equip' || bodyJobs.includes(task.job)) return 1;
      const level = workPriority(c, workType(task.job, task.project));
      const mealPickup = task.job === 'haul' && !task.relocate && (task.key === 'meal' || stockKey(task.key) === 'food');
      return urgentFood && mealPickup && level === 2 ? 1 : level;
    };
    candidates.sort((a, b) => priority(a) - priority(b) || b.score - a.score);
    let task = null;
    for (const candidate of candidates) {
      if (task && (priority(candidate) > priority(task) || candidate.score <= task.score)) break;
      if (candidate.job === 'build' && wallProject(candidate.project)) {
        const after = accessAfterWall(s, candidate.pos);
        const end = routeEnd(previous, candidate.pos, workNeighbors(candidate.pos).filter(next => after[next] >= 0));
        if (end === undefined) continue;
        candidate.score -= (previous.steps[end] - previous.steps[candidate.end]) * .9;
        candidate.end = end;
      }
      if (!task || candidate.score > task.score) task = candidate;
    }
    if (task?.end !== undefined) {
      if (task.supplyPickup !== undefined) task.supplyEnd = task.end;
      task.path = findPath(s, c.pos, task.supplyPickup ?? task.end, false, previous);
      delete task.supplyPickup;
      delete task.end;
    }
    if (task?.job === 'heal') {
      if (task.patient !== c.id) {
        const patient = nearby.find(person => person.id === task.patient);
        patient.task = { job: 'recover', healer: c.id, pos: task.pos, path: task.patientWalk };
      }
      delete task.patientWalk;
    }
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
  function rollPerks(s, c, job) {
    const rng = s.perkRng ??= { rng: (s.seed ^ 0x26b59a61) >>> 0 };
    const owned = new Set([...c.perks, ...s.offers.filter(offer => offer.id === c.id).flatMap(offer => offer.cards)]);
    const pool = perks.filter(perk => perk.job === job && (!perk.unlock || s.unlocked.includes(perk.unlock)) &&
      (!weaponPerks[perk.id] || weaponPerks[perk.id].includes(c.gear)) &&
      (perk.repeatable || !owned.has(perk.id)));
    const cards = [];
    let epic = false;
    for (let slot = 0; slot < 3; slot++) {
      const available = epic ? pool.filter(perk => perk.rarity !== 'Эпическая') : pool;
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
    note(s, `${c.name} повышает уровень навыка «${workTypes[job].name}».`, 'good', 'people');
  }
  function pick(s, id, offer = s.offers[0]) {
    const index = s.offers.indexOf(offer);
    if (index < 0 || !offer.cards.includes(id)) return false;
    const person = s.colonists.find(c => c.id === offer.id);
    person.perks.push(id);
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
      effect(s, task.pos, 'fell', 'Под корень!', undefined, c.id, { axe: true });
      return required;
    }
    const critical = proc(s, c, 'axeCrit', .20);
    const first = speed * (critical ? 3 : 1);
    const repeat = !critical && task.work + first < required && proc(s, c, 'doubleStrike', .25);
    activity.strike = repeat ? 'doubleHit' : critical ? 'crit' : 'hit';
    effect(s, task.pos, activity.strike, repeat ? 'Двойной удар!' : critical ? 'Крит ×3!' : null,
      undefined, c.id, { axe: true });
    return first + (repeat ? speed : 0);
  }
  function finishCooking(s, c, task) {
    const { input, pos } = task;
    const nearby = campCrew(s).filter(person => distance(person.pos, pos) <= 4);
    const hungry = nearby.filter(person => person.hunger >= 28).sort((a, b) => b.hunger - a.hunger);
    const doubled = proc(s, c, 'doubleDish', .30);
    const ladle = hungry.length >= 2 && has(c, 'stewLine');
    const bowls = 1 + Number(doubled) + Number(ladle);
    const saved = !doubled && proc(s, c, 'panScrape', .20);
    if (!saved) {
      if (input?.virtual) s.stock.food--;
      else if (input) delete c.carry;
      else {
        const meat = s.stacks.find(stack => isMeat(stack.key));
        if (!meat || !takeItem(s, meat.pos, meat.key)) spendStock(s, 'food', 1);
      }
    }
    addPile(s, c.pos, 'meal', bowls);
    effect(s, pos, bowls > 1 ? 'twoBowls' : 'bowl', ladle ? 'Лагерный котёл · +' + bowls :
      doubled ? 'Две миски!' : saved ? 'Ингредиенты сбережены' : '+1 блюдо');
    if (hungry[0] && proc(s, c, 'hotTray', .25) && beginMeal(s, hungry[0])) {
      effect(s, pos, 'bowl', 'С пылу с жару!', [hungry[0].pos]);
    }
    if (proc(s, c, 'feastPot', .25)) {
      for (const person of nearby) person.mood = clamp(person.mood + 7);
      effect(s, pos, 'aroma', 'Аромат на весь лагерь!', nearby.map(person => person.pos));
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
      const end = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
      if (end === undefined) continue;
      const score = (item.urgent ? 49 : 40) - previous.steps[end] * .5 + (c.job === 'cook' ? 6 : 0);
      if (!best || score > best.score) best = { job: 'butcher', pos: table, workCell: seat, source: item.pos, key: item.key, end, score, work: 0 };
    }
    return best;
  }
  const openDiningBench = tile => tile.type === 'bench' && !hasObjectOrder(tile);
  function shelteredDining(s) {
    const tables = indoorFurniture(s, 'table');
    if (!tables.length) return false;
    const indoors = indoorTiles(s);
    return tables.some(pos => !hasObjectOrder(s.tiles[pos]) && outsideBuilding(buildingCells(s, pos))
      .some(seat => indoors[seat] && openDiningBench(s.tiles[seat])));
  }
  function diningSeat(s, c, previous, pickup) {
    const reserved = new Set(), working = new Set();
    for (const person of campCrew(s)) {
      const task = person.task;
      if (person === c || !task) continue;
      if (task.job === 'eat' && !task.ground) {
        reserved.add(task.seat ?? (task.source === undefined ? task.path.at(-1) ?? person.pos : undefined));
      } else if (task.job === 'cook' && task.input?.source === undefined) {
        working.add(task.path.at(-1) ?? person.pos);
      }
    }
    const indoors = indoorTiles(s);
    let best, lowest = Infinity;
    for (const type of ['table', 'kitchen']) for (const pos of tilePositions(s, type)) {
      if (hasObjectOrder(s.tiles[pos])) continue;
      for (const seat of outsideBuilding(buildingCells(s, pos))) {
        const tile = s.tiles[seat];
        const bench = tile.type === 'bench';
        if (previous[seat] < 0 || !passable(tile) || entrances.includes(tile.type) || reserved.has(seat) ||
            bench && (type !== 'table' || !openDiningBench(tile))) continue;
        const score = (pickup === c.pos ? previous.steps[seat] : distance(pickup, seat)) - (type === 'table' ? 7 : 0) -
          (indoors[seat] ? 4 : 0) - (bench ? 8 : 0) + (working.has(seat) ? 7 : 0);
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
        if (item.amount <= inputReserved(s, item, stored, c)) continue;
        const end = routeEnd(previous, item.pos, !passable(s.tiles[item.pos]));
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
    if (c.drafted || c.patrol !== undefined || journeyOf(s, c) ||
        ['eat', 'heal', 'rescue', 'recover', 'retreat', 'clearSite', 'lead', 'guard', 'shelter', 'hide', 'move'].includes(c.task?.job)) return false;
    if (!urgent && (c.task?.job === 'firefight' || c.carry && c.task?.input || c.task?.job === 'convalesce' && s.stock.food)) return false;
    const task = mealTask(s, c, urgent);
    if (!task) return false;
    if (c.carry && (task.source !== undefined || c.carry.key !== (task.key ?? 'meal'))) dropCarried(s, c);
    c.task = task;
    return true;
  }
  function nearbyRation(s, c, urgent) {
    const carried = c.carry?.key;
    if (carried === 'meal' || stockKey(carried) === 'food' && (urgent || !c.task?.input)) {
      if (--c.carry.amount === 0) delete c.carry;
      return carried;
    }
    const accessible = localDistances(s, c.pos, 2);
    for (const items of [s.stacks, s.piles]) {
      const item = items.find(item => item.key === 'meal' && accessible.has(item.pos) &&
        item.amount > inputReserved(s, item, items === s.stacks, c));
      if (item && withdrawCargo(s, items, item, 1)) return item.key;
    }
    const raw = s.piles.find(item => stockKey(item.key) === 'food' && accessible.has(item.pos) &&
      item.amount > inputReserved(s, item, false, c));
    return raw && withdrawCargo(s, s.piles, raw, 1) ? raw.key : null;
  }
  function eatPortion(s, c, key) {
    c.hunger = Math.max(0, c.hunger - (key === 'meal' ? mealHunger : 22));
    if (key === 'meal') effect(s, c.pos, 'bowl', null);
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
  function eatWork(s, c, task) {
    const table = s.tiles[task.pos], key = task.key ?? 'meal';
    const valid = task.ground ? passable(table) : (table?.type === 'table' || table?.type === 'kitchen') && !hasObjectOrder(table) &&
      (task.seat === undefined || passable(s.tiles[task.seat]));
    if (valid) {
      if (task.path.length && passable(s.tiles[task.path[0]])) {
        walkSteps(s, c, task.path);
        return;
      }
      if (!task.path.length) c.facing = settlerFacing(c);
      if (!task.path.length && task.source !== undefined) {
        const inReach = c.pos === task.source || !passable(s.tiles[task.source]) && distance(c.pos, task.source) === 1;
        const ration = inReach && takeItem(s, task.source, key);
        if (ration) {
          c.carry = inheritWear({ key, amount: 1 }, ration.wear);
          const path = task.seat !== undefined && route(paths(s, c.pos), c.pos, task.seat, false);
          if (path) { delete task.source; task.path = path; return; }
        }
      } else if (!task.path.length && c.carry?.key === key && (task.seat === undefined ?
          outsideBuilding(buildingCells(s, task.pos)).includes(c.pos) : c.pos === task.seat)) {
        if (!task.eating) { task.eating = true; return; }
        if (--c.carry.amount === 0) delete c.carry;
        eatPortion(s, c, key);
        if (key === 'meal') {
          const comfort = task.ground ? -3 : table.type === 'table' && openDiningBench(s.tiles[c.pos]) && indoorTiles(s)[c.pos] ? 4 : 0;
          c.mood = clamp(c.mood + mealMood + comfort);
        }
        c.task = null;
        return;
      }
    }
    c.task = mealTask(s, c, c.hunger >= 48);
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
      effect(s, pos, 'harvest', 'Плодородная почва!');
    }
    const next = fieldCrop(tile);
    if (harvested !== next && has(c, 'seedExchange')) {
      plantCrop(s, tile, Math.round(fieldCrops[next].ticks * .7));
      effect(s, pos, 'harvest', 'Севооборот!');
    }
    return label;
  }
  function extract(s, pos, resource, amount) {
    changeTile(s, pos, 'grass');
    addPile(s, pos, resource.stock, amount);
    setTileOrder(s, pos);
  }
  function addResearchProgress(s, c, pos, topic, amount) {
    const tech = technologies[topic], { progress, completed } = s.research;
    progress[topic] = Math.min(tech.work, (progress[topic] ?? 0) + amount);
    if (progress[topic] < tech.work) return;
    completed.push(topic);
    setResearch(s, null);
    award(s, c, 'craft', 7);
    effect(s, pos, 'bonus', 'Открытие!');
    note(s, 'Исследование завершено. ' + tech.name + '.', 'good', 'construction');
  }
  function leadLivestock(s, c, task, animal) {
    const area = pens(s).get(task.pen);
    if (!animal || !domesticated(animal) || animal.pen !== undefined || !area?.capacity) { c.task = null; return; }
    if (!task.leading && distance(c.pos, animal.pos) <= 1) {
      task.path = findPath(s, c.pos, area.marker);
      if (!task.path) { c.task = null; return; }
      task.leading = true;
      task.pos = area.marker;
      animal.behavior = 'led';
    } else if (!task.leading && (task.pos !== animal.pos || !task.path.length)) {
      task.path = findPath(s, c.pos, animal.pos, true);
      if (!task.path) { c.task = null; return; }
      task.pos = animal.pos;
    }
    if (task.path.length) {
      if (!passable(s.tiles[task.path[0]])) { c.task = null; return; }
      if (task.leading) {
        if (c.pos % W !== animal.pos % W) animal.facing = c.pos % W > animal.pos % W ? 1 : -1;
        animal.pos = c.pos;
      }
      c.pos = task.path.shift();
      return;
    }
    c.task = null;
    if (!task.leading || !area.cells.has(c.pos) || penInfo(s, task.pen).animals.length >= area.capacity) return;
    animal.pos = c.pos;
    animal.pen = area.marker;
    animal.behavior = 'grazing';
    animal.milkAt = s.tick + milkInterval;
    if (animal.firstMilk) {
      addPile(s, animal.pos, 'milk', milkAmount);
      effect(s, animal.pos, 'bonus', '+' + milkAmount + ' · Первое молоко');
      delete animal.firstMilk;
    }
    note(s, `${c.name} приводит козу в загон.`, 'good', 'people');
  }
  function work(s, c, friend) {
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
    const task = c.task || (!c.drafted && (c.task = chooseTask(s, c)));
    if (!task) { c.energy = clamp(c.energy + 1.8); return; }
    const { job } = task;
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
      if (task.path.length && !passable(s.tiles[task.path[0]])) {
        const path = findPath(s, c.pos, task.pos);
        if (!path) { c.task = null; return; }
        task.path = path;
      }
    }
    if (job === 'eat') { eatWork(s, c, task); return; }
    const animal = task.animal === undefined ? null : s.animals.find(entry => entry.id === task.animal);
    if (job === 'lead') { leadLivestock(s, c, task, animal); return; }
    if (job === 'feed') {
      if (!animal || animal.pen !== task.pos || !livestockFeeding(s, animal)?.hungry || !recipeInputReady(s, c, task)) {
        c.task = null; return;
      }
    } else if (task.animal !== undefined) {
      if (!animal || (job === 'milk' ? !milkReady(s, animal) : animal.order !== job) || (job === 'tame' && s.stock.food < foodToTame(c))) {
        c.task = null; return;
      }
      if (animal.pos !== task.pos) {
        const path = findPath(s, c.pos, animal.pos, true);
        if (!path) { c.task = null; return; }
        task.pos = animal.pos;
        task.path = path;
        task.work = 0;
        delete task.huntReady;
      }
    }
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
    if ((job === 'wood' && tile.type !== 'tree') ||
        (job === 'clearPlants' && (tile.order !== job || plantJob(tile) !== job)) ||
        (job === 'build' && (!project(tile.order) || (Object.hasOwn(footprintSizes, tile.order) && !footprintReady(s, pos)) ||
        (task.project && task.project !== tile.order) || !buildInputReady(s, c, task, tile))) ||
        (resource && (tile.order !== job || (job === 'fish' ? !fishingWater(tile) : tile.type !== resource.tile))) ||
        (job === 'smelt' && (tile.type !== 'smelter' || hasObjectOrder(tile) || !smeltable(s, task.metal))) ||
        (job === 'cutStone' && (tile.type !== 'stonecutter' || hasObjectOrder(tile) || s.stock.stone < 2)) ||
        (job === 'makeGear' && (tile.type !== 'gearBench' || hasObjectOrder(tile) || !gearAffordable(s, task.gear) ||
          (outstandingGear(s)[task.gear] ?? 0) <= campCrew(s).filter(person => person !== c &&
            person.task?.job === 'makeGear' && person.task.gear === task.gear).length)) ||
        (job === 'equip' && (!Object.hasOwn(equipment, c.gearOrder) || task.key !== gearKey(c.gearOrder))) ||
        (job === 'cook' && (tile.type !== 'kitchen' || hasObjectOrder(tile) || mealCount(s) >= kitchenMealTarget(s, pos) || !recipeInputReady(s, c, task))) ||
        (job === 'research' && (tile.type !== 'researchBench' || hasObjectOrder(tile) || !task.topic || s.research?.active !== task.topic)) ||
        (job === 'dryMeat' && (tile.type !== 'dryingRack' || hasObjectOrder(tile) || !recipeInputReady(s, c, task))) ||
        (job === 'butcher' && (tile.type !== 'butcherTable' || hasObjectOrder(tile) || (task.source === undefined && !isCarcass(c.carry?.key)))) ||
        ((job === 'farm' || job === 'sow') && (!crops.includes(tile.type) || hasObjectOrder(tile) ||
          (job === 'farm' ? cropFraction(s, tile) < 1 : !cropNeedsSowing(tile)))) ||
        (job === 'herbs' && (tile.type !== 'herbs' || s.tick < tile.ready)) ||
        (job === 'forage' && (!berriesReady(s, tile) || (tile.order && tile.order !== 'forage')))) { c.task = null; return; }
    if (task.path.length) {
      if (job === 'move' && !passable(s.tiles[task.path[0]])) {
        const stops = task.waypoints ?? [task.pos];
        const path = [];
        let start = c.pos;
        for (const stop of stops) {
          const leg = findPath(s, start, stop, !passable(s.tiles[stop]));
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
    if (job === 'guard') { c.energy = clamp(c.energy + 1.8); return; }
    if (job === 'clearSite' || job === 'retreat' || job === 'move') { c.task = null; return; }
    if (job === 'haul' || job === 'deliver') { haulWork(s, c, task); return; }
    if (task.input?.source !== undefined) { pickWorkInput(s, c, task); return; }
    if (job === 'feed') {
      if (task.input.virtual) s.stock.food--;
      else delete c.carry;
      const extra = has(c, 'sharedFeed') && penInfo(s, animal.pen).animals.find(other => other !== animal &&
        livestockFeeding(s, other)?.hungry && !campCrew(s).some(person => person.task?.job === 'feed' && person.task.animal === other.id));
      const served = extra && proc(s, c, 'sharedFeed', .4) ? [animal, extra] : [animal];
      for (const goat of served) {
        goat.fedUntil = s.tick + DAY * (has(c, 'stallRations') ? 1.5 : 1);
        goat.behavior = 'fed';
      }
      effect(s, pos, 'harvest', served.length > 1 ? 'Корм на двоих!' : has(c, 'stallRations') ? 'Запас на полтора дня!' : 'Корм для козы',
        served.map(goat => goat.pos));
      award(s, c, 'tame', 1);
      c.task = null;
      return;
    }
    if (deceased) { finishBodyWork(s, c, task, deceased); return; }
    if (job === 'equip') {
      const item = takeItem(s, pos, task.key);
      if (item) {
        dropEquipment(s, c);
        c.gear = c.gearOrder;
        if (item.wear) c.gearWear = item.wear;
        delete c.gearOrder;
        effect(s, c.pos, 'bonus', equipment[c.gear].name);
        note(s, c.name + ' забирает снаряжение. ' + equipment[c.gear].name + '.', 'good', 'people');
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
      const carcass = path && takeItem(s, task.source, task.key);
      if (!carcass) { c.task = null; return; }
      c.carry = inheritWear({ key: task.key, amount: 1 }, carcass.wear);
      delete task.source;
      task.workCell = cell;
      task.path = path;
      return;
    }
    if (job === 'hunt' && animal?.kind === 'boar') { fightBoar(s, c, task, animal); return; }
    if (job === 'rest' || job === 'shelter' || job === 'convalesce') {
      const sheltered = indoorTiles(s)[pos];
      const recovery = sheltered ? (tile.type === 'bed' ? 9 : 8) : 6;
      c.energy = clamp(c.energy + recovery * (has(c, 'vigor') ? 1.5 : 1) * (1 + rank(c, 'breath') * .03));
      if (sheltered && tile.bedOwner === c.id) c.mood = clamp(c.mood + .24);
      if (job === 'rest' && c.energy >= 96) c.task = null;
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
    if (job === 'build' && !supplyConstruction(s, c, task, tile)) { c.task = null; return; }
    const craft = workType(job, task.project ?? tile.order);
    const impact = job === 'wood' || job === 'build' && craft === 'build';
    const heavy = impact && has(c, job === 'wood' ? 'heavyAxe' : 'heavyHammer');
    if (impact && s.tick < (task.nextStrike ?? 0)) return;
    if (impact) task.nextStrike = Math.max(s.tick - .99, task.nextStrike ?? s.tick) + strikeInterval(s, c, craft) + Number(heavy);
    const activity = { actor: c.id, origin: c.pos, pos, job, craft, work: task.work, type: tile.type, biome: tile.biome, variant: tile.variant };
    workThisTick.get(s).push(activity);
    const specialist = craft === c.job || (craft === 'hunt' && c.job === 'forage');
    const experience = 1 + Math.min(.38, ((c.skills?.[craft]?.level ?? 1) - 1) * .045);
    let speed = (specialist ? 1.25 : 1) * (c.sick ? .68 : 1) * (rainy(s) ? .83 : 1) *
      experience * (1 + rank(c, 'practice') * .04) * skillPace(c, craft) *
      (impact ? (heavy ? 2.85 : 1.6) : tempo(s, job === 'research' ? job : craft));
    if (skillRhythm(s, c, craft)) speed *= 2;
    if (friend) speed *= 1.1;
    if (has(c, 'bright') && c.mood >= 70) speed *= 1.35;
    if (has(c, 'frame') && craft === 'build') speed *= 1.18;
    if (has(c, 'heart')) c.mood = clamp(c.mood + .65);
    c.energy = clamp(c.energy - (c.trait === 'hardy' ? 1.2 : 1.7) * (has(c, 'steady') ? .7 : 1) *
      (s.rations === 'light' ? 1.16 : 1) * skillEase(c, craft));
    if (job === 'research') {
      addResearchProgress(s, c, pos, task.topic, speed);
      if (c.energy < 16) c.task = null;
      return;
    }
    const required = resource?.time ?? (job === 'milk' ? 3 : animal ? species[animal.kind].time : job === 'build' ? project(tile.order).time :
      job === 'wood' ? (s.mapVersion >= 2 ? 8 : 5) : job === 'makeGear' ? equipment[task.gear].time :
      { clearPlants: 2, farm: 4, sow: 2, forage: 4, heal: 3, herbs: 5, smelt: 5, cutStone: 5, cook: 3, dryMeat: 5, butcher: 4 }[job]);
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
      effect(s, pos, 'crit', 'По жилке!');
    }
    if (!task.work && job === 'tame' && has(c, 'familiarCall')) {
      speed += required / 2;
      effect(s, pos, 'heal', 'Знакомый зов!');
    }
    if (!task.work && job === 'heal') firstAid(s, c, patient);
    if (job === 'hunt' && animal) {
      if (!task.work && has(c, 'firstLunge')) speed += required / 3;
      if (!task.huntReady && task.work + speed * 2 >= required) {
        task.huntReady = true;
        effect(s, c.pos, 'windup', null, [animal.pos], c.id);
      }
    }
    if (craft === 'farm' && (job === 'build' || job === 'sow') && !task.work && has(c, 'seedbed')) {
      speed += required / 2;
      effect(s, pos, 'harvest', 'Рядок за рядком!');
    }
    if (craft === 'build' && !task.work && Object.hasOwn(builds, tile.order) && proc(s, c, 'brace', .25)) {
      speed = Math.max(speed, required / 2);
      effect(s, pos, 'hammer', 'Каркас с размаха!');
    }
    task.work += speed;
    if (job === 'build') tile.buildWork = Math.min(task.work, required);
    if (task.work < required) return;
    if (animal) {
      if (job === 'milk') {
        const herd = has(c, 'herdMilk') || has(c, 'closeHerd') ? penInfo(s, animal.pen).animals : [];
        const bonus = has(c, 'herdMilk') && herd.length >= 2;
        const amount = milkAmount + (bonus ? 2 : 0);
        addPile(s, animal.pos, 'milk', amount, s.stock.food < fodderReserve(s));
        animal.milkAt = s.tick + milkInterval;
        effect(s, animal.pos, 'harvest', (bonus ? 'Стадный удой · +' : '+') + amount + ' молока');
        const partner = has(c, 'closeHerd') && herd.find(goat => goat !== animal && distance(goat.pos, animal.pos) === 1 && milkReady(s, goat) &&
          !campCrew(s).some(person => person.task?.job === 'milk' && person.task.animal === goat.id));
        if (partner) {
          addPile(s, partner.pos, 'milk', amount, s.stock.food < fodderReserve(s));
          partner.milkAt = s.tick + milkInterval;
          effect(s, partner.pos, 'harvest', 'Парная дойка · +' + amount + ' молока');
        }
      } else if (job === 'hunt') {
        animalHit(s, c, animal, 'Добыча!', true);
        huntFinished(s, c, animal);
      } else {
        spendStock(s, 'food', foodToTame(c));
        animal.domestic = true;
        if (has(c, 'milkWelcome')) animal.firstMilk = true;
        note(s, `${c.name} приручает дикую козу.`, 'good', 'people');
      }
      delete animal.order;
    } else if (job === 'smelt') {
      spendStock(s, recipes[task.metal].ore, 2);
      if (proc(s, c, 'hotKiln', .30)) effect(s, pos, 'bonus', 'Без дров!');
      else spendStock(s, 'wood', 1);
      const doubled = proc(s, c, 'doubleCast', .30);
      const hot = has(c, 'kilnCycle') && s.tick - (tile.lastSmeltAt ?? -Infinity) <= 12;
      tile.lastSmeltAt = s.tick;
      const amount = (doubled ? 4 : 2) + Number(hot);
      s.stock[task.metal] += amount;
      if (doubled) effect(s, pos, 'bonus', 'Двойная отливка!');
      if (hot) effect(s, pos, 'bonus', 'Живой жар · +1 слиток');
      delete tile.smelt;
      note(s, `${c.name} заканчивает плавку. В запасе +${amount} ${materials[task.metal][1]}.`, 'construction');
    } else if (job === 'cutStone') {
      const saved = proc(s, c, 'stoneReuse', .30);
      spendStock(s, 'stone', saved ? 1 : 2);
      if (saved) effect(s, pos, 'bonus', 'Полезный обрезок!');
      const amount = proc(s, c, 'wideChisel', .35) ? 5 : 3;
      s.stock.blocks += amount;
      if (amount > 3) effect(s, pos, 'bonus', '+2 блока');
      delete tile.cutNow;
      note(s, `${c.name} вырезает каменные блоки (+${amount}).`, 'construction');
    } else if (job === 'makeGear') {
      const item = equipment[task.gear];
      for (const [material, amount] of Object.entries(item.cost)) spendStock(s, material, amount);
      addPile(s, c.pos, gearKey(task.gear), 1);
      effect(s, pos, 'hammer', item.name);
      if (s.research?.active && has(c, 'studiedHands')) {
        addResearchProgress(s, c, pos, s.research.active, 3);
        effect(s, pos, 'bonus', 'Чертёж с верстака · +3 к исследованию');
      }
      note(s, c.name + ' заканчивает снаряжение. ' + item.name + ' ждёт у верстака.', 'construction');
    } else if (job === 'wood') {
      const bonus = Number(has(c, 'grain')) + (proc(s, c, 'timberCache', .35) ? 3 : 0);
      const coppice = has(c, 'coppice');
      changeTile(s, pos, 'stump'); tile.regrow = s.tick + (tile.biome === 'birch' ? 90 : 140) / (coppice ? 2 : 1);
      let stocked = 0;
      if (proc(s, c, 'logStacker', .25)) {
        const storage = storagePlan(s, c, paths(s, c.pos));
        const near = !storage.camp ? neighbors(pos).find(cell => storage.cells.includes(cell) && storage.available(cell, 'wood') > 0) : undefined;
        if (near !== undefined) {
          stocked = Math.min(4, storage.available(near, 'wood'));
          storeCargo(s, near, 'wood', stocked);
          effect(s, near, 'delivery', 'Укладка хлыстов · +' + stocked);
        }
      }
      addPile(s, pos, 'wood', 5 + bonus - stocked);
      effect(s, pos, bonus ? 'bonus' : 'wood', bonus ? '+' + (5 + bonus) + ' древесины' : null,
        undefined, c.id, { axe: true, strike: activity.strike });
      finishPlantOrder(s, pos);
      if (coppice && !tile.order) effect(s, pos, 'harvest', 'Лесная поросль!', undefined, c.id, { axe: true, strike: activity.strike });
      if (c.energy >= 16 && has(c, 'timberRelay')) {
        const next = neighbors(pos).find(cell => s.tiles[cell].type === 'tree' && s.tiles[cell].order === 'wood' &&
          !campCrew(s).some(person => person !== c && person.task?.job === 'wood' && person.task.pos === cell));
        const path = next === undefined ? null : findPath(s, c.pos, next, true);
        if (path) {
          c.task = { job: 'wood', pos: next, path, work: 2, relayFirst: true };
          effect(s, next, 'wood', 'От ствола к стволу!', undefined, c.id, { axe: true, strike: activity.strike });
        }
      }
    } else if (job === 'clearPlants') {
      if (tile.type === 'wildHerbs' && !(s.tick < tile.ready)) addPile(s, pos, 'meds', 2);
      if (berriesReady(s, tile)) addPile(s, pos, 'berries', 3);
      if (tile.variant === 5) tile.variant = 0;
      delete tile.bareUntil; delete tile.ready;
      changeTile(s, pos, 'grass');
      effect(s, pos, 'harvest', null);
      finishPlantOrder(s, pos);
    } else if (job === 'cook') {
      finishCooking(s, c, task);
    } else if (job === 'dryMeat') {
      finishDrying(s, c, task);
    } else if (job === 'butcher') {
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
        effect(s, c.pos, 'harvest', 'Коптильный нож · +' + dried + ' сушёного мяса');
      }
      effect(s, pos, 'harvest', '+' + (amount - dried) + ' ' + haulLabels[key]);
      if (extra) effect(s, pos, 'bonus', 'Чистая разделка!');
    } else if (resource) {
      if (resource.stock) {
        const bonus = proc(s, c, 'richSeam', .35) ? 3 : 0;
        const masonry = resource.stock === 'stone' && has(c, 'cutBlock');
        const metal = { copperOre: 'copper', ironOre: 'iron' }[resource.stock];
        const sample = metal && has(c, 'smeltingSamples') && buildings(s, 'smelter') > 0;
        const amount = resource.amount + bonus - (masonry || sample ? 2 : 0);
        extract(s, pos, resource, amount);
        if (masonry || sample) {
          addPile(s, pos, masonry ? 'blocks' : metal, masonry ? 2 : 1);
          effect(s, pos, 'harvest', masonry ? 'Камень по мерке · +2 блока' : 'Пробный слиток!');
        }
        if ((resource.stock === 'copperOre' || resource.stock === 'ironOre') && proc(s, c, 'oreSifter', .30)) {
          addPile(s, pos, 'stone', 2);
          effect(s, pos, 'stone', 'Просеять породу · +2 камня');
        }
        if (bonus) effect(s, pos, 'bonus', 'Богатая жила! +' + bonus);
        else effect(s, pos, 'stone', null);
        const adjacent = neighbors(pos).find(near => s.tiles[near].order === job && s.tiles[near].type === resource.tile &&
          !campCrew(s).some(person => person.task?.job === job && person.task.pos === near));
        if (adjacent !== undefined && proc(s, c, 'echoPick', .30)) {
          extract(s, adjacent, resource, resource.amount);
          effect(s, adjacent, 'crit', 'Камнепад!');
        }
        note(s, `${c.name} добывает ${amount} ${materials[resource.stock][1]}.`, 'journey', 'trails');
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
        const secondCast = proc(s, c, 'secondCast', .30);
        const portions = fishYield(tile) + (secondCast ? 4 : 0);
        s.stock.food += portions;
        tile.ready = s.tick + 64;
        effect(s, pos, 'harvest', (secondCast ? 'Второй заброс · ' : 'Улов · ') + '+' + portions);
        note(s, c.name + ' приносит улов в лагерь. Пища +' + portions + '.', 'journey', 'trails');
      } else {
        s.stock.meds += 2;
        tile.ready = s.tick + 88;
      }
      if (!resource.stock) setTileOrder(s, pos);
      if (resource.log) note(s, c.name + ' ' + resource.log, 'journey', 'trails');
    } else if (job === 'sow') {
      plantCrop(s, tile, tile.type === 'field' ? fieldCrops[fieldCrop(tile)].ticks : 26);
      effect(s, pos, 'harvest', null);
    } else if (job === 'farm' || job === 'forage') {
      if (job === 'farm') {
        const doubled = proc(s, c, 'double', .35);
        const basket = Number(has(c, 'basket'));
        const yieldLabel = harvestWithRotation(s, c, pos, cropYield(s, tile, c) * (doubled ? 2 : 1) + basket);
        effect(s, pos, 'harvest', doubled ? 'Двойной урожай!' : s.weather === 'cold' && has(c, 'frostHarvest') ? 'Тёплый ряд!' : yieldLabel);
        const adjacent = neighbors(pos).find(near => crops.includes(s.tiles[near].type) && !s.tiles[near].order &&
          cropFraction(s, s.tiles[near]) >= 1 && !s.colonists.some(person => person.task?.job === 'farm' && person.task.pos === near));
        if (adjacent !== undefined && proc(s, c, 'rowHarvest', .30)) {
          harvestWithRotation(s, c, adjacent, cropYield(s, s.tiles[adjacent], c) + basket);
          effect(s, pos, 'harvest', 'Урожайная волна!', [adjacent]);
        }
        if (tile.type === 'field' && cropNeedsSowing(tile) && proc(s, c, 'seedPocket', .30)) {
          plantCrop(s, tile, fieldCrops[fieldCrop(tile)].ticks);
          effect(s, pos, 'bonus', 'Посеяно сразу!');
        }
      } else {
        const amount = 3 + Number(c.job === 'forage') + (has(c, 'satchel') ? 2 : 0);
        addPile(s, pos, 'berries', amount);
        if (tile.order === 'forage') clearOrder(s, pos);
        const renewal = has(c, 'berryCircuit');
        tile.bareUntil = s.tick + 130 - (renewal ? DAY : 0);
        effect(s, pos, 'harvest', (renewal ? 'Ягодный обход · +' : '+') + amount + ' ягод');
      }
    } else if (job === 'herbs') {
      s.stock.meds++;
      tile.ready = s.tick + (s.weather === 'cold' ? 105 : 72);
      note(s, `${c.name} заготавливает лекарство из трав.`, 'good');
    } else if (job === 'build') {
      const order = tile.order;
      const cells = buildingCells(s, pos);
      if (Object.hasOwn(footprintSizes, order) && !furniture.includes(order) && cells.length > 1) {
        const occupant = campCrew(s).find(person => cells.includes(person.pos));
        if (occupant) {
          const exits = outsideBuilding(cells);
          const path = route(paths(s, occupant.pos), occupant.pos, pos, exits);
          if (path) occupant.task = { job: 'clearSite', pos: path.at(-1), path };
          return;
        }
      }
      if (wallProject(order)) {
        // Keep a worker's way back to camp open when a wall closes a room.
        const before = paths(s, campPosition(s)), after = accessAfterWall(s, pos);
        for (const person of campCrew(s)) {
          if (before[person.pos] < 0 || (person.pos !== pos && after[person.pos] >= 0)) continue;
          const exit = route(paths(s, person.pos), person.pos, campPosition(s), false);
          if (exit) {
            if (!journeyOf(s, person)) person.task = { job: 'clearSite', pos: campPosition(s), path: exit };
            c.task = c.task.job === 'clearSite' ? c.task : null;
            return;
          }
        }
        if (campCrew(s).some(person => person.pos === pos)) { c.task = null; return; }
      }
      const restoring = Object.hasOwn(repairs, order) ? repairs[order] : null;
      if (floors.includes(order)) {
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
        }
      } else {
        if (!restoring) {
          tile.foundation ??= tile.type === 'path' ? 'path' : 'grass';
          if (replacesBarrier(order, tile.type)) {
            s.stock[material(tile.type)] += Math.floor((tile.builtCost ?? builds[tile.type].cost) / 2);
          }
          tile.builtCost = tile.delivered;
          if (tile.orderRotation === undefined) delete tile.rotation;
          else tile.rotation = tile.orderRotation;
        }
        if (tile.orderFloor && !tile.floor) { tile.floor = true; tile.floorCost = 0; }
        if (Object.hasOwn(footprintSizes, order)) placeBuildingParts(s, pos, order);
        changeTile(s, pos, restoring?.to ?? order);
        removeStockpile(s, pos);
        if (order === 'repair') rememberDeed(s, { deed: 'bridge', actor: c.id, pos });
      }
      clearOrder(s, pos);
      const scaffold = has(c, 'scaffold');
      if (wallProject(order) && (scaffold || has(c, 'joinery'))) {
        const crew = campCrew(s);
        const next = neighbors(pos).find(cell => s.tiles[cell].order === order && s.tiles[cell].buildWork === undefined &&
          !crew.some(person => person.task?.job === 'build' && person.task.pos === cell));
        if (next !== undefined) {
          const frame = project(order).time, joint = proc(s, c, 'joinery', .25);
          const progress = Math.min(frame - .5, (scaffold ? frame / 2 : 0) + Number(joint));
          if (progress) {
            s.tiles[next].buildWork = progress;
            effect(s, next, 'hammer', scaffold ? 'Общая опалубка!' : 'Сборный узел!');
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
        effect(s, pos, 'bonus', 'Первый сухой угол!', crew.map(person => person.pos));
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
      const hospital = task.hospital && tile.type === 'hospitalBed' && indoorTiles(s)[pos];
      const clinic = hospital || (task.rendezvous ? task.clinic : buildings(s, 'infirmary') > 0);
      patient.sick = Math.max(0, patient.sick - (c.job === 'heal' || clinic ? 64 : 44));
      patient.hp = clamp(patient.hp + 15 + (hospital ? 12 : clinic ? 6 : 0) + (has(c, 'herbal') ? 16 : 0));
      if (has(c, 'recoveryCare') && indoorTiles(s)[patient.pos]) recoveryCare(s, c, patient);
      if (patient !== c && patient.task?.healer === c.id) patient.task = null;
      changeBond(s, c, patient, 2);
      shareMedicine(s, c, patient, pos);
      note(s, `${patient.name} получает лекарство.`, 'good', 'people');
    }
    const xp = job === 'build' ? (modular.includes(task.project) || task.project === 'dismantle' ? 1 : 3) :
      job === 'heal' || job === 'tame' ? 3 : 2;
    if (job !== 'sow') award(s, c, craft, xp);
    if (c.task === task) c.task = null;
  }
  const ferryParcels = { join: { jerky: 8, meds: 1 }, food: { jerky: 12 }, medicine: { meds: 2 } };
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
    return { joined, credit, wood, shipment, next, reason, parcels: ferryParcels };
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
    note(s, (first ? 'Лагерь даёт Марфе древесину для ремонта причала.' : terms.credit ?
      'Марфа возвращает долг лагерю после нападения.' : 'Марфа принимает заказ на переправе.') +
      ' Через сутки ждут ' + T.supplies(goods) + '.', 'story', 'trails');
    return true;
  }
  function deliverFerryParcel(s) {
    const ferry = s.ferry, shipment = ferry?.shipment;
    if (!shipment || shipment.due > s.tick || s.threats.active || !campCrew(s).length) return;
    const pos = campGround(s);
    for (const [key, count] of Object.entries(shipment.goods)) addPile(s, pos, key, count, true);
    delete ferry.shipment;
    ferry.nextAt = s.tick + DAY * 3;
    note(s, 'Посылка с переправы у лагеря · ' + T.supplies(shipment.goods) + '. Нужна переноска.', 'good', 'trails');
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
    const origin = passable(s.tiles[site]) ? site : neighbors(site).find(cell => passable(s.tiles[cell])) ?? campGround(s);
    const person = colonist(s.seed, kind === 'ridge' ? 951 : 952, origin);
    return { ...person, name, origin, faction: group?.id };
  }
  function walkVisitor(s, courier, destination, trip = courier) {
    courier.from = courier.pos;
    if (destination === undefined) { trip.blocked = true; return false; }
    if (courier.pos === destination) return true;
    if (trip.destination !== destination || !passable(s.tiles[trip.path?.[0]])) {
      trip.destination = destination;
      const triesAgain = !trip.blocked || s.tick % 4 === 0;
      if (!triesAgain) return false;
      trip.path = findPath(s, courier.pos, destination);
      trip.blocked = !trip.path;
    }
    if (!trip.path?.length) return false;
    courier.pos = trip.path.shift();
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
      note(s, name + ' ждёт обещанные припасы на дорожной станции.', 'story', 'trails');
    } else {
      (station.contacts ??= {})[kind] = 'declined';
      nextStationOffer(s, station, kind, DAY * 2);
      note(s, name + ' ищет припасы в другом лагере.', 'story', 'trails');
    }
    return true;
  }
  function updateStation(s) {
    const station = s.roadStation, promise = station?.promise;
    if (!station || !living(s).length) return;
    const returning = station.returning;
    if (s.threats.active) {
      for (const courier of stationTravelers(s)) courier.from = courier.pos;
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
      note(s, status.contract.name + ' ушёл с дорожной станции без обещанных припасов.', 'bad', 'trails');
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
    note(s, 'Дорожная станция передала припасы. ' + status.contract.name + ' продолжает путь.', 'good', 'trails');
    const { ridge, quarry } = station.receipts;
    if (station.completedAt === undefined && ridge && quarry && ridge + quarry >= stationTarget && station.winterDelivery !== undefined) {
      station.completedAt = s.tick;
      note(s, 'Соседи рассчитывают на дорожную станцию и зимой. Путь через долину открыт.', 'good', 'trails');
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
        note(s, actor.name + ' передаёт опыт первой помощи. ' + patient.name + ' помогает разобрать спасение.', 'good', 'people');
      } else {
        for (const person of [actor, patient]) {
          person.energy = clamp(person.energy + 14);
          person.mood = clamp(person.mood + 6);
        }
        changeBond(s, actor, patient, 4);
        note(s, patient.name + ' благодарит за спасение. ' + actor.name + ' остаётся поговорить после смены.', 'good', 'people');
      }
    } else if (choice === 0) {
      award(s, actor, 'build', 4);
      actor.energy = clamp(actor.energy - 6);
      addPile(s, data.pos, 'grain', 4, true);
      note(s, actor.name + ' проводит обоз по открытой переправе. У мостков оставили зерно.', 'good', 'trails');
    } else {
      for (const person of campCrew(s)) person.mood = clamp(person.mood + 6);
      note(s, 'Поселенцы устраивают передышку у переправы. ' + actor.name + ' показывает, как восстановили мостки.', 'good', 'people');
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
      traveler: !clock.visitorSeen && visitors.length ? shortOnFood ? 2 : 6 : 0,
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
        `${patient.name} заболевает болотной лихорадкой.`, 'bad', 'people');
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
        'Ей нужны доски для причала. За помощь Марфа привезёт первую посылку и откроет обмен с лагерем.', options: [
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
        if (s.colonists.some(c => c.id === data.visitor)) return false;
        s.colonists.push(colonist(s.seed, data.visitor, campGround(s)));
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
    return !person.dead && !person.casualty && !person.drafted && !person.defense &&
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
      const approaches = neighbors(fire.pos).filter(pos => !unsafe.has(pos) && passable(s.tiles[pos]));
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
      const next = delay ? { ...fire, work: progress, spreadAt: fire.spreadAt + 3 } : { ...fire, work: progress };
      s.fires = s.fires.map(entry => entry === fire ? next : entry);
      if (delay) effect(s, fire.pos, 'irrigate', 'Мокрая полоса!');
      return;
    }
    const next = has(person, 'waterRelay') && s.fires.find(entry => distance(entry.pos, fire.pos) === 1);
    s.fires = s.fires.filter(entry => entry !== fire && entry !== next);
    person.task = null;
    award(s, person, 'firefight', next ? 9 : 7);
    effect(s, fire.pos, 'irrigate', bucket ? 'Один ковш!' : null);
    if (next) effect(s, next.pos, 'irrigate', 'Цепочка вёдер!');
    note(s, `${person.name} завершает тушение пожара.`, 'good');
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
      changeTile(s, pos, tile.foundation ?? 'grass');
      tile.variant = 0;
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
    note(s, 'Молния вызвала пожар! Откройте сводку погоды, чтобы найти огонь.', 'bad');
  }
  function updateFires(s) {
    if (s.fires?.length) {
      const spreading = [];
      const surviving = s.fires.filter(fire => {
        if (!fireFuel(s.tiles[fire.pos])) return false;
        if (s.tick >= fire.until) {
          burnTile(s, fire.pos);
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
    if (s.weather === 'storm' && [12, 32].includes(s.tick % DAY)) strikeLightning(s);
  }
  function autoEvent(s) {
    const accept = s.event === 'cache' || s.event === 'flood' || s.event === 'gale' ||
      (s.event === 'traveler' && foodOutlook(s).foodDays >= 1.5) ||
      (s.event === 'merchant' && s.stock.meds < 2 && s.stock.wood >= 16) ||
      (s.event === 'journey' && s.trails.active?.site === 'ridge');
    return accept ? chooseEvent(s, 0) || chooseEvent(s, 1) : chooseEvent(s, 1) || chooseEvent(s, 0);
  }
  function autoBuild(s, sites, type, rotation) {
    const pos = sites.find(cell => !s.tiles[cell].stockpile && bareGround(s.tiles[cell]) && canPlace(s, cell, type, rotation));
    return pos !== undefined && queuePlacement(s, [pos], type, rotation) > 0;
  }
  function autoRoom(s, sites, pending) {
    const roomCost = 13 * builds.wall.cost + builds.door.cost;
    if (pending('wall') || pending('door') || s.stock.wood < roomCost) return;
    for (const anchor of sites) {
      const col = anchor % W, row = Math.floor(anchor / W);
      if (col + 4 >= W || row + 3 >= H) continue;
      const rim = [], floor = [], door = anchor + 2 + 3 * W;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 5; dx++) {
        const pos = anchor + dx + dy * W;
        if (pos === door) continue;
        (dy === 0 || dy === 3 || dx === 0 || dx === 4 ? rim : floor).push(pos);
      }
      const footprint = [...rim, ...floor, door];
      if (footprint.filter(pos => plantBlocksBuilding(s.tiles[pos])).length > 4 || !footprint.every(pos => {
        const tile = s.tiles[pos];
        return (bareGround(tile) || plantBlocksBuilding(tile)) && tile.type !== 'path' && !tile.order && !tile.stockpile && !linkedPart(tile);
      })) continue;
      if (!canPlace(s, door, 'door', 0) || rim.some(pos => !canPlace(s, pos, 'wall'))) continue;
      if (!placementCells(s, [door], 'door', 0).length || placementCells(s, rim, 'wall').length !== rim.length) continue;
      queuePlacement(s, [door], 'door', 0);
      queuePlacement(s, rim, 'wall');
      queuePlacement(s, floor, 'clearArea');
      return;
    }
  }
  function autoShelter(s, report, sites, pending) {
    if (report.beds + report.bedsQueued >= report.occupied) return;
    const damaged = [...tilePositions(s, 'damagedHut')].find(pos => !s.tiles[pos].order);
    if (damaged !== undefined && queuePlacement(s, [damaged], 'mend')) return;
    const rooms = indoorTiles(s);
    for (const turn of [0, 1]) {
      const indoorSites = sites.filter(pos => rooms[pos] && buildingFootprint(pos, 'sleepSpot', turn).every(cell => rooms[cell]));
      if (autoBuild(s, indoorSites, 'sleepSpot', turn)) return;
    }
    autoRoom(s, sites.filter(pos => !rooms[pos]), pending);
  }
  function autoCamp(s, meta) {
    if (s.offers.length) pick(s, s.offers[0].cards[0]);
    if (!s.endlessBot && s.signal && signalStatus(s).arrived && evacuate(s, meta)) return;
    if (s.tick % 8 !== 1) return;
    const crew = campCrew(s);
    if (!crew.length) return;
    if (!s.threats.active) for (const person of crew) if (person.drafted) setDraft(s, person.id, false);
    const workers = crew.filter(person => !person.casualty && !person.drafted);
    for (const job of ['build', 'farm', 'wood', 'haul', 'forage']) {
      if (!workers.length || workers.some(person => workPriority(person, job))) continue;
      const person = workers.find(person => person.job === job) ?? workers[0];
      setWorkPriority(s, person.id, job, 2);
    }
    const radius = s.endlessBot ? Math.min(W + H, 16 + Math.floor(day(s) / 2)) : 14;
    const nearby = localDistances(s, campGround(s), radius, true);
    const sites = [...nearby.keys()].filter(pos => !crew.some(person => person.pos === pos));
    const ordered = [...orderedPositions(s)];
    const pending = type => ordered.some(pos => s.tiles[pos].order === type || blueprint(s.tiles[pos]) === type);
    const builtOrQueued = type => buildings(s, type) || pending(type);
    const report = settlementReport(s);
    const storageNeed = (s.endlessBot ? Math.max(4, crew.length * 2) : 3) - report.storage;
    if (storageNeed > 0) queuePlacement(s, sites.filter(pos => !s.tiles[pos].stockpile && !s.tiles[pos].order &&
      bareGround(s.tiles[pos]) && s.tiles[pos].type !== 'path').slice(0, storageNeed + 1), 'stockpile');
    const goalFields = report.foodDays < 1.5 ? crew.length * 2 + 2 : crew.length + 3;
    const needFields = goalFields - report.fields;
    if (needFields > 0) {
      const fields = sites.filter(pos => canPlace(s, pos, 'field') && bareGround(s.tiles[pos]) && !s.tiles[pos].order);
      queuePlacement(s, fields.slice(0, needFields), 'field');
    }
    if (report.foodDays < 1.5) {
      const { berry, loose } = foodRecovery(s);
      if (loose) prioritizePile(s, loose.pos, loose.key);
      if (berry !== undefined && !pending('forage')) queuePlacement(s, [berry], 'berryArea');
      if (!pending('fish') && !guardingThreat(s)) {
        const water = [...new Set([...nearby.keys()].flatMap(neighbors))].filter(pos =>
          fishingWater(s.tiles[pos]) && !s.tiles[pos].order && !(s.tick < s.tiles[pos].ready));
        if (water.length) {
          const fish = placementCells(s, water, 'fish')[0];
          if (fish !== undefined) setTileOrder(s, fish, 'fish');
        }
      }
      if (report.foodDays < .65 && !loose && berry === undefined) setRations(s, 'light');
    } else if (report.foodDays >= 1.8 && s.rations === 'light') setRations(s, 'full');
    if (s.stock.wood < 32) {
      const timber = s.piles.find(item => item.key === 'wood' && !item.urgent && nearby.has(item.pos));
      if (timber) prioritizePile(s, timber.pos, 'wood');
    }
    const woodJobs = ordered.filter(pos => s.tiles[pos].order === 'wood').length;
    if (s.stock.wood < 52 && woodJobs < 5) {
      const lumber = s.stock.wood < 28 ? [...localDistances(s, campGround(s), 23, true).keys()] : sites;
      const trees = [...new Set(lumber.flatMap(neighbors))].filter(pos => s.tiles[pos].type === 'tree' && !s.tiles[pos].order);
      queuePlacement(s, trees.slice(0, 7 - woodJobs), 'chopArea');
    }
    for (const person of crew) if (person.casualty && !person.casualty.urgent) prioritizeRescue(s, person.id);
    if (report.beds < Math.min(crew.length, 3) || (!hasLens(s) && s.stock.wood >= 48)) {
      autoShelter(s, report, sites, pending);
    }
    if (report.foodDays >= 1.5 && s.stock.wood >= 30 && !builtOrQueued('kitchen')) autoBuild(s, sites, 'kitchen');
    if (s.stock.meds < 2 && s.stock.wood >= 12 && !report.herbBeds) autoBuild(s, sites, 'herbs');
    if (s.endlessBot) {
      if (!s.threats.active && s.valley) {
        for (const prisoner of [...s.valley.prisoners]) {
          if (prisoner.status === 'down') prisonerAction(s, prisoner.person.id, 'capture');
          else if (report.foodDays >= 1.1) prisonerAction(s, prisoner.person.id, 'recruit');
        }
        if (report.foodDays >= 2.3) {
          const ally = knownFactions(s).find(group => group.stance === 'allied' && group.members.length >= 2);
          if (ally && report.beds > crew.length) factionAction(s, ally.id, 'recruit');
          const neighbor = knownFactions(s).find(group => group.stance === 'neutral' && s.tick >= (group.nextContact ?? 0));
          if (neighbor) factionAction(s, neighbor.id, neighbor.reputation >= 45 ? 'ally' : 'gift');
        }
        if (report.foodDays >= 1.8 && s.tick >= Math.max(DAY * 5, s.nextArrival ?? 0) && campCrew(s).length < report.beds &&
            addFactionSettler(s, colonist(s.seed, s.valley.nextId, campGround(s)))) {
          s.valley.nextId++;
          s.nextArrival = s.tick + DAY * 6;
        }
      }
      if (report.beds < crew.length + 1 && s.stock.wood >= 15 && !pending('bed') && !pending('sleepSpot')) {
        const indoors = indoorTiles(s);
        autoBuild(s, sites.filter(pos => indoors[pos]), 'bed') || autoRoom(s, sites, pending);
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
    if (s.pause || s.result || s.event && (!s.autoColony || !autoEvent(s))) return false;
    workThisTick.set(s, []);
    runtime.set(s, { nav: navigationGrid(s, !largeMap), furniture: new Map(), indoors: null, sites: null });
    promoteLayerOrders(s);
    s.tick++;
    const profile = modeOf(s);
    if (s.tick % DAY === 0) {
      const today = day(s), phase = seasonDay(today);
      const forecast = scheduledWeather(profile, today);
      const localWeather = !forecast || forecast === 'storm' ? sample(s, ['clear', 'clear', 'rain', 'fog']) : forecast;
      s.weather = forecast ?? localWeather;
      if (today >= 5 && s.weather !== 'cold') spoilUnplacedFood(s);
      if (s.weather === 'cold') note(s, 'Холодная ночь. Укрытия особенно важны.', 'bad');
      if (phase === WINTER_DAYS + 1) note(s, 'Наступила оттепель. Лагерь может остаться в долине.', 'good');
    }
    if (s.autoColony) autoCamp(s, meta);
    if (s.result) { runtime.delete(s); return true; }
    updateFires(s);
    s.cropClock = (s.cropClock ?? 0) + growthRate(s);
    irrigate(s);
    const group = campCrew(s);
    ageCargo(s, group);
    for (const pos of [...tilePositions(s, 'stump')]) {
      const tile = s.tiles[pos];
      if (!tile.order && !linkedPart(tile) && tile.regrow <= s.tick &&
          !group.some(c => c.pos === pos)) changeTile(s, pos, 'tree');
    }
    applyChallenges(s, group);
    moveAnimals(s);
    moveThreats(s, group);
    scheduleFoodHunt(s);
    const hostiles = activeAnimals(s).filter(activeHostile);
    const cold = frostHours(s);
    const climate = cold ? roomClimate(s) : null;
    const shelter = shelterHours(s) ? climate?.indoors ?? indoorTiles(s) : null;
    const hasRoof = shelter?.includes(true);
    const hutBeds = shelter || s.tick % DAY >= 37 ? legacyBeds(s) : 0;
    const roof = s.tick % DAY >= 37 ? climate?.indoors ?? indoorTiles(s) : null;
    const skipped = [];
    const rationedMeal = s.rations === 'light' && s.tick % DAY === 16;
    const mealtime = s.tick % 16 === 0 || (s.weather === 'cold' && s.tick % DAY === 40);
    const warmMeal = mealtime && !rationedMeal && shelteredDining(s);
    assignRescues(s, group);
    dispatchGuardPlan(s);
    routeCivilians(s, group);
    assignFirefighters(s, group);
    for (const c of group) {
      c.from = c.pos;
      delete c.stepVia;
    }
    for (const [i, c] of group.entries()) {
      if (c.casualty) {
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
      const ate = urgentMeal && eatAvailableRation(s, c, warmMeal, true);
      if (ate && c.task?.job === 'eat') c.task = null;
      if (urgentMeal && !ate) beginMeal(s, c, true);
      if (rationedMeal && !ate) {
        c.hunger = clamp(c.hunger + 12);
        c.mood = clamp(c.mood - 8);
      } else if (mealtime && !ate && c.task?.job !== 'eat' && !beginMeal(s, c) && !eatAvailableRation(s, c, warmMeal)) {
        c.hunger = clamp(c.hunger + (c.trait === 'composed' ? 22 : 27));
        skipped.push(c.name);
      }
      const oldHut = legacyShelter(s, c, i, hutBeds);
      const exposed = roof && !roof[c.pos] && !oldHut;
      const { friend, tension, company } = nearbyBonds(s, c, group.filter(other => !other.dead));
      const companyMood = (c.trait === 'social' && company ? .17 : 0) + (friend ? .16 : 0) - (tension ? .2 : 0);
      c.mood = clamp(c.mood + .17 + companyMood + rank(c, 'resolve') * .06 - c.hunger / 125 - (c.sick ? .24 : 0) -
        (exposed ? .55 : 0) - (rainy(s) && c.trait !== 'calm' ? .13 : 0));
      if (c.sick) c.sick--;
      const room = cold ? shelterAt(s, c.pos, climate) : null;
      const exposure = cold ? profile.chill * exposureRate[oldHut && room === 'outside' ? 'covered' : room] *
        (has(c, 'linings') ? .6 : 1) : 0;
      const atRest = c.task?.job === 'convalesce' && c.task.pos === c.pos && !c.task.path.length;
      const protectedRest = atRest && (climate?.indoors ?? indoorTiles(s))[c.pos];
      const bedRest = atRest ? protectedRest ? (s.tiles[c.pos].type === 'hospitalBed' ? .9 : .54) : .14 : 0;
      const hungerLoss = c.hunger >= 48 ? .76 + (c.hunger - 48) * .017 : 0;
      const recovery = c.sick ? (c.trait === 'careful' ? -.29 : -.52) - (c.ailment === 'frost' ? .24 : 0) : .29;
      c.hp = clamp(c.hp + recovery + bedRest - exposure - hungerLoss);
      if (c.hp <= 0 || c.fatalAttack?.tick === s.tick) {
        c.hp = 0;
        const causes = [];
        if (hungerLoss) causes.push('hunger');
        if (exposure) causes.push('cold');
        if (recovery < 0) causes.push(c.ailment ?? 'illness');
        dieSettler(s, c, group, causes);
      }
      else if (journeyOf(s, c)) walkToTrail(s, c, journeyOf(s, c));
      else if (!defendAgainstHostiles(s, c, hostiles)) {
        updateRecovery(s, c);
        if (hasRoof && !oldHut) seekShelter(s, c, shelter);
        work(s, c, friend);
      }
      if (c.pos !== c.from) {
        c.facing = settlerFacing(c);
        c.lastMovedAt = s.tick;
      }
    }
    separateStandingPeople(s);
    resolveThreat(s);
    deliverFerryParcel(s);
    updateStation(s);
    updateDoors(s, group);
    if (skipped.length) {
      const warning = 'Без трапезы остались: ' + skipped.join(', ') + '.';
      if (!s.log.some(entry => entry.tick > s.tick - DAY && entry.text === warning)) note(s, warning, 'bad');
    }
    if (s.tick % DAY === 35) updateBonds(s, campCrew(s));
    const traveling = !!s.trails?.active;
    updateJourney(s);
    if (traveling && !s.trails.active) separateStandingPeople(s);
    for (const person of group) recordSettlerMotion(s, person);
    updateSettlement(s);
    vision(s);
    advanceFactions(s);
    if (!living(s).length) finish(s, meta, false);
    else {
      if (s.tick === s.signal?.due) note(s, 'Помощь прибыла. Эвакуироваться можно через меню экспедиции.', 'good');
      rollIncident(s, traveling);
    }
    if (s.autoColony && s.event && !s.result) autoEvent(s);
    runtime.delete(s);
    return true;
  }
  function finish(s, meta, won = false, abandoned = false) {
    return finishWithEnding(s, meta, won ? 'rescue' : abandoned ? 'retreat' : 'lost');
  }
  function finishWithEnding(s, meta, ending) {
    if (s.result) return false;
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
    traits, perks, perkRarityWeights, unlocks, builds, weather, ailments, focusLabels, fireAt, fireStatus, prioritizeFire, setAutoColony,
    emptyMeta, create, advance, pick, chooseEvent, describeStory, describeIncident, bond, bondLabel, setOrder, unlock, finish, day, living, shelters, xpTarget,
    settlerDeath, deathReason, healthAlerts, healthAlertLabels,
    prepareTrails, campCrew, away, journeyOf, journeyQuote, sendJourney, recallJourney, describeJourney, ferryStatus, sendFerryParcel,
    buildings, protectedFood, roofedFood, floodLoss, hasLens, buildRestriction, buildingSupply, constructionQueue, signalStatus, lightSignal, evacuate,
    settlementStatus, startSettlement, settle, stationEnabled, stationStatus, stationWarehouses, stationTravelers, assignStation, answerStation, finishStation,
    campReadiness, foodRecovery,
    modes, modeOf, endings, codeFor, seedFromCode, mapFromCode, gameTimeScale, tickDuration, tempoDefaults, tempo, setTempo, strikeInterval,
    project, settlementReport, foodOutlook, campSuggestion, rations, setRations,
    modular, enclosedTiles, indoorTiles, indoorBeds, indoorFurniture, shelterAt, canPlace, removable, legacyBuildings, assignedBed, bedOwner, setBedOwner,
    footprintSizes, buildingFootprint, buildingAnchor, buildingCells, buildRotation, productionCell,
    canReinstall, reinstallCells, queueReinstall, cancelReinstall,
    kitchenFootprint, kitchenAnchor: buildingAnchor, kitchenCells: buildingCells,
    plantJob, berryBush, berriesReady, berryStock, crops, fieldCrops, fieldCrop, plantedCrop, setFieldCrop, fieldDirectory, cropStock,
    cropStage, cropStatus, cisternStatus,
    technologies, researchByBuild, researchStatus, setResearch, driedStock, driedReserve,
    expandSave, landmarks, mapSites, landmarkPosition, gathering, fishingStatus, materials, material, blueprint, prioritizeOrder, placementCells, queuePlacement,
    vision, exploredCell, prepareFactions, knownFactions, factionRelation, factionBonds, factionTrade, factionAction, prisonerAction,
    buildLayer, layerOrders, cancelLayerOrder,
    walls, entrances, floors, furniture, rotatableBuilds, heatedBeds, setDoorHold, doorAmount, settlerStride, settlerPoint, settlerMotion,
    recipes, smeltable, setSmelt, setCut, equipment, equipmentItems, setEquipmentOrder, unequip, gearStatus, gearBenchPlanned,
    tactics, tacticalStatus, tacticalTargets, orderTactic,
    species, activeAnimals, domesticated, penInfo, livestockFeeding, milkStock, animalName, animalRestriction, orderAnimal,
    setFoodHunt, foodHuntStatus,
    tameCost, milkAmount, takeEffects, workActivity, landingPlan, pioneerKits, haulLabels, prioritizePile, cargoCondition, stockpileFilters, stockpileCells, setStockpileRules,
    renameStockpile, stockpileDirectory,
    zoneAt, zoneCells, inZone, zoneEditCells, editZone,
    animalHP, animalBehavior, activeHostile, threatStatus, meats, meatStock, mealPolicies, kitchenMealTarget, setMealPolicy,
    accessibleDeposits, distance, findPath: (s, start, goal, adjacent) => findPath(s, start, goal, adjacent, undefined, true),
    assignPatrol, recallPatrol, setDraft, orderMove, orderMoveGroup, orderAttack, fieldCommands, orderFieldWork, passable,
    availableGuards, orderGuard, releaseGuard: recallGuardLine, guardStatus, slingCells,
    guardPlanPosts, guardPlanEntry, guardPostRestriction, setGuardPost, removeGuardPost, recallGuardPost,
    raidShelterStatus, raidShelterRestriction, setRaidShelter,
    setGuardPlanAuto, deployGuardPlan, plannedSlingCells,
    recoveryNeeded, isRecovering, canRecover, setRecovery, casualtyStatus, prioritizeRescue,
    stackAt, stackLimit, mealCount, carcasses, carcassCount, isBody, bodyKey, bodyOwner, bodyLocation, setBodyOrder, hasOpenGrave, cargoLabel };
});
