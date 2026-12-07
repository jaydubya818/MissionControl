import { describe, expect, it, vi } from "vitest";
import {
  CONTROL_PLANE_CLOCK_MAX_SKEW_MS,
  controlPlaneClockReadiness,
  measureControlPlaneClockSkew,
} from "../controlPlaneClock.js";

const SERVER_SECOND = Date.parse("2026-11-29T16:00:00.000Z");
const BACKEND = "https://example-deployment-123.convex.cloud";

/** Local clock reads at request start and response; server Date header at whole-second resolution. */
function probe(localStart: number, localEnd: number, dateHeader: string | null = new Date(SERVER_SECOND).toUTCString()) {
  const reads = [localStart, localEnd];
  const fetchImpl = vi.fn(async () => new Response("1.0", { status: 200, headers: dateHeader ? { date: dateHeader } : {} }));
  return { fetchImpl, now: () => reads.shift() ?? localEnd };
}

describe("control-plane clock skew", () => {
  it("measures skew against the deployment's HTTP Date header with explicit uncertainty", async () => {
    const { fetchImpl, now } = probe(SERVER_SECOND + 300, SERVER_SECOND + 700);
    const measurement = await measureControlPlaneClockSkew({ backendUrl: BACKEND, fetchImpl, now });
    expect(fetchImpl).toHaveBeenCalledWith(new URL("/version", BACKEND), expect.objectContaining({ method: "GET", cache: "no-store" }));
    // Local midpoint +500 ms; server second midpoint +500 ms; uncertainty = RTT/2 + half-second header resolution.
    expect(measurement).toEqual({ ok: true, skewMs: 0, uncertaintyMs: 700, measuredAt: SERVER_SECOND + 700 });
    expect(controlPlaneClockReadiness(measurement)).toEqual({ ok: true, code: null });
  });

  it.each([
    ["ahead", 25_000],
    ["behind", -25_000],
  ])("fails readiness when the worker clock is %s by more than 20 s", async (_label, offset) => {
    const { fetchImpl, now } = probe(SERVER_SECOND + 500 + offset, SERVER_SECOND + 500 + offset);
    const measurement = await measureControlPlaneClockSkew({ backendUrl: BACKEND, fetchImpl, now });
    expect(measurement).toMatchObject({ ok: true, skewMs: offset });
    expect(controlPlaneClockReadiness(measurement)).toEqual({ ok: false, code: "CONTROL_PLANE_CLOCK_SKEW_EXCEEDED" });
  });

  it("counts measurement uncertainty against the 20 s budget", async () => {
    expect(CONTROL_PLANE_CLOCK_MAX_SKEW_MS).toBe(20_000);
    const within = await measureControlPlaneClockSkew({ backendUrl: BACKEND, ...probe(SERVER_SECOND + 19_000, SERVER_SECOND + 20_000) });
    expect(within).toMatchObject({ skewMs: 19_000, uncertaintyMs: 1_000 });
    expect(controlPlaneClockReadiness(within).ok).toBe(true);
    const over = await measureControlPlaneClockSkew({ backendUrl: BACKEND, ...probe(SERVER_SECOND + 19_400, SERVER_SECOND + 20_600) });
    expect(over).toMatchObject({ skewMs: 19_500, uncertaintyMs: 1_100 });
    expect(controlPlaneClockReadiness(over)).toEqual({ ok: false, code: "CONTROL_PLANE_CLOCK_SKEW_EXCEEDED" });
  });

  it("fails closed when skew cannot be established", async () => {
    const noHeader = await measureControlPlaneClockSkew({ backendUrl: BACKEND, ...probe(SERVER_SECOND, SERVER_SECOND, null) });
    const badHeader = await measureControlPlaneClockSkew({ backendUrl: BACKEND, ...probe(SERVER_SECOND, SERVER_SECOND, "not a date") });
    const slow = await measureControlPlaneClockSkew({ backendUrl: BACKEND, ...probe(SERVER_SECOND, SERVER_SECOND + 12_000) });
    const failed = await measureControlPlaneClockSkew({ backendUrl: BACKEND, fetchImpl: vi.fn(async () => { throw new Error("offline"); }), now: () => SERVER_SECOND });
    const noBackend = await measureControlPlaneClockSkew({ backendUrl: "", fetchImpl: vi.fn(), now: () => SERVER_SECOND });
    for (const measurement of [noHeader, badHeader, slow, failed, noBackend]) {
      expect(measurement.ok).toBe(false);
      expect(controlPlaneClockReadiness(measurement)).toEqual({ ok: false, code: "CONTROL_PLANE_CLOCK_UNVERIFIED" });
    }
  });
});
