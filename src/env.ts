export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  DESTINATIONS: string;
  DEFAULT_DESTINATION: string;
  ALIAS_DOMAIN: string;
  UNKNOWN_ADDRESS_ACTION: string;
  REJECT_REASON: string;
  WILDCARD_MODE: string;
  LOG_RETENTION_DAYS: string;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  ADMIN_EMAILS?: string;
  DEV_BYPASS_AUTH?: string;
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
}

export type UnknownAddressAction = "reject" | "drop";

export interface AppConfig {
  destinations: string[];
  defaultDestination: string;
  aliasDomain: string;
  unknownAddressAction: UnknownAddressAction;
  rejectReason: string;
  wildcardMode: boolean;
  logRetentionDays: number;
  accessTeamDomain: string;
  accessAud: string;
  adminEmails: string[];
  devBypassAuth: boolean;
  cfApiToken: string | null;
  cfAccountId: string | null;
}

export function parseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isTruthy(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export function loadConfig(env: Env): AppConfig {
  const destinations = parseList(env.DESTINATIONS);
  const defaultDestination = (env.DEFAULT_DESTINATION || destinations[0] || "")
    .trim()
    .toLowerCase();
  const unknown = (env.UNKNOWN_ADDRESS_ACTION || "reject").trim().toLowerCase();
  const retention = Number.parseInt(env.LOG_RETENTION_DAYS || "30", 10);

  return {
    destinations,
    defaultDestination,
    aliasDomain: (env.ALIAS_DOMAIN || "").trim().toLowerCase(),
    unknownAddressAction: unknown === "drop" ? "drop" : "reject",
    rejectReason: (env.REJECT_REASON || "Address not found").trim() || "Address not found",
    wildcardMode: isTruthy(env.WILDCARD_MODE),
    logRetentionDays: Number.isFinite(retention) && retention > 0 ? retention : 30,
    accessTeamDomain: normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN || ""),
    accessAud: (env.CF_ACCESS_AUD || "").trim(),
    adminEmails: parseList(env.ADMIN_EMAILS),
    devBypassAuth: isTruthy(env.DEV_BYPASS_AUTH),
    cfApiToken: env.CF_API_TOKEN?.trim() || null,
    cfAccountId: env.CF_ACCOUNT_ID?.trim() || null,
  };
}

export function normalizeTeamDomain(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed;
  return `https://${trimmed}`;
}

export function aliasAddress(localPart: string, domain: string): string {
  return domain ? `${localPart}@${domain}` : localPart;
}
