-- Migrated to Rex from tmux, Herdr, Ghostty, kitty and iTerm2.
-- tmux prefix ctrl+a is the first key of each sequence.

-- Repeat mode for tmux `bind -r` bindings: ctrl+a then ctrl+r enters,
-- enter or escape leaves.
rex.mode("repeat", { exclusive = true })
rex.bind("ctrl+a>ctrl+r", "client.mode.enter", { name = "repeat" })
rex.bind("repeat/enter", "client.mode.exit")
rex.bind("repeat/escape", "client.mode.exit")

-- tmux: ~/.tmux.conf
rex.bind("ctrl+a>ctrl+a", "pane.send_key", { key = "ctrl+a" })
rex.bind("ctrl+a>shift+\\", "pane.split", { direction = "right" })
rex.bind("ctrl+a>-", "pane.split", { direction = "down" })
rex.bind("ctrl+a>r", "client.config.reload")
rex.bind("ctrl+a>j", "pane.resize", { amount = 6, direction = "down" })
rex.bind("repeat/j", "pane.resize", { amount = 6, direction = "down" })
rex.bind("ctrl+a>k", "pane.resize", { amount = 5, direction = "up" })
rex.bind("repeat/k", "pane.resize", { amount = 5, direction = "up" })
rex.bind("ctrl+a>l", "pane.resize", { amount = 5, direction = "right" })
rex.bind("repeat/l", "pane.resize", { amount = 5, direction = "right" })
rex.bind("ctrl+a>h", "pane.resize", { amount = 5, direction = "left" })
rex.bind("repeat/h", "pane.resize", { amount = 5, direction = "left" })
rex.bind("ctrl+a>m", "pane.zoom")
rex.bind("repeat/m", "pane.zoom")

-- tmux: `bind C-n run-shell "agent-manager --next"` (~/.tmux.conf:56)
rex.action({
  name = "agent_manager_next",
  title = "Agent Manager: Next",
  run = function()
    rex.exec({ "agent-manager", "--next" })
  end,
})
rex.bind("ctrl+a>ctrl+n", "agent_manager_next")

-- tmux plugin vim-tmux-navigator: pane focus bindings only
rex.bind("ctrl+h", "pane.focus", { direction = "left" })
rex.bind("ctrl+j", "pane.focus", { direction = "down" })
rex.bind("ctrl+k", "pane.focus", { direction = "up" })
rex.bind("ctrl+l", "pane.focus", { direction = "right" })

-- iTerm2: GlobalKeyMap
rex.bind("cmd+left", "pane.send_key", { key = "ctrl+a" })
rex.bind("cmd+right", "pane.send_key", { key = "ctrl+e" })
rex.bind("cmd+backspace", "pane.send_key", { key = "ctrl+u" })
rex.bind("alt+backspace", "pane.send_key", { key = "ctrl+w" })
-- rex.bind("shift+enter", "pane.send_key", { key = "enter" })
rex.bind("shift+cmd+left", "client.tab.move", { direction = "backward" })
rex.bind("shift+cmd+right", "client.tab.move", { direction = "forward" })

rex.set("resume.trust.omp", {
  command = {
    "omp",
    "--restore",
    rex.match.under(assert(os.getenv("HOME"), "HOME is not set") .. "/.omp/agent/sessions"),
  },
})
-- tmux: prefix+n sessionizer (~/.tmux.conf:51)
require("sessionizer")
