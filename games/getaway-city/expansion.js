/* Getaway City, the world tour: eight more cities and two more moon colonies, as plain data that
   game.js reads. Each place has its own look (palette, roofs, street furniture, weather), its own
   police, three heists with their own twist, an exclusive car and a story of its own. */
const GC_EXPANSION = (() => {
  // ---------- Cars: only sold in the city that makes them (and they don't count toward 100%) ----------
  const car = (name, price, accel, max, grip, turn, hp, mass, len, wid, colors, shape) => ({ name, price, accel, max, grip, turn, hp, mass, len, wid, colors, shape, extra: true });
  const any = c => ({ ...c, everywhere: true });
  const CARS = {
    // Sold at every dealer.
    hatch: any(car('Zippy Hatch', 1000, 360, 370, 9, 3.2, 100, 0.9, 36, 20, ['#26c6da', '#ec407a', '#9ccc65'], 'car')),
    pickup: any(car('Rancher Pickup', 5000, 380, 400, 8, 2.5, 230, 1.9, 50, 24, ['#c62828', '#283593', '#4e342e'], 'car')),
    minibus: any(car('Shuttle Minibus', 6500, 260, 330, 7.5, 2.1, 290, 2.4, 58, 25, ['#fdd835', '#00897b', '#eceff1'], 'van')),
    coupe: any(car('Falcon GT Coupe', 13000, 560, 530, 7.5, 2.9, 130, 1.2, 45, 22, ['#e53935', '#fafafa', '#212121'], 'low')),
    monster: any(car('Mega Monster', 38000, 460, 410, 9, 2.4, 620, 3.6, 54, 34, ['#7b1fa2', '#ef6c00'], 'beast')),
    // Local specials, below.
    roadster: car('Mirage Roadster', 22000, 560, 520, 8, 3, 115, 1.1, 44, 22, ['#ff1744', '#ffd600', '#d500f9'], 'low'),
    limo: car('High Roller Limo', 45000, 340, 430, 7.5, 2.1, 260, 2.2, 66, 23, ['#111111', '#fafafa'], 'car'),
    snowcat: car('Frostbite Snowcat', 18000, 340, 360, 11, 2.6, 380, 2.8, 50, 29, ['#e53935', '#ff8f00', '#eceff1'], 'beast'),
    hover: car('Kaiju Hover GT', 60000, 720, 610, 5, 3.4, 110, 0.9, 46, 24, ['#00e5ff', '#ff4081', '#76ff03'], 'low'),
    buggy: car('Bayou Mud Buggy', 12000, 460, 400, 9.5, 3.1, 200, 1.4, 38, 26, ['#558b2f', '#8d6e63', '#f9a825'], 'beast'),
    rally: car('Alpine Rally R', 28000, 600, 500, 10, 3.2, 150, 1.2, 42, 22, ['#1565c0', '#fafafa', '#c62828'], 'car'),
    hotrod: car('Cinder Hot Rod', 24000, 640, 510, 5, 2.8, 170, 1.4, 48, 23, ['#212121', '#bf360c'], 'low'),
    tuktuk: car('Jade Tuk-Tuk', 3000, 420, 340, 9, 3.8, 90, 0.7, 30, 18, ['#00897b', '#d81b60', '#fbc02d'], 'van'),
    dray: car('Ironworks Hauler', 20000, 280, 350, 8, 2, 560, 3.4, 60, 28, ['#5d4037', '#455a64'], 'van'),
    regal: any(car('Crown Regal', 52000, 520, 540, 8.5, 2.7, 220, 1.6, 52, 23, ['#4a148c', '#1b5e20', '#0d47a1'], 'car')),
  };

  // ---------- Heists ----------
  // twist: 'hot' alarm from the first second · 'timed' the fence only waits so long · 'multi' three
  // locks to crack, each in a different spot · 'clean' a dented getaway car cuts the pay ·
  // 'silent' no alarm at all, but a very long crack.
  const TWIST_TEXT = {
    hot: 'The alarm rings the moment you start.',
    timed: 'The fence leaves after 100 seconds.',
    multi: 'Three locks, in three places round the building.',
    clean: 'The buyer docks your pay for every dent in your car.',
    silent: 'No alarm, but the lock takes forever.',
  };
  const heistSet = (world, twist, scale, names) => names.map(([name, icon], i) => ({
    world, name, icon, twist: i ? twist : undefined, reward: [9000, 24000, 52000][i] * scale, stars: [3, 5, 6][i], crack: [7, 11, 14][i] + (i && twist === 'silent' ? 8 : 0),
    alarm: i && twist === 'silent' ? 0 : [1, 3, 4][i], rest: [8, 16, 28][i], ...(i ? {} : { after: -1 }),
  }));

  // ---------- Stories ----------
  // Four chapters a place, told at its own story marker. `h` is the place's first heist index.
  const ch = (title, who, reward, lines, steps) => ({ title, who, reward, lines, steps });
  const to = (place, label) => ({ t: 'goto', to: place, label });
  const steal = (c, label) => ({ t: 'steal', car: c, label });
  const deliver = (place, label, minHp = 0.5) => ({ t: 'deliver', to: place, minHp, label });
  const heat = (n, why) => ({ t: 'stars', n, why });
  const lose = label => ({ t: 'lose', label });
  const shoot = n => ({ t: 'shoot', n, label: `Disable ${n} police cruisers` });
  const holdup = { t: 'holdup', label: 'Hold up a local shop' };
  const job = (i, label) => ({ t: 'heist', i, label });

  const PLACES = {
    mirage: {
      name: 'Mirage Flats', icon: '🎰', seed: 31001, blurb: 'A neon strip in the desert where the casino bosses own the police.',
      theme: { road: '#4a3f3a', road3: [0.31, 0.26, 0.23], walk: '#e8cfa0', curb: '#c9a86a', park: '#d9b36a', yard: '#d9b878', plaza: '#e0c28c', lot: '#6a5a4a', works: '#a88a62', sea: '#c89a55', quay: '#a57c42', pond: '#26c6da', path: '#f0d9a8', rim: '#fff3d0', fogDay: [0.96, 0.8, 0.58], fogNight: [0.16, 0.05, 0.2] },
      palettes: { downtown: ['#d81b60', '#8e24aa', '#ffb300', '#00acc1', '#e53935'], midtown: ['#e6b980', '#d99a6c', '#f2d29b', '#c98263'], suburb: ['#f0c987', '#e8a87c', '#d9b99b', '#f4d8a8'], industrial: ['#b08968', '#9c7b5c', '#8d7b68'] },
      layout: 'strip', roof: 'marquee', props: 'palm', weather: 'dust', park: 0.07, heights: 1.15, night: 0.1,
      police: { name: 'Strip Security', color: '#212121', speed: 1.02, count: 1.2, riot: 6, heli: 4, search: 1 },
      traffic: ['roadster', 'sedan', 'limo', 'taxi', 'muscle', 'sports'], special: ['roadster', 'limo'], peds: 150,
      places: { hideout: 'Motel Hideout', story: "Lucky Lou's Lounge", casino: 'The Grand Mirage', police: 'Security Tower' },
      heists: heistSet('mirage', 'timed', 1.4, [['Chip Counting Room', '🪙'], ['Magician\'s Prop Vault', '🎩'], ['The Grand Mirage Cage', '💎']]),
      story: h => [
        ch('House Rules', 'Lucky Lou', 7000, ['"In the Flats the house always wins, friend. Unless the house is us."', '"Bring me a Mirage Roadster. I like to arrive loudly."'], [steal('roadster', 'Steal the marked Mirage Roadster'), deliver('story', "Bring it to Lou's Lounge")]),
        ch('Marked Cards', 'Dealer Dee', 11000, ['"Sal Monte runs the strip for Meridian, with a stacked deck."', '"Empty his counting room. He\'ll notice."'], [job(h, 'Pull off the Chip Counting Room heist'), to('story', "Back to Lou's")]),
        ch('Sal\'s Muscle', 'Lucky Lou', 14000, ['"Sal knows. His security boys are warming up their engines."', '"Break three of their cruisers and vanish."'], [heat(3, "Sal's security!"), shoot(3), lose('Lose Strip Security'), to('story', "Back to Lou's")]),
        ch('Break the Bank', 'Lucky Lou', 60000, ['"One last hand. The Grand Mirage cage, all of it."', '"Then the strip has a new owner."'], [job(h + 2, 'Crack The Grand Mirage Cage'), to('casino', 'Walk into The Grand Mirage like you own it')]),
      ],
    },
    frost: {
      name: 'Frostvik', icon: '❄️', seed: 31002, blurb: 'A snowbound harbor town under the northern lights. The police drive heavy and never quit.',
      theme: { road: '#59636e', road3: [0.38, 0.42, 0.48], line: '#ffee58', walk: '#e8f1f8', curb: '#b6c8d8', park: '#f4f9fd', yard: '#eaf3fa', plaza: '#d3e1ec', lot: '#707c88', works: '#aab8c4', sea: '#1c4966', quay: '#8fa3b3', pond: '#b3e5fc', path: '#cfd8dc', rim: '#ffffff', fogDay: [0.78, 0.84, 0.9], fogNight: [0.03, 0.12, 0.16] },
      palettes: { downtown: ['#37474f', '#455a64', '#546e7a', '#263238'], midtown: ['#c62828', '#1565c0', '#f9a825', '#2e7d32'], suburb: ['#b71c1c', '#0d47a1', '#4e342e', '#ff8f00', '#1b5e20'], industrial: ['#78909c', '#607d8b', '#8d6e63'] },
      layout: 'coast', roof: 'snow', props: 'pine', weather: 'snow', park: 0.14, heights: 0.7, night: 0.15, grip: 0.7,
      police: { name: 'Polar Patrol', color: '#1a237e', speed: 0.93, count: 0.9, riot: 4, heli: 5, search: 1.35 },
      traffic: ['beast', 'snowcat', 'van', 'sedan', 'compact'], special: ['snowcat'], peds: 80,
      places: { hideout: 'Ice Fisher\'s Hut', story: 'The Warm Kettle', casino: 'Aurora Card Hall', police: 'Patrol Station' },
      heists: heistSet('frost', 'multi', 1.2, [['Fur Trader\'s Safe', '🦊'], ['Icebreaker Strongroom', '🚢'], ['Seed Vault', '🌱']]),
      story: h => [
        ch('Thin Ice', 'Astrid', 6000, ['"The roads are glass. Learn them or swim."', '"Fetch a Snowcat from the patrol\'s impound friends."'], [steal('snowcat', 'Steal the marked Snowcat'), deliver('story', 'Drive it to The Warm Kettle', 0.6)]),
        ch('Cold Cash', 'Astrid', 9000, ['"The fur trader owes the whole harbor."', '"Collect for us."'], [job(h, "Crack the Fur Trader's Safe"), to('docks', 'Stash it at the docks')]),
        ch('Whiteout', 'Old Bjorn', 13000, ['"Chief Halvorsen froze my pension. Make him chase ghosts."', '"Four stars, then disappear into the white."'], [heat(4, 'Polar Patrol!'), lose('Vanish into the snow'), to('story', 'Warm up at the Kettle')]),
        ch('The Long Night', 'Astrid', 55000, ['"Under the mountain sits the Seed Vault, and Halvorsen\'s gold with it."', '"The aurora will hide us."'], [job(h + 2, 'Crack the Seed Vault'), heat(5, 'Every patrol is out!'), lose('Outlast the long night'), to('story', 'Back to the Kettle')]),
      ],
    },
    neon: {
      name: 'Neo Kaiju', icon: '🌃', seed: 31003, blurb: 'A rain-slick megacity of towers and holograms, policed by fast black interceptors.',
      theme: { road: '#1d2030', road3: [0.11, 0.12, 0.19], line: '#00e5ff', walk: '#3a3f58', curb: '#2c3048', park: '#1f4d45', yard: '#26433f', plaza: '#33374c', lot: '#242739', works: '#34384a', sea: '#0b1030', quay: '#2a2e45', pond: '#7c4dff', path: '#ff4081', rim: '#00e5ff', fogDay: [0.3, 0.26, 0.5], fogNight: [0.08, 0.02, 0.18] },
      palettes: { downtown: ['#1a1f3d', '#2b1a4a', '#102a43', '#3d1236'], midtown: ['#263159', '#37205c', '#14425a', '#4a1942'], suburb: ['#3949ab', '#6a1b9a', '#00838f', '#ad1457'], industrial: ['#37474f', '#2f3b52', '#3e2f5b'] },
      layout: 'dense', roof: 'neon', props: 'holo', weather: 'rain', park: 0.04, heights: 1.5, night: 0.35,
      police: { name: 'Corporate Enforcement', color: '#0d0d14', speed: 1.1, count: 1.15, riot: 6, heli: 3, search: 0.9 },
      traffic: ['hover', 'sports', 'compact', 'taxi', 'sedan', 'super'], special: ['hover'], peds: 160,
      places: { hideout: 'Capsule Hotel', story: 'Noodle Bar 88', casino: 'Pachinko Palace', police: 'Enforcement Spire' },
      heists: heistSet('neon', 'hot', 1.6, [['Data Kiosk', '💾'], ['Holo Studio Servers', '🎬'], ['Zaibatsu Core', '🧠']]),
      story: h => [
        ch('Ghost Signal', 'Rin', 8000, ['"Your face isn\'t in their database yet. Keep it that way."', '"Pull the logs from a data kiosk."'], [job(h, 'Hit the Data Kiosk'), lose('Lose Enforcement'), to('story', 'Back to Noodle Bar 88')]),
        ch('Street Tech', 'Rin', 12000, ['"I need a Hover GT\'s drive core. Don\'t scratch it."'], [steal('hover', 'Steal the marked Hover GT'), deliver('story', 'Bring it to the Noodle Bar', 0.7)]),
        ch('Blackout', 'Uncle Kenji', 16000, ['"Their drones follow their cars. No cars, no drones."'], [heat(3, 'Enforcement inbound!'), shoot(4), lose('Go dark'), to('story', 'Report to Kenji')]),
        ch('Zero Day', 'Rin', 75000, ['"The Zaibatsu Core holds everyone\'s debts. Let\'s delete them."'], [job(h + 2, 'Breach the Zaibatsu Core'), heat(6, 'The whole corporation!'), lose('Survive the manhunt'), to('story', 'One last bowl of noodles')]),
      ],
    },
    bayou: {
      name: 'Gator Bayou', icon: '🐊', seed: 31004, blurb: 'Swamps, shacks and jazz. The sheriff is slow, stubborn and knows every back road.',
      theme: { road: '#4a4438', road3: [0.29, 0.26, 0.2], line: '#d7ccc8', walk: '#a1946f', curb: '#7d7254', park: '#3d6b35', yard: '#5d7d3a', plaza: '#8d8260', lot: '#55503f', works: '#6e6650', sea: '#2e4a3a', quay: '#5d5340', pond: '#4f6b4a', path: '#bcaa7a', rim: '#8d9d70', fogDay: [0.66, 0.74, 0.6], fogNight: [0.07, 0.12, 0.08] },
      palettes: { downtown: ['#8d6e63', '#a1665e', '#6d8f7a', '#b08d57'], midtown: ['#7e9e7a', '#c9a66b', '#a0522d', '#6a8caf'], suburb: ['#80cbc4', '#ffcc80', '#c5e1a5', '#ef9a9a', '#b39ddb'], industrial: ['#6d6a5a', '#8d8f7a', '#795548'] },
      layout: 'sprawl', roof: 'porch', props: 'reeds', weather: 'fireflies', park: 0.24, heights: 0.6, night: 0.05,
      police: { name: "Sheriff's Posse", color: '#5d4037', speed: 0.9, count: 0.8, riot: 7, heli: 6, search: 1.2 },
      traffic: ['buggy', 'beast', 'van', 'compact', 'muscle'], special: ['buggy'], peds: 90,
      places: { hideout: 'Stilt Shack', story: "Mama Odile's Porch", casino: 'Riverboat Queen', police: "Sheriff's Office" },
      heists: heistSet('bayou', 'silent', 1.0, [['Bait Shop Lockbox', '🎣'], ['Plantation Silver', '🥄'], ['Riverboat Strongbox', '⛵']]),
      story: h => [
        ch('Mud Run', 'Mama Odile', 5000, ['"Child, you can\'t run moonpies in a city car."', '"Borrow me a Mud Buggy."'], [steal('buggy', 'Steal the marked Mud Buggy'), deliver('story', 'Bring it to the porch', 0.4)]),
        ch('Sticky Fingers', 'Remy', 8000, ['"The general store been shorting Mama for years."'], [holdup, lose('Shake the posse'), to('story', "Back to Mama's porch")]),
        ch('The Silver Spoon', 'Mama Odile', 12000, ['"Colonel Boudreaux\'s silver was my grandmother\'s. Quiet, now."'], [job(h + 1, 'Take the Plantation Silver'), to('story', 'Bring it home')]),
        ch('River\'s End', 'Remy', 45000, ['"The Riverboat Queen pays off the sheriff every Friday. Today\'s Friday."'], [job(h + 2, 'Crack the Riverboat Strongbox'), heat(5, 'The whole posse!'), lose('Lose them in the swamp'), to('story', 'Supper at Mama\'s')]),
      ],
    },
    alpine: {
      name: 'Kronberg Peaks', icon: '⛰️', seed: 31005, blurb: 'Chalets, tunnels of pine and discreet banks. Precise police in fast white cars.',
      theme: { road: '#5a5c60', road3: [0.34, 0.36, 0.38], walk: '#d7d2c8', curb: '#a39c8c', park: '#4c8c4a', yard: '#8bc34a', plaza: '#c3bba9', lot: '#6b6c70', works: '#9a948a', sea: '#3a7ca5', quay: '#8a847a', pond: '#4fc3f7', path: '#e0d6c0', fogDay: [0.72, 0.85, 0.97], fogNight: [0.04, 0.06, 0.16] },
      palettes: { downtown: ['#eceff1', '#cfd8dc', '#d7ccc8'], midtown: ['#fff8e1', '#ffecb3', '#d7ccc8', '#bcaaa4'], suburb: ['#8d6e63', '#a1887f', '#6d4c41', '#fff3e0'], industrial: ['#b0bec5', '#90a4ae'] },
      layout: 'rings', roof: 'chalet', props: 'pine', weather: 'petals', park: 0.2, heights: 0.75, night: 0,
      police: { name: 'Kantonspolizei', color: '#eceff1', speed: 1.08, count: 0.85, riot: 5, heli: 4, search: 1.15 },
      traffic: ['rally', 'sedan', 'sedan', 'compact', 'sports'], special: ['rally'], peds: 90,
      places: { hideout: 'Mountain Chalet', story: 'Clockmaker\'s Shop', casino: 'Casino Edelweiss', police: 'Police Post' },
      heists: heistSet('alpine', 'clean', 1.5, [['Watchmaker\'s Drawer', '⌚'], ['Chocolatier\'s Safe', '🍫'], ['Private Bank Deposit', '🏔️']]),
      story: h => [
        ch('Precision', 'Frau Weber', 7000, ['"Here we do things exactly. Bring me a Rally R. Immaculate."'], [steal('rally', 'Steal the marked Alpine Rally R'), deliver('story', 'Deliver it above 80%', 0.8)]),
        ch('Tick Tock', 'Frau Weber', 10000, ['"A watch was taken from my father. It rests in a rival\'s drawer."'], [job(h, "Open the Watchmaker's Drawer"), to('story', 'Return the watch')]),
        ch('Discretion', 'The Banker', 15000, ['"Someone has been talking. Draw the police away from my office."'], [heat(3, 'Kantonspolizei!'), lose('Lose them in the hills'), to('docks', 'Meet at the lake docks')]),
        ch('Numbered Account', 'Frau Weber', 65000, ['"Account 7731. The banker\'s own. Take it all, politely."'], [job(h + 2, 'Empty the Private Bank Deposit'), to('story', 'Bring the ledger home')]),
      ],
    },
    cinder: {
      name: 'Cinder Bay', icon: '🌋', seed: 31006, blurb: 'Black sand and lava glow under a smoking volcano. Riot vans come early.',
      theme: { road: '#2e2a2c', road3: [0.18, 0.16, 0.17], line: '#ff7043', walk: '#6d5a55', curb: '#4e3f3b', park: '#3e3434', yard: '#554440', plaza: '#5e4c47', lot: '#3a3032', works: '#4a3c38', sea: '#7a2a12', quay: '#3e2f2c', pond: '#ff6d00', path: '#8d6e63', rim: '#ffab40', fogDay: [0.62, 0.4, 0.34], fogNight: [0.18, 0.04, 0.02] },
      palettes: { downtown: ['#4e342e', '#3e2723', '#5d4037', '#bf360c'], midtown: ['#6d4c41', '#8d3b2a', '#424242', '#a1473a'], suburb: ['#d84315', '#5d4037', '#757575', '#ff8a65'], industrial: ['#424242', '#4e342e', '#616161'] },
      layout: 'coast', roof: 'smokestack', props: 'rock', weather: 'embers', park: 0.12, heights: 0.85, night: 0.2,
      police: { name: 'Civil Defense', color: '#b71c1c', speed: 0.98, count: 1.1, riot: 3, heli: 5, search: 1 },
      traffic: ['hotrod', 'muscle', 'beast', 'van', 'sedan'], special: ['hotrod'], peds: 100,
      places: { hideout: 'Lava Tube Den', story: 'The Hot Pot', casino: 'Inferno Slots', police: 'Defense Bunker' },
      heists: heistSet('cinder', 'hot', 1.3, [['Obsidian Dealer', '🪨'], ['Geothermal Payroll', '♨️'], ['Magma Diamond Lab', '🔺']]),
      story: h => [
        ch('Hot Start', 'Pele Kane', 7000, ['"Detective Kane? My cousin. He took Meridian\'s money. I won\'t."', '"Get me a Cinder Hot Rod."'], [steal('hotrod', 'Steal the marked Hot Rod'), deliver('story', 'Bring it to The Hot Pot')]),
        ch('Payday', 'Pele Kane', 11000, ['"The plant docked the crew\'s wages. Give them back."'], [job(h + 1, 'Take the Geothermal Payroll'), lose('Lose Civil Defense'), to('story', 'Share it out')]),
        ch('Evacuation Drill', 'Foreman Ito', 14000, ['"Civil Defense loves a drill. Give them a big one."'], [heat(4, 'Evacuate!'), shoot(3), lose('Slip the cordon'), to('docks', 'Meet at the docks')]),
        ch('Eruption', 'Pele Kane', 60000, ['"The mountain\'s waking. Nobody will watch the diamond lab tonight."'], [job(h + 2, 'Raid the Magma Diamond Lab'), heat(5, 'Roadblocks everywhere!'), lose('Outrun the eruption'), to('story', 'Back to the Hot Pot')]),
      ],
    },
    jade: {
      name: 'Jade Harbor', icon: '🏮', seed: 31007, blurb: 'Pagodas, lantern markets and canals of blossom. The harbor guard swarms in numbers.',
      theme: { road: '#4d4a46', road3: [0.31, 0.29, 0.27], walk: '#d9c9a8', curb: '#a8926a', park: '#4caf7a', yard: '#81c784', plaza: '#cfb98c', lot: '#5f5a52', works: '#8d7f66', sea: '#1f7a74', quay: '#8d6e55', pond: '#26a69a', path: '#efd9a8', fogDay: [0.84, 0.88, 0.84], fogNight: [0.1, 0.05, 0.12] },
      palettes: { downtown: ['#b71c1c', '#00695c', '#f9a825', '#4e342e'], midtown: ['#c62828', '#00897b', '#ffb300', '#6d4c41'], suburb: ['#ef9a9a', '#80cbc4', '#ffe082', '#bcaaa4'], industrial: ['#8d6e63', '#607d8b'] },
      layout: 'rings', roof: 'pagoda', props: 'lantern', weather: 'petals', park: 0.15, heights: 0.8, night: 0.08,
      police: { name: 'Harbor Guard', color: '#004d40', speed: 0.95, count: 1.4, riot: 6, heli: 5, search: 0.85 },
      traffic: ['tuktuk', 'tuktuk', 'compact', 'sedan', 'taxi', 'van'], special: ['tuktuk'], peds: 170,
      places: { hideout: 'Tea Loft', story: 'Golden Carp Teahouse', casino: 'Dragon Gate Parlor', police: 'Guard House' },
      heists: heistSet('jade', 'multi', 1.3, [['Spice Merchant\'s Chest', '🧂'], ['Silk Warehouse', '🧵'], ['Jade Emperor Museum', '🐉']]),
      story: h => [
        ch('Small Wheels', 'Auntie Mei', 4000, ['"Big cars get stuck in my market. Bring a tuk-tuk."'], [steal('tuktuk', 'Steal the marked Tuk-Tuk'), deliver('story', 'Bring it to the teahouse', 0.4)]),
        ch('Saffron', 'Auntie Mei', 8000, ['"The spice merchant waters down his saffron. Teach him."'], [job(h, "Open the Spice Merchant's Chest"), to('story', 'Tea is waiting')]),
        ch('Paper Dragon', 'Bo', 12000, ['"Tonight is the lantern festival. Make the guard look the wrong way."'], [heat(3, 'Harbor Guard!'), lose('Melt into the festival'), to('docks', 'Meet Bo at the docks')]),
        ch('The Emperor\'s Seal', 'Auntie Mei', 55000, ['"The seal in the museum is a copy. The real one is in its vault. It was ours."'], [job(h + 2, 'Rob the Jade Emperor Museum'), lose('Lose the Guard'), to('story', 'Return the seal')]),
      ],
    },
    iron: {
      name: 'Ironvale', icon: '🏭', seed: 31008, blurb: 'Smokestacks and rust in a company town where armored police protect the owner.',
      theme: { road: '#3f3d3b', road3: [0.25, 0.24, 0.23], line: '#bdbdbd', walk: '#8f8a83', curb: '#6b665f', park: '#6b7048', yard: '#80815c', plaza: '#807a72', lot: '#4a4744', works: '#6f675c', sea: '#4a5048', quay: '#5d554c', pond: '#7a7a4a', path: '#a89a80', fogDay: [0.66, 0.62, 0.56], fogNight: [0.09, 0.07, 0.06] },
      palettes: { downtown: ['#6d4c41', '#546e7a', '#795548', '#455a64'], midtown: ['#8d4a3a', '#7b6a58', '#5d6d6d', '#9e6b4a'], suburb: ['#a1553f', '#8d6e63', '#78909c'], industrial: ['#5d4037', '#546e7a', '#6d6258', '#4e4a45'] },
      layout: 'works', roof: 'smokestack', props: 'barrel', weather: 'smog', park: 0.05, heights: 0.9, night: 0.12,
      police: { name: 'Company Police', color: '#37474f', speed: 0.92, count: 1.05, riot: 2, heli: 6, search: 1.1 },
      traffic: ['dray', 'van', 'van', 'sedan', 'beast', 'compact'], special: ['dray'], peds: 110,
      places: { hideout: 'Union Basement', story: "The Rivet Canteen", casino: 'Boilermakers\' Club', police: 'Company Barracks' },
      heists: heistSet('iron', 'clean', 1.2, [['Foreman\'s Cashbox', '🧰'], ['Rail Yard Payroll', '🚂'], ['Owner\'s Foundry Vault', '🔥']]),
      story: h => [
        ch('Clocking In', 'Rosa', 6000, ['"Welcome to the line. The owner takes half of everything."', '"We take it back."'], [job(h, "Crack the Foreman's Cashbox"), to('story', 'Back to the canteen')]),
        ch('Heavy Haul', 'Rosa', 10000, ['"Borrow one of his Haulers. He has plenty."'], [steal('dray', 'Steal the marked Hauler'), deliver('docks', 'Drive it to the docks', 0.6)]),
        ch('Strike', 'Big Tom', 15000, ['"His private police broke our picket. Break their cars."'], [heat(3, 'Company Police!'), shoot(4), lose('Lose them'), to('story', 'Report to Tom')]),
        ch('Foundry Night', 'Rosa', 55000, ['"Every wage he ever docked is under the foundry."'], [job(h + 2, "Empty the Owner's Foundry Vault"), heat(5, 'The barracks emptied!'), lose('Lose them all'), to('story', 'Pay the whole town')]),
      ],
    },
    // ---------- Two more moon colonies ----------
    farside: {
      name: 'Farside Station', icon: '🛸', seed: 31009, moon: true, blurb: 'A mining colony on the far side, with its own security rovers and a low-gravity casino.',
      theme: { road: '#4a3f52', road3: [0.27, 0.22, 0.31], line: '#ea80fc', walk: '#8a7a98', curb: '#6a5a78', park: '#5c4a68', yard: '#7a6a88', plaza: '#7d6d8c', lot: '#4a3d55', works: '#665674', sea: '#140c1c', quay: '#4f4060', pond: '#2a1f33', fogDay: [0.05, 0.01, 0.09], fogNight: [0.05, 0.01, 0.09] },
      palettes: { downtown: ['#d1c4e9', '#b39ddb', '#9575cd'], midtown: ['#e1bee7', '#ce93d8', '#cfd8dc'], suburb: ['#d1c4e9'], industrial: ['#7e57c2', '#5e35b1', '#78909c'] },
      layout: 'moon', roof: 'dome', props: 'beacon', weather: 'stars', park: 0.2, heights: 1, night: 0, gravity: 0.2,
      police: { name: 'Colony Security', color: '#6a1b9a', speed: 0.9, count: 0.7, riot: 5, heli: 9, search: 0.9 },
      traffic: ['rover'], special: [], peds: 45,
      places: { hideout: 'Airlock Bunk', story: 'Drill Bay Nine', casino: 'The Zero-G Lounge', police: 'Security Dome' },
      heists: heistSet('farside', 'timed', 1.8, [['Ration Locker', '🥫'], ['Helium-3 Silo', '⚗️'], ['Director\'s Isotope Safe', '☢️']]),
      story: h => [
        ch('Short Rations', 'Chief Okoro', 15000, ['"Director Voss cut our rations and kept the key."'], [job(h, 'Open the Ration Locker'), to('story', 'Feed the drill crew')]),
        ch('Dust Samples', 'Chief Okoro', 18000, ['"We need ore samples the company can\'t see. Four of them."'], [{ t: 'rocks', n: 4, label: 'Collect 4 crystals' }, to('story', 'Back to Drill Bay Nine')]),
        ch('Mutiny', 'Chief Okoro', 90000, ['"Take the isotopes and the Director has nothing to sell."'], [job(h + 2, "Crack the Director's Isotope Safe"), heat(4, 'Colony Security!'), lose('Lose them in the craters'), to('story', 'The colony is yours')]),
      ],
    },
    shackle: {
      name: 'Shackleton Ice', icon: '🧊', seed: 31010, moon: true, blurb: 'A quiet research colony in a frozen crater: no police, enormous jumps.',
      theme: { road: '#3f5262', road3: [0.23, 0.31, 0.39], line: '#e1f5fe', walk: '#a8c4d6', curb: '#7f9db2', park: '#bfe3f5', yard: '#9cbcd0', plaza: '#93b4c9', lot: '#486073', works: '#6b879c', sea: '#071420', quay: '#4a6478', pond: '#4fc3f7', fogDay: [0.01, 0.05, 0.1], fogNight: [0.01, 0.05, 0.1] },
      palettes: { downtown: ['#e1f5fe', '#b3e5fc', '#ffffff'], midtown: ['#b2ebf2', '#e0f7fa', '#cfd8dc'], suburb: ['#ffffff'], industrial: ['#81d4fa', '#90a4ae', '#4fc3f7'] },
      layout: 'moon', roof: 'dome', props: 'crystal', weather: 'stars', park: 0.34, heights: 0.8, night: 0, gravity: 0.15, noPolice: true,
      police: { name: 'Nobody', color: '#90a4ae', speed: 1, count: 0, riot: 9, heli: 9, search: 1 },
      traffic: ['rover'], special: [], peds: 30,
      places: { hideout: 'Research Pod', story: 'Observatory', police: 'Weather Mast' },
      heists: [],
      story: () => [
        ch('Core Samples', 'Dr. Imani', 20000, ['"Eight ice cores, and mind the crater rims."'], [{ t: 'rocks', n: 8, label: 'Collect 8 ice cores' }, to('story', 'Back to the Observatory')]),
        ch('Long Jump', 'Dr. Imani', 25000, ['"For science: how far can a rover fly?"'], [{ t: 'stunt', n: 3, label: 'Land 3 new stunt jumps' }, to('story', 'Report your results')]),
        ch('First Light', 'Dr. Imani', 40000, ['"The telescope array needs its lens carrier, gently."'], [steal('rover', 'Take the marked Moon Rover'), deliver('rocket', 'Bring it to the Launch Pad', 0.9)]),
      ],
    },
  };

  // Where each city sits on the world map (percent across, percent down).
  const MAP = {
    city: [22, 38], port: [34, 62], mirage: [12, 66], frost: [46, 12], neon: [84, 34], bayou: [27, 84], alpine: [53, 36], cinder: [72, 74], jade: [76, 54], iron: [49, 58],
    moon: [88, 7], farside: [93, 21], shackle: [85, 15],
  };

  // The side quests: what Meridian, Director Voss's company, left behind in each place. They can be
  // played before or after the main story ends.
  const THREAD = {
    mirage: { intro: 'A text from Mara: "Strip Security is on Meridian money. Sal Monte handles it. Take the strip off him."', outro: 'Sal\'s books show where the take went every Friday: Meridian. Not any more.' },
    frost: { intro: 'A text from Mara: "Chief Halvorsen\'s heavy cruisers are a Meridian gift. His gold is their winter reserve."', outro: 'Meridian\'s winter reserve is gone, and Halvorsen is suddenly very quiet.' },
    neon: { intro: 'A text from Mara: "This is where Meridian keeps its records. Every debt, every bribe. Stay invisible."', outro: 'The Core is wiped. Nobody can prove anyone owes Meridian a thing.' },
    bayou: { intro: 'A text from Mara: "The sheriff takes Meridian money off the Riverboat Queen. Mama Odile knows the water."', outro: 'No more Friday envelopes. The sheriff has gone back to fishing.' },
    alpine: { intro: 'A text from Mara: "Meridian hides its savings in a numbered account up here. Be polite about it."', outro: 'Account 7731 was Meridian\'s nest egg. The banker has resigned, discreetly.' },
    cinder: { intro: 'A text from Mara: "Meridian owns the geothermal plant and the diamond lab under the volcano."', outro: 'Meridian\'s lasers are out of diamonds, and the crew has its wages.' },
    jade: { intro: 'A text from Mara: "Meridian ships through this harbor under a seal that isn\'t theirs. Find the real one."', outro: 'Without the true seal, not one Meridian crate clears the harbor.' },
    iron: { intro: 'A text from Mara: "The owner of Ironvale is a Meridian shareholder. His police are on their books."', outro: 'The town is paid, and Meridian has lost its foundry.' },
    farside: { intro: 'Juno on the radio: "Voss left a safe full of isotopes at Farside. That is Meridian money."', outro: 'Voss\'s isotopes are gone, and Drill Bay Nine eats again.' },
    shackle: { intro: 'Juno on the radio: "Meridian still has a relay running near this crater. Help Imani and Imani will find it."', outro: 'The telescope found the relay, and Imani switched it off. Meridian\'s branches can\'t hear head office any more.' },
  };
  const FINALE = 'The Herald prints every page. Director Voss is arrested on the steps of Vinnie\'s Diner, still offering to buy the ledger. Vinnie raises a coffee: "Meridian\'s done, King. All because you stole a sedan."';

  return { CARS, PLACES, MAP, TWIST_TEXT, THREAD, FINALE };
})();
