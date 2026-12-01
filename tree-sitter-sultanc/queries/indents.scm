; nvim-treesitter indent captures.
[
  (block)
  (item_block)
  (record_type)
  (trait_body)
  (impl_body)
  (record_expression)
  (record_pattern)
  (vector_expression)
  (parameters)
  (arguments)
  (closure_parameters)
] @indent.begin

(enum_type) @indent.begin
(match_statement) @indent.begin

["}" "]" ")"] @indent.end @indent.branch
(match_arm "|" @indent.branch)
(else_clause) @indent.branch

(comment) @indent.auto
(raw_string) @indent.ignore
