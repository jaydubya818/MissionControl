import { describe, expect, it } from "vitest";
import { executionRoutingWorkloadClass } from "../lib/executionRouting";

describe("execution routing workload class", () => {
  it("judges a VERIFICATION Factory version's route as VERIFICATION work whatever the WorkOrder kind", () => {
    expect(executionRoutingWorkloadClass("VERIFICATION", "SOFTWARE_CHANGE")).toBe("VERIFICATION");
    expect(executionRoutingWorkloadClass("VERIFICATION", undefined)).toBe("VERIFICATION");
  });
  it("keeps the WorkOrder kind for delivery versions", () => {
    expect(executionRoutingWorkloadClass("SOFTWARE", "SOFTWARE_CHANGE")).toBe("SOFTWARE_CHANGE");
    expect(executionRoutingWorkloadClass(undefined, undefined)).toBe("SOFTWARE_CHANGE");
    expect(executionRoutingWorkloadClass("SOFTWARE", "MISSION_PLANNING")).toBe("MISSION_PLANNING");
  });
  it("maps automation versions to AUTOMATION", () => {
    expect(executionRoutingWorkloadClass("INTELLIGENT_AUTOMATION", "SOFTWARE_CHANGE")).toBe("AUTOMATION");
  });
});
