; nvim-treesitter indent captures.
[
  (block)
  (record_type)
  (trait_body)
  (impl_body)
  (record_expression)
  (record_pattern)
  (tuple_expression)
  (vector_expression)
  (vector_pattern)
  (parameters)
  (arguments)
  (attribute_arguments)
  (closure_parameters)
  (where_clause)
  (module_spellings)
  (macro_declaration)
  (token_tree)
  (token_tree_pattern)
] @indent.begin

(enum_type) @indent.begin
; No capture for `match`: an arm's `|` stands under its `match`, as the compiler's formatter writes it.

["}" "]" ")"] @indent.end @indent.branch

(comment) @indent.auto
(raw_string) @indent.ignore
