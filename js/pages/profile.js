/* =========================================================
   js/pages/profile.js - User Profile, Change Password & Staff Control
   ========================================================= */

window._staffSearch = window._staffSearch || '';
window._staffRoleFilter = window._staffRoleFilter || 'all';
window._staffStatusFilter = window._staffStatusFilter || 'all';

/* =========================================================
   METRIC COMPUTATIONS
   ========================================================= */
function userDaysWorked(userId, userName){
  const db = window.DB || {};
  const shifts = (db.shifts || []).filter(s => s.cashierId === userId || s.cashierName === userName);
  const dates = new Set(shifts.map(s => (s.openedAt || '').slice(0, 10)).filter(Boolean));
  (db.sales || []).filter(s => s.cashier === userName || s.cashierId === userId).forEach(s => {
    if(s.date) dates.add(s.date.slice(0, 10));
  });
  return dates.size;
}

function userHoursWorked(userId, userName){
  const db = window.DB || {};
  const shifts = (db.shifts || []).filter(s => s.cashierId === userId || s.cashierName === userName);
  let totalMs = 0;
  for(const s of shifts){
    if(s.openedAt){
      const start = new Date(s.openedAt).getTime();
      const end = s.closedAt ? new Date(s.closedAt).getTime() : Date.now();
      totalMs += Math.max(0, end - start);
    }
  }
  const totalHours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  return { totalHours, mins, text: `${totalHours}h ${mins}m` };
}

function userSalesStats(userId, userName){
  const db = window.DB || {};
  const sales = (db.sales || []).filter(s => s.cashier === userName || s.cashierId === userId);
  const count = sales.length;
  const total = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const avg = count > 0 ? (total / count) : 0;
  return { count, total, avg };
}

function userPerformanceScore(userId, userName){
  const db = window.DB || {};
  const shifts = (db.shifts || []).filter(s => s.cashierId === userId || s.cashierName === userName);
  const totalVar = shifts.reduce((a, s) => a + Math.abs(Number(s.variance || 0)), 0);
  const sales = (db.sales || []).filter(s => s.cashier === userName || s.cashierId === userId);
  const totalSales = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  if(totalSales <= 0) return 100;
  const score = Math.max(0, Math.min(100, Math.round(100 - (totalVar / totalSales * 100))));
  return score;
}

/* =========================================================
   MAIN VIEW: pgProfile
   ========================================================= */
function pgProfile(){
  const u = state.user;
  if(!u){
    return `<div class="card"><div class="empty">කරුණාකර ප්‍රථමයෙන් පිවිසෙන්න</div></div>`;
  }

  const db = window.DB || {};
  const userShifts = (db.shifts || [])
    .filter(s => s.cashierId === u.id || s.cashierName === u.name)
    .slice()
    .reverse();

  const daysWorked = userDaysWorked(u.id, u.name);
  const hoursWorked = userHoursWorked(u.id, u.name);
  const salesStats = userSalesStats(u.id, u.name);
  const perfScore = userPerformanceScore(u.id, u.name);

  const isAdminOrSuper = u.role === 'admin' || u.role === 'superadmin';

  return `
  <div class="profile-wrap profile-page">

    <!-- 1. Hero Profile Card -->
    <div class="profile-hero">
      <div class="profile-hero-left">
        <div class="profile-avatar">${esc(u.name.charAt(0).toUpperCase())}</div>
        <div class="profile-meta">
          <h2>
            ${esc(u.name)}
            <span class="badge ${u.role}">${ROLE_EN[u.role] || u.role}</span>
          </h2>
          <div class="profile-sub">
            <span>👤 @${esc(u.username)}</span>
            <span>📧 ${esc(u.email || (u.username + '@autoparts.lk'))}</span>
            <span>📱 ${esc(u.phone || '077-1234567')}</span>
            <span>🕐 Joined: ${esc(u.joined || '2026-01-15')}</span>
          </div>
        </div>
      </div>
      <div class="profile-hero-actions">
        <button class="btn btn-sm" onclick="openEditProfileModal()">✏️ විස්තර සංස්කරණය (Edit)</button>
        <button class="btn btn-sm btn-primary" onclick="openChangePasswordModal()">🔑 මුරපදය වෙනස් කරන්න (Change Password)</button>
      </div>
    </div>

    <!-- 2. Work Summary Metrics -->
    <div>
      <div class="profile-section-title">
        <span>📊 ඔබේ වැඩ සාරාංශය (Your Work Summary)</span>
      </div>
      <div class="profile-stats-grid">
        <div class="profile-stat-box">
          <div class="ps-ico">📅</div>
          <div class="ps-val">${daysWorked}</div>
          <div class="ps-lbl-si">දින ${daysWorked}</div>
          <div class="ps-lbl-en">Days Worked</div>
        </div>
        <div class="profile-stat-box">
          <div class="ps-ico">🕐</div>
          <div class="ps-val">${hoursWorked.totalHours}h</div>
          <div class="ps-lbl-si">පැය ${hoursWorked.totalHours}</div>
          <div class="ps-lbl-en">Hours Worked</div>
        </div>
        <div class="profile-stat-box">
          <div class="ps-ico">🧾</div>
          <div class="ps-val">${salesStats.count}</div>
          <div class="ps-lbl-si">බිල් ${salesStats.count}</div>
          <div class="ps-lbl-en">Bills Issued</div>
        </div>
        <div class="profile-stat-box">
          <div class="ps-ico">💰</div>
          <div class="ps-val">${money(salesStats.total)}</div>
          <div class="ps-lbl-si">මුළු විකුණුම්</div>
          <div class="ps-lbl-en">Total Sales</div>
        </div>
        <div class="profile-stat-box">
          <div class="ps-ico">📊</div>
          <div class="ps-val">${money(salesStats.avg)}</div>
          <div class="ps-lbl-si">බිලක සාමාන්‍යය</div>
          <div class="ps-lbl-en">Avg Per Bill</div>
        </div>
        <div class="profile-stat-box">
          <div class="ps-ico">⭐</div>
          <div class="ps-val" style="color:var(--green)">${perfScore}%</div>
          <div class="ps-lbl-si">කාර්යසාධනය</div>
          <div class="ps-lbl-en">Performance</div>
        </div>
      </div>
    </div>

    <!-- 3. Recent Shifts Table -->
    <div class="card">
      <div class="card-h">
        <h3>📋 අවසන් Shift (Recent Shifts)<small>Your shift logs & variance tracking</small></h3>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Shift ID</th>
              <th>දිනය / Date</th>
              <th>කාලය / Duration</th>
              <th style="text-align:right">ආරම්භක මුදල / Float</th>
              <th style="text-align:right">විකුණුම් / Sales</th>
              <th style="text-align:center">වෙනස / Variance</th>
              <th style="text-align:center">තත්ත්වය / Status</th>
            </tr>
          </thead>
          <tbody>
            ${userShifts.length ? userShifts.slice(0, 6).map(s => {
              const dur = Shift.duration(s);
              const sm = Shift.summary(s.id);
              const v = s.variance;
              let varHtml = '<span style="color:var(--muted)">—</span>';
              if(v != null){
                if(Math.abs(v) < 0.01) varHtml = '<b style="color:var(--green)">+0 (Balanced)</b>';
                else if(v > 0) varHtml = `<b style="color:#fcd34d">+ ${money(v)}</b>`;
                else varHtml = `<b style="color:var(--red)">- ${money(Math.abs(v))}</b>`;
              }
              return `
              <tr>
                <td><b>${esc(s.id)}</b></td>
                <td><small>${new Date(s.openedAt).toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric'})}</small></td>
                <td><small>${dur.text}</small></td>
                <td style="text-align:right">${money(s.openingFloat)}</td>
                <td style="text-align:right;font-weight:700;color:var(--primary)">${money(sm ? sm.totalSales : 0)}</td>
                <td style="text-align:center">${varHtml}</td>
                <td style="text-align:center"><span class="pill ${s.status==='open'?'warn':'ok'}">${s.status==='open'?'ක්‍රියාකාරී (Open)':'අවසන් (Closed)'}</span></td>
              </tr>`;
            }).join('') : `<tr><td colspan="7" class="empty">කිසිදු Shift එකක් හමු නොවීය (No shifts recorded)</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <!-- 4. Staff Control Center (Staff Permission Required) -->
    ${hasPermission('staff') ? renderStaffControlSection() : ''}

  </div>`;
}

/* =========================================================
   STAFF CONTROL CENTER (Admin / Superadmin only)
   ========================================================= */
function renderStaffControlSection(){
  const db = window.DB || {};
  const q = (window._staffSearch || '').toLowerCase().trim();
  const roleF = window._staffRoleFilter || 'all';
  const statusF = window._staffStatusFilter || 'all';

  const isSuper = state.user.role === 'superadmin';
  const isAdmin = state.user.role === 'admin';

  const shopObj = (db.shops || []).find(s => s.id === state.user.shopId);
  const shopTitleSuffix = isAdmin ? (shopObj ? ` — ${esc(shopObj.name)}` : '') : '';

  const users = (db.users || []).filter(u => {
    if(u.deleted) return false;
    // CRITICAL: Admin only sees Cashiers from their OWN shop
    if(isAdmin){
      if(u.shopId !== state.user.shopId || u.role !== 'cashier') return false;
    }
    if(roleF !== 'all' && u.role !== roleF) return false;
    if(statusF === 'active' && (u.locked || !u.active)) return false;
    if(statusF === 'locked' && (!u.locked && u.active)) return false;
    if(q){
      const matchName = (u.name || '').toLowerCase().includes(q);
      const matchUser = (u.username || '').toLowerCase().includes(q);
      const matchPhone = (u.phone || '').toLowerCase().includes(q);
      return matchName || matchUser || matchPhone;
    }
    return true;
  });

  return `
  <div class="staff-ctrl-card">
    <div class="card-h">
      <div>
        <h3>👥 කාර්ය මණ්ඩල පාලනය · Staff Control Center${shopTitleSuffix}</h3>
        <small style="color:var(--muted)">
          ${isAdmin ? `ඔබගේ සාප්පුවේ කැෂියර්වරුන් කළමනාකරණය (${users.length} කැෂියර්වරු)` : `පද්ධතියේ සියලු කාර්ය මණ්ඩලය කළමනාකරණය (${users.length} පරිශීලකයන්)`}
        </small>
      </div>
      <div>
        <button class="btn btn-primary btn-sm" onclick="${isAdmin ? 'openAddCashierModal()' : 'openAddUserModal()'}">
          ➕ නව කැෂියර් එකතු කරන්න
        </button>
      </div>
    </div>

    <div class="staff-toolbar">
      <div class="staff-filters">
        <input id="staffSearchInp" placeholder="🔍 නම / Username සොයන්න..."
               value="${esc(window._staffSearch)}"
               oninput="window._staffSearch=this.value;render()">
        ${isSuper ? `
        <select onchange="window._staffRoleFilter=this.value;render()">
          <option value="all" ${roleF==='all'?'selected':''}>සියලු භූමිකාවන් (All Roles)</option>
          <option value="cashier" ${roleF==='cashier'?'selected':''}>කැෂියර් (Cashier)</option>
          <option value="admin" ${roleF==='admin'?'selected':''}>පරිපාලක (Admin)</option>
          <option value="superadmin" ${roleF==='superadmin'?'selected':''}>සුපිරි පරිපාලක (Super Admin)</option>
        </select>` : ''}
        <select onchange="window._staffStatusFilter=this.value;render()">
          <option value="all" ${statusF==='all'?'selected':''}>සියලු තත්ත්ව (All Status)</option>
          <option value="active" ${statusF==='active'?'selected':''}>🟢 සක්‍රීය (Active)</option>
          <option value="locked" ${statusF==='locked'?'selected':''}>🔴 අගුළු දැමූ (Locked)</option>
        </select>
      </div>
    </div>

    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th>පරිශීලක / User</th>
            <th>Username</th>
            <th>භූමිකාව / Role</th>
            <th>දුරකථන / Phone</th>
            <th>තත්ත්වය / Status</th>
            <th style="text-align:right">ක්‍රියා / Actions</th>
          </tr>
        </thead>
        <tbody>
          ${users.length ? users.map(u => {
            const isSelf = u.id === state.user.id;
            const isLocked = Boolean(u.locked || !u.active);
            return `
            <tr>
              <td>
                <div class="staff-user-cell">
                  <div class="staff-avatar-sm">${esc(u.name.charAt(0).toUpperCase())}</div>
                  <div>
                    <b>${esc(u.name)}</b>
                    ${isSelf ? '<span style="color:var(--primary);font-size:11px;margin-left:4px">(ඔබ)</span>' : ''}
                    <div style="font-size:11px;color:var(--muted)">${esc(u.email || u.username+'@autoparts.lk')}</div>
                    ${u.authEmail && u.authEmail !== u.email ? `<div style="font-size:10.5px;color:#38bdf8">Auth: ${esc(u.authEmail)}</div>` : ''}
                  </div>
                </div>
              </td>
              <td><code>${esc(u.username)}</code></td>
              <td><span class="badge ${u.role}">${ROLE_EN[u.role] || u.role}</span></td>
              <td><small>${esc(u.phone || '—')}</small></td>
              <td>
                <span class="pill ${isLocked ? 'bad' : 'ok'}" title="${isLocked ? esc(u.lockMessage || 'ගිණුම අගුළු දමා ඇත') : 'Active'}">
                  ${isLocked ? '🔴 අගුළු දැමූ (Locked)' : '🟢 සක්‍රීය (Active)'}
                </span>
              </td>
              <td style="text-align:right">
                <div class="staff-actions" style="justify-content:flex-end">
                  <button class="btn btn-sm" onclick="openUserActionsMenu('${u.authUid || u.id}')" title="ක්‍රියා (Actions)" style="font-weight:700;font-size:16px;padding:3px 10px;line-height:1">⋯</button>
                </div>
              </td>
            </tr>`;
          }).join('') : `
            <tr><td colspan="6" class="empty">කිසිදු පරිශීලකයෙකු හමු නොවීය</td></tr>
          `}
        </tbody>
      </table>
    </div>
  </div>`;
}

/* =========================================================
   CHANGE PASSWORD MODAL (CASHIER & ADMIN)
   ========================================================= */
function openChangePasswordModal(){
  openModal('🔑 මුරපදය වෙනස් කරන්න', 'Change Password',
  `<div style="display:flex;flex-direction:column;gap:13px;padding:4px 0">
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">වත්මන් මුරපදය / Current Password *</label>
       <div class="pwd-input-wrap" style="margin-top:4px">
         <input id="pwdCurrent" type="password" placeholder="වත්මන් මුරපදය" autofocus>
         <button type="button" class="pwd-toggle-btn" onclick="togglePwdVis('pwdCurrent')">👁️</button>
       </div>
     </div>

     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">නව මුරපදය / New Password *</label>
       <div class="pwd-input-wrap" style="margin-top:4px">
         <input id="pwdNew" type="password" placeholder="නව මුරපදය (අවම අක්ෂර 6)" oninput="checkPwdStrength(this.value)">
         <button type="button" class="pwd-toggle-btn" onclick="togglePwdVis('pwdNew')">👁️</button>
       </div>
     </div>

     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">නව මුරපදය තහවුරු කරන්න / Confirm New Password *</label>
       <div class="pwd-input-wrap" style="margin-top:4px">
         <input id="pwdConfirm" type="password" placeholder="නව මුරපදය නැවත ඇතුළත් කරන්න">
         <button type="button" class="pwd-toggle-btn" onclick="togglePwdVis('pwdConfirm')">👁️</button>
       </div>
     </div>

     <div class="pwd-strength-container">
       <div style="display:flex;justify-content:space-between;font-size:11.5px">
         <span style="color:var(--muted)">── බලය (Strength) ──</span>
         <b id="pwdStrengthLbl" style="color:#ef4444">දුර්වලයි (Weak)</b>
       </div>
       <div class="pwd-strength-bar">
         <div id="pwdStrengthFill" class="pwd-strength-fill weak"></div>
       </div>
       <ul class="pwd-rules" style="padding-left:0">
         <li id="ruleMinLen" class="invalid"><span>✓</span> අවම 6 අක්ෂර (Min 6 characters)</li>
         <li id="ruleHasDigit" class="invalid"><span>✓</span> ඉලක්කමක් 1ක් (At least 1 digit)</li>
       </ul>
     </div>
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-primary" onclick="submitChangePassword()">🔑 වෙනස් කරන්න (Update)</button>`,
  false);
}

function togglePwdVis(id){
  const inp = $(`#${id}`);
  if(!inp) return;
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

function checkPwdStrength(val){
  const fill = $('#pwdStrengthFill');
  const lbl = $('#pwdStrengthLbl');
  const ruleLen = $('#ruleMinLen');
  const ruleDigit = $('#ruleHasDigit');

  const hasLen = (val || '').length >= 6;
  const hasDigit = /\d/.test(val || '');
  const hasSpecial = /[^A-Za-z0-9]/.test(val || '');

  if(ruleLen) ruleLen.className = hasLen ? 'valid' : 'invalid';
  if(ruleDigit) ruleDigit.className = hasDigit ? 'valid' : 'invalid';

  if(!fill || !lbl) return;

  if(!val || val.length < 6){
    fill.className = 'pwd-strength-fill weak';
    lbl.style.color = '#ef4444';
    lbl.textContent = 'දුර්වලයි (Weak)';
  } else if(hasLen && hasDigit && hasSpecial){
    fill.className = 'pwd-strength-fill strong';
    lbl.style.color = '#10b981';
    lbl.textContent = 'ඉතා හොඳයි (Strong)';
  } else if(hasLen && hasDigit){
    fill.className = 'pwd-strength-fill good';
    lbl.style.color = '#f59e0b';
    lbl.textContent = 'හොඳයි (Good)';
  } else {
    fill.className = 'pwd-strength-fill weak';
    lbl.style.color = '#ef4444';
    lbl.textContent = 'දුර්වලයි (Weak)';
  }
}

async function submitChangePassword(){
  const curr = $('#pwdCurrent')?.value || '';
  const newP = $('#pwdNew')?.value || '';
  const conf = $('#pwdConfirm')?.value || '';

  if(!curr){ toast('කරුණාකර වත්මන් මුරපදය ඇතුළත් කරන්න', 'err'); return; }

  // Verify current password with Security.verifyPassword
  const ok = window.Security 
    ? await window.Security.verifyPassword(curr, state.user.password)
    : (curr === state.user.password);

  if(!ok){
    toast('❌ වත්මන් මුරපදය වැරදියි (Current password incorrect)', 'err');
    return;
  }
  if(newP.length < 6){
    toast('නව මුරපදය අවම වශයෙන් අක්ෂර 6ක් විය යුතුය (Min 6 chars)', 'err');
    return;
  }
  if(!/\d/.test(newP)){
    toast('නව මුරපදයේ අවම වශයෙන් එක් ඉලක්කමක්වත් අඩංගු විය යුතුය (Must contain a digit)', 'err');
    return;
  }
  if(newP !== conf){
    toast('❌ තහවුරු කළ මුරපදය නොගැලපේ (Passwords do not match)', 'err');
    return;
  }

  // Sync Firebase Auth password first when online so Auth & bcrypt stay aligned
  const isOnline = typeof navigator === 'undefined' || navigator.onLine;
  if(isOnline && window.FB && typeof window.FB.updatePassword === 'function'){
    try {
      await window.FB.updatePassword(newP);
    } catch(fbPassErr){
      const auth = window.FB.getAuth ? window.FB.getAuth() : null;
      const em = auth?.currentUser?.email || sessionStorage.getItem('pos.authEmail') || localStorage.getItem('pos.authEmail') || state.user?.authEmail || state.user?.email;
      if(em && typeof window.FB.signIn === 'function'){
        try {
          await window.FB.signIn(em, curr);
          await window.FB.updatePassword(newP);
        } catch(retryErr){
          toast('❌ Firebase මුරපදය යාවත්කාලීන කිරීම අසාර්ථක විය: ' + (retryErr.message || 'Error'), 'err');
          return;
        }
      } else {
        toast('❌ Firebase මුරපදය යාවත්කාලීන කිරීම අසාර්ථක විය: ' + (fbPassErr.message || 'Error'), 'err');
        return;
      }
    }
  }

  // Hash new password using bcrypt
  const hashed = window.Security ? await window.Security.hashPassword(newP) : newP;
  try {
    sessionStorage.setItem('pos.unlockPasswordHash', hashed);
    localStorage.setItem('pos.unlockPasswordHash', hashed);
  } catch(_){}

  const db = window.DB || {};
  const user = (db.users || []).find(u => u.id === state.user.id || u.authUid === state.user.authUid);
  if(user){
    user.password = hashed;
    const uid = user.authUid || user.id;
    if(window.FB && window.FB.fbUpdate){
      await window.FB.fbUpdate(window.FB.COL.users, uid, { password: hashed });
    }
    if(typeof saveDB === 'function') saveDB();
  }
  state.user.password = hashed;

  closeModal();
  toast('✅ මුරපදය සාර්ථකව වෙනස් විය! කරුණාකර නැවත පිවිසෙන්න.', 'ok');

  /* Force logout after 2 sec */
  setTimeout(() => {
    if(typeof doLogout === 'function') doLogout();
  }, 2000);
}

/* =========================================================
   EDIT PROFILE MODAL
   ========================================================= */
function openEditProfileModal(){
  const u = state.user;
  openModal('✏️ විස්තර සංස්කරණය', 'Edit Profile Details',
  `<div style="display:flex;flex-direction:column;gap:12px">
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">නම / Name *</label>
       <input id="epName" value="${esc(u.name)}" style="margin-top:4px">
     </div>
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">දුරකථන / Phone</label>
       <input id="epPhone" value="${esc(u.phone || '')}" placeholder="077-XXXXXXX" style="margin-top:4px">
     </div>
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">Email</label>
       <input id="epEmail" type="email" value="${esc(u.email || '')}" placeholder="name@shop.com" style="margin-top:4px">
     </div>
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-primary" onclick="saveEditProfile()">💾 සුරකින්න (Save)</button>`,
  false);
}

async function saveEditProfile(){
  const name = $('#epName')?.value.trim();
  const phone = $('#epPhone')?.value.trim();
  const email = $('#epEmail')?.value.trim();

  if(!name){ toast('කරුණාකර නම ඇතුළත් කරන්න', 'err'); return; }

  const db = window.DB || {};
  const user = (db.users || []).find(u => u.id === state.user.id || u.authUid === state.user.authUid);
  if(user){
    user.name = name;
    user.phone = phone;
    user.email = email;
    const uid = user.authUid || user.id;
    if(window.FB && window.FB.fbUpdate){
      await window.FB.fbUpdate(window.FB.COL.users, uid, { name, phone, email });
    }
    if(typeof saveDB === 'function') saveDB();
  }
  state.user.name = name;
  state.user.phone = phone;
  state.user.email = email;

  const uName = $('#uName');
  if(uName) uName.textContent = name;
  const uAvatar = $('#uAvatar');
  if(uAvatar) uAvatar.textContent = name.charAt(0);

  closeModal();
  toast('පැතිකඩ විස්තර යාවත්කාලීන විය ✅');
  render();
}

/* =========================================================
   PERMISSION EDITOR HELPER FUNCTIONS (STAFF CONTROL)
   ========================================================= */
function renderPermEditorHtml(selectedPerms = [], isSelf = false){
  const groups = window.PERMISSION_GROUPS || [];
  const perms = window.PERMISSIONS || [];
  const currentUser = window.state?.user || {};
  const isSuper = currentUser.role === 'superadmin';
  const myPerms = isSuper 
    ? perms.map(p => p.id) 
    : (currentUser.permissions || (typeof getDefaultPermissionsForRole === 'function' ? getDefaultPermissionsForRole(currentUser.role) : []));

  const activeCount = selectedPerms.length;
  const totalCount = perms.length;

  return `
  <div class="perm-section">
    <div class="perm-header">
      <div class="perm-header-title">
        <span>🔐 අවසර කළමනාකරණය · Permissions</span>
        <span class="perm-count-badge" id="permCountBadge">${activeCount} of ${totalCount} permissions</span>
      </div>
      ${!isSuper ? `
        <div style="font-size:11.5px;color:#93c5fd;margin-top:4px;background:rgba(59,130,246,0.1);padding:5px 8px;border-radius:6px;border:1px solid rgba(59,130,246,0.25)">
          🛡️ <b>පරිපාලක සීමාව:</b> ඔබට පැවරී ඇති අවසරයන් පමණක් අනෙක් සේවකයින්ට ලබාදිය හැක (Only your assigned permissions can be granted).
        </div>` : ''}
    </div>

    ${isSelf ? `
      <div style="color:#fcd34d;font-size:11.5px;background:rgba(245,158,11,0.12);padding:7px 10px;border-radius:6px;border:1px solid rgba(245,158,11,0.3)">
        ⚠️ ඔබේම ගිණුමේ අවසර වෙනස් කළ නොහැක (You cannot edit your own permissions)
      </div>
    ` : `
      <div class="perm-presets-bar">
        <span class="perm-preset-lbl">Presets:</span>
        <button type="button" class="perm-preset-btn" onclick="applyPermPreset('cashier')">💵 Cashier</button>
        ${isSuper ? `
          <button type="button" class="perm-preset-btn" onclick="applyPermPreset('supervisor')">🛡️ Supervisor</button>
          <button type="button" class="perm-preset-btn" onclick="applyPermPreset('inventory_mgr')">📦 Inventory</button>
          <button type="button" class="perm-preset-btn" onclick="applyPermPreset('sales_mgr')">📈 Sales Mgr</button>
          <button type="button" class="perm-preset-btn" onclick="applyPermPreset('full')">⚡ Full Access</button>
        ` : ''}
        <div class="perm-quick-actions">
          <button type="button" class="perm-quick-btn" onclick="toggleAllPerms(true)">සියල්ල (All)</button>
          <button type="button" class="perm-quick-btn" onclick="toggleAllPerms(false)">කිසිවක් නැත (None)</button>
        </div>
      </div>
    `}

    <div class="perm-groups-wrap">
      ${groups.map(g => {
        const groupPerms = perms.filter(p => p.group === g.id);
        if(!groupPerms.length) return '';
        return `
          <div class="perm-group-card">
            <div class="perm-group-title">
              <span>${g.icon} ${esc(g.si)}</span>
              <small>· ${esc(g.name)}</small>
            </div>
            <div class="perm-grid">
              ${groupPerms.map(p => {
                const canGrant = isSuper || myPerms.includes(p.id);
                const checked = (selectedPerms.includes(p.id) && canGrant) ? 'checked' : '';
                const disabled = (isSelf || !canGrant) ? 'disabled' : '';
                return `
                  <label class="perm-item ${!canGrant ? 'perm-item-disabled' : ''}" style="${!canGrant ? 'opacity:0.55;cursor:not-allowed;background:rgba(239,68,68,0.04);border-color:rgba(239,68,68,0.15)' : ''}">
                    <input type="checkbox" name="userPerm" value="${esc(p.id)}" ${checked} ${disabled} onchange="updatePermCountBadge()">
                    <div class="perm-item-content">
                      <div class="perm-item-label" style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                        <span>${esc(p.si)} <small>(${esc(p.name)})</small></span>
                        ${!canGrant ? '<span style="font-size:9.5px;color:#f87171;font-weight:700">🔒 අවසර නැත</span>' : ''}
                      </div>
                      <div class="perm-item-desc">${esc(p.desc)}</div>
                    </div>
                  </label>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  </div>`;
}

function applyPermPreset(presetKey){
  const preset = (window.PERMISSION_PRESETS || {})[presetKey];
  if(!preset) return;
  const currentUser = window.state?.user || {};
  const isSuper = currentUser.role === 'superadmin';
  const myPerms = isSuper 
    ? null 
    : (currentUser.permissions || (typeof getDefaultPermissionsForRole === 'function' ? getDefaultPermissionsForRole(currentUser.role) : []));

  const boxes = document.querySelectorAll('input[name="userPerm"]');
  boxes.forEach(cb => {
    if(!cb.disabled){
      const permVal = cb.value;
      const canGrant = isSuper || (myPerms && myPerms.includes(permVal));
      cb.checked = canGrant && preset.perms.includes(permVal);
    }
  });
  updatePermCountBadge();
}

function toggleAllPerms(check){
  const currentUser = window.state?.user || {};
  const isSuper = currentUser.role === 'superadmin';
  const myPerms = isSuper 
    ? null 
    : (currentUser.permissions || (typeof getDefaultPermissionsForRole === 'function' ? getDefaultPermissionsForRole(currentUser.role) : []));

  const boxes = document.querySelectorAll('input[name="userPerm"]');
  boxes.forEach(cb => {
    if(!cb.disabled){
      const permVal = cb.value;
      const canGrant = isSuper || (myPerms && myPerms.includes(permVal));
      cb.checked = check && canGrant;
    }
  });
  updatePermCountBadge();
}

function updatePermCountBadge(){
  const boxes = document.querySelectorAll('input[name="userPerm"]');
  const checked = Array.from(boxes).filter(cb => cb.checked).length;
  const badge = document.getElementById('permCountBadge');
  if(badge){
    badge.textContent = `${checked} of ${boxes.length} permissions`;
  }
}

function getSelectedPermsFromModal(){
  const boxes = document.querySelectorAll('input[name="userPerm"]:checked');
  return Array.from(boxes).map(cb => cb.value);
}

function onRoleChangeAddUser(role){
  if(role === 'cashier'){
    applyPermPreset('cashier');
  } else if(role === 'admin'){
    applyPermPreset('full');
  } else if(role === 'superadmin'){
    toggleAllPerms(true);
  }
}

/* =========================================================
   ADD CASHIER / USER MODAL (STAFF CONTROL)
   ========================================================= */
function openAddCashierModal(){
  const db = window.DB || {};
  const shopObj = (db.shops || []).find(s => s.id === state.user.shopId);
  const shopName = shopObj ? shopObj.name : 'Current Shop';

  const defaultPerms = (window.PERMISSION_PRESETS && window.PERMISSION_PRESETS.cashier)
    ? window.PERMISSION_PRESETS.cashier.perms
    : ['billing', 'dashboard', 'customers', 'lowstock', 'profile'];
  const permHtml = renderPermEditorHtml(defaultPerms, false);

  openModal(
    '➕ නව කැෂියර් එකතු කරන්න',
    `Add Cashier to ${shopName}`,
    `<div style="display:flex;flex-direction:column;gap:12px">
      <div>
        <label style="font-size:12px;color:var(--muted);font-weight:600">නම / Name *</label>
        <input id="nuName" placeholder="උදා: සුනිල් පෙරේරා" style="margin-top:4px">
      </div>
      <div class="grid2">
        <div>
          <label style="font-size:12px;color:var(--muted);font-weight:600">පරිශීලක නාමය / Username *</label>
          <input id="nuUser" placeholder="sunil" style="margin-top:4px">
        </div>
        <div>
          <label style="font-size:12px;color:var(--muted);font-weight:600">මුරපදය / Password *</label>
          <input id="nuPass" type="password" placeholder="මුරපදය (අවම අකුරු 6)" style="margin-top:4px">
        </div>
      </div>
      <div class="grid2">
        <div>
          <label style="font-size:12px;color:var(--muted);font-weight:600">දුරකථන / Phone</label>
          <input id="nuPhone" placeholder="077-XXXXXXX" style="margin-top:4px">
        </div>
        <div>
          <label style="font-size:12px;color:var(--muted);font-weight:600">Email</label>
          <input id="nuEmail" placeholder="user@shop.com" style="margin-top:4px">
        </div>
      </div>
      <div style="background:#0f172a;padding:10px 12px;border-radius:6px;border:1px solid var(--line);font-size:12px;color:var(--muted)">
        ශාඛාව: <b>${esc(shopName)}</b> · භූමිකාව: <span class="badge cashier">Cashier</span>
      </div>
      ${permHtml}
    </div>`,
    `<button class="btn" onclick="closeModal()">අවලංගු</button>
     <button class="btn btn-primary" id="saveNewCashierBtn" onclick="saveNewCashier()">✅ සුරකින්න (Save)</button>`,
    true
  );
  setTimeout(updatePermCountBadge, 50);
}

async function submitNewStaffUser(opts){
  if(window._isSavingStaffUser) return;

  const name = $('#nuName')?.value.trim();
  const rawUsername = $('#nuUser')?.value.trim().toLowerCase() || '';
  const username = rawUsername.replace(/\s+/g, '');
  const password = $('#nuPass')?.value.trim();
  const phone = $('#nuPhone')?.value.trim();
  const inputEmail = ($('#nuEmail')?.value || '').trim().toLowerCase().replace(/\s+/g, '');
  const role = opts.forcedRole || $('#nuRole')?.value || 'cashier';
  const shopId = opts.forcedShopId !== undefined ? opts.forcedShopId : ($('#nuShop')?.value || (state.user ? state.user.shopId : null));

  if(!name || !username || !password){
    toast('කරුණාකර සියලු අනිවාර්ය ක්ෂේත්‍ර පුරවන්න (*)', 'err');
    return;
  }
  if(password.length < 6){
    toast('මුරපදය සඳහා අවම වශයෙන් අකුරු/ඉලක්කම් 6ක් අවශ්‍යයි (Minimum 6 characters)', 'warn');
    return;
  }

  const email = (inputEmail && inputEmail.includes('@')) ? inputEmail : `${username}@autoparts.local`;
  const db = window.DB || {};
  if((db.users || []).some(u => !u.deleted && u.username && u.username.toLowerCase() === username)){
    toast('මෙම පරිශීලක නාමය දැනටමත් භාවිතා කර ඇත (Username already exists)', 'warn');
    return;
  }
  if(inputEmail && (db.users || []).some(u => !u.deleted && u.email && u.email.toLowerCase() === inputEmail)){
    toast('මෙම Email ලිපිනය දැනටමත් වෙනත් ගිණුමක් සඳහා භාවිතා කර ඇත (Email already exists)', 'warn');
    return;
  }

  const selectedPerms = getSelectedPermsFromModal();
  const defaultPerms = (typeof getDefaultPermissionsForRole === 'function')
    ? getDefaultPermissionsForRole(role)
    : ['billing', 'dashboard', 'customers', 'lowstock', 'profile'];
  let permissions = selectedPerms.length ? selectedPerms : defaultPerms;
  if(state.user?.role !== 'superadmin'){
    const myPerms = state.user?.permissions || (typeof getDefaultPermissionsForRole === 'function' ? getDefaultPermissionsForRole(state.user?.role) : []);
    permissions = permissions.filter(p => myPerms.includes(p));
  }

  const btn = document.getElementById(opts.saveBtnId);
  const origBtnText = btn ? btn.innerHTML : '';
  window._isSavingStaffUser = true;
  if(btn){
    btn.disabled = true;
    btn.innerHTML = '⏳ සුරකිමින්...';
  }

  try {
    const hashedPassword = window.Security ? await window.Security.hashPassword(password) : password;

    const userData = {
      name,
      username,
      password: hashedPassword,
      role,
      permissions,
      shopId,
      phone,
      email,
      joined: today(),
      deleted: false
    };

    if(window.FB && typeof window.FB.createUser === 'function'){
      const res = await window.FB.createUser(email, password, userData);
      if(!res.ok){
        const code = res.error?.code || '';
        const msg = res.error?.message || 'Error';
        if(code === 'auth/network-request-failed'){
          toast('❌ අන්තර්ජාල සම්බන්ධතාවය පරීක්ෂා කරන්න (Network request failed)', 'err');
        } else if(code === 'permission-denied' || msg.toLowerCase().includes('permission')){
          toast('❌ Firebase අවසර දෝෂයකි (Firestore permissions) — කරුණාකර නැවත පිවිස (Re-login) හෝ Firestore Rules යාවත්කාලීන කරන්න', 'err');
        } else {
          toast(`${opts.failPrefix}: ${msg}`, 'err');
        }
        return;
      }
    } else {
      const newUser = {
        id: uid('U'),
        ...userData,
        active: true,
        locked: false,
        createdAt: new Date().toISOString()
      };
      if(!db.users) db.users = [];
      db.users.push(newUser);
      const targetId = newUser.authUid || newUser.id;
      if(window.FB && window.FB.fbSet){
        await window.FB.fbSet(window.FB.COL.users, targetId, newUser);
      }
    }

    if(typeof saveDB === 'function') saveDB();

    closeModal();
    toast(opts.successMsg(name));
    render();
  } finally {
    window._isSavingStaffUser = false;
    if(btn){
      btn.disabled = false;
      btn.innerHTML = origBtnText;
    }
  }
}

async function saveNewCashier(){
  return submitNewStaffUser({
    forcedRole: 'cashier',
    forcedShopId: state.user?.shopId || 'SHOP-001',
    saveBtnId: 'saveNewCashierBtn',
    failPrefix: '❌ කැෂියර් ගිණුම සෑදීම අසාර්ථක විය',
    successMsg: name => `නව කැෂියර්වරයා (${name}) සාර්ථකව එකතු කළා ✅`
  });
}

function openAddUserModal(){
  if(state.user.role === 'admin'){
    return openAddCashierModal();
  }

  const isSuper = state.user.role === 'superadmin';
  const db = window.DB || {};
  const shops = db.shops || [];

  const defaultPerms = (window.PERMISSION_PRESETS && window.PERMISSION_PRESETS.cashier)
    ? window.PERMISSION_PRESETS.cashier.perms
    : ['billing', 'dashboard', 'customers', 'lowstock', 'profile'];
  const permHtml = renderPermEditorHtml(defaultPerms, false);

  openModal('➕ නව පරිශීලක එකතු කරන්න', 'Add Staff Member',
  `<div style="display:flex;flex-direction:column;gap:12px">
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">නම / Name *</label>
       <input id="nuName" placeholder="උදා: සුනිල් පෙරේරා" style="margin-top:4px">
     </div>
     <div class="grid2">
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">පරිශීලක නාමය / Username *</label>
         <input id="nuUser" placeholder="sunil" style="margin-top:4px">
       </div>
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">මුරපදය / Password *</label>
         <input id="nuPass" type="password" placeholder="මුරපදය (අවම අකුරු 6)" style="margin-top:4px">
       </div>
     </div>
     <div class="grid2">
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">දුරකථන / Phone</label>
         <input id="nuPhone" placeholder="077-XXXXXXX" style="margin-top:4px">
       </div>
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">Email</label>
         <input id="nuEmail" placeholder="user@shop.com" style="margin-top:4px">
       </div>
     </div>
     <div class="grid2">
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">භූමිකාව / Role *</label>
         <select id="nuRole" style="margin-top:4px" onchange="onRoleChangeAddUser(this.value)">
           <option value="cashier" selected>කැෂියර් (Cashier)</option>
           <option value="admin">පරිපාලක (Admin)</option>
           ${isSuper ? '<option value="superadmin">සුපිරි පරිපාලක (Super Admin)</option>' : ''}
         </select>
       </div>
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">සාප්පුව / Shop</label>
         <select id="nuShop" style="margin-top:4px">
           ${shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
         </select>
       </div>
     </div>
     ${permHtml}
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-primary" id="saveNewUserBtn" onclick="saveNewUser()">✅ සුරකින්න (Save)</button>`,
  true);
  setTimeout(updatePermCountBadge, 50);
}

async function saveNewUser(){
  return submitNewStaffUser({
    forcedRole: null,
    forcedShopId: undefined,
    saveBtnId: 'saveNewUserBtn',
    failPrefix: '❌ පරිශීලක ගිණුම සෑදීම අසාර්ථක විය',
    successMsg: name => `නව පරිශීලකයා (${name}) සාර්ථකව එකතු කළා ✅`
  });
}

/* =========================================================
   EDIT USER MODAL (STAFF CONTROL)
   ========================================================= */
function openEditUserModal(userId){
  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;

  const isSelf = u.id === state.user.id || (u.authUid && u.authUid === state.user.authUid);
  const isSuper = state.user.role === 'superadmin';
  const targetIsSuper = typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : (u.role === 'superadmin');
  const canEditRole = isSuper && !isSelf && !targetIsSuper;

  const userPerms = (u.permissions && Array.isArray(u.permissions))
    ? u.permissions
    : ((typeof getDefaultPermissionsForRole === 'function') ? getDefaultPermissionsForRole(u.role) : ['billing','dashboard','customers','lowstock','profile']);
  const permHtml = renderPermEditorHtml(userPerms, isSelf);

  openModal(`✏️ පරිශීලක සංස්කරණය — ${esc(u.name)}`, 'Edit Staff Member & Permissions',
  `<div style="display:flex;flex-direction:column;gap:12px">
     <div>
       <label style="font-size:12px;color:var(--muted);font-weight:600">නම / Name *</label>
       <input id="euName" value="${esc(u.name)}" style="margin-top:4px">
     </div>
     <div class="grid2">
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">Username *</label>
         <input id="euUser" value="${esc(u.username)}" style="margin-top:4px">
       </div>
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">භූමිකාව / Role</label>
         <select id="euRole" ${!canEditRole ? 'disabled title="භූමිකාව වෙනස් කිරීමට අවසර නැත"' : ''} style="margin-top:4px" onchange="if(!${isSelf}){ if(this.value==='admin') applyPermPreset('full'); else if(this.value==='cashier') applyPermPreset('cashier'); }">
           <option value="cashier" ${u.role==='cashier'?'selected':''}>කැෂියර් (Cashier)</option>
           <option value="admin" ${u.role==='admin'?'selected':''}>පරිපාලක (Admin)</option>
           ${isSuper ? `<option value="superadmin" ${u.role==='superadmin'?'selected':''}>සුපිරි පරිපාලක (Super Admin)</option>` : ''}
         </select>
       </div>
     </div>
     <div class="grid2">
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">දුරකථන / Phone</label>
         <input id="euPhone" value="${esc(u.phone || '')}" style="margin-top:4px">
       </div>
       <div>
         <label style="font-size:12px;color:var(--muted);font-weight:600">Email</label>
         <input id="euEmail" value="${esc(u.email || '')}" style="margin-top:4px">
       </div>
     </div>
     ${permHtml}
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-primary" onclick="saveEditedUser('${u.authUid || u.id}')">💾 සුරකින්න</button>`,
  true);
  setTimeout(updatePermCountBadge, 50);
}

async function saveEditedUser(userId){
  const name = $('#euName')?.value.trim();
  const username = $('#euUser')?.value.trim().toLowerCase();
  const phone = $('#euPhone')?.value.trim();
  const email = $('#euEmail')?.value.trim();
  const roleSelect = $('#euRole');

  if(!name || !username){ toast('කරුණාකර නම සහ username ඇතුළත් කරන්න', 'err'); return; }

  const db = window.DB || {};
  const duplicate = (db.users || []).find(u => u.id !== userId && !u.deleted && u.username.toLowerCase() === username);
  if(duplicate){
    toast('මෙම username දැනටමත් භාවිතා කර ඇත', 'warn');
    return;
  }

  const isSelf = userId === state.user.id || userId === state.user.authUid;
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(u){
    const targetIsSuper = typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : (u.role === 'superadmin');
    u.name = name;
    u.username = username;
    u.phone = phone;
    u.email = email;
    if(targetIsSuper){
      u.role = 'superadmin';
      u.active = true;
      u.locked = false;
      u.deleted = false;
    } else if(roleSelect && !roleSelect.disabled && state.user.role === 'superadmin'){
      u.role = roleSelect.value;
    }

    const updatePayload = {
      name: u.name,
      username: u.username,
      phone: u.phone,
      email: u.email,
      role: u.role
    };

    if(!isSelf){
      let newPerms = getSelectedPermsFromModal();
      if(state.user?.role !== 'superadmin'){
        const myPerms = state.user?.permissions || (typeof getDefaultPermissionsForRole === 'function' ? getDefaultPermissionsForRole(state.user?.role) : []);
        newPerms = newPerms.filter(p => myPerms.includes(p));
      }
      u.permissions = newPerms;
      updatePayload.permissions = newPerms;
    }

    const uid = u.authUid || u.id;
    if(window.FB && window.FB.fbUpdate){
      await window.FB.fbUpdate(window.FB.COL.users, uid, updatePayload);
    }
    if(typeof saveDB === 'function') saveDB();
  }

  if(isSelf){
    state.user.name = name;
    state.user.username = username;
  }

  closeModal();
  toast('පරිශීලක විස්තර සහ අවසර සුරැකිණි ✅');
  render();
}

/* =========================================================
   RESET PASSWORD & ACTIONS (STAFF CONTROL)
   ========================================================= */
function canResetPassword(targetUser){
  const me = state.user;
  if(!me || !targetUser) return false;
  
  // Super admin: anyone
  if(me.role === 'superadmin') return true;
  
  // Admin: own shop only, and cannot reset superadmin
  if(me.role === 'admin'){
    if(targetUser.role === 'superadmin') return false;
    if(targetUser.shopId && me.shopId && targetUser.shopId !== me.shopId) return false;
    return true;
  }
  
  // Cashier: only self
  if(me.role === 'cashier'){
    return targetUser.id === me.id;
  }
  
  return false;
}

function canEditUser(targetUser){
  const me = state.user;
  if(!me || !targetUser) return false;
  if(me.role === 'superadmin') return true;
  if(me.role === 'admin'){
    if(targetUser.role === 'superadmin' && targetUser.id !== me.id) return false;
    if(targetUser.shopId && me.shopId && targetUser.shopId !== me.shopId) return false;
    return true;
  }
  return targetUser.id === me.id;
}

function canLockUser(targetUser){
  const me = state.user;
  if(!me || !targetUser) return false;
  if(targetUser.id === me.id || (me.authUid && targetUser.authUid === me.authUid)) return false;
  if(typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(targetUser) : targetUser.role === 'superadmin'){
    return false;
  }
  if(me.role === 'superadmin') return true;
  if(me.role === 'admin'){
    if(targetUser.role === 'admin' || targetUser.role === 'superadmin') return false;
    if(targetUser.shopId && me.shopId && targetUser.shopId !== me.shopId) return false;
    return true;
  }
  return false;
}

function canDeleteUser(targetUser){
  const me = state.user;
  if(!me || !targetUser) return false;
  if(me.role !== 'superadmin') return false;
  if(targetUser.id === me.id || (me.authUid && targetUser.authUid === me.authUid)) return false;
  if(typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(targetUser) : targetUser.role === 'superadmin'){
    return false;
  }
  return true;
}

function openUserActionsMenu(userId){
  const db = window.DB || {};
  const target = (db.users || []).find(u => u.id === userId || u.authUid === userId);
  if(!target) return;
  const uid = target.authUid || target.id;
  
  const canEdit = canEditUser(target);
  const canLock = canLockUser(target);
  const canReset = canResetPassword(target);
  const canDel = canDeleteUser(target);

  const isLocked = !!(target.locked || target.active === false);

  openModal(
    '⚙️ ක්‍රියා — ' + esc(target.name),
    'Actions',
  `<div class="action-menu">
     ${canEdit ? `
       <button class="action-item" onclick="closeModal();openEditUserModal('${uid}')">
         <span class="ai">✏️</span>
         <div><b>සංස්කරණය කරන්න</b><small>Edit user details</small></div>
       </button>` : ''}
     
     ${canReset ? `
       <button class="action-item" onclick="closeModal();openResetPasswordModal('${uid}')">
         <span class="ai">🔑</span>
         <div><b>මුරපදය Reset කරන්න</b><small>Reset password</small></div>
       </button>` : ''}
     
     ${canLock ? `
       <button class="action-item" onclick="closeModal();${isLocked ? `unlockUser('${uid}')` : `openLockUserModal('${uid}')`}">
         <span class="ai">${isLocked ? '🔓' : '🔒'}</span>
         <div><b>${isLocked ? 'Unlock කරන්න' : 'Lock කරන්න'}</b>
         <small>${isLocked ? 'Unlock user account' : 'Lock user account'}</small></div>
       </button>` : ''}
     
     ${canDel ? `
       <button class="action-item danger" onclick="closeModal();deleteUser('${uid}')">
         <span class="ai">🗑️</span>
         <div><b>මකා දමන්න</b><small>Delete user</small></div>
       </button>` : ''}
     ${!canEdit && !canReset && !canLock && !canDel ? `
       <div style="text-align:center;color:var(--muted);padding:10px;font-size:12.5px">ක්‍රියා කිරීමට අවසර නැත</div>
     ` : ''}
   </div>`,
  `<button class="btn" onclick="closeModal()">වසන්න</button>`,
  false);
}

function openResetPasswordModal(userId){
  const db = window.DB || {};
  const targetUser = (db.users || []).find(u => u.id === userId || u.authUid === userId);
  if(!targetUser) return;
  
  // Permission check
  if(!canResetPassword(targetUser)){
    toast('මෙම පරිශීලකයාගේ මුරපදය Reset කිරීමට අවසර නැත','err');
    return;
  }

  const isSelf = (userId === state.user?.id);

  openModal(
    '🔑 මුරපදය Reset කරන්න',
    'Reset Password — ' + esc(targetUser.name) + ' (' + esc(targetUser.username) + ')',
  `<div style="text-align:center;padding:4px 0 14px">
     <div style="font-size:44px;margin-bottom:10px">🔑</div>
     <div style="font-size:13px;color:var(--muted);line-height:1.6">
       ${esc(targetUser.name)} සඳහා නව මුරපදයක් සකසන්න.<br>
       ${isSelf ? '<b style="color:#fcd34d">⚠️ ඔබේම ගිණුමයි — ලොග් වී සිටින අතරතුර වෙනස් වේ.</b>' : 'පරිශීලකයාට නව මුරපදය දැනුම් දෙන්න.'}
     </div>
   </div>

   <div style="margin-top:12px">
     <label style="font-size:12px;color:var(--muted);font-weight:600;display:block;margin-bottom:6px">
       නව මුරපදය / New Password
     </label>
     <div style="position:relative">
       <input id="resetNewPass" type="text" 
              placeholder="අවම අක්ෂර 6"
              style="padding-right:44px;font-size:15px;font-family:'Inter',monospace">
       <button type="button" class="eye-btn" onclick="toggleResetPass()"
               style="position:absolute;right:6px;top:50%;transform:translateY(-50%);
                      width:34px;height:34px;border-radius:8px;background:transparent;
                      border:none;color:var(--muted);font-size:16px;cursor:pointer">
         <span id="resetEyeIcon">👁️</span>
       </button>
     </div>
   </div>

   <div style="margin-top:10px">
     <label style="font-size:12px;color:var(--muted);font-weight:600;display:block;margin-bottom:6px">
       නැවත තහවුරු කරන්න / Confirm Password
     </label>
     <input id="resetConfirmPass" type="text" 
            placeholder="නැවත type කරන්න"
            style="font-size:15px;font-family:'Inter',monospace">
   </div>

   <div id="resetPassStrength" style="margin-top:12px;display:none">
     <div style="height:5px;background:#0b1220;border-radius:3px;overflow:hidden">
       <div id="resetStrengthBar" style="height:100%;width:0%;transition:0.3s;background:#ef4444"></div>
     </div>
     <div id="resetStrengthText" style="font-size:11px;color:var(--muted);margin-top:5px"></div>
   </div>

   <div style="margin-top:14px;background:rgba(59,130,246,0.08);
                border:1px solid rgba(59,130,246,0.25);border-radius:10px;
                padding:10px 12px;font-size:11.5px;color:#93c5fd;
                line-height:1.6">
     💡 පරිශීලකයාට නව මුරපදය දෙන්න:
     <b>WhatsApp / Phone / කෙලින්ම</b>
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-primary" id="resetPassBtn" 
           onclick="confirmResetPassword('${userId}')" disabled>
     🔑 Reset කරන්න
   </button>`,
  false);

  // Live validation
  setTimeout(() => {
    const n = $('#resetNewPass');
    const c = $('#resetConfirmPass');
    if(n) n.focus();
    [n, c].forEach(el => {
      if(!el) return;
      el.addEventListener('input', () => validateResetInputs());
    });
  }, 100);
}

function validateResetInputs(){
  const n = ($('#resetNewPass')?.value || '').trim();
  const c = ($('#resetConfirmPass')?.value || '').trim();
  const btn = $('#resetPassBtn');
  const strength = $('#resetPassStrength');
  const bar = $('#resetStrengthBar');
  const txt = $('#resetStrengthText');

  // Show strength meter when typing
  if(n.length > 0 && strength && bar && txt){
    strength.style.display = 'block';
    const score = getPasswordStrength(n);
    bar.style.width = score.pct + '%';
    bar.style.background = score.color;
    txt.textContent = score.label;
  } else if(strength){
    strength.style.display = 'none';
  }

  // Enable button when valid
  const valid = n.length >= 6 && n === c;
  if(btn) btn.disabled = !valid;
}

function getPasswordStrength(p){
  if(p.length < 6)   return { pct: 20, color:'#ef4444', label:'දුර්වල (Weak)' };
  if(p.length < 8)   return { pct: 50, color:'#f59e0b', label:'මධ්‍යම (Medium)' };
  if(/[A-Z]/.test(p) && /[0-9]/.test(p)) 
                     return { pct: 100, color:'#10b981', label:'ශක්තිමත් (Strong)' };
  return               { pct: 75, color:'#3b82f6', label:'හොඳ (Good)' };
}

function toggleResetPass(){
  const inp = $('#resetNewPass');
  const icon = $('#resetEyeIcon');
  if(!inp || !icon) return;
  if(inp.type === 'text'){
    inp.type = 'password';
    icon.textContent = '👁️';
  } else {
    inp.type = 'text';
    icon.textContent = '🙈';
  }
}

async function confirmResetPassword(userId){
  const n = ($('#resetNewPass')?.value || '').trim();
  const c = ($('#resetConfirmPass')?.value || '').trim();

  if(n.length < 6){ toast('අවම අක්ෂර 6ක් අවශ්‍යයි','err'); return; }
  if(n !== c){ toast('මුරපද දෙක සමාන නැත','err'); return; }

  const db = window.DB || {};
  const targetUser = (db.users || []).find(u => u.id === userId || u.authUid === userId);
  if(!targetUser) return;

  // Hash password (using Security helper)
  let hashed = n;
  if(typeof window.Security !== 'undefined' && window.Security.hashPassword){
    hashed = await window.Security.hashPassword(n);
  }

  const nowIso = new Date().toISOString();
  const currentUserId = state.user?.id || 'admin';

  targetUser.password = hashed;
  targetUser.passwordResetAt = nowIso;
  targetUser.passwordResetBy = currentUserId;

  // Update in Firestore
  const updateFn = (typeof fbUpdate === 'function') ? fbUpdate : (window.FB && window.FB.fbUpdate ? window.FB.fbUpdate : null);
  const usersCol = (window.FB && window.FB.COL && window.FB.COL.users) ? window.FB.COL.users : 'users';
  if(updateFn){
    try {
      const uid = targetUser ? (targetUser.authUid || targetUser.id) : userId;
      await updateFn(usersCol, uid, { 
        password: hashed,
        passwordResetAt: nowIso,
        passwordResetBy: currentUserId
      });
    } catch(e){
      console.warn('Firestore password reset failed:', e);
    }
  }

  if(typeof saveDB === 'function') saveDB();

  // Log activity
  await logActivity('password_reset', {
    targetUserId: userId,
    targetUserName: targetUser.name,
    by: state.user?.name || 'Admin'
  });

  closeModal();
  toast('🔑 ' + targetUser.name + ' ගේ මුරපදය Reset කරන ලදී', 'ok');

  // If resetting SELF → force logout after 2 sec
  if(userId === state.user?.id){
    setTimeout(() => {
      toast('නැවත පිවිසෙන්න — නව මුරපදය භාවිතා කරන්න','warn');
      setTimeout(() => doLogout(), 1500);
    }, 500);
  } else if(typeof render === 'function'){
    render();
  }
}

const submitResetPassword = confirmResetPassword;

async function logActivity(type, data){
  const addFn = (typeof fbAdd === 'function') ? fbAdd : (window.FB && window.FB.fbAdd ? window.FB.fbAdd : null);
  if(!addFn || typeof FB === 'undefined') {
    return;  // skip in offline mode
  }
  try {
    await addFn('activityLog', {
      type,
      ...data,
      shopId: state.user?.shopId || null,
      timestamp: new Date().toISOString(),
      by: state.user?.id,
      byName: state.user?.name
    });
  } catch(e){
    console.warn('Activity log failed:', e);
  }
}

/* =========================================================
/* =========================================================
   LOCK / UNLOCK USER WITH MESSAGE (STAFF CONTROL)
   ========================================================= */
function openLockUserModal(userId){
  if(userId === state.user.id || userId === state.user.authUid){
    toast('⚠️ ඔබට ඔබගේම ගිණුම අගුළු දැමිය නොහැක (Cannot lock self)', 'warn');
    return;
  }

  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;

  // Security: Admin cannot lock another admin or superadmin
  if(state.user.role === 'admin' && (u.role === 'admin' || u.role === 'superadmin')){
    toast('⚠️ Admin හට වෙනත් Admin හෝ Super Admin අගුළු දැමිය නොහැක', 'err');
    return;
  }

  // Security: Super Admin can NEVER be locked
  if(typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : u.role === 'superadmin'){
    toast('👑 Super Admin ගිණුම අගුළු දැමිය නොහැක', 'err');
    return;
  }

  const defaultMsg = 'Shift එක නිවැරදිව කර නැත. Admin එක්ක කතා කරන්න.';

  openModal(
    `🔒 පරිශීලකයා අගුළු දමන්න`,
    `Lock User — ${esc(u.name)} (${ROLE_EN[u.role] || u.role})`,
    `<div class="lock-prompt-wrap">
       <div class="lock-user-preview">
         <div class="lock-user-preview-avatar">${esc(u.name.charAt(0).toUpperCase())}</div>
         <div>
           <div style="font-weight:700;color:var(--txt)">${esc(u.name)} <small style="color:var(--muted)">(@${esc(u.username)})</small></div>
           <div style="font-size:11.5px;color:var(--muted)">භූමිකාව: <span class="badge ${u.role}">${ROLE_EN[u.role] || u.role}</span></div>
         </div>
       </div>

       <div>
         <label class="locked-msg-label">
           <span>🔒 මෙම පරිශීලකයාට පෙන්වන පණිවිඩය (Message shown to user) *</span>
         </label>
         <textarea id="lockUserMsg" class="lock-prompt-textarea" rows="3" placeholder="පණිවිඩය ඇතුළත් කරන්න...">${esc(defaultMsg)}</textarea>
       </div>

       <div>
         <div style="font-size:11.5px;color:var(--muted);margin-bottom:6px">Quick templates:</div>
         <div class="lock-templates-row">
           <button type="button" class="lock-template-btn" onclick="setLockTemplate('Shift එක නිවැරදිව කර නැත. Admin එක්ක කතා කරන්න.')">
             📋 Shift ගැටළුව
           </button>
           <button type="button" class="lock-template-btn" onclick="setLockTemplate('ලාච්චුවේ මුදල් ගණනය කිරීමේ දෝෂයක් ඇත. කරුණාකර Admin හමුවන්න.')">
             💰 වැරදි ගණනය
           </button>
           <button type="button" class="lock-template-btn" onclick="setLockTemplate('ඔබගේ ගිණුම තාවකාලිකව අත්හිටුවා ඇත. කරුණාකර කළමනාකාරීත්වය අමතන්න.')">
             🛡️ Admin කතා
           </button>
         </div>
       </div>

       <div class="lock-warning-alert">
         <span>⚠️ මෙය පරිශීලකයාට පද්ධතියට ලොගින් වීමට බාධා කරයි.</span>
       </div>
     </div>`,
    `<button class="btn" onclick="closeModal()">අවලංගු</button>
     <button class="btn btn-danger-lock" onclick="submitLockUser('${u.id}')">🔒 අගුළු දමන්න (Lock User)</button>`
  );
}

function setLockTemplate(txt){
  const el = $('#lockUserMsg');
  if(el){
    el.value = txt;
    el.focus();
  }
}

async function submitLockUser(userId){
  const msg = $('#lockUserMsg')?.value.trim() || 'Shift එක නිවැරදිව කර නැත. Admin එක්ක කතා කරන්න.';
  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;
  if(typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : u.role === 'superadmin'){
    toast('👑 Super Admin ගිණුම අගුළු දැමිය නොහැක', 'err');
    return;
  }

  const lockerName = state.user ? `${state.user.name} (${ROLE_EN[state.user.role] || state.user.role})` : 'පරිපාලක (Admin)';
  const nowIso = new Date().toISOString();

  u.locked = true;
  u.active = false;
  u.lockMessage = msg;
  u.lockedBy = lockerName;
  u.lockedAt = nowIso;

  const uid = u.authUid || u.id;
  if(window.FB && window.FB.fbUpdate){
    await window.FB.fbUpdate(window.FB.COL.users, uid, {
      locked: true,
      active: false,
      lockMessage: msg,
      lockedBy: lockerName,
      lockedAt: nowIso
    });
  }
  if(typeof saveDB === 'function') saveDB();

  closeModal();
  toast(`${u.name} ගිණුම සාර්ථකව අගුළු දමන ලදී (Locked) 🔒`, 'warn');
  render();
}

async function unlockUser(userId){
  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;

  u.locked = false;
  u.active = true;
  u.lockMessage = '';
  u.lockedBy = null;
  u.lockedAt = null;

  const uid = u.authUid || u.id;
  if(window.FB && window.FB.fbUpdate){
    await window.FB.fbUpdate(window.FB.COL.users, uid, {
      locked: false,
      active: true,
      lockMessage: '',
      lockedBy: null,
      lockedAt: null
    });
  }
  if(typeof saveDB === 'function') saveDB();

  toast(`${u.name} ගිණුම සාර්ථකව අගුළු හරින ලදී (Unlocked) 🔓`);
  render();
}

async function toggleUserLock(userId){
  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;

  if(u.locked || !u.active){
    await unlockUser(userId);
  } else {
    openLockUserModal(userId);
  }
}

/* =========================================================
   DELETE USER (SUPERADMIN ONLY - NEVER SUPERADMIN TARGET)
   ========================================================= */
function deleteUser(userId){
  if(state.user?.role !== 'superadmin'){
    toast('පරිශීලකයන් මැකීමට අවසර ඇත්තේ Super Admin ට පමණි', 'err');
    return;
  }
  const myUid = state.user.authUid || state.user.id;
  if(userId === state.user.id || userId === myUid){
    toast('ඔබට ඔබගේම ගිණුම මැකිය නොහැක', 'err');
    return;
  }

  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(!u) return;

  if(typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : u.role === 'superadmin'){
    toast('👑 Super Admin ගිණුම කිසිසේත්ම මැකිය නොහැක! (Super Admin cannot be deleted)', 'err');
    return;
  }

  openModal('⚠️ පරිශීලකයා මකා දැමීම තහවුරු කරන්න', 'Confirm User Deletion',
  `<div style="text-align:center;padding:12px 0">
     <div style="font-size:42px;margin-bottom:10px">🗑️</div>
     <b style="font-size:15px;display:block;margin-bottom:6px">${esc(u.name)} (${esc(u.username)})</b>
     <p style="color:var(--muted);font-size:12.5px;line-height:1.6">
       මෙම පරිශීලකයාගේ පෙර දත්ත සහ විකුණුම් වාර්තා ඉතිහාසය පද්ධතියේ සුරැකෙනු ඇත.<br>
       පරිශීලක ගිණුම Firebase Authentication සහ Firestore වෙතින් සම්පූර්ණයෙන්ම ඉවත් කෙරේ.<br>
       ස්ථිරවම මකන්නද?
     </p>
   </div>`,
  `<button class="btn" onclick="closeModal()">අවලංගු</button>
   <button class="btn btn-red" id="confirmDeleteUserBtn" onclick="confirmDeleteUser('${u.authUid || u.id}')">🗑️ ඔව්, මකන්න</button>`,
  false);
}

async function confirmDeleteUser(userId){
  if(state.user?.role !== 'superadmin'){
    toast('පරිශීලකයන් මැකීමට අවසර ඇත්තේ Super Admin ට පමණි', 'err');
    return;
  }
  const myUid = state.user.authUid || state.user.id;
  if(userId === state.user.id || userId === myUid){
    toast('ඔබට ඔබගේම ගිණුම මැකිය නොහැක', 'err');
    return;
  }

  const db = window.DB || {};
  const u = (db.users || []).find(x => x.id === userId || x.authUid === userId);
  if(u && (typeof isProtectedSuperAdmin === 'function' ? isProtectedSuperAdmin(u) : u.role === 'superadmin')){
    toast('👑 Super Admin ගිණුම කිසිසේත්ම මැකිය නොහැක!', 'err');
    closeModal();
    return;
  }

  const btn = document.getElementById('confirmDeleteUserBtn');
  if(btn){
    btn.disabled = true;
    btn.textContent = '⏳ ඉවත් කරමින්...';
  }

  try {
    if(window.FB && typeof window.FB.deleteUserCompletely === 'function'){
      const res = await window.FB.deleteUserCompletely(u || userId);
      if(!res.ok){
        toast(res.error || 'පරිශීලකයා ඉවත් කිරීම අසාර්ථක විය', 'err');
        return;
      }
      closeModal();
      if(res.authDeleted){
        toast('පරිශීලකයා පද්ධතියෙන් සහ Firebase Auth වෙතින් සම්පූර්ණයෙන්ම ඉවත් කළා ✅');
      } else {
        toast('පරිශීලකයා පද්ධතියෙන් ඉවත් කළා ✅ (Firebase Auth ඉවත් කිරීමට Admin API / Console අවශ්‍යයි)', 'warn');
      }
      render();
      return;
    }

    if(u){
      const uid = u.authUid || u.id;
      if(window.FB && window.FB.fbDelete){
        await window.FB.fbDelete(window.FB.COL.users, uid);
      }
      db.users = (db.users || []).filter(x => x.id !== uid && x.authUid !== uid);
      if(typeof saveDB === 'function') saveDB(true);
    }
    closeModal();
    toast('පරිශීලකයා සාර්ථකව ඉවත් කළා ✅');
    render();
  } finally {
    if(btn){
      btn.disabled = false;
      btn.textContent = '🗑️ ඔව්, මකන්න';
    }
  }
}

/* =========================================================
   GLOBAL EXPORTS
   ========================================================= */
window.pgProfile = pgProfile;
window.userDaysWorked = userDaysWorked;
window.userHoursWorked = userHoursWorked;
window.userSalesStats = userSalesStats;
window.userPerformanceScore = userPerformanceScore;
window.openChangePasswordModal = openChangePasswordModal;
window.togglePwdVis = togglePwdVis;
window.checkPwdStrength = checkPwdStrength;
window.submitChangePassword = submitChangePassword;
window.openEditProfileModal = openEditProfileModal;
window.saveEditProfile = saveEditProfile;
window.openAddCashierModal = openAddCashierModal;
window.saveNewCashier = saveNewCashier;
window.openAddUserModal = openAddUserModal;
window.saveNewUser = saveNewUser;
window.openEditUserModal = openEditUserModal;
window.saveEditedUser = saveEditedUser;
window.openResetPasswordModal = openResetPasswordModal;
window.submitResetPassword = submitResetPassword;
window.confirmResetPassword = confirmResetPassword;
window.openUserActionsMenu = openUserActionsMenu;
window.validateResetInputs = validateResetInputs;
window.getPasswordStrength = getPasswordStrength;
window.toggleResetPass = toggleResetPass;
window.canResetPassword = canResetPassword;
window.canEditUser = canEditUser;
window.canLockUser = canLockUser;
window.canDeleteUser = canDeleteUser;
window.logActivity = logActivity;
window.openLockUserModal = openLockUserModal;
window.setLockTemplate = setLockTemplate;
window.submitLockUser = submitLockUser;
window.unlockUser = unlockUser;
window.toggleUserLock = toggleUserLock;
window.deleteUser = deleteUser;
window.confirmDeleteUser = confirmDeleteUser;
window.renderPermEditorHtml = renderPermEditorHtml;
window.applyPermPreset = applyPermPreset;
window.toggleAllPerms = toggleAllPerms;
window.updatePermCountBadge = updatePermCountBadge;
window.getSelectedPermsFromModal = getSelectedPermsFromModal;
window.onRoleChangeAddUser = onRoleChangeAddUser;
