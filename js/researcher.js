// researcher.js: the researcher dashboard (Phase 2).
//
// How it fits together:
//   1. Loading: files / pasted codes -> validated sessions in `state.sessions`.
//   2. included(): the sessions that count (complete; test ones only if ticked).
//   3. Metrics come from model.js; every headline and label is computed from
//      them, never typed in.
//   4. Each view is one function that writes the page and draws its charts.

import { PREREG } from './prereg.js';
import { DEFAULT_PARAMS } from './config.js';
import { decodeCode, validateSession } from './codec.js';
import { computeMetrics, evaluateHypotheses, runModel } from './model.js';
import { simulateSessions } from './simulate.js';

const Chart = window.Chart;

// One color per meaning, the same in every view (checked for colorblind safety).
const COLORS = {
  model: '#257de0',
  repeatLast: '#f47230',
  chance: '#8a8f99', // always a gray dashed line
  control: '#00b894',
  primed: '#f2a600',
  overload: '#6a4ce2',
  win: '#008a17',    // after a win / alpha gain
  loss: '#ec4647',   // after a loss / alpha loss
};
// Replay Q-value lines: a dark-to-light ink ramp by payout (darkest = best).
// Only the 3 most-pulled machines get a ramp color; the rest are faint gray.
const LINE_RAMP = ['#1f2430', '#5d6472', '#a3a8b3'];
const LINE_OTHER = '#dcdee3';

const ROUND_LABEL = { control: 'No tip', primed: 'Fake tip', overload: '9 machines' };

const state = {
  sessions: [],       // every valid session loaded, real or simulated
  messages: [],       // { kind: 'error' | 'note', text }
  includeTest: false, // "Include test sessions" checkbox
  view: 'data',
  primeWindow: 'first10',
  replay: { pid: null, round: null, step: 0, phase: 'predict', playing: false, speed: 1, timer: null },
};

const metricsCache = new Map(); // participantId -> metrics (fitting takes ~0.3 s each)
let charts = [];                // live Chart.js instances, destroyed on every re-render

const viewEl = document.getElementById('view');

// ---------- Helpers ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x === null || x === undefined ? 'n/a' : `${Math.round(x * 100)}%`);
const num = (x, d = 2) => (x === null || x === undefined ? 'n/a' : x.toFixed(d));
const mean = (xs) => {
  const ok = xs.filter((x) => x !== null && x !== undefined);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};
const label = (m) => m.participantId; // Phase 3 switches this to "Participant 1, 2, 3"

function included() {
  return state.sessions.filter((s) => s.complete && (state.includeTest || !s.data.test));
}

function metrics() {
  return included().map((s) => {
    const id = s.data.participantId;
    if (!metricsCache.has(id)) metricsCache.set(id, computeMetrics(s.data, DEFAULT_PARAMS));
    return metricsCache.get(id);
  });
}

// Group value for a headline: the one participant's value, or the group mean.
const group = (ms, pick) => mean(ms.map(pick));
const who = (ms) => (ms.length === 1 ? label(ms[0]) : 'people');

// ---------- Loading data ----------

// Adds sessions after validating them. Real and simulated data are never mixed:
// loading one kind clears the other, with a note on screen.
function addSessions(items) {
  for (const { data, source } of items) {
    const { errors, complete } = validateSession(data);
    if (errors.length) {
      state.messages.push({ kind: 'error', text: `${source}: ${errors.join('; ')}` });
      continue;
    }
    const hasOtherKind = state.sessions.some((s) => s.data.simulated !== data.simulated);
    if (hasOtherKind) {
      state.sessions = state.sessions.filter((s) => s.data.simulated === data.simulated);
      state.messages.push({ kind: 'note', text: `Cleared ${data.simulated ? 'real' : 'simulated'} data so the two never mix.` });
    }
    if (state.sessions.some((s) => s.data.participantId === data.participantId)) {
      state.messages.push({ kind: 'note', text: `${source}: ${data.participantId} is already loaded, skipped.` });
      continue;
    }
    state.sessions.push({ data, complete, source });
  }
  render();
}

async function loadFiles(files) {
  const items = [];
  for (const file of files) {
    try {
      items.push({ data: JSON.parse(await file.text()), source: file.name });
    } catch {
      state.messages.push({ kind: 'error', text: `${file.name}: not a valid JSON file` });
    }
  }
  addSessions(items);
}

function loadCodes(text) {
  const codes = text.match(/LM1:[A-Za-z0-9+/=]+/g) || [];
  if (!codes.length) state.messages.push({ kind: 'error', text: 'No LM1: codes found in the pasted text.' });
  const items = [];
  codes.forEach((code, i) => {
    try {
      items.push({ data: decodeCode(code), source: `pasted code ${i + 1}` });
    } catch {
      state.messages.push({ kind: 'error', text: `pasted code ${i + 1}: could not be read (cut off?)` });
    }
  });
  addSessions(items);
}

function loadDemo() {
  const hasReal = state.sessions.some((s) => !s.data.simulated);
  if (hasReal && !confirm('This clears the real data you loaded and loads SIMULATED data. Continue?')) return;
  state.sessions = [];
  metricsCache.clear();
  state.messages = [{ kind: 'note', text: 'Loaded 5 SIMULATED participants (a new random set each time).' }];
  addSessions(simulateSessions(5).sessions.map((data) => ({ data, source: 'simulated demo' })));
}

function clearAll() {
  state.sessions = [];
  state.messages = [];
  metricsCache.clear();
  render();
}

// ---------- Chart helpers ----------

Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", sans-serif';
Chart.defaults.font.size = 18;
Chart.defaults.color = '#666666';
Chart.defaults.plugins.legend.display = false; // HTML legends instead (bigger, clearer)

// Draws each bar's value above it (spec: percentages shown on bars).
const barValueLabels = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts.format) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.fillStyle = '#191919';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    chart.data.datasets.forEach((ds, i) => {
      chart.getDatasetMeta(i).data.forEach((bar, j) => {
        if (ds.data[j] !== null && ds.data[j] !== undefined) ctx.fillText(opts.format(ds.data[j]), bar.x, bar.y - 6);
      });
    });
    ctx.restore();
  },
};

// Gray dashed reference line across each category (chance can differ per category).
const chanceLines = {
  id: 'chanceLines',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts.values) return;
    const { ctx, scales: { x, y } } = chart;
    const half = x.width / chart.data.labels.length / 2;
    ctx.save();
    ctx.setLineDash([10, 7]);
    ctx.strokeStyle = COLORS.chance;
    ctx.lineWidth = 3;
    opts.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const cx = x.getPixelForValue(i);
      const py = y.getPixelForValue(v);
      ctx.beginPath();
      ctx.moveTo(cx - half + 8, py);
      ctx.lineTo(cx + half - 8, py);
      ctx.stroke();
    });
    ctx.restore();
  },
};

// Writes each colored line's name at its last point (direct labels), nudged apart.
const lineEndLabels = {
  id: 'lineEndLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const tags = [];
    chart.data.datasets.forEach((ds, i) => {
      const pts = chart.getDatasetMeta(i).data;
      if (!ds.endLabel || !pts.length) return;
      const last = pts[pts.length - 1];
      tags.push({ text: ds.label, x: last.x + 10, y: last.y, color: ds.borderColor });
    });
    tags.sort((a, b) => a.y - b.y);
    for (let i = 1; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, tags[i - 1].y + 22);
    ctx.save();
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    tags.forEach((t) => { ctx.fillStyle = '#191919'; ctx.fillText(t.text, t.x, t.y); });
    ctx.restore();
  },
};

Chart.register(barValueLabels, chanceLines, lineEndLabels);

function legendHtml(items) {
  return `<div class="legend">${items.map(([name, color, dashed]) =>
    `<span><i class="swatch${dashed ? ' dashed' : ''}" style="${dashed ? '' : `background:${color}`}"></i>${esc(name)}</span>`).join('')}</div>`;
}

// Grouped bar chart. `percent` formats values as %, else as 0.00.
function barChart(canvasId, { labels, series, chance, percent = true, max }) {
  const format = percent ? pct : (v) => num(v);
  const chart = new Chart(document.getElementById(canvasId), {
    type: 'bar',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        backgroundColor: s.color,
        borderRadius: { topLeft: 4, topRight: 4 },
        borderSkipped: 'bottom',
        categoryPercentage: 0.72,
        barPercentage: 0.94, // leaves a small gap between neighbouring bars
        maxBarThickness: 110,
      })),
    },
    options: {
      maintainAspectRatio: false,
      layout: { padding: { top: 34 } },
      animation: { duration: 400 },
      interaction: { mode: 'index', intersect: false },
      scales: {
        y: {
          beginAtZero: true, // spec: y-axes start at 0
          max,
          ticks: { callback: (v) => format(v) },
          grid: { color: '#e7e7e7' },
          border: { color: '#c2c2c2' },
        },
        x: { grid: { display: false }, border: { color: '#c2c2c2' } },
      },
      plugins: {
        barValueLabels: { format },
        chanceLines: { values: chance },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${format(c.raw)}` } },
      },
    },
  });
  charts.push(chart);
  return chart;
}

// Per-participant categories, plus "Group mean" when there is more than one.
function perParticipant(ms, pickers) {
  const labels = ms.map(label);
  const data = pickers.map((pick) => ms.map(pick));
  if (ms.length > 1) {
    labels.push('Group mean');
    data.forEach((values) => values.push(mean(values)));
  }
  return { labels, data };
}

// ---------- Rendering ----------

function render() {
  stopReplay();
  charts.forEach((c) => c.destroy());
  charts = [];

  const hasSim = state.sessions.some((s) => s.data.simulated);
  document.getElementById('sim-banner').hidden = !hasSim;
  document.body.classList.toggle('has-sim', hasSim);
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === state.view));
  document.getElementById('nav-count').textContent = `${included().length} participant(s) included`;

  (VIEWS[state.view] || VIEWS.data)();
}

// Common frame: headline, subhead, body, and the pilot-study note.
function frame(headline, subhead, body) {
  const n = included().length;
  const sim = state.sessions.some((s) => s.data.simulated) ? ' · SIMULATED data' : '';
  viewEl.innerHTML = `
    <h1 class="headline">${headline}</h1>
    ${subhead ? `<p class="subhead">${subhead}</p>` : ''}
    ${body}
    <p class="footnote">n = ${n} participant${n === 1 ? '' : 's'}, pilot study (a small first test: early evidence, not final proof)${sim}</p>`;
}

function needData() {
  if (included().length) return false;
  frame('No participants loaded yet', '', '<p class="empty">Go to <a href="#data">Load data</a> to add results files or codes.</p>');
  return true;
}

// ---------- Views ----------

const VIEWS = {
  data: viewData,
  prereg: viewPrereg,
  replay: viewReplay,
  predictability: viewPredictability,
  priming: viewPriming,
  overload: viewOverload,
  loss: viewLoss,
  verdict: viewVerdict,
};

function viewData() {
  const rows = state.sessions.map((s) => {
    const d = s.data;
    const tags = [
      d.simulated ? '<span class="tag sim">SIMULATED</span>' : '',
      d.test ? '<span class="tag test">test</span>' : '',
      !included().includes(s) ? '<span class="tag out">excluded</span>' : '',
    ].join(' ');
    return `<tr><td class="mono">${esc(d.participantId)}</td><td>${esc(d.device)}</td>
      <td>${d.order.map((t) => esc(ROUND_LABEL[t] || t)).join(' → ')}</td>
      <td>${s.complete ? 'complete' : 'incomplete'}</td><td>${tags}</td><td>${esc(s.source)}</td></tr>`;
  }).join('');

  frame('Load data', 'Results files or pasted codes stay in this browser tab only. Nothing is uploaded.', `
    <div class="drop" id="drop">
      <div>Drop <b>results-*.json</b> files here, or
        <label>choose files<input id="file-input" type="file" accept=".json,application/json" multiple hidden></label></div>
    </div>
    <div class="paste">
      <textarea id="codes" placeholder="Paste one or more LM1: codes (any amount of text around them is fine)"></textarea>
      <div class="controls">
        <button class="btn primary" id="load-codes" type="button">Load codes</button>
        <label><input type="checkbox" id="include-test" ${state.includeTest ? 'checked' : ''}> Include test sessions</label>
        <button class="btn" id="demo" type="button">Load simulated demo (5 participants)</button>
        <button class="btn" id="clear" type="button">Clear all data</button>
      </div>
    </div>
    <div class="messages">${state.messages.map((m) => `<p class="msg-${m.kind}">${esc(m.text)}</p>`).join('')}</div>
    ${rows ? `<table class="data"><tr><th>ID</th><th>Device</th><th>Round order</th><th>Status</th><th></th><th>Source</th></tr>${rows}</table>` : ''}`);

  const drop = document.getElementById('drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); loadFiles([...e.dataTransfer.files]); });
  document.getElementById('file-input').addEventListener('change', (e) => loadFiles([...e.target.files]));
  document.getElementById('load-codes').addEventListener('click', () => loadCodes(document.getElementById('codes').value));
  document.getElementById('include-test').addEventListener('change', (e) => { state.includeTest = e.target.checked; render(); });
  document.getElementById('demo').addEventListener('click', loadDemo);
  document.getElementById('clear').addEventListener('click', clearAll);
}

// Plain-language versions of the hypotheses, for viewers who don't know the
// jargon. The exact locked wording stays in prereg.js and is shown in view 1.
const PLAIN = {
  H1: {
    title: 'Choices can be predicted',
    prediction: 'A computer model can guess each next choice better than random guessing.',
    why: 'If choices were random, no model could beat guessing.',
  },
  H2: {
    title: 'A fake tip changes choices',
    prediction: 'After a fake “hot machine” tip, people pick that machine (really the worst one) more often in their first 10 pulls.',
    why: 'If decisions were pure free judgment, a false message shouldn’t move them in a direction we can call ahead of time.',
  },
  H3: {
    title: 'Too many options hurts',
    prediction: 'People score worse with 9 machines to choose from than with 3.',
    why: 'Research says people handle about 7 options well (7 ± 2). Nine is past that limit.',
  },
  H4: {
    title: 'Losses push people to switch',
    prediction: 'People change machines more often right after a loss than right after a win.',
    why: 'Feelings like fear of losing are often called the “art” of deciding. Here they are measured.',
  },
};

const VERDICT_TEXT = {
  Supported: (n) => (n === 1 ? 'The prediction came true for this participant.' : 'The prediction came true for every participant.'),
  Mixed: () => 'The prediction came true for some participants, but not all.',
  'Not supported': (n) => (n === 1 ? 'The prediction did not come true for this participant.' : 'The prediction did not come true for any participant.'),
  'No data': () => 'No participants loaded.',
};
const ICON = { Supported: '✓', Mixed: '◐', 'Not supported': '✗', 'No data': '–' };

function verdictBadge(lab) {
  return `<span class="label ${lab.replace(' ', '-')}">${ICON[lab]} ${lab}</span>`;
}

// "We predicted / What happened / Verdict" strip, so every view says what it proves.
function resultStrip(id, ms) {
  const h = evaluateHypotheses(ms).find((x) => x.id === id);
  const n = ms.length;
  return `
    <div class="result-strip">
      <div><span class="rs-k">We predicted (before anyone played)</span><p>${PLAIN[id].prediction}</p></div>
      <div><span class="rs-k">What happened</span><p><b>${h.inDirectionCount} of ${n}</b> participant${n === 1 ? '' : 's'} matched the prediction. ${VERDICT_TEXT[h.label](n)}</p></div>
      <div class="rs-verdict">${verdictBadge(h.label)}<p class="rs-why">${PLAIN[id].why}</p></div>
    </div>`;
}

function chartCard(id, title, howToRead) {
  return `<div class="chart-card"><h2>${title}</h2><p class="how">${howToRead}</p><div class="chart-box"><canvas id="${id}"></canvas></div></div>`;
}

// Per-participant numbers, folded away so they don't crowd the screen.
function numbersTable(headers, rows, note = '') {
  return `<details class="numbers"><summary>Show the numbers</summary>
    <table class="data"><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>
      ${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>
    ${note ? `<p class="how">${note}</p>` : ''}</details>`;
}

function viewPrereg() {
  const date = new Date(`${PREREG.date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const hash = PREREG.commitHash;
  frame(
    `Predictions locked on ${date}, before anyone played`,
    'Writing predictions down first, then testing them, is how science works. They were saved with a timestamp, so they couldn’t be changed afterwards to fit the results.',
    `<div class="hypotheses">${PREREG.hypotheses.map((h) => `
      <div class="hyp">
        <h2>${esc(h.id)} · ${PLAIN[h.id].title}</h2>
        <p>${PLAIN[h.id].prediction}</p>
        <p class="exact">Exact locked wording: “${esc(h.text)}”</p>
      </div>`).join('')}</div>
    <p class="proof">${hash
      ? `Proof: saved in git commit <span class="mono">${esc(hash.slice(0, 7))}</span> on ${date} (full ID <span class="mono">${esc(hash)}</span>).`
      : 'Commit ID not filled in yet (js/prereg.js).'}</p>`,
  );
}

function viewPredictability() {
  if (needData()) return;
  const ms = metrics();
  const model = group(ms, (m) => m.accuracy.overall);
  const chance = group(ms, (m) => m.chance.overall);
  const repeat = group(ms, (m) => m.repeatLast.overall);

  const overall = perParticipant(ms, [(m) => m.accuracy.overall, (m) => m.repeatLast.overall]);
  const types = ['control', 'primed', 'overload'];
  const byRound = types.map((t) => group(ms, (m) => m.accuracy.byRound[t]));
  const byRoundRepeat = types.map((t) => group(ms, (m) => m.repeatLast.byRound[t]));
  const byRoundChance = types.map((t) => group(ms, (m) => m.chance.byRound[t]));

  frame(
    `The model correctly guessed ${model > chance ? '' : 'only '}${pct(model)} of choices; random guessing gets ${pct(chance)}`,
    `The question: are choices random, or do they follow a pattern a computer can learn? The model learns only from each win and loss. A simple “same machine as last time” rule got ${pct(repeat)}.`,
    `${resultStrip('H1', ms)}
    ${legendHtml([['Computer model', COLORS.model], ['Simple rule: “same machine as last time”', COLORS.repeatLast], ['Random guessing', COLORS.chance, true]])}
    <div class="charts">
      ${chartCard('c1', 'Correct guesses for each participant', 'Bars above the dashed line beat random guessing.')}
      ${chartCard('c2', `Correct guesses in each round${ms.length > 1 ? ' (average)' : ''}`, 'Guessing is harder with 9 machines, so the dashed line drops from 33% to 11%.')}
    </div>
    ${numbersTable(
      ['Participant', 'Model', 'Model tuned to this person', '“Same as last time” rule', 'Random guessing', 'Model’s average confidence in the real choice'],
      ms.map((m) => [esc(label(m)), pct(m.accuracy.overall), pct(m.accuracyFitted.overall), pct(m.repeatLast.overall), pct(m.chance.overall), pct(m.meanPChoice.overall)]),
      'The model’s settings were fixed before any data. “Tuned to this person” is a secondary check that adjusts them to fit each participant.',
    )}`,
  );

  barChart('c1', {
    labels: overall.labels,
    series: [{ label: 'Computer model', data: overall.data[0], color: COLORS.model }, { label: '“Same as last time” rule', data: overall.data[1], color: COLORS.repeatLast }],
    chance: overall.labels.map(() => chance),
    max: 1,
  });
  barChart('c2', {
    labels: types.map((t) => ROUND_LABEL[t]),
    series: [{ label: 'Computer model', data: byRound, color: COLORS.model }, { label: '“Same as last time” rule', data: byRoundRepeat, color: COLORS.repeatLast }],
    chance: byRoundChance,
    max: 1,
  });
}

function viewPriming() {
  if (needData()) return;
  const ms = metrics();
  const w = state.primeWindow; // 'first10' (what was predicted) or 'all30'
  const span = w === 'first10' ? 'the first 10 pulls' : 'all 30 pulls';
  const primed = group(ms, (m) => m.prime[w].primed.share);
  const control = group(ms, (m) => m.prime[w].control.share);
  const data = perParticipant(ms, [(m) => m.prime[w].control.share, (m) => m.prime[w].primed.share]);

  const headline = primed > control
    ? `After a fake tip, the worst machine got ${pct(primed)} of ${span}, vs ${pct(control)} without the tip`
    : `The fake tip did not draw people to the worst machine: ${pct(primed)} of ${span} with it, vs ${pct(control)} without`;

  frame(headline,
    'The question: can one false message steer a decision? Both rounds had the same odds. The only difference was a made-up tip that the last player won big on the worst machine.',
    `${resultStrip('H2', ms)}
    <div class="controls"><span class="toggle">
        <button class="btn ${w === 'first10' ? 'on' : ''}" data-window="first10" type="button">First 10 pulls (what we predicted)</button>
        <button class="btn ${w === 'all30' ? 'on' : ''}" data-window="all30" type="button">All 30 pulls</button></span>
      ${legendHtml([['Round without the tip', COLORS.control], ['Round with the fake tip', COLORS.primed], ['Random picking (33%)', COLORS.chance, true]])}</div>
    <div class="charts single">
      ${chartCard('c1', `How often each participant picked the worst machine (${span})`, 'When the gold bar is taller than the teal bar, the fake tip pulled that person toward the worst machine.')}
    </div>
    ${numbersTable(
      ['Participant', 'Without the tip', 'With the fake tip', 'Change'],
      ms.map((m) => { const c = m.prime[w].control; const p = m.prime[w].primed; const d = Math.round((p.share - c.share) * 100);
        return [esc(label(m)), `${c.count} of ${c.of} pulls (${pct(c.share)})`, `${p.count} of ${p.of} pulls (${pct(p.share)})`, `${d >= 0 ? '+' : ''}${d} points`]; }),
    )}`);

  viewEl.querySelectorAll('[data-window]').forEach((b) => b.addEventListener('click', () => { state.primeWindow = b.dataset.window; render(); }));
  barChart('c1', {
    labels: data.labels,
    series: [{ label: 'Without the tip', data: data.data[0], color: COLORS.control }, { label: 'With the fake tip', data: data.data[1], color: COLORS.primed }],
    chance: data.labels.map(() => 1 / 3),
    max: 1,
  });
}

function viewOverload() {
  if (needData()) return;
  const ms = metrics();
  const effC = group(ms, (m) => m.efficiency.control);
  const effO = group(ms, (m) => m.efficiency.overload);
  const tried = group(ms, (m) => m.machinesTried);
  const eff = perParticipant(ms, [(m) => m.efficiency.control, (m) => m.efficiency.overload]);
  const best = perParticipant(ms, [(m) => m.bestShare.control, (m) => m.bestShare.overload]);

  const headline = effO < effC
    ? `With 9 machines, ${who(ms)} earned ${pct(effO)} of the best possible score, vs ${pct(effC)} with 3`
    : `With 9 machines, ${who(ms)} earned ${pct(effO)} of the best possible score, no worse than ${pct(effC)} with 3`;

  frame(headline,
    `The question: do too many options make decisions worse? In the 9-machine round, ${ms.length === 1 ? 'they' : 'people'} tried ${Number.isInteger(tried) ? tried : num(tried, 1)} of the 9 machines${ms.length > 1 ? ' on average' : ''}.`,
    `${resultStrip('H3', ms)}
    ${legendHtml([['3 machines', COLORS.control], ['9 machines', COLORS.overload]])}
    <div class="charts">
      ${chartCard('c1', 'Share of the best possible score', '100% = the expected score from always picking the best machine. A lower violet bar means more options led to a worse score.')}
      ${chartCard('c2', 'How often they used the best machine', 'Share of pulls on the machine that paid most (70% of the time).')}
    </div>
    ${numbersTable(
      ['Participant', 'Share of best score: 3 → 9 machines', 'Pulls on the best machine: 3 → 9', 'Machines tried (of 9)'],
      ms.map((m) => [esc(label(m)), `${pct(m.efficiency.control)} → ${pct(m.efficiency.overload)}`, `${pct(m.bestShare.control)} → ${pct(m.bestShare.overload)}`, m.machinesTried]),
      'Best possible score = 30 pulls × 10 points × 70% = 210 points. A lucky streak can push someone above 100%.',
    )}`);

  barChart('c1', { labels: eff.labels, series: [{ label: '3 machines', data: eff.data[0], color: COLORS.control }, { label: '9 machines', data: eff.data[1], color: COLORS.overload }] });
  barChart('c2', { labels: best.labels, series: [{ label: '3 machines', data: best.data[0], color: COLORS.control }, { label: '9 machines', data: best.data[1], color: COLORS.overload }], max: 1 });
}

function viewLoss() {
  if (needData()) return;
  const ms = metrics();
  const afterLoss = group(ms, (m) => m.shift.afterLoss);
  const afterWin = group(ms, (m) => m.shift.afterWin);
  const diff = group(ms, (m) => m.alphaDiff);
  const shift = perParticipant(ms, [(m) => m.shift.afterWin, (m) => m.shift.afterLoss]);
  const alphas = perParticipant(ms, [(m) => m.fitted.alphaGain, (m) => m.fitted.alphaLoss]);

  frame(
    `After a loss, ${who(ms)} switched machines ${pct(afterLoss)} of the time; after a win, only ${pct(afterWin)}`,
    `The question: do losses push people around more than wins do? The model, tuned to each person, says losses changed their opinion of a machine ${diff >= 0 ? 'more' : 'less'} than wins did.`,
    `${resultStrip('H4', ms)}
    ${legendHtml([['After a win / learning from wins', COLORS.win], ['After a loss / learning from losses', COLORS.loss]])}
    <div class="charts">
      ${chartCard('c1', 'How often they switched machines on the next pull', 'A taller red bar means a loss made that person more likely to switch.')}
      ${chartCard('c2', 'How much one result changed their opinion of a machine', 'Measured by the model tuned to each person (a secondary check). 0 = ignores the result; 1 = only remembers the last pull.')}
    </div>
    ${numbersTable(
      ['Participant', 'Switched after a win', 'Switched after a loss', 'Learning from wins', 'Learning from losses', 'Consistency'],
      ms.map((m) => [esc(label(m)), `${pct(m.shift.afterWin)} (of ${m.shift.nWin} wins)`, `${pct(m.shift.afterLoss)} (of ${m.shift.nLoss} losses)`,
        num(m.fitted.alphaGain), num(m.fitted.alphaLoss), num(m.fitted.beta, 1)]),
      'Learning from wins / losses are the model’s learning rates (α gain / α loss). Consistency (β) is how strictly someone sticks with the machine they rate highest.',
    )}`,
  );

  barChart('c1', { labels: shift.labels, series: [{ label: 'After a win', data: shift.data[0], color: COLORS.win }, { label: 'After a loss', data: shift.data[1], color: COLORS.loss }], max: 1 });
  barChart('c2', { labels: alphas.labels, series: [{ label: 'Learning from wins', data: alphas.data[0], color: COLORS.win }, { label: 'Learning from losses', data: alphas.data[1], color: COLORS.loss }], percent: false, max: 1 });
}

function viewVerdict() {
  if (needData()) return;
  const ms = metrics();
  const verdict = evaluateHypotheses(ms);
  const supported = verdict.filter((h) => h.label === 'Supported').length;
  const mixed = verdict.filter((h) => h.label === 'Mixed').length;

  // The numbers behind each result, one line per participant, in plain words.
  const RESULT = {
    H1: (m) => `model ${pct(m.accuracy.threeMachine)} vs guessing 33% (3 machines); ${pct(m.accuracy.byRound.overload)} vs 11% (9 machines)`,
    H2: (m) => `worst machine in first 10 pulls: ${pct(m.prime.first10.primed.share)} with tip vs ${pct(m.prime.first10.control.share)} without`,
    H3: (m) => `share of best score: ${pct(m.efficiency.overload)} with 9 machines vs ${pct(m.efficiency.control)} with 3`,
    H4: (m) => `switched ${pct(m.shift.afterLoss)} after a loss vs ${pct(m.shift.afterWin)} after a win`,
  };

  frame(
    `${supported} of 4 predictions supported${mixed ? `, ${mixed} mixed` : ''}`,
    'Supported = came true for every participant. Mixed = came true for some. Not supported = came true for none. The program works these out from the data; nothing is typed in by hand.',
    `<table class="data verdict"><tr><th>Prediction</th><th>What happened</th><th>Verdict</th></tr>
      ${verdict.map((h) => `<tr>
        <td class="pred"><b>${h.id} · ${PLAIN[h.id].title}</b><br>${PLAIN[h.id].prediction}</td>
        <td>${ms.map((m, i) => `${h.results[i].inDirection ? '✓' : '✗'} ${esc(label(m))}: ${RESULT[h.id](m)}`).join('<br>')}</td>
        <td>${verdictBadge(h.label)}</td></tr>`).join('')}
    </table>`,
  );
}

// ---------- Session replay ----------
//
// A frame is (step, phase). step = pulls fully revealed (0-30).
//   phase 'predict': the ring shows the model's prediction for pull step + 1.
//   phase 'result':  pull `step` is revealed as a hit or miss (ring still shown).
// Each pull takes two phases; at 1x a pull lasts 600 ms.

const PULL_MS = 600;

function viewReplay() {
  if (needData()) return;
  const sessions = included();
  const r = state.replay;
  if (!sessions.some((s) => s.data.participantId === r.pid)) { r.pid = sessions[0].data.participantId; r.step = 0; r.phase = 'predict'; }
  const session = sessions.find((s) => s.data.participantId === r.pid).data;
  if (!session.order.includes(r.round)) r.round = session.order[0];
  const round = session.rounds.find((x) => x.type === r.round);
  const run = runModel(round, DEFAULT_PARAMS);
  const totalHits = run.reduce((s, x) => s + x.hit, 0);
  const n = round.machines.length;

  // Line colors: the 3 most-pulled machines get the ramp (by payout), others faint.
  const pulls = round.machines.map((m) => round.trials.filter((t) => t.choice === m.id).length);
  const top3 = pulls.map((c, i) => [c, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, i]) => i).sort((a, b) => b - a);
  const lineColor = round.machines.map((_, i) => (top3.includes(i) ? LINE_RAMP[top3.indexOf(i)] : LINE_OTHER));
  const onScreen = round.machines.map((m, i) => ({ ...m, i })).sort((a, b) => a.position - b.position);
  const m = metrics().find((x) => x.participantId === r.pid);

  frame(
    `The model correctly guessed ${pct(totalHits / run.length)} of ${esc(label(m))}'s choices this round; random guessing gets ${pct(1 / n)}`,
    'The model only knows what the participant saw: which machine they picked and whether it paid. Before each pull it guesses (blue ring). Then the real choice appears: green if the guess was right, red if not.',
    `<div class="controls">
      <select id="r-pid">${sessions.map((s) => `<option value="${esc(s.data.participantId)}" ${s.data.participantId === r.pid ? 'selected' : ''}>${esc(label(metrics().find((x) => x.participantId === s.data.participantId)))}</option>`).join('')}</select>
      <select id="r-round">${session.order.map((t, i) => `<option value="${t}" ${t === r.round ? 'selected' : ''}>Round ${i + 1} (${ROUND_LABEL[t]})</option>`).join('')}</select>
      <button class="btn primary" id="r-play" type="button">Play</button>
      <button class="btn" id="r-step" type="button">Step</button>
      <button class="btn" id="r-reset" type="button">Restart</button>
      <span class="toggle">${[0.5, 1, 2].map((s) => `<button class="btn ${s === r.speed ? 'on' : ''}" data-speed="${s}" type="button">${s}×</button>`).join('')}</span>
    </div>
    <div class="replay">
      <div>
        <div class="r-machines count-${n}">${onScreen.map((mc) => `
          <div class="r-machine" data-i="${mc.i}">
            <span class="r-name"><i class="swatch" style="background:${lineColor[mc.i]}"></i>${esc(mc.name)}</span>
            <span class="r-p">pays ${Math.round(mc.p * 100)}%</span>
            <span class="r-out"></span>
          </div>`).join('')}</div>
        <div class="r-status" id="r-status"></div>
        <div class="r-key"><span class="ring-key"></span>The model’s guess. When it can’t decide between machines, they all get a ring.</div>
      </div>
      <div class="chart-card"><h2>How good the model thinks each machine is</h2><p class="how">Each line goes up after a win and down after a loss. The model guesses the machine with the highest line.</p><div class="chart-box"><canvas id="r-chart"></canvas></div></div>
    </div>`,
  );

  // Q-value line chart: x = pulls done (0-30), one line per machine.
  const qAt = (k) => (k === 0 ? run[0].qBefore : run[k - 1].qAfter); // values after k pulls
  const chart = new Chart(document.getElementById('r-chart'), {
    type: 'line',
    data: {
      labels: Array.from({ length: run.length + 1 }, (_, k) => k),
      datasets: round.machines.map((mc, i) => ({
        label: mc.name,
        data: [],
        borderColor: lineColor[i],
        borderWidth: top3.includes(i) ? 3 : 1.5,
        pointRadius: 0,
        tension: 0,
        endLabel: top3.includes(i),
        order: top3.includes(i) ? 0 : 1,
      })),
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      layout: { padding: { right: 80 } },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { title: { display: true, text: 'Pulls so far' }, ticks: { maxRotation: 0, callback: (v) => (v % 5 === 0 ? v : '') }, grid: { display: false }, border: { color: '#c2c2c2' } },
        y: { min: 0, max: 1, title: { display: true, text: 'Model’s rating (0 = bad, 1 = good)' }, grid: { color: '#e7e7e7' }, border: { color: '#c2c2c2' } },
      },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${num(c.raw)}` } } },
    },
  });
  charts.push(chart);

  const cards = [...viewEl.querySelectorAll('.r-machine')];
  const status = document.getElementById('r-status');
  const playBtn = document.getElementById('r-play');

  function draw() {
    const { step, phase } = r;
    const current = phase === 'predict' ? run[step] : run[step - 1]; // trial being shown (may be undefined at the end)
    cards.forEach((card) => {
      const i = Number(card.dataset.i);
      const showing = phase === 'result' && current && current.choice === i;
      card.classList.toggle('predicted', Boolean(current) && current.predicted.includes(i));
      card.classList.toggle('hit', showing && current.hit > 0);
      card.classList.toggle('miss', showing && current.hit === 0);
      card.querySelector('.r-out').textContent = showing ? `${current.reward ? 'Won' : 'Lost'} · guess ${current.hit > 0 ? '✓' : '✗'}` : '';
    });
    chart.data.datasets.forEach((ds, i) => { ds.data = Array.from({ length: step + 1 }, (_, k) => qAt(k)[i]); });
    chart.update('none');

    const hitsSoFar = run.slice(0, step).reduce((s, x) => s + x.hit, 0);
    const name = (i) => esc(round.machines[i].name);
    const predictedText = (t) => (t.predicted.length === n ? 'no favorite yet (all machines tied)' : t.predicted.map(name).join(' or '));
    let line1 = '';
    if (current && phase === 'predict') line1 = `Pull ${current.t} of ${run.length}: the model guesses <b>${predictedText(current)}</b>`;
    else if (current) {
      const k = current.predicted.length;
      const verdict = current.hit === 1 ? 'the model was right ✓'
        : current.hit > 0 ? `the model was partly right (it was torn between ${k} machines, so it gets 1/${k} credit)` : 'the model was wrong ✗';
      line1 = `Pull ${current.t}: they chose <b>${name(current.choice)}</b>, so ${verdict}`;
    }
    status.innerHTML = `${line1}<br>Model’s score so far: <b>${num(hitsSoFar, 1)}</b> correct out of ${step} (${step ? pct(hitsSoFar / step) : '–'})`;
  }

  // Moves forward one phase. Returns false at the end of the round.
  function advance() {
    if (r.phase === 'predict' && r.step < run.length) { r.step++; r.phase = 'result'; }
    else if (r.phase === 'result' && r.step < run.length) { r.phase = 'predict'; }
    else return false;
    draw();
    return true;
  }

  function tick() {
    if (!advance()) { pause(); return; }
    r.timer = setTimeout(tick, PULL_MS / 2 / r.speed);
  }
  function play() {
    if (r.step >= run.length && r.phase === 'result') { r.step = 0; r.phase = 'predict'; draw(); }
    r.playing = true;
    playBtn.textContent = 'Pause';
    r.timer = setTimeout(tick, PULL_MS / 2 / r.speed);
  }
  function pause() {
    stopReplay();
    playBtn.textContent = 'Play';
  }

  playBtn.addEventListener('click', () => (r.playing ? pause() : play()));
  document.getElementById('r-step').addEventListener('click', () => { pause(); advance(); });
  document.getElementById('r-reset').addEventListener('click', () => { pause(); r.step = 0; r.phase = 'predict'; draw(); });
  viewEl.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
    r.speed = Number(b.dataset.speed);
    viewEl.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  document.getElementById('r-pid').addEventListener('change', (e) => { r.pid = e.target.value; r.round = null; r.step = 0; r.phase = 'predict'; render(); });
  document.getElementById('r-round').addEventListener('change', (e) => { r.round = e.target.value; r.step = 0; r.phase = 'predict'; render(); });

  draw();
}

function stopReplay() {
  clearTimeout(state.replay.timer);
  state.replay.timer = null;
  state.replay.playing = false;
}

// ---------- Navigation ----------

// The view lives in the URL hash (#priming), so the browser's back button works.
function route() {
  const name = location.hash.slice(1);
  state.view = VIEWS[name] ? name : 'data';
  render();
}
window.addEventListener('hashchange', route);
route();
