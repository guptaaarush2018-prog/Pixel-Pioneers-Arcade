'use strict';
/*
 * tools/sovereign/pocket-racer/train.js: trains Pocket Racer's Sovereign driver with PPO. DEV ONLY.
 *
 *   node tools/sovereign/pocket-racer/train.js --run=<name> [--iters=N] [--hours=H] [--workers=K]
 *        [--steps=S] [--from=<ckpt>] [--fresh]
 *
 * Each iteration every worker thread drives whole races (env.js) with the current weights
 * until it has --steps decisions; the PyTorch sidecar (../nn/torch_ppo.py) then runs values,
 * GAE and the PPO epochs. Races: 70% on the game's tracks (reversed ones included), 30% on
 * random layouts that pass the track builder's rules, so the driver copes with tracks people
 * build. Half the races have three rule rivals at Expert to Master pace, to learn slipstream
 * boosting; the rest are solo time trials. Three laps each.
 *
 * Output (gitignored): tools/sovereign/runs/<name>/latest.json every iteration,
 * snapshots/iter-<n>.json every 25, log.jsonl. A run resumes from latest.json unless --fresh.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');

const LAB = path.resolve(__dirname, '..'), ROOT = path.resolve(LAB, '..', '..');
const loadJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return d; } };
const LAPS = 3, MAX_T = 90;

if (!isMainThread) worker();
else if (require.main === module) main().catch(e => { console.error('[racer]', e && e.stack || e); process.exit(1); });

// The race a seed draws: track, rivals.
function raceFor(seed, E, D) {
  const rng = E.mulberry32((seed ^ 0x51ed270b) >>> 0);
  const track = rng() < 0.7 ? D.ALL_TRACKS[Math.floor(rng() * D.ALL_TRACKS.length)] : E.randomTrack(rng, 'r' + seed);
  const rivals = rng() < 0.5 ? [] : [0, 1, 2].map(i => ({ pace: 0.95 + rng() * 0.15 - i * 0.02, wander: rng() * 3, boostRate: 0.85 + rng() * 0.55 }));
  return { track, rivals };
}

function worker() {
  const Sov = require(path.join(ROOT, 'assets/js/sovereign.js'));
  const E = require('./env.js');
  const D = require(path.join(ROOT, 'games/pocket-racer/data.js'));
  parentPort.on('message', msg => {
    const net = Sov.loadNet(msg.pi);
    const parts = { obs: [], acts: [], logps: [], rews: [] }, episodes = [];
    let n = 0, k = 0;
    while (n < msg.steps) {
      const seed = (msg.seed + k * 7919) >>> 0;
      k++;
      const { track, rivals } = raceFor(seed, E, D);
      const r = E.runEpisode({ seed, net, track, rivals, laps: LAPS, maxT: MAX_T });
      if (!r.len) continue;
      parts.obs.push(r.obs); parts.acts.push(r.acts); parts.logps.push(r.logps); parts.rews.push(r.rews);
      let ret = 0; for (const x of r.rews) ret += x;
      const rule = r.time != null ? E.ruleTime(track, { laps: LAPS }) : null;
      episodes.push({ len: r.len, trunc: r.trunc, ret, outcome: r.outcome, place: r.place, rivals: r.rivals, ratio: rule && r.time ? r.time / rule : null, progress: r.progress, offT: r.offT, boostT: r.boostT });
      n += r.len;
    }
    const cat = (ps, T) => { let L = 0; for (const p of ps) L += p.length; const a = new T(L); let o = 0; for (const p of ps) { a.set(p, o); o += p.length; } return a; };
    const res = { obs: cat(parts.obs, Float32Array), acts: cat(parts.acts, Int32Array), logps: cat(parts.logps, Float32Array), rews: cat(parts.rews, Float32Array), episodes };
    parentPort.postMessage(res, [res.obs.buffer, res.acts.buffer, res.logps.buffer, res.rews.buffer]);
  });
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true]; }));
  if (!args.run || args.run === true) throw new Error('--run=<name> is required');
  const WORKERS = parseInt(args.workers, 10) || Math.max(1, os.cpus().length - 2);
  const STEPS = parseInt(args.steps, 10) || 6000;
  const MAX_IT = parseInt(args.iters, 10) || Infinity;
  const HOURS = parseFloat(args.hours) || Infinity;
  const DIR = path.join(LAB, 'runs', 'racer-' + String(args.run)), SNAPS = path.join(DIR, 'snapshots');
  const log = (...a) => console.log('[racer]', ...a);
  fs.mkdirSync(SNAPS, { recursive: true });

  const { MLP } = require('../nn/ppo.js');
  const { TorchPPO } = require('../nn/torch_client.js');
  const IO = require(path.join(ROOT, 'games/pocket-racer/sovereign-io.js'));
  const HEADS = IO.HEADS, A = HEADS.reduce((a, b) => a + b, 0), H = HEADS.length, Dm = IO.OBS_DIM;
  const CFG = { HEADS, gamma: 0.995, lambda: 0.95, clip: 0.2, epochs: 4, mb: 2048, entCoef: 0.005, maxGrad: 0.5, seqLen: 128 };
  const lrAt = it => 3e-4 * Math.max(0.1, 0.5 ** (it / 400));
  const klAt = it => 0.03 * Math.max(0.2, 0.5 ** (it / 400));

  const saveJSON = (p, v) => { const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, p); };
  const ckPath = path.join(DIR, 'latest.json'), logPath = path.join(DIR, 'log.jsonl');
  let ck = !args.fresh && loadJSON(ckPath, null), iter = 0, pi, vf;
  if (ck) { iter = ck.iter; log(`resuming ${args.run} at iteration ${iter}`); }
  else if (args.from) { ck = loadJSON(path.resolve(ROOT, args.from), null); if (!ck) throw new Error('cannot read --from ' + args.from); log(`starting from ${args.from}`); }
  if (ck) { pi = MLP.fromJSON(ck.pi); vf = MLP.fromJSON(ck.vf); }
  else {
    pi = new MLP([Dm, 128, 128, A], 0.01).addGru(64);
    vf = new MLP([Dm, 128, 128, 1], 1).addGru(64);
    if (fs.existsSync(logPath)) fs.renameSync(logPath, logPath.replace('.jsonl', `-${Date.now()}.jsonl`));
    log('fresh start: random network');
  }
  if (pi.sizes[0] !== Dm) throw new Error(`checkpoint input ${pi.sizes[0]} != OBS_DIM ${Dm}`);

  const torch = new TorchPPO(log);
  const hi = await torch.init(pi, vf, Object.assign({}, CFG, { lr: lrAt(iter), targetKl: klAt(iter) }), Math.max(2, os.cpus().length - WORKERS), iter);
  log(`PyTorch ${hi.torch} (${hi.device}), ${WORKERS} workers x ${STEPS} decisions`);
  const workers = Array.from({ length: WORKERS }, () => new Worker(__filename));
  const ask = (w, m) => new Promise((res, rej) => { const ok = x => { w.off('error', bad); res(x); }, bad = e => { w.off('message', ok); rej(e); }; w.once('message', ok); w.once('error', bad); w.postMessage(m); });

  let stop = false;
  process.on('SIGINT', () => { log('SIGINT: finishing this iteration then saving'); stop = true; });
  const t0 = Date.now();
  while (!stop && iter < MAX_IT && Date.now() - t0 < HOURS * 3600e3) {
    const it0 = Date.now(), lr = lrAt(iter), targetKl = klAt(iter);
    const piJSON = pi.toJSON();
    const results = await Promise.all(workers.map((w, i) => ask(w, { pi: piJSON, steps: STEPS, seed: (iter * 1000003 + i * 10007 + 1) >>> 0 })));
    const tRoll = Date.now() - it0;
    let N = 0; for (const r of results) N += r.rews.length;
    const b = { N, D: Dm, H, obs: new Float32Array(N * Dm), acts: new Int32Array(N * H), logps: new Float32Array(N), rews: new Float32Array(N), episodes: [] };
    let o = 0;
    const eps = [];
    for (const r of results) {
      b.obs.set(r.obs, o * Dm); b.acts.set(r.acts, o * H); b.logps.set(r.logps, o); b.rews.set(r.rews, o);
      for (const e of r.episodes) { b.episodes.push({ start: o, len: e.len, trunc: e.trunc }); o += e.len; eps.push(e); }
    }
    const upd = await torch.update(pi, vf, b, iter, { lr, targetKl });
    iter++;
    const ckpt = { iter, game: 'pocket-racer', pi: pi.toJSON(), vf: vf.toJSON(), cfg: CFG, lr };
    saveJSON(ckPath, ckpt);
    if (iter % 25 === 0) saveJSON(path.join(SNAPS, `iter-${iter}.json`), { iter, pi: ckpt.pi });
    const mean = (xs, f) => { const v = xs.map(f).filter(x => x != null); return v.length ? v.reduce((a, c) => a + c, 0) / v.length : null; };
    const raced = eps.filter(e => e.rivals);
    const line = { iter, at: new Date().toISOString(), decisions: N, episodes: eps.length,
      finish: +mean(eps, e => e.outcome === 'finish' ? 1 : 0).toFixed(3), stuck: +mean(eps, e => e.outcome === 'stuck' ? 1 : 0).toFixed(3),
      ratio: mean(eps, e => e.ratio) && +mean(eps, e => e.ratio).toFixed(4), win: raced.length ? +mean(raced, e => e.place === 1 ? 1 : 0).toFixed(3) : null,
      progress: +mean(eps, e => e.progress).toFixed(3), offT: +mean(eps, e => e.offT).toFixed(2), boostT: +mean(eps, e => e.boostT).toFixed(2),
      meanReward: +mean(eps, e => e.ret).toFixed(3), kl: +upd.kl.toFixed(5), lr, ent: upd.ent, vl: upd.vl, epochs: upd.epochs, tRoll, tUpd: Date.now() - it0 - tRoll };
    fs.appendFileSync(logPath, JSON.stringify(line) + '\n');
    log(`it ${iter}: ${eps.length} races, finish ${line.finish}, stuck ${line.stuck}, time/rule ${line.ratio}, win ${line.win}, ret ${line.meanReward}, ent ${upd.ent.toFixed(3)} (${tRoll} + ${line.tUpd} ms)`);
  }
  torch.close();
  await Promise.all(workers.map(w => w.terminate()));
  log(`stopped at iteration ${iter}`);
}

module.exports = { raceFor, LAPS, MAX_T };
