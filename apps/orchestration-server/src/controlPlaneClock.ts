/** Leases, heartbeats and signed service commands assume the worker and the
 * control plane agree on time. Startup fails readiness when the worker clock
 * may differ from the Convex deployment's by more than this budget. */
export const CONTROL_PLANE_CLOCK_MAX_SKEW_MS = 20_000;
/** Above this, the round trip is too slow to bound the skew meaningfully. */
export const CONTROL_PLANE_CLOCK_MAX_UNCERTAINTY_MS = 5_000;
const PROBE_TIMEOUT_MS = 5_000;
/** The HTTP Date header has whole-second resolution. */
const DATE_HEADER_HALF_RESOLUTION_MS = 500;

export type ControlPlaneClockMeasurement =
  | { ok: true; skewMs: number; uncertaintyMs: number; measuredAt: number }
  | { ok: false; reason: string; measuredAt: number };

/**
 * Worker-minus-control-plane skew from the deployment's HTTP `Date` header.
 * Positive means the worker clock is ahead. Read-only GET; no function call.
 */
export async function measureControlPlaneClockSkew(input: {
  backendUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<ControlPlaneClockMeasurement> {
  const now = input.now ?? Date.now;
  const fetchImpl = input.fetchImpl ?? fetch;
  let url: URL;
  try {
    url = new URL("/version", input.backendUrl);
  } catch {
    return { ok: false, reason: "backend URL is not configured", measuredAt: now() };
  }
  const startedAt = now();
  let dateHeader: string | null;
  try {
    const response = await fetchImpl(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    dateHeader = response.headers.get("date");
    await response.body?.cancel().catch(() => undefined);
  } catch {
    return { ok: false, reason: "control plane did not answer the clock probe", measuredAt: now() };
  }
  const finishedAt = now();
  const serverSecond = dateHeader ? Date.parse(dateHeader) : Number.NaN;
  if (!Number.isFinite(serverSecond)) {
    return { ok: false, reason: "control plane response has no valid Date header", measuredAt: finishedAt };
  }
  const uncertaintyMs = Math.max(0, finishedAt - startedAt) / 2 + DATE_HEADER_HALF_RESOLUTION_MS;
  if (uncertaintyMs > CONTROL_PLANE_CLOCK_MAX_UNCERTAINTY_MS) {
    return { ok: false, reason: "clock probe round trip is too slow to bound skew", measuredAt: finishedAt };
  }
  const skewMs = (startedAt + finishedAt) / 2 - (serverSecond + DATE_HEADER_HALF_RESOLUTION_MS);
  return { ok: true, skewMs, uncertaintyMs, measuredAt: finishedAt };
}

export function controlPlaneClockReadiness(
  measurement: ControlPlaneClockMeasurement,
  maxSkewMs = CONTROL_PLANE_CLOCK_MAX_SKEW_MS,
): { ok: true; code: null } | { ok: false; code: "CONTROL_PLANE_CLOCK_SKEW_EXCEEDED" | "CONTROL_PLANE_CLOCK_UNVERIFIED" } {
  if (!measurement.ok) return { ok: false, code: "CONTROL_PLANE_CLOCK_UNVERIFIED" };
  return Math.abs(measurement.skewMs) + measurement.uncertaintyMs > maxSkewMs
    ? { ok: false, code: "CONTROL_PLANE_CLOCK_SKEW_EXCEEDED" }
    : { ok: true, code: null };
}
