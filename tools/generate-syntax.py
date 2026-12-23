#!/usr/bin/env python3
"""Generate SultanC editor metadata from compiler-owned lexical registries.

The compiler remains the only syntax authority. This script intentionally
contains presentation classifications only; it never invents keyword/operator
spellings (the few contextual words that only the parser spells are checked
against its source). Both the VS Code extension and GitHub TextMate grammar are generated
from the same registry input.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from typing import Iterable, Sequence

TOKEN_RE = re.compile(r'^SULTANC__TOKEN__\(\s*([A-Z0-9_]+)\s*,\s*"([^"]*)"\s*,\s*([A-Za-z_]+)\s*,\s*([A-Za-z_]+)\s*,\s*([A-Za-z_]+)\s*\)')
KEYWORD_RE = re.compile(r'^SULTANC__KEYWORD__\(\s*([A-Z0-9_]+)\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)')
BOOL_RE = re.compile(r'^SULTANC__BOOL_KEYWORD__\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*([01])\s*\)')
OPERATOR_RE = re.compile(r'^SULTANC__OPERATOR__\(\s*([A-Z0-9_]+)\s*,\s*"([^"]*)"\s*\)')
NORMALIZED_RE = re.compile(r'SULTANC__IDENTIFIER_NORMALIZED_SCALAR__\(0x([0-9A-Fa-f]+),\s*0x([0-9A-Fa-f]+)\)')
CONTEXTUAL_RE = re.compile(r'^SULTANC__CONTEXTUAL_RESERVED__\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)')
CONTEXTUAL_TYPE_RE = re.compile(r'^SULTANC__TYPE_CONTEXTUAL__\(\s*([A-Z0-9_]+)\s*,\s*[A-Za-z_]+\s*,\s*"[^"]*"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)')
IGNORED_RE = re.compile(r'SULTANC__IDENTIFIER_IGNORED_SCALAR__\(0x([0-9A-Fa-f]+)\)')
START_RANGE_RE = re.compile(r'SULTANC__IDENTIFIER_START_RANGE__\(0x([0-9A-Fa-f]+),\s*0x([0-9A-Fa-f]+)\)')
START_SCALAR_RE = re.compile(r'SULTANC__IDENTIFIER_START_SCALAR__\(0x([0-9A-Fa-f]+)\)')
REST_RANGE_RE = re.compile(r'SULTANC__IDENTIFIER_REST_RANGE__\(0x([0-9A-Fa-f]+),\s*0x([0-9A-Fa-f]+)\)')
REST_SCALAR_RE = re.compile(r'SULTANC__IDENTIFIER_REST_SCALAR__\(0x([0-9A-Fa-f]+)\)')

# Editor-only presentation groups. Spellings still come exclusively from
# token_registry.def. Every Active keyword belongs to one group: a new compiler
# keyword stops the generator until it is classified here.
GROUPS = {
    "control": {"IF", "ELSE", "RETURN", "WHILE", "FOR", "BREAK", "CONTINUE", "MATCH", "WITH"},
    "storage": {"LET", "TYPE", "ALIAS", "STRUCT", "ENUM", "TRAIT", "MODULE", "EXTERN"},
    "functionKeyword": {"FUNCTION_DEF", "FUNCTION_TYPE"},
    "modifier": {"MUTABLE"},
    "keyword": {"FROM", "IMPORT", "IMPL", "UNSAFE", "PUBLIC", "COMPTIME", "DYN", "OF", "AS"},
    "numericType": {
        "INT", "UINT", "I8", "I16", "I32", "I64", "I128", "U8", "U16", "U32", "U64", "U128", "F32", "F64",
    },
    "type": {"ANY", "BOOL", "STRING", "STR", "CHAR", "VOID", "SLICE_OPERATOR", "BOX_OPERATOR"},
    "literal": {"LIT_UNDEF"},
}
# Lexed as Active but rejected everywhere by the parser (parser/statements.sn,
# parser/declarations.sn: SultanC has no inline assembly), so it is shown as
# the reserved words are.
REJECTED = {"ASSEMBLY"}
# Catppuccin colours these only by the second scope: the token has both.
MODULE_NAME = "entity.name.namespace.sultanc entity.name.module.rust"
ANGLE = "punctuation.brackets.angle.sultanc punctuation.brackets.angle.rust"
PARAMETER = "meta.function.definition.rust variable.other.parameter.sultanc variable.other.rust"
METAVARIABLE = "variable.other.metavariable.name.sultanc variable.other.metavariable.name.rust"
DECLARATION_NAME_KIND = {
    "FUNCTION_DEF": "function", "LET": "variable",
    "TYPE": "type", "ALIAS": "type", "STRUCT": "type", "ENUM": "type", "TRAIT": "type",
    "MODULE": "module",
}

# Words the lexer reads as identifiers and the parser gives a meaning in one
# position. The two registries name some of them (SULTANC__CONTEXTUAL_RESERVED__,
# SULTANC__TYPE_CONTEXTUAL__); the others are spelled only in the parser, so
# each is listed with the source that owns it and is checked against it.
CONTEXTUAL_RESERVED = {"self": "SELF", "Self": "SELF_TYPE", "in": "IN", "macro": "MACRO"}
PARSER = "compiler/sultanc_parse/src/parser"
MACRO_EXPANSION = "compiler/sultanc_expand/src/expansion.sn"
PARSER_WORDS = [
    ("WHERE", "where", "حيث", f"{PARSER}/declarations.sn"),
    ("OPAQUE", "opaque", "معتم", f"{PARSER}/declarations.sn"),
    ("AUTO", "auto", "تلقائية", f"{PARSER}/declarations.sn"),
    ("LINK", "link", "اربط", f"{PARSER}/declarations.sn"),
    ("MOVE", "move", "انقل", f"{PARSER}/expressions.sn"),
    ("QUOTE", "quote", "اقتبس", f"{PARSER}/macros.sn"),
    ("SIMD", "simd", "حزمة", f"{PARSER}/types.sn"),
    ("REST", "rest", "بقية", f"{PARSER}/patterns.sn"),
    ("NONE", "none", "لا_شيء", f"{PARSER}/patterns.sn"),
    ("SOME", "some", "موجود", f"{PARSER}/patterns.sn"),
    ("OK", "ok", "نجح", f"{PARSER}/patterns.sn"),
    ("ERR", "err", "فشل", f"{PARSER}/patterns.sn"),
]
# What `$name: kind` in a macro's rule may capture.
FRAGMENT_KINDS = [
    ("expr", "تعبير"), ("ident", "اسم"), ("type", "نوع"), ("pattern", "نمط"), ("block", "كتلة"),
    ("literal", "صريح"), ("stmt", "جملة"), ("item", "تصريح"), ("tokens", "رموز"),
]


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def classify(token: str, lifecycle: str) -> str:
    if lifecycle == "Future_Reserved" or token in REJECTED:
        return "reserved"
    for group, members in GROUPS.items():
        if token in members:
            return group
    raise SystemExit(f"keyword {token} is new in the compiler: classify it in GROUPS")


def parse_contextual_words(root: Path, registry: str, types: str) -> list[dict]:
    words: list[dict] = []
    for raw in registry.splitlines():
        if match := CONTEXTUAL_RE.match(raw.strip()):
            english, arabic = match.groups()
            if english not in CONTEXTUAL_RESERVED:
                raise SystemExit(f"contextual word `{english}` is new in the compiler: name it in CONTEXTUAL_RESERVED")
            words.append({"word": CONTEXTUAL_RESERVED[english], "english": english, "arabic": arabic})
    for raw in types.splitlines():
        if match := CONTEXTUAL_TYPE_RE.match(raw.strip()):
            word, english, arabic = match.groups()
            words.append({"word": word, "english": english, "arabic": arabic})
    expected = set(CONTEXTUAL_RESERVED.values()) | {"OPTION", "RESULT", "VECTOR"}
    if {entry["word"] for entry in words} != expected:
        raise SystemExit("the compiler's contextual words changed: update CONTEXTUAL_RESERVED and the grammars")
    for word, english, arabic, source in PARSER_WORDS:
        require_spellings(root, source, english, arabic)
        words.append({"word": word, "english": english, "arabic": arabic})
    return words


def require_spellings(root: Path, source: str, *spellings: str) -> None:
    text = (root / source).read_text(encoding="utf-8")
    for spelling in spellings:
        if f"«{spelling}»" not in text:
            raise SystemExit(f"{source} no longer spells «{spelling}»")


def parse_ranges(pattern: re.Pattern[str], source: str) -> list[tuple[int, int]]:
    return [(int(a, 16), int(b, 16)) for a, b in pattern.findall(source)]


def parse_scalars(pattern: re.Pattern[str], source: str) -> list[int]:
    return [int(value, 16) for value in pattern.findall(source)]


def parse_identifier_policy(path: Path) -> dict:
    source = path.read_text(encoding="utf-8")
    start_ranges = parse_ranges(START_RANGE_RE, source)
    start_scalars = parse_scalars(START_SCALAR_RE, source)
    if not start_ranges and not start_scalars:
        raise SystemExit("identifier policy has no identifier-start declarations")
    return {
        "source": source,
        "sha256": sha256_text(source),
        "ignored": parse_scalars(IGNORED_RE, source),
        "normalized": parse_ranges(NORMALIZED_RE, source),
        "startRanges": start_ranges,
        "startScalars": start_scalars,
        "restRanges": parse_ranges(REST_RANGE_RE, source),
        "restScalars": parse_scalars(REST_SCALAR_RE, source),
    }


def parse_registry(root: Path, path: Path, types_path: Path, policy: dict) -> dict:
    source = path.read_text(encoding="utf-8")
    types = types_path.read_text(encoding="utf-8")
    tokens: dict[str, dict] = {}
    keywords: list[dict] = []
    booleans: list[dict] = []
    operators: list[dict] = []

    for raw in source.splitlines():
        line = raw.strip()
        if match := TOKEN_RE.match(line):
            name, selfhost, lexical_class, lifecycle, payload = match.groups()
            tokens[name] = {
                "name": name,
                "selfhostName": selfhost,
                "lexicalClass": lexical_class,
                "lifecycle": lifecycle,
                "payload": payload,
            }
        elif match := KEYWORD_RE.match(line):
            name, english, arabic = match.groups()
            keywords.append({"token": name, "english": english, "arabic": arabic})
        elif match := BOOL_RE.match(line):
            english, arabic, value = match.groups()
            booleans.append({"english": english, "arabic": arabic, "value": int(value)})
        elif match := OPERATOR_RE.match(line):
            name, spelling = match.groups()
            operators.append({"token": name, "spelling": spelling})

    if not tokens or not keywords or not operators:
        raise SystemExit("token registry appears incomplete")
    missing = [entry["token"] for entry in keywords + operators if entry["token"] not in tokens]
    if missing:
        raise SystemExit(f"registry references unknown token(s): {missing}")

    groups = {name: [] for name in (
        "control", "storage", "functionKeyword", "modifier", "keyword", "numericType",
        "type", "literal", "reserved",
    )}
    keyword_entries: list[dict] = []
    declaration_names: dict[str, str] = {}
    all_spellings: list[str] = []

    for entry in keywords:
        lifecycle = tokens[entry["token"]]["lifecycle"]
        group = classify(entry["token"], lifecycle)
        full = {**entry, "group": group, "lifecycle": lifecycle}
        keyword_entries.append(full)
        for spelling in (entry["english"], entry["arabic"]):
            groups[group].append(spelling)
            all_spellings.append(spelling)
            if entry["token"] in DECLARATION_NAME_KIND:
                declaration_names[spelling] = DECLARATION_NAME_KIND[entry["token"]]

    for entry in booleans:
        for spelling in (entry["english"], entry["arabic"]):
            groups["literal"].append(spelling)
            all_spellings.append(spelling)

    duplicates = sorted({value for value in all_spellings if all_spellings.count(value) > 1})
    if duplicates:
        raise SystemExit(f"duplicate canonical keyword spelling(s): {duplicates}")

    for values in groups.values():
        values[:] = sorted(dict.fromkeys(values), key=lambda item: (-len(item), item))

    for english, arabic in FRAGMENT_KINDS:
        require_spellings(root, MACRO_EXPANSION, english, arabic)

    range_objects = lambda ranges: [{"start": a, "end": b} for a, b in ranges]
    return {
        "schemaVersion": 1,
        "generatedFrom": {
            "tokenRegistry": str(path.name),
            "tokenRegistrySha256": sha256_text(source),
            "typeRegistry": str(types_path.name),
            "typeRegistrySha256": sha256_text(types),
            "identifierPolicy": str("identifier_policy_registry.def"),
            "identifierPolicySha256": policy["sha256"],
        },
        "identifierPolicy": {
            "ignoredCodepoints": policy["ignored"],
            "normalizedCodepoints": [{"from": a, "to": b} for a, b in policy["normalized"]],
            "startRanges": range_objects(policy["startRanges"]),
            "startScalars": policy["startScalars"],
            "restRanges": range_objects(policy["restRanges"]),
            "restScalars": policy["restScalars"],
        },
        "keywords": keyword_entries,
        "contextualWords": parse_contextual_words(root, source, types),
        "fragmentKinds": [{"english": english, "arabic": arabic} for english, arabic in FRAGMENT_KINDS],
        "booleanLiterals": booleans,
        "groups": groups,
        "declarationNames": declaration_names,
        "operators": [entry["spelling"] for entry in operators],
        "operatorEntries": operators,
    }


def onig_scalar(value: int) -> str:
    return rf"\x{{{value:X}}}"


def onig_class(ranges: Sequence[tuple[int, int]], scalars: Sequence[int]) -> str:
    pieces = [rf"{onig_scalar(a)}-{onig_scalar(b)}" for a, b in ranges]
    pieces += [onig_scalar(value) for value in scalars]
    return "[" + "".join(pieces) + "]"


def flexible_spelling(word: str, ignored: Sequence[int]) -> str:
    """Match keyword spellings under compiler identifier identity (e.g. Kashida)."""
    if not ignored:
        return re.escape(word)
    gap = "(?:" + "|".join(onig_scalar(value) for value in ignored) + ")*"
    return gap + gap.join(normalized_char(char) for char in word) + gap


# canonical scalar -> every scalar sharing its identity (Alef variants).
NORMALIZED: dict[int, list[int]] = {}


def normalized_char(char: str) -> str:
    variants = NORMALIZED.get(ord(char))
    if not variants:
        return re.escape(char)
    return "[" + "".join(onig_scalar(value) for value in [ord(char)] + variants) + "]"


def alternation(words: Iterable[str], ignored: Sequence[int]) -> str:
    parts = [flexible_spelling(word, ignored) for word in words]
    parts.sort(key=lambda item: (-len(item), item))
    return "(?:" + "|".join(parts) + ")"


def bounded(words: Iterable[str], ignored: Sequence[int], identifier_rest: str) -> str:
    return rf"(?<!{identifier_rest}){alternation(words, ignored)}(?!{identifier_rest})"


def operator_regex(operators: Iterable[str]) -> str:
    values = sorted(dict.fromkeys(operators), key=lambda item: (-len(item), item))
    return "(?:" + "|".join(re.escape(value) for value in values) + ")"


def generate_grammar(surface: dict) -> dict:
    policy = surface["identifierPolicy"]
    ignored = policy["ignoredCodepoints"]
    NORMALIZED.clear()
    for entry in policy.get("normalizedCodepoints", []):
        NORMALIZED.setdefault(entry["to"], []).append(entry["from"])
    start_ranges = [(x["start"], x["end"]) for x in policy["startRanges"]]
    rest_ranges = [(x["start"], x["end"]) for x in policy["restRanges"]]
    start_scalars = list(policy["startScalars"]) + list(ignored)
    rest_scalars = list(policy["restScalars"]) + start_scalars
    start_class = onig_class(start_ranges, start_scalars)
    rest_class = onig_class(start_ranges + rest_ranges, rest_scalars)
    identifier = rf"{start_class}{rest_class}*"

    def words(spellings: Iterable[str]) -> str:
        return bounded(spellings, ignored, rest_class)

    def tokens(*names: str) -> str:
        return words(spelling for entry in surface["keywords"] if entry["token"] in names
                     for spelling in (entry["english"], entry["arabic"]))

    def contextual(*names: str) -> str:
        return words(spelling for entry in surface["contextualWords"] if entry["word"] in names
                     for spelling in (entry["english"], entry["arabic"]))

    reserved = words(spelling for group in surface["groups"].values() for spelling in group)
    name = rf"(?!{reserved}){identifier}"

    def declaration(names: Sequence[str], keyword_scope: str, name_scope: str) -> dict:
        return {
            "match": rf"({tokens(*names)})\s+({identifier})",
            "captures": {"1": {"name": keyword_scope}, "2": {"name": name_scope}},
        }

    def region(token: str, keyword_scope: str, name_scope: str, end: str, *first: str, after: str = "") -> dict:
        """A declaration whose name is followed by types, up to `end`."""
        captures = {"1": {"name": keyword_scope}, "2": {"name": name_scope}}
        if after:
            captures["3"] = {"name": "keyword.operator.sultanc"}
        return {
            "begin": rf"({tokens(token)})\s+({identifier}){after}",
            "beginCaptures": captures,
            "end": end,
            "patterns": [{"include": rule} for rule in (*first, "#types")],
        }

    digits = "[0-9](?:_?[0-9])*"
    exponent = f"[eE][+-]?{digits}"
    patterns: list[dict] = [
        {"include": "#comments"},
        {"include": "#guillemetStrings"},
        {"include": "#doubleStrings"},
        {"include": "#characters"},
        {"include": "#lifetimes"},
        {"include": "#attributes"},
        # Macros: `$name: kind`, `$name`, `macro NAME {`, `name!(...)`, `quote {`.
        {
            "match": rf"(\${identifier})\s*(:)\s*({words(s for kind in surface['fragmentKinds'] for s in (kind['english'], kind['arabic']))})",
            "captures": {
                "1": {"name": METAVARIABLE},
                "2": {"name": "keyword.operator.sultanc"},
                "3": {"name": "variable.other.metavariable.specifier.sultanc"},
            },
        },
        {
            "name": METAVARIABLE,
            "match": rf"\${identifier}",
        },
        {
            "match": rf"({contextual('MACRO')})\s+({name})(?=\s*\{{)",
            "captures": {"1": {"name": "keyword.other.macro.sultanc"}, "2": {"name": "entity.name.function.macro.sultanc"}},
        },
        {
            "match": rf"({name})\s*(!)(?=\s*[(\[{{])",
            "captures": {"1": {"name": "entity.name.function.macro.sultanc"}, "2": {"name": "entity.name.function.macro.sultanc"}},
        },
        {"name": "keyword.other.sultanc", "match": rf"{contextual('QUOTE')}(?=\s*\{{)"},
        # `from a.b import c;`: the modules, then the names taken from them.
        {
            "begin": tokens("FROM"),
            "beginCaptures": {"0": {"name": "keyword.other.sultanc"}},
            "end": rf"(?={tokens('IMPORT')}|;)",
            "patterns": [{"name": "entity.name.namespace.sultanc", "match": identifier}, {"include": "#operators"}],
        },
        {
            "begin": tokens("IMPORT"),
            "beginCaptures": {"0": {"name": "keyword.other.sultanc"}},
            "end": "(?=;)",
            "patterns": [
                {"include": "#comments"},
                {"include": "#guillemetStrings"},
                {"include": "#doubleStrings"},
                {"name": "keyword.other.sultanc", "match": tokens("AS")},
                {"name": "entity.name.namespace.sultanc", "match": rf"{identifier}(?=\s*\.)"},
                {"name": "entity.name.type.sultanc", "match": identifier},
                {"include": "#operators"},
            ],
        },
        # `module NAME { ar: NAME };`: the module's name in each language.
        {
            "begin": rf"({tokens('MODULE')})\s+({identifier})",
            "beginCaptures": {"1": {"name": "storage.type.sultanc"}, "2": {"name": MODULE_NAME}},
            "end": "(?=;)",
            "patterns": [
                {"include": "#comments"},
                {"name": "variable.other.sultanc", "match": rf"{identifier}(?=\s*:)"},
                {"name": MODULE_NAME, "match": identifier},
                {"include": "#operators"},
            ],
        },
        # After one `.` any word is a name, the reserved ones too (`std.string`).
        {
            "match": rf"(?<!\.)(\.)(?!\.)\s*({identifier})(?=\()",
            "captures": {"1": {"name": "keyword.operator.sultanc"}, "2": {"name": "entity.name.function.sultanc"}},
        },
        {
            "match": rf"(?<!\.)(\.)(?!\.)\s*({identifier})(?!\s*!|{rest_class}|\()",
            "captures": {"1": {"name": "keyword.operator.sultanc"}, "2": {"name": "variable.other.sultanc"}},
        },
        region("FUNCTION_DEF", "keyword.other.fn.sultanc", "entity.name.function.sultanc", r"(?=[{;=])", "#parameters"),
        region("LET", "storage.type.sultanc", "variable.other.sultanc", "(?=:=|=|;)", after=r"\s*(:)(?!=)"),
        region("STRUCT", "storage.type.sultanc", "entity.name.type.sultanc", r"(?<=\})|(?=;)"),
        region("ENUM", "storage.type.sultanc", "entity.name.type.sultanc", r"(?<=\})|(?=;)"),
        region("TRAIT", "storage.type.sultanc", "entity.name.type.sultanc", r"(?=[{;])"),
        region("TYPE", "storage.type.sultanc", "entity.name.type.sultanc", "(?=;)"),
        {
            "begin": rf"{tokens('IMPL')}",
            "beginCaptures": {"0": {"name": "keyword.other.sultanc"}},
            "end": r"(?=[{;])",
            "patterns": [{"include": "#types"}],
        },
        {"include": "#closure"},
        declaration(["ALIAS"], "storage.type.sultanc", "entity.name.type.sultanc"),
        declaration(["LET"], "storage.type.sultanc", "variable.other.sultanc"),
        # `value as TYPE`
        {
            "match": rf"({tokens('AS')})\s+([&*]*)((?:{tokens('MUTABLE')}\s+)?{name})(?!\s*\.)",
            "captures": {
                "1": {"name": "keyword.other.sultanc"},
                "2": {"name": "keyword.operator.sultanc"},
                "3": {"patterns": [{"include": "#types"}]},
            },
        },
        # `for pattern in values`, written on one line. The other `for`s (a
        # counting loop's, an impl's) hold no `in`.
        {
            "begin": rf"({tokens('FOR')})(?=\s[^;]*{contextual('IN')})",
            "beginCaptures": {"1": {"name": "keyword.control.sultanc"}},
            "end": rf"({contextual('IN')})|$",
            "endCaptures": {"1": {"name": "keyword.control.sultanc"}},
            "patterns": [{"include": "$self"}],
        },
        {"include": "#contextualWords"},
        {"include": "#numbers"},
        {"name": "entity.name.function.sultanc", "match": rf"{name}(?=\()"},
    ]

    scope_for_group = {
        "control": "keyword.control.sultanc",
        "storage": "storage.type.sultanc",
        "functionKeyword": "keyword.other.fn.sultanc",
        "modifier": "storage.modifier.mut.sultanc",
        "keyword": "keyword.other.sultanc",
        "numericType": "support.type.primitive.numeric.sultanc",
        "type": "entity.name.type.primitive.sultanc",
        "literal": "constant.language.bool.sultanc",
        "reserved": "keyword.other.reserved.sultanc",
    }
    patterns += [{"include": "#keywords"}, {"include": "#operators"}]

    string_escape = r'\\(?:[nrt\\"]|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})'
    char_escape = r"\\(?:[nrt\\']|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})"
    return {
        "$schema": "https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json",
        "name": "SultanC",
        "scopeName": "source.sultanc",
        "fileTypes": ["sn"],
        "patterns": patterns,
        "repository": {
            "comments": {"patterns": [{
                "name": "comment.line.double-slash.sultanc",
                "begin": "//",
                "beginCaptures": {"0": {"name": "punctuation.definition.comment.sultanc"}},
                "end": "$",
            }]},
            "lifetimes": {"patterns": [
                # `'a`: tried after the character literals, as the lexer does.
                {
                    "name": "entity.name.type.lifetime.sultanc",
                    "match": rf"(')(?:{identifier})",
                    "captures": {"1": {"name": "punctuation.definition.lifetime.sultanc"}},
                },
            ]},
            "attributes": {"patterns": [
                # `@public` is the modifier; every other `@name` / `@@name` is an attribute.
                {
                    "match": rf"(@)\s*({tokens('PUBLIC')})",
                    "captures": {
                        "1": {"name": "punctuation.definition.attribute.sultanc"},
                        "2": {"name": "keyword.other.sultanc"},
                    },
                },
                {
                    "name": "entity.name.type.attribute.sultanc",
                    "match": rf"@@?\s*{identifier}(?:\s*\.\s*{identifier})*",
                },
            ]},
            "contextualWords": {"patterns": [
                # Words with a meaning in one position: each is matched with what
                # follows it there and stays an ordinary name elsewhere.
                {"name": "keyword.other.sultanc", "match": rf"{contextual('WHERE')}(?=\s+{name}|\s*$)"},
                {"name": "keyword.other.sultanc", "match": rf"{contextual('AUTO')}(?=\s+{tokens('TRAIT')})"},
                {"name": "keyword.other.sultanc", "match": rf"{contextual('MOVE')}(?=\s+{tokens('FUNCTION_TYPE')})"},
                {"name": "keyword.other.sultanc", "match": rf"{contextual('LINK')}(?=\s*[\"«])"},
                {"name": "keyword.other.sultanc", "match": rf"{contextual('REST')}(?=\s+{name})"},
                {"name": "entity.name.type.sultanc", "match": rf"{contextual('SIMD')}(?=\s*<)"},
                {
                    "name": "entity.name.type.sultanc",
                    "match": rf"{contextual('OPTION', 'RESULT', 'VECTOR')}(?=\s+(?!{tokens('AS', 'WITH', 'IF')}|{contextual('IN')}){start_class}|\s+[&*](?=\S)|\s+\(|\s+\[\]|\s*\.\s*{contextual('NONE', 'SOME', 'OK', 'ERR')})",
                },
                {"name": "variable.language.this.sultanc", "match": contextual("SELF")},
                {"name": "variable.language.this.sultanc", "match": contextual("SELF_TYPE")},
            ]},
            "numbers": {"patterns": [
                {"name": "constant.numeric.hex.sultanc", "match": rf"(?<!{rest_class})0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*(?!{rest_class})"},
                {"name": "constant.numeric.binary.sultanc", "match": rf"(?<!{rest_class})0b[01](?:_?[01])*(?!{rest_class})"},
                {"name": "constant.numeric.float.sultanc", "match": rf"(?<!{rest_class}){digits}(?:\.{digits}(?:{exponent})?|{exponent})(?!{rest_class})"},
                {"name": "constant.numeric.integer.sultanc", "match": rf"(?<!{rest_class}){digits}(?!{rest_class})"},
                # `_5` is reserved by the lexer; `_` alone matches anything.
                {"name": "keyword.other.reserved.sultanc", "match": rf"(?<!{rest_class})_[0-9]+(?!{rest_class})"},
                {"name": "variable.other.sultanc", "match": rf"(?<!{rest_class})_(?!{rest_class})"},
            ]},
            "keywords": {"patterns": [
                {"name": scope, "match": words(surface["groups"][group])} for group, scope in scope_for_group.items()
            ]},
            # Delimiters are punctuation; every other operator is one.
            "operators": {"patterns": [
                {"name": "punctuation.brackets.sultanc", "match": r"[(){}\[\]]"},
                {"name": "punctuation.separator.sultanc", "match": "[;,،]"},
                {"name": "keyword.operator.sultanc", "match": operator_regex(surface["operators"])},
            ]},
            # Where a type stands, a plain name is one.
            "types": {"patterns": [
                {"include": "#comments"},
                {"include": "#attributes"},
                {"include": "#lifetimes"},
                {"include": "#record"},
                {"include": "#closure"},
                {"name": "keyword.other.sultanc", "match": rf"{contextual('OPAQUE')}(?=\s*;)"},
                {"include": "#contextualWords"},
                {"include": "#keywords"},
                {"include": "#numbers"},
                {"name": "entity.name.namespace.sultanc", "match": rf"{name}(?=\s*\.)"},
                {"name": "entity.name.type.sultanc", "match": name},
                {"name": ANGLE, "match": "[<>]"},
                {"include": "#operators"},
            ]},
            "record": {
                "begin": r"\{",
                "beginCaptures": {"0": {"name": "punctuation.brackets.sultanc"}},
                "end": r"\}",
                "endCaptures": {"0": {"name": "punctuation.brackets.sultanc"}},
                "patterns": [
                    {"name": "variable.other.sultanc", "match": rf"{identifier}(?=\s*:)"},
                    {"name": "entity.name.function.sultanc", "match": rf"{name}(?=\()"},
                    {"include": "#types"},
                ],
            },
            "parameters": {
                "begin": r"\(",
                "beginCaptures": {"0": {"name": "punctuation.brackets.sultanc"}},
                "end": r"\)",
                "endCaptures": {"0": {"name": "punctuation.brackets.sultanc"}},
                "patterns": [
                    {"name": "variable.language.this.sultanc", "match": rf"{contextual('SELF')}(?=\s*:)"},
                    {"name": PARAMETER, "match": rf"{identifier}(?=\s*:|\s+{tokens('ALIAS')})"},
                    {
                        "begin": "=",
                        "beginCaptures": {"0": {"name": "keyword.operator.sultanc"}},
                        "end": r"(?=[,،)])",
                        "patterns": [{"include": "$self"}],
                    },
                    {"include": "#types"},
                ],
            },
            "closure": {
                "begin": rf"({tokens('FUNCTION_TYPE')})(?=\s*\()",
                "beginCaptures": {"1": {"name": "keyword.other.fn.sultanc"}},
                "end": r"(?=->|[{};,،=)])",
                "patterns": [{"include": "#parameters"}, {"include": "#types"}],
            },
            "stringEscapes": {"patterns": [{"name": "constant.character.escape.sultanc", "match": string_escape}]},
            "guillemetStrings": {
                "name": "string.quoted.other.guillemet.raw.sultanc",
                "begin": "«",
                "beginCaptures": {"0": {"name": "punctuation.definition.string.begin.sultanc"}},
                # A raw string spans lines, so only `»` ends it.
                "end": "»",
                "endCaptures": {"0": {"name": "punctuation.definition.string.end.sultanc"}},
                # Recursive inclusion mirrors SultanC's balanced raw-string lexer:
                # nested «...» pairs are part of the same raw string and backslashes
                # have no escape meaning here.
                "patterns": [{"include": "#guillemetStrings"}],
            },
            "doubleStrings": {
                "name": "string.quoted.double.sultanc",
                "begin": '"',
                "beginCaptures": {"0": {"name": "punctuation.definition.string.begin.sultanc"}},
                "end": '"|$',
                "endCaptures": {"0": {"name": "punctuation.definition.string.end.sultanc"}},
                "patterns": [{"include": "#stringEscapes"}],
            },
            "characters": {
                "name": "string.quoted.single.char.sultanc",
                "match": rf"'(?:({char_escape})|[^\\'\r\n])'",
                "captures": {"1": {"name": "constant.character.escape.sultanc"}},
            },
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("compiler", type=Path, help="root of a SultanC checkout")
    parser.add_argument("--surface", type=Path, required=True)
    parser.add_argument("--grammar", type=Path, required=True)
    args = parser.parse_args()

    registries = args.compiler / "tools" / "generate" / "registry"
    policy = parse_identifier_policy(registries / "identifier_policy_registry.def")
    surface = parse_registry(args.compiler, registries / "token_registry.def", registries / "type_registry.def", policy)
    grammar = generate_grammar(surface)
    args.surface.parent.mkdir(parents=True, exist_ok=True)
    args.grammar.parent.mkdir(parents=True, exist_ok=True)
    args.surface.write_text(json.dumps(surface, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.grammar.write_text(json.dumps(grammar, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"surface: {args.surface}")
    print(f"grammar: {args.grammar}")
    print(f"token registry sha256: {surface['generatedFrom']['tokenRegistrySha256']}")
    print(f"identifier policy sha256: {surface['generatedFrom']['identifierPolicySha256']}")


if __name__ == "__main__":
    main()
