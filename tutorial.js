(function(root, create) {
  const api = create();
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColonyTutorial = api;
})(globalThis, function() {
  'use strict';

  // Only lesson progress goes into the local save. Cell suggestions are disposable.
  const steps = [
    {id:'person', title:'Знакомство', icon:'camp', action:'К жителю',
      text:'Нажмите на портрет вверху. В карточке видно, чем занят житель и почему.'},
    {id:'work', title:'Назначьте строителя', icon:'work', action:'К работам',
      text:'В «Работах» поставьте 1 в строке «Строительство» у одного жителя. Остальные займутся припасами.'},
    {id:'wall', title:'Стены спальни', icon:'hammer', tool:'wall', action:'Выбрать стены',
      text:'В «Стройке» выберите стены. Нужен замкнутый контур 5 × 4 клетки.',
      draw:'Протяните от 1 до 2 в режиме «Контур» или отмечайте клетки по одной.'},
    {id:'door', title:'Вход в дом', icon:'camp', tool:'door', action:'Выбрать дверь',
      text:'Замените одну стену дверью. Без входа жители не смогут попасть к кроватям.',
      draw:'Коснитесь отмеченной стены. Дверь заменит её в очереди.'},
    {id:'sleepSpot', title:'Места для сна', icon:'moon', tool:'sleepSpot', action:'Выбрать места',
      text:'В «Мебели» есть бесплатные спальные места. Внутри контура поместятся три.',
      draw:'Нажмите по разу на каждую цифру. Место занимает две клетки вниз.'},
    {id:'roof', title:'Крыша спальни', icon:'hammer', tool:'roof', action:'Выбрать крышу',
      text:'Стены сами по себе не защищают от дождя. Закажите крышу над шестью клетками спальни. Каждая стоит 1 древесину.',
      draw:'Протяните от 1 до 2 поверх спальных мест. Строители уложат крышу по клеткам.'},
    {id:'stockpile', title:'Склад припасов', icon:'stockpile', tool:'stockpile', action:'Выбрать склад',
      text:'В «Зонах» есть склад. Выделите три свободные клетки для еды, древесины и лекарств.',
      draw:'Протяните от 1 до 2. Жители сами принесут запасы на склад.'},
    {id:'field', title:'Первые посевы', icon:'food', tool:'field', action:'Выбрать посевы',
      text:'Выберите посевную зону в «Зонах». Земледельцы будут засевать её после сбора урожая.',
      draw:'Протяните от 1 до 2 по траве. Склад и настил для посевов не подходят.'},
    {id:'run', title:'Запустите время', icon:'play', action:'Пуск',
      text:'Нажмите «Пуск». Жители сами выбирают работу. Для паузы нажмите ещё раз или используйте пробел.'},
    {id:'temperature', title:'Тепло в долине', icon:'thermometer', action:'Температура',
      text:'Включите термометр справа. В мороз обогрейте спальню очагом, а в жару проветривайте ночью.'},
    {id:'camp', title:'Проверьте лагерь', icon:'camp', action:'Сводка',
      text:'Дождитесь, пока строители накроют спальные места, а земледельцы засеют грядки.'}
  ];
  const byId = new Map(steps.map(step=>[step.id,step]));
  function restore(data) {
    const valid = ids => Array.isArray(ids) ? [...new Set(ids.filter(id=>byId.has(id)))] : [];
    const done=valid(data?.done);
    return {
      status:['active','paused','complete','hidden'].includes(data?.status) ? data.status : 'new',
      current:byId.has(data?.current) ? data.current : steps[0].id,
      done, skipped:valid(data?.skipped).filter(id=>!done.includes(id))
    };
  }
  function advance(progress, skip=false) {
    const id=progress.current;
    const list=skip ? progress.skipped : progress.done;
    if (!progress.done.includes(id) && !list.includes(id)) list.push(id);
    if (!skip) progress.skipped=progress.skipped.filter(key=>key!==id);
    const next=steps[steps.findIndex(step=>step.id===id)+1];
    if (next) progress.current=next.id;
    else progress.status=skip ? 'hidden' : 'complete';
  }

  const distance=(a,b,w)=>Math.abs(a%w-b%w)+Math.abs(Math.floor(a/w)-Math.floor(b/w));
  function rectangle(start,width,height,w) {
    return Array.from({length:width*height},(_,i)=>start+i%width+Math.floor(i/width)*w);
  }
  function vicinity(C,s) {
    const camp=C.campPosition(s), visible=C.vision(s)?.visible, cells=[];
    for (let dy=-8;dy<=8;dy++) for(let dx=-8;dx<=8;dx++) {
      const x=camp%C.W+dx, y=Math.floor(camp/C.W)+dy, pos=x+y*C.W;
      if (x>=0 && x<C.W && y>=0 && y<C.H && (!visible || visible[pos])) cells.push(pos);
    }
    const occupants=new Set([camp,...s.stacks.map(t=>t.pos),...s.piles.map(t=>t.pos),
      ...s.colonists.filter(c=>!c.dead).map(c=>c.pos),...s.trails.locations.map(t=>t.pos)]);
    const clear=pos=>{
      const t=s.tiles[pos];
      return !occupants.has(pos) && !t.order && !t.stockpile && !t.floor && t.partOf===undefined &&
        ['grass','path','stump'].includes(t.type) && !C.fireAt(s,pos) && C.ownerOf(s,pos)==null;
    };
    return {camp,cells,clear};
  }

  // Prefer a player's unfinished room over a new site. Look only near the camp.
  function bedroom(C,s) {
    const {camp,cells,clear}=vicinity(C,s), available=new Set(cells), w=C.W;
    const kind=p=>C.buildLayer(s.tiles[p].order) ? s.tiles[p].type : C.blueprint(s.tiles[p]) ?? s.tiles[p].type;
    const barrier=p=>C.walls.includes(kind(p)) || kind(p)==='door';
    let best;
    for (const start of cells) {
      if (start%w+5>w) continue;
      const all=rectangle(start,5,4,w);
      if (!all.every(p=>available.has(p) && (C.ownerOf(s,p) ?? -1)===-1)) continue;
      const interior=rectangle(start+w+1,3,2,w);
      const rim=all.filter(p=>!interior.includes(p));
      const missing=rim.filter(p=>!barrier(p));
      if (!missing.every(p=>clear(p) && C.canPlace(s,p,'wall'))) continue;
      const used=new Set();
      for (const p of interior) {
        const pos=C.buildingAnchor(s,p), t=s.tiles[pos];
        if (interior.includes(pos) && ['bed','sleepSpot','hospitalBed'].includes(kind(pos)) &&
            !t.forPrisoners && !C.medicalBed(t)) used.add(pos);
      }
      if (!interior.every(p=>used.has(C.buildingAnchor(s,p)) || clear(p))) continue;
      const middle=start+3*w+2;
      const entry=rim.find(p=>kind(p)==='door');
      const doors=[middle,start+2,start+w,start+w+4,start+2*w,start+2*w+4,middle-1,middle+1,start+1,start+3];
      const door=entry ?? doors.find(p=>C.canPlace(s,p,'door'));
      if (door===undefined) continue;
      const score=missing.length*1000 - used.size*20 + distance(camp,middle,w)*2 + distance(camp,start+w+2,w);
      if (best && best.score<=score) continue;
      const beds=interior.slice(0,3).filter(p=>clear(p) && clear(p+w) && C.canPlace(s,p,'sleepSpot',0));
      best={score, start, missing, entry, door, beds, interior, used:used.size};
    }
    return best;
  }

  function zone(C,s,tool,needed) {
    const {camp,cells,clear}=vicinity(C,s), w=C.W;
    const choices=C.placementCells(s,cells.filter(clear),tool);
    const nearby=new Set(choices);
    const size=Math.min(needed,6);
    let best=[], cost=Infinity;
    for (const start of choices) for (const width of [2,3,size,1]) {
      if (size%width || start%w+width>w) continue;
      const area=rectangle(start,width,size/width,w);
      if (!area.every(p=>nearby.has(p))) continue;
      const score=area.reduce((sum,p)=>sum+distance(camp,p,w),0)+Math.abs(size/width-width);
      if (score<cost) { best=area; cost=score; }
    }
    return best.length ? best : choices.slice(0,1);
  }

  function summary(C,s) {
    const plan=C.landingPlan(s);
    const queued=C.settlementReport(s).fields;
    const missing=[];
    if (plan.storage<3) missing.push('stockpile');
    if (queued<plan.targetFields) missing.push('field');
    if (plan.readyBeds<plan.people) missing.push('wall');
    let reason='';
    if (s.pause) reason='Время на паузе. Нажмите «Пуск».';
    else if (!C.campCrew(s).some(c=>C.workPriority(c,'build'))) reason='Включите строительство хотя бы у одного жителя.';
    else if (missing.includes('stockpile')) reason='Верните три клетки склада.';
    else if (missing.includes('field')) reason='Добавьте посевных клеток.';
    else if (plan.readyBeds<plan.people && !s.stock.wood) reason='Проверьте запас древесины. В «Стройке» есть приказ на рубку.';
    return {plan,queued,missing,reason};
  }

  // Conditions are evaluated after commands and simulation ticks, never per rendered tile.
  function inspect(C,s,id,events={}) {
    const step=byId.get(id);
    if (id==='person') return {met:!!events.person};
    if (id==='work') return {met:C.campCrew(s).some(c=>C.workPriority(c,'build')===1)};
    if (id==='run') return {met:!s.pause};
    if (id==='temperature') return {met:!!events.temperature};
    if (id==='camp') {
      const info=summary(C,s), p=info.plan;
      return {met:p.done===3 && p.people>0,count:p.done+'/3',info,
        text:'Под крышей '+p.readyBeds+'/'+p.people+' · Посевы '+p.fields+'/'+p.targetFields+' · Склад '+p.storage+'/3. '+
          (info.reason || 'Дождитесь завершения работ. Кнопка скорости ускорит время.')};
    }
    const plan=C.landingPlan(s);
    if (id==='stockpile' || id==='field') {
      const have=id==='stockpile'?plan.storage:C.settlementReport(s).fields;
      const need=id==='stockpile'?3:plan.targetFields;
      return {met:have>=need,count:have+'/'+need,cells:have>=need ? [] : zone(C,s,step.tool,need-have)};
    }
    if (id!=='roof' && plan.readyBeds>=Math.min(3,plan.people) && plan.people) return {met:true};
    const site=bedroom(C,s);
    if (!site) return {met:false,cells:[],text:'Нет свободного участка 5 × 4 рядом с лагерем. Расчистите площадку или пропустите этот шаг.'};
    if (id==='wall') return {met:!site.missing.length,count:(14-site.missing.length)+'/14',cells:site.missing};
    if (id==='door') return {met:site.entry!==undefined && !site.missing.length,
      cells:site.missing.length ? [] : [site.door], repair:site.missing.length ? 'wall' : null};
    if (id==='roof') {
      const cells=site.interior.filter(p=>!s.roofs?.[p] && !C.layerOrders(s,p).includes('roof'));
      return {met:!cells.length,count:(site.interior.length-cells.length)+'/6',cells};
    }
    const need=Math.min(3,plan.people);
    return {met:site.used>=need && !site.missing.length && site.entry!==undefined,
      count:site.used+'/'+need, cells:site.beds.slice(0,Math.max(0,need-site.used)),
      repair:site.missing.length?'wall':site.entry===undefined?'door':null};
  }
  return {steps,byId,restore,advance,inspect,summary};
});
