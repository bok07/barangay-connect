// ================= Firebase =================
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore();
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

let dynNews = [], me = null, items = [], notifs = [], unsubs = [], firstNotifLoad = true;
// ---- Icons: use your picture if a file name is set in icons.js, else the emoji ----
const icon = (key, emoji) => (typeof ICONS !== 'undefined' && ICONS[key]) ? `<img class="ic" src="${ICON_FOLDER}${ICONS[key]}" alt="">` : emoji;
function applyIcons() {
  const ALIAS = { gear: 'settings' };   // top gear uses the Settings icon if no 'gear' file is set
  document.querySelectorAll('[data-icon]').forEach(e => {
    if (typeof ICONS === 'undefined') return;
    const k = ICONS[e.dataset.icon] ? e.dataset.icon : ALIAS[e.dataset.icon];
    if (k && ICONS[k]) e.innerHTML = icon(k, '');
  });
}
// ---- Home banner: barangay hall photo(s) from icons.js (banner: 'hall.jpg' or ['a.jpg','b.jpg']) ----
let bnIdx = 0, bnTimer = null;
function setupBanner() {
  const list = [].concat(typeof ICONS !== 'undefined' ? (ICONS.banner || []) : []).filter(Boolean);
  const dots = document.getElementById('bannerDots'), el = document.getElementById('banner');
  if (!list.length) { dots.innerHTML = '<i class="on"></i>'; return; }
  dots.innerHTML = list.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
  const show = i => { bnIdx = i; el.style.backgroundImage = `url("${ICON_FOLDER}${list[i]}")`; [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i)); };
  show(0); clearInterval(bnTimer);
  if (list.length > 1) bnTimer = setInterval(() => show((bnIdx + 1) % list.length), 4000);
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => JSON.parse(localStorage.getItem(k) || 'null') || d;
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// Requests & complaints stay on the device (only Lost & Found + notifications are shared)
let requests = [], complaints = [];
const sortDocs = s => s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e9) - (a.createdAt?.seconds || 9e9));
const TAG_CLS = { Announcement: 's-ann', Advisory: 's-adv', Event: 's-evt' };
const TAG_ICON = { Announcement: '📢', Advisory: '⚠️', Event: '🎉' };

const staticNews = [
  { title: 'Barangay Clean-Up Drive This Saturday!', date: 'Nov 24, 2026', tag: 'Announcement', cls: 's-ann', icon: '🧹',
    body: ['Magandang araw, mga kababayan!',
      'Hinihikayat po ang lahat na makiisa sa ating Barangay Clean-Up Drive sa Sabado, Nobyembre 26, 2026 mula 7:00 AM sa Barangay Hall.',
      'Para sa malinis at ligtas na komunidad, sama-sama po tayong kilos!', 'Maraming salamat po! 🌿'] },
  { title: 'Emergency Advisory: Heavy Rainfall', date: 'Nov 24, 2026', tag: 'Advisory', cls: 's-adv', icon: '⛈️',
    body: ['Inaabisuhan ang lahat na maghanda sa malakas na pag-ulan.', 'Iwasan ang mga lugar na madalas bahain at ihanda ang emergency kit.'] },
  { title: 'SK Youth Activity This November 28', date: 'Nov 18, 2026', tag: 'Event', cls: 's-evt', icon: '🧑‍🤝‍🧑',
    body: ['Inaanyayahan ang lahat ng kabataan sa SK Youth Activity sa Nobyembre 28.', 'Magkakaroon ng palaro, seminar at libreng meryenda.'] }
];

// ================= Navigation =================
function go(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('show', s.id === id));
  const active = { detail: 'profile', news: 'profile', notif: 'profile', settings: 'profile', terms: 'profile', about: 'profile' }[id] || id;
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.s === active));
  if (id === 'notif') renderNotifs();
  if (id === 'settings') renderSettings();
  document.getElementById(id).scrollTop = 0;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2600);
}
const openModal = id => document.getElementById(id).classList.add('show');
const closeModal = id => document.getElementById(id).classList.remove('show');
const allNews = () => [...dynNews, ...staticNews];
const startApp = () => go(me ? 'home' : 'auth');

// ================= Login / Sign up =================
let signup = false;
function authMode(s) {
  signup = s;
  document.getElementById('aName').hidden = !s;
  document.getElementById('tabLogin').classList.toggle('on', !s);
  document.getElementById('tabSignup').classList.toggle('on', s);
  document.getElementById('aBtn').textContent = s ? 'Create Account' : 'Log In';
  document.getElementById('authErr').textContent = '';
  document.getElementById('forgotLink').hidden = s;
}
async function doAuth() {
  const email = aEmail.value.trim(), pass = aPass.value, name = aName.value.trim(), err = document.getElementById('authErr');
  err.textContent = '';
  if (!email || !pass) return err.textContent = 'Enter your email and password.';
  if (signup && !name) return err.textContent = 'Enter your full name.';
  try {
    if (signup) {
      const c = await auth.createUserWithEmailAndPassword(email, pass);
      await c.user.updateProfile({ displayName: name });
      if (me) { me.name = name; updateUserUI(); }
    } else await auth.signInWithEmailAndPassword(email, pass);
    aPass.value = ''; go('home');
  } catch (e) { err.textContent = e.message.replace('Firebase: ', ''); }
}
// ---- Forgot password: Firebase emails a reset link ----
function openForgot() {
  fpEmail.value = aEmail.value.trim(); fpMsg.textContent = ''; openModal('fpModal');
}
async function sendReset() {
  const em = fpEmail.value.trim();
  fpMsg.style.color = '#e5483f';
  if (!em) return fpMsg.textContent = 'Please enter your email.';
  try {
    await auth.sendPasswordResetEmail(em);
    fpMsg.style.color = '#1e8e3e';
    fpMsg.textContent = 'Email sent! Open it and tap the link to set your new password. Check Spam too.';
  } catch (e) {
    fpMsg.textContent = /invalid-email/.test(e.code + e.message) ? 'Please enter a valid email.'
      : /user-not-found/.test(e.code + e.message) ? 'No account found with that email.' : e.message.replace('Firebase: ', '');
  }
}
// ---- Opened from the reset email: set the new password inside the app ----
let resetCode = null;
async function checkResetLink() {
  const q = new URLSearchParams(location.search);
  if (q.get('mode') !== 'resetPassword' || !q.get('oobCode')) return;
  resetCode = q.get('oobCode');
  try { rpEmail.textContent = await auth.verifyPasswordResetCode(resetCode); go('resetpw'); }
  catch (e) { go('auth'); toast('This reset link is invalid or expired. Please request a new one.'); }
}
async function doReset() {
  const nw = rpNew.value, cf = rpConf.value; rpErr.textContent = '';
  if (nw.length < 6) return rpErr.textContent = 'Password must be at least 6 characters.';
  if (nw !== cf) return rpErr.textContent = 'Passwords do not match.';
  try {
    await auth.confirmPasswordReset(resetCode, nw);
    rpNew.value = rpConf.value = ''; history.replaceState(null, '', location.pathname);
    authMode(false); go('auth'); toast('Password changed! You can now log in.');
  } catch (e) { rpErr.textContent = e.message.replace('Firebase: ', ''); }
}
function logout() { auth.signOut(); go('splash'); }
function updateUserUI() {
  document.getElementById('proName').textContent = me.name;
  document.getElementById('proEmail').textContent = me.email + (me.admin ? ' · Barangay Staff' : '');
  const pic = me.photo ? `<img src="${me.photo}" alt="">` : '<span data-icon="avatar">👤</span>';
  avatarBox.innerHTML = pic; setAvatar.innerHTML = me.photo ? pic : '<span>👤</span>';
  setName.textContent = me.name; if (!me.photo) applyIcons();
}

// Runs whenever someone logs in or out: starts/stops the live data listeners
auth.onAuthStateChanged(u => {
  unsubs.forEach(f => f()); unsubs = []; firstNotifLoad = true;
  if (!u) { me = null; dynNews = []; items = []; notifs = []; requests = []; complaints = []; applyRole(); renderLF(); renderReq(); renderComp(); updateBadges(); return; }
  me = { uid: u.uid, name: u.displayName || u.email.split('@')[0], email: u.email,
    admin: (typeof ADMIN_EMAILS !== 'undefined' ? ADMIN_EMAILS : []).map(e => e.toLowerCase()).includes(u.email.toLowerCase()) };
  updateUserUI();
  unsubs.push(db.collection('items').orderBy('createdAt', 'desc').onSnapshot(s => {
    items = s.docs.map(d => ({ id: d.id, ...d.data() })); renderLF();
  }, e => toast(e.message)));
  unsubs.push(db.collection('users').doc(u.uid).onSnapshot(d => {
    const x = d.data() || {}; me.photo = x.photo || ''; me.pwChangedAt = x.pwChangedAt || null;
    updateUserUI(); renderSettings();
  }, () => {}));
  // staff see everything; residents only see their own requests & complaints
  const scope = q => me.admin ? q : q.where('uid', '==', u.uid);
  unsubs.push(scope(db.collection('requests')).onSnapshot(sn => { requests = sortDocs(sn); renderReq(); }, e => toast(e.message)));
  unsubs.push(scope(db.collection('complaints')).onSnapshot(sn => { complaints = sortDocs(sn); renderComp(); }, e => toast(e.message)));
  applyRole();
  unsubs.push(db.collection('news').orderBy('createdAt', 'desc').onSnapshot(s => {
    dynNews = s.docs.map(d => { const x = d.data(); return { id: d.id, dyn: true, title: esc(x.title), date: x.date, tag: x.tag, cls: TAG_CLS[x.tag] || 's-ann', icon: x.icon || TAG_ICON[x.tag] || '📢', photo: (x.photo || '').startsWith('data:image') ? x.photo : '', body: (x.body || []).map(esc) }; });
    renderNews();
  }, () => {}));
  unsubs.push(db.collection('notifs').where('uid', '==', u.uid).onSnapshot(s => {
    notifs = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 9e9) - (a.createdAt?.seconds || 9e9));
    if (!firstNotifLoad) s.docChanges().forEach(c => { if (c.type === 'added') toast('🔔 ' + c.doc.data().text.slice(0, 60) + '...'); });
    firstNotifLoad = false; updateBadges();
    if (document.getElementById('notif').classList.contains('show')) renderNotifs();
  }, e => toast(e.message)));
});

// ================= Settings: profile picture + password (once every 20 days) =================
const DAY = 864e5, fmtDate = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const pwChangedMs = () => (me && me.pwChangedAt && me.pwChangedAt.toMillis) ? me.pwChangedAt.toMillis() : 0;
const pwNextMs = () => pwChangedMs() ? pwChangedMs() + 20 * DAY : 0;
function renderSettings() {
  if (!me) return;
  const last = pwChangedMs(), next = pwNextMs();
  pwStatus.textContent = !last ? '🔑 You can change your password now.'
    : Date.now() >= next ? `🔑 Password last changed ${fmtDate(last)}. You can change it again now.`
    : `🔑 Password last changed ${fmtDate(last)}. You can change it again on ${fmtDate(next)}.`;
}
// ---- Profile picture editor: drag to move, slider to zoom ----
const CV = 240; let crop = null;
function startCrop(input) {
  const f = input.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = e => {
    const img = new Image();
    img.onload = () => {
      crop = { img, w: img.naturalWidth, h: img.naturalHeight, zoom: 1 };
      crop.s0 = Math.max(CV / crop.w, CV / crop.h);
      crop.ox = (CV - crop.w * crop.s0) / 2; crop.oy = (CV - crop.h * crop.s0) / 2;
      cropImg.src = e.target.result; cropZoom.value = 1; drawCrop(); openModal('cropModal');
    };
    img.src = e.target.result;
  };
  r.readAsDataURL(f); input.value = '';
}
function drawCrop() {
  const sc = crop.s0 * crop.zoom, dw = crop.w * sc, dh = crop.h * sc;
  crop.ox = Math.min(0, Math.max(CV - dw, crop.ox)); crop.oy = Math.min(0, Math.max(CV - dh, crop.oy));
  Object.assign(cropImg.style, { width: dw + 'px', height: dh + 'px', left: crop.ox + 'px', top: crop.oy + 'px' });
}
function zoomCrop(v) {
  const old = crop.s0 * crop.zoom, cx = (CV / 2 - crop.ox) / old, cy = (CV / 2 - crop.oy) / old;
  crop.zoom = +v; const sc = crop.s0 * crop.zoom;
  crop.ox = CV / 2 - cx * sc; crop.oy = CV / 2 - cy * sc; drawCrop();
}
(() => {
  let d = null; const b = document.getElementById('cropBox');
  b.addEventListener('pointerdown', e => { d = { x: e.clientX, y: e.clientY }; b.setPointerCapture(e.pointerId); });
  b.addEventListener('pointermove', e => { if (!d || !crop) return; crop.ox += e.clientX - d.x; crop.oy += e.clientY - d.y; d = { x: e.clientX, y: e.clientY }; drawCrop(); });
  ['pointerup', 'pointercancel'].forEach(t => b.addEventListener(t, () => d = null));
})();
async function saveCrop() {
  if (!crop || !me) return;
  const k = 256 / CV, sc = crop.s0 * crop.zoom, cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  cv.getContext('2d').drawImage(crop.img, crop.ox * k, crop.oy * k, crop.w * sc * k, crop.h * sc * k);
  try {
    await db.collection('users').doc(me.uid).set({ photo: cv.toDataURL('image/jpeg', 0.85) }, { merge: true });
    closeModal('cropModal'); toast('Profile picture updated');
  } catch (e) { toast('Error: ' + e.message); }
}
async function setPhoto(input) {
  const f = input.files[0]; if (!f || !me) return;
  try {
    const data = await fileToDataURL(f, 256);
    await db.collection('users').doc(me.uid).set({ photo: data }, { merge: true });
    toast('Profile picture updated');
  } catch (e) { toast('Error: ' + e.message); }
  input.value = '';
}
async function removePhoto() {
  try { await db.collection('users').doc(me.uid).set({ photo: '' }, { merge: true }); toast('Profile picture removed'); } catch (e) { toast(e.message); }
}
function openPw() {
  if (Date.now() < pwNextMs()) return toast('You can change your password again on ' + fmtDate(pwNextMs()));
  pwCur.value = pwNew.value = pwConf.value = ''; pwErr.textContent = ''; openModal('pwModal');
}
async function changePassword() {
  const cur = pwCur.value, nw = pwNew.value, cf = pwConf.value;
  pwErr.textContent = '';
  if (Date.now() < pwNextMs()) return pwErr.textContent = 'You can change your password again on ' + fmtDate(pwNextMs());
  if (!cur || !nw || !cf) return pwErr.textContent = 'Please fill in all fields.';
  if (nw.length < 6) return pwErr.textContent = 'New password must be at least 6 characters.';
  if (nw !== cf) return pwErr.textContent = 'New passwords do not match.';
  if (nw === cur) return pwErr.textContent = 'New password must be different from the current one.';
  try {
    const user = auth.currentUser;
    await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(me.email, cur));
    await user.updatePassword(nw);
    await db.collection('users').doc(me.uid).set({ pwChangedAt: stamp() }, { merge: true });
    closeModal('pwModal'); toast('Password changed. You can change it again in 20 days.');
  } catch (e) {
    pwErr.textContent = /wrong-password|invalid-credential|invalid-login/.test(e.code + e.message) ? 'Current password is incorrect.' : e.message.replace('Firebase: ', '');
  }
}

// ================= Lost & Found =================
let lfType = 'Lost', lfPhotoData = '';
function lfTab(btn) {
  lfType = btn.dataset.t;
  btn.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
  renderLF();
}
function lfTag(i) {
  if (i.status === 'claimed') return '<span class="tag" style="background:#6b7a70">✅ Claimed</span>';
  if (i.status === 'pending') return '<span class="tag" style="background:#f5a623">⏳ Claim pending</span>';
  return `<span class="tag">${i.type}</span>`;
}
function lfActions(i) {
  if (!me || i.status === 'claimed') return '';
  const b = (c, t, fn) => `<button class="tag" style="background:${c};margin-top:6px" onclick="${fn}('${i.id}')">${t}</button>`;
  let out = '';
  if (i.type === 'Found' && !i.status && i.ownerId !== me.uid) out += b('#f5a623', "That's mine ✋", 'openClaim');
  if (i.status === 'pending' && me.admin) out += b('#1e8e3e', 'Mark Claimed ✔', 'markClaimed') + b('#e5483f', 'Reject', 'rejectClaim');
  if (i.ownerId === me.uid && !i.status) out += b('#8a948d', 'Done ✓', 'delItem');
  return out;
}
function renderLF() {
  const q = document.getElementById('lfSearch').value.toLowerCase();
  const list = items.filter(i => i.type === lfType && (i.name + i.where).toLowerCase().includes(q));
  document.getElementById('lfList').innerHTML = list.length ? list.map(i => {
    const seeClaim = i.status === 'pending' && me && (me.admin || i.ownerId === me.uid || i.claimerId === me.uid);
    return `
    <div class="card" style="${i.status === 'claimed' ? 'opacity:.65' : ''}"><div class="thumb">${i.photo ? `<img src="${i.photo}" alt="">` : esc(i.icon)}</div>
      <div><b>${esc(i.name)}</b><small>${esc(i.where)}</small><small>🕒 ${esc(i.date)} · by ${esc(i.ownerName)}</small>
      ${i.type === 'Found' && !i.status && me && i.ownerId !== me.uid ? `<small>📧 ${esc(i.ownerEmail)}</small>` : ''}
      ${seeClaim ? `<small>🙋 Claimed by ${esc(i.claimerName)}</small>` : ''}
      ${i.status === 'pending' && me && me.admin ? `<small>📧 ${esc(i.claimerEmail)}</small><small>🔎 Proof: ${esc(i.claimProof)}</small>` : ''}</div>
      <div style="flex:none;align-items:flex-end">${lfTag(i)}${lfActions(i)}</div></div>`;
  }).join('') : '<p style="text-align:center;color:#6b7a70;margin:20px">No items yet.</p>';
}

// ---- Claim flow: owner taps "That's mine" -> Barangay verifies -> announcement ----
const notify = (uid, text, goTo, match) => db.collection('notifs').add({ uid, text, go: goTo || 'Found', match: !!match, read: false, date: today(), createdAt: stamp() });
const clearClaim = () => { const d = firebase.firestore.FieldValue.delete(); return { status: d, claimerId: d, claimerName: d, claimerEmail: d, claimProof: d, lostId: d }; };
let claimId = null;
function openClaim(id) {
  claimId = id; const it = items.find(x => x.id === id);
  claimItemName.textContent = `${it.name} - ${it.where}`; claimProof.value = ''; openModal('claimModal');
}
async function submitClaim() {
  const it = items.find(x => x.id === claimId), proof = claimProof.value.trim();
  if (!proof) return toast('Describe your proof first');
  const myLost = items.find(x => x.type === 'Lost' && x.ownerId === me.uid && !x.status && similar(x.name, it.name));
  try {
    await db.collection('items').doc(it.id).update({ status: 'pending', claimerId: me.uid, claimerName: me.name, claimerEmail: me.email, claimProof: proof, lostId: myLost ? myLost.id : null });
    await notify(it.ownerId, `${me.name} says the "${it.name}" you found is theirs. Please bring it to the Barangay Hall so staff can verify and return it.`);
    await notify(me.uid, `Your claim for "${it.name}" was sent. Go to the Barangay Hall with a valid ID and proof of ownership.`);
    closeModal('claimModal'); toast('Claim sent!');
  } catch (e) { toast('Error: ' + e.message); }
}
async function markClaimed(id) {
  const it = items.find(x => x.id === id);
  try {
    await db.collection('items').doc(id).update({ status: 'claimed', claimedAt: stamp() });
    if (it.lostId) await db.collection('items').doc(it.lostId).update({ status: 'claimed' }).catch(() => {});
    await db.collection('news').add({ title: `Item Returned: ${it.name}`, tag: 'Announcement', date: today(), icon: '✅', createdAt: stamp(),
      body: ['Magandang araw, mga kababayan!', `Ang ${it.name} (${it.where}) ay nakuha na ng may-ari sa Barangay Hall.`, 'Maraming salamat po sa nakakita at sa pagiging matapat! 💚'] });
    await notify(it.claimerId, `✅ Your "${it.name}" was verified and marked CLAIMED by the Barangay. Salamat po!`);
    await notify(it.ownerId, `✅ The "${it.name}" you found was returned to its owner. Salamat sa pagiging matapat!`);
    toast('Marked as claimed & announced');
  } catch (e) { toast('Error: ' + e.message); }
}
async function rejectClaim(id) {
  const it = items.find(x => x.id === id);
  try {
    await db.collection('items').doc(id).update(clearClaim());
    await notify(it.claimerId, `Your claim for "${it.name}" could not be verified. Please visit the Barangay Hall.`);
    toast('Claim rejected');
  } catch (e) { toast('Error: ' + e.message); }
}
function previewPhoto(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, 600 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = img.width * sc; cv.height = img.height * sc;
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      lfPhotoData = cv.toDataURL('image/jpeg', 0.7);
      lfPreview.src = lfPhotoData; lfPreview.hidden = false;
      lfPhotoText.textContent = '✅ Photo added (tap to change)';
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}
async function addLF() {
  const name = lfName.value.trim(), where = lfWhere.value.trim(), type = lfTypeSel.value;
  if (!name || !where) return toast('Please fill in the item and location');
  if (!me) return go('auth');
  const it = { type, name, where: `${type} ${where}.`, date: today(), icon: '📦', photo: lfPhotoData,
    ownerId: me.uid, ownerName: me.name, ownerEmail: me.email, createdAt: stamp() };
  try {
    await db.collection('items').add(it);
    await checkMatches(it);
    lfName.value = lfWhere.value = ''; lfPhotoData = ''; lfPhoto.value = ''; lfPreview.hidden = true;
    lfPhotoText.innerHTML = '📷 Add Photo of the Item <small>(Optional)</small>';
    closeModal('lfModal'); toast('Report submitted');
    lfType = type;
    document.querySelectorAll('#lost .tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === type));
    renderLF();
  } catch (e) { toast('Error: ' + e.message); }
}
const delItem = id => db.collection('items').doc(id).delete().then(() => toast('Post removed')).catch(e => toast(e.message));

// ---- Match finder: notifies the OWNER of the lost item, on their own phone ----
const STOP = ['the', 'and', 'for', 'with', 'lost', 'found', 'small', 'big', 'black', 'white', 'old', 'new'];
const words = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(w => w.length >= 3 && !STOP.includes(w));
const similar = (a, b) => words(a).some(x => words(b).some(y => x === y || x.includes(y) || y.includes(x)));
async function checkMatches(it) {
  const other = it.type === 'Found' ? 'Lost' : 'Found';
  for (const o of items.filter(o => o.type === other && similar(o.name, it.name))) {
    const lost = it.type === 'Lost' ? it : o, found = it.type === 'Found' ? it : o;
    await db.collection('notifs').add({
      uid: lost.ownerId, match: true, read: false, go: 'Found', date: today(), createdAt: stamp(),
      text: `Possible match! "${found.name}" (${found.where}) was posted by ${found.ownerName} (${found.ownerEmail}) - similar to your lost "${lost.name}".`
    });
  }
}

// ================= Notifications =================
function updateBadges() {
  const n = notifs.filter(x => !x.read).length;
  ['bellBadge', 'profBadge'].forEach(id => { const e = document.getElementById(id); e.textContent = n; e.dataset.n = n; });
}
function renderNotifs() {
  document.getElementById('notifList').innerHTML = notifs.length ? notifs.map((n, i) => `
    <div class="card link ${n.read ? '' : 'unread'} ${n.match ? 'match' : ''}" style="background:none" onclick="openNotif(${i})">
      <span class="emoji" style="width:40px;height:40px;font-size:26px">${n.match ? icon('match', '🔎') : icon('bell', '🔔')}</span>
      <div><b style="font-weight:${n.read ? 400 : 700}">${esc(n.text)}</b><small>${esc(n.date)}</small></div></div>`).join('')
    : '<p style="text-align:center;color:#6b7a70;margin:20px">No notifications yet.</p>';
}
function openNotif(i) {
  const n = notifs[i];
  if (!n.read) db.collection('notifs').doc(n.id).update({ read: true });
  if (n.go === 'Lost' || n.go === 'Found') {
    lfType = n.go;
    document.querySelectorAll('#lost .tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === lfType));
    renderLF(); go('lost');
  } else go(n.go);
}
function readAll() {
  const b = db.batch(); notifs.filter(n => !n.read).forEach(n => b.update(db.collection('notifs').doc(n.id), { read: true }));
  b.commit();
}

// ================= Requests & Complaints (residents write, staff manage) =================
const REQ_STATUS = ['Processing', 'Ready to Claim', 'Released', 'Rejected'];
const COMP_STATUS = ['Under Review', 'In Progress', 'Resolved', 'Dismissed'];
const DEFAULT_MSG = {
  'Processing': 'Your request is now being processed.',
  'Ready to Claim': 'Your request is ready! Please claim it at the Barangay Hall and bring a valid ID.',
  'Released': 'Your request has been released. Salamat po!',
  'Rejected': 'Your request could not be approved. Please visit the Barangay Hall for details.',
  'Under Review': 'Your complaint is under review.',
  'In Progress': 'Barangay staff is now working on your complaint.',
  'Resolved': 'Your complaint has been resolved. Salamat po sa pag-report!',
  'Dismissed': 'Your complaint was reviewed but could not be acted on. Please visit the Barangay Hall.'
};
const statusCls = st => ({ 'Ready to Claim': 's-ready', 'In Progress': 's-ready', 'Released': 's-done', 'Resolved': 's-done',
  'Rejected': 's-adv', 'Dismissed': 's-adv', 'Under Review': 's-rev' }[st] || 's-proc');
const isStaff = () => !!(me && me.admin);
function applyRole() {
  const a = isStaff();
  reqForm.hidden = a; compForm.hidden = a; postNewsBtn.hidden = !a;
  reqTitle.textContent = a ? 'All Resident Requests' : 'My Requests';
  compTitle.textContent = a ? 'All Resident Complaints' : 'My Complaints';
}
function manageButtons(col, id, list, cur) {
  return `<div class="mgr">${list.filter(x => x !== cur).map(x => `<button onclick="openManage('${col}','${id}','${x}')">${x}</button>`).join('')}</div>`;
}
const empty = t => `<p style="text-align:center;color:#6b7a70;margin:20px">${t}</p>`;
function renderReq() {
  reqList.innerHTML = requests.length ? requests.map(r => `
    <div class="card" style="align-items:flex-start"><div class="thumb" style="width:56px;height:56px;font-size:28px">${icon('clearance', '📄')}</div>
      <div><b>${esc(r.type)}</b><span class="status ${statusCls(r.status)}">${esc(r.status)}</span>
      <small>📝 ${esc(r.details)}</small>
      ${isStaff() ? `<small>👤 ${esc(r.userName)} · ${esc(r.userEmail)}</small>` : ''}
      <small>Requested: ${esc(r.date)}</small>
      ${r.staffNote ? `<small>💬 Barangay: ${esc(r.staffNote)}</small>` : ''}
      ${isStaff() ? manageButtons('requests', r.id, REQ_STATUS, r.status) : ''}</div></div>`).join('') : empty('No requests yet.');
}
let reqType = '';
function newRequest(type) {
  if (!me) return go('auth');
  reqType = type; reqModalTitle.textContent = type; reqDetails.value = ''; openModal('reqModal');
}
async function submitRequest() {
  const d = reqDetails.value.trim();
  if (!d) return toast('Please write your request');
  try {
    await db.collection('requests').add({ uid: me.uid, userName: me.name, userEmail: me.email, type: reqType, details: d, status: 'Processing', staffNote: '', date: today(), createdAt: stamp() });
    closeModal('reqModal'); toast(reqType + ' request sent');
  } catch (e) { toast('Error: ' + e.message); }
}
function renderComp() {
  compList.innerHTML = complaints.length ? complaints.map(c => `
    <div class="card" style="align-items:flex-start"><div class="thumb" style="width:56px;height:56px;font-size:28px">${c.photo ? `<img src="${c.photo}" alt="">` : icon('complaintItem', '❗')}</div>
      <div><b>${esc(c.cat)}</b><span class="status ${statusCls(c.status)}">${esc(c.status)}</span>
      <small>📝 ${esc(c.text)}</small>
      ${isStaff() ? `<small>👤 ${esc(c.userName)} · ${esc(c.userEmail)}</small>` : ''}
      <small>🗓️ ${esc(c.date)}</small>
      ${c.staffNote ? `<small>💬 Barangay: ${esc(c.staffNote)}</small>` : ''}
      ${isStaff() ? manageButtons('complaints', c.id, COMP_STATUS, c.status) : ''}</div></div>`).join('') : empty('No complaints yet.');
}
const fileToDataURL = (file, max = 600) => new Promise(res => {
  const r = new FileReader();
  r.onload = e => { const img = new Image(); img.onload = () => {
    const sc = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = img.width * sc; cv.height = img.height * sc; cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    res(cv.toDataURL('image/jpeg', 0.7)); }; img.src = e.target.result; };
  r.readAsDataURL(file);
});
async function submitComplaint() {
  const cat = cCat.value, text = cText.value.trim();
  if (!cat) return toast('Please select a category');
  if (!text) return toast('Please describe your concern');
  try {
    const photo = cFile.files[0] ? await fileToDataURL(cFile.files[0]) : '';
    await db.collection('complaints').add({ uid: me.uid, userName: me.name, userEmail: me.email, cat, text, photo, status: 'Under Review', staffNote: '', date: today(), createdAt: stamp() });
    cCat.value = cText.value = ''; cFile.value = ''; cFile.parentNode.firstChild.nodeValue = '📷 Attach Photo ';
    toast('Complaint submitted');
  } catch (e) { toast('Error: ' + e.message); }
}

// ---- Staff: change status + message the resident ----
let mg = null;
function openManage(col, id, status) {
  const it = (col === 'requests' ? requests : complaints).find(x => x.id === id);
  mg = { col, id, status, it };
  mgTitle.textContent = 'Set status: ' + status; mgInfo.textContent = `${it.type || it.cat} - ${it.userName}`;
  mgNote.value = DEFAULT_MSG[status] || ''; openModal('manageModal');
}
async function saveManage() {
  const { col, id, status, it } = mg, note = mgNote.value.trim();
  try {
    await db.collection(col).doc(id).update({ status, staffNote: note });
    await notify(it.uid, `${col === 'requests' ? '📄' : '❗'} Your ${it.type || it.cat} is now "${status}". ${note}`, col === 'requests' ? 'request' : 'complain');
    closeModal('manageModal'); toast('Resident notified');
  } catch (e) { toast('Error: ' + e.message); }
}

// ================= News (staff post Announcement / Advisory / Event) =================
let nPhotoData = '';
async function previewNewsPhoto(input) {
  const f = input.files[0]; if (!f) return;
  nPhotoData = await fileToDataURL(f, 800);
  nPreview.src = nPhotoData; nPreview.hidden = false; nPhotoText.textContent = '✅ Photo added (tap to change)';
}
async function postNews() {
  const title = nTitle.value.trim(), body = nBody.value.trim(), tag = nTag.value;
  if (!title || !body) return toast('Add a title and details');
  try {
    await db.collection('news').add({ title, tag, icon: TAG_ICON[tag], date: today(), body: body.split('\n').filter(Boolean), authorName: me.name, photo: nPhotoData, createdAt: stamp() });
    nTitle.value = nBody.value = ''; nPhotoData = ''; nPhoto.value = ''; nPreview.hidden = true; nPhotoText.innerHTML = '📷 Add Photo <small>(Optional)</small>'; closeModal('newsModal'); toast('Posted!');
  } catch (e) { toast('Error: ' + e.message); }
}
async function delNews() {
  const n = allNews()[current];
  if (!n || !n.dyn) return;
  try { await db.collection('news').doc(n.id).delete(); toast('Post deleted'); go('news'); } catch (e) { toast(e.message); }
}
function renderNews(filter = 'All') {
  newsList.innerHTML = allNews().map((n, i) => ({ n, i }))
    .filter(({ n }) => filter === 'All' || n.tag === filter)
    .map(({ n, i }) => `
    <div class="card link" style="background:#fff" onclick="openNews(${i})"><div class="thumb">${n.photo ? `<img src="${n.photo}" alt="">` : icon('news' + n.tag, n.icon)}</div>
      <div><b>${n.title}</b><small>${n.date}</small><span class="status ${n.cls}">${n.tag}</span></div></div>`).join('');
}
function newsFilter(f, btn) {
  btn.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
  renderNews(f);
}
let current = 0;
function openNews(i) {
  current = i; const n = allNews()[i];
  detailBody.innerHTML = `<div class="hero">${n.photo ? `<img src="${n.photo}" alt="">` : icon('news' + n.tag, n.icon)}</div><span class="status ${n.cls}">${n.tag}</span>
    <h2>${n.title}</h2><small>🗓️ ${n.date}</small>${n.body.map(p => `<p>${p}</p>`).join('')}`;
  delNewsBtn.hidden = !(me && me.admin && n.dyn);
  go('detail');
}
async function share() {
  const n = allNews()[current];
  if (navigator.share) { try { await navigator.share({ title: n.title, text: n.body[0] }); } catch (e) {} }
  else toast('Link copied to clipboard');
}

// ================= Custom dropdowns (same look as the app, not the phone's dark popup) =================
function makeSelect(sel) {
  const wrap = document.createElement('div'); wrap.className = 'cs';
  sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel); sel.hidden = true;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cs-btn';
  const list = document.createElement('div'); list.className = 'cs-list';
  wrap.append(btn, list);
  const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const render = () => {
    const o = sel.options[sel.selectedIndex];
    btn.innerHTML = `<span class="${o && o.value ? '' : 'ph'}">${o ? o.text : ''}</span><i>▾</i>`;
    list.innerHTML = [...sel.options].map((x, i) => `<div class="cs-opt ${i === sel.selectedIndex ? 'on' : ''}" data-i="${i}"><span>${x.text}</span>${i === sel.selectedIndex ? '<b>✓</b>' : ''}</div>`).join('');
  };
  Object.defineProperty(sel, 'value', { get() { return desc.get.call(sel); }, set(v) { desc.set.call(sel, v); render(); } });
  btn.onclick = () => { document.querySelectorAll('.cs-list.open').forEach(l => l !== list && l.classList.remove('open')); list.classList.toggle('open'); };
  list.onclick = e => { const d = e.target.closest('.cs-opt'); if (!d) return; sel.selectedIndex = +d.dataset.i; list.classList.remove('open'); render(); sel.dispatchEvent(new Event('change')); };
  render();
}
['cCat', 'nTag', 'lfTypeSel'].forEach(id => makeSelect(document.getElementById(id)));
document.addEventListener('click', e => { if (!e.target.closest('.cs')) document.querySelectorAll('.cs-list.open').forEach(l => l.classList.remove('open')); });

// ================= Start =================
applyIcons(); setupBanner(); const hr = new Date().getHours(); greetText.textContent = hr < 12 ? 'Good Morning!' : hr < 18 ? 'Good Afternoon!' : 'Good Evening!';
updateBadges(); renderLF(); renderReq(); renderComp(); renderNews();
go('splash'); checkResetLink();
