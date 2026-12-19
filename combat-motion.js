(function(root, make) {
  const api=make();
  if (typeof module!=='undefined') module.exports=api;
  else root.ColonyCombat=api;
})(globalThis, function() {
  'use strict';

  // Choreography is local to the renderer. The host still resolves every action.
  const clamp=x=>Math.max(0,Math.min(1,x));
  const ease=x=>{ const t=clamp(x); return t*t*(3-2*t); };
  const person=id=>'person/'+id;
  const beast=id=>'animal/'+id;
  const ready=e=>e.kind==='windup' || e.kind==='staffReady';
  const isCombat=e=>ready(e) || e.kind==='meleeHit' || e.kind==='counter' || e.breach || e.staff;

  // 'start' is the game's pausable effect clock. All phase lengths below
  // are milliseconds on screen. Cap acceleration to keep contact readable.
  function stage(e,start,engine,state,batch=[e],reduced=false) {
    const prep=ready(e), enemy=e.kind==='counter' || e.hostile || e.breach;
    const source=(enemy ? beast : person)(e.attacker ?? e.actor);
    const target=e.kind==='counter' ? person(e.actor) : e.kind==='meleeHit' ?
      (String(e.actor).startsWith('person/') ? e.actor : beast(e.actor)) : null;
    const from=prep ? e.pos : e.also[0], to=prep ? e.also[0] : e.pos;
    const dx=to%engine.W-from%engine.W, dy=Math.floor(to/engine.W)-Math.floor(from/engine.W);
    const distance=Math.hypot(dx,dy);
    const speed=Math.max(1,state.speed || 1);
    const rate=(1+Math.min(5,speed-1)*.095)/engine.gameTimeScale;
    const hold=engine.tickDuration(state)/speed*(e.ranged ? 2 : 1)*engine.gameTimeScale*rate;
    const prior=batch.find(other=>other!==e && other.kind==='meleeHit' && other.attacker===e.attacker);
    const trade=e.kind==='counter' && batch.some(other=>other.kind==='meleeHit' &&
      other.actor===e.attacker && other.attacker===e.actor && other.perk!=='riposte');
    const delay=e.perk==='riposte' ? 240 : trade ? 205 :
      e.kind==='meleeHit' && prior && batch.indexOf(prior)<batch.indexOf(e) ? 148 : 0;
    const release=e.staff ? 190 : e.sling ? 145 : e.breach ? 206 : enemy ? 165 : 138;
    const flight=e.sling || e.staff ? Math.min(290,85+distance*37) : 0;
    const contact=release+flight;
    const duration=(prep ? hold+180 : delay+contact+(e.perk || e.staff ? 2100 : 920))/rate;
    return {...e,start,duration,motion:{source,target,from,to,angle:Math.atan2(dy,dx),distance,
      rate,delay,release,contact,prep,hold,still:reduced}};
  }

  const age=(e,time)=>(time-e.start)*e.motion.rate-e.motion.delay;
  const sinceHit=(e,time)=>age(e,time)-(e.motion.still ? 0 : e.motion.contact);
  function pose(e,time) {
    const {motion:m}=e;
    const t=age(e,time);
    if (t<0) return;
    if (m.prep) {
      // Hold the pose until the next simulated action, even at 1×.
      const set=ease(t/270)*(1-ease((t-m.hold)/180));
      const spin=e.ranged ? Math.PI*2*Math.max(1,Math.round(m.hold/530))*clamp(t/m.hold) : 0;
      return {event:e,aim:m.to,angle:m.angle,spin,ready:set*(.92+.08*Math.sin(t/163)),drive:0,follow:0,step:0};
    }
    const progress=t/m.release, after=t-m.release;
    if (after>320) return;
    const ready=(1-ease((progress-.11)/.77))*(.94+.14*Math.sin(Math.PI*clamp(progress)));
    const drive=ease((progress-.21)/.79)*(1-ease((after-42)/274));
    const follow=ease(after/110)*(1-ease((after-110)/210));
    const step=ease((progress-.06)/.83)*(1-ease((after-70)/250));
    return {event:e,aim:m.to,angle:m.angle,ready,drive,follow,step};
  }

  // One pass over active events per frame. An actor can strike and flinch
  // independently. Resident and animal IDs overlap in the simulation.
  function tracks(events,time,reduced) {
    const map=new Map();
    function lane(key) {
      if (!map.has(key)) map.set(key,{dx:0,dy:0,hurt:0,guard:0});
      return map.get(key);
    }
    for (const e of events) {
      const m=e.motion;
      if (!m || reduced || m.still) continue;
      const attack=pose(e,time);
      if (attack) lane(m.source).attack=attack;
      if (!m.target) continue;
      const t=sinceHit(e,time);
      const victim=lane(m.target);
      if (t>440) continue;
      const block=e.blocked || e.shield;
      const force=block ? 1.65 : e.critical || e.staggers ? 6.7 : 4.7;
      const recoil=ease(t/74)*(1-ease((t-74)/245))-.092*Math.sin(Math.PI*clamp((t-320)/120));
      if (block) {
        victim.guard=ease((t+125)/119)*(1-ease((t-60)/245));
        victim.guardAngle=m.angle+Math.PI;
      }
      victim.contact=t;
      if (t<0) continue;
      const kick=recoil*force;
      victim.hurt=kick/5;
      victim.dx=Math.cos(m.angle)*kick;
      victim.dy=Math.sin(m.angle)*kick-Math.max(0,kick)*.32;
    }
    return map;
  }

  // Sample the same path for the flying sprite and its tapered wake.
  function flightPoint(e,time,tile,lag=0,shiftX=0,shiftY=0) {
    const {motion:m}=e;
    const t=clamp((age(e,time)-m.release)/(m.contact-m.release)-lag);
    const range=m.distance*tile;
    const offset=Math.min(range*.38,e.staff ? 9 : 12);
    const along=offset+(range-offset)*t;
    const height=4*t*(1-t)*Math.min(e.staff ? 7 : 17,range*.18);
    const ground=Math.sin(m.angle)*along+shiftY*t;
    return {x:Math.cos(m.angle)*along+shiftX*t,y:ground-(e.staff?12:6)*(1-t)-height,ground,t};
  }

  return {isCombat,stage,age,sinceHit,tracks,flightPoint,beast,person,ease};
});
