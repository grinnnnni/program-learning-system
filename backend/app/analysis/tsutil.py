"""Tree-sitter 공통 도구"""
from collections.abc import Iterator
from functools import lru_cache

import tree_sitter_language_pack as tslp
from tree_sitter import Node, Parser

GRAMMARS = ("java", "javascript", "typescript", "tsx", "python")


@lru_cache(maxsize=None)
def parser(lang: str) -> Parser:
    return tslp.get_parser(lang)


def prefetch() -> list[str]:
    """서버 시작 시 문법을 미리 받아 둔다 (최초 1회 다운로드)."""
    for g in GRAMMARS:
        parser(g)
    return list(GRAMMARS)


def parse(lang: str, text: str) -> Node:
    return parser(lang).parse(text.encode("utf-8")).root_node


def txt(node: Node | None) -> str:
    if node is None:
        return ""
    return node.text.decode("utf-8", "replace") if node.text is not None else ""


def line(node: Node) -> int:
    return node.start_point.row + 1


def end_line(node: Node) -> int:
    return node.end_point.row + 1


def field(node: Node | None, name: str) -> Node | None:
    return node.child_by_field_name(name) if node is not None else None


def walk(node: Node, skip: frozenset[str] = frozenset()) -> Iterator[Node]:
    """전위 순회. skip에 있는 타입의 하위는 내려가지 않는다(노드 자체는 반환)."""
    stack = [node]
    while stack:
        n = stack.pop()
        yield n
        if n is not node and n.type in skip:
            continue
        stack.extend(reversed(n.children))


def string_value(node: Node | None) -> str | None:
    """문자열 / 템플릿 문자열 리터럴의 값. 템플릿 치환(${...})은 ':param'으로 바꾼다."""
    if node is None:
        return None
    t = node.type
    if t in ("string", "string_literal"):
        s = txt(node)
        return s[1:-1] if len(s) >= 2 else s
    if t == "template_string":
        out = []
        for ch in node.children:
            if ch.type == "template_substitution":
                out.append(":param")
            elif ch.type in ("string_fragment", "escape_sequence"):
                out.append(txt(ch))
        return "".join(out)
    if t == "binary_expression":
        parts = [string_value(field(node, "left")), string_value(field(node, "right"))]
        if all(p is None for p in parts):
            return None
        return "".join(p if p is not None else ":param" for p in parts)
    return None
