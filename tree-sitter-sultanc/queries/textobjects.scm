; nvim-treesitter-textobjects captures (Helix/Zed copies are renamed).
(function_declaration body: (block) @function.inner) @function.outer
(closure_expression body: (_) @function.inner) @function.outer
(struct_declaration body: (_) @class.inner) @class.outer
(enum_declaration body: (_) @class.inner) @class.outer
(trait_declaration body: (_) @class.inner) @class.outer
(impl_declaration body: (_) @class.inner) @class.outer
(method_declaration body: (block) @function.inner) @function.outer
(parameter) @parameter.inner
(closure_parameter) @parameter.inner
(arguments (_) @parameter.inner)
(comment) @comment.outer
(block) @block.outer
(while_statement body: (block) @loop.inner) @loop.outer
(for_statement body: (block) @loop.inner) @loop.outer
(for_in_statement body: (block) @loop.inner) @loop.outer
(if_statement consequence: (block) @conditional.inner) @conditional.outer
(if_expression consequence: (_) @conditional.inner) @conditional.outer
(match_arm body: (_) @conditional.inner) @conditional.outer
(call_expression) @call.outer
(macro_invocation) @call.outer
(return_statement) @return.outer
