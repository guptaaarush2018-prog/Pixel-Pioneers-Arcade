/* Getaway City, side stories: every place has two or three of its own, apart from the main story.
   Each is three short chapters ending in a showdown with one of Director Voss's lieutenants, and
   each hands over a page of the Meridian file, the secret behind "Operation Lantern".
   Plain data; game.js reads it. Only steps that work in the place are used (the Moon, Farside and
   Shackleton have no docks or gun shops, and the Moon and Shackleton have no police). */
const GC_TALES = (() => {
  const c = (title, who, reward, lines, ...steps) => ({ title, who, reward, lines, steps });
  const steal = (car, label) => ({ t: 'steal', car, label });
  const deliver = (to, label, minHp = 0.5) => ({ t: 'deliver', to, minHp, label });
  const go = (to, label) => ({ t: 'goto', to, label });
  const rocks = (n, label) => ({ t: 'rocks', n, label });
  const jumps = (n, label) => ({ t: 'stunt', n, label });
  const hold = (secs, label) => ({ t: 'survive', secs, label });
  const heat = (n, why) => ({ t: 'stars', n, why });
  const lose = label => ({ t: 'lose', label });
  const disable = n => ({ t: 'shoot', n, label: `Disable ${n} police cruisers` });
  const holdup = label => ({ t: 'holdup', label });
  // foe: [name, move, health, second move (it joins in at half health), twist]
  //   moves: charge · shots · slam · summon · spin · leap · mines
  //   twists: shield (guards soak the damage) · armor (bullets barely scratch it, fists and fenders do)
  //           enrage (faster at half health) · swarm (calls the gang early and often)
  const tale = (id, name, who, blurb, foe, file, chapters) => ({ id, name, who, blurb, foe, file, chapters });

  const TALES = {
    city: [
      tale('city0', 'Last Orders', 'Vinnie', 'Vinnie kept a tape from the night Kane vanished.', ['Fat Sully', 'slam', 520, 'leap', 'armor'],
        'Kane was never a crook. He was Meridian\'s first auditor, and he wrote down where the money went. The tape is his last audit.', [
          c('Cold Case', 'Vinnie', 4000, ['`"Kane\'s old sedan sat in a lot for years. The tape is in the glovebox. I never had the nerve."`'], steal('sedan', 'Take the marked Sedan'), deliver('story', "Bring it to Vinnie's", 0.6)),
          c('Regulars', 'Dina', 6000, ['`"Word got round. The Brass Knuckle Boys want that tape, and they know where you drink."`'], hold(25, 'Hold the diner for 25 seconds')),
          c('Play It Back', 'Vinnie', 12000, ['`"There is a second reel. It is somewhere in this town, wrapped in a souvenir. Find three and Sully will come to us."`'], rocks(3, 'Find 3 souvenirs'), go('story', "Back to Vinnie's")),
        ]),
      tale('city1', 'Wheels of Fortune', 'Kid Rocket', 'A teenage racer is being squeezed out of the street races.', ['Lug Nut Lena', 'charge', 560, 'mines', 'enrage'],
        'Meridian sponsored the street races on purpose: every driver in a Meridian car was one more name in their registry.', [
          c('Qualifier', 'Kid Rocket', 4500, ['`"Lena\'s crew rigs every race. Beat them clean. Two big jumps for the crowd."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Fast Delivery', 'Kid Rocket', 7000, ['`"They took my Muscle car. Get it back to the docks before it is sold."`'], steal('muscle', 'Take back the marked Thunder Muscle'), deliver('docks', 'Drive it to the docks', 0.7)),
          c('Pit Stop', 'Kid Rocket', 14000, ['`"Lena is done being nice. Keep her crew off me for thirty seconds and then face her."`'], hold(30, 'Hold the garage for 30 seconds')),
        ]),
    ],
    port: [
      tale('port0', 'Sea Legs', 'Captain Inez', 'Inez wants the ferry crews free of the Tidewater Crew.', ['Bosun Marlow', 'shots', 560, 'charge', 'swarm'],
        'Every Meridian crate that left Port Sol carried a number on its seal. The numbers were the names of people Voss owned.', [
          c('Manifest', 'Captain Inez', 5000, ['`"The Bosun keeps the real manifest on a van. A box van, plain white. Bring it to the docks."`'], steal('van', 'Steal the marked Box Van'), deliver('docks', 'Drive it to the docks', 0.6)),
          c('Shore Leave', 'Captain Inez', 8000, ['`"The crew drinks on the quay. The Tidewater men will not like it. Keep the quay for thirty seconds."`'], hold(30, 'Hold the quay for 30 seconds')),
          c('Lost Cargo', 'Captain Inez', 15000, ['`"Three crates went into the shallows. Find the souvenirs they were packed with, and the Bosun comes looking."`'], rocks(3, 'Collect 3 souvenirs'), go('story', 'Back to the Lighthouse Cafe')),
        ]),
      tale('port1', 'Sun and Smoke', 'Dolores', 'A beach bar owner has a stolen flag to get back.', ['Madame Sirocco', 'spin', 600, 'summon', 'shield'],
        'Voss never visited Port Sol. He hired Sirocco to run it, and paid her in cars. She still has the first title deed.', [
          c('Beach Bar', 'Dolores', 5000, ['`"They stole my flag, my jukebox and my name. Two jumps off the pier ramps will get the crowd back."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Hot Plates', 'Dolores', 8000, ['`"Sirocco\'s man is selling stolen plates. Take his Vento to the docks and he goes out of business."`'], steal('sports', 'Steal the marked Vento Sport'), deliver('docks', 'Drive it to the docks', 0.7)),
          c('Tide Turns', 'Dolores', 16000, ['`"Madame Sirocco is coming to collect. Hold the beach bar and see her off."`'], hold(30, 'Hold the beach bar for 30 seconds')),
        ]),
    ],
    moon: [
      tale('moon0', 'Dust and Echoes', 'Dr. Juno Park', 'Juno heard a signal from deep in Tranquility\'s craters.', ['Rim Runner Ash', 'leap', 620, 'spin', 'enrage'],
        '"Lantern" is not a code word. It is a machine: a lamp that shines on every Meridian-owned grid and shows Voss what each city is doing.', [
          c('Echo Ping', 'Dr. Juno Park', 12000, ['`"Five dust samples will triangulate the signal. Stay on the ridges."`'], rocks(5, 'Collect 5 moon rocks'), go('story', 'Back to Mission Control')),
          c('Long Shot', 'Dr. Juno Park', 14000, ['`"Our relay dish needs a rover as a mirror. Three big jumps and it will line up."`'], jumps(3, 'Land 3 new stunt jumps')),
          c('Hold the Line', 'Dr. Juno Park', 20000, ['`"Dust Devils are on the ridge. Hold Mission Control while the dish finishes."`'], hold(35, 'Hold Mission Control for 35 seconds')),
        ]),
      tale('moon1', 'The Quiet Rover', 'Old Pavel', 'A retired rover driver says a Meridian rover never came home.', ['Pit Boss Zelda', 'slam', 640, 'mines', 'armor'],
        'Pavel drove the first Lantern core to the Moon. It was marked "waste". The rover vanished with the crew\'s names.', [
          c('Missing Mile', 'Old Pavel', 12000, ['`"The rover took a bad turn on the crater road. Find it, and bring it home gently."`'], steal('rover', 'Take the marked Moon Rover'), deliver('hideout', 'Bring it to Moon Base', 0.8)),
          c('Black Box', 'Old Pavel', 15000, ['`"Its recorder fell into the dust. Four crystals and a clear head."`'], rocks(4, 'Collect 4 crystals')),
          c('Last Orders', 'Old Pavel', 22000, ['`"Zelda runs the pit. She will come to protect what is in it. Be ready."`'], go('story', 'Wait at Mission Control'), hold(30, 'Hold Mission Control for 30 seconds')),
        ]),
    ],
    mirage: [
      tale('mirage0', 'House Edge', 'Dealer Dee', 'Dee is sure the dice at the Grand Mirage are loaded.', ['Snake-Eyes Sinclair', 'summon', 640, 'shots', 'shield'],
        'The Loaded Dice laundered Lantern money through chips. Every win above $50,000 was a repayment.', [
          c('Loaded', 'Dealer Dee', 8000, ['`"Hold up the cashier and we will have the tills open when the tables come in."`'], holdup('Hold up a Mirage Flats shop'), lose('Lose the strip security')),
          c('Marked Cars', 'Dealer Dee', 11000, ['`"Sinclair\'s limo drivers are all on his list. Steal the Roadster before he gives it away."`'], steal('roadster', 'Steal the marked Mirage Roadster'), deliver('docks', 'Drive it to the docks', 0.7)),
          c('Last Hand', 'Dealer Dee', 18000, ['`"Sinclair is dealing himself a new hand tonight. Thirty seconds of keeping his goons off the floor."`'], hold(30, 'Hold the lounge for 30 seconds')),
        ]),
      tale('mirage1', 'Neon Nights', 'Lucky Lou', 'Lou wants the old sign lit one last time.', ['The Showgirl', 'spin', 620, 'leap', 'swarm'],
        'The Mirage sign was a Lantern relay. Whoever owns the sign sees every guest who ever won big.', [
          c('Bulb Run', 'Lucky Lou', 8000, ['`"Three crates of bulbs are scattered around the strip. Gather them."`'], rocks(3, 'Collect 3 souvenirs')),
          c('High Wire', 'Lucky Lou', 11000, ['`"The sign\'s crew needs a daredevil. Two jumps, and no mistakes."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Curtain Call', 'Lucky Lou', 18000, ['`"The Showgirl wants her sign back. Do not let her."`'], hold(30, 'Hold the sign for 30 seconds')),
        ]),
    ],
    frost: [
      tale('frost0', 'Whiteout Run', 'Astrid', 'Astrid needs medicine moved across the harbor.', ['Commissar Brandt', 'charge', 800, 'summon', 'armor'],
        'Frostvik\'s heavy cruisers were bought with a Lantern loan. Halvorsen is still paying it back in fish.', [
          c('Cold Chain', 'Astrid', 7000, ['`"The clinic is out of medicine. Take the Snowcat from the clinic yard and bring it home."`'], steal('snowcat', 'Take the marked Snowcat'), deliver('story', 'Drive it to The Warm Kettle', 0.7)),
          c('Ice Road', 'Astrid', 10000, ['`"Four stars of heat will clear the harbor road for us. Then vanish."`'], heat(4, 'Polar Patrol!'), lose('Vanish into the snow'), go('story', 'Back to The Warm Kettle')),
          c('Brandt', 'Astrid', 16000, ['`"Brandt has heard. Keep the kettle open for thirty seconds."`'], hold(30, 'Hold the kettle for 30 seconds')),
        ]),
      tale('frost1', 'Aurora Debt', 'Old Bjorn', 'An old fisher has found a metal box in the net.', ['The Frost Widow', 'spin', 820, 'mines', 'enrage'],
        'The box held a Lantern core, drifted from a lost freighter. Bjorn found it first; the Widow found out second.', [
          c('Net Haul', 'Old Bjorn', 7000, ['`"Three crates have drifted ashore. Find them, and do not touch the box yet."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Black Ice', 'Old Bjorn', 10000, ['`"The Widow\'s men watch the pier. Land two jumps for the distraction."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Thaw', 'Old Bjorn', 17000, ['`"She is coming for the box. Hold the kettle."`'], hold(30, 'Hold the kettle for 30 seconds')),
        ]),
    ],
    neon: [
      tale('neon0', 'Ghost Protocol', 'Rin', 'Rin has a data kiosk to wipe before the corporation notices.', ['Overseer Kuro', 'shots', 700, 'spin', 'shield'],
        'Neo Kaiju\'s cameras all feed one archive. Lantern is the index. Whoever deletes the index owns the city.', [
          c('Burn Notice', 'Rin', 9000, ['`"Heat them up and drag them off the grid. Three stars, then a fade."`'], heat(3, 'Enforcement inbound!'), lose('Go dark'), go('story', 'Back to Noodle Bar 88')),
          c('Hardware', 'Rin', 12000, ['`"A Hover GT\'s core will run my scrubber. Do not scratch it."`'], steal('hover', 'Steal the marked Hover GT'), deliver('story', 'Bring it to the Noodle Bar', 0.7)),
          c('Overseer', 'Rin', 20000, ['`"Kuro is tracing us. Hold the Noodle Bar for thirty seconds while I wipe."`'], hold(30, 'Hold the Noodle Bar for 30 seconds')),
        ]),
      tale('neon1', 'Drone Season', 'Uncle Kenji', 'Uncle Kenji hates what the drones have done to the sky.', ['Madame Static', 'spin', 700, 'leap', 'enrage'],
        'The drones were never for safety. They photographed every rooftop, and Lantern sorted them by who owed what.', [
          c('Rooftops', 'Uncle Kenji', 9000, ['`"Three jumps from roof to roof will leave their cameras with nothing but ghosts."`'], jumps(3, 'Land 3 new stunt jumps')),
          c('Spare Parts', 'Uncle Kenji', 12000, ['`"Souvenirs from the old arcades: three parts, and I can cut their feed."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Static', 'Uncle Kenji', 20000, ['`"She is jamming the whole block. Hold the Noodle Bar."`'], hold(30, 'Hold the Noodle Bar for 30 seconds')),
        ]),
    ],
    bayou: [
      tale('bayou0', 'Moonshine Mile', 'Mama Odile', 'Odile\'s moonpie recipe has been stolen.', ['Sheriff Tibodeaux', 'charge', 720, 'summon', 'swarm'],
        'The sheriff\'s badge was bought. Lantern paid him in boats, and every boat had a bug in the engine.', [
          c('Recipe', 'Mama Odile', 6000, ['`"The sheriff took it from my porch. His buggy sits behind the church. Drive it home, child."`'], steal('buggy', 'Take the marked Mud Buggy'), deliver('story', "Bring it to Mama's porch", 0.5)),
          c('Gator Trail', 'Mama Odile', 9000, ['`"Three crates of jars are hidden in the reeds. Fetch them."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Last Pie', 'Mama Odile', 15000, ['`"The sheriff is coming with the whole posse. Hold the porch."`'], hold(30, "Hold Mama's porch for 30 seconds")),
        ]),
      tale('bayou1', 'Riverboat Rumor', 'Remy', 'Remy has been listening at the riverboat\'s hull.', ['Captain Mudd', 'slam', 760, 'spin', 'armor'],
        'The Riverboat Queen was Lantern\'s ledger. Each ticket was a debt. Each ticket stub was a signature.', [
          c('Whispers', 'Remy', 6000, ['`"Hold up the general store and I will tell you where the boat docks."`'], holdup('Hold up a Gator Bayou shop'), lose('Lose the posse')),
          c('Big Splash', 'Remy', 9000, ['`"Two jumps off the levee will make the boat look away."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Boarding', 'Remy', 16000, ['`"Captain Mudd knows. Hold the porch till he comes."`'], hold(30, "Hold Mama's porch for 30 seconds")),
        ]),
    ],
    alpine: [
      tale('alpine0', 'Cuckoo Hour', 'Frau Weber', 'Weber has a clock that is five minutes wrong, and it matters.', ['The Cuckoo', 'summon', 700, 'spin', 'shield'],
        'The Quiet Men keep time for Lantern. A clock in Kronberg that is five minutes off means a transfer slipped through.', [
          c('Precision', 'Frau Weber', 7500, ['`"A Rally R, immaculate, to the lake docks. Above 80 per cent, please."`'], steal('rally', 'Steal the marked Alpine Rally R'), deliver('docks', 'Drive it to the lake docks', 0.8)),
          c('Alarm Bells', 'Frau Weber', 10000, ['`"Draw the Kantonspolizei off the bank, then vanish."`'], heat(3, 'Kantonspolizei!'), lose('Lose them in the hills'), go('story', "Back to the Clockmaker's Shop")),
          c('Midnight', 'Frau Weber', 17000, ['`"The Cuckoo is on his way. Hold the shop."`'], hold(30, "Hold the Clockmaker's Shop for 30 seconds")),
        ]),
      tale('alpine1', 'Summit Fever', 'Heidi', 'A mountain guide is angry about the toll gate.', ['Herr Gipfel', 'charge', 720, 'leap', 'enrage'],
        'The toll gate was Lantern\'s fence: anyone who crossed paid a "levy" into an account that did not exist.', [
          c('Edelweiss', 'Heidi', 7500, ['`"Three crates of supplies are cached along the passes."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Off Piste', 'Heidi', 10000, ['`"Leap two ridgelines and the gate will have nothing to stop."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Avalanche', 'Heidi', 17000, ['`"Herr Gipfel does not like being skipped. Hold the shop."`'], hold(30, "Hold the Clockmaker's Shop for 30 seconds")),
        ]),
    ],
    cinder: [
      tale('cinder0', 'Lava Lamp', 'Pele Kane', 'Pele\'s cousin left a lamp running in the crater.', ['Ember Eddie', 'slam', 780, 'spin', 'enrage'],
        'Detective Kane\'s cousin sat on a Lantern core under the volcano for three years and never knew.', [
          c('Hot Wheels', 'Pele Kane', 7500, ['`"The lamp runs on a Hot Rod\'s battery. Bring it to The Hot Pot."`'], steal('hotrod', 'Steal the marked Hot Rod'), deliver('story', 'Bring it to The Hot Pot', 0.6)),
          c('Ash Fall', 'Pele Kane', 10000, ['`"Civil Defense is coming in four stars. Draw them off the crater, then vanish."`'], heat(4, 'Evacuate!'), lose('Slip the cordon'), go('story', 'Back to The Hot Pot')),
          c('Ember', 'Pele Kane', 18000, ['`"Eddie is here. Do not let him near the lamp."`'], hold(30, 'Hold The Hot Pot for 30 seconds')),
        ]),
      tale('cinder1', 'Magma Rush', 'Foreman Ito', 'Ito\'s crew needs three crates of safety gear.', ['Smelter Sue', 'charge', 800, 'mines', 'armor'],
        'The diamond lab was a front. The diamonds were Lantern lenses, ground by hand at Cinder Bay.', [
          c('Hard Hats', 'Foreman Ito', 7500, ['`"Three crates of gear at the bay. Quick."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Lava Jump', 'Foreman Ito', 10000, ['`"One jump over the flow will show the crew how it is done."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Smelter', 'Foreman Ito', 18000, ['`"Sue runs the furnace. She will be furious. Hold the Hot Pot."`'], hold(30, 'Hold The Hot Pot for 30 seconds')),
        ]),
    ],
    jade: [
      tale('jade0', 'Lantern Festival', 'Auntie Mei', 'Mei wants the festival to go ahead without the guard.', ['Dragon Lady Wen', 'spin', 720, 'summon', 'swarm'],
        'The Lantern Festival is older than the Meridian. Voss took the name for his machine because it was the prettiest thing he had seen.', [
          c('Paper Boats', 'Auntie Mei', 6500, ['`"Three crates of paper lanterns are hidden in the market."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Fireworks', 'Auntie Mei', 9000, ['`"Light up the harbor with two jumps. Everyone will look up."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Dragon Dance', 'Auntie Mei', 16000, ['`"Wen\'s men will try to end the festival. Hold the teahouse."`'], hold(30, 'Hold the Golden Carp Teahouse for 30 seconds')),
        ]),
      tale('jade1', 'Silk Road', 'Bo', 'Bo wants a courier delivery that looks like an accident.', ['Master Yun', 'charge', 740, 'leap', 'enrage'],
        'Meridian shipped through Jade Harbor with a forged seal. Master Yun made the forgeries.', [
          c('Little Wheels', 'Bo', 6500, ['`"A tuk-tuk draws no eyes. Steal the marked one and bring it to the teahouse."`'], steal('tuktuk', 'Steal the marked Tuk-Tuk'), deliver('story', 'Bring it to the teahouse', 0.5)),
          c('Lantern Trail', 'Bo', 9000, ['`"The harbor guard will chase. Heat to three stars, then slip away."`'], heat(3, 'Harbor Guard!'), lose('Melt into the festival'), go('story', 'Back to the teahouse')),
          c('Seal Shop', 'Bo', 16000, ['`"Master Yun is here. Do not let him leave with the seal."`'], hold(30, 'Hold the Golden Carp Teahouse for 30 seconds')),
        ]),
    ],
    iron: [
      tale('iron0', 'Shift Change', 'Rosa', 'Rosa\'s crew want to stop the night shift.', ['Gaffer Gregor', 'slam', 880, 'charge', 'armor'],
        'Ironvale\'s foundry made Lantern\'s casings. Each one carried a worker\'s number stamped on the underside.', [
          c('Whistle', 'Rosa', 6500, ['`"Steal the owner\'s Hauler and park it across the gates."`'], steal('dray', 'Steal the marked Ironworks Hauler'), deliver('docks', 'Drive it to the docks', 0.6)),
          c('Break Room', 'Rosa', 9000, ['`"Hold up the company store: they owe us the rest of last month."`'], holdup('Hold up an Ironvale shop'), lose('Lose the Company Police')),
          c('Foreman', 'Rosa', 17000, ['`"Gregor will want his men back. Hold the canteen."`'], hold(30, 'Hold the Rivet Canteen for 30 seconds')),
        ]),
      tale('iron1', 'Union Blues', 'Big Tom', 'Tom wants to bring his old strikers home.', ['The Warden', 'mines', 860, 'shots', 'shield'],
        'A hundred workers signed contracts that sold their pensions to Meridian. Tom has the original copy.', [
          c('Sign Here', 'Big Tom', 6500, ['`"Three crates of paperwork in the yard. Find them."`'], rocks(3, 'Collect 3 souvenirs')),
          c('Sparks', 'Big Tom', 9000, ['`"Distract the barracks: two jumps over the rail yard."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Picket Line', 'Big Tom', 17000, ['`"The Warden wants his prison back. Hold the canteen."`'], hold(30, 'Hold the Rivet Canteen for 30 seconds')),
        ]),
    ],
    farside: [
      tale('farside0', 'Deep Cut', 'Chief Okoro', 'Okoro\'s crew found a vein the company does not know about.', ['Shaft Boss Brin', 'slam', 780, 'spin', 'armor'],
        'Farside\'s isotopes were Lantern\'s fuel. A single crate would power a city for a decade.', [
          c('Core Samples', 'Chief Okoro', 15000, ['`"Four crystals from the east shaft. Do not go in alone."`'], rocks(4, 'Collect 4 crystals'), go('story', 'Back to Drill Bay Nine')),
          c('Rover Rally', 'Chief Okoro', 18000, ['`"Voss\'s guards took a rover from the dig. Get it to the launch pad."`'], steal('rover', 'Take the marked Moon Rover'), deliver('rocket', 'Bring it to the Launch Pad', 0.7)),
          c('Cave-In', 'Chief Okoro', 26000, ['`"Brin knows. Hold the bay for thirty-five seconds."`'], hold(35, 'Hold Drill Bay Nine for 35 seconds')),
        ]),
      tale('farside1', 'Zero-G Nights', 'Croupier Luz', 'Luz runs the low-gravity tables and wants a favour.', ['The Weightless', 'leap', 760, 'mines', 'swarm'],
        'The Zero-G Lounge laundered isotopes into chips. Luz kept the receipts.', [
          c('High Roller', 'Croupier Luz', 15000, ['`"Two long jumps will bring the high rollers back."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Heat Check', 'Croupier Luz', 18000, ['`"Colony Security is squeezing me. Pull them off with three stars, then lose them."`'], heat(3, 'Colony Security!'), lose('Lose them in the craters'), go('story', 'Back to Drill Bay Nine')),
          c('All In', 'Croupier Luz', 26000, ['`"The Weightless wants the tables. Hold Drill Bay Nine."`'], hold(35, 'Hold Drill Bay Nine for 35 seconds')),
        ]),
    ],
    shackle: [
      tale('shackle0', 'Cold Open', 'Dr. Imani', 'Imani\'s telescope caught something moving in the dark.', ['Professor Rime', 'spin', 740, 'leap', 'shield'],
        'The relay Imani found was Lantern\'s last mirror. Switching it off blinds Voss in half the world.', [
          c('Ice Cores', 'Dr. Imani', 20000, ['`"Six ice cores for calibration. Mind the rims."`'], rocks(6, 'Collect 6 ice cores'), go('story', 'Back to the Observatory')),
          c('Long Jump', 'Dr. Imani', 24000, ['`"Our cable has snapped. Two jumps will carry the line across."`'], jumps(2, 'Land 2 new stunt jumps')),
          c('Aperture', 'Dr. Imani', 32000, ['`"Rime wants the lens. Hold the Observatory."`'], hold(35, 'Hold the Observatory for 35 seconds')),
        ]),
      tale('shackle1', 'Whiteout', 'Technician Oke', 'Oke has a storm to ride out and a rover to repair.', ['The Signalman Jr.', 'summon', 720, 'shots', 'swarm'],
        'The Signalman had a son. He was sent to Shackleton to listen for any message that mentioned his father.', [
          c('Spare Rover', 'Technician Oke', 20000, ['`"Take the spare rover to the launch pad. Gently."`'], steal('rover', 'Take the marked Moon Rover'), deliver('rocket', 'Bring it to the Launch Pad', 0.8)),
          c('Dish Alignment', 'Technician Oke', 24000, ['`"Collect four crystals for the dish."`'], rocks(4, 'Collect 4 crystals')),
          c('Static', 'Technician Oke', 32000, ['`"He is jamming us. Hold the Observatory."`'], hold(35, 'Hold the Observatory for 35 seconds')),
        ]),
    ],
  };

  // The whole file, once every page is found.
  const DOSSIER = 'Operation Lantern: one machine, one lamp, and one man who wanted to see every city at once. Mara, Juno, Vinnie and everyone you helped along the way have put it out. Voss had it all written down, and so do you.';
  return { TALES, DOSSIER };
})();
