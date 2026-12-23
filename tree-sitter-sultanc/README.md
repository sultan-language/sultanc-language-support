# tree-sitter-sultanc

Tree-sitter grammar for SultanC, for editor integration (highlighting,
folding, indentation, outline, text objects). It is not part of `std` or the
compiler, and it does no semantic analysis: names, types and diagnostics come
from sultanc-analyzer, which runs the compiler's own frontend.

## Compatibility with the compiler

- Keyword spellings are read from `../metadata/syntax-surface.json`, which
  `tools/sync-from-compiler.sh` generates from the compiler's
  `token_registry.def`, `type_registry.def` and
  `identifier_policy_registry.def`. Each keyword has its English spelling and
  its canonical Arabic spelling as node names; the Alef forms آ أ إ ا, which
  the compiler reads as one letter, are aliased to the canonical Arabic node
  (`إرجع` → `أرجع`). A renamed spelling (`بينما`, now `طالما`) is an
  identifier, as it is to the compiler.
- Identifiers use the compiler's identifier policy; they are never
  normalized or translated, so Arabic names stay exactly as written.
- Rules follow `compiler/sultanc_parse/src/parser` (precedence from
  `precedence.sn`, `as` binding tighter than unary operators, ranges binding
  looser than every operator, `>>` closing two type-argument lists, a match
  arm's bare value ending at the next `|`). Words with a meaning in one place
  only (`where`, `in`, `macro`, `rest`, `simd`, `option`, ...) are names
  elsewhere, and any reserved word is a name after `.`. The grammar is more
  permissive where strictness buys an editor nothing (statement expressions).
- A macro's rules and arguments are balanced token trees, as the compiler
  reads them before it expands the call.
- `«...»` raw strings nest; `src/scanner.c` matches them by depth.

`tests/verify_tree_sitter.py /path/to/SultanC` parses every `.sn` file in a
checkout and requires each file with a tree-sitter error to be rejected by the
lexer or the parser of `sultanc check` too.

Known difference: Kashida inside a keyword (`طـالما`) is a keyword for the
compiler (identifier identity ignores U+0640) but an identifier here, since
keyword tokens are strings.

## Error tolerance and incremental parsing

Errors stay local (a missing `;` is a `MISSING` node; a broken initializer
is an `ERROR` inside its `let`). The verification script also checks that an
edited reparse, reusing the old tree, matches a fresh parse.

## Development

```sh
npm install            # tree-sitter-cli 0.25.10
npx tree-sitter generate
npx tree-sitter test   # corpus trees + highlight assertions
python3 ../tools/generate-tree-sitter-queries.py   # editor query copies
python3 ../tests/verify_tree_sitter.py /path/to/SultanC
```

Queries in `queries/` use nvim-treesitter capture names; the generator writes
the Neovim, Helix and Zed copies under `../editors/`.
