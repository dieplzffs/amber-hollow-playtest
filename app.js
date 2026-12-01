(() => {
  'use strict';
  const Sim = Colony, A = ColonyArt, T = ColonyTrail;
  const $ = id => document.getElementById(id);
  const key = 'amber-hollow-v1';
  const maxSpeed = 7;
  const nativeSave = window.webkit?.messageHandlers?.colonySave;
  let browserSave = null, saveConflict = false;
  let stored;
  try { browserSave = localStorage.getItem(key); } catch (_) { /* Storage can be unavailable in file previews. */ }
  try { stored = JSON.parse(window.colonyNativeSave || browserSave); } catch (_) { stored = null; }
  const meta = stored?.meta ?? Sim.emptyMeta();
  const graphicsModes = {
    pixel: { name: 'Долина', detail: 'Тёплые цвета и контрастные силуэты' },
    ink: { name: 'Тушь', detail: 'Приглушённые цвета и тёмные края карты' }
  };
  const settings = { sound: !!stored?.settings?.sound, music: !!stored?.settings?.music,
    graphics: stored?.settings?.graphics === 'ink' ? 'ink' : 'pixel' };
  const portraitFor = c => A.portrait(c, settings.graphics);
  const audio = window.ColonySound?.create(settings.sound, settings.music);
  const loadedState = stored?.state?.version === 1 ? Sim.unpackState(stored.state) : null;
  let state = loadedState ?? Sim.create(randomSeed(), meta, { scenario: 'pioneers' });
  let C = Sim.forMap(state.mapVersion);
  A.setMap(C);
  const previousResult = state.result;
  C.expandSave(state);
  C.prepareTrails(state);
  state.pause = true;
  const canvas = $('world');
  const sheet = $('sheet'), body = $('sheet-body'), tip = $('map-tip');
  const palette = $('build-palette'), draftTotal = $('draft-total');
  const game = document.querySelector('.game');
  game.dataset.graphics = settings.graphics;
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const view = { x: 0, y: 0, width: 0, height: 0, ratio: 1, scale: 1, base: 0, min: 1, follow: null };
  let selected = null, selectedAnimal = null, target = null, placing = null, buildingAt = null, panel = null, last = null, perimeter = false;
  let mapSelection = null, selectedCargo = null, selectedBody = null;
  const selectedGroup = new Set();
  const isSelected = id => selected === id || selectedGroup.has(id);
  let elapsed = 0, hasAdvanced = false, savedAt = state.tick, peopleKey = '', tipTimer;
  let scenario, profession, mode, seedCode, kit, report = null;
  let lastLog = state.log[0], unread = 0, noticeTimer;
  let routeId = null, routeGuide = null;
  let journalFilter = 'all';
  let workPerson = null, workBranch = null;
  let gearPerson = null;
  let updateAnimalCard = null;
  let updatePanel = null;
  let penPreview = null;
  let patrolDen = null;
  const modalPanels = new Set(['event', 'result', 'saveConflict', 'restart']);
  const resources = { wood: ['Древесина', 5], stone: ['Камень', -1], food: ['Пища', 6], meds: ['Лекарства', 0] };
  const skyIcon = { clear: 'sun', rain: 'rain', cold: 'snow', fog: 'fog' };
  const taskLabels = { build: 'Строит', wood: 'Рубит дерево', clearPlants: 'Расчищает растения',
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
  const taskLabel = task => task?.job === 'rescue' ? (task.carrying ? 'Несёт раненого' : 'Идёт за раненым') :
    task?.job === 'eat' ? (task.source !== undefined ? 'Идёт за едой' : task.ground ? 'Ест на месте' : task.eating ? 'Ест за столом' : 'Несёт еду к столу') :
    task?.job === 'butcher' ? (task.source !== undefined ? 'Идёт за тушей' : task.path.length ? 'Несёт тушу к столу' : 'Разделывает тушу') :
    task?.job === 'feed' ? (task.input?.source !== undefined ? 'Идёт за кормом' : 'Несёт корм') :
    task?.input?.source !== undefined ? (task.job === 'build' ? 'Идёт за материалами' : 'Идёт за продуктами') :
    task?.input && !task.input.virtual && task.path.length ? (task.job === 'build' ? 'Несёт материалы' : 'Несёт продукты') :
    task?.job === 'guard' ? (task.path.length ? 'Идёт на позицию' : 'Держит позицию') :
    task?.job === 'hide' ? (task.path.length ? 'Идёт в убежище' : 'Пережидает тревогу') :
    task?.job === 'shelter' ? (task.path.length ? 'Идёт под крышу' : 'Пережидает мороз') :
    task?.job === 'convalesce' ? (task.path.length ? 'Идёт отдыхать' : 'Восстанавливается') :
    task?.project === 'field' ? 'Засевает поле' : taskLabels[task?.job] || 'Свободен';
  const shelterLabels = { outside: 'На воздухе', covered: 'Под крышей', draft: 'Сквозняк', heated: 'Обогревается', heatedDraft: 'Обогревается, но есть сквозняк' };
  const tileLabels = { tree: 'Дерево', stump: 'Пень', path: 'Тропа', grass: 'Поляна', water: 'Река',
    bridge: 'Мостки', rock: 'Камень', hut: 'Хижина', plot: 'Грядка', infirmary: 'Лазарет',
    pantry: 'Амбар', herbs: 'Аптекарская грядка', beacon: 'Сигнальная башня', wreck: 'Размытые мостки', damagedHut: 'Хижина с повреждённой крышей',
    wall: 'Деревянная стена', stoneWall: 'Каменная стена', door: 'Деревянная дверь', bed: 'Кровать', table: 'Стол с лавкой',
    pond: 'Пруд', fishing: 'Рыбное место', boulder: 'Валун', ruins: 'Брошенная стоянка',
    clearedRuin: 'Разобранная стоянка', reeds: 'Камыши', wildHerbs: 'Дикие травы',
    copperVein: 'Медная жила', ironVein: 'Железная жила', oldMill: 'Старая мельница', clearedMill: 'Разобранная мельница',
    spring: 'Тёплый родник', barricade: 'Плетёный заслон' };
  const harvestButtons = {
    mine: ['Добыть камень', 'Валун даст 7 камня для кладки.'],
    mineRock: ['Добыть камень', 'Даёт 3 камня и освобождает клетку.'],
    mineCopper: ['Добыть медную руду', '6 медной руды для плавильни.'],
    mineIron: ['Добыть железную руду', '6 железной руды для плавильни.'],
    fish: ['Отправить на рыбалку', 'Улов добавит 8 порций в запас.'],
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
    const data = JSON.stringify({ meta, state: Sim.packState(state), settings });
    try {
      if (!nativeSave && localStorage.getItem(key) !== browserSave) {
        showSaveConflict();
        return;
      }
      localStorage.setItem(key, data);
      browserSave = data;
    } catch (_) { /* Native storage remains available. */ }
    nativeSave?.postMessage(data);
    savedAt = state.tick;
  }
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
  function perkCard(perk, rank, choose) {
    const [tier, marks] = perkTiers[perk.rarity];
    const card = el(choose ? 'button' : 'article', undefined, (choose ? 'action ' : '') + 'perk-card');
    card.dataset.tier = tier;
    if (choose) card.addEventListener('click', choose);
    const copy = el('span', undefined, 'perk-copy');
    const rarity = el('span', undefined, 'perk-tier');
    const diamonds = el('span', marks, 'perk-diamonds');
    diamonds.setAttribute('aria-hidden', 'true');
    rarity.append(diamonds, el('span', perk.rarity));
    if (perk.repeatable || rank > 1) rarity.append(el('span', 'Ранг ' + rank, 'perk-rank'));
    copy.append(rarity, el('strong', perk.name, 'perk-name'), el('span', perk.text, 'perk-description'));
    card.append(A.perkIllustration(perk, tier), copy);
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
    downed: ['meds', 'Нужна помощь с переносом'], critical: ['meds', 'Тяжёлое состояние'], sick: ['meds', 'Нужна помощь'], hunger: ['food', 'Сильный голод'],
    recovery: ['moon', 'Восстанавливается'], shelter: ['snow', 'Идёт в укрытие']
  };
  function settlerNeed(c) {
    if (c.dead || C.away(state, c)) return '';
    if (c.casualty) return 'downed';
    if (c.hp < 36) return 'critical';
    if (c.sick) return 'sick';
    if (c.hunger >= 48) return 'hunger';
    if (C.isRecovering(c)) return 'recovery';
    return c.task?.job === 'shelter' && c.task.path.length ? 'shelter' : '';
  }
  function journalBadge() {
    $('journal-badge').hidden = unread === 0;
    $('journal-badge').textContent = unread > 9 ? '9+' : unread;
  }
  function readJournal() {
    unread = 0;
    journalBadge();
    clearTimeout(noticeTimer);
    $('notice').hidden = true;
  }
  function updateJournal() {
    if (state.log[0] === lastLog) return;
    const end = state.log.indexOf(lastLog);
    const fresh = state.log.slice(0, end < 0 ? state.log.length : end);
    const warnings = fresh.filter(entry => entry.kind === 'bad' || entry.kind === 'journey');
    lastLog = state.log[0];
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
  function hud() {
    const hour = (state.tick % C.DAY + 12) % C.DAY;
    const meals = C.mealCount(state);
    const casualties = state.colonists.filter(c => c.casualty).length;
    const casualtyCount = $('casualty-count');
    casualtyCount.hidden = !casualties;
    if (casualtyCount.textContent !== String(casualties)) casualtyCount.textContent = casualties;
    audio?.update(state.weather, hour >= 40 || hour < 12,
      state.colonists.some(c => c.defense || c.task?.swingAt !== undefined));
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
    $('hour').textContent = String(Math.floor(halfHours / 2)).padStart(2, '0') + ':' + (halfHours % 2 ? '30' : '00') + ' · ' + C.weather[state.weather];
    const weatherIcon = state.weather === 'clear' && (halfHours < 11 || halfHours >= 42) ? 'moon' : skyIcon[state.weather];
    if ($('mission').dataset.weather !== weatherIcon) {
      $('mission').dataset.weather = weatherIcon;
      A.icon($('mission').firstElementChild, weatherIcon);
    }
    const waitingForHelp = state.signal && state.tick < state.signal.due;
    $('mission').dataset.signal = !!waitingForHelp;
    const progress = (waitingForHelp ? state.tick - state.signal.lit : state.tick % C.DAY) / C.DAY;
    $('progress').style.width = Math.min(100, progress * 100) + '%';
    const playLabel = state.pause ? 'Запустить время' : 'Пауза';
    if ($('play').dataset.label !== playLabel) {
      A.icon($('play').firstElementChild, state.pause ? 'play' : 'pause');
      $('play').lastElementChild.textContent = state.pause ? 'Пуск' : 'Пауза';
      $('play').dataset.label = playLabel;
      $('play').setAttribute('aria-label', playLabel);
    }
    $('play').disabled = !!state.result;
    $('speed').disabled = !!state.result;
    $('speed').textContent = state.speed + '×';
    $('speed').setAttribute('aria-label', 'Скорость ' + state.speed + '×');
    $('trail-badge').hidden = !state.trails.active;
    const count = state.offers.length;
    const queue = $('perk-queue');
    queue.hidden = !count;
    game.classList.toggle('perk-ready', count > 0);
    if ($('perk-count').textContent !== String(count)) $('perk-count').textContent = count;
    const threat = C.threatStatus(state);
    const alert = $('threat-alert');
    alert.hidden = !threat;
    game.classList.toggle('threatened', !!threat);
    if (threat) {
      alert.dataset.phase = threat.phase;
      if ($('threat-name').textContent !== threat.name) $('threat-name').textContent = threat.name;
      const phase = threatPhase(threat);
      if ($('threat-phase').textContent !== phase) $('threat-phase').textContent = phase;
    }
    updateJournal();
    const needs = state.colonists.map(settlerNeed);
    const signature = JSON.stringify([settings.graphics, state.colonists.map((c, i) =>
      [c.id, role(c), Math.floor(c.hp), isSelected(c.id), needs[i]])]);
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
        button.append(portraitFor(c), badge, meter(c.hp, c.hp < 55 || c.sick));
        button.dataset.person = c.id;
        button.addEventListener('click', () => focusPerson(c.id, true));
        return button;
      }));
    }
    state.colonists.forEach((c, i) => {
      const button = $('people').children[i];
      const label = c.name + ' · ' + role(c);
      const need = needs[i];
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
    peopleKey = signature;
  }
  function focusPerson(id, center) {
    const c = state.colonists.find(p => p.id === id);
    selectedGroup.clear();
    selected = id;
    target = null;
    view.follow = null;
    if (center && !c.dead && !C.away(state, c)) recenter(c.pos);
    hud(); open('person');
  }
  function selectSettlers(people, extend = false) {
    const next = new Set(extend ? selectedSettlers().map(person => person.id) : []);
    for (const person of people) next.add(person.id);
    selectedGroup.clear();
    for (const id of next) selectedGroup.add(id);
    selected = next.values().next().value ?? null;
    target = view.follow = null;
    close(); hud();
  }
  function clampView() {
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
    if (reset) view.scale = view.base;
    view.x = view.width / 2 - (pos % C.W + .5) * A.T * view.scale;
    view.y = view.height / 2 - (Math.floor(pos / C.W) + .5) * A.T * view.scale;
    clampView();
  }
  function overview() {
    view.follow = null;
    view.scale = view.min;
    view.x = (view.width - A.WIDTH * view.scale) / 2;
    view.y = (view.height - A.HEIGHT * view.scale) / 2;
    clampView();
    close();
  }
  function followStep(blend) {
    if (view.follow === null) return;
    const person = state.colonists.find(c => c.id === view.follow);
    if (!person || person.dead || C.away(state, person)) {
      view.follow = null;
      return;
    }
    const stride = C.settlerStride(state, person, blend);
    const x = (person.from % C.W) * (1 - stride) + (person.pos % C.W) * stride;
    const y = Math.floor(person.from / C.W) * (1 - stride) + Math.floor(person.pos / C.W) * stride;
    view.x += (view.width / 2 - (x + .5) * A.T * view.scale - view.x) * .26;
    view.y += (view.height / 2 - (y + .5) * A.T * view.scale - view.y) * .26;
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
    view.x = x - (x - view.x) * next / view.scale;
    view.y = y - (y - view.y) * next / view.scale;
    view.scale = next;
    clampView();
  }
  const pointers = new Map();
  let middlePan = null;
  let selecting = false, selectionBox = null;
  let moved = false, origin, mark = null, draft = [], validDraft = [], draftKey, placementRotation, zoneEdit = null, copying = false, moveTargeting = null;
  let defensePerson = null;
  const wallPlacement = () => placing === 'fence' || C.walls.includes(placing);
  const batchPlacement = () => !!zoneEdit || wallPlacement() || C.floors.includes(placing) ||
    ['dismantle', 'cancel', 'chopArea', 'berryArea', 'mineArea', 'clearArea', 'field', 'stockpile', 'removeStockpile', 'barricade'].includes(placing);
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
    return cells;
  }
  function updateDraft(start = null, end = null) {
    const supply = state.stock[C.material(placing)] ?? 0;
    const key = `${start}|${end}|${placing}|${placementRotation}|${perimeter}|${zoneEdit?.id}|${state.tick}|${supply}`;
    if (draftKey === key) return;
    draftKey = key;
    draft = placementDraft(start, end);
    validDraft = zoneEdit ? C.zoneEditCells(state, draft, zoneEdit, placing === 'expandZone') :
      draft.length ? C.placementCells(state, draft, placing, placementRotation) : [];
    draftTotal.hidden = !draft.length;
    if (!draft.length) return;
    const cost = (C.project(placing)?.cost ?? 0) * validDraft.length;
    const short = cost - supply;
    const blocked = draft.length - validDraft.length;
    const summary = C.footprintSizes[placing] ? footprintText(placing, C.buildRotation(state, draft[0], placing, placementRotation)) +
      ' · ' + (blocked ? 'место занято или нет прохода' : cost ? cost + supplyName(placing) : 'Без затрат') :
      plural(validDraft.length, ['клетка', 'клетки', 'клеток']) + (cost ? ' · до ' + cost + supplyName(placing) : '') +
      (blocked ? ' · пропуск ' + blocked : '');
    draftTotal.dataset.short = String(short > 0);
    draftTotal.textContent = summary + (short > 0 ? ' · не хватает ' + short : '');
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
      selecting = e.pointerType === 'mouse' && !placing && !moveTargeting;
      mark = placing ? mapCell(p) : null;
      updateDraft(mark, mark);
    } else { moved = true; selecting = false; selectionBox = null; mark = null; updateDraft(); }
    pointers.set(e.pointerId, p);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (middlePan) return;
    const previous = pointers.get(e.pointerId);
    if (!previous) {
      if (placing && e.pointerType === 'mouse') { const cell = mapCell(point(e)); updateDraft(cell, cell); }
      return;
    }
    const p = point(e);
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
        const x = (person.pos % C.W + .5) * A.T * view.scale + view.x;
        const y = (Math.floor(person.pos / C.W) + .5) * A.T * view.scale + view.y;
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      });
      selectSettlers(people, addToSelection);
      return;
    }
    if (moved) return;
    if (addToSelection && !state.result) {
      const person = C.campCrew(state).find(person => person.pos === cell);
      if (person) { selectSettlers([person], true); return; }
    }
    if (start !== null && batchPlacement()) {
      applyArea(placementDraft(start, cell));
      return;
    }
    if (!placing && !moveTargeting && !state.result) {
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
    if (cell !== null) actOnTile(cell, p.y);
    else if (placing || moveTargeting) message('Выберите клетку внутри долины', true);
  });
  function applyArea(cells) {
    const count = zoneEdit ? C.editZone(state, cells, zoneEdit, placing === 'expandZone') :
      C.queuePlacement(state, cells, placing, placementRotation);
    if (count) save();
    const label = ({ cancel: 'Отменено', chopArea: 'Деревья отмечены', berryArea: 'Кусты отмечены', stockpile: 'Склад размечен', removeStockpile: 'Разметка снята',
      expandZone: 'Зона расширена', trimZone: 'Разметка снята' })[placing];
    if (zoneEdit && placing === 'trimZone' && !C.zoneCells(state, zoneEdit).length) {
      stopPlacement();
      message('Зона удалена');
      return;
    }
    message(count ? (label ?? 'Добавлено в очередь') + ' · ' + count :
      (placing === 'cancel' ? 'На участке нет заданий' : placing === 'chopArea' ? 'Нет доступных деревьев' :
        placing === 'berryArea' ? 'Нет доступных спелых ягод' : 'Нет подходящих клеток'), true);
  }
  for (const event of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(event, e => {
    if (pointers.delete(e.pointerId)) { selecting = false; selectionBox = null; mark = null; updateDraft(); }
  });
  canvas.addEventListener('pointerleave', () => { if (!pointers.size) updateDraft(); });
  canvas.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    view.follow = null;
    const p = point(e);
    zoom(p.x, p.y, Math.exp(-e.deltaY * .002));
  }, { passive: false });
  function queueBuild(pos, type) {
    if (!C.setOrder(state, pos, type, placing === type ? placementRotation : undefined)) {
      if (sheet.open) close();
      message(C.footprintSizes[type] ? 'Освободите место под весь контур и оставьте проход' : 'Нужна свободная доступная клетка', !!placing);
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
    if (state.result) return;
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
        message('Защитники идут на позиции · ' + stationed);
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
    const choices = [];
    const trail = state.trails.locations.find(location => location.pos === pos);
    const den = ['wolfRun', 'watchDen'].find(id => state.outposts[id]?.pos === pos);
    const animals = C.activeAnimals(state).filter(animal => animal.pos === pos);
    if (trail) choices.push({ kind: 'route', id: trail.id });
    if (den) choices.push({ kind: 'den', id: den });
    for (const animal of animals) if (animal.threat) choices.push({ kind: 'animal', id: animal.id, animal });
    const tileChoice = { kind: 'tile', id: anchor };
    if (anchor !== pos || tile.order || tile.floor || C.zoneAt(state, pos) || C.berryBush(tile) ||
        !['grass', 'path', 'water', 'pond'].includes(tile.type)) choices.push(tileChoice);
    for (const item of state.piles) if (item.pos === pos) choices.push({ kind: 'pile', id: item });
    for (const item of state.stacks) if (item.pos === pos) choices.push({ kind: 'stack', id: item });
    for (const animal of animals) if (!animal.threat) choices.push({ kind: 'animal', id: animal.id, animal });
    for (const person of C.campCrew(state)) if (person.pos === pos) choices.push({ kind: 'person', id: person.id });
    if (!choices.length) choices.push(tileChoice);

    const previous = mapSelection?.pos === pos ? choices.findIndex(choice =>
      choice.kind === mapSelection.kind && choice.id === mapSelection.id) : -1;
    const choice = choices[(previous + 1) % choices.length];
    if (choice.kind === 'person') focusPerson(choice.id, false);
    else {
      selectedGroup.clear(); selected = null; view.follow = null; target = anchor;
      if (choice.kind === 'route') inspectRoute(choice.id);
      else if (choice.kind === 'den') inspectDen(choice.id, choices.length === 1);
      else if (choice.kind === 'animal') inspectAnimal(choice.animal, choices.length === 1);
      else if (choice.kind === 'tile') open('tile');
      else if (C.isBody(choice.id.key)) inspectBody(choice.id.key);
      else {
        target = null;
        selectedCargo = { item: choice.id, stored: choice.kind === 'stack' };
        open('cargo');
      }
      hud();
    }
    mapSelection = { pos, kind: choice.kind, id: choice.id };
    if (choices.length > 1) {
      const top = tapY >= view.height / 2;
      sheet.dataset.mapSide = top ? 'top' : 'bottom';
      const room = (top ? tapY / view.height : 1 - tapY / view.height) * canvas.clientHeight;
      sheet.style.setProperty('--map-sheet-room', `${room - 12}px`);
    }
  }
  function selectTab(tab) { tabs.forEach(button => button.classList.toggle('selected', button.dataset.tab === tab)); }
  const supplyName = type => ' ' + C.materials[C.material(type)][1];
  const supplyProgress = (type, supply) => 'Завезено ' + supply.received + ' / ' + supply.required + supplyName(type);
  function footprintText(type, rotation = 0) {
    const [width, height] = C.footprintSizes[type] ?? [1, 1];
    return rotation % 2 ? height + ' × ' + width : width + ' × ' + height;
  }
  const toolName = type => ({ cancel: 'Отмена чертежей и работ', dismantle: 'Разобрать',
    chopArea: 'Рубить деревья', berryArea: 'Собирать ягоды', mineArea: 'Добыть руду и камень', clearArea: 'Срезать растения', stockpile: 'Складская зона',
    removeStockpile: 'Убрать склад', expandZone: 'Расширить зону', trimZone: 'Сократить зону' })[type] ?? C.project(type).name;
  function placementHint(status) {
    const help = placing === 'expandZone' ? 'отметьте соседние клетки' : placing === 'trimZone' ? 'отметьте клетки внутри зоны' :
      batchPlacement() ? 'касание или протяжка' : 'коснитесь подходящей клетки';
    const turn = placementRotation === undefined ? '' : ' · ' + placementRotation * 90 + '°';
    const size = C.footprintSizes[placing] ? ' · ' + footprintText(placing, placementRotation) : '';
    message(toolName(placing) + size + turn + ' · ' + (status ?? (copying ? 'копия · ' + help : help)), true);
  }
  function rotatePlacement(step) {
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
    ['Конструкции', ['wall', 'door', 'floor', 'fence', 'fenceGate', 'barricade', 'stoneWall', 'stoneFloor', 'blockWall', 'tileFloor', 'ironWall']],
    ['Мебель', ['sleepSpot', 'bed', 'table', 'shelf', 'hospitalBed', 'stove', 'lamp', 'grave']],
    ['Хозяйство', ['kitchen', 'butcherTable', 'researchBench', 'dryingRack', 'cistern', 'stonecutter', 'smelter', 'gearBench', 'pen', 'beacon']],
    ['Зоны', ['stockpile', 'field', 'plot', 'herbs', 'removeStockpile']],
    ['Приказы', ['dismantle', 'cancel', 'chopArea', 'berryArea', 'mineArea', 'clearArea']]
  ];
  let buildCategory = 0;
  const toolIcons = { dismantle: 'hammer', cancel: 'close', chopArea: 'axe', berryArea: 'berries', mineArea: 'stone', clearArea: 'wood',
    stockpile: 'stockpile', removeStockpile: 'close' };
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
        const study = restriction && Object.hasOwn(C.researchByBuild, id);
        const name = toolName(id);
        const card = el('button');
        const icon = toolIcons[id] ? trailIcon(toolIcons[id]) : A.buildThumb(id);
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
          card.onclick = openResearch;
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
  function open(name, buildPosition = null) {
    if (saveConflict && name !== 'saveConflict') return;
    resetMapSelection();
    if (name !== 'cargo') selectedCargo = null;
    if (name !== 'body') selectedBody = null;
    setCatalog(false);
    if (panel !== name) {
      if (name === 'result') audio?.cue(state.result.won ? 'win' : 'loss');
      else if (name === 'perk' || name === 'event') audio?.cue(name);
    }
    if (sheet.open && (modalPanels.has(name) !== modalPanels.has(panel))) sheet.close();
    panel = name;
    game.classList.toggle('inspector-open', !modalPanels.has(name));
    buildingAt = buildPosition;
    selectTab(name === 'person' ? 'crew' : name === 'route' ? 'trails' :
      name === 'buildQueue' ? 'build' : name === 'workBranch' ? 'work' : name);
    if (name === 'journal') readJournal();
    paintSheet();
    if (!sheet.open) {
      if (modalPanels.has(name)) sheet.showModal();
      else sheet.show();
    }
  }
  function close() {
    if (saveConflict) return;
    resetMapSelection();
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
    if (state.result) open('result');
    else if (state.event) open('event');
    else close();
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
  function openGear(id = gearPerson) {
    gearPerson = id;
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
      tab.onclick = () => openGear(c.id);
      people.append(tab);
    }
    put(people);
    const worn = el('p'), waiting = el('p');
    put(worn, waiting);
    function request(kind) {
      if (C.setEquipmentOrder(state, person.id, kind)) { save(); updatePanel(); }
    }
    const choices = Object.entries(C.equipment).map(([kind, item]) => {
      const info = Object.entries(item.cost).map(([key, quantity]) => quantity + ' ' + C.haulLabels[key]).join(' · ');
      const button = action(item.name, item.detail + ' ' + info + '.', () => request(kind), 'gear-option');
      button.prepend(trailIcon(item.icon));
      return { kind, button };
    });
    put(...choices.map(({ button }) => button));
    const cancel = action('Отменить заказ', '', () => request(null));
    const remove = action('Снять снаряжение', 'Оставит предмет на земле', () => {
      if (C.unequip(state, person.id)) { save(); updatePanel(); }
    });
    const plan = action('Поставить верстак снаряжения', '3 клетки · 7 древесины', () => selectTool('gearBench'));
    put(cancel, remove, plan);
    const pendingLabels = { pickup: 'Идёт за предметом', ready: 'Готово к получению', claimed: 'Предмет в пути', crafting: 'Ремесленник уже работает',
      bench: 'Нужен верстак снаряжения', materials: 'Ждёт материалы', queued: 'Ждёт свободного ремесленника' };
    updatePanel = () => {
      if (person.dead) { paintSheet(); return; }
      const current = person.gear ? 'Надето · ' + C.equipment[person.gear].name : 'Нет надетого снаряжения';
      if (worn.textContent !== current) worn.textContent = current;
      const status = C.gearStatus(state, person);
      const label = status ? C.equipment[person.gearOrder].name + ' · ' + pendingLabels[status] : '';
      waiting.hidden = !status;
      if (waiting.textContent !== label) waiting.textContent = label;
      for (const { kind, button } of choices) {
        button.disabled = !!state.result || person.gear === kind || person.gearOrder === kind;
        button.classList.toggle('chosen', person.gear === kind || person.gearOrder === kind);
      }
      cancel.hidden = !status || !!state.result;
      remove.hidden = !person.gear || !!state.result;
      remove.disabled = !!(person.drafted || person.defense || person.task?.job === 'guard' || C.journeyOf(state, person));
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
        if (!C.setWorkPriority(state, person.id, job, value)) return;
        for (const option of options.children) option.setAttribute('aria-pressed', String(option === button));
        save(); hud(); updatePanel?.();
      };
      options.append(button);
    }
    return options;
  }
  function paintWork() {
    title('Назначение работ');
    const crew = C.living(state);
    const person = crew.find(c => c.id === workPerson) ?? crew[0];
    if (!person) { description('В лагере больше некому работать.'); return; }
    put(action('По видам работ', '', () => openWorkBranch()));
    workPerson = person.id;
    const people = el('div', undefined, 'work-people');
    people.setAttribute('role', 'group');
    people.setAttribute('aria-label', 'Кому назначить работу');
    for (const c of crew) {
      const button = el('button', undefined, 'work-person');
      button.setAttribute('aria-pressed', String(c === person));
      button.append(portraitFor(c), el('span', c.name));
      button.onclick = () => openWork(c.id);
      people.append(button);
    }
    put(people);
    const assignment = el('p');
    put(assignment);
    description('1 — высокий · 2 — обычный · 3 — низкий · × — выключен');
    const rows = el('div', undefined, 'work-list');
    const refresh = [() => {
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
        list.append(row);
        return { row, person, activity };
      });
      put(list);
      if (!crew.length) description('В лагере больше некому работать.');
      updatePanel = () => {
        for (const { row, person, activity } of rows) {
          row.hidden = person.dead;
          const craft = C.workType(person.task?.job, person.task?.project);
          const current = C.away(state, person) ? 'в походе' : craft === workBranch ? taskLabel(person.task) :
            person.casualty ? 'ранен' : person.drafted ? 'боевой режим' : '';
          const label = 'Ур. ' + person.skills[workBranch].level + (current ? ' · ' + current : '');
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
    put(action('Обзор долины', 'Показать все метки на одной карте', overview));
    put(action('Живность и рудники', 'Найти животных и залежи на карте', () => open('wildlife')));
    const sites = C.mapSites(state);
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
        'Волков в логове: ' + wolves + '. Соберите дозор из нескольких поселенцев.';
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
  function inspectAnimal(animal, center = true) {
    selectedAnimal = animal.id;
    target = animal.pos;
    view.follow = null;
    if (center) recenter(animal.pos);
    open('animal');
  }
  function inspectBody(key) {
    selectedBody = key;
    target = view.follow = null;
    open('body');
  }
  function paintBody() {
    const key = selectedBody, person = C.bodyOwner(state, key), body = person.body;
    title(person.name + ' · тело');
    const place = el('p'), clothes = el('p'), gear = el('p'), status = el('p');
    put(place, clothes, gear, status);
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
      const worker = C.campCrew(state).find(c => c.task?.key === key);
      const descriptions = [buried ? 'Похоронен' : location?.carrier ? 'Переносит ' + location.carrier.name :
        location?.stored ? 'На складе' : 'На земле', body.clothed ? 'В одежде' : 'Одежда снята',
        body.gear ? 'Снаряжение · ' + C.equipment[body.gear].name : '',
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
  function paintCargo() {
    const { item, stored } = selectedCargo;
    const key = item.key;
    const name = C.materials[key]?.[0] ?? C.equipment[C.equipmentItems[key]]?.name ?? C.meats[key]?.name ?? C.carcasses[key]?.name ??
      ({ food: 'Сырая еда', berries: 'Ягоды', meal: 'Готовые блюда', jerky: 'Сушёное мясо', meds: 'Лекарства' })[key] ?? C.cargoLabel(state, key) ?? 'Припасы';
    title(name.charAt(0).toUpperCase() + name.slice(1));
    section(stored ? 'Хранится в ячейке' : 'Груз на земле');
    const amount = el('p');
    put(amount);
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
      if (prioritize) prioritize.hidden = !!item.urgent || !!state.result;
    };
    updatePanel();
  }
  function casualtyText(status) {
    const action = status.carrying ? `${status.worker} несёт раненого` : status.unsafe ? 'Рядом противник' :
      status.worker ? `${status.worker} идёт на помощь` : status.remaining === null ? 'На месте оказана первая помощь' : 'Ждёт помощи';
    const time = status.remaining === null ? '' : ' · на помощь ' + tripHours(status.remaining);
    return action + time;
  }
  function paintTriage() {
    title('Раненые и больные');
    const supplies = el('p', undefined, 'shelter-status');
    description('Поселенцы с включённой медициной придут на помощь, когда рядом станет безопасно. Они перенесут раненого под крышу или окажут помощь на месте.');
    put(supplies);
    const empty = el('p', 'В лагере сейчас все здоровы.');
    const rows = state.colonists.map(c => {
      const button = action(c.name, '', () => focusPerson(c.id, true));
      const status = el('small');
      button.append(status);
      return { c, button, status };
    });
    put(empty, ...rows.map(({ button }) => button));
    updatePanel = () => {
      const stock = 'Лекарства · ' + state.stock.meds;
      if (supplies.textContent !== stock) supplies.textContent = stock;
      let count = 0;
      for (const { c, button, status } of rows) {
        button.hidden = c.dead || C.away(state, c) || !C.recoveryNeeded(c);
        if (button.hidden) continue;
        count++;
        const casualty = C.casualtyStatus(state, c);
        const text = casualty ? casualtyText(casualty) : Math.floor(c.hp) + '% здоровья · ' + (condition(c) || taskLabel(c.task));
        button.classList.toggle('chosen', !!casualty);
        if (status.textContent !== text) status.textContent = text;
      }
      empty.hidden = count > 0;
    };
    updatePanel();
  }
  function paintThreat() {
    const threat = C.threatStatus(state);
    if (!threat) { title('Угроза миновала'); return; }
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
      action('Снаряжение', 'Щиты, пики и пращи для защитников', () => openGear()));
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
      if (!current) { close(); return; }
      const text = threatPhase(current) + ' · Противников ' + current.remaining + ' из ' + current.count;
      if (status.textContent !== text) status.textContent = text;
      const line = C.guardStatus(state);
      const available = C.availableGuards(state).length;
      const slingers = line ? C.campCrew(state).filter(c => c.task?.job === 'guard' && c.gear === 'sling').length : 0;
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
  function openResearch() {
    stopPlacement();
    open('research');
  }
  function paintResearch() {
    title('Исследования');
    const status = el('p');
    const bench = action('Поставить стол исследователя', '2 клетки · 6 древесины', () => selectTool('researchBench'));
    put(status, bench);
    const rows = Object.entries(C.technologies).map(([id, tech]) => {
      const unlock = tech.unlock ? C.builds[tech.unlock].name : T.plans[tech.plan].name;
      const progress = el('small');
      const bar = meter(0, false);
      const button = action(tech.name, tech.text, () => {
        if (C.setResearch(state, state.research?.active === id ? null : id)) { save(); updatePanel(); }
      }, 'research-project');
      button.append(progress, bar);
      const follow = tech.unlock ? action('Построить · ' + unlock, '', () => selectTool(tech.unlock)) :
        action('Открыть походы', '', () => open('trails'));
      put(button, follow);
      return { id, button, progress, bar, follow, unlock };
    });
    updatePanel = () => {
      const count = C.buildings(state, 'researchBench');
      const workers = C.campCrew(state).filter(c => c.task?.job === 'research' && !c.task.path.length);
      const text = !count ? 'Для работы нужен стол исследователя.' : !state.research?.active ? 'Выберите проект.' :
        workers.length ? 'За столом · ' + workers.map(c => c.name).join(', ') : 'Ждёт свободного ремесленника.';
      if (status.textContent !== text) status.textContent = text;
      bench.hidden = count > 0 || !!state.result;
      for (const { id, button, progress, bar, follow, unlock } of rows) {
        const project = C.researchStatus(state, id);
        const percent = Math.floor(project.progress / project.work * 100);
        const label = project.completed ? 'Изучено' : project.active ? 'В работе · ' + percent + '%' :
          percent ? 'Приостановлено · ' + percent + '%' : 'Открывает · ' + unlock;
        if (progress.textContent !== label) progress.textContent = label;
        bar.firstElementChild.style.width = percent + '%';
        button.disabled = project.completed || !!state.result;
        button.classList.toggle('chosen', project.active);
        button.setAttribute('aria-pressed', String(project.active));
        follow.hidden = !project.completed || !!state.result;
      }
    };
    updatePanel();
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
      dispatch.textContent = count ? 'Идут на позиции · ' + count : 'К назначенным постам сейчас никто не может выйти.';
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
    const chooseRefuge = action('Отметить убежище', 'Поселенцы без боевого поста уйдут в эту комнату при тревоге.', () => {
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
    const rows = C.living(state).map(c => ({ c,
      button: action(c.name, guardPostLabels.unassigned, () => openDefensePost(c.id)) }));
    put(...rows.map(({ button }) => button));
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
      for (const { c, button } of rows) {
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
        (post.pos !== undefined && c.gear === 'sling' ? ' · точки на карте показывают линию броска' : '');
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
  function paintWildlife(domestic = false) {
    title(domestic ? 'Домашние животные' : 'Живность и рудники');
    if (domestic) {
      description('Замкните ограду, замените секцию калиткой и поставьте метку внутри. Поселенцы с работой «Уход за животными» сами отведут коз в загон.');
      put(action('Разметить ограду', '', () => selectTool('fence', true)),
        action('Поставить калитку', '', () => selectTool('fenceGate')),
        action('Поставить метку загона', '', () => selectTool('pen')));
    } else {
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
      section('Животные');
      const huntStatus = el('p');
      const huntToggle = action('Охота при нехватке еды', 'Автоматически отмечать зайцев и оленей рядом с лагерем.', () => {
        if (C.setFoodHunt(state, !state.foodHunt)) save();
        updatePanel();
      }, '', !!state.result);
      const messages = { danger: 'Охота приостановлена до отбоя тревоги.', butcher: 'Для автоматической охоты нужен разделочный стол.',
        hunter: 'Назначьте охотника.', cook: 'Назначьте поселенца для разделки туш.', processing: 'В работе уже есть охота или туша.',
        covered: 'Запас пищи пока достаточен.', rest: 'Лагерь ждёт перед следующей охотой.', looking: 'Поселенцы ищут доступную добычу поблизости.' };
      put(huntToggle, huntStatus);
      updatePanel = () => {
        const status = C.foodHuntStatus(state);
        huntToggle.setAttribute('aria-pressed', String(!!state.foodHunt));
        huntToggle.classList.toggle('chosen', !!state.foodHunt);
        huntStatus.hidden = status === 'off';
        const text = messages[status] ?? '';
        if (huntStatus.textContent !== text) huntStatus.textContent = text;
      };
      updatePanel();
    }
    const animals = C.activeAnimals(state).filter(animal => !domestic || C.domesticated(animal));
    if (domestic && !animals.length) description('В лагере пока нет приручённых животных.');
    for (const animal of animals) {
      const detail = animal.pen !== undefined ? 'В загоне' : C.domesticated(animal) ? (C.animalBehavior[animal.behavior] ?? 'Ждёт загона') :
        animal.foodHunt ? 'Охота для запасов' : animal.order ? 'Есть задание' :
        C.animalBehavior[animal.behavior] ?? C.species[animal.kind].food + ' мяса после разделки' +
        (animal.kind === 'boar' ? ' · может отбиться' : '');
      put(action(C.animalName(animal), detail + ' · ' + C.distance(animal.pos, C.campPosition(state)) + ' кл. от лагеря', () => inspectAnimal(animal)));
    }
  }
  function paintAnimal() {
    const animal = state.animals.find(entry => entry.id === selectedAnimal);
    if (!animal) { title('Животное недоступно'); return; }
    const health = el('p'), behavior = el('p', undefined, 'animal-behavior'), status = el('p');
    const controls = el('div', undefined, 'animal-controls');
    put(health, behavior, status, controls);
    let phase = null, hunt, tame;
    function mark(order) {
      if (C.orderAnimal(state, animal.id, order)) { save(); close(); message('Задание добавлено в очередь'); }
    }
    function setText(node, text) {
      if (node.textContent !== text) node.textContent = text;
      node.hidden = !text;
    }
    updateAnimalCard = () => {
      target = animal.pos;
      if (!state.animals.includes(animal)) { close(); return; }
      const nextPhase = animal.defeated || animal.returnAt !== undefined ? 'gone' : animal.threat ? 'hostile' : animal.kind === 'wolf' ? 'wolf' :
        animal.pen !== undefined ? 'pen' : C.domesticated(animal) ? 'loose' : animal.order ?? 'wild';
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
          if (animal.kind === 'goat') {
            tame = action('Приручить', ' ', () => mark('tame'));
            controls.append(tame);
          }
        } else if (phase === 'hunt' || phase === 'tame') {
          controls.append(action('Снять задание', '', () => {
            if (C.orderAnimal(state, animal.id, null)) save();
            updateAnimalCard();
          }));
        }
      }
      const hp = C.species[animal.kind].hp;
      setText(health, hp && phase !== 'gone' ? 'Здоровье ' + C.animalHP(animal) + ' из ' + hp + '.' +
        (animal.kind === 'boar' ? ' Раненый кабан отвечает на удары.' : '') : '');
      setText(behavior, phase === 'gone' || phase === 'pen' ? '' : C.animalBehavior[animal.behavior] ?? '');
      if (phase === 'hostile') setText(status, 'Угроза лагерю');
      else if (phase === 'wolf') setText(status, 'Преследует поселенцев рядом с логовом.');
      else if (phase === 'wild') {
        setText(status, '');
        const restriction = C.animalRestriction(state, animal, 'hunt');
        hunt.disabled = !!restriction;
        setText(hunt.lastElementChild, restriction || C.species[animal.kind].food + ' мяса после разделки');
        if (tame) {
          const limitation = restriction || C.animalRestriction(state, animal, 'tame');
          tame.disabled = !!limitation;
          setText(tame.lastElementChild, limitation || C.tameCost + ' пищи · понадобится закрытый загон');
        }
      } else if (phase === 'gone') {
        setText(status, animal.defeated ? 'Волк повержен. Тушу можно разделать.' : 'Охота завершена. Тушу можно разделать на мясо.');
      } else if (phase === 'pen') {
        const handler = C.campCrew(state).find(c => ['feed', 'milk'].includes(c.task?.job) && c.task.animal === animal.id);
        const feed = C.livestockFeeding(state, animal);
        const ration = feed?.hungry ? (state.stock.food <= feed.reserve ? 'Коза ждёт корм. В лагере берегут последние запасы.' :
          'Коза ждёт растительный корм из запасов.') : '';
        setText(status, handler ? handler.name + ' · ' + taskLabel(handler.task) : ration || (state.tick >= animal.milkAt ?
          'Молоко готово. Его соберёт поселенец с работой «Уход за животными».' :
          'Следующее молоко через ' + tripHours(animal.milkAt - state.tick) + '.'));
      } else if (phase === 'loose') {
        const worker = C.campCrew(state).find(c => c.task?.job === 'lead' && c.task.animal === animal.id);
        setText(status, worker ? worker.name + ' отводит козу в загон.' : 'Коза ждёт свободного загона и поселенца с работой «Уход за животными».');
      } else {
        const worker = C.living(state).find(c => c.task?.animal === animal.id);
        const orderLabel = phase === 'hunt' ? (animal.foodHunt ? 'Охота для пополнения запасов.' : 'Отмечено для охоты.') : 'Отмечено для приручения.';
        setText(status, orderLabel +
          (worker ? ' Занимается ' + worker.name + '.' : ''));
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
    const supplies = el('div', undefined, 'brief-grid');
    for (const [key, value] of [
      ['Ночлег', report.beds + ' / ' + report.occupied + (report.bedsQueued ? ' · +' + report.bedsQueued + ' в плане' : '')],
      ['Пища на сутки', '≈ ' + report.foodPerDay + (state.rations === 'light' ? ' · экономия' : '')],
      ['Сырые припасы под крышей', C.roofedFood(state) + ' порций'],
      ['Склад', plural(report.storage, ['клетка', 'клетки', 'клеток'])]
    ]) {
      const item = el('div', undefined, 'brief-item');
      item.append(el('small', key), el('b', value));
      supplies.append(item);
    }
    put(supplies);
    if (report.foodDays !== null) description('Запаса еды при текущем рационе · ' + reserveLabel(report.foodDays));
    section('Погода');
    const forecast = el('div', undefined, 'forecast');
    for (const date of report.outlook) {
      const item = el('div', undefined, 'forecast-day' + (date.weather === 'cold' ? ' cold' : ''));
      if (date.weather) item.append(trailIcon(skyIcon[date.weather]));
      else item.append(el('i', '·', 'forecast-unknown'));
      item.append(el('b', 'День ' + date.day), el('small', date.weather ? C.weather[date.weather] : 'Переменно'));
      forecast.append(item);
    }
    put(forecast);
    const frostIn = report.nextCold === null ? null : report.nextCold - report.outlook[0].day;
    if (frostIn >= report.outlook.length) description('Следующий мороз через ' + plural(frostIn, ['день', 'дня', 'дней']) + '.');
    const suggestion = C.campSuggestion(state);
    if (suggestion) {
      const building = C.project(suggestion.type);
      if (suggestion.pos === undefined) put(action(suggestion.type === 'wall' ? 'Разметить стены' : 'Отметить места для сна',
        suggestion.reason, () => selectTool(suggestion.type, suggestion.type === 'wall')));
      else put(action('В очередь · ' + building.name, suggestion.reason + (building.cost ? ' ' + building.cost + ' древесины.' : ''), () => {
        recenter(suggestion.pos);
        queueBuild(suggestion.pos, suggestion.type);
      }));
    }
  }
  function reserveLabel(days) {
    if (days === null) return '—';
    if (days === 0) return 'припасы закончились';
    if (days < 1) return 'меньше суток';
    return 'около ' + (Math.floor(days * 10) / 10).toLocaleString('ru-RU') + ' сут.';
  }
  function paintArrival() {
    title('Первый лагерь');
    const progress = C.landingPlan(state), forecast = C.settlementReport(state);
    const plan = el('div', undefined, 'arrival-plan');
    const step = (icon, title, detail, ready, next) => {
      const card = el('section', undefined, 'arrival-step');
      const text = el('div');
      const heading = el('div', undefined, 'arrival-step-heading');
      heading.append(el('b', title), el('small', ready ? 'Готово' : next ? 'Нужно' : 'В очереди'));
      text.append(heading, el('p', detail));
      if (next) text.append(next);
      card.dataset.ready = String(ready);
      card.append(trailIcon(icon), text);
      plan.append(card);
    };
    const sheltered = progress.readyBeds >= progress.people;
    const shelterTools = el('div', undefined, 'arrival-tools');
    shelterTools.append(action('Стены', '', () => selectTool('wall', true)), action('Дверь', '', () => selectTool('door')),
      action('Спальные места', '', () => selectTool('sleepSpot')));
    step('camp', 'Укрыть поселенцев', progress.readyBeds + ' из ' + progress.people + ' спальных мест под крышей.' +
      (sheltered ? '' : ' Обведите участок 5×4, поставьте дверь и разместите три спальных места по две клетки.'), sheltered,
      sheltered ? null : shelterTools);
    const planted = progress.fields >= progress.targetFields;
    step('food', 'Посеять еду', progress.fields + ' из ' + progress.targetFields + ' клеток под посевы' +
      (forecast.fields > progress.fields ? ' · в очереди ' + (forecast.fields - progress.fields) : ''), planted,
      planted || forecast.fields >= progress.targetFields ? null : action('Разметить посевы', 'Протяните по свободным клеткам', () => selectTool('field')));
    const storageReady = progress.storage >= 3;
    step('stockpile', 'Разметить склад', progress.storage + ' из 3 клеток для древесины, еды и лекарств.', storageReady,
      storageReady ? null : action('Складская зона', 'Поселенцы соберут туда припасы', () => selectTool('stockpile')));
    put(plan);
    if (state.pause && !state.result) put(action('Запустить время', 'Поселенцы сами выполнят приказы', () => {
      state.pause = false;
      close(); hud(); save();
    }, 'primary'));
    if (state.tick === 0 && !state.tiles.some(tile => tile.order)) {
      put(action('Выбрать старт и карту', '', () => openNewExpedition()));
    }
  }
  function stockpileControls(pos) {
    const tile = state.tiles[pos];
    const filter = tile.stockpileFilter ?? 'all', priority = tile.stockpilePriority ?? false;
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
    const change = (nextFilter, nextPriority) => {
      if (!C.setStockpileRules(state, pos, nextFilter, nextPriority)) return;
      const scroll = body.scrollTop;
      save(); paintSheet(); body.scrollTop = scroll;
    };
    section('Хранить в этой зоне');
    const filters = el('div', undefined, 'settings-options');
    const foodTypes = el('details', undefined, 'zone-options');
    foodTypes.append(el('summary', 'Отдельные виды еды'));
    const specific = el('div', undefined, 'settings-options');
    for (const [id, label] of Object.entries(C.stockpileFilters)) {
      const foodOnly = ['ingredients', 'meals', 'preserved'].includes(id);
      (foodOnly ? specific : filters).append(settingOption(label, filter === id, () => change(id, priority)));
      if (foodOnly && filter === id) foodTypes.open = true;
    }
    foodTypes.append(specific);
    put(filters, foodTypes);
    section('Приоритет склада');
    const priorities = el('div', undefined, 'settings-options');
    priorities.append(settingOption('Обычный', priority === false, () => change(filter, false)),
      settingOption('Сначала сюда', priority === true, () => change(filter, true)),
      settingOption('Запасной', priority === 'reserve', () => change(filter, 'reserve')));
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
      const button = action(zone.name || 'Склад ' + zone.id, C.stockpileFilters[zone.filter], () => {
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
        const text = C.stockpileFilters[zone.filter] + ' · ' + zone.occupied + ' / ' + zone.cells +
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
  function fieldControls(pos) {
    const tile = state.tiles[pos];
    const chosen = C.fieldCrop(tile);
    const panel = el('details', undefined, 'zone-options');
    panel.append(el('summary', 'Следующий посев · ' + C.fieldCrops[chosen].name));
    const choices = el('div', undefined, 'crop-choices');
    for (const [id, crop] of Object.entries(C.fieldCrops)) {
      const button = action(crop.name, crop.text + '.', () => {
        if (C.setFieldCrop(state, pos, id)) save();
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
    const rows = new Map(zones.map(zone => {
      const button = action('Поле ' + zone.id, C.fieldCrops[zone.crop].name, () => {
        const current = C.fieldDirectory(state).find(entry => entry.id === zone.id);
        if (!current) return;
        target = current.pos;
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
      for (const zone of current) {
        const button = rows.get(zone.id);
        const change = zone.nextCrop && zone.nextCrop !== zone.crop;
        const status = [(change ? 'Следующий посев · ' : '') + C.fieldCrops[zone.crop].name, zone.ripe ? 'созрело · ' + zone.ripe :
          zone.next !== null ? 'до ближайшего сбора ' + tripHours(zone.next) + (change ? ' (' + C.fieldCrops[zone.nextCrop].name.toLowerCase() + ')' : '') : '',
          zone.empty ? 'ждут посева · ' + zone.empty : '', zone.queued ? 'в плане · ' + zone.queued : ''].filter(Boolean).join(' · ');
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
      target = pos;
      view.follow = null;
      recenter(pos);
      open('tile');
    };
    put(empty, list);
    updatePanel = () => {
      const entries = C.constructionQueue(state);
      const positions = entries.map(entry => entry.pos).join(',');
      const reordered = positions !== order;
      if (reordered) {
        order = positions;
        const active = new Set(entries.map(entry => entry.pos));
        for (const [pos, row] of rows) if (!active.has(pos)) { row.button.remove(); rows.delete(pos); }
        empty.hidden = entries.length > 0;
        list.hidden = !entries.length;
      }
      entries.forEach(({ pos, type, urgent, clearing, progress, supply }, i) => {
        let row = rows.get(pos);
        const received = supply?.received ?? 0, required = supply?.required ?? 0;
        if (!row || row.type !== type || row.urgent !== urgent || row.clearing !== clearing || row.progress !== progress ||
            row.received !== received || row.required !== required) {
          const status = clearing ? 'Нужна расчистка' : [
            received ? supplyProgress(type, supply) : '', progress ? progress + '% готово' : ''
          ].filter(Boolean).join(' · ') || 'Чертёж';
          const detail = urgent ? 'Срочно · ' + status : status;
          if (!row) {
            row = { button: action(C.project(type).name, detail, () => inspect(pos)) };
            rows.set(pos, row);
          } else {
            if (row.type !== type) row.button.firstElementChild.textContent = C.project(type).name;
            if (row.detail !== detail) row.button.lastElementChild.textContent = detail;
          }
          Object.assign(row, { type, urgent, clearing, progress, received, required, detail });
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
  function zoneControls(zone) {
    const tools = el('div', undefined, 'settings-options');
    tools.append(action('Расширить зону', '', () => selectTool('expandZone', false, undefined, zone), '', !!state.result),
      action('Сократить зону', zone.type === 'field' ? 'Убрать посевы с выбранных клеток' : '',
        () => selectTool('trimZone', false, undefined, zone), '', !!state.result));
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
    put(tools, remove, confirm);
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
      }, entry.ending === 'rescue' || entry.ending === 'thaw' ? 'friend' : ''));
    }
  }
  function journalEntry(entry) {
    const line = el('div', undefined, 'entry ' + entry.kind);
    line.append(el('small', 'День ' + C.day(entry)), el('span', entry.text));
    return line;
  }
  function paintJournal() {
    title('Летопись');
    const filters = {
      all: ['Всё', () => true], people: ['Люди', entry => entry.scope === 'people'],
      trails: ['Походы', entry => entry.scope === 'trails' || entry.kind === 'journey'],
      alerts: ['Тревоги', entry => entry.kind === 'bad']
    };
    const controls = el('div', undefined, 'journal-filters');
    controls.setAttribute('aria-label', 'Фильтр летописи');
    controls.setAttribute('role', 'group');
    const list = el('div', undefined, 'journal-entries');
    function showEntries() {
      const [, matches] = filters[journalFilter];
      const entries = state.log.filter(matches);
      list.replaceChildren(...(entries.length ? entries.map(journalEntry) : [el('p', 'Записей пока нет.')]));
      for (const button of controls.children) button.setAttribute('aria-pressed', button.dataset.filter === journalFilter);
    }
    for (const [id, [label]] of Object.entries(filters)) {
      const button = el('button', label);
      button.dataset.filter = id;
      button.onclick = () => { journalFilter = id; showEntries(); };
      controls.append(button);
    }
    put(controls, list);
    showEntries();
  }
  function paintReport() {
    title('Экспедиция ' + report.number);
    description(C.endings[report.ending] + ' · ' + plural(report.survived, ['день', 'дня', 'дней']) + ' · ' + report.embers + ' углей');
    const code = el('p', 'Код карты ');
    code.append(el('code', C.codeFor(report.seed, report.mapVersion), 'seed-code'));
    put(code);
    section('Поселенцы');
    for (const person of report.party) description(person.name + ' · ' + (person.dead ? 'Погиб в долине' :
      C.jobs[person.job] + ' · ' + plural(person.perks, ['способность', 'способности', 'способностей'])));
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
  function openNewExpedition(replay) {
    const options = replay ?? state;
    scenario = options.scenario ?? 'pioneers';
    profession = options.profession ?? 'build';
    mode = options.mode ?? 'valley';
    kit = options.kit ?? 'balanced';
    seedCode = replay ? C.codeFor(replay.seed, replay.mapVersion) : '';
    open('new');
  }
  function startRun(options, seed) {
    state = Sim.create(seed ?? randomSeed(state.seed), meta, options);
    C = Sim.forMap(state.mapVersion);
    A.setMap(C);
    view.min = Math.min(view.width / (A.WIDTH + A.T), view.height / (A.HEIGHT + A.T));
    effects = [];
    journalFilter = 'all';
    view.follow = null;
    peopleKey = ''; selected = null; selectedGroup.clear(); selectedAnimal = null; stopPlacement();
    elapsed = 0; hasAdvanced = false;
    workPerson = workBranch = gearPerson = null; patrolDen = null;
    lastLog = state.log[0]; readJournal();
    close(); updateDraft(); message(''); recenter(C.campPosition(state), true); hud(); save();
  }
  function paintNew() {
    title('Новая экспедиция');
    const size = el('p');
    function updateSize() {
      const { W, H } = Sim.forMap(C.mapFromCode(seedCode)?.mapVersion ?? 3);
      size.textContent = 'Карта · ' + W + ' × ' + H + ' клеток';
    }
    updateSize(); put(size);
    section('Зима');
    const profiles = el('div', undefined, 'columns profiles');
    for (const [id, profile] of Object.entries(C.modes)) {
      if (!profile.unlock || meta.unlocked.includes(profile.unlock)) {
        profiles.append(action(profile.name, profile.text, () => { mode = id; paintSheet(); }, mode === id ? 'chosen' : ''));
      }
    }
    put(profiles);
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
    put(label, feedback, action('Разжечь огонь', '', () => {
      const map = seedCode.trim() ? C.mapFromCode(seedCode) : undefined;
      if (map === null) {
        input.setAttribute('aria-invalid', 'true');
        feedback.textContent = 'Введите код из архива, например 3-JR.';
        input.focus();
        return;
      }
      startRun({ scenario, profession, mode, kit, mapVersion: map?.mapVersion }, map?.seed);
    }, 'primary'));
  }
  function paintSheet() {
    updateAnimalCard = null;
    updatePanel = null;
    penPreview = null;
    body.replaceChildren();
    body.scrollTop = 0;
    sheet.dataset.panel = panel;
    $('sheet-title').toggleAttribute('autofocus', panel === 'perk');
    if (panel === 'perk') $('sheet-title').tabIndex = -1;
    else $('sheet-title').removeAttribute('tabindex');
    $('close').hidden = guarded();
    if (panel === 'saveConflict') {
      title('Сохранение обновилось');
      description('Другая вкладка сохранила экспедицию. Загрузите её последние данные, чтобы продолжить.');
      put(action('Загрузить сохранение', '', () => window.location.reload(), 'primary'));
    } else if (panel === 'threat') paintThreat();
    else if (panel === 'defense') paintDefense();
    else if (panel === 'defensePost') paintDefensePost();
    else if (panel === 'triage') paintTriage();
    else if (panel === 'research') paintResearch();
    else if (panel === 'stockpiles') paintStockpiles();
    else if (panel === 'fields') paintFields();
    else if (panel === 'workBranch') paintWorkBranches();
    else if (panel === 'bedOwners') paintBedOwners();
    else if (panel === 'menu') {
      title('Янтарная долина');
      put(action('Перезапустить забег', 'Начать заново на случайной карте', () => open('restart')));
      if (!state.result) {
        if (state.tick === 0 && !state.trails.active && !state.tiles.some(tile => tile.order) && state.log.length === 1) {
          put(action('Настроить первый забег', 'Выбрать зиму, старт и карту', () => openNewExpedition()));
        }
        put(action('Назначить работы', 'Приоритеты поселенцев и уровень навыков', () => openWork()));
        put(action('План обороны', 'Распределить поселенцев по клеткам', openDefense));
        put(action('Исследования', 'Открыть новые постройки', openResearch));
        put(action('Раненые и больные', 'Спасение и восстановление поселенцев', () => open('triage')));
        put(action('Домашние животные', 'Загоны и приручённые животные', () => open('livestock')));
        put(action('Завершить экспедицию', 'Текущий забег закончится. Угли за пройденные дни сохранятся.', () => open('abandon')));
      } else put(action('Подготовить экспедицию', '', () => openNewExpedition()));
      put(action('Архив экспедиций', '', () => open('archive')));
      put(action('Графика', graphicsModes[settings.graphics].name, () => open('graphics')));
      if (audio?.supported) put(action(settings.sound ? 'Звук включён' : 'Звук выключен', 'Ветер, осадки и звуки событий', () => {
        settings.sound = !settings.sound;
        audio.setEnabled(settings.sound);
        save(); paintSheet();
      }, settings.sound ? 'chosen' : ''));
      if (audio?.supported) put(action(settings.music ? 'Музыка включена' : 'Музыка выключена',
        'Музыка лагеря, ночи и боя', () => {
          settings.music = !settings.music;
          audio.setMusic(settings.music);
          save(); paintSheet();
        }, settings.music ? 'chosen' : ''));
      put(action('Управление', 'Жесты и распорядок лагеря', () => open('help')));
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
      }
    } else if (panel === 'crew') {
      title('Лагерь');
      description(C.living(state).length + ' живых · ' + plural(C.shelters(state), ['место для сна', 'места для сна', 'мест для сна']));
      const roomBeds = C.indoorBeds(state).length;
      if (roomBeds) description('Кровати в закрытых комнатах · ' + roomBeds);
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
        seasonControls();
        section('Паёк лагеря');
        const rations = el('div', undefined, 'columns');
        for (const [id, plan] of Object.entries(C.rations)) {
          rations.append(action(plan.name, plan.text, () => {
            C.setRations(state, id); save(); paintSheet();
          }, (state.rations ?? 'full') === id ? 'chosen' : ''));
        }
        put(rations);
      }
    } else if (panel === 'work') {
      paintWork();
    } else if (panel === 'help') {
      title('Как выжить');
      description('Кнопка ▶ запускает время. Поселенцы сами едят, отдыхают и берут работу. В лагере можно назначить приоритеты каждому человеку. Выключенная работа остаётся в очереди для остальных.');
      description('Перетаскивайте карту одним пальцем. Разводите два пальца для увеличения. Касание клетки показывает её содержимое, касание портрета открывает историю поселенца.');
      description('Кнопка с четырьмя углами скрывает или возвращает панели. Кнопка с прицелом возвращает камеру к месту высадки.');
      description('В «Стройке» проведите контур стен, поставьте дверь и отметьте спальные места внутри. Крыша появится над закрытой комнатой с доступом через дверь. Размечайте посевы и склады в разделе «Зоны».');
      description('В разделе «Походы» можно отправить поселенца за припасами. Пока он в пути, его работу выполняют остальные.');
      description('Развивайте лагерь сколько угодно. Зима сменяется оттепелью. Угли за завершённую экспедицию открывают наследие для новых забегов.');
      section('Клавиатура');
      description(`Пробел — пауза · 1–${maxSpeed} — скорость · WASD или стрелки — камера · Shift — быстрее · Home — к месту высадки.`);
      description('Tab — стройка · B — копия выбранной постройки · Q / E — поворот · C — отмена · X — разборка · H — рубка · J — ягоды · G — добыча · Y — расчистка.');
      description('Колесо и Page Up / Page Down меняют масштаб. Протяните средней кнопкой для перемещения камеры или щёлкните ею, чтобы повернуть чертёж.');
      description('Выделите поселенцев рамкой левой кнопкой мыши или добавьте их через Shift + щелчок. Запятая и точка перебирают поселенцев. R переключает боевой режим для выбранных.');
      description('Правый клик задаёт путь, Shift + правый клик добавляет точку. Esc отменяет инструмент или закрывает окно.');
      description('F1 — работы · F4 — домашние животные · F5 — живность и рудники · F7 — походы · F8 — карта · F9 — летопись.');
    } else if (panel === 'restart') {
      title('Перезапустить забег?');
      description('Начнётся новый забег на случайной карте. Стартовые условия, наследие и настройки сохранятся.');
      put(action('Начать заново', '', () => {
        const { scenario, profession, mode, kit } = state;
        startRun({ scenario, profession, mode, kit });
      }, 'primary'), action('Отмена', '', () => open('menu')));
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
        const button = action(b.name, (b.cost ? b.cost + supplyName(id) : 'Без затрат') + ' · ' + b.text,
          () => queueBuild(buildingAt, id), 'build-option');
        const labels = el('span');
        labels.append(...button.childNodes);
        button.append(A.buildThumb(id), labels);
        put(button);
      }
    } else if (panel === 'buildQueue') paintConstructionQueue();
    else if (panel === 'materials') {
      title('Запасы материалов');
      const foodSummary = el('p');
      put(foodSummary);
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
        const { foodDays, foodLoose } = C.foodOutlook(state);
        const roofed = C.roofedFood(state);
        const summary = 'Запас еды · ' + reserveLabel(foodDays) + (foodLoose ? ' · ждёт переноски ' + foodLoose : '') +
          (roofed ? ' · под крышей ' + roofed : '');
        if (foodSummary.textContent !== summary) foodSummary.textContent = summary;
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
        if (kitchen < 0) put(action('Поставить кухонный стол', '2 клетки · 6 древесины · автоматическая готовка', () => selectTool('kitchen')));
        else put(action('Найти кухонный стол', '', () => {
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
      const zone = C.zoneAt(state, target);
      const parts = C.buildingCells(state, target).slice(1);
      const plan = C.blueprint(tile);
      const clearingPart = () => parts.find(pos => state.tiles[pos].order);
      const tileState = () => [tile.type, tile.order, tile.afterCut, tile.delivered, tile.buildCost, tile.smelt, tile.floor, tile.stockpile, tile.rotation, tile.orderRotation, tile.buried,
        tile.variant, ...parts.map(pos => state.tiles[pos].order), state.tick < tile.ready, JSON.stringify(C.stackAt(state, target)),
        ...state.piles.filter(pile => pile.pos === target).map(pile => pile.key + pile.amount)].join('|');
      const originalTile = tileState();
      let progress, refreshStation;
      const cover = el('p', undefined, 'shelter-status');
      const refreshCover = () => {
        const shelter = C.shelterAt(state, target);
        cover.hidden = shelter === 'outside' && !['bed', 'sleepSpot', 'hospitalBed', 'stove'].includes(tile.type);
        const text = 'Укрытие · ' + shelterLabels[shelter];
        if (cover.textContent !== text) cover.textContent = text;
      };
      updatePanel = () => {
        refreshCover();
        if (originalTile !== tileState()) {
          const scroll = body.scrollTop;
          paintSheet(); body.scrollTop = scroll;
        } else {
          if (progress) {
            const percent = Math.floor((tile.buildWork ?? 0) / C.project(C.blueprint(tile)).time * 100);
            const detail = 'Готовность ' + percent + '%';
            if (progress.textContent !== detail) progress.textContent = detail;
          }
          refreshStation?.();
        }
      };
      title(tile.stockpile ? 'Складская зона' : zone?.type === 'field' ? C.builds.field.name :
        tile.floor && ['grass', 'stump', 'path'].includes(tile.type) ? C.builds[tile.floorKind ?? 'floor'].name :
        tile.type === 'tree' && tile.biome === 'birch' ? 'Берёза' : C.berryBush(tile) ? 'Ягодный куст' : tileLabels[tile.type] ?? C.builds[tile.type]?.name);
      put(cover);
      refreshCover();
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
        for (const pile of piles) description(pile.amount + ' ' + C.cargoLabel(state, pile.key) + (pile.urgent ? ' · срочно' : ''));
        if (piles.some(pile => !pile.urgent)) put(action('Перенести в первую очередь', '', () => {
          if (C.prioritizePile(state, target)) save();
          paintSheet();
        }, '', !!state.result));
        missingWorker('haul');
      }
      const stored = C.stackAt(state, target);
      if (stored) {
        section('Хранится в ячейке');
        description(stored.amount + ' / ' + C.stackLimit(stored.key) + ' ' + C.cargoLabel(state, stored.key));
      }
      if ([...piles, stored].some(item => Object.hasOwn(C.carcasses, item?.key))) cargoButchering();
      if (tile.stockpile) {
        refreshStation = stockpileControls(target);
      }
      if (zone?.type === 'field') fieldControls(target);
      if (zone) zoneControls(zone);
      if (tile.order) {
        const job = C.project(tile.order) ? 'build' : tile.order;
        const clearing = tile.afterCut || state.tiles[clearingPart()]?.order;
        const orderName = C.project(plan)?.name ?? C.gathering[tile.order]?.name ??
          (job === 'clearPlants' ? 'Срезать растения' : job === 'forage' ? 'Сбор ягод' : 'Рубка');
        description('В очереди · ' + orderName);
        if (clearing) description('Сначала поселенцы расчистят место под постройку.');
        const labor = el('p');
        put(labor);
        const refreshZone = refreshStation;
        refreshStation = () => {
          refreshZone?.();
          const worker = C.campCrew(state).find(c => c.task?.pos === target && c.task.job === job);
          const text = worker ? worker.name + ' · ' + (worker.task.path.length && !worker.task.input ? 'Идёт к клетке' : taskLabel(worker.task)) : '';
          labor.hidden = !text;
          if (labor.textContent !== text) labor.textContent = text;
        };
        refreshStation();
        missingWorker(C.workType(state.tiles[clearingPart()]?.order ?? job, tile.order));
        if (plan) {
          const spec = C.project(plan);
          if (!clearing) {
            progress = el('p', 'Готовность ' + Math.floor((tile.buildWork ?? 0) / spec.time * 100) + '%');
            put(progress);
          }
          const supply = C.buildingSupply(state, target);
          if (supply?.received) description(supplyProgress(plan, supply));
          else if (spec.cost && state.stock[C.material(plan)] < spec.cost)
            description('По чертежу нужно до ' + spec.cost + supplyName(plan));
          put(action(tile.urgent ? 'Снять срочность' : 'Сделать срочным', '', () => {
            if (C.prioritizeOrder(state, target)) save();
            paintSheet();
          }));
        }
        if (plan && C.canPlace(state, target, 'door'))
          put(action('Заменить чертёж дверью', '3 древесины', () => queueBuild(target, 'door')));
        if (plan && C.canPlace(state, target, 'fenceGate'))
          put(action('Заменить чертёж калиткой', '2 древесины', () => queueBuild(target, 'fenceGate')));
        if (!plan && C.plantJob(tile) === tile.order) put(action('Выбрать постройку', 'После расчистки', () => open('build', target)));
        put(action('Снять задание', '', () => { C.setOrder(state, target, null); save(); close(); }));
      } else if (tile.type === 'grave') {
        const deceased = state.colonists.find(c => c.id === tile.buried);
        description(deceased ? 'Здесь покоится ' + deceased.name + '.' : 'Свободное место для погребения. Приказ можно отдать в карточке тела.');
      } else if (tile.type !== 'pen' && (C.modular.includes(tile.type) || (tile.floor && ['grass', 'stump', 'path'].includes(tile.type)))) {
        if (tile.type === 'bed' || tile.type === 'sleepSpot') {
          description(C.indoorFurniture(state, tile.type).includes(target) ? 'Спальное место под крышей.' :
            'Здесь можно спать. Стены и дверь защитят спящего от непогоды.');
          const owner = el('p');
          put(owner, action('Назначить спальное место', '', () => open('bedOwners'), '', !!state.result));
          refreshStation = () => {
            const person = C.bedOwner(state, target);
            const text = person ? 'Закреплено · ' + person.name : 'Общее спальное место';
            if (owner.textContent !== text) owner.textContent = text;
          };
          refreshStation();
          if (tile.type === 'sleepSpot') put(action('Поставить кровать', '4 древесины · лучше восстанавливает силы', () => queueBuild(target, 'bed')));
        } else if (tile.type === 'table') {
          description(C.indoorFurniture(state, 'table').includes(target) ?
            'Трапеза за этим столом под крышей дополнительно поднимает настроение.' : 'Поселенцы приходят сюда с готовой едой и занимают свободные места.');
          const status = el('p');
          put(status);
          refreshStation = () => {
            const diners = C.campCrew(state).filter(c => c.task?.job === 'eat' && !c.task.ground && c.task.pos === target);
            const seated = diners.filter(c => c.task.eating);
            const text = seated.length ? 'За столом · ' + seated.map(c => c.name).join(', ') :
              diners.length ? 'Идут к столу · ' + diners.map(c => c.name).join(', ') : '';
            status.hidden = !text;
            if (status.textContent !== text) status.textContent = text;
          };
          refreshStation();
        } else if (tile.type === 'shelf') description(C.indoorFurniture(state, 'shelf').includes(target) ?
          'На полке защищены от порчи 8 порций. Под крышей лагеря теперь помещается ' + C.protectedFood(state) + ' порций.' :
          'Поставьте полку в закрытой комнате с доступным входом, чтобы хранить еду.');
        else if (tile.type === 'hospitalBed') description(C.indoorFurniture(state, 'hospitalBed').includes(target) ?
          'Здесь быстрее восстанавливается здоровье. Лекарство даёт дополнительно 12 здоровья.' :
          'Больничная кровать работает в закрытой комнате с доступным входом.');
        else if (tile.type === 'lamp') description('Светильник освещает ближайшие клетки после заката.');
        else if (C.entrances.includes(tile.type)) {
          const status = el('p');
          put(status);
          const hold = action('Держать открытой', tile.type === 'fenceGate' ? 'Открытая калитка выпускает животных из загона.' :
            'Закрытая дверь сохраняет тепло и сдерживает диких зверей.', () => {
            if (C.setDoorHold(state, target, !tile.doorHold)) { save(); refreshStation(); }
          });
          put(hold);
          refreshStation = () => {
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
        else if (tile.type === 'stove') description('Жаровня защищает от мороза в закрытой комнате.');
        else if (tile.floor && !C.indoorTiles(state)[target]) description('Пол под открытым небом.');
        if (C.furniture.includes(tile.type) && !tile.floor) {
          put(action('Настелить пол', '1 древесина', () => queueBuild(target, 'floor')));
        } else if (tile.floor && ['grass', 'stump', 'path'].includes(tile.type)) {
          put(action('Выбрать постройку', '', () => open('build', target)));
        }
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
        put(action('Выбрать постройку', '', () => open('build', target)));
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
            (growing ? ' · до сбора около ' + tripHours(crop.remaining) : '');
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
        description('Плавильня сама берётся за металл для чертежей. Партия даёт 2 слитка и расходует 2 руды и 1 древесину.');
        if (tile.smelt) {
          description('В очереди · ' + C.recipes[tile.smelt].name);
          put(action('Отменить плавку', '', () => { C.setSmelt(state, target, null); save(); paintSheet(); }));
        } else for (const [metal, recipe] of Object.entries(C.recipes)) {
          put(action(recipe.name, C.smeltable(state, metal) ? 'Материалов хватает' : 'Ждёт руду и древесину', () => {
            if (C.setSmelt(state, target, metal)) save();
            paintSheet();
          }));
        }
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
        description('Повар приносит продукты со склада или подбирает их поблизости. Готовые блюда остаются рядом со столом.');
        const supplies = el('p'), meatSummary = el('p'), status = el('p');
        put(supplies, meatSummary, status);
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
          const diners = crew.filter(person => person.task?.job === 'eat' && !person.task.ground && person.task.pos === target && person.task.eating);
          const meals = C.mealCount(state);
          const goal = C.kitchenMealTarget(state, target, crew.length);
          const dried = C.driedStock(state);
          const counts = 'Сырая еда: ' + (state.stock.food - dried) + (dried ? ' · Сушёное мясо: ' + dried : '') +
            ' · Готовые блюда: ' + meals + (goal ? ' / ' + goal : '');
          const meat = C.meatStock(state);
          const meatList = Object.entries(meat).map(([key, amount]) => C.meats[key].name + ' · ' + amount).join(', ');
          const next = diners.length ? 'За столом: ' + diners.map(person => person.name).join(', ') + '.' :
            !goal ? 'Готовка приостановлена.' :
            cook ? cook.name + ' · ' + taskLabel(cook.task) :
            meals >= goal ? 'Запас готовых блюд собран.' :
            !state.stock.food ? 'Ждёт сырую еду.' : 'Ждёт повара или прохода к продуктам.';
          if (supplies.textContent !== counts) supplies.textContent = counts;
          meatSummary.hidden = !meatList;
          if (meatSummary.textContent !== meatList) meatSummary.textContent = meatList;
          if (status.textContent !== next) status.textContent = next;
        };
        refreshStation();
        missingWorker('cook');
      } else if (tile.type === 'pen') {
        const detail = el('p'), feed = el('p'), animals = el('div');
        put(detail, feed, animals, action('Домашние животные', '', () => open('livestock')));
        let listed;
        refreshStation = () => {
          const area = C.penInfo(state, target);
          penPreview = area?.cells ?? null;
          if (!area) return;
          const text = area.open ? 'Ограда разомкнута. Закройте проходы по периметру.' : !area.access ? 'Нужна калитка или дверь в ограде.' :
            !area.capacity ? 'Для одной козы нужно четыре свободные клетки.' :
              area.animals.length + ' / ' + area.capacity + ' животных · ' + area.cells.size + ' кл.';
          if (detail.textContent !== text) detail.textContent = text;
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
      if (!tile.order && C.plantJob(tile)) {
        const tree = tile.type === 'tree';
        put(action(tree ? 'Пометить для рубки' : 'Срезать растение', tree ? 'Заготовить древесину' : 'Освободить клетку для стройки', () => {
          const queued = C.queuePlacement(state, [target], tree ? 'chopArea' : 'clearArea');
          close();
          if (queued) save();
          message(queued ? (tree ? 'Дерево отмечено для рубки' : 'Расчистка добавлена в очередь') : 'К клетке нужен проход от лагеря.');
        }, tree ? 'primary' : '', !!state.result));
        if (tile.type !== 'grass') put(action('Выбрать постройку', 'Поселенцы расчистят место перед стройкой', () => open('build', target)));
      }
      if (C.canPlace(state, target, 'dismantle')) {
        put(action('Разобрать', 'Поселенец освободит место и вернёт часть материалов', () => queueBuild(target, 'dismantle')));
      }
    } else if (panel === 'person') {
      const c = state.colonists.find(p => p.id === selected);
      title(c.name + ' · ' + C.jobs[c.job]);
      const portrait = el('div', undefined, 'person-heading');
      portrait.append(portraitFor(c), el('p', c.bio));
      put(portrait);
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
      const draftButton = action(c.drafted ? 'Снять боевой режим' : 'Боевой режим', '', toggleDraft);
      draftButton.setAttribute('aria-keyshortcuts', 'R');
      const move = action('Указать клетку для перемещения', '', () => {
        moveTargeting = 'move';
        close(); message('Укажите клетку для перемещения', true);
      });
      put(draftButton, move);
      description(C.traits[c.trait].join(' · '));
      const activity = el('p'), cargo = el('p'), cover = el('p', undefined, 'shelter-status');
      put(activity, cargo, cover);
      const urgent = action('Спасти в первую очередь', 'Когда рядом безопасно, медики возьмутся за него первым', () => {
        if (C.prioritizeRescue(state, c.id)) { save(); updatePanel(); }
      });
      put(urgent);
      const care = action('Отправить на восстановление', 'Займёт безопасное место и отдохнёт до улучшения', () => {
        if (C.setRecovery(state, c.id, !C.isRecovering(c))) {
          save(); hud(); updatePanel();
        }
      });
      put(care);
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
      put(destination, work, gear, bed, follow);
      const stats = el('div', undefined, 'stats');
      const vitals = [];
      for (const [label, key, low] of [['Здоровье', 'hp', 55], ['Настроение', 'mood', 35], ['Силы', 'energy', 25], ['Голод', 'hunger', -1]]) {
        const row = el('div', undefined, 'stat');
        const amount = el('b'), bar = meter(0, false);
        row.append(el('span', label), amount, bar);
        stats.append(row);
        vitals.push(() => {
          const value = Math.round(c[key]);
          if (amount.textContent !== value + '%') {
            amount.textContent = value + '%';
            bar.firstElementChild.style.width = value + '%';
            bar.classList.toggle('warning', value < low || (key === 'hunger' && value > 47));
          }
        });
      }
      updatePanel = () => {
        const trip = C.journeyOf(state, c);
        const casualty = C.casualtyStatus(state, c);
        const text = c.dead ? 'Погиб в долине' : casualty ? casualtyText(casualty) : trip ? tripState(trip) :
          (c.sick ? condition(c) + ' · ' : '') + taskLabel(c.task);
        if (activity.textContent !== text) activity.textContent = text;
        draftButton.hidden = !!(state.result || c.dead || casualty || trip);
        move.hidden = draftButton.hidden || !c.drafted;
        urgent.hidden = !casualty || !!state.result;
        if (casualty) {
          const label = casualty.urgent ? 'Снять приоритет спасения' : 'Спасти в первую очередь';
          if (urgent.firstElementChild.textContent !== label) urgent.firstElementChild.textContent = label;
          urgent.classList.toggle('chosen', casualty.urgent);
          urgent.setAttribute('aria-pressed', casualty.urgent);
        }
        cover.hidden = c.dead || C.away(state, c);
        if (!cover.hidden) {
          const shelter = 'Укрытие · ' + shelterLabels[C.shelterAt(state, c.pos)];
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
        const kit = c.gear === 'sling' && (c.drafted || c.task?.job === 'guard') ?
          C.equipment.sling.name + ' · точки на карте показывают свободную линию броска' : C.equipment[c.gear]?.name ?? 'Нет надетого снаряжения';
        if (gear.lastElementChild.textContent !== kit) gear.lastElementChild.textContent = kit;
        follow.hidden = c.dead || C.away(state, c);
        vitals.forEach(update => update());
      };
      updatePanel();
      body.append(stats);
      const contacts = state.colonists.filter(other => other !== c).sort((a, b) => C.bond(state, c, b) - C.bond(state, c, a));
      if (contacts.length) {
        section('Отношения');
        const list = el('div', undefined, 'relations');
        for (const other of contacts) {
          const score = C.bond(state, c, other);
          const effect = other.dead ? 'Погиб в долине' : score >= 3 ? 'Рядом работают на 10% быстрее' :
            score <= -3 ? 'Рядом падает настроение' : '';
          const label = C.bondLabel(score) + (effect ? ' · ' + effect : '');
          list.append(action(other.name, label, () => focusPerson(other.id, true),
            score >= 3 ? 'friend' : score <= -3 ? 'tension' : ''));
        }
        put(list);
      }
      section('Навыки');
      for (const [job, info] of Object.entries(C.workTypes)) {
        const skill = c.skills[job];
        if (skill.level > 1 || skill.xp) {
          description(info.name + ' · ур. ' + skill.level + ' · ' + skill.xp + '/' + C.xpTarget(skill.level) + ' опыта');
        }
      }
      if (c.perks.length) {
        section('Способности');
        for (const id of new Set(c.perks)) {
          const perk = C.perks.find(p => p.id === id);
          const rank = c.perks.filter(key => key === id).length;
          put(perkCard(perk, rank));
        }
      }
    } else if (panel === 'trails') {
      paintTrails();
    } else if (panel === 'route') {
      paintRoute();
    } else if (panel === 'journal') {
      paintJournal();
    } else if (panel === 'perk') {
      const offer = state.offers[0];
      const c = state.colonists.find(p => p.id === offer.id);
      title('Новый уровень');
      const header = el('div', undefined, 'perk-hero');
      const character = el('div', undefined, 'perk-character');
      character.append(el('strong', c.name), el('span', C.workTypes[offer.job].name + ' · уровень ' + offer.level));
      header.append(portraitFor(c), character);
      const options = el('div', undefined, 'perk-options');
      for (const id of offer.cards) {
        const perk = C.perks.find(p => p.id === id);
        const rank = 1 + c.perks.filter(key => key === id).length;
        options.append(perkCard(perk, rank, () => {
          if (C.pick(state, id)) {
            save(); hud();
            if (state.offers.length) paintSheet();
            else close();
          }
        }));
      }
      put(header, el('p', 'Выбери одну способность', 'perk-instruction'), options);
      if (sheet.open) $('sheet-title').focus({ preventScroll: true });
    } else if (panel === 'event') {
      const resolve = choice => {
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
        title(incident.title); description(incident.text);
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
      title(state.result.ending === 'rescue' ? 'Помощь пришла' : state.result.won ? 'Лагерь выстоял' : 'Экспедиция завершена');
      description('Дней пережито · ' + state.result.survived + '. Углей получено · ' + state.result.embers + '.');
      const survivors = C.living(state).map(c => c.name);
      const fallen = state.colonists.filter(c => c.dead).map(c => c.name);
      if (survivors.length) description('Выжили · ' + survivors.join(', '));
      if (fallen.length) description('Погибли в долине · ' + fallen.join(', '));
      if (state.trails.completed.length) description('Осмотрено мест · ' + state.trails.completed.length);
      put(action('Наследие', 'Потратить угли на новые возможности', () => open('legacy'), 'primary'),
        action('Подготовить экспедицию', '', () => openNewExpedition()),
        action('Прочитать летопись', '', () => open('journal')));
    } else if (panel === 'new') {
      paintNew();
    } else if (panel === 'archive') {
      paintArchive();
    } else if (panel === 'report') {
      paintReport();
    }
  }
  function seasonControls() {
    section('Приоритет работ');
    const grid = el('div', undefined, 'columns');
    for (const [id, label] of Object.entries(C.focusLabels)) {
      grid.append(action(label, '', () => { state.focus = id; save(); paintSheet(); }, state.focus === id ? 'chosen' : ''));
    }
    body.append(grid);
  }
  document.querySelectorAll('i[data-icon]').forEach(i => A.icon(i, i.dataset.icon));
  function toggleTime() {
    if (state.result || saveConflict) return;
    state.pause = !state.pause;
    hud(); save();
  }
  function setSpeed(speed, resume = false) {
    if (state.result || saveConflict) return;
    state.speed = speed;
    if (resume) state.pause = false;
    hud(); save();
  }
  function centerCamp() { view.follow = null; recenter(C.campPosition(state), true); }
  $('play').onclick = toggleTime;
  $('speed').onclick = () => setSpeed(state.speed % maxSpeed + 1);
  $('center').onclick = centerCamp;
  $('immersive').onclick = () => {
    const hidden = game.classList.toggle('immersive');
    $('immersive').setAttribute('aria-label', hidden ? 'Показать интерфейс' : 'Скрыть интерфейс');
    $('immersive').setAttribute('aria-pressed', hidden);
    A.icon($('immersive').firstElementChild, hidden ? 'collapse' : 'expand');
  };
  $('menu').onclick = () => open('menu');
  $('perk-queue').onclick = () => {
    if (panel === 'perk') close();
    else if (state.offers.length) open('perk');
  };
  $('mission').onclick = () => open('mission');
  $('arrival').onclick = () => open('arrival');
  $('materials').onclick = () => open('materials');
  $('food-supplies').onclick = () => open('materials');
  $('medical-supplies').onclick = () => panel === 'triage' ? close() : open('triage');
  $('notice').onclick = () => { journalFilter = 'all'; open('journal'); };
  $('threat-alert').onclick = () => {
    if (panel === 'threat') close();
    else if (C.threatStatus(state)) open('threat');
  };
  $('close').onclick = close;
  sheet.addEventListener('cancel', e => { e.preventDefault(); if (!guarded()) close(); });
  function backOut() {
    if (guarded()) return true;
    if (sheet.open) close();
    else if (!palette.hidden) { setCatalog(false); selectTab(); }
    else if (placing || moveTargeting) stopPlacement();
    else if (target !== null || selected !== null || view.follow !== null) {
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
  function toggleDraft() {
    if (placing) return;
    const people = selectedSettlers();
    if (!people.length) return;
    const draft = people.some(person => !person.drafted);
    for (const person of people) C.setDraft(state, person.id, draft);
    if (moveTargeting) stopPlacement();
    hud(); save();
    if (panel === 'person') paintSheet();
  }
  function moveSelected(pos, append = false) {
    const moved = selectedSettlers().map(person => C.orderMove(state, person.id, pos, append));
    if (moved.some(Boolean)) {
      moveTargeting = null;
      close(); save(); message(append ? 'Точка добавлена' : 'Приказ получен');
    } else message('Сюда пока нет прохода.', moveTargeting);
  }
  canvas.addEventListener('contextmenu', event => {
    if (placing || moveTargeting || guarded() || (sheet.open && modalPanels.has(panel))) {
      if (backOut()) event.preventDefault();
    } else if (selectedSettlers().some(person => person.drafted)) {
      event.preventDefault();
      moveSelected(mapCell(point(event)), event.shiftKey);
    } else if (backOut()) event.preventDefault();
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
    KeyR: toggleDraft, Comma: () => cycleSettler(-1), Period: () => cycleSettler(1),
    Home: centerCamp, PageUp: () => zoomCentered(1 / 1.25), PageDown: () => zoomCentered(1.25),
    F1: () => togglePanel('work'), F3: () => panel === 'research' ? close() : openResearch(),
    F4: () => togglePanel('livestock'), F5: () => togglePanel('wildlife'),
    F6: () => panel === 'defense' ? close() : openDefense(),
    F7: () => togglePanel('trails'), F8: overview, F9: () => togglePanel('journal'), F11: () => $('immersive').click()
  };
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const { code } = event;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat && !backOut()) open('menu');
      return;
    }
    if (isEditing(event.target) || state.result || (sheet.open && modalPanels.has(panel))) return;
    if (shiftKey(code)) { heldCameraKeys.add(code); return; }
    if (cameraKeys[code]) {
      event.preventDefault();
      heldCameraKeys.add(code);
      return;
    }
    if (code === 'Space' && event.target instanceof Element && event.target.closest('button:focus-visible, a:focus-visible')) return;
    if (code === 'Tab' && (event.shiftKey || sheet.open || event.target instanceof Element && event.target.closest('button, a'))) return;
    const speed = Number(code.match(/^(?:Digit|Numpad)(\d)$/)?.[1]);
    const speedShortcut = speed >= 1 && speed <= maxSpeed;
    const handler = shortcuts[code];
    if (!speedShortcut && !handler) return;
    event.preventDefault();
    if (event.repeat) return;
    audio?.wake();
    if (speedShortcut) setSpeed(speed, true);
    else handler();
  });
  document.addEventListener('keyup', event => heldCameraKeys.delete(event.code));
  document.addEventListener('focusin', event => { if (isEditing(event.target)) heldCameraKeys.clear(); });
  window.addEventListener('blur', () => heldCameraKeys.clear());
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
      (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right);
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
    if (event.key !== key || nativeSave) return;
    try { if (localStorage.getItem(key) !== browserSave) showSaveConflict(); } catch (_) { /* The save path handles unavailable storage. */ }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { heldCameraKeys.clear(); audio?.suspend(); state.pause = true; hud(); save(); }
    last = null;
  });
  window.addEventListener('pagehide', () => { audio?.suspend(); save(); });
  new ResizeObserver(resize).observe(canvas);
  let drawnAt = -Infinity, effects = [];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const sheetPausesTime = () => sheet.open && modalPanels.has(panel);
  function playWorldSound(event) {
    if (!settings.sound || !view.scale) return;
    const x = (event.pos % C.W + .5) * A.T * view.scale + view.x;
    const y = (Math.floor(event.pos / C.W) + .5) * A.T * view.scale + view.y;
    const distance = Math.hypot((x - view.width / 2) / view.width, (y - view.height / 2) / view.height);
    audio?.playEffect(event.sling ? 'sling' : event.kind, Math.max(0, 1 - distance * 1.65));
  }
  function frame(now) {
    const tickMs = C.tickDuration(state);
    if (last !== null) {
      panWithKeyboard(now - last);
      if (sheetPausesTime()) {
        for (const event of effects) event.start += now - last;
      } else if (!state.pause) elapsed += Math.min(80, now - last) * state.speed;
    }
    last = now;
    while (elapsed >= tickMs && !state.pause && !sheetPausesTime()) {
      const stage = state.trails.active?.stage;
      const priorOffer = state.offers[0], offerCount = state.offers.length;
      const nextIncident = state.incidents.next;
      const threatPhase = state.threats.active?.phase;
      const planDispatched = state.threats.active?.planDispatched;
      const research = state.research?.active;
      const rescuePhases = state.colonists.map(rescuePhase);
      if (!C.advance(state, meta)) break;
      elapsed -= tickMs;
      hasAdvanced = true;
      for (const event of C.takeEffects(state)) {
        playWorldSound(event);
        if (event.kind === 'doorOpen' || event.kind === 'doorClose') continue;
        const stack = effects.filter(item => item.pos === event.pos && item.label && now - item.start < 380).length;
        effects.push({ ...event, start: now, duration: event.label ? 1050 : event.kind === 'windup' ? 430 : 250, stack });
      }
      hud();
      if (research && !state.research.active && !palette.hidden) { setCatalog(false); showCatalog(); }
      if (moveTargeting === 'guard' && (!state.threats.active || state.threats.active.phase === 'retreat' || state.result)) {
        stopPlacement();
      }
      if (state.tick - savedAt >= 8 || offerCount !== state.offers.length || priorOffer !== state.offers[0] ||
          state.event || state.result || nextIncident !== state.incidents.next || threatPhase !== state.threats.active?.phase ||
          planDispatched !== state.threats.active?.planDispatched ||
          research !== state.research?.active ||
          state.colonists.some((c, i) => rescuePhase(c) !== rescuePhases[i]) ||
          state.tick === state.signal?.due || stage !== state.trails.active?.stage) save();
      if (state.event || state.result) nextInterrupt();
      else if (panel === 'perk' && priorOffer !== state.offers[0]) {
        if (state.offers.length) paintSheet();
        else close();
      } else {
        updateAnimalCard?.();
        updatePanel?.();
      }
    }
    if (now - drawnAt >= 29 || drawnAt === -Infinity) {
      // Saved positions are settled. After the first tick, pausing freezes the interpolation clock.
      const blend = hasAdvanced ? Math.min(1, elapsed / tickMs) : 1;
      followStep(blend);
      effects = effects.filter(event => now - event.start < event.duration);
      const animal = panel === 'animal' ? selectedAnimal : null;
      const defense = moveTargeting === 'post' || panel === 'defensePost' ? { selected: defensePerson } :
        panel === 'defense' || moveTargeting === 'inspectPosts' || moveTargeting === 'raidShelter' ? {} : null;
      A.render(canvas, state, view, now, blend, selected, animal === null ? target : null, placing, draft, validDraft, effects, reduceMotion.matches,
        settings.graphics, { rotation: placementRotation, group: selectedGroup, selectionBox, zoneEdit,
          penPreview: sheet.open && panel === 'tile' ? penPreview : null, animal, cargo: selectedCargo?.item, body: selectedBody, defense });
      drawnAt = now;
    }
    requestAnimationFrame(frame);
  }
  resize(); hud();
  if (!loadedState || (previousResult && !state.result)) save();
  if (state.event || state.result) nextInterrupt();
  requestAnimationFrame(frame);
})();
