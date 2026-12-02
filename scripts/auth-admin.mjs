#!/usr/bin/env node
/**
 * scripts/auth-admin.mjs
 * Zero-dependency Firebase Auth Admin CLI & optional local delete API server
 * for project "vehicles-7ad89" (works on Spark / No-cost plan).
 *
 * Usage:
 *   1) Put your Firebase Service Account JSON at ./serviceAccountKey.json
 *      (Firebase Console -> Project Settings -> Service accounts -> Generate new private key)
 *      OR set env var FIREBASE_SERVICE_ACCOUNT_PATH="C:\path\to\key.json"
 *
 *   2) List all Firebase Auth users (shows protected Super Admins vs others):
 *      node scripts/auth-admin.mjs --list
 *
 *   3) Delete all users whose email starts with a prefix (e.g. pos66462):
 *      node scripts/auth-admin.mjs --delete-prefix pos66462
 *
 *   4) Delete ALL non-Super-Admin users (asks confirmation unless --yes):
 *      node scripts/auth-admin.mjs --delete-non-superadmin --yes
 *
 *   5) Run local Auth-delete API server (port 8081) for Start-POS.bat local usage:
 *      node scripts/auth-admin.mjs --serve
 *
 * Super Admin accounts are ALWAYS protected and can NEVER be deleted by this tool.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';

const DEFAULT_PROJECT_ID = 'vehicles-7ad89';
const PROTECTED_SUPERADMIN_EMAILS = new Set([
  'info.dimuthudishan2002@gmail.com',
  'dimuthusandun10@gmail.com',
  'superadmin@autoparts.local',
  'superadmin@autoparts.lk'
]);

function loadServiceAccount() {
  const candidates = [
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    path.resolve(process.cwd(), 'serviceAccountKey.json')
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (raw.client_email && raw.private_key) {
        return {
          projectId: raw.project_id || DEFAULT_PROJECT_ID,
          clientEmail: raw.client_email,
          privateKey: raw.private_key
        };
      }
    }
  }

  if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
    };
  }

  console.error('\n❌ Firebase Service Account key not found.');
  console.error('   Download it from Firebase Console -> Project Settings -> Service accounts -> Generate new private key');
  console.error('   Save it as "serviceAccountKey.json" in this project folder (never commit it to git!).\n');
  process.exit(1);
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: sa.clientEmail,
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const signingInput = `${header}.${payload}`;
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(signingInput);
  sign.end();
  const signature = sign.sign(sa.privateKey, 'base64url');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signingInput}.${signature}`
    })
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'OAuth token request failed');
  }
  return data.access_token;
}

async function listAllAuthUsers(projectId, accessToken) {
  const users = [];
  let nextPageToken = '';
  do {
    const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchGet`);
    url.searchParams.set('maxResults', '1000');
    if (nextPageToken) url.searchParams.set('nextPageToken', nextPageToken);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Failed to list Auth users');
    if (Array.isArray(data.users)) users.push(...data.users);
    nextPageToken = data.nextPageToken || '';
  } while (nextPageToken);
  return users;
}

async function getFirestoreUsersMap(projectId, accessToken) {
  const map = new Map();
  let pageToken = '';
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users`);
    url.searchParams.set('pageSize', '500');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!res.ok) break;
    const data = await res.json();
    for (const doc of (data.documents || [])) {
      const id = doc.name.split('/').pop();
      const f = doc.fields || {};
      map.set(id, {
        role: f.role?.stringValue || '',
        username: f.username?.stringValue || '',
        email: f.email?.stringValue || ''
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return map;
}

function isProtectedSuperUser(authUser, fsDoc) {
  const authEmail = String(authUser?.email || '').trim().toLowerCase();
  const docEmail = String(fsDoc?.email || '').trim().toLowerCase();
  const username = String(fsDoc?.username || '').trim().toLowerCase();
  const role = String(fsDoc?.role || '').trim().toLowerCase();
  return (
    role === 'superadmin' ||
    username === 'superadmin' ||
    PROTECTED_SUPERADMIN_EMAILS.has(authEmail) ||
    PROTECTED_SUPERADMIN_EMAILS.has(docEmail)
  );
}

async function deleteAuthUserByUid(projectId, accessToken, uid) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ localId: uid })
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Failed to delete ${uid}`);
  }
  return true;
}

async function deleteFirestoreUserDoc(projectId, accessToken, uid) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
  await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` }
  }).catch(() => {});
}

async function askConfirm(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(question, ans => {
      rl.close();
      resolve(ans.trim().toLowerCase() === 'y' || ans.trim().toLowerCase() === 'yes');
    });
  });
}

async function runServe(sa) {
  const jwkRes = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  const jwkData = await jwkRes.json();
  const jwks = jwkData.keys || [];

  async function verifyCaller(idToken) {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw new Error('Malformed token');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== sa.projectId) throw new Error('Invalid audience');
    if (payload.iss !== `https://securetoken.google.com/${sa.projectId}`) throw new Error('Invalid issuer');
    if (!payload.sub || payload.exp <= nowSec) throw new Error('Expired token');
    const jwk = jwks.find(k => k.kid === header.kid);
    if (!jwk) throw new Error('Unknown key');
    const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), pubKey, Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new Error('Invalid signature');
    return payload;
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST' || req.url !== '/api/delete-auth-user') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
      return;
    }

    try {
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const caller = await verifyCaller(idToken);
      const accessToken = await getAccessToken(sa);
      const fsUsers = await getFirestoreUsersMap(sa.projectId, accessToken);
      const callerDoc = fsUsers.get(caller.sub);
      const callerEmail = String(caller.email || '').toLowerCase();
      const callerIsSuper = (callerDoc?.role === 'superadmin') || PROTECTED_SUPERADMIN_EMAILS.has(callerEmail);
      if (!callerIsSuper) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, code: 'forbidden', error: 'Super Admin required' }));
        return;
      }

      let rawBody = '';
      for await (const chunk of req) rawBody += chunk;
      const body = JSON.parse(rawBody || '{}');
      const reqUid = body.uid ? String(body.uid).trim() : '';
      const reqEmail = body.email ? String(body.email).trim().toLowerCase() : '';

      const allAuth = await listAllAuthUsers(sa.projectId, accessToken);
      const target = allAuth.find(u => (reqUid && u.localId === reqUid) || (reqEmail && String(u.email || '').toLowerCase() === reqEmail));
      if (!target) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, alreadyMissing: true, uid: reqUid || null }));
        return;
      }
      if (target.localId === caller.sub || isProtectedSuperUser(target, fsUsers.get(target.localId))) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, code: 'protected-superadmin', error: 'Super Admin account cannot be deleted' }));
        return;
      }

      await deleteAuthUserByUid(sa.projectId, accessToken, target.localId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, uid: target.localId, email: target.email }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
  });

  server.listen(8081, '127.0.0.1', () => {
    console.log('🛡️  Local Auth Admin server listening on http://127.0.0.1:8081/api/delete-auth-user');
  });
}

async function main() {
  const args = process.argv.slice(2);
  const sa = loadServiceAccount();

  if (args.includes('--serve')) {
    await runServe(sa);
    return;
  }

  const accessToken = await getAccessToken(sa);
  const [authUsers, fsUsers] = await Promise.all([
    listAllAuthUsers(sa.projectId, accessToken),
    getFirestoreUsersMap(sa.projectId, accessToken)
  ]);

  if (args.includes('--list') || args.length === 0) {
    console.log(`\nProject: ${sa.projectId} — Total Firebase Auth Users: ${authUsers.length}\n`);
    for (const u of authUsers) {
      const doc = fsUsers.get(u.localId);
      const isSuper = isProtectedSuperUser(u, doc);
      const tag = isSuper ? '👑 SUPERADMIN (PROTECTED)' : `   ${doc?.role || 'no-firestore-doc'}`;
      console.log(`- ${u.email || '(no email)'} | uid=${u.localId} | ${tag}`);
    }
    console.log('');
    return;
  }

  const prefixIdx = args.indexOf('--delete-prefix');
  const prefix = prefixIdx >= 0 ? String(args[prefixIdx + 1] || '').toLowerCase() : null;
  const deleteAllNonSuper = args.includes('--delete-non-superadmin');
  const yes = args.includes('--yes');

  if (!prefix && !deleteAllNonSuper) {
    console.error('Unknown flags. Use --list, --delete-prefix <prefix>, --delete-non-superadmin, or --serve');
    process.exit(1);
  }

  const targets = authUsers.filter(u => {
    const doc = fsUsers.get(u.localId);
    if (isProtectedSuperUser(u, doc)) return false; // NEVER delete Super Admin
    const email = String(u.email || '').toLowerCase();
    if (deleteAllNonSuper) return true;
    return email.startsWith(prefix);
  });

  if (targets.length === 0) {
    console.log('No matching non-Super-Admin users found.');
    return;
  }

  console.log(`\nMatched ${targets.length} non-Super-Admin users to delete:`);
  for (const t of targets) {
    console.log(`  🗑️  ${t.email || '(no email)'} (uid=${t.localId})`);
  }

  if (!yes) {
    const ok = await askConfirm('\nDelete these users permanently from Firebase Auth & Firestore? (y/N): ');
    if (!ok) {
      console.log('Cancelled.');
      return;
    }
  }

  let deleted = 0;
  for (const t of targets) {
    await deleteAuthUserByUid(sa.projectId, accessToken, t.localId);
    await deleteFirestoreUserDoc(sa.projectId, accessToken, t.localId);
    deleted++;
    console.log(`  ✅ Deleted ${t.email || t.localId}`);
  }
  console.log(`\nDone. Deleted ${deleted} users. All Super Admin accounts remain untouched.\n`);
}

main().catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
