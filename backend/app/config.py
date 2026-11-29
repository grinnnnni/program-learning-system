"""환경 설정. .env 파일 또는 환경 변수로 덮어쓸 수 있다."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", env_prefix="CODEFLOW_", extra="ignore")

    # 기본값은 별도 설치 없이 동작하는 SQLite.
    # PostgreSQL: CODEFLOW_DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/codeflow
    database_url: str = f"sqlite:///{(BASE_DIR / 'codeflow.db').as_posix()}"

    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # 업로드 / 분석 한도 (프로젝트 전체를 넣어도 서버가 버티도록)
    max_files: int = 5000
    max_file_bytes: int = 1024 * 1024  # 파일 1개 1MB
    max_total_bytes: int = 60 * 1024 * 1024  # 분석 대상 소스 합계 60MB
    max_archive_bytes: int = 150 * 1024 * 1024  # ZIP / GitHub 아카이브 150MB


settings = Settings()
