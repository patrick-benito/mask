import { Hono } from "hono";
import type { AuthUser } from "./auth";
import {
  getAliasById,
  getAliasByLocalPart,
  insertAlias,
  listAliases,
  listLogs,
  serializeAlias,
  softDeleteAlias,
  statsSince,
  totalsSince,
  updateAlias,
} from "./db";
import {
  addDestination,
  allowedDestinationEmails,
  DestinationError,
  listDestinations,
} from "./destinations";
import { loadConfig, type Env } from "./env";
import {
  generateLocalPart,
  isValidLocalPart,
  normalizeLocalPart,
} from "./ids";

type ApiEnv = {
  Bindings: Env;
  Variables: { user: AuthUser };
};

export const api = new Hono<ApiEnv>();

api.get("/me", (c) => {
  const config = loadConfig(c.env);
  return c.json({
    email: c.get("user").email,
    aliasDomain: config.aliasDomain,
    wildcardMode: config.wildcardMode,
    unknownAddressAction: config.unknownAddressAction,
  });
});

api.get("/config", async (c) => {
  const config = loadConfig(c.env);
  const destinations = await listDestinations(c.env);
  return c.json({
    aliasDomain: config.aliasDomain,
    defaultDestination: destinations.defaultDestination,
    destinations: destinations.destinations,
    liveDestinations: destinations.live,
    wildcardMode: config.wildcardMode,
    unknownAddressAction: config.unknownAddressAction,
    logRetentionDays: config.logRetentionDays,
  });
});

api.get("/stats", async (c) => {
  const since = daysAgoIso(30);
  const totals = await totalsSince(c.env.DB, since);
  return c.json({ windowDays: 30, ...totals });
});

api.get("/aliases", async (c) => {
  const config = loadConfig(c.env);
  const q = c.req.query("q")?.trim() || undefined;
  const status = c.req.query("status")?.trim() || undefined;
  const rows = await listAliases(c.env.DB, { q, status });
  const stats = await statsSince(c.env.DB, daysAgoIso(30));
  return c.json({
    aliases: rows.map((row) => ({
      ...serializeAlias(row, config),
      stats: stats.get(row.id) ?? { forwarded: 0, blocked: 0 },
    })),
  });
});

api.post("/aliases/generate", async (c) => {
  const body = await readJson<{ prefix?: string }>(c.req.raw);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const localPart = generateLocalPart(body?.prefix);
    const existing = await getAliasByLocalPart(c.env.DB, localPart);
    if (!existing) return c.json({ localPart });
  }
  return c.json({ error: "Unable to generate a unique alias" }, 500);
});

api.post("/aliases", async (c) => {
  const config = loadConfig(c.env);
  const body = await readJson<{
    localPart?: string;
    generate?: boolean;
    prefix?: string;
    note?: string;
    destinations?: string[];
    expiresAt?: string | null;
    maxForwards?: number | null;
  }>(c.req.raw);

  if (!body) return c.json({ error: "Invalid JSON body" }, 400);

  let localPart = body.localPart ? normalizeLocalPart(body.localPart) : "";
  if (!localPart && body.generate) {
    localPart = generateLocalPart(body.prefix || body.note);
  }
  if (!isValidLocalPart(localPart)) {
    return c.json({ error: "Invalid local part" }, 400);
  }

  const existing = await getAliasByLocalPart(c.env.DB, localPart);
  if (existing && !existing.deleted_at) {
    return c.json({ error: "That alias already exists" }, 409);
  }
  if (existing?.deleted_at) {
    return c.json({ error: "That alias was deleted and cannot be reused" }, 409);
  }

  const destinations = await resolveDestinations(c.env, body.destinations, config.defaultDestination);
  if ("error" in destinations) return c.json({ error: destinations.error }, 400);

  const expiresAt = parseExpiry(body.expiresAt);
  if (expiresAt === "invalid") return c.json({ error: "Invalid expiry date" }, 400);

  const maxForwards = parseMaxForwards(body.maxForwards);
  if (maxForwards === "invalid") return c.json({ error: "Invalid max forward count" }, 400);

  const row = await insertAlias(c.env.DB, {
    localPart,
    note: (body.note || "").trim().slice(0, 200),
    destinations: destinations.emails,
    expiresAt,
    maxForwards,
  });

  return c.json({ alias: serializeAlias(row, config) }, 201);
});

api.get("/aliases/:id", async (c) => {
  const config = loadConfig(c.env);
  const row = await getAliasById(c.env.DB, c.req.param("id"));
  if (!row || row.deleted_at) return c.json({ error: "Alias not found" }, 404);
  const stats = await statsSince(c.env.DB, daysAgoIso(30));
  return c.json({
    alias: {
      ...serializeAlias(row, config),
      stats: stats.get(row.id) ?? { forwarded: 0, blocked: 0 },
    },
  });
});

api.patch("/aliases/:id", async (c) => {
  const config = loadConfig(c.env);
  const body = await readJson<{
    note?: string;
    enabled?: boolean;
    destinations?: string[];
    expiresAt?: string | null;
    maxForwards?: number | null;
  }>(c.req.raw);
  if (!body) return c.json({ error: "Invalid JSON body" }, 400);

  const patch: Parameters<typeof updateAlias>[2] = {};
  if (body.note !== undefined) patch.note = body.note.trim().slice(0, 200);
  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.destinations !== undefined) {
    const destinations = await resolveDestinations(
      c.env,
      body.destinations,
      config.defaultDestination,
    );
    if ("error" in destinations) return c.json({ error: destinations.error }, 400);
    patch.destinations = destinations.emails;
  }
  if (body.expiresAt !== undefined) {
    const expiresAt = parseExpiry(body.expiresAt);
    if (expiresAt === "invalid") return c.json({ error: "Invalid expiry date" }, 400);
    patch.expiresAt = expiresAt;
  }
  if (body.maxForwards !== undefined) {
    const maxForwards = parseMaxForwards(body.maxForwards);
    if (maxForwards === "invalid") return c.json({ error: "Invalid max forward count" }, 400);
    patch.maxForwards = maxForwards;
  }

  const row = await updateAlias(c.env.DB, c.req.param("id"), patch);
  if (!row) return c.json({ error: "Alias not found" }, 404);
  return c.json({ alias: serializeAlias(row, config) });
});

api.delete("/aliases/:id", async (c) => {
  const deleted = await softDeleteAlias(c.env.DB, c.req.param("id"));
  if (!deleted) return c.json({ error: "Alias not found" }, 404);
  return c.json({ ok: true });
});

api.get("/aliases/:id/logs", async (c) => {
  const row = await getAliasById(c.env.DB, c.req.param("id"));
  if (!row) return c.json({ error: "Alias not found" }, 404);
  const logs = await listLogs(c.env.DB, row.id);
  return c.json({ logs });
});

api.get("/destinations", async (c) => {
  const destinations = await listDestinations(c.env);
  return c.json(destinations);
});

api.post("/destinations", async (c) => {
  const body = await readJson<{ email?: string }>(c.req.raw);
  if (!body?.email) return c.json({ error: "Email is required" }, 400);
  try {
    const created = await addDestination(c.env, body.email);
    return c.json({ destination: created }, 201);
  } catch (error) {
    if (error instanceof DestinationError) {
      return c.json({ error: error.message }, error.status as 400);
    }
    throw error;
  }
});

async function resolveDestinations(
  env: Env,
  requested: string[] | undefined,
  fallback: string,
): Promise<{ emails: string[] } | { error: string }> {
  const allowed = await allowedDestinationEmails(env);
  const emails = (requested?.length ? requested : fallback ? [fallback] : [])
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (emails.length === 0) return { error: "At least one destination is required" };

  const unique = [...new Set(emails)];
  for (const email of unique) {
    if (!allowed.has(email)) {
      return { error: `Destination ${email} is not a verified address for this install` };
    }
  }
  return { emails: unique };
}

function parseExpiry(value: string | null | undefined): string | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "invalid";
  return date.toISOString();
}

function parseMaxForwards(value: number | null | undefined): number | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < 1) return "invalid";
  return value;
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
