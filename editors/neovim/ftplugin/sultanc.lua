-- SultanC buffer defaults (the compiler's style: 4 spaces, // comments).
vim.bo.commentstring = '// %s'
vim.bo.comments = '://'
vim.bo.shiftwidth = 4
vim.bo.tabstop = 4
vim.bo.softtabstop = 4
vim.bo.expandtab = true

-- Tree-sitter highlighting, folding and indentation when the parser is installed.
if pcall(vim.treesitter.start) then
  vim.wo[0][0].foldmethod = 'expr'
  vim.wo[0][0].foldexpr = 'v:lua.vim.treesitter.foldexpr()'
  vim.wo[0][0].foldlevel = 99
  local ok, treesitter = pcall(require, 'nvim-treesitter')
  if ok then
    -- The `main` branch has a Lua function, `master` a Vim one.
    vim.bo.indentexpr = treesitter.indentexpr and "v:lua.require'nvim-treesitter'.indentexpr()"
      or 'nvim_treesitter#indent()'
  end
end
