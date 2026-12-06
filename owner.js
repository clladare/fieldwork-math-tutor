// Only the verified instructor's fingerprint is published. Puter enforces
// private account namespaces and recipient-bound read-only progress grants.
export const OWNER_FINGERPRINT = '80b7fd645defde98ca751c9353ed44f498bf099e21646d3ce4fc1c4169ea4328';
export async function matchesOwner(uuid) {
  if (typeof uuid !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(uuid))
    return false;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(uuid.toLowerCase()),
  );
  return (
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') ===
    OWNER_FINGERPRINT
  );
}
