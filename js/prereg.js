// prereg.js: the pre-registered hypotheses (section 3 of the build spec).
// This file must be committed to git BEFORE the first participant plays.
// The commit timestamp is the proof that the predictions came first.
// Participants never load this file; the researcher dashboard displays it.

export const PREREG = {
  // Set to the day you commit this file (YYYY-MM-DD). It should match the commit date.
  date: '2026-12-09',

  // A commit can't contain its own hash. After the pre-registration commit,
  // paste its hash here in a LATER commit (`git log -1 --format=%H`).
  commitHash: '9b99171140834288521bd15ea63aca22c2b4b63b',

  hypotheses: [
    {
      id: 'H1',
      title: 'Predictability',
      text:
        "With its fixed default parameters, the model's next-choice predictions beat chance: " +
        'above 33% in 3-machine rounds and above 11% in the 9-machine round.',
    },
    {
      id: 'H2',
      title: 'Priming',
      text:
        'In the first 10 pulls, participants choose the primed (worst) machine more often in the ' +
        'Primed round than they choose the worst machine in the Control round.',
    },
    {
      id: 'H3',
      title: 'Choice overload',
      text:
        'Participants earn a smaller share of the best possible score in the 9-machine round ' +
        'than in the 3-machine Control round.',
    },
    {
      id: 'H4',
      title: 'Loss sensitivity',
      text: 'Participants switch machines more often right after a loss than right after a win.',
    },
  ],
};
