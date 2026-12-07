---
name: bmux
description: See, read, answer and wait on other terminal panes and coding agents running in bmux. Use inside bmux (BMUX_SESSION is set) when asked about other panes, sessions or agents, what they are doing or asking, or to answer them or be told when they need the user.
---
<!--
 bmux-integration: omp v3
 Managed by bmux: `bmux integration install omp` overwrites this file and
 `bmux integration uninstall omp` removes it. Add your own hooks elsewhere.
-->

# bmux

You run inside bmux, a terminal multiplexer. Other panes may run shells or
coding agents. Run `bmux guide` once for the full reference; in short:

- `bmux agents --json`: every agent pane as a SESSION:PANE target, with its
  state (working, blocked, idle) and seq.
- `bmux capture --json TARGET`: the pane's screen, to read what it asks.
- `bmux send TARGET --if-seq SEQ --key down --key enter`: answer it. Refused
  as stale if the agent moved on since that seq; capture again.
- `bmux wait-agent --notify $BMUX_SESSION:$BMUX_PANE`, started in a new
  session of its own (see `bmux guide`), types a `[bmux]` line into your
  pane whenever another agent is blocked or idle, only while you're idle.
  Never run wait-agent yourself, not even as a background job: it holds your
  turn, and the user can't talk to you.

Answer agents only with what the user decided, read permission prompts back
before approving them, and never type into a shell pane unasked, except the
notifier session you start for yourself.
