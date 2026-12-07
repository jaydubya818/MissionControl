import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const BASE_FIXTURE = path.join(here, "verifier-selftest-fixture.html");
export const DEFECTS = JSON.parse(readFileSync(path.join(here, "negative/defects.json"), "utf8")).defects;

/** Applies one defect to the base fixture; every replacement must match exactly once. */
export function defectiveFixture(base, defect) {
  let html = base;
  for (const { from, to } of defect.replace) {
    const occurrences = html.split(from).length - 1;
    if (occurrences !== 1) throw new Error(`defect ${defect.name}: "${from}" matched ${occurrences} times`);
    html = html.replace(from, () => to);
  }
  return html;
}

/** Identity of a served fixture, used as the self-test's stand-in commit and artifact digest. */
export function fixtureIdentity(html) {
  return {
    commit: createHash("sha1").update(html).digest("hex"),
    artifactDigest: `sha256:${createHash("sha256").update(html).digest("hex")}`,
  };
}

/** Serves the base fixture at / and each defect at /negative/<name>/ on loopback only. */
export async function startFixtureServer() {
  const base = readFileSync(BASE_FIXTURE, "utf8");
  const pages = new Map([["/", base]]);
  for (const defect of DEFECTS) pages.set(`/negative/${defect.name}/`, defectiveFixture(base, defect));
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, "http://fixture").pathname;
    const html = pages.get(pathname);
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    if (!html) {
      response.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    pages,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
