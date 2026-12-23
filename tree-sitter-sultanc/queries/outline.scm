; Zed outline / symbol list. Context captures keep the declaration keyword
; in the spelling the file uses (Arabic or English).
(function_declaration
  (visibility)? @context
  ["def" "عرف"] @context
  name: (identifier) @name) @item

(type_declaration
  (visibility)? @context
  ["type" "نوع"] @context
  name: (identifier) @name) @item

(struct_declaration
  (visibility)? @context
  ["struct" "بنية"] @context
  name: (identifier) @name) @item

(enum_declaration
  (visibility)? @context
  ["enum" "تعداد"] @context
  name: (identifier) @name) @item

(trait_declaration
  (visibility)? @context
  ["trait" "سمة"] @context
  name: (identifier) @name) @item

(impl_declaration
  ["impl" "نفذ"] @context
  trait: (_)? @name
  ["for" "لكل"]? @context
  type: (_) @name) @item

(method_declaration
  ["def" "عرف"] @context
  name: (identifier) @name) @item

(enum_variant name: (identifier) @name) @item

(field_declaration name: (identifier) @name) @item

(const_declaration
  (visibility)? @context
  ["let" "ليكن"] @context
  name: (identifier) @name) @item

(alias_declaration
  ["alias" "مرادف"] @context
  name: (path) @name) @item

(macro_declaration
  (visibility)? @context
  ["macro" "مجمل"] @context
  name: (identifier) @name) @item

(comment) @annotation
