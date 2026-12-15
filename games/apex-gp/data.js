/* Apex GP content: scenery themes, circuits (shapes are generated in track.js from these specs),
   the six career teams, car parts, sponsors, the cosmetics shop, and trophies. Everything here
   is original to this game. */
const ApexData = (() => {
  // ---------- Scenery themes ----------
  // grass/road/rumble alternate per stripe. far/mid are the parallax hills. sprites: roadside props.
  const THEMES = {
    coast: { sky: ['#5fb4ff', '#bfe4ff'], fog: '#cfe9ff', grass: ['#5db04a', '#55a444'], road: ['#6b6f78', '#676b74'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#7fa8c9', mid: '#5e9a5a', sea: '#2e86d6', sprites: ['palm', 'palm', 'billboard', 'flag'], sun: '#fff6c8', off: '#e8d9a0' },
    desert: { sky: ['#f7a35c', '#ffe0a8'], fog: '#ffd9a0', grass: ['#d9b26a', '#cfa75e'], road: ['#77706a', '#726b65'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#c98a5a', mid: '#b5733f', sprites: ['cactus', 'rock', 'billboard', 'cactus'], sun: '#ffeaa0', off: '#e6c98a' },
    city: { sky: ['#4a8fd8', '#b8d8f4'], fog: '#c8d8e8', grass: ['#7a7f88', '#757a83'], road: ['#4a4d56', '#464951'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#8fa3bd', mid: '#5a6378', sprites: ['building', 'lamp', 'billboard', 'building'], sun: '#ffffff', skyline: true, off: '#9a9ea6' },
    forest: { sky: ['#7fb8e8', '#d8ecf5'], fog: '#c8dfe6', grass: ['#3f8a3a', '#3a8035'], road: ['#686c74', '#646870'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#7f9fb5', mid: '#2f6a3a', sprites: ['pine', 'pine', 'oak', 'billboard'], sun: '#ffffff', off: '#d8c890' },
    alpine: { sky: ['#9cc8ff', '#eaf4ff'], fog: '#e8f0f8', grass: ['#e9eef3', '#dfe6ed'], road: ['#5d6169', '#595d65'], rumble: ['#2f6fd6', '#f4f4f4'], lane: '#f4f4f4', far: '#b8c8de', mid: '#8fa4bd', sprites: ['snowpine', 'snowpine', 'flag', 'billboard'], sun: '#ffffff', snowcaps: true, off: '#cfd6de' },
    sunset: { sky: ['#ff6a5a', '#ffc27a'], fog: '#ffb07a', grass: ['#6a9a3a', '#638f35'], road: ['#6a5f66', '#665b62'], rumble: ['#ffc53d', '#3a2a2a'], lane: '#fff0d8', far: '#a05a7a', mid: '#6a3a5a', sea: '#c86a6a', sprites: ['palm', 'oak', 'billboard', 'flag'], sun: '#ffe8a0', off: '#e8c890' },
    canyon: { sky: ['#4aa0e8', '#a8d8ff'], fog: '#e8c8a0', grass: ['#b8643a', '#ad5d36'], road: ['#6a625c', '#665e58'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#c0703f', mid: '#9a4a2a', sprites: ['rock', 'cactus', 'rock', 'billboard'], sun: '#fff6c8', off: '#d8a070' },
    airfield: { sky: ['#6fa8e0', '#d4e6f6'], fog: '#d8e4ee', grass: ['#7aa850', '#73a04a'], road: ['#5f636b', '#5b5f67'], rumble: ['#ffc53d', '#1b1d22'], lane: '#f4f4f4', far: '#9ab0c4', mid: '#6a8a50', sprites: ['hangar', 'flag', 'billboard', 'tent'], sun: '#ffffff', off: '#c8c4a8' },
    lakeside: { sky: ['#78b4f0', '#d0e8fa'], fog: '#d0e4f0', grass: ['#4f9a48', '#4a9243'], road: ['#666a72', '#62666e'], rumble: ['#2f6fd6', '#f4f4f4'], lane: '#f4f4f4', far: '#6f94b0', mid: '#3f7a48', sea: '#3a8ac8', sprites: ['oak', 'pine', 'billboard', 'tent'], sun: '#ffffff', off: '#d8c890' },
    blossom: { sky: ['#8ac0f0', '#f0e0f0'], fog: '#f0dcea', grass: ['#6aaa58', '#64a252'], road: ['#6a6670', '#66626c'], rumble: ['#ff6fb5', '#f4f4f4'], lane: '#f4f4f4', far: '#a8a0c8', mid: '#5a8a5a', sprites: ['blossom', 'blossom', 'billboard', 'oak'], sun: '#fff8f0', off: '#e8d8b0' },
    autumn: { sky: ['#7aa8d8', '#e8dcc8'], fog: '#e0d0b8', grass: ['#8a9a3a', '#829236'], road: ['#666268', '#625e64'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#9a8aa0', mid: '#a0602a', sprites: ['autumn', 'autumn', 'pine', 'billboard'], sun: '#fff0d0', off: '#d8b880' },
    quarry: { sky: ['#8ab0d0', '#dce6ee'], fog: '#d8dcdc', grass: ['#9a958a', '#938e83'], road: ['#5e5c5a', '#5a5856'], rumble: ['#ff8a3d', '#1b1d22'], lane: '#f4f4f4', far: '#a8a090', mid: '#7a7468', sprites: ['rock', 'rock', 'billboard', 'tent'], sun: '#ffffff', off: '#b8a888' },
    plateau: { sky: ['#5a9ae0', '#c8e0f4'], fog: '#e0dcc8', grass: ['#b8a858', '#b0a052'], road: ['#6a6660', '#66625c'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#8a7a6a', mid: '#9a8a4a', sprites: ['rock', 'oak', 'billboard', 'flag'], sun: '#ffffff', off: '#d8c890' },
    expo: { sky: ['#5ac0f0', '#d8f0fa'], fog: '#d8ecf4', grass: ['#5ab07a', '#54a873'], road: ['#4e5260', '#4a4e5c'], rumble: ['#a46bff', '#f4f4f4'], lane: '#f4f4f4', far: '#88b0c8', mid: '#4a6a8a', sprites: ['building', 'billboard', 'lamp', 'flag'], sun: '#ffffff', skyline: true, off: '#c8ccd4' },
    river: { sky: ['#6ab0e8', '#d0ecf8'], fog: '#cce4ec', grass: ['#4aa050', '#45984b'], road: ['#646870', '#60646c'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#80a0b0', mid: '#3a7a4a', sea: '#3a90b8', sprites: ['oak', 'oak', 'billboard', 'pine'], sun: '#ffffff', off: '#d8c890' },
    oasis: { sky: ['#f0a860', '#fff0c0'], fog: '#ffe8b0', grass: ['#d8b870', '#d0b068'], road: ['#78706a', '#746c66'], rumble: ['#3ddc84', '#f4f4f4'], lane: '#f4f4f4', far: '#c89a68', mid: '#4a9a5a', sea: '#3ab0c0', sprites: ['palm', 'palm', 'billboard', 'tent'], sun: '#fff0b0', off: '#e8d098' },
    volcanic: { sky: ['#3a2438', '#e8704a'], fog: '#b86a58', grass: ['#3c3436', '#383032'], road: ['#55525a', '#514e56'], rumble: ['#ff6a2a', '#f4f4f4'], lane: '#f4f4f4', far: '#6a3a46', mid: '#2e2228', sea: '#e8581a', sprites: ['rock', 'rock', 'billboard', 'flag'], sun: '#ffd0a0', off: '#6a5a54' },
    jungle: { sky: ['#5ab8c8', '#d8f4e0'], fog: '#b8e0cc', grass: ['#2f8a3e', '#2b8038'], road: ['#5c6064', '#585c60'], rumble: ['#ffc53d', '#1b1d22'], lane: '#f4f4f4', far: '#5a9a8a', mid: '#1f6a34', sprites: ['palm', 'oak', 'palm', 'billboard'], sun: '#fffbd8', off: '#a89868' },
    saltflat: { sky: ['#4a90e0', '#e8f2ff'], fog: '#eef2f6', grass: ['#e8e4da', '#e0dcd0'], road: ['#54565e', '#505259'], rumble: ['#2f6fd6', '#e03a3a'], lane: '#f4f4f4', far: '#a8b8d0', mid: '#c8c0b0', sprites: ['flag', 'billboard', 'tent', 'rock'], sun: '#ffffff', off: '#f0ece0' },
    heath: { sky: ['#8a9ac0', '#e0dce8'], fog: '#d4d0dc', grass: ['#7a7a4a', '#747444'], road: ['#5e5c64', '#5a5860'], rumble: ['#e03a3a', '#f4f4f4'], lane: '#f4f4f4', far: '#8a7a9a', mid: '#6a4a6a', sprites: ['rock', 'pine', 'billboard', 'flag'], sun: '#f4f0ff', off: '#a89a80' },
    polar: { sky: ['#1a2a5a', '#6ac0b0'], fog: '#8ab0c0', grass: ['#c8d8e8', '#c0d0e2'], road: ['#484c58', '#444854'], rumble: ['#2ec4b6', '#f4f4f4'], lane: '#f4f4f4', far: '#7a90b8', mid: '#4a5a80', sprites: ['snowpine', 'snowpine', 'lamp', 'billboard'], sun: '#d8fff0', snowcaps: true, off: '#b0c0d0' },
    metro: { sky: ['#2a2458', '#ff8a9a'], fog: '#a87aa0', grass: ['#4a4a5a', '#464656'], road: ['#3e404a', '#3a3c46'], rumble: ['#ff2a8a', '#2ee8ff'], lane: '#f4f4f4', far: '#5a4a80', mid: '#2a2448', sprites: ['tower', 'lamp', 'billboard', 'building'], sun: '#ffd0e0', skyline: true, off: '#5a586a' },
  };

  // ---------- Circuits ----------
  // style: street (tight corners, walls), flow (medium corners), fast (long straights, sweepers),
  // hilly, bowl (four banked bends), eight (figure of eight over a bridge).
  // cond: day, night, rain, storm (rain arrives mid-race), dusk (lights come on past half distance).
  // tier: the career season that unlocks it. len: lap length in road segments.
  const C = (id, name, place, theme, style, cond, tier, len, seed, extra = {}) => ({ id, name, place, theme, style, cond, tier, len, seed, ...extra });
  const CIRCUITS = [
    // Season 1
    C('saltmarsh', 'Saltmarsh Bay', 'Coast', 'coast', 'flow', 'day', 1, 1700, 11, { gravel: true }),
    C('copper', 'Copper Mesa', 'Desert', 'desert', 'fast', 'day', 1, 2000, 23),
    C('kingsgate', 'Kingsgate Park', 'Parkland', 'forest', 'flow', 'day', 1, 1650, 37, { gravel: true }),
    C('runway', 'Runway Nine', 'Airfield', 'airfield', 'fast', 'day', 1, 1900, 41, { verts: 5 }),
    C('lantern', 'Lantern Harbour', 'Harbour city', 'city', 'street', 'night', 1, 1500, 53, { tunnel: [0.42, 0.5] }),
    C('brightwater', 'Brightwater Lake', 'Lakeside', 'lakeside', 'flow', 'day', 1, 1750, 67),
    C('vintner', 'Vintner Hills', 'Wine country', 'autumn', 'hilly', 'day', 1, 1800, 71, { gravel: true }),
    C('cobalt', 'Cobalt Docks', 'Port', 'city', 'street', 'day', 1, 1450, 83),
    C('sunfall', 'Sunfall Ring', 'Riviera', 'sunset', 'fast', 'day', 1, 1900, 97),
    C('juniper', 'Juniper Loop', 'Highlands', 'forest', 'hilly', 'day', 1, 1600, 101, { gravel: true }),
    // Season 2
    C('crossover', 'Crossover Eight', 'Airfield', 'airfield', 'eight', 'day', 2, 1800, 113),
    C('mistypines', 'Misty Pines', 'Northwoods', 'forest', 'hilly', 'rain', 2, 1750, 127, { gravel: true }),
    C('sakura', 'Sakura Rise', 'Valley', 'blossom', 'flow', 'day', 2, 1700, 131),
    C('oldquarter', 'Old Quarter', 'Old town', 'city', 'street', 'day', 2, 1500, 149, { tunnel: [0.6, 0.66] }),
    C('ember', 'Ember Coast', 'Riviera', 'sunset', 'flow', 'dusk', 2, 1800, 151),
    C('velvet', 'Velvet Night', 'Downtown', 'city', 'street', 'night', 2, 1550, 163),
    // Season 3
    C('stormfront', 'Stormfront Valley', 'Northwoods', 'forest', 'flow', 'rain', 3, 1800, 173, { gravel: true }),
    C('highline', 'Highline Pass', 'Alps', 'alpine', 'hilly', 'day', 3, 1900, 181),
    C('dunesea', 'Dune Sea', 'Desert', 'desert', 'fast', 'day', 3, 2100, 191),
    C('serpent', 'Serpent Gorge', 'Canyon', 'canyon', 'street', 'day', 3, 1650, 199, { tunnel: [0.2, 0.27] }),
    C('rainbowl', 'Rainbowl', 'Moorland', 'lakeside', 'bowl', 'rain', 3, 1600, 211),
    C('glacier', 'Glacier Ring', 'Ice fields', 'alpine', 'flow', 'day', 3, 1750, 223),
    // Season 4
    C('thunder', 'Thunder Oval', 'Plains', 'plateau', 'bowl', 'day', 4, 1700, 227),
    C('slatefall', 'Slatefall Quarry', 'Quarry', 'quarry', 'flow', 'day', 4, 1700, 229, { dirt: [0.55, 0.7] }),
    C('scarlet', 'Scarlet Bluffs', 'Canyon', 'canyon', 'hilly', 'day', 4, 1850, 233),
    C('summit', 'Summit Plateau', 'Highlands', 'plateau', 'hilly', 'day', 4, 1900, 239),
    C('prairie', 'Prairie Run', 'Plains', 'plateau', 'fast', 'day', 4, 2100, 241),
    C('lagoon', 'Moonlit Lagoon', 'Islands', 'coast', 'flow', 'night', 4, 1750, 251),
    C('coil', 'Coil Gardens', 'Garden city', 'blossom', 'street', 'day', 4, 1550, 257),
    // Season 5
    C('galepoint', 'Gale Point', 'Coast', 'coast', 'fast', 'storm', 5, 1900, 263),
    C('neontwilight', 'Neon Twilight', 'Downtown', 'city', 'street', 'dusk', 5, 1600, 269, { tunnel: [0.3, 0.36] }),
    C('fourpeaks', 'Four Peaks', 'Alps', 'alpine', 'hilly', 'day', 5, 1950, 271),
    C('harbourlights', 'Harbour Lights', 'Bayfront', 'sunset', 'street', 'dusk', 5, 1550, 277),
    C('midnight', 'Midnight Strip', 'Desert', 'desert', 'fast', 'night', 5, 2000, 281),
    // Season 6
    C('expo', 'Expo Circuit', 'Exhibition park', 'expo', 'street', 'day', 6, 1650, 283),
    C('riverbend', 'Riverbend', 'River valley', 'river', 'flow', 'day', 6, 1800, 293, { gravel: true }),
    C('opal', 'Opal Dunes', 'Desert', 'desert', 'flow', 'night', 6, 1850, 307),
    C('mirage', 'Mirage Springs', 'Oasis', 'oasis', 'fast', 'storm', 6, 1950, 311),
    // Extra venues, spread across the seasons.
    C('cinder', 'Cinder Crater', 'Volcano', 'volcanic', 'hilly', 'dusk', 1, 1700, 313, { gravel: true }),
    C('whitepan', 'Whitepan Flats', 'Salt lake', 'saltflat', 'fast', 'day', 1, 2050, 317),
    C('emerald', 'Emerald Run', 'Rainforest', 'jungle', 'flow', 'day', 2, 1750, 331, { gravel: true }),
    C('heatherdown', 'Heatherdown', 'Moorland', 'heath', 'flow', 'day', 2, 1650, 337),
    C('electric', 'Electric Mile', 'Neon district', 'metro', 'street', 'night', 2, 1550, 347),
    C('aurora', 'Aurora Ring', 'Polar station', 'polar', 'flow', 'night', 3, 1800, 349),
    C('basalt', 'Basalt Switchback', 'Volcano', 'volcanic', 'hilly', 'day', 3, 1850, 353, { gravel: true }),
    C('monsoon', 'Monsoon Park', 'Rainforest', 'jungle', 'flow', 'storm', 3, 1800, 359),
    C('mirror', 'Mirror Lake Speedway', 'Salt lake', 'saltflat', 'bowl', 'day', 3, 1600, 367),
    C('paperlane', 'Paper Lantern Streets', 'Old town', 'blossom', 'street', 'dusk', 4, 1500, 373, { tunnel: [0.5, 0.56] }),
    C('grouse', 'Grouse Fell', 'Moorland', 'heath', 'hilly', 'rain', 4, 1850, 379, { gravel: true }),
    C('skyline', 'Skyline Sprint', 'Neon district', 'metro', 'street', 'dusk', 4, 1650, 383),
    C('icebreaker', 'Icebreaker', 'Polar station', 'polar', 'fast', 'night', 5, 1950, 389),
    C('vinegrove', 'Vinegrove', 'Wine country', 'autumn', 'flow', 'day', 5, 1800, 397, { gravel: true }),
    C('tidewater', 'Tidewater Loop', 'Islands', 'coast', 'eight', 'day', 5, 1850, 401),
    C('obsidian', 'Obsidian Coast', 'Volcano', 'volcanic', 'fast', 'night', 6, 2000, 409),
    C('canopy', 'Canopy Climb', 'Rainforest', 'jungle', 'hilly', 'rain', 6, 1900, 419, { dirt: [0.4, 0.52] }),
    C('grandcentral', 'Grand Central', 'Metropolis', 'metro', 'street', 'day', 6, 1700, 421, { tunnel: [0.24, 0.3] }),
  ];
  const COND_NAMES = { day: 'Day', night: 'Night', rain: 'Rain', storm: 'Rain arrives', dusk: 'Day into night' };

  // ---------- Teams, drivers and the car ----------
  // base: starting part levels (0..20). The rookie team is the slowest.
  const TEAMS = [
    { id: 'solaris', name: 'Solaris', color: '#ffc53d', dark: '#16140c', accent: '#f4f4f4', base: 15 },
    { id: 'vanta', name: 'Vanta Racing', color: '#1f2128', dark: '#2ec4b6', accent: '#f4f4f4', base: 13 },
    { id: 'kestrel', name: 'Kestrel GP', color: '#e03a3a', dark: '#f4f4f4', accent: '#1b1d22', base: 11 },
    { id: 'meridian', name: 'Meridian', color: '#2f6fd6', dark: '#ff8a3d', accent: '#f4f4f4', base: 9 },
    { id: 'thistle', name: 'Thistle Motorsport', color: '#7a4ad6', dark: '#3ddc84', accent: '#f4f4f4', base: 6 },
    { id: 'pioneer', name: 'Pioneer Racing', color: '#e8eef7', dark: '#2a4a8a', accent: '#ffc53d', base: 3 },
  ];
  // Eleven rivals; skill nudges their pace. Two per team, and you replace one.
  const DRIVERS = [
    { name: 'K. Arden', skill: 1.0, num: 7 }, { name: 'M. Sato', skill: 0.985, num: 22 },
    { name: 'L. Moreau', skill: 0.995, num: 16 }, { name: 'J. Okafor', skill: 0.98, num: 31 },
    { name: 'R. Lindqvist', skill: 0.99, num: 5 }, { name: 'T. Varga', skill: 0.975, num: 44 },
    { name: 'S. Rossi', skill: 0.985, num: 12 }, { name: 'A. Kowal', skill: 0.97, num: 9 },
    { name: 'D. Mendes', skill: 0.98, num: 27 }, { name: 'H. Park', skill: 0.965, num: 3 },
    { name: 'E. Novak', skill: 0.97, num: 18 }, { name: 'P. Haddad', skill: 0.96, num: 63 },
  ];
  // The seven parts, each 0..20.
  const PARTS = [
    { id: 'engine', name: 'Engine', desc: 'Top speed on the straights.' },
    { id: 'aero', name: 'Aerodynamics', desc: 'Grip and speed through fast corners.' },
    { id: 'gearbox', name: 'Gearbox', desc: 'Acceleration out of the corners.' },
    { id: 'brakes', name: 'Brakes', desc: 'Stopping power: brake later.' },
    { id: 'suspension', name: 'Suspension', desc: 'Stability over kerbs and when you run wide.' },
    { id: 'hybrid', name: 'Hybrid system', desc: 'Extra punch out of slow corners and a little top speed.' },
    { id: 'tyres', name: 'Tyre compound', desc: 'Grip in every corner, most of all in the wet.' },
  ];
  const MAX_LEVEL = 20;
  const partCost = lv => 20 + lv * 9;   // DP to develop the next level
  // Car performance from part levels.
  function perf(lv) {
    const [en, ae, gb, br, su, hy, ty] = lv;
    return {
      top: 0.93 + en * 0.0032 + hy * 0.0008,
      accel: 0.86 + gb * 0.0055 + hy * 0.0045,
      grip: 0.88 + ae * 0.0045 + ty * 0.0025 + su * 0.001,
      brake: 0.82 + br * 0.009,
      stable: 0.8 + su * 0.01,
      wet: 0.86 + ty * 0.005,
    };
  }
  const EQUAL = perf(Array(7).fill(12));

  // Championship points, top eight.
  const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
  // DP for each finishing place in a career race.
  const DP_RACE = [60, 48, 40, 34, 29, 25, 21, 18, 15, 12, 10, 8];
  // Credits for each finishing place, every mode.
  const CR_RACE = [120, 95, 80, 65, 55, 48, 42, 36, 30, 26, 22, 20];

  const LEVELS = [
    { name: 'Rookie', pace: 0.9, mult: 1, ai: 0 },
    { name: 'Amateur', pace: 0.97, mult: 1.5, ai: 1 },
    { name: 'Pro', pace: 1.02, mult: 2.2, ai: 2 },
    { name: 'Elite', pace: 1.055, mult: 3, ai: 3 },
    { name: 'Legend', pace: 1.085, mult: 4, ai: 4 },
  ];

  // Sponsors: one deal per season. goal(r) gets a race result; pay is credits per race met.
  const SPONSORS = [
    { id: 'turbocola', name: 'Turbo Cola', color: '#e03a3a', ink: '#ffffff', text: 'Finish in the top 8', goal: r => r.pos <= 8, pay: 70 },
    { id: 'gemmine', name: 'Gem Mine', color: '#a46bff', ink: '#ffffff', text: 'Finish in the top 5', goal: r => r.pos <= 5, pay: 110 },
    { id: 'novafuel', name: 'Nova Fuel', color: '#2f6fd6', ink: '#ffffff', text: 'Beat your teammate', goal: r => r.beatMate, pay: 90 },
    { id: 'rocketoil', name: 'Rocket Oil', color: '#ff8a3d', ink: '#1b1d22', text: 'Gain 3 places from your grid slot', goal: r => r.grid - r.pos >= 3, pay: 120 },
    { id: 'tacotruck', name: 'Taco Truck', color: '#3ddc84', ink: '#0d2a1a', text: 'Finish every race', goal: () => true, pay: 45 },
    { id: 'pixelphones', name: 'Pixel Phones', color: '#ffc53d', ink: '#1c1500', text: 'Finish on the podium', goal: r => r.pos <= 3, pay: 200 },
    { id: 'frostbyte', name: 'Frostbyte', color: '#9fe3ff', ink: '#10244a', text: 'Set the fastest lap of the race', goal: r => r.fastest, pay: 160 },
    { id: 'orbitair', name: 'Orbit Air', color: '#ff6fb5', ink: '#2a0a1a', text: 'Qualify in the top 6', goal: r => r.grid <= 6, pay: 100 },
  ];
  // Trackside boards.
  const BOARDS = [['PIXEL', '#ffc53d', '#1c1500'], ['TURBO COLA', '#e03a3a', '#ffffff'], ['GEM MINE', '#a46bff', '#ffffff'], ['APEX', '#1b1e24', '#ffc53d'], ['TACO TRUCK', '#3ddc84', '#0d2a1a'], ['NOVA FUEL', '#2f6fd6', '#ffffff'], ['ROCKET OIL', '#ff8a3d', '#1b1e24'], ['FROSTBYTE', '#9fe3ff', '#10244a']];

  // ---------- Cosmetics ----------
  const PALETTE = ['#f4f4f4', '#1b1d22', '#3a3f4a', '#8a919e', '#e03a3a', '#ff6a3d', '#ff8a3d', '#ffc53d', '#ffe66b', '#9be15d', '#3ddc84', '#1f9a5a', '#2ec4b6', '#4fd1ff', '#2f6fd6', '#1a2f6a', '#7a4ad6', '#a46bff', '#ff6fb5', '#b0306a', '#8a5a34', '#d8c08a'];
  // Body patterns. cost in credits; 0 is owned from the start.
  const PATTERNS = [
    { id: 'solid', name: 'Solid', cost: 0 },
    { id: 'stripe', name: 'Centre stripe', cost: 0 },
    { id: 'twin', name: 'Twin stripes', cost: 150 },
    { id: 'halves', name: 'Split', cost: 150 },
    { id: 'nose', name: 'Painted nose', cost: 200 },
    { id: 'sash', name: 'Sash', cost: 250 },
    { id: 'chevron', name: 'Chevrons', cost: 300 },
    { id: 'fade', name: 'Fade', cost: 300 },
    { id: 'pinstripe', name: 'Pinstripes', cost: 350 },
    { id: 'checker', name: 'Chequers', cost: 450 },
    { id: 'bolt', name: 'Lightning', cost: 500 },
    { id: 'camo', name: 'Pixel camo', cost: 600 },
    { id: 'hoops', name: 'Hoops', cost: 300 },
    { id: 'diagonal', name: 'Diagonal', cost: 300 },
    { id: 'arrow', name: 'Arrow', cost: 400 },
    { id: 'wave', name: 'Wave', cost: 450 },
    { id: 'dots', name: 'Polka', cost: 450 },
    { id: 'edge', name: 'Outline', cost: 350 },
    { id: 'quarters', name: 'Quarters', cost: 350 },
    { id: 'speed', name: 'Speed lines', cost: 550 },
  ];
  const HELMETS = [
    { id: 'plain', name: 'Plain', cost: 0 },
    { id: 'visor', name: 'Visor stripe', cost: 0 },
    { id: 'crown', name: 'Crown band', cost: 120 },
    { id: 'split', name: 'Split', cost: 150 },
    { id: 'star', name: 'Star', cost: 200 },
    { id: 'dots', name: 'Dots', cost: 200 },
    { id: 'flame', name: 'Flames', cost: 300 },
    { id: 'chequer', name: 'Chequer', cost: 350 },
  ];
  const STRIPES = [
    { id: 'none', name: 'None', color: null, cost: 0 },
    { id: 'white', name: 'White', color: '#f4f4f4', cost: 0 },
    { id: 'yellow', name: 'Yellow', color: '#ffd23d', cost: 80 },
    { id: 'red', name: 'Red', color: '#ff3a3a', cost: 80 },
    { id: 'green', name: 'Green', color: '#3ddc84', cost: 80 },
    { id: 'blue', name: 'Blue', color: '#4fa0ff', cost: 80 },
    { id: 'purple', name: 'Purple', color: '#b07aff', cost: 120 },
    { id: 'orange', name: 'Orange', color: '#ff8a3d', cost: 120 },
    { id: 'gold', name: 'Gold', color: '#ffcf5a', cost: 250 },
  ];
  // Ready-made liveries for the shop: pattern + three colours.
  const LIVERIES = [
    { id: 'rookie', name: 'Rookie White', pattern: 'stripe', c: ['#f4f4f4', '#2f6fd6', '#1b1d22'], cost: 0 },
    { id: 'goldrush', name: 'Gold Rush', pattern: 'solid', c: ['#ffc53d', '#1b1d22', '#f4f4f4'], cost: 200 },
    { id: 'midnight', name: 'Midnight', pattern: 'pinstripe', c: ['#1a2f6a', '#4fd1ff', '#f4f4f4'], cost: 350 },
    { id: 'mint', name: 'Mint Rocket', pattern: 'nose', c: ['#2ec4b6', '#1b1d22', '#f4f4f4'], cost: 350 },
    { id: 'heatwave', name: 'Heatwave', pattern: 'fade', c: ['#ffc53d', '#e03a3a', '#1b1d22'], cost: 400 },
    { id: 'royal', name: 'Royal Sash', pattern: 'sash', c: ['#7a4ad6', '#ffc53d', '#f4f4f4'], cost: 400 },
    { id: 'arrowhead', name: 'Arrowhead', pattern: 'chevron', c: ['#1b1d22', '#ff6a3d', '#f4f4f4'], cost: 450 },
    { id: 'bubblegum', name: 'Bubblegum', pattern: 'twin', c: ['#ff6fb5', '#f4f4f4', '#1b1d22'], cost: 300 },
    { id: 'jungle', name: 'Jungle', pattern: 'camo', c: ['#1f9a5a', '#3a3f4a', '#9be15d'], cost: 650 },
    { id: 'storm', name: 'Stormbolt', pattern: 'bolt', c: ['#3a3f4a', '#ffe66b', '#f4f4f4'], cost: 600 },
    { id: 'flagday', name: 'Flag Day', pattern: 'checker', c: ['#f4f4f4', '#1b1d22', '#e03a3a'], cost: 550 },
    { id: 'sunrise', name: 'Sunrise', pattern: 'halves', c: ['#ff8a3d', '#ffe66b', '#1b1d22'], cost: 300 },
    { id: 'racingred', name: 'Racing Red', pattern: 'stripe', c: ['#e03a3a', '#f4f4f4', '#1b1d22'], cost: 250 },
    { id: 'british', name: 'Hedgerow', pattern: 'twin', c: ['#14553a', '#ffc53d', '#f4f4f4'], cost: 300 },
    { id: 'silver', name: 'Silver Arrow', pattern: 'arrow', c: ['#c8ced8', '#1b1d22', '#2ec4b6'], cost: 450 },
    { id: 'papaya', name: 'Papaya', pattern: 'diagonal', c: ['#ff8a3d', '#2f6fd6', '#1b1d22'], cost: 400 },
    { id: 'stealth', name: 'Stealth', pattern: 'edge', c: ['#1b1d22', '#3a3f4a', '#e03a3a'], cost: 450 },
    { id: 'ocean', name: 'Ocean Swell', pattern: 'wave', c: ['#1a2f6a', '#4fd1ff', '#f4f4f4'], cost: 500 },
    { id: 'hornet', name: 'Hornet', pattern: 'hoops', c: ['#ffe66b', '#1b1d22', '#1b1d22'], cost: 350 },
    { id: 'candy', name: 'Candy Dots', pattern: 'dots', c: ['#f4f4f4', '#ff6fb5', '#4fd1ff'], cost: 450 },
    { id: 'jester', name: 'Jester', pattern: 'quarters', c: ['#7a4ad6', '#3ddc84', '#f4f4f4'], cost: 400 },
    { id: 'comet', name: 'Comet', pattern: 'speed', c: ['#1b1d22', '#4fd1ff', '#f4f4f4'], cost: 650 },
    { id: 'lava', name: 'Lava Flow', pattern: 'wave', c: ['#1b1d22', '#ff6a3d', '#ffc53d'], cost: 550 },
    { id: 'frost', name: 'Frostbite', pattern: 'fade', c: ['#f4f4f4', '#4fd1ff', '#1a2f6a'], cost: 450 },
    { id: 'blackgold', name: 'Black & Gold', pattern: 'pinstripe', c: ['#1b1d22', '#ffc53d', '#f4f4f4'], cost: 500 },
    { id: 'emeraldliv', name: 'Emerald Edge', pattern: 'edge', c: ['#3ddc84', '#1b1d22', '#f4f4f4'], cost: 400 },
    { id: 'ultraviolet', name: 'Ultraviolet', pattern: 'speed', c: ['#7a4ad6', '#ff6fb5', '#f4f4f4'], cost: 600 },
    { id: 'harlequin', name: 'Harlequin', pattern: 'quarters', c: ['#e03a3a', '#f4f4f4', '#1b1d22'], cost: 350 },
    { id: 'tiger', name: 'Tiger', pattern: 'bolt', c: ['#ff8a3d', '#1b1d22', '#f4f4f4'], cost: 600 },
    { id: 'glacierliv', name: 'Glacier', pattern: 'arrow', c: ['#d8f0fa', '#2f6fd6', '#1a2f6a'], cost: 450 },
    { id: 'sunsetliv', name: 'Boulevard', pattern: 'diagonal', c: ['#b0306a', '#ffc53d', '#1b1d22'], cost: 400 },
  ];
  const NUMBER_COST = 100;   // changing your race number

  // ---------- Trophies ----------
  // Each test reads the trophy stats (save.js). Grouped for the trophy cabinet.
  const T = (id, group, name, desc, test) => ({ id, group, name, desc, test });
  const atLeast = (k, n) => s => (s[k] || 0) >= n;
  const setSize = (k, n) => s => Object.keys(s[k] || {}).length >= n;
  const TROPHIES = [
    T('first-race', 'Racing', 'Lights out', 'Finish your first race.', atLeast('races', 1)),
    T('races-10', 'Racing', 'Regular', 'Finish 10 races.', atLeast('races', 10)),
    T('races-50', 'Racing', 'Veteran', 'Finish 50 races.', atLeast('races', 50)),
    T('races-150', 'Racing', 'Lifer', 'Finish 150 races.', atLeast('races', 150)),
    T('win-1', 'Racing', 'Chequered flag', 'Win a race.', atLeast('wins', 1)),
    T('win-10', 'Racing', 'Winner', 'Win 10 races.', atLeast('wins', 10)),
    T('win-40', 'Racing', 'Serial winner', 'Win 40 races.', atLeast('wins', 40)),
    T('podium-1', 'Racing', 'Champagne', 'Finish on the podium.', atLeast('podiums', 1)),
    T('podium-25', 'Racing', 'Podium regular', 'Finish on the podium 25 times.', atLeast('podiums', 25)),
    T('pole-1', 'Racing', 'Pole sitter', 'Take pole position.', atLeast('poles', 1)),
    T('pole-10', 'Racing', 'Qualifying ace', 'Take 10 poles.', atLeast('poles', 10)),
    T('back-win', 'Racing', 'From the back', 'Win from P8 or lower on the grid.', atLeast('backWins', 1)),
    T('slam', 'Racing', 'Grand slam', 'Pole, win and fastest lap in one weekend.', atLeast('slams', 1)),
    T('fastest-5', 'Racing', 'Purple sectors', 'Set the fastest lap in 5 races.', atLeast('fastestLaps', 5)),
    T('overtakes-50', 'Racing', 'Late braker', 'Make 50 overtakes.', atLeast('overtakes', 50)),
    T('overtakes-250', 'Racing', 'Through the field', 'Make 250 overtakes.', atLeast('overtakes', 250)),
    T('long-race', 'Racing', 'Full distance', 'Finish a 20-lap race.', atLeast('longRaces', 1)),
    T('hat-trick', 'Racing', 'Hat trick', 'Win three races in a row.', atLeast('bestStreak', 3)),
    T('drs-100', 'Racing', 'Flap open', 'Use DRS 100 times.', atLeast('drs', 100)),
    T('wet-win', 'Conditions', 'Rain master', 'Win a wet race.', atLeast('wetWins', 1)),
    T('wet-10', 'Conditions', 'Aquaplane', 'Win 10 wet races.', atLeast('wetWins', 10)),
    T('night-win', 'Conditions', 'Under the lights', 'Win a night race.', atLeast('nightWins', 1)),
    T('storm-win', 'Conditions', 'Weather the storm', 'Win a race where the rain arrives.', atLeast('stormWins', 1)),
    T('dusk-win', 'Conditions', 'Into the night', 'Win a race that runs from day into night.', atLeast('duskWins', 1)),
    T('legend-win', 'Conditions', 'Legendary', 'Win a race against Legend rivals.', atLeast('legendWins', 1)),
    T('cockpit-win', 'Conditions', 'Visor down', 'Win in the cockpit camera.', atLeast('cockpitWins', 1)),
    T('top-win', 'Conditions', 'Bird\'s eye', 'Win in the top-down camera.', atLeast('topWins', 1)),
    T('noassist-win', 'Conditions', 'No help needed', 'Win with every driving aid off.', atLeast('pureWins', 1)),
    T('circuits-10', 'Circuits', 'Traveller', 'Race on 10 circuits.', setSize('circuitsRaced', 10)),
    T('circuits-25', 'Circuits', 'Globetrotter', 'Race on 25 circuits.', setSize('circuitsRaced', 25)),
    T('circuits-all', 'Circuits', 'Seen it all', 'Race on every circuit.', setSize('circuitsRaced', CIRCUITS.length)),
    T('wins-10c', 'Circuits', 'Collector', 'Win on 10 different circuits.', setSize('circuitsWon', 10)),
    T('wins-allc', 'Circuits', 'Conqueror', 'Win on every circuit.', setSize('circuitsWon', CIRCUITS.length)),
    T('lines-5', 'Circuits', 'Know the way', 'Learn 5 circuits (three clean laps each).', setSize('lines', 5)),
    T('lines-20', 'Circuits', 'Map in your head', 'Learn 20 circuits.', setSize('lines', 20)),
    T('clean-50', 'Circuits', 'Clean and tidy', 'Drive 50 clean laps.', atLeast('cleanLaps', 50)),
    T('laps-500', 'Circuits', 'Mileage', 'Complete 500 laps.', atLeast('laps', 500)),
    T('trial-10', 'Circuits', 'Ghost hunter', 'Set time trial records on 10 circuits.', setSize('records', 10)),
    T('career-start', 'Career', 'Signed', 'Start a career.', atLeast('careers', 1)),
    T('career-points', 'Career', 'On the board', 'Score your first career points.', atLeast('careerPoints', 1)),
    T('career-win', 'Career', 'Breakthrough', 'Win a career race.', atLeast('careerWins', 1)),
    T('career-season', 'Career', 'Season done', 'Finish a career season.', atLeast('careerSeasons', 1)),
    T('career-title', 'Career', 'World champion', 'Win the career drivers\' title.', atLeast('careerTitles', 1)),
    T('career-titles-3', 'Career', 'Dynasty', 'Win three career titles.', atLeast('careerTitles', 3)),
    T('constructors', 'Career', 'Team effort', 'Win the constructors\' title.', atLeast('teamTitles', 1)),
    T('season-6', 'Career', 'Long haul', 'Reach career season 6.', atLeast('maxSeason', 6)),
    T('move', 'Career', 'Transfer window', 'Move to a new team.', atLeast('moves', 1)),
    T('top-team', 'Career', 'Top seat', 'Drive for Solaris.', atLeast('topSeat', 1)),
    T('upgrade-1', 'Career', 'Development', 'Develop a car part.', atLeast('upgrades', 1)),
    T('upgrade-30', 'Career', 'Factory floor', 'Develop 30 part levels.', atLeast('upgrades', 30)),
    T('upgrade-max', 'Career', 'Maxed out', 'Take a part to level 20.', atLeast('maxedParts', 1)),
    T('sponsor', 'Career', 'Signed a deal', 'Sign a sponsor.', atLeast('sponsors', 1)),
    T('practice-20', 'Career', 'Practice makes perfect', 'Drive 20 clean practice laps.', atLeast('practiceLaps', 20)),
    T('champ-win', 'Championship', 'Level playing field', 'Win an equal-car Championship.', atLeast('champTitles', 1)),
    T('champ-legend', 'Championship', 'Best of the best', 'Win an equal-car Championship on Legend.', atLeast('champLegend', 1)),
    T('livery-1', 'Garage', 'Fresh paint', 'Buy a livery.', atLeast('liveriesBought', 1)),
    T('livery-6', 'Garage', 'Paint shop', 'Own 6 liveries.', atLeast('liveriesBought', 6)),
    T('pattern-6', 'Garage', 'Designer', 'Own 6 body patterns.', atLeast('patternsOwned', 6)),
    T('helmet-1', 'Garage', 'New lid', 'Buy a helmet design.', atLeast('helmetsBought', 1)),
    T('stripe-1', 'Garage', 'Fancy tyres', 'Buy a tyre stripe.', atLeast('stripesBought', 1)),
    T('number', 'Garage', 'Your number', 'Pick your own race number.', atLeast('numbers', 1)),
    T('credits-5k', 'Garage', 'Well paid', 'Earn 5,000 credits.', atLeast('creditsEarned', 5000)),
    T('credits-25k', 'Garage', 'Big money', 'Earn 25,000 credits.', atLeast('creditsEarned', 25000)),
    T('live-1', 'Online', 'Wheel to wheel', 'Finish a live race against a real player.', atLeast('liveRaces', 1)),
    T('live-win', 'Online', 'Online winner', 'Win a live race.', atLeast('liveWins', 1)),
  ];

  const MODES = [
    { id: 'career', name: 'Career', desc: 'Start as the rookie in the slowest team. Develop the car, sign sponsors, and earn a seat at a faster team.' },
    { id: 'champ', name: 'Championship', desc: 'A one-off season where every car is equal, so only your driving counts.' },
    { id: 'race', name: 'Quick race', desc: 'Any circuit you have unlocked: practice, qualify, or straight to the grid.' },
    { id: 'trial', name: 'Time trial', desc: 'Chase your best lap against your own ghost.' },
  ];

  return { THEMES, CIRCUITS, COND_NAMES, TEAMS, DRIVERS, PARTS, MAX_LEVEL, partCost, perf, EQUAL, POINTS, DP_RACE, CR_RACE, LEVELS, SPONSORS, BOARDS, PALETTE, PATTERNS, HELMETS, STRIPES, LIVERIES, NUMBER_COST, TROPHIES, MODES };
})();
