import path from "node:path";

const MEDIA_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export function contentTypeFor(file) {
  return MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

/** owner/name from a GitHub https or ssh remote URL; credentials in the URL are ignored. */
export function parseRepository(remoteUrl) {
  const match = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(String(remoteUrl ?? "").trim());
  if (!match) throw new Error("Candidate remote is not a GitHub owner/name repository.");
  return `${match[1]}/${match[2]}`;
}

/** Maps a request path to a file under root, or null when it escapes root or is malformed. */
export function resolveStaticPath(root, requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, "http://127.0.0.1").pathname);
  } catch {
    return null;
  }
  if (pathname.includes("\0")) return null;
  const target = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
  return target === root || target.startsWith(`${root}${path.sep}`) ? target : null;
}
