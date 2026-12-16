"""분석 대상 파일 수집: 경로 정규화, 불필요한 폴더/파일 제외, 인코딩 처리, ZIP 해제(메모리 내)"""
from __future__ import annotations

import io
import posixpath
import re
import zipfile
from dataclasses import dataclass, field

from ..config import settings

SKIP_DIRS = {
    "node_modules", "target", "build", "dist", "out", "bin", "obj", ".git", ".svn", ".idea", ".vscode",
    ".gradle", ".next", ".nuxt", ".turbo", ".cache", "coverage", "vendor", "__pycache__", ".venv", "venv",
    ".mvn", "storybook-static", "public/build",
}
LANG_BY_EXT = {
    "java": "java", "jsp": "html", "html": "html", "htm": "html", "xml": "xml", "sql": "sql",
    "js": "javascript", "jsx": "javascript", "mjs": "javascript", "cjs": "javascript",
    "ts": "typescript", "tsx": "typescript", "mts": "typescript", "cts": "typescript",
    "prisma": "prisma", "properties": "ini", "yml": "yaml", "yaml": "yaml", "json": "json",
    "css": "css", "scss": "scss", "less": "less", "py": "python",
}
# json/yaml/properties는 스택 판별·설정 확인용으로 일부만 포함
SOURCE_ROOTS = {"src", "app", "lib", "main", "frontend", "backend", "server", "client", "web", "packages", "apps", "pages", "components", "webapp"}
KEEP_CONFIG_NAMES =re.compile(r"(^|/)(package\.json|tsconfig\.json|application(-\w+)?\.(properties|ya?ml)|pom\.xml)$")
SKIP_FILE = re.compile(
    r"(\.min\.(js|css)$|\.d\.ts$|\.map$|(^|/)(package-lock|yarn\.lock|pnpm-lock)|\.(test|spec|stories)\.(js|jsx|ts|tsx)$|(^|/)__tests__/|(^|/)src/test/|(^|/)tests?/.*\.py$|(^|/)(test_\w+|\w+_test|conftest)\.py$)"
)


@dataclass
class SrcFile:
    path: str
    content: str
    language: str
    ext: str
    layer: str = "OTHER"
    lines: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        return self.path.rsplit("/", 1)[-1]

    def __post_init__(self) -> None:
        self.lines = self.content.split("\n")


@dataclass
class CollectResult:
    files: list[SrcFile]
    skipped: int = 0
    reasons: dict[str, int] = field(default_factory=dict)

    def skip(self, reason: str) -> None:
        self.skipped += 1
        self.reasons[reason] = self.reasons.get(reason, 0) + 1


def normalize_path(p: str) -> str | None:
    p = p.replace("\\", "/").lstrip("/")
    p = posixpath.normpath(p)
    if p.startswith("..") or p in (".", ""):
        return None
    return p


def is_candidate(path: str) -> tuple[bool, str]:
    parts = path.split("/")
    if any(seg in SKIP_DIRS for seg in parts[:-1]):
        return False, "제외 폴더"
    ext = path.rsplit(".", 1)[-1].lower() if "." in parts[-1] else ""
    if ext not in LANG_BY_EXT:
        return False, "지원하지 않는 형식"
    if ext in ("json", "yml", "yaml", "properties") or (ext == "xml" and parts[-1] == "pom.xml"):
        if not KEEP_CONFIG_NAMES.search(path):
            return False, "설정 파일"
    if SKIP_FILE.search(path):
        return False, "테스트/빌드 산출물"
    return True, ""


def decode(data: bytes) -> str | None:
    if b"\x00" in data[:4096]:
        return None
    for enc in ("utf-8-sig", "cp949"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", "replace")


def strip_common_root(paths: list[str]) -> str:
    """모든 경로가 같은 최상위 폴더 하나로 시작하면 그 이름을 돌려준다."""
    firsts = {p.split("/", 1)[0] for p in paths if "/" in p}
    if len(firsts) == 1 and all("/" in p for p in paths):
        root = firsts.pop()
        # src, app 같은 소스 폴더는 프로젝트 구조의 일부이므로 남긴다 (업로드한 폴더 이름만 제거)
        if root.lower() not in SOURCE_ROOTS:
            return root
    return ""


def collect(items: list[tuple[str, bytes | str]]) -> CollectResult:
    res = CollectResult(files=[])
    normalized: list[tuple[str, bytes | str]] = []
    for raw_path, data in items:
        p = normalize_path(raw_path)
        if p is None:
            res.skip("잘못된 경로")
            continue
        normalized.append((p, data))
    root = strip_common_root([p for p, _ in normalized])
    total = 0
    seen: set[str] = set()
    for p, data in normalized:
        if root:
            p = p[len(root) + 1:]
        ok, reason = is_candidate(p)
        if not ok:
            res.skip(reason)
            continue
        if p in seen:
            continue
        raw = data.encode("utf-8") if isinstance(data, str) else data
        if len(raw) > settings.max_file_bytes:
            res.skip("파일 크기 초과")
            continue
        if len(res.files) >= settings.max_files or total + len(raw) > settings.max_total_bytes:
            res.skip("프로젝트 한도 초과")
            continue
        text = data if isinstance(data, str) else decode(raw)
        if text is None:
            res.skip("바이너리")
            continue
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        ext = p.rsplit(".", 1)[-1].lower()
        res.files.append(SrcFile(path=p, content=text, language=LANG_BY_EXT[ext], ext=ext))
        seen.add(p)
        total += len(raw)
    res.files.sort(key=lambda f: f.path)
    return res


def read_zip(data: bytes) -> list[tuple[str, bytes]]:
    """ZIP을 디스크에 풀지 않고 메모리에서 읽는다. 압축 폭탄을 막기 위해 해제 크기 합계를 제한한다."""
    out: list[tuple[str, bytes]] = []
    total = 0
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            p = normalize_path(info.filename)
            if p is None:
                continue
            ok, _ = is_candidate(posixpath.join(*p.split("/")[1:]) if "/" in p else p)
            ok = ok or is_candidate(p)[0]
            if not ok or info.file_size > settings.max_file_bytes:
                continue
            total += info.file_size
            if total > settings.max_total_bytes:
                break
            out.append((p, zf.read(info)))
    return out
