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
