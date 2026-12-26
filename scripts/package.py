"""Deterministic, allow-listed local archives. Deliberately no Git or publication step."""
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
VERSION = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", VERSION):
    raise ValueError("Invalid package version")


def validate(file):
    path = ROOT / file
    if not path.is_file() or path.resolve() != path or not path.resolve().is_relative_to(ROOT):
        raise ValueError(f"Missing or linked file: {file}")
    if path.suffix == ".png":
        return
    content = path.read_text("utf-8")
    if re.search(r"(?i)([a-z]:[/\\]users[/\\]|-----BEGIN [A-Z ]*PRIVATE KEY|codex-clipboard-[a-f0-9-]{30,})", content):
        raise ValueError(f"Check private information in {file}")


def check_links(files):
    for file in files:
        if not file.endswith(".md"):
            continue
        contents = (ROOT / file).read_text("utf-8")
        for link in re.findall(r"\]\(([^)]+)\)", contents):
            if link.startswith(("https://", "#")):
                continue
            target = ((ROOT / file).parent / link.split("#")[0]).resolve().relative_to(ROOT)
            if target.as_posix() not in files:
                raise ValueError(f"Missing link in {file}: {link}")


def package(name, files):
    check_links(files)
    for file in files:
        validate(file)
    DIST.mkdir(exist_ok=True)
    if DIST.resolve() != DIST:
        raise ValueError("Refusing a linked output directory")
    path = DIST / (name + ".zip")
    if path.is_symlink():
        raise ValueError("Refusing a linked output file")
    with ZipFile(path, "w") as archive:
        for file in sorted(files):
            entry = ZipInfo(name + "/" + file, date_time=(2026, 1, 1, 0, 0, 0))
            entry.external_attr = 0o100644 << 16
            data = (ROOT / file).read_bytes()
            if not file.endswith(".png"):
                data = data.replace(b"\r\n", b"\n")
                if file.endswith(".ps1"):
                    data = data.replace(b"\n", b"\r\n")
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=8)
    with ZipFile(path) as archive:
        if archive.testzip() or len(archive.namelist()) != len(files):
            raise ValueError("Archive verification failed")
    checksum = sha256(path.read_bytes()).hexdigest()
    print(f"{path.name}  {len(files)} files  {path.stat().st_size} bytes")
    return checksum + "  " + path.name


def main():
    common = {
        "LICENSE", "THIRD_PARTY_NOTICES.md", "ASSETS.md",
        "licenses/Bocchi-Codex-Theme.txt", "licenses/Codex-Dynamic-Skin.txt",
        "preview/README.md", "preview/index.html", "preview/thread.html",
        "preview/icons.js", "preview/preview.js", "preview/preview.css",
        "preview/images/home-preview.png", "preview/images/thread-preview.png",
        "docs/preview-layout.md", "docs/architecture.md", "docs/windows.md",
        "themes/aobuta/codex-theme.txt"
    }
    theme_dir = "themes/aobuta/"
    theme = json.loads((ROOT / theme_dir / "theme.json").read_text("utf-8"))
    for asset in [theme["scene"]["image"], *theme["ornaments"].values()]:
        if not re.fullmatch("[a-z0-9-]+[.](png|svg)", asset):
            raise ValueError("Unexpected asset path")
        common.add(theme_dir + "assets/" + asset)
    source = common | {
        ".github/workflows/check.yml", ".gitattributes", ".gitignore", ".editorconfig",
        "README.md", "SECURITY.md", "CONTRIBUTING.md", "package.json",
        theme_dir + "theme.json", theme_dir + "theme.css",
        "src/adapter/bundle.mjs", "src/adapter/codex.mjs", "src/adapter/windows.json",
        "src/renderer/geometry.mjs", "src/renderer/install.mjs", "src/renderer/picker.mjs",
        "src/renderer/surface.css", "src/runtime/host.mjs", "src/runtime/session.mjs", "src/runtime/pet.mjs", "tests/check_pet.py", "tests/pet.test.mjs",
        "src/runtime/theme.mjs", "src/runtime/windows.mjs", "src/runtime/windows-host.ps1",
        "src/runtime/DesktopLauncher.cs", "scripts/build-launcher.ps1",
        "scripts/check.mjs", "scripts/check-desktop.mjs", "scripts/install.ps1", "scripts/package.py",
        "tests/check_preview.py", "tests/check_renderer.py", "tests/browser_support.py",
        "tests/requirements.txt", "tests/framework.test.mjs", "tests/session.test.mjs",
        "tests/launcher.test.mjs", "tests/compatibility.test.mjs", "tests/windows-profile.ps1",
        "tests/fixtures/desktop.html"
    }
    hashes = [
        package(f"aobuta-{VERSION}-preview", common),
        package(f"codex-anime-skin-{VERSION}-source", source)
    ]
    (DIST / "SHA256SUMS.txt").write_text("\n".join(hashes) + "\n", encoding="ascii", newline="\n")


if __name__ == "__main__":
    main()
