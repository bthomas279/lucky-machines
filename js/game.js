// game.js: the participant flow and data capture (Phase 1).
//
// Flow: welcome -> how to play -> practice -> rounds 1-3 -> save -> finish.
// Each screen is an async function that resolves when the participant moves
// on, so main() reads top to bottom like the screen list in the spec.

import {
  SCHEMA_VERSION, WIN_POINTS, ROUNDS, COUNTERBALANCED, LAST_ROUND, PRIME, TIMING,
} from './config.js';
import { mulberry32, newSeed, randInt, shuffle } from './rng.js';
import { encodeCode, resultsFilename, toJsonFile } from './codec.js';

const app = document.getElementById('app');

// URL flags. ?test=1 marks Ben's own runs so they never count as results.
// ?test=1&autoplay=1 plays every pull by itself to make quick test files.
const url = new URLSearchParams(location.search);
const IS_TEST = url.get('test') === '1';
const AUTOPLAY = IS_TEST && url.get('autoplay') === '1';

// localStorage keys. lm_results_<id> is the backup copy of each session.
// lm_last points at the most recent real session, so a participant who lost
// their file can reopen the page and get the finish screen again.
const SAVE_PREFIX = 'lm_results_';
const LAST_KEY = 'lm_last';

// No 0/O or 1/I, so IDs are easy to read back over text.
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

main();

async function main() {
  // Returning participant: show their saved results instead of a new game.
  if (!IS_TEST) {
    const saved = loadLastSession();
    if (saved) return finishScreen(saved, { returning: true });
  }

  const seed = newSeed();
  const { session, practice, rng } = createSession(seed);

  // Autoplay picks machines from its own stream, so the main stream (layout +
  // payouts) is consumed in exactly the same order as in a real session.
  const autoRng = mulberry32(seed ^ 0x9e3779b9);

  await welcomeScreen();
  session.consent = true;
  session.startedAt = nowIso();

  await howToScreen();
  await playRound(practice, 'Practice', rng, autoRng);
  await messageScreen('Practice done!', 'Now the real game: 3 rounds. Your score starts from zero.', 'Start Round 1');

  // From here until the data is saved, warn before leaving the page.
  window.addEventListener('beforeunload', warnBeforeLeaving);

  for (let i = 0; i < session.rounds.length; i++) {
    const round = session.rounds[i];
    if (round.type === 'primed') await primeScreen(primedMachine(round).name);

    const points = await playRound(round, `Round ${i + 1} of 3`, rng, autoRng);
    if (i < session.rounds.length - 1) {
      await messageScreen(`Round ${i + 1} done: you scored ${points} points.`, '', 'Next round');
    }
  }

  session.finishedAt = nowIso();
  saveSession(session); // save BEFORE rendering anything else
  window.removeEventListener('beforeunload', warnBeforeLeaving);
  finishScreen(session, { returning: false });
}

// ---------- Session setup ----------

// Builds the whole session layout up front. The PRNG is used in a fixed order:
// participant ID (4 draws), coin flip (1), practice layout, round layouts in
// play order. After that, each pull uses exactly one draw for its payout.
function createSession(seed) {
  const rng = mulberry32(seed);

  const participantId = 'P-' + Array.from({ length: 4 }, () => ID_CHARS[randInt(rng, ID_CHARS.length)]).join('');

  // Coin flip: which of Control / Primed comes first. Overload is always last.
  const first = rng() < 0.5 ? 0 : 1;
  const order = [COUNTERBALANCED[first], COUNTERBALANCED[1 - first], LAST_ROUND];

  const practice = buildRound('practice', rng);
  const rounds = order.map((type) => buildRound(type, rng));

  const session = {
    schemaVersion: SCHEMA_VERSION,
    participantId,
    test: IS_TEST,
    simulated: false,
    seed,
    startedAt: null,
    finishedAt: null,
    device: detectDevice(),
    order,
    rounds,
    consent: false,
    debriefSeen: false,
  };
  return { session, practice, rng };
}

// Machines are stored in payout order (lowest p first, as in config) so the
// worst and best machine are easy to find later. `position` is the screen slot.
function buildRound(type, rng) {
  const cfg = ROUNDS[type];
  const names = shuffle(cfg.names, rng); // which name gets which payout rate
  const positions = shuffle(cfg.probs.map((_, i) => i), rng); // which screen slot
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

function primedMachine(round) {
  return round.machines.find((m) => m.primed);
}

// "mobile" for touch-first devices (phones, tablets), else "desktop".
function detectDevice() {
  return matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop';
}

// ISO time without milliseconds, e.g. 2026-12-10T19:02:11Z.
function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = ''; // older browsers need this to show the dialog
}

// ---------- Screens ----------

function render(html) {
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Resolves when the button is tapped. In autoplay it taps itself.
function waitForButton(selector) {
  const button = app.querySelector(selector);
  return new Promise((resolve) => {
    button.addEventListener('click', resolve, { once: true });
    if (AUTOPLAY) setTimeout(() => button.click(), TIMING.autoplayMs);
  });
}

function welcomeScreen() {
  render(`
    <section class="card">
      <h1>Lucky Machines</h1>
      <p class="lead">A quick game about choices.</p>
      <p>About 5 minutes. Your choices are recorded anonymously, no names. You can stop at any time.</p>
      <button id="go" class="btn primary" type="button">I'm in</button>
    </section>`);
  return waitForButton('#go');
}

function howToScreen() {
  render(`
    <section class="card">
      <h2>How to play</h2>
      <p>Tap a machine to pull it. Each pull pays 10 points or nothing.
         Some machines are luckier than others. Score as many points as you can.</p>
      <button id="go" class="btn primary" type="button">Start practice</button>
    </section>`);
  return waitForButton('#go');
}

function messageScreen(title, text, buttonLabel) {
  render(`
    <section class="card">
      <h2>${title}</h2>
      ${text ? `<p>${text}</p>` : ''}
      <button id="go" class="btn primary" type="button">${buttonLabel}</button>
    </section>`);
  return waitForButton('#go');
}

// The false tip. The Continue button only appears after PRIME.seconds.
async function primeScreen(machineName) {
  render(`
    <section class="card">
      <p class="tip">${PRIME.before}<strong>${machineName}</strong>${PRIME.after}</p>
      <button id="go" class="btn primary" type="button" hidden>Continue</button>
    </section>`);
  if (!AUTOPLAY) await sleep(PRIME.seconds * 1000);
  app.querySelector('#go').hidden = false;
  return waitForButton('#go');
}

// ---------- A round of pulls ----------

// Plays one round and resolves with the points scored. Trials are pushed
// into round.trials as they happen.
function playRound(round, label, rng, autoRng) {
  const totalPulls = ROUNDS[round.type].pulls;
  const leverMs = AUTOPLAY ? 0 : TIMING.leverMs;
  const resultMs = AUTOPLAY ? 0 : TIMING.resultMs;
  const onScreen = [...round.machines].sort((a, b) => a.position - b.position);

  render(`
    <header class="round-bar">
      <span class="round-label">${label}</span>
      <span><b id="left">${totalPulls}</b> pulls left</span>
      <span>Score <b id="score">0</b></span>
    </header>
    <div class="machines count-${onScreen.length}">
      ${onScreen.map(machineHtml).join('')}
    </div>`);

  const buttons = [...app.querySelectorAll('.machine')];
  const leftEl = app.querySelector('#left');
  const scoreEl = app.querySelector('#score');

  let score = 0;
  let busy = true;
  let enabledAt = 0;

  // All machines are disabled during the animation, so double taps are ignored.
  function setEnabled(on) {
    busy = !on;
    buttons.forEach((b) => { b.disabled = !on; });
    if (on) enabledAt = performance.now(); // rtMs counts from this moment
  }

  return new Promise((resolve) => {
    async function pull(button) {
      if (busy) return;
      const rtMs = Math.round(performance.now() - enabledAt);
      setEnabled(false);

      const machine = round.machines.find((m) => m.id === button.dataset.id);
      const reward = rng() < machine.p ? 1 : 0; // the single random draw for this pull
      round.trials.push({ t: round.trials.length + 1, choice: machine.id, reward, rtMs });

      button.classList.add('pulling');
      await sleep(leverMs);
      button.classList.remove('pulling');

      button.querySelector('.result').textContent = reward ? `+${WIN_POINTS}` : '0';
      button.classList.add(reward ? 'win' : 'loss');
      score += reward * WIN_POINTS;
      scoreEl.textContent = score;
      leftEl.textContent = totalPulls - round.trials.length;
      await sleep(resultMs);
      button.classList.remove('win', 'loss');
      button.querySelector('.result').textContent = '';

      if (round.trials.length >= totalPulls) return resolve(score);
      setEnabled(true);
      if (AUTOPLAY) autoPull();
    }

    function autoPull() {
      setTimeout(() => pull(buttons[randInt(autoRng, buttons.length)]), TIMING.autoplayMs);
    }

    app.querySelector('.machines').addEventListener('click', (event) => {
      const button = event.target.closest('.machine');
      if (button) pull(button);
    });

    setEnabled(true);
    if (AUTOPLAY) autoPull();
  });
}

// Every machine looks identical apart from its name, except the HOT badge
// and gold glow on the primed machine in the Primed round.
function machineHtml(m) {
  return `
    <button class="machine${m.primed ? ' hot' : ''}" type="button" data-id="${m.id}" aria-label="${m.name} machine">
      ${m.primed ? '<span class="badge">HOT</span>' : ''}
      <span class="name">${m.name}</span>
      <span class="reel"><span class="result" aria-live="polite"></span></span>
      <span class="lever" aria-hidden="true"></span>
    </button>`;
}

// ---------- Finish screen ----------

function finishScreen(session, { returning }) {
  // The debrief is on this screen, so showing it counts as seen.
  if (!session.debriefSeen) {
    session.debriefSeen = true;
    saveSession(session);
  }

  const total = session.rounds.reduce((sum, r) => sum + roundPoints(r), 0);
  const primedName = primedMachine(session.rounds.find((r) => r.type === 'primed')).name;

  render(`
    <section class="card finish">
      <h1>All done!</h1>
      <p class="total">Your total: <b>${total}</b> points</p>
      ${sendButtonsHtml()}
      <div class="debrief">
        <h2>About this game</h2>
        <p>Thanks for playing! This game is part of a class project testing whether decision making
           follows predictable, scientific rules. While you played, a computer model was trying to
           predict each choice from your earlier wins and losses. One message was made up on purpose:
           the tip that the last player hit jackpots on <strong>${primedName}</strong>. That machine was
           actually the worst one. The message tested <em>priming</em>, how a small cue can nudge a
           decision. Your results are anonymous. Please don't tell other players about this until
           they've played.</p>
      </div>
      ${sendButtonsHtml()}
      ${returning ? '<button class="btn link" type="button" data-action="new-game">Start a new game</button>' : ''}
    </section>`);

  // One click handler for both sets of buttons.
  app.querySelector('.finish').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const group = button.closest('.send');
    if (button.dataset.action === 'download') downloadResults(session, group);
    if (button.dataset.action === 'copy') copyResultsCode(session, group);
    if (button.dataset.action === 'new-game') startNewGame();
  });
}

function sendButtonsHtml() {
  return `
    <div class="send">
      <p class="send-hint">Please send your results to the person who shared this game:</p>
      <div class="send-buttons">
        <button class="btn primary" type="button" data-action="download">Download results</button>
        <button class="btn primary" type="button" data-action="copy">Copy results code</button>
      </div>
      <div class="send-status" aria-live="polite"></div>
    </div>`;
}

function roundPoints(round) {
  return round.trials.reduce((sum, tr) => sum + tr.reward, 0) * WIN_POINTS;
}

function downloadResults(session, group) {
  const blob = new Blob([toJsonFile(session)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = resultsFilename(session);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  setStatus(group, `Saved as ${resultsFilename(session)}. Email or message that file back.`);
}

async function copyResultsCode(session, group) {
  const code = encodeCode(session);
  try {
    await navigator.clipboard.writeText(code);
    setStatus(group, 'Copied! Paste it into a text or DM.');
  } catch {
    // Clipboard can be blocked (old browsers, http, in-app browsers): show the code to copy by hand.
    group.querySelector('.send-status').innerHTML = `
      <p>Copy this text:</p>
      <textarea class="code-box" readonly rows="5">${code}</textarea>`;
    const box = group.querySelector('.code-box');
    box.focus();
    box.select();
  }
}

function setStatus(group, text) {
  group.querySelector('.send-status').textContent = text;
}

// ---------- Saving ----------

// localStorage can throw (private mode, storage full), so failures are ignored:
// the download and code buttons still work without it.
function saveSession(session) {
  try {
    localStorage.setItem(SAVE_PREFIX + session.participantId, JSON.stringify(session));
    if (!session.test) localStorage.setItem(LAST_KEY, session.participantId);
  } catch { /* backup only */ }
}

function loadLastSession() {
  try {
    const id = localStorage.getItem(LAST_KEY);
    const raw = id && localStorage.getItem(SAVE_PREFIX + id);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Keeps the backup copy but stops offering it, then starts fresh.
function startNewGame() {
  try { localStorage.removeItem(LAST_KEY); } catch { /* ignore */ }
  location.reload();
}
