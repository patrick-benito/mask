import { env } from "cloudflare:workers";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";

export interface MockMessage {
  from: string;
  to: string;
  headers: Headers;
  raw: ReadableStream<Uint8Array>;
  rawSize: number;
  canBeForwarded: boolean;
  forward: ReturnType<typeof vi.fn>;
  reply: ReturnType<typeof vi.fn>;
  setReject: ReturnType<typeof vi.fn>;
}

export function mockMessage(input: {
  from?: string;
  to: string;
  subject?: string;
}): MockMessage {
  return {
    from: input.from ?? "sender@example.net",
    to: input.to,
    headers: new Headers({ subject: input.subject ?? "Hello" }),
    raw: new ReadableStream({
      start(controller) {
        controller.close();
      },
    }),
    rawSize: 0,
    canBeForwarded: true,
    forward: vi.fn(async () => undefined),
    reply: vi.fn(async () => undefined),
    setReject: vi.fn(),
  };
}

export async function deliver(
  message: MockMessage,
  overrides: Partial<Env> = {},
): Promise<void> {
  const ctx = createExecutionContext();
  if (!worker.email) throw new Error("Worker is missing an email handler");
  await worker.email(
    message as unknown as ForwardableEmailMessage,
    { ...env, ...overrides } as Env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

export async function resetDb(): Promise<void> {
  await env.DB.prepare("DELETE FROM activity_logs").run();
  await env.DB.prepare("DELETE FROM aliases").run();
}

export async function seedAlias(input: {
  localPart: string;
  enabled?: boolean;
  destinations?: string[];
  expiresAt?: string | null;
  maxForwards?: number | null;
  forwardCount?: number;
  deleted?: boolean;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO aliases (
      id, local_part, note, enabled, destinations, expires_at, max_forwards,
      forward_count, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.localPart,
      "",
      input.enabled === false ? 0 : 1,
      JSON.stringify(input.destinations ?? ["inbox@example.com"]),
      input.expiresAt ?? null,
      input.maxForwards ?? null,
      input.forwardCount ?? 0,
      now,
      now,
      input.deleted ? now : null,
    )
    .run();
  return id;
}

export async function fetchWorker(
  path: string,
  init: RequestInit = {},
  overrides: Partial<Env> = {},
): Promise<Response> {
  const ctx = createExecutionContext();
  const request = new Request(`https://mask.test${path}`, init);
  const response = await worker.fetch(request, { ...env, ...overrides } as Env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}
