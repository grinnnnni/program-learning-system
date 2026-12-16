import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
# 테스트 전용 DB (app 모듈을 불러오기 전에 지정)
os.environ["CODEFLOW_DATABASE_URL"] = f"sqlite:///{(ROOT / 'tests' / '.test.db').as_posix()}"

SPRING_SAMPLE = ROOT.parent / "frontend" / "src" / "v2" / "sample-project"
FULLSTACK_SAMPLE = ROOT / "samples" / "fullstack-users"
NEST_FIXTURE = ROOT / "tests" / "fixtures" / "nest-users"
FASTAPI_FIXTURE = ROOT / "tests" / "fixtures" / "fastapi-users"


def load_dir(root: Path) -> list[tuple[str, bytes]]:
    return [(p.relative_to(root).as_posix(), p.read_bytes()) for p in sorted(root.rglob("*")) if p.is_file()]


def analyze_dir(root: Path) -> dict:
    from app.analysis import analyze_project
    from app.analysis.loader import collect

    res = collect(load_dir(root))
    return analyze_project(root.name, res.files, "upload")


@pytest.fixture(scope="session")
def spring():
    return analyze_dir(SPRING_SAMPLE)


@pytest.fixture(scope="session")
def fullstack():
    return analyze_dir(FULLSTACK_SAMPLE)


@pytest.fixture(scope="session")
def nest():
    return analyze_dir(NEST_FIXTURE)


@pytest.fixture(scope="session")
def fastapi():
    return analyze_dir(FASTAPI_FIXTURE)
