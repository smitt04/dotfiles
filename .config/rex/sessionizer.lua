-- Rex equivalent of ~/.local/scripts/tmux-sessionizer.
-- Pick a project, switch to its named session, or create the tmux layout there.

local shell_flavor = "com.superlogical.terminal.shell"

local function project_dirs()
  local r, err = rex.exec({
    "/bin/sh",
    "-c",
    [[/usr/bin/find "$HOME/projects" -mindepth 1 -maxdepth 2 -type d 2>/dev/null; printf '%s\n' "$HOME/.dotfiles"]],
  }, { timeout = 10 })
  if r == nil then
    error(err, 0)
  end
  if not r.ok then
    error(r.stderr ~= "" and r.stderr or "project discovery failed", 0)
  end

  local dirs = {}
  local seen = {}
  for dir in (r.stdout .. "\n"):gmatch("(.-)\n") do
    if dir ~= "" and not seen[dir] then
      seen[dir] = true
      dirs[#dirs + 1] = dir
    end
  end
  return dirs
end

local function session_name(dir)
  local name = dir:match("([^/]+)/?$") or dir
  return (name:gsub("%.", "_"))
end

local function find_session(label)
  local sessions, err = rex.call("session.list")
  if sessions == nil then
    error(err, 0)
  end
  for _, session in ipairs(sessions.sessions or {}) do
    if session.label == label then
      return session.session_id
    end
  end
  return nil
end

local function terminal(dir, input)
  return rex.layout.block({
    flavor = shell_flavor,
    options = {
      cwd = dir,
      initial_input = input,
    },
  })
end

local function project_layout(dir)
  -- nvim (top left), shell below it, omp on the right at 40%.
  return rex.layout.horizontal(
    0.60,
    rex.layout.vertical(0.80, terminal(dir, "nvim\r"), terminal(dir)),
    terminal(dir, "omp\r")
  )
end

local function create_project_session(dir)
  local name = session_name(dir)
  local created, err = rex.call("session.create", {
    label = name,
    initial_windows = {
      {
        window_label = name,
        layout = project_layout(dir),
      },
    },
  })
  if created == nil then
    error(err, 0)
  end
  return created.session_id
end

rex.action({
  name = "sessionizer",
  title = "Sessionizer: Open Project…",
  description = "Pick a project and switch to its session, creating it if needed.",
  category = "Session",
  keywords = "project tmux sessionizer switch open",
  args = { session_id = "string?" },
  run = function(ctx, args)
    local session_id = args.session_id

    if session_id == nil then
      local items = {}
      for _, dir in ipairs(project_dirs()) do
        items[#items + 1] = {
          id = dir,
          title = session_name(dir),
          subtitle = dir,
          icon = "folder",
        }
      end

      local selected, why = rex.ui.pick({
        title = "Open project",
        placeholder = "Filter projects",
        confirm = "Open",
        items = items,
      })
      if selected == nil then
        if why ~= "cancelled" then
          rex.log("warn", "sessionizer: " .. tostring(why))
        end
        return
      end

      local name = session_name(selected)
      session_id = find_session(name) or create_project_session(selected)
    end

    if ctx.client_id ~= nil then
      rex.client.queue("session.select", { session_id = session_id })
    end
    return { session_id = session_id }
  end,
})

rex.bind("ctrl+a>n", "sessionizer")
rex.bind("cmd+n", "sessionizer")
