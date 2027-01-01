const LOCAL_PART_RE = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RANDOM_ALPHABET = "abcdefghijkmnopqrstuvwxyz23456789";

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

export function normalizeLocalPart(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidLocalPart(value: string): boolean {
  return LOCAL_PART_RE.test(value);
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim().toLowerCase());
}

export function randomSuffix(length = 4): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) {
    out += RANDOM_ALPHABET[byte % RANDOM_ALPHABET.length];
  }
  return out;
}

export function slugifyPrefix(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 24);
  return slug || "alias";
}

export function generateLocalPart(prefix?: string): string {
  return `${slugifyPrefix(prefix || "alias")}.${randomSuffix(4)}`;
}

export function parseRecipient(raw: string): { localPart: string; domain: string } | null {
  const cleaned = raw.trim().toLowerCase().replace(/^<|>$/g, "");
  const at = cleaned.lastIndexOf("@");
  if (at <= 0 || at === cleaned.length - 1) return null;
  return {
    localPart: cleaned.slice(0, at),
    domain: cleaned.slice(at + 1),
  };
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max);
}
