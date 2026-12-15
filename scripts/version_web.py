"""Version TripMate's local JS and CSS references before deployment."""
import argparse
import hashlib
import re
from functools import lru_cache
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
REF = re.compile(r"""(?P<url>['"]\.?/(?P<file>[\w.-]+\.(?:css|js)))(?:\?v=[\da-f]+)?(?=['"])""")


@lru_cache(None)
def render(path):
    text = path.read_text(encoding="utf-8")

    def version(match):
        # Hash dependencies first, so a change to photos.js also invalidates app.js.
        content = render(WEB / match["file"])
        digest = hashlib.sha256(content.encode("utf-8")).hexdigest()[:12]
        return match["url"] + "?v=" + digest

    return REF.sub(version, text)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="only report stale references")
    args = parser.parse_args()
    changed = []
    for path in sorted(WEB.iterdir()):
        if path.suffix not in {".js", ".html"}:
            continue
        new = render(path)
        if new != path.read_text(encoding="utf-8"):
            changed.append(path.name)
            if not args.check:
                path.write_bytes(new.encode("utf-8"))
    if changed:
        print("Stale:" if args.check else "Updated:", ", ".join(changed))
    return int(args.check and bool(changed))


if __name__ == "__main__":
    raise SystemExit(main())
