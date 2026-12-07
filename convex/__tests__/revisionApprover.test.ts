import { describe, expect, it } from "vitest";
import { resolveRevisionApprover } from "../workOrders";

describe("resolveRevisionApprover", () => {
  it("uses the verified operator identity and ignores a caller-supplied approver", () => {
    expect(resolveRevisionApprover({ membership: { operatorId: "op_123", mode: "MEMBER" } }, "someone-else")).toBe("op_123");
  });

  it("fails closed when an enforced session carries no operator identity", () => {
    expect(() => resolveRevisionApprover({ membership: { mode: "MEMBER" } }, "operator")).toThrow(/approver identity/);
  });

  it("records the demo administrator explicitly in demo mode", () => {
    expect(resolveRevisionApprover({ membership: { mode: "DEMO" } })).toBe("demo:company-administrator");
  });

  it("uses the supplied value only when authorization is not enforced", () => {
    expect(resolveRevisionApprover(null, " jay ")).toBe("jay");
    expect(resolveRevisionApprover(null)).toBe("operator");
  });
});
