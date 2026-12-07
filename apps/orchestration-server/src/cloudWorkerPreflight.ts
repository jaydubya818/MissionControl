/**
 * Always-on cloud worker preflight (roadmap Phase 5).
 *
 * Pure validation of the worker environment before the orchestration server starts in a
 * container. It never starts anything and never returns or logs a value: only variable NAMES
 * and stable error codes. Fail closed: any error means the entrypoint must not start the worker.
 *
 * Secrets arrive as `<NAME>_FILE` (mounted secret files) or as injected environment variables;
 * the entrypoint resolves `_FILE` before this check. Nothing here reads a file.
 */

export interface CloudWorkerPreflightResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Stable worker identity the control plane will see. Never contains a secret. */
  identity: { workerId: string; role: "persistent-worker" };
  /** Names of required variables that are present (never values). */
  present: string[];
}

export interface CloudWorkerPlatform { platform: string; arch: string }

/** Variables every cloud worker needs. Secrets are marked; they must be long and non-placeholder. */
const REQUIRED: ReadonlyArray<{ name: string; secret?: boolean; minLength?: number }> = [
  { name: "CONVEX_URL" },
  { name: "MISSION_CONTROL_SERVICE_ID" },
  { name: "MISSION_CONTROL_SERVICE_COMMAND_SECRET", secret: true, minLength: 32 },
  { name: "ORCHESTRATION_API_TOKEN", secret: true, minLength: 32 },
  { name: "CODEX_WORKER_HOST_ID" },
  { name: "MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR" },
];

/** Additional variables when the persistent Codex executor is enabled. */
const CODEX_REQUIRED = ["CODEX_WORKER_PROJECT_ID", "CODEX_WORKER_REPOSITORY_ID", "CODEX_WORKER_CHECKOUT_ROOT"] as const;

const PLACEHOLDER = /^(|changeme|change-me|replace[-_ ]?me|todo|xxx+|example|placeholder|secret|password|<.*>)$/i;
/** A container's default hostname is a random id; a worker identity must survive restarts. */
const EPHEMERAL_HOST_ID = /^(orchestration:)?[0-9a-f]{12}$/;

export function cloudWorkerPreflight(
  env: Record<string, string | undefined>,
  host: CloudWorkerPlatform = { platform: process.platform, arch: process.arch },
): CloudWorkerPreflightResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const present: string[] = [];
  const get = (name: string) => env[name]?.trim() ?? "";

  for (const item of REQUIRED) {
    const value = get(item.name);
    if (!value) { errors.push(`MISSING:${item.name}`); continue; }
    present.push(item.name);
    if (PLACEHOLDER.test(value)) errors.push(`PLACEHOLDER:${item.name}`);
    else if (item.minLength && value.length < item.minLength) errors.push(`TOO_SHORT:${item.name}`);
  }

  // The control plane is reached over HTTPS only; loopback http is a local-test escape hatch.
  const convexUrl = get("CONVEX_URL");
  if (convexUrl) {
    let parsed: URL | null = null;
    try { parsed = new URL(convexUrl); } catch { errors.push("INVALID:CONVEX_URL"); }
    if (parsed && parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsed.hostname))) {
      errors.push("INSECURE_TRANSPORT:CONVEX_URL");
    }
    if (parsed && (parsed.username || parsed.password)) errors.push("CREDENTIALS_IN_URL:CONVEX_URL");
  }

  const hostId = get("CODEX_WORKER_HOST_ID");
  if (hostId && EPHEMERAL_HOST_ID.test(hostId)) errors.push("EPHEMERAL_IDENTITY:CODEX_WORKER_HOST_ID");
  if (hostId && /^(darwin|mac|macbook)/i.test(hostId)) warnings.push("IDENTITY_LOOKS_LIKE_MAC_HOST:CODEX_WORKER_HOST_ID");

  const journal = get("MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR");
  if (journal && !journal.startsWith("/")) errors.push("RELATIVE_PATH:MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR");
  if (journal && (journal === "/tmp" || journal.startsWith("/tmp/"))) errors.push("NON_PERSISTENT_PATH:MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR");

  // Worker ports stay loopback (runtimeServerConfig); a cloud worker is outbound-only.
  const bind = get("ORCHESTRATION_HOST");
  if (bind && !["127.0.0.1", "::1"].includes(bind)) errors.push("NON_LOOPBACK_BIND:ORCHESTRATION_HOST");

  if (get("CODEX_FACTORY_WORKER_ENABLED") === "true") {
    for (const name of CODEX_REQUIRED) {
      if (!get(name)) errors.push(`MISSING:${name}`); else present.push(name);
    }
    // Source: CODEX_PINNED_NATIVE_DIGESTS pins darwin-arm64 only. Linux reports UNAVAILABLE.
    const pinned = host.platform === "darwin" && host.arch === "arm64";
    if (!pinned) errors.push(`CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:${host.platform}-${host.arch}`);
  }

  // Provider and paid-capability flags must be an explicit operator decision, never an image default.
  for (const flag of ["CODEX_WORKER_REMOTE_SANDBOX_ENABLED"] as const) {
    if (get(flag) === "1" || get(flag) === "true") warnings.push(`PAID_CAPABILITY_ENABLED:${flag}`);
  }

  return { ok: errors.length === 0, errors, warnings, present, identity: { workerId: hostId, role: "persistent-worker" } };
}
