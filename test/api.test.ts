import { beforeEach, describe, expect, it } from "vitest";
import { fetchWorker, resetDb } from "./helpers";

describe("JSON API", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("creates, lists, updates, and deletes an alias", async () => {
    const created = await fetchWorker("/api/aliases", {
      method: "POST",
      body: JSON.stringify({
        localPart: "airbnb.k3x9",
        note: "Airbnb",
        destinations: ["inbox@example.com"],
      }),
    });
    expect(created.status).toBe(201);
    const { alias } = (await created.json()) as { alias: { id: string; address: string } };
    expect(alias.address).toBe("airbnb.k3x9@alias.example.com");

    const listed = await fetchWorker("/api/aliases?q=airbnb");
    const listBody = (await listed.json()) as { aliases: { id: string }[] };
    expect(listBody.aliases).toHaveLength(1);

    const patched = await fetchWorker(`/api/aliases/${alias.id}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: false, note: "Old Airbnb" }),
    });
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as { alias: { enabled: boolean; note: string } };
    expect(patchedBody.alias).toMatchObject({ enabled: false, note: "Old Airbnb" });

    const deleted = await fetchWorker(`/api/aliases/${alias.id}`, { method: "DELETE" });
    expect(deleted.status).toBe(200);

    const missing = await fetchWorker(`/api/aliases/${alias.id}`);
    expect(missing.status).toBe(404);
  });

  it("generates a prefixed local part", async () => {
    const response = await fetchWorker("/api/aliases/generate", {
      method: "POST",
      body: JSON.stringify({ prefix: "Airbnb" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { localPart: string };
    expect(body.localPart).toMatch(/^airbnb\.[a-z0-9]{4}$/);
  });
});
