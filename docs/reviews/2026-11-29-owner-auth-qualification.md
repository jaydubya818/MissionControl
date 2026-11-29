# Owner review authorization correction

Status: HOLD. This candidate is not deployed or approved for release.

The existing owner could sign in and list a proposal, but opening its exact review digest failed at `permitLifecycleOwner`. The enrolled issuer, subject, audience and authorized party matched the browser's native Clerk claim metadata.

A disposable loopback Convex backend reproduced the mechanism. The OIDC provider consumes `azp` without exposing it in `UserIdentity`. The proposed custom-JWT provider retains the signed claim, with the same Clerk issuer, Convex audience, RS256 algorithm and public Clerk JWKS. The owner predicate continues to require the exact subject, issuer and authorized party. When Convex omits `aud`, the predicate requires both the issuer-scoped token identifier and an exact source-pinned provider audience.

The fixture executes the byte-identical owner predicate extracted from this candidate. OIDC fails the predicate; custom JWT passes. Missing/null/wrong audience, foreign issuer, invalid signature and expired tokens are rejected by the real backend. Missing/foreign authorized parties and foreign subjects fail the actual predicate. No real owner token or cloud deployment is used by that fixture.

The identity-consumer inventory covered all 23 source files calling `getUserIdentity`. No consumer reads an OIDC profile field whose normalized name changes under custom JWT. The unchanged issuer retains the same issuer-scoped token identifier in both tested provider paths.

Both provider paths allow a deliberately malicious fixture issuer to sign private aliases that shadow `subject` and `tokenIdentifier`. The real Clerk claim configuration must therefore be verified to exclude reserved identity aliases and user-writable top-level claim injection before release. This candidate does not claim that configuration was verified.

The existing live-source dependency graph failed the required security audit. The isolated correction applies the already prepared dependency patches from source `8b3e85b52f2171b01ac5fcc7295962c2cfd14182`, preserves live-source extra dependencies and uses the previously authorized Node 20.18.1 minimum. Both production and all-dependency audits now report zero vulnerabilities, without a new exception.

The verified live source base is `12e636d50d0cd8e6e323ce30d32f199f4f8fd81c`. This checkout is separate from the frozen operator source and the integration branch owned by another session. This PR must not deploy the broader integration branch or imply that its runtime contract is qualified.

## Remaining release evidence

- Verify the current Clerk token claim configuration and its reserved-field/user-metadata boundary.
- Rerun exact proposal review and draft-only authorization using a real Clerk owner session. The test browser relaunched without restoring its previous native session; persistent profiles and encrypted automatic restore are now configured, but this does not recover the missing MissionControl session.
- Complete MyEve draft submission and canonical readback after real owner authorization.
- Confirm exact-head hosted CI and independent review before any controlled backend deployment or frontend promotion.

Production traffic, both tester installations and `different-gopher-55` remain unchanged. No Plan approval, Work authorization, budget reset, history deletion or deployment-protection exception is part of this correction.

## Primary references

- [Convex custom JWT configuration](https://docs.convex.dev/auth/advanced/custom-jwt).
- [Convex JWT identity construction](https://github.com/get-convex/convex-backend/blob/main/crates/keybroker/src/broker.rs).

The patched MCP SDK identity is pinned to 1.32.2 in both host and control-plane tool snapshots, matching the installed and declared library. Existing grants are not rewritten or reapproved. The existing coherent-old-grant rejection test remains enforced. The composite Telegram project now explicitly includes the authentication configuration it imports.

## Local correction validation

The combined tree passes workspace-wide typecheck and all workspace tests, including 1,836 backend tests and 848 orchestration tests (11 existing skips). The orchestration server builds and passes its real startup check. Production and all-dependency security audits, the authorization ratchet, repository secret scan and factory documentation checks pass.

Before the optional CLI was retired, a real loopback FastMCP 3.33.0 / MCP SDK 1.32.2 / Zod 4.6.6 compatibility check passed. That is historical evidence, not a check of the current dependency graph. FastMCP and its Undici dependency are no longer shipped by this candidate. The current graph passes all workspace tests, server build/start and required security gates after retirement. The orchestration server declares Node 20.18.1 as its supported minimum; the hosted typecheck/startup job tests that version. The separately contained Fab executor requires Node 24, and its unit/system qualification jobs retain Node 24. These checks do not close the real Clerk release evidence above.

## Retired optional development dependency

The optional Taskmaster CLI requires Zod 3, whose current release is affected by the high-severity advisory 1243066. Forcing its legacy parser onto Zod 4 is not a qualified fix. This correction removes the development-only CLI dependency and its two command aliases. Its provider-only regression test is removed with the unreachable provider dependency; the required whole-graph security audit remains the guard against reintroducing affected packages. No application source imports the CLI, and no application source imports the incompatible optional `openai/helpers/zod` path. The Zod patch is scoped to major version 4.

Hosted browser jobs use Ubuntu 24.04 because the pinned Playwright release rejects Ubuntu 26.04. The typecheck and startup CI job explicitly tests the Node 20.18.1 floor. Automatic Vercel deployment is disabled for this correction branch, with the existing main guard retained.

## Canonical action registration

Enterprise qualification found four action modules importing the raw public builder. They now use the existing shared boundary without an exception. Human capability challenges use its authenticated action and reject anonymous calls before policy access with the canonical authentication error. Signed Sofie service routes use its service action while retaining their exact signature, owner and permit-denial guards. No service claim is bound or added by these handlers. Neither the MissionControl UI nor MyEve client matches the old anonymous-only error string.

The final backend regression passes 1,843 tests, and all 28 Node report/boundary controls pass. Seven wrapper regressions cover verified service calls without Clerk, invalid signatures causing no writes, anonymous owner refusal, unchanged owner forwarding and verified refusal auditing. Crypto is mocked only in these wiring tests; they do not qualify real signing or Clerk authentication. A real disposable Convex push of this modified tree succeeded, and Sofie intake passed all 50 checks with generated fixture identities. The hosted 60-second setup timeout did not reproduce locally (both preparation experiments finished in about six seconds); no fixture authentication or timeout change was made. The exact committed hosted rerun remains required.
