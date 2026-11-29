"""DB 테이블 (시스템 설계서 5장 · 개정판 6장 데이터 모델 기반)

- projects / project_files: 분석 대상 프로젝트와 소스 파일
- code_symbols: 클래스 · 함수 · 컴포넌트 · SQL · 테이블 등 코드 요소
- call_relations: 실행 흐름(호출 관계)
- dependencies: 구조적 관계(주입 · 구현 · import · 렌더링 등)
- business_flows: 업무 기능별 업무 흐름(자동 추정 초안)
- analysis_results: 분석 결과 스냅샷(JSON) — 화면에 한 번에 전달
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(20))  # upload | zip | paste | github | sample
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 올린 브라우저(X-Client-Key)의 SHA-256. NULL이면 누구나 볼 수 있는 공용 프로젝트(로컬 개발 · 이전 데이터)
    owner_key: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")  # PENDING | RUNNING | DONE | FAILED
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    stats: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    analyzed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    files: Mapped[list["ProjectFile"]] = relationship(back_populates="project", cascade="all, delete-orphan", passive_deletes=True)


class ProjectFile(Base):
    __tablename__ = "project_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    path: Mapped[str] = mapped_column(String(1000))
    language: Mapped[str] = mapped_column(String(30))
    layer: Mapped[str] = mapped_column(String(20), default="OTHER")
    size: Mapped[int] = mapped_column(Integer, default=0)
    content_hash: Mapped[str] = mapped_column(String(64))
    content: Mapped[str] = mapped_column(Text)

    project: Mapped[Project] = relationship(back_populates="files")


class CodeSymbol(Base):
    __tablename__ = "code_symbols"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    symbol_key: Mapped[str] = mapped_column(String(1000), index=True)
    symbol_type: Mapped[str] = mapped_column(String(20))
    symbol_name: Mapped[str] = mapped_column(String(300), index=True)
    file_path: Mapped[str] = mapped_column(String(1000))
    start_line: Mapped[int] = mapped_column(Integer)
    end_line: Mapped[int] = mapped_column(Integer)
    layer: Mapped[str] = mapped_column(String(20))
    parent_symbol_key: Mapped[str | None] = mapped_column(String(1000), nullable=True)


class CallRelation(Base):
    __tablename__ = "call_relations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    caller_key: Mapped[str] = mapped_column(String(1000))
    callee_key: Mapped[str] = mapped_column(String(1000))
    line: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text, default="")


class Dependency(Base):
    __tablename__ = "dependencies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    source_key: Mapped[str] = mapped_column(String(1000))
    target_key: Mapped[str] = mapped_column(String(1000))
    dependency_type: Mapped[str] = mapped_column(String(20))
    injection_type: Mapped[str | None] = mapped_column(String(20), nullable=True)


class BusinessFlow(Base):
    __tablename__ = "business_flows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    feature_key: Mapped[str] = mapped_column(String(1000))
    name: Mapped[str] = mapped_column(String(300))
    generated: Mapped[bool] = mapped_column(Boolean, default=True)
    data: Mapped[dict] = mapped_column(JSON)


class AnalysisResult(Base):
    __tablename__ = "analysis_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    analysis_type: Mapped[str] = mapped_column(String(30), default="full")
    analysis_status: Mapped[str] = mapped_column(String(20), default="DONE")
    result_data: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
