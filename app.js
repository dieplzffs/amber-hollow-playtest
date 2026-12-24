(() => {
  'use strict';
  const Sim = Colony, A = ColonyArt, T = ColonyTrail;
  const $ = id => document.getElementById(id);
  // The optional late-game sample may share an origin with a regular game.
  const citySample = $('offline-city');
  const key = citySample ? 'amber-hollow-city-v1' : 'amber-hollow-v1';
  const speedOptions = Sim.speedOptions;
  const nativeSave = window.webkit?.messageHandlers?.colonySave;
  let net;
  let browserSave = null, saveConflict = false;
  let saveRequest = 0;
  let timing = null;
  let stored;
  try { browserSave = localStorage.getItem(key); } catch (_) { /* Storage can be unavailable in file previews. */ }
  try { stored = JSON.parse(window.colonyNativeSave || browserSave || citySample?.textContent || null); } catch (_) { stored = null; }
  const meta = stored?.meta ?? Sim.emptyMeta();
  const graphicsModes = {
    story: { atlas: 'story', name: 'Сказка', detail: 'Цветущие луга, резное дерево и свет фонарей' },
    pixel: { atlas: 'valley', name: 'Долина', detail: 'Солнечная зелень и тёплые цвета' },
    ink: { atlas: 'twilight', name: 'Тушь', detail: 'Прохладная палитра и мягкие тени' }
  };
  const atlas = () => graphicsModes[settings.graphics].atlas;
  const settings = { sound: !!stored?.settings?.sound, music: stored?.settings?.music ?? true,
    lighting: stored?.settings?.lighting !== false,
    ambientMotion: typeof stored?.settings?.ambientMotion === 'boolean' ? stored.settings.ambientMotion : undefined,
    graphics: Object.hasOwn(graphicsModes, stored?.settings?.graphics) ? stored.settings.graphics : 'story' };
  const tempoLabels = { move: 'Перемещение', combat: 'Атака', wood: 'Рубка', build: 'Стройка',
    mine: 'Добыча', farm: 'Посев и жатва', forage: 'Сбор', haul: 'Переноска', cook: 'Готовка',
    craft: 'Ремесло', heal: 'Лечение', hunt: 'Охота', firefight: 'Тушение пожаров', research: 'Исследования' };
  const outfitKey = c => [state.weather, c.job, c.gear, c.apparel?.head?.kind, c.apparel?.torso?.kind,
    c.apparel?.legs?.kind, ColonyIllustration.expression(c)].join('/');
  const kitLabel = c => Object.keys(C.equipmentSlots).map(slot => C.equipment[C.equipped(c, slot)]?.name).filter(Boolean).join(' · ');
  const portraitFor = (c, team = state.color) => {
    const portrait = A.portrait(c, atlas(), state.weather, team);
    portrait.dataset.settler = c.id;
    portrait.dataset.weather = state.weather;
    portrait.dataset.outfit = outfitKey(c);
    return portrait;
  };
  const audio = window.ColonySound?.create(settings.sound, settings.music);
  const loadedState = stored?.state?.version === 1 ? Sim.unpackState(stored.state) : null;
  const Tutorial = window.ColonyTutorial;
  let guide = Tutorial.restore(loadedState && stored.tutorial);
  let state = loadedState ?? Sim.create(randomSeed(), meta, { scenario: 'pioneers' });
  let C = Sim.forMap(state.mapVersion);
  state.visionEnabled ??= true;
  A.setMap(C);
  const previousResult = state.result;
  C.expandSave(state);
  if (!state.autoColony) state.focus = 'balanced';
  // Neighbouring camps reference the route list, missing from older saves.
  C.prepareTrails(state);
  C.prepareFactions(state);
  // Old saves may have idle residents held indefinitely by the removed mode.
  for (const seat of C.colonies(state)) for (const person of seat.colonists) delete person.drafted;
  if (state.autoColony) state.endlessBot ??= true;
  for (const [kind, value] of Object.entries(stored?.settings?.tempo ?? {})) C.setTempo(state, kind, value);
  const tempoOverrides = state.tempo ??= {};
  state.pause = true;
  const previousSpeed = state.speed;
  state.speed = previousSpeed >= 6 ? 6 : previousSpeed >= 2 ? 3 : 1;
  const canvas = $('world');
  const sheet = $('sheet'), body = $('sheet-body'), tip = $('map-tip');
  const mapActions = $('map-actions');
  const levelUpMarker = $('level-up-marker');
  const palette = $('build-palette'), draftTotal = $('draft-total');
  const game = document.querySelector('.game');
  game.dataset.graphics = settings.graphics;
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const view = { x: 0, y: 0, width: 0, height: 0, ratio: 1, scale: 1, base: 0, min: 1, follow: null };
  let overviewCamera = null;
  let selected = null, selectedAnimal = null, target = null, placing = null, buildingAt = null, panel = null, last = null, perimeter = false;
  let inspectedId = null;
  let familyFocus = null;
  let mapSelection = null, selectedCargo = null, selectedBody = null;
  let objectSelection = null, lastMapTap = null, previousMapTap = null, surfaceFocus = null;
  let showRoofs = false, showStockpiles = false;
  let showBeauty = false, overlayPin = null, beautyCache = null;
  const heldAltKeys = new Set();
  const beautyVisible = () => showBeauty || heldAltKeys.size > 0;
  let showTemperature = false, airCache = null;
  const degrees = value => String(Math.round(value)).replace('-', '−') + ' °C';
  const selectedGroup = new Set();
  const isSelected = id => selected === id || selectedGroup.has(id);
  let elapsed = 0, hasAdvanced = false, savedAt = state.tick, peopleKey = '', tipTimer;
  let drawnBlend = 1;
  const guestSlotCount = Sim.teamColors.length - 1;
  let scenario, profession, mode, seedCode, kit, colonySlots, eraProgression, report = null;
  const command = order => C.colonyCommand(state, -1, order);
  let lastLog = state.log[0], unread = 0, noticeTimer;
  let seenRequest, markedRequest;
  let healthAlerts = [];
  let routeId = null, routeGuide = null;
  let journalFilter = 'all', journalResident = null;
  let routineTrip = null;
  let workPerson = null, workBranch = null;
  let gearPerson = null, gearSlot = 'weapon';
  let updateAnimalCard = null;
  let updatePanel = null;
  let penPreview = null;
  let patrolDen = null;
  let levelUp = null, pendingLevelUp = null;
  const modalPanels = new Set(['event', 'saveConflict', 'restart', 'perk']);
  const resources = { wood: ['Древесина', 5], stone: ['Камень', -1], food: ['Пища', 6], meds: ['Лекарства', 0] };
  const skyIcon = { clear: 'sun', rain: 'rain', storm: 'storm', cold: 'snow', fog: 'fog', wind: 'wind', heat: 'heat' };
  const taskLabels = { toilet:'В уборной', clean: 'Убирает', firefight: 'Тушит пожар', build: 'Строит', install: 'Переносит предмет', capture: 'Конвоирует пленника', engage: 'Атакует цель',
    wood: 'Рубит дерево', clearPlants: 'Расчищает растения',
    research: 'Работает над исследованием', dryMeat: 'Сушит мясо',
    farm: 'Собирает урожай', sow: 'Пересевает участок', forage: 'Собирает ягоды', clearSite: 'Выходит со стройки',
    rest: 'Отдыхает', heal: 'Лечит', recover: 'Идёт на лечение', herbs: 'Собирает лечебные травы',
    mine: 'Добывает камень', mineRock: 'Добывает камень', mineCopper: 'Добывает медную руду', mineIron: 'Добывает железную руду',
    smelt: 'Плавит руду', cutStone: 'Тешет камень', makeGear: 'Изготавливает снаряжение', equip: 'Идёт за снаряжением',
    cook: 'Готовит', hunt: 'На охоте', tame: 'Приручает козу', lead: 'Ведёт козу в загон', milk: 'Доит козу',
    haul: 'Идёт за грузом', deliver: 'Несёт груз', stripBody: 'Идёт снять вещи с тела', collectBody: 'Идёт за телом', buryBody: 'Несёт тело к могиле',
    retreat: 'Возвращается в лагерь', patrol: 'В дозоре', move: 'Идёт по приказу',
    fish: 'Ловит рыбу', gather: 'Собирает дикие травы', salvage: 'Осматривает стоянку',
    springGather: 'Собирает травы у родника', millSalvage: 'Осматривает мельницу' };
  const taskLabel = task => task?.fireside!=null ? (task.path.length?'Идёт к огню':'У огня')+' · '+task.withName :
    task?.watch && task.round && task.path.length ? 'Обходит пост' :
    task?.huntReturn ? 'Возвращается с охоты' : task?.scouting ? (task.returning?'Возвращается с охоты':'Ищет дичь') :
    task?.tracking!=null ? 'Выслеживает добычу' : task?.inviting ? 'Ждёт собеседника' : task?.job === 'leisure' ? (task.returning ? 'Возвращается с разведки' :
    (task.partner !== undefined && task.path.length ? 'Идёт на встречу' : C.pastimes[task.kind]) +
    (task.withName ? ' · ' + task.withName : '')) : task?.job === 'rescue' ? (task.carrying ? 'Несёт раненого' :
      task.standby ? (task.path.length ? 'Идёт к месту ожидания' : 'Ждёт безопасного прохода') : 'Идёт за раненым') :
    task?.job === 'eat' ? (task.source !== undefined ? 'Идёт за едой' : task.ground ? 'Ест на месте' : task.eating ? 'Ест за столом' : 'Несёт еду к столу') :
    task?.job === 'butcher' ? (task.source !== undefined ? 'Идёт за тушей' : task.path.length ? 'Несёт тушу к столу' : 'Разделывает тушу') :
    task?.treat ? (task.input?.source !== undefined ? 'Идёт за угощением' : 'Несёт угощение козе') :
    task?.job === 'feed' ? (task.input?.source !== undefined ? 'Идёт за кормом' : 'Несёт корм') :
    task?.freight ? (task.job === 'haul' ? 'Идёт за сырьём для цеха' : 'Несёт сырьё к цеху') :
    task?.input?.source !== undefined ? (task.job === 'build' ? 'Идёт за материалами' : 'Идёт за продуктами') :
    task?.input && !task.input.virtual && task.path.length ? (task.job === 'build' ? 'Несёт материалы' : 'Несёт продукты') :
    task?.watch ? (task.path.length ? 'Идёт в караул' : 'В ночном карауле') :
    task?.job === 'guard' ? (task.path.length ? 'Идёт на позицию' : 'Держит позицию') :
    task?.job === 'rest' ? (task.path.length ? 'Идёт спать' : 'Спит') :
    task?.asleep ? 'Спит под крышей' :
    task?.wildlife != null ? 'Возвращается от логова' :
    task?.job === 'engage' && task.autoDefense ? (task.path.length ? 'Идёт на перехват' : 'Защищает поселение') :
    task?.job === 'hide' ? (task.path.length ? task.autoDefense ? 'Убегает от врага' : 'Идёт в убежище' : 'Пережидает тревогу') :
    task?.warmRoom !== undefined ? (task.path.length ? 'Идёт в тепло' : 'Греется в общей комнате') :
    task?.job === 'shelter' ? (task.path.length ? 'Идёт под крышу' : state.weather === 'heat' ? 'Пережидает зной' : 'Пережидает мороз') :
    task?.job === 'convalesce' ? (task.path.length ? 'Идёт отдыхать' : 'Восстанавливается') :
    task?.project === 'field' ? 'Засевает поле' :
    task?.project === 'roof' ? 'Строит крышу' :
    task?.project === 'removeRoof' ? 'Снимает крышу' :
    task?.project === 'removeFloor' ? 'Разбирает пол' :
    task?.project === 'dismantle' ? 'Разбирает постройку' :
    task?.job === 'build' && C.buildLayer(task.project) === 'floor' ? 'Укладывает пол' :
    taskLabels[task?.job] || 'Свободен';
  const shelterLabels = { outside: 'На воздухе', covered: 'Под крышей', draft: 'Сквозняк', heated: 'Обогревается', heatedDraft: 'Обогревается, но есть сквозняк' };
  const tileLabels = { tree: 'Дерево', stump: 'Пень', path: 'Тропа', grass: 'Поляна', water: 'Река',
    bridge: 'Мостки', rock: 'Камень', hut: 'Хижина', plot: 'Грядка', infirmary: 'Лазарет',
    pantry: 'Амбар', herbs: 'Аптекарская грядка', beacon: 'Сигнальная башня', wreck: 'Размытые мостки', damagedHut: 'Хижина с повреждённой крышей',
    wall: 'Деревянная стена', stoneWall: 'Каменная стена', door: 'Деревянная дверь', bed: 'Кровать',
    pond: 'Пруд', fishing: 'Рыбное место', boulder: 'Валун', ruins: 'Брошенная стоянка',
    clearedRuin: 'Разобранная стоянка', reeds: 'Камыши', wildHerbs: 'Дикие травы',
    copperVein: 'Медная жила', ironVein: 'Железная жила', oldMill: 'Старая мельница', clearedMill: 'Разобранная мельница',
    spring: 'Тёплый родник', barricade: 'Плетёный заслон' };
  const harvestButtons = {
    mine: ['Добыть камень', 'Валун даст 7 камня для кладки.'],
    mineRock: ['Добыть камень', 'Даёт 3 камня и освобождает клетку.'],
    mineCopper: ['Добыть медную руду', '6 медной руды для плавильни.'],
    mineIron: ['Добыть железную руду', '6 железной руды для плавильни.'],
    gather: ['Собрать травы', 'Из трав приготовят 2 лекарства.'],
    salvage: ['Осмотреть стоянку', '8 древесины, 6 пищи, 4 камня и 1 лекарство.'],
    millSalvage: ['Разобрать мельницу', '10 древесины, 3 камня и 2 блока.'],
    springGather: ['Собрать кресс и травы', '5 порций и 1 лекарство.']
  };
  function randomSeed(previous) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    return seed === previous ? (seed + 1) >>> 0 : seed;
  }
  function save() {
    if (saveConflict) return;
    A.invalidateTerrain();
    beautyCache = airCache = null;
    if (net?.playing) return;
    if (Object.keys(tempoOverrides).length) settings.tempo = tempoOverrides;
    else delete settings.tempo;
    if (teaching()) checkLesson();
    const data = JSON.stringify({ meta, state: Sim.packState(state), settings, tutorial:guide });
    const request = ++saveRequest;
    // The timer measures attempts. A full disk must not trigger a retry every frame.
    savedAt = state.tick;
    const finished = ok => {
      if (request !== saveRequest) return;
      $('save-error').hidden = ok;
      $('save-retry').disabled = false;
    };
    try {
      if (nativeSave) {
        // Older shells return undefined. Newer ones acknowledge the disk write.
        Promise.resolve(nativeSave.postMessage(data)).then(value => finished(value !== false), () => finished(false));
        return;
      }
      if (localStorage.getItem(key) !== browserSave) {
        $('save-error').hidden = true;
        showSaveConflict();
        return;
      }
      localStorage.setItem(key, data);
      browserSave = data;
      finished(true);
    } catch (_) { finished(false); }
  }
  $('save-dismiss').addEventListener('click', () => { $('save-error').hidden = true; });
  $('save-retry').addEventListener('click', () => {
    if (saveConflict || net?.playing) return;
    $('save-retry').disabled = true;
    save();
  });
  function showSaveConflict() {
    if (saveConflict || nativeSave) return;
    saveConflict = true;
    state.pause = true;
    audio?.suspend();
    open('saveConflict');
  }
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function action(title, description, onClick, className = '', disabled = false) {
    const button = el('button', undefined, 'action ' + className);
    button.append(el('b', title));
    if (description) button.append(el('small', description));
    button.disabled = disabled;
    button.addEventListener('click', onClick);
    return button;
  }
  function settingOption(label, selected, choose) {
    const button = action(label, '', choose, selected ? 'chosen' : '', !!state.result);
    button.setAttribute('aria-pressed', String(selected));
    return button;
  }
  const perkTiers = { 'Обычная': ['common', '◆'], 'Редкая': ['rare', '◆◆'], 'Эпическая': ['epic', '◆◆◆'] };
  const rankDescriptions = {
    pace: 'Скорость работы', focus: 'Скорость при настроении от 70',
    ease: 'Снижение усталости', rhythm: 'Шанс дополнительного приёма'
  };
  const combatRanks = {
    pace: 'Скорость атак', focus: 'Скорость атак при настроении от 70',
    ease: 'Экономия сил при атаке', rhythm: 'Шанс сократить паузу после удара на 1 такт'
  };
  const perkGearNames = { buckler:'Щит', pike:'Пика', sling:'Праща', staff:'Посох' };
  function perkText(perk, rank, choosing, link) {
    if (!perk.repeatable) {
      if (link?.ready && link.id === perk.id) {
        return link.unit === '%' ? perk.text.replace(link.base + '%',link.enhanced + '%') :
          perk.text.replace(link.base + ' хода',link.enhanced + ' ходов');
      }
      return perk.text;
    }
    const modifier = perk.id.split('.')[1];
    const percent = n => Number((100 * C.rankValue(modifier, n)).toFixed(2)).toLocaleString('ru') + '%';
    const was = choosing && rank > 1 ? percent(rank - 1) + ' → ' : '';
    const labels = perk.job === 'combat' ? combatRanks : rankDescriptions;
    return labels[modifier] + ' · ' + was + percent(rank);
  }
  function teamCombo(perk, person) {
    if (perk.id !== 'pikeVolley' && perk.id !== 'breakStride') return null;
    const partner = C.perks.find(p => p.id === (perk.id === 'pikeVolley' ? 'breakStride' : 'pikeVolley'));
    const knows = c => c.perks.includes(partner.id) && partner.gear.includes(C.weaponKind(c));
    const ally = knows(person) ? person : state.colonists.includes(person) &&
      C.campCrew(state).find(c => !c.casualty && knows(c));
    const source = ally === person ? 'Своя связка · ' : ally ? ally.name + ' · ' : 'В паре с ';
    return { ally, title:source + '«' + partner.name + '»' };
  }
  function perkCard(perk, rank, person, choose, shortcut) {
    const [tier, marks] = perkTiers[perk.rarity];
    const card = el(choose ? 'button' : 'article', undefined, 'perk-card');
    card.dataset.tier = tier;
    card.dataset.perk = perk.id;
    if (choose) {
      card.type = 'button';
      card.setAttribute('aria-keyshortcuts', String(shortcut));
      card.addEventListener('click', choose);
    }
    const copy = el('span', undefined, 'perk-copy');
    const rarity = el('span', undefined, 'perk-tier');
    const diamonds = el('span', marks, 'perk-diamonds');
    diamonds.setAttribute('aria-hidden', 'true');
    rarity.append(diamonds, el('span', perk.rarity));
    if (perk.gear) {
      const ready = perk.gear.includes(C.weaponKind(person));
      const gear = perk.gear.map(id => perkGearNames[id]).join(ready ? ' / ' : ' или ');
      card.dataset.equipped = String(ready);
      const needs = perk.gear[0] === 'pike' ? 'Нужна ' : 'Нужен ';
      rarity.append(el('span', ready ? gear : needs + gear.toLowerCase(), 'perk-gear'));
    }
    if (perk.repeatable || rank > 1) {
      const was = choose && rank > 1 ? (rank - 1) + ' → ' : '';
      rarity.append(el('span', 'Ранг ' + was + rank, 'perk-rank'));
    }
    const name = choose && perk.repeatable ? perk.name.split(' · ')[0] : perk.name;
    const description = el('span', undefined, 'perk-description');
    const link = C.perkLink(person, perk.id);
    for (const part of perkText(perk, rank, !!choose, link).split(/([+×]?\d+(?:,\d+)?%?)/)) {
      if (part) description.append(/^[+×\d]/.test(part) ? el('b', part) : part);
    }
    copy.append(rarity, el('strong', name, 'perk-name'), description);
    if (link) {
      const bonus = el('span', undefined, 'perk-link');
      const pair = '«' + link.otherName + '»';
      const gain = (link.ready ? link.base + link.unit + ' → ' : '') + link.enhanced + link.unit;
      const what = link.id === perk.id || link.name === link.otherName ? '' : link.name + ' ';
      bonus.append(el('b', link.ready ? '✦ ' : '◇ '), (link.ready ? '' : 'С картой ') + pair + ' · ' + what + gain);
      copy.append(bonus);
      card.dataset.linked = String(link.ready);
    }
    const combo = teamCombo(perk,person);
    if (combo) {
      const bonus = el('span', undefined, 'perk-link');
      bonus.append(el('b', combo.ally ? '✦ ' : '◇ '), combo.title);
      copy.append(bonus);
      card.dataset.linked = String(!!combo.ally);
      card.dataset.combo = combo.title;
    }
    const medallion = el('span', undefined, 'perk-medallion');
    medallion.append(A.perkIllustration(perk, tier));
    card.append(medallion, copy);
    if (choose) {
      const key = el('kbd', String(shortcut));
      key.setAttribute('aria-hidden','true');
      const shine = el('span', undefined, 'perk-shine');
      shine.setAttribute('aria-hidden','true');
      card.append(key, shine);
    }
    return card;
  }
  function meter(value, warning) {
    const meter = el('span', undefined, 'meter' + (warning ? ' warning' : ''));
    const bar = el('b'); bar.style.width = value + '%'; meter.append(bar);
    return meter;
  }
  function plural(n, forms) {
    return n + ' ' + forms[(n % 100 >= 11 && n % 100 <= 14) ? 2 : (n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2)];
  }
  const condition = c => c.dead ? 'Погиб' : c.casualty ? 'Не может идти' : c.sick ? C.ailments[c.ailment ?? 'fever'] : '';
  const rescuePhase = c => c.casualty ? c.casualty.stabilizedAt ?? -1 : null;
  const role = c => condition(c) || (C.journeyOf(state, c) ? 'В походе' : C.jobs[c.job]);
  const settlerNeeds = {
    stress: ['danger', 'На грани срыва'], crisis: ['danger', 'Нервный срыв'], departure: ['danger', 'Может уйти из лагеря'],
    downed: ['meds', 'Нужна помощь с переносом'], critical: ['meds', 'Тяжёлое состояние'], sick: ['meds', 'Нужна помощь'], hunger: ['food', 'Сильный голод'],
    recovery: ['moon', 'Восстанавливается'], shelter: ['snow', 'Идёт в укрытие'], shade: ['heat', 'Ищет прохладу']
  };
  function settlerNeed(c) {
    if (c.dead || C.away(state, c)) return '';
    if (c.casualty) return 'downed';
    if (c.hp < 36) return 'critical';
    if (C.departureStatus(state,c)?.warning) return 'departure';
    if (c.sick) return 'sick';
    if (c.hunger >= 48) return 'hunger';
    if (C.crisis(c.task)) return 'crisis';
    if (c.strain >= 4) return 'stress';
    if (C.isRecovering(c)) return 'recovery';
    return c.task?.job === 'shelter' && c.task.path.length ? (state.weather === 'heat' ? 'shade' : 'shelter') : '';
  }
  const healthReasonText = alert => alert?.reasons.map(reason => C.healthAlertLabels[reason] ?? 'Тяжёлое состояние').join(' · ') ?? '';
  function updateHealthAlerts(pauseOnNew = false) {
    const alerts = C.healthAlerts(state);
    const interrupted = pauseOnNew && alerts.some(alert => {
      const previous = healthAlerts.find(entry => entry.id === alert.id);
      return alert.reasons.some(reason => !previous?.reasons.includes(reason));
    });
    healthAlerts = alerts;
    const banner = $('health-alert');
    banner.hidden = !alerts.length;
    game.classList.toggle('health-warning', !!alerts.length);
    if (alerts.length) {
      const primary = alerts.find(alert => alert.reasons.includes('downed')) ?? alerts[0];
      const person = state.colonists.find(c => c.id === primary.id);
      const caption = person.name + (alerts.length > 1 ? ' · ещё ' + (alerts.length - 1) : '') + (interrupted ? ' · Автопауза' : '');
      const reasons = healthReasonText(primary);
      if ($('health-person').textContent !== caption) $('health-person').textContent = caption;
      if ($('health-reasons').textContent !== reasons) $('health-reasons').textContent = reasons;
    }
    if (interrupted) {
      state.pause = true;
      audio?.cue('warning');
    }
    return interrupted;
  }
  function journalBadge() {
    const badge = $('journal-badge');
    markedRequest = state.pledge?.accepted == null ? state.pledge?.asked : undefined;
    const pending = markedRequest != null && seenRequest !== markedRequest && !state.result;
    badge.hidden = !unread && !pending;
    badge.textContent = unread ? unread > 9 ? '9+' : unread : '?';
    badge.classList.toggle('request-badge',!unread && pending);
    badge.setAttribute('aria-label',unread ? 'Новые события · '+unread : 'Новая просьба');
  }
  function readJournal() {
    unread = 0;
    if (panel === 'journal' || panel === 'pledge') seenRequest = state.pledge?.asked;
    journalBadge();
    clearTimeout(noticeTimer);
    $('notice').hidden = true;
  }
  function updateJournal() {
    if (markedRequest !== (state.pledge?.accepted == null ? state.pledge?.asked : undefined)) {
      if (panel === 'journal' && journalFilter === 'all' && !journalResident && body.scrollTop < 10)
        seenRequest = state.pledge?.asked;
      journalBadge();
    }
    if (state.log[0] === lastLog) return;
    const end = state.log.indexOf(lastLog);
    const fresh = state.log.slice(0, end < 0 ? state.log.length : end);
    const warnings = fresh.filter(entry => entry.kind === 'bad' || entry.kind === 'journey');
    lastLog = state.log[0];
    if (panel === 'journal' && journalFilter === 'all' && !journalResident && body.scrollTop < 10) return;
    if (!warnings.length) {
      if (fresh.some(entry => entry.kind === 'construction')) audio?.cue('build');
      return;
    }
    audio?.cue(warnings[0].kind === 'journey' ? 'returned' : 'warning');
    unread += warnings.length;
    journalBadge();
    $('headline').textContent = warnings[0].text;
    $('notice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 4400);
  }
  function threatPhase(threat) {
    if (threat.phase === 'warning') return 'Атака через ' + tripHours(threat.time);
    return threat.phase === 'retreat' ? 'Отступление' : 'Атака';
  }
  function clockLabel(tick) {
    const halfHours = (tick % C.DAY + 12) % C.DAY;
    return String(Math.floor(halfHours / 2)).padStart(2, '0') + ':' + (halfHours % 2 ? '30' : '00');
  }
  const rosterFilter = $('roster-view'), rosterFold = $('roster-fold');
  const pinKey = () => (citySample ? 'amber-city-pins-' : 'amber-pins-') + state.seed + '-' + C.campPosition(state);
  let pins = new Set(), pinnedCamp;
  rosterFilter.onchange = () => { peopleKey = ''; $('people').scrollLeft = 0; hud(); };
  rosterFold.onclick = () => {
    const folded = $('roster').classList.toggle('folded');
    rosterFold.setAttribute('aria-expanded', String(!folded));
    rosterFold.setAttribute('aria-label', folded ? 'Развернуть портреты' : 'Свернуть портреты');
    peopleKey = ''; hud();
  };
  $('people').addEventListener('wheel', e => {
    if (e.deltaY && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
      e.currentTarget.scrollLeft += e.deltaY; e.preventDefault();
    }
  },{passive:false});
  function hud() {
    $('auto-colony').hidden = !state.autoColony || !!state.result;
    const hour = (state.tick % C.DAY + 12) % C.DAY;
    const meals = C.mealCount(state);
    const casualties = state.colonists.filter(c => c.casualty).length;
    const casualtyCount = $('casualty-count');
    casualtyCount.hidden = !casualties;
    if (casualtyCount.textContent !== String(casualties)) casualtyCount.textContent = casualties;
    const timeOfDay = hour >= 40 || hour < 12 ? 'night' : hour < 20 ? 'dawn' : 'day';
    audio?.update(state.weather, timeOfDay,
      state.colonists.some(c => c.defense || c.task?.swingAt !== undefined), C.seasonTransition(state));
    for (const [item, [label, low]] of Object.entries(resources)) {
      const value = $(item);
      const amount = state.stock[item] + (item === 'food' ? meals : 0);
      const title = label + ': ' + amount + (item === 'food' && meals ? ' · готовых блюд: ' + meals : '') +
        (item === 'meds' && casualties ? ' · нужен перенос: ' + casualties : '');
      if (value.textContent !== String(amount) || value.parentElement.title !== title) {
        value.textContent = amount;
        value.parentElement.title = title;
        const action = item === 'stone' ? '. Открыть запасы материалов' : item === 'food' ? '. Открыть запасы пищи' :
          item === 'meds' ? '. Открыть раненых и больных' : '';
        value.parentElement.setAttribute('aria-label', title + action);
        value.parentElement.dataset.low = amount <= low;
      }
    }
    const day = C.day(state);
    const halfHours = (state.tick % C.DAY + 12) % 48;
    $('day').textContent = 'День ' + day;
    const arrival = $('arrival');
    const landing = state.scenario === 'pioneers' && day <= 4 && !state.result ? C.landingPlan(state) : null;
    arrival.hidden = !landing || landing.done === 3;
    if (!arrival.hidden) arrival.lastElementChild.textContent = 'Первый лагерь · ' + landing.done + ' из 3';
    $('hour').textContent = clockLabel(state.tick) + ' · ' + C.weather[state.weather];
    const outdoor = degrees(C.outsideTemperature(state));
    $('outdoor-value').textContent = outdoor.replace(' °C', '°');
    $('show-temperature').title = 'На улице ' + outdoor + ' · Карта температур (U)';
    const weatherIcon = state.weather === 'clear' && (halfHours < 11 || halfHours >= 42) ? 'moon' : skyIcon[state.weather];
    if ($('mission').dataset.weather !== weatherIcon) {
      $('mission').dataset.weather = weatherIcon;
      A.icon($('mission').firstElementChild, weatherIcon);
    }
    const waitingForHelp = state.signal && state.tick < state.signal.due;
    $('mission').dataset.signal = !!waitingForHelp;
    const progress = (waitingForHelp ? state.tick - state.signal.lit : state.tick % C.DAY) / C.DAY;
    $('progress').style.width = Math.min(100, progress * 100) + '%';
    const guestClock = net?.controlsTime === false && !net.finished;
    const playLabel = guestClock ? (state.pause ? 'Пауза у хозяина' : 'Время идёт') :
      state.pause ? 'Запустить время' : 'Пауза';
    if ($('play').dataset.label !== playLabel) {
      A.icon($('play').firstElementChild, guestClock ? (state.pause ? 'pause' : 'play') : state.pause ? 'play' : 'pause');
      $('play').lastElementChild.textContent = guestClock ? (state.pause ? 'Пауза' : 'Идёт') : state.pause ? 'Пуск' : 'Пауза';
      $('play').dataset.label = playLabel;
      $('play').setAttribute('aria-label', playLabel);
    }
    $('play').disabled = $('speed').disabled = !!state.result || net?.controlsTime === false;
    $('play').title = guestClock ? 'Паузу и скорость меняет только хозяин комнаты' : '';
    $('speed').title = guestClock ? $('play').title : 'Скорости 1×, 3× и 6×';
    $('play').hidden = $('speed').hidden = !!state.result;
    $('result-summary').hidden = !state.result;
    $('speed').textContent = state.speed + '×';
    $('speed').setAttribute('aria-label', 'Скорость ' + state.speed + '×');
    $('trail-badge').hidden = !state.trails.active;
    const count = state.offers.length;
    const queue = $('perk-queue');
    queue.hidden = !count;
    game.classList.toggle('perk-ready', count > 0);
    if ($('perk-count').textContent !== String(count)) $('perk-count').textContent = count;
    const threat = C.threatStatus(state);
    const report = state.threats.report;
    const aftermath = !threat && !state.result && report && !report.seen && state.tick < state.threats.incidentsResumeAt;
    const alert = $('threat-alert');
    alert.hidden = !threat && !aftermath;
    game.classList.toggle('threatened', !alert.hidden);
    if (!alert.hidden) {
      const style = threat?.phase ?? 'report';
      if (alert.dataset.phase !== style) {
        alert.dataset.phase = style;
        A.icon(alert.firstElementChild, aftermath ? 'book' : 'danger');
      }
      const name = threat?.name ?? 'Угроза миновала';
      if ($('threat-name').textContent !== name) $('threat-name').textContent = name;
      const phase = threat ? threatPhase(threat) : 'Открыть сводку';
      if ($('threat-phase').textContent !== phase) $('threat-phase').textContent = phase;
    }
    updateJournal();
    if (pinKey() !== pinnedCamp) {
      pinnedCamp = pinKey();
      try { pins = new Set(JSON.parse(localStorage.getItem(pinnedCamp) || '[]')); } catch { pins = new Set(); }
      rosterFilter.value = 'all'; peopleKey = '';
    }
    const needs = state.colonists.map(settlerNeed);
    const signature = JSON.stringify([settings.graphics, state.weather, state.colonists.map((c, i) =>
      [c.id, c.job, role(c), taskLabel(c.task), Math.floor(c.hp), isSelected(c.id), needs[i], outfitKey(c)])]);
    if (peopleKey === signature) return;
    if ($('people').dataset.graphics !== settings.graphics || $('people').childElementCount !== state.colonists.length ||
        state.colonists.some((c, i) => $('people').children[i].dataset.person !== String(c.id))) {
      $('people').dataset.graphics = settings.graphics;
      $('people').replaceChildren(...state.colonists.map(c => {
        const button = el('button', undefined, 'person');
        const badge = el('span', undefined, 'settler-need');
        badge.setAttribute('aria-hidden', 'true');
        badge.hidden = true;
        badge.append(el('i'));
        button.append(portraitFor(c), badge, el('small',c.name), meter(c.hp, c.hp < 55 || c.sick));
        button.dataset.person = c.id;
        button.addEventListener('click', () => focusPerson(c.id, true));
        return button;
      }));
    }
    const roster = new Map(state.colonists.map(c => [String(c.id), c]));
    for (const canvas of document.querySelectorAll('canvas.portrait[data-settler]')) {
      const person = roster.get(canvas.dataset.settler);
      if (person && canvas.dataset.outfit !== outfitKey(person)) canvas.replaceWith(portraitFor(person));
    }
    const jobs = [...new Set(state.colonists.map(c => c.job))];
    if ($('roster-jobs').dataset.list !== jobs.join(',')) {
      $('roster-jobs').dataset.list = jobs.join(',');
      const value = rosterFilter.value;
      $('roster-jobs').replaceChildren(...jobs.map(job => new Option(C.jobs[job],job)));
      rosterFilter.value = jobs.includes(value) || ['all','help','care','idle','pins'].includes(value) ? value : 'all';
    }
    const filter = rosterFilter.value;
    let matches = 0, urgentCount = 0;
    state.colonists.forEach((c, i) => {
      const button = $('people').children[i];
      const label = c.name + ' · ' + role(c) + (c.dead ? '' : ' · ' + taskLabel(c.task));
      const need = needs[i];
      const urgent = ['critical','downed','crisis','sick','hunger','stress','departure'].includes(need);
      if (urgent) urgentCount++;
      const show = filter === 'all' || filter === 'pins' && pins.has(c.id) || !c.dead && (
        filter === c.job || filter === 'help' && urgent || filter === 'idle' && !c.task && !C.away(state,c) ||
        filter === 'care' && (C.isRecovering(c) || c.task?.job === 'recover'));
      button.hidden = !show;
      if (show) matches++;
      button.classList.toggle('pinned', pins.has(c.id));
      const badge = button.children[1];
      const description = need ? ' · ' + settlerNeeds[need][1] : '';
      button.title = label + description;
      button.setAttribute('aria-label', label + ' · Здоровье ' + Math.floor(c.hp) + '%' + description);
      if (badge.dataset.need !== need) {
        badge.dataset.need = need;
        badge.hidden = !need;
        if (need) {
          const icon = settlerNeeds[need][0];
          badge.firstElementChild.dataset.icon = icon;
          A.icon(badge.firstElementChild, icon);
        }
      }
      button.classList.toggle('dead', c.dead);
      button.setAttribute('aria-pressed', isSelected(c.id));
      button.lastElementChild.classList.toggle('warning', c.hp < 55 || c.sick > 0);
      button.lastElementChild.firstElementChild.style.width = c.hp + '%';
    });
    $('roster-empty').hidden = !!matches;
    $('roster-filter').classList.toggle('selected', filter !== 'all');
    $('roster-filter').title = rosterFilter.selectedOptions[0]?.textContent;
    rosterFold.textContent = $('roster').classList.contains('folded') ? (urgentCount ? '⚠ ' + urgentCount : '⌄ ' + matches) : '⌃';
    peopleKey = signature;
  }
  function focusPerson(id, center) {
    if (moveTargeting === 'tactic') stopPlacement();
    const c = state.colonists.find(p => p.id === id);
    selectedGroup.clear();
    selected = id;
    target = null;
    view.follow = null;
    if (center && !c.dead && !C.away(state, c)) recenter(c.pos);
    hud(); open('person');
  }
  function selectSettlers(people, extend = false) {
    objectSelection = null;
    formationCache = moveHover = null;
    const next = new Set(extend ? selectedSettlers().map(person => person.id) : []);
    for (const person of people) next.add(person.id);
    selectedGroup.clear();
    for (const id of next) selectedGroup.add(id);
    selected = next.values().next().value ?? null;
    target = view.follow = null;
    close(); hud();
  }
  function clampView() {
    // Keep the entire atlas visible when the side margin fits the roster and tools.
    const side = (view.width - A.WIDTH * view.min) / 2;
    game.classList.toggle('atlas-sidebar', !!overviewCamera && side >= 174 && view.height >= 500);
    if (overviewCamera) {
      view.scale = view.min;
      view.x = (view.width - A.WIDTH * view.scale) / 2;
      view.y = (view.height - A.HEIGHT * view.scale) / 2;
      return;
    }
    const margin = A.MARGIN * view.scale;
    function axis(position, size, extent) {
      const world = extent * view.scale;
      if (world + margin * 2 < size) return (size - world) / 2;
      const padding = Math.min(margin, size * .2 + Math.max(0, (size - world) / 2));
      return Math.min(padding, Math.max(size - world - padding, position));
    }
    view.x = axis(view.x, view.width, A.WIDTH);
    view.y = axis(view.y, view.height, A.HEIGHT);
  }
  function recenter(pos = C.campPosition(state), reset = false) {
    if (reset || overviewCamera) view.scale = view.base;
    overviewCamera = null;
    view.x = view.width / 2 - (pos % C.W + .5) * A.T * view.scale;
    view.y = view.height / 2 - (Math.floor(pos / C.W) + .5) * A.T * view.scale;
    clampView();
  }
  function showLevelUp(offer = state.offers[0]) {
    if (!offer || saveConflict) return;
    endLevelUp();
    overviewCamera = null;
    pendingLevelUp = null;
    stopPlacement();
    stopMiddlePan();
    for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
    heldCameraKeys.clear();
    selectedGroup.clear();
    objectSelection = null;
    target = view.follow = null;
    selected = offer.id;
    game.classList.add('level-up-active');
    const person = state.colonists.find(c => c.id === offer.id);
    const work = C.workTypes[offer.job];
    const badge = el('div', undefined, 'level-up-badge');
    badge.append(trailIcon(work.icon), el('span', work.name), el('b', 'Ур. ' + offer.level));
    levelUpMarker.replaceChildren(el('div', undefined, 'level-up-halo'), badge);
    levelUpMarker.hidden = C.away(state, person);
    const { x, y, scale } = view;
    levelUp = { offer, person, x, y, scale, start: performance.now() };
    open('perk');
    hud();
    levelUpStep(levelUp.start, motionBlend());
    audio?.cue('perk');
  }
  function endLevelUp() {
    if (!levelUp) return;
    clearTimeout(levelUp.confirmation);
    levelUp = null;
    levelUpMarker.hidden = true;
    game.classList.remove('level-up-active');
  }
  function levelUpStep(now, blend) {
    if (!levelUp || levelUpMarker.hidden) return;
    const { person, x, y, scale, start } = levelUp;
    const map = canvas.getBoundingClientRect(), panelRect = sheet.getBoundingClientRect();
    const wide = panelRect.left - map.left > map.width * .30;
    const density = view.width / map.width;
    const aimX = wide ? (panelRect.left - map.left) * .5 * density : view.width * .5;
    const aimY = wide ? view.height * .54 : (panelRect.top - map.top) * .68 * density;
    const [col, row] = C.settlerPoint(state, person, blend);
    const worldX = (col + .5) * A.T, worldY = (row + .5) * A.T;
    const progress = reduceMotion.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 430));
    const ease = 1 - (1 - progress) ** 3;
    const focusScale = Math.min(view.base * 2.4, Math.max(scale, view.base * 1.4));
    view.scale = scale + (focusScale - scale) * ease;
    view.x = x + (aimX - worldX * focusScale - x) * ease;
    view.y = y + (aimY - worldY * focusScale - y) * ease;
    clampView();
    const pinX = (view.x + worldX * view.scale) * map.width / view.width;
    const pinY = (view.y + worldY * view.scale) * map.height / view.height;
    game.style.setProperty('--level-up-x', `${pinX}px`);
    game.style.setProperty('--level-up-y', `${pinY - 12 * view.scale / density}px`);
    levelUpMarker.style.transform = `translate3d(${pinX}px,${pinY}px,0)`;
    const headOffset = Math.max(8, Math.min(98, 25 * view.scale / density + 12, pinY - 43));
    levelUpMarker.style.setProperty('--level-up-head', `${headOffset}px`);
    levelUpMarker.style.setProperty('--level-up-feet', `${7 * view.scale / density}px`);
  }
  function toggleOverview() {
    if (overviewCamera) {
      const { x, y, zoom, follow } = overviewCamera;
      overviewCamera = null;
      view.scale = Math.min(view.base * 2.4, Math.max(view.min, view.base * zoom));
      view.x = view.width / 2 - x * view.scale;
      view.y = view.height / 2 - y * view.scale;
      view.follow = follow;
    } else {
      overviewCamera = {
        x: (view.width / 2 - view.x) / view.scale,
        y: (view.height / 2 - view.y) / view.scale,
        zoom: view.scale / view.base,
        follow: view.follow
      };
      view.follow = null;
    }
    clampView();
    closeMapActions();
    close();
  }
  function toggleFogOfWar() {
    if (net?.playing) return message('В сетевой игре у каждого лагеря свой обзор');
    state.visionEnabled = !state.visionEnabled;
    closeMapActions();
    if (panel === 'visitor') updatePanel?.();
    save();
    if (!placing && !moveTargeting) message(state.visionEnabled ? 'Туман войны включён' : 'Туман войны отключён');
  }
  function followStep(blend, frameMs) {
    if (view.follow === null) return;
    const person = state.colonists.find(c => c.id === view.follow);
    if (!person || person.dead || C.away(state, person)) {
      view.follow = null;
      return;
    }
    const [x, y] = C.settlerPoint(state, person, blend);
    const progress = 1 - .74 ** (Math.min(frameMs, 100) / (1000 / 30));
    view.x += (view.width / 2 - (x + .5) * A.T * view.scale - view.x) * progress;
    view.y += (view.height / 2 - (y + .5) * A.T * view.scale - view.y) * progress;
    clampView();
  }
  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const density = Math.min(1, 1800 / Math.max(box.width, box.height));
    const width = Math.round(box.width * density), height = Math.round(box.height * density);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5, 2400 / Math.max(width, height));
    if (view.base && view.width === width && view.height === height && view.ratio === ratio) return;
    const previousBase = view.base;
    const x = (view.width / 2 - view.x) / view.scale;
    const y = (view.height / 2 - view.y) / view.scale;
    Object.assign(view, { width, height, ratio });
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    view.min = Math.min(width / (A.WIDTH + A.T), height / (A.HEIGHT + A.T));
    view.base = Math.max(view.min, Math.min(Math.min(width, height) / 258, 2.2 * density));
    if (!previousBase) { recenter(C.campPosition(state), true); return; }
    view.scale = Math.max(view.min, view.scale * view.base / previousBase);
    view.x = width / 2 - x * view.scale;
    view.y = height / 2 - y * view.scale;
    clampView();
    if (placing && teaching() && placing===currentStep().tool && !zoneEdit && !copying && lessonCheck?.cells?.length) {
      centerLessonSite(currentStep(),lessonCheck.cells);
      displayLesson();
    }
  }
  function message(text, cancel) {
    clearTimeout(tipTimer);
    tip.hidden = !text;
    tip.replaceChildren(el('span', text));
    if (cancel) {
      if (wallPlacement()) {
        const shape = el('button', perimeter ? 'Контур' : 'Линия', 'shape');
        shape.setAttribute('aria-label', placing === 'fence' ? 'Контур ограды' : 'Контур стен');
        shape.setAttribute('aria-pressed', String(perimeter));
        shape.onclick = () => { perimeter = !perimeter; placementHint(); };
        tip.append(shape);
      }
      if (C.rotatableBuilds.includes(placing)) {
        const rotate = el('button', 'Повернуть', 'shape');
        rotate.title = 'Q / E';
        rotate.onclick = () => rotatePlacement(1);
        tip.append(rotate);
      }
      const button = el('button', repeatPlacement() ? 'Готово' : 'Отмена');
      button.onclick = stopPlacement;
      tip.append(button);
    } else if (text) tipTimer = setTimeout(() => { tip.hidden = true; }, 2600);
  }
  function zoom(x, y, ratio) {
    const next = Math.min(view.base * 2.4, Math.max(view.min, view.scale * ratio));
    if (next > view.min) overviewCamera = null;
    view.x = x - (x - view.x) * next / view.scale;
    view.y = y - (y - view.y) * next / view.scale;
    view.scale = next;
    clampView();
  }
  const pointers = new Map();
  let middlePan = null;
  let selecting = false, selectionBox = null;
  let moved = false, origin, mark = null, draft = [], validDraft = [], draftKey, draftZone = null, placementRotation, zoneEdit = null, copying = false, moveTargeting = null;
  let contextPress = null, contextHeld = false, contextPointer = null;
  let reinstallSource = null, reinstallHover = null;
  let defensePerson = null;
  let tactician = null;
  const wallPlacement = () => placing === 'fence' || C.walls.includes(placing);
  const batchPlacement = () => !!zoneEdit || wallPlacement() || C.buildLayer(placing) ||
    ['dismantle', 'cancel', 'chopArea', 'berryArea', 'mineArea', 'clearArea', 'fish', 'field', 'stockpile', 'removeStockpile', 'barricade', 'platform'].includes(placing);
  const repeatPlacement = () => copying || batchPlacement() || C.furniture.includes(placing);
  function resetPlacementDrag() {
    mark = null;
    if (pointers.size) moved = true;
    updateDraft();
  }
  function stopPlacement() {
    selecting = false; selectionBox = null;
    placing = null;
    placementRotation = undefined;
    zoneEdit = null;
    copying = false;
    moveTargeting = null;
    reinstallSource = reinstallHover = null;
    tactician = null;
    target = null;
    resetPlacementDrag();
    message('');
    selectTab();
  }
  function mapCell(p) {
    const x = Math.floor((p.x - view.x) / (A.T * view.scale));
    const y = Math.floor((p.y - view.y) / (A.T * view.scale));
    return x >= 0 && y >= 0 && x < C.W && y < C.H ? y * C.W + x : null;
  }
  function drawnSettlerCell(person) {
    const [x, y] = C.settlerPoint(state, person, drawnBlend);
    return Math.round(y) * C.W + Math.round(x);
  }
  function drawnAnimalCell(animal) {
    const from = animal.from ?? animal.pos;
    const x = from % C.W * (1 - drawnBlend) + animal.pos % C.W * drawnBlend;
    const y = Math.floor(from / C.W) * (1 - drawnBlend) + Math.floor(animal.pos / C.W) * drawnBlend;
    return Math.round(y) * C.W + Math.round(x);
  }
  function drawnVisitorCell(entry) {
    if (entry.prisoner) return entry.pos;
    return entry.raider ? drawnAnimalCell(entry.raider) : drawnSettlerCell(entry.person);
  }
  function visitorsOnMap() {
    return C.visibleVisitors(state);
  }
  const visitorsAt = pos => visitorsOnMap().filter(entry => drawnVisitorCell(entry) === pos);
  function inspectVisitor(id) {
    if (!visitorsOnMap().some(entry => entry.person.id === id)) return;
    selectedGroup.clear();
    objectSelection = selected = target = view.follow = null;
    inspectedId = id;
    hud();
    open('visitor');
  }
  function settlersAt(pos) {
    return C.campCrew(state).filter(person => drawnSettlerCell(person) === pos);
  }
  function animalsAt(pos) {
    const sight = C.vision(state);
    return state.animals.filter(animal => C.onMapAnimal(animal) && (!sight || sight.visible[animal.pos]) && drawnAnimalCell(animal) === pos);
  }
  function placementDraft(start, end) {
    if (start === null || end === null) return [];
    const x = start % C.W, y = Math.floor(start / C.W);
    let toX = end % C.W, toY = Math.floor(end / C.W);
    if (placing === 'barricade' || wallPlacement() && !perimeter) {
      if (Math.abs(toX - x) >= Math.abs(toY - y)) toY = y;
      else toX = x;
    }
    const cells = [];
    const left = Math.min(x, toX), right = Math.max(x, toX), top = Math.min(y, toY), bottom = Math.max(y, toY);
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        if (!wallPlacement() || !perimeter || row === top || row === bottom || col === left || col === right) cells.push(row * C.W + col);
      }
    }
    return cells.filter(pos => C.exploredCell(state, pos));
  }
  function occupiedCellHint(pos) {
    const tile = state.tiles[C.buildingAnchor(state, pos)];
    const plan = C.blueprint(tile);
    if (plan && !C.buildLayer(plan)) return 'Клетка занята чертежом · ' + C.project(plan).name;
    if (tile.type !== 'platform' && C.builds[tile.type]) return 'Клетка занята · ' + C.builds[tile.type].name;
    return '';
  }
  function placementProblem(pos, type, rotation) {
    const restriction = C.buildRestriction(state, type);
    if (restriction) return restriction;
    if (C.footprintSizes[type]) return C.footprintRestriction(state, pos, type, rotation) || 'Нет прохода к месту стройки';
    if (!C.walls.includes(type)) return 'Нужна свободная доступная клетка';
    const owner = C.ownerOf(state, pos);
    if (owner !== null && owner !== C.colonyId(state)) return 'Клетка принадлежит другому поселению';
    if (state.trails?.locations.some(site => site.pos === pos)) return 'Здесь проходит маршрут';
    const tile = state.tiles[pos];
    if (tile.reinstallFrom !== undefined) return 'Место занято переносом мебели';
    return occupiedCellHint(pos) || (tile.order ? 'На клетке уже есть задание' : 'Здесь нельзя поставить стену');
  }
  function placementZone(start) {
    if (placing !== 'stockpile' || start === null) return zoneEdit;
    const zone = C.zoneAt(state, start);
    return zone?.type === 'stockpile' ? zone : null;
  }
  function stockpileExpansionHint(zone, cells) {
    if (cells.length === 1) {
      const pos = cells[0];
      if (C.inZone(state, pos, zone)) return 'Протяните до свободной клетки';
      if (state.tiles[pos].stockpile) return 'Эта клетка относится к другому складу';
      const occupied = occupiedCellHint(pos);
      if (occupied) return occupied;
    }
    return 'Выберите свободные клетки вплотную к складу';
  }
  function updateDraft(start = null, end = null) {
    const zone = placementZone(start);
    const supply = state.stock[C.material(placing)] ?? 0;
    const key = `${start}|${end}|${placing}|${reinstallHover}|${placementRotation}|${perimeter}|${zone?.id}|${state.tick}|${supply}`;
    if (draftKey === key) return;
    draftKey = key;
    draftZone = zone;
    draft = placementDraft(start, end);
    validDraft = zone ? C.zoneEditCells(state, draft, zone, placing !== 'trimZone') :
      draft.length ? C.placementCells(state, draft, placing, placementRotation) : [];
    if (moveTargeting === 'reinstall' && reinstallHover !== null && C.exploredCell(state, reinstallHover)) {
      const cells = C.reinstallCells(state, reinstallSource, reinstallHover, placementRotation);
      const stored = cells.filter(pos => state.tiles[pos].stockpile).length;
      draftTotal.hidden = !stored;
      draftTotal.dataset.short = 'false';
      draftTotal.textContent = stored ? 'Перенос · склад −' + stored + ' кл.' : '';
      return;
    }
    draftTotal.hidden = !draft.length;
    if (!draft.length) return;
    if (zone?.type === 'stockpile' && placing !== 'trimZone' && !validDraft.length) {
      draftTotal.dataset.short = 'false';
      draftTotal.textContent = stockpileExpansionHint(zone, draft);
      return;
    }
    const cost = (C.project(placing)?.cost ?? 0) * validDraft.length;
    const short = cost - supply;
    const existing = zone && placing !== 'trimZone' ? draft.filter(pos => C.inZone(state, pos, zone)).length : 0;
    const blocked = draft.length - existing - validDraft.length;
    const summary = blocked && draft.length === 1 && C.walls.includes(placing) ? placementProblem(draft[0], placing) :
      C.footprintSizes[placing] ? footprintText(placing, C.buildRotation(state, draft[0], placing, placementRotation)) +
      ' · ' + (blocked ? placementProblem(draft[0], placing, placementRotation) : cost ? cost + supplyName(placing) : 'Без затрат') :
      plural(validDraft.length, ['клетка', 'клетки', 'клеток']) + (cost ? ' · до ' + cost + supplyName(placing) : '') +
      (blocked ? ' · пропуск ' + blocked : '');
    draftTotal.dataset.short = String(short > 0);
    const cells = C.footprintSizes[placing] && validDraft.length === 1 ?
      C.buildingFootprint(validDraft[0], placing, C.buildRotation(state, validDraft[0], placing, placementRotation)) : validDraft;
    const construction = Object.hasOwn(C.builds, placing);
    const clearance = construction && !['platform', 'roof'].includes(placing) ?
      cells.filter(pos => C.plantJob(state.tiles[pos])).length : 0;
    const stored = construction && !C.buildLayer(placing) ? cells.filter(pos => state.tiles[pos].stockpile).length : 0;
    draftTotal.textContent = summary + (short > 0 ? ' · не хватает ' + short : '') +
      (clearance ? ' · под срез ' + clearance : '') + (stored ? ' · склад −' + stored + ' кл.' : '');
  }
  function point(event) {
    const b = canvas.getBoundingClientRect();
    return { x: (event.clientX - b.left) * view.width / b.width, y: (event.clientY - b.top) * view.height / b.height };
  }
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function stopMiddlePan() {
    middlePan = null;
    game.classList.remove('camera-panning');
  }
  canvas.addEventListener('mousedown', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    const p = point(event);
    middlePan = { origin: p, previous: p, moved: false, rotate: event.buttons === 4 };
    view.follow = null;
    selectionBox = null;
    selecting = false;
    game.classList.add('camera-panning');
    resetPlacementDrag();
  });
  window.addEventListener('mousemove', event => {
    if (!middlePan) return;
    if (!(event.buttons & 4)) { stopMiddlePan(); return; }
    const p = point(event);
    if (!middlePan.moved && gap(middlePan.origin, p) <= view.width / canvas.clientWidth) return;
    middlePan.moved = true;
    view.x += p.x - middlePan.previous.x;
    view.y += p.y - middlePan.previous.y;
    middlePan.previous = p;
    clampView();
  });
  window.addEventListener('mouseup', event => {
    if (event.button !== 1 || !middlePan) return;
    const rotate = middlePan.rotate && !middlePan.moved;
    stopMiddlePan();
    if (placing && event.target === canvas) {
      const cell = mapCell(point(event));
      updateDraft(cell, cell);
      if (rotate) rotatePlacement(1);
    }
  });
  window.addEventListener('blur', stopMiddlePan);
  // The camera consumes touch gestures on the canvas. Suppress the browser's compatibility tap.
  canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || middlePan) return;
    view.follow = null;
    const p = point(e);
    if (!pointers.size) {
      moved = false; origin = p;
      contextHeld = false;
      if (e.pointerType === 'touch' && !placing && !moveTargeting && !guarded()) {
        const { clientX, clientY } = e;
        contextPress = setTimeout(() => { contextHeld = runMapContext(mapCell(p), clientX, clientY); }, 500);
      }
      selecting = e.pointerType === 'mouse' && !state.result && !placing && !moveTargeting;
      mark = placing ? mapCell(p) : null;
      if (moveTargeting === 'reinstall') reinstallHover = mapCell(p);
      updateDraft(mark, mark);
    } else { clearTimeout(contextPress); moved = true; selecting = false; selectionBox = null; mark = null; updateDraft(); }
    pointers.set(e.pointerId, p);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') {
      contextPointer = { x: e.clientX, y: e.clientY };
      moveHover = selectedGroup.size > 1 ? { clientX:e.clientX, clientY:e.clientY } : null;
    }
    if (moveTargeting === 'reinstall') {
      reinstallHover = mapCell(point(e));
      updateDraft();
    }
    if (middlePan) return;
    const previous = pointers.get(e.pointerId);
    if (!previous) {
      if (placing && e.pointerType === 'mouse') { const cell = mapCell(point(e)); updateDraft(cell, cell); }
      return;
    }
    const p = point(e);
    if (gap(p, origin) > 6) {
      clearTimeout(contextPress);
      if (e.pointerType === 'touch') overlayPin = null;
    }
    if (contextHeld) return;
    const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      view.x += (p.x - previous.x) / 2;
      view.y += (p.y - previous.y) / 2;
      zoom((p.x + other.x) / 2, (p.y + other.y) / 2, gap(p, other) / Math.max(1, gap(previous, other)));
    } else if (mark !== null) {
      if (batchPlacement()) updateDraft(mark, mapCell(p));
      else updateDraft(mapCell(p), mapCell(p));
    } else if (selecting) {
      if (moved || gap(origin, p) > 6) {
        moved = true;
        selectionBox = { left: Math.min(origin.x, p.x), top: Math.min(origin.y, p.y),
          right: Math.max(origin.x, p.x), bottom: Math.max(origin.y, p.y) };
      }
    } else {
      const started = !moved;
      if (gap(p, origin) > 6) moved = true;
      if (moved) {
        view.x += p.x - (started ? origin.x : previous.x);
        view.y += p.y - (started ? origin.y : previous.y);
        clampView();
      }
    }
    pointers.set(e.pointerId, p);
  });
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId)) return;
    clearTimeout(contextPress);
    if (contextHeld) { lastMapTap = previousMapTap = null; return; }
    if (middlePan) return;
    const p = point(e);
    const cell = mapCell(p);
    const start = mark;
    mark = null; updateDraft();
    const box = selectionBox;
    const addToSelection = selecting && e.shiftKey;
    selecting = false; selectionBox = null;
    if (box && !state.result) {
      const people = C.campCrew(state).filter(person => {
        const [col, row] = C.settlerPoint(state, person, drawnBlend);
        const x = (col + .5) * A.T * view.scale + view.x;
        const y = (row + .5) * A.T * view.scale + view.y;
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      });
      selectSettlers(people, addToSelection);
      return;
    }
    if (moved) { lastMapTap = previousMapTap = null; return; }
    if (e.pointerType === 'touch' && (beautyVisible() || showTemperature) && cell !== null && !placing && !moveTargeting &&
        !sheet.open && palette.hidden && overlayPin !== cell) {
      contextPointer = null;
      overlayPin = cell;
      lastMapTap = previousMapTap = null;
      return;
    }
    if (addToSelection && !state.result) {
      const [person] = settlersAt(cell);
      if (person) { selectSettlers([person], true); return; }
    }
    if (start !== null && batchPlacement()) {
      applyArea(placementDraft(start, cell), placementZone(start));
      return;
    }
    if (!placing && !moveTargeting) {
      const place = A.siteLabels(canvas, view, state).find(label => p.x >= label.x && p.x <= label.x + label.width &&
        p.y >= label.y - 4 && p.y <= label.y + label.height + 4);
      if (place) { recenter(place.pos, true); actOnTile(place.pos, view.height / 2); return; }
      const radius = e.pointerType === 'touch' ? 22 : 11;
      const marker = state.trails.locations.find(location => {
        const cx = (location.pos % C.W * A.T + 12) * view.scale + view.x;
        const cy = (Math.floor(location.pos / C.W) * A.T + 11) * view.scale + view.y;
        return Math.hypot(p.x - cx, p.y - cy) <= Math.max(radius, A.T * view.scale * .36);
      });
      if (marker && (cell === marker.pos || view.scale < view.base * .6)) { actOnTile(marker.pos, p.y); return; }
    }
    if (cell !== null) {
      const recent = lastMapTap?.pos === cell && lastMapTap.pointer === e.pointerType &&
        e.timeStamp - lastMapTap.at <= 350 && gap(lastMapTap.point, p) <= 17;
      if (e.pointerType === 'touch' && recent && lastMapTap.single && !placing && !moveTargeting &&
          selectMatching(lastMapTap.selection)) {
        lastMapTap = previousMapTap = null;
        return;
      }
      const choices = actOnTile(cell, p.y);
      previousMapTap = recent ? lastMapTap : null;
      lastMapTap = choices ? { pos: cell, pointer: e.pointerType, at: e.timeStamp, point: p,
        single: choices === 1, selection: mapSelection } : null;
    }
    else if (placing || moveTargeting) message('Выберите клетку внутри долины', true);
  });
  canvas.addEventListener('dblclick', event => {
    if (placing || moveTargeting) return;
    const tap = previousMapTap ?? lastMapTap;
    if (tap?.pos !== mapCell(point(event)) || event.timeStamp - tap.at > 500) return;
    if (selectMatching(tap.selection)) event.preventDefault();
    lastMapTap = previousMapTap = null;
  });
  function tileSelectionType(pos) {
    const tile = state.tiles[pos];
    if (C.berryBush(tile)) return 'berryBush';
    const plan = C.blueprint(tile);
    if (plan && !C.buildLayer(plan)) return plan;
    if (['grass', 'stump', 'path'].includes(tile.type)) {
      if (tile.floor) return tile.floorKind ?? 'floor';
      if (C.floors.includes(plan)) return plan;
    }
    return tile.type === 'grass' ? null : tile.type;
  }
  function selectMatching(choice) {
    if (!choice) return false;
    const firstCol = Math.max(0, Math.floor(-view.x / (A.T * view.scale)));
    const firstRow = Math.max(0, Math.floor(-view.y / (A.T * view.scale)));
    const lastCol = Math.min(C.W, Math.ceil((view.width - view.x) / (A.T * view.scale)));
    const lastRow = Math.min(C.H, Math.ceil((view.height - view.y) / (A.T * view.scale)));
    const sight = C.vision(state);
    const visible = pos => (!sight || sight.visible[pos]) &&
      pos % C.W >= firstCol && pos % C.W < lastCol && pos >= firstRow * C.W && pos < lastRow * C.W;
    const matching = {};
    if (choice.kind === 'person') {
      const people = C.campCrew(state).filter(person => visible(person.pos));
      if (!people.length) return false;
      selectSettlers(people);
      message('Выделено · ' + people.length);
      return true;
    }
    if (choice.kind === 'tile') {
      const type = tileSelectionType(choice.id);
      if (!type) return false;
      matching.tiles = new Set();
      matching.tileType = type;
      if (type === 'berryBush') matching.herbs = new Set();
      for (let row = firstRow; row < lastRow; row++) for (let col = firstCol; col < lastCol; col++) {
        const pos = row * C.W + col;
        if (!visible(pos)) continue;
        const anchor = C.buildingAnchor(state, pos);
        const kind = tileSelectionType(anchor);
        if (kind === type) matching.tiles.add(anchor);
        else if (kind === 'wildHerbs') matching.herbs?.add(anchor);
      }
    } else if (choice.kind === 'animal') {
      const animals = C.activeAnimals(state), kind = animals.find(animal => animal.id === choice.id)?.kind;
      matching.animals = new Set(animals.filter(animal => animal.kind === kind && visible(animal.pos)).map(animal => animal.id));
    } else if (choice.kind === 'pile' || choice.kind === 'stack') {
      matching.cargo = new Set([...state.piles, ...state.stacks].filter(item => item.key === choice.id.key && visible(item.pos)));
    } else return false;
    const count = (matching.tiles ?? matching.animals ?? matching.cargo).size;
    if (!count) return false;
    close();
    selectedGroup.clear();
    target = selected = view.follow = null;
    objectSelection = matching;
    hud();
    open('objectSelection');
    return true;
  }
  function selectedTileObjects(order) {
    if (!objectSelection?.tiles) return [];
    if (order === 'gather') {
      const sight = C.vision(state);
      return [...(objectSelection.herbs ?? objectSelection.tiles)].filter(pos =>
        (!sight || sight.visible[pos]) && tileSelectionType(pos) === 'wildHerbs');
    }
    return [...objectSelection.tiles].filter(pos => tileSelectionType(pos) === objectSelection.tileType);
  }
  function applySelectionOrder(command, apply) {
    const count = apply();
    if (count) {
      save();
      close();
      message(count === true ? command + ' · Приказ отправлен' : command + ' · ' + count);
    } else {
      paintSheet();
      message('Среди выделенных объектов нет подходящих для приказа');
    }
  }
  function applyTileSelectionOrder(type) {
    applySelectionOrder(toolName(type), () => C.queuePlacement(state, selectedTileObjects(type), type));
  }
  function paintObjectSelection() {
    const selection = objectSelection;
    if (!selection) { close(); return; }
    const count = (selection.tiles ?? selection.animals ?? selection.cargo).size;
    title('Выделено · ' + count);
    if (selection.tiles) {
      const positions = selectedTileObjects();
      const { tileType: type } = selection;
      const choices = [];
      if (type === 'berryBush') choices.push(['berryArea', 'Собрать ягоды']);
      if (type === 'berryBush' || type === 'wildHerbs') choices.push(['gather', harvestButtons.gather[0]]);
      if (type === 'tree') choices.push(['chopArea', 'Пометить для рубки']);
      if (positions.some(pos => C.plantJob(state.tiles[pos]))) choices.push(['clearArea', 'Расчистить с корнем']);
      if (Object.values(C.gathering).some(spec => spec.stock && spec.tile === type)) choices.push(['mineArea', 'Добыть']);
      if (['water', 'pond', 'fishing'].includes(type)) choices.push(['fish', 'Отметить для рыбалки']);
      if (positions.some(pos => C.canPlace(state, pos, 'platform'))) choices.push(['platform', C.builds.platform.name]);
      if (positions.some(pos => C.canPlace(state, pos, 'dismantle'))) choices.push(['dismantle', 'Разобрать']);
      if (C.placementCells(state, positions, 'cancel').length) choices.push(['cancel', 'Отменить приказы']);
      for (const [order, label] of choices) {
        const cells = order === 'gather' ? selectedTileObjects(order) : positions;
        const available = C.placementCells(state, cells, order).length;
        const scope = order === 'gather' && selection.herbs ? 'Дикие травы на экране · ' : 'Доступно · ';
        const button = action(label, scope + available, () => applyTileSelectionOrder(order),
          order === choices[0][0] ? 'primary' : '', !available || !!state.result);
        if (toolShortcuts[order]) button.setAttribute('aria-keyshortcuts', toolShortcuts[order]);
        put(button);
      }
      if (!choices.length) description('Для этой группы нет общего приказа.');
    } else if (selection.animals) {
      const animals = C.activeAnimals(state).filter(animal => selection.animals.has(animal.id));
      const choices = [['hunt', 'Отметить для охоты'], ['tame', 'Приручить'], [null, 'Отменить приказы']];
      for (const [order, label] of choices) {
        const available = animals.filter(animal => order ? !animal.order && !C.animalRestriction(state, animal, order) : animal.order);
        if (!available.length) continue;
        put(action(label, 'Доступно · ' + available.length, () => applySelectionOrder(label, () =>
          available.reduce((total, animal) => total + Number(C.orderAnimal(state, animal.id, order)), 0)), '', !!state.result));
      }
      if (!body.children.length) description('Для этой группы нет общего приказа.');
    } else {
      const piles = state.piles.filter(item => selection.cargo.has(item) && !item.urgent);
      if (!piles.length) description('Нет грузов, которым можно повысить срочность переноса.');
      else put(action('Перенести в первую очередь', 'Доступно · ' + piles.length, () => applySelectionOrder('Отмечено для переноса', () => {
        const current = state.piles.filter(item => selection.cargo.has(item) && !item.urgent);
        for (const pile of current) C.prioritizePile(state, pile.pos, pile.key);
        return current.length;
      }), 'primary', !!state.result));
    }
  }
  function applyArea(cells, zone = zoneEdit) {
    if (net?.playing) {
      const trim = placing === 'trimZone';
      const args = zone ? [cells, zone, !trim] : [cells, placing, placementRotation];
      net.command(zone ? 'editZone' : 'queuePlacement', args, (ok, count) => {
        if (!ok) return;
        if (zone && trim && !C.zoneCells(state, zone).length) stopPlacement();
        if (count) message('Изменено · ' + plural(count, ['клетка', 'клетки', 'клеток']), true);
        updateDraft();
      });
      return;
    }
    const count = zone ? C.editZone(state, cells, zone, placing !== 'trimZone') :
      command({ kind: 'place', cells, type: placing, rotation: placementRotation });
    if (count) save();
    if (zone?.type === 'stockpile' && placing !== 'trimZone') {
      if (count) message('Склад расширен · +' + plural(count, ['клетка', 'клетки', 'клеток']), true);
      else message(stockpileExpansionHint(zone, cells), true);
      return;
    }
    if (zone && placing === 'trimZone' && !C.zoneCells(state, zone).length) {
      stopPlacement();
      return;
    }
    if (C.walls.includes(placing)) {
      if (count) return placementHint();
      if (cells.length === 1) return message(placementProblem(cells[0], placing), true);
    }
    if (!count) message(placing === 'cancel' ? 'На участке нет заданий' : placing === 'chopArea' ? 'Нет доступных деревьев' :
      placing === 'berryArea' ? 'Нет доступных спелых ягод' : placing === 'fish' ? 'Выберите воду у доступного берега' : 'Нет подходящих клеток', true);
  }
  for (const event of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(event, e => {
    if (pointers.delete(e.pointerId)) { clearTimeout(contextPress); selecting = false; selectionBox = null; mark = null; updateDraft(); }
  });
  canvas.addEventListener('pointerleave', () => {
    contextPointer = moveHover = null;
    reinstallHover = null;
    if (!pointers.size) updateDraft();
  });
  canvas.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    view.follow = null;
    const p = point(e);
    zoom(p.x, p.y, Math.exp(-e.deltaY * .002));
  }, { passive: false });
  palette.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const tools = $('build-tools');
    if (tools.scrollWidth <= tools.clientWidth) return;
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 :
      e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? tools.clientWidth : 1;
    tools.scrollLeft += e.deltaY * unit;
  }, { passive: false });
  function queueBuild(pos, type, rotation = placing === type ? placementRotation : undefined) {
    if (state.result) return;
    if (!C.setOrder(state, pos, type, rotation)) {
      if (sheet.open) close();
      message(placementProblem(pos, type, rotation), !!placing);
      return;
    }
    target = C.buildingAnchor(state, pos);
    const repeat = placing === type && repeatPlacement();
    if (!repeat) { placing = null; placementRotation = undefined; zoneEdit = null; copying = false; }
    view.follow = null;
    close();
    if (repeat) placementHint(type === 'sleepSpot' ? 'Спальное место отмечено' : 'Добавлено в очередь');
    else message(type === 'sleepSpot' ? 'Спальное место отмечено' : type === 'dismantle' ? 'Разборка добавлена в очередь' :
      C.project(type).name + ' в очереди на постройку');
    hud();
    save();
  }
  function actOnTile(pos, tapY) {
    objectSelection = null;
    if (moveTargeting === 'tactic') {
      const person = state.colonists.find(c => c.id === tactician);
      const candidates = C.equipment[person?.gear]?.role === 'heal' ? settlersAt(pos) : animalsAt(pos);
      const target = C.tacticalTargets(state, person).find(candidate => candidates.includes(candidate));
      if (target && C.orderTactic(state, tactician, target.id)) { stopPlacement(); save(); }
      else message('Выберите цель с отметкой на карте.', true);
      return;
    }
    if (!C.exploredCell(state, pos) && !['move', 'guard'].includes(moveTargeting)) return;
    if (moveTargeting === 'reinstall') {
      if (!C.queueReinstall(state, reinstallSource, pos, placementRotation)) {
        message('Для переноса нужна свободная площадка.', true);
        return;
      }
      stopPlacement(); save();
      return;
    }
    if (moveTargeting === 'raidShelter') {
      if (!C.setRaidShelter(state, pos)) {
        message(C.raidShelterRestriction(state, pos), true);
        return;
      }
      stopPlacement(); save(); open('defense');
      return;
    }
    if (moveTargeting === 'inspectPosts') {
      const post = C.guardPlanPosts(state).find(entry => entry.pos === pos);
      if (!post) { message('Выберите отмеченный пост', true); return; }
      stopPlacement();
      openDefensePost(post.id);
      return;
    }
    if (moveTargeting === 'post') {
      if (!C.setGuardPost(state, defensePerson, pos)) {
        message(C.guardPostRestriction(state, defensePerson, pos), true);
        return;
      }
      stopPlacement();
      save(); hud(); open('defense');
      return;
    }
    if (moveTargeting === 'guard') {
      const stationed = C.orderGuard(state, pos);
      if (stationed) {
        stopPlacement(); save();
        message(net?.playing ? 'Приказ отправлен' : 'Защитники идут на позиции · ' + stationed);
      } else message('Выберите свободную клетку с проходом для защитников', true);
      return;
    }
    if (moveTargeting) { moveSelected(pos); return; }
    if (panel === 'defense' || panel === 'defensePost') {
      const post = C.guardPlanPosts(state).find(entry => entry.pos === pos);
      if (post) { openDefensePost(post.id); return; }
    }
    if (selectedGroup.size) { selectedGroup.clear(); selected = null; hud(); }
    if (zoneEdit) {
      applyArea([pos]);
      return;
    }
    if (placing) {
      queueBuild(pos, placing);
      return;
    }
    const anchor = C.buildingAnchor(state, pos), tile = state.tiles[anchor];
    const visitors = visitorsAt(pos);
    const choices = visitors.map(entry => ({ kind: 'visitor', id: entry.person.id }));
    for (const child of state.children ?? []) {
      if (child.pos === pos) choices.push({kind:'child', id:child.id});
    }
    const foreignSite = C.knownFactions(state).some(group => group.pos === pos || C.ownerOf(state, pos) === group.id);
    if (foreignSite || visitors.some(entry => entry.prisoner) ||
        state.valley?.prisoners.some(p=>p.status==='captive' && p.pos===pos)) choices.push({ kind: 'factions' });
    if (visitors.some(entry => entry.courier)) choices.push({ kind: 'station' });
    const trail = state.trails.locations.find(location => location.pos === pos);
    const den = ['wolfRun', 'watchDen'].find(id => state.outposts[id]?.pos === pos);
    const animals = animalsAt(pos);
    if (trail) choices.push({ kind: 'route', id: trail.id });
    if (den) choices.push({ kind: 'den', id: den });
    for (const animal of animals) if (animal.threat) choices.push({ kind: 'animal', id: animal.id, animal });
    const tileChoice = { kind: 'tile', id: anchor };
    if (!foreignSite && (anchor !== pos || tile.order || tile.floor || state.grime?.[pos] || C.fireAt(state, anchor) || C.zoneAt(state, pos) || C.berryBush(tile) ||
        !['grass', 'path', 'water', 'pond'].includes(tile.type))) choices.push(tileChoice);
    for (const item of state.piles) if (item.pos === pos) choices.push({ kind: 'pile', id: item });
    for (const item of state.stacks) if (item.pos === pos) choices.push({ kind: 'stack', id: item });
    for (const animal of animals) if (!animal.threat) choices.push({ kind: 'animal', id: animal.id, animal });
    for (const person of settlersAt(pos)) choices.push({ kind: 'person', id: person.id, person });
    if (!choices.length) choices.push(tileChoice);

    const previous = mapSelection?.pos === pos ? choices.findIndex(choice =>
      choice.kind === mapSelection.kind && choice.id === mapSelection.id) : -1;
    const choice = choices[(previous + 1) % choices.length];
    if (choice.kind === 'person') selectSettlers([choice.person]);
    else if (choice.kind === 'child') showFamily(choice.id);
    else if (choice.kind === 'visitor') inspectVisitor(choice.id);
    else {
      selectedGroup.clear(); selected = null; view.follow = null; target = anchor;
      if (choice.kind === 'factions' || choice.kind === 'station') open(choice.kind);
      else if (choice.kind === 'route') inspectRoute(choice.id);
      else if (choice.kind === 'den') inspectDen(choice.id, choices.length === 1);
      else if (choice.kind === 'animal') inspectAnimal(choice.animal);
      else if (choice.kind === 'tile') open('tile', null, pos);
      else if (C.isBody(choice.id.key)) inspectBody(choice.id.key);
      else {
        target = null;
        selectedCargo = { item: choice.id, stored: choice.kind === 'stack' };
        open('cargo');
      }
      hud();
    }
    mapSelection = { pos, kind: choice.kind, id: choice.id };
    if (sheet.open && !modalPanels.has(panel)) {
      const top = tapY >= view.height / 2;
      sheet.dataset.mapSide = top ? 'top' : 'bottom';
      const room = (top ? tapY / view.height : 1 - tapY / view.height) * canvas.clientHeight;
      // Keep the object and its progress bar clear of the inspector.
      const scale = canvas.clientHeight / view.height;
      const taskRoom = panel === 'tile' && A.visibleWorkProgress(state, target, pendingWork()) ?
        Math.min(room * .31, (top ? 1.65 : .7) * A.T * view.scale * scale + 12) : 0;
      sheet.style.setProperty('--map-sheet-room', `${room - 12 - taskRoom}px`);
    }
    if (choice.kind === 'factions') {
      const prisoner = state.valley.prisoners.find(p=>p.status==='captive' && p.pos===pos);
      // The inspector gets its final height after it is placed above or below the tap.
      if (prisoner) requestAnimationFrame(() => {
        if (panel === 'factions') body.querySelector('[data-captive="'+prisoner.person.id+'"]')?.scrollIntoView({block:'start'});
      });
    }
    return choices.length;
  }
  function selectTab(tab) { tabs.forEach(button => button.classList.toggle('selected', button.dataset.tab === tab)); }
  const supplyName = type => ' ' + C.materials[C.material(type)][1];
  const supplyProgress = (type, supply) => 'Завезено ' + (supply?.received ?? 0) + ' / ' +
    (supply?.required ?? C.project(type).cost ?? 0) + (C.project(type).cost ? supplyName(type) : ' · Без затрат');
  function footprintText(type, rotation = 0) {
    const [width, height] = C.footprintSizes[type] ?? [1, 1];
    return rotation % 2 ? height + ' × ' + width : width + ' × ' + height;
  }
  const toolName = type => ({ cancel: 'Отмена чертежей и работ', dismantle: 'Разобрать',
    chopArea: 'Срубить дерево', berryArea: 'Собирать ягоды', gather: harvestButtons.gather[0], mineArea: 'Добыть руду и камень', clearArea: 'Расчистить с корнем', fish: 'Рыбалка', stockpile: 'Складская зона',
    removeStockpile: 'Убрать склад', expandZone: 'Расширить зону', trimZone: 'Сократить зону' })[type] ?? C.project(type).name;
  function placementHint(status) {
    const help = placing === 'fish' ? 'отметьте воду у берега' :
      placing === 'stockpile' ? 'тяните от склада для расширения' :
      placing === 'expandZone' ? 'отметьте соседние клетки' : placing === 'trimZone' ? 'отметьте клетки внутри зоны' :
      batchPlacement() ? 'касание или протяжка' : 'коснитесь подходящей клетки';
    const turn = placementRotation === undefined ? '' : ' · ' + placementRotation * 90 + '°';
    const size = C.footprintSizes[placing] ? ' · ' + footprintText(placing, placementRotation) : '';
    message(toolName(placing) + size + turn + ' · ' + (status ?? (copying ? 'копия · ' + help : help)), true);
  }
  function rotatePlacement(step) {
    if (moveTargeting === 'reinstall') {
      placementRotation = (placementRotation + step + 4) % 4;
      updateDraft();
      return;
    }
    if (!C.rotatableBuilds.includes(placing)) return;
    const current = placementRotation ?? (C.entrances.includes(placing) && draft.length ? A.doorRotation(state.tiles, draft[0], true, placing) : 0);
    placementRotation = (current + step + 4) % 4;
    if (C.footprintSizes[placing] && draft.length) updateDraft(draft[0], draft.at(-1));
    placementHint();
  }
  function setCatalog(visible) {
    palette.hidden = !visible;
    game.classList.toggle('catalog-open', visible);
  }
  function selectTool(id, contour = false, copy, area = null) {
    if (panel === 'objectSelection' && objectSelection?.tiles &&
        ['cancel', 'dismantle', 'chopArea', 'berryArea', 'mineArea', 'clearArea', 'fish', 'platform'].includes(id)) {
      applyTileSelectionOrder(id);
      return;
    }
    objectSelection = null;
    if (state.result) return;
    placing = id; perimeter = contour; target = null;
    zoneEdit = area;
    moveTargeting = null;
    placementRotation = copy?.rotation;
    copying = !!copy;
    buildCategory = toolGroups.findIndex(([, ids]) => ids.includes(area?.type ?? id));
    resetPlacementDrag();
    setCatalog(false);
    close();
    placementHint();
  }
  const toolGroups = [
    ['Конструкции', ['wall', 'door', 'floor', 'platform', 'roof', 'fence', 'fenceGate', 'barricade', 'stoneWall', 'stoneFloor', 'blockWall', 'tileFloor', 'ironWall',
      'removeFloor', 'removeRoof']],
    ['Мебель', ['sleepSpot', 'bed', 'table', 'bench', 'shelf', 'hospitalBed', 'hearth', 'stove', 'heater', 'cooler', 'lamp', 'privacyScreen', 'grave',
      'latrine','washstand','bathroom']],
    ['Хозяйство', ['kitchen', 'butcherTable', 'researchBench', 'dryingRack', 'cistern', 'stonecutter', 'smelter', 'generator', 'battery', 'powerStation', 'gearBench', 'pen', 'beacon']],
    ['Зоны', ['stockpile', 'field', 'plot', 'herbs', 'removeStockpile']],
    ['Приказы', ['chopArea', 'dismantle', 'cancel', 'berryArea', 'mineArea', 'clearArea', 'fish']]
  ];
  let buildCategory = 0;
  const toolIcons = { dismantle: 'hammer', cancel: 'close', removeFloor: 'hammer', removeRoof: 'roof', roof: 'roof',
    chopArea: 'axe', berryArea: 'berries', mineArea: 'stone', clearArea: 'wood', fish: 'fish',
    stockpile: 'stockpile', removeStockpile: 'close', platform: 'hammer' };
  const toolShortcuts = { cancel: 'C', dismantle: 'X', chopArea: 'H', berryArea: 'J', mineArea: 'G', clearArea: 'Y' };
  function buildCopySpec(pos) {
    const tile = state.tiles[C.buildingAnchor(state, pos)];
    if (!tile) return null;
    const plan = C.blueprint(tile);
    const planned = plan && Object.hasOwn(C.builds, plan);
    const type = planned ? plan : Object.hasOwn(C.builds, tile.type) ? tile.type : tile.floor ? tile.floorKind ?? 'floor' : null;
    if (!type || !toolGroups.some(([, ids]) => ids.includes(type)) || C.buildRestriction(state, type)) return null;
    const turn = planned ? tile.orderRotation : tile.rotation;
    return { type, rotation: turn ?? (C.entrances.includes(type) ? A.doorRotation(state.tiles, pos, planned, type) : undefined) };
  }
  function buildCopy() {
    const copy = !placing && (!sheet.open || panel === 'tile') && buildCopySpec(target);
    if (copy) selectTool(copy.type, false, copy);
    else showCatalog();
  }
  function startReinstall() {
    if (target === null || !C.canReinstall(state, target)) return;
    reinstallSource = C.buildingAnchor(state, target);
    placementRotation = state.tiles[reinstallSource].rotation ?? 0;
    moveTargeting = 'reinstall';
    close();
    message('Укажите новое место · Q / E поворот', true);
  }
  function showCatalog() {
    if (state.result || saveConflict) return;
    if (!palette.hidden) { setCatalog(false); selectTab(); return; }
    stopPlacement();
    close();
    selectTab('build');
    const tools = $('build-tools'), categories = $('build-categories');
    tools.replaceChildren(); categories.replaceChildren();
    const pickCategory = index => {
      buildCategory = index;
      for (const [i, button] of [...categories.children].entries()) button.setAttribute('aria-pressed', String(i === index));
      tools.replaceChildren();
      for (const id of toolGroups[index][1]) {
        const restriction = C.buildRestriction(state, id);
        const study = restriction && C.buildTopic(state, id);
        const name = toolName(id);
        const card = el('button');
        const icon = toolIcons[id] ? trailIcon(toolIcons[id]) : A.buildThumb(id, atlas());
        card.setAttribute('aria-label', name);
        const shortcut = toolShortcuts[id];
        const size = C.footprintSizes[id] ? ' · ' + footprintText(id) : '';
        card.title = restriction || (C.project(id)?.text || name) + size + (shortcut ? ' · ' + shortcut : '');
        if (shortcut) card.setAttribute('aria-keyshortcuts', shortcut);
        card.disabled = !!restriction;
        const price = C.project(id)?.cost;
        const detail = restriction ? study ? 'Исследование' : 'Закрыто' : price ? price + supplyName(id) :
          C.project(id) ? 'Без затрат' : '';
        card.append(icon, el('b', name), el('small', detail));
        if (study) {
          card.disabled = false;
          card.setAttribute('aria-description', restriction);
          card.onclick = () => openResearch(study);
        } else card.onclick = () => selectTool(id);
        tools.append(card);
      }
      tools.scrollLeft = 0;
    };
    for (const [index, [group]] of toolGroups.entries()) {
      const tab = el('button', group);
      tab.onclick = () => pickCategory(index);
      categories.append(tab);
    }
    pickCategory(Math.max(0, buildCategory));
    setCatalog(true);
  }
  $('winter-back').onclick = () => open('winter');
  $('foundry-back').onclick = () => open('foundry');
  function open(name, buildPosition = null, surfacePosition = null) {
    closeMapActions();
    if (saveConflict && name !== 'saveConflict') return;
    if (name !== 'perk') endLevelUp();
    resetMapSelection();
    if (name !== 'visitor') inspectedId = null;
    if (name !== 'cargo') selectedCargo = null;
    if (name !== 'body') selectedBody = null;
    setCatalog(false);
    if (panel !== name) {
      if (name === 'result') audio?.cue(state.result.won ? 'win' : 'loss');
      else if (name === 'event') audio?.cue(name);
    }
    if (sheet.open && (modalPanels.has(name) !== modalPanels.has(panel))) sheet.close();
    $('winter-back').hidden = panel!=='winter' || !['tile','foodPlan','factions','fields','buildQueue'].includes(name);
    $('foundry-back').hidden = panel!=='foundry' || !['tile','factions','work','stockpiles'].includes(name);
    panel = name;
    surfaceFocus = name === 'tile' ? surfacePosition ?? target : null;
    game.classList.toggle('inspector-open', !modalPanels.has(name));
    buildingAt = buildPosition;
    selectTab(name === 'person' ? 'crew' : name === 'route' ? 'trails' :
      name === 'buildQueue' ? 'build' : name === 'workBranch' ? 'work' : name);
    if (name === 'journal') readJournal();
    else if (name === 'pledge') { seenRequest = state.pledge?.asked; journalBadge(); journalResident = null; }
    else journalResident = null;
    paintSheet();
    if (!sheet.open) {
      if (modalPanels.has(name)) sheet.showModal();
      else sheet.show();
    }
    teachPanel(name);
  }
  function close() {
    if (saveConflict) return;
    journalResident = null;
    endLevelUp();
    resetMapSelection();
    inspectedId = null;
    selectedCargo = null;
    selectedBody = null;
    panel = null;
    updateAnimalCard = null;
    updatePanel = null;
    game.classList.remove('inspector-open');
    buildingAt = null;
    if (sheet.open) {
      if (sheet.contains(document.activeElement)) document.activeElement.blur();
      sheet.close();
    }
    selectTab(placing ? 'build' : undefined);
  }
  function resetMapSelection() {
    mapSelection = null;
    delete sheet.dataset.mapSide;
    sheet.style.removeProperty('--map-sheet-room');
  }
  function nextInterrupt() {
    if (saveConflict) return;
    if (state.result) { stopPlacement(); open('result'); }
    else if (state.event) open('event');
    else {
      const offer = pendingLevelUp;
      pendingLevelUp = null;
      if (state.offers.includes(offer)) showLevelUp(offer);
      else close();
    }
  }
  function guarded() { return panel === 'event' || panel === 'saveConflict'; }
  function title(name) { $('sheet-title').textContent = name; }
  function description(text) { body.append(el('p', text)); }
  function section(name) { body.append(el('h3', name)); }
  function put(...buttons) { body.append(...buttons); }
  function openWork(id) {
    if (id !== undefined) workPerson = id;
    open('work');
  }
  function openWorkBranch(branch = null) {
    workBranch = branch;
    open('workBranch');
  }
  function openGear(id = gearPerson, slot = 'weapon') {
    gearPerson = id;
    gearSlot = slot;
    open('gear');
  }
  function paintGear() {
    title('Снаряжение');
    const crew = C.living(state), person = crew.find(c => c.id === gearPerson) ?? crew[0];
    if (!person) return;
    gearPerson = person.id;
    const people = el('div', undefined, 'work-people');
    people.setAttribute('role', 'group');
    people.setAttribute('aria-label', 'Кому назначить снаряжение');
    for (const c of crew) {
      const tab = el('button', undefined, 'work-person');
      tab.setAttribute('aria-pressed', String(c === person));
      tab.append(portraitFor(c), el('span', c.name));
      tab.onclick = () => openGear(c.id, gearSlot);
      people.append(tab);
    }
    put(people);
    const slot = gearSlot;
    const wardrobe = el('div', undefined, 'wardrobe');
    const model = el('div', undefined, 'outfit');
    const slots = el('div', undefined, 'equipment-slots');
    const tabs = Object.entries(C.equipmentSlots).map(([id, name]) => {
      const tab = el('button', undefined, 'equipment-slot');
      tab.dataset.slot = id;
      tab.setAttribute('aria-pressed', String(slot === id));
      tab.onclick = () => { gearSlot = id; paintSheet(); };
      slots.append(tab);
      return { tab, id, name };
    });
    wardrobe.append(model, slots);
    let look;
    const worn = el('p'), waiting = el('p', undefined, 'gear-wait');
    put(wardrobe, worn, waiting);
    const automatic=el('small');
    put(automatic);
    function request(kind) {
      if (C.setEquipmentOrder(state, person.id, kind, slot)) { save(); updatePanel(); }
    }
    const choices = Object.entries(C.equipment).filter(([, item]) => item.slot === slot).map(([kind, item]) => {
      const info = Object.entries(item.cost).map(([key, quantity]) => quantity + ' ' + C.haulLabels[key]).join(' · ');
      const button = action(item.name, item.detail + ' ' + info + '.', () => request(kind), 'gear-option');
      button.prepend(A.itemArt(kind));
      return { kind, button };
    });
    const cancel = action('Отменить заказ', '', () => request(null));
    const remove = action('Снять снаряжение', 'Оставит предмет на земле', () => {
      if (C.unequip(state, person.id, slot)) { save(); updatePanel(); }
    });
    const plan = action('Поставить верстак снаряжения', '3 клетки · 7 древесины', () => selectTool('gearBench'));
    put(cancel, remove, ...choices.map(({ button }) => button), plan);
    updatePanel = () => {
      if (person.dead) { paintSheet(); return; }
      const key = outfitKey(person);
      if (look !== key) { look = key; model.replaceChildren(A.outfitPreview(person, state.weather, state.color)); }
      for (const { id, tab, name } of tabs) {
        const item = C.equipped(person, id), pending = C.equipmentOrder(person, id);
        const value = [item, pending].join('/');
        if (tab.dataset.items === value) continue;
        tab.dataset.items = value;
        tab.classList.toggle('pending', !!pending);
        const label = el('span', item ? C.equipment[item].name : pending ? 'Заказано' : 'Свободно');
        tab.replaceChildren(el('b', name), label);
        if (item || pending) tab.prepend(A.itemArt(item ?? pending));
      }
      const equipped = C.equipped(person, slot), order = C.equipmentOrder(person, slot);
      automatic.hidden=slot!=='weapon' || !person.combatRole;
      if (!automatic.hidden) automatic.textContent='Роль · '+C.combatRoles[person.combatRole].name+
        '. Ручной заказ, отмена или снятие оружия отключат автоподбор.';
      const current = equipped ? 'Надето · ' + C.equipment[equipped].name :
        slot === 'weapon' ? 'Оружие не выбрано' : C.equipmentSlots[slot] + ' · Выберите предмет';
      if (worn.textContent !== current) worn.textContent = current;
      const status = C.gearStatus(state, person, slot);
      const label = status ? C.equipment[order].name + ' · ' + gearPendingLabels[status] : '';
      waiting.hidden = !status;
      if (waiting.textContent !== label) waiting.textContent = label;
      for (const { kind, button } of choices) {
        const research=C.equipment[kind].research;
        button.hidden=!!research && !state.research?.completed?.includes(research) && equipped!==kind;
        button.disabled = !!state.result || equipped === kind || order === kind;
        button.classList.toggle('chosen', equipped === kind || order === kind);
      }
      cancel.hidden = !status || !!state.result;
      remove.hidden = !equipped || !!state.result;
      remove.disabled = !!(person.task?.job === 'engage' || person.defense || person.task?.job === 'guard' || C.journeyOf(state, person));
      plan.hidden = !!state.result || C.gearBenchPlanned(state);
    };
    updatePanel();
  }
  function missingWorker(branch) {
    if (!branch || state.result || C.campCrew(state).some(c => C.workPriority(c, branch))) return;
    put(action('Назначить исполнителя', 'В лагере сейчас ни у кого не включена эта работа.', () => openWorkBranch(branch)));
  }
  function workOptions(person, job, label) {
    const options = el('div', undefined, 'work-options');
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', label);
    for (const value of [1, 2, 3, 0]) {
      const button = el('button', value || '×');
      button.dataset.priority = value;
      button.setAttribute('aria-label', label + ' · ' + C.workPriorities[value]);
      button.setAttribute('aria-pressed', String(C.workPriority(person, job) === value));
      button.disabled = !!state.result || person.dead;
      button.onclick = () => {
        const training = teaching() && guide.current==='work' && job==='build' && value===1;
        if (!command({ kind: 'work', person: person.id, job, priority: value })) return;
        for (const option of options.children) option.setAttribute('aria-pressed', String(option === button));
        save(); hud(); updatePanel?.();
        if (training && guide.current!=='work') close();
      };
      options.append(button);
    }
    return options;
  }
  function sleepTime(key) {
    const start=C.shifts[key].start;
    return clockLabel(start)+'–'+clockLabel(start+C.sleepSchedule.duration);
  }
  function sleepEffect(c) {
    if (C.tired(c)) return 'Недосып · работа медленнее на 15%, настроение падает.';
    if (C.rested(state,c)) return 'Бодрость до '+clockLabel(c.restedUntil)+' · работа быстрее на 25%, переноска быстрее на треть. После сытной еды настроение восстанавливается до 60.';
    return 'Четыре часа сна подряд дают бодрость на 16 часов.';
  }
  function shiftPicker(c) {
    const card=el('details',undefined,'shift-picker'), summary=el('summary');
    const grid=el('div'), status=el('p'), post=action('Пост обороны','',()=>openDefensePost(c.id));
    grid.setAttribute('role','group');
    grid.setAttribute('aria-label','Смена · '+c.name);
    status.setAttribute('aria-live','polite');
    for (const [key,shift] of Object.entries(C.shifts)) {
      const option=el('button');
      option.dataset.shift=key;
      option.append(el('b',shift.name),el('small','Сон '+sleepTime(key)));
      option.onclick=()=>{
        if (command({kind:'shift',person:c.id,shift:key})) { save(); hud(); refresh(); }
      };
      grid.append(option);
    }
    card.append(summary,grid,status,post);
    function refresh() {
      const key=C.shiftOf(c), watch=key==='watch', tired=C.tired(c);
      const label='Распорядок · '+C.shifts[key].name+' · сон '+sleepTime(key)+(tired?' · Недосып':'');
      if (summary.textContent!==label) summary.textContent=label;
      for (const option of grid.children) {
        option.setAttribute('aria-pressed',String(key===option.dataset.shift));
        option.disabled=c.dead || !!state.result;
      }
      post.hidden=!watch;
      let text='';
      if (watch) {
        const plan=C.guardPlanEntry(state,c);
        post.firstElementChild.textContent=plan.pos==null?'Назначить пост':'Проверить пост';
        text='Караул 22:00–06:00. В полночь и в 03:00 короткий обход с фонарём. '+(!C.workPriority(c,'combat')?'Включите бой в списке работ.':
          plan.pos==null?'Без поста житель работает в ночную смену.':
          plan.status==='blocked'?'Пост перекрыт. Выберите другую клетку.':
          c.watchRecall===Math.floor(state.tick/C.DAY)?'Сегодня караул отменён.':'Пост назначен.');
      }
      const note=[text,sleepEffect(c),
        'Спасение, тушение пожара и ваши приказы важнее сна.'].filter(Boolean).join(' ');
      if (status.textContent!==note) status.textContent=note;
    }
    refresh();
    return {card,refresh};
  }
  function paintWork() {
    title('Назначение работ');
    const crew = C.living(state);
    const person = crew.find(c => c.id === workPerson) ?? crew[0];
    if (!person) { description('В лагере больше некому работать.'); return; }
    const overview = el('div', undefined, 'work-overview');
    overview.append(action('По видам работ', '', () => openWorkBranch()));
    put(overview);
    workPerson = person.id;
    const people = el('div', undefined, 'work-people');
    people.setAttribute('role', 'group');
    people.setAttribute('aria-label', 'Кому назначить работу');
    if (crew.length > 8) {
      const search = el('input', undefined, 'resident-search');
      search.type = 'search';
      search.placeholder = 'Имя или профессия · ' + crew.length;
      search.setAttribute('aria-label', 'Найти поселенца');
      const noMatches = el('p', 'Никого не нашли');
      noMatches.hidden = true;
      search.oninput = () => {
        const query = search.value.trim().toLocaleLowerCase('ru');
        let matches = 0;
        crew.forEach((c, i) => {
          const hit = (c.name + ' ' + C.jobs[c.job]).toLocaleLowerCase('ru').includes(query);
          people.children[i].hidden = !hit;
          if (hit) matches++;
        });
        people.scrollLeft = 0;
        noMatches.hidden = matches > 0;
      };
      overview.append(search, noMatches);
    }
    for (const c of crew) {
      const button = el('button', undefined, 'work-person');
      button.setAttribute('aria-pressed', String(c === person));
      button.append(portraitFor(c), el('span', c.name));
      button.onclick = () => openWork(c.id);
      people.append(button);
    }
    const assignment = el('p');
    const shift=shiftPicker(person);
    overview.append(people, assignment, shift.card, el('p', '1 — высокий · 2 — обычный · 3 — низкий · × — выключен', 'work-legend'));
    const rows = el('div', undefined, 'work-list');
    const refresh = [shift.refresh,() => {
      const text = person.dead ? 'Погиб в долине' : C.away(state, person) ? 'В походе · назначения действуют по возвращении' :
        taskLabel(person.task) + ' · ' + C.jobs[person.job];
      if (assignment.textContent !== text) assignment.textContent = text;
    }];
    for (const [job, info] of Object.entries(C.workTypes)) {
      const skill = person.skills[job];
      const row = el('div', undefined, 'work-row');
      row.dataset.workType = job;
      row.title = info.detail;
      const heading = el('div', undefined, 'work-title');
      heading.append(trailIcon(info.icon), el('strong', info.name));
      if (info.skill === false) {
        row.append(heading, workOptions(person, job, info.name));
        rows.append(row);
        continue;
      }
      const xp = el('small', '', 'work-xp'), progress = meter(0, false);
      const skillInfo = el('div', undefined, 'work-skill');
      skillInfo.append(heading, xp, progress);
      refresh.push(() => {
        const text = 'Ур. ' + skill.level + ' · ' + skill.xp + '/' + C.xpTarget(skill.level);
        if (xp.textContent !== text) {
          xp.textContent = text;
          progress.firstElementChild.style.width = Math.min(100, 100 * skill.xp / C.xpTarget(skill.level)) + '%';
        }
      });
      row.append(skillInfo, workOptions(person, job, info.name));
      rows.append(row);
    }
    put(rows);
    const chosen = people.querySelector('[aria-pressed=true]');
    if (chosen) people.scrollLeft = chosen.offsetLeft - people.offsetLeft - (people.clientWidth - chosen.offsetWidth) / 2;
    updatePanel = () => refresh.forEach(update => update());
    updatePanel();
  }
  function paintWorkBranches() {
    const info = C.workTypes[workBranch];
    title(info?.name ?? 'Работы по виду');
    put(action(info ? 'Все виды работ' : 'По поселенцам', '', () => info ? openWorkBranch() : openWork()));
    if (!info) {
      const buttons = Object.entries(C.workTypes).map(([job, branch]) => {
        const button = action(branch.name, 'Назначения', () => openWorkBranch(job));
        put(button);
        return { job, detail: button.lastElementChild };
      });
      updatePanel = () => {
        const crew = C.campCrew(state).filter(person => !person.casualty);
        for (const { job, detail } of buttons) {
          const assigned = crew.filter(person => C.workPriority(person, job)).length;
          const text = assigned ? 'Назначено в лагере · ' + assigned : 'В лагере никто не назначен';
          if (detail.textContent !== text) detail.textContent = text;
        }
      };
    } else {
      description('1 — высокий · 2 — обычный · 3 — низкий · × — выключен');
      const crew = C.living(state);
      const list = el('div', undefined, 'work-list');
      const rows = crew.map(person => {
        const row = el('div', undefined, 'work-row');
        const label = el('div', undefined, 'branch-worker');
        const details = el('div', undefined, 'work-skill'), activity = el('small', undefined, 'work-xp');
        details.append(el('strong', person.name), activity);
        label.append(portraitFor(person), details);
        const options = workOptions(person, workBranch, person.name + ' · ' + info.name);
        row.append(label, options);
        const range=workBranch==='hunt' ? el('small',undefined,'hunt-range') : null;
        if (range) row.append(range);
        list.append(row);
        return { row, person, activity, range };
      });
      put(list);
      if (!crew.length) description('В лагере больше некому работать.');
      updatePanel = () => {
        for (const { row, person, activity, range } of rows) {
          row.hidden = person.dead;
          const craft = C.workType(person.task?.job, person.task?.project);
          const current = C.away(state, person) ? 'в походе' : craft === workBranch ? taskLabel(person.task) :
            person.casualty ? 'ранен' : person.task?.job === 'engage' ? 'атакует' : '';
          const label = info.skill === false ? current : 'Ур. ' + person.skills[workBranch].level + (current && !range ? ' · ' + current : '');
          if (range) {
            const text=huntRangeText(person)+(current?' · '+current:'');
            if (range.textContent!==text) range.textContent=text;
          }
          if (activity.textContent !== label) activity.textContent = label;
        }
      };
    }
    updatePanel();
  }
  const tripHours = ticks => plural(Math.ceil(ticks / 2), ['час', 'часа', 'часов']);
  function inspectRoute(id) {
    routeId = id;
    const scouts = C.living(state).filter(c => !c.sick && c.hp >= 55).sort((a, b) =>
      Number(b.job === 'forage') - Number(a.job === 'forage') || b.hp - a.hp);
    routeGuide = scouts[0]?.id ?? C.living(state)[0]?.id;
    open('route');
  }
  function tripState(trip) {
    if (trip.stage === 'walking') return 'Идёт к границе долины';
    if (trip.stage === 'encounter') return 'Ждёт решения';
    return (trip.stage === 'returning' ? 'Возвращается' : 'В пути') + ' · ещё ' +
      tripHours(Math.max(0, trip.due - state.tick));
  }
  function trailIcon(id) {
    const icon = el('i');
    icon.dataset.icon = id;
    A.icon(icon, id);
    return icon;
  }
  function paintTrails() {
    title('Походы');
    const trip = state.trails.active;
    if (trip) {
      const guide = state.colonists.find(c => c.id === trip.guide);
      description(guide.name + ' · ' + tripState(trip));
    } else description('Выберите место и отправьте одного поселенца. Остальные продолжат работу в лагере.');
    const mapOverview = action(overviewCamera ? 'Вернуться к прежнему виду' : 'Обзор долины', 'O / F8', toggleOverview);
    mapOverview.setAttribute('aria-keyshortcuts', 'O F8');
    put(mapOverview);
    put(action('Живность и рудники', 'Найти животных и залежи на карте', () => open('wildlife')));
    updatePanel = ferryLink();
    const sites = C.mapSites(state).filter(site => C.exploredCell(state, C.landmarkPosition(site)));
    const dens = sites.filter(site => site.id === 'wolfRun' || site.id === 'watchDen');
    if (dens.length) {
      section('Боевые вылазки');
      for (const den of dens) put(action(den.name, state.outposts[den.id].cleared ? 'Расчищено' : den.text, () => inspectDen(den.id)));
    }
    for (const location of state.trails.locations) {
      const route = T.routes[location.id];
      const visited = state.trails.completed.find(entry => entry.site === location.id);
      const label = visited ? 'Осмотрено · ' + T.supplies(visited.loot) : route.clue;
      const button = action(route.name, label, () => inspectRoute(location.id), 'trail-option' + (visited ? ' completed' : ''));
      const labels = el('span');
      labels.append(...button.childNodes);
      button.append(trailIcon(route.icon), labels);
      put(button);
    }
    if (!state.trails.locations.length) description('Из лагеря пока нет открытого пути за границу долины.');
    section('Места на карте');
    for (const site of sites.filter(site => !dens.includes(site))) put(action(site.name, site.text, () => {
      view.follow = null;
      target = C.landmarkPosition(site);
      recenter(target, true);
      close();
      message(site.name);
    }));
  }
  function ferryLabel(terms) {
    if (terms.shipment) {
      const remaining = terms.shipment.due - state.tick;
      return remaining > 0 ? 'Посылка через ' + tripHours(remaining) : 'Посылка ждёт безопасного прохода';
    }
    if (terms.credit) return 'Марфа предлагает помощь после нападения';
    if (terms.next) return (terms.joined ? 'Следующий обмен через ' : 'Вернуться к договору через ') + tripHours(terms.next);
    return terms.joined ? 'Доступен обмен припасами' : 'Марфа ждёт ответа';
  }
  function ferryLink() {
    const button = action('Переправа Марфы', ' ', () => open('ferry'));
    const refresh = () => {
      const terms = C.ferryStatus(state);
      button.hidden = !terms;
      if (!terms) return;
      const label = ferryLabel(terms);
      if (button.lastElementChild.textContent !== label) button.lastElementChild.textContent = label;
    };
    put(button);
    refresh();
    return refresh;
  }
  function paintFerry() {
    title('Переправа Марфы');
    if (!C.ferryStatus(state)) return;
    const status = el('p'), information = el('p');
    put(status, information);
    const introduction = el('p'), meet = action('Поселения и помощь',' ',() => open('factions'));
    put(introduction,meet);
    const orders = [['join', 'Помочь с ремонтом причала'], ['food', 'Заказать сушёное мясо'], ['medicine', 'Заказать лекарства']]
      .map(([kind, label]) => {
        const button = action(label, ' ', () => {
          if (C.sendFerryParcel(state, kind)) { save(); hud(); updatePanel(); }
        }, kind === 'join' ? 'primary' : '');
        put(button);
        return { kind, button };
      });
    updatePanel = () => {
      const terms = C.ferryStatus(state);
      introduction.hidden = !terms.introduction;
      if (introduction.textContent !== terms.introduction) introduction.textContent = terms.introduction;
      meet.hidden = !terms.neighbor;
      if (terms.neighbor && meet.lastElementChild.textContent !== terms.neighbor)
        meet.lastElementChild.textContent = terms.neighbor;
      const label = ferryLabel(terms);
      if (status.textContent !== label) status.textContent = label;
      const text = terms.shipment ? T.supplies(terms.shipment.goods) + '. Поселенцы заберут груз у лагеря.' : terms.reason ||
        (terms.joined ? 'После доставки переправа возобновляет обмен через трое суток.' :
          'Вы даёте древесину для ремонта. Марфа привозит первую посылку и открывает обмен. После следующего тяжёлого нападения можно разово попросить помощь.');
      if (information.textContent !== text) information.textContent = text;
      for (const { kind, button } of orders) {
        button.hidden = !!terms.shipment || terms.joined === (kind === 'join');
        button.disabled = !!terms.reason;
        const payment = terms.credit ? 'В счёт помощи' : terms.wood + ' древесины';
        const detail = payment + ' · через сутки ' + T.supplies(terms.parcels[kind]);
        if (button.lastElementChild.textContent !== detail) button.lastElementChild.textContent = detail;
      }
    };
    updatePanel();
  }
  function inspectDen(id, center = true) {
    if (!state.outposts[id]) return;
    patrolDen = id;
    view.follow = null;
    target = state.outposts[id].pos;
    if (center) recenter(target, true);
    open('patrol');
  }
  function paintPatrol() {
    const site = state.outposts[patrolDen];
    const info = C.mapSites(state).find(entry => entry.id === patrolDen);
    title(info.name);
    const status = el('p');
    put(status);
    const buttons = [];
    for (const person of C.living(state)) {
      const button = action(person.name, ' ', () => {
        const sent = person.patrol === site.pos ? C.recallPatrol(state, person.id) : C.assignPatrol(state, person.id, patrolDen);
        if (sent) { save(); updatePanel(); }
        else status.textContent = 'Нет доступного пути к логову.';
      });
      buttons.push([person, button]);
      put(button);
    }
    const follow = action('Следить за дозором', '', () => {
      const person = C.campCrew(state).find(c => c.patrol === site.pos);
      if (person) { view.follow = person.id; recenter(person.pos); close(); }
    }, 'primary');
    put(follow);
    updatePanel = () => {
      const wolves = C.activeAnimals(state).filter(animal => animal.den === patrolDen).length;
      const text = site.cleared ? 'Логово расчищено. Пища и железо ждут переноски.' :
        'Волков в логове: ' + wolves + '. В радиусе ' + info.unsafeRadius +
        ' клеток поселенцы откладывают работу. После расчистки они продолжат её сами.';
      if (status.textContent !== text) status.textContent = text;
      for (const [person, button] of buttons) {
        const assigned = person.patrol === site.pos;
        const available = !person.dead && !C.away(state, person) && person.hp >= 55 && C.workPriority(person, 'combat');
        button.disabled = !assigned && (!available || !!site.cleared || !!state.result);
        const label = assigned ? 'Отозвать из дозора' : available ? 'Отправить в дозор' : 'Недоступен для боя';
        if (button.lastElementChild.textContent !== label) button.lastElementChild.textContent = label;
      }
      follow.hidden = !C.campCrew(state).some(person => person.patrol === site.pos);
    };
    updatePanel();
  }
  function inspectAnimal(animal) {
    if (!C.domesticated(animal) && C.vision(state) && !C.vision(state).visible[animal.pos]) {
      message('Зверь скрылся. Проверьте следы в разделе «Живность и рудники».');
      return;
    }
    selectedAnimal = animal.id;
    target = animal.pos;
    view.follow = null;
    open('animal');
  }
  function inspectBody(key) {
    selectedBody = key;
    target = view.follow = null;
    open('body');
  }
  function deathDetails(death) {
    const time = Number.isInteger(death.tick) ? 'День ' + C.day(death) + ', ' + clockLabel(death.tick) + ' · ' : '';
    return time + C.deathReason(death);
  }
  function inspectFallen(c) {
    const key = 'body-' + c.id;
    if (!c.body) { focusPerson(c.id, false); return; }
    const pos = c.body.grave ?? C.bodyLocation(state, key)?.pos ?? c.pos;
    recenter(pos, true);
    selectedGroup.clear(); selected = null;
    inspectBody(key);
    hud();
  }
  function paintBody() {
    const key = selectedBody, person = C.bodyOwner(state, key), body = person.body;
    title(person.name + ' · тело');
    description(deathDetails(C.settlerDeath(state, person)));
    const place = el('p'), clothes = el('p'), gear = el('p'), status = el('p'), friends = el('p');
    put(place, clothes, gear, status, friends);
    function order(value) {
      if (C.setBodyOrder(state, key, value)) { save(); updatePanel(); }
    }
    const strip = action('Раздеть', 'Поселенец снимет одежду и оставит вещи рядом с телом.', () => order('strip'));
    const bury = action('Похоронить', 'Тело и оставшиеся на нём вещи перенесут в свободную могилу.', () => order('bury'));
    const cancel = action('Отменить приказ', '', () => order(null));
    const haul = action('Перенести на склад', 'Для переноса нужна складская зона с фильтром «Тела поселенцев».', () => {
      const location = C.bodyLocation(state, key);
      if (location && C.prioritizePile(state, location.pos, key)) { save(); updatePanel(); }
    });
    const plan = action('Разметить могилу', '1 клетка · без затрат', () => selectTool('grave'));
    const grave = action('Показать могилу', '', () => {
      target = body.grave;
      recenter(target);
      open('tile');
    });
    put(strip, bury, cancel, haul, plan, grave);
    if (body.grave === undefined) missingWorker('haul');
    updatePanel = () => {
      const buried = body.grave !== undefined, location = C.bodyLocation(state, key);
      const openGrave = !buried && C.hasOpenGrave(state);
      const mourners = C.mourners(state,person.id);
      friends.hidden = !mourners.length;
      if (mourners.length) friends.textContent = 'Смогут попрощаться у могилы · ' +
        mourners.slice(0,3).map(c=>c.name).join(', ') + (mourners.length>3 ? ' и ещё ' + (mourners.length-3) : '');
      const worker = C.campCrew(state).find(c => c.task?.key === key);
      const descriptions = [buried ? 'Похоронен' : location?.carrier ? 'Переносит ' + location.carrier.name :
        location?.stored ? 'На складе' : 'На земле', body.clothed ? 'В одежде' : 'Одежда снята',
        kitLabel(body) ? 'Снаряжение · ' + kitLabel(body) : '',
        body.order ? (body.order === 'strip' ? 'Раздеть' : 'Похоронить') + ' · ' + (worker?.name ??
          (body.order === 'bury' && !openGrave ? 'Нужна свободная могила' : 'Ждёт исполнителя')) :
          location?.item?.urgent ? 'Отмечено для переноса' : ''];
      [place, clothes, gear, status].forEach((node, index) => {
        const text = descriptions[index];
        if (node.textContent !== text) node.textContent = text;
        node.hidden = !text;
      });
      strip.hidden = buried || (!body.clothed && !body.gear) || !!state.result;
      strip.disabled = body.order === 'strip';
      bury.hidden = buried || !!state.result;
      bury.disabled = body.order === 'bury';
      cancel.hidden = !body.order || !!state.result;
      haul.hidden = buried || !!body.order || !location?.item || location.stored || location.item.urgent || !!state.result;
      plan.hidden = buried || openGrave || !!state.result;
      grave.hidden = !buried;
    };
    updatePanel();
  }
  function cargoButchering() {
    description('Из туши можно получить сырое мясо на разделочном столе.');
    if (!state.tiles.some(cell => cell.type === 'butcherTable' || C.blueprint(cell) === 'butcherTable'))
      put(action('Поставить разделочный стол', '5 древесины', () => selectTool('butcherTable'), '', !!state.result));
  }
  function cargoConditionText(item) {
    const condition = C.cargoCondition(state, item);
    if (!condition) return item.key.startsWith('body-') ? '' : 'Не портится при хранении.';
    const { percent, remaining } = condition;
    if (remaining === null) return 'Состояние · ' + percent + '% · сейчас не портится.';
    const time = remaining >= C.DAY ? reserveLabel(remaining / C.DAY) : 'около ' + tripHours(remaining);
    return 'Состояние · ' + percent + '% · до порчи ' + time + (time.endsWith('.') ? '' : '.');
  }
  function paintCargo() {
    const { item, stored } = selectedCargo;
    const key = item.key;
    const name = C.materials[key]?.[0] ?? C.equipment[C.equipmentItems[key]]?.name ?? C.meats[key]?.name ?? C.carcasses[key]?.name ??
      ({ food: 'Сырая еда', berries: 'Ягоды', meal: 'Готовые блюда', jerky: 'Сушёное мясо', meds: 'Лекарства' })[key] ?? C.cargoLabel(state, key) ?? 'Припасы';
    title(name.charAt(0).toUpperCase() + name.slice(1));
    section(stored ? 'Хранится в ячейке' : 'Груз на земле');
    const amount = el('p'), condition = el('p');
    const rating = el('p', undefined, 'object-beauty');
    put(amount, condition, rating);
    let prioritize;
    if (!stored) {
      prioritize = action('Перенести в первую очередь', '', () => {
        if (C.prioritizePile(state, item.pos, key)) save();
        updatePanel();
      });
      put(prioritize);
      missingWorker('haul');
    }
    if (C.carcasses[key]) cargoButchering();
    updatePanel = () => {
      if (!(stored ? state.stacks : state.piles).includes(item)) { close(); return; }
      const text = item.amount + (stored ? ' / ' + C.stackLimit(key) : '') + ' ' + C.cargoLabel(state, key) + (item.urgent ? ' · срочно' : '');
      if (amount.textContent !== text) amount.textContent = text;
      rating.textContent = 'Красота ' + signedValue(C.cargoBeauty(state, item, stored));
      const freshness = cargoConditionText(item);
      if (condition.textContent !== freshness) condition.textContent = freshness;
      if (prioritize) prioritize.hidden = !!item.urgent || !!state.result;
    };
    updatePanel();
  }
  const rescueDelays = {
    disabled: 'Включите работу «Медицина»', busy: 'Нет свободного медика',
    range: 'Нет медика в радиусе 20 клеток', blocked: 'Нет безопасного пути в пределах 20 клеток',
    late: 'Медики не успевают. Выберите кого-то ближе'
  };
  const rescueHours = ticks => (ticks / 2).toLocaleString('ru-RU') + ' ч';
  function casualtyText(status) {
    if (status.carrying) return `${status.worker} несёт раненого`;
    if (status.remaining === null) return 'Первая помощь оказана' +
      (status.worker ? ' · ' + status.worker + ' готовит переноску' : '');
    const time = ' · осталось ' + rescueHours(status.remaining);
    if (status.standby) return status.worker + (status.unsafe ? ' ждёт безопасного прохода' : ' готовится подойти') + time;
    if (status.unsafe) return 'Рядом противник' + time;
    if (!status.worker) return ['Ждёт помощи', rescueDelays[status.delay]].filter(Boolean).join(' · ') + time;
    if (status.stuck) return status.worker + ' не может пройти · проход занят' + time;
    const action = status.late ? 'задерживается' : status.emergency ? 'спешит на помощь' : 'идёт на помощь';
    return status.worker + ' ' + action + ' · помощь примерно через ' + rescueHours(status.eta) + time;
  }
  function illnessText(c) {
    const slowdown = Math.round((1-C.illnessWorkRate(state,c))*100);
    const duration = (c.sick/2).toLocaleString('ru-RU');
    const cause = c.ailment==='poisoning' && c.lastVomit ? ' · '+c.lastVomit.cause : '';
    return condition(c) + cause + ' · без лечения ещё ' + duration + ' ч · скорость работы −' + slowdown + '%';
  }
  function injuryCard(c) {
    const box = el('div',undefined,'injury-card');
    const effects = el('p'), estimate = el('p');
    const shift = action('Лёгкая смена',' ',() => {
      if (command({kind:'lightDuty',person:c.id,enabled:!c.lightDuty})) {
        save(); hud(); updatePanel();
      }
    });
    box.append(effects,estimate,shift);
    const hours = ticks => (ticks/2).toLocaleString('ru-RU') + ' ч';
    function refresh() {
      const info = C.injuryStatus(c);
      box.hidden = !info || c.dead || !!c.casualty || C.away(state,c);
      if (box.hidden) return;
      const labels = info.symptoms.join('. ');
      const times = 'До снятия ограничений · без нагрузки ' + hours(info.ordinary) +
        ', в кровати ' + hours(info.bed) + ', в лазарете ' + hours(info.hospital) +
        '. При постоянной нагрузке до ' + hours(info.loaded);
      if (effects.textContent !== labels) effects.textContent = labels;
      if (estimate.textContent !== times) estimate.textContent = times;
      shift.disabled = !C.canRecover(state,c) || C.crisis(c.task);
      const title = info.lightDuty ? 'Снять лёгкую смену' : 'Лёгкая смена';
      if (shift.firstChild.textContent !== title) {
        shift.firstChild.textContent = title;
      }
      const hint = info.lightDuty ? 'Снова разрешить тяжёлые работы' :
        'До восстановления исключить рубку, добычу, стройку и переноску. Прямые приказы сохраняются';
      if (shift.lastChild.textContent !== hint) shift.lastChild.textContent = hint;
      shift.classList.toggle('chosen', info.lightDuty);
      shift.setAttribute('aria-pressed',String(info.lightDuty));
    }
    return {box,refresh};
  }
  const treatmentLabel = ({worker,patient,task}) => (worker === patient ? 'Самолечение' : worker.name) +
    ' · ' + (task.hospital ? 'больничная кровать' : task.clinic ? 'лазарет' : 'встреча с пациентом') + ' · 1 лекарство';
  function callMedic(id) {
    const plan = C.medicalPlan(state,id);
    if (plan.reason) return message(plan.reason,true);
    if (command({kind:'treat',person:plan.worker.id,target:id})) { save(); hud(); updatePanel?.(); }
  }
  function rescuePicker(patient) {
    const box = el('div', undefined, 'rescue-picker');
    const select = el('select');
    select.setAttribute('aria-label', 'Выбрать спасателя');
    const order = { job:'rescue', target:patient.id };
    const send = action('Отправить на помощь', ' ', () => {
      const person = Number(select.value);
      if (command({kind:'carry', person, ...order})) {
        select.value = '';
        save();
        hud();
      } else message('Обстановка изменилась. Проверьте путь спасателя.');
      updatePanel?.();
    });
    box.append(select, send);
    let roster, preview;
    function refresh(status) {
      box.hidden = !status || status.carrying || status.unsafe || !!state.result;
      if (box.hidden) { preview = null; return; }
      const crew = C.campCrew(state).filter(c => !c.casualty);
      const ids = crew.map(c => c.id).join(',');
      if (ids !== roster) {
        roster = ids;
        const selected = select.value;
        const list = crew.sort((a,b) => C.distance(a.pos,patient.pos) - C.distance(b.pos,patient.pos));
        select.replaceChildren(new Option('Выбрать спасателя', ''), ...list.map(c => new Option(c.name, c.id)));
        select.value = list.some(c => String(c.id) === selected) ? selected : '';
        preview = null;
      }
      send.hidden = !select.value;
      if (send.hidden) { preview = null; return; }
      // Only preview the selected route. The simulation checks it again on dispatch.
      const key = [state.tick, select.value, status.worker, status.remaining].join('/');
      if (key === preview) return;
      preview = key;
      const {worker, reason, timing} = C.carryPlan(state, order, [Number(select.value)]);
      send.disabled = !worker;
      send.lastElementChild.textContent = reason || [
        timing ? 'Помощь примерно через ' + rescueHours(timing.eta) + ' · осталось ' + rescueHours(status.remaining) : 'Перенести в укрытие',
        worker?.task && 'Прервёт текущее дело',
        status.worker && 'Заменит другого спасателя'
      ].filter(Boolean).join(' · ');
    }
    select.addEventListener('change', () => refresh(C.casualtyStatus(state, patient)));
    return {box, refresh};
  }
  function paintTriage() {
    title('Раненые и больные');
    const supplies = el('p', undefined, 'shelter-status');
    description('Медики ждут безопасного прохода. Если времени мало, они могут помочь с соседней клетки. Нажмите на имя раненого, чтобы выбрать спасателя.');
    put(supplies);
    const empty = el('p', 'В лагере сейчас все здоровы.');
    const rows = state.colonists.map(c => {
      const button = action(c.name, '', () => focusPerson(c.id, true));
      const status = el('small');
      button.append(status);
      return { c, button, status };
    });
    const queue = el('div', undefined, 'care-queue');
    queue.append(...rows.map(({button})=>button));
    put(empty, queue, action('Назначить медиков', 'Выбрать поселенцев и приоритет работы', () => openWorkBranch('heal')));
    updatePanel = () => {
      if (rows.length !== state.colonists.length || rows.some(({c},i)=>c!==state.colonists[i])) { paintSheet(); return; }
      const stock = 'Лекарства · ' + state.stock.meds;
      if (supplies.textContent !== stock) supplies.textContent = stock;
      const sorted = rows.slice().sort(({c:a},{c:b}) =>
        (a.casualty && a.casualty.stabilizedAt == null ? a.casualty.deadline : Infinity) -
        (b.casualty && b.casualty.stabilizedAt == null ? b.casualty.deadline : Infinity) ||
        Number(!!b.casualty) - Number(!!a.casualty) || a.hp - b.hp);
      let count = 0;
      const medics = new Map(state.colonists.filter(c=>c.task?.job==='heal').map(c=>[c.task.patient,c.name]));
      for (const { c, button, status } of sorted) {
        const alert = healthAlerts.find(entry => entry.id === c.id);
        button.hidden = c.dead || C.away(state, c) || (!alert && !C.recoveryNeeded(c));
        if (button.hidden) continue;
        if (queue.children[count] !== button) queue.insertBefore(button,queue.children[count]);
        count++;
        const casualty = C.casualtyStatus(state, c);
        const treatment = medics.has(c.id) ? 'Лечит · ' + medics.get(c.id) : !state.stock.meds ? 'Нет лекарств' : 'Ожидает лечения';
        const injury = C.injuryStatus(c);
        const text = casualty ? casualtyText(casualty) : Math.floor(c.hp) + '% здоровья · ' +
          (c.sick ? illnessText(c) + ' · ' + treatment : healthReasonText(alert) || taskLabel(c.task)) +
          (injury ? ' · ' + (injury.lightDuty ? 'Лёгкая смена' : 'Травма') + ' · ' + tripHours(injury.ordinary) + ' без нагрузки' : '');
        button.classList.toggle('chosen', !!casualty);
        if (status.textContent !== text) status.textContent = text;
      }
      empty.hidden = count > 0;
    };
    updatePanel();
  }
  function paintThreat() {
    const threat = C.threatStatus(state);
    if (!threat) { paintThreatReport(); return; }
    title(threat.name);
    const status = el('p'), defense = el('p');
    put(status, defense);
    description({ raid: 'Налётчики ищут припасы и могут на несколько ходов взломать вход в укрытие.',
      pack: 'Стая преследует поселенцев. Закрытые двери и калитки задержат зверей, пока те не уйдут.',
      frenzy: 'Кабан нападает на тех, кто окажется рядом. Через некоторое время он успокоится.' }[threat.kind]);
    const guard = action('Выставить защиту', '', () => {
      stopPlacement();
      view.follow = null;
      recenter(C.guardStatus(state)?.pos ?? C.campPosition(state), true);
      moveTargeting = 'guard';
      close();
      message('Выберите точку обороны на карте', true);
    }, 'primary');
    const release = action('Отозвать защитников', '', () => {
      if (C.releaseGuard(state)) save();
      updatePanel();
    });
    const triage = action('Раненые и больные', '', () => open('triage'));
    const triageSummary = el('small');
    triage.append(triageSummary);
    put(action('План обороны', 'Именные посты и подготовка к тревоге', openDefense), guard, release, triage,
      action('Снаряжение', 'Одежда, оружие и заказы на верстаке', () => openGear()));
    const entrance = action('Показать вход под атакой', 'Удары по входу', () => {
      const breach = state.threats.active?.breach;
      if (!breach) return;
      view.follow = null;
      recenter(breach.pos, true);
      target = breach.pos;
      open('tile');
    });
    put(entrance);
    put(action('Показать на карте', '', () => {
      const current = C.threatStatus(state);
      if (!current) return;
      view.follow = null;
      recenter(current.pos, true);
      close();
    }));
    updatePanel = () => {
      const current = C.threatStatus(state);
      if (!current) { openThreatReport(); return; }
      const text = threatPhase(current) + ' · Противников ' + current.remaining + ' из ' + current.count;
      if (status.textContent !== text) status.textContent = text;
      const line = C.guardStatus(state);
      const available = C.availableGuards(state).length;
      const slingers = line ? C.campCrew(state).filter(c => c.task?.job === 'guard' && C.weaponKind(c) === 'sling').length : 0;
      const readiness = line ? `На позициях ${line.posts.filter(post => post.ready).length} из ${line.posts.length}` +
        (slingers ? ' · Пращники ' + slingers : '') :
        'Готовы к обороне · ' + available;
      const refuge = C.raidShelterStatus(state);
      const report = readiness + (refuge?.slots ? ' · В убежище ' + refuge.sheltered + (refuge.moving ? ' · идут ' + refuge.moving : '') : '');
      if (defense.textContent !== report) defense.textContent = report;
      entrance.hidden = !current.breach;
      if (current.breach) {
        const impacts = 'Удары по входу · ' + current.breach.progress + ' из ' + current.breach.required;
        if (entrance.lastElementChild.textContent !== impacts) entrance.lastElementChild.textContent = impacts;
      }
      const label = line ? 'Перенести позиции' : 'Выставить защиту';
      if (guard.firstElementChild.textContent !== label) guard.firstElementChild.textContent = label;
      guard.disabled = !available;
      release.hidden = !line;
      const casualties = C.campCrew(state).filter(c => c.casualty).length;
      const patients = casualties ? 'Нужен перенос · ' + casualties : '';
      triageSummary.hidden = !patients;
      if (triageSummary.textContent !== patients) triageSummary.textContent = patients;
    };
    updatePanel();
  }
  function openThreatReport() {
    const report = state.threats.report;
    if (report && !report.seen) { report.seen = true; save(); hud(); }
    open('threatReport');
  }
  function paintThreatReport() {
    title('После нападения');
    const report = state.threats.report;
    if (!report) return;
    description(report.name + ' · День ' + C.day(report) + ', ' + clockLabel(report.tick));
    description(report.text);
    const aftermath = el('div', undefined, 'brief-grid');
    for (const [label, value] of [['Порций унесено', report.stolen], ['Взломов входа', report.breaches],
      ['Получили ранения', report.people.length], ['Погибли', report.people.filter(person => person.death).length]]) {
      const item = el('div', undefined, 'brief-item');
      item.append(el('small', label), el('b', String(value)));
      aftermath.append(item);
    }
    put(aftermath);
    for (const person of report.people) {
      const c = state.colonists.find(c => c.id === person.id);
      if (!c) continue;
      const outcome = person.death ? deathDetails(person.death) :
        'Урон ' + Math.ceil(person.damage) + (person.downed ? ' · Понадобилась помощь' : '');
      put(action(person.name, outcome, () => c.dead ? inspectFallen(c) : focusPerson(c.id, true)));
    }
    if (report.combat?.length) {
      const combat = el('details', undefined, 'raid-combat');
      combat.append(el('summary', 'Действия отряда'));
      for (const person of report.combat) {
        const values = [person.damage && 'Нанесено ' + person.damage,
          person.prevented && 'Заблокировано ' + person.prevented + ' · ' + plural(person.blocks, ['блок', 'блока', 'блоков']),
          person.healed && 'Восстановлено ' + Math.round(person.healed) + ' здоровья · ' + plural(person.casts, ['лечение', 'лечения', 'лечений']),
          person.rallied && 'Держать строй · +' + Math.round(person.rallied) + ' здоровья',
          person.combos && 'Совместных ударов · ' + person.combos].filter(Boolean);
        if (!values.length) continue;
        const row = el('div', undefined, 'raid-combat-row');
        row.append(el('b', person.name), el('small', values.join(' · ')));
        combat.append(row);
      }
      if (combat.childElementCount > 1) put(combat);
    }
    put(action('Раненые и больные', 'Проверить лечение и перенос', () => open('triage')),
      action('Запасы пищи', 'Проверить оставшиеся припасы', () => open('materials')));
    if (C.ferryStatus(state)?.credit) ferryLink();
  }
  function openResearch(topic) {
    stopPlacement();
    open('research');
    if (typeof topic === 'string') {
      const card = body.querySelector('[data-topic="' + topic + '"]');
      if (card) {
        card.closest('details').open = true;
        card.scrollIntoView({ block: 'center' });
      }
    }
  }
  function openPower() {
    openResearch();
    const box = body.querySelector('.power-panel');
    box.open = true;
    box.scrollIntoView({ block: 'start' });
  }
  function manualClimateControls(pos, vent) {
    const box = el('div', undefined, 'manual-climate');
    const header = el('div'), label = el('strong',vent ? 'Проветривание' : 'Отопление');
    const degreesInside = el('b'), status = el('p'), hint = el('small');
    header.append(label,degreesInside);
    const options = vent ? {closed:'Закрыть',open:'Открыть',night:'На ночь'} :
      {off:'Погасить',low:'Слабый',high:'Сильный'};
    const row = el('div',undefined,'climate-modes');
    row.setAttribute('role','group');
    row.setAttribute('aria-label',vent ? 'Заслонка над дверью' : 'Сила огня');
    const buttons = Object.entries(options).map(([mode,text]) => {
      const button = el('button',text);
      button.onclick = () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        if (command({kind:'roomClimate',pos,mode})) { save(); updatePanel?.(); }
      };
      row.append(button);
      return {button,mode};
    });
    box.append(header,status,row,hint);
    put(box);
    return () => {
      const data = C.roomClimateControl(state,pos);
      box.hidden = !data;
      if (!data) return;
      degreesInside.textContent = data.temperature == null ? '' : degrees(data.temperature);
      status.textContent = data.reason + ' · На улице ' + degrees(data.outdoor);
      for (const {button,mode} of buttons) {
        button.disabled = !data.editable;
        button.setAttribute('aria-pressed',String(mode === data.mode));
      }
      hint.textContent = vent ? (data.mode === 'night' ?
        'С 18 до 6 ч жители проветривают, если снаружи прохладнее. Днём затеняют комнату.' :
        'Заслонка над дверью пропускает воздух. В жару открывайте её, когда снаружи прохладнее.') :
        data.rate ? '1 древесина на ' + data.units / data.rate / 2 + ' ч горения · Осталось ' +
          (Math.ceil(data.fuel / data.rate) / 2).toLocaleString('ru') + ' ч. Дрова поступают со склада.' :
          'Запас дров сохраняется. Сильный огонь расходует дрова вдвое быстрее.';
    };
  }
  function eveningControls(pos) {
    const box=el('div',undefined,'manual-climate evening-fire');
    const status=el('p'), toggle=action('Вечера у огня','',()=>{
      if (command({kind:'fireside',pos,enabled:state.fireside?.pos!==pos})) { save(); updatePanel?.(); }
    });
    status.setAttribute('aria-live','polite');
    box.append(el('strong','Вечера у огня · 18:00–22:00'),status,toggle,
      el('small','Сначала зовут семью. За час вместе настроение +5, отношения +1. Для растопки нужна 1 древесина. Горящий очаг дополнительных дров не требует.'));
    put(box);
    return ()=>{
      const active=state.fireside?.pos===pos;
      const text=C.firesideStatus(state,pos);
      if (text!==status.textContent) status.textContent=text;
      const label=active?'Отменить вечера':'Собираться у огня';
      if (toggle.firstElementChild.textContent!==label) toggle.firstElementChild.textContent=label;
      toggle.setAttribute('aria-pressed',String(active));
      toggle.disabled=!!state.result || state.tiles[pos].order==='dismantle';
    };
  }
  function warmRoomControls(pos) {
    const box = el('div', undefined, 'warm-room');
    const heading = el('div'), ready = el('p'), guests = el('p'), hint = el('small');
    heading.append(el('strong','Общая тёплая комната'));
    const toggle = action('', ' ', () => {
      const current = C.warmRoomStatus(state,pos);
      if (current && C.setWarmRoom(state,current.selected ? null : pos)) {
        save();
        updatePanel?.();
      }
    });
    const inspect = action('Показать отопление','',()=>{
      const source = C.warmRoomStatus(state,pos)?.source;
      if (source == null) return;
      target=source;
      view.follow=null;
      recenter(source);
      open('tile',null,source);
    });
    box.append(heading,ready,guests,toggle,hint,inspect);
    box.hidden = true;
    return {box,refresh(room) {
      const here = state.warmRoom === pos;
      const source = ['hearth','stove','heater'].includes(state.tiles[pos]?.type);
      const floor = ['grass','path','stump','platform'].includes(state.tiles[pos]?.type);
      box.hidden = !here && (!source && !floor || !room || room.partial);
      if (box.hidden) return;
      const r = C.warmRoomStatus(state,pos);
      box.hidden = !r || !r.selected && !source && r.source == null;
      if (box.hidden) return;
      ready.textContent = r.reason || (r.active ? (r.draft ? 'Сквозняк ослабляет защиту от холода.' : 'Комната согрета.') :
        state.threats.active && state.threats.active.phase !== 'retreat' ? 'Сначала нужно переждать нападение.' :
        'В мороз жители без постели начнут собираться в 22:30.');
      guests.hidden = !r.slots;
      guests.textContent = 'Мест на полу ' + r.slots + ' · свободно ' + r.available +
        (r.selected ? ' · идут ' + r.moving + ' · внутри ' + r.sheltered : '') +
        (r.names.length ? ' · ' + r.names.slice(0,4).join(', ') + (r.names.length > 4 ? '…' : '') : '');
      toggle.disabled = !!state.result || !r.selected && !!r.blocked;
      toggle.setAttribute('aria-pressed',String(r.selected));
      toggle.classList.toggle('chosen',r.selected);
      toggle.firstElementChild.textContent = r.selected ? 'Отменить сбор' : 'Собираться здесь';
      toggle.lastElementChild.textContent = r.selected ? 'Выбрано для морозных ночей' :
        state.warmRoom !== undefined ? 'Вместо прежней комнаты' : 'Ослабевшие получат место первыми';
      const care = state.warmCare;
      const name = id => state.colonists.find(c => c.id === id)?.name;
      hint.textContent = care && room?.cells?.has(care.pos) && state.tick - care.tick < C.DAY && name(care.helper) && name(care.person) ?
        'Поддержка в мороз · ' + name(care.helper) + ' рядом. ' + name(care.person) + ' · настроение +' +
          care.mood + ', отношения +' + care.relation + '.' :
        'Нужно от +8 °C. Раз за ночь здоровый сосед может поддержать ослабевшего. Это улучшает настроение и отношения.';
      inspect.hidden = source || r.source == null;
    }};
  }
  function thermostatControls(pos) {
    const controls = el('div', undefined, 'thermostat');
    const less = el('button', '−'), more = el('button', '+'), goal = el('strong'), toggle = el('button');
    less.setAttribute('aria-label', 'Снизить температуру');
    more.setAttribute('aria-label', 'Повысить температуру');
    const status = el('p'), power = action('Электросеть', ' ', openPower);
    const change = values => {
      if (command({ kind: 'thermostat', pos, ...values })) { save(); updatePanel(); }
    };
    less.onclick = () => change({ target: C.deviceStatus(state, pos).target - 1 });
    more.onclick = () => change({ target: C.deviceStatus(state, pos).target + 1 });
    toggle.onclick = () => change({ enabled: !C.deviceStatus(state, pos).enabled });
    controls.append(less, goal, more, toggle);
    put(status, controls, power);
    return () => {
      const d = C.deviceStatus(state, pos);
      if (!d) return;
      status.textContent = d.reason + (d.area ? ' · ' + d.area + ' кл.' : '') + (d.draft ? ' · Сквозняк' : '');
      goal.textContent = degrees(d.target);
      less.disabled = !d.editable || d.target <= d.min;
      more.disabled = !d.editable || d.target >= d.max;
      toggle.disabled = !d.editable;
      toggle.textContent = d.enabled ? 'Выключить' : 'Включить';
      toggle.setAttribute('aria-pressed', d.enabled);
      power.hidden = !d.editable;
      power.lastElementChild.textContent = 'Сеть ' + d.charge + '/' + C.gridStatus(state).capacity + ' · 1 энергия на 4 ч работы';
    };
  }
  function industryPanel() {
    const box = el('details', undefined, 'life-story power-panel');
    const heading = el('summary'), status = el('p'), recipe = el('p');
    const options = el('div', undefined, 'line-options');
    const run = order => { if (command(order)) { save(); updatePanel(); } };
    const sources = el('p'), daily = el('p'), hint = el('p');
    const build = action('Построить генератор', '3 меди · 6 энергии за 1 древесину', () => selectTool('generator'));
    const policy = [];
    function switches(key, labels) {
      const buttons = el('div', undefined, 'line-options ' + key);
      for (const [value, label] of Object.entries(labels)) {
        const button = action(label, '', () => run({ kind: 'power', [key]: value }));
        buttons.append(button);
        policy.push({ key, value, button });
      }
      return buttons;
    }
    const fuel = switches('fuelMode', { demand: 'По спросу', reserve: 'В запас', off: 'Не топить' });
    const supply = action('Снабжение цеха', ' ', () => {
      const current = C.industryStatus(state), run = current.supplyRun;
      if (run?.worker !== undefined) { focusPerson(run.worker,true); return; }
      if (run?.status === 'disabled') { openWorkBranch('haul'); return; }
      if (run?.status === 'warehouse' && run.spot === undefined) { open('stockpiles'); return; }
      if (run?.spot !== undefined && !state.result) {
        if (C.setOrder(state,run.spot,'stockpile')) {
          save();
          message('Склад у цеха размечен');
        }
        updatePanel();
        return;
      }
      const output = state.piles.find(item=>item.pos===current.outlet);
      if (output && !output.urgent && !state.result && C.prioritizePile(state,output.pos,output.key)) {
        save();
        updatePanel();
        return;
      }
      const pos = current.outlet ?? run?.source ?? current.station;
      if (pos===undefined) return;
      target=pos;
      view.follow=null;
      recenter(pos);
      open('tile',null,pos);
    },'line-supply');
    box.append(heading, sources, daily, build,
      switches('priority', { climate: 'Сначала климат', industry: 'Сначала цех' }),
      fuel, hint, el('strong', 'Автоматика'), status, supply, recipe, options);
    const rows = [...Object.entries(C.lines), [null, { name: 'Остановить' }]].map(([line, spec]) => {
      const button = action(spec.name, spec.recipe, () => run({ kind: 'industry', line }));
      options.append(button);
      return { button, line, spec };
    });
    const flight = action('Заказать грузовой рейс', ' ', () => run({ kind: 'flight' }));
    box.append(flight);
    put(box);
    return () => {
      box.hidden = !C.researchStatus(state, 'grid').completed;
      if (box.hidden) return;
      const plan = C.industryStatus(state);
      heading.textContent = 'Энергия ' + plan.charge + '/' + plan.capacity + ' · ' + (C.lines[plan.line]?.name ?? 'Автоматика');
      const oldStation = plan.legacy && C.researchStatus(state, 'atomic').completed;
      sources.textContent = plan.legacy ? 'Старая сеть · ' + (oldStation ? 'атомная станция' : 'встроенный генератор') +
        ' до постройки первого источника.' : 'Генераторы · готовы ' + plan.ready + ' из ' + plan.generators +
        ' · станции ' + plan.stations + ' · аккумуляторы ' + plan.batteries;
      const m = plan.meter;
      daily.textContent = m ? 'Сегодня +' + m.generated + ' энергии · дрова ' + m.wood +
        ' · климат −' + m.climate + ' · цех −' + m.industry + (m.flight ? ' · рейс −' + m.flight : '') : 'Сегодня расхода и выработки ещё не было.';
      build.hidden = !!(plan.generators || plan.stations || state.result || oldStation);
      fuel.hidden = hint.hidden = !plan.generators && (!plan.legacy || oldStation);
      hint.textContent = { demand: 'Тратит дрова, когда заряда не хватает.', reserve: 'Тратит дрова, когда есть место для 6 энергии.',
        off: 'Дрова сохраняются. Оборудование работает от запаса и станций.' }[plan.fuelMode];
      for (const { key, value, button } of policy) {
        const active = plan[key] === value;
        button.disabled = active || !!state.result;
        button.classList.toggle('chosen', active);
        button.setAttribute('aria-pressed', String(active));
      }
      status.textContent = plan.reason || 'Работает · партия раз в ' + plan.interval / 2 + ' ч.';
      supply.hidden = plan.station===undefined;
      if (!supply.hidden) {
        const trip = plan.supplyRun;
        const worker = trip && state.colonists.find(c=>c.id===trip.worker);
        const pile = state.piles.find(item=>item.pos===plan.outlet);
        const local = plan.nearby===undefined ? C.builds[C.lines[plan.line].site].name :
          'У цеха · ' + plan.nearby + ' / 2 ' + C.cargoLabel(state,C.lines[plan.line].input);
        let label = 'Показать цех', detail = local;
        if (worker) {
          label = 'Показать переносчика · ' + worker.name;
          const progress = trip.status==='paused' ? ' · ' + (worker.task ? taskLabel(worker.task) : 'ждёт пути') :
            (trip.status==='haul' ? ' · до сырья ' : ' · до склада ') + trip.steps + ' кл.';
          detail = trip.status==='isolated' ? 'Откройте проход или назначьте другого переносчика' :
            trip.amount + ' ' + C.cargoLabel(state,trip.key) + progress;
        } else if (trip?.status==='warehouse') {
          label = trip.spot!==undefined && !state.result ? 'Разметить склад у цеха' : 'Проверить склады';
          detail = 'Нужна свободная клетка для сырья в пределах ' + plan.reach + ' шагов';
        } else if (trip?.status==='disabled') label = 'Назначить переносчика';
        else if (trip?.status==='ready' && trip.source!==undefined) label = 'Показать сырьё';
        else if (trip?.status==='blocked') detail = 'Проверьте проход между складом и цехом';
        else if (plan.outlet!==undefined) {
          label = pile && !pile.urgent && !state.result ? 'Унести продукцию в первую очередь' : 'Показать место выгрузки';
          detail = pile ? pile.amount + ' ' + C.cargoLabel(state,pile.key) +
            (pile.urgent ? ' · срочная переноска' : ' · ждёт переноски') : 'Место занято складом';
        }
        supply.dataset.status = trip?.status ?? 'local';
        if (supply.firstElementChild.textContent!==label) supply.firstElementChild.textContent=label;
        if (supply.lastElementChild.textContent!==detail) supply.lastElementChild.textContent=detail;
      }
      recipe.textContent = '2 энергии на партию · готово партий ' + (state.grid?.batches ?? 0);
      for (const { line, button, spec } of rows) {
        const active = line === (state.grid?.line ?? null);
        button.hidden = !!spec.requires && !C.researchStatus(state, spec.requires).completed;
        button.disabled = active || !!state.result;
        button.classList.toggle('chosen', active && !!line);
        button.setAttribute('aria-pressed', String(active));
      }
      flight.hidden = !C.researchStatus(state, 'rockets').completed;
      const reason = C.flightStatus(state);
      flight.disabled = !!reason || !!state.result;
      flight.lastElementChild.textContent = reason || '6 энергии и 2 железа · через сутки 12 порций сушёного мяса и 4 лекарства';
    };
  }
  let foundryTopic;
  function openFoundry(id) {
    foundryTopic=id;
    open('foundry');
  }
  function paintFoundry() {
    const id=foundryTopic;
    title('Снабжение проекта');
    const heading=el('h3'), totals=el('div',undefined,'foundry-quote');
    const counters=['Металл','Руда','Древесина'].map(label=>{
      const box=el('div'), name=el('strong',label), value=el('b');
      box.append(name,value);
      totals.append(box);
      return (title,n,need)=>{
        name.textContent=title;
        value.textContent=n+' / '+need;
        box.dataset.short=String(n<need);
      };
    });
    const note=el('span'), status=el('p',undefined,'shelter-status');
    totals.append(note);
    put(heading,totals,status);
    function inspect(pos) {
      target=pos;
      view.follow=null;
      recenter(pos);
      open('tile',null,pos);
      frameJournalTarget(pos,true);
    }
    let plan;
    const perform = ok => {
      if (!ok) { message('Условия изменились. Проверьте проект.',true); updatePanel?.(); return; }
      save(); hud(); updatePanel?.();
    };
    const options=new Set(), shown=new Set();
    const option=(key,choose)=>{
      const button=action(' ',' ',choose);
      button.dataset.source=key;
      put(button);
      options.add(button);
      return (name,detail,disabled=false)=>{
        shown.add(button);
        if (button.firstChild.textContent!==name) button.firstChild.textContent=name;
        if (button.lastChild.textContent!==detail) button.lastChild.textContent=detail;
        button.disabled=disabled || !!state.result;
      };
    };
    const mine=option('ore',()=>{
      if (plan.mining!==undefined) inspect(plan.mining);
      else if (plan.vein) perform(C.queuePlacement(state,[plan.vein.pos],'mineArea'));
      else selectTool('mineArea');
    });
    const supplier=option('trade',()=>{
      const g=plan.incoming?.[0] ?? plan.pendingTrade ?? plan.offers?.[0];
      if (g) openTrade(g.id,plan.quote.ore);
      else open('factions');
    });
    const transfer=option('haul',()=>{
      const {pile,urgent,staffed}=plan.haul;
      if (!staffed) openWork();
      else if (urgent) inspect(pile);
      else perform(C.prioritizePile(state,pile,plan.quote.ore));
    });
    const fuel=option('wood',()=>selectTool('chopArea'));
    const forge=option('smelt',()=>{
      if (plan.station===undefined) {
        if (plan.planned!==undefined) inspect(plan.planned);
        else selectTool('smelter');
      } else if (plan.order || plan.line || state.tiles[plan.station].order || C.productionCell(state,plan.station)===undefined)
        inspect(plan.station);
      else perform(C.setSmelt(state,plan.station,plan.metal,plan.quote.remaining));
    });
    const work=option('work',()=>openWork());
    const begin=option('research',()=>perform(command({kind:'research',topic:id})));
    put(action('К исследованиям','Открыть проект и его требования',()=>openResearch(id)));
    const refresh=()=>{
      plan=C.foundryPlan(state,id);
      status.hidden=false;
      if (!plan) { totals.hidden=true; status.textContent='Выберите доступный проект в исследованиях.'; return; }
      const {project,metal,quote,haul,vein,order,station}=plan;
      heading.textContent=project.name;
      totals.hidden=!metal;
      if (!metal) {
        status.textContent=project.completed?'Исследование завершено. '+project.text :
          project.active?'Идёт исследование · '+project.progress+' / '+project.work :
          project.available?'Все материалы готовы. '+project.text :
          'Не хватает ещё · '+project.shortage.map(k=>materialsLabel(k,project.cost[k],project.stock[k])).join(' · ');
        if (project.available && !project.active && !project.completed) {
          const price=Object.entries(project.cost).map(([k,n])=>n+' '+C.materials[k][1]).join(' · ');
          begin('Исследовать · '+project.name,price?'На проект уйдёт '+price:'Продолжить работу');
        }
        return;
      }
      const {ore,oreFree,oreNeeded,woodFree,woodNeeded,remaining}=quote;
      counters[0](C.materials[metal][0],project.stock[metal],project.cost[metal]);
      counters[1]('Руда',oreFree,oreNeeded);
      counters[2]('Дрова',woodFree,woodNeeded);
      note.textContent='Свободно / нужно · '+C.materials[ore][0].toLowerCase()+' и дрова на '+plural(remaining,['плавку','плавки','плавки']);
      const incoming=plan.incoming?.[0], seller=plan.offers?.[0];
      const news=[];
      if (haul?.waiting) {
        news.push('На земле · '+haul.waiting);
        transfer(!haul.staffed?'Назначить носильщика':haul.urgent?'Показать груз':'Ускорить переноску',
          'Нужно перенести на склад · '+haul.waiting+' '+C.materials[ore][1]);
      }
      if (haul?.carried) news.push(haul.carrier+' несёт груз. В пути к складу · '+haul.carried);
      if (plan.mining!==undefined) mine('Добыча назначена','Показать жилу и работу горняка');
      else if (plan.missing) mine(vein?'Добыть рядом':'Найти месторождение',vein?
        'В жиле · '+vein.amount+' '+C.materials[ore][1]+' · от лагеря '+plural(vein.steps,['шаг','шага','шагов']):
        'Вблизи нет открытой жилы. Отметьте добычу на карте.');
      if (incoming) {
        supplier('В пути · '+incoming.name,incoming.amount+' '+C.materials[ore][1]+' · '+(incoming.blocked?'путь закрыт':
          incoming.transport==='ferry'?'переправа · '+dayAndTime(incoming.due):'несёт '+incoming.envoy));
      } else if (plan.pendingTrade) {
        supplier('Ждём ответа · '+plan.pendingTrade.name,'До '+dayAndTime(plan.pendingTrade.due)+' · руда ещё не отправлена');
      } else if (seller) {
        const cost=seller.after<0?'не хватит дров · '+(-seller.after):
          seller.after===0?'на дрова уйдёт весь остаток':'после плавки останется дров · '+seller.after;
        supplier((seller.human?'Предложить обмен · ':'Обмен · ')+seller.name,seller.amount+' '+C.materials[ore][1]+' за '+seller.cost+' древесины · '+
          (seller.transport==='ferry'?'по реке за сутки':seller.longWalk?'дальний путь':'пешком')+' · '+cost+
          (seller.alliance?'. Доверие вырастет до '+seller.trust+' — можно предложить союз.':''));
      } else if (plan.missing && C.knownFactions(state).length) supplier('Проверить поселения','Сейчас нет доступного обмена');
      if (woodFree<woodNeeded) fuel('Заготовить дрова','Для всех плавок не хватает · '+(woodNeeded-woodFree));
      if (order) {
        const worker=state.colonists.find(c=>c.id===order.worker);
        news.push(order.reason || (worker?.name ?? 'Мастер')+' работает у плавильни');
        forge('В очереди · '+C.materials[order.metal][0],'Осталось плавок · '+order.remaining+' · открыть плавильню');
      } else if (station===undefined) {
        forge(plan.planned===undefined?'Поставить плавильню':'Показать стройку','Нужна плавильня и рабочее место сбоку');
      } else if (plan.line) {
        forge('Автоматическая линия',plan.line.reason || 'Проверить выпуск металла');
      } else if (state.tiles[station].order || C.productionCell(state,station)===undefined) {
        forge('Проверить плавильню','Освободите место сбоку и завершите стройку');
      } else forge('Назначить плавку · '+remaining,'Получим от '+(remaining*2)+' '+C.materials[metal][1]+'. Мастер дождётся сырья.');
      if (order?.stage==='craft' || plan.mining!==undefined && !C.campCrew(state).some(c=>C.workPriority(c,'mine')))
        work('Назначить работы','Проверьте добычу, переноску и ремесло');
      status.hidden=!news.length;
      status.textContent=news.join(' · ');
    };
    updatePanel=()=>{
      shown.clear();
      refresh();
      for (const button of options) button.hidden=!shown.has(button);
    };
    updatePanel();
  }
  function paintResearch() {
    title('Исследования');
    const status = el('p'), era = el('div', undefined, 'era-heading');
    const period = el('strong'), countLabel = el('small');
    const jump = el('button');
    era.append(period, countLabel, jump);
    const bench = action('Поставить стол исследователя', '2 клетки · 6 древесины', () => selectTool('researchBench'));
    let blockedDesk;
    const inspect = action('Показать стол исследователя', 'Освободите рабочую клетку сбоку или перенесите стол', () => {
      target = blockedDesk;
      view.follow = null;
      recenter(target);
      open('tile', null, target);
    });
    put(era, status, bench, inspect);
    const refreshIndustry = industryPanel();
    const groups = C.eras.map((name, i) => {
      const box = el('details', undefined, 'life-story era-projects');
      const heading = el('summary');
      box.append(heading);
      put(box);
      return { box, heading, name, i, seen: false, total: 0 };
    });
    const rows = Object.entries(C.technologies).map(([id, tech]) => {
      const group = groups[tech.era ?? 0];
      group.total++;
      const structures = Object.keys(C.builds).filter(type => C.buildTopic(state, type) === id);
      const unlock = tech.plan ? T.plans[tech.plan].name : structures.map(type => C.builds[type].name).join(', ');
      const progress = el('small');
      const cost = el('small');
      const bar = meter(0, false);
      const button = action(tech.name, tech.text, () => {
        if (command({ kind: 'research', topic: state.research?.active === id ? null : id })) { save(); updatePanel(); }
      }, 'research-project');
      button.dataset.topic = id;
      if (structures.length && !tech.unlock) button.append(el('small', 'Постройки · ' + unlock));
      button.append(cost, progress, bar);
      const follow = structures.map(type => action('Построить · ' + C.builds[type].name, '', () => selectTool(type)));
      if (tech.plan) follow.push(action('Открыть походы', '', () => open('trails')));
      const supply = action('', ' ', () => {
        const step = C.researchSupply(state,C.researchStatus(state,id));
        if (step?.tool) selectTool(step.tool);
        else if (step?.pos !== undefined) {
          target = step.pos;
          view.follow = null;
          recenter(target);
          open('tile',null,target);
        }
      },'research-supply');
      const forge = action('Снабжение проекта','Руда, обмен с соседями и плавка',()=>openFoundry(id));
      forge.dataset.foundry=id;
      group.box.append(button, forge, supply, ...follow);
      return { id, button, progress, bar, follow, unlock, group, cost, supply, forge };
    });
    updatePanel = () => {
      const { count, blocked } = C.researchAccess(state);
      blockedDesk = blocked;
      inspect.hidden = blocked === undefined;
      const current = C.eraIndex(state);
      const active = state.research?.active;
      const completed = state.research?.completed ?? [];
      const focus = rows.find(row => row.id === active) ??
        rows.find(row => !completed.includes(row.id) && C.researchStatus(state, row.id).available) ??
        rows.find(row => !completed.includes(row.id));
      jump.hidden = !focus || current === 0;
      if (focus) {
        jump.textContent = (active ? 'В работе · ' : 'К проекту · ') + C.technologies[focus.id].name;
        jump.onclick = () => {
          focus.group.box.open = true;
          focus.button.scrollIntoView({ block: 'center' });
        };
      }
      period.textContent = C.eras[current];
      countLabel.textContent = 'Эпоха ' + (current + 1) + ' из ' + groups.length + ' · изучено ' + completed.length + ' из ' + rows.length;
      refreshIndustry();
      const workers = C.campCrew(state).filter(c => c.task?.job === 'research' && !c.task.path.length);
      const text = !count ? 'Для работы нужен стол исследователя.' : blocked !== undefined ?
        'Нет прохода к рабочему месту исследователя.' : !state.research?.active ? 'Выберите проект.' :
        workers.length ? 'За столом · ' + workers.map(c => c.name).join(', ') : 'Ждёт исследователя. Проверьте приоритет «Наука».';
      const hint = active && jump.hidden ? C.technologies[active].name + ' · ' + text : text;
      if (status.textContent !== hint) status.textContent = hint;
      bench.hidden = count > 0 || !!state.result;
      for (const group of groups) group.done = 0;
      for (const { id, button, progress, bar, follow, unlock, group, cost, supply, forge } of rows) {
        const project = C.researchStatus(state, id);
        forge.hidden = !!state.result || !!project.missing.length || !project.shortage.some(key=>C.recipes[key]);
        const step = !state.result && C.researchSupply(state,project);
        supply.hidden = !step;
        if (step && supply.firstChild.textContent !== step.label) supply.firstChild.textContent = step.label;
        if (step && supply.lastChild.textContent !== step.detail) supply.lastChild.textContent = step.detail;
        if (project.completed) group.done++;
        if (!group.seen && (project.active || !project.completed && !project.missing.length ||
            group.i === 0 && current === 0)) { group.box.open = true; group.seen = true; }
        const prices = Object.entries(project.cost).map(([key, needed]) =>
          materialsLabel(key, needed, project.stock[key]));
        cost.hidden = !prices.length;
        if (prices.length) cost.textContent = 'При запуске · ' + prices.join(' · ');
        const percent = Math.floor(project.progress / project.work * 100);
        const label = project.completed ? 'Изучено' : project.active ? 'В работе · ' + percent + '%' :
          project.missing.length ? 'Сначала · ' + project.missing.map(key => C.technologies[key].name).join(', ') :
          project.shortage.length ? 'Не хватает материалов' :
          percent ? 'Приостановлено · ' + percent + '%' : project.unlock || project.plan ? 'Открывает · ' + unlock : 'Начать · ' + project.work + ' ед. работы';
        if (progress.textContent !== label) progress.textContent = label;
        bar.firstElementChild.style.width = percent + '%';
        button.disabled = project.completed || !project.available || !!state.result;
        button.classList.toggle('chosen', project.active);
        button.setAttribute('aria-pressed', String(project.active));
        for (const link of follow) link.hidden = !project.completed || !!state.result;
      }
      for (const group of groups) {
        group.heading.textContent = group.name + ' · ' + group.done + '/' + group.total;
        group.box.classList.toggle('current', group.i === current);
      }
    };
    updatePanel();
  }
  function materialsLabel(key, cost, stored) {
    return cost + ' ' + C.materials[key][1] + ' (свободно ' + stored + ')';
  }
  const gearPendingLabels = { pickup: 'Идёт за предметом', ready: 'Готово к получению', claimed: 'Предмет в пути', crafting: 'Ремесленник уже работает',
    bench: 'Нужен верстак снаряжения', materials: 'Ждёт материалы', queued: 'Ждёт свободного ремесленника' };
  function attackResponseControls(c) {
    const box=el('div',undefined,'attack-response');
    const buttons=el('div',undefined,'columns'), hint=el('small');
    buttons.setAttribute('role','group');
    buttons.setAttribute('aria-label','При нападении · '+c.name);
    for (const [response,label] of [['fight','Напасть'],['flee','Убегать']]) {
      const option=settingOption(label,false,()=>{
        if (command({kind:'attackResponse',person:c.id,response})) { save(); hud(); updatePanel(); }
      });
      option.dataset.response=response;
      buttons.append(option);
    }
    const roles=el('div',undefined,'combat-roles'), detail=el('small'), kit=el('small');
    roles.setAttribute('role','group');
    roles.setAttribute('aria-label','Боевая роль · '+c.name);
    for (const role of ['',...Object.keys(C.combatRoles)]) {
      const option=settingOption(role ? C.combatRoles[role].name : 'Вручную',false,()=>{
        if (command({kind:'combatRole',person:c.id,role:role || null})) { save(); hud(); updatePanel(); }
      });
      option.dataset.combatRole=role;
      if (role) option.prepend(ColonyAbilities.tactic(role));
      roles.append(option);
    }
    box.append(buttons,hint,el('b','Боевая роль'),roles,detail,kit);
    function refresh() {
      box.hidden=c.dead || !!state.result;
      if (box.hidden) return;
      const mode=C.attackResponse(c);
      for (const option of buttons.children) {
        const chosen=option.dataset.response===mode;
        option.setAttribute('aria-pressed',String(chosen));
        option.classList.toggle('chosen',chosen);
      }
      const text=c.drafted || c.task?.manual ? 'Сейчас выполняет ваш приказ' :
        c.task?.job==='guard' && !c.task.autoDefense ? 'Сейчас удерживает назначенный пост' :
        mode==='flee' ? 'Ищет убежище или отходит от врага' :
        !C.workPriority(c,'combat') ? 'Бой отключён в работах · будет укрываться' :
        c.casualty || c.recovery || c.hp<27 || c.energy<14 ? 'Сейчас слишком слаб для боя' :
        state.weather==='cold' ? 'В мороз перехватывает врага у лагеря или рядом с собой' :
        'Идёт на перехват или держит назначенный пост';
      if (hint.textContent!==text) hint.textContent=text;
      const role=c.combatRole ?? '';
      for (const option of roles.children) {
        const chosen=option.dataset.combatRole===role;
        option.setAttribute('aria-pressed',String(chosen));
        option.classList.toggle('chosen',chosen);
      }
      const active=C.equipment[c.gear], order=C.equipment[c.gearOrder];
      const info=role ? C.combatRoles[role].hint :
        'Оружие выбираете сами. Назначьте роль для заказа и улучшения на верстаке.';
      if (detail.textContent!==info) detail.textContent=info;
      let gear=order ? order.name+' · '+gearPendingLabels[C.gearStatus(state,c)] :
        active ? active.name+' · '+C.combatRoles[active.role].name : '';
      if (role) {
        const weapons=C.combatRoles[role].weapons;
        const tier=weapons.indexOf(c.gearOrder ?? c.gear);
        const next=tier>=0 && C.equipment[weapons[tier+1]];
        if (next) gear+=' · Затем '+next.item+' («'+C.technologies[next.roleResearch ?? next.research].name+'»)';
      }
      if (kit.textContent!==gear) kit.textContent=gear;
      kit.hidden=!gear;
    }
    return {box,refresh};
  }
  const guardPostLabels = {
    unassigned: 'Пост не назначен', planned: 'Готов выйти на пост', moving: 'Идёт на пост', ready: 'На посту',
    blocked: 'Клетка стала недоступна', unavailable: 'Сейчас не может выйти'
  };
  function openDefense() {
    stopPlacement();
    open('defense');
  }
  function openDefensePost(id) {
    defensePerson = id;
    const post = C.guardPlanPosts(state).find(entry => entry.id === id);
    if (post) {
      view.follow = null;
      recenter(post.pos);
      view.y -= view.height * .17;
      clampView();
    }
    open('defensePost');
  }
  function paintDefense() {
    title('План обороны');
    const order = action('Занять назначенные посты', 'Во время тревоги', () => {
      const count = C.deployGuardPlan(state);
      save(); hud(); updatePanel();
      dispatch.textContent = net?.playing ? 'Приказ отправлен' : count ? 'Идут на позиции · ' + count : 'К назначенным постам сейчас никто не может выйти.';
      dispatch.hidden = false;
    }, 'primary');
    const auto = action('Занимать посты автоматически', 'Один выход на каждую тревогу', () => {
      if (C.setGuardPlanAuto(state, !state.guardPlan?.auto)) { save(); updatePanel(); }
    });
    const recall = action('Отозвать защитников', 'Запланированные позиции сохранятся', () => {
      if (C.releaseGuard(state)) save();
      dispatch.hidden = true;
      updatePanel();
    });
    const dispatch = el('p');
    dispatch.hidden = true;
    dispatch.setAttribute('role', 'status');
    put(order, auto, recall, dispatch);
    const refuge = el('p');
    const chooseRefuge = action('Отметить убежище', 'Сюда уйдут те, кто выбрал «Убегать» или не может сражаться.', () => {
      stopPlacement();
      view.follow = null;
      recenter(C.raidShelterStatus(state)?.pos ?? C.campPosition(state), true);
      moveTargeting = 'raidShelter';
      close(); message('Укажите свободную клетку под крышей', true);
    }, '', !!state.result);
    const clearRefuge = action('Убрать отметку убежища', '', () => {
      if (C.setRaidShelter(state, null)) save();
      updatePanel();
    }, '', !!state.result);
    const locateRefuge = action('Показать убежище', '', () => {
      const position = C.raidShelterStatus(state)?.pos;
      if (position === undefined) return;
      recenter(position, true);
    });
    const refugeTools = el('div', undefined, 'columns');
    refugeTools.append(locateRefuge, clearRefuge);
    put(refuge, chooseRefuge, refugeTools);
    put(el('h3','Реакция на нападение'));
    const rows = C.living(state).map(c => ({ c, response:attackResponseControls(c),
      button: action(c.name, guardPostLabels.unassigned, () => openDefensePost(c.id)) }));
    for (const {button,response} of rows) put(button,response.box);
    const inspect = action('Показать посты на карте', '', () => {
      const [post] = C.guardPlanPosts(state);
      if (!post) return;
      stopPlacement();
      view.follow = null;
      recenter(post.pos, true);
      moveTargeting = 'inspectPosts';
      close();
      message('Выберите отмеченный пост', true);
    });
    const tools = el('div', undefined, 'columns');
    tools.append(inspect, action('Поставить плетёные заслоны', '', () => selectTool('barricade')));
    put(tools);
    updatePanel = () => {
      const threat = C.threatStatus(state);
      const anyPosts = C.guardPlanPosts(state).length > 0;
      inspect.disabled = !anyPosts;
      order.disabled = !threat || threat.phase === 'retreat' || !anyPosts;
      const need = !anyPosts ? 'Сначала назначьте пост поселенцу' : !threat || threat.phase === 'retreat' ?
        'Доступно во время тревоги' : 'Заменит текущие приказы обороны';
      if (order.lastElementChild.textContent !== need) order.lastElementChild.textContent = need;
      auto.setAttribute('aria-pressed', String(!!state.guardPlan?.auto));
      auto.classList.toggle('chosen', !!state.guardPlan?.auto);
      recall.hidden = !C.guardStatus(state);
      const shelter = C.raidShelterStatus(state);
      const refugeText = !shelter ? '' : !shelter.slots ? 'Убежище повреждено или занято.' :
        'Убежище · ' + plural(shelter.slots, ['место', 'места', 'мест']) +
        (shelter.sheltered || shelter.moving ? ' · укрылись ' + shelter.sheltered + ' · идут ' + shelter.moving : '');
      refuge.hidden = !shelter;
      refugeTools.hidden = !shelter;
      if (refuge.textContent !== refugeText) refuge.textContent = refugeText;
      const refugeLabel = shelter ? 'Перенести убежище' : 'Отметить убежище';
      if (chooseRefuge.firstElementChild.textContent !== refugeLabel) chooseRefuge.firstElementChild.textContent = refugeLabel;
      for (const { c, button, response } of rows) {
        response.refresh();
        const { pos, status } = C.guardPlanEntry(state, c);
        const gear = C.equipment[c.gear]?.name;
        const details = guardPostLabels[status] + (gear ? ' · ' + gear : '');
        if (button.lastElementChild.textContent !== details) button.lastElementChild.textContent = details;
        button.hidden = c.dead;
        button.classList.toggle('chosen', pos !== undefined);
      }
    };
    updatePanel();
  }
  function paintDefensePost() {
    const c = state.colonists.find(person => person.id === defensePerson);
    title(c.name + ' · Пост обороны');
    const status = el('p');
    const feedback = el('p');
    feedback.hidden = true;
    feedback.setAttribute('role', 'status');
    const deploy = action('Отправить на пост', '', () => {
      const count = C.deployGuardPlan(state, c.id);
      save(); hud(); updatePanel();
      feedback.hidden = !!count;
      if (!count) feedback.textContent = 'Клетка занята или к ней нет прохода.';
    }, 'primary');
    const pick = action('Назначить клетку поста', '', () => {
      const { pos } = C.guardPlanEntry(state, c);
      stopPlacement();
      view.follow = null;
      recenter(pos ?? (C.away(state, c) ? C.campPosition(state) : c.pos), true);
      moveTargeting = 'post';
      close();
      message('Выберите свободную клетку поста', true);
    });
    const remove = action('Убрать пост из плана', '', () => {
      if (C.removeGuardPost(state, c.id)) { save(); updatePanel(); }
    });
    const recall = action('Отозвать с позиции', '', () => {
      if (C.recallGuardPost(state, c.id)) { save(); updatePanel(); }
    });
    put(status, deploy, pick, remove, recall, feedback, action('Назад к плану обороны', '', openDefense));
    updatePanel = () => {
      const post = C.guardPlanEntry(state, c);
      const text = c.dead ? 'Поселенец погиб' : guardPostLabels[post.status] +
        (post.pos !== undefined && C.weaponKind(c) === 'sling' ? ' · точки на карте показывают линию броска' : '');
      if (status.textContent !== text) status.textContent = text;
      pick.disabled = c.dead;
      const threat = C.threatStatus(state);
      deploy.hidden = !threat || threat.phase === 'retreat' || post.pos === undefined || c.dead;
      deploy.disabled = post.status !== 'planned';
      remove.hidden = post.pos === undefined;
      recall.hidden = c.task?.job !== 'guard';
    };
    updatePanel();
  }
  const herdWarning = herd => 'Без крыши ' + herd.missing + ' · без второго пастуха ' + herd.withoutBackup;
  function huntRangeText(c) {
    const {search,pursuit}=C.huntLimits(c);
    return 'Поиск до '+search+' кл. · погоня до '+pursuit+' кл.';
  }
  function trailInfo(mark) {
    const age=state.tick-mark.tick;
    const freshness=state.tick>=mark.until?'Старый след · Чтение следов':age<4?'Свежий след':'След';
    const time=age===0?'только что':age===1?'полчаса назад':String(age/2).replace('.',',')+' ч назад';
    const report=mark.finder?mark.finder+' · «'+freshness+'»':freshness;
    return report+' · '+time+' · '+C.distance(mark.pos,C.campPosition(state))+' кл. от лагеря';
  }
  function paintTracks(box) {
    const signs=C.huntSigns(state), searches=state.huntSearches ?? [];
    box.hidden=!state.visionEnabled;
    if (box.hidden) return;
    const hunters=C.campCrew(state).filter(c=>!c.casualty && !c.drafted && C.workPriority(c,'hunt'));
    const alarm=state.threats.active && state.threats.active.phase!=='retreat';
    const hint=alarm?'Во время тревоги поиск приостановлен.':!hunters.length?'Назначьте охотника в работах.':
      state.weather==='storm' || state.weather==='rain'?'Дождь смывает следы. Начните со свежих.':
      !signs.length && !searches.length?'Следов пока не нашли. Чем ближе охотник и выше навык «Охота», тем легче заметить свежий след.':
      'Охотник ищет новые отпечатки, пока не увидит зверя. Кабан может дать отпор.';
    const rows=[...searches,...signs];
    const reach=C.campHuntRange(state);
    const outing=state.huntOuting, scout=state.colonists.find(c=>c.id===outing?.hunter);
    const block=outing?'':C.huntOutingBlock(state);
    const best=hunters.reduce((a,b)=>!a || C.huntLimits(b).search>C.huntLimits(a).search?b:a,null);
    const mixed=hunters.some(c=>C.huntLimits(c).pursuit<reach);
    const limits=best ? (mixed?'Максимум в группе · ':'')+huntRangeText(best)+' от лагеря. '+
      (mixed?'Дальность зависит от охотника.':'Без следов до '+String(C.huntLimits(best).search/2).replace('.',',')+' ч.') : '';
    const status=outing ? scout ? scout.name+(outing.recall?' возвращается в лагерь':' ищет дичь · '+huntRangeText(scout)) :
      'В очереди · ждём свободного охотника' : block || limits;
    // Keep the touch targets in place as the age of a print changes.
    const key=JSON.stringify([hint,status,reach,!!state.result,!!hunters.length,rows.map(m=>[m.animal,m.pos,m.tick,
      searches.includes(m),hunters.find(c=>c.task?.tracking===m.animal)?.id])]);
    if (box.dataset.key===key) {
      box.querySelectorAll('.game-trail button:first-child small').forEach((el,i)=>el.textContent=trailInfo(rows[i]));
      return;
    }
    box.dataset.key=key;
    box.replaceChildren(el('h3','По следам'),el('p',hint));
    let outingButton;
    if (outing || !searches.length) {
      const label=outing ? outing.recall?'Возвращается':scout?'Отозвать охотника':'Отменить выход' : 'Искать дичь';
      outingButton=action(label,status,()=>{
        const done=ok=>{
          if (ok) {save();hud();}
          else message('Обстановка изменилась. Проверьте условия выхода.');
          if (panel==='wildlife') paintTracks(box);
        };
        if (net?.playing) net.command('setHuntOuting',[!outing],done);
        else done(C.setHuntOuting(state,!outing));
      },outing || rows.length?'':'primary',!!block || !!outing?.recall || !!state.result);
      if (outing) box.append(outingButton);
    }
    const order=(mark,cancel)=>{
      const done=ok=>{
        if (ok) { save(); hud(); }
        else message('След уже недоступен. Проверьте обстановку.');
        if (panel==='wildlife') paintTracks(box);
      };
      const args=[mark.animal,cancel?null:mark.tick];
      if (net?.playing) net.command('trackGame',args,done);
      else done(C.trackGame(state,...args));
    };
    for (const mark of rows) {
      const active=searches.includes(mark);
      const hunter=hunters.find(c=>c.task?.tracking===mark.animal);
      const name=C.species[mark.kind].name;
      const row=el('div',undefined,'game-trail');
      const locate=action(active?(hunter?hunter.name+' выслеживает':'В очереди')+' · '+name:name+' · На карте',
        trailInfo(mark),()=>{close(); recenter(mark.pos,true);});
      const label=active?'Отозвать':'Выследить';
      const tooFar=C.distance(mark.pos,C.campPosition(state))>reach;
      const choose=action(label,active?'Снять поиск':tooFar?'Далеко · до '+reach+' кл.':mark.kind==='boar'?'Опасно':'Охота',()=>order(mark,active),
        active?'':'primary',!!state.result || !active && (!hunters.length || !!alarm || tooFar));
      choose.dataset.track=active?'cancel':'start';
      row.append(locate,choose);
      box.append(row);
    }
    if (!outing && outingButton) box.append(outingButton);
  }
  function paintWildlife(domestic = false) {
    title(domestic ? 'Домашние животные' : 'Живность и рудники');
    if (!domestic) {
      const tracks=el('div',undefined,'game-tracks');
      const currentHunter=()=>C.campCrew(state).find(c=>c.task?.job==='hunt' || c.task?.huntReturn);
      const followHunt=action('Следить за охотником',' ',()=>{
        const c=currentHunter();
        if (!c) return;
        view.follow=c.id;
        recenter(c.pos);
        close();
      });
      put(followHunt,tracks);
      let trailTick, currentSearches, currentOuting;
      section('Залежи');
      const deposits = C.accessibleDeposits(state);
      for (const [type, label] of [['copperVein', 'Медные жилы'], ['ironVein', 'Железные жилы'], ['boulder', 'Каменные залежи']]) {
        const spots = deposits[type];
        const next = spots.find(pos => !state.tiles[pos].order) ?? spots[0];
        put(action(label, 'Доступно · ' + spots.length, () => {
          target = next;
          recenter(next, true);
          open('tile');
        }, '', next === undefined));
      }
      put(action('Отметить берег для рыбалки', 'Выберите воду у доступного берега реки или пруда.', () => selectTool('fish'), '', !!state.result));
      section('Животные');
      const huntStatus = el('p');
      const huntToggle = action('Автоохота', 'Зайцы и олени · до одного выхода в сутки при запасе меньше 8 порций на жителя. Без разделочного стола с поваром охотник добудет около половины мяса. Походный нож даёт полный выход.', () => {
        if (C.setFoodHunt(state, !C.foodHuntEnabled(state))) save();
        updatePanel();
      }, '', !!state.result);
      const messages = { danger: 'Охота приостановлена до отбоя тревоги.', weather: 'Для выхода нужен светлый день без грозы и сильной жары.',
        building: 'Сначала достроят укрытие. Чтобы выделить охотника, поставьте ему приоритет 1.',
        harvest: 'Сейчас нужны руки на полях. Поставьте охотнику приоритет 1 или нажмите «Искать дичь».',
        hunter: 'Назначьте охотника.', processing: 'Уже есть цель для охоты.',
        covered: 'Запас пищи пока достаточен.', rest: 'Лагерь ждёт перед следующей охотой.', scouting: 'Выход на охоту · см. «По следам».',
        looking: 'Поселенцы ищут доступную добычу поблизости.' };
      const huntingJobs=action('Назначить охотника','Выбрать жителя и приоритет охоты',()=>openWorkBranch('hunt'));
      put(huntToggle, huntStatus, huntingJobs);
      updatePanel = () => {
        if (trailTick!==state.tick || currentSearches!==state.huntSearches || currentOuting!==state.huntOuting) {
          trailTick=state.tick;
          currentSearches=state.huntSearches;
          currentOuting=state.huntOuting;
          paintTracks(tracks);
        }
        const status = C.foodHuntStatus(state);
        huntingJobs.hidden=!['hunter','building','harvest'].includes(status);
        const hunter=currentHunter();
        followHunt.hidden=!hunter;
        if (hunter) {
          const label=hunter.name+' · '+taskLabel(hunter.task)+' · '+C.distance(hunter.pos,C.campPosition(state))+' кл. от лагеря';
          if (followHunt.lastElementChild.textContent!==label) followHunt.lastElementChild.textContent=label;
        }
        huntToggle.setAttribute('aria-pressed', String(C.foodHuntEnabled(state)));
        huntToggle.classList.toggle('chosen', C.foodHuntEnabled(state));
        huntStatus.hidden = status === 'off';
        const text = (status==='looking' && state.visionEnabled && C.huntOutingBlock(state)) || messages[status] || '';
        if (huntStatus.textContent !== text) huntStatus.textContent = text;
      };
      updatePanel();
    }
    const sight=C.vision(state);
    const animals = C.activeAnimals(state).filter(animal => domestic ? C.domesticated(animal) :
      !sight || sight.visible[animal.pos]);
    if (domestic && !animals.length) description('В лагере пока нет приручённых животных.');
    const readiness = domestic && C.herdReadiness(state);
    if (readiness) description(herdWarning(readiness));
    const herd = animals.map(animal => ({ animal, refuge:state.weather === 'storm' && C.herdRefuge(state,animal) }));
    if (domestic) herd.sort((a,b) => Number(!!b.refuge?.exposed) - Number(!!a.refuge?.exposed));
    for (const {animal, refuge} of herd) {
      const detail = refuge ? refuge.sheltered ? 'Под крышей' : refuge.seeking ? 'Идёт под крышу' :
        refuge.guide ? 'Пастух · ' + refuge.guide.name : 'Гроза · нужна крыша' :
        animal.pen !== undefined ? 'В загоне' : C.domesticated(animal) ? (C.animalBehavior[animal.behavior] ?? 'Ждёт загона') :
        animal.foodHunt ? 'Охота для запасов' : animal.order ? 'Есть задание' :
        C.animalBehavior[animal.behavior] ?? C.species[animal.kind].food + ' мяса после разделки' +
        (animal.kind === 'boar' ? ' · может отбиться' : '');
      const friend = domestic && C.animalMind(state,animal);
      const known = friend?.familiar ? friend.familiar.name + ' ' + friend.trust + '% · ' : '';
      put(action(C.animalName(animal), detail + ' · ' + known + C.distance(animal.pos, C.campPosition(state)) + ' кл. от лагеря', () => inspectAnimal(animal)));
    }
    if (domestic) {
      description('Замкните ограду, поставьте калитку и метку внутри. На каждую козу нужны четыре клетки. Накройте одну из них крышей на случай грозы.');
      put(action('Разметить ограду', '', () => selectTool('fence', true)),
        action('Поставить калитку', '', () => selectTool('fenceGate')),
        action('Поставить метку загона', '', () => selectTool('pen')));
    }
  }
  function paintAnimal() {
    const animal = state.animals.find(entry => entry.id === selectedAnimal);
    if (!animal) { title('Животное недоступно'); return; }
    const health = el('p'), behavior = el('p', undefined, 'animal-behavior'), status = el('p');
    const controls = el('div', undefined, 'animal-controls'), memory = el('p',undefined,'animal-memory');
    const refugeControls = el('div', undefined, 'animal-controls'), visits = el('div', undefined, 'animal-controls');
    let visitOpen = false, visitTick, visitKey;
    const visit = action('Познакомить с пастухом', 'Угощение · 1 порция растительного корма', () => {
      visitOpen = !visitOpen;
      visitTick = undefined;
      updateAnimalCard();
      if (visitOpen) visits.scrollIntoView({block:'nearest'});
    });
    const den = action('Логово и дозор','Пока рядом волки, пастухи и охотники откладывают работу.',() => {
      const id = C.animalWorkDen(state,animal);
      if (id) inspectDen(id);
      else updateAnimalCard();
    });
    put(health, behavior, memory, status, den, refugeControls, visit, visits,
      el('p','Красота ' + signedValue(animal.beauty ?? C.species[animal.kind].beauty),'object-beauty'), controls);
    let refugeTick, refugePlan, refugeKey;
    let phase = null, hunt, tame;
    function mark(order) {
      if (C.orderAnimal(state, animal.id, order)) { save(); close(); message('Задание добавлено в очередь'); }
    }
    function setText(node, text) {
      if (node.textContent !== text) node.textContent = text;
      node.hidden = !text;
    }
    function refreshVisits() {
      visit.hidden = phase !== 'pen' || state.weather === 'storm' || !!state.result;
      visits.hidden = visit.hidden || !visitOpen;
      if (visit.getAttribute('aria-expanded') !== String(!visits.hidden)) visit.setAttribute('aria-expanded',String(!visits.hidden));
      if (visits.hidden || visitTick === state.tick) return;
      visitTick = state.tick;
      const options = C.keeperVisit(state,animal);
      if (!options) return;
      const key = options.reason ? options.reason + options.wait : options.choices.map(c => c.id + '/' + animal.trust?.[c.id]).join(',');
      if (key === visitKey) return;
      visitKey = key;
      if (options.reason) {
        visits.replaceChildren(el('p',options.reason + (options.wait ? ' Следующее через ' + tripHours(options.wait) + '.' : '')));
        return;
      }
      visits.replaceChildren(el('p','Одно угощение в сутки. При доверии от 60% коза пойдёт за этим пастухом в грозу.'));
      for (const c of options.choices) {
        const score = animal.trust?.[c.id] ?? 0;
        const choice = action('Угостить · ' + c.name, 'Доверие ' + score + '% → ' + (score+20) + '%', () => {
          const reason = C.keeperVisit(state,animal,c.id)?.reason;
          if (reason) { message(reason); return; }
          if (!C.orderAnimal(state,animal.id,'visit',c.id)) {
            message('Сейчас встреча недоступна');
            return;
          }
          save();
          close();
          message(c.name + ' идёт за угощением');
        });
        visits.append(choice);
      }
    }
    updateAnimalCard = () => {
      target = animal.pos;
      if (!state.animals.includes(animal) || !C.domesticated(animal) && C.vision(state) && !C.vision(state).visible[animal.pos]) { close(); return; }
      const nextPhase = animal.defeated || animal.returnAt !== undefined ? 'gone' : animal.threat ? 'hostile' : animal.kind === 'wolf' ? 'wolf' :
        C.domesticated(animal) && (animal.handler ?? -1) !== C.colonyId(state) ? 'foreign' :
        animal.pen !== undefined ? 'pen' : C.domesticated(animal) ? 'loose' : animal.order ?? 'wild';
      const mind = C.animalMind(state,animal);
      const refuge = state.weather === 'storm' && C.herdRefuge(state,animal);
      if (refuge?.exposed && refugeTick !== state.tick) {
        refugeTick = state.tick;
        const plan = C.shelterPlan(state,animal);
        const keepers = plan?.keeper ? [plan.keeper,...refuge.keepers.filter(c => c !== plan.keeper)] : [];
        const key = keepers.map(c => c.id).join(',');
        if (key !== refugeKey) {
          refugeKey = key;
          refugeControls.replaceChildren();
          for (const keeper of keepers) {
            refugeControls.append(action('Отвести под крышу · ' + keeper.name,
              keepers.length > 1 ? 'Доверие ' + animal.trust[keeper.id] + '%' : 'Коза узнаёт голос и пойдёт за пастухом', () => {
                if (!C.shelterPlan(state,animal,keeper.id)?.task || !C.orderAnimal(state,animal.id,'shelter',keeper.id)) {
                  refugeTick = undefined;
                  updateAnimalCard();
                  message('Проверьте проход и свободные места под крышей');
                  return;
                }
                save();
                recenter(animal.pos);
                close();
                message(keeper.name + ' идёт за козой');
              }, 'primary'));
          }
        }
        refugePlan = plan;
      }
      refugeControls.hidden = !refuge?.exposed || !refugePlan?.task;
      const familiar = C.domesticated(animal) && animal.trust ? state.colonists.filter(c => !c.dead && animal.trust[c.id] > 0) : [];
      setText(memory,C.tameable(animal.kind) && nextPhase !== 'gone' ? [
        'Характер · ' + mind.nature, familiar.length > 1 ? 'Доверие · '+familiar.map(c => c.name+' '+animal.trust[c.id]+'%').join(', ') :
          mind.familiar ? mind.familiar.name+' · доверие '+mind.trust+'%' : 'Пока никому не доверяет',
        mind.fear ? 'Испуг · ' + tripHours(mind.fear) : mind.reaction
      ].filter(Boolean).join(' · ') : '');
      if (phase !== nextPhase) {
        phase = nextPhase;
        title(C.animalName(animal));
        controls.replaceChildren();
        if (phase === 'hostile') {
          controls.append(action('Сведения об угрозе', '', () => open('threat')));
        } else if (phase === 'wolf') {
          controls.append(action('Логово и дозор', '', () => inspectDen(animal.den)));
        } else if (phase === 'pen') {
          controls.append(action('Открыть загон', '', () => {
            target = animal.pen;
            recenter(target);
            open('tile');
          }));
        } else if (phase === 'wild') {
          hunt = action('Отметить для охоты', ' ', () => mark('hunt'), 'primary');
          controls.append(hunt);
          if (C.tameable(animal.kind)) {
            tame = action('Приручить', ' ', () => mark('tame'));
            controls.append(tame,action('Приглядеться издали','Без корма · позволяет привыкнуть к человеку',()=>mark('watch')),
              action('Оставить корм','1 пища · одна спокойная встреча',()=>mark('offer')));
          }
        } else if (phase === 'loose' && mind.familiar && mind.trust >= 60 && (animal.handler ?? -1) === -1) {
          controls.append(action('Позвать к себе · ' + mind.familiar.name,'В пределах 16 клеток, через открытый проход',()=>{
            if(C.orderAnimal(state,animal.id,'call',mind.familiar.id)) { save(); close(); }
            else message('Подведите знакомого пастуха ближе и проверьте, свободен ли зверь');
          }));
        } else if (phase === 'hunt' || phase === 'tame') {
          controls.append(action('Снять задание', '', () => {
            if (C.orderAnimal(state, animal.id, null)) save();
            updateAnimalCard();
          }));
        }
      }
      const hp = C.species[animal.kind].hp;
      den.hidden = !C.animalWorkDen(state,animal);
      refreshVisits();
      setText(health, hp && phase !== 'gone' ? 'Здоровье ' + C.animalHP(animal) + ' из ' + hp + '.' +
        (animal.kind === 'boar' ? ' Раненый кабан отвечает на удары.' : '') : '');
      setText(behavior, refuge?.sheltered ? 'Пережидает грозу под крышей.' : refuge?.exposed || refuge?.seeking ?
        'Гроза · доить можно только под крышей.' : phase === 'gone' || phase === 'pen' ? '' : C.animalBehavior[animal.behavior] ?? '');
      if (phase === 'hostile') setText(status, 'Угроза лагерю');
      else if (phase === 'foreign') setText(status,'Домашнее животное другого лагеря.');
      else if (phase === 'wolf') setText(status, 'Преследует поселенцев рядом с логовом.');
      else if (phase === 'wild') {
        setText(status, '');
        const restriction = C.animalRestriction(state, animal, 'hunt');
        hunt.disabled = !!restriction;
        setText(hunt.lastElementChild, restriction || C.species[animal.kind].food + ' мяса после разделки');
        if (tame) {
          const limitation = C.animalRestriction(state, animal, 'tame');
          tame.disabled = !!limitation;
          setText(tame.lastElementChild, limitation || 'Несколько встреч · до ' + C.tameCost + ' пищи · ' +
            (animal.kind === 'goat' ? 'понадобится закрытый загон' : 'будет сопровождать друга'));
          for (const [i,mode] of ['watch','offer'].entries()) controls.children[2+i].disabled=!!C.animalRestriction(state,animal,mode);
        }
      } else if (phase === 'gone') {
        setText(status, animal.defeated ? 'Волк повержен. Тушу можно разделать.' : 'Охота завершена. Тушу можно разделать на мясо.');
      } else if (refuge?.seeking) {
        setText(status,'Коза сама идёт под крышу.');
      } else if (refuge?.exposed) {
        const guide = refuge.guide;
        setText(status, guide ? guide.name + (guide.task.leading ? ' ведёт козу в загон.' : ' идёт за козой.') :
            refugePlan?.reason ?? (animal.pen !== undefined ? 'Здесь нет укрытия. Можно перевести козу в другой загон.' :
              'Коза вне загона. Знакомый пастух может отвести её в укрытие.'));
      } else if (phase === 'pen') {
        const handler = C.campCrew(state).find(c => ['feed', 'milk'].includes(c.task?.job) && c.task.animal === animal.id);
        const feed = C.livestockFeeding(state, animal);
        const ration = feed?.hungry ? (state.stock.food <= feed.reserve ? 'Коза ждёт корм. В лагере берегут последние запасы.' :
          'Коза ждёт растительный корм из запасов.') : '';
        setText(status, handler ? handler.name + ' · ' + taskLabel(handler.task) : ration || (state.tick >= (animal.milkAt ?? 0) ?
          state.stock.food >= C.protectedFood(state) ? 'Молоко готово. Пока еды достаточно, пастух откладывает дойку.' :
          'Молоко готово. Его соберёт поселенец с работой «Уход за животными».' :
          'Следующее молоко через ' + tripHours(animal.milkAt - state.tick) + '.'));
      } else if (phase === 'loose') {
        const worker = C.campCrew(state).find(c => c.task?.job === 'lead' && c.task.animal === animal.id);
        setText(status, animal.kind !== 'goat' ? 'Спутник · рядом с другом улучшает его досуг.' :
          worker ? worker.name + ' отводит козу в загон.' : 'Коза ждёт свободного загона и поселенца с работой «Уход за животными».');
      } else {
        const worker = C.living(state).find(c => c.task?.animal === animal.id);
        const orderLabel = phase === 'hunt' ? (animal.foodHunt ? 'Охота для пополнения запасов.' : 'Отмечено для охоты.') :
          animal.approach === 'watch' ? 'Наблюдение с расстояния.' : animal.approach === 'offer' ? 'Ждёт угощение.' : 'Отмечено для приручения.';
        setText(status, orderLabel +
          (worker ? ' Занимается ' + worker.name + '.' + (phase==='hunt'?' '+huntRangeText(worker):'') : ''));
      }
    };
    updateAnimalCard();
  }
  function paintRoute() {
    const route = T.routes[routeId];
    const location = state.trails.locations.find(entry => entry.id === routeId);
    title(route.name);
    description(route.clue);
    if (route.find) description('Здесь можно найти линзу для сигнальной башни.');
    put(action('Показать на карте', '', () => { view.follow = null; target = location.pos; recenter(location.pos); close(); }));
    const visited = state.trails.completed.find(entry => entry.site === routeId);
    const trip = state.trails.active;
    if (visited) {
      section('Находки');
      description(visited.guide + ' · ' + T.supplies(visited.loot) + (route.find ? ' · ' + route.find : '') +
        (visited.injured ? ' · вернулся с травмой' : ''));
    } else if (trip) {
      const guide = state.colonists.find(c => c.id === trip.guide);
      description(guide.name + ' · ' + T.routes[trip.site].name + ' · ' + tripState(trip));
      if (trip.site === routeId && ['walking', 'outbound'].includes(trip.stage)) {
        put(action('Позвать обратно', trip.stage === 'walking' ? 'Дорожная пища вернётся в запасы.' : 'Уйдёт время на обратный путь.',
          () => { if (C.recallJourney(state)) { save(); hud(); open('trails'); } }));
      }
    } else if (!state.result && routeGuide !== undefined) {
      section('Кого отправить');
      const guides = el('div', undefined, 'columns');
      for (const c of C.living(state)) {
        const specialty = C.jobs[c.job] + (c.job === 'forage' ? ' · ниже риск' : '');
        guides.append(action(c.name, condition(c) || specialty, () => { routeGuide = c.id; paintSheet(); },
          c.id === routeGuide ? 'chosen' : ''));
      }
      put(guides);
      section('Снаряжение');
      for (const [id, plan] of Object.entries(T.plans)) {
        const quote = C.journeyQuote(state, routeId, routeGuide, id);
        const risk = Math.round(T.odds(route.choices[1], id, quote.person) * 100);
        const label = quote.food + ' пищи · около ' + tripHours(quote.steps) +
          (plan.returnPace ? ' · обратно ' + tripHours(quote.inbound) : '') + ' · ' +
          (risk ? 'до ' + risk + '% риска травмы' : 'без риска травмы') + (quote.reason ? ' · ' + quote.reason : '');
        put(action(plan.name, label, () => {
          if (!C.sendJourney(state, routeId, routeGuide, id)) return;
          audio?.cue('dispatch');
          close(); save(); hud();
          message(state.pause ? 'Поход запланирован. Запустите время.' : 'Поселенец отправился к тропе.');
        }, id === 'quick' ? 'primary' : '', !!quote.reason));
      }
    }
  }
  function beaconControls() {
    if (net?.playing) return;
    const signal = C.signalStatus(state);
    if (signal.arrived) {
      description('Помощь прибыла. Можно эвакуироваться или продолжить развивать лагерь.');
      put(action('Эвакуироваться', signal.reason || 'Завершить экспедицию', () => {
        if (C.evacuate(state, meta)) { save(); nextInterrupt(); }
      }, 'primary', !!signal.reason));
    } else if (signal.remaining !== undefined) {
      const countdown = el('p');
      put(countdown);
      updatePanel = () => {
        const remaining = state.signal.due - state.tick;
        if (remaining <= 0) paintSheet();
        else countdown.textContent = 'Сигнал подан. Помощь придёт через ' + tripHours(remaining) + '.';
      };
      updatePanel();
    } else {
      put(action('Зажечь сигнальный огонь', signal.reason || signal.wood + ' древесины · помощь через сутки', () => {
        if (!C.lightSignal(state)) return;
        save(); hud(); close();
        message('Сигнал подан. Продержитесь ещё сутки.');
      }, 'primary', !!signal.reason));
    }
  }
  function briefing() {
    const report = C.settlementReport(state);
    const refreshSignal = updatePanel;
    const refreshReadiness = campReadinessCards(report, true);
    const supplies = el('div', undefined, 'brief-grid');
    for (const [key, value] of [
      ['Ночлег', lodgingText(report)],
      ['Пища на сутки', '≈ ' + report.foodPerDay + (state.rations === 'light' ? ' · экономия' : '')],
      ['Сырые припасы под крышей', C.roofedFood(state) + ' порций'],
      ['Склад', plural(report.storage, ['клетка', 'клетки', 'клеток'])]
    ]) {
      const item = el('div', undefined, 'brief-item');
      item.append(el('small', key), el('b', value));
      supplies.append(item);
    }
    put(supplies);
    const plan = el('p');
    put(plan);
    const children = action('Дети под опекой', ' ', () => showFamily());
    const refreshChildren = current => {
      const beds = supplies.firstElementChild.lastElementChild, text = lodgingText(current);
      if (beds.textContent !== text) beds.textContent = text;
      plan.hidden = !state.autoColony || !state.plan;
      if (!plan.hidden) plan.textContent = 'Автобот · ' + state.plan.goal;
      const count = state.children?.length ?? 0;
      const pairs = state.colonists.filter(p=>!p.dead && p.spouse != null && p.id < p.spouse).length;
      const expected = state.expecting?.length ?? 0;
      children.hidden = !count && !pairs && !expected;
      if (!children.hidden) {
        const heading = count ? 'Дети под опекой' : 'Семьи и дети';
        if (children.firstElementChild.textContent !== heading) children.firstElementChild.textContent = heading;
        const urgent = (state.children ?? []).filter(child => child.hungry || child.mentor == null);
        const label = urgent.length ? 'Нужна помощь · ' + urgent.map(c => c.name).join(', ') :
          ['Пар · ' + pairs,expected ? 'Ждут ребёнка · ' + expected : '',count ? 'Детей · ' + count : ''].filter(Boolean).join('   ');
        if (children.lastElementChild.textContent !== label) children.lastElementChild.textContent = label;
      }
    };
    put(children);
    refreshChildren(report);
    const lastThreat = action('Последнее нападение', ' ', openThreatReport);
    put(lastThreat);
    const refreshFerry = ferryLink();
    const refreshThreat = () => {
      const report = state.threats.report;
      lastThreat.hidden = !report;
      if (report) {
        const label = report.name + ' · День ' + C.day(report);
        if (lastThreat.lastElementChild.textContent !== label) lastThreat.lastElementChild.textContent = label;
      }
    };
    refreshThreat();
    section('Погода');
    const fireAlert = action('Показать пожар', ' ', () => {
      const fire = state.fires?.[0];
      if (!fire) return;
      target = fire.pos;
      view.follow = null;
      recenter(target);
      open('tile');
    }, 'primary');
    put(fireAlert);
    const refreshFire = () => {
      const count = state.fires?.length ?? 0;
      fireAlert.hidden = count === 0;
      const text = 'Горит · ' + plural(count, ['клетка', 'клетки', 'клеток']);
      if (fireAlert.lastElementChild.textContent !== text) fireAlert.lastElementChild.textContent = text;
    };
    refreshFire();
    const forecast = el('div', undefined, 'forecast');
    renderOutlook(forecast,report.outlook);
    updatePanel = () => {
      const current = C.settlementReport(state);
      if (current.outlook[0].day!==report.outlook[0].day || current.outlook[0].weather!==report.outlook[0].weather) {
        paintSheet();
        return;
      }
      refreshSignal?.(); refreshReadiness(current); refreshThreat(); refreshFerry(); refreshFire(); refreshChildren(current);
    };
    put(forecast);
    if (report.outlook.some(date => date.weather === 'storm')) {
      const herd = C.herdReadiness(state);
      if (herd && (herd.missing || herd.withoutBackup)) put(action('Подготовить стадо к грозе',
        herdWarning(herd), () => open('livestock')));
    }
    if (report.outlook.some(date => date.weather === 'cold') && C.fieldDirectory(state).some(zone => zone.crop !== 'roots')) {
      put(action('Подготовить поля к морозу', 'Проверить урожай и выбрать следующий посев', () => open('fields')));
    }
    const frostIn = report.nextCold === null ? null : report.nextCold - report.outlook[0].day;
    if (frostIn >= report.outlook.length) description('Следующий мороз через ' + plural(frostIn, ['день', 'дня', 'дней']) + '.');
    const suggestion = C.campSuggestion(state);
    if (suggestion?.type === 'body' || suggestion?.type === 'roof') {
      put(action(suggestion.type==='roof' ? 'Показать комнату без крыши' : 'Освободить кровать', suggestion.reason, () => {
        target = suggestion.pos;
        view.follow = null;
        recenter(target);
        open('tile');
      }));
    } else if (suggestion) {
      const building = C.project(suggestion.type);
      if (suggestion.pos === undefined) put(action(suggestion.type === 'wall' ? 'Разметить стены' : 'Отметить места для сна',
        suggestion.reason, () => selectTool(suggestion.type, suggestion.type === 'wall')));
      else put(action('В очередь · ' + building.name, suggestion.reason + (building.cost ? ' ' + building.cost + ' древесины.' : ''), () => {
        recenter(suggestion.pos);
        queueBuild(suggestion.pos, suggestion.type);
      }));
    }
  }
  function settlementLink() {
    const button = action('Постоянное поселение', ' ', () => open('settlement'));
    put(button);
    const refresh = updatePanel;
    updatePanel = () => {
      refresh?.();
      const project = state.homestead;
      const label = project?.completedAt !== undefined ? 'Долина стала домом' : project ? 'Лагерь готовится остаться' :
        C.day(state) <= C.WINTER_DAYS ? 'С оттепели · День ' + (C.WINTER_DAYS + 1) : 'Подготовить лагерь к следующей зиме';
      if (button.lastElementChild.textContent !== label) button.lastElementChild.textContent = label;
    };
    updatePanel();
  }
  function paintSettlement() {
    title('Постоянное поселение');
    description('Удержите доступный склад пищи, укрытие и здоровье поселенцев двое суток после оттепели.');
    const requirements = el('div', undefined, 'readiness-cards');
    const beds = action('Спальные места под крышей', ' ', () => {
      const suggestion = C.campSuggestion(state);
      if (['wall','sleepSpot','roof'].includes(suggestion?.type)) selectTool(suggestion.type, suggestion.type === 'wall');
      else if (suggestion?.type === 'mend') queueBuild(suggestion.pos, suggestion.type);
      else open('buildQueue');
    });
    const food = action('Пища под крышей', ' ', () => open('stockpiles'));
    const health = action('Здоровье поселенцев', ' ', () => open('triage'));
    requirements.append(beds, food, health);
    const stability = el('p');
    const harvest = action('Назначить фермеров', 'Выбрать поселенцев для посева и сбора урожая', () => openWorkBranch('farm'));
    const start = action('Готовить поселение', ' ', () => {
      if (C.startSettlement(state)) { save(); hud(); updatePanel(); }
    }, 'primary');
    const end = action('Завершить как поселение', ' ', () => {
      if (C.settle(state, meta)) { save(); hud(); nextInterrupt(); }
    }, 'primary');
    const stay = action('Продолжить жить в долине', '', close);
    put(requirements, stability, start, harvest, end, stay);
    const detail = (button, value, risk) => {
      if (button.lastElementChild.textContent !== value) button.lastElementChild.textContent = value;
      button.dataset.risk = String(risk);
    };
    updatePanel = () => {
      const report = C.settlementStatus(state);
      const established = report.completedAt !== undefined;
      detail(beds, report.beds + ' из ' + report.people + ' доступных мест', report.beds < report.people);
      detail(food, report.pantry + ' из ' + report.foodNeeded + ' порций · запас на двое морозных суток', report.pantry < report.foodNeeded);
      detail(health, report.critical ? 'Критических состояний · ' + report.critical : 'Все вне критического состояния', !!report.critical);
      const status = established ? 'Поселение выдержало проверку · День ' + C.day({ tick: report.completedAt }) :
        report.started ? report.ready ? 'Условия держатся · Осталось ' + tripHours(report.duration - report.stable) :
          'Отсчёт начнётся, когда лагерь выполнит условия.' : '';
      stability.hidden = !status;
      if (stability.textContent !== status) stability.textContent = status;
      start.hidden = report.started;
      start.disabled = !report.thaw;
      detail(start, report.thaw ? 'Начать проверку лагеря' : 'После оттепели · День ' + (C.WINTER_DAYS + 1), false);
      harvest.hidden = !report.started || report.pantry >= report.foodNeeded;
      end.hidden = stay.hidden = !established;
      if (net?.playing) end.hidden = true;
      end.disabled = !!report.finishReason;
      detail(end, report.finishReason || 'Записать победу в архив экспедиций', false);
    };
    updatePanel();
    stationLink();
  }
  function stationLink() {
    if (!C.stationEnabled(state) || state.result) return;
    const station = state.roadStation;
    const label = station?.completedAt !== undefined ? 'Выполнены зимние поставки' : station?.promise ? 'Есть обещанная поставка' :
      C.day(state) <= C.WINTER_DAYS ? 'Откроется после первой оттепели' : 'Крытый склад и поставки соседям';
    put(action('Дорожная станция', label, () => open('station')));
  }
  function paintStation() {
    title('Дорожная станция');
    const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const requirement = el('p', undefined, 'shelter-status');
    const warehouse = el('div', undefined, 'settings-options');
    const plan = el('div', undefined, 'arrival-plan');
    const headline = el('h3'), request = el('p'), materials = el('div', undefined, 'settings-options');
    const schedule = el('p', undefined, 'shelter-status');
    plan.append(headline, request, materials, schedule);
    const stats = el('p');
    const findStorage = action('Открыть склады', 'Выберите доступную складскую зону под крышей', () => open('stockpiles'));
    const ferry = action('Договориться о переправе', '', () => open('ferry'));
    const track = action('Показать гонца', '', () => {
      const { courier } = C.stationStatus(state);
      if (courier) { recenter(courier.pos, true); close(); }
    });
    const respond = accept => {
      if (C.answerStation(state, accept)) { save(); hud(); updatePanel(); }
    };
    const accept = action('Пообещать припасы', '', () => respond(true), 'primary');
    const decline = action('Пропустить поставку', '', () => respond(false));
    const finish = action('Завершить как дорожная станция', ' ', () => {
      if (C.finishStation(state, meta)) { save(); hud(); nextInterrupt(); }
    }, 'primary');
    put(requirement, warehouse, ferry, findStorage, stats, plan, track, accept, decline, finish);
    let warehouseKey = '', goodsKey = '';
    updatePanel = () => {
      const report = C.stationStatus(state);
      if (!report) return;
      const { warehouse: chosen, contract, goods, promise, courier, lastContact, setup, started, waiting, open: hasOffer,
        winterDelivery, delivered, target, missed, finishReason, completedAt } = report;
      const stock = setup ? [] : C.stationWarehouses(state);
      const stockKey = stock.map(spot => spot.id + '/' + spot.name).join('|') + '/' + chosen?.id;
      if (warehouseKey !== stockKey) {
        warehouseKey = stockKey;
        warehouse.replaceChildren(...stock.map(spot => action(spot.name, spot.id === chosen?.id ? 'Склад станции' : 'Назначить складом станции', () => {
          if (C.assignStation(state, spot.id)) { save(); hud(); updatePanel(); }
          else if (spot.id === chosen?.id) { recenter(spot.pos, true); close(); }
        }, spot.id === chosen?.id ? 'chosen' : '')));
      }
      const help = setup || (stock.length ? '' : 'Разметьте доступный склад под крышей.');
      setText(requirement, help);
      requirement.hidden = !help;
      ferry.hidden = !setup || !C.ferryStatus(state) || state.ferry.joinedAt !== undefined;
      findStorage.hidden = !!setup || !!chosen;
      stats.hidden = !started;
      setText(stats, 'Поставки ' + delivered + ' из ' + target + ' · ' + (winterDelivery === undefined ? 'Нужна поставка во вторую зиму' : 'Зимняя поставка выполнена') +
        (missed ? ' · Сорвано ' + missed : ''));
      plan.hidden = !started;
      setText(headline, contract.name);
      const memory = { declined: 'В прошлый раз гонец нашёл припасы в другом лагере.', fulfilled: 'Гонец помнит выполненное обещание.',
        missed: 'Гонец вернулся после прошлой сорванной поставки.' }[lastContact];
      setText(request, [contract.request, memory].filter(Boolean).join(' '));
      const signature = goods.map(good => [good.label, good.available, good.amount].join('/')).join('|');
      if (signature !== goodsKey) {
        goodsKey = signature;
        materials.replaceChildren(...goods.map(good => el('p', good.label + ' · ' + good.available + ' из ' + good.amount)));
      }
      const underway = courier && !promise ? 'Гонец возвращается домой.' : '';
      const collection = promise ? (state.threats.active ? 'Гонец пережидает угрозу.' : courier?.blocked ? 'Путь к складу перекрыт.' :
        courier?.pos === chosen?.pos ? 'Гонец у склада.' : 'Гонец в пути.') +
        ' До срока ' + tripHours(Math.max(0, promise.due - state.tick)) + '.' : '';
      setText(schedule, [collection || underway, waiting && 'Следующая просьба через ' + tripHours(waiting) + '.',
        state.threats.active && !promise ? 'Новый заказ откроется после угрозы.' : '', report.handling].filter(Boolean).join(' '));
      track.hidden = !courier || !C.exploredCell(state, courier.pos);
      accept.hidden = decline.hidden = !hasOffer;
      finish.hidden = net?.playing || completedAt === undefined;
      finish.disabled = !!finishReason;
      setText(finish.lastElementChild, finishReason || 'Записать победу в архив экспедиций');
    };
    updatePanel();
  }
  function reserveLabel(days) {
    if (days === null) return '—';
    if (days === 0) return 'припасы закончились';
    if (days < 1) return 'меньше суток';
    return 'около ' + (Math.floor(days * 10) / 10).toLocaleString('ru-RU') + ' сут.';
  }
  function lodgingText(report) {
    return report.beds + ' / ' + report.bedDemand + (report.coveredQueued ? ' · +' + report.coveredQueued + ' под крышей в плане' : '');
  }
  const portions = n => plural(n,['порция','порции','порций']);
  const portionGap = n => plural(n,['порции','порций','порций']);
  const dayAndTime = tick => 'День ' + (Math.floor(tick / C.DAY)+1) + ' · ' + clockLabel(tick);
  function foodWarning({firstGap}) {
    return firstGap ? dayAndTime(firstGap.tick) + ' · не хватит ' + portionGap(firstGap.short) :
      'Свободного запаса хватит на сутки';
  }
  function welcomeFoodText(budget) {
    return budget.firstGap ? foodWarning(budget) : budget.available === budget.needed ?
      'На сутки хватит впритык' : 'Запас сверх плана на сутки · ' + portions(budget.available - budget.needed);
  }
  function campReadinessCards(report, linkToLanding) {
    let readiness;
    const cards = el('div', undefined, 'readiness-cards');
    const frost = action('Ночлег к морозу', ' ', () => {
      if (readiness.housing?.obstructed.length || readiness.housing?.space || readiness.housing?.inaccessible.length) open('buildQueue');
      else if (readiness.shelterMissing && !readiness.builders) openWorkBranch('build');
      else if (linkToLanding && state.scenario === 'pioneers' && C.day(state) <= 4 && C.landingPlan(state).done < 3) open('arrival');
      else if (readiness.outdoorBeds && !C.constructionQueue(state).some(site => site.type === 'wall' || site.type === 'door')) selectTool('wall', true);
      else open('buildQueue');
    });
    const food = action('Еда до урожая', ' ', () => {
      if (!readiness.farmers && readiness.harvest) openWorkBranch('farm');
      else if (readiness.harvest) open('fields');
      else open('materials');
    });
    const recovery = action('Найти еду сейчас', 'Переноска, сбор и паёк', () => open('foodPlan'));
    const respite = el('p', undefined, 'shelter-status');
    const winter = action('План на холода','Урожай, тепло и помощь соседей',()=>open('winter'));
    cards.append(frost, food, recovery, winter, respite);
    put(cards);
    const setDetail = (button, details, risk) => {
      const text = details.filter(Boolean).join(' · ');
      if (button.lastElementChild.textContent !== text) button.lastElementChild.textContent = text;
      button.dataset.risk = String(risk);
    };
    const refresh = (current = C.settlementReport(state)) => {
      readiness = C.campReadiness(state, current);
      const { frostDay, frostIn, shelterMissing, outdoorBeds, builders, farmers, remainingFood, foodLoose, harvest, foodGap } = readiness;
      const frostDate = frostIn ? 'Похолодание с дня ' + frostDay : 'Похолодание сегодня';
      const { space, inaccessible, obstructed } = readiness.housing ?? {};
      setDetail(frost, [frostDate, shelterMissing ? 'Без ночлега под крышей ' + shelterMissing : 'Укрытие для всех',
        obstructed?.length ? 'На кроватях лежат тела · ' + obstructed.length :
          space ? 'Есть место для лежанки' : inaccessible?.length ? 'Нет прохода к кроватям · ' + inaccessible.length :
          outdoorBeds ? 'Места есть, проверьте стены и вход' : '',
        shelterMissing && !builders && !space && !obstructed?.length ? 'Нужен строитель' : ''],
      shelterMissing > 0 && frostIn <= C.DAY * 2);
      const crop = harvest ? harvest.remaining ? 'До урожая ' + tripHours(harvest.remaining) : 'Урожай можно собирать' :
        current.fields ? 'Нет растущих посевов' : 'Посевы не размечены';
      setDetail(food, ['Запас ' + reserveLabel(remainingFood === null ? null : remainingFood / C.DAY), crop,
        foodGap && harvest?.remaining > remainingFood ? 'Запас закончится раньше' : '',
        readiness.provisions.firstGap ? foodWarning(readiness.provisions) : '',
        foodLoose ? 'Ждёт переноски ' + foodLoose : '', current.fields && !farmers ? 'Нужен земледелец' : ''], foodGap);
      recovery.hidden = !foodGap || !!state.result;
      winter.hidden = !!state.result || (!foodGap && frostIn > C.DAY*3);
      respite.hidden = !readiness.respite;
      const quiet = 'Передышка после угрозы · ' + tripHours(readiness.respite);
      if (respite.textContent !== quiet) respite.textContent = quiet;
    };
    refresh(report);
    return refresh;
  }
  function childMealControls(focus = null) {
    const all = focus == null;
    const card = el(all ? 'details' : 'section',undefined, (all ? 'life-story' : 'family-progress') + ' child-meals');
    const title = el(all ? 'summary' : 'div'), info = el('small'), choices = el('div');
    title.append(el('b'),info);
    card.append(title);
    if (all) card.append(el('p','Очередь действует одно утро. Она не резервирует еду. Дети могут съесть и свободные блюда вне склада.'));
    card.append(choices);
    let signature;
    function refresh(budget) {
      const dawn = budget.schedule.find(row=>row.children);
      const queue = dawn?.childMeals ?? [], at = queue.findIndex(child=>child.id === focus);
      card.hidden = !queue.length || !all && at < 0 || queue.length === 1 && queue[0].fed && !state.children[0].hungry;
      if (card.hidden) { signature = null; return; }
      const key = JSON.stringify([dawn.tick,queue,state.childFirst,state.result]);
      if (signature === key) return;
      signature = key;
      const missed = queue.filter(child=>!child.fed), served = queue.length - missed.length;
      const risk = all ? missed.length > 0 : !queue[at].fed;
      card.dataset.risk = String(risk);
      title.firstElementChild.textContent = all ? 'Дети на рассвете · ' + served + ' из ' + queue.length :
        'Очередь на ' + clockLabel(dawn.tick) + ' · ' + (at + 1) + ' из ' + queue.length;
      const first = queue.length > 1 ? 'Сначала ' + queue[0].name + '. ' : '';
      const warning = (missed.length === 1 ? 'Может остаться' : 'Могут остаться') + ' без порции · ';
      info.textContent = first + (all ? risk ? warning + missed.map(child=>child.name).join(', ') :
        'Порций хватит всем детям' : risk ? 'Запаса на порцию не хватит' : 'Запаса хватит на порцию');
      choices.replaceChildren();
      if (queue.length < 2) return;
      const normal = state.children.map(child=>child.id);
      for (const child of queue) {
        if (all ? child.id === normal[0] : child.id !== focus) continue;
        const chosen = state.childFirst === child.id;
        const id = chosen || child.id === normal[0] ? null : child.id;
        if (id === null && state.childFirst == null) continue;
        const next = id === null ? normal : [id,...normal.filter(value=>value!==id)];
        const fed = new Set(queue.filter(child=>child.packed).map(child=>child.id));
        for (const value of next) if (fed.size<served) fed.add(value);
        const displaced = queue.find(person=>person.fed && !fed.has(person.id));
        const label = id === null ? 'Вернуть обычную очередь' : 'Дать первую порцию';
        const detail = displaced ? 'Тогда без порции · ' + displaced.name :
          served ? 'Только на ближайший рассвет' : 'Сейчас свободных порций нет';
        const button = action((all ? child.name + ' · ' : '') + label,detail,()=>{
          if (command({kind:'childFirst',child:id,dawn:dawn.tick})) { save(); updatePanel(); }
          else message('Очередь уже изменилась. Проверьте прогноз.',true);
        },chosen ? 'chosen' : '',!!state.result);
        button.dataset.child = child.id;
        choices.append(button);
      }
    }
    return {card,refresh};
  }
  function supperChoices() {
    const box = el('div',null,'supper-gift');
    let signature;
    function refresh(offers) {
      const gift = state.supperGift;
      const key = JSON.stringify([gift,offers]);
      if (key===signature) return;
      signature = key;
      box.hidden = !gift && !offers.length;
      box.replaceChildren();
      if (box.hidden) return;
      const decide = (row,cancel) => {
        const {person,child,dawn}=row;
        if (command({kind:'supperGift',person,child,dawn,cancel})) { save(); hud(); updatePanel?.(); }
        else message('Планы изменились. Проверьте запас и состояние опекуна.',true);
      };
      if (gift) {
        box.append(el('b',gift.guardian+' → '+gift.name),
          el('small',gift.packed ? 'Одна порция уже отложена до рассвета. Включена в прогноз.' :
            'Ужин в '+clockLabel(gift.meal)+'. Если еды хватит или опекун ослабеет, он поест сам. Пока порция на складе.'));
        if (!gift.packed) box.append(action('Отменить передачу ужина','',()=>decide(gift,true)));
        return;
      }
      box.append(el('b','Завтрак для ребёнка'),
        el('small',clockLabel(offers[0].meal)+' · Голод +12, настроение −8. При достаточном запасе опекун поест сам.'));
      for (const offer of offers) {
        const label = (offer.guardian ?? 'Опекун')+' → '+offer.name;
        if (offer.reason) box.append(el('small',label+' · '+offer.reason));
        else box.append(action('Уступить ужин · '+offer.guardian,'Завтрак получит '+offer.name,()=>decide(offer,false)));
      }
    }
    return {box,refresh};
  }
  function renderOutlook(forecast,outlook) {
    forecast.replaceChildren(...outlook.map(date=>{
      const item = el('div',undefined,'forecast-day '+(date.weather ?? ''));
      item.append(date.weather ? trailIcon(skyIcon[date.weather]) : el('i','·','forecast-unknown'));
      item.append(el('b','День '+date.day),el('small',date.weather ? C.weather[date.weather] : 'Переменно'));
      item.append(el('small',(date.weather ? '' : '≈')+date.low+'…'+date.high+'°','degrees'));
      return item;
    }));
  }
  function paintWinterPlan() {
    title('План на холода');
    const top = el('section',undefined,'meal-forecast winter-outlook');
    const sky = el('div',undefined,'forecast'), headline = el('b'), stock = el('span');
    top.append(headline,stock,sky);
    const gifts = supperChoices(), actions = el('div',undefined,'winter-actions');
    const food = action('Питание на сутки','Очередь детей, переноска и паёк',()=>open('foodPlan'));
    const room = action(' ',' ',()=>{
      if (!plan.room) { open('buildQueue'); return; }
      if (plan.room.blocked && plan.room.selected && !C.exploredCell(state,plan.room.pos)) return;
      inspect(plan.room.pos);
    });
    const clearRoom = action('Отменить сбор','Освободить места в прежней комнате',()=>{
      if (C.setWarmRoom(state,null)) { save(); updatePanel?.(); }
    });
    const field = action(' ',' ',()=>{
      if (!plan.field) { open('fields'); return; }
      inspect(plan.field.pos);
    });
    const others = el('div',undefined,'winter-actions');
    const allFields = action('Все поля','Посевы и смена культур',()=>open('fields'));
    const contacts = action('Поселения и пленники','Отношения и доставка',()=>open('factions'));
    actions.append(gifts.box,field,room,clearRoom,others,food,allFields,contacts);
    put(top,actions);
    function inspect(pos) {
      target=pos; view.follow=null; recenter(pos); open('tile'); frameJournalTarget(pos,true);
    }
    let plan,weatherKey,peopleKey;
    const effect = after => !after ? '' : '. Если успеть к трапезе, '+(after.atRisk ? 'всё ещё не хватит '+portionGap(after.atRisk) :
      after.firstGap ? 'хватит до '+dayAndTime(after.firstGap.tick).replace('День ','дня ') : 'хватит на сутки')+'.';
    const label = (button,name,description) => {
      if (button.firstElementChild.textContent!==name) button.firstElementChild.textContent=name;
      if (button.lastElementChild.textContent!==description) button.lastElementChild.textContent=description;
    };
    updatePanel = () => {
      plan=C.winterPlan(state);
      const {budget,room:refuge,field:crop,neighbors,offers}=plan;
      const outlook = C.settlementReport(state).outlook;
      const stamp = JSON.stringify(outlook);
      if (stamp!==weatherKey) {
        weatherKey=stamp;
        renderOutlook(sky,outlook);
      }
      top.dataset.risk=String(!!budget.firstGap);
      headline.textContent=foodWarning(budget);
      stock.textContent='На сутки · запас '+budget.available+' · нужно '+budget.needed;
      gifts.refresh(offers);
      if (crop) label(field,(crop.ordered?'Ранний сбор назначен':'Ранний сбор')+' · '+C.fieldCrops[crop.crop].name,
        'Поле '+crop.zone+' · рост '+crop.progress+'%. '+(crop.reason ||
        'Сейчас '+crop.amount+', после созревания '+crop.ripe+(crop.ripe===crop.cold?' в любую погоду':', в мороз '+crop.cold)+
        (crop.ripeByDawn?' · созреет к рассвету':' · не созреет к рассвету')+effect(crop.after)));
      else label(field,'Проверить поля','Собирать раньше можно при росте от 60%. Корнеплоды не боятся мороза.');
      allFields.hidden=!crop || crop.count<2;
      if (refuge) label(room,refuge.selected?'Общая тёплая комната':'Выбрать тёплую комнату',
        (Number.isFinite(refuge.temperature) ? Math.round(refuge.temperature)+' °C · ' : '')+
        (refuge.reason || (refuge.selected?'Греются '+refuge.sheltered+' · в пути '+refuge.moving+' · ':'')+'свободно мест '+refuge.available));
      else label(room,'Ночлег под крышей','Для общей комнаты нужны стены, крыша, отопление и свободный пол.');
      // Put decisions that can change this night before links to general tools.
      field.style.order=crop?'-2':'1';
      room.style.order=refuge?(refuge.selected || !budget.firstGap ? '-3':'-1'):'1';
      clearRoom.hidden=!refuge?.selected || !refuge.blocked;
      clearRoom.style.order=room.style.order;
      room.disabled=!clearRoom.hidden && !C.exploredCell(state,refuge.pos);
      others.style.order=neighbors.some(row=>row.stage!=='ready' || row.amount && !row.reason)?'-2':'1';
      gifts.box.style.order='-3';
      allFields.style.order=contacts.style.order='2';
      const status=JSON.stringify(neighbors);
      if (status===peopleKey) return;
      peopleKey=status;
      others.replaceChildren();
      contacts.hidden=!neighbors.length;
      for (const row of neighbors) {
        if (row.stage==='ready' && !row.amount) continue;
        const ask = row.stage==='ready' && !row.reason;
        const text = {incoming:'Помощь в пути',waiting:'Ждём ответ',sending:'Несём еду',requested:'Нужна наша помощь',
          received:'Помощь доставлена',returning:'Посланник возвращается',ready:ask?'Попросить еды':'Помощь соседей'}[row.stage];
        const ferry=row.transport==='ferry', enRoute=['incoming','sending'].includes(row.stage);
        const transit=ferry && enRoute && row.due!=null ? 'Переправа · '+dayAndTime(row.due) :
          ferry && row.stage!=='received' && !row.reason ? 'По реке · сутки с отправки' : '';
        const delay=row.blocked ? (ferry?'Ждёт отбоя тревоги':'Путь закрыт') : '';
        const details = [row.envoy,row.reason || (row.amount && portions(row.amount)),transit,delay].filter(Boolean).join(' · ');
        const button=action(text+' · '+row.name,details+effect(row.after),()=>{
          if (!ask) { open('factions'); return; }
          if (C.factionAction(state,row.id,'askRelief')) { save(); hud(); updatePanel?.(); }
          else message('Проверьте запасы и отношения с соседями',true);
        });
        button.dataset.winterAid=row.stage;
        others.append(button);
      }
    };
    updatePanel();
  }
  function paintFoodPlan() {
    title('Питание на сутки');
    let sources;
    const forecast = el('section',undefined,'meal-forecast');
    const headline = el('b'), totals = el('span'), schedule = el('div',undefined,'meal-schedule');
    forecast.append(headline,totals,schedule,el('small','Учтён свободный запас на складе. Доставка, порча и перекусы изменят прогноз.'));
    let displayed;
    let gatherer;
    const delivery = action('Доставка', ' ', () => {
      if (gatherer) { focusPerson(gatherer.id,true); return; }
      const current = sources.shipment;
      if (!current) return;
      if (current.worker !== undefined) { focusPerson(current.worker,true); return; }
      if (current.status === 'storage') { open('stockpiles'); return; }
      if (current.status === 'disabled') { openWorkBranch('haul'); return; }
      target = current.pos;
      view.follow = null;
      recenter(target);
      open('tile');
    },'food-delivery');
    const showDelivery = (status,name,info) => {
      if (delivery.firstElementChild.textContent !== name) delivery.firstElementChild.textContent = name;
      if (delivery.lastElementChild.textContent !== info) delivery.lastElementChild.textContent = info;
      if (delivery.dataset.status !== status) delivery.dataset.status = status;
    };
    const haul = action('Перенести пищу первой', ' ', () => {
      if (!sources.loose) return;
      if (!sources.canHaul) { openWorkBranch('haul'); return; }
      const { pos, key } = sources.loose;
      if (C.prioritizePile(state, pos, key)) { save(); recenter(pos); message('Еда поставлена первой в очередь переноски'); updatePanel(); }
    });
    const berries = action('Собрать ближайшие ягоды', ' ', () => {
      if (!sources.canForage) { openWorkBranch('forage'); return; }
      const pos = sources.berry;
      if (C.setOrder(state, pos, 'forage')) { save(); recenter(pos); message('Куст отмечен для сбора'); updatePanel(); }
    });
    const ration = action('Беречь пищу', ' ', () => {
      const plan = state.rations === 'light' ? 'full' : 'light';
      if (command({ kind:'rations', plan })) { save(); hud(); updatePanel(); }
    });
    const children = childMealControls();
    forecast.insertBefore(children.card,schedule);
    forecast.insertBefore(delivery,schedule);
    const gifts = supperChoices();
    put(forecast, gifts.box, action('План на холода','Урожай, тепло и помощь соседей',()=>open('winter')), haul, ration, berries, action('Проверить поля', '', () => open('fields')),
      action('Охота и рыбалка', '', () => open('wildlife')));
    updatePanel = () => {
      const light = state.rations === 'light';
      const budget = C.rationForecast(state), alternative = C.rationForecast(state,light ? 'full' : 'light');
      children.refresh(budget);
      gifts.refresh(C.supperOptions(state,budget));
      sources = C.foodRecovery(state);
      const key = JSON.stringify([budget,alternative.missing,alternative.needed,light]);
      if (displayed !== key) {
        displayed = key;
        forecast.dataset.risk = String(!!budget.firstGap);
        headline.textContent = budget.needed ? foodWarning(budget) : 'На сутки нет запланированных трапез';
        totals.textContent = 'Запас ' + budget.available + ' · нужно ' + budget.needed +
          (budget.missing ? ' · дефицит ' + budget.missing : '');
        schedule.replaceChildren(...budget.schedule.map(meal => {
          const row = el('div');
          const groups = [meal.cold ? 'Мороз' : '',meal.children ? 'Дети ' + meal.children : '',
            meal.captives ? 'Пленные ' + meal.captives : ''].filter(Boolean);
          const time = el('span',dayAndTime(meal.tick));
          if (groups.length) time.append(el('small',groups.join(' · ')));
          const count = el('span',portions(meal.portions));
          if (meal.short) {
            row.dataset.risk = 'true';
            count.append(el('small','Не хватает ' + meal.short + (meal.rawShort ? ' · пленным нужны продукты' : '')));
          }
          row.append(time,count);
          return row;
        }));
        ration.firstElementChild.textContent = light ? 'Вернуть полный паёк' : 'Беречь пищу';
        const change = Math.abs(budget.needed-alternative.needed);
        const difference = light ? 'На обед ещё ' + portions(change) :
          'Без обеда сэкономим ' + plural(change,['порцию','порции','порций']);
        ration.lastElementChild.textContent = difference +
          (alternative.missing ? ' · не хватит ' + portionGap(alternative.missing) : ' · хватит на сутки') +
          (light ? '' : '. Голод усилится, настроение ухудшится.');
      }
      const trip = sources.shipment;
      gatherer = !trip && state.colonists.find(c => !c.dead &&
        (c.task?.emergencyGather || c.task?.glean && c.task.job === 'farm'));
      delivery.hidden = !trip && !gatherer;
      if (gatherer) {
        showDelivery('gather',gatherer.name + (gatherer.task.glean ? ' · ранний сбор' : ' · срочный сбор'),
          C.decisionReason(state,gatherer));
      } else if (trip) {
        const worker = trip.worker === undefined ? null : state.colonists.find(c => c.id === trip.worker);
        const cargo = C.cargoLabel(state,trip.key);
        const left = trip.status === 'paused' ? ' · доставка приостановлена' :
          trip.steps ? ' · осталось ' + plural(trip.steps,['клетка','клетки','клеток']) : ' · на месте';
        const [name,info] = worker ? [
          worker.name + ({haul:' идёт за едой',deliver:' несёт еду',paused:' с грузом'})[trip.status],
          (trip.amount ? trip.amount + ' ' : '') + cargo + left
        ] : ({
          storage:['Нет места для еды','Проверьте фильтры и свободные места на складах'],
          access:['Нет пути к еде','Показать припасы и проверить проход'],
          danger:['На пути опасно','Показать припасы. Переносчик избегает огня и врагов'],
          reserved:['Пища уже занята','Эти порции нужны для трапезы или готовки'],
          disabled:['Нужен переносчик','Открыть приоритеты работы'],
          shelter:['Переносчики в укрытии',cargo + ' · в очереди до конца непогоды'],
          queued:['Еда в очереди на переноску',cargo + ' · ждёт свободного переносчика']
        })[trip.status];
        showDelivery(trip.status,name,info);
      }
      haul.hidden = !sources.loose;
      if (sources.loose) {
        let detail = sources.loose.amount + ' ' + C.cargoLabel(state, sources.loose.key);
        if (!sources.canHaul) detail += ' · назначить переносчика';
        else if (sources.amount < sources.loose.amount) detail += ' · за рейс до ' + portionGap(sources.amount);
        if (budget.missing && sources.canHaul) {
          const after = C.rationForecast(state,state.rations,sources.loose,sources.amount);
          if (after.missing < budget.missing) detail += after.missing ?
            ' · после доставки не хватит ' + portionGap(after.missing) : ' · если успеть, хватит на сутки';
          else detail += ' · дефицит сохранится';
        }
        if (haul.lastElementChild.textContent !== detail) haul.lastElementChild.textContent = detail;
      }
      berries.hidden = sources.berry === undefined;
      const detail = sources.canForage ? 'Отметить куст возле лагеря' : 'Назначить сборщика';
      if (berries.lastElementChild.textContent !== detail) berries.lastElementChild.textContent = detail;
      ration.disabled = !!state.result || budget.needed === alternative.needed;
    };
    updatePanel();
  }
  // Training lives on the client. A suggested layout is submitted through the
  // same placement command as a drag on the map.
  const lesson = $('lesson'), learn = $('learn'), markers = $('lesson-map');
  const lessonAction = $('lesson-action');
  let lessonCheck, lessonKey, markerView, highlight;
  const mayTeach = () => !net?.playing && !state.result && !state.autoColony && !saveConflict;
  const teaching = () => guide.status === 'active' && mayTeach();
  const currentStep = () => Tutorial.byId.get(guide.current);

  function checkLesson(events = {}) {
    if (!teaching()) return false;
    const before = guide.current;
    while (guide.status === 'active') {
      lessonCheck = Tutorial.inspect(C,state,guide.current,{...events,temperature:showTemperature});
      if (!lessonCheck.met) break;
      if (currentStep().tool && placing === currentStep().tool && !zoneEdit && !copying) stopPlacement();
      Tutorial.advance(guide);
    }
    return before !== guide.current || guide.status === 'complete';
  }

  function changeGuide(status, id) {
    if (!mayTeach()) return;
    if (placing && placing === currentStep().tool) stopPlacement();
    if (status === 'restart') {
      guide = Tutorial.restore();
      status = 'active';
    }
    if (status === 'active' && guide.status !== 'active') state.pause = true;
    if (id) guide.current = id;
    guide.status = status;
    close();
    lessonKey = null;
    save(); hud(); displayLesson();
  }

  function guideEntry() {
    if (!mayTeach()) return;
    const detail = guide.status === 'active' || guide.status === 'paused' ?
      'Шаг ' + (Tutorial.steps.indexOf(currentStep())+1) + ' · ' + currentStep().title :
      Tutorial.steps.length + ' шагов в текущем лагере · можно прерваться';
    put(action('Пошаговое обучение',detail,()=>open('tutorial'),'guide-entry'));
  }

  function paintGuide() {
    const active = guide.status === 'active', complete = guide.status === 'complete';
    const started = active || guide.status === 'paused' || guide.done.length || guide.skipped.length;
    const finished = guide.status === 'hidden' && guide.done.includes('camp') && guide.current === 'camp';
    const replay = () => action('Пройти заново','Сбросить только отметки обучения. Лагерь сохранится.',()=>changeGuide('restart'));
    title(complete ? 'Лагерь готов' : 'Первые шаги');
    const intro = el('div',undefined,'lesson-intro');
    const copy = el('div');
    copy.append(el('strong',complete ? 'Первый лагерь · 3 из 3' : active ? currentStep().title : 'От поляны до первого дома'),
      el('p',complete ? 'У жителей есть укрытие, склад и посевы. Продолжайте игру в этой же долине.' :
        active ? currentStep().text :
        'Учитесь прямо в своём поселении. При старте время остановится, чтобы вы успели разметить лагерь.'));
    intro.append(trailIcon(complete?'camp':active?currentStep().icon:'book'),copy);
    put(intro);
    if (complete) {
      put(action('Продолжить игру','Убрать подсказки',()=>changeGuide('hidden'),'primary'));
      section('Что попробовать дальше');
      put(action('Познакомиться с животными','Начните с наблюдения, чтобы не спугнуть зверя.',()=>open('livestock')),
        action('Построить уборную','Рядом поставьте умывальник для мытья рук.',()=>selectTool('latrine')),
        action('Проверить здоровье','Узнайте, кому нужен уход.',()=>open('triage')),
        action('Выбрать исследование','Новые материалы и оборудование',()=>openResearch()));
    } else if (active) {
      put(action('Вернуться к шагу','',close,'primary'),
        action('Пропустить шаг','Вернуться к нему можно из списка ниже.',()=>{
          if (placing===currentStep().tool) stopPlacement();
          Tutorial.advance(guide,true);
          changeGuide(guide.status);
        }),
        action('Свернуть обучение','Сохранить текущий шаг и играть без подсветки',()=>changeGuide('paused')));
    } else if (finished) {
      put(replay());
    } else {
      put(action(started ? 'Продолжить обучение' : 'Начать обучение',
        started ? currentStep().title : 'Портреты, работы, строительство и время',
        ()=>changeGuide('active'),'primary'));
    }
    if (!complete && !finished) put(action('Убрать подсказки','Обучение останется в меню.',()=>changeGuide('hidden')));
    section('Маршрут · пройдено ' + guide.done.length + ' из ' + Tutorial.steps.length);
    const list = el('div',undefined,'lesson-list');
    for (const [i,step] of Tutorial.steps.entries()) {
      const row = el('details');
      const heading = el('summary');
      const done = guide.done.includes(step.id);
      heading.append(el('span',done?'✓':String(i+1)),el('b',step.title),el('small',
        done?'Готово':guide.skipped.includes(step.id)?'Пропущено':step.id===guide.current?'Сейчас':''));
      row.dataset.done=String(done);
      row.append(heading,el('p',step.text),action('Перейти к шагу','',()=>changeGuide('active',step.id)));
      list.append(row);
    }
    put(list);
    if (started && !finished) put(replay());
  }

  function teachPanel(name) {
    if (!teaching()) return;
    if (name==='person' && guide.current==='person' && C.living(state).some(c=>c.id===selected)) {
      checkLesson({person:true});
      save();
      const hint=el('div',undefined,'lesson-hint');
      hint.append(el('b','Знакомство состоялось'),
        el('p','Посмотрите на занятие и потребности. Для прямого приказа выберите жителя и нажмите на цель правой кнопкой или удерживайте палец.'));
      if (guide.current==='work') hint.append(action('Далее · Работы','',teachWork));
      body.prepend(hint);
    } else if (name==='work' && guide.current==='work') {
      const row=body.querySelector('[data-work-type="build"]');
      if (!row) return;
      const worker=state.colonists.find(c=>c.id===workPerson);
      row.before(el('p',(worker ? worker.name+' · ' : '')+'Нажмите 1 для строительства. Высокий приоритет действует, когда житель свободен и может работать.','lesson-hint'));
      row.querySelector('[data-priority="1"]').classList.add('lesson-target');
      requestAnimationFrame(()=>row.scrollIntoView({block:'center'}));
    }
  }

  function teachWork() {
    const crew=C.campCrew(state);
    openWork((crew.find(c=>c.job==='build') ?? crew[0])?.id);
  }

  function showSite(step,cells) {
    view.follow = null;
    selectTool(step.tool,step.tool==='wall');
    if (cells.length) centerLessonSite(step,cells);
  }

  function centerLessonSite(step,cells) {
    const landscape=view.height<=500 && view.width>=540;
    const xs=cells.map(pos=>pos%C.W), ys=cells.map(pos=>Math.floor(pos/C.W));
    const x=(Math.min(...xs)+Math.max(...xs)+1)/2;
    const y=(Math.min(...ys)+Math.max(...ys)+1+Number(step.id==='sleepSpot'))/2;
    overviewCamera=null;
    view.scale=view.base;
    view.x=view.width*(landscape ? .64 : .47) - x*A.T*view.scale;
    view.y=view.height*(landscape ? .66 : .40) - y*A.T*view.scale;
    clampView();
  }

  function lessonClick() {
    if (!teaching()) return;
    const step=currentStep();
    if (step.tool) {
      if (lessonCheck.repair) return changeGuide('active',lessonCheck.repair);
      const cells=lessonCheck.cells ?? [];
      if (placing!==step.tool || zoneEdit || copying || !cells.length) return showSite(step,cells);
      if (command({kind:'place',type:step.tool,cells})) save();
      else {
        checkLesson();
        message('Здесь уже занято. Проверьте проход или выберите другое место.',true);
      }
    } else if (step.id==='person') {
      const resident=C.campCrew(state)[0] ?? C.living(state)[0];
      if (resident) focusPerson(resident.id,true);
    } else if (step.id==='work') teachWork();
    else if (step.id==='run') toggleTime();
    else if (step.id==='temperature') airButton.click();
    else if (state.pause) toggleTime();
    else open('arrival');
  }

  learn.onclick = $('lesson-index').onclick = () => open('tutorial');
  lessonAction.onclick = lessonClick;

  function displayLesson() {
    const active=teaching(), complete=guide.status==='complete' && mayTeach();
    const available=!sheet.open && palette.hidden && !net?.visible && !moveTargeting && !levelUp &&
      mapActions.hidden && !game.classList.contains('immersive');
    const invite=available && mayTeach() && !placing && (guide.status==='paused' ||
      guide.status==='new' && state.scenario==='pioneers' && C.day(state)<=1);
    const step=currentStep();
    const drawing=active && step.tool && placing===step.tool && !zoneEdit && !copying;
    const visible=available && (active || complete) && (!placing || drawing);
    const cells=drawing && visible && !lessonCheck?.repair ? lessonCheck.cells ?? [] : [];
    const key=[visible,invite,guide.status,step.id,!!drawing,lessonCheck?.count,lessonCheck?.text,
      lessonCheck?.repair,state.pause,cells.join(','),placing,placementRotation,perimeter].join('/');
    if (key!==lessonKey) {
      lessonKey=key;
      learn.hidden=!invite;
      learn.lastElementChild.textContent=guide.status==='paused'?'Продолжить урок':'Обучение';
      lesson.hidden=!visible;
      game.classList.toggle('learning',!!visible);
      game.classList.toggle('lesson-drawing',!!drawing && !!visible);
      highlight?.classList.remove('lesson-target');
      highlight=null;
      markers.hidden=!cells.length;
      markers.replaceChildren();
      markerView=null;
      if (!visible) return;
      const number=Tutorial.steps.indexOf(step)+1;
      const count=lessonCheck?.count;
      $('lesson-title').textContent=complete?'Лагерь готов':step.title+(count?' · '+count:'');
      $('lesson-step').textContent=complete?'✓':number+' / '+Tutorial.steps.length;
      lesson.querySelector('.lesson-progress i').style.width=(complete?100:number*100/Tutorial.steps.length)+'%';
      let text=lessonCheck?.text ?? step.text;
      let label=step.action;
      if (complete) {
        text='Есть укрытие, припасы и посевы. Ваши жители готовы встретить первую ночь.';
        label='Итоги';
      } else if (lessonCheck?.repair) {
        const repair=Tutorial.byId.get(lessonCheck.repair);
        text='Сначала восстановите предыдущую часть дома.';
        label=repair.title;
      } else if (drawing) {
        text=!cells.length ? lessonCheck?.text ?? 'Нет свободного места для образца. Разметьте вручную или откройте «Шаги».' :
          step.id==='sleepSpot' && placementRotation ? 'Верните поворот на 0° или разметьте места по образцу.' :
          step.id==='wall' && !perimeter ? 'Переключите «Линия» на «Контур» вверху.' :
          cells.length===1 ? 'Нажмите на отмеченную клетку.' : step.draw;
        label=cells.length ? 'По образцу' : 'Шаги обучения';
      } else if (step.id==='camp' && state.pause) label='Пуск';
      $('lesson-text').textContent=text;
      lessonAction.textContent=label;
      lessonAction.title=drawing && cells.length ? 'Поставить заказы на подсвеченных клетках' : '';
      lessonAction.hidden=!!drawing && !cells.length;
      lessonAction.onclick=complete ? ()=>open('tutorial') : lessonClick;
      const selectors={person:'#roster',work:'[data-tab="work"]',run:'#play',temperature:'#show-temperature',camp:state.pause?'#play':'#speed'};
      if (!complete && !drawing) {
        highlight=document.querySelector(selectors[step.id] ?? '[data-tab="build"]');
        highlight?.classList.add('lesson-target');
      }
      cells.forEach((pos,i)=>{
        const digit=step.id==='sleepSpot' ? String(i+1) : !i?'1':i===cells.length-1?'2':'';
        const mark=el('span',digit);
        mark.dataset.cell=pos;
        if (step.id==='sleepSpot') mark.className='lesson-bed';
        markers.append(mark);
      });
    }
    if (!cells.length) return;
    const camera=[view.x,view.y,view.width,view.height,view.scale].join('/');
    if (markerView===camera) return;
    markerView=camera;
    const size=A.T*view.scale;
    for (const mark of markers.children) {
      const pos=Number(mark.dataset.cell);
      mark.style.left=(view.x+(pos%C.W)*size)*100/view.width+'%';
      mark.style.top=(view.y+Math.floor(pos/C.W)*size)*100/view.height+'%';
      mark.style.width=size*100/view.width+'%';
      mark.style.height=size*100/view.height+'%';
    }
  }

  function paintArrival() {
    title('Первый лагерь');
    guideEntry();
    const refreshReadiness = campReadinessCards(C.settlementReport(state), false);
    const plan = el('div', undefined, 'arrival-plan');
    const step = (icon, title, next) => {
      const card = el('section', undefined, 'arrival-step');
      const text = el('div');
      const heading = el('div', undefined, 'arrival-step-heading');
      const badge = el('small'), detail = el('p');
      heading.append(el('b', title), badge);
      text.append(heading, detail, next);
      card.append(trailIcon(icon), text);
      plan.append(card);
      return (info, ready, pending) => {
        const status = ready ? 'Готово' : pending ? 'В очереди' : 'Нужно';
        if (badge.textContent !== status) badge.textContent = status;
        if (detail.textContent !== info) detail.textContent = info;
        card.dataset.ready = String(ready);
        next.hidden = ready || pending;
      };
    };
    const shelterTools = el('div', undefined, 'arrival-tools');
    shelterTools.append(action('Стены', '', () => selectTool('wall', true)), action('Дверь', '', () => selectTool('door')),
      action('Спальные места', '', () => selectTool('sleepSpot')));
    const shelter = step('camp', 'Укрыть поселенцев', shelterTools);
    const farm = step('food', 'Посеять еду', action('Разметить посевы', 'Протяните по свободным клеткам', () => selectTool('field')));
    const storage = step('stockpile', 'Разметить склад', action('Складская зона', 'Поселенцы соберут туда припасы', () => selectTool('stockpile')));
    put(plan);
    if (state.pause && !state.result && net?.controlsTime !== false) put(action('Запустить время', 'Поселенцы сами выполнят приказы', () => {
      if (net?.playing) { toggleTime(); close(); return; }
      state.pause = false;
      close(); hud(); save();
    }, 'primary'));
    if (!net?.playing && state.tick === 0 && !state.tiles.some(tile => tile.order)) {
      put(action('Выбрать старт и карту', '', () => openNewExpedition()));
    }
    updatePanel = () => {
      const progress = C.landingPlan(state), forecast = C.settlementReport(state);
      refreshReadiness(forecast);
      const sheltered = progress.readyBeds >= progress.people;
      shelter(progress.readyBeds + ' из ' + progress.people + ' спальных мест под крышей.' + (sheltered ? '' :
        ' Обведите участок 5×4, поставьте дверь и разместите спальные места по две клетки.'), sheltered, false);
      farm(progress.fields + ' из ' + progress.targetFields + ' клеток под посевы' +
        (forecast.fields > progress.fields ? ' · в очереди ' + (forecast.fields - progress.fields) : ''),
      progress.fields >= progress.targetFields, forecast.fields >= progress.targetFields);
      storage(progress.storage + ' из 3 клеток для древесины, еды и лекарств.', progress.storage >= 3, false);
    };
    updatePanel();
  }
  const stockpileChoices = filter => Array.isArray(filter) ? filter : [filter ?? 'all'];
  const stockpileFilterSummary = filter => stockpileChoices(filter).map(id => C.stockpileFilters[id]).join(', ') || 'Нет разрешённых грузов';
  function smelterControls(pos) {
    if (C.ownerOf(state,pos) !== -1 || state.result) return;
    const tile = state.tiles[pos];
    if (tile.order && !C.buildLayer(tile.order)) return;
    const label = n => plural(n,['плавка','плавки','плавок']);
    const yieldText = n => plural(n*2,['слиток','слитка','слитков']);
    const stockText = q => 'Свободно · ' + q.oreFree + ' ' + C.materials[q.ore][1] + ' · ' + q.woodFree + ' древесины';
    const submit = (metal,count) => {
      const changed = metal === null ? C.setSmelt(state,pos,null) : C.setSmelt(state,pos,metal,count);
      if (changed) save();
      paintSheet();
    };
    if (tile.smelt) {
      const current = el('h3'), stock = el('p'), progress = el('p');
      const cancel = action('Отменить плавку','Готовые слитки останутся в запасе',()=>submit(null));
      const mine = action('Отметить добычу руды','',()=>selectTool('mineArea'));
      const chop = action('Отметить деревья для рубки','',()=>selectTool('chopArea'));
      const craft = action('Назначить ремесленника','',()=>openWorkBranch('craft'));
      put(current,stock,progress,mine,chop,craft,cancel);
      function refresh() {
        const q = C.smeltStatus(state,pos);
        if (!q) return;
        const worker = state.colonists.find(c=>c.id === q.worker);
        current.textContent = C.materials[q.metal][0] + ' · в очереди ' + label(q.remaining) + ' · ' + yieldText(q.remaining);
        stock.textContent = 'Нужно ещё ' + q.oreNeeded + ' руды и ' + q.woodNeeded + ' древесины. ' + stockText(q);
        progress.textContent = q.reason || worker.name + (worker.task.path.length ? ' идёт к плавильне' : ' плавит руду');
        mine.hidden = q.oreFree >= q.oreNeeded;
        chop.hidden = q.woodFree >= q.woodNeeded;
        craft.hidden = !['craft','waiting'].includes(q.stage);
      }
      refresh();
      return refresh;
    }
    let count = 1;
    const title = el('h3'), sizes = el('div',undefined,'work-options');
    sizes.setAttribute('role','group');
    sizes.setAttribute('aria-label','Число плавок');
    for (let n=1;n<=C.smeltLimit;n++) {
      const button = el('button',String(n));
      button.setAttribute('aria-label',label(n));
      button.onclick = () => { count=n; refresh(); };
      sizes.append(button);
    }
    put(title,sizes);
    const options = Object.entries(C.recipes).map(([metal,recipe])=>{
      const button = action(recipe.name,' ',()=>submit(metal,count));
      put(button);
      return {metal,button};
    });
    function refresh() {
      title.textContent = label(count) + ' · ' + count*2 + ' руды и ' + count + ' древесины → ' + yieldText(count);
      for (const [i,button] of [...sizes.children].entries()) button.setAttribute('aria-pressed',String(i+1===count));
      for (const {metal,button} of options) {
        const q = C.smeltQuote(state,metal,count);
        const now = Math.min(count,Math.floor(q.oreFree/2),q.woodFree);
        const detail = now === count ? 'Хватит на весь заказ' : now ?
          'Пока хватит на ' + plural(now,['плавку','плавки','плавок']) : 'Будет ждать сырья';
        button.lastElementChild.textContent = stockText(q) + '. ' + detail;
      }
    }
    refresh();
    return refresh;
  }
  function stockpileControls(pos) {
    const tile = state.tiles[pos];
    let selected = stockpileChoices(tile.stockpileFilter), priority = tile.stockpilePriority ?? false;
    const name = state.stockpileNames?.[tile.stockpileId];
    if (name) title(name);
    const summary = el('p');
    const form = el('form', undefined, 'stockpile-name');
    form.hidden = true;
    const label = el('label', 'Название склада', 'seed-label');
    const input = el('input');
    input.type = 'text'; input.maxLength = 30; input.autocomplete = 'off';
    input.placeholder = 'Склад ' + tile.stockpileId;
    input.value = name ?? '';
    label.append(input);
    const apply = el('button', 'Сохранить название', 'action');
    apply.type = 'submit';
    form.append(label, apply);
    const rename = action('Переименовать склад', '', () => {
      form.hidden = false;
      rename.hidden = true;
      input.focus();
    }, '', !!state.result);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (C.renameStockpile(state, pos, input.value)) save();
      paintSheet();
    });
    put(summary, rename, form);
    const filterButtons = new Map(), priorityButtons = new Map();
    const showSelection = (button, active) => {
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('chosen', active);
    };
    const change = (nextFilters, nextPriority) => {
      if (!C.setStockpileRules(state, pos, nextFilters, nextPriority)) return;
      selected = stockpileChoices(tile.stockpileFilter);
      priority = nextPriority;
      for (const [id, button] of filterButtons) showSelection(button, selected.includes(id));
      for (const [id, button] of priorityButtons) showSelection(button, id === priority);
      save(); refresh();
    };
    section('Хранить в этой зоне');
    description('Можно выбрать несколько категорий.');
    const filters = el('div', undefined, 'settings-options');
    const foodTypes = el('details', undefined, 'zone-options');
    foodTypes.append(el('summary', 'Отдельные виды еды'));
    const specific = el('div', undefined, 'settings-options');
    for (const [id, label] of Object.entries(C.stockpileFilters)) {
      const foodOnly = ['ingredients', 'meals', 'preserved'].includes(id);
      const active = selected.includes(id);
      const button = settingOption(label, active, () => {
        if (id === 'all') change(['all'], priority);
        else if (selected.includes(id)) change(selected.filter(choice => choice !== id), priority);
        else change([...selected.filter(choice => choice !== 'all'), id], priority);
      });
      filterButtons.set(id, button);
      (foodOnly ? specific : filters).append(button);
      if (foodOnly && active) foodTypes.open = true;
    }
    foodTypes.append(specific);
    put(filters, foodTypes);
    section('Приоритет склада');
    const priorities = el('div', undefined, 'settings-options');
    for (const [id, label] of [[false, 'Обычный'], [true, 'Сначала сюда'], ['reserve', 'Запасной']]) {
      const button = settingOption(label, id === priority, () => change(selected, id));
      priorityButtons.set(id, button);
      priorities.append(button);
    }
    put(priorities);
    const refresh = () => {
      const zone = C.stockpileDirectory(state).find(entry => entry.id === tile.stockpileId);
      if (!zone) return;
      const detail = 'Занято ' + zone.occupied + ' из ' + zone.cells + ' клеток' + (zone.incoming ? ' · в пути ' + zone.incoming : '') + '.';
      if (summary.textContent !== detail) summary.textContent = detail;
    };
    refresh();
    return refresh;
  }
  function paintStockpiles() {
    title('Склады');
    const zones = C.stockpileDirectory(state);
    if (!zones.length) {
      description('Складские зоны ещё не размечены.');
      put(action('Разметить склад', '', () => selectTool('stockpile'), 'primary', !!state.result));
      return;
    }
    const rows = new Map(zones.map(zone => {
      const button = action(zone.name || 'Склад ' + zone.id, stockpileFilterSummary(zone.filter), () => {
        const current = C.stockpileDirectory(state).find(entry => entry.id === zone.id);
        if (!current) return;
        target = current.pos;
        view.follow = null;
        recenter(current.pos);
        open('tile');
      });
      put(button);
      return [zone.id, button];
    }));
    updatePanel = () => {
      for (const zone of C.stockpileDirectory(state)) {
        const button = rows.get(zone.id);
        if (!button) continue;
        const text = stockpileFilterSummary(zone.filter) + ' · ' + zone.occupied + ' / ' + zone.cells +
          (zone.incoming ? ' · в пути ' + zone.incoming : '');
        if (button.lastElementChild.textContent !== text) button.lastElementChild.textContent = text;
      }
    };
    updatePanel();
  }
  function paintBedOwners() {
    const pos = target;
    title('Кто спит здесь');
    const assign = id => {
      if (C.setBedOwner(state, pos, id)) save();
      open('tile');
    };
    const owner = C.bedOwner(state, pos);
    put(action('Любой поселенец', '', () => assign(null), owner ? '' : 'chosen', !!state.result));
    for (const person of C.living(state)) {
      const current = C.assignedBed(state, person.id);
      const text = person === owner ? 'Закреплено здесь' : current !== undefined ? 'Перенести назначение сюда' : '';
      put(action(person.name, text, () => assign(person.id), person === owner ? 'chosen' : '', !!state.result));
    }
  }
  function earlyHarvestControls(pos) {
    let enabled;
    const order = action('Собрать раньше',' ',() => {
      if (command({kind:'glean',pos,enabled})) save();
      refresh();
    },'primary');
    const need = action('','',() => openWorkBranch(need.dataset.job));
    const meals = action('Питание на сутки',' ',() => open('foodPlan'));
    put(order,need,meals);
    function refresh() {
      const row = C.gleanStatus(state,pos);
      if (!row || state.result) {
        order.hidden = need.hidden = meals.hidden = true;
        return;
      }
      order.hidden = !row.ordered && (row.progress === 100 || row.progress < 60);
      if (order.hidden) {
        const last = state.log.find(e => e.glean?.pos === pos && state.tick - e.tick <= 12);
        need.hidden = true;
        meals.hidden = !last;
        if (last) {
          meals.firstElementChild.textContent = 'С поля · ' + portions(last.glean.amount);
          const carrier = state.colonists.find(c=>c.id === last.glean.person && c.task?.gleanFrom === pos);
          const detail = carrier ? carrier.name + ' несёт урожай на склад' : 'Питание на сутки';
          meals.lastElementChild.textContent = detail + ' · ' + foodWarning(C.rationForecast(state));
        }
        return;
      }
      const crew = C.campCrew(state);
      const worker = crew.find(c => c.id === row.worker);
      const crop = C.fieldCrops[row.crop].name;
      enabled = !row.ordered;
      order.disabled = enabled && !!row.reason;
      order.firstElementChild.textContent = row.ordered ? 'Отменить ранний сбор' : 'Собрать раньше · ' + portions(row.early);
      const status = worker ? worker.name + (worker.task.path.length ? ' идёт к грядке' : ' собирает урожай') :
        row.ordered ? 'Ждёт земледельца' : '';
      const ripe = row.ripe === row.cold ? portions(row.ripe) + ' в любую погоду' : portions(row.ripe) + ', в мороз ' + row.cold;
      const cut = row.early > row.cold ? 'До мороза ' + portions(row.early) + ', потом ' + row.cold : 'Сейчас ' + portions(row.early);
      const timing = crop + ' · созреет примерно в ' + clockLabel(state.tick + row.remaining);
      const lead = [row.progress === 100 ? crop : timing,status].filter(Boolean).join(' · ');
      const choice = row.reason ? row.reason + '.' : cut + '. После созревания ' + ripe + ' плюс бонусы.';
      order.lastElementChild.textContent = lead + '. ' + choice + ' Урожай нужно донести до склада.';
      const missing = ['farm','haul'].find(job => !crew.some(c => C.workPriority(c,job)));
      need.hidden = !missing;
      if (missing) {
        need.dataset.job = missing;
        need.firstElementChild.textContent = missing === 'farm' ? 'Назначить земледельца' : 'Назначить носильщика';
      }
      const forecast = C.rationForecast(state);
      meals.hidden = !forecast.firstGap;
      if (forecast.firstGap) {
        meals.firstElementChild.textContent = 'Питание на сутки';
        meals.lastElementChild.textContent = foodWarning(forecast);
      }
    }
    refresh();
    return refresh;
  }
  function fieldControls(pos) {
    const tile = state.tiles[pos];
    const chosen = C.fieldCrop(tile);
    const panel = el('details', undefined, 'zone-options');
    panel.append(el('summary', 'Следующий посев · ' + C.fieldCrops[chosen].name));
    const choices = el('div', undefined, 'crop-choices');
    for (const [id, crop] of Object.entries(C.fieldCrops)) {
      const button = action(crop.name, crop.text + '.', () => {
        if (command({ kind: 'crop', pos, crop: id })) save();
        paintSheet();
      }, chosen === id ? 'chosen' : '', !!state.result);
      button.setAttribute('aria-pressed', String(chosen === id));
      choices.append(button);
    }
    panel.append(choices);
    put(panel);
  }
  function paintFields() {
    title('Посевы');
    const zones = C.fieldDirectory(state);
    if (!zones.length) {
      description('Посевные зоны ещё не размечены.');
      put(action('Разметить поле', '', () => selectTool('field'), 'primary', !!state.result));
      return;
    }
    const advice = el('p');
    const sow = action('Корнеплоды на всех полях', ' ', () => {
      if (command({ kind:'winterSowing' })) { save(); updatePanel(); }
    });
    put(advice,sow);
    const rows = new Map(zones.map(zone => {
      const button = action('Поле ' + zone.id, C.fieldCrops[zone.crop].name, () => {
        const current = C.fieldDirectory(state).find(entry => entry.id === zone.id);
        if (!current) return;
        target = C.gleanOptions(state).find(row=>row.zone===current.id)?.pos ?? current.pos;
        view.follow = null;
        recenter(target);
        open('tile');
      });
      put(button);
      return [zone.id, button];
    }));
    updatePanel = () => {
      const current = C.fieldDirectory(state);
      if (current.length !== rows.size || current.some(zone => !rows.has(zone.id))) { paintSheet(); return; }
      const freeze = C.settlementReport(state).outlook.find(date => date.weather === 'cold');
      const changeCount = current.filter(zone => zone.crop !== 'roots').length;
      advice.hidden = !freeze;
      sow.hidden = !freeze || !changeCount || !!state.result;
      if (freeze) {
        advice.textContent = 'Мороз · день ' + freeze.day + '. При сборе в мороз базовый урожай с клетки меньше. Зелень даёт ' +
          C.fieldCrops.greens.cold + ' вместо ' + C.fieldCrops.greens.yield + ', зерно — ' + C.fieldCrops.grain.cold +
          ' вместо ' + C.fieldCrops.grain.yield + '. Корнеплоды сохраняют все ' + C.fieldCrops.roots.cold + ' порций, но растут дольше.';
        sow.lastElementChild.textContent = 'Сменить следующий посев · ' + plural(changeCount,['поле','поля','полей']) +
          '. Нынешние посевы останутся до сбора.';
      }
      const cuts = new Map();
      for (const row of C.gleanOptions(state)) if (!cuts.has(row.zone)) cuts.set(row.zone,row);
      for (const zone of current) {
        const button = rows.get(zone.id);
        const cut = cuts.get(zone.id);
        const change = zone.nextCrop && zone.nextCrop !== zone.crop;
        const status = [(change ? 'Следующий посев · ' : '') + C.fieldCrops[zone.crop].name, zone.ripe ? 'созрело · ' + zone.ripe :
          zone.next !== null ? 'до ближайшего сбора ' + tripHours(zone.next) + (change ? ' (' + C.fieldCrops[zone.nextCrop].name.toLowerCase() + ')' : '') : '',
          zone.empty ? 'ждут посева · ' + zone.empty : '', zone.queued ? 'в плане · ' + zone.queued : '',
          cut ? cut.ordered ? 'Ранний сбор в очереди' : 'Ранний сбор · ' + portions(cut.early) + ' с клетки' : ''].filter(Boolean).join(' · ');
        if (button.lastElementChild.textContent !== status) button.lastElementChild.textContent = status;
      }
    };
    updatePanel();
  }
  function paintConstructionQueue() {
    title('Очередь стройки');
    const empty = el('p', 'На карте пока нет чертежей.');
    const list = el('div', undefined, 'construction-entries');
    const rows = new Map();
    let order;
    const inspect = pos => {
      target = C.buildingAnchor(state, pos);
      view.follow = null;
      recenter(pos);
      open('tile', null, pos);
    };
    let housing;
    const help = action('Ночлег', ' ', () => {
      if (housing.obstructed.length) inspect(housing.obstructed[0]);
      else if (housing.space) {
        const { pos, rotation } = housing.space;
        recenter(pos);
        queueBuild(pos, 'sleepSpot', rotation);
      } else if (housing.inaccessible.length) inspect(housing.inaccessible[0]);
      else if (housing.outdoor.length) inspect(housing.outdoor[0]);
      else if (housing.builderNeeded) openWorkBranch('build');
      else if (housing.roofSite !== undefined) inspect(housing.roofSite);
      else selectTool('wall', true);
    });
    const reason = { wildlife: 'Работы приостановлены · рядом логово', access: 'Нет прохода от лагеря', supply: 'Запас занят или недоступен',
      builder: 'Нужен строитель', haul: 'Нужен подвоз на склад', shortage: 'Не хватает материалов' };
    let danger;
    const warning = action('Показать логово', ' ', () => { if (danger) inspectDen(danger.den); });
    put(warning, help, empty, list);
    updatePanel = () => {
      const pending = pendingWork();
      if (order !== undefined && [...pending.values()].some(({ activity }) =>
        activity?.job === 'build' && activity.before)) return;
      const entries = C.constructionQueue(state, true);
      for (const entry of entries) {
        const held = pending.get(entry.pos);
        if (!entry.waiting && held) entry.progress = Math.floor(held.done / C.project(entry.type).time * 100);
      }
      danger = entries.find(entry => entry.den);
      warning.hidden = !danger;
      if (danger) {
        const count = entries.filter(entry => entry.den === danger.den).length;
        const text = 'Приостановлено строек рядом · ' + count + '. После расчистки работы возобновятся.';
        if (warning.lastElementChild.textContent !== text) warning.lastElementChild.textContent = text;
      }
      const report = C.settlementReport(state);
      housing = C.housingStatus(state, report);
      housing.builderNeeded = entries.some(entry => entry.blocked === 'builder');
      const frame = entries.some(entry => C.walls.includes(entry.type) || ['roof','door'].includes(entry.type));
      help.hidden = !!state.result || housing.missing <= report.coveredQueued ||
        (!housing.obstructed.length && !housing.space && !housing.inaccessible.length && !housing.outdoor.length && !housing.builderNeeded && frame);
      if (!help.hidden) {
        const label = housing.obstructed.length ? 'Освободить кровать' : housing.space ? 'Отметить место под крышей' : housing.inaccessible.length ? 'Проверить проход к кровати' :
          housing.outdoor.length ? 'Показать место без крыши' : housing.builderNeeded ? 'Назначить строителя' :
          housing.roofSite !== undefined ? 'Показать комнату без крыши' : 'Разметить стены';
        const text = 'Ночлег · ' + lodgingText(report) + (housing.obstructed.length ? ' · Нужно перенести тело' :
          housing.space ? ' · 2 свободные клетки, без затрат' : '');
        if (help.firstElementChild.textContent !== label) help.firstElementChild.textContent = label;
        if (help.lastElementChild.textContent !== text) help.lastElementChild.textContent = text;
      }
      const rowKey = entry => entry.waiting ? entry.pos + '/' + entry.type : entry.pos;
      const positions = entries.map(rowKey).join(',');
      const reordered = positions !== order;
      if (reordered) {
        order = positions;
        const active = new Set(entries.map(rowKey));
        for (const [key, row] of rows) if (!active.has(key)) { row.button.remove(); rows.delete(key); }
        empty.hidden = entries.length > 0;
        list.hidden = !entries.length;
      }
      entries.forEach((entry, i) => {
        const { pos, type, urgent, clearing, progress, supply, waiting } = entry;
        const key = rowKey(entry);
        let row = rows.get(key);
        const worker = entry.worker === undefined ? null : state.colonists.find(c => c.id === entry.worker);
        const detail = [urgent ? 'Срочно' : '', reason[entry.blocked],
          waiting ? 'Ждёт освобождения клетки' : clearing ? 'Нужна расчистка' : '',
          worker ? worker.name + ' · ' + taskLabel(worker.task) : '',
          supplyProgress(type, supply), progress ? progress + '% готово' : ''
        ].filter(Boolean).join(' · ');
        if (!row || row.type !== type || row.detail !== detail) {
          if (!row) {
            row = { button: action(C.project(type).name, detail, () => inspect(pos)) };
            rows.set(key, row);
          } else {
            if (row.type !== type) row.button.firstElementChild.textContent = C.project(type).name;
            if (row.detail !== detail) row.button.lastElementChild.textContent = detail;
          }
          Object.assign(row, { type, detail });
          row.button.dataset.blocked = String(!!entry.blocked);
        }
        if (reordered && list.children[i] !== row.button) list.insertBefore(row.button, list.children[i] ?? null);
      });
    };
    updatePanel();
    const wreck = state.tiles.findIndex(tile => tile.type === 'wreck' && !tile.order);
    if (wreck >= 0) put(action('Повреждена переправа', 'Осмотреть мостки и запланировать ремонт', () => inspect(wreck)));
    const roof = state.tiles.findIndex(tile => tile.type === 'damagedHut' && !tile.order);
    if (roof >= 0) put(action('Повреждена крыша', 'Осмотреть хижину и запланировать ремонт', () => inspect(roof)));
  }
  function zoneSizeControls(zone) {
    const tools = el('div', undefined, 'settings-options');
    tools.append(action('Расширить зону', '', () => selectTool('expandZone', false, undefined, zone), '', !!state.result),
      action('Сократить зону', zone.type === 'field' ? 'Убрать посевы с выбранных клеток' : '',
        () => selectTool('trimZone', false, undefined, zone), '', !!state.result));
    put(tools);
  }
  function zoneRemovalControls(zone) {
    const remove = action('Удалить зону', '', () => {
      remove.hidden = true;
      confirm.hidden = false;
    }, '', !!state.result);
    const confirm = el('div');
    confirm.hidden = true;
    const choices = el('div', undefined, 'settings-options');
    choices.append(action('Да, удалить', '', () => {
      if (C.editZone(state, C.zoneCells(state, zone), zone, false)) save();
      target = null;
      close();
      message('Зона удалена');
    }), action('Отмена', '', () => {
      remove.hidden = false;
      confirm.hidden = true;
    }));
    confirm.append(el('p', zone.type === 'field' ? 'Все посевы этой зоны будут убраны.' : 'Припасы останутся на земле.'), choices);
    put(remove, confirm);
  }
  function paintArchive() {
    title('Архив экспедиций');
    const history = meta.history ?? [];
    if (!history.length) description('После завершения забега здесь появятся его участники, находки и код карты.');
    for (const entry of history) {
      const label = C.endings[entry.ending] + ' · ' + plural(entry.survived, ['день', 'дня', 'дней']);
      put(action('Экспедиция ' + entry.number + ' · ' + label, C.modes[entry.mode].name + ' · ' + C.codeFor(entry.seed, entry.mapVersion), () => {
        report = entry;
        open('report');
      }, ['rescue', 'settled', 'station', 'thaw'].includes(entry.ending) ? 'friend' : ''));
    }
  }
  function journalEntry(entry) {
    const line = el('div', undefined, 'entry ' + entry.kind);
    line.append(el('small', dayAndTime(entry.tick)), el('span', entry.text));
    return line;
  }
  const journalPanels = {
    factions: 'Поселения и помощь',
    mission: 'Сводка лагеря', foodPlan: 'Проверить еду', stockpiles: 'Склады', research: 'Исследования',
    threat: 'Защита лагеря', threatReport: 'Последнее нападение', ferry: 'Переправа', station: 'Дорожная станция'
  };
  function journalAnimal(animal) {
    if (!animal || !C.onMapAnimal(animal) || !C.domesticated(animal) ||
        (animal.handler ?? -1) !== C.colonyId(state)) return null;
    const sight = C.vision(state);
    return !sight || sight.visible[animal.pos] ? animal : null;
  }
  // Journal jumps have no tap position to preserve. Frame the destination in
  // the exposed map, including the second cell of a bed or dining table.
  function frameJournalTarget(pos, building = false) {
    if (!sheet.open) return;
    const map = canvas.getBoundingClientRect(), cut = sheet.getBoundingClientRect();
    const beside = cut.left - map.left > map.width * .3;
    const width = beside ? (cut.left-map.left) * view.width / map.width : view.width;
    const top = Math.max(0, ($('play').getBoundingClientRect().bottom-map.top) * view.height / map.height);
    const bottom = beside ? view.height : Math.min(view.height,(cut.top-map.top)*view.height/map.height);
    if (bottom<=top || width<=0) return;
    const cells = building ? C.buildingCells(state,pos) : [pos];
    if (!cells.length) return;
    const xs=cells.map(p=>p%C.W),ys=cells.map(p=>Math.floor(p/C.W));
    const left=Math.min(...xs), row=Math.min(...ys);
    const w=Math.max(...xs)-left+1, h=Math.max(...ys)-row+1;
    view.scale=Math.max(view.min,Math.min(Math.max(view.scale,view.base),width/(A.T*(w+1)),(bottom-top)/(A.T*(h+.4))));
    view.x=width/2-(left+w/2)*A.T*view.scale;
    view.y=(top+bottom)/2-(row+h/2)*A.T*view.scale;
    clampView();
  }
  // Look up the current owner and position on tap. A resident may have left
  // or grown up, and network updates can move animals while the journal is open.
  function visitJournalSubject(focus, support = false) {
    const { person, animal, pos, panel: page } = focus;
    if (person != null) {
      if (state.children?.some(child => child.id === person)) return showFamily(person);
      const current = state.colonists.find(c => c.id === person);
      if (current) {
        focusPerson(person, true);
        if (!current.dead && !C.away(state,current)) frameJournalTarget(current.pos);
        const card = support && body.querySelector('.friend-support:not([hidden])');
        if (card) card.scrollIntoView({block:'start'});
        return;
      }
    } else if (animal != null) {
      const current = journalAnimal(state.animals.find(a => a.id === animal));
      if (current) { recenter(current.pos); inspectAnimal(current); frameJournalTarget(current.pos); return; }
    } else if (Number.isInteger(pos) && state.tiles[pos] && C.exploredCell(state, pos)) {
      target = pos;
      view.follow = null;
      recenter(pos);
      open('tile');
      frameJournalTarget(pos,true);
      return;
    } else if (Object.hasOwn(journalPanels, page)) {
      if (page === 'threatReport') return state.threats.report ? openThreatReport() : open('mission');
      if (page !== 'threat' || state.threats.active) return open(page);
      if (state.threats.report) return openThreatReport();
    }
    message('Ситуация изменилась. Эта цель больше недоступна.');
  }
  function journalLinks(entry, people) {
    const line = journalEntry(entry);
    if (!entry.focus || state.result) return line;
    const {person, companion, animal, pos, panel: page} = entry.focus;
    const links = el('div', undefined, 'journal-links');
    const link = (label, focus) => {
      const button = el('button', label);
      button.onclick = () => visitJournalSubject(focus);
      links.append(button);
    };
    for (const id of new Set([person, companion])) {
      if (people.has(id)) link(people.get(id).name, { person: id });
    }
    const current = animal != null && journalAnimal(state.animals.find(a => a.id === animal));
    if (current) link(C.animalName(current), {animal});
    if (Number.isInteger(pos) && state.tiles[pos] && C.exploredCell(state, pos)) link('На карте', {pos});
    if (Object.hasOwn(journalPanels, page)) {
      if (page === 'threat' && !state.threats.active) {
        if (state.threats.report) link(journalPanels.threatReport, {panel:'threatReport'});
      } else link(journalPanels[page], {panel:page});
    }
    if (links.childElementCount) line.append(links);
    return line;
  }
  function journalConcerns() {
    if (state.result) return [];
    const items = [];
    const fire = state.fires?.find(f => C.exploredCell(state, f.pos));
    if (fire) {
      const fight = C.fireStatus(state, fire.pos);
      items.push(['Горит лагерь', fight?.worker ? 'Тушит · ' + fight.worker : 'Показать очаг и назначить приоритет', {pos:fire.pos}]);
    }
    const threat = C.threatStatus(state);
    if (threat && threat.phase !== 'retreat') items.push([threat.name, threatPhase(threat), {panel:'threat'}]);
    const crew = C.campCrew(state);
    const down = crew.filter(c => c.casualty && c.casualty.stabilizedAt == null)
      .sort((a,b) => a.casualty.deadline - b.casualty.deadline)[0];
    if (down) {
      const time = clockLabel(down.casualty.deadline);
      items.unshift([down.name + ' · Нужна помощь', 'Первая помощь до ' + time + ' · проверить спасателя', {person:down.id}]);
    } else if (healthAlerts.length) {
      const alert = healthAlerts[0], person = crew.find(c => c.id === alert.id);
      if (person) items.push([person.name + ' · Здоровье', healthReasonText(alert), {person:person.id}]);
    }
    const child = state.children?.find(c => c.hungry || c.mentor == null);
    if (child) items.push([child.name + ' · Семья', childActivity(child), {person:child.id}]);
    const food = C.rationForecast(state);
    if (food.firstGap) items.push(['Запаса еды меньше чем на сутки', foodWarning(food), {panel:'foodPlan'}]);
    for (const neighbor of C.knownFactions(state)) {
      const request = C.reliefStatus(state,neighbor);
      if (request.stage === 'requested') items.push([neighbor.name + ' просит еды',
        portions(request.asked) + ' · осталось ' + hoursText(request.due - state.tick),{panel:'factions'}]);
    }
    const troubled = crew.filter(c => !c.bondage && !c.casualty && (c.distress || c.strain >= 4 || C.crisis(c.task)))
      .sort((a,b) => (b.distress ?? 0) - (a.distress ?? 0) || a.mood - b.mood)[0];
    if (troubled) {
      const status = C.departureStatus(state, troubled);
      const why = status?.warning && !status.paused ? 'Может уйти через ' + tripHours(status.remaining) :
        C.crisis(troubled.task) ? 'Нервный срыв' : 'Низкое настроение';
      items.push([troubled.name + ' · ' + why, 'Проверить, кто может поддержать', {person:troubled.id}, true]);
    }
    if (state.weather === 'storm') for (const animal of state.animals) {
      if (animal.kind !== 'goat' || !journalAnimal(animal)) continue;
      const shelter = C.herdRefuge(state, animal);
      if (!shelter?.exposed) continue;
      items.push([C.animalName(animal) + ' · Под грозой', shelter.guide ? 'Ведёт под крышу · ' + shelter.guide.name :
        'Проверить укрытие и выбрать пастуха', {animal:animal.id}]);
      break;
    }
    return items;
  }
  const tripLabels = {
    freight:'Переноска грузов', wash:'До уборной', meal:'За едой', bed:'До постели',
    visit:'Досуг и встречи', safety:'До укрытия', field:'Другие дела'
  };
  const hoursText = ticks => ticks === 1 ? '30 мин' : Math.floor(ticks / 2) + (ticks % 2 ? ',5 ч' : ' ч');
  const sleepLabels = {own:'Своя постель под крышей',shared:'Общая постель под крышей',
    hut:'Хижина',onFloor:'На полу под крышей',outside:'Под открытым небом'};
  function sleepLines(report) {
    const list = el('div', undefined, 'sleep-lines');
    for (const [kind,label] of Object.entries(sleepLabels)) {
      if (!report.sleep[kind]) continue;
      const line = el('div',undefined,kind==='outside'||kind==='onFloor'?'poor-sleep':'');
      line.append(el('span',label),el('b',hoursText(report.sleep[kind])));
      list.append(line);
    }
    return list;
  }
  function sleepRuleText(promised,c) {
    const {night,day,promised:early}=C.sleepSchedule;
    return (c?'Время сна '+sleepTime(C.shiftOf(c))+'. ':'')+
      'Когда нет задач, силы возвращаются и без сна. Потребность во сне остаётся. '+
      'В часы сна житель может лечь и при запасе сил ниже '+night+', в другое время — ниже '+day+'.'+
      (promised?' При обещанном ночлеге можно лечь под крышей, когда сил меньше '+early+'.':'');
  }
  function sleepRecord(c) {
    const card = el('details',undefined,'sleep-record'), summary = el('summary');
    const content = el('div'), energy = el('b');
    card.append(summary,content);
    let signature, record, lastDay;
    function refresh() {
      card.hidden = c.dead || !!state.result;
      if (card.hidden) return;
      const date=state.dayReport?.day;
      if (date!==lastDay) {
        record=C.routineReport(state,c.id);
        lastDay=date;
      }
      const sleep=record?.sleep;
      const total=sleep && Object.values(sleep).reduce((a,b)=>a+b,0);
      const label = !record ? 'Сон и спальное место' : 'Сон за день ' + date + ' · ' +
        (total ? hoursText(total) : 'без сна');
      if (summary.textContent!==label) summary.textContent=label;
      if (!card.open) return;
      const advice=C.bedAdvice(state,c.id);
      const current='Силы сейчас · '+Math.floor(c.energy)+' из 100';
      if (energy.textContent!==current) energy.textContent=current;
      const next = JSON.stringify([date,advice,C.shiftOf(c),sleepEffect(c)]);
      if (next===signature) return;
      signature=next;
      content.replaceChildren();
      if (total) content.append(sleepLines(record));
      if (!record) content.append(el('p','Записи о сне появятся после рассвета в лагере.'));
      else if (!total) content.append(el('p','Обычный сон не отмечен. Лечение учитывается отдельно.'));
      if (!advice) return;
      const {assigned,alternative,reason} = advice;
      if (assigned) {
        content.append(action('Своё место сейчас',assigned.usable?'Под крышей · проход свободен':assigned.reason,
          ()=>visitJournalSubject({pos:assigned.pos})));
      } else if (reason) content.append(el('p',reason));
      if (alternative) {
        const {pos} = alternative;
        const reserve=action('Закрепить свободное место',assigned?'Прежнее место станет общим':'Под крышей · есть проход',()=>{
          if (command({kind:'reserveBed',person:c.id,pos})) { save(); hud(); }
          else message('Место уже недоступно. Проверьте ночлег.');
          refresh();
        });
        content.append(reserve,action('Посмотреть свободное место','',()=>visitJournalSubject({pos})));
      } else if (!assigned?.usable) content.append(action('Проверить ночлег','Свободная площадь и очередь строительства',()=>open('buildQueue')));
      content.append(el('b',sleepEffect(c)));
      content.append(energy,el('p',sleepRuleText(advice.promised,c)),action('Изменить распорядок',C.shifts[C.shiftOf(c)].name,()=>{
        openWork(c.id);
        const picker=body.querySelector('.shift-picker');
        picker.open=true;
        picker.scrollIntoView({block:'nearest'});
      }));
    }
    card.ontoggle=refresh;
    return {card,refresh};
  }
  const walkingShare = report => Math.round(report.walking * 100 / Math.max(1,report.total));
  function showRoutineTrip(trip) {
    routineTrip = trip;
    trip.road = trip.reason === 'freight' && trip.day === state.dayReport?.day ? C.freightPlan(state) : null;
    view.follow = null;
    overviewCamera = null;
    target = null;
    open('routineTrip');
    const box = canvas.getBoundingClientRect(), cut = sheet.getBoundingClientRect();
    const xs = trip.path.map(pos => pos % C.W), ys = trip.path.map(pos => Math.floor(pos / C.W));
    const x = Math.min(...xs), y = Math.min(...ys);
    const w = Math.max(...xs) - x + 1, h = Math.max(...ys) - y + 1;
    const top = Math.max(0, ($('play').getBoundingClientRect().bottom - box.top) * view.height / box.height);
    const bottom = Math.min(view.height, (cut.top - box.top) * view.height / box.height);
    const space = bottom > top + 64 ? bottom - top : view.height;
    view.scale = Math.max(view.min, Math.min(view.base * 1.25, view.width / (A.T * (w + 2)), space / (A.T * (h + 2))));
    view.x = view.width / 2 - (x + w / 2) * A.T * view.scale;
    view.y = (space === view.height ? 0 : top) + space / 2 - (y + h / 2) * A.T * view.scale;
    clampView();
  }
  function paintRoutineTrip() {
    const trip = routineTrip;
    title('Путь · день ' + trip.day);
    description(trip.who + ' · ' + tripLabels[trip.reason] + ' · ' + hoursText(trip.ticks));
    const links = el('div', undefined, 'journal-links');
    const add = (name, fn) => {
      const link = el('button',name);
      link.onclick = fn;
      links.append(link);
    };
    add('Итоги дня', () => open('routine'));
    add('Конец пути', () => visitJournalSubject({pos:trip.path.at(-1)}));
    if (trip.reason === 'freight') add('Склады', () => open('stockpiles'));
    put(links);
    if (trip.road) {
      const {cells,passes,cost} = trip.road;
      const detail = 'Носильщики ускоряются на прямых участках. ' +
        (passes>1 ? 'По каждому отрезку прошли минимум ' + passes + ' раз. ' : '') +
        'В запасе · ' + state.stock.wood;
      put(action('Проложить настил · ' + cost + ' древесины',detail, () => {
        const fresh = C.freightPlan(state);
        if (fresh?.day !== trip.day || fresh.cells.length !== cells.length || fresh.cells.some((p,i) => p!==cells[i])) {
          message('Участок изменился. Проверьте путь ещё раз.');
          open('routine');
          return;
        }
        if (!C.queuePlacement(state,cells,'floor')) return message('Здесь пока нельзя построить настил.');
        save();
        open('buildQueue');
      },'routine-road'));
    }
  }
  function routineFreight({freight,priorFreight},people) {
    if (!freight) return;
    const {steps,paved,waiting,delay} = freight;
    section('За грузом и с грузом');
    const card = el('div',undefined,'freight-record');
    const line = (label,value) => {
      const row = el('div');
      row.append(el('span',label),el('b',value));
      card.append(row);
    };
    const pace = trip => (5 * trip.ticks / trip.steps).toFixed(1).replace('.',',') + ' ч';
    line('Пройдено клеток',String(steps));
    if (steps) {
      line('Из них по полу, тропам и мостам',String(paved));
      line('В среднем на 10 клеток',pace(freight));
      if (priorFreight?.steps) line('Накануне на 10 клеток',pace(priorFreight));
    }
    if (waiting) line('Ждали свободного прохода',hoursText(waiting));
    put(card);
    if (delay?.ticks >= 2 && C.exploredCell(state,delay.pos)) {
      const who = people.get(delay.person)?.name ?? 'Носильщик';
      put(action('Занятый проход · ' + hoursText(delay.ticks),
        who + ' · показать место самой долгой задержки',()=>visitJournalSubject({pos:delay.pos})));
    }
  }
  function routineMeals(report,crew,people) {
    const {simple,cooked,table,cut,missed} = report.meals;
    const children = state.childMeals?.tick === report.day * C.DAY ? state.childMeals.outcomes : [];
    if (!simple && !cooked && !cut && !missed && !children.length) return;
    const card = el('div',undefined,'meal-record');
    const line = (label,value,warn = false) => {
      const row = el('div',undefined,warn ? 'meal-short' : '');
      row.append(el('span',label),el('b',String(value)));
      card.append(row);
    };
    const hungry = children.filter(child=>!child.fed);
    line('Взрослые съели',portions(simple+cooked));
    if (cooked) line('Из них готовых блюд',cooked);
    if (table) line('За столом',table);
    if (report.meals.talks) line('Бесед за столом',report.meals.talks);
    if (cut) line('Без обеда из-за экономии',cut);
    for (const share of children.filter(c=>c.from!=null)) {
      const guardian=people.get(share.from)?.name;
      const child=state.children?.find(c=>c.id===share.id) ?? people.get(share.id);
      line('Ужин на завтрак',(guardian ?? 'Опекун')+' → '+(child?.name ?? 'ребёнок'));
    }
    if (missed) line('Не удалось поесть',missed,true);
    if (children.length) line('Дети завтракали',children.length-hungry.length + ' из ' + children.length, !!hungry.length);
    section('Как питались');
    put(card);
    const priority = hungry.find(row=>state.children?.some(c=>c.id===row.id));
    const adult = crew.filter(row=>row.report.meals.missed && !people.get(row.id).dead)
      .sort((a,b)=>b.report.meals.missed-a.report.meals.missed)[0];
    if (priority) {
      const ward = state.children.find(c=>c.id===priority.id);
      put(action(ward.name + ' · без завтрака', 'Проверить очередь на рассвете',()=>visitJournalSubject({person:ward.id})));
    } else if (adult) {
      const person = people.get(adult.id);
      put(action(person.name + ' · пропуски еды · ' + adult.report.meals.missed,
        'Узнать, как житель себя чувствует',()=>visitJournalSubject({person:person.id})));
    }
    put(action('Питание на сутки','Запасы, доставка и паёк',()=>open('foodPlan')));
  }
  function winterReview(people) {
    const night=state.dayReport?.winter;
    if (!night) return;
    const {supper,early,ripe,received,warmth}=night;
    section('Помощь за сутки');
    const rows=el('section',undefined,'meal-forecast');
    if (early) rows.append(el('span','Собрали раньше срока · '+portions(early)));
    if (ripe) rows.append(el('span','Успело созреть до сбора · '+portions(ripe)));
    if (received) rows.append(el('span','От соседей · '+portions(received)));
    if (early || ripe || received) rows.append(el('small','Урожай и посылки попадают в запас после переноски.'));
    if (supper) rows.append(el('b',supper.guardian+' → '+supper.name),
      el('small',supper.reason ? 'Ужин остался у опекуна. '+supper.reason+'.' : 'Опекун пропустил ужин и отложил порцию до утра.'));
    if (warmth) {
      const {helper,person,mood,relation}=warmth;
      const names=[helper,person].map(id=>people.get(id)?.name ?? 'Житель').join(' и ');
      rows.append(el('b','У огня · '+names),el('small','Настроение +'+mood+' · отношения +'+relation));
    }
    rows.append(action('План на холода','Проверить запас и тепло сейчас',()=>open('winter')));
    put(rows);
  }
  function paintRoutine() {
    const report = C.routineReport(state);
    if (!report) return open('journal');
    title('Итоги дня ' + report.day);
    const bar = el('div', undefined, 'routine-bar');
    bar.setAttribute('aria-hidden','true');
    const key = el('div', undefined, 'routine-key');
    for (const [kind,label] of Object.entries({walking:'В пути',work:'Дела',personal:'Быт и досуг',rest:'Сон и лечение',idle:'Без задачи'})) {
      const segment = el('span',undefined,'routine-' + kind);
      segment.style.flexGrow = report[kind];
      bar.append(segment);
      const caption = el('div',undefined,segment.className);
      caption.append(el('span',label),el('b',hoursText(report[kind])));
      key.append(caption);
    }
    const share = walkingShare(report);
    const previous = report.previous ? ' · накануне ' + walkingShare(report.previous) + '%' : '';
    const total = el('div', undefined, 'routine-total');
    total.append(el('b','В пути ' + share + '%' + previous),bar,key);
    const sample = report.observed < C.DAY ? 'Наблюдение за ' + hoursText(report.observed) : 'С рассвета до рассвета';
    total.append(el('small', sample + ' · сумма времени взрослых в лагере'));
    put(total);
    const people = new Map(state.colonists.map(c => [c.id,c]));
    const journeys = Object.entries(report.travel).sort((a,b) => b[1]-a[1]);
    if (journeys.length) section('Куда ходили');
    const trips = el('div',undefined,'routine-trips');
    for (const [reason,ticks] of journeys) {
      const example = report.trips[reason];
      const label = tripLabels[reason] + ' · ' + hoursText(ticks);
      const who = people.get(example.person)?.name ?? 'Житель';
      if (example.path.length > 1 && example.path.every(pos => C.exploredCell(state,pos))) {
        const detail = 'Самый долгий путь · ' + who + ' · ' + hoursText(example.ticks);
        trips.append(action(label,detail,() => showRoutineTrip({...example,who,reason,day:report.day}),'routine-path'));
      } else trips.append(el('p',label));
    }
    if (journeys.length) put(trips);
    const crew = Object.keys(state.dayReport.people).map(Number).filter(id => people.has(id))
      .map(id => ({id, report:C.routineReport(state,id)})).sort((a,b) => b.report.walking - a.report.walking);
    routineFreight(report,people);
    winterReview(people);
    routineMeals(report,crew,people);
    if (Object.values(report.sleep).some(Boolean)) {
      section('Где спали');
      put(sleepLines(report));
      const poor = ({report:{sleep}}) => sleep.onFloor + sleep.outside;
      const worst = crew.filter(row=>!people.get(row.id).dead && poor(row)).sort((a,b)=>poor(b)-poor(a))[0];
      if (worst) put(action(people.get(worst.id).name + ' · ' + hoursText(poor(worst)) + ' без крытой постели',
        'Узнать, где можно спать сейчас',()=>{
          if (!state.colonists.some(c=>c.id===worst.id && !c.dead)) return message('Житель больше не в лагере.');
          focusPerson(worst.id,true);
          const record=body.querySelector('.sleep-record');
          if (record) { record.open=true; updatePanel?.(); record.scrollIntoView({block:'start'}); }
        }));
    } else if (crew.length) {
      section('Где спали');
      description('За время наблюдения обычный сон не отмечен. '+sleepRuleText(false));
      put(action('Проверить ночлег','Места под крышей и очередь строительства',()=>open('buildQueue')));
    }
    const walkers = crew.filter(row=>row.report.walking>0).slice(0,3);
    if (walkers.length) {
      section('Больше всех в пути');
      for (const {id,report:person} of walkers) {
        const main = Object.entries(person.travel).sort((a,b) => b[1]-a[1])[0];
        put(action(people.get(id).name + ' · ' + hoursText(person.walking), main ?
          tripLabels[main[0]] + ' · ' + hoursText(main[1]) : 'В пути', () => visitJournalSubject({person:id})));
      }
    }
    put(action('В летопись','',() => open('journal')));
    updatePanel = () => { if (state.dayReport?.day !== report.day) paintSheet(); };
  }
  function pledgeLink(id) {
    const card = action(' ',' ',() => open('pledge'),'pledge-link');
    const refresh = (filter=true) => {
      const p = C.pledgeStatus(state);
      const who = id ?? (panel === 'journal' && journalResident?.id);
      card.hidden = !filter || !p || who!=null && who!==p.target && who!==p.speaker;
      if (card.hidden) return;
      const label = (p.active?'Обещание':'Просьба') + ' · ' + p.name;
      const need = p.type==='bed' ? 'Постель под крышей' : 'Завтраки для ребёнка';
      const detail = need + (p.active?' · '+p.progress+'/2 · до дня '+C.day({tick:p.due}):' · обсудить');
      if (card.firstElementChild.textContent!==label) card.firstElementChild.textContent=label;
      if (card.lastElementChild.textContent!==detail) card.lastElementChild.textContent=detail;
    };
    refresh();
    return {card,refresh};
  }
  function paintPledge() {
    const current = C.pledgeStatus(state);
    if (!current) return open('journal');
    const {asked,target} = current;
    const box = el('div', undefined, 'pledge');
    put(box);
    let signature;
    function decide(choice,pos) {
      const order = {kind:'pledge',asked,target,action:choice};
      if (pos!=null) order.pos=pos;
      if (!command(order)) {
        message('Ситуация изменилась. Проверьте просьбу.');
        return updatePanel?.();
      }
      save();
      hud();
      if (choice==='pass'||choice==='withdraw') return open('journal');
      updatePanel?.();
    }
    updatePanel = () => {
      const p=C.pledgeStatus(state);
      if (!p || p.asked!==asked || p.target!==target) return open('journal');
      const food=p.type==='food';
      const bed=food ? null : C.pledgeBed(state);
      const next = JSON.stringify([p,bed]);
      if (signature===next) return;
      signature=next;
      title(p.active?'Обещание лагеря':'Просьба о помощи');
      const person = food ? state.children?.find(child=>child.id===target) : state.colonists.find(c=>c.id===target);
      const cause = food ? 'На рассвете не хватило завтрака. Просит · '+p.by :
        p.outside ? 'Ночлег под открытым небом' : 'Ночлег на полу';
      const name = action(p.name,cause,()=>visitJournalSubject({person:target}),'pledge-person');
      if (person) name.prepend(portraitFor(person));
      const mission = food ? 'Два завтрака подряд. Если ребёнок повзрослеет раньше, достаточно последнего завтрака.' :
        'Поспать час на кровати или спальном месте под крышей. Если место свободно, можно лечь пораньше.';
      const summary=el('div',undefined,'pledge-goal');
      summary.append(el('p',mission));
      if (p.active) {
        summary.append(el('b',food?'Завтраки подряд · '+p.progress+'/2':'Сон · '+(p.progress*30)+' из 60 мин'));
        const progress=meter(p.progress*50);
        summary.append(progress);
      }
      summary.append(el('small',(p.active?'Срок · ':'Ответ до рассвета · ')+dayAndTime(p.due)));
      if (p.active && p.waiting) summary.append(el('small','Если на рассвете помощь ещё невозможна, срок продлится на день.'));
      summary.append(el('small',p.by+' · настроение за успех до +'+p.effects.kept+', за срыв '+p.effects.missed));
      box.replaceChildren(name,summary);
      if (!p.active) box.append(action('Дать обещание','Срок · '+dayAndTime(p.asked+3*C.DAY),()=>decide('accept'),'primary'));
      if (food) {
        box.append(action('Питание на сутки','Проверить порции, очередь детей и доставку',()=>open('foodPlan')));
      } else {
        if (bed?.usable && !bed.assigned && p.active) {
          box.append(action('Закрепить место · '+p.name,'Свободно под крышей' +
            (C.assignedBed(state,p.target)!=null?' · прежнее место станет общим':''),()=>decide('assign',bed.pos)));
        }
        if (bed) box.append(action(bed.assigned?'Показать своё место':'Показать свободное место',
          bed.usable?'Под крышей · есть проход':bed.covered?'Занято или нет безопасного прохода':'Нужна крыша',
          ()=>visitJournalSubject({pos:bed.pos})));
        box.append(action('Проверить ночлег','Места под крышей и очередь строительства',()=>open('buildQueue')));
      }
      box.append(p.active ? action('Отозвать обещание',p.by+' · настроение '+p.effects.withdrawn,()=>decide('withdraw')) :
        action('Не обещать','Без последствий для настроения',()=>decide('pass')));
    };
    updatePanel();
  }
  function paintJournal() {
    title('Летопись');
    $('journal-day').hidden = !state.dayReport;
    $('journal-day').onclick = () => open('routine');
    if (journalResident) put(action('События · ' + journalResident.name, 'Снять фильтр по жителю', () => {
      journalResident = null;
      paintSheet();
    }, 'chosen'));
    const filters = {
      all: ['Всё', () => true], people: ['Люди', entry => entry.scope === 'people'],
      trails: ['Походы', entry => entry.scope === 'trails' || entry.kind === 'journey'],
      alerts: ['Тревоги', entry => entry.kind === 'bad']
    };
    const controls = el('div', undefined, 'journal-filters');
    controls.setAttribute('aria-label', 'Фильтр летописи');
    controls.setAttribute('role', 'group');
    const current = el('div', undefined, 'journal-now');
    const pledge = pledgeLink();
    const list = el('div', undefined, 'journal-entries');
    const newer = el('button', 'Показать новые записи', 'journal-new');
    let head, lastConcerns, expanded = false;
    function showConcerns() {
      pledge.refresh(journalFilter==='all'||journalFilter==='people');
      const items = journalFilter === 'all' && !journalResident ? journalConcerns() : [];
      const key = JSON.stringify(items);
      if (lastConcerns === key) return;
      lastConcerns = key;
      current.hidden = !items.length;
      current.replaceChildren();
      if (!items.length) return;
      const header = el('div', undefined, 'journal-heading');
      header.append(el('h3', 'Сейчас в лагере'));
      if (items.length > 1) {
        const more = el('button', expanded ? 'Свернуть' : 'Ещё ' + (items.length - 1));
        more.setAttribute('aria-expanded', String(expanded));
        more.onclick = () => { expanded = !expanded; lastConcerns = null; showConcerns(); };
        header.append(more);
      }
      current.append(header);
      for (const [label, detail, focus, support] of expanded ? items : items.slice(0,1)) {
        current.append(action(label, detail, () => visitJournalSubject(focus, support), 'journal-priority'));
      }
    }
    function showEntries() {
      const people = new Map([...state.colonists, ...(state.children ?? [])].map(c => [c.id, c]));
      const entries = state.log.filter(entry => filters[journalFilter][1](entry) &&
        (!journalResident || entry.focus?.person === journalResident.id || entry.focus?.companion === journalResident.id));
      list.replaceChildren(...(entries.length ? entries.map(entry => journalLinks(entry, people)) : [el('p', 'Записей пока нет.')]));
      for (const button of controls.children) button.setAttribute('aria-pressed', button.dataset.filter === journalFilter);
      head = state.log[0];
      newer.hidden = true;
      showConcerns();
    }
    for (const [id, [label]] of Object.entries(filters)) {
      const button = el('button', label);
      button.dataset.filter = id;
      button.onclick = () => { journalFilter = id; if (id === 'all' && !journalResident) readJournal(); showEntries(); };
      controls.append(button);
    }
    newer.onclick = () => { body.scrollTop = 0; readJournal(); showEntries(); };
    put(controls, current, pledge.card, newer, list);
    showEntries();
    updatePanel = () => {
      $('journal-day').hidden = !state.dayReport;
      if (body.scrollTop>=10) {
        if (head!==state.log[0]) newer.hidden=false;
        return;
      }
      showConcerns();
      if (head === state.log[0]) return;
      showEntries();
    };
  }
  function paintReport() {
    title('Экспедиция ' + report.number);
    description(C.endings[report.ending] + ' · ' + plural(report.survived, ['день', 'дня', 'дней']) + ' · ' + report.embers + ' углей');
    const code = el('p', 'Код карты ');
    code.append(el('code', C.codeFor(report.seed, report.mapVersion), 'seed-code'));
    put(code);
    section('Поселенцы');
    for (const person of report.party) description(person.name + ' · ' + (person.dead ? deathDetails(C.settlerDeath({ log: report.highlights }, person)) :
      C.jobs[person.job] + ' · ' + plural(person.perks, ['способность', 'способности', 'способностей'])));
    if (report.station) {
      section('Дорожная станция');
      description('Верхняя тропа · ' + report.station.ridge + ' · Каменная гряда · ' + report.station.quarry +
        (report.station.missed ? ' · Сорвано ' + report.station.missed : ''));
      if (report.station.winterDelivery !== undefined) description('Зимняя поставка · День ' + C.day({ tick: report.station.winterDelivery }));
    }
    if (report.trail.length) {
      section('Находки');
      for (const trip of report.trail) {
        const route = T.routes[trip.site];
        description(route.name + ' · ' + trip.guide + ' · ' + T.supplies(trip.loot) +
          (route.find ? ' · ' + route.find : '') + (trip.injured ? ' · вернулся с травмой' : ''));
      }
    }
    if (report.highlights.length) {
      section('Из летописи');
      put(...report.highlights.map(journalEntry));
    }
    put(action('Повторить карту', state.result ? 'Загрузить условия этой экспедиции' : 'Доступно после завершения текущего забега',
      () => openNewExpedition(report), 'primary', !state.result), action('К архиву', '', () => open('archive')));
  }
  function teamLabel(label, color) {
    label.classList.add('team-label');
    label.style.setProperty('--team', color);
    return label;
  }
  function openNewExpedition(replay, panelName = 'new') {
    if (net?.playing) return;
    const options = replay ?? state;
    scenario = options.scenario ?? 'pioneers';
    eraProgression = !!options.eraProgression;
    profession = options.profession ?? 'build';
    mode = options.mode ?? 'valley';
    kit = options.kit ?? 'balanced';
    const previousCount = options.colonyCount ?? (replay ? 1 : guestSlotCount + 1);
    colonySlots = Array.from({ length: guestSlotCount }, (_, index) =>
      options.colonySlots?.[index] ?? (index < previousCount - 1 ? 'bot' : 'open'));
    seedCode = replay ? C.codeFor(replay.seed, replay.mapVersion) : '';
    open(panelName);
  }
  function startRun(options, seed) {
    timing = null;
    overlayPin = beautyCache = airCache = null;
    guide = Tutorial.restore();
    lessonCheck = lessonKey = null;
    state = Sim.create(seed ?? randomSeed(state.seed), meta, options);
    C = Sim.forMap(state.mapVersion);
    state.tempo = tempoOverrides;
    state.visionEnabled = true;
    C.prepareFactions(state);
    enterWorld();
  }
  function enterWorld() {
    A.setMap(C);
    view.min = Math.min(view.width / (A.WIDTH + A.T), view.height / (A.HEIGHT + A.T));
    effects = [];
    workEffects = [];
    pendingLevelUp = null;
    journalFilter = 'all';
    view.follow = null;
    peopleKey = ''; selected = null; selectedGroup.clear(); selectedAnimal = null; stopPlacement();
    objectSelection = lastMapTap = previousMapTap = null;
    elapsed = 0; hasAdvanced = false;
    workPerson = workBranch = gearPerson = null; patrolDen = null;
    lastLog = state.log[0]; seenRequest = undefined; readJournal();
    close(); updateDraft(); message(''); recenter(C.campPosition(state), true); updateHealthAlerts(); hud(); save();
  }
  function paintNew(restarting = false) {
    title(restarting ? 'Перезапустить забег?' : 'Новая экспедиция');
    if (restarting) description('Начало нового забега заменит текущее сохранение.');
    const size = el('p');
    function updateSize() {
      const { W, H } = Sim.forMap(C.mapFromCode(seedCode)?.mapVersion ?? 3);
      size.textContent = 'Карта · ' + W + ' × ' + H + ' клеток';
    }
    updateSize(); put(size);
    section('Места в забеге');
    const slots = el('div', undefined, 'expedition-slots');
    const playerSlot = el('div', undefined, 'expedition-slot');
    playerSlot.append(teamLabel(el('span', 'Место 1'), C.teamColors[0]), el('strong', 'Ты'));
    slots.append(playerSlot);
    const summary = el('p');
    const updateSummary = () => {
      const bots = colonySlots.filter(slot => slot === 'bot').length;
      summary.textContent = 'Твоя колония' + (bots ? ' и ' + plural(bots, ['бот', 'бота', 'ботов']) : ' · одиночный забег');
    };
    for (const [index, slot] of colonySlots.entries()) {
      const row = el('label', undefined, 'expedition-slot');
      const select = el('select');
      for (const [value, name] of [['bot', 'Бот'], ['open', 'Открытый слот']]) {
        const option = el('option', name);
        option.value = value;
        select.append(option);
      }
      select.value = slot;
      select.addEventListener('change', () => {
        colonySlots[index] = select.value;
        updateSummary();
      });
      row.append(teamLabel(el('span', 'Место ' + (index + 2)), C.teamColors[index + 1]), select);
      slots.append(row);
    }
    updateSummary();
    put(slots, summary);
    description('Открытые места остаются пустыми при запуске.');
    section('Зима');
    const profiles = el('div', undefined, 'columns profiles');
    for (const [id, profile] of Object.entries(C.modes)) {
      if (!profile.unlock || meta.unlocked.includes(profile.unlock)) {
        profiles.append(action(profile.name, profile.text, () => { mode = id; paintSheet(); }, mode === id ? 'chosen' : ''));
      }
    }
    put(profiles);
    section('Развитие поселения');
    const progression = action('Путь цивилизации', 'Открывать каменные постройки, плавку и больничные кровати по мере исследований. Правила общие для всех лагерей.', () => {
      eraProgression = !eraProgression;
      updateProgression();
    });
    const updateProgression = () => {
      progression.firstElementChild.textContent = 'Путь цивилизации · ' + (eraProgression ? 'включён' : 'выключен');
      progression.classList.toggle('chosen', eraProgression);
      progression.setAttribute('aria-pressed', String(eraProgression));
    };
    updateProgression();
    put(progression);
    section('Стартовые условия');
    for (const [id, label, detail] of [
      ['pioneers', 'Пустая поляна', 'Трое поселенцев и походные припасы. Место для жилья, склада и полей выбираете вы.'],
      ['standard', 'Тропа вдоль реки', 'Грядка и сбалансированные припасы у переправы.'],
      ...C.unlocks.filter(u => u.type === 'Старт' && meta.unlocked.includes(u.id)).map(u => [u.id, u.name, u.text])
    ]) put(action(label, detail, () => { scenario = id; paintSheet(); }, scenario === id ? 'chosen' : ''));
    if (scenario === 'pioneers') {
      section('Стартовые припасы');
      for (const [id, option] of Object.entries(C.pioneerKits)) {
        const {wood, food, meds} = option.stock;
        put(action(option.name, wood + ' древесины · ' + food + ' пищи · ' + meds + ' лекарства',
          () => { kit = id; paintSheet(); }, kit === id ? 'chosen' : ''));
      }
    }
    const professions = C.unlocks.filter(u => u.type === 'Профессия' && meta.unlocked.includes(u.id));
    if (professions.length) {
      section('Третий поселенец');
      for (const [id, name] of [
        ['build', 'Марта · плотник'],
        ...professions.map(u => [u.id, u.id === 'medic' ? 'Савва · лекарь' : 'Рада · следопыт'])
      ]) put(action(name, '', () => { profession = id; paintSheet(); }, profession === id ? 'chosen' : ''));
    }
    const label = el('label', 'Код карты', 'seed-label');
    const input = el('input');
    input.autocomplete = 'off'; input.autocapitalize = 'characters'; input.spellcheck = false;
    input.maxLength = 9; input.value = seedCode; input.placeholder = 'Случайная карта';
    const feedback = el('small', '', 'seed-error');
    feedback.setAttribute('role', 'status');
    label.append(input);
    input.addEventListener('input', () => { seedCode = input.value; feedback.textContent = ''; input.removeAttribute('aria-invalid'); updateSize(); });
    put(label, feedback, action(restarting ? 'Начать заново' : 'Разжечь огонь', '', () => {
      const map = seedCode.trim() ? C.mapFromCode(seedCode) : undefined;
      if (map === null) {
        input.setAttribute('aria-invalid', 'true');
        feedback.textContent = 'Введите код из архива, например 3-JR.';
        input.focus();
        return;
      }
      startRun({ scenario, profession, mode, kit, colonySlots, eraProgression, mapVersion: map?.mapVersion }, map?.seed);
    }, 'primary'));
    if (restarting) put(action('Отмена', '', () => open('menu')));
  }
  const signedValue = n => (n > 0 ? '+' : '') + (Math.round(n * 10) / 10).toLocaleString('ru');
  const outings = { talk:'Беседа', walk:'Прогулка', view:'Тихий отдых', explore:'Разведка' };
  function roomPanel(pos) {
    const box = el('details', undefined, 'room-report');
    const warmth = warmRoomControls(pos);
    const header = el('summary'), name = el('b'), rating = el('span'), summary = el('small');
    header.append(name,rating,summary);
    const stats = el('div', undefined, 'room-stats');
    const values = ['Свободно','Чистота','Обстановка','Крыша'].map(label => {
      const field = el('span',label), value = el('b');
      field.append(value); stats.append(field);
      return value;
    });
    const influence = el('p'), hint = el('p'), dirt = el('p');
    const clean = action('Убрать в первую очередь',' ',() => {
      const urgent = clean.getAttribute('aria-pressed') !== 'true';
      if (C.colonyCommand(state,C.colonyId(state),{ kind:'clean', pos, urgent })) {
        save(); refresh();
      }
    });
    let roofCells = [];
    const cover = action('Накрыть комнату',' ',() => {
      const previous = roofCells;
      refresh();
      if (!roofCells.length || roofCells.join() !== previous.join()) return message('Комната изменилась. Проверьте разметку.');
      if (!command({kind:'place',type:'roof',cells:roofCells})) return message('Проверьте доступ в комнату.');
      save();
      open('buildQueue');
    });
    box.append(header,stats,influence,hint,cover,dirt,clean);
    const tile = state.tiles[pos];
    box.open = !tile.stockpile && !tile.order && ['grass','path','floor','stoneFloor','tileFloor'].includes(tile.type);
    function refresh() {
      const visible = C.vision(state)?.visible;
      if (visible && !visible[pos]) { box.hidden = warmth.box.hidden = true; return; }
      const room = C.roomReport(state,pos,visible), stain = state.grime?.[pos];
      warmth.refresh(room);
      box.hidden = !room && !stain;
      if (box.hidden) return;
      const full = !!room && !room.partial;
      name.textContent = full ? room.roles.join(' · ') : room ? 'Помещение' : 'Уборка';
      rating.textContent = full ? room.label + ' · ' + room.score + '/100' : '';
      rating.classList.toggle('poor',full && room.score < 45);
      summary.textContent = full ? 'Площадь ' + room.area + ' · Чистота ' + room.cleanliness + '%' :
        room ? 'Для оценки нужен обзор всей комнаты' : 'Грязь под открытым небом смоет дождь';
      stats.hidden = hint.hidden = !full;
      roofCells = full && room.roof < room.area ? [...room.cells].filter(cell => C.canPlace(state,cell,'roof')) : [];
      cover.hidden = !roofCells.length;
      if (!cover.hidden) {
        cover.lastElementChild.textContent = 'Клеток ' + roofCells.length + ' · Древесина ' + roofCells.length * C.project('roof').cost;
      }
      const effects = [];
      if (full) {
        values[0].textContent = room.free + '/' + room.area;
        values[1].textContent = room.cleanliness + '%';
        values[2].textContent = signedValue(room.decor);
        values[3].textContent = room.roof + '/' + room.area;
        const planned = room.area > room.roof ? [...room.cells].filter(cell => C.layerOrders(state,cell).includes('roof')).length : 0;
        hint.textContent = planned ? 'В очереди на крышу · ' + planned + ' из ' + (room.area-room.roof) + ' открытых клеток.' :
          room.cleanScore > room.score && room.roof === room.area ?
          'Уборка повысит уют с ' + room.score + ' до ' + room.cleanScore + ' из 100.' : room.hint;
        if (room.sleep != null) effects.push('Сон ' + signedValue(room.sleep) + ' за сутки');
        if (room.meal != null) effects.push('Обед ' + signedValue(room.meal) + ' за 12 ч');
        if (effects.length) effects.unshift('Настроение');
        if (room.recovery < 1) effects.push('Отдых в лазарете −' + Math.round(100*(1-room.recovery)) + '%');
        if (room.research < 1) effects.push('Исследования −' + Math.round(100*(1-room.research)) + '%');
      }
      influence.hidden = !effects.length;
      influence.textContent = effects.join(' · ');
      const patches = (room?.patches ?? [pos]).filter(cell => C.ownsGrime(state,cell));
      const kinds = { mud:'Следы грязи', food:'Пролитая еда', scraps:'Остатки разделки', waste:'Бытовые отходы', urine:'Моча', feces:'Кучка кала', vomit:'Рвота' };
      if (!room && (stain?.kind==='urine' || stain?.kind==='feces')) {
        hint.hidden=false;
        hint.textContent=summary.textContent=!C.absorbable(state,pos) ? 'На твёрдой поверхности нужна уборка' :
          stain.kind==='urine' ? 'Лужа впитается за два часа. Дождь поможет.' :
          'На земле кучка разложится за двое суток. Дождь поможет.';
      }
      dirt.hidden = !stain;
      if (stain) dirt.textContent = kinds[stain.kind] + ' · ' + signedValue(-3*stain.amount) + ' к красоте вокруг';
      clean.hidden = !patches.length;
      if (!clean.hidden) {
        const urgent = patches.every(cell => state.grime[cell].urgent);
        const workers = C.campCrew(state).filter(c => C.workPriority(c,'haul'));
        const cleaner = workers.find(c => c.task?.job === 'clean' && patches.includes(c.task.pos));
        clean.firstElementChild.textContent = urgent ? 'Снять приоритет уборки' : full ? 'Убрать комнату в первую очередь' : 'Срочно убрать здесь';
        clean.lastElementChild.textContent = (full ? 'Грязных клеток ' + patches.length + ' · ' : '') +
          (cleaner ? cleaner.name + (cleaner.task.path.length ? ' идёт убирать' : ' убирает') :
            workers.length ? 'Работа «Перенос»' : 'Включите «Перенос» у поселенца');
        clean.classList.toggle('chosen',urgent);
        clean.setAttribute('aria-pressed',String(urgent));
        clean.disabled = !!state.result;
      }
    }
    return {box,refresh,warmth:warmth.box};
  }

  const visitHours = ticks => (ticks * 24 / C.DAY).toLocaleString('ru') + ' ч';
  function remembranceCard(c) {
    const box = el('div',undefined,'remembrance');
    const title = el('h3'), memory = el('p'), status = el('p');
    const visit = action('Побыть у могилы',' ',() => {
      const plan = C.remembrance(state,c);
      if (!plan) return;
      if (C.colonyCommand(state,C.colonyId(state),{kind:'remember',person:c.id,deceased:plan.loss.id,cancel:!!plan.active})) {
        save(); hud();
      } else message('Сейчас подойти к могиле не получается. Проверьте путь и состояние жителя.');
      updatePanel?.();
    });
    const locate = action('Показать тело','',() => {
      const plan = C.remembrance(state,c);
      if (plan?.grave !== undefined) {
        target = plan.grave;
        recenter(target,true);
        open('tile');
      } else if (plan?.body) inspectBody(plan.body);
    });
    const bury = action('Поручить погребение','Вещи останутся с умершим',() => {
      const plan = C.remembrance(state,c);
      if (plan?.body && !plan.order && C.setBodyOrder(state,plan.body,'bury')) { save(); updatePanel?.(); }
    });
    const mark = action('Разметить могилу','1 клетка · без затрат',()=>selectTool('grave'));
    box.append(title,memory,status,visit,bury,mark,locate);
    function refresh() {
      const plan = C.remembrance(state,c);
      box.hidden = !plan;
      if (!plan) return;
      const {loss,active,reason,grave} = plan;
      title.textContent = (loss.partner ? 'Утрата близкого человека' : 'Память о друге') + ' · ' + loss.name;
      memory.textContent = loss.story + (loss.count>1 ? '. Недавних потерь · ' + loss.count : '');
      const needGrave = !!plan.body && !C.hasOpenGrave(state);
      bury.hidden = !plan.body || !!plan.order || !!reason;
      mark.hidden = !needGrave || !!reason;
      locate.hidden = !plan.body && grave === undefined;
      locate.firstElementChild.textContent = grave !== undefined ? 'Показать могилу' : 'Осмотреть тело';
      visit.hidden = grave === undefined || !!loss.visit;
      visit.disabled = !!reason;
      visit.firstElementChild.textContent = active ? 'Отменить посещение' : 'Побыть у могилы';
      visit.lastElementChild.textContent = reason || (active ? 'Без прощания настроение не изменится' :
        'Настроение до +' + plan.mood + ' · от ' + visitHours(plan.eta) + ' с дорогой');
      status.textContent = loss.visit ? 'Прощание · настроение ' + signedValue(loss.visit.mood) :
        active ? (active.steps ? 'В пути · осталось шагов ' + active.steps :
          'До конца прощания ' + visitHours(plan.duration-active.work)) :
        grave !== undefined ? 'У могилы нужно провести ' + visitHours(plan.duration) +
          '. Попрощаться можно ещё ' + visitHours(plan.remaining) + '.' :
        reason || (plan.order === 'strip' ? 'Сначала нужно снять вещи с тела.' :
          (plan.order === 'bury' ? 'Погребение поручено. ' : 'После погребения можно будет попрощаться. ') +
          (needGrave ? 'Нужна свободная могила.' : ''));
    }
    return {box,refresh};
  }
  function graveVisitors(deceased) {
    const visits = el('p'), people = el('div',undefined,'grave-visitors');
    const history = action('История жизни · ' + deceased.name,deathDetails(C.settlerDeath(state,deceased)),()=>{
      focusPerson(deceased.id,false);
      const story = body.querySelector('.life-story');
      if (story) { story.open = true; story.scrollIntoView({block:'start'}); }
    });
    put(visits,people,history);
    let names;
    return () => {
      const mourners = C.mourners(state,deceased.id);
      visits.hidden = !deceased.body?.visits;
      if (!visits.hidden) visits.textContent = 'Пришли попрощаться · ' + deceased.body.visits;
      const ids = mourners.map(c=>c.id).join(',');
      if (ids === names) return;
      names = ids;
      people.hidden = mourners.length === 0;
      people.replaceChildren(...mourners.map(c=>action(c.name + ' · попрощаться','Открыть карточку и проверить путь к могиле',()=>{
        focusPerson(c.id,true);
        body.querySelector('.remembrance:not([hidden])')?.scrollIntoView({block:'start'});
      })));
    };
  }
  function friendSupportCard(c) {
    const box = el('div',undefined,'friend-support');
    const title = el('h3'), hint = el('p'), list = el('div',undefined,'friend-choices');
    const more = el('details'), summary = el('summary'), others = el('div',undefined,'friend-choices');
    const hours = visitHours;
    const send = order => {
      if (C.colonyCommand(state,C.colonyId(state),{ kind:'support', ...order })) { save(); hud(); }
      else message('Встреча уже недоступна. Проверьте состояние обоих друзей.');
      updatePanel?.();
    };
    let active;
    const cancel = action('Отменить встречу',' ',() => {
      if (active) send({ person:active.person, friend:active.friend, cancel:true });
    });
    const buttons = new Map();
    more.append(summary,others);
    box.append(title,hint,list,more,cancel);
    function refresh() {
      const status = C.friendSupport(state,c);
      box.hidden = !status;
      if (!status) return;
      const { choices, recent, effort, duration } = status;
      active = status.active;
      const risk = C.departureStatus(state,c);
      title.textContent = 'Поддержка друга' + (risk && !risk.paused ? ' · до ухода ' + hours(risk.remaining) :
        C.crisis(c.task) ? ' · срыв' : !recent && c.mood < 27 ? ' · настроение ' + Math.round(c.mood) + '%' : '');
      cancel.hidden = !active;
      list.hidden = !choices.length;
      more.hidden = choices.length <= 2;
      if (active) {
        hint.textContent = (active.steps ? active.name + ' в пути. Осталось шагов · ' + active.steps :
          active.name + ' и ' + active.recipient + ' · до конца беседы ' + hours(duration-active.work)) +
          '. После встречи · ' + active.recipient + ' +' + active.mood + ' к настроению.';
        cancel.lastElementChild.textContent = active.work ? 'Потраченные силы не вернутся' : 'Пока никто не потратил силы';
      } else if (recent) {
        hint.textContent = (recent.effort ? 'Помощь другу · ' + recent.name + ' · силы −' + recent.effort :
          'Беседа · ' + recent.name + ' · настроение +' + recent.mood) +
          '. Новая встреча через ' + hours(status.remaining) + '.';
      } else {
        hint.textContent = status.reason || 'Оба отложат дела на ' + hours(duration) +
          '. Друг потратит ' + effort + ' сил. Повторить можно через сутки.';
        summary.textContent = 'Другие друзья · ' + (choices.length-2);
        for (const [i,choice] of choices.entries()) {
          let button = buttons.get(choice.id);
          if (!button) {
            button = action('Позвать · ' + choice.name, ' ', () => send({person:c.id, friend:choice.id}), 'friend');
            button.append(el('small'));
            buttons.set(choice.id,button);
          }
          button.disabled = !!choice.reason;
          button.children[1].textContent = choice.reason || 'Настроение +' + choice.mood +
            ' · от ' + hours(choice.eta) + (choice.path.length ? ' с дорогой' : '');
          button.lastElementChild.hidden = !!choice.reason;
          if (!choice.reason) button.lastElementChild.textContent = 'Дружба +' + choice.score +
            ' · силы ' + Math.floor(choice.energy) + ' → ' + Math.floor(choice.energy-effort);
          const parent = i<2 ? list : others, at = i<2 ? i : i-2;
          if (parent.children[at] !== button) parent.insertBefore(button,parent.children[at] ?? null);
        }
        for (const [id,button] of buttons) if (!choices.some(choice => choice.id === id)) {
          button.remove();
          buttons.delete(id);
        }
      }
    }
    return {box,refresh};
  }
  function pastimeCard(c) {
    const box = el('div', undefined, 'pastime');
    const toggle = action('Досуг', ' ', () => {
      detail.hidden = !detail.hidden;
      toggle.setAttribute('aria-expanded', String(!detail.hidden));
    });
    toggle.setAttribute('aria-expanded','false');
    const bar = meter(0, false);
    toggle.append(bar);
    const detail = el('div', undefined, 'pastime-detail');
    detail.hidden = true;
    const beauty = el('p'), memory = el('p'), tip = el('p');
    const options = el('div', undefined, 'pastime-options');
    const actions = Object.entries(outings).map(([kind, label]) => {
      const button = action(label, '', () => {
        if (C.colonyCommand(state, C.colonyId(state), { kind:'leisure', person:c.id, activity:c.leisurePlan === kind ? null : kind })) {
          save(); refresh();
        }
      });
      options.append(button);
      return { button, kind };
    });
    const sleep = el('p'), meal = el('p');
    detail.append(beauty, sleep, meal, memory, tip, options);
    box.append(toggle, detail);
    function refresh() {
      box.hidden = c.dead || !!c.casualty || C.away(state,c);
      if (box.hidden) return;
      const place = C.surroundings(state, c.pos), points = Math.round(C.relaxation(c));
      const risk = C.departureStatus(state,c);
      const warning = risk ? 'Может уйти · ' + (risk.paused ? 'отсчёт приостановлен' :
        'через ' + (risk.remaining * 24 / C.DAY).toLocaleString('ru') + ' ч') :
        C.crisis(c.task) ? 'Срыв' : c.strain >= 4 ? 'На грани срыва' : '';
      const planned = c.leisurePlan ? 'Далее · ' + outings[c.leisurePlan] : '';
      toggle.firstElementChild.textContent = 'Досуг ' + points + '%  ·  Красота ' + signedValue(place.score);
      toggle.children[1].textContent = [warning, planned || 'Настроение и планы'].filter(Boolean).join(' · ');
      toggle.classList.toggle('strained', !!warning);
      bar.firstElementChild.style.width = points + '%';
      bar.classList.toggle('warning', points < 33);
      beauty.textContent = 'К красоте ' + signedValue(place.decor) + ' за окружение, ' + signedValue(place.clutter) +
        ' за беспорядок. Настроение в час ' + signedValue(place.mood*2) + ' от красоты и ' + signedValue(C.moodFromLeisure(c)*2) + ' от досуга.' +
        (C.restMood(state,c) ? ' Сытость и бодрость дают ещё ' + signedValue(C.restMood(state,c)*2) + ' в час.' : '');
      for (const [line,kind,label,duration] of [[sleep,'sleep','Сон',C.DAY],[meal,'meal','Обед',C.DAY/2]]) {
        const thought = c.roomThoughts?.[kind];
        line.hidden = !thought || thought.until <= state.tick;
        if (!line.hidden) line.textContent = label + ' · ' + thought.label + ' · ' +
          moodPerHour(thought.mood / duration) + ' к настроению в час · ещё ' +
          ((thought.until-state.tick)/2).toLocaleString('ru') + ' ч';
      }
      const m = c.memory;
      memory.hidden = !m;
      if (m) memory.textContent = 'Воспоминание · ' + (m.topic ?? outings[m.kind] ??
        (m.kind === 'breather' ? 'Короткая передышка' : m.kind === 'support' ? 'Поддержка друга' : 'После срыва')) +
        (m.name ? ' · ' + m.name : '') + ' · ' + signedValue(m.mood) + ' к настроению' +
        (m.childhoodBonus ? ' · привычка из детства +' + (+m.childhoodBonus.toFixed(1)).toLocaleString('ru') + ' к досугу' : '');
      tip.textContent = risk ? 'При настроении выше 12 отсчёт сбросится. ' + risk.help :
        warning ? 'Помогут еда, отдых и беседа. Во время срыва на помощь может прийти друг.' :
        'План на следующую передышку. Коснитесь ещё раз для отмены. Смена занятия даёт больше досуга.';
      for (const { button, kind } of actions) {
        const chosen = c.leisurePlan === kind;
        button.disabled = !chosen && (!C.canPlanLeisure(state, c) || kind === 'talk' && C.campCrew(state).length < 2);
        button.classList.toggle('chosen', chosen);
        button.setAttribute('aria-pressed', String(chosen));
      }
    }
    return { box, refresh };
  }
  function personVitals(c) {
    const stats = el('div', undefined, 'stats');
    const rows = [];
    for (const [label, key, low] of [['Здоровье', 'hp', 55], ['Настроение', 'mood', 35], ['Силы', 'energy', 25], ['Голод', 'hunger', -1]]) {
      const row = el('div', undefined, 'stat');
      const amount = el('b'), bar = meter(0, false);
      row.append(el('span', label), amount, bar);
      stats.append(row);
      rows.push({ amount, bar, key, low });
    }
    function refresh(hp = c.hp) {
      for (const { amount, bar, key, low } of rows) {
        const value = Math.round(key === 'hp' ? hp : c[key]);
        if (amount.textContent === value + '%') continue;
        amount.textContent = value + '%';
        bar.firstElementChild.style.width = value + '%';
        bar.classList.toggle('warning', value < low || (key === 'hunger' && value > 47));
      }
    }
    return { stats, refresh };
  }
  const yearsText = age => age ? plural(age,['год','года','лет']) : 'до года';
  function childhoodInterest(pref) {
    if (pref.kind === 'friend') return 'Дружба с детства · ' + pref.name + '. Разговоры с этим другом дают до +8 к досугу.';
    if (pref.kind === 'curious') return 'Любознательность · ' + C.workTypes[pref.job].name +
      '. Беседы с теми, кто лучше знает это дело, дают до +8 к досугу.';
    return 'Любовь к прогулкам · до +8 к досугу за прогулку.';
  }
  function familyTree() {
    const tree = el('details',undefined,'family-tree');
    const heading = el('summary','Семейное древо'), list = el('div');
    tree.append(heading,list);
    let signature, current;
    function refresh(person) {
      current = person;
      if (!tree.open) return;
      const relatives = C.relatives(state,person);
      const key = relatives.map(({who,role,absent})=>[who.id,role,absent,who.dead,who.raised != null,C.infant(who)].join('/')).join(',');
      if (signature === key) return;
      signature = key;
      list.replaceChildren();
      if (!relatives.length) list.append(el('p','Записей о родных пока нет.'));
      for (const {who,role,absent} of relatives) {
        const label = role + ' · поколение ' + who.generation;
        if (absent || who.dead) {
          list.append(el('p',who.name + ' · ' + label + (absent ? ' · вне лагеря' : ' · в памяти семьи')));
          continue;
        }
        const row = action(who.name,label,()=>{
          if (state.children?.some(p=>p.id === who.id)) showFamily(who.id);
          else if (state.colonists.some(p=>p.id === who.id && !p.dead)) focusPerson(who.id,true);
        },'kin');
        row.prepend(portraitFor(who));
        list.append(row);
      }
    }
    tree.ontoggle = () => { if (current) refresh(current); };
    return {tree,refresh};
  }
  function showFamily(id = null) {
    familyFocus = id;
    selectedGroup.clear();
    selected = target = view.follow = null;
    if (id !== null) {
      const ward = state.children?.find(p => p.id === id);
      if (ward?.pos != null) recenter(ward.pos);
    }
    hud();
    open('family');
  }
  function childActivity(child) {
    const plan = child.outing;
    if (child.hungry) return 'Утром не хватило еды · рост приостановлен';
    if (child.mentor == null) return 'Нужен опекун';
    if (!plan) return 'В лагере';
    if (plan.kind === 'sleep' && !C.childSheltered(state,child)) return 'Ночлег без крыши';
    return (plan.path.length ? 'В пути · ' : '') + C.childActivities[plan.kind];
  }
  function paintFamily() {
    const family = () => state.children ?? [];
    if (familyFocus == null) {
      title('Семьи и дети');
      const rows = new Map(), list = el('div',null,'family-list');
      const homes = el('div',null,'family-list');
      put(list,homes);
      let signature;
      updatePanel = () => {
        const present = new Map(state.colonists.filter(p=>!p.dead).map(p=>[p.id,p]));
        const waiting = new Set();
        const pairs = [];
        for (const pending of state.expecting ?? []) {
          for (const p of pending.parents) waiting.add(p.id);
          pairs.push({id:pending.parents.find(p=>present.has(p.id))?.id,
            label:pending.parents.map(p=>p.name).join(' и '),detail:'Ждут ребёнка · день ' + pending.due});
        }
        for (const p of present.values()) {
          const other = present.get(p.spouse);
          if (!other || other.id <= p.id || waiting.has(p.id) || waiting.has(other.id)) continue;
          pairs.push({id:p.id,label:p.name + ' и ' + other.name,detail:'В паре · открыть планы семьи'});
        }
        if (!family().length && !pairs.length) { close(); return; }
        const next = JSON.stringify(pairs);
        if (signature !== next) {
          signature = next;
          homes.replaceChildren(...pairs.map(({id,label,detail})=>action(label,detail,()=>{
            if (id == null || !state.colonists.some(p=>p.id === id && !p.dead)) return;
            focusPerson(id,true);
            const family = $('sheet').querySelector('.family-home')?.closest('details');
            if (family) { family.open = true; family.scrollIntoView({block:'start'}); }
          },'',id == null)));
        }
        list.hidden = !family().length;
        homes.hidden = !pairs.length;
        for (const [id,row] of rows) if (!family().some(p => p.id===id)) { row.remove(); rows.delete(id); }
        for (const child of family()) {
          if (!rows.has(child.id)) {
            const row = action(child.name,' ',()=>showFamily(child.id));
            rows.set(child.id,row); list.append(row);
          }
          const text = yearsText(C.ageStatus(child).age) + ' · ' + childActivity(child);
          const label = rows.get(child.id).lastElementChild;
          if (label.textContent !== text) label.textContent = text;
        }
      };
      updatePanel();
      return;
    }
    const id = familyFocus, ward = () => family().find(p => p.id === id);
    if (!ward()) { close(); return; }
    const card = el('div',undefined,'person-heading family-card'), line = el('p');
    card.append(portraitFor(ward()), line);
    const growth = el('div',undefined,'family-progress'), days = el('b'), bar = meter(0), practice = el('small');
    const interest = el('small');
    let baby = C.infant(ward());
    growth.append(days,bar,practice,interest);
    const locate = action('Показать на карте',' ',()=>{
      const child = ward();
      if (child?.pos == null) return;
      close(); recenter(child.pos,true);
    });
    const teacher = action('Опекун',' ',()=>{ if (ward()?.mentor != null) focusPerson(ward().mentor,true); });
    const change = el('details',undefined,'life-story'), candidates = el('div');
    change.append(el('summary','Сменить опекуна'),candidates);
    const studies = el('details',undefined,'life-story'), subjects = el('div');
    studies.append(el('summary','Выбрать ремесло'),el('p','У каждого ремесла свой счёт уроков. При взрослении опыт даёт выбранное ремесло. За день можно пройти один урок.'),subjects);
    const meals = childMealControls(id), pledge = pledgeLink(id);
    const help = action('Питание на сутки','Очередь детей, доставка и паёк',()=>open('foodPlan'));
    const beds = action('Проверить ночлег','Свободные клетки под крышей',()=>open('buildQueue'));
    const kin = familyTree();
    put(card,growth,meals.card,pledge.card,help,kin.tree,beds,studies,locate,teacher,change,action('Все дети','',()=>showFamily()));
    let options, subjectsKey;
    updatePanel = () => {
      const child = ward();
      pledge.refresh();
      if (!child) {
        if (state.colonists.some(p => p.id === id)) focusPerson(id,true);
        else close();
        return;
      }
      const {stage,age} = C.ageStatus(child);
      if (baby !== C.infant(child)) {
        baby = C.infant(child);
        card.firstElementChild.replaceWith(portraitFor(child));
      }
      const adult = state.colonists.find(p => p.id === child.mentor && !p.dead);
      title(child.name + (age ? ' · ' + yearsText(age) : ''));
      line.textContent = stage + ' · поколение ' + child.generation + '\n' + childActivity(child);
      kin.refresh(child);
      const goal = C.growingDays(child);
      days.textContent = child.raised >= goal ? 'Взросление · ждёт безопасного выхода' : 'Сытые дни · ' + child.raised + ' из ' + goal;
      bar.firstElementChild.style.width = child.raised * 100 / goal + '%';
      practice.textContent = age < 6 ? 'Уроки с шести лет · ' + C.workTypes[child.job].name :
        C.workTypes[child.job].name + ' · ' + C.startingExperience(child) +
        ' опыта при взрослении' + (child.learnedToday ? ' · урок пройден' : '');
      const pref = C.childhoodPreference(child);
      interest.hidden = !pref;
      if (pref) interest.textContent = 'После взросления · ' + childhoodInterest(pref);
      locate.lastElementChild.textContent = 'В лагере нужна 1 порция в день';
      teacher.hidden = !adult;
      teacher.lastElementChild.textContent = adult ? adult.name + ' · ' + C.workTypes[child.job].name + ' ' + adult.skills[child.job].level + ' ур.' : '';
      meals.refresh(C.rationForecast(state));
      help.hidden = meals.card.hidden;
      beds.hidden = child.outing?.kind !== 'sleep' || C.childSheltered(state,child);
      const {guardians,subjects:topics} = C.familyStatus(state,id);
      const key = [child.mentor,child.job,...topics.map(p=>[p.job,p.level,p.lessons].join('/'))].join(',');
      if (key !== subjectsKey) {
        subjectsKey = key;
        subjects.replaceChildren();
        if (!topics.length) subjects.append(el('p','Нужен свободный опекун с навыком от 2-го уровня.'));
        for (const topic of topics) {
          const current = topic.job === child.job;
          const xp = C.startingExperience({raised:child.raised,lessons:topic.lessons});
          subjects.append(action(C.workTypes[topic.job].name,
            (current ? 'Выбрано · ' : '') + 'опекун ур. ' + topic.level + ' · при взрослении ' + xp + ' опыта',()=>{
              if (command({kind:'studyTrade',person:child.mentor,child:id,job:topic.job})) {
                studies.open=false; save(); updatePanel();
              } else message('Проверьте опекуна и его навыки',true);
            },current?'chosen':'',current));
        }
      }
      const signature = guardians.map(p => p.id+'/'+p.skills[child.job].level).join(',');
      if (signature === options) return;
      options = signature;
      candidates.replaceChildren();
      if (!guardians.length) candidates.append(el('p','Сейчас нет свободного взрослого в лагере.'));
      for (const p of guardians) {
        const lvl = p.skills[child.job].level;
        candidates.append(action(p.name, C.workTypes[child.job].name + ' · ур. ' + lvl +
          (lvl < 2 ? ' · для уроков нужен ур. 2' : ' · может учить'),()=>{
          if (command({kind:'guardian',person:p.id,child:id})) { change.open = false; save(); updatePanel(); }
        }));
      }
    };
    updatePanel();
  }
  function lifeStory(c) {
    const history = el('details', undefined, 'life-story');
    const summary = el('summary'), entries = el('div');
    const events = action('Найти в летописи', 'Последние события с участием жителя', () => {
      journalResident = {id:c.id, name:c.name};
      journalFilter = 'all';
      open('journal');
    });
    history.append(summary, events, entries);
    const invite = kind => {
      if (command({ kind, person: c.id })) { save(); hud(); paintSheet(); }
      else message('Сейчас принять жителя нельзя', true);
    };
    const family = el('details', undefined, 'life-story');
    const heading = el('summary', 'Семья и ученики');
    const status = el('p'), child = action('Под опекой',' ',()=>{
      const ward = C.household(state,c.id).child;
      if (ward) showFamily(ward.id);
    });
    const heirs = el('div');
    const adult = action('Пригласить ученика', '6 еды · сразу приступит к работе', () => invite('apprentice'));
    const foster = action('Взять ребёнка под опеку', '6 еды и 1 в день · через 28 сытых дней вырастет преемник', () => invite('foster'));
    const kin = familyTree();
    const home = el('div',null,'family-home'), couple = el('b'), outlook = el('small');
    const plan = action('Планировать ребёнка','Подготовка · 6 еды. Через ' + C.pregnancyDays +
      ' дней родится ребёнок. Затем нужна 1 порция в день.',()=>{
      const other = c.spouse;
      if (other == null || !command({kind:'planChild',person:c.id,partner:other})) {
        message('Планы семьи изменились',true);
      } else save();
      refresh();
    },'primary');
    const budgets = [[plan,'planChild'], [adult,'apprentice'], [foster,'foster']].map(([button,kind]) => {
      const line = el('small',undefined,'welcome-budget');
      button.append(line);
      return {button,kind,line};
    });
    const stores = action('Проверить запас еды','Трапезы, доставка и очередь детей',()=>open('foodPlan'));
    home.append(couple,outlook,plan);
    const craft = el('p');
    family.append(heading, home, child, kin.tree, craft, heirs, status, adult, foster, stores);
    put(history, family);
    let latest, heirKey;
    function refresh() {
      family.hidden = c.dead || !!state.result;
      const age = C.ageStatus(c);
      summary.textContent = 'История жизни · поколение ' + c.generation + ' · ' + yearsText(age.age);
      if (latest !== c.history[0] || !entries.childElementCount) {
        latest = c.history[0];
        entries.replaceChildren(...c.history.map(event => el('p', 'День ' + (1 + Math.floor(event.tick / C.DAY)) + ' · ' + event.text)));
        if (!latest) entries.append(el('p', c.bio));
      }
      if (!family.open || family.hidden) return;
      const info = C.household(state, c.id);
      const {partner,expected,reason,mentor,job} = C.familyPlan(state,c.id);
      couple.textContent = expected ? 'Ждём ребёнка · день ' + expected.due :
        partner ? 'В паре · ' + partner.name : 'Отношения';
      outlook.textContent = expected ? expected.parents.map(p=>p.name).join(' и ') +
        ' · место в лагере учтено. Навык семьи · ' + C.workTypes[expected.job].name :
        reason || 'Будущий наставник · ' + mentor.name + ' · ' + C.workTypes[job].name;
      plan.hidden = !!reason;
      kin.refresh(c);
      craft.hidden = !c.inherited;
      if (c.inherited) {
        const teachers = c.inherited.teachers ?? [state.colonists.find(p => p.id === c.inherited.from)?.name ?? 'Наставник'];
        craft.textContent = C.workTypes[c.inherited.job].name + ' · ' + [...teachers,c.name].join(' → ');
      }
      status.textContent = info.reason || 'Передаст навык «' + C.workTypes[info.job].name + '». Следующее приглашение через двое суток.';
      adult.disabled = !!info.reason;
      foster.disabled = !!info.reason || !!info.child || !!expected;
      let shortage = false;
      for (const {button,kind,line} of budgets) {
        const budget = !button.hidden && !button.disabled && C.welcomeForecast(state,kind);
        line.hidden = !budget;
        if (!budget) continue;
        const risk = !!budget.firstGap;
        shortage ||= risk;
        const text = welcomeFoodText(budget);
        if (line.textContent !== text) {
          line.dataset.risk = String(risk);
          line.textContent = text;
        }
      }
      stores.hidden = !shortage;
      child.hidden = !info.child;
      if (info.child) child.lastElementChild.textContent = info.child.name + ' · ' + info.child.raised + '/' + info.season +
        ' дн.' + (info.child.hungry ? ' · утром не хватило еды' : '');
      const successors = C.familyStatus(state,c.id).successors;
      const signature = [age.senior,...successors.map(p => p.id)].join('/');
      if (signature === heirKey) return;
      heirKey = signature;
      heirs.replaceChildren();
      if (age.senior) heirs.append(el('p','Старшее поколение · +2 опыта на уроках, тяжёлый труд требует на 20% больше сил.'));
      for (const p of successors) heirs.append(action('Передать дело · ' + p.name,
        C.workTypes[p.job].name + ' · ученику +6 опыта и высокий приоритет. Наставнику — обычный вместо высокого.',()=>{
          if (command({kind:'handover',person:c.id,student:p.id})) { save(); refresh(); }
        }));
    }
    family.ontoggle = refresh;
    return refresh;
  }
  function personSkills(c) {
    section('Навыки');
    const skills = [];
    for (const [job, info] of Object.entries(C.workTypes)) {
      const skill = c.skills[job];
      if (!skill) continue;
      const row = el('p');
      put(row);
      skills.push(() => {
        row.hidden = job !== c.job && skill.level === 1 && !skill.xp;
        if (row.hidden) return;
        const text = info.name + ' · ур. ' + skill.level + ' · ' + skill.xp + '/' + C.xpTarget(skill.level) + ' опыта' +
          (job==='hunt'?' · '+huntRangeText(c):'');
        if (row.textContent !== text) row.textContent = text;
      });
    }
    if (c.perks.length) {
      section('Способности');
      for (const id of new Set(c.perks)) {
        const perk = C.perks.find(p => p.id === id);
        const rank = c.perks.filter(key => key === id).length;
        let card = perkCard(perk, rank, c);
        put(card);
        if (perk.gear) skills.push(() => {
          if (card.dataset.equipped === String(perk.gear.includes(C.weaponKind(c))) && card.dataset.combo === teamCombo(perk,c)?.title) return;
          const next = perkCard(perk,rank,c);
          card.replaceWith(next);
          card = next;
        });
      }
    }
    return () => skills.forEach(refresh => refresh());
  }
  const factionStance = { neutral: 'Нейтральны', allied: 'Союзники', hostile: 'Враждебны' };
  function focusTrade(groupId,key) {
    const box = body.querySelector('[data-trade-camp="'+groupId+'"]');
    if (!box) return;
    const option = [...box.querySelectorAll('[data-trade-key]')].find(row=>row.dataset.tradeKey===key);
    if (option) option.classList.add('trade-request');
    const target = box.offsetHeight <= body.clientHeight ? box : option ?? box.querySelector('.trade-status') ?? box;
    target.scrollIntoView({block:'center'});
  }
  function openTrade(groupId,key='trade') {
    stopPlacement();
    open('factions');
    focusTrade(groupId,key);
  }
  function tradeQuotes(group) {
    const ore = !C.researchStatus(state,'stonecraft').completed ? [] : Object.keys(C.oreTrades);
    return ['trade',...ore].map(key=>{
      const {offer,reason,transport,ticks,longWalk} = C.factionTrade(state,group,key);
      return {key,offer,reason,transport,ticks,longWalk};
    });
  }
  function tradeCarrier(group,shipment) {
    if (!shipment || shipment.transport !== 'foot') return;
    const selling = shipment.stage==='sending' || shipment.stage==='returning';
    const person = selling ? state.colonists.find(c=>c.id===state.visit?.envoy) : C.factionTrade(state,group).envoy;
    const sight = C.vision(state);
    if (person && (!sight || sight.visible[person.pos])) return person;
  }
  function tradePile(shipment) {
    if (shipment?.stage!=='received' || shipment.drop==null) return;
    return state.piles.find(item=>item.pos===shipment.drop && item.key===shipment.cargo);
  }
  function orderTrade(groupId,key,box) {
    const done = ok => {
      if (panel!=='factions') return;
      if (ok) { save(); hud(); }
      paintSheet();
      focusTrade(groupId,key);
      if (!ok) message('Обмен не состоялся. Проверьте запасы и путь между лагерями.');
      else if (net?.playing) message(key.startsWith('proposeTrade:') ? 'Предложение отправлено' :
        key.startsWith('declineTrade:') ? 'Обмен отклонён' : key.startsWith('cancelTrade:') ? 'Предложение отозвано' : 'Заказ принят');
    };
    if (net?.playing) {
      if (net.command('factionAction',[groupId,key],done)) {
        for (const button of box.querySelectorAll('button')) button.disabled=true;
        message('Ждём подтверждения обмена');
      }
    } else done(C.factionAction(state,groupId,key));
  }
  function tradeCard(group,shipment,delay) {
    const box = el('section',undefined,'trade-actions');
    box.dataset.tradeCamp=group.id;
    const heading=el('b','Обмен · '+group.name);
    box.append(heading);
    put(box);
    if (shipment) {
      const {stage,envoy,transport,cargo,amount,pay,cost,due,steps,blocked}=shipment;
      const status = el('div',undefined,'trade-status');
      status.dataset.stage=stage;
      status.dataset.blocked=String(!!blocked);
      status.setAttribute('role','status');
      const ferry=transport==='ferry', sent=stage==='received' || stage==='returning';
      const title={incoming:'Груз в пути к лагерю',sending:'Доставляем груз соседям',
        received:'Груз доставлен в наш лагерь',returning:'Оплата в пути к нам'}[stage];
      const goods=T.supplies({[cargo]:amount}), payment=T.supplies({[pay]:cost});
      const deal={
        incoming:goods+'. Уже отдали '+payment+'.',
        sending:'Везём '+goods+'. Ожидаем '+payment+' после возвращения.',
        received:goods+'. Оплата возвращается к соседям.',
        returning:'Соседи получили '+goods+'. Ждём '+payment+'.'
      }[stage];
      const route=ferry ? 'По реке' : 'Пешком';
      let progress;
      if (blocked && ferry) {
        const grace=dayAndTime(due+C.DAY);
        progress='Разгрузка задержана. Марфа ждёт отбоя тревоги и встречи с жителем. '+
          (sent ? 'Если её не встретят, оплату оставят у лагеря продавца' : 'Если груз не примут, запасы вернутся')+' · '+grace;
      } else if (blocked) progress='Путь перекрыт. Проверьте проходы между лагерями.';
      else if (ferry && due!=null) progress=(sent?'Возврат с оплатой':'Прибытие')+' · '+dayAndTime(due);
      else if (steps!=null) progress='Осталось '+plural(steps,['клетка','клетки','клеток']);
      status.append(el('strong',title+' · '+(envoy || route)),el('p',deal),el('small',[route,progress].filter(Boolean).join(' · ')));
      box.append(status);
      if (tradePile(shipment)) box.append(action('Показать груз','Проверить переноску на склад',()=>{
        const item=tradePile(shipment);
        if (!item) { updatePanel?.(); return; }
        selectedCargo={item,stored:false};
        target=null;
        recenter(item.pos,true);
        open('cargo');
        frameJournalTarget(item.pos);
      }));
      if (tradeCarrier(group,shipment)) box.append(action('Показать посланника','',()=>{
        const current=C.knownFactions(state).find(g=>g.id===group.id);
        const carrier=current && tradeCarrier(current,C.tradeStatus(state,current));
        if (carrier) { recenter(carrier.pos,true); close(); }
        else message('Посланник вне поля зрения');
      }));
      return;
    }
    const proposal=C.tradeProposal(state,group);
    if (proposal) {
      const {id,offer,stage,due,transport,envoy,reason,longWalk}=proposal;
      const selling=stage==='requested';
      const goods=T.supplies({[selling ? offer.receive : offer.cargo]:offer.amount});
      const payment=T.supplies({[offer.pay]:offer.cost});
      const status=el('div',undefined,'trade-status');
      status.dataset.stage=stage;
      status.setAttribute('role','status');
      status.append(el('strong',selling?'Соседи предлагают обмен':'Ждём согласия соседей'),
        el('p',selling ? 'Отдаём '+goods+'. После доставки получим '+payment+'.' :
          'Просим '+goods+' за '+payment+'. До согласия запасы свободны.'),
        el('small','Ответ до · '+dayAndTime(due)));
      box.append(status);
      const reply=(cmd,label,hint,disabled=false)=>{
        const key=cmd+':'+id;
        const button=action(label,hint,()=>orderTrade(group.id,key,box),cmd==='acceptTrade'?'primary':'',disabled || !!state.result);
        button.dataset.tradeReply=cmd;
        box.append(button);
      };
      if (selling) {
        if (longWalk) box.append(el('p','Путь туда и обратно больше суток. Посланник рискует оголодать.','trade-warning'));
        const route=transport==='ferry' ? 'Марфа · по реке за сутки' : envoy+' · пешком';
        reply('acceptTrade','Согласиться и отправить',reason || route,!!reason);
        reply('declineTrade','Отказать','Запасы и отношения сохранятся');
      } else reply('cancelTrade','Отозвать предложение','Без потери припасов');
      return;
    }
    const quotes=tradeQuotes(group);
    if (quotes.some(q=>q.transport==='ferry')) heading.textContent='Переправа Марфы · '+group.name;
    if (delay) box.append(el('p',delay));
    else if (quotes.some(q=>!q.reason && q.longWalk)) {
      box.append(el('p','Туда и обратно больше суток. Посланник рискует оголодать.','trade-warning'));
    }
    for (const quote of quotes) {
      const {key,offer,reason,transport,ticks}=quote;
      const cargo=T.supplies({[offer.cargo]:offer.amount});
      const label=group.human?'Предложить обмен · '+cargo:key==='trade'?'Заказать обмен · '+cargo:'Заказать '+cargo;
      const payment='−'+T.supplies({[offer.pay]:offer.cost});
      const route=transport==='ferry' ? 'По реке за сутки' :
        'Пешком'+(ticks!=null ? ' · от '+visitHours(ticks) : '');
      const detail=[payment,reason || (!delay && route)].filter(Boolean).join(' · ');
      const button=action(label,detail,()=>orderTrade(group.id,group.human?'proposeTrade:'+key:key,box),'',!!(delay || reason || state.result));
      button.dataset.tradeKey=key;
      box.append(button);
    }
  }
  function reliefCard(group,status) {
    const {stage,amount,reason,envoy,due,transport} = status;
    const choose = (id,label,detail,disabled=false) => {
      const button = action(label,detail,() => {
        const scroll = body.scrollTop;
        if (C.factionAction(state,group.id,id)) { save(); hud(); }
        else message(id === 'sendRelief' ? 'Проверьте свободный путь и запасы.' : 'Условия изменились.');
        paintSheet();
        body.scrollTop = scroll;
      },id === 'askRelief' || id === 'sendRelief' ? 'primary' : '',disabled);
      button.dataset.relief = id;
      put(button);
    };
    if (stage === 'ready') {
      if (amount) choose('askRelief','Попросить еды',reason ? reason + (due ? ' · ' + dayAndTime(due) : '') :
        portions(amount) + ' без оплаты · ' + (transport === 'ferry' ? 'если сосед согласится, Марфа привезёт еду через сутки' :
          'сосед решит, сможет ли помочь'),!!reason);
      return;
    }
    let text;
    if (stage === 'requested') text = 'Соседи просят еды · ' + portions(status.asked) + '. Срок ответа · ' + dayAndTime(due);
    else if (stage === 'waiting') text = (reason || 'Ждём ответа') + ' · ' + portions(amount) + '. Срок · ' + dayAndTime(due);
    else {
      const delivered = stage === 'received' || stage === 'returning';
      text = delivered ? 'Еда доставлена · ' + portions(amount) + '. ' + envoy + ' возвращается' :
        envoy + (stage === 'sending' ? ' везёт соседям ' : ' везёт нам ') + portions(amount);
      if (status.blocked) text += transport === 'ferry' ? ' · ждёт разгрузки. Возврат · ' + dayAndTime(due+C.DAY) : ' · путь перекрыт';
      else if (transport === 'ferry') text += ' · ' + dayAndTime(due);
      else if (status.steps != null) text += ' · ещё ' + plural(status.steps,['клетка','клетки','клеток']);
    }
    const line = el('p',text,'shelter-status');
    line.dataset.reliefStage = stage;
    put(line);
    if (stage === 'requested') {
      choose('sendRelief','Поделиться едой',reason ||
        envoy + ' · −' + portions(amount) + (status.longWalk ?
          '. Путь туда и обратно займёт больше суток. Посланник рискует оголодать.' :
          '. Запаса хватит на сутки по плану.'),!!reason);
      choose('declineRelief','Отклонить просьбу','Припасы и отношения сохранятся');
    } else if (stage === 'waiting') {
      choose('cancelRelief','Отозвать просьбу','Можно отменить до отправки груза');
    } else if (stage === 'received' || stage === 'incoming') {
      put(action('Проверить еду','Помощь войдёт в запас после переноса на склад',() => open('foodPlan')));
    }
  }
  function visitorActivity({ person, group, trip, raider, prisoner, trading, marching, courier }) {
    if (prisoner) return prisoner.status === 'ordered' ? 'Ранен · ждёт конвоя' : 'Ранен · не может идти';
    if (raider) return 'Налётчик · ' + (C.animalBehavior[raider.behavior] ?? 'В бою');
    if (trip) return trip.feral ? 'Одичал' : trip.target !== undefined ? 'Ищет новый дом' : 'Живёт один';
    if (courier) return 'Курьер дорожной станции';
    if (trading && group.visit.relief) return group.visit.blocked ? 'Путь помощи перекрыт' :
      group.visit.delivered ? 'Возвращается после доставки еды' : 'Везёт еду соседям';
    if (trading) return group.visit.blocked ? 'Торговый путь перекрыт' :
      group.visit.delivered ? 'Несёт оплату домой' : 'Везёт товары на обмен';
    if (marching) return group.mission.returning ? 'Возвращается из набега' : 'Идёт в набег';
    if (person.casualty) return casualtyText(C.casualtyStatus(group, person));
    if (C.journeyOf(group, person)) return 'Отправляется в поход';
    return taskLabel(person.task);
  }
  function paintVisitor() {
    const current = () => visitorsOnMap().find(entry => entry.person.id === inspectedId);
    const visitor = current();
    const c = visitor?.person;
    if (!c) { close(); return; }
    title(c.name + ' · ' + C.jobs[c.job]);
    const affiliation = el('p', undefined, 'shelter-status'), activity = el('p');
    const { stats, refresh } = personVitals(c);
    const portrait = el('div', undefined, 'person-heading');
    portrait.append(portraitFor(c, visitor.color), el('p', c.bio));
    const details = el('p');
    put(affiliation, activity, stats, details, portrait);
    description(C.traits[c.trait].join(' · '));
    const refreshSkills = personSkills(c);
    const perks = c.perks.length;
    updatePanel = () => {
      const entry = current();
      if (!entry) { close(); return; }
      if (entry.person !== c || c.perks.length !== perks) { paintSheet(); return; }
      const { group, raider } = entry;
      teamLabel(affiliation, entry.color);
      affiliation.textContent = group === state ? 'Наше поселение' : group ?
        group.name + ' · ' + factionStance[group.stance] : entry.trip ? 'Без поселения' :
        entry.prisoner ? 'Пленный' : 'Дорожная станция';
      activity.textContent = [condition(c), visitorActivity(entry)].filter(Boolean).join(' · ');
      details.textContent = [kitLabel(c), c.carry && 'Несёт ' + c.carry.amount + ' ' + C.cargoLabel(state, c.carry.key)]
        .filter(Boolean).join(' · ');
      details.hidden = !details.textContent;
      refresh(raider ? 100 * C.animalHP(raider) / C.species.raider.hp : c.hp);
      refreshSkills();
    };
    updatePanel();
  }
  function paintSheet() {
    updateAnimalCard = null;
    updatePanel = null;
    $('journal-day').hidden = true;
    penPreview = null;
    body.replaceChildren();
    body.scrollTop = 0;
    sheet.dataset.panel = panel;
    $('perk-footer').hidden = panel !== 'perk';
    $('sheet-title').toggleAttribute('autofocus', panel === 'perk');
    if (panel === 'perk') $('sheet-title').tabIndex = -1;
    else $('sheet-title').removeAttribute('tabindex');
    $('close').hidden = guarded();
    if (panel === 'saveConflict') {
      title('Сохранение обновилось');
      description('Другая вкладка сохранила экспедицию. Загрузите её последние данные, чтобы продолжить.');
      put(action('Загрузить сохранение', '', () => window.location.reload(), 'primary'));
    } else if (panel === 'pledge') paintPledge();
    else if (panel === 'routine') paintRoutine();
    else if (panel === 'routineTrip') paintRoutineTrip();
    else if (panel === 'objectSelection') paintObjectSelection();
    else if (panel === 'threat') paintThreat();
    else if (panel === 'threatReport') paintThreatReport();
    else if (panel === 'ferry') paintFerry();
    else if (panel === 'settlement') paintSettlement();
    else if (panel === 'station') paintStation();
    else if (panel === 'foodPlan') paintFoodPlan();
    else if (panel === 'winter') paintWinterPlan();
    else if (panel === 'defense') paintDefense();
    else if (panel === 'defensePost') paintDefensePost();
    else if (panel === 'triage') paintTriage();
    else if (panel === 'research') paintResearch();
    else if (panel === 'foundry') paintFoundry();
    else if (panel === 'stockpiles') paintStockpiles();
    else if (panel === 'fields') paintFields();
    else if (panel === 'workBranch') paintWorkBranches();
    else if (panel === 'bedOwners') paintBedOwners();
    else if (panel === 'tutorial') paintGuide();
    else if (panel === 'menu') {
      title('Янтарная долина');
      if (net) put(action(net.playing ? 'Комната · ' + net.title : 'Сетевая игра',
        net.playing ? 'Участники, чат и выход из игры' : 'Создать комнату или войти по коду', () => {
          close(); net.open();
        }, 'network-entry'));
      guideEntry();
      const tempoButton = action('Темп 1×', 'Движение, атака и скорость работ', () => open('tempo'));
      tempoButton.setAttribute('aria-keyshortcuts', 'F2');
      if (!net?.playing) put(tempoButton);
      if (audio?.supported) put(action(settings.music ? 'Музыка включена' : 'Музыка выключена',
        'Музыка лагеря, рассвета, ночи и боя', () => {
          settings.music = !settings.music;
          audio.setMusic(settings.music);
          save(); paintSheet();
        }, settings.music ? 'chosen' : ''));
      if (!net?.playing) put(action('Перезапустить забег', 'Настроить места, старт и карту', () => openNewExpedition(null, 'restart')));
      if (!state.result) {
        const bot = action('Автобот', 'Выживает без срока, развивает лагерь и принимает поселенцев', toggleAutoColony,
          state.autoColony ? 'chosen' : '');
        bot.setAttribute('aria-pressed', String(!!state.autoColony));
        if (!net?.playing) put(bot);
        if (!net?.playing && state.tick === 0 && !state.trails.active && !state.tiles.some(tile => tile.order) && state.log.length === 1) {
          put(action('Настроить первый забег', 'Выбрать зиму, старт и карту', () => openNewExpedition()));
        }
        put(action('Назначить работы', 'Приоритеты поселенцев и уровень навыков', () => openWork()));
        put(action('План обороны', 'Распределить поселенцев по клеткам', openDefense));
        put(action('Исследования', 'Открыть новые постройки', openResearch));
        put(action('Раненые и больные', 'Спасение и восстановление поселенцев', () => open('triage')));
        put(action('Домашние животные', 'Загоны и приручённые животные', () => open('livestock')));
        if (!net?.playing) put(action('Завершить экспедицию', 'Текущий забег закончится. Угли за пройденные дни сохранятся.', () => open('abandon')));
      } else put(action('Подготовить экспедицию', '', () => openNewExpedition()));
      if (!net?.playing) put(action('Архив экспедиций', '', () => open('archive')));
      const diplomacy = action('Поселения и пленники', 'Помощь, торговля, союзы и новые поселенцы', () => open('factions'));
      diplomacy.setAttribute('aria-keyshortcuts', 'L');
      put(diplomacy);
      put(action('Графика', graphicsModes[settings.graphics].name, () => open('graphics')));
      if (audio?.supported) put(action(settings.sound ? 'Звук включён' : 'Звук выключен', 'Ветер, осадки и звуки событий', () => {
        settings.sound = !settings.sound;
        audio.setEnabled(settings.sound);
        save(); paintSheet();
      }, settings.sound ? 'chosen' : ''));
      put(action('Управление', 'Жесты и распорядок лагеря', () => open('help')));
    } else if (panel === 'factions') {
      title('Поселения и пленники');
      const groups = C.knownFactions(state);
      const tradeState = group => {
        const shipment=C.tradeStatus(state,group);
        return JSON.stringify(shipment ? [shipment,!!tradeCarrier(group,shipment),!!tradePile(shipment)] :
          C.tradeProposal(state,group) ?? tradeQuotes(group));
      };
      const recentReply = () => {
        const news = state.log.find(entry => entry.focus?.panel === 'factions');
        return (news?.trade || ['reply','closed'].includes(news?.relief?.stage)) && state.tick - news.tick < C.DAY / 2 ? news.text : '';
      };
      const diplomacyState = () => [
        recentReply(),
        ...C.knownFactions(state).map(group => [group.id, group.reputation, group.stance, group.members.length, group.lastNews,
          JSON.stringify(C.reliefStatus(state,group)),JSON.stringify(C.recruitment(state,group)),
          group.plan?.goal, group.mission?.envoy, state.mission?.envoy, state.tick >= (state.raidReadyAt ?? 0), group.food, group.wood, group.meds, group.visit?.delivered, group.visit?.blocked,
          !!state.visit, state.tick >= (group.nextContact ?? 0), tradeState(group)].join(',')),
        ...state.valley.prisoners.map(p => [p.person.id,p.status,p.bed,p.policy,p.treated,p.exchange,Math.floor(p.person.hp),
          p.person.sick,p.person.hunger,Math.floor(p.person.mood/5),p.pos,p.elapsed,p.loyalty,p.submission,p.misses,
          p.status==='captive'?C.prisonerStatus(state,p).reason:state.tick].join(',')),
        state.valley.wanderers.map(w => w.person.id + '-' + w.feral), state.stock.food, state.stock.wood
      ].join('/');
      const lastDiplomacyState = diplomacyState();
      updatePanel = () => {
        if (diplomacyState() !== lastDiplomacyState) {
          const scroll=body.scrollTop; paintSheet(); body.scrollTop=scroll;
        }
      };
      const legend = el('p', undefined, 'team-legend');
      legend.append(teamLabel(el('span', 'Наше поселение'), state.color), teamLabel(el('span', 'Без поселения'), C.neutralColor));
      put(legend);
      if (!groups.length) description(state.colonyCount === 1 ? 'В этой экспедиции нет соседних поселений.' : 'Исследуйте долину, чтобы встретить её жителей.');
      for (const w of state.valley.wanderers) {
        if (w.origin === -1 || C.exploredCell(state, w.person.pos)) description(w.person.name +
          (w.feral ? ' · одичал' : w.target !== undefined ? ' · ищет новый дом' : ' · живёт один'));
      }
      const reply = recentReply();
      if (reply) description(reply);
      const cards = groups.map(group => ({group,status:C.reliefStatus(state,group)}));
      if (!reply && cards.length && cards.every(({status})=>status.stage === 'ready' && !status.amount))
        description('Если еды на складе не хватит на сутки, здесь можно попросить у соседей до шести порций.');
      const needsReply=card=>card.status.stage==='requested' || C.tradeProposal(state,card.group)?.stage==='requested';
      cards.sort((a,b) => Number(needsReply(b)) - Number(needsReply(a)));
      for (const {group,status} of cards) {
        if (group.disbanded) continue;
        const stance = factionStance[group.stance];
        put(teamLabel(el('h3', group.name), group.color));
        description(stance + ' · отношения ' + group.reputation + ' · жителей ' + (group.population ?? C.living(group).length));
        reliefCard(group,status);
        const delay = group.visit || state.visit || group.mission || state.mission ? 'Сначала дождитесь возвращения посланника.' :
          status.stage !== 'ready' ? 'Сначала дождитесь ответа или доставки помощи.' :
          state.tick < (group.nextContact ?? 0) ? 'Следующая встреча · '+dayAndTime(group.nextContact) : '';
        tradeCard(group,C.tradeStatus(state,group),delay);
        if (group.plan) description(group.plan.style + ' · ' + group.plan.goal);
        if (!net?.playing) description('Посевы · ' + (C.buildings(group, 'field') + C.buildings(group, 'plot')) + ' · спальные места · ' + C.shelters(group));
        if (!net?.playing) description('Запасы · ' + group.food + ' еды · ' + group.wood + ' древесины' + (group.meds ? ' · ' + group.meds + ' лекарств' : ''));
        description(group.lastNews);
        const relations = groups.filter(other => other !== group).map(other => other.name + ' ' + C.factionRelation(group, other));
        if (!net?.playing && relations.length) description(relations.join(' · '));
        for (const pair of C.factionBonds(state, group).slice(0, 3)) {
          description(pair.person + ' и ' + pair.other + ' · ' + C.bondLabel(pair.score));
        }
        put(action('На карте', '', () => { recenter(group.pos, true); close(); }));
        const invitation=C.recruitment(state,group), family=invitation?.family;
        if (family) {
          const members=[family.names,family.children && 'детей · '+family.children,
            family.expecting && 'ждут ребёнка'].filter(Boolean).join(' · ');
          const terms='Мест под крышей · '+family.places+' · −'+family.cost+' пищи · отношения −10';
          const button=action('Пригласить семью · '+members,terms+(family.reason?' · '+family.reason:''),()=>{
            const done=ok=>{
              if (!ok) message('Переезд не состоялся. Проверьте условия и свободные клетки у лагеря.');
              else { save(); hud(); message('Семья в лагере · '+family.names); }
              if (panel==='factions') paintSheet();
            };
            if (net?.playing) {
              if (net.command('factionAction',[group.id,family.action],done)) button.disabled=true;
            } else done(C.factionAction(state,group.id,family.action));
          },'primary',!!(delay || family.reason || state.result));
          button.dataset.inviteFamily=group.id;
          put(button);
        }
        const methods = [
          ['gift', 'Отправить припасы', '−5 пищи', state.stock.food < 5],
          ['ally', 'Заключить союз', 'Отношения от 45', group.stance !== 'neutral' || group.reputation < 45],
          ['recruit', 'Пригласить поселенца', invitation && !invitation.single ? 'Некого пригласить отдельно' :
            'Отношения от 64 · −6 пищи', !invitation?.single || state.stock.food<6],
          ['unite', 'Объединить поселения', 'Отношения от 80 · 5 пищи на жителя', group.stance !== 'allied' || group.reputation < 80],
          ['raid', 'Отправить в набег', 'Нужны война и двое поселенцев в лагере', group.stance !== 'hostile' ||
            !!state.threats.active || !!group.threats.active || C.campCrew(state).length < 2 || state.tick < (state.raidReadyAt ?? 0)],
          group.stance === 'hostile' ? ['truce', 'Предложить перемирие', '−5 пищи', state.stock.food < 5] :
            ['war', 'Объявить войну', '', false],
        ];
        for (const [id, label, detail, disabled] of methods) if (!group.human || !['recruit', 'unite'].includes(id)) put(action(label, detail, () => {
          if (C.factionAction(state, group.id, id)) { save(); paintSheet(); }
        }, '', delay || disabled));
      }
      for (const prisoner of state.valley.prisoners) {
        const person=prisoner.person;
        const heading=el('h3',person.name+' · '+Math.round(person.hp)+'% здоровья');
        heading.dataset.captive=person.id;
        put(heading);
        const captive = prisoner.status === 'captive';
        const pending = ['ordered', 'transport'].includes(prisoner.status);
        const decide=(id,label,hint,disabled=false)=>put(action(label,hint,()=>{
          const scroll=body.scrollTop;
          if (C.prisonerAction(state,person.id,id)) { save(); hud(); paintSheet(); body.scrollTop=scroll; }
          else message('Проверьте доступность, место в лагере и свободные припасы.');
        },'',disabled));
        const offerBed=()=>{
          const pos=C.indoorBeds(state).find(pos=>state.tiles[pos].bedOwner==null && !C.bedUse(state,pos)?.locked);
          if (pos===undefined) put(action('Поставить кровать','После постройки включите «Для пленников»',()=>selectTool('bed')));
          else put(action('Показать свободную кровать','В её карточке включите «Для пленников»',()=>{
            target=pos; view.follow=null; recenter(pos); open('tile');
          }));
        };
        if (!captive) {
          const bed=pending?prisoner.bed:C.findPrisonBed(state,person,prisoner.pos);
          decide('capture',pending?'Конвоирование':'Взять в плен',bed===undefined?C.prisonBedHint:
            pending?'Кровать забронирована':'Конвоир отнесёт раненого на свободную кровать',pending || bed===undefined);
          if (bed===undefined) offerBed();
          continue;
        }
        const forced=prisoner.policy==='forced';
        const status=C.prisonerStatus(state,prisoner);
        const place=prisoner.bed===undefined ? 'Нет места. Пометьте кровать под крышей «Для пленников».' :
          prisoner.pos!==prisoner.bed ? 'Идёт к кровати' : C.medicalBed(state.tiles[prisoner.bed])?'Лазарет для пленников':'Кровать для пленников';
        put(action('Показать на карте',place,()=>{ close(); recenter(prisoner.pos); }));
        if (!status.bed) offerBed();
        if (prisoner.bed!==undefined && !prisoner.path?.length) decide('transfer','Перевести на другую койку','Нужна вторая свободная кровать для пленников под крышей');
        description('Голод '+Math.round(person.hunger)+'% · 1 пища каждые 8 часов'+(person.sick?' · болеет':''));
        if (C.recoveryNeeded(person) && !prisoner.treated) decide('treat','Оказать помощь','1 лекарство · нужен медик · один раз',
          state.stock.meds<1 || !C.campCrew(state).some(c=>!c.casualty && C.workPriority(c,'heal')));
        if (prisoner.policy) {
          const label=forced?'Подчинение':'Лояльность';
          const progress=meter(status.progress,false);
          progress.setAttribute('role','progressbar');
          progress.setAttribute('aria-label',label);
          progress.setAttribute('aria-valuenow',status.progress);
          const card=el('div',undefined,'custody');
          card.append(el('strong',label+' · '+status.progress+'/100'),progress);
          if (status.reason) card.append(el('p','Пауза · '+status.reason));
          if (status.progress<100) {
            const next=String(status.remaining/2).replace('.',',');
            card.append(el('p','Шанс '+status.chance+'% · при успехе +'+status.gain+
              (status.reason?'':' · через '+next+' ч')));
            const {base,mood,fed,care,retries}=status.factors;
            const factors=['Основа '+base+'%',mood?'настроение +'+mood:'',fed?'сытость +'+fed:'',
              care?'помощь +'+care:'',retries?'после отказов +'+retries:''].filter(Boolean);
            card.append(el('small',factors.join(' · ')));
          }
          put(card);
          decide(forced?'cancelForced':'cancelRecruit',forced?'Отменить принудительный труд':'Остановить вербовку',
            'Очки сохранятся до выбора другого режима');
        }
        if (!forced && !prisoner.exchange) {
          const budget = C.welcomeForecast(state,'recruit',person.id);
          const terms='При вступлении −8 пищи'+(budget?' · '+welcomeFoodText(budget):'');
          if (!prisoner.policy) decide('recruit','Вербовать','Лояльность '+(prisoner.loyalty??0)+'/100 · каждые 6 ч · '+terms,!status.bed);
          else description(terms);
          if (budget?.firstGap) put(action('Проверить запасы','Питание на сутки до приглашения',()=>open('foodPlan')));
        }
        if (!prisoner.policy && prisoner.faction!=null) decide('exchange',prisoner.exchange?'Отозвать предложение обмена':'Предложить обмен',
          'Один на одного. Каждое поселение выбирает своего пленника для обмена.');
        if (!prisoner.exchange && !prisoner.policy) decide('forced','Обратить в рабство',
          'Подчинение '+(prisoner.submission??0)+'/100 · каждые 6 ч · скорость −35% · отношения −24 · настроение жителей −4 · риск побега',!status.bed);
        decide('release','Отпустить','Вернуть домой · отношения +17');
      }
    } else if (panel === 'tempo') {
      title('Темп 1×');
      description('Эти настройки действуют на все поселения.');
      for (const [kind, name] of Object.entries(tempoLabels)) {
        const label = el('label', undefined, 'tempo-control');
        const input = el('input');
        input.type = 'range'; input.min = .25; input.max = 2.5; input.step = .05;
        input.setAttribute('aria-label', name);
        input.value = C.tempo(state, kind);
        const value = el('output', Number(input.value).toLocaleString('ru-RU') + '×');
        input.oninput = () => {
          C.setTempo(state, kind, input.valueAsNumber);
          value.textContent = Number(input.value).toLocaleString('ru-RU') + '×';
        };
        input.onchange = save;
        label.append(el('span', name), value, input);
        put(label);
      }
      put(action('Сбросить темп', '', () => {
        for (const kind of Object.keys(tempoOverrides)) delete tempoOverrides[kind];
        save(); paintSheet();
      }));
      put(action('Показать значения для копирования', '', () => {
        const values = el('textarea');
        values.readOnly = true;
        values.setAttribute('aria-label', 'Значения темпа');
        values.value = JSON.stringify(Object.fromEntries(Object.keys(tempoLabels).map(kind => [kind, C.tempo(state, kind)])));
        put(values);
        values.focus(); values.select();
      }));
    } else if (panel === 'graphics') {
      title('Стиль графики');
      for (const [id, mode] of Object.entries(graphicsModes)) {
        const button = action(mode.name, mode.detail, () => {
          settings.graphics = id;
          game.dataset.graphics = id;
          hud();
          save(); close();
        }, id === settings.graphics ? 'chosen' : '');
        button.setAttribute('aria-pressed', String(id === settings.graphics));
        put(button);
      }
      const lighting = action('Свет и атмосфера', 'Мягкий свет, цвет погоды и зерно', () => {
        settings.lighting = !settings.lighting;
        save();
        paintSheet();
      }, settings.lighting ? 'chosen' : '');
      lighting.setAttribute('aria-pressed', String(settings.lighting));
      put(lighting);
      const motion = ambientMotionEnabled();
      const wind = action('Ветер и вода', 'Качание деревьев и кустов, течение и рябь', () => {
        settings.ambientMotion = !ambientMotionEnabled();
        save(); paintSheet();
      }, motion ? 'chosen' : '');
      wind.setAttribute('aria-pressed', String(motion));
      put(wind);
      const sample = timing?.report();
      const number = value => value == null ? '—' : value.toLocaleString('ru',{maximumFractionDigits:1});
      if (sample) {
        description((sample.done ? 'Замер завершён' : 'Идёт замер') + ' · ' + sample.seconds + ' с · ' +
          sample.frames + ' кадр. · ' + number(sample.fps) + ' кадр/с');
        if (sample.frameP95 != null) {
          description('95% интервалов между кадрами не превышают ' + number(sample.frameP95) + ' мс. ' +
            'Отрисовка (p95) · ' + number(sample.drawP95) + ' мс' +
            (sample.ticks ? ', такт симуляции (p95) · ' + number(sample.tickP95) + ' мс.' : '.'));
        }
      }
      if (sample && !sample.done) {
        description('Запустите время и закройте меню. Паузы и сворачивание игры в замер не входят.');
        put(action('Отменить замер', 'Удалить текущие измерения', () => { timing = null; paintSheet(); }));
      } else if (!state.result) {
        put(action(sample ? 'Повторить замер' : 'Измерить плавность',
          '30 с игры без паузы. Вернитесь сюда за результатом.', () => {
            timing = ColonyTiming.start();
            close();
          }));
      }
    } else if (panel === 'family') {
      paintFamily();
    } else if (panel === 'arrival') {
      paintArrival();
    } else if (panel === 'mission') {
      title('Экспедиция');
      if (state.result) description('Экспедиция завершена.');
      else {
        if (state.signal) beaconControls();
        if (state.mode && state.mode !== 'valley') description(C.modeOf(state).name);
        briefing();
        if (!state.signal) {
          section('Путь к эвакуации');
          if (C.buildings(state, 'beacon')) beaconControls();
          else if (C.hasLens(state)) {
            description('Линза уже в лагере. Постройте башню и подайте сигнал с 9-го дня.');
            put(action('Разместить сигнальную башню', '', () => selectTool('beacon')));
          } else {
            description('Найдите линзу в сторожке на гребне. Башня позволит позвать помощь.');
            if (state.trails.locations.some(entry => entry.id === 'ridge')) {
              put(action('Сторожка на гребне', '', () => inspectRoute('ridge')));
            }
          }
        }
        settlementLink();
        stationLink();
      }
    } else if (panel === 'crew') {
      title('Лагерь');
      description(C.living(state).length + ' живых · ' + plural(C.shelters(state), ['место для сна', 'места для сна', 'мест для сна']));
      const roomBeds = C.indoorBeds(state).length;
      if (roomBeds) description('Кровати в закрытых комнатах · ' + roomBeds);
      const sanitation=C.sanitationReport(state);
      description('Уборные · '+sanitation.busy+' из '+sanitation.total+' занято'+
        ' · с умыванием '+sanitation.washed+' · нуждаются '+sanitation.waiting+' · низкая гигиена '+sanitation.dirty);
      if (!state.result) {
        const defense = action('План обороны', 'Позиции на случай налёта', openDefense);
        defense.setAttribute('aria-keyshortcuts', 'F6');
        const research = action('Исследования', '', openResearch);
        research.setAttribute('aria-keyshortcuts', 'F3');
        put(action('Назначить работы', 'Кто строит, рубит, добывает и переносит', () => openWork(), 'primary'), defense, research);
      }
      const list = el('div', undefined, 'crew-list');
      for (const c of state.colonists) {
        const button = action(c.name, role(c) + ' · ' + (c.dead ? '—' : Math.round(c.hp) + '% здоровья'),
          () => focusPerson(c.id, true));
        const labels = el('span');
        labels.append(...button.childNodes);
        button.append(portraitFor(c), labels);
        list.append(button);
      }
      put(list);
      if (!state.result) {
        section('Паёк лагеря');
        const rations = el('div', undefined, 'columns');
        for (const [id, plan] of Object.entries(C.rations)) {
          rations.append(action(plan.name, plan.text, () => {
            command({ kind: 'rations', plan: id }); save(); paintSheet();
          }, (state.rations ?? 'full') === id ? 'chosen' : ''));
        }
        put(rations);
      }
    } else if (panel === 'work') {
      paintWork();
    } else if (panel === 'help') {
      title('Как выжить');
      guideEntry();
      description('Кнопка ▶ запускает время. Поселенцы сами едят, отдыхают и берут работу. В лагере можно назначить приоритеты каждому человеку. Выключенная работа остаётся в очереди для остальных.');
      description('Перетаскивайте карту одним пальцем. Разводите два пальца для увеличения. Касание клетки показывает её содержимое, касание портрета открывает историю поселенца.');
      description('Кнопка с четырьмя углами скрывает или возвращает панели. Кнопка с прицелом возвращает камеру к месту высадки.');
      description('В «Стройке» проведите контур стен, поставьте дверь и отметьте спальные места внутри. Крышу закажите отдельно инструментом «Крыша» или кнопкой «Накрыть комнату» внутри готовых стен. Посевы и склады есть в разделе «Зоны».');
      description('В разделе «Походы» можно отправить поселенца за припасами. Пока он в пути, его работу выполняют остальные.');
      description('Развивайте лагерь сколько угодно. Зима сменяется оттепелью. Угли за завершённую экспедицию открывают наследие для новых забегов.');
      description('Термометр у кнопки крыш показывает температуру на улице. Нажмите его и коснитесь комнаты. Для настройки прибора коснитесь его второй раз. Обогреватель и охладитель появятся в разделе «Мебель» после открытия электросети.');
      section('Клавиатура');
      description('Пробел — пауза · 1, 2, 3 — скорости 1×, 3× и 6× · WASD или стрелки — камера · Shift — быстрее · Home — к месту высадки.');
      description('Tab — стройка · B — копия выбранной постройки · Q / E — поворот · C — отмена · X — разборка · H — рубка · J — ягоды · G — добыча · Y — расчистка.');
      description('Колесо над каталогом листает постройки, над картой меняет масштаб. Для масштаба также доступны Page Up / Page Down. Протяните средней кнопкой для перемещения камеры или щёлкните ею, чтобы повернуть чертёж.');
      description('Выделите поселенцев рамкой левой кнопкой мыши или добавьте их через Shift + щелчок. Запятая и точка перебирают поселенцев.');
      description('Выберите поселенца и щёлкните правой кнопкой по объекту или персонажу. На телефоне удерживайте цель. В меню появятся доступные действия. Нападение на жителя другой фракции снижает отношения.');
      description('Правый клик по свободной земле задаёт путь, Shift + правый клик добавляет точку. Esc отменяет инструмент или закрывает окно.');
      description('V — крыши · U — температура · Z — складские зоны · M — перенос предмета · L — поселения · F2 — темп 1×.');
      description('O / F8 — вся карта. Повторное нажатие возвращает прежний вид.');
      description('F10 — включить или отключить туман войны.');
      description('F1 — работы · F4 — домашние животные · F5 — живность и рудники · F7 — походы · F9 — летопись.');
    } else if (panel === 'restart') {
      paintNew(true);
    } else if (panel === 'abandon') {
      title('Свернуть лагерь?');
      description('Лагерь будет закрыт, а итоги экспедиции попадут в архив.');
      put(action('Свернуть лагерь', '', () => { C.finish(state, meta, false, true); save(); nextInterrupt(); }, 'primary'),
        action('Вернуться', '', () => open('menu')));
    } else if (panel === 'build') {
      title('Стройка');
      const options = toolGroups.flatMap(([, ids]) => ids).filter(id => Object.hasOwn(C.builds, id) && C.canPlace(state, buildingAt, id));
      if (!options.length) description('Выберите свободную клетку рядом с проходом.');
      for (const id of options) {
        const b = C.builds[id];
        const button = action(b.name, (b.cost ? b.cost + supplyName(id) : 'Без затрат') + ' · Красота ' + signedValue(b.beauty) + ' · ' + b.text,
          () => queueBuild(buildingAt, id), 'build-option');
        const labels = el('span');
        labels.append(...button.childNodes);
        button.append(A.buildThumb(id, atlas()), labels);
        put(button);
      }
    } else if (panel === 'buildQueue') paintConstructionQueue();
    else if (panel === 'materials') {
      title('Запасы материалов');
      const foodSummary = el('p');
      const meals = action('Питание на сутки', ' ', () => open('foodPlan'));
      meals.hidden = !!state.result;
      put(foodSummary,meals,action('План на холода','Урожай, тепло и помощь соседей',()=>open('winter')));
      const shortcut = action('Снабжение проекта',' ',()=>openFoundry(shortcut.dataset.foundry));
      put(shortcut);
      const supplyRow = (label, getQuantity, hideEmpty = false) => {
        const row = el('div', undefined, 'supply-row');
        const value = el('b');
        row.append(el('span', label), value);
        put(row);
        return inventory => {
          const quantity = getQuantity(inventory);
          if (hideEmpty) row.hidden = !quantity;
          if (value.textContent !== String(quantity)) value.textContent = quantity;
        };
      };
      const rows = [
        ...Object.entries(C.materials).map(([key, [label]]) => supplyRow(label, () => state.stock[key])),
        supplyRow('Прочая сырая еда', ({ meat, berries, crops, milk, dried }) => state.stock.food - berries - dried -
          milk - Object.values(meat).reduce((total, amount) => total + amount, 0) -
          Object.values(crops).reduce((total, amount) => total + amount, 0)),
        supplyRow('Ягоды', ({ berries }) => berries, true),
        supplyRow('Молоко', ({ milk }) => milk, true),
        ...Object.entries(C.fieldCrops).map(([key, { name }]) => supplyRow(name, ({ crops }) => crops[key] ?? 0, true)),
        supplyRow('Сушёное мясо', ({ dried }) => dried, true),
        ...Object.entries(C.meats).map(([key, { name }]) => supplyRow(name, ({ meat }) => meat[key] ?? 0, true)),
        supplyRow('Готовые блюда', () => C.mealCount(state))
      ];
      updatePanel = () => {
        const topic = !state.result && Object.keys(C.technologies).find(id=>{
          const project=C.researchStatus(state,id);
          return !project.missing.length && Object.keys(project.cost).some(key=>C.recipes[key]);
        });
        shortcut.hidden=!topic;
        if (topic && shortcut.dataset.foundry!==topic) {
          shortcut.dataset.foundry=topic;
          shortcut.lastElementChild.textContent=C.technologies[topic].name+' · добыча, обмен и плавка';
        }
        const { foodDays, foodLoose } = C.foodOutlook(state);
        const roofed = C.roofedFood(state);
        const summary = 'Запас еды · ' + reserveLabel(foodDays) + (foodLoose ? ' · ждёт переноски ' + foodLoose : '') +
          (roofed ? ' · под крышей ' + roofed : '');
        if (foodSummary.textContent !== summary) foodSummary.textContent = summary;
        const forecast = C.rationForecast(state), warning = foodWarning(forecast);
        if (meals.lastElementChild.textContent !== warning) meals.lastElementChild.textContent = warning;
        meals.dataset.risk = String(!!forecast.firstGap);
        const meat = C.meatStock(state);
        const berries = C.berryStock(state);
        const crops = C.cropStock(state);
        const inventory = { meat, berries, crops, milk: C.milkStock(state), dried: C.driedStock(state) };
        rows.forEach(refresh => refresh(inventory));
      };
      updatePanel();
      put(action('Склады', 'Зоны хранения и заполненность', () => open('stockpiles')));
      put(action('Посевы', 'Поля и ближайший урожай', () => open('fields')));
      if (!state.result) {
        const kitchen = state.tiles.findIndex(tile => tile.type === 'kitchen' || C.blueprint(tile) === 'kitchen');
        if (kitchen < 0) put(action('Поставить плиту для готовки', `${footprintText('kitchen')} · 6 древесины`, () => selectTool('kitchen')));
        else put(action('Найти плиту для готовки', '', () => {
          target = kitchen; view.follow = null; recenter(kitchen); open('tile');
        }));
      }
      put(action('Живность и рудники', '', () => open('wildlife')));
    } else if (panel === 'wildlife') {
      paintWildlife();
    } else if (panel === 'livestock') {
      paintWildlife(true);
    } else if (panel === 'animal') {
      paintAnimal();
    } else if (panel === 'body') {
      paintBody();
    } else if (panel === 'cargo') {
      paintCargo();
    } else if (panel === 'patrol') {
      paintPatrol();
    } else if (panel === 'gear') {
      paintGear();
    } else if (panel === 'tile') {
      const tile = state.tiles[target];
      const surfacePos = surfaceFocus ?? target, surface = state.tiles[surfacePos];
      const zone = C.zoneAt(state, target);
      const parts = C.buildingCells(state, target).slice(1);
      const plan = C.blueprint(tile);
      const clearingPart = () => parts.find(pos => state.tiles[pos].order && !C.buildLayer(state.tiles[pos].order));
      const tileState = () => {
        const stack = C.stackAt(state, target);
        const fire = C.fireStatus(state, target);
        return [tile.type, tile.forPrisoners, tile.medical, tile.order, tile.afterCut, tile.delivered, tile.buildCost, tile.smelt, tile.floor, tile.stockpile, tile.rotation, tile.orderRotation,
          surface.floor, state.roofs?.[surfacePos], C.layerOrders(state, surfacePos).join(','),
          tile.buried, tile.variant, fire && [fire.urgent, fire.worker, fire.working, fire.progress].join(','),
          ...parts.map(pos => state.tiles[pos].order), state.tick < tile.ready, stack?.key, stack?.amount,
          ...state.piles.filter(pile => pile.pos === target).map(pile => pile.key + pile.amount)].join('|');
      };
      const originalTile = tileState();
      let progress, refreshStation, refreshHarvest;
      const cargoRows = [];
      const showCargo = (item, label, stored = false) => {
        const condition = el('p', cargoConditionText(item));
        condition.hidden = !condition.textContent;
        put(el('p', label), condition);
        cargoRows.push({ key: item.key, stored, condition });
      };
      const cover = el('p', undefined, 'shelter-status');
      const aesthetics = el('p', undefined, 'object-beauty');
      const room = roomPanel(surfacePos);
      const workLine = el('div', undefined, 'object-work');
      const workText = el('span'), workBar = meter(0, false);
      workLine.append(workText, workBar);
      workLine.setAttribute('role','progressbar');
      workLine.setAttribute('aria-label','Ход работы');
      const refreshWork = pending => {
        const job = A.visibleWorkProgress(state, target, pending);
        workLine.hidden = !job;
        if (!job) return;
        const percent = Math.floor(job.fraction * 100);
        const label = job.job === 'build' ? A.constructionStage(plan,job.done) || 'Готовность' :
          job.quenching ? job.name + ' · Закалка' :
          [job.name, taskLabels[job.job] ?? 'Работа'].join(' · ');
        workText.textContent = label + ' · ' + percent + '%';
        workLine.setAttribute('aria-valuenow', percent);
        workBar.firstElementChild.style.width = percent + '%';
      };
      const refreshCover = () => {
        room.refresh();
        const shelter = C.shelterAt(state, target);
        const floor = tile.floor && !C.floors.includes(tile.type) ? C.beauty[tile.floorKind ?? 'floor'] : 0;
        const location = surfacePos ?? target;
        const place = beautyVisible() || C.vision(state) ? currentSurvey().survey.read(location,true) : C.surroundings(state, location);
        const score = !place ? 'Красота · нет обзора' :
          'Красота ' + signedValue(C.objectBeauty(tile)) + (floor ? ' · Пол ' + signedValue(floor) : '') +
          (plan && C.builds[plan] ? ' · Проект ' + signedValue(C.builds[plan].beauty) : '') +
          ' · Вокруг ' + signedValue(place.score) + (beautyVisible() ? ' · ' + A.beautyBand(place.score).label +
            (place.partial ? ' · Неполный обзор' : ' · Настроение ' + moodPerHour(place.mood) + ' за час') : '');
        if (aesthetics.textContent !== score) aesthetics.textContent = score;
        const text = 'Укрытие · ' + shelterLabels[shelter] + ' · ' + degrees(C.temperatureAt(state, location));
        if (cover.textContent !== text) cover.textContent = text;
      };
      updatePanel = () => {
        const pending = pendingWork();
        refreshWork(pending);
        if (originalTile !== tileState()) {
          if (pending.has(target)) return;
          const scroll = body.scrollTop;
          paintSheet(); body.scrollTop = scroll;
        } else {
          refreshCover();
          if (progress) {
            progress.hidden = !workLine.hidden;
            const percent = Math.floor((pending.get(target)?.done ?? tile.buildWork ?? 0) / C.project(C.blueprint(tile)).time * 100);
            const detail = 'Готовность ' + percent + '%';
            if (progress.textContent !== detail) progress.textContent = detail;
          }
          for (const { key, stored, condition } of cargoRows) {
            const item = stored ? C.stackAt(state, target) : state.piles.find(pile => pile.pos === target && pile.key === key);
            if (!item) continue;
            const text = cargoConditionText(item);
            if (condition.textContent !== text) condition.textContent = text;
          }
          refreshStation?.();
          refreshHarvest?.();
        }
      };
      title(tile.stockpile ? 'Складская зона' : zone?.type === 'field' ? C.builds.field.name :
        tile.floor && ['grass', 'stump', 'path'].includes(tile.type) ? C.builds[tile.floorKind ?? 'floor'].name :
        tile.type === 'tree' && tile.biome === 'birch' ? 'Берёза' : C.berryBush(tile) ? 'Ягодный куст' : tileLabels[tile.type] ?? C.builds[tile.type]?.name);
      put(cover);
      if (tile.type === 'smelter') refreshStation = smelterControls(target);
      if (zone?.type === 'field' && tile.type === 'field') refreshHarvest = earlyHarvestControls(target);
      if (C.amenities.includes(tile.type)) {
        description(C.builds[tile.type].text);
        const info=el('p',undefined,'shelter-status');
        put(info);
        refreshStation=()=>{
          const data=C.toiletStatus(state,target);
          info.hidden=!data;
          if (data) info.textContent=[data.occupant?'Занято · '+data.occupant:'Свободно',
            'Есть уединение',data.sink?'Есть вода':'Нет умывальника',
            data.dirt?'Нужна уборка':'Чисто'].join(' · ');
        };
        refreshStation();
      }
      if (['hearth','stove'].includes(tile.type)) {
        const heat=manualClimateControls(target,false);
        const evening=tile.type==='hearth' && C.ownerOf(state,target)===-1 && eveningControls(target);
        refreshStation = ()=>{ heat(); if (evening) evening(); };
        refreshStation();
      }
      if (tile.type === 'heater' || tile.type === 'cooler') {
        refreshStation = thermostatControls(target);
        refreshStation();
      }
      if (['generator', 'battery', 'powerStation'].includes(tile.type) && C.ownerOf(state, target) === -1) {
        const manage = action('Управление сетью', ' ', openPower);
        put(el('p', C.builds[tile.type].text), manage);
        refreshStation = () => {
          const net = C.gridStatus(state);
          const wait = (state.tiles[target].fueledAt ?? -8) + 8 - state.tick;
          const info = tile.type !== 'generator' ? '' : net.fuelMode === 'off' ? 'Генераторы отключены' :
            wait > 0 ? 'Следующая растопка через ' + wait / 2 + ' ч' : 'Готов к растопке';
          manage.lastElementChild.textContent = 'Заряд ' + net.charge + '/' + net.capacity + (info ? ' · ' + info : '');
        };
        refreshStation();
      }
      put(room.warmth, workLine, aesthetics, room.box);
      refreshWork(pendingWork());
      refreshCover();
      if (zone?.type === 'stockpile') zoneSizeControls(zone);
      const fire = C.fireStatus(state, target);
      if (fire) {
        const detail = fire.worker ? fire.working ? `${fire.worker} тушит · ${fire.progress}/${fire.required}` :
          `${fire.worker} идёт к огню` : 'Ожидает поселенца, который может добраться до огня.';
        put(action(fire.urgent ? 'Тушение в приоритете' : 'Потушить в первую очередь', detail, () => {
          if (C.prioritizeFire(state, target)) save();
          paintSheet();
        }, 'primary', !!state.result || fire.urgent));
      }
      if (parts.length) {
        description('Размер · ' + footprintText(C.footprintSizes[plan] ? plan : tile.type, tile.orderRotation ?? tile.rotation));
      }
      const copy = buildCopySpec(target);
      if (copy) {
        const cost = C.builds[copy.type].cost;
        const button = action('Построить копию', toolName(copy.type) + ' · ' + (cost ? cost + supplyName(copy.type) : 'Без затрат'),
          () => selectTool(copy.type, false, copy));
        button.setAttribute('aria-keyshortcuts', 'B');
        put(button);
      }
      const piles = state.piles.filter(pile => pile.pos === target);
      if (piles.length) {
        section('Груз на земле');
        for (const pile of piles) showCargo(pile, pile.amount + ' ' + C.cargoLabel(state, pile.key) + (pile.urgent ? ' · срочно' : ''));
        if (piles.some(pile => !pile.urgent)) put(action('Перенести в первую очередь', '', () => {
          if (C.prioritizePile(state, target)) save();
          paintSheet();
        }, '', !!state.result));
        missingWorker('haul');
      }
      const stored = C.stackAt(state, target);
      if (stored) {
        section('Хранится в ячейке');
        showCargo(stored, stored.amount + ' / ' + C.stackLimit(stored.key) + ' ' + C.cargoLabel(state, stored.key), true);
      }
      if ([...piles, stored].some(item => Object.hasOwn(C.carcasses, item?.key))) cargoButchering();
      if (tile.stockpile) {
        refreshStation = stockpileControls(target);
      }
      if (zone?.type === 'field') {
        fieldControls(target);
        zoneSizeControls(zone);
      }
      if (zone) zoneRemovalControls(zone);
      if (tile.order && !C.buildLayer(tile.order)) {
        const job = tile.order === 'reinstall' ? 'install' : C.project(tile.order) ? 'build' : tile.order;
        const clearing = tile.afterCut || state.tiles[clearingPart()]?.order;
        const orderName = job === 'install' ? 'Перенести предмет' : C.project(plan)?.name ?? C.gathering[tile.order]?.name ??
          (tile.uproot || job === 'clearPlants' ? 'Расчистить с корнем' : job === 'forage' ? 'Сбор ягод' : 'Рубка');
        description('В очереди · ' + orderName);
        if (clearing) {
          const first = tile.afterCut ? tile : state.tiles[clearingPart()];
          description(first.order === 'wood' ? 'Перед стройкой поселенцы срубят дерево и уберут пень.' :
            first.order === 'clearPlants' ? 'Перед стройкой поселенцы расчистят клетку от растений.' :
              'Сначала поселенцы расчистят место под постройку.');
        }
        const labor = el('p');
        put(labor);
        const refreshZone = refreshStation;
        refreshStation = () => {
          refreshZone?.();
          const worker = C.campCrew(state).find(c => c.task?.pos === target && c.task.job === job);
          const text = worker ? worker.name + ' · ' + (worker.task.path.length && !worker.task.input ? 'Идёт к клетке' : taskLabel(worker.task)) : '';
          labor.hidden = !text || job !== 'build' && !workLine.hidden && !worker.task.input && !worker.task.path.length;
          if (labor.textContent !== text) labor.textContent = text;
        };
        refreshStation();
        missingWorker(C.workType(state.tiles[clearingPart()]?.order ?? job, tile.order));
        if (plan) {
          const spec = C.project(plan);
          if (!clearing) {
            progress = el('p', 'Готовность ' + Math.floor((pendingWork().get(target)?.done ?? tile.buildWork ?? 0) / spec.time * 100) + '%');
            put(progress);
            progress.hidden = !workLine.hidden;
          }
          const supply = C.buildingSupply(state, target, plan);
          const delivered = el('p', supplyProgress(plan, supply), 'blueprint-cost');
          delivered.classList.toggle('supplied', !!supply && supply.received >= supply.required);
          put(delivered);
          put(action(tile.urgent ? 'Снять срочность' : 'Сделать срочным', '', () => {
            if (C.prioritizeOrder(state, target)) save();
            paintSheet();
          }));
        }
        if (plan && C.canPlace(state, target, 'door'))
          put(action('Заменить чертёж дверью', '3 древесины', () => queueBuild(target, 'door')));
        if (plan && C.canPlace(state, target, 'fenceGate'))
          put(action('Заменить чертёж калиткой', '2 древесины', () => queueBuild(target, 'fenceGate')));
        if (!plan && C.plantJob(tile) && C.canPlace(state, target, 'wall'))
          put(action('Выбрать постройку', 'После расчистки', () => open('build', target)));
        if (job !== 'install') put(action('Снять задание', '', () => { C.setOrder(state, target, null); save(); close(); }));
      } else if (tile.type === 'grave') {
        const deceased = state.colonists.find(c => c.dead && c.id === tile.buried && c.body?.grave === target);
        description(deceased ? 'Здесь покоится ' + deceased.name + '.' : tile.buried !== undefined ?
          'Здесь покоится житель другого лагеря.' : 'Свободное место для погребения. Приказ можно отдать в карточке тела.');
        if (deceased) {
          refreshStation = graveVisitors(deceased);
          refreshStation();
        }
      } else if (tile.type !== 'pen' && (C.modular.includes(tile.type) || (tile.floor && ['grass', 'stump', 'path'].includes(tile.type)))) {
        if (['bed','sleepSpot','hospitalBed'].includes(tile.type)) {
          description(C.indoorFurniture(state, tile.type).includes(target) ? 'Спальное место под крышей.' :
            'Стены и дверь защитят спящего от непогоды.');
          const inspect = action('Осмотреть тело', 'Для сна нужно освободить место.', () => {
            const key = C.bedUse(state,target)?.body;
            if (key && C.bodyOwner(state,key)) inspectBody(key);
          });
          const owner = el('p'), assign = action('Назначить спальное место', '', () => open('bedOwners'), '', !!state.result);
          const toggle = (field,name) => {
            const button = action(name,'',() => {
              const use = C.bedUse(state,target);
              if (use && command({kind:'bedUse',pos:target,field,value:!use[field]})) { save(); paintSheet(); }
            });
            button.dataset.field = field;
            return button;
          };
          const toggles = [toggle('forPrisoners','Для пленников'),toggle('medical','Для лечения')];
          put(owner, inspect, assign, ...toggles);
          refreshStation = () => {
            const use = C.bedUse(state,target);
            const fallen = use?.body && C.bodyOwner(state,use.body);
            inspect.hidden = !fallen;
            if (fallen) inspect.firstElementChild.textContent = 'Осмотреть тело · ' + fallen.name;
            if (!use) { assign.hidden = true; toggles.forEach(b => b.hidden = true); return; }
            assign.hidden = use.medical || use.forPrisoners;
            for (const b of toggles) {
              b.disabled = use.locked;
              b.setAttribute('aria-pressed',String(use[b.dataset.field]));
              b.classList.toggle('chosen',use[b.dataset.field]);
            }
            const person = C.bedOwner(state, target);
            const text = (person ? 'Закреплено · ' + person.name : C.regularBed(tile) ? 'Общее спальное место' :
              (use.forPrisoners ? 'Для пленников' : 'Для жителей') + (use.medical ? ' · Лазарет' : ' · Сон')) +
              (use.occupant ? ' · Занято, ' + use.occupant : '');
            if (owner.textContent !== text) owner.textContent = text;
          };
          refreshStation();
          if (tile.type === 'sleepSpot') put(action('Поставить кровать', '4 древесины · лучше восстанавливает силы', () => queueBuild(target, 'bed')));
        } else if (tile.type === 'table') {
          const status = el('p'), seating = el('div',undefined,'table-seating');
          const heading = el('b'), hint = el('span'), guests = el('small');
          seating.append(heading,hint,guests);
          let proposal, cover, signature;
          const roof = action('Накрыть стол и места',' ',()=>{
            const latest = C.diningPlan(state,target);
            if (!latest || !cover?.length || latest.cover.join(',')!==cover.join(',')) {
              refreshStation();
              return message('Место изменилось. Проверьте стол.');
            }
            if (!C.queuePlacement(state,cover,'roof')) return message('Проверьте доступ к столу.');
            save();
            open('buildQueue');
          });
          const bench = action('Добавить лавку',' ',()=>{
            if (proposal===undefined || C.diningPlan(state,target)?.suggestion!==proposal) {
              refreshStation();
              return message('Место изменилось. Проверьте стол.');
            }
            queueBuild(proposal,'bench');
          });
          const cooking = action('Назначить повара','Приоритет работы «Готовка»',()=>openWorkBranch('cook'));
          const kitchen = action('Поставить кухню','Для беседы нужны два готовых блюда',()=>selectTool('kitchen'));
          const pace = action(' ',' ',()=>{
            if (command({kind:'tablePace',pos:target,quick:!state.tiles[target].quickMeals})) {
              save();
              refreshStation();
            } else message('Стол недоступен.');
          });
          put(status,seating,roof,bench,cooking,kitchen,pace);
          refreshStation = () => {
            const diners = C.campCrew(state).filter(c => c.task?.job === 'eat' && !c.task.ground && c.task.pos === target);
            const eating = diners.filter(c => c.task.eating);
            const text = eating.length ? 'За столом · ' + eating.map(c => c.name).join(', ') :
              diners.length ? 'Идут к столу · ' + diners.map(c => c.name).join(', ') : '';
            status.hidden = !text;
            if (status.textContent !== text) status.textContent = text;
            const plan = C.diningPlan(state,target);
            seating.hidden = bench.hidden = cooking.hidden = roof.hidden = kitchen.hidden = pace.hidden = !plan;
            if (!plan) return;
            const recent = state.tableTalk;
            const latest = recent?.pos===target && state.tick - recent.tick < C.DAY;
            const first = latest && state.colonists.find(c=>c.id===recent.one);
            const second = latest && state.colonists.find(c=>c.id===recent.two);
            proposal=plan.suggestion;
            cover=plan.cover;
            roof.hidden = !cover.length;
            bench.hidden = proposal===undefined;
            const kitchens = C.buildings(state,'kitchen');
            cooking.hidden = !!plan.reason || !!state.result || !kitchens;
            kitchen.hidden = !!plan.reason || !!state.result || !!kitchens;
            const quick = !!state.tiles[target].quickMeals;
            pace.hidden = !!state.result || plan.ready<2;
            const next = JSON.stringify([plan,quick,first?.name,second?.name,latest && recent.tick,C.mealCount(state)]);
            if (signature===next) return;
            signature=next;
            pace.firstElementChild.textContent = quick?'Разрешить ждать соседа':'Есть без ожидания';
            pace.lastElementChild.textContent = quick?'Сейчас каждый ест сразу. Беседа возможна, если сесть вместе.':
              'Сейчас можно подождать до часа, пока сосед несёт своё блюдо к столу.';
            if (!roof.hidden) roof.lastElementChild.textContent = 'Клеток · '+cover.length+' · древесина '+cover.length*C.builds.roof.cost;
            heading.textContent = 'Общий стол · мест под крышей ' + plan.ready;
            hint.textContent = (plan.reason ? plan.reason+'. ' : '') +
              'Близкие стараются сесть рядом. За общий обед раз в сутки каждому досуг +6 и настроение +2, отношения +1 до дружбы. '+
              'Готовых блюд в лагере · '+C.mealCount(state)+'.';
            guests.hidden = !first || !second;
            if (!guests.hidden) guests.textContent = 'За беседой · '+first.name+' и '+second.name+
              (recent.after!==recent.before?' · отношения '+recent.before+' → '+recent.after:' · друзья');
            if (!bench.hidden) {
              const dy=Math.floor(proposal/C.W)-Math.floor(target/C.W);
              const dx=proposal%C.W-target%C.W;
              const direction = [dx<0?'левее':dx>0?'правее':'',dy<0?'выше':dy>0?'ниже':''].filter(Boolean).join(' и ');
              bench.lastElementChild.textContent = 'Рядом со столом, '+direction+' · 1 древесина';
            }
          };
          refreshStation();
        } else if (tile.type === 'bench') description(C.builds.bench.text + '.');
        else if (tile.type === 'shelf') description(C.indoorFurniture(state, 'shelf').includes(target) ?
          'Полка добавляет 8 порций к защищённому запасу. Вместимость лагеря · ' + C.protectedFood(state) + ' порций.' :
          'Поставьте полку в закрытой комнате с доступным входом, чтобы хранить еду.');
        else if (tile.type === 'hospitalBed') description(C.indoorFurniture(state, 'hospitalBed').includes(target) ?
          'Здесь быстрее восстанавливается здоровье. Лекарство даёт дополнительно 12 здоровья.' :
          'Больничная кровать работает в закрытой комнате с доступным входом.');
        else if (tile.type === 'lamp') description('Светильник освещает ближайшие клетки после заката.');
        else if (C.entrances.includes(tile.type)) {
          const status = el('p');
          put(status);
          const vent = tile.type === 'door' ? manualClimateControls(target,true) : null;
          const hold = action('Держать открытой', tile.type === 'fenceGate' ? 'Открытая калитка выпускает животных из загона.' :
            'Закрытая дверь сохраняет тепло и сдерживает диких зверей.', () => {
            if (C.setDoorHold(state, target, !tile.doorHold)) { save(); refreshStation(); }
          });
          put(hold);
          refreshStation = () => {
            vent?.();
            const breach = state.threats.active?.breach;
            const text = breach?.pos === target ? 'Под атакой · ' + breach.progress + ' из ' + breach.required + ' ударов' :
              tile.raidOpenUntil > state.tick ? 'Взломана · ещё ' + tripHours(tile.raidOpenUntil - state.tick) :
              tile.doorOpen ? (tile.doorHold ? 'Открыта · удерживается' : 'Открыта · закроется, когда проход освободится') :
                (tile.doorHold ? 'Закрыта · останется открытой после прохода' : 'Закрыта · открывается при проходе');
            if (status.textContent !== text) status.textContent = text;
            hold.setAttribute('aria-pressed', String(!!tile.doorHold));
            hold.classList.toggle('chosen', !!tile.doorHold);
          };
          refreshStation();
        }
        else if (tile.type === 'fence') {
          description('Соединяется с соседними секциями ограды.');
          put(action('Поставить калитку в ограде', '2 древесины', () => queueBuild(target, 'fenceGate')));
        } else if (C.walls.includes(tile.type)) {
          description('Стена соединяется с соседними секциями и закрывает помещение.');
          put(action('Поставить дверь в стене', '3 древесины', () => queueBuild(target, 'door')));
        }
        else if (tile.type === 'stove' || tile.type === 'hearth') description(C.builds[tile.type].text);
        else if (tile.type === 'platform') {
          put(action('Выбрать постройку', 'Деревянный фундамент над водой', () => open('build', target)));
        }
        else if (tile.floor && !C.indoorTiles(state)[target]) description('Пол под открытым небом.');
        if (tile.floor && ['grass', 'stump', 'path'].includes(tile.type)) {
          put(action('Выбрать постройку', '', () => open('build', target)));
        }
      } else if (['water', 'pond', 'fishing'].includes(tile.type)) {
        const fish = C.fishingStatus(state, target);
        description(fish.readyIn ? 'Рыба вернётся через ' + tripHours(fish.readyIn) + '.' : fish.bank === undefined ?
          'До этой воды нельзя дотянуться с доступного берега.' : 'Улов · ' + plural(fish.portions, ['порция', 'порции', 'порций']) + ' пищи.');
        put(action('Отправить на рыбалку', '', () => {
          if (!C.setOrder(state, target, 'fish')) return;
          save();
          close();
          message('Рыбалка добавлена в очередь');
        }, 'primary', !fish.available));
      } else if (Object.values(C.gathering).some(entry => entry.tile === tile.type)) {
        const [job] = Object.entries(C.gathering).find(([, entry]) => entry.tile === tile.type);
        const [label, reward] = harvestButtons[job];
        const waiting = state.tick < tile.ready;
        description(waiting ? 'Место восстанавливается. Вернитесь позже.' : reward);
        put(action(label, '', () => {
          const queued = C.setOrder(state, target, job);
          close();
          if (queued) save();
          message(queued ? 'Задание добавлено в очередь' : 'Сюда пока нет прохода от лагеря.');
        }, 'primary', waiting || !!state.result));
      } else if (tile.type === 'tree') {
        if (tile.biome === 'birch') description('Берёза отрастает после рубки быстрее хвойных деревьев.');
      } else if (['grass', 'stump', 'path'].includes(tile.type)) {
        put(action('Выбрать постройку', C.berryBush(tile) ? 'Куст срежут перед стройкой' : '', () => open('build', target)));
      } else if (C.crops.includes(tile.type)) {
        const status = el('p'), detail = el('p'), growth = meter(0, false);
        put(status, growth, detail);
        const stages = { fallow: 'Ждёт повторного посева', seeded: 'Посеяно', sprout: 'Появились всходы',
          green: 'Набирает силу', ripe: 'Урожай готов к сбору' };
        const soils = { normal: 'Обычная почва', rich: 'Плодородная почва', poor: 'Бедная почва' };
        refreshStation = () => {
          const crop = C.cropStatus(state, tile), growing = crop.remaining > 0;
          const label = stages[crop.stage] + (growing ? ' · ' + crop.progress + '%' : '');
          const plant = crop.stage === 'fallow' ? '' : C.fieldCrops[C.plantedCrop(tile)].name + ' · ';
          const summary = plant + soils[crop.soil] + (crop.watered ? ' · полито' : '') +
            (growing ? ' · до сбора около ' + tripHours(crop.remaining) : '') +
            (growing && crop.progress < 60 && refreshHarvest ? ' · ранний сбор с 60%' : '');
          if (status.textContent !== label) status.textContent = label;
          if (detail.textContent !== summary) detail.textContent = summary;
          growth.hidden = !growing;
          growth.firstElementChild.style.width = crop.progress + '%';
        };
        refreshStation();
      } else if (tile.type === 'herbs') {
        description(state.tick >= tile.ready ? 'Травы выросли. Из них приготовят лекарство.' : 'Травы ещё растут.');
      } else if (tile.type === 'pantry') {
        description('Припасы защищены от сырости. В этой долине под крышей можно хранить ' + C.protectedFood(state) + ' порций.');
      } else if (tile.type === 'stonecutter') {
        description('Поселенцы вырезают 3 блока из 2 камня, когда блоки нужны для чертежей.');
        description('Готовых блоков · ' + state.stock.blocks);
        put(action(tile.cutNow ? 'Снять заказ' : 'Вырезать партию блоков',
          tile.cutNow ? '' : state.stock.stone >= 2 ? '2 камня' : 'Ждёт 2 камня', () => {
            if (C.setCut(state, target, !tile.cutNow)) save();
            paintSheet();
          }, '', !!state.result));
      } else if (tile.type === 'smelter') {
        description('Сырьё уходит по мере завершения каждой плавки. Без заказа ремесленники сами плавят металл для стройки и снаряжения.');
        put(action('Исследования','',openResearch));
      } else if (tile.type === 'researchBench') {
        put(action('Исследования', '', openResearch));
        missingWorker('craft');
      } else if (tile.type === 'cistern') {
        const status = el('p');
        put(status);
        refreshStation = () => {
          const barrel = C.cisternStatus(state, target);
          if (!barrel) return;
          const source = { water: 'Наполняется из водоёма', rain: 'Собирает дождь', indoors: 'Под крышей дождь не попадает' }[barrel.source];
          const text = `Вода · ${barrel.water} / ${barrel.capacity} · ` + (barrel.frozen ? 'Замёрзла' : source);
          if (status.textContent !== text) status.textContent = text;
        };
        refreshStation();
      } else if (tile.type === 'dryingRack') {
        description('Повара сушат до двух порций со склада за раз, когда есть запас на ближайшие трапезы. Предел · ' + C.driedReserve + ' порций.');
        const status = el('p');
        put(status);
        refreshStation = () => {
          const worker = C.campCrew(state).find(c => c.task?.job === 'dryMeat' && c.task.pos === target);
          const meat = C.meatStock(state);
          const text = worker ? worker.name + ' · ' + taskLabel(worker.task) :
            !Object.keys(meat).length ? 'Ждёт сырое мясо на складе' : 'Сушёное мясо на складе · ' + C.driedStock(state);
          if (status.textContent !== text) status.textContent = text;
        };
        refreshStation();
        missingWorker('cook');
      } else if (tile.type === 'gearBench') {
        const status = el('p');
        put(status, action('Снаряжение поселенцев', '', () => openGear()));
        refreshStation = () => {
          const worker = C.campCrew(state).find(c => c.task?.job === 'makeGear' && c.task.pos === target);
          const text = worker ? worker.name + ' · ' + C.equipment[worker.task.gear].name : 'Ждёт заказ на снаряжение';
          if (status.textContent !== text) status.textContent = text;
        };
        refreshStation();
        missingWorker('craft');
      } else if (tile.type === 'butcherTable') {
        description('Поселенцы с работой «Готовка» приносят туши сюда. Мясо разных животных хранится отдельно.');
        const status = el('p'), count = el('p');
        put(count, status);
        refreshStation = () => {
          const worker = C.campCrew(state).find(person => person.task?.job === 'butcher' && person.task.pos === target);
          const carcasses = C.carcassCount(state);
          const detail = 'Туш на карте: ' + carcasses;
          const next = worker ? worker.name + ' · ' + taskLabel(worker.task) : carcasses ? 'Ждёт работника или свободный проход.' : 'Ждёт тушу.';
          if (count.textContent !== detail) count.textContent = detail;
          if (status.textContent !== next) status.textContent = next;
        };
        refreshStation();
        missingWorker('cook');
      } else if (tile.type === 'kitchen') {
        description('Повар приносит продукты со склада или подбирает их поблизости. Готовые блюда остаются рядом с плитой.');
        const supplies = el('p'), meatSummary = el('p'), status = el('p');
        const safety=el('p',undefined,'kitchen-safety');
        const sweep=action('Срочно убрать у плиты','Поручить жителям с работой «Перенос»',()=>{
          const spot=C.kitchenSafety(state,target).dirty.find(p=>C.ownsGrime(state,p) && !state.grime[p].urgent);
          if (spot!=null && command({kind:'clean',pos:spot,urgent:true})) {save();refreshStation();}
        });
        const wash=action('Поставить умывальник','До двух шагов от плиты без преград.',()=>selectTool('washstand'));
        put(supplies, meatSummary, status,safety,sweep,wash);
        section('Запас готовых блюд');
        const policies = el('div', undefined, 'settings-options');
        for (const [id, policy] of Object.entries(C.mealPolicies)) {
          policies.append(settingOption(policy.name, (tile.mealPolicy ?? 'daily') === id, () => {
            if (C.setMealPolicy(state, target, id)) { save(); paintSheet(); }
          }));
        }
        put(policies);
        refreshStation = () => {
          const crew = C.campCrew(state);
          const cook = crew.find(person => person.task?.job === 'cook' && person.task.pos === target);
          const hygiene=C.kitchenSafety(state,target,cook);
          const advice=hygiene.risk ? 'Риск отравления · '+hygiene.cause+'.' :
            hygiene.sink?'У плиты чисто. Повар моет руки.':'У плиты чисто. Рядом нет умывальника.';
          if (safety.textContent!==advice) safety.textContent=advice;
          sweep.hidden=!!state.result || !hygiene.dirty.some(p=>C.ownsGrime(state,p) && !state.grime[p].urgent);
          wash.hidden=!!state.result || hygiene.sink || !hygiene.hands;
          const diners = crew.filter(person => person.task?.job === 'eat' && !person.task.ground && person.task.pos === target && person.task.eating);
          const meals = C.mealCount(state);
          const goal = C.kitchenMealTarget(state, target, crew.length);
          const dried = C.driedStock(state);
          const counts = 'Сырая еда: ' + (state.stock.food - dried) + (dried ? ' · Сушёное мясо: ' + dried : '') +
            ' · Готовые блюда: ' + meals + (goal ? ' / ' + goal : '');
          const meat = C.meatStock(state);
          const meatList = Object.entries(meat).map(([key, amount]) => C.meats[key].name + ' · ' + amount).join(', ');
          const next = diners.length ? 'Едят рядом: ' + diners.map(person => person.name).join(', ') + '.' :
            !goal ? 'Готовка приостановлена.' :
            cook ? cook.name + ' · ' + taskLabel(cook.task) + (cook.task.input?.amount===2?' · на двоих':'') :
            meals >= goal ? 'Запас готовых блюд собран.' :
            !state.stock.food ? 'Ждёт сырую еду.' : C.cookingBatch(state,target)===2 ?
              'Можно приготовить на двоих за один подход · 2 продукта.' : 'Ждёт повара или прохода к продуктам.';
          if (supplies.textContent !== counts) supplies.textContent = counts;
          meatSummary.hidden = !meatList;
          if (meatSummary.textContent !== meatList) meatSummary.textContent = meatList;
          if (status.textContent !== next) status.textContent = next;
        };
        refreshStation();
        missingWorker('cook');
      } else if (tile.type === 'pen') {
        const detail = el('p'), feed = el('p'), animals = el('div'), cover = el('p');
        const roof = action('Накрыть часть загона', 'Выберите клетки · 1 древесина за клетку', () => {
          recenter(target);
          selectTool('roof');
        }, '', !!state.result);
        put(detail, cover, roof, feed, animals, action('Домашние животные', '', () => open('livestock')));
        let listed;
        refreshStation = () => {
          const area = C.penInfo(state, target);
          penPreview = area?.cells ?? null;
          if (!area) return;
          const text = area.open ? 'Ограда разомкнута. Закройте проходы по периметру.' : !area.access ? 'Нужна калитка или дверь в ограде.' :
            !area.capacity ? 'Для одной козы нужно четыре свободные клетки.' :
              area.animals.length + ' / ' + area.capacity + ' животных · ' + area.cells.size + ' кл.';
          if (detail.textContent !== text) detail.textContent = text;
          const spaces = Math.min(area.covered.length, area.capacity);
          const roofText = 'Мест под крышей · ' + spaces + ' / ' + area.capacity +
            (state.weather === 'storm' ? ' · укрылись ' + area.sheltered + ' из ' + area.animals.length : '');
          if (cover.textContent !== roofText) cover.textContent = roofText;
          cover.hidden = !area.capacity;
          roof.hidden = !area.capacity || spaces >= area.capacity;
          const feeding = area.hungry ? 'Ждут корма · ' + area.hungry : area.pasture && area.animals.length ?
            'Пастбище на ' + area.pasture : '';
          feed.hidden = !feeding;
          if (feed.textContent !== feeding) feed.textContent = feeding;
          const ids = area.animals.map(animal => animal.id).join(',');
          if (listed !== ids) {
            listed = ids;
            animals.replaceChildren(...area.animals.map(animal => action(C.animalName(animal), '', () => inspectAnimal(animal))));
          }
        };
        refreshStation();
      } else if (tile.type === 'beacon') {
        beaconControls();
      } else if (tile.type === 'wreck') {
        description('Вода сорвала часть настила. Мостки нужно восстановить, чтобы перейти реку.');
        put(action('Запланировать ремонт', C.project('repair').cost + ' древесины', () => {
          const queued = C.setOrder(state, target, 'repair');
          if (queued) save();
          close();
          message(queued ? 'Ремонт мостков в очереди' : 'К мосткам пока нельзя подойти.');
        }, 'primary', !!state.result));
      } else if (tile.type === 'damagedHut') {
        description('Пока крыша пропускает осадки, в хижине осталось одно сухое место.');
        put(action('Починить крышу', C.project('mend').cost + ' древесины', () => queueBuild(target, 'mend'), 'primary', !!state.result));
      } else {
        const details = { hut: 'Два места для сна.', infirmary: 'Лекарства действуют сильнее.',
          water: 'Реку можно перейти по мосткам.', bridge: 'Переправа через реку.',
          path: 'По тропе могут ходить поселенцы.', pond: 'Ищите рыбу у берега.', reeds: 'Камыши на мелководье.',
          clearedRuin: 'Поселенцы забрали припасы.' };
        description(details[tile.type]);
      }
      if (!tile.order && C.berryBush(tile)) {
        const status = el('p');
        const gather = action('Собрать ягоды', '', () => {
          const queued = C.setOrder(state, target, 'forage');
          close();
          if (queued) save();
          message(queued ? 'Куст отмечен для сбора' : 'Куст должен быть доступен, а ягоды — спелыми.');
        }, 'primary');
        const refresh = refreshStation;
        refreshStation = () => {
          refresh?.();
          const ready = C.berriesReady(state, tile);
          const label = ready ? 'Ягоды поспели.' : state.weather === 'cold' ? 'В мороз ягоды недоступны.' :
            'Ягоды отрастут примерно через ' + tripHours(Math.max(0, tile.bareUntil - state.tick)) + '.';
          if (status.textContent !== label) status.textContent = label;
          gather.disabled = !ready || !!state.result;
        };
        put(status, gather);
        refreshStation();
      }
      if (!tile.order && tile.type === 'tree') put(action('Пометить для рубки', 'Получить древесину. Пень даст новую поросль.', () => {
        if (C.queuePlacement(state, [target], 'chopArea')) { save(); close(); }
      }, 'primary', !!state.result));
      if (C.canUproot(state, target)) {
        const reward = tile.type === 'tree' ? 'Получить древесину и удалить пень' :
          C.berryBush(tile) ? 'Собрать спелые ягоды и убрать куст' : 'Освободить клетку для стройки';
        put(action(tile.type === 'stump' ? 'Выкорчевать пень' : 'Расчистить с корнем', reward, () => {
          const queued = C.queuePlacement(state, [target], 'clearArea');
          close();
          if (queued) save();
          if (!queued) message('Нужна доступная клетка рядом с растением.');
        }, '', !!state.result));
      }
      if (!tile.order && ['tree', 'wildHerbs', 'reeds', 'rock', 'boulder', 'copperVein', 'ironVein'].includes(tile.type)) {
        put(action('Выбрать постройку', 'Поселенцы расчистят место перед стройкой', () => open('build', target)));
      }
      if (C.canPlace(state, target, 'platform')) {
        put(action('Построить платформу', C.builds.platform.cost + ' древесины', () => {
          if (C.setOrder(state, target, 'platform')) { save(); paintSheet(); }
          else message('Начните платформу у доступного берега или продолжите уже размеченный настил.', true);
        }));
      }
      const surfaces = C.layerOrders(state, surfacePos);
      if (surfaces.length || ['floor', 'removeFloor', 'roof', 'removeRoof'].some(type => C.canPlace(state, surfacePos, type))) {
        put(el('h3', 'Слои клетки'));
        if (surface.floor) description(C.project(surface.floorKind ?? 'floor').name);
        if (C.indoorTiles(state)[surfacePos]) description('Клетка под крышей');
        for (const type of surfaces) {
          const status = surface.order === type ? 'В работе' : 'В очереди · ' + supplyProgress(type, C.buildingSupply(state, surfacePos, type));
          put(action('Отменить · ' + C.project(type).name, status, () => {
            if (C.cancelLayerOrder(state, surfacePos, type)) { save(); paintSheet(); }
          }));
        }
        for (const [type, name] of [['floor', 'Настелить пол'], ['removeFloor', 'Снять пол'],
          ['roof', state.roofs?.[surfacePos] === false ? 'Восстановить крышу' : 'Построить крышу'], ['removeRoof', 'Снять крышу']]) {
          if (!C.canPlace(state, surfacePos, type)) continue;
          if (type === 'roof' && C.indoorTiles(state)[surfacePos]) continue;
          put(action(name, C.project(type).cost ? '1 древесина' : '', () => {
            if (C.setOrder(state, surfacePos, type)) { save(); paintSheet(); }
            else message('К клетке нужен доступный проход.', true);
          }));
        }
      }
      if (C.productionCell(state, target) !== undefined) description('Рабочее место отмечено на карте.');
      if (C.canReinstall(state, target)) {
        const relocate = action('Перенести', '', startReinstall);
        relocate.setAttribute('aria-keyshortcuts', 'M');
        put(relocate);
      }
      if (state.reinstalls?.[target] || tile.reinstallFrom !== undefined) {
        put(action('Отменить перенос', '', () => {
          if (C.cancelReinstall(state, tile.reinstallFrom ?? target)) { save(); paintSheet(); }
        }));
      }
      if (C.canPlace(state, target, 'dismantle') && !['grass', 'stump', 'path'].includes(tile.type)) {
        put(action('Разобрать', 'Поселенец освободит место и вернёт часть материалов', () => queueBuild(target, 'dismantle')));
      }
    } else if (panel === 'visitor') {
      paintVisitor();
    } else if (panel === 'person') {
      const c = state.colonists.find(p => p.id === selected);
      title(c.name + ' · ' + C.jobs[c.job]);
      const portrait = el('div', undefined, 'person-heading');
      portrait.append(portraitFor(c), el('p', c.bio));
      put(portrait);
      if (c.bondage && !c.dead) {
        put(action('Дать свободу','Вернётся на родину · отношения +12',()=>{
          if (C.colonyCommand(state,-1,{kind:'emancipate',person:c.id})) {
            selected=null; selectedGroup.clear(); close(); save(); hud();
          } else message('Дождитесь возвращения в лагерь и окончания переноски.');
        }));
      }
      put(action(pins.has(c.id) ? 'Убрать из избранных' : 'В избранные', 'Закрепить портрет в начале ленты', () => {
        if (pins.has(c.id)) pins.delete(c.id); else pins.add(c.id);
        try { localStorage.setItem(pinKey(),JSON.stringify([...pins])); } catch { /* Session only. */ }
        peopleKey = ''; hud(); paintSheet();
      }));
      if (c.dead && c.body) put(action(c.body.grave === undefined ? 'Показать тело' : 'Показать могилу', '', () => {
        const location = C.bodyLocation(state, C.bodyKey(c));
        if (c.body.grave !== undefined) {
          target = c.body.grave;
          recenter(target, true);
          open('tile');
        } else if (location) {
          recenter(location.pos, true);
          inspectBody(C.bodyKey(c));
        }
      }));
      const stop = action('Прекратить атаку', ' ', () => {
        if (C.colonyCommand(state, -1, { kind:'stopAttack', people:[c.id] })) { save(); hud(); updatePanel(); }
      });
      const move = action('Указать клетку для перемещения', '', () => {
        moveTargeting = 'move';
        close(); message('Укажите клетку для перемещения', true);
      });
      put(stop, move);
      const response=attackResponseControls(c);
      if (!c.dead && !state.result) put(el('h3','Реакция на нападение'),response.box);
      description(C.traits[c.trait].join(' · '));
      if (c.childhood?.preference) description(childhoodInterest(c.childhood.preference));
      const weaponSummary = el('p');
      const command = action('', '', () => startTacticalOrder(c), 'tactic');
      const badge = el('span', undefined, 'tactic-badge');
      const shortcut = el('kbd', 'T');
      shortcut.setAttribute('aria-hidden', 'true');
      command.append(badge, shortcut);
      command.setAttribute('aria-keyshortcuts', 'T');
      const orderStatus = el('p', undefined, 'shelter-status');
      put(weaponSummary, command, orderStatus);
      function refreshTactic() {
        const weapon = C.equipment[c.gear];
        const current = C.tacticalStatus(state, c);
        weaponSummary.hidden = command.hidden = orderStatus.hidden = !weapon || !!(state.result || c.dead);
        if (!weapon) return;
        const role = C.combatRoles[weapon.role].name;
        const cycle = C.strikeInterval(state, c, 'combat', ['staff', 'sling'].includes(C.weaponKind(c)) ? 5 : 3);
        const seconds = (cycle * C.tickDuration(state) / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
        const summary = role + ' · ' + weapon.name + ' · Интервал ' + seconds + ' с при 1×';
        if (weaponSummary.textContent !== summary) weaponSummary.textContent = summary;
        const tactic = C.tactics[weapon.role];
        if (command.dataset.role !== current.role) {
          command.dataset.role = current.role;
          badge.replaceChildren(ColonyAbilities.tactic(current.role));
        }
        const wait = current.remaining ? Math.min(1, current.remaining / C.strikeInterval(state, c, 'combat', current.role === 'tank' ? 9 : 5)) : 0;
        badge.style.setProperty('--wait', wait + 'turn');
        if (command.firstElementChild.textContent !== tactic.name) command.firstElementChild.textContent = tactic.name;
        command.disabled = !current.available || !!current.remaining || current.busy && current.role === 'tank';
        const focus = c.combatFocus === undefined ? null : C.activeAnimals(state).find(animal => animal.id === c.combatFocus);
        const text = !current.available ? 'Нужны силы, здоровье и включённая работа «Бой».' :
          current.remaining ? 'До готовности · ' + tripHours(current.remaining) : current.busy ? 'Приказ готовится' :
            focus ? 'Цель · ' + C.animalName(focus) : tactic.hint;
        if (orderStatus.textContent !== text) orderStatus.textContent = text;
      }
      const activity = el('p'), risks = el('p', undefined, 'shelter-status'), cargo = el('p'), cover = el('p', undefined, 'shelter-status');
      const choice = el('p', undefined, 'shelter-status');
      const pastime = pastimeCard(c), support = friendSupportCard(c), remembrance = remembranceCard(c);
      const daily=el('details',undefined,'daily-needs'), summary=el('summary'), gauges=el('p'), habit=el('p'), last=el('p');
      daily.append(summary,gauges,habit,last);
      const bonds = [];
      const illness = el('p',undefined,'shelter-status');
      const treat = action('Позвать медика',' ',()=>callMedic(c.id));
      const injury = injuryCard(c);
      const pledge = pledgeLink(c.id);
      put(activity, choice, risks, illness, treat, injury.box, remembrance.box, support.box, pledge.card);
      const picker = rescuePicker(c);
      const urgent = action('Спасти в первую очередь', 'Медик раньше выйдет к безопасной точке ожидания', () => {
        if (C.prioritizeRescue(state, c.id)) { save(); updatePanel(); }
      });
      put(urgent, picker.box);
      const care = action('Отправить на восстановление', 'Займёт безопасное место и отдохнёт до улучшения', () => {
        if (C.setRecovery(state, c.id, !C.isRecovering(c))) {
          save(); hud(); updatePanel();
        }
      });
      put(care, cargo, cover, daily, pastime.box);
      const work = action('Назначить работы', '', () => openWork(c.id));
      const gear = action('Снаряжение', 'Нет надетого снаряжения', () => openGear(c.id));
      const routeEnd = () => c.task?.path.at(-1);
      const destination = action('Показать, куда идёт', '', () => {
        const pos = routeEnd();
        if (pos === undefined) return;
        view.follow = null;
        recenter(pos);
        close();
      });
      const bed = action('Показать спальное место', '', () => {
        const pos = C.assignedBed(state, c.id);
        if (pos === undefined) return;
        view.follow = null;
        recenter(pos);
        target = pos;
        open('tile');
      });
      const follow = action('Следить за поселенцем', 'Камера будет двигаться вместе с ним', () => {
        view.follow = c.id;
        recenter(c.pos);
        close();
      });
      const restRecord = sleepRecord(c);
      put(destination, work, gear, restRecord.card, bed, follow);
      const refreshLife = lifeStory(c);
      const { stats, refresh } = personVitals(c);
      updatePanel = () => {
        if (!state.colonists.includes(c)) { close(); return; }
        pastime.refresh();
        remembrance.refresh();
        support.refresh();
        pledge.refresh();
        restRecord.refresh();
        refreshLife();
        for (const { other, row } of bonds) {
          const value = C.bond(state, c, other);
          const effect = other.dead ? 'Погиб в долине' : value >= 3 ? 'Рядом работают на 10% быстрее. При упадке духа можно позвать на помощь' :
            value <= -3 ? 'Рядом падает настроение' : '';
          const label = (c.spouse === other.id ? 'В паре' : c.court?.id === other.id ? 'Симпатия' : C.bondLabel(value)) +
            (effect ? ' · ' + effect : '') + ' · ' + signedValue(value);
          if (row.lastElementChild.textContent !== label) row.lastElementChild.textContent = label;
          row.classList.toggle('friend',value >= 3);
          row.classList.toggle('tension',value <= -3);
        }
        refreshTactic();
        response.refresh();
        const trip = C.journeyOf(state, c);
        const casualty = C.casualtyStatus(state, c);
        injury.refresh();
        picker.refresh(casualty);
        illness.hidden = treat.hidden = !!(state.result || c.dead || !c.sick || casualty || trip || C.away(state,c));
        if (!illness.hidden) {
          illness.textContent = illnessText(c);
          const medic = state.colonists.find(p=>p.task?.job==='heal' && p.task.patient===c.id);
          treat.disabled = !!medic || !state.stock.meds;
          treat.lastElementChild.textContent = medic ? 'Лечит · ' + medic.name : state.stock.meds ?
            '1 лекарство · выбрать свободного медика' : 'Нет лекарств · соберите травы или назначьте отдых';
        }
        const text = c.dead ? deathDetails(C.settlerDeath(state, c)) : casualty ? casualtyText(casualty) : trip ? tripState(trip) :
          (c.sick ? condition(c) + ' · ' : '') + taskLabel(c.task);
        if (activity.textContent !== text) activity.textContent = text;
        const reason = C.decisionReason(state, c);
        const needs=C.dailyHabits(state,c), visit=c.lastRelief;
        daily.hidden=c.dead;
        summary.textContent=(c.queasy?'Тошнит после еды · ':'')+'Гигиена '+Math.round(needs.hygiene)+'% · Потребность в уборной '+Math.round(needs.urgency)+'%';
        gauges.textContent='По-маленькому '+Math.round(needs.bladder)+'% · По-большому '+Math.round(needs.bowels)+'%';
        habit.textContent=needs.name+' · '+needs.detail;
        if (c.bondage && !c.dead) activity.textContent='Кандалы · скорость −35% · Решимость бежать '+
          Math.floor(c.bondage.unrest)+'% · '+text;
        const relief=visit?.waste==='urine'?'По-маленькому · ':visit?.waste==='feces'?'По-большому · ':'';
        last.textContent=visit ? relief+visit.kind+(visit.washed?' · Мытьё':'')+' · Настроение '+signedValue(visit.mood) : 'Жители сами ищут свободную уборную.';
        choice.hidden = !reason;
        if (choice.textContent !== reason) choice.textContent = reason;
        const reasons = healthReasonText(healthAlerts.find(entry => entry.id === c.id));
        risks.hidden = !reasons;
        if (risks.textContent !== reasons) risks.textContent = reasons;
        move.hidden = !!(state.result || c.dead || casualty || trip);
        stop.hidden = move.hidden || c.task?.job !== 'engage';
        if (!stop.hidden) stop.lastElementChild.textContent = C.attackName(state, c);
        urgent.hidden = !casualty || !!state.result;
        if (casualty) {
          const label = casualty.urgent ? 'Снять приоритет спасения' : 'Спасти в первую очередь';
          if (urgent.firstElementChild.textContent !== label) urgent.firstElementChild.textContent = label;
          urgent.classList.toggle('chosen', casualty.urgent);
          urgent.setAttribute('aria-pressed', casualty.urgent);
        }
        cover.hidden = c.dead || C.away(state, c);
        if (!cover.hidden) {
          const air = C.temperatureAt(state, c.pos);
          const shelter = 'Укрытие · ' + shelterLabels[C.shelterAt(state, c.pos)] + ' · ' + degrees(air) +
            (air > 30 ? ' · Жара снижает силы и настроение' : '');
          if (cover.textContent !== shelter) cover.textContent = shelter;
        }
        const resting = C.isRecovering(c);
        care.hidden = !C.canRecover(state, c) || !(C.recoveryNeeded(c) || resting);
        if (!care.hidden) {
          const label = resting ? 'Вернуть к работе' : 'Отправить на восстановление';
          const detail = resting ? 'Покинет место отдыха' : 'Займёт безопасное место и отдохнёт до улучшения';
          if (care.firstElementChild.textContent !== label) care.firstElementChild.textContent = label;
          if (care.lastElementChild.textContent !== detail) care.lastElementChild.textContent = detail;
        }
        cargo.hidden = !c.carry;
        if (c.carry) {
          const load = 'Несёт ' + c.carry.amount + ' ' + C.cargoLabel(state, c.carry.key) + '.';
          if (cargo.textContent !== load) cargo.textContent = load;
        }
        work.hidden = c.dead || !!casualty || !!state.result;
        gear.hidden = c.dead || !!casualty || !!state.result;
        destination.hidden = c.dead || !!casualty || !!trip || routeEnd() === undefined;
        bed.hidden = c.dead || C.assignedBed(state, c.id) === undefined;
        const kit = C.weaponKind(c) === 'sling' ?
          kitLabel(c) + ' · точки на карте показывают свободную линию броска' : kitLabel(c) || 'Нет надетого снаряжения';
        if (gear.lastElementChild.textContent !== kit) gear.lastElementChild.textContent = kit;
        follow.hidden = c.dead || C.away(state, c);
        refresh();
        refreshSkills();
      };
      body.append(stats);
      const contacts = state.colonists.filter(other => other !== c).sort((a, b) => C.bond(state, c, b) - C.bond(state, c, a));
      if (contacts.length) {
        section('Отношения');
        const list = el('div', undefined, 'relations');
        for (const other of contacts) {
          const row = action(other.name, ' ', () => focusPerson(other.id, true));
          bonds.push({ other, row });
          list.append(row);
        }
        put(list);
      }
      const refreshSkills = personSkills(c);
      updatePanel();
    } else if (panel === 'trails') {
      paintTrails();
    } else if (panel === 'route') {
      paintRoute();
    } else if (panel === 'journal') {
      paintJournal();
    } else if (panel === 'perk') {
      const { offer, person: c } = levelUp;
      title('Новый уровень');
      const header = el('div', undefined, 'perk-hero');
      const character = el('div', undefined, 'perk-character');
      const skill = el('span', undefined, 'perk-skill');
      const work = C.workTypes[offer.job];
      skill.append(trailIcon(work.icon), el('span', work.name + ' · уровень ' + offer.level));
      character.append(el('strong', c.name), skill);
      header.append(portraitFor(c), character);
      if (state.offers.length > 1) header.append(el('span', 'В очереди · ' + state.offers.length, 'perk-pending'));
      const redraw = $('perk-redraw');
      redraw.disabled = !!offer.redrawn;
      redraw.textContent = offer.redrawn ? 'Карты обновлены' : 'Обновить · 1';
      redraw.onclick = () => {
        if (net?.playing) {
          redraw.disabled = true;
          net.command('redraw', [null, JSON.stringify(offer)], ok => {
            if (ok) audio?.cue('perk');
            if (levelUp?.offer === offer) paintSheet();
          });
          return;
        }
        if (saveConflict || !levelUp || levelUp.confirmation || !C.redraw(state, offer)) return;
        audio?.cue('perk');
        save();
        if (!saveConflict) paintSheet();
      };
      const options = el('div', undefined, 'perk-options');
      for (const [slot, id] of offer.cards.entries()) {
        const perk = C.perks.find(p => p.id === id);
        const rank = 1 + c.perks.filter(key => key === id).length;
        const card = perkCard(perk, rank, c, () => {
          if (options.dataset.picking) return;
          if (net?.playing) {
            options.dataset.picking = 'true';
            net.command('pick', [id, JSON.stringify(offer)], ok => {
              if (!ok) { delete options.dataset.picking; return; }
              audio?.cue('perkChoose');
              if (levelUp?.offer === offer) {
                if (state.offers.length) showLevelUp();
                else close();
              }
            });
            return;
          }
          if (!C.pick(state, id, offer)) return;
          options.dataset.picking = 'true';
          card.dataset.picked = 'true';
          for (const choice of options.children) choice.disabled = true;
          redraw.disabled = true;
          audio?.cue('perkChoose');
          save(); hud();
          if (!levelUp || saveConflict) return;
          const finishChoice = () => {
            if (state.offers.length) showLevelUp();
            else {
              close();
              if (!C.away(state,c)) showWorldEffect({ pos:c.pos, kind:'learned', perk:id,
                label:perk.name.split(' · ')[0], linked:!!C.perkLink(c,id)?.active }, performance.now()*C.gameTimeScale);
            }
          };
          if (reduceMotion.matches) finishChoice();
          else levelUp.confirmation = setTimeout(finishChoice, 390);
        }, slot + 1);
        options.append(card);
      }
      put(header, el('p', 'Выберите одну способность', 'perk-instruction'), options);
      if (sheet.open) $('sheet-title').focus({ preventScroll: true });
    } else if (panel === 'event') {
      const resolve = choice => {
        if (net?.playing) return net.command('chooseEvent', [choice, state.event], ok => {
          if (ok) nextInterrupt();
          else if (state.event) paintSheet();
        });
        if (C.chooseEvent(state, choice)) { save(); hud(); nextInterrupt(); }
      };
      if (state.event === 'journey') {
        const { info, guide, returnTicks, choices } = C.describeJourney(state);
        title(info.name);
        const guideChip = el('div', undefined, 'participant');
        guideChip.append(portraitFor(guide), el('b', guide.name));
        const row = el('div', undefined, 'route-summary');
        row.append(guideChip, el('span', 'Возвращение через ' + tripHours(returnTicks)));
        put(row);
        description(info.scene);
        choices.forEach((choice, i) => {
          const risk = choice.odds ? ' · ' + Math.round(choice.odds * 100) + '% риск потери ' + choice.injury + ' здоровья' : '';
          put(action(choice.name, T.supplies(choice.stock) + risk, () => resolve(i), i === 0 ? 'primary' : ''));
        });
      } else if (state.event === 'story') {
        const story = C.describeStory(state);
        title(story.title);
        const participants = el('div', undefined, 'participants');
        for (const person of [story.first, story.second]) {
          const chip = el('div', undefined, 'participant');
          chip.append(portraitFor(person), el('b', person.name));
          participants.append(chip);
        }
        put(participants);
        description(story.text);
        story.options.forEach((option, i) => put(action(option, story.effects[i], () => resolve(i),
          i === 0 ? 'primary' : '', i === 0 && !story.affordable)));
      } else {
        const incident = C.describeIncident(state);
        title(incident.title);
        if (incident.people?.length) {
          const participants = el('div', undefined, 'participants');
          for (const person of incident.people) {
            const chip = el('div', undefined, 'participant');
            chip.append(portraitFor(person), el('b', person.name));
            participants.append(chip);
          }
          put(participants);
        }
        description(incident.text);
        incident.options.forEach(({ name, detail, disabled }, i) => {
          put(action(name, detail, () => resolve(i), i === 0 ? 'primary' : '', disabled));
        });
      }
    } else if (panel === 'legacy') {
      title('Наследие');
      description('Угли · ' + meta.embers + '   /   Экспедиции · ' + meta.runs + '   /   Победы · ' + meta.wins +
        ((meta.rescues ?? 0) > 0 ? '   /   Эвакуации · ' + meta.rescues : ''));
      for (const item of C.unlocks) {
        const owned = meta.unlocked.includes(item.id);
        put(action(item.name, item.type + ' · ' + (owned ? 'Открыто' : plural(item.cost, ['уголь', 'угля', 'углей'])) + ' · ' + item.text,
          () => { C.unlock(meta, item.id); save(); paintSheet(); }, owned ? 'chosen' : '', owned || meta.embers < item.cost || !state.result));
      }
      put(action('Архив экспедиций', '', () => open('archive')));
      if (state.result) put(action('Подготовить экспедицию', '', () => openNewExpedition(), 'primary'));
      else description('Наследие можно открыть после завершения экспедиции.');
    } else if (panel === 'result') {
      title(state.result.ending === 'rescue' ? 'Помощь пришла' : state.result.ending === 'settled' ? 'Долина стала домом' :
        state.result.ending === 'station' ? 'Дорога через долину открыта' :
        state.result.won ? 'Лагерь выстоял' : 'Экспедиция завершена');
      description('Дней пережито · ' + state.result.survived + '. Углей получено · ' + state.result.embers + '.');
      const actions = el('div', undefined, 'settings-options');
      actions.append(action('Осмотреть карту', '', close, 'primary'), action('Прочитать летопись', '', () => open('journal')));
      put(actions);
      const survivors = C.living(state).map(c => c.name);
      const fallen = state.colonists.filter(c => c.dead);
      if (survivors.length) description('Выжили · ' + survivors.join(', '));
      if (fallen.length) {
        section('Погибли в долине');
        for (const person of fallen) put(action(person.name, deathDetails(C.settlerDeath(state, person)), () => inspectFallen(person)));
      }
      if (state.trails.completed.length) description('Осмотрено мест · ' + state.trails.completed.length);
      put(action('Наследие', 'Потратить угли на новые возможности', () => open('legacy')),
        action('Подготовить экспедицию', '', () => openNewExpedition()));
    } else if (panel === 'new') {
      paintNew();
    } else if (panel === 'archive') {
      paintArchive();
    } else if (panel === 'report') {
      paintReport();
    }
  }
  document.querySelectorAll('i[data-icon]').forEach(i => A.icon(i, i.dataset.icon));
  function toggleAutoColony() {
    if (net?.playing) return;
    if (saveConflict || !C.setAutoColony(state, !state.autoColony, true)) return;
    state.pause = !state.autoColony;
    close();
    hud();
    save();
  }
  $('auto-colony').onclick = toggleAutoColony;
  function toggleTime() {
    if (net?.playing) return net.controlsTime ? net.command('clock', [!state.pause, state.speed]) : message('Временем управляет ведущий');
    if (state.result || saveConflict) return;
    state.pause = !state.pause;
    if (!state.pause && healthAlerts.length) updateHealthAlerts();
    hud(); save();
  }
  function setSpeed(speed, resume = false) {
    if (net?.playing) return net.controlsTime ? net.command('clock', [resume ? false : state.pause, speed]) : message('Временем управляет ведущий');
    if (saveConflict || !C.setSpeed(state, speed)) return;
    if (resume) {
      state.pause = false;
      if (healthAlerts.length) updateHealthAlerts();
    }
    hud(); save();
  }
  function centerCamp() { view.follow = null; recenter(C.campPosition(state), true); }
  $('play').onclick = toggleTime;
  $('speed').onclick = () => setSpeed(speedOptions[(speedOptions.indexOf(state.speed) + 1) % speedOptions.length]);
  $('result-summary').onclick = () => togglePanel('result');
  $('center').onclick = centerCamp;
  const beautyPanel = $('beauty-panel');
  const beautyButton = $('show-beauty');
  const beautySteps = A.beautyBands.map(band => {
    const step = el('span', band.range);
    step.title = band.label;
    step.style.setProperty('--swatch', 'rgb(' + band.rgb.join(',') + ')');
    $('beauty-scale').append(step);
    return step;
  });
  const moodPerHour = mood => (mood > 0 ? '+' : '') + Number((mood * 2).toFixed(2)).toLocaleString('ru');
  function currentSurvey() {
    if (!beautyCache || beautyCache.tick !== state.tick || beautyCache.world !== state) {
      beautyCache = { world:state, tick:state.tick, survey:C.beautySurvey(state) };
    }
    return beautyCache;
  }
  function overlayFocus(legend) {
    const pointer = contextPointer && !pointers.size && !middlePan && !selectionBox;
    const size = A.T * view.scale;
    const screenX = cell => view.x+(cell%C.W+.5)*size;
    const screenY = cell => view.y+(Math.floor(cell/C.W)+.5)*size;
    if (overlayPin != null && (screenX(overlayPin) < 0 || screenX(overlayPin) >= view.width ||
        screenY(overlayPin) < 0 || screenY(overlayPin) >= view.height)) overlayPin = null;
    const pos = sheet.open ? (panel === 'tile' ? surfaceFocus ?? target : null) :
      pointer ? mapCell(point({ clientX:contextPointer.x, clientY:contextPointer.y })) :
      overlayPin ?? mapCell({ x:view.width/2, y:view.height/2 });
    const quiet = sheet.open || placing || moveTargeting || !mapActions.hidden || !tip.hidden || !palette.hidden;
    legend.hidden = !!quiet;
    if (!quiet) {
      const covered = pos != null && screenX(pos) < 310 + size && screenY(pos) < Math.min(view.height*.44,235 + size);
      legend.classList.toggle('opposite', covered);
    }
    return pos;
  }
  function beautyOverlay() {
    if (!beautyVisible() || levelUp || sheet.open && modalPanels.has(panel)) {
      beautyPanel.hidden = true;
      return null;
    }
    const cache = currentSurvey(), pos = overlayFocus(beautyPanel);
    if (cache.pos !== pos || cache.pinned !== (overlayPin === pos)) {
      cache.pos = pos;
      cache.pinned = overlayPin === pos;
      const reading = cache.reading = pos == null ? null : cache.survey.read(pos,true);
      const band = reading && A.beautyBand(reading.score);
      const room = cache.room = reading && C.roomReport(state,pos);
      const caption = $('beauty-room');
      caption.hidden = !room || !!room.partial;
      if (!caption.hidden) caption.textContent = room.roles.join(' · ') + ' · ' + room.label + ' · Чистота ' + room.cleanliness + '%';
      $('beauty-score').textContent = reading ? signedValue(reading.score) : '—';
      $('beauty-rank').textContent = band ? band.label : 'Нет обзора';
      $('beauty-effect').textContent = reading ?
        (reading.partial ? 'Неполный обзор · Оценка видимой части' : 'Настроение ' + moodPerHour(reading.mood) + ' за час') :
        'Выберите видимую клетку';
      $('beauty-hint').textContent = cache.pinned && pos != null ?
        'Ещё раз по клетке для осмотра' : 'Цифры на карте показывают вклад клеток';
      beautySteps.forEach((step,i) => step.classList.toggle('active', A.beautyBands[i] === band));
    }
    return cache;
  }
  const airButton = $('show-temperature'), airPanel = $('temperature-panel');
  const airSteps = A.temperatureBands.map(band => {
    const step = el('span', band.range);
    step.style.setProperty('--swatch', 'rgb(' + band.rgb.join(',') + ')');
    $('air-scale').append(step);
    return step;
  });
  function temperatureOverlay() {
    if (!showTemperature || beautyVisible() || levelUp || sheet.open && modalPanels.has(panel)) {
      airPanel.hidden = true;
      return null;
    }
    const pos = overlayFocus(airPanel), sight = C.vision(state);
    if (airCache?.tick !== state.tick || airCache.world !== state || airCache.sight !== sight || airCache.roofs !== state.roofs) {
      airCache = { world: state, tick: state.tick, sight, roofs: state.roofs, survey: C.temperatureSurvey(state) };
    }
    const cache = airCache, air = cache.survey;
    if (cache.pos !== pos || cache.pinned !== (overlayPin === pos)) {
      cache.pos = pos;
      cache.pinned = overlayPin === pos;
      const visible = pos != null && (!sight || sight.visible[pos]);
      const value = cache.value = visible ? air.read(pos) : null;
      const room = visible && air.roomAt(pos);
      const band = visible && A.temperatureBand(value);
      $('air-reading').textContent = visible ? degrees(value) + ' · ' + band.label : 'Нет обзора';
      $('air-outdoor').textContent = 'Улица ' + degrees(air.outdoor);
      $('air-effect').textContent = !visible ? 'Выберите видимую клетку' :
        !air.covered[pos] ? 'Под открытым небом' : !room ? 'Под навесом' :
        room.gaps ? 'В крыше есть проём' : room.draft ? 'Сквозняк · Закройте дверь' :
        room.fireplaces.some(cell=>C.isLit(state.tiles[cell])) ? 'Топят дровами' :
        air.ventilating(room) ? 'Идёт проветривание' :
        room.vents.size && value > 30 ? 'Проветривание · у наружной двери' : 'Закрытая комната';
      $('air-hint').textContent = cache.pinned && visible ? 'Ещё раз по клетке для осмотра' : 'Коснитесь клетки, чтобы узнать температуру';
      airSteps.forEach((step,i) => step.classList.toggle('active', A.temperatureBands[i] === band));
    }
    return cache;
  }
  function refreshSurveyButtons() {
    const beauty = beautyVisible(), air = showTemperature && !beauty;
    airButton.setAttribute('aria-pressed', air);
    airButton.setAttribute('aria-label', air ? 'Скрыть температуру' : 'Показать температуру');
    if (!air) airPanel.hidden = true;
    const label = beauty ? 'Скрыть красоту' : 'Показать красоту';
    beautyButton.setAttribute('aria-pressed', beauty);
    beautyButton.setAttribute('aria-label', label);
    beautyButton.title = label + ' (F) · Удерживайте Alt для просмотра';
    if (!beauty) beautyPanel.hidden = true;
    if (panel === 'tile') updatePanel?.();
  }
  function endBeautyPreview() {
    if (!heldAltKeys.size) return;
    heldAltKeys.clear();
    refreshSurveyButtons();
  }
  airButton.onclick = () => {
    if (showRoofs) $('show-roofs').click();
    showTemperature = !showTemperature || beautyVisible();
    heldAltKeys.clear();
    showBeauty = false;
    if (teaching() && guide.current==='temperature' && showTemperature) save();
    airCache = overlayPin = null;
    refreshSurveyButtons();
  };
  beautyButton.onclick = () => {
    showBeauty = !beautyVisible();
    heldAltKeys.clear();
    showTemperature = false;
    overlayPin = beautyCache = null;
    refreshSurveyButtons();
  };
  $('show-roofs').onclick = () => {
    if (showTemperature) {
      showTemperature = false;
      overlayPin = null;
      refreshSurveyButtons();
    }
    showRoofs = !showRoofs;
    if (panel === 'visitor') updatePanel?.();
    const label = showRoofs ? 'Скрыть крыши' : 'Показать крыши';
    $('show-roofs').setAttribute('aria-pressed', showRoofs);
    $('show-roofs').setAttribute('aria-label', label);
    $('show-roofs').title = label + ' (V)';
  };
  $('show-stockpiles').onclick = () => {
    showStockpiles = !showStockpiles;
    const button = $('show-stockpiles');
    const label = showStockpiles ? 'Скрыть складские зоны' : 'Показать складские зоны';
    button.setAttribute('aria-pressed', showStockpiles);
    button.setAttribute('aria-label', label);
    button.title = label + ' (Z)';
  };
  $('immersive').onclick = () => {
    const hidden = game.classList.toggle('immersive');
    $('immersive').setAttribute('aria-label', hidden ? 'Показать интерфейс' : 'Скрыть интерфейс');
    $('immersive').setAttribute('aria-pressed', hidden);
    A.icon($('immersive').firstElementChild, hidden ? 'collapse' : 'expand');
  };
  $('menu').onclick = () => open('menu');
  $('perk-queue').onclick = () => {
    if (panel === 'perk') close();
    else showLevelUp();
  };
  $('perk-defer').onclick = close;
  $('mission').onclick = () => open(state.result ? 'result' : 'mission');
  $('arrival').onclick = () => open('arrival');
  $('materials').onclick = () => open('materials');
  $('food-supplies').onclick = () => open('materials');
  $('medical-supplies').onclick = () => panel === 'triage' ? close() : open('triage');
  $('health-alert').onclick = () => {
    if (healthAlerts.length === 1) focusPerson(healthAlerts[0].id, true);
    else if (healthAlerts.length) open('triage');
  };
  $('notice').onclick = () => { journalResident = null; journalFilter = 'all'; open('journal'); };
  $('threat-alert').onclick = () => {
    if (panel === 'threat') close();
    else if (C.threatStatus(state)) open('threat');
    else if (state.threats.report) openThreatReport();
  };
  $('close').onclick = close;
  sheet.addEventListener('cancel', e => { e.preventDefault(); if (!guarded()) close(); });
  function backOut() {
    if (guarded()) return true;
    if (!mapActions.hidden) closeMapActions();
    else if (sheet.open) close();
    else if (!palette.hidden) { setCatalog(false); selectTab(); }
    else if (placing || moveTargeting) stopPlacement();
    else if (showBeauty) beautyButton.click();
    else if (showTemperature) airButton.click();
    else if (objectSelection || target !== null || selected !== null || view.follow !== null) {
      objectSelection = null;
      target = selected = view.follow = null;
      selectedGroup.clear();
      hud();
    } else return false;
    return true;
  }
  function selectedSettlers() {
    return target === null && (!sheet.open || panel === 'person') ? C.campCrew(state).filter(c => isSelected(c.id)) : [];
  }
  function cycleSettler(step) {
    const people = C.campCrew(state);
    if (!people.length) return;
    const index = people.findIndex(c => c.id === selected);
    const next = index < 0 ? (step > 0 ? 0 : people.length - 1) : (index + step + people.length) % people.length;
    focusPerson(people[next].id, true);
  }
  let formationCache, moveHover = null;
  function formationPreview() {
    if (selectedGroup.size < 2 || !moveHover || placing || sheet.open || selectionBox || middlePan ||
        !mapActions.hidden || pointers.size || moveTargeting && moveTargeting !== 'move') return null;
    const pos = mapCell(point(moveHover));
    if (pos === null) return null;
    const append = heldCameraKeys.has('ShiftLeft') || heldCameraKeys.has('ShiftRight');
    const ids = [...selectedGroup];
    const key = [state.tick, pos, append, ...ids].join('/');
    if (formationCache?.key !== key) {
      const plan = C.planMoveGroup(state, ids, pos, append);
      formationCache = { key, plan: plan.map(({person, end}) => ({ id:person.id, end })) };
    }
    return formationCache.plan;
  }
  function moveSelected(pos, append = false) {
    const people = selectedSettlers();
    if (people.length && people.every(c => C.crisis(c.task))) { message('Во время нервного срыва приказы недоступны.'); return false; }
    const ids = people.map(person => person.id);
    const moved = C.orderMoveGroup(state, ids, pos, append);
    if (!moved) { message('Сюда пока нет прохода.', moveTargeting); return false; }
    // The target picker hides the phone roster while its cancel button is
    // active. Once the move is accepted the picker has finished.
    if (moveTargeting === 'move') message('');
    if (net?.playing && state.pause) message('Приказ отправлен. Движение начнётся, когда хозяин снимет паузу.');
    if (!net?.playing && moved < ids.length) message('Смогут дойти · ' + moved + ' из ' + ids.length);
    formationCache = moveHover = null;
    moveTargeting = null;
    close(); save();
    return true;
  }
  function startTacticalOrder(person) {
    if (moveTargeting === 'tactic') { stopPlacement(); return; }
    if (!person || placing || moveTargeting) return;
    const status = C.tacticalStatus(state, person);
    if (!status?.available) { message('Проверьте снаряжение, силы и работу «Бой».'); return; }
    if (status.remaining || (status.busy && status.role === 'tank')) { message('Приказ ещё восстанавливается.'); return; }
    moveTargeting = 'tactic';
    tactician = person.id;
    close();
    message(C.tactics[status.role].hint, true);
  }
  const fieldVerbs = {
    wood: ['Срубить дерево', 'axe'], forage: ['Собрать ягоды', 'berries'], clearPlants: ['Расчистить с корнем', 'axe'],
    fish: ['Ловить рыбу', 'fish'], farm: ['Собрать урожай', 'food'], sow: ['Засеять клетку', 'food'],
    herbs: ['Собрать лечебные травы', 'meds'], gather: ['Собрать дикие травы', 'meds'], salvage: ['Осмотреть стоянку', 'work'],
    millSalvage: ['Разобрать старую мельницу', 'hammer'], springGather: ['Собрать припасы у родника', 'food'],
    mine: ['Добыть камень', 'stone'], mineRock: ['Добыть камень', 'stone'], mineCopper: ['Добыть медь', 'stone'], mineIron: ['Добыть железо', 'stone']
  };
  const buildVerbs = {
    hearth:'Сложить каменный очаг', stove:'Поставить жаровню',
    latrine:'Построить уборную', privacyScreen:'Поставить ширму', washstand:'Поставить умывальник', bathroom:'Установить санузел',
    roof:'Построить крышу', removeRoof:'Снять крышу', floor:'Настелить пол', removeFloor:'Разобрать пол',
    stoneFloor:'Уложить каменный пол', tileFloor:'Уложить плитку', wall:'Построить стену', stoneWall:'Построить каменную стену',
    ironWall:'Построить железную стену', blockWall:'Построить стену из блоков', door:'Установить дверь',
    fence:'Поставить забор', fenceGate:'Установить калитку', barricade:'Построить баррикаду',
    platform:'Построить платформу', bed:'Поставить кровать', hospitalBed:'Поставить больничную кровать',
    table:'Поставить стол', bench:'Поставить скамью', sleepSpot:'Устроить спальное место', field:'Разбить поле',
    hut:'Построить хижину', grave:'Выкопать могилу', repair:'Починить мостки', mend:'Починить крышу', dismantle:'Разобрать постройку'
  };
  function closeMapActions() {
    if (mapActions.hidden) return;
    mapActions.hidden = true;
    mapActions.replaceChildren();
  }
  function ordersAt(pos) {
    const orders = [];
    const tile = state.tiles[pos];
    if (!tile || state.result) return orders;
    const selectedPeople = selectedSettlers();
    const crew = selectedPeople.filter(person => !person.casualty && !C.crisis(person.task) && !C.journeyOf(state, person));
    if (!crew.length && selectedPeople.some(person => C.crisis(person.task))) {
      const person = selectedPeople.find(c => C.crisis(c.task));
      return [{label:'Нервный срыв · ' + person.name,icon:'work',hint:'Приказы недоступны до окончания срыва'},
        {label:'Карточка · ' + person.name,icon:'work',run:()=>focusPerson(person.id,false)}];
    }
    const ids = crew.map(person => person.id);
    const move = () => moveSelected(pos);
    const sight = C.vision(state);
    if (sight && !sight.visible[pos]) return ids.length ? [{ label: 'Идти сюда', icon: 'compass', run: move, quick:true }] : [];
    const add = (label, icon, run, hint) => orders.push({ label, icon, run, hint });
    const change = (label, icon, apply, hint) => add(label, icon, () => {
      if (!apply()) { message('Этот приказ сейчас недоступен.'); return; }
      close(); hud(); save();
    }, hint);
    const construct = (cell,type) => {
      const label = buildVerbs[type] ?? 'Построить «' + C.project(type).name + '»';
      add(label,'hammer',() => {
        const accepted = C.orderConstruction(state,ids,cell,type);
        save(); hud();
        if (accepted) close();
        else message('Не удалось начать стройку. Проверьте путь и материалы.');
      });
    };
    const spoor=C.huntSigns(state).find(m=>m.pos===pos);
    const search=state.huntSearches?.find(m=>m.pos===pos);
    if (search) change('Отозвать охотника · '+C.species[search.kind].name,'hunt',()=>C.trackGame(state,search.animal,null));
    else if (spoor && C.distance(pos,C.campPosition(state))>C.campHuntRange(state))
      add('Выследить · '+C.species[spoor.kind].name,'hunt',null,'Слишком далеко · предел '+C.campHuntRange(state)+' кл.');
    else if (spoor) change('Выследить · '+C.species[spoor.kind].name,'hunt',()=>C.trackGame(state,spoor.animal,spoor.tick),trailInfo(spoor));
    const anchor = C.buildingAnchor(state, pos), object = state.tiles[anchor];
    const inspect = () => { target = anchor; open('tile', null, pos); };
    const carry = (label, icon, order, hint) => {
      const {worker,reason} = C.carryPlan(state,order,selectedPeople.map(c => c.id));
      if (!worker) add(label,icon,null,reason);
      else change(label,icon,() => command({kind:'carry',person:worker.id,...order}),worker.name + ' · ' + hint);
    };
    const attack = (actor, targetType, name, group) => {
      if (!ids.length) return;
      const key = targetType === 'person' ? C.personFocus(actor.id) : actor.id;
      const candidates = crew.filter(c => c !== actor);
      if (!candidates.length) return;
      const fighters = candidates.filter(c => C.canPursue(state,c));
      if (!fighters.length) {
        const why = 'Поселенец занят переносом человека';
        add('Атаковать · ' + name, 'hunt', null, why);
        return;
      }
      const engaged = fighters.filter(c => c.task?.job === 'engage' && c.combatFocus === key);
      if (engaged.length) change('Прекратить атаку · ' + name, 'close',
        () => command({ kind:'stopAttack', people:engaged.map(c => c.id) }));
      if (fighters.length === engaged.length) return;
      const hint = group && group !== state ? group.name + ' · отношения −' +
        Math.min(C.attackReputation, (group.reputation ?? 0) + 100) : targetType === 'person' ? (group === state ? 'Свой поселенец' : 'Путник') : '';
      change('Атаковать · ' + name, 'hunt', () => command({ kind:'attack', targetType, target:actor.id,
        people:fighters.map(c => c.id) }), hint);
    };
    const visitors = visitorsAt(pos);
    for (const { person, group, raider, prisoner } of visitors) {
      if (prisoner || !raider && group && group !== state && person.casualty) {
        carry('Захватить · ' + person.name,'work',{job:'capture',target:person.id},
          prisoner ? 'Отнести на койку для пленников' : 'Отнести на койку для пленников · отношения −' + Math.min(C.attackReputation,(group.reputation ?? 0)+100));
      }
      if (!raider) attack(person, 'person', person.name, group);
      add('Карточка · ' + person.name, 'work', () => inspectVisitor(person.id));
    }
    const people = settlersAt(pos);
    const animals = animalsAt(pos);
    for (const animal of animals) {
      const raider = visitors.find(entry => entry.raider === animal);
      const faction = C.domesticated(animal) ? animal.handler : animal.faction;
      const owner = state.valley?.groups.find(group => group.id === faction);
      attack(animal, 'animal', raider?.person.name ?? C.animalName(animal), owner);
      if (C.attackableHostile(animal)) {
        for (const person of crew) {
          const role = C.equipment[person.gear]?.role;
          if (role && role !== 'heal' && C.tacticalTargets(state, person).includes(animal)) {
            const label = role === 'tank' ? 'Вызов' : person.combatFocus === animal.id ? 'Снять цель' : 'Сосредоточить атаку';
            change(label + ' · ' + person.name, 'shield', () => C.orderTactic(state, person.id, animal.id));
          }
        }
      }
      if (animal.order && (animal.handler ?? -1) === -1) change('Снять задание · ' + C.animalName(animal), 'close', () => C.orderAnimal(state, animal.id, null));
      else if (!animal.order && !animal.threat && animal.kind !== 'wolf' && !C.domesticated(animal)) {
        if (!C.animalRestriction(state, animal, 'hunt')) change('Охотиться · ' + C.animalName(animal), 'hunt', () => C.orderAnimal(state, animal.id, 'hunt'));
        const keeper = crew.find(c=>C.workPriority(c,'tame') && !c.casualty);
        for (const [mode,name] of [['tame','Приручить'],['watch','Приглядеться издали'],['offer','Оставить корм']]) {
          if (!C.animalRestriction(state,animal,mode)) change(name+' · '+C.animalName(animal),'food',
            ()=>C.orderAnimal(state,animal.id,mode,keeper?.id),keeper?.name ?? 'Свободный пастух');
        }
      }
      if (C.domesticated(animal) && !owner) for (const c of crew) {
        if (!(animal.trust?.[c.id] >= 60)) continue;
        if (state.weather === 'storm' && C.shelterPlan(state,animal,c.id)?.task) {
          change('Отвести под крышу · '+c.name,'goat',()=>C.orderAnimal(state,animal.id,'shelter',c.id));
        }
        if (animal.pen === undefined) change('Позвать · '+c.name,'goat',()=>C.orderAnimal(state,animal.id,'call',c.id));
      }
      if (ids.length && animal.threat && C.activeAnimals(state).includes(animal)) {
        add('Сведения об угрозе', 'danger', () => open('threat'));
      } else if (ids.length && animal.den && state.outposts[animal.den]) {
        add('Логово и дозор', 'hunt', () => inspectDen(animal.den));
      }
      if (ids.length && animal.pen !== undefined && !owner && C.domesticated(animal)) add('Открыть загон', 'food', () => {
        target = animal.pen;
        recenter(target);
        open('tile');
      });
      if (ids.length || !orders.length) add('Осмотреть · ' + C.animalName(animal), 'work', () => inspectAnimal(animal));
    }
    for (const person of people) {
      if (person.casualty) carry('Перенести · ' + person.name,'meds',{job:'rescue',target:person.id},
        'В укрытие или оказать помощь на месте');
      else if (person.sick && ids.length) {
        const plan = C.medicalPlan(state,person.id,ids);
        const label = 'Лечить лекарством · ' + person.name;
        if (plan.reason) add(label,'meds',null,plan.reason);
        else change(label,'meds',()=>command({kind:'treat',person:plan.worker.id,target:person.id}),treatmentLabel(plan));
      }
      attack(person, 'person', person.name, state);
      if (ids.includes(person.id) && person.task?.job === 'engage') {
        change('Прекратить атаку · ' + person.name, 'close', () => command({ kind:'stopAttack', people:[person.id] }));
      }
      if (person.casualty) change((person.casualty.urgent ? 'Снять приоритет спасения · ' : 'Спасти в первую очередь · ') + person.name,
        'meds', () => C.prioritizeRescue(state, person.id));
      for (const healer of crew) if (C.weaponKind(healer) === 'staff' && C.tacticalTargets(state, healer).includes(person)) {
        change('Лечить · ' + person.name, 'meds', () => C.orderTactic(state, healer.id, person.id));
      }
      if (ids.length || !person.casualty) add('Карточка · ' + person.name, 'work', () => focusPerson(person.id, false));
    }
    for (const { job } of selectedPeople.length && !ids.length ? [] : C.fieldCommands(state, pos, ids)) {
      const [label, icon] = fieldVerbs[job] ?? [C.gathering[job].name, 'work'];
      change(label, icon, () => C.orderFieldWork(state, ids, pos, job));
    }
    const own = (C.ownerOf(state, anchor) ?? -1) === -1;
    const reason = C.reinstallReason(state,anchor);
    if (reason !== null && !state.reinstalls?.[anchor]) {
      add('Перенести','work',reason ? null : () => { target = anchor; startReinstall(); },reason);
    }
    if (own && ids.length && !object.order) {
      if (C.regularBed(object)) {
        const owner = C.bedOwner(state, anchor);
        if (crew.length === 1 && crew[0] !== owner) change('Закрепить место · ' + crew[0].name, 'moon', () => C.setBedOwner(state,anchor,crew[0].id));
        if (owner) change('Сделать общим', 'moon', () => C.setBedOwner(state,anchor,null));
        add('Назначить спальное место', 'work', () => { target = anchor; open('bedOwners'); });
      }
      if (object.type === 'smelter') {
        if (object.smelt) change('Отменить плавку', 'close', () => C.setSmelt(state,anchor,null));
        else for (const [metal, recipe] of Object.entries(C.recipes)) change(recipe.name, 'hammer', () => C.setSmelt(state,anchor,metal));
      }
      if (object.type === 'stonecutter') change(object.cutNow ? 'Снять заказ' : 'Вырезать партию блоков', 'hammer', () => C.setCut(state,anchor,!object.cutNow));
      if (object.type === 'researchBench') add('Исследования', 'work', () => openResearch());
      if (object.type === 'pen') add('Домашние животные', 'food', () => open('livestock'));
      if (object.type === 'gearBench') add('Снаряжение поселенцев', 'work', () => openGear(crew[0].id));
      if (object.type === 'kitchen') for (const [id, policy] of Object.entries(C.mealPolicies)) {
        if ((object.mealPolicy ?? 'daily') !== id) change('Запас блюд · ' + policy.name, 'food', () => C.setMealPolicy(state,anchor,id));
      }
      const device = C.deviceStatus(state, anchor);
      if (device?.editable) {
        change(device.enabled ? 'Выключить' : 'Включить', 'thermometer', () => command({kind:'thermostat', pos:anchor, enabled:!device.enabled}));
        add('Настроить температуру', 'thermometer', inspect);
      }
      const upgrade = object.type === 'sleepSpot' ? 'bed' : object.type === 'fence' ? 'fenceGate' : C.walls.includes(object.type) ? 'door' : null;
      if (upgrade && C.canPlace(state,anchor,upgrade)) add('Поставить · ' + C.builds[upgrade].name, 'hammer', () => queueBuild(anchor,upgrade));
    }
    if (ids.length && C.ownsGrime(state,pos)) {
      change('Убрать грязь', 'work', () => C.orderFieldWork(state,ids,pos,'clean'));
    }
    const repair = { wreck: 'repair', damagedHut: 'mend' }[object.type];
    if (repair && C.canPlace(state, anchor, repair)) {
      if (ids.length) construct(anchor,repair);
      else change(buildVerbs[repair], 'hammer', () => C.setOrder(state, anchor, repair));
    }
    if (own && C.entrances.includes(object.type) && C.blueprint(object) !== 'dismantle') {
      change(object.doorHold ? 'Разрешить двери закрываться' : 'Держать дверь открытой', 'work', () => C.setDoorHold(state, anchor, !object.doorHold));
    }
    const layers = C.layerOrders(state, pos);
    const reinstall = object.reinstallFrom ?? (state.reinstalls?.[anchor] ? anchor : undefined);
    if (own && reinstall !== undefined) {
      change('Отменить перенос', 'close', () => C.cancelReinstall(state, reinstall));
    } else if (own && (object.order || tile.order || layers.length)) {
      if (C.blueprint(object)) {
        if (ids.length && C.project(object.order)) construct(anchor,object.order);
        else if (!selectedPeople.length) change(object.urgent ? 'Снять срочность' : 'Сделать срочным', 'hammer', () => C.prioritizeOrder(state, anchor));
        if (ids.length && C.canPlace(state,anchor,'door')) add('Заменить чертёж дверью', 'hammer', () => queueBuild(anchor,'door'));
        if (ids.length && C.canPlace(state,anchor,'fenceGate')) add('Заменить чертёж калиткой', 'hammer', () => queueBuild(anchor,'fenceGate'));
      }
      if (!ids.length || !layers.includes(tile.order) && (object.order || tile.order)) {
        change('Отменить приказ', 'close', () => C.setOrder(state, tile.order ? pos : anchor, null));
      }
    }
    if (ids.length && own) {
      const buildSite = ['tree','stump','wildHerbs','reeds','rock','boulder','copperVein','ironVein','platform'].includes(object.type) ||
        C.berryBush(object) || object.floor && ['grass','path'].includes(object.type);
      if (reinstall === undefined && (object.order ? !C.blueprint(object) && C.plantJob(object) && C.canPlace(state,anchor,'wall') : buildSite)) {
        add('Выбрать постройку', 'hammer', () => open('build',anchor));
      }
      if (C.canPlace(state,anchor,'platform')) add('Построить платформу', 'hammer', () => queueBuild(anchor,'platform'));
      const copy = buildCopySpec(anchor);
      if (copy && !C.buildRestriction(state,copy.type)) add('Построить копию', 'hammer', () => selectTool(copy.type,false,copy));
      if (C.canPlace(state,anchor,'dismantle') && !['grass','stump','path'].includes(object.type)) {
        add('Разобрать', 'hammer', () => queueBuild(anchor,'dismantle'));
      }
    }
    const fire = C.fireAt(state, pos) || C.fireAt(state, anchor);
    if (fire && ids.length) change('Потушить огонь','danger',() => C.orderFieldWork(state,ids,fire.pos,'firefight'));
    else if (fire) change(fire.urgent ? 'Снять срочность' : 'Сделать срочным', 'danger', () => C.prioritizeFire(state, fire.pos));
    if (!ids.length && state.piles.some(pile => pile.pos === pos && !C.isBody(pile.key) && !pile.urgent)) {
      change('Перенести припасы в первую очередь', 'stockpile', () => C.prioritizePile(state, pos));
    }
    for (const [items, stored] of [[state.piles,false],[state.stacks,true]]) for (const item of items) {
      if (item.pos !== pos) continue;
      if (!stored && ids.length) {
        carry('Перенести · ' + C.cargoLabel(state,item.key),'stockpile',{job:'haul',pos,key:item.key},'На склад');
      }
      if (C.isBody(item.key)) {
        const remains = C.bodyOwner(state,item.key)?.body;
        if (ids.length && remains && remains.grave === undefined) {
          if (remains.order) change('Отменить приказ', 'close', () => C.setBodyOrder(state,item.key,null));
          if (remains.order !== 'strip' && (remains.clothed || remains.gear)) change('Раздеть','work', () => C.setBodyOrder(state,item.key,'strip'));
          if (remains.order !== 'bury' && C.hasOpenGrave(state)) change('Похоронить','work', () => C.setBodyOrder(state,item.key,'bury'));
          if (!C.hasOpenGrave(state)) add('Разметить могилу','hammer', () => selectTool('grave'));
          if (!stored && !item.urgent) change('Перенести на склад','stockpile', () => C.prioritizePile(state,pos,item.key));
        }
        add('Осмотреть тело', 'work', () => inspectBody(item.key));
      } else if (ids.length) {
        add('Осмотреть · ' + C.cargoLabel(state,item.key), 'stockpile', () => {
          selectedCargo = {item,stored};
          open('cargo');
        });
      }
    }
    if (C.knownFactions(state).some(faction => faction.pos === pos || C.ownerOf(state, pos) === faction.id)) add('Открыть поселение', 'camp', () => open('factions'));
    const zone = C.zoneAt(state, pos);
    if (zone && own && (ids.length || zone.type === 'stockpile')) {
      add(zone.type === 'stockpile' ? 'Расширить склад' : 'Расширить зону', 'stockpile', () => selectTool('expandZone', false, undefined, zone));
      if (ids.length) add('Сократить зону', 'work', () => selectTool('trimZone', false, undefined, zone));
      add(zone.type === 'stockpile' ? 'Осмотреть склад' : 'Настроить посевы', 'work', inspect);
    }
    const site = state.trails.locations.find(entry => entry.pos === pos);
    if (site) add('Открыть маршрут', 'compass', () => inspectRoute(site.id));
    const den = ['wolfRun','watchDen'].find(id => state.outposts[id]?.pos === pos);
    if (den) add('Логово и дозор','hunt', () => inspectDen(den));
    if (ids.length && own && (layers.length || tile.floor || object.type in C.builds || state.roofs?.[pos] !== undefined)) {
      if (anchor !== pos && C.buildLayer(tile.order)) construct(pos,tile.order);
      for (const type of layers) {
        change('Отменить · ' + C.project(type).name,'close', () => C.cancelLayerOrder(state,pos,type));
      }
      for (const [type,label] of [['floor','Настелить пол'],['removeFloor','Снять пол'],['roof','Построить крышу'],['removeRoof','Снять крышу']]) {
        if (C.canPlace(state,pos,type) && !(type === 'roof' && C.indoorTiles(state)[pos])) {
          if (!tile.order) construct(pos,type);
          else change('В очередь · ' + label,'hammer', () => C.setOrder(state,pos,type));
        }
      }
    }
    const hasObject = C.project(object.type) || zone || tile.order || layers.length || tile.floor || C.berryBush(tile) ||
      !['grass','path'].includes(tile.type) || state.grime?.[pos] || state.piles.some(item => item.pos === pos) || C.stackAt(state,pos);
    if (ids.length && C.standable(tile,state.tiles) && !animals.some(C.activeHostile)) {
      orders.push({ label:'Идти сюда', icon:'compass', run:move, quick:!hasObject && !animals.length && !people.length && !visitors.length });
    }
    if (hasObject && own && !zone && (ids.length || !orders.length || reason !== null)) {
      add('Осмотреть', 'work', inspect);
    }
    return orders;
  }
  function runMapContext(pos, clientX, clientY) {
    closeMapActions();
    const orders = ordersAt(pos);
    if (!orders.length) return false;
    if (orders.length === 1 && orders[0].run && (orders[0].quick || !selectedSettlers().length)) { orders[0].run(); return true; }
    // A non-modal inspector sits above the map on narrow screens. Keep selection,
    // but clear the inspector before positioning the menu at the pointer.
    if (sheet.open) close();
    for (const { label, icon, run, hint } of orders) {
      const button = el('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      const text = el('span', label);
      if (hint) text.append(el('small', hint));
      button.append(trailIcon(icon), text);
      button.disabled = !run;
      button.onclick = () => { closeMapActions(); run(); };
      mapActions.append(button);
    }
    const box = game.getBoundingClientRect();
    mapActions.hidden = false;
    mapActions.style.left = Math.max(6, Math.min(clientX - box.left, box.width - mapActions.offsetWidth - 6)) + 'px';
    mapActions.style.top = Math.max(6, Math.min(clientY - box.top, box.height - mapActions.offsetHeight - 6)) + 'px';
    mapActions.querySelector('button:enabled')?.focus({ preventScroll: true });
    return true;
  }
  document.addEventListener('pointerdown', event => { if (!mapActions.contains(event.target)) closeMapActions(); }, true);
  mapActions.addEventListener('keydown', event => {
    const items = [...mapActions.querySelectorAll('button:enabled')], index = items.indexOf(document.activeElement);
    const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length,
      Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  });
  canvas.addEventListener('contextmenu', event => {
    event.preventDefault();
    if (event.pointerType === 'touch' || contextHeld && pointers.size) return;
    if (placing || moveTargeting || guarded() || (sheet.open && modalPanels.has(panel))) { backOut(); return; }
    const pos = mapCell(point(event));
    if (event.shiftKey && selectedSettlers().length) { moveSelected(pos, true); return; }
    if (!runMapContext(pos, event.clientX, event.clientY)) {
      if (selectedSettlers().length) message('Здесь нет доступного приказа.');
      else backOut();
    }
  });
  const cameraKeys = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  const shiftKey = code => code === 'ShiftLeft' || code === 'ShiftRight';
  const heldCameraKeys = new Set();
  const isEditing = target => target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'));
  function cancelOrder() {
    if (!placing && target !== null && (!sheet.open || panel === 'tile') && C.setOrder(state, target, null)) {
      save();
      if (sheet.open) paintSheet();
    } else if (panel === 'animal' && C.orderAnimal(state, selectedAnimal, null)) {
      save(); updateAnimalCard?.();
    } else if (panel === 'body' && C.setBodyOrder(state, selectedBody, null)) {
      save(); updatePanel?.();
    } else selectTool('cancel');
  }
  function togglePanel(name) { if (panel === name) close(); else open(name); }
  function deconstructSelected() {
    if (!placing && target !== null && (!sheet.open || panel === 'tile') && C.canPlace(state, target, 'dismantle')) queueBuild(target, 'dismantle');
    else selectTool('dismantle');
  }
  function zoomCentered(ratio) {
    view.follow = null;
    zoom(view.width / 2, view.height / 2, ratio);
  }
  const shortcuts = {
    Space: toggleTime, Tab: showCatalog, KeyB: buildCopy, KeyQ: () => rotatePlacement(-1), KeyE: () => rotatePlacement(1),
    KeyC: cancelOrder, KeyX: deconstructSelected, KeyH: () => selectTool('chopArea'), KeyJ: () => selectTool('berryArea'),
    KeyG: () => selectTool('mineArea'), KeyY: () => selectTool('clearArea'),
    KeyT: () => startTacticalOrder(selectedSettlers()[0]), KeyM: startReinstall, KeyL: () => togglePanel('factions'),
    KeyF: () => beautyButton.click(), KeyU: () => airButton.click(), KeyV: () => $('show-roofs').click(), KeyZ: () => $('show-stockpiles').click(), KeyO: toggleOverview,
    Comma: () => cycleSettler(-1), Period: () => cycleSettler(1),
    Home: centerCamp, PageUp: () => zoomCentered(1 / 1.25), PageDown: () => zoomCentered(1.25),
    F1: () => togglePanel('work'), F2: () => { if (!net?.playing) togglePanel('tempo'); }, F3: () => panel === 'research' ? close() : openResearch(),
    F4: () => togglePanel('livestock'), F5: () => togglePanel('wildlife'),
    F6: () => panel === 'defense' ? close() : openDefense(),
    F7: () => togglePanel('trails'), F8: toggleOverview, F9: () => togglePanel('journal'),
    F10: toggleFogOfWar, F11: () => $('immersive').click()
  };
  const reviewShortcuts = new Set(['Home', 'PageUp', 'PageDown', 'KeyF', 'KeyV', 'KeyZ', 'KeyO', 'F8', 'F9', 'F11']);
  document.addEventListener('keydown', event => {
    if (net?.visible) return;
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey) return;
    const { code } = event;
    if (event.key === 'Alt') {
      if (isEditing(event.target) || levelUp || (sheet.open && modalPanels.has(panel))) return;
      event.preventDefault();
      if (!event.repeat) {
        heldAltKeys.add(code);
        refreshSurveyButtons();
      }
      return;
    }
    if (event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat && !backOut()) open('menu');
      return;
    }
    if (sheet.open && panel === 'perk' && levelUp) {
      const match = /^(?:Digit|Numpad)([1-3])$/.exec(code);
      const step = code === 'ArrowDown' || code === 'ArrowRight' ? 1 :
        code === 'ArrowUp' || code === 'ArrowLeft' ? -1 : 0;
      if (!match && !step && code !== 'KeyR') return;
      event.preventDefault();
      if (event.repeat || levelUp.confirmation) return;
      const cards = [...body.querySelectorAll('.perk-options button')];
      if (match) cards[Number(match[1])-1]?.click();
      else if (code === 'KeyR') $('perk-redraw').click();
      else if (cards.length) {
        const i = cards.indexOf(document.activeElement);
        cards[((i < 0 && step < 0 ? 0 : i) + step + cards.length) % cards.length].focus();
      }
      return;
    }
    if (isEditing(event.target) || (sheet.open && modalPanels.has(panel))) return;
    if (code === 'ContextMenu' || (code === 'F10' && event.shiftKey)) {
      event.preventDefault();
      if (placing || moveTargeting || guarded()) return;
      if (!mapActions.hidden) { closeMapActions(); return; }
      const bounds = canvas.getBoundingClientRect();
      const { x, y } = contextPointer ?? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      const pos = mapCell(point({ clientX: x, clientY: y }));
      runMapContext(contextPointer ? pos : target ?? pos, x, y);
      return;
    }
    if (shiftKey(code)) { heldCameraKeys.add(code); return; }
    if (cameraKeys[code]) {
      event.preventDefault();
      heldCameraKeys.add(code);
      return;
    }
    if (state.result && !reviewShortcuts.has(code)) return;
    if (code === 'Space' && event.target instanceof Element && event.target.closest('button:focus-visible, a:focus-visible')) return;
    if (code === 'Tab' && (event.shiftKey || sheet.open || event.target instanceof Element && event.target.closest('button, a'))) return;
    const speed = speedOptions[Number(code.match(/^(?:Digit|Numpad)([1-3])$/)?.[1]) - 1];
    const handler = shortcuts[code];
    if (!speed && !handler) return;
    event.preventDefault();
    if (event.repeat) return;
    audio?.wake();
    if (speed) setSpeed(speed, true);
    else handler();
  });
  document.addEventListener('keyup', event => {
    heldCameraKeys.delete(event.code);
    if (heldAltKeys.delete(event.code)) refreshSurveyButtons();
  });
  function releaseMapKeys() {
    heldCameraKeys.clear();
    endBeautyPreview();
  }
  document.addEventListener('focusin', event => { if (isEditing(event.target)) releaseMapKeys(); });
  window.addEventListener('blur', releaseMapKeys);
  function panWithKeyboard(delta) {
    if (!heldCameraKeys.size || pointers.size || middlePan || (sheet.open && modalPanels.has(panel))) return;
    const directions = new Set([...heldCameraKeys].map(code => cameraKeys[code]));
    const x = Number(directions.has('left')) - Number(directions.has('right'));
    const y = Number(directions.has('up')) - Number(directions.has('down'));
    if (!x && !y) return;
    const fast = heldCameraKeys.has('ShiftLeft') || heldCameraKeys.has('ShiftRight');
    const distance = Math.min(50, delta) * (fast ? .64 : .32) / Math.hypot(x, y);
    view.follow = null;
    view.x += x * distance;
    view.y += y * distance;
    clampView();
  }
  function onBackdrop(event) {
    const bounds = sheet.getBoundingClientRect();
    return event.target === sheet &&
      (event.clientY < bounds.top || event.clientY > bounds.bottom || event.clientX < bounds.left || event.clientX > bounds.right);
  }
  let backdropPressed = false;
  sheet.addEventListener('pointerdown', e => { backdropPressed = onBackdrop(e); });
  sheet.addEventListener('pointercancel', () => { backdropPressed = false; });
  sheet.addEventListener('click', e => {
    const dismiss = backdropPressed && onBackdrop(e) && !guarded();
    backdropPressed = false;
    if (dismiss) close();
  });
  $('build-close').onclick = () => { setCatalog(false); selectTab(); };
  $('build-queue').onclick = () => open('buildQueue');
  for (const button of tabs) button.onclick = () => button.dataset.tab === 'build' ? showCatalog() : open(button.dataset.tab);
  document.addEventListener('click', () => { if (!saveConflict) audio?.wake(); }, { capture: true });
  window.addEventListener('storage', event => {
    if (event.key !== key || nativeSave || net?.playing || net?.visible) return;
    try { if (localStorage.getItem(key) !== browserSave) showSaveConflict(); } catch (_) { /* The save path handles unavailable storage. */ }
  });
  document.addEventListener('visibilitychange', () => {
    timing?.interrupt();
    if (document.hidden) {
      releaseMapKeys(); audio?.suspend();
      if (!net?.playing && !net?.visible) { state.pause = true; hud(); save(); }
    }
    last = null;
  });
  window.addEventListener('pagehide', () => { audio?.suspend(); if (!net?.visible) save(); });
  new ResizeObserver(resize).observe(canvas);
  let drawnAt = -Infinity, effects = [], workEffects = [];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ambientMotionEnabled = () => settings.ambientMotion ?? !reduceMotion.matches;
  const sheetPausesTime = () => !net?.playing && (net?.visible || sheet.open && (modalPanels.has(panel) || panel==='tutorial'));
  function playWorldSound(event, kind = event.kind) {
    if (!settings.sound || !view.scale) return;
    const x = (event.pos % C.W + .5) * A.T * view.scale + view.x;
    const y = (Math.floor(event.pos / C.W) + .5) * A.T * view.scale + view.y;
    const distance = Math.hypot((x - view.width / 2) / view.width, (y - view.height / 2) / view.height);
    audio?.playEffect(kind, Math.max(kind === 'lightning' ? .26 : 0, 1 - distance * 1.65));
  }
  function showWorldEffect(event, animationTime, batch) {
    if (ColonyCombat.isCombat(event)) {
      const effect=ColonyCombat.stage(event,animationTime,C,state,batch,reduceMotion.matches);
      // Discard the old anticipation even if the player changed game speed.
      effects=effects.filter(old=>!old.motion?.prep || old.motion.source!==effect.motion.source);
      if (effect.motion.prep) playWorldSound(event);
      else {
        effect.pendingLaunch=event.sling && !effect.motion.still;
        effect.pendingSound=true;
      }
      effects.push(effect);
      return;
    }
    if (event.kind === 'learned') {
      effects.push({ ...event, start:animationTime, duration:1800*C.gameTimeScale, stack:0 });
      return;
    }
    playWorldSound(event);
    if (event.kind === 'doorOpen' || event.kind === 'doorClose') return;
    const stack = effects.filter(item => item.pos === event.pos && item.label && animationTime - item.start < 380).length;
    effects.push({ ...event, start: animationTime, duration: event.label ? 1050 : event.kind==='lightning' ? 430 : 250, stack });
  }
  function showWorkContacts(phase, animationTime) {
    let refresh = false;
    while (workEffects.length && workEffects[0].phase <= phase) {
      const { event } = workEffects.shift();
      if (event) showWorldEffect(event, animationTime);
      else refresh = true;
    }
    if (refresh && (panel === 'tile' || panel === 'buildQueue')) updatePanel?.();
  }
  const motionBlend = () => hasAdvanced ? Math.min(1, elapsed / C.tickDuration(state)) : 1;
  const pendingWork = () => A.pendingWork(state, reduceMotion.matches ? 1 : motionBlend());
  function presentStep(events, animationTime, research) {
    if (selected !== null && !state.colonists.some(c=>c.id === selected)) {
      if (panel === 'person') close();
      selectedGroup.delete(selected);
      selected = null;
      view.follow = null;
    }
    const impacts = new Map(), deliveries = new Map();
    for (const activity of C.workActivity(state)) {
      if (activity.transfer && activity.job === 'deliver') deliveries.set(activity.pos,A.deliveryContact(activity.transfer));
      const hits = A.workContacts(activity);
      if (!hits.length) continue;
      // The named equipment reward follows the quench. The hammer itself
      // still advances the progress line on the first contact.
      impacts.set(activity.pos, activity.job==='makeGear' ? hits.at(-1) : hits[0]);
      if (activity.assisted !== undefined) impacts.set(activity.assisted, hits[0]);
      // Ordinary swings can advance a meter without emitting a world effect.
      for (const phase of hits) {
        if (!workEffects.some(item => !item.event && item.phase === phase)) workEffects.push({ phase });
      }
    }
    for (const event of events) {
      if (event.kind === 'delivery' && deliveries.has(event.pos)) {
        workEffects.push({ event, phase:deliveries.get(event.pos) });
        continue;
      }
      if (event.hammer || !event.axe && impacts.has(event.pos) && ['hammer','stone','crit','bonus','harvest','bowl','twoBowls','aroma'].includes(event.kind)) {
        workEffects.push({ event, phase: impacts.get(event.pos) ?? A.hammerContact });
        continue;
      }
      if (!event.axe) {
        showWorldEffect(event, animationTime, events);
        continue;
      }
      const contacts = A.axeContacts(event.strike ?? event.kind);
      workEffects.push({ event, phase: event.strike ? A.woodLandingPhase(event.strike) : contacts[0] });
      if (event.kind === 'doubleHit') {
        workEffects.push({ event: { ...event, kind: 'hit', label: null }, phase: contacts[1] });
      }
    }
    workEffects.sort((a, b) => a.phase - b.phase);
    hud();
    if (research && !state.research.active && !palette.hidden) { setCatalog(false); showCatalog(); }
    if (moveTargeting === 'guard' && (!state.threats.active || state.threats.active.phase === 'retreat' || state.result)) {
      stopPlacement();
    }
    if (moveTargeting === 'tactic' && !C.tacticalStatus(state, state.colonists.find(c => c.id === tactician))?.available) stopPlacement();
  }
  const diplomaticStage = camp => camp.visit ? camp.visit.delivered ? 'return' : 'delivery' :
    camp.reliefRequest ? 'waiting' : null;
  function frame(now) {
    // The modal covers the map. Only the server clock needs to keep running.
    if (net?.visible) {
      timing?.interrupt();
      last = null;
      requestAnimationFrame(frame);
      return;
    }
    const measure = timing && !timing.done && !document.hidden && !sheet.open && !state.pause && !state.result;
    if (timing && !measure) timing.interrupt();
    const tickMs = C.tickDuration(state);
    const animationTime = now * C.gameTimeScale;
    if (last !== null) {
      const frameMs = now - last;
      panWithKeyboard(frameMs);
      if (state.pause || sheetPausesTime()) {
        for (const event of effects) if (event.kind !== 'learned') event.start += frameMs * C.gameTimeScale;
      } else {
        // Slow canvas frames should not stall a rescue behind an open panel.
        // Offline, bound catch-up to one tick. Network frames use the server clock.
        const limit = net?.playing ? 80 : Math.min(400, tickMs / state.speed);
        elapsed += Math.min(limit, frameMs) * state.speed;
      }
    }
    last = now;
    while (!net?.playing && elapsed >= tickMs && !state.pause && !sheetPausesTime()) {
      const stage = state.trails.active?.stage;
      const priorOffers = state.offers.slice();
      const nextIncident = state.incidents.next;
      const nextThreat = state.threats.next;
      const fires = state.fires;
      const ferryShipment = state.ferry?.shipment;
      const completedSettlement = state.homestead?.completedAt;
      const stationPromise = state.roadStation?.promise;
      const homeContact = diplomaticStage(state);
      const tradeStages = state.valley?.groups.map(diplomaticStage);
      const threatPhase = state.threats.active?.phase;
      const planDispatched = state.threats.active?.planDispatched;
      const research = state.research?.active;
      const rescuePhases = state.colonists.map(rescuePhase);
      showWorkContacts(1, animationTime);
      const tickStart = measure ? performance.now() : 0;
      if (!C.advance(state, meta)) break;
      if (measure) timing.tick(performance.now()-tickStart);
      const gainedLevel = !state.autoColony && state.offers.find(offer => !priorOffers.includes(offer));
      if (gainedLevel) pendingLevelUp = gainedLevel;
      elapsed -= tickMs;
      const healthInterrupted = updateHealthAlerts(!state.autoColony);
      hasAdvanced = true;
      presentStep(C.takeEffects(state), animationTime, research);
      if (checkLesson() || state.tick - savedAt >= 8 || fires !== state.fires || gainedLevel || priorOffers.length !== state.offers.length || priorOffers[0] !== state.offers[0] ||
          healthInterrupted || state.event || state.result || nextIncident !== state.incidents.next || nextThreat !== state.threats.next ||
          threatPhase !== state.threats.active?.phase ||
          planDispatched !== state.threats.active?.planDispatched || ferryShipment !== state.ferry?.shipment ||
          completedSettlement !== state.homestead?.completedAt ||
          stationPromise !== state.roadStation?.promise ||
          homeContact !== diplomaticStage(state) ||
          tradeStages?.some((stage,i)=>diplomaticStage(state.valley.groups[i]) !== stage) ||
          research !== state.research?.active ||
          state.colonists.some((c, i) => c.death?.tick === state.tick || rescuePhase(c) !== rescuePhases[i]) ||
          state.tick === state.signal?.due || stage !== state.trails.active?.stage) save();
      if (state.event || state.result || pendingLevelUp) nextInterrupt();
      else {
        updateAnimalCard?.();
        updatePanel?.();
      }
    }
    const running = !state.pause && !sheetPausesTime() && !state.result;
    if (now - drawnAt >= (running || levelUp ? 12 : 29)) {
      // Saved positions are settled. After the first tick, pausing freezes the interpolation clock.
      const blend = motionBlend();
      drawnBlend = blend;
      showWorkContacts(reduceMotion.matches ? 1 : blend, animationTime);
      followStep(blend, now - drawnAt);
      levelUpStep(now, blend);
      effects = effects.filter(event => animationTime - event.start < event.duration);
      for (const effect of effects) if (effect.pendingSound) {
        if (effect.pendingLaunch && ColonyCombat.age(effect,animationTime)>=effect.motion.release) {
          playWorldSound({pos:effect.motion.from,kind:'sling'});
          effect.pendingLaunch=false;
        }
        if (ColonyCombat.sinceHit(effect,animationTime)>=0) {
          playWorldSound(effect,effect.blocked || effect.shield ? 'parry' : effect.critical ? 'heavyHit' : effect.kind);
          effect.pendingSound=false;
        }
      }
      const animal = panel === 'animal' ? selectedAnimal : null;
      const defense = moveTargeting === 'post' || panel === 'defensePost' ? { selected: defensePerson } :
        panel === 'defense' || moveTargeting === 'inspectPosts' || moveTargeting === 'raidShelter' ? {} : null;
      const ordering = moveTargeting === 'tactic' && state.colonists.find(c => c.id === tactician);
      const drawStart = measure ? performance.now() : 0;
      A.render(canvas, state, view, animationTime, blend, inspectedId ?? selected, animal === null ? target : null, placing, draft, validDraft, effects, reduceMotion.matches,
        atlas(), { rotation: placementRotation, group: selectedGroup, formation: formationPreview(), objectSelection, showRoofs: showRoofs && !levelUp,
          walked: panel === 'routineTrip' ? routineTrip : null,
          beauty: beautyOverlay(), temperature: temperatureOverlay(), selectionBox, zoneEdit: draftZone, showStockpiles: showStockpiles && !levelUp, lighting: settings.lighting,
          reinstall: moveTargeting === 'reinstall' && reinstallHover !== null && C.exploredCell(state, reinstallHover) ?
            { source: reinstallSource, target: reinstallHover, rotation: placementRotation } : null,
          ambientTime: now, ambientMotion: ambientMotionEnabled(),
          penPreview: sheet.open && panel === 'tile' ? penPreview : null, animal, cargo: selectedCargo?.item, body: selectedBody, defense,
          tactic: ordering ? { role: C.equipment[ordering.gear]?.role, targets: C.tacticalTargets(state, ordering) } : null });
      if (measure) timing.draw(now,performance.now()-drawStart);
      displayLesson();
      drawnAt = now;
    }
    requestAnimationFrame(frame);
  }
  // Keep the objects captured by open inspectors alive across server updates.
  function syncRecord(target, update) {
    if (!target) return update;
    if (update.skills && target.skills && update.skills !== target.skills) {
      for (const [job, skill] of Object.entries(update.skills)) update.skills[job] = syncRecord(target.skills[job], skill);
    }
    for (const key of Object.keys(target)) if (!Object.hasOwn(update, key)) delete target[key];
    return Object.assign(target, update);
  }
  function applyNetworkFrame({ first, changed, removed, residents, tiles, effects: events, methods, tick }, resumed) {
    const stepped = !first && state.tick !== tick;
    const research = state.research?.active;
    const wasEvent = !first && !resumed && state.event;
    const oldOffers = first || resumed ? [] : state.offers;
    if (first) {
      const base = Sim.forMap(changed.mapVersion);
      C = net.engine(base, methods);
      state = { tiles: Array.from({ length: C.W * C.H }, () => ({ type: 'grass', biome: 'meadow', variant: 0 })) };
      saveConflict = false;
      timing = null;
      saveRequest++;
      $('save-error').hidden = true;
    } else {
      for (const [i, values, missing = []] of residents ?? []) {
        const person = state.colonists[i];
        const update = { ...person, ...values };
        for (const key of missing) delete update[key];
        syncRecord(person, update);
      }
      for (const key of ['colonists', 'animals']) if (changed[key]) {
        const previous = new Map(state[key].map(entry => [entry.id, entry]));
        changed[key] = changed[key].map(entry => syncRecord(previous.get(entry.id), entry));
      }
      if (changed.offers) changed.offers = changed.offers.map(offer => syncRecord(oldOffers.find(
        old => old.id === offer.id && old.job === offer.job && old.level === offer.level), offer));
      if (changed.log && lastLog && state.log[0] === lastLog) {
        // A single tick can produce identical text for namesakes. Only
        // reuse the overlapping history, including its subject IDs.
        for (let i=Math.max(0,changed.log.length-state.log.length); i<changed.log.length; i++) {
          if (changed.log[i].tick!==lastLog.tick || changed.log[i].text!==lastLog.text) continue;
          const kept = changed.log.length-i;
          if (JSON.stringify(changed.log.slice(i)) !== JSON.stringify(state.log.slice(0,kept))) continue;
          changed.log[i] = lastLog;
          break;
        }
      }
      // Map caches are keyed by the world instance.
      if (tiles.length) state = { ...state };
    }
    for (const key of removed) delete state[key];
    for (const [pos, tile] of tiles) syncRecord(state.tiles[pos], tile);
    Object.assign(state, changed);
    C.prepareFactions(state);
    if (first) {
      overlayPin = null;
      game.dataset.network = 'true';
      enterWorld();
    } else {
      const animationTime = performance.now() * C.gameTimeScale;
      if (stepped) { showWorkContacts(1, animationTime); elapsed = 0; hasAdvanced = true; }
      if (tiles.length) A.invalidateTerrain();
      beautyCache = airCache = null;
      updateHealthAlerts();
      presentStep(events, animationTime, research);
    }
    if (net.finished) return;
    const gained = state.offers.find(offer => !oldOffers.includes(offer));
    if (gained && !levelUp) pendingLevelUp = gained;
    if (!wasEvent && state.event || pendingLevelUp && !state.event && !levelUp) nextInterrupt();
    else if (!state.event && !levelUp) {
      updateAnimalCard?.();
      updatePanel?.();
    }
  }
  if (/^https?:$/.test(location.protocol) && window.AmberNetwork) {
    net = window.AmberNetwork({
      frame: applyNetworkFrame, roles: hud, closePanels: close, notice: text => message(text, true),
      pauseLocal() {
        heldCameraKeys.clear();
        if (!state.pause) { state.pause = true; hud(); save(); }
      }
    });
  }
  resize(); updateHealthAlerts(); hud();
  if (checkLesson() || !loadedState || previousSpeed !== state.speed || (previousResult && !state.result)) save();
  displayLesson();
  if (state.event || state.result) nextInterrupt();
  requestAnimationFrame(frame);
})();
