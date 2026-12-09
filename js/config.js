// config.js: every fixed number in the experiment lives here, so the design
// can be checked against the spec in one place. Section 3 and 4 values are
// FIXED: do not change them without asking Ben.

export const SCHEMA_VERSION = 1;

// A win pays 10 points, a loss pays 0.
export const WIN_POINTS = 10;

// Each round lists its payout probabilities and a pool of names.
// Names are shuffled onto probabilities per session (seeded), so no name
// is tied to a payout rate. Screen positions are shuffled separately.
export const ROUNDS = {
  practice: {
    pulls: 5,
    probs: [0.5, 0.5],
    names: ['Pine', 'Oak'], // not in the spec; any neutral pair works (practice isn't saved)
  },
  control: {
    pulls: 30,
    probs: [0.25, 0.45, 0.70],
    names: ['Fox', 'Owl', 'Bear'],
  },
  primed: {
    pulls: 30,
    probs: [0.25, 0.45, 0.70],
    names: ['Comet', 'Moon', 'Star'],
    primeWorst: true, // the 0.25 machine gets the false tip + HOT badge
  },
  overload: {
    pulls: 30,
    probs: [0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.55, 0.70],
    names: ['Apple', 'Cherry', 'Grape', 'Kiwi', 'Lemon', 'Mango', 'Peach', 'Pear', 'Plum'],
  },
};

// Control and Primed are counterbalanced by a coin flip; Overload is always last.
export const COUNTERBALANCED = ['control', 'primed'];
export const LAST_ROUND = 'overload';

// The priming interstitial (section 3). The name is wrapped in <strong> by game.js.
export const PRIME = {
  seconds: 4,
  before: 'Heads up: the last player hit three jackpots in a row on ',
  after: '!',
};

// Animation timing in ms. Autoplay (test mode) skips animations entirely.
export const TIMING = {
  leverMs: 300,
  resultMs: 400,
  autoplayMs: 20,
};

// Pre-registered default model parameters (section 4). Fixed before any data, never tuned.
export const DEFAULT_PARAMS = { alphaGain: 0.30, alphaLoss: 0.30, beta: 5.0 };

// Grid for the secondary, per-participant fitted parameters (section 4).
export const FIT_GRID = {
  alpha: { min: 0.05, max: 0.95, step: 0.05 },
  beta: { min: 0.5, max: 15, step: 0.5 },
};
