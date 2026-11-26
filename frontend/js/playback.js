/**
 * Trace playback state machine for stepping through AC-3 Revise(Xi, Xj) frames.
 */

import { DEFAULT_SPEED_MS, MAX_SPEED_MS, MIN_SPEED_MS } from "./config.js";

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
    this.meta = {
      solvable: false,
      consistent: true,
      fully_solved: false,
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
   * @param {object} result
   * @param {number[][]} initialGivens
   */
  load(result, initialGivens) {
    this.pause();
    this.trace = Array.isArray(result.trace) ? result.trace : [];
    this.initialGivens = initialGivens.map((row) => [...row]);
    this.meta = {
      solvable: Boolean(result.solvable),
      consistent: Boolean(result.consistent),
      fully_solved: Boolean(result.fully_solved),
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

  /** Clear current trace when entering Mode 2 editing. */
  clear() {
    this.pause();
    this.trace = [];
    this.initialGivens = [];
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

    // If there are no reduction steps beyond Frame 0 (e.g. empty/stalled board), notify immediately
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

  /** Jump directly to a specific trace index (scrubber or arc log click). */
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
      meta: this.meta,
      isPlaying: this.isPlaying,
    });
  }
}
