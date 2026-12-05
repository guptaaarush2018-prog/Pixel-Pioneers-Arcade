// Smoke test for Skyhop Trials: every stage starts, runs, kills, respawns, collects and finishes.
//   node tools/smoke3d/sky-obby.js
const H = require('./harness');
const g = H.load({ scripts: ['games/sky-obby/data.js', 'games/sky-obby/game.js'] });
const S = g.win.__skyobby;
const fail = [];
const check = (ok, msg) => { if (!ok) fail.push(msg); };

g.run(1);
check(S.state === 'menu', 'starts on menu, got ' + S.state);

const n = g.win.SKY.STAGE_LIST.length;
for (let i = 0; i < n; i++) {
  S.startStage(i);
  const st = S.stage, id = st.id;
  check(S.state === 'playing', id + ' not playing');
  // Run forward and hop for a few seconds.
  g.key('KeyW', true);
  g.run(3, 1 / 60, t => { if (Math.round(t * 60) % 40 === 0) g.tap('Space'); });
  g.key('KeyW', false);
  g.run(1.5);
  check(['playing', 'dead'].includes(S.state), id + ' odd state after running: ' + S.state);
  check(Number.isFinite(S.P.x + S.P.y + S.P.z), id + ' player position is NaN');

  // Fall off the world: should die and respawn.
  S.startStage(i);
  S.P.y = st.killY - 1; S.P.vy = 0;
  g.run(0.1);
  check(S.state === 'dead', id + ' did not die below killY');
  g.run(1.5);
  check(S.state === 'playing', id + ' did not respawn');

  // Lava, if any.
  if (st.lavaY !== null && st.lavaY !== undefined) {
    S.P.y = st.lavaY + 0.05; S.P.vy = 0;
    g.run(0.1);
    check(S.state === 'dead', id + ' lava did not kill');
    g.run(1.5);
  }

  // Stars: drop onto each and run a few frames.
  const stars = st.els.filter(e => e.t === 'star');
  for (const s of stars) {
    S.P.x = s.x; S.P.y = s.y - 0.5; S.P.z = s.z; S.P.vx = S.P.vy = S.P.vz = 0;
    g.run(0.05);
  }
  // Goal.
  const goal = st.els.find(e => e.t === 'goal');
  g.key('KeyW', true); g.run(0.1); g.key('KeyW', false); // start the timer
  S.P.x = goal.x; S.P.y = goal.y + 0.5; S.P.z = goal.z; S.P.vx = S.P.vy = S.P.vz = 0;
  g.run(0.2);
  check(S.state === 'done', id + ' goal did not finish (state ' + S.state + ')');
  g.run(2);
  const ov = g.overlay.current;
  check(ov && /clear/i.test(ov.title || ''), id + ' no finish overlay');
  check(ov && /★<\/span>.*★<\/span>.*★<\/span>/.test(ov.html.replace(/\n/g, '')) && !/class="off"/.test(ov.html), id + ' stars not all collected');
}

const save = g.storage['skyobby:save'];
check(save && Object.keys(save.stages).length === n, 'save has ' + (save ? Object.keys(save.stages).length : 0) + ' stages');
check(g.flags.has('sky-obby-summit'), 'summit flag missing');
check(g.flags.has('sky-obby-allstars'), 'all-stars flag missing');

console.log('flags:', [...g.flags].join(', '));
console.log('errors:', g.errors.length);
for (const e of g.errors.slice(0, 5)) console.log(e.stack.split('\n').slice(0, 4).join('\n'));
console.log(fail.length ? 'FAIL\n' + fail.join('\n') : `OK: ${n} stages`);
process.exit(fail.length || g.errors.length ? 1 : 0);
