; SultanC highlights. Capture names follow nvim-treesitter and patterns go
; from general to specific (a later match wins in Neovim, Helix and Zed); the
; Helix and Zed copies are renamed by tools/generate-tree-sitter-queries.py.
; Keyword lists between the GENERATED markers come from
; metadata/syntax-surface.json (the compiler's token registry).

(comment) @comment @spell

; ── Variables, fields, modules ─────────────────────────────────────────
(identifier) @variable
(field_expression field: (identifier) @property)
(field_initializer name: (identifier) @property)
(field_pattern name: (identifier) @property)
(named_argument name: (identifier) @variable.parameter)
(configuration_option name: (identifier) @property)
(constructor_pattern constructor: (identifier) @constructor)
(constructor_pattern type: (identifier) @type)
(binding_pattern (identifier) @variable)
(import_declaration module: (path (identifier) @module))
(import_declaration alias: (identifier) @module)
(from_import_declaration module: (path (identifier) @module))
(from_import_declaration name: (identifier) @function)
(from_import_declaration alias: (identifier) @function)
(module_declaration name: (identifier) @module)
(module_path (identifier) @module)
(module_spelling language: (identifier) @property)
(module_spelling spelling: (identifier) @module)
(alias_declaration name: (path (identifier) @type))
(const_declaration name: (identifier) @constant)
(attribute "@" @attribute)
(attribute path: (path (identifier) @attribute))
(wildcard_pattern) @character.special

; ── Literals ────────────────────────────────────────────────────────────
(integer) @number
(float) @number.float
(boolean) @boolean
(undefined) @constant.builtin
(character) @character
(string) @string
(raw_string) @string
(escape_sequence) @string.escape

; ── Types ───────────────────────────────────────────────────────────────
(primitive_type) @type.builtin
(opaque_type) @type.builtin
(type_constructor) @type.builtin
(named_type name: (path (identifier) @module))
(named_type name: (path (identifier) @type .))
(call_trait_type name: (path (identifier) @type .))
(type_parameter name: (identifier) @type)
(type_binding name: (identifier) @type)
(lifetime) @attribute
(type_declaration name: (identifier) @type.definition)
(struct_declaration name: (identifier) @type.definition)
(enum_declaration name: (identifier) @type.definition)
(trait_declaration name: (identifier) @type.definition)
(associated_type name: (identifier) @type.definition)
(enum_variant name: (identifier) @constructor)
(field_declaration name: (identifier) @property)

; ── Functions ───────────────────────────────────────────────────────────
(function_declaration name: (identifier) @function)
(function_declaration alias: (identifier) @function)
(method_declaration name: (identifier) @function)
(method_declaration alias: (identifier) @function)
(call_expression function: (identifier) @function.call)
(call_expression function: (field_expression field: (identifier) @function.call))
(generic_function function: (identifier) @function.call)
(generic_function function: (field_expression field: (identifier) @function.call))
(parameter name: (identifier) @variable.parameter)
(parameter alias: (identifier) @variable.parameter)
(closure_parameter name: (identifier) @variable.parameter)

; `Type.Constructor(...)`: a field call whose callee is an enum constructor is
; left to semantic tokens; the syntax tree cannot tell it from a method. Only
; the constructors written bare are known by their spelling, as `self` and
; `Self` are.
((identifier) @constructor
  (#any-of? @constructor "none" "لا_شيء"))
(call_expression
  function: (identifier) @constructor
  (#any-of? @constructor "some" "موجود" "ok" "نجح" "err" "فشل"))
(field_expression
  value: (identifier) @type.builtin
  field: (identifier) @constructor
  (#any-of? @type.builtin "option" "اختياري" "result" "نتيجة")
  (#any-of? @constructor "none" "لا_شيء" "some" "موجود" "ok" "نجح" "err" "فشل"))
(constructor_pattern
  type: (identifier) @type.builtin
  (#any-of? @type.builtin "option" "اختياري" "result" "نتيجة"))
((identifier) @variable.builtin
  (#any-of? @variable.builtin "self" "هذا"))
((identifier) @type.builtin
  (#any-of? @type.builtin "Self" "الذات"))

; ── Keywords (GENERATED) ───────────────────────────────────────────────
; BEGIN GENERATED KEYWORDS
["use" "استخدم" "alias" "مرادف" "let" "ليكن" "float" "عائم" "asm" "تجميع" "where" "حيث" "quote" "اقتبس"] @keyword
["else" "وإلا" "if" "إذا" "match" "طابق" "with" "مع"] @keyword.conditional
["fn" "دالة" "def" "عرف" "macro" "مجمل"] @keyword.function
["from" "من" "import" "استورد" "module" "وحدة_نمطية" "link" "اربط"] @keyword.import
["comptime" "ترجمة" "extern" "خارجي" "unsafe" "خطر" "mutable" "متغير" "public" "عام" "auto" "تلقائية" "move" "انقل"] @keyword.modifier
["of" "بنوع" "as" "مثل" "slice" "شريحة" "box" "صندوق" "rest" "بقية"] @keyword.operator
["while" "طالما" "for" "لكل" "break" "اخرج" "continue" "استمر" "in" "في"] @keyword.repeat
["return" "أرجع"] @keyword.return
["type" "نوع" "struct" "بنية" "enum" "تعداد" "trait" "سمة" "impl" "نفذ" "dyn" "ديناميكي"] @keyword.type
; END GENERATED KEYWORDS

; ── Operators and punctuation ──────────────────────────────────────────
[
  "+" "-" "*" "/" "%" "==" "!=" "<" "<=" ">" ">=" "&&" "||" "!" "&" "|" "^"
  "~" "<<" ">>" ">>>" ":=" "=" "->" "?" "؟" ".." "..="
] @operator

["(" ")" "[" "]" "{" "}"] @punctuation.bracket
["," "،" ";" ":" "."] @punctuation.delimiter

; ── Macros ──────────────────────────────────────────────────────────────
(macro_declaration name: (identifier) @function.macro)
(macro_invocation macro: (identifier) @function.macro "!" @function.macro)
(metavariable "$" @punctuation.special (identifier) @variable.parameter)
(token_repetition "$" @punctuation.special)
(fragment_kind) @type.builtin
