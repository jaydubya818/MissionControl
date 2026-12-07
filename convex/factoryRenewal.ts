import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifyGithubInstallationAccess } from "./lib/githubAppAuth";

/**
 * Keeps the two 24-hour expiries alive for an explicitly configured repository:
 * the GitHub App installation verification and each Factory readiness
 * assessment. It does nothing unless both env vars are set, so it is inert in
 * every deployment that has not opted in.
 *
 *   MC_QUALIFICATION_RENEWAL_REPOSITORY_ID  workspaceRepositories id
 *   MC_QUALIFICATION_RENEWAL_VERSION_IDS    comma-separated factoryDefinitionVersions ids
 *
 * It re-records evidence only. It never activates a version, approves work,
 * dispatches runs, or changes any policy, budget, or scope.
 */
export const renewQualificationReadiness = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ran: boolean; github?: boolean; assessed?: number }> => {
    const repositoryId = process.env.MC_QUALIFICATION_RENEWAL_REPOSITORY_ID;
    const versionIds = (process.env.MC_QUALIFICATION_RENEWAL_VERSION_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (!repositoryId || versionIds.length === 0) return { ran: false };

    let github = false;
    const appId = process.env.GITHUB_APP_ID;
    const privateKey = process.env.GITHUB_APP_PRIVATE_KEY;
    if (appId && privateKey) {
      try {
        const setup = await ctx.runQuery(
          internal.githubAppConnections.getInstallationForVerification,
          { repositoryId: repositoryId as Id<"workspaceRepositories"> },
        );
        if (setup.installation) {
          const verified = await verifyGithubInstallationAccess({
            installationId: setup.installation.installationId,
            repository: setup.repository.repository,
            appId,
            privateKey,
          });
          await ctx.runMutation(internal.githubAppConnections.upsertInstallation, {
            repositoryId: setup.repository._id,
            providerRepositoryId: verified.providerRepositoryId,
            installationId: verified.installationId,
            appId,
            accountLogin: verified.accountLogin,
            accountType: verified.accountType,
            repositorySelection: verified.repositorySelection,
            permissions: verified.permissions,
            subscribedEvents: verified.subscribedEvents,
            status: "CONNECTED",
            installedAt: verified.installedAt,
            verifiedAt: verified.verifiedAt,
            lastTokenIssuedAt: verified.lastTokenIssuedAt,
          });
          github = true;
        }
      } catch (error) {
        console.error(
          "Scheduled GitHub installation verification failed",
          error instanceof Error ? error.message : "Unknown error",
        );
      }
    }

    let assessed = 0;
    for (const id of versionIds) {
      try {
        await ctx.runMutation(internal.factory.configuration.renewReadiness, {
          factoryDefinitionVersionId: id as Id<"factoryDefinitionVersions">,
        });
        assessed += 1;
      } catch (error) {
        console.error(
          "Scheduled Factory readiness assessment failed",
          id,
          error instanceof Error ? error.message : "Unknown error",
        );
      }
    }
    return { ran: true, github, assessed };
  },
});
