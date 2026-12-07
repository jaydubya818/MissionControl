import type { HarnessExecutionBackend } from "@mission-control/workflow-engine";
import type { RegisteredHarnessAdapter } from "./harnessAdapterRegistry.js";

/**
 * A registration is remote-only when it can execute only in a remote sandbox
 * and its runtime identity is a container image rather than a worker-host
 * executable. Such an adapter is never offered local work: the registry
 * refuses persistent-worker and isolated-container backends it does not
 * declare, and planning/Attempt identity checks require an EXECUTABLE identity.
 */
export function isRemoteOnlyRegistration(registration: RegisteredHarnessAdapter): boolean {
  const { executionBackends } = registration.capabilities;
  return executionBackends.length === 1
    && executionBackends[0] === "remote-sandbox"
    && registration.runtimeArtifact.kind === "CONTAINER_IMAGE"
    && registration.runtimeArtifact.executableSha256 === null
    && typeof registration.runtimeArtifact.imageDigest === "string"
    && typeof registration.adapter.createRemoteInvocation === "function";
}

/**
 * Startup admission for registered harness adapters. Any adapter that can
 * execute on this host must report a READY local health check. A remote-only
 * adapter needs no local native runtime, but only on a worker whose
 * remote-sandbox backend is enabled; its per-Attempt sandbox and image checks
 * still run at dispatch.
 */
export async function harnessStartupReadinessIssues(
  registrations: RegisteredHarnessAdapter[],
  workerExecutionBackends: readonly HarnessExecutionBackend[],
): Promise<string[]> {
  const results = await Promise.all(registrations.map(async (registration) => {
    const identity = registration.manifest?.identity
      ?? { adapterId: registration.capabilities.adapter, adapterVersion: registration.capabilities.version };
    const label = `${identity.adapterId}/${identity.adapterVersion}`;
    if (isRemoteOnlyRegistration(registration)) {
      return workerExecutionBackends.includes("remote-sandbox")
        ? null
        : `${label}: remote-only adapter requires the remote-sandbox worker backend.`;
    }
    const health = await registration.adapter.health();
    return health.status === "READY" ? null : `${label}: ${health.details ?? health.status}`;
  }));
  return results.filter((issue): issue is string => issue !== null);
}
