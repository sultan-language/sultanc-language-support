# SultanC for Visual Studio Code

Language support for [SultanC](https://github.com/sultan-language), the Arabic-first systems programming language. It runs the native SultanC language server and offers an optional Arabic-first RTL editor.

## Features

All semantic features come from `sultanc-analyzer`, which runs the compiler's own frontend. The extension never parses SultanC itself.

| Feature | Notes |
|---|---|
| Diagnostics | Compiler diagnostics in **Arabic or English** (per file, or set `sultanc.diagnostics.language`) for the files you have open, live as you type. An error in an imported module shows at the top of the file as information, with its location. Unused imports, unused variables and dead code are warnings, faded in the text editor |
| Check on save | As rust-analyzer's `cargo check`: after each save the server runs `sultanc check` on the project (`src/main.sn` or `main.sn` of each folder or of each Supax package, a workspace's members included; or `sultanc.check.entries`) and shows its errors in **files you have not opened**, in each file's language. Turn off with `sultanc.checkOnSave`. |
| Code lens | **▶︎ Run Test** above each test (runs it in the Test Explorer); optional **N references** above declarations (`sultanc.lens.references`) |
| Hover | Signature as written, doc comment (`//` block above the declaration), full record/enum body. Types are shown in the file's language (`int` / `عدد`), with a link to the definition |
| Completion | Names in scope with their original spelling; `Enum.` → constructors, `value.` → record fields; keywords in the file's language |
| Signature help | Declaration as written, with named parameters, while you type `(` and `,` |
| Navigation | Go to definition/declaration, **implementation** (a declaration written once per target: `@@cfg(target_os = "…")`), find references, document highlight, call and type hierarchy |
| Symbols | Outline, breadcrumbs, workspace symbol search (fuzzy; Alef forms and Kashida match as the compiler resolves names) |
| Rename | Project-wide, with prepare-rename |
| Semantic highlighting | Functions, types, records, enums, constructors, parameters, variables |
| Folding / selection | Blocks, comment and import groups; smart expand-selection |
| Import links | `import "file.sn"` and `import std.io.println` open the module |
| Code actions | Compiler quick fixes (including **add missing import** and **add missing match arms**, from the compiler's suggestions); **Organize Imports** (sort, remove duplicates and unused imports); **Extract into variable**; **Inline variable**; **invert `إذا` and swap branches**; **add `وإلا`**. Each refactoring is re-checked by the compiler before it is offered |
| Inlay hints | Parameter names at call sites; types of match-pattern and loop bindings; closing brace hints after long declarations (`} // def main`, `sultanc.inlayHints.closingBraceHints.*`) |
| Format on type | With `"editor.formatOnType": true`: `;` formats the line, `}` the block, with the compiler's formatter |
| Debugging | **F5** or the 🐞 Debug lens builds the file with `sultanc -O0` (as `cargo build`'s debug profile; Run and Test keep the default level) and debugs it with gdb 14+ (`gdb -i=dap`) or `lldb-dap`; breakpoints, stepping and stack frames in `.sn` files |
| Indentation | Enter keeps the current line's indentation and goes one level in after `{`; `}` returns to its block's level |

Hover, completion and signature help keep answering while the file has syntax errors: the server falls back to the last clean analysis.

## Setup

The extension uses the SultanC toolchain installed on your machine, as other language extensions use theirs: the compiler and the language server are installed together, so the server always analyses with the same compiler and standard library you build with.

1. Install the compiler with Supax's installer (`~/.supax/bin/sultanc`).
2. Install the language server next to it: `sultanc-analyzer/tools/install.sh` ([how](https://github.com/sultan-language/sultanc-analyzer#install)), which writes `~/.supax/bin/sultanc-analyzer`.

The extension then finds both on its own. When the server is missing it says so, with a link to these steps; editing still gets syntax highlighting and the RTL editor.

### Where the extension looks

The language server, in this order:

1. `sultanc.server.path`;
2. `build/sultanc-analyzer` in a workspace folder or one of its subfolders (a SultanC checkout you are working on);
3. `$SULTANC_HOME/build/sultanc-analyzer`;
4. the toolchain: `$SUPAX_HOME/bin/sultanc-analyzer` (default `~/.supax/bin`);
5. `sultanc-analyzer` on `PATH`.

The compiler (Run, Check, Build, tests, debugging, check on save): `sultanc.compiler.path`, `<home>/build/sultanc`, `$SULTANC`, `$SUPAX_HOME/bin/sultanc` (default `~/.supax/bin`), then `sultanc` on `PATH`.

The server analyses with the standard library next to it (`~/.supax/lib/sultanc/library` for the toolchain, `library/` for a checkout), as the compiler does. `sultanc.home` overrides it.

The status bar item shows the server state, version, server path and SultanC home. Click it for the command menu.

## Settings

| Setting | Default | |
|---|---|---|
| `sultanc.server.path` | `""` | Path to `sultanc-analyzer`; empty uses the installed toolchain (see Setup) |
| `sultanc.home` | `""` | SultanC home (the server's working directory) |
| `sultanc.compiler.path` | `""` | The `sultanc` compiler for Run, Check, Build, tests, debugging and the check on save |
| `sultanc.supax.path` | `""` | The `supax` the server reads package graphs with; empty uses `PATH`, then `~/.supax/bin/supax` |
| `sultanc.checkOnSave` | `true` | Check the project after each save |
| `sultanc.check.entries` | `[]` | Entry files of that check; empty finds them (see above) |
| `sultanc.lens.run` | `true` | "▶︎ Run · Debug" above the program entry and "▶︎ Run Test · Debug" above each test |
| `sultanc.lens.references` | `false` | Reference counts above declarations |
| `sultanc.inlayHints.closingBraceHints.enable` / `.minLines` | `true` / `25` | Closing brace hints, and the length a declaration needs to get one |
| `sultanc.diagnostics.language` | `auto` | `auto` follows each file's surface language; `ar`; `en` |
| `sultanc.trace.server` | `off` | JSON-RPC trace in the output channel |
| `sultanc.debug.debugger` | `auto` | `gdb`, `lldb`, or `auto` (lldb on macOS, gdb elsewhere) |
| `sultanc.debug.gdbPath` / `sultanc.debug.lldbDapPath` | `""` | Debugger executables; empty uses PATH |
| `sultanc.editor.*` | | RTL editor presentation (direction, font, line numbers) |
| `sultanc.editor.palette` | `catppuccin` | RTL editor colours: `catppuccin` (Macchiato, or Latte in a light theme), or `vscode` to take them from the open theme |

## RTL editor

**Reopen in RTL Editor** (editor title bar) opens the Arabic-first editor:

- Arabic lines render RTL;
- English identifiers stay intact LTR runs;
- source bytes are never altered;
- a breadcrumb bar shows the symbols around the cursor (click to jump);
- **Alt+F12** peeks the definition in place (Escape closes, **Open** goes there);
- F12 definition, Shift+F12 references, F2 rename, Cmd/Ctrl+. code actions, Cmd/Ctrl+Shift+O symbols.

The editor shares the same `TextDocument` and language server, so hover, completion, navigation, rename and diagnostics are available in both editors.

## Development

```bash
npm install
npm test                # unit tests (node --test)
npm run sync-grammar    # copy grammar + metadata from the repository root
npm run package         # dist/sultanc.vsix
```

## Other editors

The language server works in any LSP editor (Neovim, Helix, Emacs, Sublime Text). See `docs/EDITORS.md` in the sultanc-analyzer repository.
