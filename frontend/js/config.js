/**
 * Central configuration constants, SpongeBob animation pools,
 * and Lab 2-B sample puzzles for the Sudoku AC-3 + Backtracking GUI.
 */

export const MODEL_URL = "assets/models/spongebob.glb";

export const DEFAULT_FILL_CELLS = 40;
export const DEFAULT_SPEED_MS = 120;
export const MIN_SPEED_MS = 10;
export const MAX_SPEED_MS = 1000;

/**
 * Exact 9x9 example puzzle from Assignment 2 - Part B (Lab 2-B.pdf, page 1).
 * Pure AC-3 reaches arc consistency with remaining multi-value cells, then
 * Backtracking + AC-3 completes all 81 cells.
 */
export const LAB_SAMPLE_BOARD = [
  [7, 9, 0, 0, 1, 3, 6, 0, 0],
  [4, 0, 0, 0, 7, 0, 3, 0, 0],
  [1, 0, 0, 2, 4, 0, 9, 7, 5],
  [5, 0, 0, 6, 0, 0, 2, 0, 7],
  [0, 7, 0, 0, 0, 1, 8, 0, 0],
  [8, 0, 6, 9, 2, 0, 5, 0, 0],
  [6, 0, 1, 0, 0, 2, 0, 5, 3],
  [3, 0, 0, 0, 0, 0, 4, 0, 9],
  [0, 2, 4, 0, 3, 5, 0, 0, 0],
];

/** Skeleton prefix used inside spongebob.glb animation clip names. */
export const ANIM_PREFIX = "spongebob_jjk_spongebob_skeleton|";

/**
 * Categorized short clip names available in spongebob.glb (33 total clips).
 * Any future GLB model change only needs updates in this dictionary.
 */
export const SPONGEBOB_ANIMS = {
  IDLE: [
    "Idle 1",
    "Idle 2",
    "Idle 3",
    "Idle 4",
    "Idle 5",
    "Idle 6",
    "Idle 7",
    "Idle 8",
    "Idle 9",
    "Idle 10",
  ],
  HIT: ["Hit 1", "Hit 2", "Hit 3", "Hit 4", "Hit 5"],
  DEATH: ["Death 1", "Death 2", "Death 3", "Death 4"],
  JUMP: ["Jump 1", "Jump 2", "Jump 3"],
  LANDING: ["Landing 1", "Landing 2", "Landing 3"],
  THROW: ["Throw 1", "Throw 2"],
  FEAR: ["Fear Idle", "Fear Walk", "Fear Run"],
  WALK: ["Walk"],
  RUN: ["Run"],
  VICTORY: ["Victory"],
};

/** Contextual Bikini Bottom dialogue lines for mascot interactions. */
export const MASCOT_LINES = {
  ready: [
    "Ready when you are.",
    "Hit Solve or step through the trace.",
  ],
  generated: [
    "Fresh puzzle loaded. Ready to revise arcs.",
    "Board is set with initial domains {1..9}.",
  ],
  solving: [
    "Revising constraint arcs.",
    "Narrowing domains across rows, columns, and boxes.",
  ],
  assigned: [
    "Down to one candidate. Cell assigned.",
    "Singleton found.",
  ],
  backtrackGuess: [
    "AC-3 stalled. Trying a backtracking guess.",
    "No singletons left. Branching on a candidate.",
  ],
  contradiction: [
    "Barnacles! Empty domain, backing up.",
    "Dead end reached. Trying another branch.",
  ],
  victory: [
    "Order up! Pure AC-3 solved all 81 cells.",
    "Every cell solved by AC-3 alone.",
  ],
  victoryHybrid: [
    "Order up! AC-3 + Backtracking solved all 81 cells.",
    "All 81 cells solved with AC-3 and backtracking.",
  ],
  stalled: [
    "Arc consistency reached with unassigned cells left.",
    "Solver stopped before all cells were assigned.",
  ],
  conflict: [
    "Barnacles. That digit conflicts with a neighbor.",
    "Duplicate digit in the same row, column, or 3x3 box.",
  ],
  unsolvable: [
    "No valid solution exists for this board.",
    "This board cannot be completed.",
  ],
  validUnsolvable: [
    "No duplicates yet, but this board has no valid solution.",
    "Locally valid, yet unsolvable.",
  ],
  poke: [
    "Hey, that tickles.",
    "Standing by, Captain.",
    "Ready for the next step.",
  ],
};
