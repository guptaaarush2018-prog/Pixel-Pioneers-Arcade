// Helmet Havoc's content: vehicles, maps, paints and helmets (art.js draws them).
// Vehicle coordinates face right with y down and the centre of mass at (0, 0).
const HH = (() => {
  const wheel = (x, y, r) => ({ x, y, r, wheel: true });
  const hull = (x, y, r) => ({ x, y, r });

  const VEHICLES = [
    { id: 'buggy', name: 'Dune Buggy', cost: 0, info: 'Balanced all-rounder.', mass: 1, speed: 430, accel: 1150, spin: 13, head: { x: -6, y: -30, r: 10 },
      parts: [wheel(-30, 12, 14), wheel(30, 12, 14), hull(-24, -2, 11), hull(0, 0, 13), hull(24, -2, 11)],
      shape: [[-42, 6], [-40, -10], [-22, -14], [-14, -20], [8, -18], [20, -8], [44, -4], [44, 8]] },
    { id: 'monster', name: 'Monster Truck', cost: 0, info: 'Huge wheels. Heavy hitter.', mass: 1.6, speed: 390, accel: 1000, spin: 9, head: { x: -4, y: -42, r: 10 },
      parts: [wheel(-34, 12, 23), wheel(34, 12, 23), hull(-26, -14, 12), hull(0, -14, 14), hull(26, -14, 12)],
      shape: [[-46, -4], [-46, -24], [-18, -26], [-14, -34], [14, -34], [24, -22], [46, -20], [46, -4]] },
    { id: 'racer', name: 'Rocket Racer', cost: 80, info: 'Very fast and very low.', mass: 0.9, speed: 560, accel: 1400, spin: 12, head: { x: -8, y: -22, r: 9 },
      parts: [wheel(-32, 7, 11), wheel(34, 7, 11), hull(-30, -4, 9), hull(-4, 0, 10), hull(22, 0, 9), hull(46, 5, 6)],
      shape: [[-46, 4], [-48, -18], [-38, -18], [-34, -6], [-18, -12], [4, -12], [52, 3], [50, 9]] },
    { id: 'bike', name: 'Stunt Bike', cost: 120, info: 'Light, flips like crazy.', mass: 0.65, speed: 480, accel: 1300, spin: 19, head: { x: -2, y: -34, r: 9 },
      parts: [wheel(-24, 10, 13), wheel(24, 10, 13), hull(0, -2, 10)],
      shape: [[-24, 6], [-20, -8], [-4, -10], [10, -14], [16, -20], [20, -18], [18, -8], [24, 8], [6, 6]] },
    { id: 'dozer', name: 'Bulldozer', cost: 200, info: 'Slow, but the blade scoops.', mass: 2.1, speed: 300, accel: 900, spin: 7, head: { x: -16, y: -40, r: 10 },
      parts: [wheel(-30, 12, 14), wheel(0, 12, 14), wheel(26, 12, 14), hull(-16, -10, 15), hull(14, -8, 13), hull(48, 12, 7), hull(54, -2, 7), hull(56, -18, 7)],
      shape: [[-44, 8], [-44, -24], [-30, -30], [0, -30], [6, -14], [36, -12], [38, 8]] },
    { id: 'forklift', name: 'Forklift', cost: 260, info: 'Long forks to flip rivals.', mass: 1.4, speed: 350, accel: 1000, spin: 9, head: { x: -12, y: -34, r: 10 },
      parts: [wheel(-24, 12, 14), wheel(20, 12, 14), hull(-24, -6, 13), hull(4, -2, 12), hull(42, 12, 5), hull(54, 12, 5), hull(66, 11, 5)],
      shape: [[-40, 10], [-40, -14], [-26, -18], [4, -18], [10, -6], [30, -4], [30, 10]] },
    { id: 'tank', name: 'Mini Tank', cost: 360, info: 'Heaviest. Barrel pokes helmets.', mass: 2.4, speed: 290, accel: 850, spin: 6, head: { x: -14, y: -38, r: 10 },
      parts: [wheel(-34, 11, 13), wheel(-11, 13, 13), wheel(12, 13, 13), wheel(34, 11, 13), hull(-18, -6, 14), hull(14, -6, 14), hull(36, -22, 5), hull(52, -23, 5), hull(66, -24, 5)],
      shape: [[-48, 4], [-40, -12], [-24, -14], [-18, -26], [8, -26], [16, -14], [40, -10], [48, 4]] },
    { id: 'ufo', name: 'Hover Saucer', cost: 500, info: 'Floaty, with great air control.', mass: 0.8, speed: 400, accel: 850, spin: 15, float: 0.6, head: { x: 0, y: -24, r: 10 },
      parts: [wheel(-28, 6, 12), wheel(0, 10, 12), wheel(28, 6, 12), hull(-36, -2, 8), hull(36, -2, 8)],
      shape: [[-46, 0], [-30, -10], [-14, -14], [14, -14], [30, -10], [46, 0], [28, 10], [-28, 10]] },
  ];

  // lines: static ground. Each is a polyline; bounce and grip are per line.
  const line = (pts, extra) => ({ pts, ...extra });
  const walls = floor => line([[10, -200], [10, floor], [950, floor], [950, -200]]);

  const MAPS = [
    { id: 'bowl', name: 'Junkyard Bowl', gravity: 1100, sky: ['#2b3a67', '#e8956b'], ground: '#6b4a3a', edge: '#e0a458', deco: 'city',
      spawn: [[170, 380], [790, 380]],
      lines: [line([[10, -200], [10, 360], [60, 450], [150, 510], [270, 540], [690, 540], [810, 510], [900, 450], [950, 360], [950, -200]])] },
    { id: 'hills', name: 'Twin Hills', gravity: 1100, sky: ['#63b3ed', '#d6f0ff'], ground: '#3f7d3a', edge: '#8bd450', deco: 'hills',
      spawn: [[100, 440], [860, 440]],
      lines: [line([[10, -200], [10, 500], [150, 500], [290, 390], [350, 390], [480, 520], [610, 390], [670, 390], [810, 500], [950, 500], [950, -200]])] },
    { id: 'roofs', name: 'Rooftop Rumble', gravity: 1100, sky: ['#0d1030', '#5b3b78'], ground: '#2e3350', edge: '#ffcf5c', deco: 'city', pit: 640,
      spawn: [[170, 360], [790, 360]],
      lines: [line([[50, 640], [50, 420], [370, 420], [370, 640]]), line([[590, 640], [590, 420], [910, 420], [910, 640]]), line([[410, 330], [550, 330], [550, 346], [410, 346], [410, 330]])] },
    { id: 'ice', name: 'Frozen Pond', gravity: 1100, sky: ['#9ad0ec', '#eef9ff'], ground: '#7fb8d8', edge: '#ffffff', deco: 'hills', grip: 0.3,
      spawn: [[150, 470], [810, 470]],
      lines: [line([[10, -200], [10, 440], [110, 530], [380, 530], [480, 470], [580, 530], [850, 530], [950, 440], [950, -200]])] },
    { id: 'moon', name: 'Moon Base', gravity: 480, sky: ['#03030c', '#1c2147'], ground: '#5d6170', edge: '#c9cede', deco: 'stars',
      spawn: [[150, 440], [810, 440]],
      lines: [walls(530), line([[300, 530], [380, 480], [400, 530]]), line([[560, 530], [580, 480], [660, 530]]), line([[370, 300], [590, 300], [590, 314], [370, 314], [370, 300]])],
      saws: [{ x: 480, y: 130, r: 26 }] },
    { id: 'volcano', name: 'Saw Volcano', gravity: 1100, sky: ['#2a0b12', '#b8442a'], ground: '#3a2326', edge: '#ff7a3d', deco: 'hills',
      spawn: [[150, 430], [810, 430]],
      lines: [walls(500), line([[90, 350], [250, 350]], { bounce: 0 }), line([[710, 350], [870, 350]]), line([[440, 500], [480, 478], [520, 500]], { bounce: 900 })],
      saws: [{ x: 480, y: 330, r: 30, swing: 170, rate: 1.2 }] },
  ];

  const PAINTS = [
    { id: 'team', name: 'Team Colour', cost: 0 },
    { id: 'stripes', name: 'Race Stripes', cost: 40, a: '#f4f4f4', b: '#d7263d', pattern: 'stripes' },
    { id: 'camo', name: 'Jungle Camo', cost: 60, a: '#6a8f3f', b: '#37501f', pattern: 'spots' },
    { id: 'flames', name: 'Flames', cost: 90, a: '#222228', b: '#ff8a1f', pattern: 'flames' },
    { id: 'bubble', name: 'Bubblegum', cost: 90, a: '#ff7ac8', b: '#fff0fa', pattern: 'spots' },
    { id: 'checker', name: 'Checkered', cost: 130, a: '#f5f5f5', b: '#17171c', pattern: 'checker' },
    { id: 'galaxy', name: 'Galaxy', cost: 200, a: '#2a1a5e', b: '#9ee7ff', pattern: 'stars' },
    { id: 'gold', name: 'Solid Gold', cost: 400, a: '#ffcc33', b: '#fff3b0', pattern: 'stripes' },
  ];

  const HELMETS = [
    { id: 'classic', name: 'Classic', cost: 0 },
    { id: 'cone', name: 'Traffic Cone', cost: 50 },
    { id: 'viking', name: 'Viking', cost: 100 },
    { id: 'party', name: 'Party Hat', cost: 100 },
    { id: 'astro', name: 'Astronaut', cost: 180 },
    { id: 'crown', name: 'Crown', cost: 350 },
  ];

  const TEAM = ['#2f9bff', '#ff6a3d'];

  return { VEHICLES, MAPS, PAINTS, HELMETS, TEAM };
})();
