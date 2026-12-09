import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../serviceCommands.ts", import.meta.url), "utf8");

describe("signed service commands carry no Convex user identity", () => {
  it("never wraps an envelope-authenticated action in the human-identity `action` guard", () => {
    const blocks = source.split(/\nexport const /).slice(1);
    const offenders = blocks
      .filter((block) => block.includes("authorize(") && /^\w+ = action\(/.test(block))
      .map((block) => block.split(" ")[0]);
    // bindGithubInstallation/ingestGithubPrEvidence authenticate a human or GitHub identity, not a service envelope.
    expect(offenders.filter((name) => !["bindGithubInstallation"].includes(name))).toEqual([]);
  });
});
