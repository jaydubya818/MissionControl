import { signLifecycleReceipt } from './lib/capabilityLifecycleWire';
import { prepareFenceAcknowledgment, capabilityBindings } from './capabilityPolicy';
/**
 * Convex HTTP Routes — Stripe webhooks and external integrations
 *
 * Stripe webhook signature is verified with STRIPE_WEBHOOK_SECRET (whsec_...) when set.
 */

import { httpRouter } from "convex/server";
import { makeFunctionReference } from 'convex/server';
import { httpAction } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  extractPrFromWebhookEvent,
  isSupportedPullRequestWebhookAction,
  verifyGithubWebhookSignature,
} from "./lib/githubCiIngest";
import {
  sha256Hex,
  verifyGithubInstallationSetup,
} from "./lib/githubAppAuth";
import { normalizeGithubIssue, normalizeProductError, readIntakeBody, verifyProductErrorSignature } from "./lib/factoryIntake";

const http = httpRouter();

http.route({
  path: '/capability-control/fence', method: 'POST',
  handler: httpAction(async (ctx, request) => {
    try {
      const body = request.body?.getReader();
      if (!body) return new Response('Missing body', { status: 400 });
      let size = 0; const chunks: Uint8Array[] = [];
      try { for (;;) { const { done, value } = await body.read(); if (done) break;
        size += value.length; if (size > 32_768) throw Error('CAPABILITY_PROTOCOL_INVALID'); chunks.push(value); }
      } finally { await body.cancel(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const { envelope } = JSON.parse(new TextDecoder().decode(bytes));
      const prepared = await prepareFenceAcknowledgment(envelope);
      const acknowledgment = await ctx.runMutation(makeFunctionReference<'mutation'>('capabilityPolicy:receiveFence'), { envelope, acknowledgment: prepared });
      return Response.json(acknowledgment, { headers: { 'Cache-Control': 'no-store' } });
    } catch { return Response.json({ code: 'CAPABILITY_FENCE_UNAVAILABLE' }, { status: 503 }); }
  }),
});

http.route({
  path: '/capability-control/lifecycle', method: 'POST',
  handler: httpAction(async (ctx, request) => {
    try {
      const body = request.body?.getReader();
      if (!body) return new Response('Missing body', { status: 400 });
      let size = 0; const chunks: Uint8Array[] = [];
      try { for (;;) { const { done, value } = await body.read(); if (done) break;
        size += value.length; if (size > 32_768) throw Error('CAPABILITY_PROTOCOL_INVALID'); chunks.push(value); }
      } finally { await body.cancel(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const { envelope } = JSON.parse(new TextDecoder().decode(bytes));
      const prepared = await ctx.runQuery(makeFunctionReference<'query'>('capabilityLifecycle:prepare'), { envelope });
      if (prepared.acknowledgment) return Response.json(prepared.acknowledgment, { headers: { 'Cache-Control': 'no-store' } });
      const receipt = prepared.receipt;
      const binding = capabilityBindings().find(item => item.ownerId === receipt.ownerId
        && item.organizationId === receipt.organizationId && item.installationId === receipt.installationId
        && item.backendId === receipt.backendId && item.incarnation === receipt.incarnation
        && item.enrollmentVersion === receipt.enrollmentVersion);
      if (!binding) throw Error('CAPABILITY_INSTALLATION_UNQUALIFIED');
      const signed = await signLifecycleReceipt(receipt, binding.acknowledgmentKey);
      const acknowledgment = await ctx.runMutation(makeFunctionReference<'mutation'>('capabilityLifecycle:acknowledge'), { envelope, acknowledgment: signed });
      return Response.json(acknowledgment, { headers: { 'Cache-Control': 'no-store' } });
    } catch { return Response.json({ code: 'CAPABILITY_LIFECYCLE_UNAVAILABLE' }, { status: 503 }); }
  }),
});

/** Maximum accepted age of a Stripe signature timestamp. */
const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verify Stripe-Signature header (HMAC-SHA256) using Web Crypto.
 * Header format: "t=timestamp,v1=hex_signature[,v0=...]"
 * Signed payload: "${timestamp}.${rawBody}"
 */
async function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const parts = signatureHeader.split(",").reduce((acc, part) => {
    const [k, v] = part.split("=");
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {} as Record<string, string>);
  const timestamp = parts["t"];
  const v1 = parts["v1"];
  if (!timestamp || !v1) return false;
  // Bound how long a captured, still-valid signature stays usable. Stripe's own
  // libraries apply the same 5-minute tolerance. Exactly-once semantics come
  // from `revenue.record`, which dedupes on the Stripe `event.id`
  // (`externalId`, `by_external_id`); this check bounds the injection window
  // for events that have not been seen at all.
  const issuedAtSeconds = Number(timestamp);
  if (!Number.isFinite(issuedAtSeconds)) return false;
  const skewSeconds = Math.abs(Date.now() / 1000 - issuedAtSeconds);
  if (skewSeconds > STRIPE_SIGNATURE_TOLERANCE_SECONDS) return false;
  const signedPayload = `${timestamp}.${rawBody}`;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(signedPayload)
  );
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (v1.length !== expected.length) return false;
  let eq = true;
  for (let i = 0; i < v1.length; i++) {
    if (v1[i] !== expected[i]) eq = false;
  }
  return eq;
}

http.route({
  path: "/stripe/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    const signature = request.headers.get("stripe-signature");
    const secret = process.env.STRIPE_WEBHOOK_SECRET;

    // Fail closed when the webhook is unconfigured — matching /github/webhook.
    // An unverified body must never be able to write revenue records.
    if (!secret) {
      return new Response("Stripe webhook is not configured", { status: 503 });
    }
    const valid = await verifyStripeSignature(body, signature, secret);
    if (!valid) {
      return new Response("Webhook signature verification failed", { status: 401 });
    }

    let event: {
      id: string;
      type: string;
      data: { object: Record<string, any> };
    };
    try {
      event = JSON.parse(body);
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const obj = event.data?.object;
    if (!obj) {
      return new Response("Missing event data", { status: 400 });
    }

    const typeMap: Record<string, string> = {
      "charge.succeeded": "CHARGE",
      "invoice.paid": "SUBSCRIPTION",
      "charge.refunded": "REFUND",
      "payout.paid": "PAYOUT",
    };

    const eventType = typeMap[event.type];
    if (!eventType) {
      return new Response("OK (ignored)", { status: 200 });
    }

    const amount = (obj.amount ?? obj.amount_paid ?? 0) / 100;
    const currency = (obj.currency ?? "usd").toUpperCase();

    await ctx.runMutation(api.revenue.record, {
      source: "STRIPE",
      eventType: eventType as "CHARGE" | "SUBSCRIPTION" | "REFUND" | "PAYOUT",
      amount,
      currency,
      description: obj.description ?? event.type,
      customerId: obj.customer ?? undefined,
      customerEmail: obj.receipt_email ?? obj.customer_email ?? undefined,
      externalId: event.id,
      externalRef: obj.id,
    });

    return new Response("OK", { status: 200 });
  }),
});

http.route({
  path: "/github/app/setup",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    const installationId = url.searchParams.get("installation_id");
    if (!state || !code || !installationId) {
      return new Response("GitHub App setup parameters are incomplete", { status: 400 });
    }

    let setup: {
      session: Doc<"githubAppSetupSessions">;
      repository: Doc<"workspaceRepositories">;
    };
    try {
      setup = await ctx.runQuery(internal.githubAppConnections.resolveSetupSession, {
        stateHash: await sha256Hex(state),
      });
    } catch {
      return new Response("GitHub App setup session is invalid or expired", { status: 400 });
    }

    const appId = process.env.GITHUB_APP_ID;
    const clientId = process.env.GITHUB_APP_CLIENT_ID;
    const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET;
    const privateKey = process.env.GITHUB_APP_PRIVATE_KEY;
    if (!appId || !clientId || !clientSecret || !privateKey) {
      await ctx.runMutation(internal.githubAppConnections.completeSetupSession, {
        setupSessionId: setup.session._id,
        status: "FAILED",
        error: "GitHub App server credentials are incomplete.",
      });
      return new Response("GitHub App server configuration is incomplete", { status: 503 });
    }

    try {
      const verified = await verifyGithubInstallationSetup({
        code,
        installationId,
        repository: setup.repository.repository,
        appId,
        clientId,
        clientSecret,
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
      await ctx.runMutation(internal.githubAppConnections.completeSetupSession, {
        setupSessionId: setup.session._id,
        status: "COMPLETED",
        installationId: verified.installationId,
      });

      const appUrl = process.env.MISSION_CONTROL_APP_URL;
      if (appUrl) {
        const redirect = new URL(appUrl);
        redirect.searchParams.set("github_app", "connected");
        redirect.searchParams.set("project", String(setup.repository.projectId));
        return Response.redirect(redirect.toString(), 302);
      }
      return new Response("GitHub App connected. Return to Mission Control.", { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "GitHub App verification failed.";
      await ctx.runMutation(internal.githubAppConnections.completeSetupSession, {
        setupSessionId: setup.session._id,
        status: "FAILED",
        error: message.slice(0, 1_000),
      });
      return new Response("GitHub App verification failed", { status: 403 });
    }
  }),
});

http.route({
  path: "/github/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let body: string;
    try { body = await readIntakeBody(request, 1_048_576); }
    catch { return new Response("GitHub webhook body is invalid or exceeds 1 MiB", { status: 413 }); }
    const secret = process.env.GITHUB_WEBHOOK_SECRET;
    const signature = request.headers.get("x-hub-signature-256");
    const deliveryId = request.headers.get("x-github-delivery");
    const event = request.headers.get("x-github-event") ?? "";
    if (!deliveryId || !event) {
      return new Response("GitHub delivery and event headers are required", { status: 400 });
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(deliveryId) || !/^[a-z_]{1,100}$/.test(event)) {
      return new Response("GitHub delivery or event header is invalid", { status: 400 });
    }
    if (!secret) {
      return new Response("GitHub webhook is not configured", { status: 503 });
    }
    const valid = await verifyGithubWebhookSignature(body, signature, secret);
    if (!valid) {
      return new Response("GitHub webhook signature verification failed", { status: 401 });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(body);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid body");
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const repository = payload.repository as { id?: number; full_name?: string } | undefined;
    const installation = payload.installation as { id?: number } | undefined;
    const delivery = await ctx.runMutation(
      internal.githubAppConnections.beginWebhookDelivery,
      {
        deliveryId,
        event,
        action: typeof payload.action === "string" ? payload.action : undefined,
        repository: repository?.full_name,
        providerRepositoryId: repository?.id != null ? String(repository.id) : undefined,
        installationId: installation?.id != null ? String(installation.id) : undefined,
        signatureStatus: "VALID",
        payloadDigest: `sha256=${await sha256Hex(body)}`,
      }
    );
    if (delivery.duplicate) {
      return new Response("OK (duplicate)", { status: 200 });
    }
    if (!delivery.accepted || !delivery.deliveryRecordId) {
      return new Response(delivery.error ?? "GitHub installation is not authorized", { status: delivery.inFlight ? 409 : 403 });
    }

    const complete = async (
      status: "PROCESSED" | "IGNORED" | "FAILED",
      result?: string,
      error?: string
    ) => {
      await ctx.runMutation(internal.githubAppConnections.completeWebhookDelivery, {
        deliveryRecordId: delivery.deliveryRecordId!,
        processingAttempt: delivery.processingAttempt!,
        status,
        result,
        error,
      });
    };

    if (event === "issues") {
      try {
        const result = await ctx.runMutation(makeFunctionReference<"mutation">("factory/intake:receive"), {
          githubDeliveryId: delivery.deliveryRecordId, deliveryId,
          payloadDigest: `sha256=${await sha256Hex(body)}`, source: normalizeGithubIssue(payload, Date.now()),
        });
        await complete(result.accepted ? "PROCESSED" : "IGNORED", result.accepted ? "Recorded issue intake. Mission execution is separately governed." : result.reason);
        return Response.json(result, { status: result.accepted ? 202 : 200 });
      } catch {
        await complete("FAILED", undefined, "Issue intake validation or processing failed.");
        return new Response("GitHub issue intake failed", { status: 500 });
      }
    }

    if (event === "installation" || event === "installation_repositories") {
      const removed = payload.repositories_removed as Array<{ id?: number }> | undefined;
      await ctx.runMutation(internal.githubAppConnections.markInstallationChanged, {
        installationId: String(installation?.id),
        action: typeof payload.action === "string" ? payload.action : "changed",
        removedProviderRepositoryIds: removed
          ?.flatMap((candidate) => candidate.id == null ? [] : [String(candidate.id)]),
      });
      await complete("PROCESSED", `Recorded GitHub installation action ${String(payload.action ?? "changed")}.`);
      return new Response("OK", { status: 200 });
    }

    const prRef = extractPrFromWebhookEvent(event, payload);
    if (!prRef) {
      await complete("IGNORED", "Event does not carry supported pull request evidence.");
      return new Response("OK (ignored)", { status: 200 });
    }

    if (
      event === "pull_request" &&
      !isSupportedPullRequestWebhookAction(payload.action)
    ) {
      await complete("IGNORED", `Unsupported pull_request action ${String(payload.action ?? "")}.`);
      return new Response("OK (ignored action)", { status: 200 });
    }

    if (event === "check_run" && payload.action !== "completed") {
      await complete("IGNORED", `Unsupported check_run action ${String(payload.action ?? "")}.`);
      return new Response("OK (ignored action)", { status: 200 });
    }

    if (event === "pull_request_review" && payload.action !== "submitted") {
      await complete("IGNORED", `Unsupported pull_request_review action ${String(payload.action ?? "")}.`);
      return new Response("OK (ignored action)", { status: 200 });
    }

    try {
      await ctx.runAction(internal.factory.prChecks.ingestPullRequestFromWebhook, {
        prUrl: prRef.prUrl,
        projectId: delivery.projectId,
        sourceEventId: deliveryId,
      });

      const review = payload.review as { state?: string; body?: string; html_url?: string } | undefined;
      if (
        event === "pull_request_review" &&
        review?.state === "changes_requested" &&
        delivery.projectId
      ) {
        await ctx.runMutation(internal.factory.metaLoop.ingestSignal, {
          projectId: delivery.projectId,
          kind: "SKILL_UPDATE",
          signalClass: "REVIEW_CORRECTION",
          target: `${prRef.owner}/${prRef.repo}`,
          title: `Reduce recurring review correction in ${prRef.repo}`,
          summary: review.body?.slice(0, 1_000) || "Pull request review requested changes.",
          sourceRef: deliveryId,
          sourceLinks: [review.html_url ?? prRef.prUrl],
          confidence: 0.75,
          impact: "MEDIUM",
          payload: { prUrl: prRef.prUrl },
        });
      }
      await complete("PROCESSED", `Ingested ${event} for ${prRef.prUrl}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "GitHub webhook processing failed.";
      await complete("FAILED", undefined, message.slice(0, 1_000));
      return new Response("GitHub webhook processing failed", { status: 500 });
    }

    return new Response("OK", { status: 200 });
  }),
});

http.route({
  path: "/factory/product-errors",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const connectionKey = request.headers.get("x-mc-connection");
    const deliveryId = request.headers.get("x-mc-delivery");
    if (!connectionKey || !deliveryId) return new Response("Connection and delivery headers are required", { status: 400 });
    let body: string;
    try { body = await readIntakeBody(request); }
    catch { return new Response("Application-error body is invalid or exceeds 64 KiB", { status: 413 }); }
    let connection;
    try { connection = await ctx.runQuery(makeFunctionReference<"query">("factory/intake:resolveProductConnection"), { connectionKey }); }
    catch { return new Response("Application-error connection is unavailable", { status: 403 }); }
    const secret = connection?.secretEnv ? process.env[connection.secretEnv] : undefined;
    if (!connection || !secret) return new Response("Application-error connection is unavailable", { status: 503 });
    if (!(await verifyProductErrorSignature({ body, timestamp: request.headers.get("x-mc-timestamp"), signature: request.headers.get("x-mc-signature"), secret, now: Date.now(), connectionKey, deliveryId }))) {
      return new Response("Application-error signature verification failed", { status: 401 });
    }
    try {
      const source = normalizeProductError(JSON.parse(body), Date.now());
      const result = await ctx.runMutation(makeFunctionReference<"mutation">("factory/intake:receive"), {
        policyId: connection.policyId, deliveryId, payloadDigest: `sha256=${await sha256Hex(body)}`, source,
      });
      return Response.json(result, { status: 202 });
    } catch {
      return new Response("Application-error envelope is invalid or conflicts with a prior delivery", { status: 400 });
    }
  }),
});

export default http;
