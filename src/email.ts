import {
  disableAlias,
  getAliasByLocalPart,
  incrementForwardCount,
  insertAlias,
  insertLog,
  parseDestinations,
  type AliasRow,
} from "./db";
import { aliasAddress, loadConfig, type Env } from "./env";
import { isValidLocalPart, nowIso, parseRecipient, truncate } from "./ids";

export async function handleEmail(
  message: ForwardableEmailMessage,
  env: Env,
  _ctx: ExecutionContext,
): Promise<void> {
  const config = loadConfig(env);
  const recipient = parseRecipient(message.to);
  const sender = truncate(message.from || "", 320);
  const subject = truncate(message.headers.get("subject") || "", 500);
  const address = recipient
    ? aliasAddress(recipient.localPart, recipient.domain)
    : truncate(message.to || "", 320);

  if (!recipient || !isValidLocalPart(recipient.localPart)) {
    await block(message, env, {
      alias: null,
      address,
      sender,
      subject,
      reason: "unknown",
    });
    return;
  }

  let alias = await getAliasByLocalPart(env.DB, recipient.localPart);

  if (!alias && config.wildcardMode) {
    const destination = config.defaultDestination;
    if (destination) {
      try {
        alias = await insertAlias(env.DB, {
          localPart: recipient.localPart,
          note: "Created automatically on first mail",
          destinations: [destination],
          expiresAt: null,
          maxForwards: null,
        });
      } catch {
        alias = await getAliasByLocalPart(env.DB, recipient.localPart);
      }
    }
  }

  if (!alias || alias.deleted_at) {
    await block(message, env, {
      alias,
      address,
      sender,
      subject,
      reason: alias?.deleted_at ? "deleted" : "unknown",
    });
    return;
  }

  if (alias.expires_at && alias.expires_at <= nowIso()) {
    await disableAlias(env.DB, alias.id);
    await block(message, env, {
      alias,
      address,
      sender,
      subject,
      reason: "expired",
    });
    return;
  }

  if (alias.max_forwards !== null && alias.forward_count >= alias.max_forwards) {
    await disableAlias(env.DB, alias.id);
    await block(message, env, {
      alias,
      address,
      sender,
      subject,
      reason: "max_forwards",
    });
    return;
  }

  if (alias.enabled !== 1) {
    await block(message, env, {
      alias,
      address,
      sender,
      subject,
      reason: "disabled",
    });
    return;
  }

  const destinations = parseDestinations(alias.destinations);
  if (destinations.length === 0) {
    await block(message, env, {
      alias,
      address,
      sender,
      subject,
      reason: "no_destination",
    });
    return;
  }

  try {
    await Promise.all(destinations.map((destination) => message.forward(destination)));
  } catch (error) {
    console.error("Forward failed", error);
    throw error;
  }

  const count = await incrementForwardCount(env.DB, alias.id);
  if (alias.max_forwards !== null && count >= alias.max_forwards) {
    await disableAlias(env.DB, alias.id);
  }

  await insertLog(env.DB, {
    aliasId: alias.id,
    aliasAddress: address,
    sender,
    subject,
    action: "forwarded",
    detail: destinations.join(","),
  });
}

async function block(
  message: ForwardableEmailMessage,
  env: Env,
  input: {
    alias: AliasRow | null;
    address: string;
    sender: string;
    subject: string;
    reason: string;
  },
): Promise<void> {
  const config = loadConfig(env);
  const action = config.unknownAddressAction === "drop" ? "dropped" : "rejected";

  if (action === "rejected") {
    message.setReject(config.rejectReason);
  }

  await insertLog(env.DB, {
    aliasId: input.alias?.id ?? null,
    aliasAddress: input.address,
    sender: input.sender,
    subject: input.subject,
    action,
    detail: input.reason,
  });
}
