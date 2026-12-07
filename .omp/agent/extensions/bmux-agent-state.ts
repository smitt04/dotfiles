// bmux-integration: omp v3
// Managed by bmux: `bmux integration install omp` overwrites this file and
// `bmux integration uninstall omp` removes it. Add your own hooks elsewhere.
// @ts-nocheck
import { execFile } from "node:child_process";
import path from "node:path";

const AGENT = "omp";
const enabled = !!process.env.BMUX_SESSION && process.env.OMPCODE !== "1";

let queue = Promise.resolve();
let last = "";
let sessionFile;

function report(state) {
  const args = ["agent", state, AGENT];
  if (sessionFile) args.push("--", "omp", "--resume=" + sessionFile);
  const key = args.join("\0");
  if (key === last) return;
  last = key;
  // One at a time, in order; failures (no server, no bmux) are ignored.
  queue = queue.then(() => new Promise((resolve) => {
    execFile("bmux", args, { timeout: 3000, windowsHide: true }, () => resolve());
  }));
}

function remember(ctx) {
  try {
    const file = ctx?.sessionManager?.getSessionFile?.();
    if (typeof file === "string" && path.isAbsolute(file)) sessionFile = file;
  } catch {}
}

export default function (pi) {
  if (!enabled) return;
  let interactive = false;
  let running = false;
  let waits = 0;
  const publish = () => {
    if (interactive) report(waits > 0 ? "blocked" : running ? "working" : "idle");
  };
  const wait = (delta) => {
    waits = Math.max(0, waits + delta);
    publish();
  };
  const start = (ctx) => {
    interactive = ctx?.hasUI !== false;
    remember(ctx);
  };

  pi.on("session_start", (_event, ctx) => {
    start(ctx);
    running = ctx?.isIdle?.() === false;
    publish();
  });
  pi.on("session_switch", (_event, ctx) => {
    start(ctx);
    running = false;
    waits = 0;
    publish();
  });
  pi.on("agent_start", (_event, ctx) => {
    // Also after a reload mid-run, which skips session_start.
    start(ctx);
    running = true;
    publish();
  });
  pi.on("agent_end", (event) => {
    if (event?.willContinue === true) return;
    running = false;
    waits = 0;
    publish();
  });
  pi.on("ui_prompt_start", () => wait(1));
  pi.on("ui_prompt_end", () => wait(-1));
  pi.on("tool_approval_requested", () => wait(1));
  pi.on("tool_approval_resolved", () => wait(-1));
  // Other extensions can't emit the events above; they mark their own prompts
  // on the shared bus instead. The bus is not part of pi.on, so it's optional.
  pi.events?.on?.("agent:blocked", (data) => wait(data?.active === true ? 1 : -1));
  pi.on("tool_execution_start", (event) => {
    if (event?.toolName === "ask") wait(1);
  });
  pi.on("tool_execution_end", (event) => {
    if (event?.toolName === "ask") wait(-1);
  });
}
