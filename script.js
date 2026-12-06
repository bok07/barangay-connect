// ================= Firebase =================
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore();
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

let dynNews = [], me = null, items = [], notifs = [], unsubs = [], firstNotifLoad = true;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => JSON.parse(localStorage.getItem(k) || 'null') || d;
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// Requests & complaints stay on the device (only Lost & Found + notifications are shared)
let requests = load('bc_requests', [{ name: 'Barangay Clearance', status: 'Processing', date: 'Nov 22, 2026' }]);
let complaints = load('bc_complaints', [{ cat: 'Illegal Dumping', status: 'Under Review', date: 'Nov 21, 2026' }]);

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
  const active = { detail: 'profile', news: 'profile', notif: 'profile' }[id] || id;
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.s === active));
  if (id === 'notif') renderNotifs();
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
function logout() { auth.signOut(); go('splash'); }
function updateUserUI() {
  document.getElementById('proName').textContent = me.name;
  document.getElementById('proEmail').textContent = me.email + (me.admin ? ' · Barangay Staff' : '');
}

// Runs whenever someone logs in or out: starts/stops the live data listeners
auth.onAuthStateChanged(u => {
  unsubs.forEach(f => f()); unsubs = []; firstNotifLoad = true;
  if (!u) { me = null; dynNews = []; items = []; notifs = []; renderLF(); updateBadges(); return; }
  me = { uid: u.uid, name: u.displayName || u.email.split('@')[0], email: u.email,
    admin: (typeof ADMIN_EMAILS !== 'undefined' ? ADMIN_EMAILS : []).map(e => e.toLowerCase()).includes(u.email.toLowerCase()) };
  updateUserUI();
  unsubs.push(db.collection('items').orderBy('createdAt', 'desc').onSnapshot(s => {
    items = s.docs.map(d => ({ id: d.id, ...d.data() })); renderLF();
  }, e => toast(e.message)));
  unsubs.push(db.collection('news').orderBy('createdAt', 'desc').onSnapshot(s => {
    dynNews = s.docs.map(d => { const x = d.data(); return { title: esc(x.title), date: x.date, tag: x.tag, cls: 's-ann', icon: x.icon, body: (x.body || []).map(esc) }; });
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
      <span class="emoji" style="width:40px;height:40px;font-size:26px">${n.match ? '🔎' : '🔔'}</span>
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

// ================= Requests =================
function renderReq() {
  reqList.innerHTML = requests.map(r => `
    <div class="card"><div class="thumb" style="width:60px;height:60px;font-size:30px">📄</div>
      <div><b>${esc(r.name)}</b><span class="status s-proc">${r.status}</span><small>Requested: ${r.date}</small></div></div>`).join('');
}
function newRequest(name) {
  requests.unshift({ name, status: 'Processing', date: today() });
  save('bc_requests', requests); renderReq(); toast(name + ' requested');
}

// ================= Complaints =================
function renderComp() {
  compList.innerHTML = complaints.map(c => `
    <div class="card"><div class="emoji">❗</div>
      <div><b>${esc(c.cat)}</b><small>🗓️ ${c.date}</small></div><span class="status s-rev">${c.status}</span></div>`).join('');
}
function submitComplaint() {
  const cat = cCat.value, text = cText.value.trim();
  if (!cat) return toast('Please select a category');
  if (!text) return toast('Please describe your concern');
  complaints.unshift({ cat, status: 'Under Review', date: today() });
  save('bc_complaints', complaints); renderComp(); cCat.value = cText.value = '';
  toast('Complaint submitted');
}

// ================= News =================
function renderNews(filter = 'All') {
  newsList.innerHTML = allNews().map((n, i) => ({ n, i }))
    .filter(({ n }) => filter === 'All' || n.tag === filter || (filter === 'Announcement' && n.tag === 'Advisory'))
    .map(({ n, i }) => `
    <div class="card link" style="background:#fff" onclick="openNews(${i})"><div class="thumb">${n.icon}</div>
      <div><b>${n.title}</b><small>${n.date}</small><span class="status ${n.cls}">${n.tag}</span></div></div>`).join('');
}
function newsFilter(f, btn) {
  btn.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
  renderNews(f);
}
let current = 0;
function openNews(i) {
  current = i; const n = allNews()[i];
  detailBody.innerHTML = `<div class="hero">${n.icon}</div><span class="status ${n.cls}">${n.tag}</span>
    <h2>${n.title}</h2><small>🗓️ ${n.date}</small>${n.body.map(p => `<p>${p}</p>`).join('')}`;
  go('detail');
}
async function share() {
  const n = allNews()[current];
  if (navigator.share) { try { await navigator.share({ title: n.title, text: n.body[0] }); } catch (e) {} }
  else toast('Link copied to clipboard');
}

// ================= Start =================
updateBadges(); renderLF(); renderReq(); renderComp(); renderNews();
go('splash');
