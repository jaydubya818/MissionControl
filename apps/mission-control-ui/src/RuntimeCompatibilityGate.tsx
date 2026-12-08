import { useEffect, useState, type ReactNode } from "react";
import { useConvex } from "convex/react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { RUNTIME_CONTRACT_VERSION } from "../../../convex/lib/runtimeContract";
import { Button } from "@/components/ui/button";
import { createRuntimeCheckLoop } from "@/lib/runtimeCheckLoop";
import {
  evaluateRuntimeCompatibility,
  shouldBypassRuntimeCompatibility,
} from "@/lib/runtimeCompatibility";

export function RuntimeCompatibilityNotice({
  clientVersion,
  serverVersion,
  technicalDetails,
  eyebrow = "Client and backend are out of sync",
  title = "Mission Control needs to reload",
  description = "A newer runtime contract is available. Your persisted work is safe. Reload before continuing so actions and validation use the same contract.",
}: {
  clientVersion?: number;
  serverVersion?: number;
  technicalDetails?: string;
  eyebrow?: string;
  title?: string;
  description?: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-app p-6 text-ink">
      <section
        role="alert"
        aria-labelledby="runtime-update-title"
        className="w-full max-w-xl rounded-xl border border-warn/45 bg-surface-1 p-6 shadow-xl"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-warn/35 bg-warn/10 text-warn">
          <ShieldCheck size={20} aria-hidden />
        </div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.18em] text-warn">
          {eyebrow}
        </p>
        <h1 id="runtime-update-title" className="mt-2 text-xl font-semibold">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          {description}
        </p>
        {clientVersion !== undefined && serverVersion !== undefined ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3 text-xs">
            <div>
              <dt className="text-ink-muted">Loaded client</dt>
              <dd className="mt-1 font-mono font-semibold text-ink">v{clientVersion}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Active backend</dt>
              <dd className="mt-1 font-mono font-semibold text-ink">v{serverVersion}</dd>
            </div>
          </dl>
        ) : null}
        {technicalDetails ? (
          <details className="mt-4 rounded-lg border border-line bg-surface-2 p-3 text-xs text-ink-secondary">
            <summary className="cursor-pointer font-medium text-ink">Technical details</summary>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap text-err">
              {technicalDetails}
            </pre>
          </details>
        ) : null}
        <Button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 min-h-11 gap-2"
        >
          <RefreshCw size={16} aria-hidden />
          Reload Mission Control
        </Button>
      </section>
    </main>
  );
}

export function RuntimeCompatibilityGate({ children }: { children: ReactNode }) {
  const convex = useConvex();
  const [serverVersion, setServerVersion] = useState<number>();
  const [checkError, setCheckError] = useState<string>();
  const bypassForE2E = shouldBypassRuntimeCompatibility(
    import.meta.env.DEV,
    import.meta.env.VITE_RUNTIME_CONTRACT_E2E_BYPASS,
  );

  useEffect(() => {
    if (bypassForE2E) return;

    let consecutiveFailures = 0;
    let disposed = false;

    const check = async () => {
      try {
        const result = await convex.query(api.runtimeCompatibility.get, {});
        if (disposed) return true;
        consecutiveFailures = 0;
        setServerVersion(result.contractVersion);
        setCheckError(undefined);
        return true;
      } catch (error) {
        if (disposed) return false;
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          setCheckError(
            error instanceof Error ? error.message : "Runtime compatibility check failed",
          );
        }
        return false;
      }
    };

    // 60 s while visible, paused while hidden, immediate on return (see lib/runtimeCheckLoop).
    const loop = createRuntimeCheckLoop({
      check,
      isHidden: () => document.hidden,
      onVisibilityChange: (listener) => {
        document.addEventListener("visibilitychange", listener);
        return () => document.removeEventListener("visibilitychange", listener);
      },
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    });
    loop.start();
    return () => {
      disposed = true;
      loop.stop();
    };
  }, [bypassForE2E, convex]);

  if (bypassForE2E) return children;

  const simulateMismatch =
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get("simulateRuntimeMismatch") === "1";
  const clientVersion = simulateMismatch
    ? RUNTIME_CONTRACT_VERSION - 1
    : RUNTIME_CONTRACT_VERSION;
  const compatibility = evaluateRuntimeCompatibility(
    clientVersion,
    serverVersion,
  );

  if (checkError && serverVersion === undefined) {
    return (
      <RuntimeCompatibilityNotice
        eyebrow="Runtime check unavailable"
        title="Mission Control is waiting for the backend"
        description="The compatibility endpoint is not ready yet. Your persisted work is safe. Mission Control will keep checking automatically, or you can reload after the backend finishes starting."
        technicalDetails={checkError}
      />
    );
  }

  if (compatibility.status === "CHECKING") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-app text-sm text-ink-muted">
        Checking runtime compatibility…
      </main>
    );
  }

  if (compatibility.status === "RELOAD_REQUIRED") {
    return (
      <RuntimeCompatibilityNotice
        clientVersion={compatibility.clientVersion}
        serverVersion={compatibility.serverVersion}
      />
    );
  }

  return children;
}
