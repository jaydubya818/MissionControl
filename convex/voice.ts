/**
 * Voice Synthesis Functions
 *
 * Convex actions for TTS synthesis and voice artifact management.
 * Voice synthesis is currently disabled (ElevenLabs integration turned off, Dec 2026).
 */

import { v } from "convex/values";
import { query, mutation, action } from "./_generated/server";
import { internal } from "./_generated/api";

// ============================================================================
// QUERIES
// ============================================================================

/**
 * List voice artifacts for an agent or project.
 */
export const listArtifacts = query({
  args: {
    agentId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 50;

    if (args.agentId) {
      return await ctx.db
        .query("voiceArtifacts")
        .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
        .order("desc")
        .take(limit);
    }
    if (args.projectId) {
      return await ctx.db
        .query("voiceArtifacts")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .order("desc")
        .take(limit);
    }

    return await ctx.db
      .query("voiceArtifacts")
      .order("desc")
      .take(limit);
  },
});

/**
 * Get a single voice artifact.
 */
export const getArtifact = query({
  args: {
    artifactId: v.id("voiceArtifacts"),
  },
  handler: async (ctx, args) => {
    const artifact = await ctx.db.get(args.artifactId);
    if (!artifact) return null;

    // If audio is in Convex file storage, generate a URL
    let audioUrl = artifact.audioUrl;
    if (artifact.audioStorageId) {
      audioUrl = await ctx.storage.getUrl(artifact.audioStorageId as any) ?? undefined;
    }

    return { ...artifact, audioUrl };
  },
});

// ============================================================================
// MUTATIONS
// ============================================================================

/**
 * Store a voice artifact record.
 */
export const storeArtifact = mutation({
  args: {
    agentId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    text: v.string(),
    transcript: v.optional(v.string()),
    audioUrl: v.optional(v.string()),
    audioStorageId: v.optional(v.string()),
    provider: v.union(v.literal("ELEVENLABS"), v.literal("OTHER")),
    voiceId: v.optional(v.string()),
    durationMs: v.optional(v.number()),
    linkedMessageId: v.optional(v.id("telegraphMessages")),
    linkedMeetingId: v.optional(v.id("meetings")),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("voiceArtifacts", {
      ...args,
      metadata: {},
    });
  },
});

// ============================================================================
// ACTIONS
// ============================================================================

/**
 * Voice synthesis is disabled.
 *
 * The ElevenLabs integration was turned off after its API key was exposed and
 * revoked (Dec 2026). The action stays exported so existing clients get a clear
 * refusal instead of a missing-function error, and it keeps the operator gate so
 * the authorization ratchet still holds. It never reads a provider key or calls
 * a provider. Re-enable only with a new key held in Convex env, never in source.
 */
export const VOICE_SYNTHESIS_DISABLED_MESSAGE =
  "Voice synthesis is disabled. The ElevenLabs integration has been turned off.";

export const synthesize = action({
  args: {
    text: v.string(),
    agentId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    voiceId: v.optional(v.string()),
    modelId: v.optional(v.string()),
    stability: v.optional(v.number()),
    similarityBoost: v.optional(v.number()),
  },
  handler: async (ctx): Promise<never> => {
    // Authorization: a Convex `action` export is callable by anyone holding the
    // deployment URL. Keep the operator gate even while disabled.
    const access = await ctx.runQuery(internal.companyContext.assertAuthenticated, {});
    const budget = await ctx.runMutation(internal.companyContext.consumeProviderBudget, {
      operation: "voice.synthesize",
      actorId: access.actorId,
    });
    if (!budget.allowed) throw new Error(budget.message);

    throw new Error(VOICE_SYNTHESIS_DISABLED_MESSAGE);
  },
});
