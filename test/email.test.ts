import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { deliver, mockMessage, resetDb, seedAlias } from "./helpers";

describe("email handler", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("forwards mail for an active alias", async () => {
    await seedAlias({ localPart: "shop", destinations: ["inbox@example.com"] });
    const message = mockMessage({ to: "shop@alias.example.com", subject: "Receipt" });

    await deliver(message);

    expect(message.forward).toHaveBeenCalledWith("inbox@example.com");
    expect(message.setReject).not.toHaveBeenCalled();

    const log = await env.DB.prepare(
      "SELECT action, subject, sender FROM activity_logs WHERE alias_address = ?",
    )
      .bind("shop@alias.example.com")
      .first<{ action: string; subject: string; sender: string }>();
    expect(log).toMatchObject({
      action: "forwarded",
      subject: "Receipt",
      sender: "sender@example.net",
    });
  });

  it("forwards to every destination on the alias", async () => {
    await seedAlias({
      localPart: "team",
      destinations: ["inbox@example.com", "other@example.com"],
    });
    const message = mockMessage({ to: "team@alias.example.com" });

    await deliver(message);

    expect(message.forward).toHaveBeenCalledTimes(2);
    expect(message.forward).toHaveBeenCalledWith("inbox@example.com");
    expect(message.forward).toHaveBeenCalledWith("other@example.com");
  });

  it("rejects mail for a disabled alias", async () => {
    await seedAlias({ localPart: "off", enabled: false });
    const message = mockMessage({ to: "off@alias.example.com" });

    await deliver(message);

    expect(message.forward).not.toHaveBeenCalled();
    expect(message.setReject).toHaveBeenCalledWith("Address not found");
  });

  it("drops mail for a disabled alias when configured", async () => {
    await seedAlias({ localPart: "quiet", enabled: false });
    const message = mockMessage({ to: "quiet@alias.example.com" });

    await deliver(message, { UNKNOWN_ADDRESS_ACTION: "drop" });

    expect(message.forward).not.toHaveBeenCalled();
    expect(message.setReject).not.toHaveBeenCalled();
    const log = await env.DB.prepare("SELECT action FROM activity_logs").first<{ action: string }>();
    expect(log?.action).toBe("dropped");
  });

  it("rejects unknown addresses by default", async () => {
    const message = mockMessage({ to: "missing@alias.example.com" });

    await deliver(message);

    expect(message.forward).not.toHaveBeenCalled();
    expect(message.setReject).toHaveBeenCalledWith("Address not found");
  });

  it("auto-creates an alias in wildcard mode", async () => {
    const message = mockMessage({ to: "fresh@alias.example.com" });

    await deliver(message, { WILDCARD_MODE: "true" });

    expect(message.forward).toHaveBeenCalledWith("inbox@example.com");
    const alias = await env.DB.prepare("SELECT local_part, enabled FROM aliases WHERE local_part = ?")
      .bind("fresh")
      .first<{ local_part: string; enabled: number }>();
    expect(alias).toMatchObject({ local_part: "fresh", enabled: 1 });
  });

  it("rejects mail after the alias expires", async () => {
    await seedAlias({
      localPart: "temp",
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    const message = mockMessage({ to: "temp@alias.example.com" });

    await deliver(message);

    expect(message.forward).not.toHaveBeenCalled();
    expect(message.setReject).toHaveBeenCalledWith("Address not found");
    const alias = await env.DB.prepare("SELECT enabled FROM aliases WHERE local_part = ?")
      .bind("temp")
      .first<{ enabled: number }>();
    expect(alias?.enabled).toBe(0);
  });

  it("forwards until the max-forward count is reached, then disables", async () => {
    await seedAlias({ localPart: "once", maxForwards: 1 });
    const first = mockMessage({ to: "once@alias.example.com", subject: "One" });
    await deliver(first);
    expect(first.forward).toHaveBeenCalledWith("inbox@example.com");

    const second = mockMessage({ to: "once@alias.example.com", subject: "Two" });
    await deliver(second);
    expect(second.forward).not.toHaveBeenCalled();
    expect(second.setReject).toHaveBeenCalledWith("Address not found");

    const alias = await env.DB.prepare(
      "SELECT enabled, forward_count FROM aliases WHERE local_part = ?",
    )
      .bind("once")
      .first<{ enabled: number; forward_count: number }>();
    expect(alias).toMatchObject({ enabled: 0, forward_count: 1 });
  });

  it("treats deleted aliases as unknown", async () => {
    await seedAlias({ localPart: "gone", deleted: true, enabled: false });
    const message = mockMessage({ to: "gone@alias.example.com" });

    await deliver(message);

    expect(message.forward).not.toHaveBeenCalled();
    expect(message.setReject).toHaveBeenCalledWith("Address not found");
  });
});
