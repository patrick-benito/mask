import { loadConfig, type AppConfig, type Env } from "./env";
import { isValidEmail } from "./ids";

export interface DestinationInfo {
  email: string;
  verified: boolean;
  source: "config" | "cloudflare";
}

interface CfAddress {
  email?: string;
  verified?: string | null;
}

interface CfListResponse {
  success?: boolean;
  result?: CfAddress[];
  result_info?: { total_pages?: number; page?: number };
  errors?: { message?: string }[];
}

export function canUseCloudflareApi(config: AppConfig): boolean {
  return Boolean(config.cfApiToken && config.cfAccountId);
}

export async function listDestinations(env: Env): Promise<{
  destinations: DestinationInfo[];
  defaultDestination: string;
  live: boolean;
}> {
  const config = loadConfig(env);
  if (!canUseCloudflareApi(config)) {
    return {
      destinations: config.destinations.map((email) => ({
        email,
        verified: true,
        source: "config" as const,
      })),
      defaultDestination: config.defaultDestination,
      live: false,
    };
  }

  const live = await fetchCloudflareAddresses(config, false);
  const verified = live.filter((item) => item.verified);
  const emails = verified.length
    ? verified
    : config.destinations.map((email) => ({
        email,
        verified: true,
        source: "config" as const,
      }));

  return {
    destinations: emails,
    defaultDestination: config.defaultDestination || emails[0]?.email || "",
    live: true,
  };
}

export async function allowedDestinationEmails(env: Env): Promise<Set<string>> {
  const { destinations } = await listDestinations(env);
  return new Set(destinations.filter((item) => item.verified).map((item) => item.email));
}

export async function addDestination(
  env: Env,
  email: string,
): Promise<{ email: string; verified: boolean }> {
  const config = loadConfig(env);
  if (!canUseCloudflareApi(config)) {
    throw new DestinationError(
      "Adding destinations requires CF_API_TOKEN and CF_ACCOUNT_ID",
      400,
    );
  }
  const normalized = email.trim().toLowerCase();
  if (!isValidEmail(normalized)) {
    throw new DestinationError("Invalid email address", 400);
  }

  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${config.cfAccountId}/email/routing/addresses`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.cfApiToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: normalized }),
    },
  );

  const body = (await response.json()) as {
    success?: boolean;
    result?: CfAddress;
    errors?: { message?: string }[];
  };

  if (!response.ok || !body.success) {
    const message = body.errors?.[0]?.message || "Cloudflare rejected the destination address";
    throw new DestinationError(message, response.status >= 400 ? response.status : 502);
  }

  return {
    email: (body.result?.email || normalized).toLowerCase(),
    verified: Boolean(body.result?.verified),
  };
}

async function fetchCloudflareAddresses(
  config: AppConfig,
  verifiedOnly: boolean,
): Promise<DestinationInfo[]> {
  const out: DestinationInfo[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= 20) {
    const url = new URL(
      `https://api.cloudflare.com/client/v4/accounts/${config.cfAccountId}/email/routing/addresses`,
    );
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", "50");
    if (verifiedOnly) url.searchParams.set("verified", "true");

    const response = await fetch(url, {
      headers: { authorization: `Bearer ${config.cfApiToken}` },
    });
    const body = (await response.json()) as CfListResponse;
    if (!response.ok || !body.success) {
      throw new DestinationError("Unable to list Cloudflare destination addresses", 502);
    }

    for (const item of body.result ?? []) {
      if (!item.email) continue;
      out.push({
        email: item.email.toLowerCase(),
        verified: Boolean(item.verified),
        source: "cloudflare",
      });
    }

    totalPages = body.result_info?.total_pages ?? 1;
    page += 1;
  }

  return out;
}

export class DestinationError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
