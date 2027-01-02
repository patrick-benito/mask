import { aliasAddress, type AppConfig } from "./env";
import { newId, nowIso } from "./ids";

export type LogAction = "forwarded" | "rejected" | "dropped";

export interface AliasRow {
  id: string;
  local_part: string;
  note: string;
  enabled: number;
  destinations: string;
  expires_at: string | null;
  max_forwards: number | null;
  forward_count: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Alias {
  id: string;
  localPart: string;
  address: string;
  note: string;
  enabled: boolean;
  destinations: string[];
  expiresAt: string | null;
  maxForwards: number | null;
  forwardCount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  stats?: { forwarded: number; blocked: number };
}

export interface ActivityLog {
  id: string;
  aliasId: string | null;
  aliasAddress: string;
  timestamp: string;
  sender: string;
  subject: string;
  action: LogAction;
  detail: string;
}

export function parseDestinations(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function serializeAlias(row: AliasRow, config: AppConfig): Alias {
  return {
    id: row.id,
    localPart: row.local_part,
    address: aliasAddress(row.local_part, config.aliasDomain),
    note: row.note,
    enabled: row.enabled === 1 && !row.deleted_at,
    destinations: parseDestinations(row.destinations),
    expiresAt: row.expires_at,
    maxForwards: row.max_forwards,
    forwardCount: row.forward_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function getAliasByLocalPart(
  db: D1Database,
  localPart: string,
): Promise<AliasRow | null> {
  return db
    .prepare("SELECT * FROM aliases WHERE local_part = ?")
    .bind(localPart)
    .first<AliasRow>();
}

export async function getAliasById(db: D1Database, id: string): Promise<AliasRow | null> {
  return db.prepare("SELECT * FROM aliases WHERE id = ?").bind(id).first<AliasRow>();
}

export async function insertAlias(
  db: D1Database,
  input: {
    localPart: string;
    note: string;
    destinations: string[];
    expiresAt: string | null;
    maxForwards: number | null;
  },
): Promise<AliasRow> {
  const timestamp = nowIso();
  const row: AliasRow = {
    id: newId(),
    local_part: input.localPart,
    note: input.note,
    enabled: 1,
    destinations: JSON.stringify(input.destinations),
    expires_at: input.expiresAt,
    max_forwards: input.maxForwards,
    forward_count: 0,
    created_at: timestamp,
    updated_at: timestamp,
    deleted_at: null,
  };

  await db
    .prepare(
      `INSERT INTO aliases (
        id, local_part, note, enabled, destinations, expires_at, max_forwards,
        forward_count, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.local_part,
      row.note,
      row.enabled,
      row.destinations,
      row.expires_at,
      row.max_forwards,
      row.forward_count,
      row.created_at,
      row.updated_at,
      row.deleted_at,
    )
    .run();

  return row;
}

export async function updateAlias(
  db: D1Database,
  id: string,
  patch: Partial<{
    note: string;
    enabled: boolean;
    destinations: string[];
    expiresAt: string | null;
    maxForwards: number | null;
  }>,
): Promise<AliasRow | null> {
  const current = await getAliasById(db, id);
  if (!current || current.deleted_at) return null;

  const next = {
    note: patch.note ?? current.note,
    enabled: patch.enabled === undefined ? current.enabled : patch.enabled ? 1 : 0,
    destinations:
      patch.destinations === undefined
        ? current.destinations
        : JSON.stringify(patch.destinations),
    expires_at: patch.expiresAt === undefined ? current.expires_at : patch.expiresAt,
    max_forwards: patch.maxForwards === undefined ? current.max_forwards : patch.maxForwards,
    updated_at: nowIso(),
  };

  await db
    .prepare(
      `UPDATE aliases
       SET note = ?, enabled = ?, destinations = ?, expires_at = ?, max_forwards = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(
      next.note,
      next.enabled,
      next.destinations,
      next.expires_at,
      next.max_forwards,
      next.updated_at,
      id,
    )
    .run();

  return getAliasById(db, id);
}

export async function softDeleteAlias(db: D1Database, id: string): Promise<boolean> {
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE aliases
       SET enabled = 0, deleted_at = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(timestamp, timestamp, id)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function disableAlias(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("UPDATE aliases SET enabled = 0, updated_at = ? WHERE id = ?")
    .bind(nowIso(), id)
    .run();
}

export async function incrementForwardCount(db: D1Database, id: string): Promise<number> {
  await db
    .prepare(
      "UPDATE aliases SET forward_count = forward_count + 1, updated_at = ? WHERE id = ?",
    )
    .bind(nowIso(), id)
    .run();
  const row = await db
    .prepare("SELECT forward_count FROM aliases WHERE id = ?")
    .bind(id)
    .first<{ forward_count: number }>();
  return row?.forward_count ?? 0;
}

export async function listAliases(
  db: D1Database,
  query: { q?: string; status?: string },
): Promise<AliasRow[]> {
  const clauses = ["deleted_at IS NULL"];
  const binds: unknown[] = [];

  if (query.status === "active") {
    clauses.push("enabled = 1");
  } else if (query.status === "disabled") {
    clauses.push("enabled = 0");
  }

  if (query.q) {
    clauses.push("(local_part LIKE ? OR note LIKE ?)");
    const like = `%${query.q.toLowerCase()}%`;
    binds.push(like, like);
  }

  const sql = `SELECT * FROM aliases WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC`;
  const stmt = db.prepare(sql);
  const result = binds.length ? await stmt.bind(...binds).all<AliasRow>() : await stmt.all<AliasRow>();
  return result.results ?? [];
}

export async function insertLog(
  db: D1Database,
  entry: {
    aliasId: string | null;
    aliasAddress: string;
    sender: string;
    subject: string;
    action: LogAction;
    detail?: string;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO activity_logs (
        id, alias_id, alias_address, timestamp, sender, subject, action, detail
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId(),
      entry.aliasId,
      entry.aliasAddress,
      nowIso(),
      entry.sender,
      entry.subject,
      entry.action,
      entry.detail ?? "",
    )
    .run();
}

export async function listLogs(
  db: D1Database,
  aliasId: string,
  limit = 100,
): Promise<ActivityLog[]> {
  const result = await db
    .prepare(
      `SELECT * FROM activity_logs
       WHERE alias_id = ?
       ORDER BY timestamp DESC
       LIMIT ?`,
    )
    .bind(aliasId, limit)
    .all<{
      id: string;
      alias_id: string | null;
      alias_address: string;
      timestamp: string;
      sender: string;
      subject: string;
      action: LogAction;
      detail: string;
    }>();

  return (result.results ?? []).map((row) => ({
    id: row.id,
    aliasId: row.alias_id,
    aliasAddress: row.alias_address,
    timestamp: row.timestamp,
    sender: row.sender,
    subject: row.subject,
    action: row.action,
    detail: row.detail,
  }));
}

export async function statsSince(
  db: D1Database,
  sinceIso: string,
): Promise<Map<string, { forwarded: number; blocked: number }>> {
  const result = await db
    .prepare(
      `SELECT alias_id, action, COUNT(*) AS count
       FROM activity_logs
       WHERE timestamp >= ? AND alias_id IS NOT NULL
       GROUP BY alias_id, action`,
    )
    .bind(sinceIso)
    .all<{ alias_id: string; action: LogAction; count: number }>();

  const map = new Map<string, { forwarded: number; blocked: number }>();
  for (const row of result.results ?? []) {
    const current = map.get(row.alias_id) ?? { forwarded: 0, blocked: 0 };
    if (row.action === "forwarded") current.forwarded += row.count;
    else current.blocked += row.count;
    map.set(row.alias_id, current);
  }
  return map;
}

export async function totalsSince(
  db: D1Database,
  sinceIso: string,
): Promise<{ forwarded: number; blocked: number; aliases: number; active: number }> {
  const logs = await db
    .prepare(
      `SELECT action, COUNT(*) AS count
       FROM activity_logs
       WHERE timestamp >= ?
       GROUP BY action`,
    )
    .bind(sinceIso)
    .all<{ action: LogAction; count: number }>();

  let forwarded = 0;
  let blocked = 0;
  for (const row of logs.results ?? []) {
    if (row.action === "forwarded") forwarded += row.count;
    else blocked += row.count;
  }

  const counts = await db
    .prepare(
      `SELECT
         COUNT(*) AS aliases,
         SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS active
       FROM aliases
       WHERE deleted_at IS NULL`,
    )
    .first<{ aliases: number; active: number }>();

  return {
    forwarded,
    blocked,
    aliases: counts?.aliases ?? 0,
    active: counts?.active ?? 0,
  };
}

export async function cleanupExpired(db: D1Database, retentionDays: number): Promise<void> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare("DELETE FROM activity_logs WHERE timestamp < ?").bind(cutoff).run();
  await db
    .prepare(
      `UPDATE aliases
       SET enabled = 0, updated_at = ?
       WHERE deleted_at IS NULL
         AND enabled = 1
         AND expires_at IS NOT NULL
         AND expires_at <= ?`,
    )
    .bind(nowIso(), nowIso())
    .run();
}
