; Scopes and bindings for editors that use them (nvim-treesitter locals).
; Name resolution proper belongs to sultanc-analyzer; these only drive
; same-file highlight of definitions and references.
(source_file) @local.scope
(function_declaration) @local.scope
(method_declaration) @local.scope
(block) @local.scope
(closure_expression) @local.scope
(match_arm) @local.scope
(for_statement) @local.scope
(for_in_statement) @local.scope

(parameter name: (identifier) @local.definition.parameter)
(parameter alias: (identifier) @local.definition.parameter)
(closure_parameter name: (identifier) @local.definition.parameter)
(let_statement name: (identifier) @local.definition.var)
(const_declaration name: (identifier) @local.definition.constant)
(binding_pattern (identifier) @local.definition.var)
; `{ width }` binds the field's own name.
(field_pattern name: (identifier) @local.definition.var !pattern)
(function_declaration name: (identifier) @local.definition.function)
(type_declaration name: (identifier) @local.definition.type)
(struct_declaration name: (identifier) @local.definition.type)
(enum_declaration name: (identifier) @local.definition.type)
(trait_declaration name: (identifier) @local.definition.type)
(type_parameter name: (identifier) @local.definition.type)
(macro_declaration name: (identifier) @local.definition.macro)

(identifier) @local.reference
