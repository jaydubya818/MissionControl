import { describe, expect, it } from "vitest";
import { requestWorkOrderRevisionHandler } from "../workOrders";

const ctx: any = { db: { get: async () => ({ _id: "wo-2", projectId: "p", state: "READY" }) } };
const base = { workOrderId: "wo-2" as any, idempotencyKey: "k", changeSummary: "s", reason: "r" };

describe("service-filed WorkOrder revisions", () => {
  it("lets a service request only the verification contract, its change budget and metadata", async () => {
    for (const patch of [{ riskLevel: "LOW" }, { acceptanceCriteria: [] }, { title: "x" }, { requirements: [] }]) {
      await expect(requestWorkOrderRevisionHandler(ctx, { ...base, patch }, "service:orchestration-server"))
        .rejects.toThrow(/may only request revisions of verificationContract, changeBudget, metadata/);
    }
  });
});
