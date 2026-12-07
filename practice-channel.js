// Puter hides sender identities on incoming shares. Authenticate the returned
// setting with a random key passed through the student's enrolled report share.
// Keeping the payload encrypted also protects a misaddressed return grant.
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (str) => Uint8Array.from(str.match(/../g), (pair) => parseInt(pair, 16));
const randomHex = (length) => hex(crypto.getRandomValues(new Uint8Array(length)));

export function newPracticePair(invite, student) {
  return { v: 1, invite, student, channel: crypto.randomUUID(), secret: randomHex(32) };
}

async function cipherKey(pair) {
  return crypto.subtle.importKey('raw', bytes(pair.secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function sealPracticeLevel(pair, change) {
  const iv = randomHex(12);
  const content = JSON.stringify({
    invite: pair.invite,
    student: pair.student,
    channel: pair.channel,
    ...change,
  });
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv) },
    await cipherKey(pair),
    new TextEncoder().encode(content)
  );
  return { v: 1, iv, data: hex(new Uint8Array(sealed)) };
}

export async function openPracticeLevel(pair, envelope) {
  if (
    envelope?.v !== 1 ||
    typeof envelope.iv !== 'string' ||
    !/^[a-f0-9]{24}$/.test(envelope.iv) ||
    typeof envelope.data !== 'string' ||
    !/^(?:[a-f0-9]{2}){16,2048}$/.test(envelope.data)
  )
    return null;
  const key = await cipherKey(pair);
  try {
    const clear = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(envelope.iv) },
      key,
      bytes(envelope.data)
    );
    const value = JSON.parse(new TextDecoder().decode(clear));
    if (
      value?.invite === pair.invite &&
      value.student === pair.student &&
      value.channel === pair.channel
    )
      return value;
  } catch {
    // An unrelated account can copy a share label but cannot authenticate a setting.
  }
  return null;
}
