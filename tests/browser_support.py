"""Select an existing Chromium. Tests must never download or install anything."""
import os
from pathlib import Path


def chromium_binary(engine, explicit):
    requested = explicit or os.environ.get("CAS_CHROMIUM")
    if requested:
        return requested
    configured = Path(engine.chromium.executable_path)
    if configured.is_file() or os.name != "nt":
        return None
    # Desktop may already supply a different cached headless build.
    cache = Path(os.environ["LOCALAPPDATA"]) / "ms-playwright"
    shells = list(cache.glob("chromium_headless_shell-*/chrome-headless-shell-win64/chrome-headless-shell.exe"))
    if shells:
        return str(max(shells, key=lambda p: p.stat().st_mtime))
    return None
