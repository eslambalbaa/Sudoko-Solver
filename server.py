import argparse
import json
import logging
import mimetypes
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path
from flask import Flask, jsonify, request, send_file
from waitress import serve

ROOT_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = ROOT_DIR / "frontend"
BACKEND_DIR = ROOT_DIR / "backend"
IS_WINDOWS = os.name == "nt" or platform.system() == "Windows"
BINARY_PATH = BACKEND_DIR / ("sudoku_solver.exe" if IS_WINDOWS else "sudoku_solver")
SOLVER_TIMEOUT_SECONDS = 180.0

EXTRA_MIME_TYPES = {
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".json": "application/json; charset=utf-8",
}

for ext, mime in EXTRA_MIME_TYPES.items():
    mimetypes.add_type(mime, ext)


def find_makefile() -> Path:
    for candidate in ("Makefile", "MakeFile", "makefile"):
        path = ROOT_DIR / candidate
        if path.is_file():
            return path
    raise FileNotFoundError("No Makefile found in project root.")


def find_make_command() -> str:
    candidates = ("mingw32-make", "make", "gmake") if IS_WINDOWS else ("make", "gmake")
    for name in candidates:
        found = shutil.which(name)
        if found:
            return found
    raise FileNotFoundError(
        f"No compatible make utility found in PATH (searched: {', '.join(candidates)})."
    )


def build_backend(force: bool = False) -> Path:
    makefile = find_makefile()
    make_cmd = find_make_command()
    env = os.environ.copy()
    make_dir = str(Path(make_cmd).resolve().parent)
    existing_path = env.get("PATH", "")
    if make_dir and make_dir not in existing_path.split(os.pathsep):
        env["PATH"] = make_dir + os.pathsep + existing_path

    cmd = [make_cmd, "-f", makefile.name]
    if force:
        cmd.append("rebuild")

    result = subprocess.run(
        cmd,
        cwd=str(ROOT_DIR),
        env=env,
        text=True,
        capture_output=True,
    )
    if result.returncode != 0:
        details = (result.stderr or result.stdout or "").strip()
        raise RuntimeError(f"Backend build failed (exit {result.returncode}):\n{details}")

    if not BINARY_PATH.is_file():
        raise FileNotFoundError(f"Expected compiled backend binary not found: {BINARY_PATH.name}")

    return BINARY_PATH


def run_solver(stdin_payload: str, timeout: float = SOLVER_TIMEOUT_SECONDS) -> dict:
    if not BINARY_PATH.is_file():
        build_backend(force=False)

    start = time.perf_counter()
    proc = subprocess.run(
        [str(BINARY_PATH)],
        input=stdin_payload,
        text=True,
        capture_output=True,
        timeout=timeout,
        cwd=str(ROOT_DIR),
    )
    request_ms = round((time.perf_counter() - start) * 1000.0, 2)

    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Solver exited with code {proc.returncode}: {err}")

    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON returned by solver: {exc}") from exc

    timings = data.setdefault("timings", {})
    if isinstance(timings, dict):
        timings["request_ms"] = request_ms
    return data


def validate_board(board: object) -> list[list[int]]:
    if not isinstance(board, list) or len(board) != 9:
        raise ValueError("Board must be a 9x9 list of integers.")
    normalized: list[list[int]] = []
    for row in board:
        if not isinstance(row, list) or len(row) != 9:
            raise ValueError("Each board row must contain exactly 9 integers.")
        norm_row: list[int] = []
        for cell in row:
            if isinstance(cell, bool) or not isinstance(cell, int) or cell < 0 or cell > 9:
                raise ValueError("Board cells must be integers between 0 and 9.")
            norm_row.append(cell)
        normalized.append(norm_row)
    return normalized


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config["JSON_SORT_KEYS"] = False
    app.config["MAX_CONTENT_LENGTH"] = 1048576

    @app.errorhandler(400)
    def handle_bad_request(_err):
        return jsonify({"error": "Invalid request payload."}), 400

    @app.errorhandler(404)
    def handle_not_found(_err):
        return jsonify({"error": "Resource not found."}), 404

    @app.errorhandler(405)
    def handle_method_not_allowed(_err):
        return jsonify({"error": "Method not allowed."}), 405

    @app.errorhandler(413)
    def handle_payload_too_large(_err):
        return jsonify({"error": "Request payload too large."}), 413

    @app.errorhandler(500)
    def handle_internal_error(_err):
        return jsonify({"error": "Internal server error."}), 500

    @app.route("/api/health", methods=["GET", "HEAD"])
    def api_health():
        return jsonify(
            {
                "status": "ok",
                "platform": platform.system(),
                "binary": BINARY_PATH.name,
            }
        )

    @app.route("/api/generate", methods=["POST"])
    def api_generate():
        raw_body = request.get_data(cache=True)
        body = request.get_json(silent=True)
        if raw_body and not isinstance(body, dict):
            return jsonify({"error": "Request body must be a JSON object."}), 400
        body = body or {}

        fill_cells = body.get("fill_cells", 40)
        if isinstance(fill_cells, bool) or not isinstance(fill_cells, int) or fill_cells < 1 or fill_cells > 81:
            return jsonify({"error": "fill_cells must be an integer between 1 and 81."}), 400

        try:
            result = run_solver(f"0 {fill_cells}\n")
            return jsonify(result)
        except subprocess.TimeoutExpired:
            return jsonify({"error": "Solver timed out."}), 504
        except Exception as exc:
            return jsonify({"error": str(exc)}), 500

    @app.route("/api/solve", methods=["POST"])
    def api_solve():
        raw_body = request.get_data(cache=True)
        body = request.get_json(silent=True)
        if raw_body and not isinstance(body, dict):
            return jsonify({"error": "Request body must be a JSON object."}), 400
        body = body or {}

        try:
            board = validate_board(body.get("board"))
            rows_str = "\n".join(" ".join(str(cell) for cell in row) for row in board)
            result = run_solver(f"1\n{rows_str}\n")
            return jsonify(result)
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        except subprocess.TimeoutExpired:
            return jsonify({"error": "Solver timed out."}), 504
        except Exception as exc:
            return jsonify({"error": str(exc)}), 500

    @app.route("/api/validate", methods=["POST"])
    def api_validate():
        raw_body = request.get_data(cache=True)
        body = request.get_json(silent=True)
        if raw_body and not isinstance(body, dict):
            return jsonify({"error": "Request body must be a JSON object."}), 400
        body = body or {}

        try:
            board = validate_board(body.get("board"))
            rows_str = "\n".join(" ".join(str(cell) for cell in row) for row in board)
            result = run_solver(f"1\n{rows_str}\n", timeout=120.0)
            return jsonify(
                {
                    "solvable": bool(result.get("solvable")),
                    "timings": result.get("timings", {}),
                }
            )
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        except subprocess.TimeoutExpired:
            return jsonify(
                {
                    "solvable": None,
                    "timed_out": True,
                }
            )
        except Exception as exc:
            return jsonify({"error": str(exc)}), 500

    @app.route("/", defaults={"rel_path": "index.html"}, methods=["GET", "HEAD"])
    @app.route("/<path:rel_path>", methods=["GET", "HEAD"])
    def serve_frontend(rel_path: str):
        clean_path = rel_path.lstrip("/") or "index.html"
        if clean_path.startswith("api/"):
            return jsonify({"error": "Unknown API endpoint."}), 404

        try:
            frontend_root = FRONTEND_DIR.resolve()
            target = (frontend_root / clean_path).resolve()
            if not target.is_relative_to(frontend_root) or not target.is_file():
                return jsonify({"error": "File not found."}), 404
        except (OSError, ValueError):
            return jsonify({"error": "Invalid path."}), 400

        suffix = target.suffix.lower()
        content_type = (
            EXTRA_MIME_TYPES.get(suffix)
            or mimetypes.guess_type(target.name)[0]
            or "application/octet-stream"
        )
        response = send_file(target, mimetype=content_type, conditional=True)
        if clean_path.startswith(("assets/", "vendor/")):
            response.headers["Cache-Control"] = "public, max-age=3600"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response

    return app


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Sudoku AC-3 CSP Web Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    parser.add_argument("--rebuild", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    try:
        binary = build_backend(force=args.rebuild)
        print(f"Backend ready: {binary.relative_to(ROOT_DIR)}")
    except Exception as exc:
        print(f"Build error: {exc}", file=sys.stderr)
        sys.exit(1)

    for logger_name in ("waitress", "waitress.queue", "werkzeug"):
        logging.getLogger(logger_name).setLevel(logging.ERROR)

    app = create_app()
    print(f"Server running at http://{args.host}:{args.port}")
    sys.stdout.flush()
    try:
        serve(app, host=args.host, port=args.port, threads=8, _quiet=True)
    except KeyboardInterrupt:
        print("\nShutting down server...")


if __name__ == "__main__":
    main()
