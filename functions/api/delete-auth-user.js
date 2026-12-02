/* =========================================================
   functions/api/delete-auth-user.js
   Cloudflare Pages Function — Delete Firebase Auth User (Super Admin Only)
   Works on Firebase Spark (No-cost) plan without Cloud Functions.
   Required Cloudflare Pages Env Vars:
     - FIREBASE_PROJECT_ID (optional, defaults to "vehicles-7ad89")
     - FIREBASE_CLIENT_EMAIL (from Firebase Service Account JSON)
     - FIREBASE_PRIVATE_KEY  (from Firebase Service Account JSON)
   ========================================================= */

const DEFAULT_PROJECT_ID = 'vehicles-7ad89';
const PROTECTED_SUPERADMIN_EMAILS = new Set([
  'info.dimuthudishan2002@gmail.com',
  'dimuthusandun10@gmail.com',
  'superadmin@autoparts.local',
  'superadmin@autoparts.lk'
]);

const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let _jwkCache = { keys: null, fetchedAt: 0 };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function base64UrlToUint8Array(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stringToBase64Url(str) {
  return uint8ArrayToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function getFirebaseJwks() {
  const now = Date.now();
  if (_jwkCache.keys && (now - _jwkCache.fetchedAt) < 300000) {
    return _jwkCache.keys;
  }
  const res = await fetch(JWK_URL);
  if (!res.ok) throw new Error('Failed to fetch Firebase public keys');
  const data = await res.json();
  _jwkCache = { keys: data.keys || [], fetchedAt: now };
  return _jwkCache.keys;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');

  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key id');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error('Invalid token audience');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Invalid token issuer');
  if (!payload.sub) throw new Error('Missing token subject');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) throw new Error('Token expired');

  const keys = await getFirebaseJwks();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error('Matching signing key not found');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) throw new Error('Invalid token signature');

  return payload;
}

async function getServiceAccountAccessToken(clientEmail, privateKeyPem) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = stringToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = stringToBase64Url(JSON.stringify({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600
  }));

  const signingInput = `${header}.${claimSet}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${uint8ArrayToBase64Url(new Uint8Array(sigBuf))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Failed to obtain Google OAuth token');
  }
  return tokenData.access_token;
}

async function getFirestoreUserDoc(projectId, accessToken, uid) {
  if (!uid) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const doc = await res.json();
  const f = doc.fields || {};
  return {
    role: f.role?.stringValue || '',
    username: f.username?.stringValue || '',
    email: f.email?.stringValue || ''
  };
}

function isProtectedSuperRecord(doc, authEmail = '') {
  const email = String(authEmail || doc?.email || '').trim().toLowerCase();
  const docEmail = String(doc?.email || '').trim().toLowerCase();
  const username = String(doc?.username || '').trim().toLowerCase();
  const role = String(doc?.role || '').trim().toLowerCase();
  return (
    role === 'superadmin' ||
    username === 'superadmin' ||
    PROTECTED_SUPERADMIN_EMAILS.has(email) ||
    PROTECTED_SUPERADMIN_EMAILS.has(docEmail)
  );
}

export async function onRequestPost(context) {
  try {
    const env = context.env || {};
    const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
    const clientEmail = env.FIREBASE_CLIENT_EMAIL;
    const privateKey = env.FIREBASE_PRIVATE_KEY;

    if (!clientEmail || !privateKey) {
      return jsonResponse({
        ok: false,
        code: 'not-configured',
        error: 'FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY not configured on server.'
      }, 503);
    }

    const authHeader = context.request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return jsonResponse({ ok: false, code: 'unauthorized', error: 'Missing Authorization token.' }, 401);
    }

    const caller = await verifyFirebaseIdToken(idToken, projectId);
    const callerUid = caller.sub;
    const callerEmail = String(caller.email || '').trim().toLowerCase();

    const accessToken = await getServiceAccountAccessToken(clientEmail, privateKey);
    const callerDoc = await getFirestoreUserDoc(projectId, accessToken, callerUid);
    const callerIsSuper = (callerDoc && callerDoc.role === 'superadmin') || PROTECTED_SUPERADMIN_EMAILS.has(callerEmail);

    if (!callerIsSuper) {
      return jsonResponse({ ok: false, code: 'forbidden', error: 'Only Super Admin can delete Firebase Auth users.' }, 403);
    }

    const body = await context.request.json().catch(() => ({}));
    const reqUid = body?.uid ? String(body.uid).trim() : '';
    const reqEmail = body?.email ? String(body.email).trim().toLowerCase() : '';

    if (!reqUid && !reqEmail) {
      return jsonResponse({ ok: false, code: 'bad-request', error: 'uid or email is required.' }, 400);
    }
    if (reqUid && reqUid === callerUid) {
      return jsonResponse({ ok: false, code: 'self', error: 'Cannot delete your own Super Admin account.' }, 403);
    }
    if (reqEmail && PROTECTED_SUPERADMIN_EMAILS.has(reqEmail)) {
      return jsonResponse({ ok: false, code: 'protected-superadmin', error: 'Super Admin account cannot be deleted.' }, 403);
    }

    // Lookup target in Firebase Auth
    const lookupPayload = reqUid ? { localId: [reqUid] } : { email: [reqEmail] };
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(lookupPayload)
      }
    );
    const lookupData = await lookupRes.json();
    const authUser = Array.isArray(lookupData.users) && lookupData.users.length > 0 ? lookupData.users[0] : null;

    if (!authUser) {
      return jsonResponse({ ok: true, alreadyMissing: true, uid: reqUid || null });
    }

    const targetUid = authUser.localId;
    const targetAuthEmail = String(authUser.email || reqEmail || '').trim().toLowerCase();
    if (targetUid === callerUid) {
      return jsonResponse({ ok: false, code: 'self', error: 'Cannot delete your own Super Admin account.' }, 403);
    }

    const targetDoc = await getFirestoreUserDoc(projectId, accessToken, targetUid);
    if (isProtectedSuperRecord(targetDoc, targetAuthEmail)) {
      return jsonResponse({ ok: false, code: 'protected-superadmin', error: 'Super Admin account cannot be deleted.' }, 403);
    }

    // Delete from Firebase Auth
    const delRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ localId: targetUid })
      }
    );
    const delData = await delRes.json().catch(() => ({}));
    if (!delRes.ok) {
      return jsonResponse({
        ok: false,
        code: 'auth-delete-failed',
        error: delData?.error?.message || 'Failed to delete user from Firebase Auth.'
      }, 500);
    }

    return jsonResponse({ ok: true, uid: targetUid, email: targetAuthEmail });
  } catch (err) {
    return jsonResponse({ ok: false, code: 'server-error', error: err?.message || 'Internal error' }, 500);
  }
}
