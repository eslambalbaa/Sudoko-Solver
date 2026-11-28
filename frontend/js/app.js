/**
 * Main UI controller connecting Mode 1 (Random Puzzle), Mode 2 (Custom Input),
 * live constraint validation, step-by-step AC-3 + Backtracking playback,
 * and SpongeBob companion reactions.
 */

import {
  checkHealth,
  generateRandomBoard,
  solveCustomBoard,
  validateCustomBoard,
} from "./api.js";
import { SudokuBoard } from "./board.js";
import {
  DEFAULT_FILL_CELLS,
  DEFAULT_SPEED_MS,
  LAB_SAMPLE_BOARD,
  MAX_SPEED_MS,
  MIN_SPEED_MS,
} from "./config.js";
import { SpongeBobMascot } from "./mascot.js";
import { resolveStepKind, TracePlayback } from "./playback.js";
import { countFilled, findConflicts, validateCellPlacement } from "./validator.js";

const dom = {
  mode1Btn: document.getElementById("mode1Btn"),
  mode2Btn: document.getElementById("mode2Btn"),

  mode1Controls: document.getElementById("mode1Controls"),
  fillCellsRange: document.getElementById("fillCellsRange"),
  fillCellsNumber: document.getElementById("fillCellsNumber"),
  difficultyBadge: document.getElementById("difficultyBadge"),
  generateBtn: document.getElementById("generateBtn"),
  mode1SolveBtn: document.getElementById("mode1SolveBtn"),

  mode2Controls: document.getElementById("mode2Controls"),
  clearBoardBtn: document.getElementById("clearBoardBtn"),
  randomCustomBtn: document.getElementById("randomCustomBtn"),
  sampleBoardBtn: document.getElementById("sampleBoardBtn"),
  editBoardBtn: document.getElementById("editBoardBtn"),
  mode2SolveBtn: document.getElementById("mode2SolveBtn"),

  feedbackBanner: document.getElementById("feedbackBanner"),
  feedbackMessage: document.getElementById("feedbackMessage"),

  colCoords: document.getElementById("colCoords"),
  rowCoords: document.getElementById("rowCoords"),
  boardFrame: document.getElementById("boardFrame"),
  sudokuGrid: document.getElementById("sudokuGrid"),
  arcOverlay: document.getElementById("arcOverlay"),
  arcArrowShadow: document.getElementById("arcArrowShadow"),
  arcArrowPath: document.getElementById("arcArrowPath"),
  arcSourceDot: document.getElementById("arcSourceDot"),
  customNumpad: document.getElementById("customNumpad"),

  playbackDeck: document.getElementById("playbackDeck"),
  stepCounter: document.getElementById("stepCounter"),
  arcActionText: document.getElementById("arcActionText"),
  stepStateBadge: document.getElementById("stepStateBadge"),
  stepScrubber: document.getElementById("stepScrubber"),
  resetBtn: document.getElementById("resetBtn"),
  prevStepBtn: document.getElementById("prevStepBtn"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  nextStepBtn: document.getElementById("nextStepBtn"),
  speedSlider: document.getElementById("speedSlider"),
  speedValueLabel: document.getElementById("speedValueLabel"),

  mascotBubble: document.getElementById("mascotBubble"),
  mascotViewport: document.getElementById("mascotViewport"),
  mascotLoader: document.getElementById("mascotLoader"),
  mascotLoaderText: document.getElementById("mascotLoaderText"),
  mascotFallback: document.getElementById("mascotFallback"),
  mascotFallbackText: document.getElementById("mascotFallbackText"),
  emoteBar: document.getElementById("emoteBar"),

  solverMethodBadge: document.getElementById("solverMethodBadge"),
  statGivens: document.getElementById("statGivens"),
  statAssigned: document.getElementById("statAssigned"),
  statEmpty: document.getElementById("statEmpty"),
  metricPrimaryLabel: document.getElementById("metricPrimaryLabel"),
  metricSolveLabel: document.getElementById("metricSolveLabel"),
  statPrimaryTime: document.getElementById("statPrimaryTime"),
  statAc3Time: document.getElementById("statAc3Time"),
  statRequestTime: document.getElementById("statRequestTime"),
  traceLogDisclosure: document.getElementById("traceLogDisclosure"),
  traceLogToggle: document.getElementById("traceLogToggle"),
  traceLogCount: document.getElementById("traceLogCount"),
  traceLogList: document.getElementById("traceLogList"),
};

const state = {
  mode: "random", // "random" | "custom"
  customEditing: false,
  customBoard: createEmptyBoard(),
  selectedCell: { r: 0, c: 0 },
  customConflictSet: new Set(),
  busy: false,
  traceLogButtons: [],
  activeTraceLogIdx: -1,
  cachedInitialGivensRef: null,
  cachedGivensCount: 0,
  cachedAssignedCount: -1,
  cachedEmptyCount: -1,
  lastRenderedTimingsRef: null,
  lastRenderedMode: null,
  lastRenderedSolvable: null,
  lastRenderedHybrid: null,
  lastPlaybackPhase: null,
  logScrollRafId: null,
  validationTimerId: null,
  validationAbortController: null,
  validationSeq: 0,
};

const board = new SudokuBoard({
  gridEl: dom.sudokuGrid,
  frameEl: dom.boardFrame,
  colCoordsEl: dom.colCoords,
  rowCoordsEl: dom.rowCoords,
  arcOverlayEl: dom.arcOverlay,
  arcArrowPathEl: dom.arcArrowPath,
  arcArrowShadowEl: dom.arcArrowShadow,
  arcSourceDotEl: dom.arcSourceDot,
});

const mascot = new SpongeBobMascot({
  viewportEl: dom.mascotViewport,
  loaderEl: dom.mascotLoader,
  loaderTextEl: dom.mascotLoaderText,
  fallbackEl: dom.mascotFallback,
  fallbackTextEl: dom.mascotFallbackText,
  bubbleEl: dom.mascotBubble,
  onCategoryChange: highlightActiveEmote,
});

const playback = new TracePlayback({
  onFrame: handleFrameRender,
  onPlayStateChange: handlePlayStateChange,
  onComplete: handleTraceComplete,
});

function createEmptyBoard() {
  return Array.from({ length: 9 }, () => Array(9).fill(0));
}

function formatMs(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return "-";
  }
  const num = Number(val);
  if (num < 10) return `${num.toFixed(2)} ms`;
  if (num < 100) return `${num.toFixed(1)} ms`;
  return `${Math.round(num)} ms`;
}

function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function highlightActiveEmote(category) {
  dom.emoteBar.querySelectorAll(".emote-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.emote === category);
  });
}

function setFeedback(tone, message) {
  dom.feedbackBanner.className = `status-strip is-${tone}`;
  dom.feedbackMessage.textContent = message;
}

function setOutcomeTag(text, tone = "neutral") {
  if (!text) {
    dom.stepStateBadge.classList.add("is-hidden");
    dom.stepStateBadge.textContent = "";
    return;
  }
  dom.stepStateBadge.classList.remove("is-hidden");
  dom.stepStateBadge.textContent = text;
  dom.stepStateBadge.dataset.tone = tone;
}

function setSolverMethodBadge(meta) {
  if (!dom.solverMethodBadge) return;
  if (!meta) {
    dom.solverMethodBadge.classList.add("is-hidden");
    dom.solverMethodBadge.textContent = "";
    return;
  }
  dom.solverMethodBadge.classList.remove("is-hidden");
  if (meta.used_backtracking) {
    const guesses = meta.stats?.backtrack_guesses || 0;
    const contradictions = meta.stats?.contradictions || 0;
    dom.solverMethodBadge.dataset.mode = "hybrid";
    dom.solverMethodBadge.textContent =
      contradictions > 0 ? `AC-3 + BT (${guesses}G / ${contradictions}C)` : `AC-3 + BT (${guesses}G)`;
    dom.solverMethodBadge.title = `AC-3 with Backtracking fallback: ${pluralize(
      guesses,
      "guess",
      "guesses"
    )}, ${pluralize(contradictions, "contradiction", "contradictions")}`;
  } else {
    dom.solverMethodBadge.dataset.mode = "ac3";
    dom.solverMethodBadge.textContent = "Pure AC-3";
    dom.solverMethodBadge.title = "Solved entirely by AC-3 without backtracking";
  }
}

function clearTimingMetrics(mode = state.mode) {
  dom.metricPrimaryLabel.textContent = mode === "random" ? "Generation" : "Validation";
  if (dom.metricSolveLabel) dom.metricSolveLabel.textContent = "AC-3 Solve";
  dom.statPrimaryTime.textContent = "-";
  dom.statAc3Time.textContent = "-";
  dom.statRequestTime.textContent = "-";
  setSolverMethodBadge(null);
}

function renderTimingMetrics(timings, mode, solvable = true, usedBacktracking = false) {
  dom.metricPrimaryLabel.textContent = mode === "random" ? "Generation" : "Validation";
  if (dom.metricSolveLabel) {
    dom.metricSolveLabel.textContent = solvable && usedBacktracking ? "AC-3 + BT" : "AC-3 Solve";
  }
  if (!timings) {
    clearTimingMetrics(mode);
    return;
  }
  const primaryVal = mode === "random" ? timings.generation_ms : timings.validation_ms;
  dom.statPrimaryTime.textContent = formatMs(primaryVal);
  dom.statAc3Time.textContent = solvable ? formatMs(timings.ac3_ms) : "-";
  dom.statRequestTime.textContent = formatMs(timings.request_ms);
}

function setBusy(isBusy) {
  state.busy = isBusy;
  dom.generateBtn.disabled = isBusy;
  dom.mode1SolveBtn.disabled = isBusy;
  dom.mode2SolveBtn.disabled = isBusy;
  dom.clearBoardBtn.disabled = isBusy;
  dom.randomCustomBtn.disabled = isBusy;
  dom.sampleBoardBtn.disabled = isBusy;
}

function updateDifficultyBadge(fillCells) {
  if (fillCells >= 46) {
    dom.difficultyBadge.textContent = "Easy";
  } else if (fillCells >= 36) {
    dom.difficultyBadge.textContent = "Intermediate";
  } else if (fillCells >= 26) {
    dom.difficultyBadge.textContent = "Hard";
  } else {
    dom.difficultyBadge.textContent = "Sparse";
  }
}

function updatePlaybackButtons() {
  const hasTrace = playback.hasTrace && !state.customEditing;
  const total = playback.totalSteps;
  const idx = playback.stepIdx;

  dom.stepScrubber.disabled = !hasTrace || total === 0;
  dom.stepScrubber.max = String(total);
  dom.stepScrubber.value = String(idx);

  dom.resetBtn.disabled = !hasTrace || idx === 0;
  dom.prevStepBtn.disabled = !hasTrace || idx <= 0;
  dom.nextStepBtn.disabled = !hasTrace || idx >= total;
  dom.playPauseBtn.disabled = !hasTrace;
}

function handlePlayStateChange(isPlaying) {
  dom.playPauseBtn.textContent = isPlaying ? "Pause" : "Play";
  if (isPlaying) {
    state.lastPlaybackPhase = null;
    mascot.reactSolving(playback.intervalMs);
    mascot.say("AC-3: Revising constraint arcs.");
  } else if (mascot.activeState === "solving" && playback.stepIdx < playback.totalSteps) {
    mascot.reactIdle();
    mascot.say("Playback paused.");
  }
}

function formatArcActionText(step, stepIdx, depth = 0) {
  const kind = resolveStepKind(step, stepIdx);
  if (kind === "initial") {
    return "Initial Domains: {1, ..., 9}";
  }
  const [r1, c1] = step.xi || [-1, -1];
  const [r2, c2] = step.xj || [-1, -1];

  if (kind === "backtrack_guess") {
    const val = step.board?.[r1]?.[c1] ?? 0;
    const depthSuffix = depth > 0 ? ` [d=${depth}]` : "";
    return `Backtrack Guess${depthSuffix}: (${r1},${c1}) = ${val}`;
  }
  if (kind === "contradiction") {
    return `Contradiction: Arc ((${r1},${c1}), (${r2},${c2})) emptied domain (-${step.removed})`;
  }
  const prefix = depth > 0 ? `[d=${depth}] ` : "";
  return `${prefix}Arc ((${r1},${c1}), (${r2},${c2})): removed ${step.removed}`;
}

function scrollLogItemLocally(listEl, itemEl) {
  if (!listEl || !itemEl) return;
  const listRect = listEl.getBoundingClientRect();
  const itemRect = itemEl.getBoundingClientRect();
  if (itemRect.top < listRect.top) {
    listEl.scrollTop -= listRect.top - itemRect.top;
  } else if (itemRect.bottom > listRect.bottom) {
    listEl.scrollTop += itemRect.bottom - listRect.bottom;
  }
}

function handleFrameRender(step, stepIdx, context) {
  const { totalSteps, initialGivens, activeGuesses, depth, meta, isPlaying } = context;
  const isFinal = stepIdx === totalSteps;
  const highlightStalled = isFinal && !meta.fully_solved;
  const kind = resolveStepKind(step, stepIdx);

  board.renderTraceStep(step, initialGivens, stepIdx, {
    highlightStalled,
    activeGuesses,
  });

  dom.stepCounter.textContent = `Step ${stepIdx} / ${totalSteps}`;
  dom.arcActionText.textContent = formatArcActionText(step, stepIdx, depth);

  if (kind === "initial") {
    setOutcomeTag(null);
  } else if (kind === "contradiction") {
    setOutcomeTag("Contradiction", "error");
  } else if (kind === "backtrack_guess") {
    const val = step.xi?.[0] >= 0 ? step.board[step.xi[0]][step.xi[1]] : "";
    setOutcomeTag(`BT Guess ${val}`, "bt");
  } else if (!meta.consistent && isFinal) {
    setOutcomeTag("Inconsistent", "error");
  } else if (step.assigned && step.xi?.[0] >= 0) {
    setOutcomeTag(`Assigned ${step.board[step.xi[0]][step.xi[1]]}`, "success");
  } else {
    setOutcomeTag(null);
  }

  // Update SpongeBob speech bubble on solver phase transitions during auto-playback
  if (isPlaying && !isFinal) {
    let phase = depth > 0 ? "mac" : "ac3";
    if (kind === "backtrack_guess") phase = "bt_guess";
    else if (kind === "contradiction") phase = "contradiction";

    if (phase !== state.lastPlaybackPhase) {
      state.lastPlaybackPhase = phase;
      if (phase === "bt_guess") {
        mascot.say(`AC-3 stalled — Backtracking guess at depth ${depth || 1}.`);
      } else if (phase === "contradiction") {
        mascot.say("Domain wipeout! Contradiction hit — backtracking.");
      } else if (phase === "mac") {
        mascot.say(`Propagating AC-3 inside branch (depth ${depth || 1}).`);
      } else {
        mascot.say("AC-3: Revising constraint arcs.");
      }
    }
  }

  if (state.cachedInitialGivensRef !== initialGivens) {
    state.cachedInitialGivensRef = initialGivens;
    state.cachedGivensCount = countFilled(initialGivens);
    dom.statGivens.textContent = String(state.cachedGivensCount);
  }
  const givensCount = state.cachedGivensCount;
  const currentFilled = countFilled(step.board);
  const assignedCount = Math.max(0, currentFilled - givensCount);
  if (state.cachedAssignedCount !== assignedCount) {
    state.cachedAssignedCount = assignedCount;
    dom.statAssigned.textContent = String(assignedCount);
  }
  const emptyCount = 81 - currentFilled;
  if (state.cachedEmptyCount !== emptyCount) {
    state.cachedEmptyCount = emptyCount;
    dom.statEmpty.textContent = String(emptyCount);
  }

  if (
    state.lastRenderedTimingsRef !== meta.timings ||
    state.lastRenderedMode !== state.mode ||
    state.lastRenderedSolvable !== meta.solvable ||
    state.lastRenderedHybrid !== meta.used_backtracking
  ) {
    state.lastRenderedTimingsRef = meta.timings;
    state.lastRenderedMode = state.mode;
    state.lastRenderedSolvable = meta.solvable;
    state.lastRenderedHybrid = meta.used_backtracking;
    renderTimingMetrics(meta.timings, state.mode, meta.solvable, meta.used_backtracking);
    setSolverMethodBadge(meta);
  }

  if (state.activeTraceLogIdx !== stepIdx) {
    if (state.activeTraceLogIdx >= 0 && state.traceLogButtons[state.activeTraceLogIdx]) {
      state.traceLogButtons[state.activeTraceLogIdx].classList.remove("is-active");
    }
    const activeBtn = state.traceLogButtons[stepIdx];
    if (activeBtn) {
      activeBtn.classList.add("is-active");
      if (dom.traceLogDisclosure?.classList.contains("is-open")) {
        if (state.logScrollRafId !== null) {
          window.cancelAnimationFrame(state.logScrollRafId);
        }
        state.logScrollRafId = window.requestAnimationFrame(() => {
          state.logScrollRafId = null;
          scrollLogItemLocally(dom.traceLogList, activeBtn);
        });
      }
    }
    state.activeTraceLogIdx = stepIdx;
  }

  updatePlaybackButtons();
}

function handleTraceComplete(meta) {
  if (meta.fully_solved) {
    if (meta.used_backtracking) {
      const guesses = meta.stats?.backtrack_guesses || 0;
      const contradictions = meta.stats?.contradictions || 0;
      setOutcomeTag("Solved (AC-3 + BT)", "success");
      setFeedback(
        "success",
        `AC-3 + Backtracking solved all 81 cells (${pluralize(
          guesses,
          "guess",
          "guesses"
        )}, ${pluralize(contradictions, "contradiction", "contradictions")}).`
      );
      mascot.reactVictory(true);
    } else {
      setOutcomeTag("Solved (AC-3)", "success");
      setFeedback("success", "Pure AC-3 solved all 81 cells without backtracking.");
      mascot.reactVictory(false);
    }
  } else if (!meta.consistent) {
    setOutcomeTag("Inconsistent", "error");
    setFeedback("error", "Solver detected an inconsistency: no valid solution exists.");
    mascot.reactUnsolvable();
  } else {
    setOutcomeTag("Stalled", "warn");
    setFeedback("warning", "Solver stopped with unassigned cells remaining.");
    mascot.reactStalled();
  }
}

function populateTraceLog() {
  dom.traceLogList.innerHTML = "";
  state.traceLogButtons = [];
  state.activeTraceLogIdx = -1;

  const trace = playback.trace || [];
  const totalSteps = Math.max(0, trace.length - 1);
  const btGuesses = playback.meta.stats.backtrack_guesses;
  dom.traceLogCount.textContent =
    btGuesses > 0
      ? `${pluralize(totalSteps, "step", "steps")} · ${btGuesses} BT`
      : pluralize(totalSteps, "step", "steps");

  const frag = document.createDocumentFragment();
  trace.forEach((step, idx) => {
    const kind = resolveStepKind(step, idx);
    const depth = playback.depthByStep[idx] || 0;
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "trace-log-item";
    if (kind === "backtrack_guess") btn.classList.add("is-bt-guess");
    else if (kind === "contradiction") btn.classList.add("is-contradiction");
    btn.dataset.stepIdx = String(idx);

    const label = document.createElement("span");
    label.textContent = idx === 0 ? "#0 Initial Domains" : `#${idx} ${formatArcActionText(step, idx, depth)}`;
    btn.appendChild(label);

    if (idx > 0) {
      if (kind === "backtrack_guess" && step.xi?.[0] >= 0) {
        const badge = document.createElement("span");
        badge.className = "trace-log-badge is-bt";
        badge.textContent = `BT=${step.board[step.xi[0]][step.xi[1]]}`;
        btn.appendChild(badge);
      } else if (kind === "contradiction") {
        const badge = document.createElement("span");
        badge.className = "trace-log-badge is-error";
        badge.textContent = "Ø";
        btn.appendChild(badge);
      } else if (step.assigned && step.xi?.[0] >= 0) {
        const badge = document.createElement("span");
        badge.className = "trace-log-badge";
        badge.textContent = `=${step.board[step.xi[0]][step.xi[1]]}`;
        btn.appendChild(badge);
      }
    }

    li.appendChild(btn);
    frag.appendChild(li);
    state.traceLogButtons.push(btn);
  });
  dom.traceLogList.appendChild(frag);
}

// --------------------------------------------------------------------------
// Mode 1: Auto-Generated Random Board Flow
// --------------------------------------------------------------------------

async function handleGenerateRandom() {
  if (state.busy) return;
  const fillCells = Math.max(1, Math.min(81, Number(dom.fillCellsNumber.value) || DEFAULT_FILL_CELLS));
  dom.fillCellsNumber.value = String(fillCells);
  dom.fillCellsRange.value = String(fillCells);
  updateDifficultyBadge(fillCells);

  setBusy(true);
  setFeedback("info", `Generating solvable puzzle (${fillCells} clues)...`);
  try {
    const result = await generateRandomBoard(fillCells);
    if (!Array.isArray(result.trace) || result.trace.length === 0) {
      throw new Error("Solver returned an empty trace.");
    }
    const initialBoard = result.trace[0].board.map((row) => [...row]);
    playback.load(result, initialBoard);
    populateTraceLog();
    if (state.traceLogButtons[0]) {
      state.traceLogButtons[0].classList.add("is-active");
      state.activeTraceLogIdx = 0;
    }

    const ac3Count = playback.meta.stats.ac3_revisions;
    const btGuesses = playback.meta.stats.backtrack_guesses;
    const contradictions = playback.meta.stats.contradictions;
    const summary = playback.meta.used_backtracking
      ? `${pluralize(ac3Count, "AC-3 step", "AC-3 steps")}, ${pluralize(
          btGuesses,
          "BT guess",
          "BT guesses"
        )}${contradictions > 0 ? `, ${pluralize(contradictions, "contradiction", "contradictions")}` : ""}`
      : `${pluralize(ac3Count, "AC-3 step", "AC-3 steps")}, pure AC-3`;

    setFeedback("info", `Puzzle generated (${fillCells} clues · ${summary}). Ready to solve.`);
    mascot.reactGenerate();
  } catch (err) {
    setFeedback("error", err.message);
    mascot.reactConflict(false);
  } finally {
    setBusy(false);
    updatePlaybackButtons();
  }
}

// --------------------------------------------------------------------------
// Mode 2: Custom User Input Flow
// --------------------------------------------------------------------------

function cancelPendingLiveValidation() {
  if (state.validationTimerId !== null) {
    window.clearTimeout(state.validationTimerId);
    state.validationTimerId = null;
  }
  if (state.validationAbortController) {
    state.validationAbortController.abort();
    state.validationAbortController = null;
  }
  state.validationSeq += 1;
}

function scheduleLiveValidation(r, c, digit, filledCount) {
  cancelPendingLiveValidation();
  const seq = state.validationSeq;
  const snapshot = state.customBoard.map((row) => [...row]);

  setFeedback(
    "info",
    digit === 0
      ? `Cell (${r},${c}) cleared. Checking solvability...`
      : `Cell (${r},${c}) = ${digit} is locally valid. Checking solvability...`
  );

  state.validationTimerId = window.setTimeout(async () => {
    state.validationTimerId = null;
    if (state.mode !== "custom" || !state.customEditing || seq !== state.validationSeq) {
      return;
    }

    const controller = new AbortController();
    state.validationAbortController = controller;

    try {
      const result = await validateCustomBoard(snapshot, { signal: controller.signal });
      if (state.mode !== "custom" || !state.customEditing || seq !== state.validationSeq) {
        return;
      }

      renderTimingMetrics(result.timings, "custom", false, false);
      dom.statAc3Time.textContent = "-";

      if (result.timed_out || result.solvable === null) {
        setFeedback(
          "info",
          digit === 0
            ? `Cell (${r},${c}) cleared; local constraints satisfied.`
            : `Cell (${r},${c}) = ${digit} satisfies row, column, and box constraints.`
        );
        return;
      }

      if (!result.solvable) {
        state.customConflictSet = new Set([`${r},${c}`]);
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
        board.triggerInvalidShake();

        setFeedback(
          "error",
          "Valid locally, but unsolvable: backtracking found no valid solution."
        );
        mascot.reactConflict(true);
        mascot.say("Locally valid, but this board has no valid solution.");
        return;
      }

      if (state.customConflictSet.size > 0) {
        state.customConflictSet = new Set();
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
      }

      if (filledCount === 81) {
        setFeedback("success", "Board complete. All 81 cells satisfy every Sudoku constraint.");
        mascot.reactVictory(false);
      } else {
        setFeedback(
          "success",
          digit === 0
            ? `Cell (${r},${c}) cleared; board remains solvable.`
            : `Cell (${r},${c}) = ${digit} is valid and board remains solvable.`
        );
        mascot.reactValidEdit();
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      setFeedback("warning", `Live solvability check unavailable: ${err.message}`);
    } finally {
      if (state.validationAbortController === controller) {
        state.validationAbortController = null;
      }
    }
  }, 120);
}

function enterCustomEditMode() {
  cancelPendingLiveValidation();
  state.customEditing = true;
  playback.clear();
  dom.customNumpad.classList.remove("is-hidden");
  dom.editBoardBtn.classList.add("is-hidden");
  dom.mode2SolveBtn.disabled = false;
  dom.traceLogList.innerHTML = "";
  dom.traceLogCount.textContent = "0 steps";
  state.traceLogButtons = [];
  state.activeTraceLogIdx = -1;
  state.cachedInitialGivensRef = null;
  state.cachedAssignedCount = -1;
  state.cachedEmptyCount = -1;
  state.lastRenderedTimingsRef = null;
  state.lastRenderedHybrid = null;

  dom.stepCounter.textContent = "Edit Mode";
  dom.arcActionText.textContent = "Select a cell and enter 1-9";
  setOutcomeTag(null);
  clearTimingMetrics("custom");

  refreshCustomBoardView(false);
}

function refreshCustomBoardView(triggerReaction = false, editedCell = null) {
  const conflicts = findConflicts(state.customBoard);
  state.customConflictSet = conflicts.conflictCells;
  board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);

  const filled = countFilled(state.customBoard);
  dom.statGivens.textContent = String(filled);
  dom.statAssigned.textContent = "0";
  dom.statEmpty.textContent = String(81 - filled);

  if (triggerReaction && editedCell) {
    const { r, c, digit } = editedCell;
    const placement = validateCellPlacement(state.customBoard, r, c);
    if (!placement.ok || !conflicts.isValid) {
      cancelPendingLiveValidation();
      setFeedback(
        "error",
        !placement.ok
          ? placement.summary
          : `Conflict detected: ${conflicts.messages.slice(0, 2).join("; ")}.`
      );
      mascot.reactConflict(true);
    } else if (filled === 0) {
      cancelPendingLiveValidation();
      setFeedback("info", "Board is empty. Enter digits 1-9 to begin.");
      mascot.reactValidEdit();
    } else {
      scheduleLiveValidation(r, c, digit, filled);
    }
  } else if (!conflicts.isValid) {
    setFeedback("error", `Conflict detected: ${conflicts.messages.slice(0, 2).join("; ")}.`);
  } else {
    setFeedback(
      "info",
      "Select a cell and enter 1-9 (0, Backspace, or Delete clears)."
    );
  }

  updatePlaybackButtons();
}

function setCustomDigit(digit) {
  if (state.mode !== "custom" || !state.customEditing || state.busy) return;
  const { r, c } = state.selectedCell;
  if (state.customBoard[r][c] === digit) return;
  state.customBoard[r][c] = digit;
  refreshCustomBoardView(true, { r, c, digit });
}

async function handleLoadRandomCustomBoard() {
  if (state.busy) return;
  cancelPendingLiveValidation();
  const fillCells = Math.max(1, Math.min(81, Number(dom.fillCellsNumber.value) || DEFAULT_FILL_CELLS));
  setBusy(true);
  setFeedback("info", `Generating solvable interactive puzzle (${fillCells} clues)...`);

  try {
    const result = await generateRandomBoard(fillCells);
    if (!Array.isArray(result.trace) || result.trace.length === 0) {
      throw new Error("Solver returned an empty trace.");
    }
    state.customBoard = result.trace[0].board.map((row) => [...row]);
    enterCustomEditMode();
    setFeedback(
      "info",
      `Loaded ${fillCells}-clue puzzle. Fill empty cells to test constraints and solvability.`
    );
    mascot.reactGenerate();
  } catch (err) {
    setFeedback("error", err.message);
    mascot.reactConflict(false);
  } finally {
    setBusy(false);
    updatePlaybackButtons();
  }
}

async function handleSolveCustom() {
  if (state.busy) return;

  if (!state.customEditing && playback.hasTrace) {
    playback.play();
    return;
  }

  cancelPendingLiveValidation();
  setBusy(true);
  setFeedback("info", "Validating board and running AC-3 (+ Backtracking if needed)...");

  try {
    const result = await solveCustomBoard(state.customBoard);

    if (!result.solvable) {
      const conflicts = findConflicts(state.customBoard);
      state.customConflictSet = conflicts.conflictCells;

      if (state.customConflictSet.size === 0) {
        for (let r = 0; r < 9; r += 1) {
          for (let c = 0; c < 9; c += 1) {
            if (state.customBoard[r][c] !== 0) {
              state.customConflictSet.add(`${r},${c}`);
            }
          }
        }
      }

      board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
      board.triggerInvalidShake();
      renderTimingMetrics(result.timings, "custom", false, false);
      setSolverMethodBadge(null);
      setOutcomeTag("Unsolvable", "error");
      setFeedback(
        "error",
        conflicts.isValid
          ? "Unsolvable board: backtracking search found no valid completion."
          : `Invalid board (${conflicts.messages[0]}). Correct the highlighted cells.`
      );
      mascot.reactUnsolvable();
      return;
    }

    state.customEditing = false;
    dom.customNumpad.classList.add("is-hidden");
    dom.editBoardBtn.classList.remove("is-hidden");

    const lockedGivens = state.customBoard.map((row) => [...row]);
    playback.load(result, lockedGivens);
    populateTraceLog();
    if (state.traceLogButtons[0]) {
      state.traceLogButtons[0].classList.add("is-active");
      state.activeTraceLogIdx = 0;
    }
    const methodLabel = playback.meta.used_backtracking ? "AC-3 + Backtracking" : "pure AC-3";
    setFeedback(
      "info",
      `Solvability confirmed (${formatMs(result.timings?.validation_ms)}). Running ${methodLabel}.`
    );
    playback.play();
  } catch (err) {
    setFeedback("error", err.message);
    mascot.reactConflict(false);
  } finally {
    setBusy(false);
    updatePlaybackButtons();
  }
}

// --------------------------------------------------------------------------
// Mode Switching & Event Bindings
// --------------------------------------------------------------------------

function switchMode(newMode) {
  if (state.mode === newMode || state.busy) return;
  cancelPendingLiveValidation();
  state.mode = newMode;
  playback.pause();

  const isRandom = newMode === "random";
  dom.mode1Btn.classList.toggle("is-active", isRandom);
  dom.mode1Btn.setAttribute("aria-selected", String(isRandom));
  dom.mode2Btn.classList.toggle("is-active", !isRandom);
  dom.mode2Btn.setAttribute("aria-selected", String(!isRandom));

  dom.mode1Controls.classList.toggle("is-hidden", !isRandom);
  dom.mode2Controls.classList.toggle("is-hidden", isRandom);

  if (isRandom) {
    state.customEditing = false;
    dom.customNumpad.classList.add("is-hidden");
    mascot.reactIdle();
    handleGenerateRandom();
  } else {
    enterCustomEditMode();
    mascot.reactIdle();
    mascot.say("Custom Input mode. Enter clues and press Solve.");
  }
}

function triggerManualStepMascot(step, stepIdx) {
  if (!step || stepIdx >= playback.totalSteps) return;
  const kind = resolveStepKind(step, stepIdx);
  mascot.reactManualStep(Boolean(step.assigned), kind);
}

function bindEvents() {
  dom.mode1Btn.addEventListener("click", () => switchMode("random"));
  dom.mode2Btn.addEventListener("click", () => switchMode("custom"));

  dom.fillCellsRange.addEventListener("input", () => {
    dom.fillCellsNumber.value = dom.fillCellsRange.value;
    updateDifficultyBadge(Number(dom.fillCellsRange.value));
  });

  dom.fillCellsNumber.addEventListener("input", () => {
    const raw = dom.fillCellsNumber.value.trim();
    if (!raw) return;
    const val = Math.max(1, Math.min(81, Number(raw) || DEFAULT_FILL_CELLS));
    dom.fillCellsRange.value = String(val);
    updateDifficultyBadge(val);
  });

  dom.generateBtn.addEventListener("click", handleGenerateRandom);
  dom.mode1SolveBtn.addEventListener("click", () => {
    if (!playback.hasTrace) {
      handleGenerateRandom();
    } else {
      playback.play();
    }
  });

  dom.clearBoardBtn.addEventListener("click", () => {
    state.customBoard = createEmptyBoard();
    enterCustomEditMode();
    mascot.reactReset();
    mascot.say("Board cleared.");
  });

  dom.randomCustomBtn.addEventListener("click", handleLoadRandomCustomBoard);

  dom.sampleBoardBtn.addEventListener("click", () => {
    state.customBoard = LAB_SAMPLE_BOARD.map((row) => [...row]);
    enterCustomEditMode();
    setFeedback(
      "info",
      "Sample board loaded. Press Solve to watch AC-3 with Backtracking fallback."
    );
    mascot.reactGenerate();
  });

  dom.editBoardBtn.addEventListener("click", () => {
    enterCustomEditMode();
    mascot.reactIdle();
  });

  dom.mode2SolveBtn.addEventListener("click", handleSolveCustom);

  board.onCellSelect = (r, c) => {
    if (state.mode !== "custom" || !state.customEditing) return;
    state.selectedCell = { r, c };
    board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
  };

  dom.customNumpad.querySelectorAll(".numpad-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setCustomDigit(Number(btn.dataset.digit));
    });
  });

  dom.playPauseBtn.addEventListener("click", () => playback.togglePlay());
  dom.nextStepBtn.addEventListener("click", () => {
    const nextIdx = playback.stepIdx + 1;
    const nextStep = playback.trace[nextIdx];
    playback.stepForward();
    triggerManualStepMascot(nextStep, nextIdx);
  });
  dom.prevStepBtn.addEventListener("click", () => {
    playback.stepBackward();
    mascot.reactManualStep(false, "ac3");
  });
  dom.resetBtn.addEventListener("click", () => {
    playback.reset();
    setFeedback("info", "Reset to Step 0 (Initial Domains: {1, ..., 9}).");
    mascot.reactReset();
    mascot.say("Reset to Step 0.");
  });
  dom.stepScrubber.addEventListener("input", () => {
    playback.goToStep(Number(dom.stepScrubber.value));
  });

  dom.speedSlider.addEventListener("input", () => {
    const ms = Math.max(MIN_SPEED_MS, Math.min(MAX_SPEED_MS, Number(dom.speedSlider.value) || DEFAULT_SPEED_MS));
    dom.speedValueLabel.textContent = `${ms} ms`;
    playback.setSpeedMs(ms);
    if (playback.isPlaying) {
      mascot.reactSolving(ms);
    }
  });

  dom.emoteBar.querySelectorAll(".emote-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      mascot.playEmoteCategory(btn.dataset.emote);
    });
  });

  if (dom.traceLogToggle && dom.traceLogDisclosure) {
    dom.traceLogToggle.addEventListener("click", () => {
      const nextOpen = !dom.traceLogDisclosure.classList.contains("is-open");
      dom.traceLogDisclosure.classList.toggle("is-open", nextOpen);
      dom.traceLogToggle.setAttribute("aria-expanded", String(nextOpen));
    });
  }

  dom.traceLogList.addEventListener("click", (e) => {
    const btn = e.target.closest(".trace-log-item");
    if (!btn || !dom.traceLogList.contains(btn)) return;
    const idx = Number(btn.dataset.stepIdx);
    if (!Number.isFinite(idx)) return;
    playback.goToStep(idx);
    triggerManualStepMascot(playback.trace[idx], idx);
  });

  window.addEventListener("keydown", (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "INPUT" && document.activeElement.type === "number") {
      return;
    }

    if (state.mode === "custom" && state.customEditing) {
      if (e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        setCustomDigit(Number(e.key));
        return;
      }
      if (e.key === "0" || e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        setCustomDigit(0);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        state.selectedCell.r = (state.selectedCell.r + 8) % 9;
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.selectedCell.r = (state.selectedCell.r + 1) % 9;
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.selectedCell.c = (state.selectedCell.c + 8) % 9;
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        state.selectedCell.c = (state.selectedCell.c + 1) % 9;
        board.renderEditableBoard(state.customBoard, state.selectedCell, state.customConflictSet);
        return;
      }
    } else if (playback.hasTrace) {
      if (e.key === " ") {
        e.preventDefault();
        playback.togglePlay();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const nextIdx = playback.stepIdx + 1;
        const nextStep = playback.trace[nextIdx];
        playback.stepForward();
        triggerManualStepMascot(nextStep, nextIdx);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        playback.stepBackward();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        playback.reset();
        mascot.reactReset();
      }
    }
  });
}

async function initApp() {
  bindEvents();
  if (
    dom.traceLogDisclosure &&
    dom.traceLogToggle &&
    window.matchMedia("(max-width: 1040px), (max-height: 639px)").matches
  ) {
    dom.traceLogDisclosure.classList.remove("is-open");
    dom.traceLogToggle.setAttribute("aria-expanded", "false");
  }
  dom.speedSlider.value = String(DEFAULT_SPEED_MS);
  dom.speedValueLabel.textContent = `${DEFAULT_SPEED_MS} ms`;
  dom.fillCellsRange.value = String(DEFAULT_FILL_CELLS);
  dom.fillCellsNumber.value = String(DEFAULT_FILL_CELLS);
  updateDifficultyBadge(DEFAULT_FILL_CELLS);
  clearTimingMetrics("random");

  mascot.init();

  try {
    await checkHealth();
    await handleGenerateRandom();
  } catch (err) {
    setFeedback("error", `Server connection error: ${err.message}`);
  }
}

initApp();
