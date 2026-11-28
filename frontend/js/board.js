/**
 * Renders the 9x9 Sudoku AC-3 + Backtracking board, mini 3x3 candidate domain grids,
 * Mode 2 interactive editing state, and the SVG directed arc arrow (Xi -> Xj).
 */

import { resolveStepKind } from "./playback.js";

export class SudokuBoard {
  /**
   * @param {object} elements
   * @param {HTMLElement} elements.gridEl
   * @param {HTMLElement} elements.frameEl
   * @param {HTMLElement} elements.colCoordsEl
   * @param {HTMLElement} elements.rowCoordsEl
   * @param {SVGElement} elements.arcOverlayEl
   * @param {SVGPathElement} elements.arcArrowPathEl
   * @param {SVGPathElement} elements.arcArrowShadowEl
   * @param {SVGCircleElement} elements.arcSourceDotEl
   */
  constructor(elements) {
    this.gridEl = elements.gridEl;
    this.frameEl = elements.frameEl;
    this.colCoordsEl = elements.colCoordsEl;
    this.rowCoordsEl = elements.rowCoordsEl;
    this.arcOverlayEl = elements.arcOverlayEl;
    this.arcArrowPathEl = elements.arcArrowPathEl;
    this.arcArrowShadowEl = elements.arcArrowShadowEl;
    this.arcSourceDotEl = elements.arcSourceDotEl;

    /** @type {Array<Array<object>>} */
    this.cells = [];
    this.onCellSelect = null;
    this.isEditableMode = null;
    this.hasVisibleArc = null;
    this.lastArcKey = "";
    this.shakeTimeoutId = null;

    this.#buildCoordinateHeaders();
    this.#buildGridCells();
  }

  /** Populate top (0..8) and left (0..8) axis coordinates matching backend indices. */
  #buildCoordinateHeaders() {
    this.colCoordsEl.innerHTML = "";
    this.rowCoordsEl.innerHTML = "";
    const colFrag = document.createDocumentFragment();
    const rowFrag = document.createDocumentFragment();
    for (let i = 0; i < 9; i += 1) {
      const colSpan = document.createElement("span");
      colSpan.textContent = String(i);
      colFrag.appendChild(colSpan);

      const rowSpan = document.createElement("span");
      rowSpan.textContent = String(i);
      rowFrag.appendChild(rowSpan);
    }
    this.colCoordsEl.appendChild(colFrag);
    this.rowCoordsEl.appendChild(rowFrag);
  }

  /** Create 81 reusable cell DOM nodes once so high-speed playback stays smooth. */
  #buildGridCells() {
    this.gridEl.innerHTML = "";
    this.cells = Array.from({ length: 9 }, () => Array(9).fill(null));
    const gridFrag = document.createDocumentFragment();

    for (let r = 0; r < 9; r += 1) {
      for (let c = 0; c < 9; c += 1) {
        const cellEl = document.createElement("div");
        cellEl.className = "cell";
        cellEl.dataset.row = String(r);
        cellEl.dataset.col = String(c);
        cellEl.setAttribute("role", "gridcell");
        cellEl.setAttribute("tabindex", "-1");
        cellEl.setAttribute("aria-label", `Row ${r} Column ${c}`);

        const digitEl = document.createElement("span");
        digitEl.className = "cell-digit is-hidden";

        const candGridEl = document.createElement("div");
        candGridEl.className = "cell-candidates is-hidden";
        const candSpans = [];
        for (let d = 1; d <= 9; d += 1) {
          const span = document.createElement("span");
          span.className = "cand is-absent";
          span.textContent = String(d);
          candGridEl.appendChild(span);
          candSpans.push(span);
        }

        const roleTagEl = document.createElement("span");
        roleTagEl.className = "cell-role-tag is-hidden";

        const removedTagEl = document.createElement("span");
        removedTagEl.className = "removed-pill-tag is-hidden";

        cellEl.append(digitEl, candGridEl, roleTagEl, removedTagEl);
        cellEl.addEventListener("click", () => {
          if (typeof this.onCellSelect === "function") {
            this.onCellSelect(r, c);
          }
        });

        gridFrag.appendChild(cellEl);
        this.cells[r][c] = {
          cellEl,
          digitEl,
          candGridEl,
          candSpans,
          roleTagEl,
          removedTagEl,
          cache: {
            className: "cell",
            isDigit: false,
            digitText: "",
            candVisible: false,
            domMask: -1,
            removedCand: -1,
            roleText: "",
            removedTagText: "",
            justAssigned: false,
            retriggerRaf: 0,
          },
        };
      }
    }
    this.gridEl.appendChild(gridFrag);
  }

  #setEditableClass(editable) {
    if (this.isEditableMode !== editable) {
      this.isEditableMode = editable;
      this.gridEl.classList.toggle("is-editable", editable);
    }
  }

  /**
   * Render a single solver trace snapshot onto the 9x9 board using per-cell
   * dirty checking so unchanged cells incur zero DOM mutations.
   * @param {object} step - Entry from backend trace[i]
   * @param {number[][]} initialGivens - Locked starting board (0 for empty)
   * @param {number} stepIdx - Index within trace
   * @param {object} [options]
   * @param {boolean} [options.highlightStalled] - Highlight unsettled cells on stalled end state
   * @param {Set<number> | null} [options.activeGuesses] - Currently active backtracking guess indices (r * 9 + c)
   * @param {string | null} [options.stepKind] - Optional precomputed step kind
   * @param {Set<string> | null} [options.conflictSet] - Optional red conflict coordinates ("r,c")
   */
  renderTraceStep(step, initialGivens, stepIdx, options = {}) {
    const {
      highlightStalled = false,
      activeGuesses = null,
      stepKind: precomputedKind = null,
      conflictSet = null,
    } = options;
    this.#setEditableClass(false);

    const stepKind = precomputedKind || resolveStepKind(step, stepIdx);
    const hasXi = stepIdx > 0 && Array.isArray(step.xi) && step.xi[0] >= 0;
    const hasArc = hasXi && Array.isArray(step.xj) && step.xj[0] >= 0;

    const xiR = hasXi ? step.xi[0] : -1;
    const xiC = hasXi ? step.xi[1] : -1;
    const xjR = hasArc ? step.xj[0] : -1;
    const xjC = hasArc ? step.xj[1] : -1;
    const removed = Number(step.removed || 0);
    const stepAssigned = Boolean(step.assigned);

    const isBacktrackGuessStep = stepKind === "backtrack_guess";
    const isContradictionStep = stepKind === "contradiction";
    const hasActiveGuesses = Boolean(activeGuesses && activeGuesses.size > 0);
    const hasConflicts = Boolean(conflictSet && conflictSet.size > 0);

    for (let r = 0; r < 9; r += 1) {
      const rowOffset = r * 9;
      const givenRow = initialGivens?.[r];
      const boardRow = step.board?.[r];
      const domRow = step.domains?.[r];
      const cellRow = this.cells[r];

      for (let c = 0; c < 9; c += 1) {
        const ref = cellRow[c];
        const cache = ref.cache;
        const givenVal = givenRow ? givenRow[c] : 0;
        const boardVal = boardRow ? boardRow[c] : 0;
        const domain = domRow ? domRow[c] : null;

        const isXi = hasXi && r === xiR && c === xiC;
        const isXj = hasArc && r === xjR && c === xjC;
        const isGiven = givenVal !== 0;
        const isWipedOut = isXi && isContradictionStep;
        const isAssigned = !isGiven && !isWipedOut && boardVal !== 0;
        const isBtAssigned = isAssigned && hasActiveGuesses && activeGuesses.has(rowOffset + c);
        const isJustAssigned = isXi && stepAssigned && isAssigned;

        let nextClass = "cell";
        if (isGiven) nextClass += " cell-given";
        if (isAssigned) nextClass += isBtAssigned ? " cell-bt-assigned" : " cell-assigned";
        if (isJustAssigned) nextClass += " cell-just-assigned";

        if (isXi) {
          if (isBacktrackGuessStep) {
            nextClass += " cell-bt-guess";
          } else if (isContradictionStep) {
            nextClass += " cell-conflict";
          } else {
            nextClass += " cell-xi";
          }
        }
        if (isXj) nextClass += " cell-xj";
        if (highlightStalled && !isGiven && !isAssigned) {
          nextClass += " cell-stalled";
        }
        if (hasConflicts && conflictSet.has(`${r},${c}`) && !nextClass.includes("cell-conflict")) {
          nextClass += " cell-conflict";
        }

        if (isJustAssigned && cache.justAssigned) {
          if (cache.retriggerRaf) window.cancelAnimationFrame(cache.retriggerRaf);
          ref.cellEl.className = nextClass.replace(" cell-just-assigned", "");
          cache.className = ref.cellEl.className;
          cache.retriggerRaf = window.requestAnimationFrame(() => {
            cache.retriggerRaf = 0;
            ref.cellEl.classList.add("cell-just-assigned");
            cache.className = ref.cellEl.className;
          });
        } else if (cache.className !== nextClass) {
          if (cache.retriggerRaf) {
            window.cancelAnimationFrame(cache.retriggerRaf);
            cache.retriggerRaf = 0;
          }
          ref.cellEl.className = nextClass;
          cache.className = nextClass;
        }
        cache.justAssigned = isJustAssigned;

        const showDigit = (isGiven || isAssigned) && !isWipedOut;
        if (showDigit) {
          const digitStr = String(isGiven ? givenVal : boardVal);
          if (!cache.isDigit) {
            ref.digitEl.classList.remove("is-hidden");
            cache.isDigit = true;
          }
          if (cache.digitText !== digitStr) {
            ref.digitEl.textContent = digitStr;
            cache.digitText = digitStr;
          }
          if (cache.candVisible) {
            ref.candGridEl.classList.add("is-hidden");
            cache.candVisible = false;
          }
        } else {
          if (cache.isDigit) {
            ref.digitEl.classList.add("is-hidden");
            cache.isDigit = false;
          }
          if (!cache.candVisible) {
            ref.candGridEl.classList.remove("is-hidden");
            cache.candVisible = true;
          }

          let domMask = 0;
          if (domain) {
            for (let k = 0; k < domain.length; k += 1) {
              const d = domain[k];
              if (d >= 1 && d <= 9) domMask |= 1 << d;
            }
          }
          const removedCand = isXi && removed >= 1 && removed <= 9 ? removed : 0;

          if (cache.domMask !== domMask || cache.removedCand !== removedCand) {
            for (let d = 1; d <= 9; d += 1) {
              const span = ref.candSpans[d - 1];
              const isRemovedHere = removedCand === d;
              const inDom = (domMask & (1 << d)) !== 0;
              span.classList.toggle("candidate-removed", isRemovedHere);
              span.classList.toggle("is-absent", !inDom && !isRemovedHere);
            }
            cache.domMask = domMask;
            cache.removedCand = removedCand;
          }
        }

        let roleText = "";
        if (isXi) {
          if (isBacktrackGuessStep) roleText = "BT";
          else if (isContradictionStep) roleText = "Ø";
          else roleText = "Xi";
        } else if (isXj) {
          roleText = "Xj";
        }
        if (cache.roleText !== roleText) {
          if (roleText) {
            ref.roleTagEl.textContent = roleText;
            ref.roleTagEl.classList.remove("is-hidden");
          } else {
            ref.roleTagEl.classList.add("is-hidden");
          }
          cache.roleText = roleText;
        }

        const removedTagText = isXi && removed > 0 ? `-${removed}` : "";
        if (cache.removedTagText !== removedTagText) {
          if (removedTagText) {
            ref.removedTagEl.textContent = removedTagText;
            ref.removedTagEl.classList.remove("is-hidden");
          } else {
            ref.removedTagEl.classList.add("is-hidden");
          }
          cache.removedTagText = removedTagText;
        }
      }
    }

    if (hasArc) {
      this.#drawArcArrow(xiR, xiC, xjR, xjC);
    } else {
      this.clearArcArrow();
    }
  }

  /**
   * Render Mode 2 interactive board for entering custom initial Sudoku clues.
   * @param {number[][]} board
   * @param {{r: number, c: number} | null} selectedCell
   * @param {Set<string>} conflictSet
   */
  renderEditableBoard(board, selectedCell, conflictSet) {
    this.#setEditableClass(true);
    this.clearArcArrow();

    const selR = selectedCell ? selectedCell.r : -1;
    const selC = selectedCell ? selectedCell.c : -1;
    const selBoxR = selR >= 0 ? Math.floor(selR / 3) : -1;
    const selBoxC = selC >= 0 ? Math.floor(selC / 3) : -1;

    for (let r = 0; r < 9; r += 1) {
      for (let c = 0; c < 9; c += 1) {
        const ref = this.cells[r][c];
        const cache = ref.cache;
        const val = board[r][c];
        const isSelected = r === selR && c === selC;
        const isPeer =
          selR >= 0 &&
          !isSelected &&
          (r === selR ||
            c === selC ||
            (Math.floor(r / 3) === selBoxR && Math.floor(c / 3) === selBoxC));
        const isConflict = conflictSet.has(`${r},${c}`);

        let nextClass = "cell";
        if (val !== 0) nextClass += " cell-given";
        if (isPeer) nextClass += " cell-peer";
        if (isSelected) nextClass += " cell-selected";
        if (isConflict) nextClass += " cell-conflict";

        if (cache.retriggerRaf) {
          window.cancelAnimationFrame(cache.retriggerRaf);
          cache.retriggerRaf = 0;
        }
        if (cache.className !== nextClass) {
          ref.cellEl.className = nextClass;
          cache.className = nextClass;
        }
        cache.justAssigned = false;

        if (cache.candVisible) {
          ref.candGridEl.classList.add("is-hidden");
          cache.candVisible = false;
        }
        cache.domMask = -1;
        cache.removedCand = -1;

        if (cache.roleText) {
          ref.roleTagEl.classList.add("is-hidden");
          cache.roleText = "";
        }
        if (cache.removedTagText) {
          ref.removedTagEl.classList.add("is-hidden");
          cache.removedTagText = "";
        }

        if (val !== 0) {
          const digitStr = String(val);
          if (cache.digitText !== digitStr) {
            ref.digitEl.textContent = digitStr;
            cache.digitText = digitStr;
          }
          if (!cache.isDigit) {
            ref.digitEl.classList.remove("is-hidden");
            cache.isDigit = true;
          }
        } else {
          if (cache.digitText !== "") {
            ref.digitEl.textContent = "";
            cache.digitText = "";
          }
          if (cache.isDigit) {
            ref.digitEl.classList.add("is-hidden");
            cache.isDigit = false;
          }
        }
      }
    }
  }

  /**
   * Trigger a brief shake/error animation on the board frame when an unsolvable board is submitted.
   */
  triggerInvalidShake() {
    if (this.shakeTimeoutId !== null) {
      window.clearTimeout(this.shakeTimeoutId);
      this.shakeTimeoutId = null;
    }
    this.frameEl.classList.remove("board-shake");
    window.requestAnimationFrame(() => {
      this.frameEl.classList.add("board-shake");
      this.shakeTimeoutId = window.setTimeout(() => {
        this.shakeTimeoutId = null;
        this.frameEl.classList.remove("board-shake");
      }, 560);
    });
  }

  /**
   * Draw a curved SVG arc arrow from revised cell Xi -> neighbor Xj
   * in 900x900 viewBox space, matching standard CSP directed arc notation (Xi, Xj).
   */
  #drawArcArrow(xiR, xiC, xjR, xjC) {
    const arcKey = `${xiR},${xiC},${xjR},${xjC}`;
    if (this.hasVisibleArc === true && this.lastArcKey === arcKey) return;
    this.lastArcKey = arcKey;

    const startX = xiC * 100 + 50;
    const startY = xiR * 100 + 50;
    const endX = xjC * 100 + 50;
    const endY = xjR * 100 + 50;

    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    const trimStart = Math.min(20, dist * 0.22);
    const trimEnd = Math.min(26, dist * 0.28);
    const sx = startX + ux * trimStart;
    const sy = startY + uy * trimStart;
    const tx = endX - ux * trimEnd;
    const ty = endY - uy * trimEnd;

    const bend = Math.min(48, Math.max(18, dist * 0.14));
    const cx = (sx + tx) / 2 - uy * bend;
    const cy = (sy + ty) / 2 + ux * bend;

    const pathData = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`;
    this.arcArrowShadowEl.setAttribute("d", pathData);
    this.arcArrowPathEl.setAttribute("d", pathData);
    this.arcSourceDotEl.setAttribute("cx", sx.toFixed(1));
    this.arcSourceDotEl.setAttribute("cy", sy.toFixed(1));

    if (this.hasVisibleArc !== true) {
      this.hasVisibleArc = true;
      this.arcOverlayEl.classList.remove("is-idle");
    }
  }

  /** Hide the SVG arc arrow overlay. */
  clearArcArrow() {
    if (this.hasVisibleArc === false) return;
    this.hasVisibleArc = false;
    this.lastArcKey = "";
    this.arcOverlayEl.classList.add("is-idle");
    this.arcArrowShadowEl.setAttribute("d", "");
    this.arcArrowPathEl.setAttribute("d", "");
    this.arcSourceDotEl.setAttribute("cx", "-50");
    this.arcSourceDotEl.setAttribute("cy", "-50");
  }
}
