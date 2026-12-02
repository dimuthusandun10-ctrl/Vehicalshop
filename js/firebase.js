/* =====================================================
   js/firebase.js - Firebase Backend with Permission & Offline Handling
   ===================================================== */

const firebaseConfig = {
  apiKey: "AIzaSyAI9BAssO9U7mIzVZ2YKqBBSJ8lb00y_mo",
  authDomain: "vehicles-7ad89.firebaseapp.com",
  projectId: "vehicles-7ad89",
  storageBucket: "vehicles-7ad89.firebasestorage.app",
  messagingSenderId: "399551434839",
  appId: "1:399551434839:web:d1327680bcd973ffd6d312"
};

const COL = {
  shops:     'shops',
  users:     'users',
  products:  'products',
  customers: 'customers',
  suppliers: 'suppliers',
  sales:     'sales',
  grns:      'grns',
  returns:   'returns',
  shifts:    'shifts',
  cashMoves: 'cashMovements',   /* Petty Cash */
  payments:  'creditPayments',  /* Store Credit settle */
  supplierPayments: 'supplierPayments', /* Supplier Payables */
  interchanges: 'interchanges',         /* Part Interchange */
  scrapInventory: 'scrapInventory',     /* Core Scrap Batteries */
  settings:  'settings',
  counters:  'counters',
  bugReports:'bugReports'
};

let _fbApp = null;
let _fbDb = null;
let _fbAuth = null;
let _fbReady = false;
let _fbModules = null;
let _fbPermissionDenied = false;

function checkPermissionError(err, operationName){
  if(err && (err.code === 'permission-denied' || (err.message && err.message.toLowerCase().includes('permission')))){
    console.warn(`⚠️ Firestore permission denied on ${operationName}:`, err.message);
    return true;
  }
  return false;
}

async function initFirebase(){
  if(_fbReady) return true;
  try {
    const [appMod, fsMod, authMod] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js"),
      import("https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js")
    ]);
    _fbApp = appMod.initializeApp(firebaseConfig);
    _fbDb = fsMod.getFirestore(_fbApp);
    _fbAuth = authMod.getAuth(_fbApp);
    try {
      if(authMod.setPersistence && authMod.browserLocalPersistence){
        await authMod.setPersistence(_fbAuth, authMod.browserLocalPersistence);
      } else if(authMod.setPersistence && authMod.browserSessionPersistence){
        await authMod.setPersistence(_fbAuth, authMod.browserSessionPersistence);
      }
    } catch(persErr){}
    _fbModules = { appMod, fsMod, authMod };
    _fbReady = true;
    _fbPermissionDenied = false;
    return true;
  } catch(e) {
    console.warn('Firebase network / CORS restriction detected (local mode active).', e);
    return false;
  }
}

async function ensureFirebaseAuth(){
  if(!_fbReady) await initFirebase();
  if(!_fbAuth) return null;
  if(_fbAuth.currentUser) return _fbAuth.currentUser;
  if(!_fbModules?.authMod?.onAuthStateChanged) return null;
  return new Promise(resolve => {
    try {
      const unsub = _fbModules.authMod.onAuthStateChanged(_fbAuth, user => {
        try { unsub(); } catch(_){}
        resolve(user);
      });
      setTimeout(() => resolve(_fbAuth?.currentUser || null), 2500);
    } catch(e){
      resolve(null);
    }
  });
}

/* =====================================================
   FIREBASE AUTH HELPERS
   ===================================================== */
async function fbSignIn(email, password){
  if(!_fbReady) await initFirebase();
  if(!_fbAuth || !_fbModules?.authMod) throw new Error('Firebase Auth unavailable');
  const res = await _fbModules.authMod.signInWithEmailAndPassword(_fbAuth, email, password);
  _fbPermissionDenied = false;
  return res;
}

async function fbSignOut(){
  if(!_fbReady) await initFirebase();
  if(!_fbAuth || !_fbModules?.authMod) return;
  return await _fbModules.authMod.signOut(_fbAuth);
}

async function fbUpdateUserPassword(newPassword){
  if(!_fbReady) await initFirebase();
  if(!_fbAuth || !_fbModules?.authMod || !_fbAuth.currentUser) throw new Error('No authenticated user session');
  return await _fbModules.authMod.updatePassword(_fbAuth.currentUser, newPassword);
}

async function createUserWithoutLogout(email, password, userDoc){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbModules?.appMod || !_fbModules?.authMod || !_fbModules?.fsMod){
    return { ok: false, error: new Error('Firebase services are not available.') };
  }

  const { initializeApp, deleteApp } = _fbModules.appMod;
  const { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, updatePassword, signOut } = _fbModules.authMod;
  const { doc, setDoc, getFirestore } = _fbModules.fsMod;

  // Secondary Firebase App instance ensures primary Superadmin/Admin session remains untouched
  const secondaryAppName = 'creator-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
  let cleanEmail = (email || '').trim().toLowerCase().replace(/\s+/g, '');
  if(!cleanEmail.includes('@')){
    cleanEmail = `${cleanEmail}@autoparts.local`;
  }
  let authEmail = cleanEmail;
  let secondaryApp = null;
  let secondaryAuth = null;

  try {
    if(typeof navigator !== 'undefined' && !navigator.onLine){
      const netErr = new Error('අන්තර්ජාල සම්බන්ධතාවය නොමැත (Network offline)');
      netErr.code = 'auth/network-request-failed';
      throw netErr;
    }

    // Wait briefly for primary Firebase Auth session if still initializing
    await ensureFirebaseAuth();

    secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    secondaryAuth = getAuth(secondaryApp);
    try {
      if(_fbModules.authMod.setPersistence && _fbModules.authMod.inMemoryPersistence){
        await _fbModules.authMod.setPersistence(secondaryAuth, _fbModules.authMod.inMemoryPersistence);
      }
    } catch(_){}

    let uid = null;
    let createdNewAuthUser = false;
    try {
      // 1. Create Firebase Auth user in secondary app
      const credential = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
      uid = credential.user.uid;
      createdNewAuthUser = true;
    } catch(createErr){
      // If user was previously deleted or email already exists in Firebase Auth
      if(createErr && (createErr.code === 'auth/email-already-in-use' || createErr.message?.includes('email-already-in-use'))){
        console.warn('createUserWithoutLogout: email already in use, recovering auth identity for:', cleanEmail);
        try {
          // Attempt to log into existing Auth account to reuse UID & update password
          const existingCred = await signInWithEmailAndPassword(secondaryAuth, cleanEmail, password);
          uid = existingCred.user.uid;
          if(typeof updatePassword === 'function'){
            try { await updatePassword(existingCred.user, password); } catch(_){}
          }
        } catch(signErr){
          if(signErr && (signErr.code === 'auth/network-request-failed' || signErr.code === 'auth/too-many-requests')){
            throw signErr;
          }
          // If password was different, generate a unique auth alias while keeping cleanEmail for display & lookup
          const salt = Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
          authEmail = cleanEmail.replace(/(@.*)$/, `.${salt}$1`);
          const aliasCred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, password);
          uid = aliasCred.user.uid;
          createdNewAuthUser = true;
        }
      } else {
        throw createErr;
      }
    }

    if(!uid) throw new Error('Could not establish User Auth UID');

    // 2. Prepare user document data
    const db = window.DB || {};
    const createdBy = (window.state && window.state.user) ? (window.state.user.authUid || window.state.user.id) : 'system';
    const userData = {
      ...userDoc,
      id: uid,
      authUid: uid,
      email: cleanEmail,
      authEmail: authEmail,
      active: true,
      deleted: false,
      locked: false,
      needsPasswordChange: false,
      createdAt: userDoc.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy
    };

    // 3. Write Firestore document via primary Firestore instance, or fallback to secondaryAuth user (self-create rule)
    let writeSuccess = false;
    let lastWriteErr = null;
    if(_fbAuth && _fbAuth.currentUser){
      try {
        await setDoc(doc(_fbDb, 'users', uid), userData);
        writeSuccess = true;
      } catch(fsErr){
        lastWriteErr = fsErr;
        console.warn('Primary Firestore setDoc failed, attempting write via secondaryApp auth:', fsErr);
      }
    }

    if(!writeSuccess){
      try {
        if(getFirestore && secondaryApp){
          const secDb = getFirestore(secondaryApp);
          await setDoc(doc(secDb, 'users', uid), userData);
          writeSuccess = true;
        }
      } catch(secErr){
        lastWriteErr = secErr;
        console.warn('Secondary auth write also failed:', secErr);
      }
    }

    if(!writeSuccess){
      // Avoid leaving orphaned Firebase Auth accounts when Firestore rejects profile creation
      if(createdNewAuthUser && secondaryAuth?.currentUser && typeof secondaryAuth.currentUser.delete === 'function'){
        try { await secondaryAuth.currentUser.delete(); } catch(_){}
      }
      if(lastWriteErr && typeof checkPermissionError === 'function'){
        checkPermissionError(lastWriteErr, 'createUser');
      }
      throw (lastWriteErr || new Error('Failed to save user profile to Firestore.'));
    }

    // 3b. Index username & display email -> authEmail for cross-PC login resolution
    await upsertLoginIndex(userData.username, cleanEmail, authEmail);

    // 4. Update local in-memory DB and cache only after Firestore write succeeds
    if(!db.users) db.users = [];
    const idx = db.users.findIndex(x => x.id === uid || x.authUid === uid || (x.username && userDoc.username && x.username.toLowerCase() === userDoc.username.toLowerCase()));
    if(idx >= 0){
      db.users[idx] = { ...db.users[idx], ...userData };
    } else {
      db.users.push(userData);
    }
    if(window.DB && typeof window.DB.persistLocal === 'function'){
      window.DB.persistLocal();
    } else if(typeof saveDB === 'function'){
      saveDB();
    }

    return { ok: true, uid, user: userData };
  } catch(err){
    console.error('Error in createUserWithoutLogout:', err);
    return { ok: false, error: err };
  } finally {
    if(secondaryAuth){
      try { await signOut(secondaryAuth); } catch(_){}
    }
    if(secondaryApp){
      try { await deleteApp(secondaryApp); } catch(_){}
    }
  }
}

async function upsertLoginIndex(username, email, authEmail){
  try {
    const resolvedAuth = String(authEmail || email || '').trim().toLowerCase();
    if(!resolvedAuth || !resolvedAuth.includes('@')) return false;
    if(!_fbReady) await initFirebase();
    if(!_fbReady || !_fbDb || !_fbModules?.fsMod) return false;
    if(!_fbAuth?.currentUser) return false;

    const { doc, setDoc } = _fbModules.fsMod;
    const keys = new Set();
    const uKey = String(username || '').trim().toLowerCase().replace(/[\/#?[\]]+/g, '_');
    const eKey = String(email || '').trim().toLowerCase().replace(/[\/#?[\]]+/g, '_');
    if(uKey) keys.add(uKey);
    if(eKey && eKey !== resolvedAuth) keys.add(eKey);

    const payload = { authEmail: resolvedAuth, updatedAt: new Date().toISOString() };
    for(const key of keys){
      try {
        await setDoc(doc(_fbDb, 'loginIndex', key), payload, { merge: true });
      } catch(_){}
    }
    return true;
  } catch(_){
    return false;
  }
}

async function resolveLoginEmail(identifier){
  try {
    const key = String(identifier || '').trim().toLowerCase().replace(/[\/#?[\]]+/g, '_');
    if(!key) return null;
    if(!_fbReady) await initFirebase();
    if(!_fbReady || !_fbDb || !_fbModules?.fsMod) return null;
    const { doc, getDoc } = _fbModules.fsMod;
    const snap = await getDoc(doc(_fbDb, 'loginIndex', key));
    if(snap.exists()){
      const d = snap.data();
      return d?.authEmail || null;
    }
    return null;
  } catch(_){
    return null;
  }
}

async function findUserDocByAuthUid(authUid, authEmail = ''){
  try {
    if(!_fbReady) await initFirebase();
    if(!_fbReady || !_fbDb || !_fbModules?.fsMod) return null;
    const { collection, query, where, getDocs } = _fbModules.fsMod;

    if(authUid){
      try {
        const s1 = await getDocs(query(collection(_fbDb, 'users'), where('authUid', '==', authUid)));
        if(!s1.empty){
          const d = s1.docs[0];
          return { id: d.id, ...d.data() };
        }
      } catch(_){}
    }

    const cleanEmail = String(authEmail || '').trim().toLowerCase();
    if(cleanEmail){
      try {
        const s2 = await getDocs(query(collection(_fbDb, 'users'), where('authEmail', '==', cleanEmail)));
        if(!s2.empty){
          const d = s2.docs[0];
          return { id: d.id, ...d.data() };
        }
      } catch(_){}
      try {
        const s3 = await getDocs(query(collection(_fbDb, 'users'), where('email', '==', cleanEmail)));
        if(!s3.empty){
          const d = s3.docs[0];
          return { id: d.id, ...d.data() };
        }
      } catch(_){}
    }
    return null;
  } catch(_){
    return null;
  }
}

async function fbCreateUser(email, password, userDoc){
  return await createUserWithoutLogout(email, password, userDoc);
}

function _isProtectedSuperUser(u){
  if(typeof window.isProtectedSuperAdmin === 'function' && window.isProtectedSuperAdmin(u)){
    return true;
  }
  if(!u) return false;
  const protectedEmails = [
    'info.dimuthudishan2002@gmail.com',
    'dimuthusandun10@gmail.com',
    'superadmin@autoparts.local',
    'superadmin@autoparts.lk'
  ];
  if(typeof u === 'string'){
    const s = u.trim().toLowerCase();
    return s === 'superadmin' || s === 'dimuthu' || protectedEmails.includes(s);
  }
  const role = String(u.role || '').trim().toLowerCase();
  const username = String(u.username || '').trim().toLowerCase();
  const email = String(u.email || '').trim().toLowerCase();
  const authEmail = String(u.authEmail || '').trim().toLowerCase();
  return (
    role === 'superadmin' ||
    username === 'superadmin' ||
    protectedEmails.includes(email) ||
    protectedEmails.includes(authEmail)
  );
}

async function deleteAuthUser(targetUid, targetEmail = null){
  if(!_fbReady) await initFirebase();
  const currentUser = _fbAuth?.currentUser || await ensureFirebaseAuth();
  if(!currentUser){
    return { ok: false, reason: 'not-signed-in', message: 'Not authenticated with Firebase Auth' };
  }
  if(targetUid && targetUid === currentUser.uid){
    return { ok: false, reason: 'self', message: 'Cannot delete currently signed-in account' };
  }
  if(_isProtectedSuperUser(targetEmail)){
    return { ok: false, reason: 'protected-superadmin', message: 'Super Admin cannot be deleted' };
  }

  let idToken = '';
  try {
    idToken = await currentUser.getIdToken();
  } catch(e){
    return { ok: false, reason: 'token-error', message: e?.message || 'Could not acquire auth token' };
  }

  const configuredUrl = (typeof window !== 'undefined' && window.FB_ADMIN_DELETE_URL)
    ? window.FB_ADMIN_DELETE_URL
    : '/api/delete-auth-user';
  const candidateUrls = [configuredUrl];
  if(typeof window !== 'undefined' && !window.FB_ADMIN_DELETE_URL &&
     (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')){
    candidateUrls.push('http://127.0.0.1:8081/api/delete-auth-user');
  }

  let lastError = 'Admin delete API unavailable';
  let lastReason = 'api-unavailable';
  for(const url of candidateUrls){
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          uid: targetUid || null,
          email: targetEmail || null
        })
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

      if(res.ok && data && data.ok){
        return {
          ok: true,
          authDeleted: true,
          alreadyMissing: Boolean(data.alreadyMissing),
          uid: data.uid || targetUid
        };
      }

      if(res.status === 404 || res.status === 405){
        lastReason = 'endpoint-missing';
        lastError = `Endpoint not found (${res.status})`;
        continue;
      }
      if(data && data.code === 'protected-superadmin'){
        return { ok: false, reason: 'protected-superadmin', message: data.error || 'Super Admin cannot be deleted' };
      }
      lastReason = data?.code || `http-${res.status}`;
      lastError = data?.error || `HTTP ${res.status}`;
      return { ok: false, reason: lastReason, message: lastError };
    } catch(err){
      lastReason = 'network-error';
      lastError = err?.message || 'Network error';
    }
  }

  return { ok: false, reason: lastReason, message: lastError };
}

async function deleteUserCompletely(userOrId){
  const db = window.DB || {};
  const me = window.state?.user;
  if(!me || me.role !== 'superadmin'){
    return { ok: false, blocked: true, error: 'පරිශීලකයන් මැකීමට අවසර ඇත්තේ Super Admin ට පමණි' };
  }

  const rawId = typeof userOrId === 'string' ? userOrId : (userOrId?.authUid || userOrId?.id);
  let target = (typeof userOrId === 'object' && userOrId)
    ? userOrId
    : (db.users || []).find(x => x.id === rawId || x.authUid === rawId);

  const targetId = target ? (target.authUid || target.id) : rawId;
  const secondaryId = (target && target.id && target.id !== targetId) ? target.id : null;
  const username = target?.username || null;
  const myUid = me.authUid || me.id;

  if(!targetId){
    return { ok: false, error: 'පරිශීලක ID එක හමු නොවීය' };
  }
  if(targetId === myUid || targetId === me.id || (secondaryId && secondaryId === me.id)){
    return { ok: false, blocked: true, error: 'ඔබට ඔබගේම ගිණුම මැකිය නොහැක' };
  }
  if(_isProtectedSuperUser(target)){
    return { ok: false, blocked: true, error: '👑 Super Admin ගිණුම කිසිසේත්ම මැකිය නොහැක!' };
  }

  // Double-check live Firestore user doc so stale local state cannot bypass Super Admin protection
  try {
    const remoteUser = await fbGetDirect(COL.users, targetId);
    if(remoteUser){
      if(_isProtectedSuperUser(remoteUser)){
        return { ok: false, blocked: true, error: '👑 Super Admin ගිණුම කිසිසේත්ම මැකිය නොහැක!' };
      }
      target = { ...remoteUser, ...(target || {}) };
    }
  } catch(_){}

  // 1. Delete from Firebase Authentication via Admin API (skip legacy U1/U2 ids without email)
  let authRes = { ok: false, reason: 'skipped', message: 'No Firebase Auth UID' };
  const isLegacyLocalId = /^U\d+$/i.test(String(targetId));
  const targetEmail = target?.authEmail || target?.email || null;
  if(!isLegacyLocalId || targetEmail){
    authRes = await deleteAuthUser(isLegacyLocalId ? null : targetId, targetEmail);
    if(authRes.reason === 'protected-superadmin'){
      return { ok: false, blocked: true, error: '👑 Super Admin ගිණුම කිසිසේත්ම මැකිය නොහැක!' };
    }
  }

  // 2. Delete user profile document(s) from Firestore
  try { await fbDelete(COL.users, targetId); } catch(e){ console.warn('User Firestore delete warning:', e); }
  if(secondaryId){
    try { await fbDelete(COL.users, secondaryId); } catch(_){}
  }
  if(username){
    try { await fbDelete(COL.users, username); } catch(_){}
  }

  // 3. Remove from in-memory DB
  if(Array.isArray(db.users)){
    db.users = db.users.filter(x =>
      x.id !== targetId &&
      x.authUid !== targetId &&
      (!secondaryId || (x.id !== secondaryId && x.authUid !== secondaryId)) &&
      (!username || x.username !== username)
    );
  }

  // 4. Purge any queued user writes from offline sync queue so they cannot resurrect
  try {
    const matchesTarget = (q) => q && q.collection === 'users' && (
      q.docId === targetId ||
      (secondaryId && q.docId === secondaryId) ||
      (username && q.docId === username) ||
      (q.data && (q.data.id === targetId || q.data.authUid === targetId || (secondaryId && q.data.id === secondaryId)))
    );
    const rawQ = localStorage.getItem('pos.syncQueue');
    if(rawQ){
      const parsed = JSON.parse(rawQ);
      if(Array.isArray(parsed)){
        localStorage.setItem('pos.syncQueue', JSON.stringify(parsed.filter(q => !matchesTarget(q))));
      }
    }
    if(window.Offline && Array.isArray(window.Offline.queue)){
      window.Offline.queue = window.Offline.queue.filter(q => !matchesTarget(q));
      if(typeof window.Offline.persist === 'function') window.Offline.persist();
    }
  } catch(_){}

  if(window.DB && typeof window.DB._persistLocalNow === 'function'){
    window.DB._persistLocalNow();
  } else if(typeof saveDB === 'function'){
    saveDB(true);
  }

  return {
    ok: true,
    uid: targetId,
    authDeleted: Boolean(authRes.ok),
    authReason: authRes.reason || '',
    authMessage: authRes.message || ''
  };
}

/* =====================================================
   ATOMIC MULTI-DEVICE TRANSACTION: INVOICE COUNTER + STOCK DECREMENT
   Phase 5: Concurrency Control (Zero Collisions + Zero Overselling)
   ===================================================== */
async function executeSaleTransaction(saleData, cartItems, customerUpdate = null){
  if(!_fbReady) await initFirebase();

  const isOnline = typeof navigator !== 'undefined' && navigator.onLine && _fbReady && _fbDb && _fbModules?.fsMod;
  if(!isOnline){
    return executeSaleOffline(saleData, cartItems, customerUpdate);
  }

  const { runTransaction, doc } = _fbModules.fsMod;
  const shopId = saleData.shopId || (window.state?.user?.shopId || 'SHOP-001');

  // Aggregate quantities by product ID in case cart contains duplicate line items
  const itemMap = new Map();
  for(const it of (cartItems || [])){
    const pid = it.pid || it.id;
    if(!pid) continue;
    const prev = itemMap.get(pid);
    if(prev){
      prev.qty += Number(it.qty || 1);
    } else {
      itemMap.set(pid, { ...it, pid, qty: Number(it.qty || 1) });
    }
  }
  const uniqueItems = Array.from(itemMap.values());

  try {
    const txResult = await runTransaction(_fbDb, async (transaction) => {
      // ───────────────────────────────────────────────
      // 1. ATOMIC READS (Firestore requires ALL reads first!)
      // ───────────────────────────────────────────────

      // 1.1 Read Atomic Invoice Counter for this shop
      const counterRef = doc(_fbDb, 'counters', `invoices_${shopId}`);
      const counterDoc = await transaction.get(counterRef);

      let nextNum = 1;
      if(counterDoc.exists()){
        nextNum = (Number(counterDoc.data().current) || 0) + 1;
      } else {
        // Bootstrap counter from existing sales in local DB or highest invoice number
        const localMax = (window.DB?.sales || [])
          .filter(s => (s.shopId === shopId || !s.shopId) && s.no)
          .map(s => {
            const m = String(s.no).match(/\d+/);
            return m ? parseInt(m[0], 10) : 0;
          })
          .reduce((m, n) => Math.max(m, n), 0);
        const seedVal = Math.max(localMax, Number(window.DB?.counters?.invoice || 0));
        nextNum = (seedVal || 0) + 1;
      }

      const invoiceNo = 'INV-' + String(nextNum).padStart(4, '0');

      // 1.2 Read & Atomically Validate Product Stocks in Cloud
      const productUpdates = [];
      for(const it of uniqueItems){
        const prodRef = doc(_fbDb, 'products', it.pid);
        const prodSnap = await transaction.get(prodRef);
        if(!prodSnap.exists()){
          const err = new Error(`භාණ්ඩය Cloud Database තුළ හමු නොවීය (Product not found): ${it.name || it.pid}`);
          err.code = 'PRODUCT_NOT_FOUND';
          throw err;
        }

        const prodData = prodSnap.data();
        const availableQty = Number(prodData.qty != null ? prodData.qty : 0);
        const requestedQty = Number(it.qty || 1);

        if(availableQty < requestedQty){
          const err = new Error(
            `තොග ප්‍රමාණවත් නොවේ (Insufficient stock)! "${prodData.name || it.name}" සඳහා Cloud හි ඉතිරිව ඇත්තේ ${availableQty}ක් පමණි (ඉල්ලූ ප්‍රමාණය: ${requestedQty}).`
          );
          err.code = 'OUT_OF_STOCK';
          err.productId = it.pid;
          err.productName = prodData.name || it.name;
          err.availableQty = availableQty;
          err.requestedQty = requestedQty;
          throw err;
        }

        productUpdates.push({
          ref: prodRef,
          id: it.pid,
          name: prodData.name || it.name,
          currentQty: availableQty,
          newQty: availableQty - requestedQty,
          item: it
        });
      }

      // 1.3 Read Customer Document if customer update required
      let custSnap = null;
      let custRef = null;
      if(customerUpdate && customerUpdate.id){
        custRef = doc(_fbDb, 'customers', customerUpdate.id);
        custSnap = await transaction.get(custRef);
      }

      // ───────────────────────────────────────────────
      // 2. ATOMIC WRITES (Execute writes after all reads)
      // ───────────────────────────────────────────────

      // 2.1 Update Counter in Firestore
      transaction.set(counterRef, {
        shopId: shopId,
        current: nextNum,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      // 2.2 Decrement Product Stock Atomically
      for(const p of productUpdates){
        transaction.update(p.ref, {
          qty: p.newQty,
          updatedAt: new Date().toISOString()
        });
      }

      // 2.3 Write Sale Record
      const finalSale = {
        ...saleData,
        id: saleData.id || ('S' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
        no: invoiceNo,
        shopId,
        createdAt: new Date().toISOString()
      };
      const saleRef = doc(_fbDb, 'sales', finalSale.id);
      transaction.set(saleRef, finalSale);

      // 2.4 Update Customer Loyalty & Credit if applicable
      if(custRef && custSnap && custSnap.exists()){
        const cData = custSnap.data();
        const newPoints = (cData.points || 0) + (customerUpdate.pointsEarned || 0);
        const newCredit = (cData.creditBalance || 0) + (customerUpdate.creditAdded || 0);
        transaction.update(custRef, {
          points: newPoints,
          creditBalance: newCredit,
          updatedAt: new Date().toISOString()
        });
      }

      return {
        ok: true,
        invoiceNo,
        nextNum,
        sale: finalSale,
        updatedProducts: productUpdates.map(p => ({ id: p.id, newQty: p.newQty })),
        offline: false
      };
    });

    return txResult;
  } catch(err){
    console.warn('❌ Sale Transaction failed / aborted:', err);
    return {
      ok: false,
      code: err.code || 'TRANSACTION_FAILED',
      message: err.message || 'ගනුදෙනුව අසාර්ථක විය',
      productId: err.productId,
      productName: err.productName,
      availableQty: err.availableQty,
      requestedQty: err.requestedQty
    };
  }
}

// Offline fallback for sales
function executeSaleOffline(saleData, cartItems, customerUpdate = null){
  const db = window.DB || {};
  const shopId = saleData.shopId || (window.state?.user?.shopId || 'SHOP-001');

  // Verify local stock
  for(const it of (cartItems || [])){
    const pid = it.pid || it.id;
    const p = db.getProd ? db.getProd(pid) : (db.products || []).find(x => x.id === pid);
    if(p && (p.qty || 0) < (it.qty || 1)){
      return {
        ok: false,
        code: 'OUT_OF_STOCK',
        message: `ලෝකල් තොග ප්‍රමාණවත් නොවේ: "${p.name || it.name}" ඉතිරිව ඇත්තේ ${p.qty || 0} පමණි.`,
        productId: pid,
        productName: p.name || it.name,
        availableQty: p.qty || 0,
        requestedQty: it.qty || 1
      };
    }
  }

  // Generate guaranteed unique offline invoice number
  const randTag = Math.random().toString(36).substring(2, 6).toUpperCase();
  const offlineNo = `INV-OFF-${shopId.replace('SHOP-','S')}-${Date.now().toString(36).toUpperCase()}-${randTag}`;

  const finalSale = {
    ...saleData,
    id: saleData.id || ('S' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
    no: offlineNo,
    shopId,
    _offline: true,
    createdAt: new Date().toISOString()
  };

  const updatedProducts = [];
  // Decrement local stock
  for(const it of (cartItems || [])){
    const pid = it.pid || it.id;
    const p = db.getProd ? db.getProd(pid) : (db.products || []).find(x => x.id === pid);
    if(p){
      p.qty = Math.max(0, (p.qty || 0) - (it.qty || 1));
      updatedProducts.push({ id: p.id, newQty: p.qty });
      if(window.Offline && typeof window.Offline.enqueue === 'function'){
        window.Offline.enqueue('products', 'update', { qty: p.qty }, p.id);
      }
    }
  }

  // Enqueue sale
  if(window.Offline && typeof window.Offline.enqueue === 'function'){
    window.Offline.enqueue('sales', 'add', finalSale, finalSale.id);
  }

  return {
    ok: true,
    invoiceNo: offlineNo,
    nextNum: (db.counters?.invoice || 0) + 1,
    sale: finalSale,
    updatedProducts,
    offline: true
  };
}

/* =====================================================
   GENERIC CRUD HELPERS
   ===================================================== */
async function fbGetAll(colName){
  if(!_fbReady){
    const ok = await initFirebase();
    if(!ok || !_fbDb) return [];
  }
  try {
    const { collection, getDocs } = _fbModules.fsMod;
    const snap = await getDocs(collection(_fbDb, colName));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch(e) {
    checkPermissionError(e, `fbGetAll(${colName})`);
    return [];
  }
}

async function fbGet(colName, id){
  if(!_fbReady){
    const ok = await initFirebase();
    if(!ok || !_fbDb) return null;
  }
  try {
    const { doc, getDoc } = _fbModules.fsMod;
    const s = await getDoc(doc(_fbDb, colName, id));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  } catch(e) {
    checkPermissionError(e, `fbGet(${colName}, ${id})`);
    return null;
  }
}

async function fbGetDirect(colName, id){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) return null;
  try {
    const { doc, getDoc } = _fbModules.fsMod;
    const s = await getDoc(doc(_fbDb, colName, id));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  } catch(e){
    return null;
  }
}

/* =====================================================
   DIRECT FIRESTORE CRUD HELPERS (Used for live writes & sync)
   ===================================================== */
async function fbAddDirect(colName, data){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) throw new Error('Firebase not connected');
  const { collection, addDoc, doc, setDoc, serverTimestamp } = _fbModules.fsMod;
  const clean = { ...data };
  delete clean._offline;
  // If clean.id is provided, always use setDoc so doc ID in Firestore matches clean.id 1:1!
  if(clean.id && typeof clean.id === 'string'){
    await setDoc(doc(_fbDb, colName, clean.id), {
      ...clean,
      createdAt: clean.createdAt || serverTimestamp()
    }, { merge: true });
    return clean.id;
  }
  const ref = await addDoc(collection(_fbDb, colName), {
    ...clean,
    createdAt: serverTimestamp()
  });
  clean.id = ref.id;
  return ref.id;
}

async function fbSetDirect(colName, id, data){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) throw new Error('Firebase not connected');
  const { doc, setDoc } = _fbModules.fsMod;
  const clean = { ...data };
  delete clean._offline;
  await setDoc(doc(_fbDb, colName, id), clean, { merge: true });
  return true;
}

async function fbUpdateDirect(colName, id, data){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) throw new Error('Firebase not connected');
  const { doc, updateDoc, setDoc, collection, query, where, getDocs } = _fbModules.fsMod;
  const clean = { ...data };
  delete clean._offline;
  try {
    await updateDoc(doc(_fbDb, colName, id), clean);
    return true;
  } catch(e) {
    // If doc not found by id, check if doc exists with field id == id
    try {
      const snap = await getDocs(query(collection(_fbDb, colName), where('id', '==', id)));
      if(!snap.empty){
        for(const d of snap.docs){
          await updateDoc(doc(_fbDb, colName, d.id), clean);
        }
        return true;
      }
    } catch(_){}
    await setDoc(doc(_fbDb, colName, id), clean, { merge: true });
  }
  return true;
}

async function fbDeleteDirect(colName, id){
  if(!_fbReady) await initFirebase();
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) throw new Error('Firebase not connected');
  const { doc, deleteDoc, collection, query, where, getDocs } = _fbModules.fsMod;
  if(!id) return true;

  let permErr = null;

  // 1. Direct delete by ID
  try {
    await deleteDoc(doc(_fbDb, colName, id));
  } catch(e){
    if(e && (e.code === 'permission-denied' || e.message?.includes('permission'))){
      permErr = e;
    }
  }

  // 2. Query delete if document was created with an auto-gen Firestore doc ID
  try {
    const q1 = query(collection(_fbDb, colName), where('id', '==', id));
    const s1 = await getDocs(q1);
    for(const d of s1.docs){
      if(d.id !== id){
        try {
          await deleteDoc(doc(_fbDb, colName, d.id));
        } catch(e2){
          if(e2 && (e2.code === 'permission-denied' || e2.message?.includes('permission'))){
            permErr = e2;
          }
        }
      }
    }
  } catch(e){
    if(e && (e.code === 'permission-denied' || e.message?.includes('permission'))){
      permErr = e;
    }
  }

  // 3. For returns, also delete by 'no' (e.g. RET-0002)
  if(colName === 'returns' || colName === COL.returns){
    try {
      const q2 = query(collection(_fbDb, colName), where('no', '==', id));
      const s2 = await getDocs(q2);
      for(const d of s2.docs){
        try {
          await deleteDoc(doc(_fbDb, colName, d.id));
        } catch(e3){
          if(e3 && (e3.code === 'permission-denied' || e3.message?.includes('permission'))){
            permErr = e3;
          }
        }
      }
    } catch(e){
      if(e && (e.code === 'permission-denied' || e.message?.includes('permission'))){
        permErr = e;
      }
    }
  }

  // 4. For products, also check by 'code' (e.g. BT-80010)
  if(colName === 'products' || colName === COL.products){
    try {
      const q3 = query(collection(_fbDb, colName), where('code', '==', id));
      const s3 = await getDocs(q3);
      for(const d of s3.docs){
        try {
          await deleteDoc(doc(_fbDb, colName, d.id));
        } catch(e4){
          if(e4 && (e4.code === 'permission-denied' || e4.message?.includes('permission'))){
            permErr = e4;
          }
        }
      }
    } catch(e){
      if(e && (e.code === 'permission-denied' || e.message?.includes('permission'))){
        permErr = e;
      }
    }
  }

  // 5. For users, also check by 'authUid' or 'username'
  if(colName === 'users' || colName === COL.users){
    try {
      const q4 = query(collection(_fbDb, colName), where('authUid', '==', id));
      const s4 = await getDocs(q4);
      for(const d of s4.docs){
        try { await deleteDoc(doc(_fbDb, colName, d.id)); } catch(_){}
      }
    } catch(_){}
    try {
      const q5 = query(collection(_fbDb, colName), where('username', '==', id));
      const s5 = await getDocs(q5);
      for(const d of s5.docs){
        try { await deleteDoc(doc(_fbDb, colName, d.id)); } catch(_){}
      }
    } catch(_){}
  }

  if(permErr) throw permErr;
  return true;
}

/* =====================================================
   OFFLINE-SAFE WRAPPERS (Try online first, fallback to queue)
   ===================================================== */
async function fbAdd(colName, data){
  // 1. Try online first if connected
  if(typeof navigator !== 'undefined' && navigator.onLine){
    try {
      return await fbAddDirect(colName, data);
    } catch(e) {
      console.warn(`fbAdd(${colName}) online failed, queueing offline:`, e.message);
      checkPermissionError(e, `fbAdd(${colName})`);
    }
  }

  // 2. Offline: generate local ID and enqueue
  const localId = data.id || ('local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
  const docData = { ...data, id: localId, _offline: true };

  if(window.Offline && typeof window.Offline.enqueue === 'function'){
    window.Offline.enqueue(colName, 'add', docData, localId);
  }

  // Reflect in local in-memory DB immediately
  if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
    const exists = window.DB[colName].find(x => x.id === localId);
    if(!exists){
      window.DB[colName].push(docData);
    }
  }
  if(window.DB && typeof window.DB.persistLocal === 'function'){
    window.DB.persistLocal();
  }

  return localId;
}

async function fbSet(colName, id, data){
  if(typeof navigator !== 'undefined' && navigator.onLine){
    try {
      return await fbSetDirect(colName, id, data);
    } catch(e) {
      const isPerm = checkPermissionError(e, `fbSet(${colName}, ${id})`);
      if(isPerm){
        console.warn(`fbSet(${colName}) permission denied, saving locally without offline queue:`, e.message);
        if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
          const item = window.DB[colName].find(x => x.id === id);
          if(item) Object.assign(item, data);
          else window.DB[colName].push({ ...data, id });
        }
        if(window.DB && typeof window.DB.persistLocal === 'function') window.DB.persistLocal();
        return false;
      }
      console.warn(`fbSet(${colName}) online failed, queueing offline:`, e.message);
    }
  }

  if(window.Offline && typeof window.Offline.enqueue === 'function'){
    window.Offline.enqueue(colName, 'set', data, id);
  }

  if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
    const item = window.DB[colName].find(x => x.id === id);
    if(item) Object.assign(item, data);
    else window.DB[colName].push({ ...data, id });
  }
  if(window.DB && typeof window.DB.persistLocal === 'function'){
    window.DB.persistLocal();
  }

  return true;
}

async function fbUpdate(colName, id, data){
  if(typeof navigator !== 'undefined' && navigator.onLine){
    try {
      return await fbUpdateDirect(colName, id, data);
    } catch(e) {
      const isPerm = checkPermissionError(e, `fbUpdate(${colName}, ${id})`);
      if(isPerm){
        console.warn(`fbUpdate(${colName}) permission denied, saving locally without offline queue:`, e.message);
        if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
          const item = window.DB[colName].find(x => x.id === id);
          if(item) Object.assign(item, data);
        }
        if(window.DB && typeof window.DB.persistLocal === 'function') window.DB.persistLocal();
        return false;
      }
      console.warn(`fbUpdate(${colName}) online failed, queueing offline:`, e.message);
    }
  }

  if(window.Offline && typeof window.Offline.enqueue === 'function'){
    window.Offline.enqueue(colName, 'update', data, id);
  }

  if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
    const item = window.DB[colName].find(x => x.id === id);
    if(item) Object.assign(item, data);
  }
  if(window.DB && typeof window.DB.persistLocal === 'function'){
    window.DB.persistLocal();
  }

  return true;
}

async function fbDelete(colName, id){
  if(!id) return true;

  // 1. Purge any pending sync queue entries for this item so offline sync never re-adds it!
  try {
    if(window.Offline && Array.isArray(window.Offline.queue)){
      window.Offline.queue = window.Offline.queue.filter(q => 
        !(q.collection === colName && (q.docId === id || (q.data && (q.data.id === id || q.data.no === id || q.data.code === id))))
      );
      window.Offline.persist();
    }
    const rawQ = localStorage.getItem('pos.syncQueue');
    if(rawQ){
      const parsedQ = JSON.parse(rawQ);
      if(Array.isArray(parsedQ)){
        const filteredQ = parsedQ.filter(q => 
          !(q.collection === colName && (q.docId === id || (q.data && (q.data.id === id || q.data.no === id || q.data.code === id))))
        );
        localStorage.setItem('pos.syncQueue', JSON.stringify(filteredQ));
      }
    }
  } catch(_){}

  if(typeof navigator !== 'undefined' && navigator.onLine){
    try {
      return await fbDeleteDirect(colName, id);
    } catch(e) {
      const isPerm = checkPermissionError(e, `fbDelete(${colName}, ${id})`);
      if(isPerm){
        console.warn(`fbDelete(${colName}) permission denied:`, e.message);
        if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
          window.DB[colName] = window.DB[colName].filter(x => x.id !== id && x._docId !== id && x.no !== id && x.code !== id);
        }
        if(window.DB && typeof window.DB.persistLocal === 'function') window.DB.persistLocal();
        return false;
      }
      console.warn(`fbDelete(${colName}) online failed, queueing offline:`, e.message);
    }
  }

  if(window.Offline && typeof window.Offline.enqueue === 'function'){
    window.Offline.enqueue(colName, 'delete', null, id);
  }

  if(window.DB && window.DB[colName] && Array.isArray(window.DB[colName])){
    window.DB[colName] = window.DB[colName].filter(x => x.id !== id && x._docId !== id && x.no !== id && x.code !== id);
  }
  if(window.DB && typeof window.DB.persistLocal === 'function'){
    window.DB.persistLocal();
  }

  return true;
}

function fbWatch(colName, callback){
  if(_fbPermissionDenied || !_fbReady || !_fbDb) return () => {};
  try {
    const { collection, onSnapshot } = _fbModules.fsMod;
    return onSnapshot(collection(_fbDb, colName), snap => {
      callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, err => {
      checkPermissionError(err, `fbWatch(${colName})`);
    });
  } catch(e) {
    return () => {};
  }
}

function isPermissionDenied(){
  return _fbPermissionDenied;
}

/* =====================================================
   MULTI-TENANT STRICT SHOP ISOLATION HELPERS
   ===================================================== */
function currentShopId(){
  if(!window.state || !window.state.user) return null;
  if(window.state.user.role === 'superadmin'){
    return window.state.activeShopId 
        || (window.state.activeShop && window.state.activeShop.id) 
        || localStorage.getItem('pos.activeShopId')
        || 'SHOP-001';
  }
  return window.state.user.shopId || localStorage.getItem('pos.activeShopId') || 'SHOP-001';
}

function shopQuery(colName){
  const shopId = currentShopId();
  if(!shopId) throw new Error('No active shop');
  if(!_fbReady || !_fbDb || !_fbModules?.fsMod) return null;
  const { collection, query, where } = _fbModules.fsMod;
  return query(
    collection(_fbDb, colName),
    where('shopId', '==', shopId)
  );
}

async function shopAdd(colName, data){
  const shopId = currentShopId();
  if(!shopId) throw new Error('No active shop');
  return await fbAdd(colName, {
    ...data,
    shopId
  });
}

async function shopUpdate(colName, id, data){
  const shopId = currentShopId();
  return await fbUpdate(colName, id, {
    ...data,
    ...(shopId ? { shopId } : {})
  });
}

async function migrateOrphanDocumentsToShop(defaultShopId = 'SHOP-001'){
  if(_fbPermissionDenied) return;
  if(!_fbReady){
    const ok = await initFirebase();
    if(!ok || !_fbDb) return;
  }
  try {
    const { collection, getDocs, updateDoc, doc } = _fbModules.fsMod;
    const collections = [
      'products', 'customers', 'suppliers', 'sales',
      'grns', 'returns', 'shifts', 'cashMovements', 'creditPayments'
    ];
    let updatedCount = 0;
    for(const colName of collections){
      try {
        const snap = await getDocs(collection(_fbDb, colName));
        for(const d of snap.docs){
          const data = d.data();
          if(!data.shopId){
            await updateDoc(doc(_fbDb, colName, d.id), { shopId: defaultShopId });
            updatedCount++;
          }
        }
      } catch(err){
        checkPermissionError(err, `migration(${colName})`);
      }
    }
    if(updatedCount > 0){
      console.log(`✅ shopId migration complete: ${updatedCount} documents updated.`);
    }
  } catch(e){}
}

/* =====================================================
   BUG REPORTS & SYSTEM SUPPORT SERVICES
   ===================================================== */
const BUG_LOCAL_KEY = 'autoparts_bug_reports';

function getLocalBugReports(){
  try {
    const raw = localStorage.getItem(BUG_LOCAL_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch(_){
    return [];
  }
}

function saveLocalBugReports(list){
  try {
    localStorage.setItem(BUG_LOCAL_KEY, JSON.stringify(list || []));
  } catch(_){}
}

async function createBugReport(reportData){
  const id = reportData.id || ('BUG-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase());
  const newReport = {
    id,
    title: reportData.title || 'System Issue',
    category: reportData.category || 'other',
    description: reportData.description || '',
    photoUrl: reportData.photoUrl || '',
    reportedBy: reportData.reportedBy || (window.state?.user?.name || window.state?.user?.username || 'Staff'),
    reportedByUid: reportData.reportedByUid || (window.state?.user?.authUid || window.state?.user?.id || 'anonymous'),
    role: reportData.role || (window.state?.user?.role || 'staff'),
    shopId: reportData.shopId || (window.state?.user?.shopId || 'GLOBAL'),
    shopName: reportData.shopName || (window.DB?.shop?.name || ''),
    page: reportData.page || (window.state?.page || 'pos'),
    device: reportData.device || `${navigator.platform || ''} · ${navigator.userAgent && navigator.userAgent.includes('Mobile') ? 'Mobile' : 'Desktop'}`,
    status: 'pending', // 'pending' | 'in_progress' | 'fixed'
    adminNote: '',
    createdAt: new Date().toISOString(),
    fixedAt: null
  };

  // 1. Save local
  const localList = getLocalBugReports();
  localList.unshift(newReport);
  saveLocalBugReports(localList);

  // 2. Sync to Firestore
  try {
    if(!_fbReady) await initFirebase();
    if(_fbReady && _fbDb && !_fbPermissionDenied){
      await fbSetDirect('bugReports', id, newReport);
    }
  } catch(err){
    console.warn('⚠️ Firestore error while saving bug report, saved locally:', err);
  }

  if(typeof window.refreshBugBadge === 'function') window.refreshBugBadge();
  return newReport;
}

async function getBugReports(filterShopId = null){
  let cloudReports = [];
  try {
    if(!_fbReady) await initFirebase();
    if(_fbReady && _fbDb && !_fbPermissionDenied){
      cloudReports = await fbGetAll('bugReports');
    }
  } catch(e){
    console.warn('Failed to fetch bug reports from cloud:', e);
  }

  const localReports = getLocalBugReports();
  const map = new Map();
  // Cloud reports take precedence
  cloudReports.forEach(r => { if(r && r.id) map.set(r.id, r); });
  localReports.forEach(r => {
    if(r && r.id && !map.has(r.id)) map.set(r.id, r);
  });

  let all = Array.from(map.values());
  // Sort descending by date
  all.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  // If user is not superadmin, scope to own reports or shop
  const isSuper = window.state?.user?.role === 'superadmin';
  if(!isSuper){
    const uid = window.state?.user?.authUid || window.state?.user?.id;
    const shop = filterShopId || window.state?.user?.shopId;
    all = all.filter(r => (uid && r.reportedByUid === uid) || (shop && r.shopId === shop));
  }
  return all;
}

async function updateBugReportStatus(reportId, status, adminNote = ''){
  const updateObj = {
    status,
    adminNote: adminNote || '',
    updatedAt: new Date().toISOString()
  };
  if(status === 'fixed'){
    updateObj.fixedAt = new Date().toISOString();
  }

  // Update local
  const localList = getLocalBugReports();
  const idx = localList.findIndex(r => r.id === reportId);
  if(idx !== -1){
    Object.assign(localList[idx], updateObj);
    saveLocalBugReports(localList);
  }

  // Update cloud
  try {
    if(!_fbReady) await initFirebase();
    if(_fbReady && _fbDb && !_fbPermissionDenied){
      await fbUpdateDirect('bugReports', reportId, updateObj);
    }
  } catch(e){
    console.warn('Error updating bug report in cloud:', e);
  }

  if(typeof window.refreshBugBadge === 'function') window.refreshBugBadge();
  return true;
}

async function deleteBugReport(reportId){
  // Remove local
  let localList = getLocalBugReports();
  localList = localList.filter(r => r.id !== reportId);
  saveLocalBugReports(localList);

  // Remove cloud
  try {
    if(!_fbReady) await initFirebase();
    if(_fbReady && _fbDb && !_fbPermissionDenied){
      await fbDeleteDirect('bugReports', reportId);
    }
  } catch(e){
    console.warn('Error deleting bug report in cloud:', e);
  }

  if(typeof window.refreshBugBadge === 'function') window.refreshBugBadge();
  return true;
}

async function clearAllFixedBugReports(filterShopId = null){
  const all = await getBugReports(filterShopId);
  const fixed = all.filter(r => r.status === 'fixed');
  let deletedCount = 0;
  for(const r of fixed){
    await deleteBugReport(r.id);
    deletedCount++;
  }
  return deletedCount;
}

async function getPendingBugReportsCount(){
  const reports = await getBugReports();
  return reports.filter(r => r.status === 'pending').length;
}

window.currentShopId = currentShopId;
window.shopQuery = shopQuery;
window.shopAdd = shopAdd;
window.shopUpdate = shopUpdate;
window.migrateOrphanDocumentsToShop = migrateOrphanDocumentsToShop;

window.fbGetDirect = fbGetDirect;
window.fbAddDirect = fbAddDirect;
window.fbSetDirect = fbSetDirect;
window.fbUpdateDirect = fbUpdateDirect;
window.fbDeleteDirect = fbDeleteDirect;
window.fbSignIn = fbSignIn;
window.fbSignOut = fbSignOut;
window.fbCreateUser = fbCreateUser;
window.createUserWithoutLogout = createUserWithoutLogout;
window.deleteAuthUser = deleteAuthUser;
window.deleteUserCompletely = deleteUserCompletely;
window.ensureFirebaseAuth = ensureFirebaseAuth;

window.BugService = {
  createBugReport,
  getBugReports,
  updateBugReportStatus,
  deleteBugReport,
  clearAllFixedBugReports,
  getPendingBugReportsCount,
  watchBugReports: (cb) => fbWatch('bugReports', cb)
};

window.FB = {
  COL,
  initFirebase,
  ensureFirebaseAuth,
  fbGetAll,
  fbGet,
  fbGetDirect,
  fbAdd,
  fbSet,
  fbUpdate,
  fbDelete,
  fbAddDirect,
  fbSetDirect,
  fbUpdateDirect,
  fbDeleteDirect,
  fbWatch,
  isPermissionDenied,
  resetPermissionDenied: () => { _fbPermissionDenied = false; },
  currentShopId,
  shopQuery,
  shopAdd,
  shopUpdate,
  getAuth: () => _fbAuth,
  getAuthModule: () => _fbModules?.authMod,
  auth: () => _fbAuth,
  signIn: fbSignIn,
  signOut: fbSignOut,
  updatePassword: fbUpdateUserPassword,
  upsertLoginIndex,
  resolveLoginEmail,
  findUserDocByAuthUid,
  createUser: createUserWithoutLogout,
  createUserWithoutLogout: createUserWithoutLogout,
  deleteAuthUser: deleteAuthUser,
  deleteUserCompletely: deleteUserCompletely,
  executeSaleTransaction,
  executeSaleOffline,
  BugService: window.BugService,
  _getModules: () => _fbModules,
  _getDb: () => _fbDb
};

window.executeSaleTransaction = executeSaleTransaction;
