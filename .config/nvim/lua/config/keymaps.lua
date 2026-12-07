local function map(mode, key, cmd, opts)
  opts = opts or {}
  vim.keymap.set(mode, key, cmd, opts)
end

-- Change delete, change, and paste to not yank text
map("x", "p", '"_dP', { noremap = true, silent = true })
map({ "n", "x" }, "d", '"_d', { noremap = true, silent = true })
map({ "n", "x" }, "c", '"_c', { noremap = true, silent = true })

-- Clear highlights on search when pressing <Esc> in normal mode
--  See `:help hlsearch`
map("n", "<Esc>", "<cmd>nohlsearch<CR>")

-- Diagnostic keymaps
map("n", "<leader>q", vim.diagnostic.setloclist, { desc = "Open diagnostic [Q]uickfix list" })

-- Movement
map("i", "<M-b>", "<C-o>b", { desc = "Move cursor back one word", noremap = true })
map("i", "<M-f>", "<C-o>w", { desc = "Move cursor forward one word", noremap = true })
map("n", "<M-f>", "w", { desc = "Move cursor forward one word", noremap = true })

-- Move lines/selections (replaces mini.move)
map("n", "<M-j>", "<cmd>move .+1<cr>==")
map("n", "<M-k>", "<cmd>move .-2<cr>==")
map("n", "<M-h>", "<<")
map("n", "<M-l>", ">>")
map("v", "<M-j>", ":move '>+1<cr>gv=gv")
map("v", "<M-k>", ":move '<-2<cr>gv=gv")
map("v", "<M-h>", "<gv")
map("v", "<M-l>", ">gv")

-- Execute lua
map("n", "<leader>x", ":.lua<CR>")
map("v", "<leader>x", ":lua<CR>")

-- buffers
-- map("n", "<tab>", "<cmd>bnext<cr>", { desc = "[B]uffer [N]ext" })
-- map("n", "<S-tab>", "<cmd>bprevious<cr>", { desc = "[B]uffer [P]rev" })
-- map(
--   "n",
--   "<leader>bD",
--   ":lua Snacks.bufdelete.other()<CR>",
--   { desc = "[B]uffer [D]elete - Close all but the current buffer" }
-- )
-- map("n", "<leader>bd", ":lua Snacks.bufdelete.delete()<CR>", { desc = "[B]uffer [d]elete - Close the current buffer" })
map("n", "gb", ":BufferLinePick<CR>")
map("n", "tt", ":Themery<CR>")

-- Send @file#Lx-Ly reference to the claude pane in the current tmux session
-- map("n", "<leader>ac", function()
--   require("config.ai_tmux").send_ref({ visual = false })
-- end, { desc = "[A]I: send [c]laude file reference" })
-- map("x", "<leader>ac", function()
--   vim.cmd('normal! \27') -- leave visual so '< and '> are set
--   require("config.ai_tmux").send_ref({ visual = true })
-- end, { desc = "[A]I: send [c]laude file reference" })
map("n", "<leader>ay", function()
  require("config.ai_tmux").send_snippet({ visual = false })
end, { desc = "[A]I: [y]ank snippet to AI pane" })
map("x", "<leader>ay", function()
  vim.cmd("normal! \27")
  require("config.ai_tmux").send_snippet({ visual = true })
end, { desc = "[A]I: [y]ank snippet to AI pane" })
