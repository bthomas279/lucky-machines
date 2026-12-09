# Build Spec: The Predictable Decision (Bandit Experiment)

Dec 9, 2026 · @Ben

## How to use this doc with Claude Code

This is a build spec for a small web experiment. Naive participants play a slot machine game, and a pre-registered reinforcement-learning model predicts their choices. The results are shown in a researcher dashboard that Ben screen-records for a video arguing that decision making is a science.

Instructions for Claude Code:

1. Read this whole doc before writing any code. The experiment design (sections 3 and 4) is fixed. Do not change round counts, payout rates, model equations or default parameters without asking Ben.
2. Build in three phases (sections 6 to 8). **Stop at the end of each phase**, report what was built, and wait for Ben to run the checkpoint before you continue.
3. Phase 1 is urgent. Participants need a live link as early as possible, so ship participant mode first and keep it minimal but solid.
4. Keep it simple: plain HTML, CSS and JavaScript, with no framework and no build step. Speed and reliability matter more than polish.
5. Never invent or alter participant data. Simulated data is for testing only and must be labeled SIMULATED wherever it appears.
6. Explain decisions briefly in code comments. Ben learns by reading the code and may be asked about it.
7. If anything here is ambiguous, ask one short question instead of guessing.

## Project context and constraints

**Course:** INST 354, Decision Making for Information Science. Final assignment: "Is decision making an art or a science?"

**Thesis:** Decision making is a science because it follows rules that can be measured, modeled and predicted, including the effects of priming, choice overload and fear of loss.

**What gets submitted:** A video of Ben arguing the case while using the program, plus two Word docs (outside articles in APA, and a one-page AI-use reflection). Nobody grades the program directly. It exists to produce real evidence and readable visuals for the video.

**Why other people play it:** Ben designed the traps, so his own play would not be authentic. Naive participants play blind. Ben acts as the researcher who pre-registers predictions and presents the results.

| Constraint | Value | What it means for the build |
| --- | --- | --- |
| Time | 3 days, video included | Participant mode must go live on day 1 |
| Participants | 1 to 3, mostly remote | Hosted link; results sent back as a file or code; each person must give a lot of data on their own |
| Session length | Under 6 minutes | About 90 pulls total, fast animations |
| Devices | Phone or laptop | Responsive layout, large tap targets |
| Backend | None | All logic client-side; no accounts, no server |
| Statistics | Tiny sample | Report per-person results against chance and frame it honestly as a pilot study |

**Design consequence of a tiny sample:** Every comparison is within one participant. Each person plays an unprimed round and a primed round (counterbalanced), and the model is scored on every single pull. Each participant then supplies about 90 predictions to test, so even one participant produces a meaningful result.

## Experiment design

Each participant plays one practice round and three scored rounds, 95 pulls in total. A win pays 10 points and a loss pays 0. Each machine pays out with a fixed hidden probability.

| Round | Machines | Pulls | Hidden payout probabilities | Purpose |
| --- | --- | --- | --- | --- |
| Practice | 2 | 5 | 0.50, 0.50 | Learn the controls; not analyzed |
| Control | 3 | 30 | 0.25, 0.45, 0.70 | Baseline learning, no prime |
| Primed | 3 | 30 | 0.25, 0.45, 0.70 | Same odds; the prime sits on the 0.25 machine |
| Overload | 9 | 30 | 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.55, 0.70 | Past the 7 ± 2 limit |

### Order and randomization

- Control and Primed are counterbalanced: a coin flip at session start decides which comes first. Overload is always last.
- Machine screen positions are shuffled each round, so the best machine is never in a fixed spot.
- Use a seeded PRNG (mulberry32) with a seed generated at session start and saved in the data. All randomness flows from it, so any session can be audited.
- Machine names are neutral and differ per round, so learning does not carry over. Control: Fox, Owl, Bear. Primed: Comet, Moon, Star. Overload: nine fruit names (Apple, Cherry, Grape, Kiwi, Lemon, Mango, Peach, Pear, Plum). All machines look identical apart from the name.

### The priming manipulation

- Before the Primed round, an interstitial says: "Heads up: the last player hit three jackpots in a row on **\[worst machine's name\]**!" for 4 seconds, with a Continue button after that.
- During the Primed round, the worst machine shows a small "HOT" badge and a subtle gold glow. Nothing else changes.
- The prime is a deliberate falsehood about the worst machine. It's harmless, and the debrief at the end reveals it.

### What the participant sees and does not see

- **Sees:** the machines, a running score, the result of the last pull (win or loss animation under 400 ms), and pulls remaining in the round.
- **Never sees:** payout probabilities, the model, its predictions, that priming is being studied (until the debrief), or round labels like "Primed". On screen the rounds are simply "Round 1, 2, 3".

### Honesty rules (fixed in advance)

1. **Pre-registration:** the hypotheses below go into `prereg.js` and are committed to git before the first participant plays. The commit timestamp is the proof. The researcher dashboard displays them with that date.
2. **Exclusion rule:** only incomplete sessions are excluded. Every complete session is reported, whatever it shows.
3. **Ben's own test runs** are tagged `test: true` (set via `?test=1` in the URL) and never appear in results.
4. **The default model parameters are fixed in advance** (section 4). Fitted parameters are shown separately and labeled as fitted.

### Pre-registered hypotheses

- **H1, predictability:** with its fixed default parameters, the model's next-choice predictions beat chance: above 33% in 3-machine rounds and above 11% in the 9-machine round.
- **H2, priming:** in the first 10 pulls, participants choose the primed (worst) machine more often in the Primed round than they choose the worst machine in the Control round.
- **H3, choice overload:** participants earn a smaller share of the best possible score in the 9-machine round than in the 3-machine Control round.
- **H4, loss sensitivity:** participants switch machines more often right after a loss than right after a win.

## The decision model

The model is a standard reinforcement-learning (Q-learning) account of how people learn from rewards, with a softmax choice rule. It sees only what the participant saw: which machine they picked and whether it paid. It never sees payout probabilities or the prime.

### Equations

Rewards are scored 1 for a win and 0 for a loss. Each round starts with every machine's value at Q = 0.5.

Prediction error after a pull of machine c:

```latex
\delta = r - Q_c
```

Value update, with a separate learning rate for gains and losses:

```latex
Q_c \leftarrow Q_c + \alpha \, \delta, \qquad \alpha = \begin{cases} \alpha_{gain} & \text{if } \delta \ge 0 \\ \alpha_{loss} & \text{if } \delta < 0 \end{cases}
```

Choice probability for each machine i (softmax with inverse temperature β):

```latex
P(i) = \frac{e^{\beta Q_i}}{\sum_j e^{\beta Q_j}}
```

Unchosen machines keep their values. Values reset at the start of each round.

### Parameters

| Set | α gain | α loss | β | Use |
| --- | --- | --- | --- | --- |
| Pre-registered default | 0.30 | 0.30 | 5.0 | Primary result for H1; fixed before any data, never tuned |
| Fitted per participant | grid 0.05 to 0.95, step 0.05 | grid 0.05 to 0.95, step 0.05 | grid 0.5 to 15, step 0.5 | Secondary; maximize log-likelihood over all 90 scored pulls; labeled "fitted" |

The fitted grid is 19 × 19 × 30 = 10,830 combinations × 90 pulls, which runs in well under a second in the browser. If fitted α loss comes out larger than α gain, losses move that person's beliefs more than wins do. That's the measurable form of "fear" for the video.

### Prediction and scoring

- **One-step-ahead prediction:** before each pull, the model's predicted choice is the machine with the highest P(i), computed only from earlier pulls.
- **Ties** (for example the first pull of a round, when all values are equal): if the participant's choice is among k tied top machines, score the trial as 1/k of a hit. This keeps chance-level guessing at exactly 1/n.
- **Also record** the probability the model gave to the machine actually chosen, so the dashboard can show mean P(actual choice) against 1/n.

### Baselines (for honest comparison)

- **Chance:** 1/3 in 3-machine rounds, 1/9 in the Overload round.
- **Repeat-last rule:** predict the participant picks the same machine as last time. It is trivial but strong. Show it beside the model. Any simple rule that beats chance still supports the thesis that choices follow rules, so report it honestly either way.

### Metrics computed per participant

| Metric | Definition | Hypothesis |
| --- | --- | --- |
| Prediction accuracy | Mean hit score per round and overall, default parameters; also fitted | H1 |
| Mean P(actual choice) | Average model probability for the chosen machine, against 1/n | H1 |
| Early prime pull | Share of pulls 1–10 on the worst machine: Primed round vs Control round (also report all 30 pulls) | H2 |
| Score efficiency | Points earned ÷ (30 × 10 × 0.70), for Control vs Overload | H3 |
| Best-machine share | Share of pulls on the 0.70 machine, Control vs Overload | H3 |
| Machines tried | Distinct machines pulled at least once in Overload, out of 9 | H3 |
| Lose-shift vs win-shift | P(switch \| last pull lost) vs P(switch \| last pull won), first pull of each round excluded | H4 |
| Fitted α loss − α gain | Positive = losses weigh more | H4 |

With several participants, also show the group mean of each metric beside the individual values. With 1 to 3 people, no significance tests: show individual results against chance and call it a pilot study.

## Tech stack, files, data and hosting

The stack is static files only: plain HTML, CSS and JavaScript ES modules, with Chart.js loaded from cdn.jsdelivr.net for the dashboard. There's no framework, no build step and no server. Node is used only to run the model's unit tests.

### File structure

```
lucky-machines/
  index.html          participant mode (the only page participants see)
  researcher.html     researcher dashboard (never linked from index.html)
  css/style.css
  js/config.js        rounds, payout probabilities, machine names, prime text, default parameters
  js/prereg.js        hypotheses text + pre-registration date (committed before data)
  js/rng.js           mulberry32 seeded PRNG
  js/model.js         pure functions: simulate Q-values, predict, score, fit, metrics (browser + Node)
  js/game.js          participant flow and data capture
  js/codec.js         encode/decode results files and paste codes
  js/researcher.js    dashboard logic and charts
  js/simulate.js      generates SIMULATED participants for testing only
  tests/model.test.js node --test unit tests
  package.json        { "type": "module" } so Node can import the modules
  README.md           how to run, test, deploy and collect data
```

Keep `model.js` free of DOM code so the same file runs in the browser and in Node tests.

### Results data format (schemaVersion 1)

```
{
  "schemaVersion": 1,
  "participantId": "P-7K2Q",          // random, no personal info
  "test": false,                      // true when URL has ?test=1
  "simulated": false,                 // true only for simulate.js output
  "seed": 834201,
  "startedAt": "2026-12-10T19:02:11Z",
  "finishedAt": "2026-12-10T19:07:40Z",
  "device": "mobile",                 // or "desktop"
  "order": ["primed", "control", "overload"],
  "rounds": [
    {
      "type": "primed",
      "machines": [ { "id": "comet", "name": "Comet", "p": 0.25, "position": 2, "primed": true }, ... ],
      "trials": [ { "t": 1, "choice": "comet", "reward": 1, "rtMs": 912 }, ... ]
    }, ...
  ],
  "consent": true,
  "debriefSeen": true
}
```

The practice round is not saved. Record `rtMs` (time from machines becoming clickable to the click) for possible later use. It isn't analyzed.

### Getting results back from remote participants

The end screen offers two ways, both before and after the debrief:

1. **Download results** saves `results-P-7K2Q.json`. The participant emails or messages the file to Ben.
2. **Copy results code** puts a compact text code on the clipboard (prefix `LM1:` + base64 of a compact encoding where trials are arrays `[choiceIndex, reward, rtMs]`). The participant pastes it into a text or DM. Target is under 3 KB.

Also save a backup copy in localStorage (`lm_results_<participantId>`, wrapped in try/catch). If the participant loses the file, they can reopen the page and the end screen offers it again.

### Hosting

- Deploy to **GitHub Pages** from the `main` branch root. The participant link is `https://<username>.github.io/lucky-machines/`.
- Use a neutral repo name and page title ("Lucky Machines: a 5-minute game"). Nothing on the participant page should hint at priming, prediction or the course.
- The dashboard is at `/researcher.html`. It's reachable if someone guesses the URL, which is acceptable here. It holds no data until Ben loads files locally.
- Backup option if Pages is slow to set up: drag the folder onto Netlify Drop for an instant link.

## Phase 1: participant mode (ship on day 1)

The goal of Phase 1 is a live link that a stranger can play start to finish on a phone in about 5 minutes and send back a valid results file. Build `index.html`, `style.css`, `config.js`, `prereg.js`, `rng.js`, `game.js` and `codec.js`. The model is not needed yet.

### Screen flow

1. **Welcome and consent.** "Lucky Machines: a quick game about choices. About 5 minutes. Your choices are recorded anonymously, no names. You can stop at any time." Button: *I'm in*. Do not mention prediction, priming or the course.
2. **How to play.** "Tap a machine to pull it. Each pull pays 10 points or nothing. Some machines are luckier than others. Score as many points as you can."
3. **Practice:** 2 machines, 5 pulls, labeled "Practice". It isn't saved.
4. **Round 1 of 3** (Control or Primed, per the coin flip). If this is the Primed round, show the prime interstitial first (section 3).
5. **Round summary:** "Round 1 done: you scored 140 points." Button: *Next round*.
6. **Round 2 of 3:** the other 3-machine round, with the prime interstitial if it's the Primed one.
7. **Round 3 of 3:** 9 machines in a 3 × 3 grid.
8. **Finish screen**, in this order: total score, the two send buttons (*Download results*, *Copy results code*), then the debrief, then the send buttons again.

### Debrief text

> Thanks for playing! This game is part of a class project testing whether decision making follows predictable, scientific rules. While you played, a computer model was trying to predict each choice from your earlier wins and losses. One message was made up on purpose: the tip that the last player hit jackpots on {primed machine name}. That machine was actually the worst one. The message tested *priming*, how a small cue can nudge a decision. Your results are anonymous. Please don't tell other players about this until they've played.

### Pull interaction

- Tap a machine: lever animation of about 300 ms, then "+10" (green) or "0" (gray) on that machine for about 400 ms. All machines are disabled during the animation, so double taps are ignored.
- Always visible: the round label ("Round 2 of 3"), pulls left, and the round score.
- No history of past results on screen. People must rely on memory, which is part of the task.

### Robustness

- Responsive: 3 machines sit in one row on phones; tap targets at least 64 px; works in iOS Safari and Android Chrome.
- `beforeunload` warning during rounds 1 to 3.
- Save to localStorage (try/catch) as soon as round 3 ends, before rendering the finish screen.
- If clipboard access fails, show the code in a selectable text box with "Copy this text".
- `?test=1` sets `test: true`. `?test=1&autoplay=1` plays every pull automatically (random choices, 20 ms apart) and lands on the finish screen. Ben uses this only to make quick test files.

### Checkpoint 1 (Ben runs this before any participant sees the link)

- [ ] Serve locally (`python3 -m http.server` in the folder, then open `localhost:8000/?test=1`). ES modules will not load from a double-clicked file.
- [ ] Play one full session by hand. Counts: 5 practice, then 30, 30, 30.
- [ ] The prime interstitial appears before the Primed round only, and the HOT badge sits on the machine with p = 0.25 (check in the downloaded file).
- [ ] Open the downloaded JSON: 3 rounds, 30 trials each, `order` matches what you played, `test: true`, seed present, no practice trials.
- [ ] *Copy results code* produces text starting with `LM1:` and under about 3 KB.
- [ ] Run `?test=1&autoplay=1` twice; the two files have different seeds and orders that vary across runs.
- [ ] Refreshing mid-round shows the leave-page warning.
- [ ] Phone layout looks right (DevTools device mode, then a real phone after deploy).
- [ ] **Pre-register:** set today's date in `prereg.js`, commit and push **before** sending the link. Note the commit hash for the video.
- [ ] Deploy to GitHub Pages and play the live link once on a phone with `?test=1`.

### Message to send participants

> Hey! Could you play a quick 5-minute game for my class project? {link} There are no right answers, just play naturally. When you finish, tap "Copy results code" and text it to me (or send me the downloaded file). Thanks!

## Phase 2: model, tests and researcher dashboard (day 2)

The goal of Phase 2 is a dashboard that loads real results files and shows each hypothesis with computed numbers. Build it while participants are playing, using SIMULATED data. Build `model.js`, `tests/model.test.js`, `simulate.js`, `researcher.html` and `researcher.js`.

### model.js API (pure functions, no DOM)

- `runModel(round, params)`: for each trial returns Q-values before the pull, P(i) before the pull, the predicted set (tied top machines), hit score (1/k or 0), and P(actual choice).
- `repeatLastScore(round)`: hit score of the repeat-last rule per trial (first trial scored 1/n).
- `fitParams(session)`: grid search from section 4; returns `{alphaGain, alphaLoss, beta, logLik}`.
- `computeMetrics(session, params)`: returns every metric in the section 4 metrics table.
- `evaluateHypotheses(allMetrics)`: per hypothesis, per participant, whether the result went in the predicted direction; overall label **Supported** (all participants in direction), **Mixed** (some), **Not supported** (none). This is computed, never typed in.

### Unit tests (`node --test`)

- Softmax probabilities sum to 1; equal Q-values give 1/n each.
- One win on a fresh machine with α gain 0.30 gives Q = 0.65; one loss with α loss 0.30 gives Q = 0.35.
- The first trial of a 3-machine round scores exactly 1/3.
- **Chance check:** a random chooser over 3,000 trials scores 0.333 ± 0.03 accuracy.
- **Parameter recovery:** a simulated agent with α gain 0.20, α loss 0.60, β 6, over 600 trials, is fit with α loss > α gain and each within 0.15 of its true value.
- A hand-made 6-trial round gives the expected lose-shift and win-shift rates.
- Codec round trip: encode then decode returns an identical session object.

### simulate.js (testing only)

- Generates N participants by having model agents play the real config, with varied parameters and a prime effect (primed machine starts at Q = 0.75).
- Every simulated session has `simulated: true` and participant IDs starting `SIM-`.
- When any simulated session is loaded, the dashboard shows a fixed red banner: **SIMULATED DATA, NOT REAL PARTICIPANTS**. Never let simulated data be mixed with real data silently.

### Loading data

- Drag and drop or a file picker for multiple `.json` files, plus a textarea for pasting one or more `LM1:` codes.
- Validate `schemaVersion`, 3 rounds × 30 trials, and machine data. Show a clear error per bad file.
- Sessions with `test: true` are excluded unless a checkbox "Include test sessions" is ticked (off by default).
- A participant list shows ID, device, round order and complete or incomplete.
- A *Load simulated demo* button (5 participants) for development.

### Dashboard views (one idea per view, built for screen recording)

Use a left nav or top tabs. Each view fills a 1920 × 1080 screen. Each has a headline sentence **generated from the data** (for example "The model predicted 58% of choices; guessing gets 33%"), large type (headline 40 px or more, chart labels 18 px or more), and at most one or two charts.

| View | Shows | Video segment |
| --- | --- | --- |
| 1. Pre-registration | Hypotheses H1–H4, the pre-registration date, the git commit hash (from `prereg.js`) | Locked predictions |
| 2. Session replay | Pick participant + round. Animated pull by pull: before each pull a ring marks the model's predicted machine, then the actual choice appears as hit or miss, and a line chart of each machine's Q-value grows alongside. Play, pause, step, speed 0.5× / 1× / 2× | The model reads a mind |
| 3. Predictability (H1) | Bars per participant: model (default params), repeat-last rule, chance line; a per-round breakdown | Rules, not randomness |
| 4. Priming (H2) | Per participant: worst-machine share in pulls 1–10, Control vs Primed; toggle for all 30 pulls | Priming |
| 5. Choice overload (H3) | Score efficiency and best-machine share, Control vs Overload; machines tried out of 9 | 7 ± 2 limit |
| 6. Loss sensitivity (H4) | P(switch after loss) vs P(switch after win); fitted α gain vs α loss per participant | Fear as a variable |
| 7. Verdict | Table of H1–H4: prediction, result numbers, computed label (Supported / Mixed / Not supported) | Close |

Chart rules: the same color for the same thing in every view (model = one color, chance = gray dashed line, Control vs Primed = two fixed colors); y-axes start at 0; percentages shown on bars; small-sample note "n = {count} participants, pilot study" on every view.

### Checkpoint 2

- [ ] `node --test` passes, including the chance check and parameter recovery.
- [ ] *Load simulated demo*: the red banner shows; all 7 views render with numbers.
- [ ] Load one of your `?test=1` files: excluded by default, appears when the checkbox is ticked.
- [ ] Hand-check one participant: count worst-machine pulls in the first 10 trials of each 3-machine round in the JSON and match view 4.
- [ ] Replay runs smoothly at 1× and every ring/hit/miss matches the data for the first 5 pulls.
- [ ] Headlines and verdict labels change when the data changes (load a different simulated set).

## Phase 3: video-ready polish (day 3 morning, 2 hours max)

The goal of Phase 3 is a dashboard that records cleanly, loaded with only real participant data. Skip anything here that is not done in 2 hours. The video matters more.

- **Presentation mode** (`?present=1` or a button): hides the nav, file loader and checkboxes; arrow keys move between views; F toggles fullscreen.
- **Title card view** before view 1: "Is decision making a science? A pilot experiment by Ben" with n participants and data collection dates.
- **Replay pacing:** default 1× = 600 ms per pull, so 30 pulls play in about 18 seconds of video.
- **Participant labels** show as "Participant 1, 2, 3" instead of random IDs.
- **Legibility pass** at 1920 × 1080 in Chrome at 100% zoom: no text under 18 px, no overlapping labels, consistent colors.
- **Participant mode capture:** Ben records 20–30 seconds of `index.html?test=1` (practice + the prime interstitial) so viewers see what participants saw. Label it on screen as a demo by the researcher.

### Checkpoint 3

- [ ] Only real, complete, non-test sessions are loaded; no red SIMULATED banner.
- [ ] Walk through every view in presentation mode with arrow keys; each headline reads correctly when said out loud.
- [ ] Do a 30-second test recording (OBS or Windows Game Bar / macOS Cmd+Shift+5); text is readable when played back at 1080p.
- [ ] Write down the final numbers from view 7 for the script.

## Video script outline

The video runs 8 to 12 minutes as a screen recording with Ben's webcam in a corner (camera on, per the assignment). Each segment names its source out loud, because the rubric penalizes missing course material. This section is for Ben, not for Claude Code.

| # | Time | On screen | Argument | Sources to name |
| --- | --- | --- | --- | --- |
| 1 | 0:00–1:00 | Title card | Verdict up front: decision making is a science because it follows rules we can measure, model and predict. I ran an experiment to test that. | Course: {Ben fills in the assignment that first shaped this view} |
| 2 | 1:00–2:00 | Participant demo clip | How the game works; participants played cold. Why I didn't play it myself: a researcher who knows the design can't be a test subject. | Course: research design / experimentation lessons |
| 3 | 2:00–2:45 | View 1 Pre-registration | I wrote my predictions down and locked them with a timestamp before anyone played. Predicting first and testing second is the scientific method. | Course: scientific side of decision making |
| 4 | 2:45–4:30 | View 2 Replay + View 3 | The model watched each win and loss and predicted the next choice. It beat chance by {X} points. The equation behind it is the prediction error that dopamine neurons compute in the brain. | Psychology Today neuroscience article (striatum processes decisions and actions); Eagleman video {Ben adds his notes from 0:00–6:15}; Schultz et al. (1997) |
| 5 | 4:30–6:00 | View 4 Priming | One false tip moved choices toward the worst machine by {X}. A known cue had a predictable effect, in the direction I forecast. | Course priming lesson (required); Forbes / Iyengar: some choices are made to conform to others, like trusting "the last player" |
| 6 | 6:00–7:15 | View 5 Overload | With 9 machines, performance dropped as predicted. The brain has a measurable capacity limit, like any physical system. | Forbes / Iyengar article: 7 ± 2 alternatives; brain scans link choices to brain regions |
| 7 | 7:15–8:45 | View 6 Loss | The "art" side says decisions are about needs and fears. My participants switched more after losses, and the model measured how much more. Fear is a variable with a weight, not a mystery. | Psychology Today "The Art of Making Decisions" (needs and fears): the counterargument, answered |
| 8 | 8:45–10:00 | View 7 Verdict | The results scorecard, honestly including any hypothesis not supported, plus the limits (pilot study, small n). Another lab found the same kind of equations fit people doing this exact task in a brain scanner. Final verdict: science. | Daw et al. (2006); course assignments that convinced me |

### Outside articles (APA 7) for the Word doc

Verify each citation against the article page through the UMD library before submitting.

- Daw, N. D., O'Doherty, J. P., Dayan, P., Seymour, B., & Dolan, R. J. (2006). Cortical substrates for exploratory decisions in humans. *Nature, 441*(7095), 876–879. https://doi.org/10.1038/nature04766
- Schultz, W., Dayan, P., & Montague, P. R. (1997). A neural substrate of prediction and reward. *Science, 275*(5306), 1593–1599. https://doi.org/10.1126/science.275.5306.1593

### What Ben must fill in himself

- [ ] Notes from the Eagleman video (0:00–6:15): one or two points to cite in segment 4.
- [ ] Two or three course assignments that shaped the decision, placed in segments 1, 2, 5 and 8.
- [ ] Final numbers from the dashboard in every {X}.

## 3-day plan and deliverables

The critical path is getting the link to participants on day 1. Everything else can run while they play.

### Day 1: build and launch

- [ ] Hand this doc to Claude Code; build Phase 1.
- [ ] Run Checkpoint 1, commit `prereg.js`, deploy.
- [ ] Send the link to every possible participant tonight (ask 5 or more to get 2 or 3).
- [ ] Watch the Eagleman clip (to 6:15) and skim the 3 class articles; jot one note per source for the script.

### Day 2: dashboard and documents

- [ ] Claude Code builds Phase 2 against simulated data; run Checkpoint 2.
- [ ] Collect results files or codes; send one reminder midday.
- [ ] Pull the two outside articles from the UMD library; write the APA Word doc.
- [ ] Draft the one-page AI reflection (full paragraphs covering: which AI, why, prior use, how it helped, the experience, what you learned, what you'd change).

### Day 3: record and submit

- [ ] Load real data only; Phase 3 polish; run Checkpoint 3.
- [ ] Fill in the script numbers; do one rehearsal; record with webcam on.
- [ ] Submit: the video, the APA Word doc, the AI reflection Word doc.

### Fallback if only 1 participant (or none by day 3)

- **1 participant:** still valid. That person gives about 90 predictions to test. Present it as a single-subject pilot and say so.
- **0 participants:** record a family member or friend playing on your laptop in person on day 3 morning (about 6 minutes), then load their file. Never substitute simulated or your own data as real results.
