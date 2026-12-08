/** Entrypoint step: print preflight codes (names only) and exit 78 (EX_CONFIG) on any error. */
import { cloudWorkerPreflight } from "./cloudWorkerPreflight.js";

const result = cloudWorkerPreflight(process.env);
console.log(JSON.stringify({ schema: "cloud-worker-preflight/v1", ok: result.ok, errors: result.errors,
  warnings: result.warnings, workerId: result.identity.workerId, present: result.present }));
process.exit(result.ok ? 0 : 78);
