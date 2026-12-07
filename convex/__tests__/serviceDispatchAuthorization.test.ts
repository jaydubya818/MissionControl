import { expect, it } from "vitest";
import { dispatch, dispatchServiceInternal } from "../workOrders";

const handler = (fn: unknown) => (fn as { _handler: (ctx: unknown, args: unknown) => Promise<unknown> })._handler;

// An operator exists, so authorization is ENFORCED, and the caller carries no human identity.
function enforcedAnonymousCtx(order: Record<string, unknown>) {
  const query: Record<string, unknown> = {};
  Object.assign(query, {
    withIndex: () => query,
    filter: () => query,
    first: async () => ({ _id: "operator-a", active: true, tenantId: "tenant-a" }),
    unique: async () => null,
    take: async () => [{ _id: "operator-a", active: true }],
    collect: async () => [{ _id: "operator-a", active: true, tenantId: "tenant-a" }],
  });
  return {
    auth: { getUserIdentity: async () => null },
    db: {
      get: async (id: string) => (id === order._id ? order : { _id: id, tenantId: "tenant-a" }),
      query: () => query,
      patch: async () => {},
      insert: async () => "new-id",
      normalizeId: () => null,
    },
  };
}

const order = { _id: "order-a", tenantId: "tenant-a", projectId: "project-a", state: "READY" };

it("an authorized service dispatch does not need a human company membership", async () => {
  const ctx = enforcedAnonymousCtx(order);
  const result = await handler(dispatchServiceInternal)(ctx, {
    workOrderId: order._id,
    actorType: "SYSTEM",
    idempotencyKey: "svc-dispatch",
  }).then(() => "ok", (error: Error) => error.message);
  expect(String(result)).not.toMatch(/Company account is unavailable|authorized workspace is required/);
});

it("a human dispatch without a company membership is still refused", async () => {
  const ctx = enforcedAnonymousCtx(order);
  await expect(handler(dispatchServiceInternal)(ctx, {
    workOrderId: order._id,
    actorType: "HUMAN",
    idempotencyKey: "human-dispatch",
  })).rejects.toThrow(/Company account is unavailable|authorized workspace is required|unauthorized/i);
});

it("the public dispatch mutation still refuses a SYSTEM actor", async () => {
  const ctx = enforcedAnonymousCtx(order);
  await expect(handler(dispatch)(ctx, {
    workOrderId: order._id,
    actorType: "SYSTEM",
    idempotencyKey: "public-system",
  })).rejects.toThrow("Service dispatch requires an authenticated service command.");
});
