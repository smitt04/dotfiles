import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { homedir } from "node:os";
import * as path from "node:path";

// Tools that mutate files on disk.
const FILE_MUTATION_TOOLS: Record<string, true> = {
  edit: true,
  write: true,
  ast_edit: true,
  apply_patch: true,
};

// Branches where direct commits are forbidden.
const PROTECTED_BRANCHES: Record<string, true> = {
  development: true,
  master: true,
  main: true,
};

// Ticket prefix pattern: uppercase letters followed by digits and a dash.
// e.g. VPN-1234, INFRA-99, JIRA-4200
const TICKET_RE = /^[A-Z]+-\d+/;

// URIs (scheme://...) are not local filesystem paths — e.g. local://,
// memory://, agent://, artifact://. Writes to these never touch the repo's
// working tree, so they're exempt from ticket/branch enforcement.
const NON_LOCAL_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
type GuardMode = "enforce" | "warn" | "off";

// `.omp/settings.json` is shared project config, not branch-guard-specific —
// leaves room for future keys alongside `branchGuard`.
interface OmpSettings {
  branchGuard?: boolean | GuardMode;
}

interface GuardSettings {
  mode: GuardMode;
  error?: string;
}

interface BranchState {
  branch: string;
  hasTicket: boolean;
  repoRoot: string;
  checked: boolean;
}

function isGuardMode(value: unknown): value is GuardMode {
  return value === "enforce" || value === "warn" || value === "off";
}

/** `true`/`false` are shorthand for "enforce"/"off"; a `GuardMode` string
 * is used as-is. Anything else is not a valid setting. */
function branchGuardMode(value: unknown): GuardMode | undefined {
  if (typeof value === "boolean") return value ? "enforce" : "off";
  return isGuardMode(value) ? value : undefined;
}

function modeFromEnv(value: string | undefined): GuardMode | undefined {
  if (!value) return undefined;

  const normalized = value.toLowerCase();
  if (normalized === "0" || normalized === "false") return "off";
  if (normalized === "1" || normalized === "true") return "enforce";
  return isGuardMode(normalized) ? normalized : undefined;
}

async function loadSettings(cwd: string): Promise<GuardSettings> {
  if (Bun.env.OMP_BRANCH_GUARD_BYPASS === "1") {
    return { mode: "off" };
  }

  const envMode = modeFromEnv(Bun.env.OMP_BRANCH_GUARD);
  if (envMode) return { mode: envMode };

  // Off by default: strict ticket/branch discipline is opt-in per project.
  // Projects that need it set `"branchGuard": true` in .omp/settings.json.
  const configFile = Bun.file(`${cwd}/.omp/settings.json`);
  if (!(await configFile.exists())) return { mode: "off" };

  try {
    const settings = JSON.parse(await configFile.text()) as OmpSettings;
    if (settings.branchGuard === undefined) return { mode: "off" };
    const mode = branchGuardMode(settings.branchGuard);
    if (mode) return { mode };
    return {
      mode: "off",
      error: `invalid "branchGuard" value in .omp/settings.json: ${JSON.stringify(settings.branchGuard)}`,
    };
  } catch (error) {
    return {
      mode: "off",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Best-effort extraction of the file path(s) a mutation tool call targets.
 * Returns `null` when the shape is unrecognized — callers must treat that
 * as "can't prove this is outside the repo" and fall back to enforcing. */
function extractMutationTargets(
  toolName: string,
  input: Record<string, unknown>,
): string[] | null {
  switch (toolName) {
    case "write":
      return typeof input.path === "string" ? [input.path] : null;
    case "ast_edit":
      return Array.isArray(input.paths)
        ? input.paths.filter((p): p is string => typeof p === "string")
        : null;
    case "edit": {
      if (typeof input.input !== "string") return null;
      const paths: string[] = [];
      for (const m of input.input.matchAll(/^\[(.+?)#[0-9A-Za-z]{4}\]$/gm)) {
        paths.push(m[1]);
      }
      for (const m of input.input.matchAll(/^MV\s+(.+)$/gm)) {
        paths.push(m[1].trim());
      }
      return paths;
    }
    case "apply_patch":
      if (typeof input.path === "string") return [input.path];
      if (typeof input.file === "string") return [input.file];
      return null;
    default:
      return null;
  }
}

/** Whether a mutation tool call touches the current repo's working tree.
 * Non-local URIs (local://, memory://, ...) and paths outside `repoRoot`
 * don't need branch/ticket discipline — only actual repo edits do. */
function affectsRepo(
  toolName: string,
  input: Record<string, unknown>,
  cwd: string,
  repoRoot: string,
): boolean {
  const raw = extractMutationTargets(toolName, input);
  if (raw === null) return true; // unrecognized shape — enforce to be safe
  const localTargets = raw.filter(
    (p) => p.length > 0 && !NON_LOCAL_RE.test(p),
  );
  if (localTargets.length === 0) return false; // every target is a non-local URI
  if (!repoRoot) return true; // couldn't determine repo root — fail closed
  return localTargets.some((p) => {
    const expanded = p.startsWith("~") ? path.join(homedir(), p.slice(1)) : p;
    const resolved = path.isAbsolute(expanded)
      ? path.normalize(expanded)
      : path.resolve(cwd, expanded);
    return resolved === repoRoot || resolved.startsWith(repoRoot + path.sep);
  });
}

/** Run `git branch --show-current` in cwd. Returns empty string on failure. */
function currentBranch(cwd: string): string {
  try {
    const proc = Bun.spawnSync(["git", "branch", "--show-current"], {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) return "";
    return new TextDecoder().decode(proc.stdout).trim();
  } catch {
    return "";
  }
}

/** Run `git rev-parse --show-toplevel` in cwd. Returns empty string on failure. */
function repoRoot(cwd: string): string {
  try {
    const proc = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) return "";
    return new TextDecoder().decode(proc.stdout).trim();
  } catch {
    return "";
  }
}

export default function branchGuard(pi: ExtensionAPI): void {
  pi.setLabel("Branch Guard");

  const state: BranchState = {
    branch: "",
    hasTicket: true,
    repoRoot: "",
    checked: false,
  };

  function refresh(cwd: string): void {
    const branch = currentBranch(cwd);
    state.repoRoot = branch ? repoRoot(cwd) : "";
    if (!branch) {
      // Not a git repo or git unavailable — don't block.
      state.branch = "";
      state.hasTicket = true;
      state.checked = true;
      return;
    }
    state.branch = branch;
    state.hasTicket = TICKET_RE.test(branch);
    state.checked = true;
  }

  pi.on("session_start", async (_event, ctx) => {
    const settings = await loadSettings(ctx.cwd);
    if (settings.mode === "off") return;

    if (settings.error) {
      ctx.ui.notify(
        `⚠️  Branch guard config could not be read; enforcing defaults: ${settings.error}`,
        "warning",
      );
    }

    refresh(ctx.cwd);
    if (!state.checked) return;

    if (PROTECTED_BRANCHES[state.branch]) {
      ctx.ui.notify(
        `⚠️  On protected branch "${state.branch}" — create a feature branch before editing files.`,
        "warning",
      );
    } else if (state.branch && !state.hasTicket) {
      ctx.ui.notify(
        `⚠️  Branch "${state.branch}" has no ticket prefix — ensure a ticket exists before editing files.`,
        "warning",
      );
    }
  });

  pi.on("tool_call", async (event, ctx) => {
    if (!FILE_MUTATION_TOOLS[event.toolName]) return;

    const settings = await loadSettings(ctx.cwd);
    // Only enforce mode blocks tool calls; warn-mode notices fire at session start.
    if (settings.mode !== "enforce") return;

    // Re-check on every call in case the user switched branches mid-session.
    refresh(ctx.cwd);
    if (!state.checked) return;

    if (
      !affectsRepo(
        event.toolName,
        event.input as Record<string, unknown>,
        ctx.cwd,
        state.repoRoot,
      )
    ) {
      return; // target is outside the repo (or a non-local URI) — not our concern
    }

    if (PROTECTED_BRANCHES[state.branch]) {
      return {
        block: true,
        reason:
          `Blocked: currently on protected branch "${state.branch}". ` +
          `Create a feature branch (e.g. VPN-XXXX-<desc>) and switch to it before editing files.`,
      };
    }

    if (state.branch && !state.hasTicket) {
      return {
        block: true,
        reason:
          `Blocked: branch "${state.branch}" has no ticket prefix. ` +
          `Create a Jira ticket, then branch as VPN-XXXX-<desc> before editing files.`,
      };
    }
  });
}
