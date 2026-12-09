// Unit tests for the model and codec. Run with: node --test
// No dependencies; uses Node's built-in test runner.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  softmax, updateQ, initialQ, runModel, repeatLastScore, fitRounds, shiftRates,
  computeMetrics, evaluateHypotheses,
} from '../js/model.js';
import { encodeCode, decodeCode, validateSession } from '../js/codec.js';
import { buildRound, playAgent, simulateSessions } from '../js/simulate.js';
import { mulberry32 } from '../js/rng.js';
import { DEFAULT_PARAMS } from '../js/config.js';

const close = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: got ${actual}, expected ${expected} ± ${tol}`);

// A round built by hand: machines a, b, c and the given [choice, reward] trials.
function handRound(trials) {
  return {
    type: 'control',
    machines: ['a', 'b', 'c'].map((id, i) => ({ id, name: id, p: [0.25, 0.45, 0.7][i], position: i, primed: false })),
    trials: trials.map(([choice, reward], i) => ({ t: i + 1, choice, reward, rtMs: 500 })),
  };
}

test('softmax sums to 1, and equal values give 1/n each', () => {
  const p = softmax([0.2, 0.9, 0.5], 5);
  close(p.reduce((a, b) => a + b, 0), 1, 1e-12, 'sum');
  for (const v of softmax(initialQ(3), 5)) close(v, 1 / 3, 1e-12, 'equal values');
  for (const v of softmax(initialQ(9), 5)) close(v, 1 / 9, 1e-12, 'equal values (9)');
});

test('one win from 0.5 with alpha gain 0.30 gives 0.65; one loss gives 0.35', () => {
  close(updateQ(initialQ(3), 0, 1, DEFAULT_PARAMS)[0], 0.65, 1e-12, 'win');
  close(updateQ(initialQ(3), 0, 0, DEFAULT_PARAMS)[0], 0.35, 1e-12, 'loss');
});

test('first trial of a 3-machine round scores exactly 1/3', () => {
  const [first] = runModel(handRound([['b', 1], ['b', 0]]));
  assert.deepEqual(first.predicted, [0, 1, 2]);
  close(first.hit, 1 / 3, 1e-12, 'hit');
  close(repeatLastScore(handRound([['b', 1]]))[0], 1 / 3, 1e-12, 'repeat-last first trial');
});

test('chance check: a random chooser over 3,000 trials scores 0.333 ± 0.03', () => {
  const rng = mulberry32(12345);
  const hits = [];
  for (let r = 0; r < 100; r++) {
    const round = buildRound('control', rng);
    for (let t = 1; t <= 30; t++) {
      const m = round.machines[Math.floor(rng() * 3)];
      round.trials.push({ t, choice: m.id, reward: rng() < m.p ? 1 : 0, rtMs: 500 });
    }
    hits.push(...runModel(round).map((x) => x.hit));
  }
  assert.equal(hits.length, 3000);
  close(hits.reduce((a, b) => a + b, 0) / hits.length, 1 / 3, 0.03, 'accuracy');
});

test('parameter recovery: alpha gain 0.20, alpha loss 0.60, beta 6 over 600 trials', () => {
  const truth = { alphaGain: 0.2, alphaLoss: 0.6, beta: 6 };
  const rng = mulberry32(2026);
  const rounds = Array.from({ length: 20 }, () => playAgent(buildRound('control', rng), truth, rng));
  assert.equal(rounds.flatMap((r) => r.trials).length, 600);

  const fit = fitRounds(rounds);
  assert.ok(fit.alphaLoss > fit.alphaGain, `alpha loss (${fit.alphaLoss}) should exceed alpha gain (${fit.alphaGain})`);
  close(fit.alphaGain, truth.alphaGain, 0.15, 'alpha gain');
  close(fit.alphaLoss, truth.alphaLoss, 0.15, 'alpha loss');
});

test('lose-shift and win-shift on a hand-made 6-trial round', () => {
  // a+ a- b- c+ c+ a-  ->  after win: a->a stay, c->c stay, c->a switch = 1/3
  //                        after loss: a->b switch, b->c switch       = 2/2
  const rates = shiftRates([handRound([['a', 1], ['a', 0], ['b', 0], ['c', 1], ['c', 1], ['a', 0]])]);
  close(rates.afterWin, 1 / 3, 1e-12, 'win-shift');
  close(rates.afterLoss, 1, 1e-12, 'lose-shift');
  assert.equal(rates.nWin, 3);
  assert.equal(rates.nLoss, 2);
});

test('codec round trip returns an identical session object', () => {
  const { sessions } = simulateSessions(3, 99);
  for (const s of sessions) {
    const code = encodeCode(s);
    assert.ok(code.startsWith('LM1:'));
    assert.ok(code.length < 3000, `code is ${code.length} chars`);
    assert.deepStrictEqual(decodeCode(code), s);
    assert.deepStrictEqual(decodeCode(`  here you go: ${code}\n`), s); // messy paste
  }
});

test('simulated sessions are valid, complete and labeled SIMULATED', () => {
  const { sessions } = simulateSessions(5, 7);
  for (const s of sessions) {
    assert.deepEqual(validateSession(s), { errors: [], complete: true });
    assert.equal(s.simulated, true);
    assert.ok(s.participantId.startsWith('SIM-'));
  }
});

test('validation rejects a broken session and flags an incomplete one', () => {
  const { sessions: [s] } = simulateSessions(1, 3);
  assert.ok(validateSession({ ...s, schemaVersion: 2 }).errors.length > 0);
  const short = structuredClone(s);
  short.rounds[0].trials.length = 12;
  assert.deepEqual(validateSession(short), { errors: [], complete: false });
});

test('metrics and hypothesis labels compute for simulated participants', () => {
  const { sessions } = simulateSessions(3, 11);
  const metrics = sessions.map((s) => computeMetrics(s));
  for (const m of metrics) {
    assert.ok(m.accuracy.overall >= 0 && m.accuracy.overall <= 1);
    assert.equal(m.prime.first10.control.of, 10);
    assert.ok(m.machinesTried >= 1 && m.machinesTried <= 9);
  }
  const verdict = evaluateHypotheses(metrics);
  assert.deepEqual(verdict.map((h) => h.id), ['H1', 'H2', 'H3', 'H4']);
  for (const h of verdict) assert.ok(['Supported', 'Mixed', 'Not supported'].includes(h.label));
  assert.equal(evaluateHypotheses([])[0].label, 'No data');
});
