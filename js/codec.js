// codec.js: turns a session into a results file or a short paste code, and back.
// No DOM code here, so the dashboard and the Node tests can use it too.
//
// Paste code = "LM1:" + base64 of a compact JSON array. To keep it short:
//   - field names are dropped (position in the array says what each value is)
//   - each trial is [choiceIndex, reward, rtMs]; choiceIndex points into that
//     round's machines array, and t is implied by the trial's order
//   - booleans become 1 / 0
// The layout below is version 1. If it ever changes, bump the prefix (LM2:).

const PREFIX = 'LM1:';

export function resultsFilename(session) {
  return `results-${session.participantId}.json`;
}

export function toJsonFile(session) {
  return JSON.stringify(session, null, 2);
}

export function encodeCode(session) {
  const compact = [
    session.schemaVersion,
    session.participantId,
    bit(session.test),
    bit(session.simulated),
    session.seed,
    session.startedAt,
    session.finishedAt,
    session.device,
    session.order,
    session.rounds.map((round) => {
      const ids = round.machines.map((m) => m.id);
      return [
        round.type,
        round.machines.map((m) => [m.id, m.name, m.p, m.position, bit(m.primed)]),
        round.trials.map((tr) => [ids.indexOf(tr.choice), tr.reward, tr.rtMs]),
      ];
    }),
    bit(session.consent),
    bit(session.debriefSeen),
  ];
  return PREFIX + toBase64(JSON.stringify(compact));
}

// Accepts the code with stray spaces or text around it (people paste messily).
export function decodeCode(text) {
  const start = text.indexOf(PREFIX);
  if (start === -1) throw new Error('Not a results code (it should start with LM1:)');
  const body = text.slice(start + PREFIX.length).trim().split(/\s/)[0];

  const [schemaVersion, participantId, test, simulated, seed, startedAt, finishedAt,
    device, order, rounds, consent, debriefSeen] = JSON.parse(fromBase64(body));

  return {
    schemaVersion,
    participantId,
    test: test === 1,
    simulated: simulated === 1,
    seed,
    startedAt,
    finishedAt,
    device,
    order,
    rounds: rounds.map(([type, machines, trials]) => {
      const full = machines.map(([id, name, p, position, primed]) => ({
        id, name, p, position, primed: primed === 1,
      }));
      return {
        type,
        machines: full,
        trials: trials.map(([ci, reward, rtMs], i) => ({
          t: i + 1, choice: full[ci].id, reward, rtMs,
        })),
      };
    }),
    consent: consent === 1,
    debriefSeen: debriefSeen === 1,
  };
}

// Checks a loaded session before the dashboard uses it.
// errors: problems that make the file unusable (it is rejected).
// complete: all 3 rounds have 30 trials and the session has a finish time.
// Incomplete sessions are listed but excluded from results (exclusion rule).
const EXPECTED = { control: 3, primed: 3, overload: 9 };
const PULLS_PER_ROUND = 30;

export function validateSession(s) {
  const errors = [];
  if (!s || typeof s !== 'object') return { errors: ['not a results object'], complete: false };
  if (s.schemaVersion !== 1) errors.push(`schemaVersion is ${s.schemaVersion}, expected 1`);
  if (typeof s.participantId !== 'string') errors.push('missing participantId');
  if (!Array.isArray(s.rounds)) return { errors: [...errors, 'missing rounds'], complete: false };

  const types = s.rounds.map((r) => r && r.type).sort().join(',');
  if (types !== 'control,overload,primed') errors.push(`rounds should be control, primed, overload (found: ${types || 'none'})`);

  for (const round of s.rounds) {
    const machines = round && round.machines;
    const want = EXPECTED[round && round.type];
    if (!want) continue;
    if (!Array.isArray(machines) || machines.length !== want) {
      errors.push(`${round.type} round should have ${want} machines`);
      continue;
    }
    if (machines.some((m) => typeof m.id !== 'string' || typeof m.p !== 'number')) {
      errors.push(`${round.type} round has a machine without an id or p`);
    }
    if (round.type === 'primed' && machines.filter((m) => m.primed).length !== 1) {
      errors.push('primed round should have exactly one primed machine');
    }
    const ids = new Set(machines.map((m) => m.id));
    if (!Array.isArray(round.trials) || round.trials.some((t) => !ids.has(t.choice) || (t.reward !== 0 && t.reward !== 1))) {
      errors.push(`${round.type} round has a trial with an unknown machine or a bad reward`);
    }
  }

  const complete = errors.length === 0 && Boolean(s.finishedAt)
    && s.rounds.every((r) => r.trials.length === PULLS_PER_ROUND);
  return { errors, complete };
}

function bit(value) {
  return value ? 1 : 0;
}

// btoa only handles single-byte characters, so go through UTF-8 bytes first.
// (Everything is plain ASCII today; this just keeps it safe.)
function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
