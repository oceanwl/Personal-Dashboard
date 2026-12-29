import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface JwkKey {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;
let cachedKeys: Map<string, crypto.KeyObject> = new Map();
let cachedKeysExpiresAt = 0;

function getProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const envId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (envId) {
    cachedProjectId = envId;
    return envId;
  }
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
    };
    if (typeof raw.projectId === 'string' && raw.projectId.trim()) {
      cachedProjectId = raw.projectId.trim();
      return cachedProjectId;
    }
  }
  throw new Error('Firebase project ID is not configured on the server.');
}

async function fetchPublicKeys(force = false): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!force && cachedKeys.size > 0 && now < cachedKeysExpiresAt) {
    return cachedKeys;
  }
  const resp = await fetch(JWKS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase signing keys (HTTP ${resp.status})`);
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 300;
  const data = (await resp.json()) as { keys?: JwkKey[] };
  const map = new Map<string, crypto.KeyObject>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
    const keyObj = crypto.createPublicKey({
      key: { kty: 'RSA', n: jwk.n, e: jwk.e },
      format: 'jwk',
    });
    map.set(jwk.kid, keyObj);
  }
  if (map.size === 0) {
    throw new Error('No valid Firebase public keys returned.');
  }
  cachedKeys = map;
  cachedKeysExpiresAt = now + ttlSec * 1000;
  return map;
}

function decodeJwtPart<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<VerifiedFirebaseUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerSeg);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  let keys = await fetchPublicKeys(false);
  let pubKey = keys.get(header.kid);
  if (!pubKey) {
    keys = await fetchPublicKeys(true);
    pubKey = keys.get(header.kid);
  }
  if (!pubKey) {
    throw new Error('Token signing key not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerSeg}.${payloadSeg}`);
  verifier.end();
  const signature = Buffer.from(sigSeg, 'base64url');
  if (!verifier.verify(pubKey, signature)) {
    throw new Error('Invalid token signature.');
  }

  const payload = decodeJwtPart<{
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
    auth_time?: number;
  }>(payloadSeg);

  const projectId = getProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at time is invalid.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Token subject is invalid.');
  }

  return {
    uid: payload.sub.trim(),
    email: typeof payload.email === 'string' ? payload.email : null,
  };
}
