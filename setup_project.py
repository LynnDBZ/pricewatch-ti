"""Prepara el entorno local de PriceWatch TI (dependencias, venv y archivos base).

Uso:
    python setup_project.py                 # alista backend (.venv + pip) y web (npm)
    python setup_project.py --backend-only  # omite la preparación de web/
    python setup_project.py --no-dev        # instala backend sin dependencias [dev]
    python setup_project.py --test          # ejecuta pytest al finalizar
    python setup_project.py --recreate-venv # recrea .venv desde cero
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
WEB_DIR = ROOT / "web"
VENV_DIR = ROOT / ".venv"


def _venv_python(venv_dir: Path = VENV_DIR) -> Path:
    if sys.platform == "win32":
        return venv_dir / "Scripts" / "python.exe"
    return venv_dir / "bin" / "python"


def _run(cmd: list[str], cwd: Path = ROOT) -> None:
    print(f"-> {' '.join(cmd)}")
    subprocess.run(cmd, cwd=cwd, check=True)


def _ensure_python_version() -> None:
    if sys.version_info < (3, 10):
        raise RuntimeError(
            f"Se requiere Python >= 3.10 (actual: {sys.version_info.major}.{sys.version_info.minor})."
        )


def _ensure_venv(recreate: bool = False) -> Path:
    py = _venv_python()
    if recreate and VENV_DIR.exists():
        print(f"Eliminando entorno virtual existente en {VENV_DIR}...")
        shutil.rmtree(VENV_DIR)

    if not py.exists():
        print(f"Creando entorno virtual en {VENV_DIR}...")
        venv.EnvBuilder(with_pip=True).create(VENV_DIR)
    else:
        print(f"Entorno virtual encontrado en {VENV_DIR}.")
    return py


def _install_backend(py: Path, include_dev: bool = True) -> None:
    target = f"{BACKEND_DIR}[dev]" if include_dev else str(BACKEND_DIR)
    print("Actualizando pip e instalando dependencias del backend...")
    _run([str(py), "-m", "pip", "install", "--upgrade", "pip"])
    _run([str(py), "-m", "pip", "install", "-e", target])


def _copy_if_missing(src: Path, dst: Path) -> bool:
    if dst.exists():
        print(f"Ya existe {dst.relative_to(ROOT)} (sin cambios).")
        return False
    if not src.exists():
        print(f"Aviso: no se encontró plantilla {src.relative_to(ROOT)}.")
        return False
    shutil.copyfile(src, dst)
    print(f"Creado {dst.relative_to(ROOT)} desde {src.relative_to(ROOT)}.")
    return True


def _ensure_directories() -> None:
    for rel in ("backend/data", "backend/reports"):
        path = ROOT / rel
        if not path.exists():
            path.mkdir(parents=True, exist_ok=True)
            print(f"Creado directorio {rel}/.")


def _has_gemini_key(env_path: Path) -> bool:
    if not env_path.exists():
        return False
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line.startswith("GEMINI_API_KEY="):
            _, _, val = line.partition("=")
            return bool(val.strip().strip('"').strip("'"))
    return False


def _install_web() -> bool:
    npm = shutil.which("npm")
    if not npm:
        print("Aviso: no se encontró 'npm' en PATH; se omite la instalación de web/.")
        return False
    print("Instalando dependencias de web/ (npm install)...")
    _run([npm, "install"], cwd=WEB_DIR)
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Alista el proyecto PriceWatch TI en local.")
    parser.add_argument("--backend-only", action="store_true", help="Omite la preparación de web/")
    parser.add_argument("--no-dev", action="store_true", help="No instala extras [dev] del backend")
    parser.add_argument("--recreate-venv", action="store_true", help="Recrea .venv desde cero")
    parser.add_argument("--test", action="store_true", help="Ejecuta pytest tras instalar")
    args = parser.parse_args()

    try:
        _ensure_python_version()
        _ensure_directories()
        _copy_if_missing(ROOT / ".env.example", ROOT / ".env")
        if not args.backend_only:
            _copy_if_missing(WEB_DIR / ".env.example", WEB_DIR / ".env.local")

        py = _ensure_venv(recreate=args.recreate_venv)
        _install_backend(py, include_dev=not args.no_dev)

        if not args.backend_only:
            _install_web()

        if args.test:
            print("Ejecutando tests del backend (pytest -q)...")
            _run([str(py), "-m", "pytest", "-q"], cwd=BACKEND_DIR)
    except (RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"Error durante la preparación: {exc}", file=sys.stderr)
        return 1

    print("\nProyecto alistado correctamente.")
    if not _has_gemini_key(ROOT / ".env"):
        print("Siguiente paso: completa GEMINI_API_KEY en .env antes de ejecutar `python run.py`.")
    else:
        print("Ya puedes iniciar la aplicación con: python run.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
