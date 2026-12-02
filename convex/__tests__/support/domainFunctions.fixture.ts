/** Legacy domain-handler tests use in-memory doubles, not Convex transactions.
 * Exercise their existing business authorization here. The canonical Mission
 * boundary is qualified separately by the real-database isolation suite.
 *
 * Service Attempt plumbing stays real: serviceAttemptAction binds and carries
 * the claim, serviceInternalAction is the production builder, and the
 * service-internal query/mutation builders keep their declared capability gate
 * (SERVICE_EFFECT_NOT_ALLOWED) and strip the claim argument like production.
 * Only Mission-scoped authority resolution (requireServiceAttemptAuthority and
 * the filtered database) is omitted.
 */
import { vi } from "vitest";
vi.mock("../../lib/missionScopedFunctions", async () => {
  const actual = await vi.importActual<any>("../../lib/missionScopedFunctions");
  const raw = await vi.importActual<any>("../../_generated/server");
  const serviceInternal = (builder: any) => (capabilities: readonly string[]) => (definition: any) => builder({ ...definition,
    handler: (ctx: any, { __missionService, ...args }: any) => {
      if (__missionService && !capabilities.includes(__missionService.capability)) throw Error("SERVICE_EFFECT_NOT_ALLOWED");
      return definition.handler(ctx, args);
    },
  });
  const serviceInternalQuery = serviceInternal(raw.internalQuery);
  const serviceInternalMutation = serviceInternal(raw.internalMutation);
  return { ...actual, ...raw, contributorMutation: raw.mutation, reviewerMutation: raw.mutation,
    serviceAttemptAction: actual.serviceAttemptAction, serviceInternalAction: actual.serviceInternalAction,
    serviceInternalQuery, serviceInternalMutation,
    internalQuery: serviceInternalQuery([]), internalMutation: serviceInternalMutation([]) };
});
