"""환경 설정. .env 파일 또는 환경 변수로 덮어쓸 수 있다."""
from pathlib import Path

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", env_prefix="CODEFLOW_", extra="ignore")

    # 기본값은 별도 설치 없이 동작하는 SQLite.
    # PostgreSQL: CODEFLOW_DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/codeflow
    # Render 등 호스팅이 주는 DATABASE_URL(postgres://…)도 그대로 받는다.
    database_url: str = Field(
        default=f"sqlite:///{(BASE_DIR / 'codeflow.db').as_posix()}",
        validation_alias=AliasChoices("CODEFLOW_DATABASE_URL", "DATABASE_URL"),
    )

    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # AI 질문 (코드 위치 찾기): Anthropic API 키 · 모델. 키가 없으면 AI 질문은 꺼진다.
    # ANTHROPIC_API_KEY(또는 CODEFLOW_ANTHROPIC_API_KEY)를 .env · 환경 변수에 넣는다. `ant auth login` 프로필도 쓸 수 있다.
    anthropic_api_key: str | None = Field(default=None, validation_alias=AliasChoices("CODEFLOW_ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY"))
    ai_model: str = "claude-opus-5-5"

    # 빌드된 화면(frontend/dist)을 이 서버가 함께 제공할 때의 위치. 폴더가 없으면 API만 제공한다.
    static_dir: Path = BASE_DIR / "static"

    # 업로드 / 분석 한도 (프로젝트 전체를 넣어도 서버가 버티도록)
    max_files: int = 5000
    max_file_bytes: int = 1024 * 1024  # 파일 1개 1MB
    max_total_bytes: int = 60 * 1024 * 1024  # 분석 대상 소스 합계 60MB
    max_archive_bytes: int = 150 * 1024 * 1024  # ZIP / GitHub 아카이브 150MB

    @field_validator("database_url")
    @classmethod
    def _driver(cls, v: str) -> str:
        # postgres:// · postgresql:// → SQLAlchemy psycopg3 드라이버 표기
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v


settings = Settings()
