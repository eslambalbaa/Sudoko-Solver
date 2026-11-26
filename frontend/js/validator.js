/**
 * Sudoku constraint validation helpers for Mode 2 live duplicate feedback
 * and pre-submission diagnostics.
 */

/**
 * Count non-zero digits currently placed on the 9x9 board.
 * @param {number[][]} board
 * @returns {number}
 */
export function countFilled(board) {
  let count = 0;
  for (let r = 0; r < 9; r += 1) {
    for (let c = 0; c < 9; c += 1) {
      if (board[r]?.[c] > 0) count += 1;
    }
  }
  return count;
}

/**
 * Scan the entire 9x9 board for row, column, and 3x3 box duplicates.
 * @param {number[][]} board
 * @returns {{isValid: boolean, conflictCells: Set<string>, messages: string[]}}
 */
export function findConflicts(board) {
  const conflictCells = new Set();
  const messages = [];

  const checkUnit = (coords, unitName) => {
    const seen = new Map();
    for (const [r, c] of coords) {
      const val = board[r][c];
      if (val === 0) continue;
      if (!seen.has(val)) {
        seen.set(val, [[r, c]]);
      } else {
        seen.get(val).push([r, c]);
      }
    }
    for (const [val, cells] of seen.entries()) {
      if (cells.length > 1) {
        for (const [r, c] of cells) {
          conflictCells.add(`${r},${c}`);
        }
        messages.push(`Duplicate ${val} in ${unitName}`);
      }
    }
  };

  for (let i = 0; i < 9; i += 1) {
    const rowCoords = Array.from({ length: 9 }, (_, c) => [i, c]);
    checkUnit(rowCoords, `row ${i}`);

    const colCoords = Array.from({ length: 9 }, (_, r) => [r, i]);
    checkUnit(colCoords, `column ${i}`);
  }

  for (let br = 0; br < 3; br += 1) {
    for (let bc = 0; bc < 3; bc += 1) {
      const boxCoords = [];
      for (let dr = 0; dr < 3; dr += 1) {
        for (let dc = 0; dc < 3; dc += 1) {
          boxCoords.push([br * 3 + dr, bc * 3 + dc]);
        }
      }
      checkUnit(boxCoords, `box (${br},${bc})`);
    }
  }

  return {
    isValid: conflictCells.size === 0,
    conflictCells,
    messages,
  };
}

/**
 * Validate a single newly edited cell placement against row, column, and 3x3 box rules.
 * @param {number[][]} board
 * @param {number} row
 * @param {number} col
 * @returns {{ok: boolean, summary: string}}
 */
export function validateCellPlacement(board, row, col) {
  const val = board[row][col];
  if (val === 0) {
    return {
      ok: true,
      summary: `Cleared cell (${row},${col}).`,
    };
  }

  const clashes = [];

  for (let c = 0; c < 9; c += 1) {
    if (c !== col && board[row][c] === val) {
      clashes.push(`row ${row}`);
      break;
    }
  }

  for (let r = 0; r < 9; r += 1) {
    if (r !== row && board[r][col] === val) {
      clashes.push(`column ${col}`);
      break;
    }
  }

  const boxR = Math.floor(row / 3) * 3;
  const boxC = Math.floor(col / 3) * 3;
  let boxClash = false;
  for (let dr = 0; dr < 3 && !boxClash; dr += 1) {
    for (let dc = 0; dc < 3; dc += 1) {
      const r = boxR + dr;
      const c = boxC + dc;
      if ((r !== row || c !== col) && board[r][c] === val) {
        boxClash = true;
        break;
      }
    }
  }
  if (boxClash) {
    clashes.push(`box (${Math.floor(row / 3)},${Math.floor(col / 3)})`);
  }

  if (clashes.length > 0) {
    return {
      ok: false,
      summary: `Conflict at (${row},${col}): ${val} already exists in ${clashes.join(", ")}.`,
    };
  }

  return {
    ok: true,
    summary: `Cell (${row},${col}) = ${val} (valid).`,
  };
}
