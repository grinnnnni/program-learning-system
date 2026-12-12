"""API 응답 스키마. 프론트엔드 src/v2/types.ts 의 Project 데이터 모델과 필드 이름을 일치시킨다(camelCase)."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, SecretStr

Layer = Literal["VIEW", "CLIENT", "CONTROLLER", "SERVICE", "MAPPER", "DATABASE", "DOMAIN", "CONFIG", "OTHER"]
SymbolKind = Literal[
    "file", "class", "interface", "method", "constructor", "sql", "jsfunction", "table",
    "function", "component", "hook", "route",
]
DepType = Literal["INJECTS", "IMPLEMENTS", "EXTENDS", "USES", "MAPS", "REQUESTS", "IMPORTS", "RENDERS"]
BizNodeType = Literal["START", "END", "ACTION", "CONDITION", "INPUT", "OUTPUT", "DATABASE", "ERROR"]


class Http(BaseModel):
    method: str
    path: str


class CodeRange(BaseModel):
    file: str
    start: int
    end: int


class SourceFile(BaseModel):
    id: int | None = None
    path: str
    name: str
    language: str
    content: str = ""
    layer: Layer


class CodeSymbol(BaseModel):
    id: str
    kind: SymbolKind
    name: str
    file: str
    start: int
    end: int
    layer: Layer
    owner: str | None = None
    annotations: list[str] = Field(default_factory=list)
    returnType: str | None = None
    params: str | None = None
    http: Http | None = None
    sqlType: str | None = None
    sqlText: str | None = None
    rendersView: str | None = None
    fqn: str | None = None


class CallRel(BaseModel):
    from_: str = Field(alias="from", serialization_alias="from")
    to: str
    line: int
    text: str = ""
    via: str | None = None

    model_config = {"populate_by_name": True}


class DepRel(BaseModel):
    from_: str = Field(alias="from", serialization_alias="from")
    to: str
    type: DepType
    injection: Literal["constructor", "field", "setter"] | None = None
    file: str
    line: int

    model_config = {"populate_by_name": True}


class BizNode(BaseModel):
    id: str
    type: BizNodeType
    label: str
    description: str | None = None
    ranges: list[CodeRange] = Field(default_factory=list)
    rule: str | None = None


class BizEdge(BaseModel):
    id: str
    source: str
    target: str
    label: str | None = None
    kind: Literal["normal", "true", "false", "error", "loop"] = "normal"


class BizFlow(BaseModel):
    nodes: list[BizNode]
    edges: list[BizEdge]
    generated: bool = True


class Feature(BaseModel):
    id: str
    entry: str
    name: str
    description: str | None = None
    http: Http | None = None
    viewSymbols: list[str] = Field(default_factory=list)
    chain: list[str] = Field(default_factory=list)
    tables: list[str] = Field(default_factory=list)


class BeanInfo(BaseModel):
    id: str
    name: str
    type: str
    stereotype: str
    layer: Layer
    external: bool = False
    registeredAt: CodeRange | None = None
    implementsIds: list[str] = Field(default_factory=list)


class Registration(BaseModel):
    kind: str
    detail: str
    file: str
    line: int


class ProjectAnalysis(BaseModel):
    """화면에 전달되는 분석 결과 전체 (프론트 Project 타입과 동일 구조)"""
    id: int | None = None
    name: str
    source: str
    stacks: list[str] = Field(default_factory=list)
    files: list[SourceFile]
    symbols: list[CodeSymbol]
    calls: list[CallRel]
    deps: list[DepRel]
    features: list[Feature]
    flows: dict[str, BizFlow]
    autoFlows: dict[str, BizFlow]
    explanations: list[dict] = Field(default_factory=list)
    scenarios: dict[str, list[dict]] = Field(default_factory=dict)
    beans: list[BeanInfo]
    registrations: list[Registration]
    warnings: list[str]


# ---------------- 요청 / 목록 응답 ----------------

class PasteFile(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    content: str


class PasteRequest(BaseModel):
    name: str = Field(default="붙여넣은 코드", max_length=200)
    files: list[PasteFile] = Field(min_length=1)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=500)


class GithubRequest(BaseModel):
    url: str = Field(max_length=500)
    branch: str | None = Field(default=None, max_length=200)
    # 비공개 저장소용 개인 액세스 토큰. 내려받을 때 한 번만 쓰고 저장 · 로그 · 응답에 남기지 않는다.
    token: SecretStr | None = Field(default=None, max_length=255)


class ProjectSummary(BaseModel):
    id: int
    name: str
    source: str
    sourceUrl: str | None = None
    status: str
    error: str | None = None
    stats: dict = Field(default_factory=dict)
    createdAt: datetime
    analyzedAt: datetime | None = None


class FileInfo(BaseModel):
    id: int
    path: str
    language: str
    layer: str
    size: int


class FileDetail(FileInfo):
    content: str
