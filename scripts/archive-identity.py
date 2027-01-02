"""Check local release files against the browser review and committed checkout."""
import hashlib
import json
import re
import stat
import subprocess
import sys
from pathlib import Path
from zipfile import ZipFile

SITE_DIRS = {"screens", "fonts", "downloads"}
SITE_FILES = re.compile(
    r"\.nojekyll|robots\.txt|(?:index|en)\.html|catalog\.json|(?:dictionary-notice|LICENSE|octicons)\.txt"
    r"|(?:mark|specimen|github)\.svg|screen\.css|desk\.js|sitemap\.xml"
    r"|PaperViz-feedback-(?:zh|en)\.txt|PaperViz-Guide-(?:zh|en)\.pdf|share-(?:zh|en)\.png"
    r"|screens/(?:zh|en)-(?:welcome|space|agent|chat|note|desk|translate|vision)(?:\.png|(?:-720)?\.webp)"
    r"|fonts/(?:newsreader|inter|noto-(?:sans|serif)-sc|wenkai|locale)\.(?:woff2|txt)"
)
SOURCE_ROOT = "PaperViz-Community/"
PRIVATE = {"tmp", "node_modules", ".private", ".git", "dist", "__pycache__"}


def check(value, message):
    if not value:
        raise ValueError(message)


def sha(handle):
    result = hashlib.sha256()
    while True:
        block = handle.read(1024 * 1024)
        if not block:
            break
        result.update(block)
    return result.hexdigest()


def read_file(path):
    check(not path.is_symlink() and path.is_file(), f"Not a regular file {path}")
    with path.open("rb") as handle:
        return sha(handle)


def snapshot(root):
    check(root.is_dir() and not root.is_symlink(), "Invalid site directory")
    names = json.loads(subprocess.check_output([
        "node", "-p",
        "JSON.stringify(require('./site/release-assets.cjs').packageNames(require('./package.json').version))"
    ], cwd=Path(__file__).resolve().parents[1]))
    downloads = {"downloads/" + name for name in names}
    files = {}
    for p in sorted(root.rglob("*")):
        name = p.relative_to(root).as_posix()
        check(not p.is_symlink(), f"Linked site member {name}")
        if p.is_dir():
            check(name in SITE_DIRS, f"Unexpected folder {name}")
        elif p.name != ".DS_Store":
            check(name in downloads or SITE_FILES.fullmatch(name), f"Unexpected site file {name}")
            files[name] = read_file(p)
    check("index.html" in files and "en.html" in files, "Both editions are required")
    return files


def source_name(name):
    parts = name.casefold().split("/")
    check(not PRIVATE.intersection(parts), f"Local workspace directory {name}")
    check(parts[0] != "release", "Local release directory in source")
    check(not any(i.startswith(".env") for i in parts), "Local environment in source")
    if parts[0] == "media" and len(parts) > 1:
        check(parts[1] not in {"audio", "tracks", "footage", "takes", "work", "output", "local.env"},
              f"Private production file {name}")
    check(not name.lower().endswith((".sqlite", ".db", ".pem", ".log", ".env", ".pyc", ".p12")),
          f"Private local file {name}")


def members(archive, source=False):
    files, seen = {}, set()
    check(not archive.is_symlink(), "Linked ZIP")
    with ZipFile(archive) as z:
        for item in z.infolist():
            raw = item.filename
            check(item.orig_filename == raw and "\\" not in raw, "Invalid ZIP name")
            name = raw[:-1] if item.is_dir() else raw
            check(not any(i in {"", ".", ".."} or ":" in i for i in name.split("/")), f"Bad path {name}")
            check(name.casefold() not in seen, f"Repeated path {name}")
            seen.add(name.casefold())
            kind = stat.S_IFMT(item.external_attr >> 16)
            check(kind in {0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG}, f"Non-file member {name}")
            if source:
                check(raw.startswith(SOURCE_ROOT), f"Outside source root {name}")
                name = name[len(SOURCE_ROOT):]
                source_name(name)
            elif item.is_dir():
                check(name in SITE_DIRS, f"Unexpected site directory {name}")
            if not item.is_dir():
                with z.open(item) as handle:
                    files[name] = sha(handle)
    return files


def compare(actual, expected):
    differences = sorted(k for k in actual.keys() | expected.keys() if actual.get(k) != expected.get(k))
    check(not differences, "Unreviewed or missing bytes in " + ", ".join(differences[:6]))


def source_files(candidate=False):
    options = ["--cached", "--others", "--exclude-standard"] if candidate else []
    names = subprocess.check_output(["git", "ls-files", *options, "-z"]).decode().split("\0")
    result = {}
    for name in filter(bool, names):
        source_name(name)
        result[name] = read_file(Path(name))
    return result


def main(args):
    action = args[0]
    if action == "snapshot":
        print(json.dumps(snapshot(Path(args[1])), sort_keys=True))
    elif action == "candidate":
        packaged = members(Path(args[1]), source=True)
        compare(packaged, source_files(candidate=True))
        print(len(packaged), "candidate source files including new files")
    elif action == "source":
        packaged = members(Path(args[1]), source=True)
        compare(packaged, source_files())
        print(len(packaged), "committed source files")
    elif action == "site":
        report = json.loads(Path("evidence/vzero/site/report.json").read_text(encoding="utf8"))
        check(report["passed"] is True, "Website review did not pass")
        expected = report["files"]
        compare(snapshot(Path("site/dist")), expected)
        if len(args) > 1:
            compare(members(Path(args[1])), expected)
        print(len(expected), "reviewed site files")
    else:
        raise ValueError("Unknown archive type")


if __name__ == "__main__":
    main(sys.argv[1:])
