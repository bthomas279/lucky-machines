// model.js: the decision model and every metric (section 4 of the build spec).
// Pure functions only, with no DOM code, so the same file runs in the browser
// dashboard and in the Node unit tests.
//
// The model only sees what the participant saw: which machine was picked and
// whether it paid. It never sees payout probabilities or the prime.
//
// Machines are referred to by their index in round.machines (lowest payout
// first, as saved by the game).

import { DEFAULT_PARAMS, FIT_GRID, WIN_POINTS } from './config.js';

export const START_Q = 0.5; // every machine's value at the start of each round
const TIE_EPS = 1e-9;       // values this close count as tied

// ---------- Core equations ----------

// Softmax: P(i) = e^(beta*Q_i) / sum_j e^(beta*Q_j).
// Subtracting the max first avoids overflow and doesn't change the result.
export function softmax(q, beta) {
  const max = Math.max(...q);
  const exps = q.map((v) => Math.exp(beta * (v - max)));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / total);
}

// One learning step: delta = r - Q_c, then Q_c += alpha * delta, using
// alphaGain when delta >= 0 and alphaLoss when delta < 0.
// Returns a new array; unchosen machines keep their values.
export function updateQ(q, choice, reward, params) {
  const delta = reward - q[choice];
  const alpha = delta >= 0 ? params.alphaGain : params.alphaLoss;
  const next = [...q];
  next[choice] = q[choice] + alpha * delta;
  return next;
}

export function initialQ(n) {
  return Array(n).fill(START_Q);
}

// The machines tied for the highest value (= highest P(i)).
export function topMachines(q) {
  const max = Math.max(...q);
  return q.flatMap((v, i) => (max - v < TIE_EPS ? [i] : []));
}

// Turns a round's trials into machine indexes once, so loops stay fast.
function encodeRound(round) {
  const index = new Map(round.machines.map((m, i) => [m.id, i]));
  return {
    n: round.machines.length,
    choices: round.trials.map((t) => index.get(t.choice)),
    rewards: round.trials.map((t) => t.reward),
  };
}

// ---------- Prediction ----------

// One-step-ahead predictions for a round. For each trial, using only earlier
// pulls: Q before the pull, P(i) before the pull, the predicted set (tied top
// machines), hit score (1/k if the choice is among k tied top machines, else 0)
// and P(actual choice). qAfter is included for the replay chart.
export function runModel(round, params = DEFAULT_PARAMS) {
  const { choices, rewards, n } = encodeRound(round);
  let q = initialQ(n);
  return choices.map((choice, i) => {
    const probs = softmax(q, params.beta);
    const predicted = topMachines(q);
    const hit = predicted.includes(choice) ? 1 / predicted.length : 0;
    const qBefore = q;
    q = updateQ(q, choice, rewards[i], params);
    return { t: i + 1, qBefore, probs, predicted, choice, reward: rewards[i], hit, pChoice: probs[choice], qAfter: q };
  });
}

// Baseline: "they'll pick the same machine as last time". First trial = 1/n.
export function repeatLastScore(round) {
  const { choices, n } = encodeRound(round);
  return choices.map((c, i) => (i === 0 ? 1 / n : Number(c === choices[i - 1])));
}

// ---------- Fitting ----------

// Grid values with rounding, so 0.1 + 0.2 shows as 0.3, not 0.30000000000000004.
function gridValues({ min, max, step }) {
  const out = [];
  for (let v = min; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

// Grid search for the parameters that make the participant's actual choices
// most likely (maximum log-likelihood) over all scored pulls.
// Speed trick: Q-values depend only on the two alphas, not on beta. So Q is
// computed once per (alphaGain, alphaLoss) pair, then every beta reuses it.
export function fitRounds(rounds) {
  const alphas = gridValues(FIT_GRID.alpha);
  const betas = gridValues(FIT_GRID.beta);
  const encoded = rounds.map(encodeRound);
  let best = { alphaGain: null, alphaLoss: null, beta: null, logLik: -Infinity };

  for (const alphaGain of alphas) {
    for (const alphaLoss of alphas) {
      const params = { alphaGain, alphaLoss };
      // Q-values before every pull (shifted so the max is 0, for stable exp),
      // plus the chosen machine's shifted value.
      const steps = [];
      for (const { choices, rewards, n } of encoded) {
        let q = initialQ(n);
        choices.forEach((c, i) => {
          const max = Math.max(...q);
          steps.push({ shifted: q.map((v) => v - max), chosen: q[c] - max });
          q = updateQ(q, c, rewards[i], params);
        });
      }
      // log P(c) = beta*Q_c - log(sum_j e^(beta*Q_j)), the log of the softmax,
      // computed directly so no arrays are built inside this hot loop.
      for (const beta of betas) {
        let logLik = 0;
        for (const { shifted, chosen } of steps) {
          let total = 0;
          for (const v of shifted) total += Math.exp(beta * v);
          logLik += beta * chosen - Math.log(total);
        }
        if (logLik > best.logLik) best = { alphaGain, alphaLoss, beta, logLik };
      }
    }
  }
  return best;
}

export function fitParams(session) {
  return fitRounds(session.rounds);
}

// ---------- Metrics ----------

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function chanceFor(round) {
  return 1 / round.machines.length;
}

// Share of the given pulls that went to the worst (lowest payout) machine.
function worstShare(round, pulls) {
  const worstId = round.machines[0].id; // machines are saved lowest payout first
  const trials = round.trials.slice(0, pulls);
  const count = trials.filter((t) => t.choice === worstId).length;
  return { share: count / trials.length, count, of: trials.length };
}

function bestShare(round) {
  const bestId = round.machines[round.machines.length - 1].id;
  return round.trials.filter((t) => t.choice === bestId).length / round.trials.length;
}

// Points earned / (30 pulls x 10 points x 0.70), the expected score from
// always picking the best machine. Lucky streaks can push it above 1.
function efficiency(round) {
  const bestP = round.machines[round.machines.length - 1].p;
  const points = round.trials.reduce((s, t) => s + t.reward, 0) * WIN_POINTS;
  return points / (round.trials.length * WIN_POINTS * bestP);
}

// P(switch | last pull lost) and P(switch | last pull won), pooled over the
// given rounds. The first pull of each round has no "last pull", so it's skipped.
export function shiftRates(rounds) {
  const tally = { loss: { switched: 0, total: 0 }, win: { switched: 0, total: 0 } };
  for (const round of rounds) {
    for (let i = 1; i < round.trials.length; i++) {
      const prev = round.trials[i - 1];
      const bucket = prev.reward ? tally.win : tally.loss;
      bucket.total++;
      if (round.trials[i].choice !== prev.choice) bucket.switched++;
    }
  }
  const rate = (b) => (b.total ? b.switched / b.total : null); // null = never happened
  return {
    afterLoss: rate(tally.loss), afterWin: rate(tally.win),
    nLoss: tally.loss.total, nWin: tally.win.total,
  };
}

// Mean of per-trial values for each round type, for the 3-machine rounds
// pooled, and overall.
function summarize(session, perTrial) {
  const byRound = {};
  const all = [];
  const threeMachine = [];
  for (const round of session.rounds) {
    const values = perTrial(round);
    byRound[round.type] = mean(values);
    all.push(...values);
    if (round.machines.length === 3) threeMachine.push(...values);
  }
  return { byRound, threeMachine: mean(threeMachine), overall: mean(all) };
}

// Every metric in the section 4 metrics table, for one participant.
export function computeMetrics(session, params = DEFAULT_PARAMS) {
  const round = (type) => session.rounds.find((r) => r.type === type);
  const control = round('control');
  const primed = round('primed');
  const overload = round('overload');
  const fitted = fitParams(session);

  return {
    participantId: session.participantId,
    params,
    fitted,

    // H1: prediction accuracy and mean P(actual choice), against chance.
    accuracy: summarize(session, (r) => runModel(r, params).map((x) => x.hit)),
    accuracyFitted: summarize(session, (r) => runModel(r, fitted).map((x) => x.hit)),
    repeatLast: summarize(session, repeatLastScore),
    meanPChoice: summarize(session, (r) => runModel(r, params).map((x) => x.pChoice)),
    chance: summarize(session, (r) => r.trials.map(() => chanceFor(r))),

    // H2: worst-machine share, first 10 pulls (primary) and all 30.
    prime: {
      first10: { control: worstShare(control, 10), primed: worstShare(primed, 10) },
      all30: { control: worstShare(control, Infinity), primed: worstShare(primed, Infinity) },
    },

    // H3: score efficiency, best-machine share, machines tried.
    efficiency: { control: efficiency(control), overload: efficiency(overload) },
    bestShare: { control: bestShare(control), overload: bestShare(overload) },
    machinesTried: new Set(overload.trials.map((t) => t.choice)).size,

    // H4: lose-shift vs win-shift (all 3 scored rounds), and fitted alpha gap.
    shift: shiftRates(session.rounds),
    alphaDiff: fitted.alphaLoss - fitted.alphaGain,
  };
}

// ---------- Hypotheses ----------

// The pre-registered direction for each hypothesis, as a test on one
// participant's metrics. A missing value (e.g. no losses at all) or a tie
// counts as NOT in the predicted direction.
const DIRECTION = {
  H1: (m) => m.accuracy.threeMachine > 1 / 3 && m.accuracy.byRound.overload > 1 / 9,
  H2: (m) => m.prime.first10.primed.share > m.prime.first10.control.share,
  H3: (m) => m.efficiency.overload < m.efficiency.control,
  H4: (m) => m.shift.afterLoss !== null && m.shift.afterWin !== null && m.shift.afterLoss > m.shift.afterWin,
};

// Per hypothesis and participant: did the result go in the predicted direction?
// Label: Supported (all participants), Mixed (some), Not supported (none).
// Computed from the data, never typed in.
export function evaluateHypotheses(allMetrics) {
  return Object.entries(DIRECTION).map(([id, test]) => {
    const results = allMetrics.map((m) => ({ participantId: m.participantId, inDirection: Boolean(test(m)) }));
    const hits = results.filter((r) => r.inDirection).length;
    let label = 'No data';
    if (results.length) label = hits === results.length ? 'Supported' : hits > 0 ? 'Mixed' : 'Not supported';
    return { id, results, inDirectionCount: hits, label };
  });
}
