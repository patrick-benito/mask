import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { loadConfig, type Env } from "./env";

export interface AuthUser {
  email: string;
  payload: JWTPayload;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function jwksFor(teamDomain: string) {
  const cached = jwksCache.get(teamDomain);
  if (cached) return cached;
  const jwks = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
  jwksCache.set(teamDomain, jwks);
  return jwks;
}

export function unauthorized(message: string, wantsJson: boolean): Response {
  if (wantsJson) {
    return Response.json({ error: message }, { status: 403 });
  }
  return new Response(message, {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export async function authenticate(
  request: Request,
  env: Env,
): Promise<{ ok: true; user: AuthUser } | { ok: false; response: Response }> {
  const config = loadConfig(env);
  const wantsJson = new URL(request.url).pathname.startsWith("/api/");

  if (config.devBypassAuth) {
    return {
      ok: true,
      user: { email: "dev@localhost", payload: { email: "dev@localhost" } },
    };
  }

  if (!config.accessTeamDomain || !config.accessAud) {
    return {
      ok: false,
      response: unauthorized("Cloudflare Access is not configured", wantsJson),
    };
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) {
    return {
      ok: false,
      response: unauthorized("Missing Cloudflare Access token", wantsJson),
    };
  }

  try {
    const { payload } = await jwtVerify(token, jwksFor(config.accessTeamDomain), {
      issuer: config.accessTeamDomain,
      audience: config.accessAud,
    });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (!email) {
      return {
        ok: false,
        response: unauthorized("Access token is missing an email claim", wantsJson),
      };
    }
    if (config.adminEmails.length > 0 && !config.adminEmails.includes(email)) {
      return {
        ok: false,
        response: unauthorized("This account is not allowed to use Mask", wantsJson),
      };
    }
    return { ok: true, user: { email, payload } };
  } catch {
    return {
      ok: false,
      response: unauthorized("Invalid Cloudflare Access token", wantsJson),
    };
  }
}
