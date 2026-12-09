import { describe, expect, it } from "vitest";
import path from "node:path";
import { contentTypeFor, parseRepository, resolveStaticPath } from "../lib/candidate-run.mjs";

describe("parseRepository", () => {
  it.each([
    ["https://github.com/jaydubya818/mc-qualification-todo.git", "jaydubya818/mc-qualification-todo"],
    ["https://github.com/jaydubya818/mc-qualification-todo", "jaydubya818/mc-qualification-todo"],
    ["git@github.com:jaydubya818/mc-qualification-todo.git", "jaydubya818/mc-qualification-todo"],
    ["https://x-access-token:abc@github.com/o/n.git", "o/n"],
  ])("extracts owner/name from %s", (url, expected) => {
    expect(parseRepository(url)).toBe(expected);
  });

  it("refuses anything that is not a GitHub owner/name", () => {
    expect(() => parseRepository("/local/path")).toThrow(/owner\/name/);
    expect(() => parseRepository("https://example.com/a/b.git")).toThrow(/owner\/name/);
  });
});

describe("resolveStaticPath", () => {
  const root = path.resolve("/srv/dist");
  it("maps / to index.html and ordinary paths inside the root", () => {
    expect(resolveStaticPath(root, "/")).toBe(path.join(root, "index.html"));
    expect(resolveStaticPath(root, "/main.js?x=1")).toBe(path.join(root, "main.js"));
  });
  it("never resolves outside the root for traversal, encoded traversal or malformed paths", () => {
    for (const request of ["/../secret", "/%2e%2e/secret", "/..%2f..%2fetc/passwd", "/a/%2e%2e/%2e%2e/x", "//../x"]) {
      const resolved = resolveStaticPath(root, request);
      expect(resolved === null || resolved.startsWith(`${root}${path.sep}`)).toBe(true);
    }
    expect(resolveStaticPath(root, "/a/%00")).toBeNull();
    expect(resolveStaticPath(root, "/%E0%A4%A")).toBeNull();
  });
});

describe("contentTypeFor", () => {
  it("serves the candidate's own file types with the right media type", () => {
    expect(contentTypeFor("index.html")).toMatch(/^text\/html/);
    expect(contentTypeFor("main.js")).toMatch(/javascript/);
    expect(contentTypeFor("styles.css")).toMatch(/^text\/css/);
    expect(contentTypeFor("x.bin")).toBe("application/octet-stream");
  });
});
