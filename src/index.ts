import { Hono } from "hono";
import { api } from "./api";
import { authenticate, type AuthUser } from "./auth";
import { cleanupExpired } from "./db";
import { handleEmail } from "./email";
import { loadConfig, type Env } from "./env";

const app = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>();

app.use("*", async (c, next) => {
  const auth = await authenticate(c.req.raw, c.env);
  if (!auth.ok) return auth.response;
  c.set("user", auth.user);
  await next();
});

app.route("/api", api);

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  email: handleEmail,
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const config = loadConfig(env);
    await cleanupExpired(env.DB, config.logRetentionDays);
  },
} satisfies ExportedHandler<Env>;
