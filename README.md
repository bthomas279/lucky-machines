# Lucky Machines

A small slot-machine game for a decision-making pilot study. Plain HTML, CSS and
JavaScript: no framework, no build step, no server. The full design is in
`Build-Spec-The-Predictable-Decision-(Bandit Experiment).md`.

## Run it locally

ES modules don't load from a double-clicked file, so serve the folder:

```
python -m http.server 8000        (Windows)
python3 -m http.server 8000       (Mac / Linux)
```

Then open <http://localhost:8000/?test=1>.

| URL | What it does |
| --- | --- |
| `/` | The real participant game |
| `/?test=1` | Your own test run: saved with `test: true`, never counted as a result |
| `/?test=1&autoplay=1` | Plays every pull automatically in ~4 seconds and lands on the finish screen |

## Pre-register (before anyone plays)

1. Set `date` in `js/prereg.js` to the day you commit.
2. Commit and push:
   ```
   git add -A
   git commit -m "Pre-register hypotheses"
   git push
   ```
3. Copy the hash: `git log -1 --format=%H`. Paste it into `commitHash` in
   `js/prereg.js` and commit again (a commit can't contain its own hash).

## Deploy to GitHub Pages

1. Create a **public** GitHub repo named `lucky-machines` and push `main` to it.
2. In the repo: Settings → Pages → Source: *Deploy from a branch* → `main`, folder `/ (root)`.
3. After a minute or two the game is live at `https://<username>.github.io/lucky-machines/`.
4. Play it once on a phone with `?test=1` added to the link.

The empty `.nojekyll` file tells GitHub Pages to serve the files exactly as they are.

**Backup:** drag this folder onto <https://app.netlify.com/drop> for an instant link.

## Collecting results

Participants finish on a screen with two buttons:

- **Download results** saves `results-P-XXXX.json`, which they email or message to you.
- **Copy results code** copies a text code starting with `LM1:` (about 1.8 KB), which they paste into a text or DM.

A backup copy also stays in their browser. If they lose it, reopening the link
shows the finish screen again.

## Researcher dashboard

Open <http://localhost:8000/researcher.html> (or `/researcher.html` on the live site).
Nothing is uploaded: loaded data stays in that browser tab, and a refresh clears it.

1. **Load data:** drop `results-*.json` files, or paste `LM1:` codes and press *Load codes*.
2. Test sessions (`?test=1`) are excluded unless *Include test sessions* is ticked.
3. Incomplete sessions are listed but never analysed (the pre-registered exclusion rule).
4. *Load simulated demo* is for development only: it shows a red
   **SIMULATED DATA** banner, and real and simulated data are never mixed.

## Tests

```
node --test
```

These check the model equations, the tie rule, the chance level, parameter
recovery, lose/win-shift counting and the codec round trip. They need Node 18+
and nothing else.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The participant page (the only page participants see) |
| `researcher.html` | Researcher dashboard (never linked from `index.html`) |
| `css/style.css` | Participant styles; phone first |
| `css/researcher.css` | Dashboard styles; built for 1920 × 1080 screen recording |
| `js/config.js` | Every fixed number: rounds, payout rates, names, prime text, model defaults |
| `js/prereg.js` | Pre-registered hypotheses, date and commit hash |
| `js/rng.js` | Seeded random numbers (mulberry32), so any session can be audited |
| `js/game.js` | Participant flow and data capture |
| `js/codec.js` | Results file and `LM1:` code encoding / decoding, plus validation |
| `js/model.js` | The Q-learning model, fitting, metrics and hypothesis labels (no DOM; also runs in Node) |
| `js/simulate.js` | SIMULATED participants, for testing only |
| `js/researcher.js` | Dashboard loading, views and charts |
| `tests/model.test.js` | Unit tests (`node --test`) |
