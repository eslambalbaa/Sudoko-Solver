/**
 * HTTP API client communicating with server.py (which drives the C++ AC-3 backend).
 */

/**
 * Send a JSON POST request and throw a descriptive Error on HTTP/network failure.
 * @param {string} url
 * @param {object} payload
 * @param {{signal?: AbortSignal}} [options]
 * @returns {Promise<object>}
 */
async function postJson(url, payload, options = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: options.signal,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Server returned invalid response (${response.status}).`);
  }

  if (!response.ok) {
    throw new Error(data?.error || `Request failed with status ${response.status}.`);
  }

  return data;
}

/**
 * Check backend availability and platform binary status.
 * @returns {Promise<{status: string, platform: string, binary: string}>}
 */
export async function checkHealth() {
  const response = await fetch("/api/health");
  if (!response.ok) {
    throw new Error(`Health check failed (${response.status}).`);
  }
  return response.json();
}

/**
 * Mode 1: Ask the C++ backend to generate a random AC-3-solvable puzzle.
 * @param {number} fillCells - Number of initial clues (1..81)
 * @returns {Promise<object>} Backend result JSON containing trace and metadata
 */
export function generateRandomBoard(fillCells) {
  return postJson("/api/generate", { fill_cells: fillCells });
}

/**
 * Mode 2: Send a user-entered 9x9 grid to the C++ backend for validation and AC-3 trace.
 * @param {number[][]} board - 9x9 matrix with 0 for empty cells and 1..9 for clues
 * @returns {Promise<object>} Backend result JSON containing solvable, consistent, fully_solved, trace
 */
export function solveCustomBoard(board) {
  return postJson("/api/solve", { board });
}

/**
 * Mode 2 live check: validate solvability via backend backtracking without
 * transferring a full trace payload.
 * @param {number[][]} board
 * @param {{signal?: AbortSignal}} [options]
 * @returns {Promise<{solvable: boolean|null, timed_out?: boolean, timings?: object}>}
 */
export function validateCustomBoard(board, options = {}) {
  return postJson("/api/validate", { board }, options);
}
