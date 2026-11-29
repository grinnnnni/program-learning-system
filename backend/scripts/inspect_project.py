"""개발용: 폴더를 분석해 결과를 요약 출력한다.  사용법: python -m scripts.inspect_project <폴더> [--flows]"""
import sys
from pathlib import Path

from app.analysis import analyze_project
from app.analysis.loader import collect


def load_dir(root: Path) -> list[tuple[str, bytes]]:
    return [(p.relative_to(root).as_posix(), p.read_bytes()) for p in root.rglob("*") if p.is_file()]


def main() -> None:
    root = Path(sys.argv[1])
    res = collect(load_dir(root))
    p = analyze_project(root.name, res.files, "upload")
    print("STACKS", p["stacks"], "| skipped", res.skipped, res.reasons)
    print("FILES")
    for f in p["files"]:
        print(f"  {f['layer']:<10} {f['path']}")
    print("SYMBOLS")
    for s in p["symbols"]:
        if s["kind"] != "file":
            extra = f" http={s['http']}" if s.get("http") else ""
            print(f"  {s['kind']:<11} {s['id']} [{s['start']}-{s['end']}] {s['layer']}{extra}")
    print("CALLS")
    for c in p["calls"]:
        print(f"  {c['from']} -> {c['to']} @{c['line']} {c.get('via') or ''} | {c['text'][:50]}")
    print("DEPS")
    for d in p["deps"]:
        print(f"  {d['type']:<10} {d['from']} -> {d['to']} {d.get('injection') or ''}")
    print("BEANS", [(b["stereotype"], b["id"]) for b in p["beans"]])
    print("REGS", [(r["kind"], r["detail"]) for r in p["registrations"]])
    print("FEATURES")
    for f in p["features"]:
        print(f"  {f['name']} {f.get('http')} view={f['viewSymbols']}\n     chain={' > '.join(f['chain'])}")
    if "--flows" in sys.argv:
        for f in p["features"]:
            fl = p["flows"][f["id"]]
            print(f"FLOW {f['name']}")
            for n in fl["nodes"]:
                rs = ", ".join(f"{r['file'].rsplit('/', 1)[-1]}:{r['start']}-{r['end']}" for r in n["ranges"])
                print(f"   {n['id']:<4} {n['type']:<9} {n['label']}  [{rs}]")
            print("   edges", " ".join(f"{e['source']}->{e['target']}{'(' + e['label'] + ')' if e.get('label') else ''}" for e in fl["edges"]))
    print("WARN", p["warnings"])


if __name__ == "__main__":
    main()
