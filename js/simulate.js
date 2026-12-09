// simulate.js: SIMULATED participants, for testing only. Never real data.
//
// Model agents play the real config: same rounds, payout rates, name and
// position shuffles, and coin flip as the game. Every session is marked
// simulated: true with an ID starting "SIM-", and the dashboard shows a red
// banner whenever one is loaded.

import { SCHEMA_VERSION, ROUNDS, COUNTERBALANCED, LAST_ROUND } from './config.js';
import { mulberry32, newSeed, randInt, shuffle } from './rng.js';
import { softmax, updateQ, initialQ, START_Q } from './model.js';

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PRIMED_START_Q = 0.75; // the simulated prime effect: the primed machine starts out looking good

// Same layout logic as buildRound() in game.js. It is copied, not imported,
// so the live participant page doesn't change during data collection.
export function buildRound(type, rng) {
  const cfg = ROUNDS[type];
  const names = shuffle(cfg.names, rng);
  const positions = shuffle(cfg.probs.map((_, i) => i), rng);
  const worstP = Math.min(...cfg.probs);
  const machines = cfg.probs.map((p, i) => ({
    id: names[i].toLowerCase(),
    name: names[i],
    p,
    position: positions[i],
    primed: Boolean(cfg.primeWorst) && p === worstP,
  }));
  return { type, machines, trials: [] };
}

// A model agent plays one round: it picks by sampling from softmax(Q), sees
// the payout, and updates Q with the same learning rule the model uses.
// `startQ` lets the primed machine start higher (the simulated prime effect).
export function playAgent(round, params, rng, startQ = initialQ(round.machines.length)) {
  let q = startQ;
  for (let t = 1; t <= ROUNDS[round.type].pulls; t++) {
    const probs = softmax(q, params.beta);
    let pick = rng();
    let choice = 0;
    while (choice < probs.length - 1 && pick >= probs[choice]) pick -= probs[choice++];
    const reward = rng() < round.machines[choice].p ? 1 : 0;
    round.trials.push({ t, choice: round.machines[choice].id, reward, rtMs: 400 + randInt(rng, 1200) });
    q = updateQ(q, choice, reward, params);
  }
  return round;
}

// Random but plausible learner parameters, so participants differ.
function randomParams(rng) {
  const between = (lo, hi) => Math.round((lo + rng() * (hi - lo)) * 100) / 100;
  return { alphaGain: between(0.1, 0.5), alphaLoss: between(0.2, 0.7), beta: between(3, 9) };
}

// Generates n SIMULATED sessions in the real results format.
// Returns { sessions, trueParams } so tests can check parameter recovery.
export function simulateSessions(n, seed = newSeed()) {
  const rng = mulberry32(seed);
  const sessions = [];
  const trueParams = [];

  for (let k = 0; k < n; k++) {
    const params = randomParams(rng);
    const first = rng() < 0.5 ? 0 : 1;
    const order = [COUNTERBALANCED[first], COUNTERBALANCED[1 - first], LAST_ROUND];
    const rounds = order.map((type) => {
      const round = buildRound(type, rng);
      const startQ = round.machines.map((m) => (m.primed ? PRIMED_START_Q : START_Q));
      return playAgent(round, params, rng, startQ);
    });

    const started = new Date(Date.UTC(2026, 11, 10, 18, 0, 0) + k * 3600e3);
    sessions.push({
      schemaVersion: SCHEMA_VERSION,
      participantId: 'SIM-' + Array.from({ length: 4 }, () => ID_CHARS[randInt(rng, ID_CHARS.length)]).join(''),
      test: false,
      simulated: true,
      seed: randInt(rng, 2 ** 32),
      startedAt: started.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      finishedAt: new Date(started.getTime() + 330e3).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      device: rng() < 0.6 ? 'mobile' : 'desktop',
      order,
      rounds,
      consent: true,
      debriefSeen: true,
    });
    trueParams.push(params);
  }
  return { sessions, trueParams };
}
