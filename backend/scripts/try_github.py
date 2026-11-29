"""개발용: 공개 GitHub 저장소를 받아 분석하고 요약한다.  사용법: python -m scripts.try_github owner/repo [branch]"""
import sys
import time

from app.analysis import analyze_project
from app.analysis.loader import collect
from app.services.projects import download_github


def main() -> None:
    owner, repo = sys.argv[1].split("/")
    branch = sys.argv[2] if len(sys.argv) > 2 else None
    t0 = time.time()
    items = download_github(owner, repo, branch)
    t1 = time.time()
    res = collect(items)
    p = analyze_project(repo, res.files, "github")
    t2 = time.time()
    st = p["stats"]
    print(f"download {t1 - t0:.1f}s, analyze {t2 - t1:.1f}s | files {st['files']} (skipped {res.skipped}) symbols {st['symbols']} "
          f"calls {st['calls']} deps {st['deps']} features {st['features']}")
    print("stacks", p["stacks"], "| layers", st["layers"])
    print("warnings", p["warnings"][:5])
    for f in p["features"][:12]:
        fl = p["flows"][f["id"]]
        print(f"- {f['name']:<40} {f.get('http')} view={len(f['viewSymbols'])} chain={len(f['chain'])} flow={len(fl['nodes'])}")
        print("    ", " → ".join(n["label"][:28] for n in fl["nodes"][:9]))


if __name__ == "__main__":
    main()
