"""Lanzador unificado de PriceWatch TI (Backend FastAPI + Frontend Next.js).

Uso rápido:
    python run.py                 # levanta Backend (:8000) + Frontend (:3000)
    python run.py --backend-only  # levanta solo la API FastAPI
    python run.py --scrape        # ejecuta un scraping real de las tiendas
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
WEB_DIR = ROOT / "web"


def _venv_python() -> str:
    candidates = [
        ROOT / ".venv" / "Scripts" / "python.exe",
        ROOT / ".venv" / "bin" / "python",
        BACKEND_DIR / ".venv" / "Scripts" / "python.exe",
        BACKEND_DIR / ".venv" / "bin" / "python",
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    return sys.executable


def _load_env_file(path: Path) -> dict[str, str]:
    env = os.environ.copy()
    if path.exists():
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return env


def _build_env() -> dict[str, str]:
    env = _load_env_file(ROOT / ".env")
    src_path = str(BACKEND_DIR / "src")
    prev_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = f"{src_path}{os.pathsep}{prev_pp}" if prev_pp else src_path
    return env


def _run_cli(py: str, env: dict[str, str], cli_args: list[str]) -> int:
    proc = subprocess.run([py, "-m", "pricewatch", *cli_args], check=False, cwd=BACKEND_DIR, env=env)
    return proc.returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Ejecuta PriceWatch TI en local.")
    parser.add_argument("--backend-only", action="store_true", help="Inicia solo la API FastAPI")
    parser.add_argument("--scrape", action="store_true", help="Ejecuta scraping real y sale")
    parser.add_argument("--port", type=int, default=8000, help="Puerto de la API (default: 8000)")
    parser.add_argument("--web-port", type=int, default=3000, help="Puerto del frontend (default: 3000)")
    args = parser.parse_args()

    py = _venv_python()
    env = _build_env()

    if not env.get("GEMINI_API_KEY", "").strip():
        print(
            "Error: GEMINI_API_KEY no está configurada en .env. "
            "No se inicia la aplicación porque la extracción de características requiere Gemini."
        )
        return 1

    if args.scrape:
        return _run_cli(py, env, ["run"])

    procs: list[subprocess.Popen] = []
    try:
        print(f"Iniciando API FastAPI en http://localhost:{args.port} ...")
        api_proc = subprocess.Popen(
            [py, "-m", "uvicorn", "pricewatch.api:app", "--host", "0.0.0.0", "--port", str(args.port), "--reload"],
            cwd=BACKEND_DIR,
            env=env,
        )
        procs.append(api_proc)

        if not args.backend_only:
            npm = shutil.which("npm")
            if not npm:
                print("Aviso: no se encontró 'npm' en PATH; solo correrá el backend.")
            else:
                if not (WEB_DIR / "node_modules").exists():
                    print("Instalando dependencias de web/ (npm install)...")
                    subprocess.run([npm, "install"], cwd=WEB_DIR, check=True)
                web_env = env.copy()
                web_env.setdefault("NEXT_PUBLIC_API_URL", f"http://localhost:{args.port}")
                print(f"Iniciando Frontend Next.js en http://localhost:{args.web_port} ...")
                web_proc = subprocess.Popen(
                    [npm, "run", "dev", "--", "-p", str(args.web_port)],
                    cwd=WEB_DIR,
                    env=web_env,
                )
                procs.append(web_proc)

        print("Presiona Ctrl+C para detener los servicios.")
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
        return next((p.returncode for p in procs if p.returncode not in (None, 0)), 0)
    except KeyboardInterrupt:
        print("\nDeteniendo PriceWatch TI...")
        return 0
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    raise SystemExit(main())
