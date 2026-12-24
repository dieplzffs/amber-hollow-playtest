// The same illustrated stamps appear on the offer, the character sheet and the map.
window.ColonyAbilities = (() => {
  'use strict';
  const { ramp, sample } = ColonyIllustration;
  const ink = '#23192c';
  const scenes = {
    firmFootingCombat: [['shield',-7,-3],['wind',7,10]],
    catchBreath: [['heart',-6,-4],['wind',9,8]],
    heavyAxe: [['bolt',-9,-6],['axe',5,4]],
    heavyHammer: [['bolt',-8,-6],['hammer',5,5]],
    measuredThrust: [['focus',6,-6],['bolt',-7,6]],
    mendingLight: [['sun',-6,-7],['flask',6,7]],
    coppice: [['log', 5, 11], ['leaf', -8, -8], ['leaf', 5, -12]],
    timberRelay: [['pine', -11, 3], ['pine', 9, -4], ['axe', 1, 8]],
    seedExchange: [['crop', -8, 9], ['leaf', 9, -11], ['wind', 4, 6]],
    greenManure: [['crop', 0, 9], ['leaf', -10, -5], ['leaf', 3, -13]],
    cutBlock: [['stone', -10, 7], ['beam', 10, 6], ['hammer', 0, -9]],
    smeltingSamples: [['stone', -10, 6], ['flame', 4, -10], ['beam', 7, 9]],
    scaffold: [['house', -8, 5], ['beam', 8, 8], ['beam', 10, -5]],
    roofRest: [['house', -5, -3], ['heart', 9, 8], ['star', 15, -13]],
    trailRunner: [['wind', 1, 8], ['satchel', -6, -6], ['beam', 8, 11]],
    supplyShare: [['satchel', -10, 5], ['dish', 8, 6], ['heart', 11, -9]],
    stewLine: [['dish', -11, 4], ['dish', 10, 4], ['flame', 1, -8]],
    smokeKnife: [['flame', -10, -4], ['dish', 7, 9], ['axe', 11, -8]],
    fieldPoultice: [['leaf', -10, -4], ['leaf', 3, -10], ['flask', 8, 6]],
    recoveryCare: [['house', -7, -4], ['flask', 9, 8], ['heart', 11, -3]],
    berryCircuit: [['leaf', -12, -6], ['leaf', 7, -7], ['satchel', 2, 9]],
    riskRunner: [['pine', -11, -4], ['compass', -3, 5], ['chest', 10, 8]],
    boarRead: [['shield', -9, 3], ['bolt', 10, -1], ['wind', 7, 9]],
    trailButcher: [['pine', -11, 1], ['axe', 8, -5], ['dish', 7, 10]],
    stallRations: [['leaf', -11, -8], ['dish', 3, 10], ['sun', 11, -9]],
    closeHerd: [['flask', -9, 5], ['flask', 9, 5], ['leaf', 0, -12]],
    kilnCycle: [['beam', -9, 11], ['flame', 1, -5], ['beam', 10, 10]],
    studiedHands: [['chest', -9, 8], ['hammer', -3, -5], ['compass', 12, 3]],
    daylight: [['sun', -6, -7], ['compass', 6, 8]],
    quietStudy: [['leaf', -6, -7], ['focus', 7, 7]],
    firstDraft: [['compass', -7, 6], ['bolt', 7, -6], ['star', -9, -12]],
    coverLine: [['shield', -10, 3], ['shield', 9, 3], ['heart', 2, -11]],
    pikeVolley: [['bolt', -9, -2], ['wind', -8, 7], ['axe', 10, 1]],
    wetLine: [['flame', 10, 2], ['drop', -10, -6], ['wind', -3, 10]],
    waterBarrel: [['bucket', -4, 8], ['drop', 9, -10], ['drop', -9, -13]],
    waterRelay: [['bucket', -10, 7], ['bucket', 11, 9], ['drop', -1, -11]],
    logStacker: [['log', 5, 7], ['log', 2, -3], ['chest', -12, 11]],
    frostHarvest: [['crop', 0, 9], ['sun', 6, -10], ['star', -13, -11]],
    oreSifter: [['hammer', -8, -4], ['beam', 8, 11], ['star', 14, -7]],
    joinery: [['beam', -7, 9], ['beam', 6, -3], ['hammer', 4, -10]],
    backhaul: [['chest', -7, 9], ['wind', 11, 0], ['satchel', 7, -9]],
    cleanCuts: [['axe', -5, -5], ['dish', 6, 10]],
    firstAid: [['flask', -10, 4], ['heart', 8, -4], ['star', 17, 10]],
    stretcher: [['beam', 0, 8], ['heart', -7, -3], ['wind', 11, -6]],
    triageSweep: [['heart', -9, 5], ['heart', 10, -3], ['star', 0, -13]],
    secondCast: [['leaf', 12, 5], ['wind', -10, 9], ['star', 3, -12]],
    quietStalk: [['cloak', 2, 0], ['pine', -12, -5], ['leaf', 13, 10]],
    trailReader: [['paw', -8, 7], ['paw', 6, -6], ['leaf', 13, 10]],
    ambush: [['pine', -10, -5], ['paw', 7, 5], ['star', 11, -11]],
    herdMilk: [['flask', -9, 7], ['flask', 8, -2], ['sun', 8, -12]],
    riposte: [['shield', -6, 1], ['returnArc', 6, 0]],
    stoneReuse: [['hammer', -6, -4], ['beam', 8, 8], ['star', -14, 12]],
    grain: [['log', 4, 4], ['star', -11, -10]],
    doubleStrike: [['axe', -11, -8], ['axe', 10, 8]],
    axeCrit: [['log', 9, 10], ['axe', -7, -7], ['star', 15, -12]],
    cleave: [['pine', 9, -5], ['axe', -9, 8], ['star', 17, 12]],
    timberCache: [['log', -7, 1], ['log', 9, 10], ['log', 10, -11]],
    basket: [['leaf', -8, -10], ['leaf', 8, -9], ['satchel', 0, 8]],
    seedbed: [['crop', 5, 8], ['satchel', -9, -9]],
    seedPocket: [['satchel', -8, 2], ['leaf', 9, -6], ['star', 11, 12]],
    double: [['leaf', -9, 3], ['leaf', 9, -3], ['star', -15, -13]],
    rowHarvest: [['crop', 0, 7], ['leaf', -11, -5], ['leaf', 11, -10]],
    frugal: [['beam', -6, 8], ['beam', 8, -4], ['star', -13, -10]],
    frame: [['house', 0, 4], ['star', 14, -11]],
    brace: [['house', 7, 7], ['hammer', -8, -9]],
    salvageFrame: [['beam', -8, 6], ['beam', 8, -5], ['star', 13, 10]],
    faultLine: [['hammer', -7, -6], ['star', 10, 7]],
    richSeam: [['beam', -6, 7], ['star', 9, -4], ['star', 15, 12]],
    echoPick: [['hammer', -8, -7], ['bolt', 9, 1], ['star', 15, 14]],
    strongBack: [['chest', 0, 5], ['star', -12, -11]],
    cart: [['chest', 8, 3], ['wind', -10, 3]],
    handOff: [['satchel', -9, -2], ['chest', 8, 9]],
    firstLunge: [['paw', 6, 4], ['wind', -11, -6]],
    cleanStrike: [['star', 12, -9], ['axe', -6, 6]],
    fieldDress: [['dish', 4, 6], ['axe', -9, -8]],
    patientLure: [['leaf', -7, 6], ['satchel', 7, 1]],
    familiarCall: [['wind', -7, -4], ['goat', 8, 5]],
    milkWelcome: [['flask', 3, 4], ['star', -12, -8]],
    sharedFeed: [['dish', -8, 5], ['dish', 9, 6], ['leaf', 0, -13]],
    hotKiln: [['sun', 4, -5], ['beam', -5, 10]],
    wideChisel: [['hammer', -7, -6], ['beam', 7, 11]],
    doubleCast: [['beam', -8, 4], ['beam', 8, -4], ['star', 14, 10]],
    braceShield: [['shield', -5, 3], ['star', 8, -10]],
    breakStride: [['wind', -7, 4], ['bolt', 8, -4]],
    interpose: [['shield', 4, 1], ['star', -11, -9]],
    sweep: [['crescent', 0, 0]],
    rally: [['banner', 0, 0]],
    herbal: [['leaf', -8, -5], ['flask', 9, 5]],
    healingEcho: [['flask', -9, 5], ['flask', 10, -3], ['star', -1, -14]],
    panScrape: [['dish', 1, 7], ['leaf', -4, -9], ['star', 13, -13]],
    doubleDish: [['dish', -10, -3], ['dish', 10, 10]],
    hotTray: [['wind', -12, -6], ['dish', 9, 6], ['star', 15, -12]],
    feastPot: [['dish', 0, 11], ['wind', -7, -3], ['wind', 8, -13]],
    satchel: [['satchel', 4, 8], ['leaf', -9, -7]],
    pack: [['satchel', 4, 3], ['wind', -9, -10]],
    trailmark: [['compass', 1, 2], ['star', 14, -12]],
    trailfood: [['satchel', -6, 4], ['dish', 10, 10]],
    bright: [['sun', 0, 0]],
    steady: [['wind', 2, -7], ['wind', -4, 7]],
    vigor: [['bolt', 3, 0], ['wind', -12, 6]],
    heart: [['heart', 0, 2], ['star', 13, -12]],
    stash: [['chest', 0, 7], ['flask', 7, -7]],
    linings: [['cloak', 0, 4], ['star', -12, -7]],
    practice: [['hammer', -7, -6], ['beam', 9, 10]],
    breath: [['wind', -5, -2], ['star', 11, -10], ['leaf', 10, 11]],
    resolve: [['pine', -7, 2], ['pine', 8, 8], ['sun', 7, -12]]
  };

  // Each repeatable ability combines its profession with the type of training.
  const trades = {
    wood:'axe', farm:'crop', mine:'stone', build:'hammer', heal:'flask',
    cook:'dish', forage:'compass', haul:'chest', tame:'goat', hunt:'paw',
    combat:'shield', craft:'flame', firefight:'bucket', research:'compass'
  };
  const training = { pace:'wind', focus:'focus', ease:'leaf', rhythm:'pulse' };
  const tiers = {
    common:['#1b3543','#338377','#a2e68f','#ffe89c'],
    rare:['#182957','#2877af','#66e4ff','#ffefb0'],
    epic:['#361d50','#803fa0','#e59dff','#ffe18e']
  };
  const palettes = {
    oak:['#ffdf89','#c27435','#793739'], brass:['#fff4a8','#ffb332','#a04425'],
    iron:['#f6fcf0','#90bdc8','#48517b'], jade:['#dcff9c','#75bc46','#1a6956'],
    ruby:['#ffce87','#ff5951','#a11a4d'], tide:['#d4fff8','#43ccda','#28508c'],
    violet:['#ffbaef','#b877ed','#503693'], milk:['#ffffff','#fff1ce','#c99773']
  };
  // Individual shapes are inked first. Small cuts of colour describe the lit bevel.
  const stamps = {
    returnArc:[
      ['brass','M-15 16Q15 16 13-5L19-4 9-19-4-6 3-6Q6 6-15 16Z'],
      ['#fff8cd','M-6 13Q11 6 6-8L1-8 9-15 10-10Q12 6-6 13Z']
    ],
    crescent:[
      ['tide','M-17 8Q-15-11 13-16Q-7-8-7 5L-2 2-9 16-20 8Z'],
      ['#edfff8','M-14 8Q-13-3-1-8Q-10-1-10 10Z'],
      ['brass','M-2 12Q18 7 11-7L7-3 9-16 21-9 16-9Q22 10-2 12Z'],
      ['#fff5b0','M4 9Q18 0 12-10L11-13 15-10Q19 3 4 9Z']
    ],
    banner:[
      ['oak','M-13 16-10-16-6-16-10 17Z'],
      ['brass','M-12-15-8-21-5-15-9-11Z'],
      ['ruby','M-6-14Q1-17 7-11L18-12 13-4 17 4Q10 7 3 3Q-2 0-8 3Z'],
      ['#ffbd8b','M-5-13Q1-15 6-10L13-10Q9-6 3-10L-6-10Z'],
      ['milk','M-3-6 0-6 0-9 4-9 4-6 7-6 7-3 4-3 4 0 0 0 0-3-3-3Z'],
      ['brass','M-7 13-2 6 2 14ZM3 15 8 8 12 13Z']
    ],
    log:[
      ['oak','M-16-2 8-12Q17-11 17 2L-6 13Z'],
      ['#f5b858','M-13 0 8-10 12-9-10 3Z'],
      ['#874433','M-7 6 13-4 9 0 15-1-6 10Z'],
      ['brass','M-17 1Q-11-6-5 1Q2 12-7 14Q-16 15-17 1Z'],
      ['#9a482b','M-15 2Q-8-3-6 5Q-4 12-11 11Q-14 10-13 5L-10 4-9 7-11 7Q-8 11-7 7Q-7 1-15 4Z']
    ],
    axe:[
      ['oak','M-16 14Q-4 4 6-14L10-10Q4 4-12 18Z'],
      ['#fff0ac','M-13 13-3 3-10 13Z'],
      ['iron','M-4-16Q6-11 15-10L18-13Q21-1 10 5Q6-5-6-7Z'],
      ['#fcfff3','M17-10Q16-2 9 1L11 4Q19 0 17-10Z'],
      ['#344060','M4-10 14-9 9-5 12-6 8-2Z'],
      ['brass','M-2-13 5-10 2-4-5-7Z'],
      ['#733533','M-1-10 2-9 1-7-2-8Z']
    ],
    hammer:[
      ['oak','M-14 14 2-11 7-7-9 18Z'],
      ['iron','M-4-17 16-6 12 4-9-6Z'],
      ['#f3ffff','M-4-16 15-6 12-5-6-13Z'],
      ['#505077','M-8-7 13 3 12-1-7-10Z'],
      ['brass','M1-15 7-12 1-1-5-4Z']
    ],
    leaf:[
      ['jade','M-10 12Q-22-9 1-11L15-16Q17 11-10 12Z'],
      ['#ebff9a','M-12 6Q-13-8 1-9L10-12Q-1-6-2-3L-2-6Z'],
      ['#1a6950','M-15 14 10-10 3 0 10-1 0 3-5 9-6 6-13 16Z']
    ],
    pine:[
      ['oak','M-3 4H3L5 17H-5Z'],
      ['jade','M0-19 10-6 6-7 14 3 9 2 17 11 1 9-15 12-8 2-14 4-6-6-10-5Z'],
      ['#135c56','M0-14 7-8 2-9 10 1 4-1 13 9 2 6-10 9-2 3-5 4 0-5Z'],
      ['#ebffa6','M-8-6 0-16-2-10ZM-11 1-3-5-5-1ZM-12 9-4 4-6 8Z']
    ],
    crop:[
      ['jade','M-15-3Q-6-1-1 9L1-1 3 8Q6-2 16-5Q9 1 6 13L0 17-6 13Z'],
      ['brass','M0 10Q-9 7-9 0L-5 1Q-10-2-8-8L-4-6-4-11 0-18 4-12 4-7 9-11Q10-4 6-1L9-2Q9 5 0 10Z'],
      ['#fff6a6','M0-15 1-8-1-6-2-10ZM-7-5-1-1-1 2-5 0ZM2 2 7-1 4 4 1 6Z'],
      ['#b86824','M0 9 0-5 2-4 2 9Z']
    ],
    stone:[
      ['iron','M-17 7-16-4-6-13 7-14 17-4 14 10-3 14Z'],
      ['#566386','M-16 5-6 0 3 7 15-2 14 9-4 13Z'],
      ['#edf7ff','M-15-3-4-12 4-13-2-10 2-9-7-7Z'],
      ['brass','M-8 9-2 1-4-3 3-9 8-6 2 0 4 4Z']
    ],
    beam:[
      ['iron','M-17-1 6-11 15-6 17 3-5 13-17 8Z'],
      ['#f4fcff','M-15 0 6-9 13-6-6 3Z'],
      ['#495172','M-5 5 14-5 15 2-5 11Z'],
      ['brass','M-9-4-5-6 4-1 6 9 2 10 0 2Z']
    ],
    flame:[
      ['ruby','M-1-19Q13-13 10-5L15-8Q21 10 5 15Q-10 19-16 6Q-19 0-12-10L-7-4Q1-8-1-19Z'],
      ['#ffb931','M-9 0-4 4 3-11 6-2 10-4Q12 12 2 13Q-12 14-9 0Z'],
      ['#fffac5','M1 0Q11 12 1 13Q-5 13-4 7L-2 9Z']
    ],
    heart:[
      ['ruby','M0 16Q-23 0-14-10Q-6-18 0-8Q7-18 15-9Q21 0 0 16Z'],
      ['#ffebc1','M-14-5Q-10-14-4-9L-8-8-11-3Z'],
      ['#f99e6e','M2 9 13-4 11 0Z']
    ],
    drop:[
      ['tide','M0-18Q18 2 11 10Q1 21-10 11Q-18 5 0-18Z'],
      ['#e1fff6','M-2-11-5 3-9 5-9 1ZM6 3 7 9 1 12Z']
    ],
    bolt:[
      ['brass','M1-18H14L3-4H13L-8 19-4 4H-14Z'],
      ['#fff7bf','M2-16H8L-5 1H-10Z']
    ],
    star:[
      ['brass','M0-18 4-6 14-12 7-3 18 0 6 4 11 13 3 7 0 18-4 6-15 11-7 2-18-1-5-4-10-13-3-7Z'],
      ['#fffcc9','M0-11 2-2 8 0 2 2 0 10-2 1-9-1-2-2Z']
    ],
    wind:[
      ['tide','M-17-2Q-11-9 2-7Q13-6 8-12Q6-14 3-11Q4-18 11-15Q20-11 13-4Q11 0 2-1Z'],
      ['iron','M-11 4Q-4-1 10 1Q21 4 12 11Q7 13 5 8Q11 10 10 6Z'],
      ['tide','M-15 8H0Q7 17-3 17Q1 13-3 12Z']
    ],
    pulse:[
      ['violet','M-19 2H-10L-5-15 2 7 6-9 10 0 18-1V5H8L6 3 1 18-5-1-7 6H-19Z']
    ],
    cloak:[
      ['violet','M-14 14Q-7-1-11-5Q-5-19 3-17Q12-16 10-5L16 13 2 11Z'],
      ['#271e38','M-7-4Q0-15 7-5L3 1H-4Z'],
      ['#ffdb7c','M-8 0 1 3 10-2 2 6 1 9-2 6Z']
    ]
  };
  Object.assign(stamps, {
    house:[
      ['oak','M-12-5H12V13H-12Z'],
      ['ruby','M-17-2 0-17 17-3 15 1 0-9-15 2Z'],
      ['#ffe6a1','M-14-4 0-16 5-11 0-13Z'],
      ['#402738','M-4 13V5Q0-3 4 5V13Z'],
      ['#ffe36a','M-10 2H-6V7H-10ZM6 2H10V7H6Z']
    ],
    shield:[
      ['brass','M-15-12Q-5-12 0-17Q6-12 15-12Q18 7 0 18Q-18 7-15-12Z'],
      ['tide','M-11-9 0-13 11-9Q13 4 0 14Q-14 3-11-9Z'],
      ['#254363','M0-12 9-8 9 2 0 12Z'],
      ['#fff0a7','M0-10 2-2 8 0 2 2 0 9-2 2-8 0-2-2Z']
    ],
    flask:[
      ['iron','M-6-10H6L5-4C23 5 13 16 6 16H-5C-17 14-21 4-5-4Z'],
      ['#329c94','M-12 3Q-7-2 0 1T12 2Q17 15-2 15Q-14 14-12 3Z'],
      ['oak','M-6-17H6V-10H-6Z'],
      ['brass','M-8-12H8V-8H-8Z'],
      ['#f2ffdc','M-2 1H2V5H6V8H2V12H-2V8H-6V5H-2ZM-11 4Q-9-2-6-2L-9 4Z']
    ],
    satchel:[
      ['oak','M-9-7V-13Q0-21 8-14V-7H4V-12Q0-16-5-11V-6Z'],
      ['oak','M-13-8Q-4-12 12-9L16 11 8 15-13 13-16 9Z'],
      ['ruby','M-15-8 12-10 13-2 0 5-14 0Z'],
      ['brass','M-3-3H4V6H-3Z'],
      ['#ffe289','M-11 5-9 6-9 10-12 9ZM9 5 11 4 12 10 9 11Z']
    ],
    chest:[
      ['oak','M-16-6Q-15-17 11-12L16-6V11L-11 14-16 11Z'],
      ['#742a29','M-15-3 15-6V-2L-15 1Z'],
      ['brass','M-12-10-8-12-7 12-12 13ZM9-12 13-11 13 11 9 12ZM-3-6H4V3H-3Z'],
      ['#422334','M-1-3H2V1H-1Z']
    ],
    dish:[
      ['tide','M-17-3H17Q15 12 5 12V15H-5V12Q-15 10-17-3Z'],
      ['brass','M-17-3Q-16-10 0-10T17-3Q11 4 0 2T-17-3Z'],
      ['#d34829','M-12-3Q-6-11 12-4Q8 2-12-3Z'],
      ['#ffe8b5','M-8-4-3-7-1-3-7-2ZM4-6 7-4 4-2 2-5ZM-10-7Q-15-13-8-16L-9-12-6-10ZM4-8Q-3-12 6-19L4-13 7-10Z']
    ],
    bucket:[
      ['iron','M-14 1Q-14-23 0-17Q14-18 14 2H10Q11-13 0-14Q-12-15-10 2Z'],
      ['oak','M-14-5H14L10 14Q0 18-10 14Z'],
      ['tide','M-15-5Q-10-12 13-7Q20-1 0-1Q-11 0-15-5Z'],
      ['#ffda74','M-12 2Q0 6 12 2V5Q0 9-12 5ZM-11 9Q0 13 11 9L10 12Q0 16-10 12Z']
    ],
    goat:[
      ['milk','M-8-6Q-15-15-4-19L-5-14 0-8 7-14 6-19Q18-13 9-5L18-8 15 0 9 1 6 12 0 18-6 12-9 0-15-1-18-8Z'],
      ['#593d41','M-9-9-4-6 5-6 9-9 6 3 1-3-3 2ZM-4 8H5L0 12Z']
    ],
    paw:[
      ['brass','M-13 8Q0-15 13 7Q18 20 1 14Q-19 20-13 8ZM-12-2Q-22-9-14-10Q-9-10-10-4ZM-6-5Q-13-16-5-17Q-1-15-2-6ZM3-6Q0-18 9-16Q12-10 6-5ZM10 0Q10-11 17-8Q20-3 13 0Z']
    ]
  });
  const paths = new Map();
  function shape(g, path, fill, width=0, edge=ink) {
    if (typeof path === 'string') {
      if (!paths.has(path)) paths.set(path,new Path2D(path));
      path = paths.get(path);
    }
    const colors = palettes[fill];
    if (width || colors) {
      g.lineWidth = width || 3.2;
      g.strokeStyle = edge;
      g.stroke(path);
    }
    g.fillStyle = colors ? ramp(g,-8,-14,9,29,...colors) : fill;
    g.fill(path);
  }
  function disk(g,x,y,r,color,border=0,rim=ink) {
    const p = new Path2D(); p.arc(x,y,r,0,Math.PI*2);
    shape(g,p,color,border,rim);
  }
  const glyphs = new Map();
  function stamp(g, id, x, y, size, angle=0) {
    if (!glyphs.has(id)) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 144;
      const ctx = tile.getContext('2d');
      ctx.setTransform(3,0,0,3,72,72);
      ctx.lineJoin = ctx.lineCap = 'round';
      if (['focus','compass','sun'].includes(id)) {
        disk(ctx,0,0,15,'brass');
        disk(ctx,0,0,11,id==='sun'?'#ff8b38':'#224d65',2);
        if (id==='focus') {
          disk(ctx,0,0,7,'ruby',3,'#ffecaa');
          disk(ctx,0,0,2.4,'#ffefcc');
        } else if (id==='compass') {
          shape(ctx,'M-9 10-3-3 10-11 4 4Z','milk');
          shape(ctx,'M-3-3 10-11 4 4Z','#fa4a49');
        } else {
          for (let i=0;i<8;i++) { ctx.rotate(Math.PI/4); shape(ctx,'M-2-13 0-21 2-13Z','#ffe991',1); }
          disk(ctx,-2,-3,6,'#ffe487');
        }
      } else for (const [color,path] of stamps[id]) shape(ctx,path,color);
      glyphs.set(id,tile);
    }
    g.save(); g.translate(x,y); g.rotate(angle);
    g.drawImage(glyphs.get(id),-24*size,-24*size,48*size,48*size);
    g.restore();
  }

  function illustration(perk, tier) {
    const rank = training[perk.id.split('.')[1]];
    const scene = rank ? [[trades[perk.job],-6,-4],[rank,10,9]] : scenes[perk.id];
    return medallion(perk.id, scene, tier);
  }

  function tactic(role) {
    const [tier, scene] = {
      heal:['common', [['sun',5,-7],['heart',-4,6]]],
      tank:['rare', [['shield',0,1]]],
      damage:['epic', [['focus',0,0]]]
    }[role];
    return medallion(role, scene, tier);
  }

  function medallion(key, scene, tier) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    canvas.className = 'perk-art';
    canvas.setAttribute('aria-hidden','true');
    const g = canvas.getContext('2d');
    g.setTransform(3,0,0,3,96,96);
    g.lineJoin = 'round';
    const [dark,mid,light,trim] = tiers[tier];
    const seed = [...key].reduce((v,ch) => Math.imul(v,31)+ch.charCodeAt(0),11);
    disk(g,0,0,30,ramp(g,0,-31,0,63,trim,light,dark,trim),2.3);
    const sky = g.createRadialGradient(-4,-6,1,0,0,28);
    sky.addColorStop(0,light); sky.addColorStop(.64,mid); sky.addColorStop(1,dark);
    disk(g,0,0,27.7,sky,1.9);
    g.save(); g.beginPath(); g.arc(0,0,27.7,0,Math.PI*2); g.clip();
    for (let i=0;i<16;i++) {
      g.rotate(Math.PI/8);
      shape(g,'M0 0-2-30 3-30Z',i%2 ? '#faffe928' : '#faffe910');
    }
    for (let i=0;i<32;i++) disk(g,sample(seed+i)*56-28,sample(seed+77+i)*56-28,i%4?.44:.97,'#fffadaaf');
    shape(g,'M-28 11-21 1-19 7-12-4-5 7 9 1 13 7 23-5 28 11V31H-28Z',dark+'8e');
    shape(g,'M-28 20-21 11-10 17 7 12 11 14 26 6 28 21V32H-28Z',dark+'ca');
    g.restore();
    for (let i=0;i<4;i++) {
      g.rotate(Math.PI/2);
      shape(g,'M-2.8-29 0-32 2.8-29 0-26Z',trim,1);
    }
    for (const [id,x,y] of scene) {
      const scale = id==='star' && scene.length>1 ? .46 : scene.length===1 ? 1.28 : scene.length===2 ? .89 : .76;
      stamp(g,id,x,y,scale,(sample(seed+x*3+y)-.5)*.24);
    }
    return canvas;
  }

  const catalog = new Map(Colony.perks.map(perk => [perk.id,perk]));
  const schools = {
    wood:['#ffbd5a','leaf'], farm:['#ccf979','crop'], mine:['#92e2ff','stone'],
    build:['#ffc878','hammer'], heal:['#61ffbc','heart'], cook:['#ff9251','flame'],
    craft:['#ff9b63','bolt'], haul:['#a6e2f9','wind'], forage:['#abf7a8','leaf'],
    tame:['#fff1c1','paw'], hunt:['#ff9c6a','paw'], combat:['#ffd966','star'],
    firefight:['#55dfff','drop'], research:['#a4ddff','star']
  };
  const names = { challenge:'Вызов', heal:'Свет посоха' };
  function signal(event) {
    const perk = catalog.get(event.perk);
    if (event.staff) {
      const amount = event.restored ? ' +' + event.restored : '';
      return { job:'heal', icon:perk ? 'sun' : 'heart', particle:'heart', color:'#62ffc4', label:(perk?.name ?? names.heal) + amount };
    }
    if (perk) {
      const job = perk.job ?? 'combat';
      const [color,particle] = schools[job];
      const rank = training[event.perk.split('.')[1]];
      const scene = scenes[event.perk];
      const icon = rank ?? scene.find(([id]) => id !== 'star')?.[0] ?? 'star';
      const label = event.kind==='meleeHit' && ['measuredThrust','firmFootingCombat','firstLunge'].includes(perk.id) ?
        perk.name + ' · ' + event.label.split(' · ').pop() : event.label ?? perk.name;
      return { job, icon, particle, color: event.linked ? '#ffe883' : color, label };
    }
    if (event.kind==='challenge') {
      return { job:'combat', icon:'shield', particle:'star', color:'#ffce63', label:names.challenge };
    }
  }

  function ring(g, radius, height, color, width, angle=0, arc=Math.PI*2) {
    g.strokeStyle=color; g.lineWidth=width; g.beginPath();
    g.ellipse(0,0,radius,height,0,angle,angle+arc);
    g.stroke();
  }
  function burst(g, effect, event, x, y, age, reduced) {
    const learned = event.kind==='learned';
    const { color,job,icon,particle } = effect;
    const duration = learned || event.linked ? 1070 : 780;
    if (age<0 || age>duration) return;
    const t = reduced ? .24 : age/duration;
    const spread = 1-(1-t)**3;
    g.save();
    g.translate(x,y);
    g.lineCap='round';
    g.globalAlpha = Math.min(1, (duration-age)/(duration*.5));
    const radius = learned ? 24 : event.linked ? 20 : 16;
    const r = 5+(radius-5)*spread;
    if (!learned && (event.kind==='challenge' || event.blocked || event.protector!==undefined)) {
      // A shield rises between two halves of a ward. The target stays visible.
      const rise = 4*spread;
      for (const sign of [-1,1]) {
        const a = sign < 0 ? Math.PI : 0;
        ring(g,r,r*.75,'#80e8ff66',4,a-.92,a+.92);
        ring(g,r,r*.75,'#affaff',1.25,a-.92,a+.92);
      }
      stamp(g,'shield',0,-9-rise,.51);
    } else if (!learned && (event.staggers || event.combo)) {
      const shade = event.combo ? '#ffae62':'#8becff';
      const radius = event.combo ? 19-spread*12 : r;
      for (let i=0;i<4;i++) {
        const a = Math.PI*i/2+(event.combo ? t : -.3);
        ring(g,radius,radius,shade,1.35,a-.45,a+.45);
        stamp(g,'star',Math.cos(a)*radius,Math.sin(a)*radius,.25,a);
      }
    } else if (learned || event.linked || job==='heal' || job==='farm' || job==='tame') {
      g.translate(0,6);
      if (learned || event.linked) {
        const beam = ramp(g,0,0,0,-42,color+'65',color+'00');
        g.fillStyle=beam;
        g.fillRect(-r*.76,-42,1.52*r,42);
        ring(g,r+3,r*.48+2,color,.73,-t*7,4.7);
      }
      ring(g,r,r*.49,color,1.36);
      ring(g,r*.8,r*.4,'#fff5b9',.64);
      if (!reduced) for (let i=0;i<7;i++) {
        const px = Math.cos(i*2.39+t*1.1)*r;
        const py = -5-t*24*(.55+sample(55+i)) + Math.sin(i*2.39)*r*.49;
        if (job==='heal' && !learned) {
          g.fillStyle=color;
          g.fillRect(px-2,py-.61,4,1.22); g.fillRect(px-.61,py-2,1.22,4);
        } else stamp(g,learned||event.linked?'star':particle,px,py,.11+i%2*.055,t*2);
      }
    } else if (job==='combat' || job==='wood' || job==='hunt') {
      const count = event.perk==='doubleStrike' ? 2 : 1;
      for (let i=0;i<count;i++) {
        const a = i*Math.PI+spread*3.4-3;
        const arc = event.perk==='sweep' ? 5.4 : 2.45;
        ring(g,r,r*.78,color+'65',5,a,arc);
        ring(g,r,r*.78,color,1.7,a,arc);
        ring(g,r-1,r*.78-1,'#fffae5',.84,a+.4,arc-.45);
        stamp(g,'star',Math.cos(a+arc)*r,Math.sin(a+arc)*r*.78,.24,t);
      }
    } else {
      const fire = job==='cook' || job==='craft';
      ring(g,r,r*.46,color,1.17);
      if (!reduced) for (let i=0; i<7; i++) {
        const a=i*2.4, dx=Math.sin(a)*r, dy=Math.cos(a)*r*.5;
        const rise = fire ? t*26 : 17*4*t*(1-t);
        stamp(g,particle,dx,dy-rise,.11+(i%3)*.035,a*t);
      }
    }
    if (!reduced && learned) stamp(g,icon,0,-30-5*spread,.44);
    g.restore();
  }

  function callout(g, effect, event, left, y, width, fade) {
    const { icon,color,label } = effect;
    g.save(); g.translate(left,y);
    g.globalAlpha = fade;
    const plaque = new Path2D();
    plaque.roundRect(0,-10,width,20,6);
    shape(g,plaque,'#102232f2',2,color);
    disk(g,10,0,10,'#223346',1.8,color);
    stamp(g,icon,10,0,.46);
    if (event.linked) stamp(g,'star',width-9,0,.32);
    g.fillStyle=color;
    g.fillText(label,(width+20-(event.linked?15:0))/2,0,width-29-(event.linked?14:0));
    g.restore();
  }

  return { illustration, tactic, signal, burst, callout };
})();
