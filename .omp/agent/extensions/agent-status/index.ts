import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { mkdirSync, renameSync, unlinkSync } from "node:fs";

/**
 * Emits precise agent status to a per-pane JSON file under the
 * agent-orchestrator state dir, so the `aorch` daemon can report exact
 * state transitions for OMP sessions instead of falling back to a
 * capture-pane heuristic.
 *
 * No-op entirely when not running inside a tmux pane (TMUX_PANE unset) —
 * the orchestrator only manages tmux panes.
 */

// Tools whose execution requires the user's interactive input right now.
// Kept as a small extensible Set rather than a single literal check.
const INTERACTIVE_TOOLS = new Set(["ask"]);

const HEARTBEAT_INTERVAL_MS = 5000;

interface StatusPayload {
  v: 1;
  pane: string;
  session?: string;
  state: string;
  detail?: string;
  /** Rewritten by every heartbeat: lets the daemon detect a dead agent. */
  ts: number;
  /** Changes only when state/detail change: the real age of this state. */
  eventTs: number;
  pid: number;
}

export default function agentStatus(pi: ExtensionAPI): void {
  pi.setLabel("Agent Status");

  const pane = Bun.env.TMUX_PANE;
  if (!pane) {
    // Not inside a tmux pane — the orchestrator has nothing to track here.
    return;
  }

  const stateDir =
    Bun.env.AORCH_STATE_DIR ??
    (Bun.env.XDG_STATE_HOME
      ? `${Bun.env.XDG_STATE_HOME}/agent-orchestrator`
      : `${Bun.env.HOME}/.local/state/agent-orchestrator`);

  const statusDir = `${stateDir}/status`;
  const filePath = `${statusDir}/${pane.replace(/^%/, "")}.json`;

  let statusDirReady = false;
  let heartbeat: unknown;
  let lastState = "idle";
  let lastDetail: string | undefined;
  /** Timestamp of the last genuine state change, not of the last write. */
  let lastChange = Date.now();

  // How many turns/agent runs are currently in flight. State is derived
  // from this rather than set directly by each event, because a provider
  // request is not proof that a turn is running: omp issues background
  // requests (the idle recap, for one) that have no matching completion
  // event. Setting "working" from those latched every session at
  // "working" forever -- the heartbeat kept re-publishing it and the
  // daemon's staleness check could never fire, because ts stayed fresh.
  let depth = 0;

  function logError(message: string, error: unknown): void {
    const text = `${message}: ${error instanceof Error ? error.message : String(error)}`;
    if (pi.logger) {
      pi.logger.error(text);
    } else {
      console.error(text);
    }
  }

  /**
   * Atomically persist the given state/detail. Never throws.
   *
   * Advances eventTs only when the state or detail actually changes, so a
   * heartbeat refreshes liveness without resetting the state's apparent
   * age. The daemon reports that age; if it came from the heartbeat, a
   * state stuck for days would read as having just begun.
   */
  function write(state: string, detail?: string): void {
    if (state !== lastState || detail !== lastDetail) {
      lastChange = Date.now();
    }
    lastState = state;
    lastDetail = detail;
    try {
      if (!statusDirReady) {
        mkdirSync(statusDir, { recursive: true });
        statusDirReady = true;
      }

      let session: string | undefined;
      try {
        session = pi.getSessionName?.() ?? undefined;
      } catch {
        session = undefined;
      }

      const payload: StatusPayload = {
        v: 1,
        pane,
        ...(session ? { session } : {}),
        state,
        ...(detail ? { detail } : {}),
        ts: Date.now(),
        eventTs: lastChange,
        pid: process.pid,
      };

      const tmpPath = `${filePath}.tmp`;
      Bun.write(tmpPath, JSON.stringify(payload)).then(
        () => {
          try {
            renameSync(tmpPath, filePath);
          } catch (error) {
            logError("agent-status: rename failed", error);
          }
        },
        (error: unknown) => {
          logError("agent-status: write failed", error);
        },
      );
    } catch (error) {
      logError("agent-status: write failed", error);
    }
  }

  /** Best-effort cheap model name for a "working" detail; never throws. */
  function currentModelName(ctx: {
    model?: unknown;
    models?: { current?: () => unknown };
  }): string | undefined {
    try {
      const model = ctx.model ?? ctx.models?.current?.();
      if (!model || typeof model !== "object") {
        return typeof model === "string" ? model : undefined;
      }
      if ("id" in model && typeof model.id === "string") return model.id;
      if ("name" in model && typeof model.name === "string") return model.name;
      return undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Publish the state implied by the current turn depth, unless an
   * interactive wait has taken over. detail is optional context.
   */
  function publishDepthState(detail?: string): void {
    write(depth > 0 ? "working" : "idle", depth > 0 ? detail : undefined);
  }

  pi.on("session_start", async (_event, ctx) => {
    depth = 0;
    write("idle");
    heartbeat = ctx.setInterval(() => {
      write(lastState, lastDetail);
    }, HEARTBEAT_INTERVAL_MS);
  });

  pi.on("turn_start", async (_event, ctx) => {
    depth += 1;
    publishDepthState(currentModelName(ctx));
  });

  pi.on("agent_start", async (_event, ctx) => {
    depth += 1;
    publishDepthState(currentModelName(ctx));
  });

  // Deliberately does NOT set state. A provider request is not evidence
  // that a turn is running: omp issues background requests with no
  // matching completion event -- the idle "recap" is one -- and treating
  // those as "working" latched the state permanently, since nothing ever
  // arrived to clear it. Refreshes the model name only while a turn is
  // genuinely in flight.
  pi.on("before_provider_request", async (_event, ctx) => {
    if (depth > 0 && lastState === "working") {
      write("working", currentModelName(ctx));
    }
  });

  pi.on("tool_execution_start", async (event: { toolName?: string }) => {
    const toolName = event.toolName ?? "";
    if (INTERACTIVE_TOOLS.has(toolName)) {
      write("waiting_input", "awaiting your input");
    } else {
      write("working", `tool: ${toolName}`);
    }
  });

  pi.on("tool_approval_requested", async (event: { toolName?: string }) => {
    const toolName = event.toolName ?? "";
    write("waiting_input", `approve ${toolName}`);
  });

  pi.on("tool_approval_resolved", async () => {
    publishDepthState();
  });

  // Other extensions mark their own prompts (e.g. omp-guard's confirm) on the
  // shared bus with { active, label? }.
  pi.events.on("agent:blocked", (data: { active?: boolean; label?: string }) => {
    if (data?.active === true) {
      write("waiting_input", data.label ?? "awaiting your input");
    } else {
      publishDepthState();
    }
  });

  pi.on("tool_execution_end", async () => {
    publishDepthState();
  });

  pi.on("turn_end", async (_event, ctx) => {
    depth = Math.max(depth - 1, 0);
    // Queued input means more work is already committed, so stay working
    // even though this turn has closed.
    let pending = false;
    try {
      pending = ctx.hasPendingMessages?.() ?? false;
    } catch {
      pending = false;
    }
    write(depth > 0 || pending ? "working" : "idle");
  });

  pi.on("agent_end", async (_event, ctx) => {
    depth = Math.max(depth - 1, 0);
    let pending = false;
    try {
      pending = ctx.hasPendingMessages?.() ?? false;
    } catch {
      pending = false;
    }
    write(depth > 0 || pending ? "working" : "idle");
  });

  pi.on("session_stop", (_event, _ctx) => {
    // Notification-only: must not block or return a continuation decision.
    depth = 0;
    write("idle");
  });

  pi.on("credential_disabled", async () => {
    write("error", "credential disabled");
  });

  pi.on("auto_retry_start", async () => {
    write("working", "retrying");
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    if (heartbeat !== undefined) {
      ctx.clearTimer(heartbeat);
      heartbeat = undefined;
    }
    // No final write: Bun.write resolves asynchronously, so publishing
    // "exited" here and unlinking immediately let the pending rename
    // recreate the file after the delete -- which is why dead panes left
    // "exited" files behind forever. The file's absence is the signal.
    try {
      unlinkSync(filePath);
    } catch {
      // ENOENT or similar -- nothing to clean up.
    }
  });
}
