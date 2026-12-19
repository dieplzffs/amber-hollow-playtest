(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyClimate = api;
})(globalThis, function () {
  'use strict';
  const devices = {
    heater: { target: 20, min: 8, max: 26, direction: 1 },
    cooler: { target: 24, min: 16, max: 30, direction: -1 }
  };
  const isDevice = type => Object.hasOwn(devices, type);
  const isFireplace = type => type === 'hearth' || type === 'stove';
  const fireMode = tile => tile.fireMode ?? (tile.type === 'stove' ? 'high' : 'low');
  // One unit of wood buys a finite burn. A hotter fire uses it twice as fast.
  const burnRate = mode => mode === 'high' ? 2 : mode === 'low' ? 1 : 0;
  const burnTime = iron => iron ? 16 : 12;
  const fireTarget = mode => mode === 'high' ? 18 : 13;
  const isLit = tile => isFireplace(tile.type) && (tile.burning ?? (tile.type === 'stove' && tile.fuel == null && fireMode(tile) !== 'off'));
  const settings = tile => ({ target: tile.thermostat?.target ?? devices[tile.type].target,
    enabled: tile.thermostat?.enabled ?? true });
  const round = n => Math.round(n * 10) / 10;

  // The valley's calendar starts at 06:00. Weather and the daily cycle need no random draws.
  function range(phase, winter, weather, chill) {
    const seasonal = phase <= winter ? 14 - phase : 12 + 10 * Math.sin((phase - winter) * Math.PI / winter);
    const mean = weather === 'cold' ? -9 * chill : weather === 'heat' ? 33 :
      seasonal + ({ storm: -5, wind: -4, rain: -3, fog: -2 }[weather] ?? 0);
    const spread = weather === 'heat' ? 7 : ['fog', 'rain', 'storm'].includes(weather) ? 3 : 5;
    return { low: Math.round(mean - spread), high: Math.round(mean + spread) };
  }
  function outside({ low, high }, fraction) {
    return round(low + (high - low) * (.5 + .5 * Math.cos((fraction - .375) * Math.PI * 2)));
  }

  // The sky changes before the ground. All three clocks use half-hour ticks,
  // including when the renderer is paused, reloaded or following a server.
  function ease(ticks, duration) {
    const t = Math.max(0, Math.min(1, ticks / duration));
    return t * t * (3 - 2 * t);
  }
  function transition(s, blend = 1) {
    const front = s.weatherShift, to = s.weather;
    const elapsed = front && s.tick - front.tick;
    if (!front || front.to !== to || typeof front.from !== 'string' ||
        !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 36) {
      return { from:to, to, sky:1, air:1, snow:Number(to === 'cold') };
    }
    const time = Math.max(0, elapsed - 1 + blend);
    const from = front.from;
    const snow = from === to ? Number(to === 'cold') :
      to === 'cold' ? ease(time,20) : from === 'cold' ? 1 - ease(time,36) : 0;
    return { from, to, sky:from === to ? 1 : ease(time,8), air:ease(time,16), snow };
  }

  // Discover rooms on demand. One flood per visited room, shared by all its occupants and appliances.
  function survey(s, outdoor, enclosed, covered, neighbors, sealsRoom, dailyLow) {
    const rooms = new Map();
    function roomAt(pos) {
      if (!enclosed[pos]) return null;
      if (rooms.has(pos)) return rooms.get(pos);
      const room = { area: 0, gaps: 0, draft: false, devices: [], fireplaces: [], vents: new Set(),
        masonry: 0, doors: new Set(), anchor: pos };
      const queue = [pos];
      rooms.set(pos, room);
      for (let i = 0; i < queue.length; i++) {
        const cell = queue[i], tile = s.tiles[cell];
        room.anchor = Math.min(room.anchor, cell);
        if (!covered[cell]) room.gaps++;
        if (isDevice(tile.type)) room.devices.push(cell);
        if (isFireplace(tile.type)) room.fireplaces.push(cell);
        if (['stoneFloor','tileFloor'].includes(tile.floorKind ?? tile.type)) room.masonry++;
        for (const next of neighbors(cell)) {
          if (enclosed[next]) {
            if (!rooms.has(next)) { rooms.set(next, room); queue.push(next); }
          } else if (s.tiles[next].type === 'door') {
            if (neighbors(next).some(n => !covered[n] && !enclosed[n] && !sealsRoom(s.tiles[n]))) {
              room.vents.add(next);
              if (s.tiles[next].doorOpen) room.draft = true;
            } else if (s.tiles[next].doorOpen) room.doors.add(next);
          }
        }
      }
      room.area = queue.length;
      room.cells = queue;
      room.devices.sort((a,b) => a - b);
      room.fireplaces.sort((a,b) => a - b);
      room.coolingLimit = Infinity;
      for (const cell of room.devices) {
        const tile = s.tiles[cell];
        if (tile.type === 'cooler' && settings(tile).enabled) room.coolingLimit = Math.min(room.coolingLimit, settings(tile).target);
      }
      const retained = room.gaps ? .2 : room.draft ? (s.weather === 'wind' ? .12 : .42) : 1;
      // Shade slows the daytime gain. It cannot provide colder air than the night brought.
      room.passive = Math.max(dailyLow, outdoor + (18 - outdoor) * .22 * retained);
      // Appliances store the last shared reading. Merging rooms mixes their air.
      const memory = room.devices.map(cell => s.tiles[cell].air).filter(Number.isFinite);
      if (!memory.length && Number.isFinite(s.roomAir?.[room.anchor])) memory.push(s.roomAir[room.anchor]);
      // Old saves had permanently warm braziers. Preserve the initial reading
      // once, then use the same fuel and heat-loss rules as a new building.
      const old = room.fireplaces.filter(cell => s.tiles[cell].fuel == null && isLit(s.tiles[cell])).length;
      if (old && !memory.length) memory.push(room.passive + Math.max(0,18-outdoor)*.78*retained*Math.min(1,old*12/room.area));
      room.temperature = !room.gaps && memory.length ? round(memory.reduce((a,b) => a + b) / memory.length) : round(room.passive);
      return room;
    }
    const read = pos => !covered[pos] ? outdoor : roomAt(pos)?.temperature ?? round(outdoor + (18 - outdoor) * .1);
    const adjacentRooms = door => new Set(neighbors(door).map(roomAt).filter(room => room && !room.gaps));
    return { outdoor, covered, roomAt, read, adjacentRooms };
  }

  function ventOpen(mode, room, outdoor, night) {
    return mode === 'open' || mode === 'night' && night && room.temperature > 18 && outdoor < room.temperature;
  }
  function regulate(s, positions, air, drawPower, climate) {
    const rooms = new Set();
    for (const pos of positions) {
      const tile = s.tiles[pos];
      if (tile.type === 'door') {
        for (const room of air.adjacentRooms(pos)) rooms.add(room);
        continue;
      }
      const room = air.roomAt(pos);
      if (isFireplace(tile.type)) {
        tile.fuel ??= 0;
        tile.burning = false;
      }
      if (!room || room.gaps) {
        delete s.tiles[pos].air;
        delete s.tiles[pos].running;
        continue;
      }
      rooms.add(room);
    }
    for (const pos of Object.keys(s.roomAir ?? {})) {
      const room = air.roomAt(+pos);
      if (room && !room.gaps) rooms.add(room);
    }
    // Each doorway exchanges heat from the same pre-tick temperatures, once.
    const doors = new Set(), energy = new Map();
    for (const room of rooms) {
      for (const door of room.doors) {
        if (doors.has(door)) continue;
        doors.add(door);
        const adjacent = [...air.adjacentRooms(door)];
        for (const other of adjacent) rooms.add(other);
        for (let i = 0; i < adjacent.length; i++) for (let j = 0; j < i; j++) {
          const a = adjacent[i], b = adjacent[j];
          const volume = Math.min(a.area / a.doors.size, b.area / b.doors.size);
          const amount = (b.temperature - a.temperature) * volume * .28 / (adjacent.length - 1);
          energy.set(a, (energy.get(a) ?? 0) + amount);
          energy.set(b, (energy.get(b) ?? 0) - amount);
        }
      }
    }
    delete s.roomAir;
    for (const room of rooms) {
      const mass = 1 + .65 * room.masonry / room.area;
      const loss = room.draft ? (s.weather === 'wind' ? .72 : .42) : .08 / mass;
      const mixed = room.temperature + (energy.get(room) ?? 0) / room.area;
      let openings = 0, manual = false, shade = 0;
      for (const cell of room.vents) {
        const mode = s.tiles[cell].ventMode;
        if (ventOpen(mode, room, air.outdoor, climate.night)) {
          openings++;
          if (mode === 'open') manual = true;
        }
        else if (mode === 'night') shade = Math.max(shade, climate.shade(cell));
      }
      const gain = room.passive > mixed && air.outdoor > 22 && !room.draft ? 1 - shade : 1;
      const equilibrium = openings ? air.outdoor : room.passive;
      let temp = mixed + (equilibrium - mixed) * loss * gain;
      if (openings && !room.draft) {
        const flow = Math.min(.65, openings * (s.weather === 'wind' ? 6 : 3.6) / room.area) / mass;
        const vented = temp + (air.outdoor - temp) * flow;
        temp = manual ? vented : Math.max(Math.min(18,mixed),vented);
      }
      for (const cell of room.fireplaces) {
        const tile = s.tiles[cell], mode = fireMode(tile), rate = burnRate(mode);
        const target = Math.min(fireTarget(mode), room.coolingLimit);
        if (!rate || temp >= target - .05 || air.outdoor >= 18) continue;
        if (tile.fuel <= 0) tile.fuel = climate.refuel(cell);
        if (!tile.fuel) continue;
        const units = Math.min(rate,tile.fuel);
        tile.fuel -= units;
        tile.burning = true;
        const heat = tile.type === 'stove' ? (climate.steam(cell) ? 36 : 24) : 14;
        temp += Math.min(target-temp, Math.min(2.5,heat / room.area) * units / mass);
      }
      const capacity = Math.min(5, 48 / room.area);
      for (const cell of room.devices) {
        const tile = s.tiles[cell], { direction } = devices[tile.type], { enabled, target } = settings(tile);
        // If setpoints overlap, stop heating at the cooling threshold.
        const goal = direction > 0 ? Math.min(target, room.coolingLimit) : target;
        delete tile.running;
        if (!enabled || (goal - temp) * direction < .05) continue;
        if (!(tile.paidUntil > s.tick)) {
          if (!drawPower(cell)) continue;
          tile.paidUntil = s.tick + 8;
        }
        temp += direction * Math.min(capacity, Math.abs(goal - temp));
        tile.running = true;
      }
      room.temperature = round(temp);
      if (!room.devices.length) {
        (s.roomAir ??= {})[room.anchor] = room.temperature;
      }
      for (const cell of room.devices) s.tiles[cell].air = room.temperature;
    }
  }
  return { isDevice, devices, settings, isFireplace, isLit, fireMode, burnRate, burnTime, fireTarget,
    ventOpen, range, outside, transition, survey, regulate };
});
