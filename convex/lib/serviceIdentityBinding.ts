/**
 * Opt-in project/repository binding for the worker service identity.
 *
 * Unset or blank configuration keeps the legacy behavior: the deployment-wide
 * service identity may declare any project/repository scope, which each command
 * then checks against its target. Once configured, the configuration must be a
 * valid binding document or every service command is refused (fail closed). A
 * service identity listed in the document may only declare its bound projects
 * (and, when given, repositories); identities not listed keep legacy behavior.
 *
 * Example value for MISSION_CONTROL_SERVICE_BINDINGS:
 * {"schema":"mc-service-identity-bindings/v1",
 *  "bindings":{"<serviceId>":{"projectIds":["<projectId>"],"repositoryIds":["<repositoryId>"]}}}
 */
export const SERVICE_IDENTITY_BINDINGS_ENV = "MISSION_CONTROL_SERVICE_BINDINGS";
export const SERVICE_IDENTITY_BINDINGS_SCHEMA = "mc-service-identity-bindings/v1";

const SAFE_ID = /^[A-Za-z0-9._:/-]{1,200}$/;
const MAX_BINDINGS = 50;
const MAX_IDS = 100;

export type ServiceIdentityBindingDecision =
  | { allowed: true; bound: boolean }
  | { allowed: false; reason: "service-binding-invalid" | "service-project-not-bound" | "service-repository-not-bound" };

const INVALID = { allowed: false as const, reason: "service-binding-invalid" as const };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the ids, `undefined` when optional and absent, or `null` when malformed. */
function idList(value: unknown, required: boolean): string[] | undefined | null {
  if (value === undefined) return required ? null : undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_IDS
    || !value.every((item) => typeof item === "string" && SAFE_ID.test(item))
    || new Set(value).size !== value.length) {
    return null;
  }
  return value as string[];
}

export function evaluateServiceIdentityBinding(
  raw: string | undefined,
  envelope: { serviceId: string; projectId: string; repositoryId: string },
): ServiceIdentityBindingDecision {
  if (raw === undefined || raw.trim() === "") return { allowed: true, bound: false };
  let config: unknown;
  try {
    config = JSON.parse(raw);
  } catch {
    return INVALID;
  }
  if (!isRecord(config) || config.schema !== SERVICE_IDENTITY_BINDINGS_SCHEMA || !isRecord(config.bindings)
    || Object.keys(config).some((key) => key !== "schema" && key !== "bindings")) {
    return INVALID;
  }
  const entries = Object.entries(config.bindings);
  if (entries.length < 1 || entries.length > MAX_BINDINGS) return INVALID;
  let selected: { projectIds: string[]; repositoryIds?: string[] } | undefined;
  for (const [serviceId, value] of entries) {
    if (!SAFE_ID.test(serviceId) || !isRecord(value)
      || Object.keys(value).some((key) => key !== "projectIds" && key !== "repositoryIds")) {
      return INVALID;
    }
    const projectIds = idList(value.projectIds, true);
    const repositoryIds = idList(value.repositoryIds, false);
    if (projectIds === null || projectIds === undefined || repositoryIds === null) return INVALID;
    if (serviceId === envelope.serviceId) selected = { projectIds, repositoryIds };
  }
  if (!selected) return { allowed: true, bound: false };
  if (!selected.projectIds.includes(envelope.projectId)) {
    return { allowed: false, reason: "service-project-not-bound" };
  }
  if (selected.repositoryIds && !selected.repositoryIds.includes(envelope.repositoryId)) {
    return { allowed: false, reason: "service-repository-not-bound" };
  }
  return { allowed: true, bound: true };
}
