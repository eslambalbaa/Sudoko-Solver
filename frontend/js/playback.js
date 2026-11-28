/**
 * Trace playback state machine for stepping through AC-3 Revise(Xi, Xj)
 * and Backtracking fallback frames.
 */

import { DEFAULT_SPEED_MS, MAX_SPEED_MS, MIN_SPEED_MS } from "./config.js";

/**
 * Infer the step kind directly from a backend trace frame.
 * @param {object} step
 * @param {number} stepIdx
 * @returns {"initial" | "ac3" | "backtrack_guess" | "contradiction"}
 */
export function resolveStepKind(step, stepIdx) {
  if (stepIdx === 0 || !Array.isArray(step?.xi) || step.xi[0] < 0) return "initial";
  const hasXj = Array.isArray(step?.xj) && step.xj[0] >= 0;
  if (!hasXj) return "backtrack_guess";
  const [r, c] = step.xi;
  if (Array.isArray(step?.domains?.[r]?.[c]) && step.domains[r][c].length === 0) {
    return "contradiction";
  }
  return "ac3";
}

const KIND_NAMES = ["initial", "ac3", "backtrack_guess", "contradiction"];
const KIND_CODE = {
  initial: 0,
  ac3: 1,
  backtrack_guess: 2,
  contradiction: 3,
};

export class TracePlayback {
  /**
   * @param {object} callbacks
   * @param {(step: object, stepIdx: number, state: object) => void} callbacks.onFrame
   * @param {(isPlaying: boolean) => void} callbacks.onPlayStateChange
   * @param {(meta: object) => void} callbacks.onComplete
   */
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.trace = [];
    this.initialGivens = [];
    /** @type {Array<Set<number> | null>} */
    this.activeGuessesByStep = [];
    /** @type {Uint16Array} */
    this.depthByStep = new Uint16Array(0);
    /** @type {Uint8Array} */
    this.kindCodeByStep = new Uint8Array(0);
    this.meta = {
      solvable: false,
      consistent: true,
      fully_solved: false,
      used_backtracking: false,
      stats: {
        ac3_revisions: 0,
        backtrack_guesses: 0,
        contradictions: 0,
      },
      timings: {
        generation_ms: 0,
        validation_ms: 0,
        ac3_ms: 0,
        request_ms: 0,
      },
    };
    this.stepIdx = 0;
    this.isPlaying = false;
    this.intervalMs = DEFAULT_SPEED_MS;
    this.timerId = null;
  }

  /**
   * Load a backend response into the player and display Frame 0.
   * Deduplicates immutable active-guess sets across steps so large traces
   * (10k+ frames) load quickly with minimal GC overhead.
   * @param {object} result
   * @param {number[][]} initialGivens
   */
  load(result, initialGivens) {
    this.pause();
    this.trace = Array.isArray(result.trace) ? result.trace : [];
    this.initialGivens = initialGivens.map((row) => [...row]);

    const len = this.trace.length;
    this.activeGuessesByStep = new Array(len);
    this.depthByStep = new Uint16Array(len);
    this.kindCodeByStep = new Uint8Array(len);

    /** @type {Array<{idx: number, r: number, c: number, val: number}>} */
    const guessStack = [];
    /** @type {Set<number> | null} */
    let currentGuessSet = null;

    let countedAc3 = 0;
    let countedGuesses = 0;
    let countedContradictions = 0;

    for (let i = 0; i < len; i += 1) {
      const step = this.trace[i];
      const kind = resolveStepKind(step, i);
      this.kindCodeByStep[i] = KIND_CODE[kind];

      // Compact guessStack in-place if any earlier guess was reverted or replaced
      let writeIdx = 0;
      let stackChanged = false;
      const board = step.board;
      for (let g = 0; g < guessStack.length; g += 1) {
        const entry = guessStack[g];
        if (board?.[entry.r]?.[entry.c] === entry.val) {
          if (writeIdx !== g) guessStack[writeIdx] = entry;
          writeIdx += 1;
        } else {
          stackChanged = true;
        }
      }
      if (writeIdx !== guessStack.length) {
        guessStack.length = writeIdx;
      }

      if (kind === "ac3") {
        countedAc3 += 1;
      } else if (kind === "contradiction") {
        countedAc3 += 1;
        countedContradictions += 1;
      } else if (kind === "backtrack_guess" && Array.isArray(step.xi) && step.xi[0] >= 0) {
        countedGuesses += 1;
        const [r, c] = step.xi;
        const val = board?.[r]?.[c] ?? 0;
        if (val !== 0) {
          guessStack.push({ idx: r * 9 + c, r, c, val });
          stackChanged = true;
        }
      }

      if (stackChanged) {
        if (guessStack.length === 0) {
          currentGuessSet = null;
        } else {
          const nextSet = new Set();
          for (let g = 0; g < guessStack.length; g += 1) {
            nextSet.add(guessStack[g].idx);
          }
          currentGuessSet = nextSet;
        }
      }

      this.activeGuessesByStep[i] = currentGuessSet;
      this.depthByStep[i] = guessStack.length;
    }

    this.meta = {
      solvable: Boolean(result.solvable),
      consistent: Boolean(result.consistent),
      fully_solved: Boolean(result.fully_solved),
      used_backtracking: countedGuesses > 0,
      stats: {
        ac3_revisions: countedAc3,
        backtrack_guesses: countedGuesses,
        contradictions: countedContradictions,
      },
      timings: {
        generation_ms: Number(result.timings?.generation_ms || 0),
        validation_ms: Number(result.timings?.validation_ms || 0),
        ac3_ms: Number(result.timings?.ac3_ms || 0),
        request_ms: Number(result.timings?.request_ms || 0),
      },
    };
    this.stepIdx = 0;
    this.#emitFrame();
  }

  /** Fast O(1) lookup for a precomputed step kind. */
  getStepKind(idx) {
    if (idx < 0 || idx >= this.kindCodeByStep.length) return "initial";
    return KIND_NAMES[this.kindCodeByStep[idx]] || "ac3";
  }

  /** Clear current trace when entering Mode 2 editing. */
  clear() {
    this.pause();
    this.trace = [];
    this.initialGivens = [];
    this.activeGuessesByStep = [];
    this.depthByStep = new Uint16Array(0);
    this.kindCodeByStep = new Uint8Array(0);
    this.stepIdx = 0;
  }

  get totalSteps() {
    return Math.max(0, this.trace.length - 1);
  }

  get hasTrace() {
    return this.trace.length > 0;
  }

  /** Start or resume sequential playback on a timer. */
  play() {
    if (!this.hasTrace) return;

    // If there are no reduction steps beyond Frame 0 (e.g. already-solved board), notify immediately
    if (this.trace.length <= 1) {
      this.pause();
      this.callbacks.onComplete?.(this.meta);
      return;
    }

    if (this.stepIdx >= this.totalSteps) {
      this.stepIdx = 0;
      this.#emitFrame();
    }

    this.isPlaying = true;
    this.callbacks.onPlayStateChange?.(true);
    this.#scheduleNextTick();
  }

  /** Pause automatic playback without changing stepIdx. */
  pause() {
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.isPlaying) {
      this.isPlaying = false;
      this.callbacks.onPlayStateChange?.(false);
    } else {
      this.callbacks.onPlayStateChange?.(false);
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  /** Advance one single trace frame forward for manual inspection. */
  stepForward() {
    if (!this.hasTrace) return;
    this.pause();
    if (this.stepIdx < this.totalSteps) {
      this.stepIdx += 1;
      this.#emitFrame();
      if (this.stepIdx === this.totalSteps) {
        this.callbacks.onComplete?.(this.meta);
      }
    }
  }

  /** Step one trace frame backward. */
  stepBackward() {
    if (!this.hasTrace) return;
    this.pause();
    if (this.stepIdx > 0) {
      this.stepIdx -= 1;
      this.#emitFrame();
    }
  }

  /** Jump directly to a specific trace index (scrubber or trace log click). */
  goToStep(idx) {
    if (!this.hasTrace) return;
    this.pause();
    const clamped = Math.max(0, Math.min(this.totalSteps, Math.trunc(idx)));
    this.stepIdx = clamped;
    this.#emitFrame();
    if (this.stepIdx === this.totalSteps) {
      this.callbacks.onComplete?.(this.meta);
    }
  }

  /** Return stepIdx to 0 (initial puzzle state) without calling the backend. */
  reset() {
    if (!this.hasTrace) return;
    this.pause();
    this.stepIdx = 0;
    this.#emitFrame();
  }

  /**
   * Adjust playback delay (10ms..1000ms) live while playing or paused.
   * @param {number} ms
   */
  setSpeedMs(ms) {
    this.intervalMs = Math.max(MIN_SPEED_MS, Math.min(MAX_SPEED_MS, Number(ms) || DEFAULT_SPEED_MS));
    if (this.isPlaying) {
      if (this.timerId !== null) {
        window.clearTimeout(this.timerId);
        this.timerId = null;
      }
      this.#scheduleNextTick();
    }
  }

  #scheduleNextTick() {
    this.timerId = window.setTimeout(() => {
      this.timerId = null;
      if (!this.isPlaying) return;

      if (this.stepIdx < this.totalSteps) {
        this.stepIdx += 1;
        this.#emitFrame();
      }

      if (this.stepIdx >= this.totalSteps) {
        this.isPlaying = false;
        this.callbacks.onPlayStateChange?.(false);
        this.callbacks.onComplete?.(this.meta);
      } else {
        this.#scheduleNextTick();
      }
    }, this.intervalMs);
  }

  #emitFrame() {
    if (!this.hasTrace) return;
    this.callbacks.onFrame?.(this.trace[this.stepIdx], this.stepIdx, {
      totalSteps: this.totalSteps,
      initialGivens: this.initialGivens,
      activeGuesses: this.activeGuessesByStep[this.stepIdx] || null,
      depth: this.depthByStep[this.stepIdx] || 0,
      stepKind: this.getStepKind(this.stepIdx),
      meta: this.meta,
      isPlaying: this.isPlaying,
    });
  }
}
