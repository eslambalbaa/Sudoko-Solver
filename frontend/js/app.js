/**
 * Main UI controller connecting Mode 1 (Random Puzzle), Mode 2 (Custom Input),
 * live constraint validation, step-by-step AC-3 trace playback, and SpongeBob.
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
import { TracePlayback } from "./playback.js";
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

  statGivens: document.getElementById("statGivens"),
  statAssigned: document.getElementById("statAssigned"),
  statEmpty: document.getElementById("statEmpty"),
  metricPrimaryLabel: document.getElementById("metricPrimaryLabel"),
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

function clearTimingMetrics(mode = state.mode) {
  dom.metricPrimaryLabel.textContent = mode === "random" ? "Generation" : "Backtracking";
  dom.statPrimaryTime.textContent = "-";
  dom.statAc3Time.textContent = "-";
  dom.statRequestTime.textContent = "-";
}

function renderTimingMetrics(timings, mode, solvable = true) {
  dom.metricPrimaryLabel.textContent = mode === "random" ? "Generation" : "Backtracking";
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
    mascot.reactSolving(playback.intervalMs);
    mascot.say("AC-3: Revising constraint arcs.");
  } else if (mascot.activeState === "solving" && playback.stepIdx < playback.totalSteps) {
    mascot.reactIdle();
    mascot.say("Playback paused.");
  }
}

function formatArcActionText(step, stepIdx) {
  if (stepIdx === 0 || !step.xi || step.xi[0] < 0) {
    return "Initial Domains: {1, ..., 9}";
  }
  const [r1, c1] = step.xi;
  const [r2, c2] = step.xj;
  return `Arc ((${r1},${c1}), (${r2},${c2})): removed ${step.removed}`;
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
  const { totalSteps, initialGivens, meta } = context;
  const isFinal = stepIdx === totalSteps;
  const highlightStalled = isFinal && !meta.fully_solved;

  board.renderTraceStep(step, initialGivens, stepIdx, { highlightStalled });

  dom.stepCounter.textContent = `Step ${stepIdx} / ${totalSteps}`;
  dom.arcActionText.textContent = formatArcActionText(step, stepIdx);

  if (stepIdx === 0) {
    setOutcomeTag(null);
  } else if (!meta.consistent && isFinal) {
    setOutcomeTag("Inconsistent", "error");
  } else if (step.assigned) {
    setOutcomeTag(`Assigned ${step.board[step.xi[0]][step.xi[1]]}`, "success");
  } else {
    setOutcomeTag(null);
  }

  const givensCount = countFilled(initialGivens);
  const currentFilled = countFilled(step.board);
  dom.statGivens.textContent = String(givensCount);
  dom.statAssigned.textContent = String(Math.max(0, currentFilled - givensCount));
  dom.statEmpty.textContent = String(81 - currentFilled);
  renderTimingMetrics(meta.timings, state.mode, meta.solvable);

  const isLogOpen = dom.traceLogDisclosure?.classList.contains("is-open");
  for (let i = 0; i < state.traceLogButtons.length; i += 1) {
    const btn = state.traceLogButtons[i];
    const active = i === stepIdx;
    btn.classList.toggle("is-active", active);
    if (active && isLogOpen) {
      scrollLogItemLocally(dom.traceLogList, btn);
    }
  }

  updatePlaybackButtons();
}

function handleTraceComplete(meta) {
  if (meta.fully_solved) {
    setOutcomeTag("Solved", "success");
    setFeedback("success", "AC-3 solved all 81 cells.");
    mascot.reactVictory();
  } else {
    setOutcomeTag("Stalled", "warn");
    setFeedback(
      "warning",
      "AC-3 reached arc consistency but stalled on remaining multi-value domains (normal for hard or sparse puzzles under pure AC-3)."
    );
    mascot.reactStalled();
  }
}

function populateTraceLog(result) {
  dom.traceLogList.innerHTML = "";
  state.traceLogButtons = [];

  const trace = result.trace || [];
  const arcSteps = Math.max(0, trace.length - 1);
  dom.traceLogCount.textContent = `${arcSteps} ${arcSteps === 1 ? "step" : "steps"}`;

  trace.forEach((step, idx) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "trace-log-item";

    const label = document.createElement("span");
    label.textContent = idx === 0 ? "#0 Initial Domains" : `#${idx} ${formatArcActionText(step, idx)}`;
    btn.appendChild(label);

    if (idx > 0 && step.assigned) {
      const badge = document.createElement("span");
      badge.className = "trace-log-badge";
      badge.textContent = `=${step.board[step.xi[0]][step.xi[1]]}`;
      btn.appendChild(badge);
    }

    btn.addEventListener("click", () => {
      playback.goToStep(idx);
      mascot.reactManualStep(Boolean(step.assigned));
    });

    li.appendChild(btn);
    dom.traceLogList.appendChild(li);
    state.traceLogButtons.push(btn);
  });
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
    const initialBoard = result.trace[0].board.map((row) => [...row]);
    populateTraceLog(result);
    playback.load(result, initialBoard);
    const arcCount = Math.max(0, result.trace.length - 1);
    setFeedback(
      "info",
      `Puzzle generated (${fillCells} clues, ${arcCount} arc revisions). Ready to solve.`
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

  setFeedback("info", `Cell (${r},${c}) = ${digit} is locally valid. Checking solvability...`);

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

      renderTimingMetrics(result.timings, "custom", false);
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
        mascot.reactVictory();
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
  setFeedback("info", "Validating board with backtracking and running AC-3...");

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
      renderTimingMetrics(result.timings, "custom", false);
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
    populateTraceLog(result);
    playback.load(result, lockedGivens);
    setFeedback(
      "info",
      `Backtracking confirmed solvability (${formatMs(result.timings?.validation_ms)}). Running AC-3.`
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
      "Sample board loaded. Press Solve to inspect AC-3 domain reductions."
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
    const nextStep = playback.trace[playback.stepIdx + 1];
    playback.stepForward();
    if (nextStep) mascot.reactManualStep(Boolean(nextStep.assigned));
  });
  dom.prevStepBtn.addEventListener("click", () => {
    playback.stepBackward();
    mascot.reactManualStep(false);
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
        const nextStep = playback.trace[playback.stepIdx + 1];
        playback.stepForward();
        if (nextStep) mascot.reactManualStep(Boolean(nextStep.assigned));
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
