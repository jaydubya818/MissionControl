import type { AuthConfig } from "convex/server";

// Clerk issuer URLs are public deployment configuration. This must match the
// Clerk application that provides VITE_CLERK_PUBLISHABLE_KEY to the browser.
const clerkIssuerDomain = "https://dear-sunbird-98.clerk.accounts.dev";

export default {
  providers: [
    {
      // OIDC consumes azp without returning it in UserIdentity. Keep the signed
      // claim available for the installed owner's exact authorized-party check.
      type: "customJwt",
      issuer: clerkIssuerDomain,
      jwks: `${clerkIssuerDomain}/.well-known/jwks.json`,
      algorithm: "RS256",
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
