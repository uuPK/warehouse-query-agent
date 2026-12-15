const storageKey = "warehouse-query-agent-client-id";

function createClientId(): string {
  const crypto = window.crypto;
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  // On HTTP LAN origins, getRandomValues is available even when randomUUID is not.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // UUID version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 9562 variant
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function getClientId(): string {
  const existing = window.localStorage.getItem(storageKey);
  if (existing) return existing;
  const created = createClientId();
  window.localStorage.setItem(storageKey, created);
  return created;
}
