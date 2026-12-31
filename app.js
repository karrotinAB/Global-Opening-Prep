import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, initializeAuth, inMemoryPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, where, limit,
  writeBatch, collectionGroup, serverTimestamp, arrayUnion, arrayRemove, deleteField, getDocs, getDoc, getCountFromServer, startAfter, FieldPath, documentId
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getStorage, ref as sRef, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyDOvpyvRuCnq9YnLnFRqVdc8bryL4q-SFs",
  authDomain: "global-opening-prep.firebaseapp.com",
  projectId: "global-opening-prep",
  storageBucket: "global-opening-prep.firebasestorage.app",
  messagingSenderId: "981145496504",
  appId: "1:981145496504:web:cc191935d21fdbed28fd4d"
};

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);
const st = getStorage(fb);

/* ---------- 공통 ---------- */
// 헤더 매대명은 사전에 두지 않음: 매번 달라서 도면 번역(VMD 도면)에서 가져옴. 팀명은 가져온 POG에서 자동으로 채움
const CATS = ['카테고리', '매대타입', '고리타입', '선반/파이프', '집기', '팀명'];
// 계정 레벨. roles/{이메일} 문서가 없으면 'finder' (제품 찾기만)
const LEVELS = { admin: '관리자', pog: 'POG팀', vmd: 'VMD팀', interior: '인테리어팀', global: '글로벌사업부', buyer: '바이어', finder: '제품 찾기만', editor: '편집 (예전 레벨)', none: '권한 없음', blocked: '접속 막힘' };
const ASSIGNABLE = ['admin', 'pog', 'vmd', 'interior', 'global', 'buyer', 'finder', 'none']; // editor는 예전 레벨: 그대로 동작하지만 새로 고를 수는 없음. none = 이 사이트는 못 씀 (수출서류 사이트만 쓰는 계정)
// 레벨마다 볼 수 있는 화면(views)과 편집할 수 있는 부분(edit). 진짜 차단은 firestore.rules / storage.rules가 함
const STAFF_VIEWS = ['home', 'schedule', 'stores', 'barcodes', 'drawing', 'dw-up', 'dw-tr', 'dw-online', 'pog-home', 'pog-make', 'pog-trans', 'pog-online', 'pog-fxd', 'pog-fxdtr', 'pog-fxdon', 'glossary', 'finder'];
const ALL_EDIT = ['calc', 'stores', 'barcodes', 'drawing', 'drawing-trans', 'pog-make', 'pog-trans', 'glossary', 'glossary-add', 'glossary-make'];
// glossary-make = 선반/파이프·집기 '제작필요' 체크만 (POG팀도 · 사용자)
// glossary-add = 용어 사전에 새 단어 넣기만 (POG팀도 · 사용자). 이미 있는 단어 고치기·지우기는 glossary (글사부·관리자)
const ACCESS = {
  admin: { views: [...STAFF_VIEWS, 'accounts'], edit: ALL_EDIT },
  pog: { views: STAFF_VIEWS.filter(v => !['dw-tr', 'pog-trans', 'pog-fxdtr'].includes(v)), edit: ['pog-make', 'glossary-add', 'glossary-make'] },
  vmd: { views: STAFF_VIEWS, edit: ['drawing'] },
  interior: { views: STAFF_VIEWS, edit: ['drawing'] }, // 인테리어팀: VMD팀과 같은 권한 (사용자). 오픈 스케줄은 자기 부서 줄만
  global: { views: STAFF_VIEWS, edit: ['calc', 'stores', 'barcodes', 'drawing-trans', 'pog-trans', 'glossary', 'glossary-add', 'glossary-make'] },
  buyer: { views: ['home', 'drawing', 'dw-online', 'pog-home', 'pog-online', 'pog-fxdon', 'finder'], edit: [] }, // 온라인 집기도면도 (사용자) // 최종본만 (규칙에서도 막음)
  finder: { views: ['finder'], edit: [] },
  editor: { views: STAFF_VIEWS, edit: ALL_EDIT },
  none: { views: [], edit: [] },    // 관리자가 만들지 않은(레벨 문서가 없는) 계정: 아무것도 못 봄
  blocked: { views: [], edit: [] }, // 관리자가 접속을 막은 계정
};
const access = () => ACCESS[state.level] || ACCESS.none;
// 바이어 계정: roles 문서의 prefix(매장코드 앞 4자리)와 같은 매장의 최종 POG·도면만 봄. pogs·drawings 문서에 storePrefix를 같이 저장
const codePrefix = code => String(code ?? '').trim().slice(0, 4);
const canSee = v => access().views.includes(v);
const canEdit = area => access().edit.includes(area);
const isStaff = () => canSee('glossary'); // 내부 직원 (초안 POG·용어 사전을 볼 수 있음)
function applyAccess() {
  $$('[data-view], [data-go]').forEach(el => el.classList.toggle('hidden', !canSee(el.dataset.view || el.dataset.go)));
  $$('[data-edit]').forEach(el => el.classList.toggle('hidden', !canEdit(el.dataset.edit)));
  $('#subnav').classList.toggle('hidden', !canSee('pog-make'));
  // 보이는 타일이 2개 이하(바이어 POG 화면 등)면 가운데로 2칸 (사용자)
  $$('.tiles').forEach(t => t.classList.toggle('few', [...t.children].filter(c => c.classList.contains('tile') && !c.classList.contains('hidden')).length <= 2));
  $('#subnav-dw').classList.toggle('hidden', !canSee('dw-up'));
  $$('[data-staff]').forEach(el => el.classList.toggle('hidden', !isStaff()));
  $$('[data-admin]').forEach(el => el.classList.toggle('hidden', state.level !== 'admin')); // 관리자만 보이는 버튼
  buyerShortcuts();
}
// 바이어: 처음 화면 타일·상단 메뉴의 '도면'/'POG'가 바로 온라인 도면/온라인 POG로 (사용자). 다른 계정은 원래대로
function buyerShortcuts() {
  const buyer = state.level === 'buyer';
  const set = (el, attr, to, label) => {
    if (!el) return;
    const lab = el.querySelector('span') || el;
    el.dataset.orig ||= el.dataset[attr]; el.dataset.origLabel ||= lab.textContent;
    el.dataset[attr] = buyer ? to : el.dataset.orig;
    lab.textContent = buyer ? label : el.dataset.origLabel;
    el.classList.toggle('hidden', !canSee(el.dataset[attr]));
  };
  set($('#v-home .tile[data-orig="drawing"]') || $('#v-home .tile[data-go="drawing"]'), 'go', 'dw-online', '온라인 도면');
  // POG는 바로가기 없이 POG 화면으로 → 온라인 POG · 온라인 집기도면 타일만 보임 (사용자)
  set($('#nav button[data-orig="drawing"]') || $('#nav button[data-view="drawing"]'), 'view', 'dw-online', '1. 도면'); // 상단 메뉴에는 '온라인' 글자 없이 (사용자)

}
const CANVAS_W = 558, CANVAS_H = 930; // 폭 = 페이지 794 - 여백 28 - 간격 12 - 집기 칸 196 (양옆 빈 여백 없이 · 사용자)
// 집기 칸을 아래로 (가로) 놓은 페이지: 그림은 넓게·낮게 (사용자: 집기 입력 칸 세로/가로)
const CANVAS_HW = 766, CANVAS_HH = 720; // 폭 = 페이지 794 - 여백 28

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
let toastTimer;
function toast(msg, action) { // action = [버튼 글자, 누르면 할 일] (예: 되돌리기)
  const t = $('#toast'); t.replaceChildren(msg);
  if (action) t.append(h('button', { class: 'toast-act', onclick: () => { t.classList.remove('on'); action[1](); } }, action[0]));
  t.classList.add('on'); t.classList.toggle('act', !!action);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), action ? 7000 : 2600);
}
// 예 / 아니오 창 (닫으면 null)
function askYesNo(title, text) {
  return new Promise(res => {
    let done = false; const fin = v => { if (done) return; done = true; close(); res(v); };
    const close = modal(h('div', { class: 'yn-pop' }, h('h3', {}, title), text ? h('p', { class: 'mut', style: 'white-space:pre-line' }, text) : null,
      h('div', { class: 'modal-act' }, h('button', { class: 'btn ghost', onclick: () => fin(false) }, '아니오'), h('button', { class: 'btn primary', onclick: () => fin(true) }, '예'))));
    const bg = $$('#modal-root .modal-bg').at(-1); bg?.addEventListener('click', e => { if (e.target === bg) fin(null); });
    bg?.querySelector('.modal-x')?.addEventListener('click', () => fin(null));
  });
}
function modal(content, { wide = false } = {}) {
  const root = $('#modal-root');
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'modal-bg', onclick: e => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('button', { class: 'modal-x', onclick: close }, '×'), content));
  root.append(wrap);
  return close;
}
const catName = t => (t || '').replace(/^\d+\s*/, '');
const fmtDate = ts => {
  const d = ts?.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
  return d && !isNaN(d) ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : '';
};
// POG 원본 이름. 칸이 여러 개인 매대는 '(1/2)'처럼 몇 번째 칸인지 붙임
const origName = fx => (fx.mdName || '') + (fx.bayCount > 1 ? ` (${fx.bayNo}/${fx.bayCount})` : '');
const displayName = fx => fx.kind === 'free' ? (fx.headerName || '추가 페이지') : (fx.headerName || origName(fx));
const glossaryOf = cat => state.glossary.filter(g => g.cat === cat).sort((a, b) => (a.ko || '').localeCompare(b.ko || '', 'ko'));

// 사이트 글자 언어 (바이어·제품 찾기 계정). 아래 '사이트 글자 언어' 부분 참고
const UI = { lang: 'ko' };
try { const s0 = localStorage.getItem('uiLang'); if (['ko', 'en', 'ja', 'es', 'ru'].includes(s0)) UI.lang = s0; } catch { }
const state = {
  user: null, level: null, myName: '', view: 'home', roles: [], glLang: '', stores: [], dwMap: new Map(),
  pogs: [], managers: [], glossary: [], glCat: CATS[0],
  currentPog: null, fixtures: new Map(), pageEls: new Map(), lockKey: null, unsubPog: null, unsubFx: null,
  viewer: { unsubPog: null, unsubFx: null, pog: null, fixtures: [] },
};

let edThumbs, vwThumbs, trThumbs; // 아래 썸네일 함수가 정의된 뒤 만들어짐

/* ---------- 로그인 ---------- */
let unsubRole = null;
onAuthStateChanged(auth, user => {
  state.user = user;
  unsubRole?.(); unsubRole = null;
  stopListeners(); setLevel(null);
  $('#login').classList.toggle('hidden', !!user);
  $('#app').classList.toggle('hidden', !user);
  if (!user) return;
  state.view = 'home'; // 로그인하면 늘 처음 화면부터 (사용자: 바이어가 로그인했는데 POG 화면이 떴음 — 로그아웃 전 화면이 남아 있었음)
  state.myName = ''; showMe();
  // 내 레벨을 읽고, 관리자가 바꾸면 바로 반영
  unsubRole = onSnapshot(doc(db, 'roles', user.email.toLowerCase()),
    d => {
      const lv = d.data()?.level;
      if (!d.exists()) console.warn(`roles/${user.email.toLowerCase()} 문서가 없어서 아무 화면도 열지 않아요 (계정 관리에서 레벨을 받아야 해요)`);
      else if (!LEVELS[lv]) console.warn(`roles/${user.email.toLowerCase()}의 level 값 '${lv}'을 알 수 없어요`);
      state.myName = String(d.data()?.name || '').trim(); showMe();
      const pf = String(d.data()?.prefix || '').trim();
      if (pf !== state.prefix) { state.prefix = pf; if (state.level === 'buyer') { stopListeners(); startListeners(); } }
      setLevel(LEVELS[lv] && d.exists() ? lv : 'none');
    },
    e => {
      setLevel('none');
      alert(`계정 레벨을 읽지 못했어요.\n(${e.code || e.message})\n\nFirebase 콘솔 → Firestore Database → 규칙 탭에 firestore.rules 내용이 게시돼 있는지 확인해주세요.`);
    });
});
function setLevel(lv) {
  if (lv === state.level) return;
  state.level = lv;
  document.body.dataset.level = lv || '';
  $('#me-level').textContent = lv ? LEVELS[lv] : '';
  if (!lv) return;
  applyAccess(); initUiLang();
  stopListeners(); if (access().views.length) startListeners();
  $('#na-msg').textContent = lv === 'blocked' ? '관리자가 이 계정의 접속을 막았어요. 다시 쓰려면 관리자에게 말해주세요.' : '아직 사용 권한이 없는 계정이에요. 관리자에게 계정 관리에서 레벨을 받아주세요.';
  go(state.view);
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('#login-err').textContent = '';
  try { await signInWithEmailAndPassword(auth, $('#login-email').value.trim(), $('#login-pw').value); }
  catch { $('#login-err').textContent = '로그인 실패: 이메일 또는 비밀번호를 확인해주세요.'; }
});
$('#logout').onclick = () => signOut(auth);
auth.languageCode = 'ko'; // 비밀번호 재설정 메일을 한국어로
$('#login-forgot').onclick = async e => {
  e.preventDefault();
  const email = (prompt('가입한 이메일을 넣어주세요. 비밀번호를 바꾸는 메일을 보내드려요.', $('#login-email').value.trim()) || '').trim();
  if (!email) return;
  try { await sendPasswordResetEmail(auth, email); alert(`${email}(으)로 비밀번호 재설정 메일을 보냈어요.\n메일의 링크를 눌러 새 비밀번호를 정해주세요. (안 보이면 스팸함도 확인해주세요)`); }
  catch (err) { alert(err.code === 'auth/invalid-email' ? '이메일 형식이 맞지 않아요.' : '메일을 보내지 못했어요: ' + (err.code || err.message)); }
};
// 화면에 보일 이름 = roles 문서의 name (수출서류 아카이빙 사이트와 같음). 없으면 이메일 앞부분
const myName = () => state.myName || me().split('@')[0];
// 기록에 보일 이름: 남길 때 저장한 이름 → (관리자는) 계정 목록의 이름 → 이메일 앞부분
const nameOf = (email, saved) => saved || state.roles.find(r => r.id === String(email || '').toLowerCase())?.name || String(email || '').split('@')[0];
function showMe() { $('#me-email').textContent = state.user ? myName() : ''; $('#me-email').title = state.user?.email || ''; }
// 이름은 관리자만 계정 관리 '이름' 칸에서 정함 (사용자: 일반 계정에는 '이름 바꾸기' 안 보이게)
// 내 비밀번호 바꾸기 (지금 비밀번호 확인 → 새 비밀번호)
$('#btn-pw').onclick = () => {
  const cur = h('input', { type: 'password', placeholder: '지금 비밀번호', autocomplete: 'current-password' });
  const n1 = h('input', { type: 'password', placeholder: '새 비밀번호 (6자 이상)', autocomplete: 'new-password' });
  const n2 = h('input', { type: 'password', placeholder: '새 비밀번호 한 번 더', autocomplete: 'new-password' });
  const err = h('div', { class: 'err' }), go_ = h('button', { class: 'btn primary', type: 'submit' }, '바꾸기');
  const form = h('form', { class: 'pw-form' }, h('h3', {}, '비밀번호 바꾸기'), cur, n1, n2, err, h('div', { class: 'modal-act' }, go_));
  const close = modal(form);
  form.onsubmit = async ev => {
    ev.preventDefault(); err.textContent = '';
    if (n1.value.length < 6) { err.textContent = '새 비밀번호는 6자 이상이에요.'; return; }
    if (n1.value !== n2.value) { err.textContent = '새 비밀번호 두 칸이 달라요.'; return; }
    go_.disabled = true;
    try {
      const u = auth.currentUser || state.user;
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur.value));
      await updatePassword(u, n1.value);
      close(); toast('비밀번호를 바꿨어요');
    } catch (e2) { err.textContent = /wrong-password|invalid-credential/.test(e2.code || '') ? '지금 비밀번호가 맞지 않아요.' : '바꾸지 못했어요: ' + (e2.code || e2.message); go_.disabled = false; }
  };
  cur.focus();
};

/* ---------- 실시간 구독 ---------- */
let unsubs = [];
function startListeners() {
  stopListeners();
  // 바이어·매장 계정은 최종 POG만 읽을 수 있음 (규칙도 같음). 정렬은 여기서 (색인 없이)
  const buyer = state.level === 'buyer';
  const pq = isStaff() ? query(collection(db, 'pogs'), orderBy('createdAt', 'desc'))
    : buyer ? query(collection(db, 'pogs'), where('status', '==', 'final'), where('storePrefix', '==', state.prefix || '#'))
    : query(collection(db, 'pogs'), where('status', '==', 'final'));
  if (buyer && !state.prefix) toast('이 바이어 계정에 매장코드 4자리가 없어서 볼 수 있는 매장이 없어요. 관리자에게 알려주세요.');
  if (!isStaff()) unsubs.push(onSnapshot(buyer ? query(collection(db, 'drawings'), where('status', '==', 'final'), where('storePrefix', '==', state.prefix || '#')) : query(collection(db, 'drawings'), where('status', '==', 'final')), s => {
    state.dwMap = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    renderDwList(); renderFdStores();
  }, e => toast('도면 목록을 읽지 못했어요: ' + e.code)));
  unsubs.push(onSnapshot(pq, s => {
    state.pogs = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    renderPogList(); renderOnlineList(); renderTrList(); renderSchedule(); scheduleTeamSync(); fillPrefixes(); renderFdStores(); renderFxdList();
    if (fxd.pogId && state.view?.startsWith('pog-fxd')) renderFxd(); // 집기도면: 위치·크기가 바뀌면 다시 그림
  }, e => toast('POG 목록을 읽지 못했어요: ' + e.code)));
  if (state.level === 'admin') unsubs.push(onSnapshot(collection(db, 'roles'), s => {
    state.roles = s.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAccounts();
  }));
  if (!isStaff()) return; // 바이어·매장 계정: 사전·담당자는 필요 없음
  subSchedule();
  unsubs.push(onSnapshot(collection(db, 'stores'), s => {
    state.stores = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.code).localeCompare(String(b.code)));
    renderStores(); renderSchedule(); renderDwList(); renderPogList(); renderOnlineList(); renderTrList(); renderFxdList(); if (tr.pog) subTrDw(); fillPrefixes();
  }, e => toast('매장 목록을 읽지 못했어요: ' + e.code)));
  unsubs.push(onSnapshot(collection(db, 'drawings'), s => {
    state.dwMap = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    renderStores(); renderSchedule(); renderDwList(); fillPrefixes(); renderFdStores();
  }, () => { }));
  unsubs.push(onSnapshot(query(collection(db, 'managers'), orderBy('name')), s => {
    state.managers = s.docs.map(d => ({ id: d.id, ...d.data() }));
    refreshManagerSelect(); renderMgrAdmin();
  }));
  unsubs.push(onSnapshot(collection(db, 'glossary'), s => {
    state.glossary = s.docs.map(d => ({ id: d.id, ...d.data() }));
    glLoaded = true;
    refreshGlossaryLists(); renderGlossary(); scheduleTeamSync(); renderTr();
  }));
}
function stopListeners() { unsubs.forEach(u => u()); unsubs = []; closePog(); closeViewer(); closeTr(); closeDw(); }

/* ---------- 메뉴 이동 ---------- */
const secOf = v => v.startsWith('dw-') ? 'dw' : v.startsWith('pog-fxd') ? 'fxd' : v; // 도면 업로드·번역·온라인 도면은 같은 화면(#v-dw)
function go(v) {
  if (!$('#v-' + secOf(v))) v = 'home';
  if (!canSee(v)) v = canSee('home') ? 'home' : canSee('finder') ? 'finder' : 'noaccess';
  state.view = v;
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === v || (!!b.dataset.group && v.startsWith(b.dataset.group))));
  if (window.innerWidth <= 700) { const on = [...$$('#nav button.on')].pop(), nav = $('#nav'); if (on && nav) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2); }
  // 1. 도면 / 2. POG를 누르면 (그 아래 화면 포함) 메뉴에 그 메뉴와 하위 메뉴만 보임 (사용자, Korea-Store-Prep와 같게)
  const gPog = v.startsWith('pog-'), gDw = v === 'drawing' || v.startsWith('dw-');
  $('#subnav').classList.toggle('on', gPog);
  $('#subnav').dataset.mode = v.startsWith('pog-fxd') ? 'fxd' : v === 'pog-home' ? 'all' : 'pog'; // 집기도면 화면이면 집기도면 탭만, POG 화면이면 POG 탭만 (사용자). POG 고르기 화면은 모두
  $('#subnav-dw').classList.toggle('on', gDw);
  $('#nav').classList.toggle('grp-pog', gPog && !$('#subnav').classList.contains('hidden'));
  $('#nav').classList.toggle('grp-dw', gDw && !$('#subnav-dw').classList.contains('hidden'));
  // PC 왼쪽 메뉴: 처음 화면·도면/POG 고르기에서만 보이고, 안쪽 화면에 들어가면 숨김 → 위쪽 '☰ 메뉴'로 잠깐 열기 (사용자, Korea-Store-Prep와 같게)
  document.body.classList.toggle('nav-hide', !['home', 'drawing', 'pog-home', 'noaccess'].includes(v));
  document.body.classList.remove('nav-peek');
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + secOf(v)));
  if (v.startsWith('dw-')) setDwMode({ 'dw-up': 'up', 'dw-tr': 'tr', 'dw-online': 'on' }[v]);
  if (v.startsWith('pog-fxd')) setFxdMode(v);
  window.scrollTo(0, 0);
  if (v === 'finder') { if (!fd.langSet && !isStaff()) fd.lang = contentFor(['English', ...Object.keys(fd.trs || {})]) || 'English'; fdStep(1); renderFdStores(); } // 제품 찾기는 늘 매장 고르기부터 (바이어는 영어부터)
  if (v === 'schedule') renderSchedule();
  if (v === 'barcodes') { bcCount(); bcList(true); } else bcReport([], '', 0); // 건너뛴 줄 알림은 이 화면을 나가면 사라짐
}
$$('#nav button').forEach(b => b.onclick = () => go(b.dataset.view));
$('#nav-toggle').onclick = e => { e.stopPropagation(); document.body.classList.toggle('nav-peek'); };
document.addEventListener('click', e => { if (document.body.classList.contains('nav-peek') && !e.target.closest('#nav, #nav-toggle')) document.body.classList.remove('nav-peek'); });
// 휴대폰: A4 페이지(794px)를 화면 폭에 맞게 줄이는 비율 (style.css의 zoom: var(--pz))
// 상단 메뉴 실제 높이 → CSS --top (휴대폰에서는 메뉴가 두 줄이라 52px보다 큼). 화면 높이 계산에 씀
{ const tb = document.querySelector('.topbar'); const setTop = () => { const hgt = tb && tb.offsetHeight; if (hgt) document.documentElement.style.setProperty('--top', hgt + 'px'); };
  if (tb && window.ResizeObserver) new ResizeObserver(setTop).observe(tb); window.addEventListener('resize', setTop); setTop(); }
/* 화면 높이 --vh를 실제 보이는 높이로 직접 잼 (사용자: 아이패드 가로에서 화면 전체가 위아래로 스크롤됨)
   PC 80% 크기(html zoom)일 때 100vh를 zoom으로 나누는 계산이 사파리에서는 맞지 않아 화면보다 길어졌음.
   화면에 딱 붙인 투명 칸(position: fixed; top·bottom 0)의 높이 = 지금 zoom 기준 화면 높이 → 브라우저와 상관없이 맞음 */
{ const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none;';
  document.body.append(probe);
  const setVh = () => { const hgt = probe.offsetHeight; if (hgt > 100) document.documentElement.style.setProperty('--vh', hgt + 'px'); };
  setVh(); window.addEventListener('resize', setVh); window.addEventListener('orientationchange', () => setTimeout(setVh, 300));
  window.visualViewport?.addEventListener('resize', setVh); }
/* 좁은 화면(아이패드 세로·휴대폰, 900px 이하): 오른쪽 편집 패널을 화면 아래 서랍으로 (사용자: 세로로 보면 나누기·합치기가 없음)
   서랍 위 손잡이 '🛠 편집 도구 ▼/▲'로 접고 펴기 (body.drawer-closed, 브라우저에 기억). 보이는 패널이 있을 때만 body.has-drawer */
{ const tg = document.createElement('button'); tg.type = 'button'; tg.id = 'drawer-tg'; document.body.append(tg);
  let closed = true; try { closed = localStorage.getItem('drawerClosed') !== '0'; } catch { } // 처음엔 닫힘 (작은 버튼만)
  const paint = () => { document.body.classList.toggle('drawer-closed', closed); tg.textContent = closed ? '🛠 편집 도구' : '✕ 닫기'; };
  tg.onclick = () => { closed = !closed; try { localStorage.setItem('drawerClosed', closed ? '1' : '0'); } catch { } paint(); };
  const check = () => { const on = window.innerWidth <= 900 && [...document.querySelectorAll('.side-edit')].some(el => el.parentElement?.offsetParent && el.childElementCount && !el.classList.contains('hidden')); document.body.classList.toggle('has-drawer', on); };
  paint(); const mo = new MutationObserver(() => requestAnimationFrame(check));
  document.querySelectorAll('.side-edit').forEach(el => mo.observe(el, { childList: true, attributes: true, attributeFilter: ['class'] }));
  document.querySelectorAll('section.view, main > section, [id^="v-"]').forEach(el => mo.observe(el, { attributes: true, attributeFilter: ['class', 'hidden'] }));
  window.addEventListener('resize', check); setInterval(check, 1500); check(); }
const setPz = () => document.documentElement.style.setProperty('--pz', String(Math.min(1, (window.innerWidth - 16) / 794)));
setPz(); window.addEventListener('resize', setPz);
$$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
$('#btn-accounts').onclick = () => go('accounts');

/* ---------- 저장 (디바운스) ---------- */
const timers = {}; let pending = 0;
function setSaving() {
  for (const el of [$('#ed-saving'), $('#tr-saving'), $('#dw-saving')]) if (el) el.textContent = pending > 0 ? '저장 중…' : '저장됨';
}
const queued = {}; // 기다리는 저장 (되돌리기 전에 먼저 저장해 둠)
function queueWrite(key, fn) {
  if (!timers[key]) { pending++; setSaving(); }
  clearTimeout(timers[key]);
  queued[key] = fn;
  timers[key] = setTimeout(() => runQueued(key), 500);
}
async function runQueued(key) {
  const fn = queued[key]; clearTimeout(timers[key]); delete timers[key]; delete queued[key];
  if (!fn) return;
  try { await fn(); } catch (e) { toast('저장 실패: ' + e.message); }
  pending--; setSaving();
}
const flushWrites = () => Promise.all(Object.keys(queued).map(runQueued));
const pendingKey = key => !!timers[key];
// gk = 되돌리기 묶음 이름 (여러 칸을 한 번에 바꿀 때 같은 이름이면 한 번에 되돌림)
const saveFx = (pogId, fxId, f, v, gk) => { track(pogId, fxId, [f], gk || `${fxId}|${f}`); queueWrite(`${fxId}|${f}`, () =>
  updateDoc(doc(db, 'pogs', pogId, 'fixtures', fxId), { [f]: v, updatedAt: serverTimestamp(), updatedBy: state.user.email })); };
const savePog = (pogId, f, v) => { track(pogId, '__pog', [f], `__pog|${f}`); queueWrite(`${pogId}|${f}`, () =>
  updateDoc(doc(db, 'pogs', pogId), { [f]: v, updatedAt: serverTimestamp() })); };

/* ---------- 수정 기록 (사용자): 누가 무엇을 무엇으로 고쳤는지 ----------
   pogs/{id}/logs = { fx: 페이지 id('__cover' = 표지·고정 문구), area: make|trans, lang?, field, act?, from, to, by, at }
   drawings/{id}/logs = { vId, gid?, x?, y?(SVG 단위, 도면 확대 구역 거르기용), area: up|dwtr, lang?, field, act?, from, to, by, at }
   같은 칸을 계속 고치면 4초 동안 모아서 한 줄 (처음 값 → 마지막 값). 같으면 안 남김 */
const LOG_F = {
  headerName: '매대명', fixtureType: '매대 타입', hookType: '고리타입', hookCount: '고리 갯수', sp: '선반/파이프', shelfPipe: '선반/파이프',
  extras: '이외집기', otherFixtures: '기타 메모', manager: '담당자', notes: '메모 상자', itemZ: '제품 앞뒤', order: '페이지 순서', merged: '매대 붙이기',
  mergedInto: '붙인 곳', drawingRef: '도면 매대 연결', items: '제품', props: '집기', coverTitle: '표지 제목', hooks: '쓸 고리', cat: '카테고리',
  memo: '메모', crop: '저장 구역', tr: '번역', groups: '매대명 묶음', outsideItems: '매대 밖 제품', area: '평수',
  blocks: '매대 나누기 묶음', cut: '매대 자르기', base: '원래 매대 위치·크기', info: '집기 정보 칸', mdName: 'POG 사이트 매대', teamName: '카테고리(팀명)',
};
// 기록에 안 남기는 칸 (화면에 이름이 없는 내부 값 · 사용자: 기록이 너무 복잡하다고 함)
const LOG_HIDE = new Set(['order', 'frame', 'panels', 'board', 'src', 'mdidx', 'bayNo', 'bayCount', 'itemCount', 'shelfCount', 'pipeCount', 'shelfPipe', 'fixtureCount', 'regrabbedAt', 'updatedAt', 'updatedBy', 'outsideItems', 'kind']);
const logLabel = (f = '') => LOG_F[f] || LABELS_KO[f] || (f.startsWith('x_') ? '이외집기 줄' : f.startsWith('n_') ? '글상자' : f);
function logShort(f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return '';
  if (Array.isArray(v) && !v.length) return '';
  if (typeof v === 'boolean') return v ? '넣음' : '뺌';
  if (f === 'items') return `제품 ${v.length}개`;
  if (f === 'props') return `선반·파이프 ${v.length}개`;
  if (f === 'blocks') return `묶음 ${v.length}개` + v.map((b, i) => { const kx = b.sx ?? b.s ?? 1, ky = b.sy ?? b.s ?? 1, t = [(b.dx || b.dy) ? '옮김' : '', kx !== 1 || ky !== 1 ? `크기 ${Math.round(kx * 100)}%` : ''].filter(Boolean).join('·'); return t ? ` · ${i + 1}: ${t}` : ''; }).join('');
  if (f === 'cut') return '잘라냄';
  if (f === 'itemZ') return `제품 ${Object.keys(v).length}개 순서 바꿈`;
  if (f === 'base') { const kx = v.sx ?? v.s ?? 1, ky = v.sy ?? v.s ?? 1; return [(v.dx || v.dy) ? '옮김' : '', kx !== 1 || ky !== 1 ? `크기 ${Math.round(kx * 100)}%` + (ky !== kx ? ` × ${Math.round(ky * 100)}%` : '') : ''].filter(Boolean).join(' · ') || '처음 상태'; }
  if (f === 'merged') return v.map(id => { const x = state.fixtures?.get(id); return x ? displayName(x) : '매대'; }).join(', ');
  if (f === 'mergedInto') { const x = state.fixtures?.get(v); return x ? displayName(x) : '다른 페이지'; }
  if (f === 'order') return `${Math.round(v * 10) / 10}번째`;
  if (f === 'teamName') return catName(v);
  if (f === 'notes' && Array.isArray(v)) return `${v.length}개 (글: ${v.filter(n => n.t === 'text').map(n => n.text).filter(Boolean).join(' / ').slice(0, 60)})`;
  if ((f === 'sp' || f === 'extras') && Array.isArray(v)) return v.map(x => `${x.name || ''}${x.qty ? ' × ' + x.qty : ''}`).join(', ');
  if (Array.isArray(v)) return `${v.length}개`;
  if (f === 'drawingRef') return v.ko || '';
  if (f === 'tr' && typeof v === 'object') return [v.text, (v.dx || v.dy) ? '위치 옮김' : '', v.sc && v.sc !== 1 ? `크기 ${Math.round(v.sc * 100)}%` : ''].filter(Boolean).join(' · ');
  if (f === 'crop' && typeof v === 'object') return '구역 정함';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 120 ? s.slice(0, 117) + '…' : s;
}
const logBuf = new Map();
function logEdit(path, key, info, before, afterFn) {
  let b = logBuf.get(key);
  if (!b) { b = { path, info, before: structuredClone(before ?? null) }; logBuf.set(key, b); }
  b.afterFn = afterFn; clearTimeout(b.t);
  b.t = setTimeout(() => flushLog(key), 4000);
}
function flushLog(key) {
  const b = logBuf.get(key); if (!b) return; logBuf.delete(key); clearTimeout(b.t);
  const f = b.info.field, after = b.afterFn(), from = logShort(f, b.before), to = logShort(f, after);
  if (from === to) return;
  const det = logDetail(f, b.before, after);
  addLog(b.path, { ...b.info, from, to, ...(det ? { d: det } : {}) });
}
// 줄을 눌렀을 때 보여줄 자세한 내용 (사용자: 구글 문서 수정 기록처럼). 추가·빠짐 목록, 긴 글은 전체
function logDetail(f, a, b) {
  const cut = (arr, n = 40) => arr.slice(0, n);
  const lab = o => o?.name ? `${o.name}${o.code ? ` [${o.code}]` : ''}` : o?.kind || o?.text || '';
  if (['items', 'props', 'notes', 'sp', 'extras'].includes(f) && (Array.isArray(a) || Array.isArray(b))) {
    const A = Array.isArray(a) ? a : [], B = Array.isArray(b) ? b : [];
    const key = o => f === 'items' ? `${o.code}|${o.id}` : String(o.id ?? JSON.stringify(o));
    const ka = new Map(A.map(o => [key(o), o])), kb = new Map(B.map(o => [key(o), o]));
    const add = B.filter(o => !ka.has(key(o))), del = A.filter(o => !kb.has(key(o)));
    const chg = B.filter(o => ka.has(key(o)) && JSON.stringify(ka.get(key(o))) !== JSON.stringify(o));
    const show = o => f === 'notes' ? ({ box: '네모', text: `글상자 '${o.text || ''}'`, arrow: '화살표', img: '사진' }[o.t] || '메모') : f === 'sp' || f === 'extras' ? `${o.name || ''}${o.qty ? ' × ' + o.qty : ''}` : lab(o);
    // gone = 지워진 것 자체 (사용자: 기록을 누르면 사라진 것의 잔상을 보여주기)
    const gone = f === 'items' ? del.slice(0, 120).map(o => ({ code: o.code, name: o.name, img: o.img || '', x: o.x, y: o.y, w: o.w, h: o.h }))
      : f === 'props' ? del.slice(0, 60).map(o => ({ kind: o.kind || '', x: o.x, y: o.y, w: o.w, h: o.h || 4 }))
      : f === 'notes' ? del.slice(0, 30).map(o => ({ ...o, path: undefined })) : undefined;
    return { add: cut(add.map(show)), del: cut(del.map(show)), chg: chg.length, codes: f === 'items' ? cut(add.map(o => o.code), 80) : undefined, ...(gone?.length ? { gone } : {}) };
  }
  const s = v => v == null ? '' : typeof v === 'object' ? '' : String(v);
  if ((s(a).length > 110 || s(b).length > 110)) return { full: [s(a).slice(0, 2000), s(b).slice(0, 2000)] };
  return null;
}
// 지운 페이지의 잔상 (제품 사진·위치, 선반, 메모 글)
const ghostPage = f => ({ name: displayName(f), kind: f.kind || '', team: catName(f.teamName || ''), mdName: f.mdName || '',
  items: (f.items || []).slice(0, 250).map(o => ({ code: o.code, name: o.name, img: o.img || '', x: o.x, y: o.y, w: o.w, h: o.h })),
  props: (f.props || []).slice(0, 80).map(o => ({ kind: o.kind || '', x: o.x, y: o.y, w: o.w, h: o.h || 4, color: o.color || '' })),
  notes: (f.notes || []).filter(n => n.t === 'text' && n.text).slice(0, 20).map(n => n.text) });
// 잔상 그림: 지워진 제품·선반을 흐리게 + 빨간 점선 (기록 창 안)
function ghostView(items, props, label) {
  const fx = { id: 'ghost', items: items || [], props: props || [], panels: [] };
  const wrap = h('div', { class: 'ld-ghost' }, buildCanvas(fx, 300, 200, null, { lazy: true }), h('span', { class: 'ld-ghost-tag' }, label));
  return wrap;
}
function addLog(path, entry) {
  if (!state.user) return;
  if (entry.d) entry = { ...entry, d: JSON.parse(JSON.stringify(entry.d)) }; // 안쪽 undefined 빼기 (Firestore가 못 받음)
  addDoc(collection(db, ...path, 'logs'), { ...Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)), by: me(), byName: myName(), at: serverTimestamp() }).catch(e => console.warn('수정 기록을 남기지 못했어요', e.code || e));
}
window.addEventListener('beforeunload', () => [...logBuf.keys()].forEach(flushLog));
const flushLogs = () => [...logBuf.keys()].forEach(flushLog);
// 기록 창: rows = 문서 데이터 배열 (최신 먼저)
const logVal = s => s === '{}' || s === '[]' ? '' : s; // 예전 기록의 빈 값
// 줄을 누르면 그 아래에 자세한 내용 (사용자: 구글 문서 수정 기록처럼). opt.where(r) = 어느 페이지인지 글, opt.go(r) = 그 자리로 가서 표시
function logDetailBox(r, opt) {
  const d = r.d || {}, kids = [];
  const list = (t, arr, cls) => arr?.length ? h('div', { class: 'ld-sec ' + cls }, h('b', {}, t), h('ul', {}, ...arr.map(x => h('li', {}, x)))) : null;
  if (opt.where) { const w = opt.where(r); if (w) kids.push(h('div', { class: 'ld-where' }, '📄 ', w)); }
  kids.push(h('div', { class: 'ld-what' }, (r.lang ? `[${r.lang}] ` : '') + (r.act || logLabel(r.field)) + (r.what ? ` · ${r.what}` : '')));
  if (d.full) kids.push(h('div', { class: 'ld-full' }, h('div', {}, h('span', { class: 'mut' }, '전: '), h('s', {}, d.full[0] || '(없음)')), h('div', {}, h('span', { class: 'mut' }, '후: '), h('b', {}, d.full[1] || '(없음)'))));
  else if (!(r.act && !r.from && !r.to)) kids.push(h('div', { class: 'ld-full' }, h('s', { class: 'mut' }, logVal(r.from) || '(없음)'), ' → ', h('b', {}, logVal(r.to) || '(없음)')));
  kids.push(list('추가', d.add, 'add'), list('빠짐', d.del, 'del'));
  // 잔상 (사용자): 지워진 제품·선반·메모·페이지를 흐리게 보여줌
  if (d.page) kids.push(h('div', { class: 'ld-sec del' }, h('b', {}, `지워진 페이지 '${d.page.name}'`), d.page.mdName ? h('div', { class: 'mut' }, `POG 원본: ${d.page.mdName}${d.page.team ? ' · ' + d.page.team : ''} · 제품 ${d.page.items.length}개`) : null,
    d.page.items.length || d.page.props.length ? ghostView(d.page.items, d.page.props, '삭제됨') : null,
    d.page.notes?.length ? h('div', { class: 'mut' }, '글상자: ' + d.page.notes.join(' / ')) : null,
    h('div', { class: 'mut' }, '되살리려면 POG 만들기에서 Ctrl+Z (그 자리에서 바로) 또는 \'↻ 다시 가져오기 → 추가하기\'')));
  if (d.gone?.length && (r.field === 'items' || r.field === 'props')) kids.push(ghostView(r.field === 'items' ? d.gone : [], r.field === 'props' ? d.gone : [], `지워진 ${r.field === 'items' ? '제품' : '선반·파이프'} ${d.gone.length}개`));
  if (d.gone?.length && r.field === 'notes') kids.push(h('div', { class: 'ld-ghost-notes' }, ...d.gone.map(n => h('span', { class: 'ld-gn' }, n.t === 'text' ? `글상자 '${n.text || ''}'` : n.t === 'img' ? '사진' : n.t === 'arrow' ? '화살표' : '네모'))));
  if (d.chg) kids.push(h('div', { class: 'mut' }, `위치·내용이 바뀐 것 ${d.chg}개`));
  if (!d.add && !d.full && ['items', 'props', 'notes'].includes(r.field)) kids.push(h('p', { class: 'mut' }, '예전 기록이라 무엇이 바뀌었는지 자세한 목록은 없어요.'));
  if (opt.go && opt.go(r, true)) kids.push(h('div', { class: 'se-btns' }, h('button', { class: 'btn small primary', onclick: () => opt.go(r) }, '이 자리로 가서 보기')));
  return h('div', { class: 'ld-box' }, ...kids.filter(Boolean));
}
/* 수정 기록 창 (사용자: 기록의 목적은 '누가 지웠나·바꿨나'를 찾는 것인데 표가 너무 복잡했음)
   - 한 줄 = 한 문장: '누가 · 어디서 · 무엇을 했어요' + 시간, 날짜별로 묶음
   - 위 알약: 전체 / 🗑 지운 것 / ✏ 바꾼 것 / ➕ 넣은 것, 사람 고르기, (POG) 이 페이지만
   - 위치 옮김·크기·앞뒤 순서 같은 자잘한 것은 기본으로 숨김 ('자잘한 것도 보기')
   - 줄을 누르면 자세히 (전·후 전체, 지워진 것 잔상, '이 자리로 가서 보기') */
const LOG_MINOR_F = new Set(['itemZ', 'blocks', 'base', 'fxdPos', 'fxdScale', 'crop', 'sc', 'dx', 'dy', 'wd']);
function logKind(r) {
  const d = r.d || {}, act = r.act || '', from = logVal(r.from), to = logVal(r.to);
  if (d.page || /삭제|뺌|지움|지웠|없앰|풀기/.test(act) || (d.del?.length && !d.add?.length) || (d.gone?.length && !d.add?.length) || (from && !to && !d.add?.length)) return 'del';
  if (LOG_MINOR_F.has(r.field) || /위치|크기|앞뒤|옮김|순서/.test(act) || (d.chg && !d.add?.length && !d.del?.length && !d.full)) return 'minor';
  if (/추가|넣음|새로|만듦/.test(act) || (d.add?.length && !d.del?.length) || (!from && to && !d.del?.length)) return 'add';
  return 'chg';
}
const LOG_ICON = { del: '🗑', add: '➕', chg: '✏', minor: '·' };
function logSentence(r, kind) {
  const d = r.d || {}, label = (r.lang ? `[${r.lang}] ` : '') + (r.act || logLabel(r.field));
  const cut = (s, n = 36) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
  const few = arr => arr.slice(0, 3).map(x => cut(x, 24)).join(', ') + (arr.length > 3 ? ` 외 ${arr.length - 3}개` : '');
  const from = cut(logVal(r.from)), to = cut(logVal(r.to)), what = r.what ? ` · ${cut(r.what, 50)}` : '';
  if (d.page) return `페이지 '${cut(d.page.name, 30)}'를 지웠어요` + (d.page.items?.length ? ` (제품 ${d.page.items.length}개)` : '');
  if (d.del?.length && !d.add?.length) return `${label}에서 ${d.del.length}개를 지웠어요: ${few(d.del)}`;
  if (d.add?.length && !d.del?.length) return `${label}에 ${d.add.length}개를 넣었어요: ${few(d.add)}`;
  if (d.add?.length && d.del?.length) return `${label}: ${d.add.length}개 넣고 ${d.del.length}개 지웠어요`;
  if (r.act && !from && !to) return label + what;
  if (from && !to) return `${label} '${from}'을(를) 지웠어요${what}`;
  if (!from && to) return `${label}에 '${to}'을(를) 넣었어요${what}`;
  if (from || to) return `${label}: '${from}' → '${to}'${what}`;
  return label + what + (kind === 'minor' ? ' (위치·크기)' : '');
}
function logModal(title, sub, rows, extra, opt = {}) {
  rows = rows.filter(r => !LOG_HIDE.has(r.field) || r.act); // 예전 기록 중 내부 값(틀 등)은 안 보임
  rows.sort((x, y) => (y.at?.toMillis?.() || 0) - (x.at?.toMillis?.() || 0));
  rows.forEach(r => { r._k = logKind(r); });
  const f = { kind: 'all', who: '', minor: false, page: false };
  const people = [...new Map(rows.map(r => [r.by, nameOf(r.by, r.byName)])).entries()];
  const bar = h('div', { class: 'lg-bar' }), list = h('div', { class: 'lg-list' }), countEl = h('span', { class: 'mut small' });
  const shown = () => rows.filter(r => (f.kind === 'all' ? (f.minor || r._k !== 'minor') : r._k === f.kind)
    && (!f.who || r.by === f.who) && (!f.page || !opt.pageOnly || opt.pageOnly.test(r)));
  const base = () => rows.filter(r => (!f.who || r.by === f.who) && (!f.page || !opt.pageOnly || opt.pageOnly.test(r)));
  const paintBar = () => {
    const b = base(), n = k => b.filter(r => r._k === k).length;
    const chip = (k, t) => h('button', { type: 'button', class: 'lg-chip ' + k + (f.kind === k ? ' on' : ''), onclick: () => { f.kind = k; paint(); } }, t);
    const who = h('select', { class: 'nb-sel', onchange: e => { f.who = e.target.value; paint(); } }, h('option', { value: '' }, '모든 사람'), ...people.map(([e, n]) => h('option', { value: e }, n)));
    who.value = f.who;
    const mi = h('input', { type: 'checkbox', checked: f.minor, onchange: e => { f.minor = e.target.checked; paint(); } });
    const pg = opt.pageOnly ? h('input', { type: 'checkbox', checked: f.page, onchange: e => { f.page = e.target.checked; paint(); } }) : null;
    bar.replaceChildren(
      h('div', { class: 'lg-chips' }, chip('all', `전체 ${b.filter(r => f.minor || r._k !== 'minor').length}`), chip('del', `🗑 지운 것 ${n('del')}`), chip('chg', `✏ 바꾼 것 ${n('chg')}`), chip('add', `➕ 넣은 것 ${n('add')}`)),
      h('div', { class: 'lg-opts' }, who, pg ? h('label', { class: 'nb-chk' }, pg, ' ' + opt.pageOnly.label) : null, h('label', { class: 'nb-chk' }, mi, ' 위치·크기 같은 자잘한 것도 보기')));
  };
  const day = r => { const t = r.at?.toDate?.(); return t ? `${t.getMonth() + 1}월 ${t.getDate()}일 (${'일월화수목금토'[t.getDay()]})` : '날짜 없음'; };
  const hm = r => { const t = r.at?.toDate?.(); return t ? `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : ''; };
  const paint = () => {
    paintBar();
    const rs = shown(); countEl.textContent = `${rs.length}개`;
    if (!rs.length) { list.replaceChildren(h('p', { class: 'mut pad' }, rows.length ? '조건에 맞는 기록이 없어요.' : '아직 기록이 없어요.')); return; }
    const kids = []; let lastDay = '';
    for (const r of rs.slice(0, 400)) {
      const dd = day(r); if (dd !== lastDay) { kids.push(h('div', { class: 'lg-day' }, dd)); lastDay = dd; }
      const where = opt.where && !r.d?.page ? opt.where(r) : ''; // 페이지 삭제는 문장에 페이지 이름이 있음
      const row = h('div', { class: 'lg-row ' + r._k, title: '눌러서 자세히 보기' },
        h('span', { class: 'lg-ic' }, LOG_ICON[r._k]),
        h('div', { class: 'lg-main' },
          h('div', { class: 'lg-who' }, h('b', {}, nameOf(r.by, r.byName)), where ? h('span', { class: 'lg-where' }, ` · ${where}`) : null),
          h('div', { class: 'lg-sent' }, logSentence(r, r._k))),
        h('span', { class: 'lg-time' }, hm(r)));
      row.onclick = () => {
        const nx = row.nextElementSibling;
        if (nx?.classList.contains('lg-det')) { nx.remove(); row.classList.remove('on'); return; }
        list.querySelectorAll('.lg-det').forEach(x => { x.previousElementSibling?.classList.remove('on'); x.remove(); });
        row.classList.add('on'); row.after(h('div', { class: 'lg-det' }, logDetailBox(r, opt)));
      };
      kids.push(row);
    }
    if (rs.length > 400) kids.push(h('p', { class: 'mut pad' }, `오래된 기록 ${rs.length - 400}개는 생략했어요. 위에서 사람이나 종류를 골라 좁혀 보세요.`));
    list.replaceChildren(...kids);
  };
  paint();
  modal(h('div', { class: 'log-pop' }, h('h3', {}, title, ' ', countEl), sub ? h('p', { class: 'mut' }, sub) : null, extra || null, bar, list), { wide: true });
}

/* ---------- 되돌리기 (POG 만들기: Ctrl+Z 되돌리기, Ctrl+Y 다시 하기, 툴바 ↶ ↷) ----------
   바꾸기 직전 값(state.fxRaw = 서버에서 받은 그대로)을 한 단계씩 기억. 같은 칸을 1.5초 안에 계속 고치면 한 단계.
   what = 바꾼 칸 이름들 | '*'(페이지 삭제: 문서 통째로) | 'new'(새로 만든 페이지). 되돌릴 때는 그 칸만 예전 값으로 씀 */
const undo = { steps: [], redo: [], pogId: null };
let undoBusy = false;
function track(pogId, docKey, what, gk) {
  if (undoBusy || !state.edEditable || state.currentPog?.id !== pogId) return;
  if (undo.pogId !== pogId) { undo.steps = []; undo.redo = []; undo.pogId = pogId; }
  const now = Date.now();
  let st = undo.steps.at(-1);
  if (!st || !gk || st.key !== gk || now - st.t > 1500) {
    st = { key: gk || now + Math.random(), t: now, ops: new Map() };
    undo.steps.push(st); if (undo.steps.length > 100) undo.steps.shift();
  }
  st.t = now; undo.redo = [];
  const raw = docKey === '__pog' ? state.pogRaw : state.fxRaw.get(docKey);
  logTrack(pogId, docKey, what, raw);
  let op = st.ops.get(docKey);
  if (!op) { op = what === 'new' ? { whole: true, before: null } : what === '*' ? { whole: true, before: raw || null } : { whole: false, before: {}, fields: new Set() }; st.ops.set(docKey, op); }
  if (!op.whole) for (const f of what) if (!op.fields.has(f)) { op.fields.add(f); op.before[f] = raw && f in raw ? structuredClone(raw[f]) : undefined; }
  updateUndoBtns();
}
const undoGroup = () => 'g' + Date.now() + Math.random();
function logTrack(pogId, docKey, what, raw) {
  const fx = docKey === '__pog' ? '__cover' : docKey;
  if (what === 'new') return addLog(['pogs', pogId], { fx, area: 'make', act: String(docKey).startsWith('free_') ? '빈 페이지 추가' : '매대 페이지 추가' });
  // 지운 페이지는 그 페이지 기록을 볼 수 없으니 표지 기록에 남김 (어느 페이지를 지웠는지 · 사용자)
  if (what === '*') return addLog(['pogs', pogId], { fx: '__cover', area: 'make', act: '페이지 삭제', what: raw ? displayName(raw) : '', ...(raw ? { d: { page: ghostPage(raw) } } : {}) });
  const cur = () => docKey === '__pog' ? state.pogRaw : state.fxRaw.get(docKey);
  for (const f of what) if (!LOG_HIDE.has(f)) // 내부 값(틀·페이지 수 등)은 기록 안 함 ('73'·{"x0":…}처럼 보여 헷갈림 · 사용자)
    logEdit(['pogs', pogId], `p|${pogId}|${docKey}|${f}`, { fx, area: 'make', field: f }, raw?.[f], () => cur()?.[f]);
}
async function applyStep(st) { // 이 단계 전 상태로 되돌리고, 반대로 갈 단계(지금 상태)를 돌려줌
  const pogId = undo.pogId, rev = { key: undoGroup(), t: 0, ops: new Map() }, b = writeBatch(db);
  for (const [k, op] of st.ops) {
    const ref = k === '__pog' ? doc(db, 'pogs', pogId) : doc(db, 'pogs', pogId, 'fixtures', k);
    const cur = k === '__pog' ? state.pogRaw : state.fxRaw.get(k);
    if (op.whole) {
      rev.ops.set(k, { whole: true, before: cur || null });
      if (op.before) b.set(ref, op.before); else if (cur) b.delete(ref);
    } else {
      const patch = {}, rb = {};
      for (const f of op.fields) { rb[f] = cur && f in cur ? structuredClone(cur[f]) : undefined; patch[f] = op.before[f] === undefined ? deleteField() : op.before[f]; }
      rev.ops.set(k, { whole: false, before: rb, fields: new Set(op.fields) });
      if (cur) b.update(ref, patch);
    }
  }
  await b.commit();
  return rev;
}
async function doUndo(redo = false) {
  if (undoBusy || !state.edEditable || undo.pogId !== state.currentPog?.id) return;
  const from = redo ? undo.redo : undo.steps, to = redo ? undo.steps : undo.redo;
  undoBusy = true;
  try {
    await flushWrites(); // 아직 안 보낸 저장을 먼저 보내고
    const st = from.pop();
    if (!st) { toast(redo ? '다시 할 것이 없어요' : '되돌릴 것이 없어요'); return; }
    to.push(await applyStep(st));
    toast(redo ? '다시 했어요 (Ctrl+Y)' : '되돌렸어요 (Ctrl+Z)');
  } catch (e) { alert('되돌리지 못했어요: ' + (e.code || e.message)); }
  finally { undoBusy = false; updateUndoBtns(); }
}
function updateUndoBtns() {
  const ok = undo.pogId === state.currentPog?.id && state.edEditable;
  const u = $('#ed-undo'), r = $('#ed-redo'); if (!u) return;
  u.disabled = !ok || !undo.steps.length; r.disabled = !ok || !undo.redo.length;
}
$('#ed-undo').onclick = () => doUndo(false);
$('#ed-redo').onclick = () => doUndo(true);
const clearUndo = () => { undo.steps = []; undo.redo = []; undo.pogId = state.currentPog?.id || null; updateUndoBtns(); };
document.addEventListener('keydown', e => {
  if (state.view !== 'pog-make' || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return; // 글 쓰는 중이면 그 칸의 되돌리기
  if ($('#modal-root')?.children.length) return;
  e.preventDefault();
  doUndo(k === 'y' || e.shiftKey);
});

/* ---------- 매대 그리기 ---------- */
// 겹친 제품의 앞뒤: POG 사이트 값(it.z), POG 만들기에서 '맨 앞으로/맨 뒤로' 한 값(fx.itemZ)이 우선
const itemZ = (fx, it) => 1000 + (fx.itemZ?.[it.id] ?? it.z ?? 0);
function applyItemZ(block, fx) {
  const byId = new Map((fx.items || []).map(it => [String(it.id), it]));
  block.querySelectorAll('.page .cv-item').forEach(el => { const it = byId.get(el.dataset.id); if (it) el.style.zIndex = itemZ(fx, it); });
}
/* 제품 사진 (img.artbox.kr): 가끔 늦거나 실패함 → 자동으로 다시 불러오기 (조금 기다렸다가 2번, 그다음 referrer를 바꿔서 1번).
   그래도 안 되면 깨진 아이콘 대신 제품명 글자 (PDF에도 글자로 나옴) */
function prodImg(src, name = '', { lazy = false, fallback = true } = {}) {
  const img = h('img', { src, alt: '', referrerpolicy: 'no-referrer', loading: lazy ? 'lazy' : null });
  img.dataset.src0 = src; img.dataset.name = name; img.dataset.fb = fallback ? '1' : '';
  img.addEventListener('error', () => imgRetry(img));
  return img;
}
function imgRetry(img) {
  const n = +(img.dataset.try || 0), src = img.dataset.src0;
  img.dataset.try = n + 1;
  if (n < 2) { setTimeout(() => { img.src = src + (src.includes('?') ? '&' : '?') + 'r=' + Date.now(); }, 700 * (n + 1)); return; }
  if (n === 2) { img.referrerPolicy = 'strict-origin-when-cross-origin'; img.src = src; return; }
  img.dataset.failed = '1';
  if (img.dataset.fb) {
    // 글자 칸에 사진 주소를 남겨서 나중에 다시 불러올 수 있게 (사용자: 한번 깨진 사진도 복구)
    const sp = h('span', { class: 'cv-noimg', title: '사진을 불러오지 못했어요 · 잠시 뒤 다시 불러와요' }, img.dataset.name || '');
    sp.dataset.src0 = img.dataset.src0; sp.dataset.name = img.dataset.name || ''; sp.dataset.round = String(+(img.dataset.round || 0) + 1);
    img.replaceWith(sp);
  } else img.style.visibility = 'hidden';
  img.dispatchEvent(new Event('gaveup'));
}
// 깨진 사진(제품명 글자 칸)을 다시 불러오기: 20초마다(칸마다 최대 6번), 창으로 돌아오거나 인터넷이 다시 연결될 때, PDF 저장 전
function retryBroken(root = document, force = false) {
  const spans = $$('.cv-noimg', root).filter(s => s.dataset.src0 && s.isConnected && (force || +(s.dataset.round || 0) < 6));
  spans.forEach(s => {
    const img = prodImg(s.dataset.src0 + (s.dataset.src0.includes('?') ? '&' : '?') + 'k=' + Date.now(), s.dataset.name || '');
    img.dataset.src0 = s.dataset.src0; img.dataset.round = s.dataset.round || '1';
    s.replaceWith(img);
  });
  return spans.length;
}
setInterval(() => { if (document.visibilityState === 'visible') retryBroken(); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryBroken(); });
window.addEventListener('online', () => retryBroken(document, true));
function buildCanvas(fx, W, H, onItem, { lazy = false, blockUI = false, noCut = false, noBlockCut = null } = {}) {
  fx = withBlocks(fx);
  const cut = !noCut && okCut(fx.cut) ? fx.cut : null; // 매대 자르기 (사용자): 이 네모 밖은 안 보이게
  const items = fx.items || [], hasBlocks = !!fx._blocks;
  const wrap = h('div', { class: 'cv' + (hasBlocks ? ' has-blk' : ''), style: `width:${W}px;height:${H}px` });
  // 가로 범위 = 매대(선반·파이프·넓은 판) 폭 + 제품이 삐져나온 만큼만. 여러 칸에 걸친 긴 집기는 이 범위에서 자른다
  const core = objs => { const ws = objs.map(o => o.w).sort((a, b) => a - b), med = ws[Math.floor(ws.length / 2)]; return objs.filter(o => o.w <= med * 1.6); };
  const frameAll = [...(fx.props || []), ...(fx.panels || []).filter(p => p.w >= 40)];
  let wx0 = -Infinity, wx1 = Infinity;
  if (frameAll.length && !hasBlocks) { // 묶음이 있으면 자르지 않음 (옮긴 묶음이 잘리지 않게)
    const c = core(frameAll);
    wx0 = Math.min(...c.map(o => o.x), ...items.map(i => i.x));
    wx1 = Math.max(...c.map(o => o.x + o.w), ...items.map(i => i.x + i.w));
  }
  const clip = o => { const a = Math.max(o.x, wx0), b = Math.min(o.x + o.w, wx1); return b > a ? { ...o, x: a, w: b - a } : null; };
  const props = (fx.props || []).map(clip).filter(Boolean), panels = (fx.panels || []).map(clip).filter(Boolean);
  const objs = [...panels, ...props, ...items];
  if (!objs.length) { wrap.append(h('div', { class: 'cv-empty' }, '매대 데이터 없음')); return wrap; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (hasBlocks && fx.frame) ({ x0, y0, x1, y1 } = fx.frame); // 묶음이 있으면 기억해 둔 틀로 (튀어나온 묶음 때문에 작아지지 않게)
  else for (const o of objs) {
    x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y);
    x1 = Math.max(x1, o.x + o.w); y1 = Math.max(y1, o.y + Math.max(o.h || 0, 4));
  }
  // 묶음이 있는 페이지는 자르기 해도 그림 크기(틀)를 그대로 두고 원래 매대만 그 자리에서 잘라 숨김 (사용자: 마우스로 자를 때 그림 전체가 확대돼 옮겨 온 매대가 밖으로 밀렸음)
  const cutFrame = !!cut && !(hasBlocks && fx.frame);
  if (cutFrame) ({ x0, y0, x1, y1 } = cut);
  const pad = cutFrame ? 0 : 8, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
  const sc = Math.min(W / bw, H / bh);
  const inner = h('div', { class: 'cv-in', style: `width:${bw}px;height:${bh}px;left:${(W - bw * sc) / 2}px;transform:scale(${sc})` });
  inner._sc = sc; inner._x0 = x0; inner._y0 = y0; inner._x1 = x1; inner._y1 = y1; inner._pad = pad;
  // 매대 자르기: 원래 매대만 네모 안으로 자르고, 붙여넣은 묶음은 자르지 않음 → 그림 칸 어디든 따로 옮길 수 있음 (사용자)
  const clipEl = cutFrame ? h('div', { class: 'cv-cut', style: `position:absolute;left:0;top:0;width:${bw}px;height:${bh}px;overflow:hidden` }) : null;
  if (clipEl) inner.append(clipEl);
  const baseEl = clipEl || inner;
  // 매대 나누기로 만든 묶음이 있으면: 묶음마다·나머지마다 그 제품·집기를 감싸는 곳만 회색 바탕 (사용자). 묶음은 따로 한 층(.cv-bgrp)이라 끌어서 옮길 수 있음
  const grpOf = new Map(); // 묶음 id → 층
  const clipOf = new Map(); // 묶음 자르기: 묶음 id → 잘린 네모 안 층
  const layer = o => (o._b && (clipOf.get(o._b) || grpOf.get(o._b))) || baseEl;
  if (hasBlocks) {
    const sets = [{ id: null }, ...fx._blocks];
    for (const b of sets) {
      const mem = [...panels, ...props, ...items].filter(o => (o._b || null) === b.id);
      if (b.id) { const gEl = h('div', { class: 'cv-bgrp', 'data-b': b.id }); grpOf.set(b.id, gEl); (b.base ? baseEl : inner).append(gEl); }
      if (!mem.length) continue;
      const bx0 = Math.min(...mem.map(o => o.x)), by0 = Math.min(...mem.map(o => o.y)), bx1 = Math.max(...mem.map(o => o.x + o.w)), by1 = Math.max(...mem.map(o => o.y + Math.max(o.h || 0, 4)));
      // 옮겨 온 매대(묶음)도 따로 자르기 (사용자): b.cut = 묶음 범위에서 남길 부분 비율 → 그 네모 밖은 숨김 (PPT도 되게 overflow로)
      const bf = b.id && !b.base && b.cut && b.id !== noBlockCut ? b.cut : null, baseCut = b.base && cut && !cutFrame;
      const bc = bf || baseCut;
      let fx0 = bx0, fy0 = by0, fx1 = bx1, fy1 = by1;
      if (bc) {
        if (bf) { fx0 = bx0 + (bx1 - bx0) * bf.l; fx1 = bx0 + (bx1 - bx0) * bf.r; fy0 = by0 + (by1 - by0) * bf.t; fy1 = by0 + (by1 - by0) * bf.b; }
        else { fx0 = Math.max(bx0, cut.x0); fy0 = Math.max(by0, cut.y0); fx1 = Math.max(fx0 + 4, Math.min(bx1, cut.x1)); fy1 = Math.max(fy0 + 4, Math.min(by1, cut.y1)); } // 원래 매대 자르기 (그림 좌표)
        const L = fx0 - x0 + pad, T = fy0 - y0 + pad, inB = h('div', { style: `position:absolute;left:${-L}px;top:${-T}px;width:${bw}px;height:${bh}px` });
        grpOf.get(b.id).append(h('div', { class: 'cv-bclip', style: `position:absolute;left:${L}px;top:${T}px;width:${fx1 - fx0}px;height:${fy1 - fy0}px;overflow:hidden` }, inB));
        clipOf.set(b.id, inB);
      }
      const back = h('div', { class: 'cv-back', style: bc ? `left:${fx0 - x0 + pad}px;top:${fy0 - y0 + pad}px;width:${fx1 - fx0}px;height:${fy1 - fy0}px` : `left:${bx0 - x0 + pad - 4}px;top:${by0 - y0 + pad - 4}px;width:${bx1 - bx0 + 8}px;height:${by1 - by0 + 8}px` });
      (b.id ? (clipOf.get(b.id) || grpOf.get(b.id)) : baseEl).append(back);
      if (b.id && blockUI) grpOf.get(b.id).append(h('div', { class: 'cv-blk no-print', 'data-b': b.id, style: `left:${fx0 - x0 + pad - 4}px;top:${fy0 - y0 + pad - 4}px;width:${fx1 - fx0 + 8}px;height:${fy1 - fy0 + 8}px` },
        h('span', { class: 'cv-blk-h', 'data-b': b.id, title: b.base ? '끌어서 원래 매대 옮기기 · 누르면 선택' : '끌어서 옮기기 · 누르면 선택 (Ctrl+X로 잘라내기)' }, b.base ? '✥ 매대' : `✥ 묶음 ${fx._blocks.filter(x => !x.base).indexOf(b) + 1}`),
        h('span', { class: 'cv-blk-r', 'data-b': b.id, title: '끌어서 크기 조절' }),
        ...['n', 's', 'e', 'w'].map(k => h('span', { class: 'cv-blk-c cv-blk-c-' + k, 'data-b': b.id, 'data-k': k, title: '안쪽으로 끌면 잘라내고, 바깥으로 끌면 다시 넓혀요' }))));
    }
  }
  // 매대 뒤 회색 바탕: 선반·파이프·배경판의 가로 범위 × 전체 높이 (붙인 매대는 매대마다 따로)
  const groups = new Map();
  if (!hasBlocks) for (const o of [...props, ...panels.filter(p => p.w >= 40)]) { const g = o._g || 0; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
  for (const [g, frame] of groups) {
    const c = core(frame), fx0 = Math.min(...c.map(o => o.x)), fx1 = Math.max(...c.map(o => o.x + o.w));
    const back = h('div', { class: 'cv-back', style: `left:${fx0 - x0 + pad}px;top:${pad}px;width:${fx1 - fx0}px;height:${y1 - y0}px` });
    const part = (fx._parts || [fx])[g] || fx;
    if (!panels.some(p => p.bg && (p._g || 0) === g)) holesOn(back, perfOf(part, fx1 - fx0), fx0 - x0 + pad, pad); // 타공판: 매대 뒤에 구멍
    baseEl.append(back);
  }
  for (const p of panels) {
    // 배경판은 POG 사이트 색과 상관없이 연한 회색 (진하게 칠하면 선반·파이프와 구분이 안 됨 · 사용자). 무늬(타공판)가 있으면 그 간격대로 구멍
    const pe = h('div', { class: 'cv-panel', style: `left:${p.x - x0 + pad}px;top:${p.y - y0 + pad}px;width:${p.w}px;height:${p.h}px` });
    if (p.bg && isPerfBg(p.bg.img) && perfFx(fx)) holesOn(pe, bgPitch(p.bg), 0, 0, p.bg);
    else if (p.bg && p.bg.img && !isPerfBg(p.bg.img) && !isGridBg(p.bg.img) && !isJuljul(p)) // 그 밖의 매대 판 그림(스페이스월 가로줄 등)은 POG 사이트 그림 그대로
      Object.assign(pe.style, { backgroundImage: p.bg.img, backgroundSize: p.bg.size || 'auto', backgroundRepeat: p.bg.rep || 'repeat', backgroundPosition: p.bg.pos || '0 0' });
    layer(p).append(pe);
  }
  // 붙어 있는 매대 몸통(md-body…) 사이에 흰 세로줄 (사용자: POG 사이트처럼 매대끼리 나눠 보이게)
  const bodies = panels.filter(p => /^md-body/.test(p.id || ''));
  for (const p of bodies) {
    const q = bodies.find(o => o !== p && Math.abs(o.x + o.w - p.x) <= 3 && Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y) > 10);
    if (!q) continue;
    const top = Math.max(p.y, q.y), bot = Math.min(p.y + p.h, q.y + q.h);
    layer(p).append(h('div', { class: 'cv-bay-sep', style: `left:${p.x - x0 + pad - 2}px;top:${top - y0 + pad}px;height:${bot - top}px` }));
  }
  for (const p of props) {
    const color = p.color && !/rgba\(0, 0, 0, 0\)|transparent/.test(p.color) ? p.color : '#7d7d7d';
    layer(p).append(h('div', { class: 'cv-prop', 'data-pid': p.id, title: p.kind || '',
      style: `left:${p.x - x0 + pad}px;top:${p.y - y0 + pad}px;width:${p.w}px;height:${Math.max(p.h || 0, 4)}px;background:${color}` }));
  }
  for (const it of items) {
    const el = h('div', { class: 'cv-item' + (onItem ? ' click' : ''), 'data-code': it.code, 'data-id': it.id, title: `[${it.code}] ${it.name}`,
      style: `left:${it.x - x0 + pad}px;top:${it.y - y0 + pad}px;width:${it.w}px;height:${it.h}px;z-index:${itemZ(fx, it)}` },
      it.img ? prodImg(it.img, it.name, { lazy }) : h('span', {}, it.name));
    if (onItem) el.onclick = () => onItem(it, fx);
    if (it._b) el.dataset.b = it._b;
    layer(it).append(el);
  }
  wrap.append(inner);
  return wrap;
}

/* 타공판 구멍: POG 사이트의 배경 무늬(타공판 그림) 크기를 구멍 간격으로 씀. 그림을 그대로 쓰지 않고 구멍을 직접 그림 (다른 사이트 그림이 막혀도 보이게)
   무늬를 못 읽은 예전 데이터는 매대명·매대 타입에 '타공'이 있으면 기본 간격으로 그림 */
const imgSize = new Map(); // 무늬 그림 주소 → { w, h } (크기가 'auto'일 때 그림 크기가 간격)
const bgUrl = img => (String(img || '').match(/url\(["']?(.*?)["']?\)/) || [])[1] || '';
function bgPitch(bg) {
  const m = String(bg?.size || '').match(/([\d.]+)px(?:\s+([\d.]+)px)?/);
  if (m) return { x: +m[1], y: +(m[2] || m[1]) };
  const u = bgUrl(bg?.img), z = u && imgSize.get(u);
  return z && z.w ? { x: z.w, y: z.h } : u ? { url: u } : null;
}
// 타공판 무늬 = POG 사이트 tagongbg… 그림만. canvasbg…는 POG 사이트 화면 바탕 모눈이라 타공이 아님 (사용자: 스페이스월이 타공으로 보였음)
const isPerfBg = img => /tagong/i.test(img || '');
const isGridBg = img => /canvasbg/i.test(img || '');
const isJuljul = p => /juljul/i.test(p?.bg?.img || '');
// 타공 매대인지: POG 사이트 매대 종류(src.mdtype) B = 타공 (사용자: 타공이 아닌 매대도 타공으로 보였음). 종류를 모르면 무늬만 보고, 매대명·타입에 '타공'이 있으면 타공
const perfFx = f => !f?.src?.mdtype || f.src.mdtype === 'B' || /타공/.test(`${f.mdName || ''} ${f.fixtureType || ''} ${f.headerName || ''}`);
function perfOf(f, frameW) {
  if (!perfFx(f)) return null;
  const bd = f.board && !isGridBg(f.board.img) ? f.board : null;
  const b = bd && (bd.holes ? { x: bd.holes.px, y: bd.holes.py } : isPerfBg(bd.img) ? bgPitch(bd) : null);
  if (b) return { ...b, bg: bd };
  if (/타공/.test(`${f.mdName || ''} ${f.fixtureType || ''} ${f.headerName || ''}`)) {
    const mm = +((f.mdName || '').match(/_(\d{3,4})(?:\D*)$/) || [])[1]; // 매대명 끝 숫자 = 폭(mm)일 때 25mm 간격으로
    const p = mm >= 300 && mm <= 3000 && frameW ? frameW / mm * 25 : 10;
    return { x: Math.max(5, Math.min(p, 30)), y: Math.max(5, Math.min(p, 30)) };
  }
  return null;
}
function holesOn(el, pitch, ox, oy, bg) {
  if (!pitch) return;
  if (pitch.url) { // 그림 크기를 아직 모름 → 불러와서 크기를 안 뒤에 그림
    const im = new Image();
    im.onload = () => { imgSize.set(pitch.url, { w: im.naturalWidth, h: im.naturalHeight }); holesOn(el, { x: im.naturalWidth, y: im.naturalHeight }, ox, oy, bg); };
    im.referrerPolicy = 'no-referrer'; im.src = pitch.url;
    return;
  }
  const px = Math.max(3, pitch.x), py = Math.max(3, pitch.y), r = Math.max(0.7, Math.min(px, py) * 0.16);
  el.classList.add('perf');
  el.style.backgroundImage = `radial-gradient(circle, #9e9e9e ${r}px, transparent ${r + 0.5}px)`;
  el.style.backgroundSize = `${px}px ${py}px`;
  el.style.backgroundPosition = bg?.pos && /px/.test(bg.pos) ? bg.pos : `${px / 2}px ${py / 2}px`;
}

/* ---------- 표지 (매장명 + POG) ---------- */
// 제목을 따로 안 적으면 지점명에서 끝의 '점'을 뺀 이름 (OO City점 → OO City)
const autoCoverTitle = pog => (pog.branchName || pog.storeName || '').trim().replace(/\s*점$/, '');
// 페이지 왼쪽 아래 매장명: 지점명, 없으면 POG 사이트의 매장명
const footStore = pog => pog.branchName || pog.storeName || '';
const coverTitle = pog => pog.coverTitle || autoCoverTitle(pog);
function buildCover(pog, { editable, L = LABELS_KO }) {
  const title = h('input', { class: 'f cover-title', title: '눌러서 표지 매장명 고치기' });
  // 표지 아래 매장명도 여기서 고침 (사용자) = branchName. 모든 페이지 아래 매장명도 같이 바뀜
  const store = h('input', { class: 'f cover-store', title: '눌러서 매장명 고치기 (모든 페이지 아래 매장명도 같이 바뀌어요)' });
  if (!editable) { title.disabled = true; store.disabled = true; }
  else { title.addEventListener('input', () => savePog(pog.id, 'coverTitle', title.value)); store.addEventListener('input', () => savePog(pog.id, 'branchName', store.value)); }
  // 표지의 담당자 글자는 'POG 팀' (사용자). 번역에서 아직 'team' 문구가 없는 예전 번역이면 영어 기본값
  const team = L === LABELS_KO || L.team !== LABELS_KO.team ? L.team || LABELS_KO.team : L.mgr === LABELS_KO.mgr ? LABELS_KO.team : LABELS_EN.team;
  const page = h('div', { class: 'page cover' },
    h('div', { class: 'ph' }),
    h('div', { class: 'cover-gap' }),
    h('div', { class: 'cover-body' }, title, h('div', { class: 'cover-pog' }, 'POG')),
    h('div', { class: 'pf1' }, team + ' ', h('span', { class: 'pf-mgr' })),
    h('div', { class: 'pf2' }, store));
  return h('div', { class: 'page-block cover-block', 'data-id': '__cover' }, page);
}
function syncCover(block, pog) {
  const t = $('.cover-title', block);
  t.placeholder = autoCoverTitle(pog) || '매장명';
  if (t !== document.activeElement && t.value !== (pog.coverTitle || '')) t.value = pog.coverTitle || '';
  $('.pf-mgr', block).textContent = pog.manager || '';
  const s = $('.cover-store', block);
  s.placeholder = pog.storeName || '매장명';
  if (s !== document.activeElement && s.value !== (pog.branchName || '')) s.value = pog.branchName || '';
}

/* ---------- 슬라이드 목록 (PPT처럼 왼쪽 썸네일) ---------- */
function makeThumbs(box, scroller, onActive, tools = null) { // tools = { can(), del(id), move(ids, dir), place(ids, beforeId) } : POG 만들기에서만
  const els = new Map();
  let active = null;
  // 여러 장 고르기 (POG 만들기): Shift+클릭 = 처음 누른 장부터 여기까지, Ctrl(⌘)+클릭 = 하나씩 넣고 빼기. 고른 장은 함께 끌거나 ▲▼로 옮김
  const sel = new Set(); let anchor = null;
  const fxIds = () => [...els.keys()].filter(k => els.get(k)._fxId);
  const paint = () => els.forEach((t, k) => t.classList.toggle('picked', sel.has(k)));
  const clearPick = () => { if (sel.size) { sel.clear(); paint(); } };
  const pick = (id, range) => {
    if (range && anchor && anchor !== id) {
      const ids = fxIds(), a = ids.indexOf(anchor), b = ids.indexOf(id);
      if (a >= 0 && b >= 0) { sel.clear(); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(k => sel.add(k)); }
    } else { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = id; }
    paint();
    if (sel.size > 1) toast(`${sel.size}장 골랐어요 · 끌어서 놓거나 ▲▼로 한꺼번에 옮겨요 (Esc = 고르기 풀기)`);
  };
  const group = id => sel.has(id) && sel.size > 1 ? fxIds().filter(k => sel.has(k)) : [id]; // 보이는 순서대로
  if (tools) document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && sel.size && box.isConnected && box.offsetParent) clearPick(); });
  const setActive = id => {
    els.forEach((t, k) => {
      const on = k === id;
      if (on && !t.classList.contains('on')) { // 썸네일 목록만 움직임 (페이지 화면은 그대로)
        const a = t.getBoundingClientRect(), b = box.getBoundingClientRect();
        if (a.top < b.top) box.scrollTop += (a.top - b.top) / ZM();
        else if (a.bottom > b.bottom) box.scrollTop += (a.bottom - b.bottom) / ZM();
      }
      t.classList.toggle('on', on);
    });
    if (id !== active) { active = id; onActive?.(id); }
  };
  if (tools) { // 끌어다 놓을 자리: 마우스가 썸네일 위쪽 반이면 그 앞, 아래쪽 반이면 그 뒤
    const spot = ev => { const t = ev.target.closest('.thumb'); if (!t || !t._fxId) return null; const r = t.getBoundingClientRect(); return { t, after: ev.clientY > r.top + r.height / 2 }; };
    box.addEventListener('dragover', ev => {
      if (!ev.dataTransfer.types.includes('text/x-page')) return;
      ev.preventDefault(); const sp = spot(ev);
      $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after'));
      if (sp) sp.t.classList.add(sp.after ? 'drop-after' : 'drop-before');
    });
    box.addEventListener('drop', ev => {
      const moving = ev.dataTransfer.getData('text/x-page').split(',').filter(Boolean), sp = spot(ev);
      $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after'));
      if (!moving.length || !sp) return; ev.preventDefault();
      // 놓을 자리 = 끌고 있지 않은 페이지 중 그 자리 바로 다음 페이지 앞 (없으면 맨 뒤)
      const ids = fxIds(), i = ids.indexOf(sp.t._fxId) + (sp.after ? 1 : 0);
      tools.place(moving, ids.slice(i).find(k => !moving.includes(k)) ?? null);
    });
  }
  // 스크롤하면 지금 보고 있는 페이지를 표시
  let raf = 0;
  scroller.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const top = scroller.getBoundingClientRect().top + 120;
      let cur = els.keys().next().value;
      for (const [id, t] of els) if (t._block?.getBoundingClientRect().top <= top) cur = id;
      setActive(cur);
    });
  });
  return {
    clear() { els.clear(); box.innerHTML = ''; active = null; },
    setActive,
    // entries: [{ id, block, name, fx }]  fx가 없으면 표지
    sync(entries) {
      const ids = new Set(entries.map(e => e.id));
      for (const [id, t] of els) if (!ids.has(id)) { t.remove(); els.delete(id); }
      entries.forEach((e, i) => {
        let t = els.get(e.id);
        if (!t) {
          const body = thCv(e.fx) ? buildCanvas(e.fx, 116, 150, null, { lazy: true }) : h('div', { class: 'th-cover' });
          t = h('div', { class: 'thumb', title: e.name },
            h('div', { class: 'th-no' }),
            h('div', { class: 'th-page' }, h('div', { class: 'th-head' }, h('span', { class: 'th-name' })), h('div', { class: 'th-body' }, body)));
          t.onclick = ev => {
            if (tools && e.fx && tools.can() && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); pick(e.id, ev.shiftKey); return; }
            if (tools) { clearPick(); anchor = e.fx ? e.id : null; }
            t._block?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(e.id);
          };
          if (tools && e.fx) { // 페이지 위로·아래로·삭제 + 끌어서 순서 바꾸기
            const ab = (txt, title, fn, cls = '') => h('button', { type: 'button', class: cls, title, onclick: ev => { ev.stopPropagation(); fn(); } }, txt);
            $('.th-page', t).append(h('div', { class: 'th-act no-print' },
              ab('▲', '앞으로 (고른 장이 여럿이면 함께)', () => tools.move(group(e.id), -1)), ab('▼', '뒤로 (고른 장이 여럿이면 함께)', () => tools.move(group(e.id), 1)), ab('🗑', '이 페이지 삭제', () => tools.del(e.id), 'del')));
            t.draggable = true;
            t.addEventListener('dragstart', ev => {
              if (!tools.can()) { ev.preventDefault(); return; }
              const g = group(e.id); if (g.length === 1 && !sel.has(e.id)) clearPick();
              ev.dataTransfer.setData('text/x-page', g.join(',')); ev.dataTransfer.effectAllowed = 'move';
              g.forEach(k => els.get(k)?.classList.add('dragging'));
            });
            t.addEventListener('dragend', () => { $$('.thumb.dragging', box).forEach(x => x.classList.remove('dragging')); $$('.thumb.drop-before, .thumb.drop-after', box).forEach(x => x.classList.remove('drop-before', 'drop-after')); });
          }
          els.set(e.id, t);
        }
        t._block = e.block; t._fxId = e.fx ? e.id : null;
        t.title = e.name;
        const sig = e.fx ? itemSig(e.fx) : '';
        if (thCv(e.fx) && ((t._sig !== undefined && t._sig !== sig) || $('.th-cover', t))) $('.th-body', t).replaceChildren(buildCanvas(e.fx, 116, 150, null, { lazy: true }));
        t._sig = sig;
        $('.th-no', t).textContent = i + 1;
        t.classList.toggle('need', !!e.need); t.dataset.need = e.need || '';
        $('.th-name', t).textContent = e.fx ? e.name : '';
        if (!thCv(e.fx)) { let c = $('.th-cover', t); if (!c) $('.th-body', t).replaceChildren(c = h('div', { class: 'th-cover' })); c.innerHTML = ''; c.append(h('b', {}, e.name), e.fx ? h('small', {}, '추가 페이지') : h('b', {}, 'POG')); }
        if (box.children[i] !== t) box.insertBefore(t, box.children[i] || null);
      });
      if (!box.querySelector('.thumb.on') && entries[0]) setActive(entries[0].id);
      [...sel].forEach(k => { if (!ids.has(k)) sel.delete(k); }); if (!tools?.can()) sel.clear(); paint();
      box.classList.toggle('editing', !!tools?.can());
    },
  };
}
// 제품·집기가 바뀌었는지 (바뀌면 그림을 다시 그림): 개수 + 코드·위치를 짧게 줄인 값
const itemSig = fx => {
  const str = [...(fx.items || []).map(i => `${i.code}@${i.x},${i.y},${i.w},${i.h}`), ...(fx.props || []).map(p => `${p.x},${p.y},${p.w}`), ...(fx.panels || []).map(p => `${p.x},${p.y},${p.w},${p.h}`)].join('|');
  let hh = 0; for (let i = 0; i < str.length; i++) hh = (hh * 31 + str.charCodeAt(i)) | 0;
  return `${(fx.items || []).length}:${(fx.props || []).length}:${hh}:${JSON.stringify(fx.blocks || [])}:${JSON.stringify(fx.base || null)}:${fx.info ? 1 : 0}:${fx.infoH ? 1 : 0}:${JSON.stringify(fx.cut || null)}:${state.crop?.id === fx.id ? 1 : 0}`;
};
/* 매대 붙이기: 얇은 매대(스페이스월 등) 두 개를 한 페이지에. 붙인 쪽 fixture.merged = [id…], 붙여진 쪽 .mergedInto = id.
   붙여진 페이지는 따로 안 나오고, 붙인 페이지 그림 오른쪽에 나란히 그린다 (입력칸·번역은 붙인 페이지 것) */
/* ---------- 매대 나누기 (사용자): fx.blocks = [{ id, items: [제품 id], props: [집기 id], dx, dy }]
   고른 제품(과 그 안의 집기)을 '묶음'으로 떼어 따로 회색 바탕을 칠하고, 끌어서 옮기거나(dx, dy = POG 사이트 px) 다른 페이지로 잘라 붙임.
   묶음에 없는 것 = 나머지. 그림은 withBlocks로 위치를 옮긴 복사본으로 그림 (원래 좌표는 그대로) */
// 매대 나누기 묶음 + 원래 매대(BASE) 옮기기·크기. 묶음 = fx.blocks[{id,items,props,dx,dy,s}], 원래 매대 = fx.base{dx,dy,s} (사용자)
// 크기(s)는 그 묶음의 왼쪽 위 모서리를 기준으로 키우거나 줄임. 묶음도 base도 없으면 그대로
const BASE = '__base';
function withBlocks(fx) {
  if (fx._blocks) return fx;
  const bl = (fx.blocks || []).filter(b => (b.items || []).length || (b.props || []).length);
  if (!bl.length && !fx.base) return fx;
  const ofI = new Map(), ofP = new Map();
  bl.forEach(b => { (b.items || []).forEach(id => ofI.set(String(id), b)); (b.props || []).forEach(id => ofP.set(String(id), b)); });
  const base = { id: BASE, base: true, dx: fx.base?.dx || 0, dy: fx.base?.dy || 0, s: fx.base?.s || 1, sx: fx.base?.sx, sy: fx.base?.sy };
  const raw = new Map(), add = (g, o) => { const r = raw.get(g.id) || { x0: Infinity, y0: Infinity }; r.x0 = Math.min(r.x0, o.x); r.y0 = Math.min(r.y0, o.y); raw.set(g.id, r); };
  const gI = o => ofI.get(String(o.id)) || base, gP = o => ofP.get(String(o.id)) || base;
  (fx.items || []).forEach(o => add(gI(o), o)); (fx.props || []).forEach(o => add(gP(o), o)); (fx.panels || []).forEach(o => add(base, o));
  // 가로·세로를 따로 바꾸면(사용자) 판·선반은 그만큼 늘어나고, 제품은 모양이 찌그러지지 않게 작은 쪽 비율로 키워 그 자리 가운데에 놓음
  const tr = (o, g, item) => {
    const r = raw.get(g.id), kx = g.sx ?? g.s ?? 1, ky = g.sy ?? g.s ?? 1, x = r.x0 + (o.x - r.x0) * kx + (g.dx || 0), y = r.y0 + (o.y - r.y0) * ky + (g.dy || 0);
    if (!item || Math.abs(kx - ky) < 0.001) return { ...o, x, y, w: o.w * kx, h: (o.h || 0) * ky, _b: g.id };
    const k = Math.min(kx, ky), w = o.w * k, hh = (o.h || 0) * k;
    return { ...o, x: x + (o.w * kx - w) / 2, y: y + ((o.h || 0) * ky - hh) / 2, w, h: hh, _b: g.id };
  };
  return { ...fx, items: (fx.items || []).map(o => tr(o, gI(o), true)), props: (fx.props || []).map(o => tr(o, gP(o))), panels: (fx.panels || []).map(o => tr(o, base)), _blocks: [base, ...bl] };
}
// 매대 그림의 범위 (제품·집기·판, 묶음 위치 반영). 묶음을 처음 만들거나 붙여넣기 직전에 fx.frame으로 기억해 두고,
// 그 뒤에는 이 틀로만 그림 크기를 정함 → 묶음을 옮기거나 붙여넣어 매대 밖으로 튀어나와도 원래 매대가 작아지지 않음 (사용자)
function cvBox(fx) {
  const f = withBlocks(fx), objs = [...(f.panels || []), ...(f.props || []), ...(f.items || [])].filter(o => o.w > 0);
  if (!objs.length) return null;
  return { x0: Math.min(...objs.map(o => o.x)), y0: Math.min(...objs.map(o => o.y)), x1: Math.max(...objs.map(o => o.x + o.w)), y1: Math.max(...objs.map(o => o.y + Math.max(o.h || 0, 4))) };
}
const blkId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function combineFx(host, kids) {
  const ext = f => { const xs = [...(f.props || []), ...(f.panels || []), ...(f.items || [])]; return xs.length ? [Math.min(...xs.map(o => o.x)), Math.max(...xs.map(o => o.x + o.w))] : [0, 0]; };
  let right = ext(host)[1];
  const out = { ...host, items: [...(host.items || [])], props: [...(host.props || [])], panels: [...(host.panels || [])], _kids: kids.map(k => k.id), _parts: [host, ...kids] };
  kids.forEach((k, gi) => {
    const [l, r] = ext(k), dx = right + 40 - l, sh = o => ({ ...o, x: o.x + dx, _g: gi + 1 });
    out.items.push(...(k.items || []).map(sh)); out.props.push(...(k.props || []).map(sh)); out.panels.push(...(k.panels || []).map(sh));
    right = r + dx;
  });
  return out;
}
function composeFx(list) {
  const byId = new Map(list.map(f => [f.id, f]));
  return list.filter(f => !(f.mergedInto && byId.has(f.mergedInto))).map(f => {
    const kids = (f.merged || []).map(id => byId.get(id)).filter(k => k && k.mergedInto === f.id);
    return kids.length ? combineFx(f, kids) : f;
  });
}
async function mergeNext(pogId, host, kid) {
  const b = writeBatch(db), ids = [kid.id, ...(kid.merged || [])], g = undoGroup();
  track(pogId, host.id, ['merged'], g); ids.forEach(id => track(pogId, id, ['mergedInto', 'merged'], g));
  b.update(doc(db, 'pogs', pogId, 'fixtures', host.id), { merged: [...(host.merged || []), ...ids], updatedAt: serverTimestamp() });
  ids.forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: host.id }));
  if ((kid.merged || []).length) b.update(doc(db, 'pogs', pogId, 'fixtures', kid.id), { merged: [] });
  await b.commit();
  toast(`'${displayName(kid)}'을(를) 이 페이지에 붙였어요`, ['↶ 되돌리기', () => undoMerge(pogId, host.id, ids, kid)]);
}
// 붙이기 되돌리기: 방금 붙인 매대(그 매대에 붙어 있던 것까지)를 원래대로
async function undoMerge(pogId, hostId, ids, kid) {
  const host = state.fixtures.get(hostId); if (!host) return;
  const b = writeBatch(db), g = undoGroup();
  track(pogId, hostId, ['merged'], g); [kid.id, ...(kid.merged || [])].forEach(id => track(pogId, id, ['mergedInto', 'merged'], g));
  b.update(doc(db, 'pogs', pogId, 'fixtures', hostId), { merged: (host.merged || []).filter(x => !ids.includes(x)), updatedAt: serverTimestamp() });
  b.update(doc(db, 'pogs', pogId, 'fixtures', kid.id), { mergedInto: '', merged: kid.merged || [] });
  (kid.merged || []).forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: kid.id }));
  await b.commit();
  toast('붙이기를 되돌렸어요');
}
async function unmerge(pogId, host, kidId) {
  const b = writeBatch(db), g = undoGroup();
  track(pogId, host.id, ['merged'], g); track(pogId, kidId, ['mergedInto'], g);
  b.update(doc(db, 'pogs', pogId, 'fixtures', host.id), { merged: (host.merged || []).filter(x => x !== kidId), updatedAt: serverTimestamp() });
  b.update(doc(db, 'pogs', pogId, 'fixtures', kidId), { mergedInto: '' });
  await b.commit();
  toast('떼어냈어요. 다시 따로 한 페이지가 돼요');
}

const slideEntries = (cover, pog, fixtures, blockOf) => [
  { id: '__cover', block: cover, name: coverTitle(pog) || '표지' },
  ...fixtures.map(fx => ({ id: fx.id, block: blockOf(fx), name: displayName(fx), fx })),
];
edThumbs = makeThumbs($('#ed-thumbs'), $('#ed-pages'), id => {
  if (state.edPin && Date.now() < state.edPin.t && id !== state.edPin.id) return; // ▲▼로 옮기는 중: 옮긴 페이지를 그대로 '지금 페이지'로
  state.edActive = id; renderSidePanel();
}, {
  can: () => !!state.edEditable,
  del: id => { const fx = state.fixtures.get(id); if (fx) deletePage(state.currentPog.id, fx); },
  move: (ids, dir) => movePage(state.currentPog.id, ids, dir),
  place: (ids, beforeId) => placePage(state.currentPog.id, ids, beforeId),
});
vwThumbs = makeThumbs($('#vw-thumbs'), $('#vw-pages'));
trThumbs = makeThumbs($('#tr-thumbs'), $('#tr-pages'), id => { tr.active = id; renderTrSide(true); });
$$('.list-toggle').forEach(b => b.onclick = () => b.closest('.split').classList.toggle('list-off'));

/* ---------- POG 페이지 (A4 한 장 = 매대 하나) ---------- */
function buildPage(fx, pog, { editable, onItem, L = LABELS_KO }) {
  const pid = pog.id;
  const field = (f, el) => {
    el.dataset.f = f; el.classList.add('f');
    if (!editable) el.disabled = true;
    else {
      const fn = () => saveFx(pid, fx.id, f, el.value);
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', fn);
    }
    return el;
  };
  const box = (label, ...c) => h('div', { class: 'sbox' }, h('div', { class: 'sbox-l' }, label), h('div', { class: 'sbox-c' }, ...c));

  if (fx.kind === 'free') return buildFreePage(fx, pog, { editable, field, L, box, onItem });
  const page = h('div', { class: 'page' },
    h('div', { class: 'ph' },
      field('headerName', h('input', { class: 'ph-name', placeholder: origName(fx) || '매대명',
        onclick: e => { if (editable && !e.target.value) openHeaderPicker(pog, fx); } })), // 비어 있으면 누를 때 도면이 뜸
      editable ? h('button', { class: 'ph-dw no-print', type: 'button', title: '도면에서 매대를 골라 헤더에 넣어요', onclick: () => openHeaderPicker(pog, fx) }, '📐 도면에서 고르기') : null,
      h('div', { class: 'ph-cat' }, fx._cat ?? catName(fx.teamName))),
    h('div', { class: 'pb' + (fx.infoH ? ' info-h' : '') },
      h('div', { class: 'pcanvas' }, buildCanvas(fx, fx.infoH ? CANVAS_HW : CANVAS_W, fx.infoH ? CANVAS_HH : CANVAS_H, onItem, { blockUI: editable && !(fx._parts), noCut: state.crop?.id === fx.id && !state.crop.bid, noBlockCut: state.crop?.id === fx.id ? state.crop.bid || null : null })),
      infoSide(box, field, L, editable)),
    h('div', { class: 'pf1' }, L.mgr + ' ', h('span', { class: 'pf-mgr' }), editable ? mgrSelect(fx, pog) : null),
    h('div', { class: 'pf2' }, h('span', { class: 'pf-branch' })));

  return initInfo(finishBlock(fx, pog, page, editable), fx);
}
// 오른쪽 집기 정보 칸 (매대 타입·고리·선반/파이프·이외집기)
const infoSide = (box, field, L, editable) => h('div', { class: 'pside' },
  box(L.type, field('fixtureType', h('input', { list: 'dl-fixtureType', placeholder: editable ? '고르거나 직접 입력 (예: 벽매대1000)' : '', title: '목록에서 고르거나 직접 써도 돼요. 새 이름은 용어 사전 매대타입에도 들어가요', onchange: e => { if (editable) addTypeGlossary(e.target.value); } }))),
  box(L.hook, h('div', { class: 'hook-row' },
    field('hookType', h('select', { class: 'hook-sel' })),
    h('span', { class: 'x' }, '×'),
    field('hookCount', h('input', { type: 'number', min: 0, class: 'hook-cnt', placeholder: '0' })))),
  box(L.sp, h('div', { class: 'sp-list' })),
  box(L.other, h('div', { class: 'ex-list' }), field('otherFixtures', h('textarea', { rows: 2, class: 'ex-memo', placeholder: editable ? '기타 메모 (선택)' : '' }))));
function initInfo(block, fx) {
  if (!block.querySelector('.pside')) return block;
  block._extras = structuredClone(fx.extras || []);
  renderExtras(block);
  block._sp = spRows(fx); renderSp(block);
  return block;
}
// 매대 타입 직접 입력 (사용자): 새 이름이면 용어 사전 '매대타입'에도 넣어서 다음부터 목록에 나오게
async function addTypeGlossary(name) {
  name = (name || '').trim(); const n = norm(name); if (!n || glossaryOf('매대타입').some(g => norm(g.ko) === n)) return;
  const id = 'ft_' + name.replace(/[\/.#$\[\]]/g, '_');
  try {
    await setDoc(doc(db, 'glossary', id), { cat: '매대타입', ko: name, auto: true, createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
    glLog({ id, cat: '매대타입', ko: name }, 'auto', []);
    toast(`'${name}'을 용어 사전 '매대타입'에도 넣었어요`);
  } catch (e) { console.warn('사전에 넣지 못했어요 (보안 규칙)', e.code || e); }
}
document.addEventListener('change', e => { if (state.view === 'pog-make' && e.target.matches?.('input[list="dl-fixtureType"]:not([disabled])')) addTypeGlossary(e.target.value); }); // Korea에서는 부르는 곳이 빠져 있었음

/* 이외집기: 사전 '집기'에서 고르고 × 수량 (여러 줄). fixture.extras = [{ id, name, qty }]
   사전에 없는 이름을 직접 쓰면 2.2 번역에서 빨간 ! 로 표시됨 */
/* 선반/파이프여부: 고리타입처럼 [선반 ▾] × [수량] 줄들. fixture.sp = [{ id, name, qty }]
   가져올 때 POG 사이트 선반·파이프 수로 자동으로 채움. 예전 글자(shelfPipe '선반 3 / 파이프 12')만 있으면 읽어서 줄로 바꿈.
   저장할 때 shelfPipe 글자도 같이 맞춰 둠 */
const SP_DEFAULT = ['선반', '파이프'];
const autoSp = (sh, pi) => [...(sh ? [{ id: 'p0', name: '선반', qty: sh }] : []), ...(pi ? [{ id: 'p1', name: '파이프', qty: pi }] : [])];
function spRows(fx) {
  if (Array.isArray(fx.sp)) return structuredClone(fx.sp);
  const t = (fx.shelfPipe || '').trim();
  if (!t) return autoSp(fx.shelfCount, fx.pipeCount);
  const rows = []; let m, i = 0; const re = /([^\d\/,·]+?)\s*(\d+)/g;
  while ((m = re.exec(t))) rows.push({ id: 'p' + i++, name: m[1].trim(), qty: Number(m[2]) });
  return rows.length ? rows : [{ id: 'p0', name: t, qty: '' }];
}
const spText = rows => rows.filter(r => (r.name || '').trim()).map(r => `${r.name}${r.qty !== '' && r.qty != null ? ' ' + r.qty : ''}`).join(' / ');
function renderSp(block) {
  const box = block.querySelector('.page .sp-list'); if (!box) return;
  const ed = block._editable, list = block._sp;
  const save = () => { const g = `${block._fx}|sp`; saveFx(block._pog, block._fx, 'sp', structuredClone(list), g); saveFx(block._pog, block._fx, 'shelfPipe', spText(list), g); };
  // 선택지 = 선반·파이프 + 사전 '선반/파이프' + 이 POG에서 직접 넣은 이름. 없으면 '+ 직접 입력…' (사용자: POG팀이 옵션에 없는 것도 넣게)
  const used = () => [...(state.fixtures?.values?.() || [])].flatMap(f => Array.isArray(f.sp) ? f.sp.map(r => r.name) : []).filter(Boolean);
  // 사전 이름과 이 POG에서만 쓴 이름을 나눠 보여줌. 띄어쓰기·대소문자만 다른 이름은 하나로 (사용자: 'BK 거는화일집기'가 두 번 보였음)
  const opts = cur => {
    const seen = new Set(), dict = [], only = [];
    const put = (arr, v) => { const k = norm(v); if (!k || seen.has(k)) return; seen.add(k); arr.push(v); };
    [...SP_DEFAULT, ...glossaryOf('선반/파이프').map(g => g.ko)].forEach(v => put(dict, v));
    if (cur && !seen.has(norm(cur))) put(only, cur);
    used().forEach(v => put(only, v));
    return { dict, only };
  };
  const CUSTOM = '__custom';
  box.replaceChildren(...list.map(x => {
    const { dict, only } = opts(x.name), opt = o => h('option', { value: o }, o);
    // 지금 값이 사전 이름과 띄어쓰기만 다르면 그 칸은 지금 값 그대로 보여줌
    const curAlias = x.name && !dict.includes(x.name) && !only.includes(x.name) ? [opt(x.name)] : [];
    const sel = h('select', { class: 'f sp-sel', disabled: !ed }, h('option', { value: '' }, ''), ...curAlias,
      h('optgroup', { label: '용어 사전' }, ...dict.map(opt)),
      only.length ? h('optgroup', { label: '이 POG에서 직접 쓴 이름 (사전에 없음)' }, ...only.map(opt)) : null,
      ed ? h('option', { value: CUSTOM }, '+ 직접 입력…') : null);
    sel.value = x.name || '';
    const qty = h('input', { class: 'f ex-qty', type: 'number', min: 0, placeholder: '0', disabled: !ed });
    qty.value = x.qty ?? '';
    // 사전에 없는 이름이면 ERP 질문 먼저. 창을 X로 닫으면 아무것도 저장 안 함 (사용자)
    sel.addEventListener('change', async () => {
      if (sel.value === CUSTOM) {
        const v = (prompt('선반/파이프 이름을 직접 써 주세요 (예: 걸이봉, 아크릴 선반)', '') || '').trim();
        if (!v) { sel.value = x.name || ''; return; }
        if (await addFxGlossary('선반/파이프', v) === null) { sel.value = x.name || ''; return; }
        x.name = v; save(); renderSp(block); return;
      }
      const v = sel.value;
      if (only.includes(v) && await addFxGlossary('선반/파이프', v) === null) { sel.value = x.name || ''; return; }
      x.name = v; save();
    });
    qty.addEventListener('input', () => { x.qty = qty.value === '' ? '' : Number(qty.value); save(); });
    return h('div', { class: 'ex-row' }, sel, h('span', { class: 'x' }, '×'), qty,
      ed ? h('button', { class: 'ex-del no-print', title: '삭제', onclick: () => { block._sp = list.filter(y => y !== x); save(); renderSp(block); } }, '×') : null);
  }), ...(ed ? [h('button', { class: 'ex-add no-print', onclick: () => { list.push({ id: uid(), name: '', qty: '' }); save(); renderSp(block); } }, '+ 추가')] : []));
  roFill(block);
}
// POG팀이 새로 넣은 선반/파이프 이름은 사전 '선반/파이프'에도 일단 넣어 둠 (사용자). 번역은 글사부가 나중에 채움
// POG팀이 새로 넣은 선반/파이프·집기 이름은 사전에도 넣음. 넣기 전에 'ERP 주문이 되는 제품입니까?' → 아니오 = 제작필요 (사용자)
const fxAsked = new Set();
async function addFxGlossary(cat, name) {
  name = (name || '').trim();
  const n = norm(name); if (!n || (cat === '선반/파이프' && SP_DEFAULT.some(x => norm(x) === n)) || glossaryOf(cat).some(g => norm(g.ko) === n)) return;
  const key = cat + '|' + n; if (fxAsked.has(key)) return; fxAsked.add(key);
  const erp = await askYesNo('ERP 주문이 되는 제품입니까?', `'${name}' (${cat === '집기' ? '이외집기' : '선반/파이프'})은(는) 용어 사전에 없는 새 이름이에요.\n아니오를 누르면 용어 사전에 '제작필요'로 표시돼요.`);
  if (erp === null) { fxAsked.delete(key); return null; } // X·바깥 누름 = 취소 (사전에도, 페이지에도 저장 안 함)
  const make = erp === false;
  const id = (cat === '집기' ? 'ex_' : 'sp_') + name.replace(/[\/.#$\[\]]/g, '_');
  try {
    await setDoc(doc(db, 'glossary', id), { cat, ko: name, auto: true, ...(make ? { make: true } : {}), createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
    glLog({ id, cat, ko: name }, 'auto', make ? [{ f: 'make', from: '', to: '○' }] : []);
    toast(`'${name}'을 용어 사전 '${cat}'에도 넣었어요` + (make ? ' (제작필요)' : ''));
  } catch (e) { fxAsked.delete(key); console.warn('사전에 넣지 못했어요 (보안 규칙)', e.code || e); }
}
function renderExtras(block) {
  const box = block.querySelector('.page .ex-list'); if (!box) return;
  const ed = block._editable, list = block._extras;
  const save = () => saveFx(block._pog, block._fx, 'extras', structuredClone(list));
  box.replaceChildren(...list.map(x => {
    const name = h('input', { class: 'f ex-name', list: 'dl-extras', placeholder: ed ? '고르거나 직접 입력' : '', title: '목록에서 고르거나 직접 써도 돼요. 새 이름은 ERP 질문 후 용어 사전 집기에도 들어가요', disabled: !ed });
    const qty = h('input', { class: 'f ex-qty', type: 'number', min: 0, placeholder: '0', disabled: !ed });
    name.value = x.name || ''; qty.value = x.qty ?? '';
    if (x.color) { name.style.color = x.color; qty.style.color = x.color; } // 수량에도 같은 색 (사용자)
    const col = ed ? h('input', { type: 'color', class: 'ex-color no-print', title: '글자 색', value: x.color || '#000000' }) : null;
    col?.addEventListener('input', () => { x.color = col.value; name.style.color = col.value; qty.style.color = col.value; save(); });
    name.addEventListener('input', () => { x.name = name.value; save(); });
    // 사전에 없는 새 집기면 ERP 질문 (사용자). 창을 X로 닫으면 고치기 전 이름으로 되돌림 (저장 안 함)
    let prev = x.name || '';
    name.addEventListener('focus', () => { prev = x.name || ''; });
    name.addEventListener('change', async () => {
      if (!ed) return;
      if (await addFxGlossary('집기', name.value) === null) { x.name = prev; name.value = prev; save(); toast('넣지 않았어요'); return; }
      prev = x.name || '';
    });
    qty.addEventListener('input', () => { x.qty = qty.value === '' ? '' : Number(qty.value); save(); });
    return h('div', { class: 'ex-row' }, col, name, h('span', { class: 'x' }, '×'), qty,
      ed ? h('button', { class: 'ex-del no-print', title: '삭제', onclick: () => { block._extras = list.filter(y => y !== x); save(); renderExtras(block); } }, '×') : null);
  }), ...(ed ? [h('button', { class: 'ex-add no-print', onclick: () => { list.push({ id: uid(), name: '', qty: '' }); save(); renderExtras(block); block.querySelector('.page .ex-row:last-of-type .ex-name')?.focus(); } }, '+ 집기 추가')] : []));
  roFill(block);
}
// 페이지 블록 마무리: 메모 층(네모·글상자·화살표·사진)과 편집 막대를 붙임
function finishBlock(fx, pog, page, editable) {
  const block = h('div', { class: 'page-block', 'data-id': fx.id });
  block._editable = editable;
  block._pog = pog.id; block._fx = fx.id;
  block._notes = structuredClone(fx.notes || []);
  block._sel = null;
  page.append(h('div', { class: 'anno' + (editable ? ' edit' : '') }));
  block._itemSig = itemSig(fx);
  if (editable) block._bar = buildNoteBar(block); // 오른쪽 패널에 붙여서 보여줌
  block.append(page);
  if (editable) page.addEventListener('pointerdown', e => {
    setEdActive(fx.id);
    if (e.target.closest('.nt, .nh')) return;
    if (state.split?.id === fx.id && e.target.closest('.pcanvas')) { splitPointer(e, block); return; }
    const rz = e.target.closest('.cv-blk-r');
    if (rz) { resizeBlock(e, block, rz.dataset.b); return; }
    const hd = e.target.closest('.cv-blk-h');
    if (hd) { dragBlock(e, block, hd.dataset.b); return; }
    const ce = e.target.closest('.cv-blk-c'); // 변 가운데 막대 = 바로 자르기 (사용자: 버튼 없이 마우스로)
    if (ce) { cropEdge(e, block, ce.dataset.b, ce.dataset.k); return; }
    selectNote(block, null);
    const item = e.target.closest('.cv-item');
    selectItem(block, item ? item.dataset.id : null);
    // 매대·옮겨 온 매대 그림 안을 누르면 그 매대를 고르고, 끌면 옮김 (사용자: 그림처럼 마우스로)
    const grp = e.target.closest('.pcanvas .cv-bgrp');
    if (grp && !state.crop && grp.querySelector(':scope > .cv-blk')) dragBlock(e, block, grp.dataset.b, false);
  });
  renderNotes(block);
  return block;
}

/* ---------- 추가 페이지 (POG 없이 사진·글·메모만) ---------- */
// 빈 페이지 팀명 선택지: 사전 '팀명' + 이 POG 페이지들의 팀명 (지금 값도 남겨 둠)
function teamOptions(cur) {
  const names = [...glossaryOf('팀명').map(g => g.ko), ...[...(state.fixtures?.values?.() || [])].filter(f => f.kind !== 'free').map(f => catName(f.teamName))].filter(Boolean);
  return ['', ...new Set([...names.sort((a, b) => a.localeCompare(b, 'ko')), ...(cur ? [catName(cur)] : [])])];
}
function fillTeamSelect(sel, v) {
  const opts = teamOptions(v), sig = opts.join('|');
  if (sel.dataset.sig !== sig) { sel.replaceChildren(...opts.map(t => h('option', { value: t }, t || '팀명 고르기'))); sel.dataset.sig = sig; }
  if (sel !== document.activeElement) sel.value = catName(v || '');
}
function buildFreePage(fx, pog, { editable, field, L = LABELS_KO, box, onItem }) {
  // 빈 페이지 (사용자): fx.info = 오른쪽 집기 정보 칸, 다른 페이지에서 잘라 붙인 매대(items·props)가 있으면 그림
  const hasCv = (fx.items || []).length || (fx.props || []).length;
  const body = hasCv || fx.info
    ? h('div', { class: 'pb' + (fx.info && fx.infoH ? ' info-h' : '') },
      hasCv ? h('div', { class: 'pcanvas' }, buildCanvas(fx, fx.info ? (fx.infoH ? CANVAS_HW : CANVAS_W) : CANVAS_W + 208, fx.info && fx.infoH ? CANVAS_HH : CANVAS_H, onItem, { blockUI: editable, noCut: state.crop?.id === fx.id && !state.crop.bid, noBlockCut: state.crop?.id === fx.id ? state.crop.bid || null : null })) : h('div', { class: 'pcanvas free-blank' }),
      fx.info ? infoSide(box, field, L, editable) : null)
    : h('div', { class: 'pb free-body' });
  const page = h('div', { class: 'page free' },
    h('div', { class: 'ph' }, field('headerName', h('input', { class: 'ph-name', placeholder: '제목 (예: 3단 각고리 참고사진)' })),
      // 빈 페이지도 도면 매대에 연결 (사용자). 고르면 제목에 도면 매대명이 들어감
      editable ? h('button', { class: 'ph-dw no-print', type: 'button', title: '도면에서 매대를 골라 제목에 넣어요', onclick: () => openHeaderPicker(pog, fx) }, '📐 도면에서 고르기') : null,
      // 팀명(카테고리): 있는 것 중에서만 고름 (사용자) — 사전 '팀명' + 이 POG에 있는 팀명
      editable ? field('teamName', h('select', { class: 'ph-cat ph-cat-sel', title: '팀명(카테고리) 고르기' }, ...teamOptions(fx.teamName).map(t => h('option', { value: t }, t || '팀명 고르기'))))
        : h('div', { class: 'ph-cat' }, fx._cat ?? catName(fx.teamName))),
    body,
    h('div', { class: 'pf1' }, L.mgr + ' ', h('span', { class: 'pf-mgr' }), editable ? mgrSelect(fx, pog) : null),
    h('div', { class: 'pf2' }, h('span', { class: 'pf-branch' })));
  return initInfo(finishBlock(fx, pog, page, editable), fx);
}
// 썸네일에 매대 그림을 그릴지: 매대 페이지, 또는 매대를 붙여넣은 빈 페이지
const thCv = fx => !!fx && (fx.kind !== 'free' || !!(fx.items || []).length || !!(fx.props || []).length);
const sortedFx = () => [...state.fixtures.values()].sort((a, b) => a.order - b.order);
async function addFreePage(pogId, afterOrder) {
  const list = sortedFx(), next = list.find(f => f.order > afterOrder);
  const order = next ? (afterOrder + next.order) / 2 : afterOrder + 1; // 사이에 끼워 넣기
  const id = 'free_' + Date.now().toString(36);
  track(pogId, id, 'new');
  try {
    await setDoc(doc(db, 'pogs', pogId, 'fixtures', id), {
      kind: 'free', order, headerName: '', notes: [], items: [], props: [], memo: '', photos: [],
      teamName: '', mdName: '', createdAt: serverTimestamp(), createdBy: me(),
    });
    toast('빈 페이지를 추가했어요');
    setTimeout(() => { state.pageEls.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setEdActive(id); }, 300);
  } catch (e) { toast('추가 실패: ' + e.message); }
}
// 페이지 순서 바꾸기 (화면에 보이는 페이지 기준. 붙인 매대는 붙은 페이지를 따라감). 바뀐 순서대로 order를 1, 2, 3… 다시 매김
// opt = { g: 되돌리기 묶음, act: 기록 글, fx: 기록할 페이지, what } — 순서 기록은 줄마다가 아니라 한 줄로 (사용자)
async function reorderPages(pogId, ids, opt = {}) {
  const changed = ids.map((id, i) => [id, i + 1]).filter(([id, o]) => state.fixtures.get(id)?.order !== o), g = opt.g || undoGroup();
  if (!changed.length) return;
  changed.forEach(([id]) => track(pogId, id, ['order'], g));
  addLog(['pogs', pogId], { fx: opt.fx || '__cover', area: 'make', act: opt.act || '페이지 순서 바꿈', what: opt.what || `${changed.length}장` });
  try {
    for (let i = 0; i < changed.length; i += 400) {
      const b = writeBatch(db);
      changed.slice(i, i + 400).forEach(([id, o]) => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { order: o }));
      await b.commit();
    }
  } catch (e) { alert('순서를 바꾸지 못했어요: ' + (e.code || e.message)); }
}
const shownIds = () => [...(state.edComposed?.keys() || [])];
// fxIds = 페이지 하나 또는 여러 장 (썸네일에서 Shift·Ctrl로 고른 것). 여러 장이면 서로 순서는 그대로 두고 함께 움직임
function movePage(pogId, fxIds, dir, opt = {}) {
  const ids = shownIds(), mv = new Set([fxIds].flat());
  const idx = ids.map((x, i) => mv.has(x) ? i : -1).filter(i => i >= 0);
  if (!idx.length || (dir < 0 ? idx[0] === 0 : idx.at(-1) === ids.length - 1)) return;
  for (const i of dir < 0 ? idx : idx.reverse()) [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  const names = [...mv].map(id => state.fixtures.get(id)).filter(Boolean).map(displayName);
  return reorderPages(pogId, ids, { act: dir < 0 ? '페이지 앞으로' : '페이지 뒤로', fx: mv.size === 1 ? [...mv][0] : '__cover', what: names.slice(0, 3).join(', ') + (names.length > 3 ? ` 외 ${names.length - 3}장` : ''), ...opt });
}
function placePage(pogId, fxIds, beforeId) { // beforeId 앞으로 (null이면 맨 뒤)
  const all = shownIds(), mv = new Set([fxIds].flat()), moving = all.filter(x => mv.has(x));
  if (!moving.length || mv.has(beforeId)) return;
  const ids = all.filter(x => !mv.has(x)), k = beforeId ? ids.indexOf(beforeId) : ids.length;
  ids.splice(k < 0 ? ids.length : k, 0, ...moving);
  if (ids.every((x, i) => x === all[i])) return;
  const names = moving.map(id => state.fixtures.get(id)).filter(Boolean).map(displayName);
  return reorderPages(pogId, ids, { act: '페이지 옮김', fx: moving.length === 1 ? moving[0] : '__cover', what: names.slice(0, 3).join(', ') + (names.length > 3 ? ` 외 ${names.length - 3}장` : '') });
}
// 페이지 삭제 (매대 페이지·추가 페이지 모두). 붙여 둔 매대가 있으면 떼어서 따로 페이지로 남김
// 제품이 하나도 없는 매대 페이지 (추가 페이지·붙여진 매대 제외, 붙인 페이지는 붙은 매대까지 합쳐서 봄)
const emptyPages = () => composeFx(sortedFx()).filter(f => f.kind !== 'free' && !(f.items || []).length);
async function deleteEmptyPages(pogId) {
  const list = emptyPages(); if (!list.length) return;
  if (!confirm(`제품이 하나도 없는 매대 페이지 ${list.length}장을 지울까요?\n${list.map(displayName).join(', ')}\n(Ctrl+Z로 되돌릴 수 있어요)`)) return;
  try {
    const g = undoGroup(), ids = list.flatMap(f => [f.id, ...((f._parts || []).map(p => p.id))]).filter((v, i, s) => s.indexOf(v) === i);
    let b = writeBatch(db), n = 0;
    for (const id of ids) { track(pogId, id, '*', g); b.delete(doc(db, 'pogs', pogId, 'fixtures', id)); if (++n >= 400) { await b.commit(); b = writeBatch(db); n = 0; } }
    track(pogId, '__pog', ['fixtureCount'], g);
    b.update(doc(db, 'pogs', pogId), { fixtureCount: Math.max(0, (state.currentPog?.fixtureCount || ids.length) - ids.length), updatedAt: serverTimestamp() });
    await b.commit();
    toast(`제품 없는 페이지 ${ids.length}장을 지웠어요 · Ctrl+Z로 되돌릴 수 있어요`);
  } catch (e) { alert('지우지 못했어요: ' + (e.code || e.message)); }
}
async function deletePage(pogId, fx) {
  const kids = (fx.merged || []).filter(id => state.fixtures.get(id)?.mergedInto === fx.id);
  const msg = fx.kind === 'free' ? `'${displayName(fx)}' 페이지를 삭제할까요?`
    : `'${displayName(fx)}' 페이지를 삭제할까요?\n입력한 매대명·고리·이외집기·메모도 함께 지워져요.${kids.length ? `\n붙여 둔 매대 ${kids.length}개는 떼어져서 따로 페이지로 남아요.` : ''}\n(나중에 POG 사이트에서 다시 가져오면 이 매대가 맨 뒤에 다시 생길 수 있어요)`;
  if (!confirm(msg)) return;
  try {
    const b = writeBatch(db), g = undoGroup();
    kids.forEach(id => track(pogId, id, ['mergedInto'], g)); track(pogId, fx.id, '*', g); track(pogId, '__pog', ['fixtureCount'], g);
    kids.forEach(id => b.update(doc(db, 'pogs', pogId, 'fixtures', id), { mergedInto: '' }));
    b.delete(doc(db, 'pogs', pogId, 'fixtures', fx.id));
    if (fx.kind !== 'free') b.update(doc(db, 'pogs', pogId), { fixtureCount: Math.max(0, (state.currentPog?.fixtureCount || 1) - 1), updatedAt: serverTimestamp() });
    await b.commit();
    toast(`'${displayName(fx)}' 페이지를 삭제했어요 · Ctrl+Z로 되돌릴 수 있어요`); // 메모 사진 파일은 되돌릴 수 있게 남겨 둠
  } catch (e) { alert('삭제하지 못했어요: ' + (e.code || e.message)); }
}

/* ---------- 메모: 네모 박스 · 글상자 · 화살표 · 사진 ----------
   fixture.notes = [{ id, t:'box'|'text'|'arrow'|'img', ... }]  좌표는 A4 페이지 안의 px
   글상자 글자(text)는 2.2 번역에서 id로 언어별 번역을 붙임 */
const NOTE_COLORS = ['#e60012', '#f7931e', '#ffd400', '#2e9e5b', '#00a0e9', '#7b4fd6', '#222222', '#ffffff'];
const uid = () => Math.random().toString(36).slice(2, 9);
const rgba = (hex, a) => { const n = parseInt((hex || '#000000').slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
// 새 메모는 마지막으로 고른 서식(색·배경·테두리·크기·굵기)을 그대로 씀 (사용자: 서식 유지). 이 컴퓨터 브라우저에 기억
const NOTE_STYLE_KEYS = { box: ['color', 'fill', 'alpha', 'bw'], text: ['bg', 'color', 'border', 'fs'], arrow: ['color', 'bw'] };
const noteStyle = (() => { try { return JSON.parse(localStorage.getItem('noteStyle') || '{}') || {}; } catch { return {}; } })();
function rememberNoteStyle(n) {
  const keys = NOTE_STYLE_KEYS[n.t]; if (!keys) return;
  noteStyle[n.t] = Object.fromEntries(keys.filter(k => k in n).map(k => [k, n[k]]));
  try { localStorage.setItem('noteStyle', JSON.stringify(noteStyle)); } catch { }
}
const NOTE_NEW = {
  box: () => ({ t: 'box', x: 120, y: 320, w: 240, h: 120, color: '#e60012', fill: false, alpha: 0.3, bw: 3, ...noteStyle.box }),
  text: () => ({ t: 'text', x: 150, y: 360, w: 170, h: 30, text: '메모', bg: '#ffffff', color: '#222222', border: '', fs: 14, ...noteStyle.text }), // 글상자 처음 배경 = 흰색 (사용자)
  arrow: () => ({ t: 'arrow', x1: 220, y1: 330, x2: 360, y2: 420, color: '#2e9e5b', bw: 3, ...noteStyle.arrow }),
};
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
let noteSaveBlock = null; // Delete 키로 지울 때 쓰는, 지금 선택된 메모가 있는 페이지

function saveNotes(block) { saveFx(block._pog, block._fx, 'notes', structuredClone(block._notes)); }
// 메모 여러 개 고르기 (사용자): Shift·Ctrl+클릭으로 더하거나 빼기. block._msel = 고른 메모 id들, block._sel = 마지막으로 고른 것
const selIds = block => block._msel?.size ? [...block._msel].filter(id => block._notes.some(n => n.id === id)) : (block._sel ? [block._sel] : []);
function selectNote(block, id, { add = false } = {}) {
  if (block._cropNote && block._cropNote !== id) block._cropNote = null; // 다른 메모를 누르면 사진 자르기 끝
  if (id) setEdActive(block._fx);
  if (add && id) {
    const s2 = new Set(selIds(block)); s2.has(id) ? s2.delete(id) : s2.add(id);
    block._msel = s2; block._sel = s2.has(id) ? id : ([...s2].pop() || null); noteSaveBlock = s2.size ? block : null;
    renderNotes(block); renderNoteBar(block); return;
  }
  if (block._sel === id && (block._msel?.size || 0) <= 1) return;
  block._sel = id; block._msel = new Set(id ? [id] : []); noteSaveBlock = id ? block : null;
  renderNotes(block); renderNoteBar(block);
}
// 복사·붙여넣기 (사용자: 메모를 여러 개 골라 다른 페이지에). Ctrl+C / Ctrl+V 또는 메모 막대 버튼. 붙일 때 같은 자리에
function copyNotes(block) {
  const ids = new Set(selIds(block)); if (!ids.size) return;
  const src = block._notes.filter(n => ids.has(n.id));
  let marked = false; src.forEach(n => { if (n.t === 'img' && n.path && !n.shared) { n.shared = true; marked = true; } }); // 같은 사진 파일을 같이 쓰게 됨 → 지울 때 파일은 남김
  if (marked) saveNotes(block);
  state.noteClip = src.map(n => { const c = structuredClone(n); delete c.id; if (c.t === 'img') { delete c.path; c.shared = true; } return c; });
  state.lastClip = 'notes';
  toast(`메모 ${src.length}개를 복사했어요. 붙일 페이지를 보고 Ctrl+V (또는 메모 막대 '📋 붙여넣기')`);
  state.pageEls?.forEach(b => { if (b._bar) renderNoteBar(b); });
}
function pasteNotes(block) {
  const clip = state.noteClip; if (!clip?.length || !block?._editable) return;
  const ids = clip.map(c => { const n = structuredClone(c); n.id = uid(); block._notes.push(n); return n.id; });
  saveNotes(block);
  block._msel = new Set(ids); block._sel = ids.at(-1); noteSaveBlock = block; setEdActive(block._fx);
  renderNotes(block); renderNoteBar(block);
  toast(`메모 ${ids.length}개를 붙였어요. 끌어서 자리를 맞추세요 (Ctrl+Z로 되돌릴 수 있어요)`);
}
function renderNotes(block) {
  const layer = $('.anno', block); if (!layer) return;
  layer.innerHTML = '';
  const ed = block._editable;
  for (const n of block._notes) {
    const msel = selIds(block), sel = ed && msel.includes(n.id), handles = sel && n.id === block._sel && msel.length <= 1;
    if (n.t === 'arrow') {
      const svg = svgEl('svg', { class: 'nt-svg' }), mid = 'm' + uid();
      const mk = svgEl('marker', { id: mid, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
      mk.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: n.color }));
      const defs = svgEl('defs'); defs.append(mk); svg.append(defs);
      svg.append(svgEl('line', { x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, stroke: n.color, 'stroke-width': n.bw || 3, 'marker-end': `url(#${mid})`, 'stroke-linecap': 'round' }));
      if (ed) {
        const hit = svgEl('line', { x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, class: 'nt nt-hit' + (sel ? ' sel' : ''), 'data-id': n.id });
        hit.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'move'));
        svg.append(hit);
      }
      layer.append(svg);
      if (handles) for (const k of ['1', '2']) {
        const hd = h('div', { class: 'nh nh-pt', style: `left:${n['x' + k]}px;top:${n['y' + k]}px` });
        hd.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'p' + k));
        layer.append(hd);
      }
      continue;
    }
    const st = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;` + (n.t === 'img' && n.ang ? `transform:rotate(${n.ang}deg);` : ''); // 사진 회전 (사용자: 손잡이로 돌리기)
    let el;
    if (n.t === 'box') el = h('div', { class: 'nt nt-box', style: st + `border:${n.bw || 3}px solid ${n.color};background:${n.fill ? rgba(n.color, n.alpha ?? 0.3) : 'transparent'}` });
    else if (n.t === 'text') el = h('div', { class: 'nt nt-text', style: st + `background:${n.bg || 'transparent'};color:${n.color || '#222'};border:${n.border ? '2px solid ' + n.border : '0'}` },
      h('div', { class: 'nt-tx', style: `font-size:${n.fs || 14}px` }, n.text || '')); // 글은 안쪽 칸에 (모서리 점이 잘리지 않게)
    else if (n.t === 'img') { // 자른 사진(n.crop = 원래 사진에서 보이는 부분 x·y·w·h, 0~1)은 넘치는 부분을 숨김. 자르는 중엔 원래 사진 전체를 흐리게
      const c = n.crop, cropping = block._cropNote === n.id;
      const pos = c ? `position:absolute;max-width:none;width:${100 / c.w}%;height:${100 / c.h}%;left:${-c.x / c.w * 100}%;top:${-c.y / c.h * 100}%` : '';
      // 회전(n.rot = 0·90·180·270, 사용자): 상자(x·y·w·h)는 보이는 모양 그대로, 안의 사진만 돌림 (90·270이면 가로·세로를 바꿔서)
      const rot = ((n.rot || 0) % 360 + 360) % 360, sw = rot === 90 || rot === 270;
      const inner = h('img', { src: n.url, alt: '', draggable: 'false', style: pos });
      el = h('div', { class: 'nt nt-img' + (cropping ? ' cropping' : ''), style: st },
        cropping && c ? h('img', { class: 'nt-cghost', src: n.url, alt: '', draggable: 'false', style: pos }) : '',
        h('div', { class: 'nt-clip' }, rot ? h('div', { class: 'nt-rot', style: `position:absolute;left:50%;top:50%;width:${sw ? n.h : n.w}px;height:${sw ? n.w : n.h}px;transform:translate(-50%,-50%) rotate(${rot}deg);overflow:hidden` }, inner) : inner));
    }
    else continue;
    el.dataset.id = n.id;
    if (sel) el.classList.add('sel');
    if (ed) {
      el.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'move'));
      if (n.t === 'text') el.addEventListener('dblclick', e => { e.stopPropagation(); editNoteText(block, n, el); }); // 더블클릭 = 상자 안에서 바로 고치기 (사용자)
      if (handles && n.t === 'img' && block._cropNote !== n.id) { const hr = h('div', { class: 'nh nh-rot', title: '끌어서 돌리기 (Shift = 15°씩)' }); hr.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'rot')); el.append(hr); }
      if (handles) for (const c of ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']) { const hd = h('div', { class: 'nh nh-' + c }); hd.addEventListener('pointerdown', e => startNoteDrag(e, block, n, 'r-' + c)); el.append(hd); }
    }
    layer.append(el);
    if (n.t === 'text') fitText(el.querySelector('.nt-tx'), n.fs || 14);
  }
}
// 글상자 안에서 바로 글 고치기: 다 쓰고 밖을 누르거나 Esc
function editNoteText(block, n, el) {
  const tx = el.querySelector('.nt-tx'); if (!tx || tx.isContentEditable) return;
  tx.contentEditable = 'plaintext-only'; if (tx.contentEditable !== 'plaintext-only') tx.contentEditable = 'true';
  el.classList.add('editing'); tx.style.fontSize = (n.fs || 14) + 'px';
  tx.focus(); const r = document.createRange(); r.selectNodeContents(tx); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
  const stop = e => e.stopPropagation();
  tx.addEventListener('pointerdown', stop); tx.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') tx.blur(); });
  tx.addEventListener('input', () => { n.text = tx.innerText.replace(/\n$/, ''); const ta = block._bar?.querySelector('.nb-text'); if (ta) ta.value = n.text; saveNotes(block); });
  tx.addEventListener('blur', () => { tx.contentEditable = 'false'; el.classList.remove('editing'); renderNotes(block); }, { once: true });
}
// 글상자: 상자 크기는 그대로 두고, 글이 넘치면 글자를 줄여서 맞춤 (화면에 보일 때만 잴 수 있음)
function fitText(el, fs) {
  if (!el.isConnected || !el.clientHeight) return;
  let f = fs;
  while (f > 7 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) { f -= 1; el.style.fontSize = f + 'px'; }
}
function startNoteDrag(e, block, n, mode) {
  if (e.target?.isContentEditable) return; // 글상자 안에서 글 고치는 중
  const z = ZP();
  e.preventDefault(); e.stopPropagation();
  if ($('#ed-side')?.contains(document.activeElement)) document.activeElement.blur(); // 패널에서 글 쓰던 중이면 끝내고 이 페이지로
  if (mode === 'move' && (e.shiftKey || e.ctrlKey || e.metaKey)) { selectNote(block, n.id, { add: true }); return; } // 여러 개 고르기
  const group = mode === 'move' && selIds(block).length > 1 && selIds(block).includes(n.id); // 고른 메모 여럿을 같이 옮김
  if (!group) selectNote(block, n.id);
  const sx = e.clientX, sy = e.clientY, o = { ...n };
  const others = group ? block._notes.filter(x => x !== n && selIds(block).includes(x.id)).map(x => [x, { ...x }]) : [];
  let moved = false;
  block._dragging = true;
  const ang = n.t === 'img' ? (n.ang || 0) : 0, ra = ang * Math.PI / 180, ca = Math.cos(ra), sa = Math.sin(ra);
  const ctr = mode === 'rot' ? (() => { const r = e.currentTarget.parentElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })() : null;
  const mv = ev => {
    let dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    if (mode === 'rot') { // 회전: 사진 가운데 기준, Shift = 15°씩, 0·90·180·270 근처는 딱 맞춤
      let a = Math.atan2(ev.clientY - ctr.y, ev.clientX - ctr.x) * 180 / Math.PI + 90;
      a = ((a % 360) + 360) % 360;
      if (ev.shiftKey) a = Math.round(a / 15) * 15; else { const q = Math.round(a / 90) * 90; if (Math.abs(a - q) < 4) a = q; }
      n.ang = Math.round(a) % 360; if (!n.ang) delete n.ang;
      renderNotes(block); return;
    }
    if (ang && mode.startsWith('r-')) { const lx = ca * dx + sa * dy, ly = -sa * dx + ca * dy; dx = lx; dy = ly; } // 화면 방향 → 사진 방향
    const mvOne = (m, oo) => { if (m.t === 'arrow') { m.x1 = oo.x1 + dx; m.y1 = oo.y1 + dy; m.x2 = oo.x2 + dx; m.y2 = oo.y2 + dy; } else { m.x = Math.round(oo.x + dx); m.y = Math.round(oo.y + dy); } };
    if (mode === 'move') { mvOne(n, o); others.forEach(([m, oo]) => mvOne(m, oo)); }
    else if (mode.startsWith('r-')) { // 네 모서리: 반대쪽 모서리는 그대로
      const c = mode.slice(2), west = c.includes('w'), north = c.includes('n'), horiz = /[ew]/.test(c), vert = /[ns]/.test(c);
      let w = horiz ? Math.max(16, Math.round(west ? o.w - dx : o.w + dx)) : o.w;
      let hh = vert ? Math.max(16, Math.round(north ? o.h - dy : o.h + dy)) : o.h;
      const crop = n.t === 'img' && block._cropNote === n.id;
      if (n.t === 'img' && c.length === 2 && !crop) hh = Math.max(16, Math.round(w * o.h / o.w)); // 사진: 모서리 = 비율 유지, 변 = 가로·세로 따로 늘리기
      if (crop) { // 자르기: 사진 크기·자리는 그대로, 보이는 네모만 바뀜 (원래 사진 밖으로는 못 넓힘)
        const c0 = o.crop || { x: 0, y: 0, w: 1, h: 1 }, fw = o.w / c0.w, fh = o.h / c0.h, ox = o.x - c0.x * fw, oy = o.y - c0.y * fh;
        let x0 = west ? o.x + o.w - w : o.x, y0 = north ? o.y + o.h - hh : o.y, x1 = x0 + w, y1 = y0 + hh;
        x0 = Math.max(ox, x0); y0 = Math.max(oy, y0); x1 = Math.min(ox + fw, x1); y1 = Math.min(oy + fh, y1);
        n.x = x0; n.y = y0; n.w = x1 - x0; n.h = y1 - y0;
        n.crop = { x: (x0 - ox) / fw, y: (y0 - oy) / fh, w: (x1 - x0) / fw, h: (y1 - y0) / fh };
      } else {
      n.w = w; n.h = hh;
      n.x = west ? o.x + o.w - w : o.x;
      n.y = north ? o.y + o.h - hh : o.y;
      }
      if (ang) { // 돌린 사진: 가운데가 바뀐 만큼 돌려서 옮김 → 끄는 반대쪽 모서리가 제자리
        const c0x = o.x + o.w / 2, c0y = o.y + o.h / 2, ddx = n.x + n.w / 2 - c0x, ddy = n.y + n.h / 2 - c0y;
        n.x = c0x + ca * ddx - sa * ddy - n.w / 2; n.y = c0y + sa * ddx + ca * ddy - n.h / 2;
      }
    }
    else { n['x' + mode[1]] = o['x' + mode[1]] + dx; n['y' + mode[1]] = o['y' + mode[1]] + dy; }
    renderNotes(block);
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    block._dragging = false;
    if (moved) saveNotes(block);
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function addNote(block, n) {
  n.id = uid();
  block._notes.push(n);
  saveNotes(block); selectNote(block, n.id);
}
function removeNote(block, id) {
  const ids = new Set(id ? [id] : []);
  const gone = block._notes.filter(x => ids.has(x.id)); if (!gone.length) return;
  block._notes = block._notes.filter(x => !ids.has(x.id));
  gone.forEach(n => { if (n.path && !n.shared) deleteObject(sRef(st, n.path)).catch(() => { }); }); // 복사해서 같이 쓰는 사진 파일은 남김
  block._sel = null; block._msel = new Set(); noteSaveBlock = null;
  saveNotes(block); renderNotes(block); renderNoteBar(block);
}
async function addImageNote(block, file) {
  toast('사진 올리는 중…');
  try {
    const blob = await resizeImage(file, 1400);
    const bmp = await createImageBitmap(blob);
    const path = `pogs/${block._pog}/${block._fx}/notes/${Date.now()}_${uid()}.jpg`;
    await uploadBytes(sRef(st, path), blob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(sRef(st, path));
    const w = 240, hh = Math.round(w * bmp.height / bmp.width);
    addNote(block, { t: 'img', x: 140, y: 300, w, h: hh, url, path });
  } catch (e) { toast('사진 올리기 실패: ' + e.message); }
}

// 편집 막대: 추가 버튼 + 선택한 메모의 색·채우기·글 등
function buildNoteBar(block) {
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
  file.onchange = () => { if (file.files[0]) addImageNote(block, file.files[0]); file.value = ''; };
  return h('div', { class: 'nbar no-print' },
    h('div', { class: 'nb-add' }, h('span', { class: 'mut' }, '메모 추가'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.box()) }, '▭ 네모'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.text()) }, '✎ 글상자'),
      h('button', { class: 'btn small', onclick: () => addNote(block, NOTE_NEW.arrow()) }, '↗ 화살표'),
      h('button', { class: 'btn small', onclick: () => file.click() }, '🖼 사진'), file),
    h('div', { class: 'nb-props' }));
}
function swatches(cur, onPick, { none = false } = {}) {
  return h('span', { class: 'sw-row' },
    none ? h('button', { class: 'sw sw-none' + (!cur ? ' on' : ''), title: '없음', onclick: () => onPick('') }, '×') : null,
    ...NOTE_COLORS.map(c => h('button', { class: 'sw' + (cur === c ? ' on' : ''), style: `background:${c}`, title: c, onclick: () => onPick(c) })),
    h('input', { type: 'color', class: 'sw-pick', value: cur || '#000000', title: '다른 색', onchange: e => onPick(e.target.value) }));
}
function renderNoteBar(block) {
  const box = block._bar?.querySelector('.nb-props'); if (!box) return;
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return; // 글 쓰는 중
  box.innerHTML = '';
  const pasteBtn = state.noteClip?.length ? h('button', { class: 'btn small', title: 'Ctrl+V', onclick: () => pasteNotes(block) }, `📋 붙여넣기 (${state.noteClip.length}개)`) : ''; // null이면 'null' 글자가 보였음
  const ids = selIds(block);
  if (ids.length > 1) { // 여러 개 고름
    box.append(h('b', {}, `메모 ${ids.length}개 고름`), h('span', { class: 'mut' }, ' · 하나를 끌면 같이 옮겨져요'), h('span', { class: 'nb-sp' }),
      h('button', { class: 'btn small', title: 'Ctrl+C', onclick: () => copyNotes(block) }, '📄 복사'), pasteBtn,
      h('button', { class: 'btn small ghost', onclick: () => selectNote(block, null) }, '고르기 풀기'),
      h('button', { class: 'btn small ghost danger', onclick: () => { if (confirm(`메모 ${ids.length}개를 지울까요?`)) removeSelNotes(block); } }, '삭제'));
    return;
  }
  const n = block._notes.find(x => x.id === block._sel);
  if (!n) { box.append(h('span', { class: 'mut' }, '메모를 누르면 색·채우기를 바꿀 수 있어요. Shift(또는 Ctrl)+클릭으로 여러 개 골라 복사(Ctrl+C)·붙여넣기(Ctrl+V)해요.'),
    block._notes.length > 1 ? h('button', { class: 'btn small ghost', onclick: () => { block._msel = new Set(block._notes.map(x => x.id)); block._sel = block._notes.at(-1).id; noteSaveBlock = block; setEdActive(block._fx); renderNotes(block); renderNoteBar(block); } }, `이 페이지 메모 모두 고르기 (${block._notes.length}개)`) : '',
    pasteBtn); return; }
  const set = (patch) => { Object.assign(n, patch); rememberNoteStyle(n); saveNotes(block); renderNotes(block); renderNoteBar(block); };
  const lab = t => h('span', { class: 'nb-l' }, t);
  const sel = (v, opts, on) => { const s = h('select', { class: 'nb-sel' }, ...opts.map(([k, t]) => h('option', { value: k }, t))); s.value = String(v); s.onchange = () => on(s.value); return s; };
  if (n.t === 'box') box.append(
    lab('색'), swatches(n.color, c => set({ color: c || n.color })),
    h('label', { class: 'nb-chk' }, h('input', { type: 'checkbox', checked: !!n.fill, onchange: e => set({ fill: e.target.checked }) }), ' 채우기'),
    n.fill ? sel(n.alpha ?? 0.3, [['0.25', '연하게'], ['0.5', '중간'], ['1', '진하게']], v => set({ alpha: Number(v) })) : '',
    lab('굵기'), sel(n.bw || 3, [['1', '1'], ['2', '2'], ['3', '3'], ['5', '5']], v => set({ bw: Number(v) })));
  if (n.t === 'text') {
    const ta = h('textarea', { class: 'nb-text', rows: 2 });
    ta.value = n.text || '';
    ta.addEventListener('input', () => {
      n.text = ta.value; // 상자 크기는 그대로 (넘치면 글자가 작아짐)
      const tx = block.querySelector(`.anno .nt[data-id="${n.id}"] .nt-tx`); // 메모 전체를 다시 그리면 버벅여서 그 글만 바꿈 (사용자)
      if (tx) { tx.textContent = n.text; tx.style.fontSize = (n.fs || 14) + 'px'; fitText(tx, n.fs || 14); } else renderNotes(block);
      saveNotes(block);
    });
    box.append(ta,
      lab('배경'), swatches(n.bg, c => set({ bg: c }), { none: true }),
      lab('글자'), swatches(n.color, c => set({ color: c || '#222222' })),
      lab('테두리'), swatches(n.border, c => set({ border: c }), { none: true }),
      lab('크기'), sel(n.fs || 14, [['10', '10'], ['12', '12'], ['14', '14'], ['18', '18'], ['24', '24'], ['32', '32']], v => set({ fs: Number(v) })));
  }
  if (n.t === 'arrow') box.append(lab('색'), swatches(n.color, c => set({ color: c || n.color })),
    lab('굵기'), sel(n.bw || 3, [['2', '2'], ['3', '3'], ['5', '5'], ['8', '8']], v => set({ bw: Number(v) })));
  if (n.t === 'img') {
    const on = block._cropNote === n.id;
    const rotNote = d => { // 가운데를 그대로 두고 90° 돌림 → 상자 가로·세로가 바뀜
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2, w = n.h, hh = n.w;
      n.rot = (((n.rot || 0) + d) % 360 + 360) % 360; n.w = w; n.h = hh; n.x = Math.round(cx - w / 2); n.y = Math.round(cy - hh / 2);
      rememberNoteStyle(n); saveNotes(block); renderNotes(block); renderNoteBar(block);
    };
    const endCropN = () => { block._cropNote = null; if (n.crop && n.crop.x <= 0.001 && n.crop.y <= 0.001 && n.crop.w >= 0.999 && n.crop.h >= 0.999) delete n.crop; saveNotes(block); renderNotes(block); renderNoteBar(block); };
    box.append(on ? h('span', { class: 'mut' }, '✂ 자르는 중: 모서리·변의 점을 안쪽으로 끌면 그만큼 잘려요 (흐린 부분 = 잘려 나가는 곳)') : h('span', { class: 'mut' }, '모서리 점 = 비율 그대로 크기 바꾸기 · 변 가운데 점 = 가로만·세로만 늘리고 줄이기'),
      on ? '' : h('span', { class: 'mut' }, `· 위쪽 동그라미를 끌면 돌아가요 (Shift = 15°씩)${n.ang ? ` · 지금 ${n.ang}°` : ''}`),
      !on && (n.ang || n.rot) ? h('button', { class: 'btn small ghost', onclick: () => { if (n.rot) rotNote(-n.rot); delete n.ang; saveNotes(block); renderNotes(block); renderNoteBar(block); } }, '회전 없애기') : '',
      on ? h('button', { class: 'btn small primary', onclick: endCropN }, '✓ 자르기 끝') : h('button', { class: 'btn small', onclick: () => { if (((n.rot || 0) % 360 + 360) % 360) { toast('사진을 자를 때는 회전을 처음 방향(0°)으로 돌려 주세요'); return; } block._cropNote = n.id; if (!n.crop) n.crop = { x: 0, y: 0, w: 1, h: 1 }; renderNotes(block); renderNoteBar(block); } }, '✂ 사진 자르기'),
      n.crop && !on ? h('button', { class: 'btn small ghost', onclick: () => {
        const c = n.crop, r = ((n.rot || 0) % 360 + 360) % 360;
        if (!r) { const fw = n.w / c.w, fh = n.h / c.h; n.x -= c.x * fw; n.y -= c.y * fh; n.w = fw; n.h = fh; }
        else { const sw = r === 90 || r === 270, uw = (sw ? n.h : n.w) / c.w, uh = (sw ? n.w : n.h) / c.h, cx = n.x + n.w / 2, cy = n.y + n.h / 2; n.w = sw ? uh : uw; n.h = sw ? uw : uh; n.x = cx - n.w / 2; n.y = cy - n.h / 2; }
        delete n.crop; saveNotes(block); renderNotes(block); renderNoteBar(block); } }, '자르기 없애기') : '');
  }
  if (n.t === 'text') box.append(h('span', { class: 'mut nb-tip' }, '네 모서리 점을 끌어 상자 크기를 바꿔요. 글이 넘치면 글자가 자동으로 작아져요.'));
  box.append(h('span', { class: 'nb-sp' }),
    n.t !== 'img' ? h('button', { class: 'btn small ghost', onclick: () => { const c = structuredClone(n); delete c.id; if (c.t === 'arrow') { c.x1 += 20; c.y1 += 20; c.x2 += 20; c.y2 += 20; } else { c.x += 20; c.y += 20; } addNote(block, c); } }, '복제') : '', // null이면 'null' 글자가 보였음
    h('button', { class: 'btn small', title: 'Ctrl+C', onclick: () => copyNotes(block) }, '📄 복사'), ...(pasteBtn ? [pasteBtn] : []), // 붙여넣을 게 없으면 'null' 글자가 보였음
    h('button', { class: 'btn small ghost danger', onclick: () => removeNote(block, n.id) }, '삭제'));
}
function removeSelNotes(block) {
  const ids = new Set(selIds(block)); if (!ids.size) return;
  const gone = block._notes.filter(x => ids.has(x.id));
  block._notes = block._notes.filter(x => !ids.has(x.id));
  gone.forEach(n => { if (n.path && !n.shared) deleteObject(sRef(st, n.path)).catch(() => { }); });
  block._sel = null; block._msel = new Set(); noteSaveBlock = null;
  saveNotes(block); renderNotes(block); renderNoteBar(block);
}
document.addEventListener('keydown', e => {
  const b = noteSaveBlock; if (!b || !b._sel || !b.isConnected) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); selIds(b).length > 1 ? removeSelNotes(b) : removeNote(b, b._sel); }
  if (e.key === 'Escape') selectNote(b, null);
});

function fillHookSelect(sel, v) {
  if (sel === document.activeElement) return;
  // POG 만들기: 표지에서 고른 '이 POG에서 쓸 고리'만 (아무것도 안 골랐으면 전부)
  const pick = sel.closest('#ed-pages') ? state.currentPog?.hooks : null;
  const opts = glossaryOf('고리타입').map(g => g.ko).filter(o => !pick?.length || pick.includes(o));
  if (v && !opts.includes(v)) opts.push(v);
  const sig = opts.join('\u0001');
  if (sel.dataset.sig !== sig) {
    sel.innerHTML = '';
    sel.append(h('option', { value: '' }, ''), ...opts.map(o => h('option', { value: o }, o)));
    sel.dataset.sig = sig;
  }
  sel.value = v || '';
}

function syncPage(block, fx, pog) {
  $$('[data-f]', block).forEach(el => {
    const v = fx[el.dataset.f] ?? '';
    if (el.dataset.f === 'teamName' && el.tagName === 'SELECT') fillTeamSelect(el, v); // 빈 페이지 팀명
    else if (el.tagName === 'SELECT') fillHookSelect(el, v);
    else if (el !== document.activeElement && el.value !== String(v)) el.value = v;
  });
  $('.pf-mgr', block).textContent = fx.manager || pog.manager || ''; // 페이지마다 다른 담당자를 정할 수 있음 (비우면 POG 담당자)
  const ms = $('.pf-mgr-sel', block); if (ms) fillMgrSelect(ms, fx, pog);
  $('.pf-branch', block).textContent = footStore(pog);
  if (!pendingKey(`${fx.id}|itemZ`)) applyItemZ(block, fx);
  const spBox = block.querySelector('.page .sp-list'), spNow = spRows(fx);
  if (spBox && !spBox.contains(document.activeElement) && !pendingKey(`${fx.id}|sp`) && JSON.stringify(spNow) !== JSON.stringify(block._sp)) {
    block._sp = spNow; renderSp(block);
  }
  const exBox = block.querySelector('.page .ex-list');
  if (exBox && !exBox.contains(document.activeElement) && !pendingKey(`${fx.id}|extras`) && JSON.stringify(fx.extras || []) !== JSON.stringify(block._extras)) {
    block._extras = structuredClone(fx.extras || []); renderExtras(block);
  }
  const typing = (!!block._bar && block._bar.querySelector('.nb-text') === document.activeElement) || (document.activeElement?.isContentEditable && block.contains(document.activeElement));
  if (!block._dragging && !typing && !pendingKey(`${fx.id}|notes`) && JSON.stringify(fx.notes || []) !== JSON.stringify(block._notes)) {
    block._notes = structuredClone(fx.notes || []);
    if (!block._notes.some(n => n.id === block._sel)) block._sel = null;
    renderNotes(block); renderNoteBar(block);
  }
  roFill(block);
}
// 보기 전용 페이지(최종·번역·온라인 POG·PDF): 오른쪽 칸 값을 글자로 바꿔 보여줌. 긴 글은 줄바꿈, 수량 0·빈칸은 비워 둠 (× 도 숨김)
function roFill(block) {
  if (block._editable) return;
  $$('.page .pside .f', block).forEach(el => {
    if (el.tagName === 'TEXTAREA') return;
    const qty = el.type === 'number';
    let v = el.tagName === 'SELECT' ? (el.selectedOptions[0]?.textContent || el.value || '') : el.value;
    if (qty && (v === '' || Number(v) === 0)) v = '';
    let t = el._ro;
    if (!t) { t = el._ro = h('div', { class: 'ro-v' + (qty ? ' q' : '') }); el.after(t); el.classList.add('ro-hide'); }
    t.textContent = v; t.style.color = el.style.color || '';
    const x = el.previousElementSibling?.classList.contains('x') ? el.previousElementSibling : null;
    if (x) x.style.display = v ? '' : 'none';
  });
}

async function resizeImage(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = h('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  } catch { return file; }
}
/* ---------- 2.1 POG 목록 ---------- */
$('#pog-search').addEventListener('input', renderPogList);
function pogListItem(p, active, onClick) {
  return h('div', { class: 'pitem' + (active ? ' on' : ''), onclick: onClick },
    h('div', { class: 'pi-top' }, h('b', {}, p.branchName || p.storeName || '(이름 없음)'),
      h('span', { class: 'badge ' + (p.status === 'final' ? 'final' : 'draft') }, p.status === 'final' ? '최종' : '작성 중')),
    h('div', { class: 'pi-sub' }, `${p.storeName || ''} ${p.storeCode ? '· ' + p.storeCode : ''}`),
    h('div', { class: 'pi-sub' }, `매대 ${p.fixtureCount || 0}개 · ${fmtDate(p.createdAt)}${p.manager ? ' · ' + p.manager : ''}`));
}
// 목록을 '오픈 예정' / '오픈 완료' 두 묶음으로 나눔 (사용자). 매장 등록의 상태(stOpened)로, 매장을 못 찾으면 예정 쪽. 바이어는 매장 목록을 못 읽어서 나누지 않음
const pogStore = p => state.stores.find(s => (p.storeId && s.id === p.storeId) || (p.storeCode && String(s.code) === String(p.storeCode)));
// Korea-Store-Prep처럼 칸 제목에 외계인 그림, 누르면 펼치고 접음 (오픈 예정은 처음에 펼침, 오픈 완료는 접힘, 브라우저에 기억 `openGrp`).
// 찾는 중이거나 지금 연 것(.on)이 든 칸은 저절로 펼침
const openGrp = (() => { try { return JSON.parse(localStorage.getItem('openGrp') || '{}'); } catch { return {}; } })();
function appendOpenGroups(list, rows, storeOf, item, q = '') {
  if (!isStaff()) { rows.forEach(r => list.append(item(r))); return; }
  const plan = [], done = [];
  rows.forEach(r => { const st = storeOf(r); (st && stOpened(st) ? done : plan).push(r); });
  for (const [k, t, rs, def] of [['plan', '오픈 예정', plan, true], ['done', '오픈 완료', done, false]]) {
    if (!rs.length) continue;
    const els = rs.map(item);
    const open = !!q || (openGrp[k] ?? def) || els.some(e => e.classList?.contains('on'));
    const box = h('div', { class: 'pl-gbox' + (open ? '' : ' hidden') }, ...els), arrow = h('span', { class: 'pl-arrow' }, open ? '▾' : '▸');
    list.append(h('div', { class: 'pl-group ' + k, title: '눌러서 펼치기 · 접기', onclick: () => {
      const hid = box.classList.toggle('hidden'); arrow.textContent = hid ? '▸' : '▾';
      openGrp[k] = !hid; try { localStorage.setItem('openGrp', JSON.stringify(openGrp)); } catch { }
    } }, arrow, h('img', { class: 'pl-ic', src: 'img/sec-alien.png', alt: '' }), h('b', {}, t), h('span', { class: 'mut' }, ` ${rs.length}개`)), box);
  }
}
function renderPogList() {
  const q = $('#pog-search').value.trim().toLowerCase();
  const list = $('#pog-list'); list.innerHTML = '';
  const rows = state.pogs.filter(p => !q || [p.storeName, p.branchName, p.storeCode, p.manager].join(' ').toLowerCase().includes(q));
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, 'POG가 없어요.'));
  appendOpenGroups(list, rows, pogStore, p => pogListItem(p, state.currentPog?.id === p.id, () => openPog(p.id)), q);
}

/* ---------- 2.1 편집기 ---------- */
function closePog() {
  state.unsubPog?.(); state.unsubFx?.();
  state.unsubPog = state.unsubFx = null;
  state.currentPog = null; state.fixtures = new Map(); state.fxRaw = new Map(); state.pogRaw = null; clearUndo(); state.pageEls = new Map(); state.lockKey = null; state.coverEl = null; state.edActive = null;
  $('#ed-side')?.replaceChildren();
  edThumbs.clear();
  $('#editor-body')?.classList.add('hidden'); $('#editor-empty')?.classList.remove('hidden');
  $('#v-pog-make .split')?.classList.remove('list-off');
}
function openPog(id) {
  closePog();
  $('#editor-empty').classList.add('hidden'); $('#editor-body').classList.remove('hidden');
  $('#v-pog-make .split').classList.add('list-off'); // 페이지를 넓게 보도록 목록은 접어둠
  $('#ed-pages').innerHTML = '<div class="mut pad">불러오는 중…</div>';
  state.currentPog = { id };
  renderPogList();
  state.unsubPog = onSnapshot(doc(db, 'pogs', id), d => {
    if (!d.exists()) { closePog(); renderPogList(); return; }
    state.currentPog = { id: d.id, ...d.data() }; state.pogRaw = d.data();
    applyPogDoc(); updateUndoBtns();
  });
  state.unsubFx = onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => {
    const ids = new Set();
    state.fxRaw = new Map(s.docs.map(d => [d.id, d.data()])); // 되돌리기용 서버 원본
    s.docs.forEach(d => { ids.add(d.id); state.fixtures.set(d.id, { id: d.id, ...d.data() }); });
    [...state.fixtures.keys()].forEach(k => { if (!ids.has(k)) state.fixtures.delete(k); });
    renderEditorPages();
    syncPogBarcodes(id);
  });
}
function applyPogDoc() {
  const p = state.currentPog;
  $('#ed-products')?.classList.toggle('hidden', p?.status !== 'final'); // 제품리스트 엑셀 = 최종 POG만 (사용자, Korea와 같음)
  $('#ed-title').textContent = `${p.storeName || ''} ${p.storeCode ? '(' + p.storeCode + ')' : ''}`;
  refreshManagerSelect();
  const final = p.status === 'final';
  const editable = !final && canEdit('pog-make'); // POG팀·관리자만 편집, 나머지는 보기
  state.edEditable = editable;
  $('#ed-status').textContent = final ? '최종' : canEdit('pog-make') ? '작성 중' : '작성 중 · 보기 전용';
  $('#ed-status').className = 'badge ' + (final ? 'final' : canEdit('pog-make') ? 'draft' : 'ro');
  $('#ed-final').textContent = final ? '잠금 해제 (다시 수정)' : '최종 POG 내보내기';
  $('#ed-final').classList.toggle('primary', !final);
  $('#ed-manager').disabled = !editable;
  const key = editable ? 'rw' : 'ro';
  if (state.lockKey !== key) {
    state.lockKey = key;
    state.pageEls.forEach(el => el.remove()); state.pageEls = new Map();
    state.coverEl?.remove(); state.coverEl = null;
  }
  renderEditorPages();
}
function renderEditorPages() {
  const pog = state.currentPog;
  if (!pog || pog.status === undefined) return; // 문서 본체가 아직 안 왔으면 대기
  const wrap = $('#ed-pages');
  wrap.querySelector(':scope > .pad')?.remove();
  if (!state.coverEl) state.coverEl = buildCover(pog, { editable: state.edEditable });
  syncCover(state.coverEl, pog);
  if (wrap.firstElementChild !== state.coverEl) wrap.prepend(state.coverEl);
  const order = composeFx([...state.fixtures.values()].sort((a, b) => a.order - b.order));
  const shown = new Set(order.map(f => f.id));
  for (const [id, el] of state.pageEls) if (!shown.has(id)) { el.remove(); state.pageEls.delete(id); }
  state.edComposed = new Map(order.map(f => [f.id, f]));
  order.forEach((fx, i) => {
    let el = state.pageEls.get(fx.id);
    if (el && el._itemSig !== itemSig(fx)) { el.remove(); el = null; }
    if (!el) { el = buildPage(fx, pog, { editable: state.edEditable }); state.pageEls.set(fx.id, el); }
    syncPage(el, fx, pog);
    if (wrap.children[i + 1] !== el) wrap.insertBefore(el, wrap.children[i + 1] || null); // 0번은 표지
  });
  edThumbs.sync(slideEntries(state.coverEl, pog, order, fx => state.pageEls.get(fx.id)));
  renderSidePanel();
  if ($('#ed-find')?.value) edFind(); // 다시 그린 뒤에도 찾기 표시 유지
  requestAnimationFrame(() => state.pageEls.forEach(b => { fitHandles(b); paintCrop(b); }));
}
// 묶음·매대가 페이지 밖으로 나가도 '✥' 손잡이와 크기 네모는 페이지 안 보이는 곳에 붙여 둠 (사용자: 밖으로 나가면 잡을 수 없었음)
function fitHandles(block) {
  const page = block?.querySelector('.page'); if (!page) return;
  const hs = block.querySelectorAll('.cv-blk-h, .cv-blk-r'); if (!hs.length) return;
  const pr = page.getBoundingClientRect(); if (!pr.width) return;
  const box = { l: pr.left + 2, t: pr.top + 2, r: pr.right - 2, b: pr.bottom - 2 };
  hs.forEach(el => {
    el.style.transform = '';
    const r = el.getBoundingClientRect(), k = r.width / (el.offsetWidth || 1) || 1;
    const x = Math.min(Math.max(r.left, box.l), box.r - r.width) - r.left, y = Math.min(Math.max(r.top, box.t), box.b - r.height) - r.top;
    el.classList.toggle('pinned', Math.abs(x) > 1 || Math.abs(y) > 1);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) el.style.transform = `translate(${x / k}px, ${y / k}px)`;
  });
}
/* POG 만들기 안에서 찾기 (사용자): 매대명(헤더·POG 원래 이름)·카테고리(팀명)·매대 타입·제품명·제품코드·추가 페이지 제목.
   온라인 POG 찾기(vwFind)와 같은 방식 — 맞는 페이지는 빨간 테두리, 제품은 깜빡임, 썸네일도 빨간 테두리, ◀ ▶·Enter로 이동 */
const ef = { hits: [], i: -1 };
function edFind(jump = 0) {
  const q = findNorm($('#ed-find').value), pages = $('#ed-pages'), mode = $('#ed-find-mode').value; // page = 매대명(페이지명), item = 제품명·제품코드
  $$('.fd-dim', pages).forEach(x => x.classList.remove('fd-dim'));
  $$('.fd-hit', pages).forEach(x => x.classList.remove('fd-hit'));
  $$('.find-page', pages).forEach(x => x.classList.remove('find-page'));
  $$('#ed-thumbs .thumb.find-hit').forEach(x => x.classList.remove('find-hit'));
  const n = $('#ed-find-n'), prev = ef.hits[ef.i];
  ef.hits = []; ef.i = -1;
  $('#ed-find-prev').classList.toggle('hidden', !q); $('#ed-find-next').classList.toggle('hidden', !q);
  if (!q) { n.textContent = ''; return; }
  let items = 0;
  for (const f of composeFx(sortedFx())) {
    const blk = state.pageEls.get(f.id); if (!blk) continue;
    const fxHit = mode === 'page' && findNorm([displayName(f), f.headerName, f.mdName].join('|')).includes(q);
    const its = mode === 'item' ? (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q)) : [];
    if (!fxHit && !its.length) continue;
    ef.hits.push(f.id); items += its.length;
    if (fxHit) blk.classList.add('find-page');
    const cv = $('.pcanvas .cv', blk);
    if (its.length && cv) { cv.classList.add('fd-dim'); its.forEach(it => cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit')); }
  }
  $$('#ed-thumbs .thumb').forEach(t => { if (ef.hits.includes(t._fxId)) t.classList.add('find-hit'); });
  n.textContent = ef.hits.length ? `${ef.hits.length}쪽${items ? ` · 제품 ${items}개` : ''}` : '없어요';
  n.classList.toggle('none', !ef.hits.length);
  ef.i = Math.max(0, ef.hits.indexOf(prev));
  if (jump && ef.hits.length && !ef.hits.includes(prev)) ef.i = -1; // 새로 찾으면 첫 쪽부터
  if (jump && ef.hits.length) {
    ef.i = prev && ef.hits.includes(prev) ? (ef.hits.indexOf(prev) + jump + ef.hits.length) % ef.hits.length : 0;
    const id = ef.hits[ef.i];
    state.pageEls.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setEdActive(id);
  }
}
let edFindT = 0;
$('#ed-find').addEventListener('input', () => { clearTimeout(edFindT); edFindT = setTimeout(() => { ef.hits = []; edFind(1); }, 250); });
$('#ed-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); edFind(e.shiftKey ? -1 : 1); } });
$('#ed-find-mode').addEventListener('change', e => {
  $('#ed-find').placeholder = e.target.value === 'item' ? '제품명·제품코드 찾기' : '매대명(페이지) 찾기';
  ef.hits = []; edFind(1); $('#ed-find').focus();
});
$('#ed-find-next').onclick = () => edFind(1);
$('#ed-find-prev').onclick = () => edFind(-1);

// 제품 선택 (앞뒤 순서 바꾸기용)
function selectItem(block, id) {
  if ((block._selItem || null) === (id || null)) return;
  block._selItem = id || null;
  block.querySelectorAll('.cv-item.isel').forEach(el => el.classList.remove('isel'));
  if (id) block.querySelector(`.page .cv-item[data-id="${CSS.escape(id)}"]`)?.classList.add('isel');
  renderSidePanel();
}
function moveItemZ(pogId, fx, id, dir) {
  const zs = (fx.items || []).map(it => fx.itemZ?.[it.id] ?? it.z ?? 0);
  const map = { ...(fx.itemZ || {}), [id]: dir > 0 ? Math.max(...zs) + 1 : Math.min(...zs) - 1 };
  fx.itemZ = map; // 바로 보이게
  const block = state.pageEls.get(fx.id); if (block) applyItemZ(block, fx);
  saveFx(pogId, fx.id, 'itemZ', map);
}

// 오른쪽 패널 '매대 나누기' 칸
function splitSection(pog, fx, block) {
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  if (fx.merged?.length) return sec('매대 나누기', h('p', { class: 'se-help' }, '매대를 붙인 페이지는 나눌 수 없어요. 붙이기를 취소하고 나눠 주세요.'));
  const bl = fx.blocks || [], selBase = block._selBlock === BASE && (bl.length || fx.base), sel = !selBase && block._selBlock && bl.find(b => b.id === block._selBlock);
  const pct = g => { const x = Math.round((g?.sx ?? g?.s ?? 1) * 100), y = Math.round((g?.sy ?? g?.s ?? 1) * 100); return x === y ? `${x}%` : `가로 ${x}% · 세로 ${y}%`; };
  if (state.split?.id === fx.id) {
    const n = state.split.items.size;
    return sec('매대 나누기', h('p', { class: 'se-help' }, HAS_TOUCH
        ? '손가락으로 제품 위를 쓱 긁으면 지나간 제품이 골라져요 (여러 번 긁으면 더해져요). 잘못 고른 제품·넣을 선반은 톡 눌러서 빼거나 넣어요. 고른 제품과 선반·파이프가 한 묶음이 되고, 나머지는 그대로 남아요.'
        : '제품 위에서 시작해 끌면 지나간 제품이 골라지고(긁기), 빈 곳에서 시작해 끌면 네모로 골라요. 여러 번 하면 더해져요. 톡 누르면 그 제품·선반을 빼거나 넣어요. 고른 제품과 선반·파이프가 한 묶음이 되고, 나머지는 그대로 남아요.'),
      h('div', { class: 'se-btns' }, btn(`✂ 고른 ${n}개를 묶음으로 나누기`, () => makeBlock(pog.id, fx, block), 'primary'), btn('다시 고르기', () => { state.split.items.clear(); state.split.props.clear(); paintSplit(block); renderSidePanel(); }, 'ghost'), btn('취소', () => { state.split = null; paintSplit(block); renderSidePanel(); }, 'ghost')));
  }
  return sec('매대 나누기', h('p', { class: 'se-help' }, '제품 일부를 떼어 따로 묶음으로 만들어요. 묶음은 회색 바탕을 따로 칠하고, ✥를 끌어 옮기거나 Ctrl+X → 다른 페이지에서 Ctrl+V로 옮길 수 있어요.'),
    h('div', { class: 'se-btns' }, btn('✂ 매대 나누기', () => { if (state.crop) endCrop(state.crop.id); state.split = { id: fx.id, items: new Set(), props: new Set() }; block._selBlock = null; paintSplit(block); renderSidePanel(); }),
      btn('↔ 매대 위치·크기 조정', () => { if (!bl.length && !fx.base) saveGroup(pog.id, fx, BASE, {}); else { block._selBlock = BASE; paintBlockSel(block); renderSidePanel(); } }, 'ghost')), // 늘 보임 (사용자)
    bl.length || fx.base ? h('p', { class: 'se-help' }, "그림의 '✥' 표시를 끌면 옮겨지고, 오른쪽 아래 작은 네모를 끌면 가로·세로가 따로 바뀌어요 (Shift를 누르고 끌면 비율 그대로). 제품 사진은 찌그러지지 않게 비율을 지켜요. 누르면 골라져요.") : null,
    selBase ? h('div', { class: 'se-kid' }, h('span', {}, '선택: ', h('b', {}, '원래 매대'), ` · 크기 ${pct(fx.base)}`)) : null,
    selBase ? sizeInputs(pog, fx, BASE, fx.base) : null,
    selBase ? h('div', { class: 'se-btns' }, btn('제자리로', () => saveGroup(pog.id, fx, BASE, { dx: 0, dy: 0 }), 'ghost'), btn('원래 크기', () => saveGroup(pog.id, fx, BASE, { s: 1, sx: 1, sy: 1 }), 'ghost'),
      fx.base ? btn('처음 상태로', () => resetBase(pog.id, fx), 'ghost') : null) : null,
    sel ? h('div', { class: 'se-kid' }, h('span', {}, '선택한 묶음: ', h('b', {}, `묶음 ${bl.indexOf(sel) + 1}`), ` · 제품 ${(sel.items || []).length}개 · 크기 ${pct(sel)}`)) : null,
    sel ? sizeInputs(pog, fx, sel.id, sel) : null,
    sel && state.crop?.bid === sel.id ? h('div', { class: 'se-btns' }, h('p', { class: 'se-help' }, '파란 네모 안만 남아요. 다 맞추면 [✓ 자르기] (Enter), 그만두려면 Esc.'),
      h('button', { class: 'btn small primary', onclick: () => applyCrop(pog.id, fx) }, '✓ 자르기'),
      sel.cut ? h('button', { class: 'btn small ghost', onclick: () => clearCrop(pog.id, fx, sel.id) }, '자르기 없애기') : null,
      h('button', { class: 'btn small ghost', onclick: () => endCrop(fx.id) }, '취소'))
      : sel ? h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => startCrop(fx, sel.id) }, sel.cut ? '⬚ 이 매대 자르기 고치기' : '⬚ 이 매대만 자르기'),
        sel.cut ? h('button', { class: 'btn small ghost', onclick: () => clearCrop(pog.id, fx, sel.id) }, '자르기 없애기') : null) : null,
    sel ? h('div', { class: 'se-btns' }, btn('✂ 잘라내기 (Ctrl+X)', () => cutBlock(pog.id, fx, sel)), btn('제자리로', () => saveGroup(pog.id, fx, sel.id, { dx: 0, dy: 0 }), 'ghost'),
      btn('원래 크기', () => saveGroup(pog.id, fx, sel.id, { s: 1, sx: 1, sy: 1 }), 'ghost'),
      btn('묶음 풀기', () => saveBlocks(pog.id, fx, bl.filter(b => b.id !== sel.id), sel), 'ghost')) : null);
}
// 가로 %·세로 % 숫자로 맞추기 (사용자: 가로·세로 각각 크기 조절)
function sizeInputs(pog, fx, bid, g) {
  const cur = k => Math.round(((k === 'x' ? g?.sx : g?.sy) ?? g?.s ?? 1) * 100);
  const inp = k => { const el = h('input', { type: 'number', min: 20, max: 500, step: 5, value: cur(k), class: 'sz-in' });
    el.addEventListener('change', () => { const v = Math.min(500, Math.max(20, Number(el.value) || 100)) / 100, o = { sx: (g?.sx ?? g?.s ?? 1), sy: (g?.sy ?? g?.s ?? 1) }; o[k === 'x' ? 'sx' : 'sy'] = v; saveGroup(pog.id, fx, bid, { ...o, s: o.sx }); });
    return el; };
  return h('div', { class: 'se-btns sz-row' }, h('label', {}, '가로 ', inp('x'), ' %'), h('label', {}, '세로 ', inp('y'), ' %'));
}
// 나누기: 끌어서 네모 → 걸친 제품(과 완전히 들어간 선반·파이프)을 고름
function splitBand(e, block) {
  e.preventDefault();
  const cvIn = block.querySelector('.pcanvas .cv-in'); if (!cvIn) return;
  const host = block.querySelector('.pcanvas'), r0 = host.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
  const band = h('div', { class: 'split-band' }); host.append(band);
  const box = ev => ({ l: Math.min(sx, ev.clientX), t: Math.min(sy, ev.clientY), r: Math.max(sx, ev.clientX), b: Math.max(sy, ev.clientY) });
  const mv = ev => { const b = box(ev), z = ZP(); Object.assign(band.style, { left: (b.l - r0.left) / z + 'px', top: (b.t - r0.top) / z + 'px', width: (b.r - b.l) / z + 'px', height: (b.b - b.t) / z + 'px' }); };
  const up = ev => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); band.remove();
    const b = box(ev); if (b.r - b.l < 3 && b.b - b.t < 3) return;
    cvIn.querySelectorAll('.cv-item').forEach(el => { const q = el.getBoundingClientRect(); if (q.right >= b.l && q.left <= b.r && q.bottom >= b.t && q.top <= b.b) state.split.items.add(el.dataset.id); });
    // 집기는 네모 안에 다 들어간 것만
    cvIn.querySelectorAll('.cv-prop').forEach(el => { const q = el.getBoundingClientRect(); if (el.dataset.pid && q.left >= b.l - 1 && q.right <= b.r + 1 && q.top >= b.t - 1 && q.bottom <= b.b + 1) state.split.props.add(el.dataset.pid); });
    paintSplit(block); renderSidePanel();
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function paintSplit(block) {
  const on = state.split?.id === block._fx;
  block.classList.toggle('splitting', on);
  block.querySelectorAll('.cv-item').forEach(el => el.classList.toggle('split-pick', on && state.split.items.has(el.dataset.id)));
  block.querySelectorAll('.cv-prop').forEach(el => el.classList.toggle('split-pick', on && !!el.dataset.pid && state.split.props.has(el.dataset.pid)));
}
/* 매대 나누기에서 고르기 (사용자: 손가락으로 긁으면 지나간 제품이 한 묶음)
   - 긁기: 손가락(터치)은 늘, 마우스는 제품 위에서 시작했을 때. 지나간 제품을 더함 (선반·파이프는 긁어도 안 골라짐 — 얇아서 자꾸 걸림)
   - 네모: 마우스로 빈 곳에서 시작해 끌 때 (예전 방식)
   - 톡 누르기: 그 자리의 제품(없으면 선반·파이프)을 넣거나 뺌
   - 두 손가락이 닿으면 긁기 멈춤 */
/* 아이패드 사파리: 매대 나누기 중 그림 위에서 손가락을 대면 기본 스크롤을 바로 막음.
   touch-action만으로는 사파리가 스크롤을 먼저 시작해서 긁기가 중간에 끊겼음 (pointercancel → 처음 몇 개만 잡힘 · 사용자)
   두 손가락은 막지 않음 (확대·화면 이동) */
{
  const inSplit = e => e.touches.length === 1 && e.target.closest?.('.page-block.splitting .pcanvas');
  document.addEventListener('touchstart', e => { if (inSplit(e)) e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', e => { if (inSplit(e)) e.preventDefault(); }, { passive: false });
}
function splitPointer(e, block) {
  const cvIn = block.querySelector('.pcanvas .cv-in'); if (!cvIn) return;
  const touch = e.pointerType === 'touch', tol = touch ? 12 : 2; // 손가락은 굵어서 넓게
  const items = [...cvIn.querySelectorAll('.cv-item')].map(el => ({ id: el.dataset.id, r: el.getBoundingClientRect() }));
  const props = [...cvIn.querySelectorAll('.cv-prop')].filter(el => el.dataset.pid).map(el => ({ id: el.dataset.pid, r: el.getBoundingClientRect() }));
  const hitAt = (list, x, y, t) => list.filter(o => x >= o.r.left - t && x <= o.r.right + t && y >= o.r.top - t && y <= o.r.bottom + t);
  if (!touch && !hitAt(items, e.clientX, e.clientY, 0).length) { splitBand(e, block); return; } // 마우스로 빈 곳 → 네모
  e.preventDefault();
  const host = block.querySelector('.pcanvas'), r0 = host.getBoundingClientRect(), pid = e.pointerId, z = ZP();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'split-trail');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); svg.append(line); host.append(svg);
  const pts = [[e.clientX, e.clientY]]; let moved = false, stop = false, last = [e.clientX, e.clientY];
  const drawTrail = () => line.setAttribute('points', pts.map(([x, y]) => `${(x - r0.left) / z},${(y - r0.top) / z}`).join(' '));
  const grab = (x, y) => { let n = 0; for (const o of hitAt(items, x, y, tol)) if (!state.split.items.has(o.id)) { state.split.items.add(o.id); n++; } return n; };
  const others = new Set();
  const down2 = ev => { if (ev.pointerType === 'touch' && ev.pointerId !== pid) { others.add(ev.pointerId); stop = true; } };
  const mv = ev => {
    if (ev.pointerId !== pid || stop) return;
    const x = ev.clientX, y = ev.clientY;
    if (!moved && Math.hypot(x - pts[0][0], y - pts[0][1]) < 5) return;
    if (!moved) { moved = true; grab(pts[0][0], pts[0][1]); }
    const [lx, ly] = last, steps = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / 5)); // 빨리 긁어도 작은 제품을 건너뛰지 않게 5px마다
    let n = 0; for (let k = 1; k <= steps; k++) n += grab(lx + (x - lx) * k / steps, ly + (y - ly) * k / steps);
    last = [x, y]; pts.push([x, y]); drawTrail();
    if (n) paintSplit(block);
  };
  const up = ev => {
    if (ev.pointerId !== pid) return;
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pointerdown', down2, true);
    svg.classList.add('fade'); setTimeout(() => svg.remove(), 350);
    if (!moved && !stop) { // 톡: 넣거나 빼기
      const it0 = hitAt(items, e.clientX, e.clientY, 2)[0], pr = !it0 && hitAt(props, e.clientX, e.clientY, 10)[0], it = it0 || (!pr && hitAt(items, e.clientX, e.clientY, tol)[0]); // 톡: 바로 그 제품 → 선반·파이프 → 근처 제품
      if (it) state.split.items.has(it.id) ? state.split.items.delete(it.id) : state.split.items.add(it.id);
      else if (pr) state.split.props.has(pr.id) ? state.split.props.delete(pr.id) : state.split.props.add(pr.id);
    }
    paintSplit(block); renderSidePanel();
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  window.addEventListener('pointerdown', down2, true);
}
function saveBlocks(pogId, fx, list, unbake, keepSel = null) {
  const ug = undoGroup();
  if (unbake && (unbake.dx || unbake.dy || (unbake.s && unbake.s !== 1))) { // 묶음 풀기: 옮긴 자리·크기 그대로 두기
    const ids = new Set((unbake.items || []).map(String)), pids = new Set((unbake.props || []).map(String)), T = withBlocks(fx);
    const bake = (list, tl, set) => list.map((o, i) => { if (!set.has(String(o.id))) return o; const { _b, ...t } = tl[i]; return t; });
    const items = bake(fx.items || [], T.items, ids), props = bake(fx.props || [], T.props, pids);
    saveFx(pogId, fx.id, 'items', items, ug); saveFx(pogId, fx.id, 'props', props, ug); fx.items = items; fx.props = props;
  }
  if (list.length && !fx.frame) { const fr = cvBox(fx); saveFx(pogId, fx.id, 'frame', fr, ug); fx.frame = fr; } // 처음 나눌 때의 매대 범위를 기억
  if (!list.length && fx.frame) { saveFx(pogId, fx.id, 'frame', null, ug); fx.frame = null; }
  saveFx(pogId, fx.id, 'blocks', list, ug); fx.blocks = list;
  rebuildPage(fx.id, keepSel);
}
/* ---------- 매대 자르기 (사용자: 가져온 매대 그림도 자를 수 있게)
   fx.cut = { x0, y0, x1, y1 } (그림 좌표 = 묶음 위치를 반영한 뒤, cvBox·frame과 같음). 이 네모만 보이고 그 안을 페이지 칸에 꽉 차게 그림.
   자르는 중(state.crop)에는 그 페이지를 자르기 전 그림으로 다시 그리고 파란 네모(.crop-box)를 올림. 네모 안을 끌면 옮기고, 가장자리·모서리를 끌면 크기 */
const okCut = c => !!c && c.x1 - c.x0 > 4 && c.y1 - c.y0 > 4;
function startCrop(fx, bid = null) { // bid = 옮겨 온 매대(묶음) 자르기
  state.split = null;
  state.crop = { id: fx.id, box: null, bid };
  rebuildPage(fx.id, bid); renderSidePanel(); // 묶음 자르기는 그 묶음을 고른 채로 (오른쪽 패널에 ✓ 자르기)
}
function endCrop(id) { state.crop = null; rebuildPage(id, null); renderSidePanel(); }
// 묶음의 지금 범위 (그림 좌표)
function blockBox(fx, bid) {
  const T = withBlocks(fx), mem = [...(T.panels || []), ...(T.props || []), ...(T.items || [])].filter(o => o._b === bid && o.w > 0);
  if (!mem.length) return null;
  return { x0: Math.min(...mem.map(o => o.x)), y0: Math.min(...mem.map(o => o.y)), x1: Math.max(...mem.map(o => o.x + o.w)), y1: Math.max(...mem.map(o => o.y + Math.max(o.h || 0, 4))) };
}
function applyCrop(pogId, fx) {
  const c = state.crop; if (!c?.box) return;
  if (c.bid) { // 옮겨 온 매대: 묶음 범위에 대한 비율로 저장 (옮기거나 키워도 같은 부분이 남게)
    const bb = blockBox(fx, c.bid), g = (fx.blocks || []).find(x => x.id === c.bid); if (!bb || !g) { endCrop(fx.id); return; }
    const W = bb.x1 - bb.x0 || 1, H = bb.y1 - bb.y0 || 1, cl = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    const cut = { l: cl((c.box.x0 - bb.x0) / W), t: cl((c.box.y0 - bb.y0) / H), r: cl((c.box.x1 - bb.x0) / W), b: cl((c.box.y1 - bb.y0) / H) };
    if (cut.r - cut.l < 0.02 || cut.b - cut.t < 0.02) { toast('자를 네모가 너무 작아요'); return; }
    state.crop = null;
    saveGroup(pogId, fx, c.bid, { cut: cut.l <= 0 && cut.t <= 0 && cut.r >= 1 && cut.b >= 1 ? null : cut }, c.bid); renderSidePanel();
    toast('옮겨 온 매대를 잘랐어요 (Ctrl+Z로 되돌릴 수 있어요)'); return;
  }
  const r = v => Math.round(v * 10) / 10, b = { x0: r(c.box.x0), y0: r(c.box.y0), x1: r(c.box.x1), y1: r(c.box.y1) };
  if (!okCut(b)) { toast('자를 네모가 너무 작아요'); return; }
  saveFx(pogId, fx.id, 'cut', b); fx.cut = b;
  endCrop(fx.id);
  toast('매대 그림을 잘랐어요. 다시 넓히려면 ‘매대 자르기’를 다시 누르세요 (Ctrl+Z로 되돌릴 수 있어요)');
}
function clearCrop(pogId, fx, bid = state.crop?.bid) {
  if (bid) { state.crop = null; saveGroup(pogId, fx, bid, { cut: null }, bid); renderSidePanel(); toast('옮겨 온 매대 자르기를 없앴어요'); return; }
  if (fx.cut) { saveFx(pogId, fx.id, 'cut', null); fx.cut = null; }
  endCrop(fx.id);
  toast('자르기를 없앴어요. 원래 매대 그림 그대로 보여요');
}
function paintCrop(block) {
  block?.querySelector('.crop-box')?.remove();
  const c = state.crop; if (!block || !c || c.id !== block._fx) return;
  const cv = block.querySelector('.pcanvas .cv'), inn = cv?.querySelector(':scope > .cv-in'); if (!inn || !inn._sc) return;
  const sc = inn._sc, L = parseFloat(inn.style.left) || 0, p = inn._pad;
  const toPx = (x, y) => ({ x: L + (x - inn._x0 + p) * sc, y: (y - inn._y0 + p) * sc });
  const fromPx = (x, y) => ({ x: (x - L) / sc + inn._x0 - p, y: y / sc + inn._y0 - p });
  if (!c.box) {
    const fx = state.fixtures.get(block._fx);
    if (c.bid) { // 옮겨 온 매대: 지금 자른 부분(없으면 묶음 전체)부터
      const bb = fx && blockBox(fx, c.bid), g = fx && (fx.blocks || []).find(x => x.id === c.bid); if (!bb) return;
      const k = g?.cut, W = bb.x1 - bb.x0, H = bb.y1 - bb.y0;
      c.box = k ? { x0: bb.x0 + W * k.l, y0: bb.y0 + H * k.t, x1: bb.x0 + W * k.r, y1: bb.y0 + H * k.b } : { ...bb };
    } else c.box = okCut(fx?.cut) ? { ...fx.cut } : { x0: inn._x0 - p, y0: inn._y0 - p, x1: inn._x1 + p, y1: inn._y1 + p };
  }
  const lo = fromPx(0, 0), hi = fromPx(cv.clientWidth, cv.clientHeight); // 그림 칸 밖으로는 못 나가게
  const el = h('div', { class: 'crop-box no-print', title: '안을 끌면 옮겨지고, 가장자리·모서리를 끌면 크기가 바뀌어요' },
    ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(k => h('span', { class: 'crop-h crop-' + k, 'data-k': k })));
  const place = () => { const a = toPx(c.box.x0, c.box.y0), b = toPx(c.box.x1, c.box.y1); Object.assign(el.style, { left: a.x + 'px', top: a.y + 'px', width: (b.x - a.x) + 'px', height: (b.y - a.y) + 'px' }); };
  place(); cv.append(el); block.classList.add('cropping');
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const k = e.target.dataset.k || 'm', s0 = { ...c.box }, sx = e.clientX, sy = e.clientY, z = sc * ZP(), min = 10 / sc;
    try { el.setPointerCapture(e.pointerId); } catch { }
    const mv = ev => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z, b = { ...s0 };
      if (k === 'm') {
        const mx = Math.min(Math.max(dx, lo.x - s0.x0), hi.x - s0.x1), my = Math.min(Math.max(dy, lo.y - s0.y0), hi.y - s0.y1);
        b.x0 += mx; b.x1 += mx; b.y0 += my; b.y1 += my;
      } else {
        if (k.includes('w')) b.x0 = Math.max(lo.x, Math.min(s0.x0 + dx, s0.x1 - min));
        if (k.includes('e')) b.x1 = Math.min(hi.x, Math.max(s0.x1 + dx, s0.x0 + min));
        if (k.includes('n')) b.y0 = Math.max(lo.y, Math.min(s0.y0 + dy, s0.y1 - min));
        if (k.includes('s')) b.y1 = Math.min(hi.y, Math.max(s0.y1 + dy, s0.y0 + min));
      }
      c.box = b; place();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
}
document.addEventListener('keydown', e => {
  if (!state.crop || state.view !== 'pog-make') return;
  const fx = state.fixtures.get(state.crop.id);
  if (e.key === 'Escape') { e.preventDefault(); endCrop(state.crop.id); }
  else if (e.key === 'Enter' && fx && !/TEXTAREA|INPUT|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); applyCrop(state.currentPog.id, fx); }
});
// 오른쪽 패널 '매대 자르기' 칸
function cropSection(pog, fx, block) {
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  if (state.crop?.id === fx.id && state.crop.bid) return sec('매대 자르기', h('p', { class: 'se-help' }, '옮겨 온 매대를 자르는 중이에요. 위쪽 고른 묶음 칸에서 [✓ 자르기]를 누르세요.'));
  if (state.crop?.id === fx.id) return sec('매대 자르기',
    h('p', { class: 'se-help' }, '파란 네모 안만 남아요. 네모 안을 끌면 옮겨지고, 가장자리·모서리의 작은 네모를 끌면 크기가 바뀌어요. 다 맞추면 [✓ 자르기] (Enter), 그만두려면 Esc.'),
    h('div', { class: 'se-btns' }, btn('✓ 자르기', () => applyCrop(pog.id, fx), 'primary'),
      fx.cut ? btn('자르기 없애기 (원래대로)', () => clearCrop(pog.id, fx), 'ghost') : null,
      btn('취소', () => endCrop(fx.id), 'ghost')));
  return sec('매대 자르기', h('p', { class: 'se-help' }, '가져온 매대 그림에서 필요 없는 부분(빈 회색 바탕 등)을 잘라내요. 남긴 부분은 페이지 칸에 맞게 커져요.'),
    h('div', { class: 'se-btns' }, btn(fx.cut ? '⬚ 자르기 고치기' : '⬚ 매대 자르기', () => startCrop(fx)),
      fx.cut ? btn('자르기 없애기', () => clearCrop(pog.id, fx), 'ghost') : null));
}
// 페이지 그림 다시 그리기 (묶음이 바뀌었을 때)
function rebuildPage(id, selBlock) { const el = state.pageEls.get(id); if (el) el._itemSig = null; renderEditorPages(); const nb = state.pageEls.get(id); if (nb && selBlock !== undefined) { nb._selBlock = selBlock; paintBlockSel(nb); } }
function makeBlock(pogId, fx, block) {
  const s = state.split; if (!s?.items.size) { toast('먼저 매대 그림 위를 끌어서 제품을 골라 주세요'); return; }
  const ids = [...s.items], pids = [...s.props];
  // 다른 묶음에 있던 것은 그 묶음에서 빼서 새 묶음으로 (옮겨 둔 위치는 그대로)
  let bl = (fx.blocks || []).map(b => ({ ...b, items: (b.items || []).filter(i => !s.items.has(String(i))), props: (b.props || []).filter(i => !s.props.has(String(i))) }));
  const moved = (fx.blocks || []).find(b => (b.items || []).some(i => s.items.has(String(i))));
  bl = bl.filter(b => (b.items || []).length || (b.props || []).length);
  const nb = { id: blkId(), items: ids, props: pids, dx: moved?.dx || 0, dy: moved?.dy || 0 };
  state.split = null;
  saveBlocks(pogId, fx, [...bl, nb], null, nb.id);
  toast(`제품 ${ids.length}개를 묶음으로 나눴어요. ✥를 끌어 옮기거나 Ctrl+X로 잘라낼 수 있어요`);
}
// 묶음·원래 매대의 위치·크기 저장 (patch = {dx, dy, s})
const groupOf = (fx, bid) => bid === BASE ? { id: BASE, base: true, dx: 0, dy: 0, s: 1, ...(fx.base || {}) } : (fx.blocks || []).find(x => x.id === bid);
function saveGroup(pogId, fx, bid, patch, keepSel = bid) {
  if (bid !== BASE) { saveBlocks(pogId, fx, (fx.blocks || []).map(x => x.id === bid ? { ...x, ...patch } : x), null, keepSel); return; }
  const ug = undoGroup();
  if (!fx.frame) { const fr = cvBox(fx); saveFx(pogId, fx.id, 'frame', fr, ug); fx.frame = fr; } // 처음 옮길 때의 매대 범위를 틀로
  const nb = { dx: 0, dy: 0, s: 1, ...(fx.base || {}), ...patch };
  saveFx(pogId, fx.id, 'base', nb, ug); fx.base = nb;
  rebuildPage(fx.id, keepSel);
}
// 원래 매대 처음 상태로 (위치·크기 조정 없애기)
function resetBase(pogId, fx) {
  const ug = undoGroup();
  saveFx(pogId, fx.id, 'base', null, ug); fx.base = null;
  if (!(fx.blocks || []).length) { saveFx(pogId, fx.id, 'frame', null, ug); fx.frame = null; }
  rebuildPage(fx.id, null);
}
// 크기 조절: 묶음 오른쪽 아래 손잡이를 끌면 왼쪽 위 기준으로 커지고 작아짐
function resizeBlock(e, block, bid) {
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx), b = fx && groupOf(fx, bid); if (!b) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), sc = (cvIn?._sc || 1) * ZP();
  const g = cvIn?.querySelector(`.cv-bgrp[data-b="${CSS.escape(bid)}"]`), box = cvIn?.querySelector(`.cv-blk[data-b="${CSS.escape(bid)}"]`); if (!g || !box) return;
  const l = parseFloat(box.style.left) + 4, t = parseFloat(box.style.top) + 4, w0 = Math.max(10, parseFloat(box.style.width) - 8), h0 = Math.max(10, parseFloat(box.style.height) - 8);
  g.style.transformOrigin = `${l}px ${t}px`;
  const sx = e.clientX, sy = e.clientY, lim = v => Math.min(5, Math.max(0.2, v)); let kx = 1, ky = 1;
  // 가로·세로를 따로 (사용자: 매대 그림 가로·세로 각각). Shift를 누르고 끌면 비율 그대로
  const mv = ev => {
    kx = (w0 + (ev.clientX - sx) / sc) / w0; ky = (h0 + (ev.clientY - sy) / sc) / h0;
    if (ev.shiftKey) kx = ky = (kx + ky) / 2;
    kx = lim(kx); ky = lim(ky); g.style.transform = `scale(${kx}, ${ky})`;
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (Math.abs(kx - 1) < 0.01 && Math.abs(ky - 1) < 0.01) { g.style.transform = ''; return; }
    const r3 = v => Math.round(v * 1000) / 1000, bx = b.sx ?? b.s ?? 1, by = b.sy ?? b.s ?? 1;
    saveGroup(state.currentPog.id, fx, bid, { sx: r3(bx * kx), sy: r3(by * ky), s: r3(bx * kx) });
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// 변 가운데 막대를 끌어 바로 자르기: 원래 매대 = fx.cut(그림 좌표), 옮겨 온 매대 = blocks[].cut(묶음 범위 비율). 바깥으로 끌면 원래 범위까지 다시 넓힘
function cropEdge(e, block, bid, k) {
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx); if (!fx) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), sc = (cvIn?._sc || 1) * ZP(), frame = cvIn?.querySelector(`.cv-blk[data-b="${CSS.escape(bid)}"]`);
  const bb = blockBox(fx, bid); if (!frame || !bb) return;
  block._selBlock = bid; paintBlockSel(block);
  let s0;
  if (bid === BASE) { const c = okCut(fx.cut) ? fx.cut : null; s0 = c ? { x0: Math.max(bb.x0, c.x0), y0: Math.max(bb.y0, c.y0), x1: Math.min(bb.x1, c.x1), y1: Math.min(bb.y1, c.y1) } : { ...bb }; }
  else { const g = (fx.blocks || []).find(x => x.id === bid), q = g?.cut, W = bb.x1 - bb.x0, H = bb.y1 - bb.y0; s0 = q ? { x0: bb.x0 + W * q.l, y0: bb.y0 + H * q.t, x1: bb.x0 + W * q.r, y1: bb.y0 + H * q.b } : { ...bb }; }
  const f0 = { l: parseFloat(frame.style.left), t: parseFloat(frame.style.top), w: parseFloat(frame.style.width), h: parseFloat(frame.style.height) };
  const sx = e.clientX, sy = e.clientY, min = 10, cl = (v, a, b) => Math.min(b, Math.max(a, v)); let r = { ...s0 };
  const mv = ev => {
    const dx = (ev.clientX - sx) / sc, dy = (ev.clientY - sy) / sc; r = { ...s0 };
    if (k === 'w') r.x0 = cl(s0.x0 + dx, bb.x0, s0.x1 - min); if (k === 'e') r.x1 = cl(s0.x1 + dx, s0.x0 + min, bb.x1);
    if (k === 'n') r.y0 = cl(s0.y0 + dy, bb.y0, s0.y1 - min); if (k === 's') r.y1 = cl(s0.y1 + dy, s0.y0 + min, bb.y1);
    Object.assign(frame.style, { left: f0.l + (r.x0 - s0.x0) + 'px', top: f0.t + (r.y0 - s0.y0) + 'px', width: f0.w + (r.x1 - r.x0) - (s0.x1 - s0.x0) + 'px', height: f0.h + (r.y1 - r.y0) - (s0.y1 - s0.y0) + 'px' });
  };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (['x0', 'y0', 'x1', 'y1'].every(q => Math.abs(r[q] - s0[q]) < 0.5)) return;
    const full = r.x0 <= bb.x0 + 0.5 && r.y0 <= bb.y0 + 0.5 && r.x1 >= bb.x1 - 0.5 && r.y1 >= bb.y1 - 0.5, pogId = state.currentPog.id;
    if (bid === BASE) {
      const rd = v => Math.round(v * 10) / 10, nc = full ? null : { x0: rd(r.x0), y0: rd(r.y0), x1: rd(r.x1), y1: rd(r.y1) };
      saveFx(pogId, fx.id, 'cut', nc); fx.cut = nc; rebuildPage(fx.id, bid); renderSidePanel();
    } else {
      const W = bb.x1 - bb.x0 || 1, H = bb.y1 - bb.y0 || 1, c3 = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
      saveGroup(pogId, fx, bid, { cut: full ? null : { l: c3((r.x0 - bb.x0) / W), t: c3((r.y0 - bb.y0) / H), r: c3((r.x1 - bb.x0) / W), b: c3((r.y1 - bb.y0) / H) } }, bid);
    }
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// 묶음 끌어 옮기기 (그림 위 ✥). 살짝만 누르면 선택
function dragBlock(e, block, bid, toggle = true) { // toggle = ✥를 다시 누르면 고르기 풀기 (그림 안을 누를 땐 늘 고름)
  e.preventDefault(); e.stopPropagation();
  const fx = state.fixtures.get(block._fx), b = fx && groupOf(fx, bid); if (!b) return;
  const cvIn = block.querySelector('.pcanvas .cv-in'), g = cvIn?.querySelector(`.cv-bgrp[data-b="${CSS.escape(bid)}"]`), sc = (cvIn?._sc || 1) * ZP();
  const sx = e.clientX, sy = e.clientY; let moved = false, ddx = 0, ddy = 0;
  const mv = ev => { ddx = (ev.clientX - sx) / sc; ddy = (ev.clientY - sy) / sc; if (Math.abs(ddx) + Math.abs(ddy) > 2) moved = true; if (g) g.style.transform = `translate(${ddx}px, ${ddy}px)`; };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (!moved) { block._selBlock = toggle && block._selBlock === bid ? null : bid; paintBlockSel(block); renderSidePanel(); return; }
    saveGroup(state.currentPog.id, fx, bid, { dx: Math.round((b.dx || 0) + ddx), dy: Math.round((b.dy || 0) + ddy) });
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
function paintBlockSel(block) { block.querySelectorAll('.cv-blk').forEach(el => el.classList.toggle('on', el.dataset.b === block._selBlock)); }
// 잘라내기 → 다른 페이지에서 붙여넣기 (붙여넣을 때 실제로 옮김)
function cutBlock(pogId, fx, b) {
  state.lastClip = 'block'; // Ctrl+V = 매대 묶음 붙여넣기 (메모 복사보다 나중이면)
  state.clip = { pogId, from: fx.id, bid: b.id, n: (b.items || []).length };
  toast(`묶음(제품 ${state.clip.n}개)을 잘라냈어요. 옮길 페이지를 보고 Ctrl+V (또는 오른쪽 '여기에 붙여넣기')`);
  renderSidePanel();
}
function pasteBlock(pogId, to) {
  const c = state.clip; if (!c || c.pogId !== pogId) return;
  const from = state.fixtures.get(c.from), b = (from?.blocks || []).find(x => x.id === c.bid);
  if (!from || !b) { state.clip = null; toast('잘라낸 묶음을 찾지 못했어요'); renderSidePanel(); return; }
  if (to.id === from.id) { toast('다른 페이지에서 붙여넣어 주세요'); return; }
  if (to.merged?.length) { toast('매대를 붙인 페이지에는 붙여넣을 수 없어요'); return; } // 빈 페이지에도 붙일 수 있음 (사용자)
  const ids = new Set((b.items || []).map(String)), pids = new Set((b.props || []).map(String));
  const mvI = (from.items || []).filter(o => ids.has(String(o.id))), mvP = (from.props || []).filter(o => pids.has(String(o.id)));
  if (!mvI.length && !mvP.length) { state.clip = null; return; }
  // 붙일 자리: 붙일 페이지 매대 틀 안 오른쪽 끝에 맞춰서 (화면 안에 보여야 끌어서 옮길 수 있음 · 사용자). 높이는 틀 안으로
  const F = withBlocks(from), strip = ({ _b, ...o }) => o;
  const tI = F.items.filter(o => ids.has(String(o.id))).map(strip), tP = F.props.filter(o => pids.has(String(o.id))).map(strip); // 옮긴 자리·크기 반영
  // 매대 자르기를 한 페이지는 보이는 네모(cut) 안에 붙임 — 밖에 붙으면 잘려서 안 보였음 (사용자: 이 페이지만 붙여넣기가 안 됨)
  const fr = to.cut || to.frame || cvBox(to), mv = [...tI, ...tP];
  const left = Math.min(...mv.map(o => o.x)), bw = Math.max(...mv.map(o => o.x + o.w)) - left, top = Math.min(...mv.map(o => o.y));
  // 기존 매대 오른쪽 바깥에 따로 놓음 (사용자: 매대 안으로 들어가서 따로 움직이기 어려웠음).
  // 자르기한 페이지는 네모를 넓혀서 보이게, 아니면 그림 칸 오른쪽 빈자리에 들어갈 때만 바깥 (안 들어가면 예전처럼 매대 오른쪽 끝 안쪽)
  let outside = false;
  if (fr) {
    const pd = to.cut ? 0 : 16, W = to.infoH ? CANVAS_HW : CANVAS_W, H = to.infoH ? CANVAS_HH : CANVAS_H, bw0 = fr.x1 - fr.x0 + pd, bh0 = fr.y1 - fr.y0 + pd, sc = Math.min(W / bw0, H / bh0);
    outside = (W - bw0 * sc) / 2 / sc >= bw + 14;
  }
  const shift = fr ? (outside ? fr.x1 + 10 : Math.max(fr.x0, fr.x1 - bw)) - left : -left;
  const vshift = fr ? Math.min(Math.max(top, fr.y0), Math.max(fr.y0, fr.y1 - 30)) - top : 0;
  const used = new Set([...(to.items || []), ...(to.props || [])].map(o => String(o.id)));
  const uid = id => { let s = String(id), k = 1; while (used.has(s)) s = `${id}~${k++}`; used.add(s); return s; };
  const nI = tI.map(o => ({ ...o, id: uid(o.id), x: o.x + shift, y: o.y + vshift }));
  const nP = tP.map(o => ({ ...o, id: uid(o.id), x: o.x + shift, y: o.y + vshift }));
  const nb = { id: blkId(), items: nI.map(o => o.id), props: nP.map(o => o.id), dx: 0, dy: 0 };
  const zFrom = { ...(from.itemZ || {}) }, zTo = { ...(to.itemZ || {}) };
  tI.forEach((o, i) => { if (zFrom[o.id] != null) { zTo[nI[i].id] = zFrom[o.id]; delete zFrom[o.id]; } });
  const ug = undoGroup();
  const fI = (from.items || []).filter(o => !ids.has(String(o.id))), fP = (from.props || []).filter(o => !pids.has(String(o.id)));
  const fB = (from.blocks || []).filter(x => x.id !== b.id);
  saveFx(pogId, from.id, 'items', fI, ug); saveFx(pogId, from.id, 'props', fP, ug); saveFx(pogId, from.id, 'blocks', fB, ug); saveFx(pogId, from.id, 'itemZ', zFrom, ug);
  saveFx(pogId, to.id, 'items', [...(to.items || []), ...nI], ug); saveFx(pogId, to.id, 'props', [...(to.props || []), ...nP], ug);
  const toFrame = to.frame || cvBox(to) || cvBox({ items: nI, props: nP }), fromFrame = fB.length ? from.frame || null : null; // 붙일 페이지는 붙이기 전 매대 범위를 틀로
  saveFx(pogId, to.id, 'frame', toFrame, ug); saveFx(pogId, from.id, 'frame', fromFrame, ug);
  saveFx(pogId, to.id, 'blocks', [...(to.blocks || []), nb], ug); saveFx(pogId, to.id, 'itemZ', zTo, ug);
  Object.assign(from, { items: fI, props: fP, blocks: fB, itemZ: zFrom, frame: fromFrame });
  Object.assign(to, { items: [...(to.items || []), ...nI], props: [...(to.props || []), ...nP], blocks: [...(to.blocks || []), nb], itemZ: zTo, frame: toFrame });
  state.clip = null;
  rebuildPage(from.id, null); rebuildPage(to.id, nb.id);
  toast(`'${displayName(to)}'에 붙였어요. ✥를 끌어 자리를 맞추세요 (Ctrl+Z로 되돌릴 수 있어요)`);
}
document.addEventListener('keydown', e => {
  if (state.view !== 'pog-make' || !state.edEditable || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'x' && k !== 'v' && k !== 'c') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
  if ($('#modal-root')?.children.length) return;
  const pog = state.currentPog, fx = state.fixtures.get(state.edActive), block = state.pageEls.get(state.edActive);
  if (!pog || !fx) return;
  if (k === 'c') { const nb = noteSaveBlock && noteSaveBlock.isConnected && selIds(noteSaveBlock).length ? noteSaveBlock : null; if (!nb) return; e.preventDefault(); copyNotes(nb); return; } // 메모 복사
  if (k === 'x') { const b = block?._selBlock && (fx.blocks || []).find(x => x.id === block._selBlock); if (!b) return; e.preventDefault(); state.lastClip = 'block'; cutBlock(pog.id, fx, b); }
  else if (state.lastClip === 'notes' && state.noteClip?.length && block) { e.preventDefault(); pasteNotes(block); } // 메모 붙여넣기 (지금 보고 있는 페이지에)
  else if (state.clip) { e.preventDefault(); pasteBlock(pog.id, fx); }
});

/* ---------- 오른쪽 편집 패널: 지금 보고 있는 페이지의 메모 도구·메모·사진·페이지 버튼 ---------- */
// 오른쪽 패널 ▲▼: 옮긴 페이지를 계속 따라감 (화면이 그 페이지로 같이 움직이고, 패널도 그 페이지 그대로).
// 예전엔 화면은 제자리라 그 자리에 새로 온 페이지가 '지금 페이지'가 돼서, 다시 누르면 다른 페이지가 움직였음 (사용자)
async function moveFollow(pogId, id, dir) {
  // 옆 페이지와 도면 연결(매대명·도면 매대)도 바꿀지 (사용자): 예 → 순서를 바꾸면서 도면 자리는 그대로 (예: 블박1 자리 페이지 ↔ 블박2 자리 페이지)
  const ids = shownIds(), i = ids.indexOf(id), nb = ids[i + dir] && state.fixtures.get(ids[i + dir]), me0 = state.fixtures.get(id);
  let swap = false; const a0 = me0 ? displayName(me0) : '', b0 = nb ? displayName(nb) : '';
  if (nb && me0 && (nb.drawingRef || me0.drawingRef)) {
    swap = await askYesNo(`${dir < 0 ? '앞' : '뒤'} 페이지의 도면 위치와 바꾸시겠습니까?`,
      `'${displayName(me0)}' ↔ '${displayName(nb)}'\n예: 순서를 바꾸면서 매대명·도면 연결도 서로 바꿔요 (도면 자리 순서는 그대로).\n아니오: 순서만 바꿔요.`);
    if (swap === null) return;
  }
  state.edPin = { id, t: Date.now() + 2500 };
  const g = undoGroup();
  if (swap) {
    const a = { ref: me0.drawingRef || null, name: me0.headerName || '' }, b = { ref: nb.drawingRef || null, name: nb.headerName || '' };
    saveFx(pogId, me0.id, 'drawingRef', b.ref, g); saveFx(pogId, me0.id, 'headerName', b.name, g);
    saveFx(pogId, nb.id, 'drawingRef', a.ref, g); saveFx(pogId, nb.id, 'headerName', a.name, g);
    me0.drawingRef = b.ref; me0.headerName = b.name; nb.drawingRef = a.ref; nb.headerName = a.name;
    [[me0, b.name], [nb, a.name]].forEach(([f, n]) => { const inp = state.pageEls.get(f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = n; });
  }
  await movePage(pogId, id, dir, swap ? { g, act: `페이지 ${dir < 0 ? '앞으로' : '뒤로'} + 도면 위치 바꿈`, what: `${a0} ↔ ${b0}` } : { g });
  const go = () => { state.pageEls.get(id)?.scrollIntoView({ block: 'start' }); state.edActive = null; setEdActive(id); };
  setTimeout(go, 250); setTimeout(go, 800);
}
function setEdActive(id) {
  if (state.edActive === id) return;
  state.edActive = id;
  edThumbs.setActive(id);
  renderSidePanel();
}
// 표지 패널: 이 POG에서 쓸 고리 고르기 (pog.hooks). 고른 고리만 각 페이지 고리타입 칸에 나옴. 아무것도 안 고르면 사전의 고리 전부
function hookPicker(pog, ed) {
  const all = glossaryOf('고리타입').map(g => g.ko);
  const picked = new Set((pog.hooks || []).filter(x => all.includes(x)));
  const used = new Set([...state.fixtures.values()].map(f => f.hookType).filter(Boolean));
  const apply = () => {
    const arr = all.filter(x => picked.has(x));
    pog.hooks = arr; savePog(pog.id, 'hooks', arr);
    $$('#ed-pages select.hook-sel').forEach(sel => fillHookSelect(sel, sel.value));
    count.textContent = arr.length ? `${arr.length}개 고름` : '안 고름 (전부 보임)';
  };
  const count = h('span', { class: 'mut' }, picked.size ? `${picked.size}개 고름` : '안 고름 (전부 보임)');
  const q = h('input', { class: 'nb-sel hk-q', placeholder: '고리 찾기' });
  const list = h('div', { class: 'hk-list' });
  const draw = () => {
    const k = norm(q.value);
    list.replaceChildren(...all.filter(x => !k || norm(x).includes(k)).map(x => {
      const cb = h('input', { type: 'checkbox', checked: picked.has(x), disabled: !ed });
      cb.onchange = () => { cb.checked ? picked.add(x) : picked.delete(x); apply(); };
      return h('label', { class: 'hk-item' }, cb, h('span', {}, x), used.has(x) ? h('small', { class: 'mut' }, '사용 중') : null);
    }));
    if (!all.length) list.append(h('p', { class: 'se-help' }, "용어 사전 '고리타입' 탭에 고리가 아직 없어요."));
  };
  q.oninput = draw; draw();
  return h('section', { class: 'se-sec' }, h('h4', {}, '이 POG에서 쓸 고리 ', count),
    h('p', { class: 'se-help' }, '체크한 고리만 각 페이지 고리타입 칸에 나와요. 하나도 체크하지 않으면 전부 나와요.'),
    all.length > 8 ? q : null, list,
    ed && all.length ? h('div', { class: 'se-btns' },
      h('button', { class: 'btn small ghost', onclick: () => { all.forEach(x => picked.add(x)); apply(); draw(); } }, '모두 체크'),
      h('button', { class: 'btn small ghost', onclick: () => { picked.clear(); apply(); draw(); } }, '모두 해제'),
      used.size ? h('button', { class: 'btn small ghost', onclick: () => { used.forEach(x => all.includes(x) && picked.add(x)); apply(); draw(); } }, '쓰는 고리 체크') : null) : null);
}
const NARROW = matchMedia('(max-width: 900px)');
// 사이트 전체 크기 (style.css의 html zoom: PC에서 80% · 사용자). 마우스로 끌 때 화면 px → 사이트 안 px로 바꿀 때 나눔
const ZM = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
/* 아이패드 가로 화면: POG 페이지(A4 세로)를 화면 높이에 딱 맞게 줄임 (사용자: 가로로 보면 페이지가 자꾸 위아래로 스크롤됨)
   body.pfit + --pf (페이지에만 zoom). 페이지 안에서 끄는 기능은 ZM() 대신 ZP()(= 사이트 zoom × 페이지 zoom)로 나눔 */
let PF = 1;
const ZP = () => ZM() * PF;
function setPf() {
  const box = ['#ed-pages', '#tr-pages', '#vw-pages'].map(s => $(s)).find(el => el && el.clientHeight > 0);
  const on = HAS_TOUCH && window.innerWidth > window.innerHeight && window.innerWidth > 700 && !!box;
  const pf = on ? Math.max(0.3, Math.min(1, (box.clientHeight - 36) / 1123)) : 1;
  document.body.classList.toggle('pfit', on && pf < 1);
  if (pf === PF) return;
  PF = on && pf < 1 ? pf : 1; document.documentElement.style.setProperty('--pf', String(PF));
}
window.addEventListener('resize', () => setPf());
{ const ro = new ResizeObserver(() => setPf()); ['#ed-pages', '#tr-pages', '#vw-pages'].forEach(s => { const el = $(s); if (el) ro.observe(el); }); }
const HAS_TOUCH = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0; // 터치 화면(아이패드·휴대폰)
NARROW.addEventListener?.('change', () => renderSidePanel());
function renderSidePanel() {
  const box = $('#ed-side'), pog = state.currentPog;
  if (!box || !pog?.status) return;
  const a = document.activeElement;
  if (box.contains(a) && /TEXTAREA|INPUT|SELECT/.test(a.tagName)) return; // 입력 중이면 그대로 둠
  const id = state.edActive || '__cover', ed = state.edEditable;
  const sec = (title, ...kids) => h('section', { class: 'se-sec' }, h('h4', {}, title), ...kids);
  const btn = (t, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn }, t);
  const nodes = [];
  // 대표 담당자 칸은 표지를 볼 때 오른쪽 패널에 (사용자: 위 막대가 복잡해서 옮김).
  // 화면 폭이 좁아(900px 이하) 오른쪽 패널이 안 보이면 위 막대에 그대로 보여줌 (예전에 여기서 담당자 칸이 사라졌음 · 사용자)
  const mgrBox = $('#ed-mgr-box'), holder = $('#ed-mgr-holder'), narrow = NARROW.matches;
  holder.append(mgrBox); holder.classList.toggle('hidden', !narrow);
  if (id === '__cover') {
    nodes.push(h('div', { class: 'se-head' }, h('b', {}, '표지'), h('span', { class: 'mut' }, '매장명은 표지에서 바로 눌러 고쳐도 돼요')));
    // 표지 매장명 (가운데 큰 글씨) · 아래 매장명 (모든 페이지 아래) (사용자)
    const inp = (f, ph) => { const el = h('input', { class: 'se-input', value: pog[f] || '', placeholder: ph }); el.disabled = !ed; el.addEventListener('input', () => { savePog(pog.id, f, el.value); const c = state.coverEl && $(f === 'coverTitle' ? '.cover-title' : '.cover-store', state.coverEl); if (c) c.value = el.value; }); return el; };
    nodes.push(sec('매장명', h('label', { class: 'se-lab' }, '표지 가운데 큰 글씨'), inp('coverTitle', autoCoverTitle(pog) || '매장명'),
      h('label', { class: 'se-lab' }, '표지·모든 페이지 아래'), inp('branchName', pog.storeName || '매장명'),
      h('p', { class: 'se-help' }, '비우면 POG 사이트 매장명이 들어가요.')));
    if (!narrow) nodes.push(sec('대표 POG 담당자', h('p', { class: 'se-help' }, '모든 페이지 아래 \'POG 담당자\'에 들어가요. 페이지마다 다르면 그 페이지 아래 칸에서 따로 고를 수 있어요.'), mgrBox));
    nodes.push(hookPicker(pog, ed));
    const emp = emptyPages();
    if (ed) nodes.push(sec('페이지', h('div', { class: 'se-btns' }, btn('+ 표지 뒤에 빈 페이지 추가', () => addFreePage(pog.id, (sortedFx()[0]?.order ?? 0) - 1)),
      emp.length ? btn(`🧹 제품 없는 매대 페이지 지우기 (${emp.length}장)`, () => deleteEmptyPages(pog.id), 'danger') : null)));
    if (ed) nodes.push(sec('도면', h('p', { class: 'se-help' }, '페이지마다 도면 매대를 한꺼번에 연결하고, 온라인 도면에서 매긴 번호 순서로 페이지를 바꿀 수 있어요.'), h('div', { class: 'se-btns' }, btn('📐 POG랑 도면 연결하기', () => openPogDwLink(pog)))));
  } else {
    const fx = state.fixtures.get(id), block = state.pageEls.get(id);
    if (!fx || !block) { box.replaceChildren(); return; }
    const free = fx.kind === 'free', out = (fx.outsideItems || []).length;
    nodes.push(h('div', { class: 'se-head' }, h('b', {}, displayName(fx)),
      h('span', { class: 'mut' }, free ? '추가 페이지' : `POG 원본: ${origName(fx)} · 제품 ${(fx.items || []).length}개`)));
    if (out) nodes.push(h('div', { class: 'se-warn' }, `매대 밖이라 뺀 제품 ${out}개`,
      ed ? btn('되살리기', () => restoreOutside(pog.id, fx), 'ghost') : null));
    const view = state.edComposed?.get(id) || fx; // 붙인 매대까지 합친 것
    const selIt = block._selItem && (view.items || []).find(it => String(it.id) === block._selItem);
    if (ed && selIt) nodes.push(sec('선택한 제품', h('div', { class: 'se-item' }, selIt.img ? prodImg(selIt.img, '', { fallback: false }) : null,
      h('div', {}, h('b', {}, selIt.name), h('div', { class: 'mut' }, selIt.code))),
      h('div', { class: 'se-btns' }, btn('맨 앞으로', () => moveItemZ(pog.id, view, selIt.id, 1)), btn('맨 뒤로', () => moveItemZ(pog.id, view, selIt.id, -1)),
        btn('선택 해제', () => selectItem(block, null), 'ghost')),
      h('p', { class: 'se-help' }, '겹친 제품 중 어느 것이 앞에 보일지만 바꿔요. 위치는 그대로예요.')));
    if (ed && block._bar) nodes.push(sec('메모 넣기', block._bar));
    if (ed && free) nodes.push(sec('집기 정보', h('p', { class: 'se-help' }, fx.info ? '오른쪽에 매대 타입·고리·선반/파이프·이외집기 칸이 있어요.' : '매대 페이지처럼 오른쪽에 매대 타입·고리·선반/파이프·이외집기 칸을 넣어요.'),
      h('div', { class: 'se-btns' }, fx.info ? btn('집기 정보 빼기', () => { if (confirm('집기 정보 칸을 뺄까요? (입력한 값은 남아 있어서 다시 넣으면 보여요)')) saveFx(pog.id, fx.id, 'info', false); }, 'ghost')
        : btn('🧾 집기 정보 추가하기', () => saveFx(pog.id, fx.id, 'info', true)))));
    if (ed && (!free || fx.info)) { // 집기 칸 위치: 세로(오른쪽) / 가로(위) (사용자)
      const setH = v => { if (!!fx.infoH === v) return; saveFx(pog.id, fx.id, 'infoH', v); fx.infoH = v; rebuildPage(fx.id); renderSidePanel(); };
      nodes.push(sec('집기 칸 위치', h('p', { class: 'se-help' }, '매대 타입·고리·선반/파이프·이외집기 칸을 그림 오른쪽(세로) 또는 그림 위(가로)에 놓아요. 이 페이지만 바뀌어요.'),
        h('div', { class: 'se-btns' }, btn('↕ 세로 (오른쪽)', () => setH(false), fx.infoH ? 'ghost' : ''), btn('↔ 가로 (위)', () => setH(true), fx.infoH ? '' : 'ghost'),
          btn('모든 페이지 같게', () => { const list = [...state.fixtures.values()].filter(f => (f.kind !== 'free' || f.info) && !!f.infoH !== !!fx.infoH); if (!list.length) { toast('이미 모든 페이지가 같아요'); return; } if (!confirm(`다른 페이지 ${list.length}장도 ${fx.infoH ? '가로(위)' : '세로(오른쪽)'}로 바꿀까요?`)) return; const ug = undoGroup(); list.forEach(f => { saveFx(pog.id, f.id, 'infoH', !!fx.infoH, ug); f.infoH = !!fx.infoH; }); list.forEach(f => rebuildPage(f.id)); toast(`${list.length}장을 바꿨어요 (Ctrl+Z로 되돌릴 수 있어요)`); }, 'ghost'))));
    }
    if (ed && free && ((fx.items || []).length || (fx.props || []).length)) { nodes.push(splitSection(pog, fx, block)); nodes.push(cropSection(pog, fx, block)); } // 붙여넣은 매대: 옮기기·크기
    if (ed && !free) {
      const list = [...state.edComposed.values()], i = list.findIndex(f => f.id === id), next = list.slice(i + 1).find(f => f.kind !== 'free');
      const kids = (fx.merged || []).map(k => state.fixtures.get(k)).filter(Boolean);
      // '다음 매대 붙이기'는 없앰 (사용자). 예전에 붙인 매대만 떼어낼 수 있게 남김
      if (kids.length) nodes.push(sec('붙인 매대', ...kids.map(k => h('div', { class: 'se-kid' }, h('span', {}, '붙인 매대: ', h('b', {}, displayName(k))), btn('↶ 떼어내기', () => unmerge(pog.id, fx, k.id), 'ghost')))));
      nodes.push(splitSection(pog, fx, block));
      if ((fx.items || []).length || (fx.props || []).length || (fx.panels || []).length) nodes.push(cropSection(pog, fx, block));
    }
    if (ed && !fx.merged?.length && state.clip && state.clip.pogId === pog.id && state.clip.from !== fx.id)
      nodes.push(sec('붙여넣기', h('p', { class: 'se-help' }, free ? `잘라낸 묶음(제품 ${state.clip.n}개)을 이 빈 페이지에 매대로 붙여요.` : `잘라낸 묶음(제품 ${state.clip.n}개)을 이 페이지 오른쪽에 붙여요.`), h('div', { class: 'se-btns' }, btn('📋 여기에 붙여넣기 (Ctrl+V)', () => pasteBlock(pog.id, fx)), btn('잘라내기 취소', () => { state.clip = null; renderSidePanel(); }, 'ghost'))));
    if (ed) nodes.push(sec('페이지', h('div', { class: 'se-btns' },
      btn('▲ 앞으로', () => moveFollow(pog.id, fx.id, -1), 'ghost'),
      btn('▼ 뒤로', () => moveFollow(pog.id, fx.id, 1), 'ghost'),
      btn('+ 이 뒤에 빈 페이지 추가', () => addFreePage(pog.id, fx.order), 'ghost'),
      btn('이 페이지 삭제', () => deletePage(pog.id, fx), 'ghost danger'))));
  }
  if (!ed) nodes.push(h('p', { class: 'se-help' }, pog.status === 'final' ? '최종 POG라 잠겨 있어요.' : '보기 전용이에요.'));
  box.replaceChildren(...nodes);
}
// 매대 밖이라 뺀 제품을 이 페이지에 다시 넣기
async function restoreOutside(pogId, fx) {
  const out = fx.outsideItems || [];
  if (!out.length || !confirm(`매대 밖이라 뺀 제품 ${out.length}개를 이 페이지에 되살릴까요?`)) return;
  const items = [...(fx.items || []), ...out];
  track(pogId, fx.id, ['items', 'outsideItems', 'itemCount']);
  await updateDoc(doc(db, 'pogs', pogId, 'fixtures', fx.id), { items, outsideItems: [], itemCount: items.length, updatedAt: serverTimestamp(), updatedBy: me() });
  toast(`${out.length}개를 되살렸어요`);
}

// 페이지 아래 'POG 담당자' 옆에서 이 페이지 담당자를 바로 고름 (비우면 위쪽 담당자)
function mgrSelect(fx, pog) {
  const sel = h('select', { class: 'pf-mgr-sel no-print', title: '이 페이지 POG 담당자' });
  sel.addEventListener('change', async () => {
    let v = sel.value;
    if (v === '__new') { v = await addManager(); if (!v) { fillMgrSelect(sel, fx, state.currentPog || pog); return; } }
    fx.manager = v; saveFx(pog.id, fx.id, 'manager', v);
    const blk = sel.closest('.page-block'), sp = blk && $('.pf-mgr', blk); if (sp) sp.textContent = v || state.currentPog?.manager || '';
    fillMgrSelect(sel, fx, state.currentPog || pog);
  });
  fillMgrSelect(sel, fx, pog);
  return sel;
}
function fillMgrSelect(sel, fx, pog) {
  if (sel === document.activeElement) return;
  const names = [...new Set([...state.managers.map(m => m.name), fx.manager].filter(Boolean))];
  sel.replaceChildren(h('option', { value: '' }, pog.manager ? `${pog.manager} (전체)` : '(전체 담당자)'), ...names.map(n => h('option', { value: n }, n)), h('option', { value: '__new' }, '+ 새 담당자 추가'));
  sel.value = fx.manager || '';
}
async function addManager() {
  const name = (prompt('새 POG 담당자 이름') || '').trim();
  if (!name) return '';
  if (!state.managers.some(m => m.name === name)) await addDoc(collection(db, 'managers'), { name, createdAt: serverTimestamp() });
  toast(`담당자 '${name}'을(를) 추가했어요`);
  return name;
}
$('#ed-mgr-add').onclick = () => addManager();
function refreshManagerSelect() {
  const sel = $('#ed-manager'); if (!sel) return;
  const cur = state.currentPog?.manager || '';
  const names = state.managers.map(m => m.name);
  if (cur && !names.includes(cur)) names.push(cur);
  sel.innerHTML = '';
  sel.append(h('option', { value: '' }, '선택'), ...names.map(n => h('option', { value: n }, n)), h('option', { value: '__new' }, '+ 새 담당자 추가'));
  sel.value = cur;
  state.pageEls?.forEach((blk, id) => { const ms = $('.pf-mgr-sel', blk), fx = state.fixtures.get(id); if (ms && fx && state.currentPog) fillMgrSelect(ms, fx, state.currentPog); });
}
$('#ed-manager').addEventListener('change', async e => {
  const p = state.currentPog; if (!p) return;
  let v = e.target.value;
  if (v === '__new') {
    v = await addManager();
    if (!v) { e.target.value = p.manager || ''; return; }
  }
  track(p.id, '__pog', ['manager']);
  p.manager = v;
  await updateDoc(doc(db, 'pogs', p.id), { manager: v, updatedAt: serverTimestamp() });
});
$('#ed-final').onclick = async () => {
  const p = state.currentPog; if (!p) return;
  if (p.status === 'final') {
    if (!confirm('잠금을 풀고 다시 수정할 수 있게 할까요? 온라인 POG 목록에서는 빠져요.')) return;
    await updateDoc(doc(db, 'pogs', p.id), { status: 'draft', updatedAt: serverTimestamp() }); addLog(['pogs', p.id], { fx: '__cover', area: 'make', act: '잠금 해제 (다시 편집)' });
    return;
  }
  const miss = [];
  if (!p.manager) miss.push('담당자');
  const noName = [...state.fixtures.values()].filter(f => f.kind !== 'free' && !f.mergedInto && !f.headerName).length;
  if (noName) miss.push(`매대명 미입력 ${noName}개 (POG 원본 이름으로 표시돼요)`);
  const msg = (miss.length ? '확인 필요: ' + miss.join(', ') + '\n\n' : '') + '최종 POG로 내보낼까요? 내보내면 수정이 잠기고 온라인 POG와 번역 화면에서 쓸 수 있어요.';
  if (!confirm(msg)) return;
  await updateDoc(doc(db, 'pogs', p.id), { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: state.user.email, updatedAt: serverTimestamp() });
  addLog(['pogs', p.id], { fx: '__cover', area: 'make', act: '최종 POG 내보내기' });
  toast('최종 POG로 내보냈어요');
};
$('#ed-delete').onclick = async () => {
  const p = state.currentPog; if (!p) return;
  if (!confirm(`'${p.branchName || p.storeName}' POG를 삭제할까요? 되돌릴 수 없어요.`)) return;
  try { await deletePogAll(p.id); } catch (e) { alert('삭제하지 못했어요: ' + (e.code || e.message)); return; }
  closePog(); renderPogList(); toast('삭제했어요');
};
// 문서 여러 개 지우기 (400개씩)
async function deleteDocs(refs) {
  for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
}
// POG 통째로: 페이지(사진·메모 사진 파일 포함)·번역·POG 문서
async function deletePogAll(pogId) {
  const [fxs, trs] = await Promise.all([getDocs(collection(db, 'pogs', pogId, 'fixtures')), getDocs(collection(db, 'pogs', pogId, 'translations'))]);
  for (const d of fxs.docs) for (const ph of [...(d.data().photos || []), ...(d.data().notes || []).filter(n => n.path && !n.shared)]) { if (ph.path) try { await deleteObject(sRef(st, ph.path)); } catch { } }
  await deleteDocs([...fxs.docs.map(d => d.ref), ...trs.docs.map(d => d.ref)]);
  await dropLogs(['pogs', pogId]);
  await deleteDoc(doc(db, 'pogs', pogId));
}
// 도면 통째로: 모든 버전(SVG 파일 포함)·번역·도면 문서
async function deleteDrawingAll(storeId) {
  const [vs, trs] = await Promise.all([getDocs(collection(db, 'drawings', storeId, 'versions')), getDocs(collection(db, 'drawings', storeId, 'translations'))]);
  for (const d of vs.docs) for (const pth of [d.data().path, d.data().basePath]) { if (pth) try { await deleteObject(sRef(st, pth)); } catch { } }
  await deleteDocs([...vs.docs.map(d => d.ref), ...trs.docs.map(d => d.ref)]);
  await dropLogs(['drawings', storeId]);
  try { const s = await getDocs(collection(db, 'drawings', storeId, 'seq')); await deleteDocs(s.docs.map(d => d.ref)); } catch { }
  await deleteDoc(doc(db, 'drawings', storeId));
}
// 수정 기록도 지움 (규칙상 POG팀·VMD팀 등은 못 지움 → 그냥 남김)
async function dropLogs(path) { try { const s = await getDocs(collection(db, ...path, 'logs')); await deleteDocs(s.docs.map(d => d.ref)); } catch { } }
$('#ed-pdf').onclick = () => printPages($('#ed-pages'), state.currentPog);

/* ---------- PDF (인쇄) ---------- */
async function printPages(container, pog) {
  const old = document.title;
  document.title = `POG_${pog?.branchName || pog?.storeName || ''}_${fmtDate(new Date())}`.replace(/[\\/:*?"<>|]/g, '');
  const done = () => { document.title = old; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // 아직 안 불러온 사진·실패한 사진: 다시 불러오고, 끝날 때까지(최대 20초) 기다렸다가 인쇄
  retryBroken(container, true); // 깨진 사진도 한 번 더
  const imgs = $$('img', container);
  imgs.forEach(i => { i.loading = 'eager'; if (i.complete && !i.naturalWidth && i.dataset.src0 && !i.dataset.failed) imgRetry(i); });
  const wait = imgs.filter(i => !(i.complete && i.naturalWidth) && !i.dataset.failed && i.isConnected);
  if (wait.length) {
    let left = wait.length;
    toast(`사진 불러오는 중… (${left}장)`);
    await Promise.race([
      Promise.all(wait.map(i => new Promise(r => {
        const fin = () => { toast(`사진 불러오는 중… (${--left}장 남음)`); r(); };
        i.addEventListener('load', fin, { once: true }); i.addEventListener('gaveup', fin, { once: true });
      }))),
      new Promise(r => setTimeout(r, 20000)),
    ]);
  }
  const bad = $$('.cv-noimg', container).length;
  if (bad) toast(`사진 ${bad}장은 불러오지 못해서 제품명으로 나와요`);
  window.print();
}

/* ---------- 고유번호로 불러오기 (IT실 연결 · 사용자: 북마크 대신) ----------
   POG 사이트 매대 목록 '고유번호복사' → 붙여넣기 → pog.artbox.kr/md_scraping.aspx(POST: adminid·adminpw·key·iv_mdidx)를 매대마다 불러
   결과(북마크와 같은 JSON 양식)를 하나로 합쳐 아래 붙여넣기 칸(ta)에 넣음. 아이디·비밀번호·key는 코드·Firebase에 저장하지 않음 (그 PC 브라우저에만, 고를 때만).
   우리 사이트(github.io)에서 부르려면 POG 사이트가 CORS를 허용해야 함 → 막히면 안내 */
const POG_API = 'https://pog.artbox.kr/md_scraping.aspx';
function apiBox(ta) {
  const LS = 'pogApi';
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(LS) || '{}'); } catch {}
  const nums = h('textarea', { class: 'import-ta api-nums', placeholder: "POG 사이트 매대 목록에서 매대를 체크하고 '고유번호복사'를 누른 뒤 여기에 붙여넣기 (예: #516652 #415752)" });
  const inp = (ph, type, v) => h('input', { class: 'se-input', type, placeholder: ph, value: v || '', autocomplete: 'off' });
  const id = inp('POG 사이트 아이디', 'text', saved.id), pw = inp('비밀번호', 'password', saved.pw), key = inp('key (IT실에서 받은 값)', 'password', saved.key);
  const keep = h('input', { type: 'checkbox' }); keep.checked = !!saved.id;
  const msg = h('div', { class: 'mut api-msg' });
  const go = h('button', { class: 'btn' }, '불러오기');
  go.onclick = async () => {
    const list = [...new Set((nums.value.match(/\d{4,}/g) || []))];
    if (!list.length) { toast('고유번호를 붙여넣어 주세요'); return; }
    if (!id.value.trim() || !pw.value || !key.value) { toast('아이디·비밀번호·key를 넣어 주세요'); return; }
    try { keep.checked ? localStorage.setItem(LS, JSON.stringify({ id: id.value.trim(), pw: pw.value, key: key.value })) : localStorage.removeItem(LS); } catch {}
    go.disabled = true;
    const res = new Array(list.length), bad = []; let done = 0, i = 0, blocked = false;
    const one = async mdidx => {
      const body = new URLSearchParams({ adminid: id.value.trim(), adminpw: pw.value, key: key.value, iv_mdidx: mdidx });
      let r;
      try { r = await fetch(POG_API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), credentials: 'omit' }); }
      catch { blocked = true; throw new Error('연결 막힘'); }
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status} ${text.slice(0, 60)}`);
      let d; try { d = JSON.parse(text); } catch { throw new Error(text.replace(/\s+/g, ' ').slice(0, 80) || '빈 응답'); }
      if (!d || d.source !== 'pog.artbox.kr' || !Array.isArray(d.fixtures)) throw new Error(String(d?.message || d?.error || 'POG 데이터가 아님').slice(0, 80));
      return d;
    };
    const worker = async () => {
      while (i < list.length && !blocked) {
        const k = i++;
        try { res[k] = await one(list[k]); } catch (e) { bad.push(`#${list[k]}: ${e.message}`); }
        msg.textContent = `불러오는 중… ${++done} / ${list.length}`;
      }
    };
    msg.textContent = `불러오는 중… 0 / ${list.length}`;
    await Promise.all([worker(), worker(), worker()]);
    go.disabled = false;
    if (blocked) {
      msg.textContent = '';
      alert('POG 사이트에 연결하지 못했어요.\n\n이 사이트(https://karrotinab.github.io)에서 POG 사이트로 요청하는 것을 POG 사이트가 막고 있을 수 있어요(CORS).\nIT실에 \'karrotinab.github.io에서 md_scraping.aspx를 부를 수 있게 CORS 허용\'을 요청해 주세요.\n인터넷 연결이 끊겼을 때도 이렇게 나와요.');
      return;
    }
    const ok = res.filter(Boolean);
    if (!ok.length) { msg.textContent = '불러온 매대가 없어요'; alert('불러온 매대가 없어요.\n\n' + bad.slice(0, 10).join('\n')); return; }
    const first = ok[0], codes = [...new Set(ok.map(d => d.storeCode || ''))];
    const merged = { source: 'pog.artbox.kr', ver: first.ver || 1, storeCode: first.storeCode || '', storeName: first.storeName || '', saup: first.saup || '00',
      grabbedAt: new Date().toISOString(), fixtures: ok.flatMap(d => d.fixtures) };
    ta.value = JSON.stringify(merged);
    const items = merged.fixtures.reduce((a, f) => a + (f.items || []).length, 0);
    msg.textContent = `✓ 매대 ${merged.fixtures.length}개 · 제품 ${items}개를 아래 칸에 넣었어요` + (bad.length ? ` · 못 불러온 것 ${bad.length}개` : '');
    if (codes.length > 1) alert(`서로 다른 매장 매대가 섞여 있어요 (${codes.join(', ')}). 첫 매장(${first.storeName || first.storeCode})으로 가져와요. 한 매장씩 불러오는 게 좋아요.`);
    if (bad.length) alert('못 불러온 매대가 있어요:\n\n' + bad.slice(0, 15).join('\n') + (bad.length > 15 ? `\n… 외 ${bad.length - 15}개` : ''));
  };
  return h('details', { class: 'api-box', open: true },
    h('summary', {}, '🔢 고유번호로 불러오기'),
    nums,
    h('div', { class: 'api-row' }, id, pw, key),
    h('label', { class: 'api-keep' }, keep, ' 이 PC에 아이디·비밀번호·key 기억하기'),
    h('div', { class: 'api-row' }, go, msg),
    h('p', { class: 'mut' }, '불러오면 아래 칸에 자동으로 들어가요. 결과(JSON)를 직접 붙여넣어도 돼요.'));
}
/* ---------- 새 POG 가져오기 ---------- */
$('#btn-import').onclick = openImport;
function openImport() {
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '가져오기');
  const close = modal(h('div', {},
    h('h3', {}, '새 POG 가져오기'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '가져오기'를 누르세요.")),
    apiBox(ta), ta,
    h('p', { class: 'mut' }, '매대 옆으로 완전히 벗어난 제품(매대 밖에 빼둔 제품)은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '가져오는 중…';
    const ok = await doImport(ta.value);
    if (ok) close(); else { go.disabled = false; go.textContent = '가져오기'; }
  };
}
/* POG 사이트의 매대 한 줄에 칸(매대)이 좌우로 여러 개 있으면 칸마다 나눈다.
   칸 기준: 선반·파이프와 넓은 배경판(panels, 예: 옆의 회색 판). 가로 범위가 **반 이상 겹치는 것끼리** 한 칸.
   맞닿기만 한 것은 다른 칸이다 (예전엔 맞닿아도 합쳐서, 칸 3개가 붙어 있는 매대가 한 페이지로 뭉쳤음).
   여러 칸에 걸친 긴 집기는 칸을 정하는 데 쓰지 않고, 가운데 위치로 한 칸에 넣는다.
   expected = 목록의 '매대수' (집기로 못 나눌 때만 제품 사이 빈 곳으로 나누는 데 씀) */
function clusterX(objs) {
  if (!objs.length) return [];
  const ws = objs.map(o => o.w).sort((a, b) => a - b), med = ws[Math.floor(ws.length / 2)];
  // 여러 칸에 걸친 긴 집기는 뺌. 단 POG 사이트 매대 몸통(md-body…)은 폭이 달라도 그대로 칸 (사용자: 100·1000·130mm 타공매대 3개에서 가운데 넓은 칸이 빠져 반으로 잘렸음)
  const iv = objs.filter(o => o._body || o.w <= med * 1.6).map(o => [o.x, o.x + o.w]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of iv) {
    const last = out[out.length - 1];
    if (last && Math.min(last[1], b) - Math.max(last[0], a) > 0.5 * Math.min(b - a, last[1] - last[0])) { last[1] = Math.max(last[1], b); continue; }
    out.push([a, b]);
  }
  return out;
}
function splitBays(items, props, expected, panels = []) {
  const base = [...props, ...panels.filter(p => p.w >= 40).map(p => ({ ...p, _body: /^md-body/.test(p.id || '') }))].filter(o => o.w > 0);
  let bays = clusterX(base);
  // 집기로 못 나누면 제품 위치로 (칸 사이가 40px 이상 비어 있을 때만)
  if (bays.length < 2 && expected > 1 && items.length) {
    const iv = items.filter(o => o.w > 0).map(o => [o.x, o.x + o.w]).sort((a, b) => a[0] - b[0]), merged = [];
    for (const x of iv) { const last = merged[merged.length - 1]; if (last && x[0] - last[1] < 40) last[1] = Math.max(last[1], x[1]); else merged.push([...x]); }
    if (merged.length > 1) bays = merged;
  }
  if (bays.length < 2) return [{ items, props, panels }];
  const at = o => {
    const cx = o.x + (o.w || 0) / 2;
    let best = 0, bd = Infinity;
    bays.forEach(([a, b], i) => { const d = cx < a ? a - cx : cx > b ? cx - b : 0; if (d < bd) { bd = d; best = i; } });
    return best;
  };
  let groups = bays.map(() => ({ items: [], props: [], panels: [] }));
  items.forEach(o => groups[at(o)].items.push(o));
  props.forEach(o => groups[at(o)].props.push(o));
  panels.forEach(o => groups[at(o)].panels.push(o));
  // 좁은 조각(옆에 붙은 작은 집기, 넓은 매대 옆의 좁은 측면 타공판 등)은 바로 옆 넓은 칸에 합쳐서 한 페이지로 (사용자: POG 사이트처럼 한 장에)
  const maxW = Math.max(...bays.map(([a, b]) => b - a));
  for (let i = groups.length - 1; i >= 0 && groups.length > 1; i--) {
    if (bays[i][1] - bays[i][0] >= maxW * 0.4) continue;
    const wide = k => k >= 0 && k < bays.length && k !== i && bays[k][1] - bays[k][0] >= maxW * 0.4;
    const j = wide(i - 1) ? i - 1 : wide(i + 1) ? i + 1 : (groups[i].items.length ? -1 : (i > 0 ? i - 1 : 1));
    if (j < 0) continue; // 옆에 넓은 칸이 없고 제품이 있으면 따로 둠
    groups[j].items.push(...groups[i].items); groups[j].props.push(...groups[i].props); groups[j].panels.push(...groups[i].panels);
    bays[j] = [Math.min(bays[j][0], bays[i][0]), Math.max(bays[j][1], bays[i][1])];
    groups.splice(i, 1); bays.splice(i, 1);
  }
  return groups;
}

/* 매대 밖에 놓인 제품 골라내기 (POG 사이트에서 매대 옆에 빼둔 제품 등)
   매대 전체(모든 선반·파이프)의 가로 범위에서 **완전히 벗어난** 제품만 밖으로 본다.
   위아래는 보지 않는다: 파이프에 거는 제품은 집기보다 한참 아래로 내려오고, 쌓아 진열하면 위로 올라감.
   (처음엔 아래쪽도 봤는데, 실제 거는화일 매대에서 24개 중 14개를 잘못 뺐음)
   배경판(panels, 예: 옆의 회색 판)도 매대로 본다. 집기가 없거나 전부 밖으로 판정되면 그대로 둔다. */
function splitOutside(items, props, panels = []) {
  const ps = [...props, ...panels.filter(p => p.w >= 40)].filter(p => p.w > 0); // 회색 배경판 위 제품은 매대 안
  if (!ps.length || !items.length) return { inside: items, outside: [] };
  const left = Math.min(...ps.map(p => p.x)) - 10, right = Math.max(...ps.map(p => p.x + p.w)) + 10;
  // 위아래도 봄 (사용자: 낮은 매대 위 허공에 떠 있는 제품까지 들어왔음). 제품 가운데 바로 위·아래에 있는 선반·파이프·판의
  // 높이 범위와 겹치거나 맞닿은(30px 이내) 제품만 매대 안. 선반 위에 올려둔 제품(밑면 ≈ 선반)·파이프에 건 제품은 그대로 들어옴
  const offV = o => {
    const cx = o.x + (o.w || 0) / 2, col = ps.filter(p => cx >= p.x - 10 && cx <= p.x + p.w + 10);
    if (!col.length) return false; // 칸 사이 틈 등: 예전처럼 가로만 봄
    const top = Math.min(...col.map(p => p.y)), bottom = Math.max(...col.map(p => p.y + (p.h || 0)));
    return o.y + (o.h || 0) < top - 30 || o.y > bottom + 30;
  };
  const out = o => o.x + (o.w || 0) < left || o.x > right || offV(o); // (Korea의 '회색 판 안 제품만'은 안 가져옴 · 사용자)
  const outside = items.filter(out);
  if (outside.length === items.length) return { inside: items, outside: [] };
  return { inside: items.filter(o => !out(o)), outside };
}

// 북마클릿이 읽은 매대 한 줄 → POG 페이지 목록 (칸 나누기·매대 밖 제품 빼기). 처음 가져오기·다시 가져오기에서 같이 씀
const autoShelfPipe = (sh, pi) => [sh ? `선반 ${sh}` : '', pi ? `파이프 ${pi}` : ''].filter(Boolean).join(' / ');
function pagesFromGrab(f, i) {
  const panels = f.panels || [];
  const { inside, outside } = splitOutside(f.items || [], f.props || [], panels); // 매대 밖 제품은 버림 (사용자 결정: 아예 안 가져옴)
  // 제품이 하나도 없는 칸은 페이지를 만들지 않음 (사용자)
  const bays = splitBays(inside, f.props || [], f.bayCount ?? null, panels).filter(b => b.items.length);
  const shelf = f.shelfCount ?? 0, pipe = f.pipeCount ?? 0;
  const kinds = (f.props || []).some(p => /선반|파이프/.test(p.kind || ''));
  const base = String(f.mdidx || 'fx' + i);
  const pages = bays.map((bay, k) => {
    const count = (re, total) => bays.length === 1 ? total
      : kinds ? bay.props.filter(p => re.test(p.kind || '')).length : Math.round(total / bays.length);
    const sh = count(/선반/, shelf), pi = count(/파이프/, pipe);
    return {
      id: bays.length > 1 ? `${base}-${k + 1}` : base,
      mdidx: String(f.mdidx || ''), bayNo: k + 1, bayCount: bays.length,
      teamName: f.teamName || '', mdName: f.mdName || '',
      shelfCount: sh, pipeCount: pi,
      itemCount: bays.length > 1 ? bay.items.length : (f.itemCount ?? bay.items.length),
      items: bay.items, props: bay.props, panels: bay.panels || [], board: f.board || null, src: f.src || null, // src = POG 계산기용 원본 정보 (매대 크기 mm·메모 등)
      shelfPipe: autoShelfPipe(sh, pi), sp: autoSp(sh, pi),
    };
  });
  return { pages, outN: outside.length };
}

/* POG 사이트에서 같이 가져온 제품바코드(items[].barcode)를 바코드 등록에 자동으로 넣기 (사용자, Korea-Store-Prep와 같음).
   이미 있는 바코드는 그대로 두고 새것만 넣음 (POG팀도 새로 넣기만 가능 · 규칙). 돌려줌: { found, added } (실패면 null) */
async function autoBarcodes(data, { quiet = false } = {}) {
  const map = new Map();
  for (const f of data.fixtures || []) for (const it of f.items || []) {
    const bc = String(it.barcode || '').trim(), code = code8(String(it.code || '').trim());
    if (/^\d{6,14}$/.test(bc) && code && !map.has(bc)) map.set(bc, { code, name: String(it.name || '').slice(0, 100) });
  }
  if (!map.size) return { found: 0, added: 0 };
  try {
    const bcs = [...map.keys()], have = new Set();
    for (let i = 0; i < bcs.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'barcodes'), where(documentId(), 'in', bcs.slice(i, i + 30))));
      snap.docs.forEach(d => have.add(d.id));
    }
    const add = bcs.filter(b => !have.has(b));
    if (!add.length) return { found: bcs.length, added: 0 };
    for (let i = 0; i < add.length; i += 400) {
      const b = writeBatch(db);
      add.slice(i, i + 400).forEach(bc => { const r = map.get(bc); b.set(doc(db, 'barcodes', bc), { code: r.code, ...(r.name ? { name: r.name } : {}), auto: true, updatedAt: serverTimestamp(), updatedBy: me() }); });
      await b.commit();
    }
    toast(`POG 사이트 바코드 ${add.length}개를 바코드 등록에 넣었어요`);
    return { found: bcs.length, added: add.length };
  } catch (e) { if (!quiet) toast('바코드 등록에 자동으로 넣지 못했어요: ' + (e.code || e.message)); return null; }
}
// POG를 열 때도 (POG팀·관리자·글사부): 그 POG 제품의 POG 사이트 바코드 중 바코드 등록에 없는 것을 넣음. 한 번 연 POG는 다시 안 봄
const bcSynced = new Set();
function syncPogBarcodes(pogId) {
  if (bcSynced.has(pogId) || !(canEdit('pog-make') || canEdit('barcodes'))) return;
  bcSynced.add(pogId);
  setTimeout(() => { if (state.currentPog?.id === pogId) autoBarcodes({ fixtures: [...state.fixtures.values()] }, { quiet: true }); }, 3000);
}
// 바코드 등록 화면: 모든 POG를 훑어서 한꺼번에
async function syncAllPogBarcodes() {
  const btn = $('#bc-frompog'), t0 = btn.textContent; btn.disabled = true;
  try {
    const fixtures = [];
    for (let i = 0; i < state.pogs.length; i++) {
      btn.textContent = `POG 읽는 중… ${i + 1} / ${state.pogs.length}`;
      const s2 = await getDocs(collection(db, 'pogs', state.pogs[i].id, 'fixtures'));
      s2.docs.forEach(d => fixtures.push({ items: d.data().items || [] }));
    }
    btn.textContent = '바코드 넣는 중…';
    const r = await autoBarcodes({ fixtures });
    if (r) alert(r.found ? `POG ${state.pogs.length}개에서 POG 사이트 바코드 ${r.found.toLocaleString()}개를 찾았어요.\n새로 넣은 것: ${r.added.toLocaleString()}개 (나머지는 이미 등록돼 있어요)` : `POG ${state.pogs.length}개에 POG 사이트 바코드가 없어요.\n바코드 기능 전에 가져온 POG는 POG 만들기에서 ↻ 다시 가져오기를 해야 바코드가 들어와요.`);
    bcCount();
  } catch (e) { alert('POG를 읽지 못했어요: ' + (e.code || e.message)); }
  finally { btn.textContent = t0; btn.disabled = false; }
}
$('#bc-frompog').onclick = syncAllPogBarcodes;
async function doImport(text) {
  let data;
  try { data = JSON.parse(text.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return false; }
  if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) {
    toast('POG 데이터가 아니에요'); return false;
  }
  autoBarcodes(data);
  let ref = null;
  try {
    // 매대 줄마다 칸을 나눠서 페이지 목록 만들기
    const pages = [];
    let splitN = 0, outN = 0;
    const empty = f => !(f.items || []).length && !(f.props || []).length && !(f.panels || []).length;
    const skipped = data.fixtures.filter(empty);
    for (const [i, f] of data.fixtures.entries()) {
      if (empty(f)) continue; // 제품·집기가 하나도 없는 줄 (목록의 '★1차POG/리스트 전달완료★' 같은 표시 줄)
      const r = pagesFromGrab(f, i);
      const pg = r.pages.filter(p => (p.items || []).length); // 페이지로 나눈 뒤 제품 없는 페이지는 버림 (사용자)
      pages.push(...pg); outN += r.outN; if (pg.length > 1) splitN++;
    }
    ref = await addDoc(collection(db, 'pogs'), {
      storeCode: data.storeCode || '', storeName: data.storeName || '', saup: data.saup || '00', storePrefix: codePrefix(data.storeCode),
      branchName: '', manager: '', status: 'draft', fixtureCount: pages.length,
      teams: [...new Set(pages.map(pg => catName(pg.teamName)).filter(Boolean))], // 사전 '팀명' 자동 추가용
      grabbedAt: data.grabbedAt || '', createdAt: serverTimestamp(), createdBy: state.user.email, updatedAt: serverTimestamp(),
    });
    let b = writeBatch(db), n = 0;
    for (const [i, { id, ...pg }] of pages.entries()) {
      b.set(doc(db, 'pogs', ref.id, 'fixtures', id), {
        order: i, ...pg,
        headerName: '', fixtureType: '', hookType: '', hookCount: '',
        otherFixtures: '', memo: '', photos: [],
      });
      if (++n >= 400) { await b.commit(); b = writeBatch(db); n = 0; }
    }
    await b.commit();
    toast(`매대 ${pages.length}개를 가져왔어요` + (splitN ? ` · 칸이 여러 개인 매대 ${splitN}개는 칸마다 나눴어요` : '') + (outN ? ` · 매대 밖 제품 ${outN}개는 뺐어요` : '')
      + (skipped.length ? ` · 빈 줄 ${skipped.length}개(${skipped.map(f => f.mdName).join(', ').slice(0, 40)})는 건너뛰었어요` : ''));
    openPog(ref.id);
    return true;
  } catch (e) {
    if (ref) { try { await deleteDoc(ref); } catch { } } // 반쯤 만들어진 POG는 지움
    if (e.code === 'permission-denied') {
      alert('저장 권한이 없어요 (Missing or insufficient permissions).\n\n' +
        'Firebase 콘솔 → Firestore Database → 규칙 탭에서 firestore.rules 내용이 게시돼 있는지 확인해주세요.\n' +
        '(처음 만들 때 고른 기본 규칙이 남아 있거나, 테스트 모드 기간이 끝나면 이 오류가 나요.)');
    } else toast('가져오기 실패: ' + e.message);
    return false;
  }
}

/* ---------- 고리·집기 수량 엑셀: 페이지마다 넣은 고리타입×갯수, 이외집기×수량을 제품코드와 함께 합계 ---------- */
// 언어 고르기 (사용자: 원하는 언어로도 받기) → 한국어면 예전 그대로, 다른 언어면 이름·매대명·머리글을 그 언어로 + 한국어 이름 열
function exportCountsAsk(pog, fixtures) {
  if (!pog) return;
  const langs = ['한국어', ...new Set(['English', ...glLangs()])];
  const close = modal(h('div', {}, h('h3', {}, '선반/파이프·고리·집기 수량 엑셀'), h('p', { class: 'mut' }, '어떤 언어로 받을까요? 이름은 POG 번역에 넣은 것 → 용어 사전 순서로 찾고, 없으면 한국어 그대로 들어가요.'),
    h('div', { class: 'se-btns' }, ...langs.map(l => h('button', { class: 'btn' + (l === '한국어' ? ' primary' : ''), onclick: () => { close(); exportCounts(pog, fixtures, l); } }, l)))));
}
// 시트 1 '선반·파이프·제작비품' = 사전에서 '제작필요' 체크한 선반/파이프·집기 (+ 사전에 없는 기본 선반·파이프)
// 시트 2 '관리부 비품·집기·고리' = 고리 전부 + 나머지 선반/파이프·집기 (사용자). 엑셀 시트 이름에는 '/'를 못 써서 '·'
async function exportCounts(pog, fixtures, lang = '한국어') {
  if (!pog) return;
  try {
    const X = await loadXLSX();
    const ko = lang === '한국어';
    let trd = {};
    if (!ko) { try { const t = await getDoc(doc(db, 'pogs', pog.id, 'translations', lang)); trd = t.exists() ? t.data() : {}; } catch { } }
    const trOfFx = (fxId, key) => trd.out?.[fxId]?.[key] || trd.fx?.[fxId]?.[key] || '';
    const SP_EN = { '선반': 'Shelf', '파이프': 'Pipe' };
    const glOf = (cat, name) => state.glossary.find(x => x.cat === cat && norm(x.ko) === norm(name));
    const word = (cat, name) => { if (ko) return name; const g = glOf(cat, name), t = g && trOf(g, lang); if (t) return t; if (lang === 'English' && cat === '선반/파이프' && SP_EN[name.trim()]) return SP_EN[name.trim()]; const a = autoTranslate(name, lang, [cat]); return a.missing.length ? name : a.text; };
    const isMake = (kind, name) => { if (kind === '고리') return false; const g = glOf(kind, name); return g ? !!g.make : kind === '선반/파이프' && SP_DEFAULT.some(x => norm(x) === norm(name)); };
    const KIND_EN = { '고리': 'Hook', '집기': 'Fixture', '선반/파이프': 'Shelf/Pipe' }, KORD = { '선반/파이프': 0, '집기': 1, '고리': 2 };
    const pages = composeFx([...fixtures].sort((a, b) => a.order - b.order));
    const CAT = { '고리': '고리타입', '집기': '집기', '선반/파이프': '선반/파이프' }; // 구분 → 사전 분류
    const codeOf = (kind, name) => CODE_CATS.includes(CAT[kind]) ? glOf(CAT[kind], name)?.code || '' : '';
    const sum = new Map();
    pages.forEach((f, i) => {
      if (f.kind === 'free' && !f.info) return;
      const no = i + 2; // 1번은 표지
      const add = (kind, name, qty, trKey) => {
        name = (name || '').trim(); if (!name) return;
        const q = Number(qty) || 0, k = kind + '|' + norm(name);
        const r = sum.get(k) || { kind, code: codeOf(kind, name), name, shown: ko ? name : (trKey && trOfFx(f.id, trKey)) || word(CAT[kind], name), qty: 0, pages: new Map(), make: isMake(kind, name) };
        r.qty += q; r.pages.set(no, (r.pages.get(no) || 0) + q); sum.set(k, r);
      };
      spRows(f).forEach(x => add('선반/파이프', x.name, x.qty, 's_' + x.id));
      add('고리', f.hookType, f.hookCount, 'hookType');
      (f.extras || []).forEach(x => add('집기', x.name, x.qty, 'x_' + x.id));
    });
    if (!sum.size) { toast('입력된 선반/파이프·고리·집기가 없어요'); return; }
    const all = [...sum.values()].sort((a, b) => KORD[a.kind] - KORD[b.kind] || a.name.localeCompare(b.name, 'ko'));
    const pageTxt = r => [...r.pages].map(([p, q]) => ko ? `${p}쪽(${q})` : `p.${p} (${q})`).join(', ');
    const noCodeTxt = r => CODE_CATS.includes(CAT[r.kind]) ? (ko ? '(사전에 코드 없음)' : '-') : '';
    const sheet = (list, withCode) => { // 시트 1(제작비품)은 제품코드 열 없음 (사용자)
      const cut = row => withCode ? row : row.filter((_, i) => i !== 1);
      const head = cut(ko ? ['구분', '제품코드', '이름', '합계 수량', '들어간 페이지 (수량)'] : ['Type', 'Product Code', 'Name', 'Name (Korean)', 'Total Qty', 'Pages (Qty)']);
      const body = list.map(r => cut(ko ? [r.kind, r.code || noCodeTxt(r), r.name, r.qty, pageTxt(r)] : [KIND_EN[r.kind], r.code || noCodeTxt(r), r.shown, r.name, r.qty, pageTxt(r)]));
      const ws = X.utils.aoa_to_sheet([head, ...(body.length ? body : [[ko ? '(없음)' : '(none)']])]);
      ws['!cols'] = cut(ko ? [{ wch: 11 }, { wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 40 }] : [{ wch: 11 }, { wch: 16 }, { wch: 30 }, { wch: 26 }, { wch: 10 }, { wch: 40 }]);
      return ws;
    };
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, sheet(all.filter(r => r.make), false), ko ? '선반·파이프·제작비품' : 'Shelves·Pipes·Custom-made');
    X.utils.book_append_sheet(wb, sheet(all.filter(r => !r.make), true), ko ? '관리부 비품·집기·고리' : 'Admin Supplies·Fixtures·Hooks');
    X.writeFile(wb, `${ko ? '선반고리집기수량' : 'Shelves_Hooks_Fixtures'}_${footStore(pog)}${ko ? '' : '_' + lang}_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`.replace(/[\\/:*?"<>|]/g, ''));
    const untr = ko ? 0 : all.filter(r => r.shown === r.name && /[가-힣]/.test(r.name)).length;
    if (untr) toast(`번역이 없어 한국어로 들어간 이름 ${untr}개`);
    const noCode = all.filter(r => !r.make && !r.code && CODE_CATS.includes(CAT[r.kind])).length;
    toast('엑셀을 저장했어요' + (noCode ? ` · 사전에 제품코드가 없는 것 ${noCode}개` : ''));
  } catch (e) { toast(e.message); }
}
$('#ed-counts').onclick = () => exportCountsAsk(state.currentPog, [...state.fixtures.values()]);
$('#vw-counts').onclick = () => exportCountsAsk(state.viewer.pog, state.viewer.fixtures);
// 초도 계산 (사용자): POG 계산기를 새 탭으로. 같은 Firebase·같은 주소라 로그인이 이어지고, 계산기가 이 POG를 서버에서 직접 읽어 옴 (파일 받기 필요 없음)
const CALC_URL = 'https://karrotinab.github.io/POG-calculator2/';
const openCalc = pogId => window.open(CALC_URL + (pogId ? '?pog=' + encodeURIComponent(pogId) : ''), 'pogcalc');
$('#vw-calc').onclick = () => openCalc(state.viewer.pog?.id);
$('#tile-calc').onclick = () => openCalc(null);
$('#nav-calc').onclick = e => { e.stopPropagation(); openCalc(null); }; // 메뉴 'POG' 아래 맨 끝 (사용자: POG·집기도면·계산기를 묶어서)
$('#vw-nobc').onclick = () => exportNoBarcode(state.viewer.pog, state.viewer.fixtures);

/* ---------- 제품리스트 엑셀: 이 POG의 모든 매대(= 가져올 때 체크한 매대) 제품을 시트 하나에 ---------- */
// 순서: 페이지 → 칸 → 단(위에서부터, 선반·파이프를 같이 셈) → 왼쪽부터. 줄줄이처럼 선반이 없는 매대는 위에서부터
// 매대 자르기(cut) 밖으로 잘려 안 보이는 제품은 뺀 페이지 (붙여넣은 묶음 제품은 자르지 않으니 그대로)
function cutVisible(f) {
  const bcut = (f.blocks || []).filter(b => b.cut);
  if (!okCut(f.cut) && !bcut.length) return f;
  const T = withBlocks(f), c = okCut(f.cut) ? f.cut : null, inR = (o, r) => { const cx = o.x + o.w / 2, cy = o.y + (o.h || 0) / 2; return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1; };
  const rOf = new Map(bcut.map(b => { const bb = blockBox(f, b.id); if (!bb) return [b.id, null]; const W = bb.x1 - bb.x0, H = bb.y1 - bb.y0; return [b.id, { x0: bb.x0 + W * b.cut.l, y0: bb.y0 + H * b.cut.t, x1: bb.x0 + W * b.cut.r, y1: bb.y0 + H * b.cut.b }]; }));
  const keep = new Set(T.items.filter(o => o._b && o._b !== BASE ? (!rOf.get(o._b) || inR(o, rOf.get(o._b))) : (!c || inR(o, c))).map(o => String(o.id)));
  return { ...f, items: (f.items || []).filter(o => keep.has(String(o.id))) };
}
function productRows(f) {
  const props = (f.props || []).filter(p => !p.kind || /선반|파이프/.test(p.kind))
    .map(p => ({ x: +p.x || 0, y: +p.y || 0, w: +p.w || 0, h: +p.h || 18, pipe: p.opt === 'Y' || /파이프/.test(p.kind || '') }));
  const levels = [];
  for (const y of props.map(p => p.y).sort((a, b) => a - b)) if (!levels.length || y - levels[levels.length - 1] > 10) levels.push(y);
  // 선반 위 제품: 제품 밑면 ≈ 선반 윗면 / 걸이 제품: 제품 윗면 ≈ 파이프 아랫면. 진열방식(01 걸이 · 02 진열)이 맞는 쪽을 먼저 봄
  const support = it => {
    const cx = (+it.x || 0) + (+it.w || 0) / 2, m = it.data?.displaymethod;
    let best = null;
    for (const p of props) {
      if (cx < p.x - 2 || cx > p.x + p.w + 2) continue;
      let gap = p.pipe ? (+it.y || 0) - (p.y + p.h) : p.y - ((+it.y || 0) + (+it.h || 0));
      if (gap < -8) continue;
      if ((m === '01' && !p.pipe) || (m === '02' && p.pipe)) gap += 30;
      if (!best || gap < best.gap) best = { p, gap };
    }
    return best && best.gap <= 260 ? best.p : null;
  };
  const rows = (f.items || []).map(it => {
    const s = props.length ? support(it) : null;
    const lv = s ? levels.findIndex(y => s.y - y >= 0 && s.y - y <= 10) + 1 : 0;
    return { it, lv, kind: s ? (s.pipe ? '걸이' : '선반') : '' };
  });
  rows.sort((a, b) => props.length
    ? (a.lv || 999) - (b.lv || 999) || (+a.it.x || 0) - (+b.it.x || 0)
    : (+a.it.y || 0) - (+b.it.y || 0) || (+a.it.x || 0) - (+b.it.x || 0));
  let key = null, n = 0;
  rows.forEach(r => { n = r.lv === key ? n + 1 : 1; key = r.lv; r.order = n; });
  return rows;
}
async function exportProducts(pog, fixtures) {
  if (!pog) return;
  try {
    const X = await loadXLSX();
    const METHOD = { '01': '걸이', '02': '진열', '99': '기타' };
    const grp = g => { // '펜(형태펜)_110_240_130' → 분류 '펜(형태펜)', 사이즈 '110×240×130'
      const p = String(g || '').split('_');
      return p.length >= 4 && p.slice(-3).every(s => /^\d+(\.\d+)?$/.test(s)) ? [p.slice(0, -3).join('_'), p.slice(-3).join('×')] : [g || '', ''];
    };
    const pages = composeFx([...fixtures].sort((a, b) => a.order - b.order));
    const body = [], seenCode = new Map(); // 같은 제품코드가 여러 번 진열돼도 한 줄만 (사용자). 페이지 칸에 나온 페이지를 모두 '3, 7'로
    pages.forEach((pg, i) => {
      const no = i + 2; // 1번은 표지 (PDF 페이지 번호와 같게)
      for (const f of pg._parts || [pg]) { // 붙인 페이지는 매대마다 따로 계산
        if (!(f.items || []).length) continue;
        for (const r of productRows(cutVisible(f))) { // 매대 자르기로 잘라 낸(안 보이는) 제품은 뺌 (사용자)
          const it = r.it, [cat, size] = grp(it.group || it.data?.groupname), cd = code8(String(it.code || it.data?.item || '').trim());
          if (cd && seenCode.has(cd)) { const row = seenCode.get(cd); if (!row._pages.includes(no)) row._pages.push(no); continue; }
          body.push([body.length + 1, no, displayName(f), r.lv ? r.lv + '단' : '', r.order, // 맨 앞 = 순번 (칸·선반/걸이 열은 뺌 · 사용자)
            code8(String(it.code || it.data?.item || '').trim()), it.name || '',
            Number(it.price || it.data?.amtk) || '', METHOD[it.data?.displaymethod] || '', cat, size,
            it.pteam || '']); if (cd) { body.at(-1)._pages = [no]; seenCode.set(cd, body.at(-1)); } // 맨 끝 = 팀 = POG 사이트 '제품추가' 창의 팀구분 (예: 홈&라이프 · 사용자). 아래에서 B열로 옮김
        }
      }
    });
    if (!body.length) { toast('이 POG에 제품이 없어요'); return; }
    const dupN = body.filter(r => (r._pages || []).length > 1).length;
    body.forEach(r => { if ((r._pages || []).length > 1) r[1] = r._pages.join(', '); }); // 여러 페이지에 있는 제품 = 페이지 '3, 7'
    // 바코드 (바코드 등록에서 제품코드로 찾음, 한 제품에 여러 개면 쉼표로) → 제품코드 앞 열 (사용자)
    const codes = [...new Set(body.map(r => r[5]).filter(Boolean))], bcOf = new Map(), siteBc = new Map(); // siteBc = POG 사이트에서 같이 가져온 바코드 (먼저 씀)
    pages.forEach(pg => (pg._parts || [pg]).forEach(f => (f.items || []).forEach(it => { if (it.barcode) siteBc.set(code8(String(it.code || '').trim()), String(it.barcode)); })));
    toast('바코드 찾는 중…');
    try {
      for (let i = 0; i < codes.length; i += 30) { // 한 번에 30개씩 (Firestore 'in' 한도)
        const snap = await getDocs(query(collection(db, 'barcodes'), where('code', 'in', codes.slice(i, i + 30))));
        snap.docs.forEach(d => { const c = String(d.data().code); bcOf.set(c, [...(bcOf.get(c) || []), d.id]); });
      }
    } catch { toast('바코드를 읽지 못해서 바코드 칸은 비워 둘게요'); }
    body.forEach(r => r.splice(5, 0, siteBc.get(r[5]) || (bcOf.get(r[5]) || []).sort().join(', ')));
    body.forEach(r => r.splice(1, 0, r.pop())); // B열 = 팀 (제품 팀구분)
    const noMid = body.filter(r => !r[1]).length, pageN = new Set(body.flatMap(r => r._pages || [r[2]])).size;
    // 열 순서 (사용자): 순번 · 팀구분 · 코드번호 · 제품명 · 판매가 · 분류 · 사이즈 · 바코드 · 페이지 — 단·순서·진열방식·매대명은 뺌
    const ORDER = [0, 1, 7, 8, 9, 11, 12, 6, 2];
    body.forEach((r, i) => { body[i] = ORDER.map(k => r[k]); });
    const head = ['순번', '팀구분', '코드번호', '제품명', '판매가', '분류', '사이즈(W×H×D mm)', '바코드', '페이지'];
    const info = [
      ['매장', `${pog.storeName || ''} (${pog.storeCode || ''})`],
      ['POG', pogTitleOf(pog)],
      ['POG 가져온 날', fmtDate(pog.grabbedAt)],
      ['합계', `페이지 ${pageN}개, 제품 ${body.length}개`],
      [],
    ];
    const ws = X.utils.aoa_to_sheet([...info, head, ...body]);
    ws['!cols'] = [6, 12, 11, 40, 9, 22, 16, 16, 7].map(wch => ({ wch }));
    body.forEach((_, i) => ['C', 'H'].forEach(c => { const k = c + (info.length + 2 + i); if (ws[k]) ws[k].t = 's'; })); // 바코드·제품코드는 글자로 (앞의 0이 안 빠지게)
    ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: info.length, c: 0 }, e: { r: info.length + body.length, c: head.length - 1 } }) };
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, '제품리스트');
    X.writeFile(wb, `제품리스트_${pogTitleOf(pog)}_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`.replace(/[\\/:*?"<>|]/g, ''));
    toast(`엑셀을 저장했어요 · 제품 ${body.length}개` + (dupN ? ` · 여러 페이지에 있는 제품 ${dupN}개는 한 줄로 합쳤어요` : '') + (noMid ? ` · 팀이 빈 제품 ${noMid}개는 POG 사이트에서 ↻ 다시 가져오기를 하면 채워져요` : ''));
  } catch (e) { toast(e.message); }
}
$('#ed-products').onclick = () => { if (state.currentPog?.status !== 'final') { alert('제품리스트 엑셀은 최종 POG 내보내기를 한 뒤에 받을 수 있어요.'); return; } exportProducts(state.currentPog, [...state.fixtures.values()]); };
$('#vw-products').onclick = () => exportProducts(state.viewer.pog, state.viewer.fixtures);
// 관리자용: 이 POG 제품 중 바코드 등록이 안 된 제품코드만 엑셀로 (바코드 업로드 양식과 같은 열: 제품코드 · 바코드 · 제품명)
async function exportNoBarcode(pog, fixtures) {
  if (!pog) return;
  const names = new Map();
  for (const f of fixtures) if (f.kind !== 'free') for (const it of f.items || []) { const c = code8(String(it.code || '').trim()); if (c && !names.has(c)) names.set(c, it.name || ''); }
  if (!names.size) { alert('이 POG에 제품이 없어요.'); return; }
  const b = $('#vw-nobc'), t0 = b.textContent; b.disabled = true; b.textContent = '확인하는 중…';
  try {
    const codes = [...names.keys()], has = new Set();
    for (let i = 0; i < codes.length; i += 30) { // 한 번에 30개씩 (Firestore 'in' 한도)
      const part = codes.slice(i, i + 30);
      const snap = await getDocs(query(collection(db, 'barcodes'), where('code', 'in', part)));
      snap.docs.forEach(d => { const c = String(d.data().code); if (part.includes(c)) has.add(c); });
      b.textContent = `확인하는 중… ${Math.min(codes.length, i + 30)} / ${codes.length}`;
    }
    const miss = codes.filter(c => !has.has(c)).sort();
    if (!miss.length) { alert(`이 POG의 제품 ${codes.length.toLocaleString()}종 모두 바코드가 등록돼 있어요.`); return; }
    const X = await loadXLSX(), ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ...miss.map(c => [c, '', names.get(c)])]);
    miss.forEach((_, i) => { const k = 'A' + (i + 2); if (ws[k]) ws[k].t = 's'; }); // 앞의 0이 안 빠지게 글자로
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 36 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '바코드');
    X.writeFile(wb, `바코드없음_${(pog.storeName || pog.storeCode || 'POG').replace(/[\\/:*?"<>|]/g, '')}_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
    toast(`바코드 없는 제품 ${miss.length.toLocaleString()}종 (전체 ${codes.length.toLocaleString()}종 중). 바코드 칸을 채워서 바코드 등록에 올리면 돼요`);
  } catch (e) { alert('만들지 못했어요: ' + (e.code || e.message)); }
  finally { b.disabled = false; b.textContent = t0; }
}
/* ---------- POG 사이트에서 다시 가져오기 (POG팀이 일부 매대만 고쳤을 때) ----------
   고유번호(mdidx)로 이 POG의 페이지를 찾아 제품·집기 모양만 최신으로 바꾼다.
   매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로. 선반/파이프 칸은 손대지 않았을 때만 새 값으로.
   칸 수가 늘면 페이지를 그 뒤에 추가, 줄면 남는 페이지를 지움(미리보기에서 알려줌). 처음 보는 매대는 맨 뒤에 추가. */
/* '다시 가져오기'를 누르면 두 가지 (사용자):
   대체하기 = 지금 보고 있는 페이지를 새로 읽은 매대(여러 개면 골라서)로 바꿈. 매대명·매대 타입·고리·이외집기·메모 상자·도면 연결은 그대로
   추가하기 = 새로 읽은 매대를 맨 뒤에 페이지로 추가
   (예전 방식: 고유번호로 이 POG의 매대를 찾아 한꺼번에 최신으로 = openRegrabAuto) */
function openRegrab(hintFx) {
  const pog = state.currentPog; if (!pog) return;
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 다시 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const cur = hintFx || state.fixtures.get(state.edActive);
  const canRep = cur && cur.kind !== 'free';
  const close = modal(h('div', { class: 'rg-pick' },
    h('h3', {}, 'POG 사이트에서 다시 가져오기'),
    h('p', { class: 'mut' }, '어떻게 가져올까요?'),
    h('div', { class: 'rg-opts' },
      h('button', { class: 'rg-opt', disabled: !canRep, onclick: () => { close(); grabPaste('replace', cur); } },
        h('b', {}, '↻ 대체하기'), h('span', {}, canRep ? `지금 보고 있는 페이지 '${displayName(cur)}'를 새로 읽은 매대로 바꿔요. 매대명·매대 타입·고리·이외집기·메모 상자는 그대로예요.` : '바꿀 매대 페이지를 먼저 보고 눌러주세요 (표지·추가 페이지는 바꿀 수 없어요).')),
      h('button', { class: 'rg-opt', onclick: () => { close(); grabPaste('add', null); } },
        h('b', {}, '+ 추가하기'), h('span', {}, '새로 읽은 매대를 맨 뒤에 새 페이지로 넣어요.'))),
    h('p', { class: 'mut rg-auto' }, h('a', { href: '#', onclick: e => { e.preventDefault(); close(); openRegrabAuto(hintFx); } }, '고유번호로 여러 매대를 한꺼번에 최신으로 바꾸기 (예전 방식)'))));
}
// 북마클릿 결과 붙여넣기 → 읽은 매대(칸)마다 페이지 후보
function grabPaste(mode, target) {
  const pog = state.currentPog;
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '다음');
  const close = modal(h('div', {},
    h('h3', {}, mode === 'replace' ? `대체하기 · '${displayName(target)}'` : '매대 추가하기'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '다음'를 누르세요.")),
    apiBox(ta), ta, h('p', { class: 'mut' }, '매대 밖에 빼둔 제품은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = () => {
    let data;
    try { data = JSON.parse(ta.value.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return; }
    if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) { toast('POG 데이터가 아니에요'); return; }
    autoBarcodes(data);
    const cands = [];
    data.fixtures.forEach((f, i) => {
      if (!(f.items || []).length && !(f.props || []).length && !(f.panels || []).length) return;
      cands.push(...pagesFromGrab(f, i).pages.filter(p => (p.items || []).length));
    });
    if (!cands.length) { toast('제품이 있는 매대가 없어요'); return; }
    const warn = data.storeCode && pog.storeCode && String(data.storeCode) !== String(pog.storeCode)
      ? `매장이 달라요. 붙여넣은 데이터: ${data.storeName} (${data.storeCode}) / 이 POG: ${pog.storeName} (${pog.storeCode})` : '';
    close(); grabChoose(mode, target, cands, warn);
  };
}
const candName = p => p.mdName + (p.bayCount > 1 ? ` (${p.bayNo}/${p.bayCount})` : '');
// 후보 고르기: 대체하기는 하나, 추가하기는 여러 개 (체크)
function grabChoose(mode, target, cands, warn) {
  const pog = state.currentPog, rep = mode === 'replace';
  const exist = new Set(sortedFx().filter(x => x.kind !== 'free').map(x => x.mdidx + '|' + (x.bayNo || 1)));
  let pick = rep ? 0 : null;
  const sel = new Set(rep ? [] : cands.map((_, i) => i));
  const go = h('button', { class: 'btn primary' }, rep ? '이 매대로 바꾸기' : '');
  const paint = () => {
    rows.forEach((r, i) => r.classList.toggle('on', rep ? pick === i : sel.has(i)));
    if (!rep) { go.textContent = `${sel.size}장 맨 뒤에 추가하기`; go.disabled = !sel.size; }
  };
  const rows = cands.map((p, i) => {
    const r = h('label', { class: 'rg-cand' },
      h('input', { type: rep ? 'radio' : 'checkbox', name: 'rgc', checked: rep ? i === 0 : true, onchange: e => { if (rep) pick = i; else e.target.checked ? sel.add(i) : sel.delete(i); paint(); } }),
      h('div', { class: 'rg-th' }, buildCanvas(p, 96, 72, null, { lazy: true })),
      h('div', {}, h('b', {}, candName(p)), h('div', { class: 'mut' }, `제품 ${p.items.length}개 · ${catName(p.teamName)}` + (!rep && exist.has(p.mdidx + '|' + p.bayNo) ? ' · 이미 이 POG에 있는 매대예요' : ''))));
    return r;
  });
  const close = modal(h('div', {},
    h('h3', {}, rep ? `'${displayName(target)}'를 어느 매대로 바꿀까요?` : '추가할 매대를 고르세요'),
    warn ? h('p', { class: 'err' }, warn) : null,
    rep ? h('p', { class: 'mut' }, `지금 제품 ${(target.items || []).length}개 → 고른 매대의 제품으로 바뀌어요. 매대 나누기 묶음·옮긴 위치·크기는 처음 상태로 돌아가요. Ctrl+Z로 되돌릴 수 있어요.`) : null,
    h('div', { class: 'rg-list' }, ...rows),
    h('div', { class: 'modal-act' }, go)), { wide: true });
  paint();
  go.onclick = async () => {
    go.disabled = true;
    try {
      if (rep) await replaceWithGrab(pog, target, cands[pick]);
      else await addGrabPages(pog, cands.filter((_, i) => sel.has(i)));
      close();
    } catch (e) { toast('가져오기 실패: ' + (e.code || e.message)); go.disabled = false; }
  };
}
async function replaceWithGrab(pog, o, pg) {
  await flushWrites();
  const patch = {
    mdidx: pg.mdidx, mdName: pg.mdName, teamName: pg.teamName, bayNo: pg.bayNo, bayCount: pg.bayCount,
    items: pg.items, props: pg.props, panels: pg.panels, board: pg.board || null, src: pg.src || null, outsideItems: [],
    itemCount: pg.itemCount, shelfCount: pg.shelfCount, pipeCount: pg.pipeCount,
    itemZ: {}, blocks: [], base: null, frame: null, cut: null,
  };
  if (JSON.stringify(spRows(o)) === JSON.stringify(autoSp(o.shelfCount, o.pipeCount)) || !spRows(o).length) { patch.shelfPipe = pg.shelfPipe; patch.sp = pg.sp; }
  track(pog.id, o.id, Object.keys(patch), undoGroup());
  await updateDoc(doc(db, 'pogs', pog.id, 'fixtures', o.id), { ...patch, regrabbedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me() });
  const t = catName(pg.teamName); if (t && !(pog.teams || []).includes(t)) updateDoc(doc(db, 'pogs', pog.id), { teams: arrayUnion(t) }).catch(() => { });
  toast(`'${displayName(o)}' 페이지를 '${candName(pg)}' 매대로 바꿨어요`);
}
async function addGrabPages(pog, pages) {
  await flushWrites();
  const all = sortedFx(), ids = new Set(all.map(x => x.id)), g = undoGroup();
  const freeId = id => { let v = id; while (ids.has(v)) v = `${id}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`; ids.add(v); return v; };
  let end = Math.max(0, ...all.map(x => x.order)), first = null;
  const b = writeBatch(db);
  for (const { id, ...rest } of pages) {
    const nid = freeId(id); first = first || nid;
    track(pog.id, nid, 'new', g);
    b.set(doc(db, 'pogs', pog.id, 'fixtures', nid), { order: ++end, ...rest, headerName: '', fixtureType: '', hookType: '', hookCount: '', otherFixtures: '', memo: '', photos: [], notes: [], createdAt: serverTimestamp(), createdBy: me() });
  }
  await b.commit();
  const teams = [...new Set(pages.map(p => catName(p.teamName)).filter(t => t && !(pog.teams || []).includes(t)))];
  await updateDoc(doc(db, 'pogs', pog.id), { fixtureCount: all.length + pages.length, updatedAt: serverTimestamp(), ...(teams.length ? { teams: arrayUnion(...teams) } : {}) });
  toast(`매대 페이지 ${pages.length}장을 맨 뒤에 추가했어요`);
  setTimeout(() => { state.pageEls.get(first)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setEdActive(first); }, 400);
}
function openRegrabAuto(hintFx) {
  const pog = state.currentPog; if (!pog) return;
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 다시 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const ta = h('textarea', { class: 'import-ta', placeholder: '여기에 붙여넣기 (Ctrl+V)' });
  const go = h('button', { class: 'btn primary' }, '미리보기');
  const close = modal(h('div', {},
    h('h3', {}, 'POG 사이트에서 다시 가져오기'),
    h('p', { class: 'mut' }, '이미 입력한 매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로 두고, 제품과 집기만 최신으로 바꿔요.'),
    h('ol', { class: 'steps' },
      h('li', {}, "POG 사이트 매대 목록에서 가져올 매대를 체크하고 '고유번호복사'를 누르세요."),
      h('li', {}, "아래 '🔢 고유번호로 불러오기' 칸에 붙여넣고 아이디·비밀번호·key를 넣은 뒤 '불러오기'를 누르세요."),
      h('li', {}, "불러온 내용이 그 아래 칸에 들어가면 '미리보기'를 누르세요.")),
    apiBox(ta), ta, h('p', { class: 'mut' }, '매대 밖에 빼둔 제품은 가져오지 않아요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = () => {
    let data;
    try { data = JSON.parse(ta.value.trim()); } catch { toast('붙여넣은 내용이 올바르지 않아요'); return; }
    if (!data || data.source !== 'pog.artbox.kr' || !Array.isArray(data.fixtures) || !data.fixtures.length) { toast('POG 데이터가 아니에요'); return; }
    autoBarcodes(data);
    close(); showRegrabPreview(pog, planRegrab(pog, data));
  };
}
const countDiff = (a, b) => { const m = new Map(); b.forEach(x => m.set(x, (m.get(x) || 0) + 1)); let n = 0; a.forEach(x => { const c = m.get(x) || 0; if (c) m.set(x, c - 1); else n++; }); return n; };
function planRegrab(pog, data) {
  const all = sortedFx();
  const plan = { rows: [], updates: [], creates: [], deletes: [], adds: [], warn: '' };
  if (data.storeCode && pog.storeCode && String(data.storeCode) !== String(pog.storeCode))
    plan.warn = `매장이 달라요. 붙여넣은 데이터: ${data.storeName} (${data.storeCode}) / 이 POG: ${pog.storeName} (${pog.storeCode})`;
  data.fixtures.forEach((f, i) => {
    if (!(f.items || []).length && !(f.props || []).length && !(f.panels || []).length) return; // 빈 줄
    const { pages } = pagesFromGrab(f, i);
    const old = all.filter(x => x.kind !== 'free' && x.mdidx === String(f.mdidx)).sort((a, b) => (a.bayNo || 1) - (b.bayNo || 1));
    if (!old.length) { plan.adds.push(...pages); plan.rows.push({ name: f.mdName, text: `새 매대 · 페이지 ${pages.length}장을 맨 뒤에 추가` }); return; }
    const oc = old.flatMap(x => (x.items || []).map(it => it.code)), nc = pages.flatMap(p => p.items.map(it => it.code));
    const add = countDiff(nc, oc), del = countDiff(oc, nc);
    let text = `제품 ${oc.length} → ${nc.length}` + (add || del ? ` (추가 ${add} · 빠짐 ${del})` : ' (같은 제품, 위치만 새로)');
    if (old.length !== pages.length) text += ` · 칸 ${old.length} → ${pages.length}`;
    plan.rows.push({ name: f.mdName, text });
    pages.forEach((pg, k) => old[k] ? plan.updates.push({ o: old[k], pg }) : plan.creates.push({ after: old[old.length - 1], pg }));
    old.slice(pages.length).forEach(o => plan.deletes.push(o));
  });
  return plan;
}
function showRegrabPreview(pog, plan) {
  const nothing = !plan.updates.length && !plan.creates.length && !plan.adds.length && !plan.deletes.length;
  const go = h('button', { class: 'btn primary', disabled: nothing }, '적용하기');
  const close = modal(h('div', {},
    h('h3', {}, '다시 가져오기 미리보기'),
    plan.warn ? h('p', { class: 'err' }, plan.warn) : null,
    h('ul', { class: 'imp-sum' }, ...plan.rows.map(r => h('li', {}, h('b', {}, r.name), ` · ${r.text}`))),
    plan.deletes.length ? h('p', { class: 'err' }, `칸이 줄어서 페이지 ${plan.deletes.length}장(${plan.deletes.map(displayName).join(', ')})을 지워요. 그 페이지의 입력 내용·메모도 함께 지워져요.`) : null,
    h('p', { class: 'mut' }, '매대명·매대 타입·고리·이외집기·메모·사진·메모 상자는 그대로예요. 메모 상자 위치가 새 제품과 안 맞으면 옮겨주세요.'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '적용 중…';
    try { await applyRegrab(pog, plan); close(); }
    catch (e) { toast('다시 가져오기 실패: ' + e.message); go.disabled = false; go.textContent = '적용하기'; }
  };
}
async function applyRegrab(pog, plan) {
  await flushWrites(); clearUndo();
  const all = sortedFx(), ids = new Set(all.map(x => x.id));
  const freeId = id => { let v = id; while (ids.has(v)) v = `${id}_${Date.now().toString(36)}`; ids.add(v); return v; };
  const blank = { headerName: '', fixtureType: '', hookType: '', hookCount: '', otherFixtures: '', memo: '', photos: [], notes: [] };
  let b = writeBatch(db), n = 0;
  const flush = async () => { if (n) { await b.commit(); b = writeBatch(db); n = 0; } };
  const put = async (fn) => { fn(); if (++n >= 400) await flush(); };
  for (const { o, pg } of plan.updates) {
    const keep = new Set(pg.items.map(it => String(it.id)));
    const patch = {
      items: pg.items, props: pg.props, panels: pg.panels, board: pg.board || null, src: pg.src || null, outsideItems: [],
      mdName: pg.mdName, teamName: pg.teamName, bayNo: pg.bayNo, bayCount: pg.bayCount,
      itemCount: pg.itemCount, shelfCount: pg.shelfCount, pipeCount: pg.pipeCount,
      itemZ: Object.fromEntries(Object.entries(o.itemZ || {}).filter(([k]) => keep.has(k))),
      regrabbedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: me(),
    };
    // 선반/파이프: 손대지 않았을 때만 새 수로
    if (JSON.stringify(spRows(o)) === JSON.stringify(autoSp(o.shelfCount, o.pipeCount)) || !spRows(o).length) { patch.shelfPipe = pg.shelfPipe; patch.sp = pg.sp; }
    await put(() => b.update(doc(db, 'pogs', pog.id, 'fixtures', o.id), patch));
  }
  // 칸이 늘어난 매대: 그 매대 마지막 페이지 바로 뒤에 끼워 넣기
  const lastOrder = new Map();
  for (const { after, pg } of plan.creates) {
    const prev = lastOrder.get(after.id) ?? after.order;
    const next = all.find(x => x.order > prev && x.id !== after.id);
    const order = next ? (prev + next.order) / 2 : prev + 1;
    lastOrder.set(after.id, order);
    const { id, ...rest } = pg;
    await put(() => b.set(doc(db, 'pogs', pog.id, 'fixtures', freeId(id)), { order, ...rest, ...blank }));
  }
  let end = Math.max(0, ...all.map(x => x.order));
  for (const pg of plan.adds) {
    const { id, ...rest } = pg;
    await put(() => b.set(doc(db, 'pogs', pog.id, 'fixtures', freeId(id)), { order: ++end, ...rest, ...blank }));
  }
  for (const o of plan.deletes) {
    for (const ph of [...(o.photos || []), ...(o.notes || []).filter(x => x.path && !x.shared)]) { try { await deleteObject(sRef(st, ph.path)); } catch { } }
    await put(() => b.delete(doc(db, 'pogs', pog.id, 'fixtures', o.id)));
  }
  await flush();
  const total = plan.updates.length + plan.creates.length + plan.adds.length;
  await updateDoc(doc(db, 'pogs', pog.id), { fixtureCount: all.length + plan.creates.length + plan.adds.length - plan.deletes.length, updatedAt: serverTimestamp() });
  toast(`페이지 ${total}장을 최신으로 바꿨어요` + (plan.deletes.length ? ` · ${plan.deletes.length}장 삭제` : ''));
}
$('#ed-regrab').onclick = () => openRegrab(null);
/* 다른 POG에서 메모 가져오기 (사용자, Korea-Store-Prep와 같음: 신규 매장 POG에 예전 매장 POG의 메모·첨부 사진을 매대명으로 짝지어 복사).
   짝 = 같은 제품코드가 겹치는 정도(70%) + 매대명 비슷한 정도(30%). 메모는 같은 자리에, 지금 메모에 더해서. 사진 파일은 두 POG가 같이 씀(shared). Ctrl+Z로 되돌림 */
const pogTitleOf = p => `${p.branchName || p.storeName || '(이름 없음)'}${p.storeCode ? ' · ' + p.storeCode : ''}`;
$('#ed-copynotes').onclick = () => { if (state.currentPog) openCopyNotes(state.currentPog); };
function openCopyNotes(pog) {
  if (!state.edEditable) { toast(pog.status === 'final' ? '최종 POG예요. 잠금 해제한 뒤 가져올 수 있어요' : '편집 권한이 없어요'); return; }
  const others = state.pogs.filter(p => p.id !== pog.id).sort((a, b) => pogTitleOf(a).localeCompare(pogTitleOf(b), 'ko'));
  if (!others.length) { alert('가져올 다른 POG가 없어요.'); return; }
  const sel = h('select', { class: 'se-input' }, h('option', { value: '' }, '원본 POG 고르기'), ...others.map(p => h('option', { value: p.id }, `${pogTitleOf(p)}${p.status === 'final' ? ' (최종)' : ''}`)));
  const body = h('div', { class: 'pdl-list' }), info = h('p', { class: 'mut' }), go = h('button', { class: 'btn primary', disabled: true }, '가져오기');
  let rows = [], src = [];
  const codes = f => new Set((f.items || []).map(it => code8(String(it.code || '').trim())).filter(Boolean));
  const names = f => nameWords([f.headerName, f.mdName].filter(Boolean).join(' '));
  sel.onchange = async () => {
    body.replaceChildren(); go.disabled = true; if (!sel.value) return;
    info.textContent = '원본 POG 읽는 중…';
    try { src = (await getDocs(collection(db, 'pogs', sel.value, 'fixtures'))).docs.map(d => ({ id: d.id, ...d.data() })).filter(f => (f.notes || []).length); }
    catch (e) { info.textContent = '읽지 못했어요: ' + (e.code || e.message); return; }
    if (!src.length) { info.textContent = '이 POG에는 메모가 있는 페이지가 없어요.'; return; }
    const tgt = [...state.edComposed.values()].filter(f => f.kind !== 'free');
    // 점수: 제품코드 겹침 + 매대명
    const score = (a, b) => { const A = codes(a), B = codes(b); let n = 0; A.forEach(c => { if (B.has(c)) n++; }); const ov = A.size && B.size ? n / Math.min(A.size, B.size) : 0; return ov * 0.7 + wordSim(names(a), names(b)) * 0.3; };
    const all = tgt.flatMap(t => src.map(sf => ({ t, sf, s: score(t, sf) }))).sort((a, b) => b.s - a.s), usedT = new Set(), usedS = new Set(), pick = new Map();
    for (const c of all) { if (c.s < 0.3 || usedT.has(c.t.id) || usedS.has(c.sf.id)) continue; usedT.add(c.t.id); usedS.add(c.sf.id); pick.set(c.t.id, c); }
    rows = tgt.map(t => {
      const best = pick.get(t.id), cb = h('input', { type: 'checkbox', checked: !!best });
      const ss = h('select', { class: 'nb-sel' }, h('option', { value: '' }, '— 가져오지 않음 —'), ...src.map(sf => h('option', { value: sf.id }, `${displayName(sf)} · 메모 ${sf.notes.length}개`)));
      ss.value = best ? best.sf.id : ''; ss.onchange = () => { cb.checked = !!ss.value; };
      return { t, cb, ss, el: h('label', { class: 'pdl-row pdl-guess' + (best ? '' : ' none') }, cb, h('span', { class: 'pdl-name' }, displayName(t)), h('span', { class: 'pdl-ref' }, '← '), ss, h('span', { class: 'pdl-score' }, best ? `${Math.round(Math.min(1, best.s) * 100)}%` : '')) };
    });
    body.replaceChildren(...rows.map(r => r.el));
    info.textContent = `이 POG 페이지 ${tgt.length}장 중 ${pick.size}장에 원본 메모 페이지를 짝지었어요 (같은 제품이 겹치는 정도 + 매대명). 틀린 짝은 오른쪽에서 바꾸거나 체크를 빼세요.`;
    go.disabled = false;
  };
  go.onclick = async () => {
    const todo = rows.filter(r => r.cb.checked && r.ss.value).map(r => ({ t: r.t, sf: src.find(x => x.id === r.ss.value) })).filter(x => x.sf);
    if (!todo.length) { toast('가져올 페이지를 골라 주세요'); return; }
    go.disabled = true;
    try {
      const ug = undoGroup(), shareSrc = new Map(); let n = 0;
      for (const { t, sf } of todo) {
        const fx = state.fixtures.get(t.id); if (!fx) continue;
        const add = sf.notes.map(nn => ({ ...structuredClone(nn), id: uid(), ...(nn.t === 'img' ? { shared: true } : {}) }));
        const notes = [...(fx.notes || []), ...add];
        saveFx(pog.id, fx.id, 'notes', notes, ug); fx.notes = notes; n += add.length;
        if (sf.notes.some(nn => nn.t === 'img' && !nn.shared)) shareSrc.set(sf.id, sf.notes.map(nn => nn.t === 'img' ? { ...nn, shared: true } : nn));
        const blk = state.pageEls.get(fx.id); if (blk) { blk._notes = structuredClone(notes); renderNotes(blk); }
      }
      // 원본 POG의 사진 메모도 '같이 씀' 표시 (원본에서 지워도 이쪽 사진 파일이 남게)
      for (const [id, notes] of shareSrc) updateDoc(doc(db, 'pogs', sel.value, 'fixtures', id), { notes }).catch(() => { });
      close(); toast(`메모 ${n}개를 ${todo.length}장에 가져왔어요 · Ctrl+Z로 되돌릴 수 있어요`);
    } catch (e) { alert('가져오지 못했어요: ' + (e.code || e.message)); go.disabled = false; }
  };
  const close = modal(h('div', { class: 'pdl' }, h('h3', {}, '📋 다른 POG에서 메모 가져오기'),
    h('p', { class: 'se-help' }, '다른 매장 POG의 메모 상자·글상자·화살표·첨부 사진을, 같은 매대로 보이는 이 POG 페이지의 같은 자리에 복사해요. 지금 있는 메모는 그대로 두고 더해요.'),
    sel, info, body, h('div', { class: 'modal-act' }, h('span', { class: 'grow' }), go)), { wide: true });
}


/* ---------- 2.2 POG 번역 ----------
   AI 번역 없음: 용어 사전에서 찾아 자동으로 채우고(통째 → 낱말 단위), 못 찾은 것만 사람이 입력.
   저장: pogs/{id}/translations/{언어}
     fx:  { fxId: { 항목: 사람이 고친 번역 } }   (__labels = 페이지 고정 문구, __pog = 표지·매장명)
     out: '온라인 POG에 반영'을 누른 순간의 최종 번역 (사전 자동 + 사람이 고친 것). 바이어는 사전을 못 읽으므로 이걸로 보여줌 */
const LABELS_KO = { type: '매대 타입', hook: '고리타입/갯수', sp: '선반/파이프여부', other: '이외집기(8코드포함)', mgr: 'POG 담당자', team: 'POG 팀' };
const LABELS_EN = { type: 'Fixture Type', hook: 'Hook Type / Qty', sp: 'Shelf / Pipe', other: 'Other Fixtures (incl. 8-code)', mgr: 'POG Manager', team: 'POG Team' };
const trOf = (g, lang) => lang === 'English' ? (g.en || '') : (g.tr?.[lang] || '');
const hasKo = t => /[가-힣]/.test(t || '');
function findWord(ko, lang, cats) {
  const n = norm(ko); if (!n) return '';
  const pool = state.glossary.filter(g => norm(g.ko) === n && trOf(g, lang));
  if (!pool.length) return '';
  const rank = g => { const i = (cats || []).indexOf(g.cat); return i < 0 ? 99 : i; };
  pool.sort((a, b) => rank(a) - rank(b));
  return trOf(pool[0], lang);
}
// 사전으로 번역: 통째로 있으면 그것, 없으면 '/'·','·줄바꿈 등으로 나눠 낱말마다 (띄어쓰기는 긴 것부터 맞춰봄)
function autoTranslate(text, lang, cats) {
  const t = (text || '').trim();
  if (!t || !hasKo(t)) return { text: t, missing: [] };
  const whole = findWord(t, lang, cats); if (whole) return { text: whole, missing: [] };
  const missing = [];
  const word = w => {
    if (!hasKo(w)) return w;
    const f = findWord(w, lang, cats); if (f) return f;
    const m = w.match(/^(.*[가-힣])(\d+\S*)$/); // '선반3' → '선반' + '3'
    if (m) { const f2 = findWord(m[1], lang, cats); if (f2) return `${f2} ${m[2]}`; }
    missing.push(w); return w;
  };
  const out = t.split(/(\s*[\/,·+&()\[\]×xX\n]\s*)/).map((seg, i) => {
    if (i % 2 || !hasKo(seg)) return seg;
    const s2 = seg.trim(), hit = findWord(s2, lang, cats);
    if (hit) return seg.replace(s2, hit);
    const ws = s2.split(/\s+/), res = [];
    for (let a = 0; a < ws.length;) {
      let b = ws.length, got = '';
      for (; b > a + 1; b--) { got = findWord(ws.slice(a, b).join(' '), lang, cats); if (got) break; }
      if (!got) { b = a + 1; got = word(ws[a]); }
      res.push(got); a = b;
    }
    return seg.replace(s2, res.join(' '));
  }).join('');
  return { text: out, missing: [...new Set(missing)] };
}
// 비슷한 단어 (사전에 넣기 전에 확인용): 같음 / 포함 / 두 글자씩 겹치는 정도
function similarWords(ko) {
  const n = norm(ko), bi = x => { const a = []; for (let i = 0; i < x.length - 1; i++) a.push(x.slice(i, i + 2)); return a; }, A = bi(n);
  return state.glossary.map(g => {
    const m = norm(g.ko); let sc = 0;
    if (!m) return { g, sc };
    if (m === n) sc = 1;
    else if (m.length >= 2 && n.length >= 2 && (m.includes(n) || n.includes(m))) sc = 0.8;
    else { const B = bi(m), inter = A.filter(x => B.includes(x)).length; sc = A.length + B.length ? 2 * inter / (A.length + B.length) : 0; }
    return { g, sc };
  }).filter(x => x.sc >= 0.4).sort((a, b) => b.sc - a.sc).slice(0, 6);
}
// 페이지 하나에서 번역할 항목들. dict = 사전 분류에서 고르는 칸(그 분류에 없는 값이면 '직접 입력'), addCat = 사전에 넣을 때 기본 분류
function trFields(fx) {
  const notes = (fx.notes || []).filter(n => n.t === 'text' && (n.text || '').trim())
    .map((n, i) => ({ key: 'n_' + n.id, label: `글상자 ${i + 1}`, ko: n.text, addCat: '카테고리' }));
  const info = [
    { key: 'fixtureType', label: LABELS_KO.type, ko: fx.fixtureType, cats: ['매대타입'], dict: '매대타입' },
    { key: 'hookType', label: '고리타입', ko: fx.hookType, cats: ['고리타입'], dict: '고리타입' },
    ...spRows(fx).filter(x => (x.name || '').trim()).map((x, i) => ({ key: 's_' + x.id, label: `선반/파이프 ${i + 1}`, ko: x.name, cats: ['선반/파이프', '집기'], dict: '선반/파이프', qty: x.qty })),
    ...(fx.extras || []).filter(x => (x.name || '').trim()).map((x, i) => ({ key: 'x_' + x.id, label: `이외집기 ${i + 1}`, ko: x.name, cats: ['집기'], dict: '집기', qty: x.qty })),
    { key: 'otherFixtures', label: LABELS_KO.other + ' (메모)', ko: fx.otherFixtures, cats: ['집기'], addCat: '집기' },
  ];
  if (fx.kind === 'free') return [{ key: 'cat', label: '카테고리(팀명)', ko: catName(fx.teamName), cats: ['팀명'], dict: '팀명' }, { key: 'headerName', label: '제목', ko: fx.headerName, addCat: '카테고리' }, ...(fx.info ? info : []), ...notes].filter(r => (r.ko || '').trim());
  return [
    { key: 'cat', label: '카테고리(팀명)', ko: catName(fx.teamName), cats: ['팀명'], dict: '팀명' },
    { key: 'headerName', label: '매대명', ko: fx.headerName || origName(fx), cats: ['카테고리'], addCat: '카테고리',
      dw: fx.headerName && fx.drawingRef?.ko ? fx.drawingRef : null,
      hint: !fx.headerName ? 'POG 원본 이름이에요 (매대명을 아직 안 넣음)' : fx.drawingRef ? '도면 매대와 연결됨 · 영문은 도면 번역에서 가져와요' : '' },
    { key: 'fixtureType', label: LABELS_KO.type, ko: fx.fixtureType, cats: ['매대타입'], dict: '매대타입' },
    { key: 'hookType', label: '고리타입', ko: fx.hookType, cats: ['고리타입'], dict: '고리타입' },
    ...spRows(fx).filter(x => (x.name || '').trim()).map((x, i) => ({ key: 's_' + x.id, label: `선반/파이프 ${i + 1}`, ko: x.name, cats: ['선반/파이프', '집기'], dict: '선반/파이프', qty: x.qty })),
    ...(fx.extras || []).filter(x => (x.name || '').trim()).map((x, i) => ({ key: 'x_' + x.id, label: `이외집기 ${i + 1}`, ko: x.name, cats: ['집기'], dict: '집기', qty: x.qty })),
    { key: 'otherFixtures', label: LABELS_KO.other + ' (메모)', ko: fx.otherFixtures, cats: ['집기'], addCat: '집기' },
    ...notes,
  ].filter(r => (r.ko || '').trim());
}
function trState(r, saved, lang) {
  let a = autoTranslate(r.ko, lang, r.cats);
  if (r.dw) { // 도면에서 고른 매대명: 도면 번역 + 그 뒤에 POG팀이 붙인 글자(예: ' 1')
    const en = dwEnglish(r.dw, lang), suffix = (r.ko || '').startsWith(r.dw.ko) ? r.ko.slice(r.dw.ko.length) : null;
    if (en && suffix !== null) a = { text: en + suffix, missing: [] };
    else if (!en) a = { ...a, missing: a.missing.length ? a.missing : [], dwMissing: true };
  }
  const custom = r.dict ? !state.glossary.some(g => g.cat === r.dict && norm(g.ko) === norm(r.ko)) : !!r.custom;
  const need = !saved && (a.missing.length > 0 || custom); // 빨간 ! : 사전에 없는 말이 있거나 직접 입력한 값인데, 아직 번역을 안 넣음
  if (a.dwMissing && !saved) return { a, custom: false, need: true, value: a.missing.length ? '' : a.text, status: 'missing', dwMissing: true };
  return { a, custom, need, value: saved || (a.missing.length ? '' : a.text), status: saved ? 'saved' : a.missing.length ? 'missing' : 'auto' };
}

// 번역 값(o: { key: 글 })으로 매대 글자를 바꾼 사본
function applyTr(fx, o) {
  if (!o) return fx;
  return { ...fx, ...Object.fromEntries(['headerName', 'fixtureType', 'hookType', 'shelfPipe', 'otherFixtures'].filter(k => o[k]).map(k => [k, o[k]])),
    _cat: o.cat || undefined, notes: (fx.notes || []).map(n => o['n_' + n.id] ? { ...n, text: o['n_' + n.id] } : n),
    extras: (fx.extras || []).map(x => o['x_' + x.id] ? { ...x, name: o['x_' + x.id] } : x),
    sp: spRows(fx).map(x => o['s_' + x.id] ? { ...x, name: o['s_' + x.id] } : x) };
}
const tr = { pog: null, fixtures: [], lang: 'English', doc: {}, unsubs: [], dirty: false, active: '__cover', blocks: new Map() };
$('#tr-search').addEventListener('input', renderTrList);
function renderTrList() {
  const list = $('#tr-list'); if (!list) return;
  const q = $('#tr-search').value.trim().toLowerCase();
  list.innerHTML = '';
  const rows = state.pogs.filter(p => p.status === 'final' && (!q || [p.storeName, p.branchName, p.storeCode, p.manager].join(' ').toLowerCase().includes(q)));
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, '최종 POG가 없어요.'));
  appendOpenGroups(list, rows, pogStore, p => pogListItem(p, tr.pog?.id === p.id, () => openTr(p.id)), q);
}
function closeTr() {
  tr.unsubs.forEach(u => u()); tr.unsubs = []; tr.unsubDoc?.(); tr.unsubDw?.(); tr.unsubDoc = tr.unsubDw = null; tr.dwKey = null; tr.pog = null; tr.fixtures = []; tr.doc = {}; tr.active = '__cover'; tr.blocks = new Map();
  trThumbs?.clear(); $('#tr-pages')?.replaceChildren(); $('#tr-side')?.replaceChildren();
  $('#tr-body')?.classList.add('hidden'); $('#tr-empty')?.classList.remove('hidden');
  $('#v-pog-trans .split')?.classList.remove('list-off');
}
function trLangs() { return ['English', ...glLangs()]; }
function openTr(id) {
  closeTr();
  tr.pog = { id };
  $('#tr-empty').classList.add('hidden'); $('#tr-body').classList.remove('hidden');
  $('#v-pog-trans .split').classList.add('list-off');
  $('#tr-pages').replaceChildren(h('div', { class: 'mut pad' }, '불러오는 중…'));
  renderTrList();
  tr.unsubs.push(onSnapshot(doc(db, 'pogs', id), d => { if (!d.exists()) { closeTr(); return; } tr.pog = { id: d.id, ...d.data() }; subTrDw(); renderTr(); }));
  tr.unsubs.push(onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => { tr.fixtures = s.docs.map(d => ({ id: d.id, ...d.data() })); renderTr(); }));
  subTrDoc();
}
// 이 POG 매장의 도면 번역 (POG 문서가 늦게 오거나 매장이 바뀌면 다시 구독)
function subTrDw(force) {
  const st = storeForPog(tr.pog), key = st ? st.id + '|' + tr.lang : '';
  if (!force && key === tr.dwKey) return;
  tr.unsubDw?.(); tr.unsubDw = null; tr.dwKey = key; tr.dwTr = {};
  if (st) tr.unsubDw = onSnapshot(doc(db, 'drawings', st.id, 'translations', tr.lang), d => { tr.dwTr = d.exists() ? d.data() : {}; renderTr(); }, () => { });
}
function subTrDoc() {
  tr.unsubDoc?.();
  subTrDw(true);
  const id = tr.pog.id, lang = tr.lang;
  tr.unsubDoc = onSnapshot(doc(db, 'pogs', id, 'translations', lang), d => {
    if (tr.lang !== lang) return;
    const data = d.exists() ? d.data() : {};
    // 저장 대기 중인 내 입력은 지키기
    tr.doc = { ...data, fx: { ...(data.fx || {}) } };
    for (const [k, v] of Object.entries(tr.local || {})) if (pendingKey(k)) { const [, , , f, key] = k.split('|'); (tr.doc.fx[f] ||= {})[key] = v; }
    renderTr();
  });
}
$('#tr-lang').addEventListener('change', e => { tr.lang = e.target.value; tr.doc = {}; subTrDoc(); renderTr(); });
$('#tr-only').addEventListener('change', () => renderTrSide(true));
$('#tr-view').onclick = () => { const id = tr.pog?.id; if (!id) return; state.viewer.wantLang = tr.lang; go('pog-online'); openViewer(id); };
function saveTr(fxId, key, v) {
  const pogId = tr.pog.id, lang = tr.lang, k = `tr|${pogId}|${lang}|${fxId}|${key}`;
  logEdit(['pogs', pogId], k, { fx: fxId.startsWith('__') ? '__cover' : fxId, area: 'trans', lang, field: key }, tr.doc.fx?.[fxId]?.[key], () => tr.local?.[k]);
  ((tr.doc.fx ||= {})[fxId] ||= {})[key] = v;
  (tr.local ||= {})[k] = v;
  queueWrite(k, () => setDoc(doc(db, 'pogs', pogId, 'translations', lang), { lang, fx: { [fxId]: { [key]: v } }, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true }));
}
// 한 POG의 번역 줄 전체 (고정 문구 → 표지 → 페이지들)
function trSections() {
  const pog = tr.pog, lang = tr.lang, fxs = composeFx(tr.fixtures);
  const sections = [];
  const labelDefault = k => lang === 'English' ? LABELS_EN[k] : '';
  sections.push({ id: '__labels', title: '페이지 고정 문구', sub: '모든 페이지에 똑같이 들어가는 글자',
    rows: Object.keys(LABELS_KO).map(k => ({ key: k, label: LABELS_KO[k], ko: LABELS_KO[k], fixed: labelDefault(k) })) });
  const pr = [];
  if (hasKo(coverTitle(pog))) pr.push({ key: 'cover', label: '표지 매장명', ko: coverTitle(pog), addCat: '카테고리' });
  if (hasKo(footStore(pog))) pr.push({ key: 'store', label: '페이지 아래 매장명', ko: footStore(pog), addCat: '카테고리' });
  if (pr.length) sections.push({ id: '__pog', title: '표지·매장명', rows: pr });
  fxs.forEach((fx, i) => sections.push({ id: fx.id, no: i + 2, title: displayName(fx), sub: fx.kind === 'free' ? '추가 페이지' : catName(fx.teamName), rows: trFields(fx), fx }));
  return sections;
}
function rowState(sec, r) {
  const saved = tr.doc.fx?.[sec.id]?.[r.key] || '';
  if (r.fixed !== undefined) { // 고정 문구: 영어는 기본값이 있음
    return { a: { text: r.fixed, missing: r.fixed ? [] : [r.ko] }, custom: false, need: !saved && !r.fixed, value: saved || r.fixed, status: saved ? 'saved' : r.fixed ? 'auto' : 'missing' };
  }
  return trState(r, saved, tr.lang);
}
// 화면: 왼쪽 썸네일 · 가운데 번역된 페이지 그림(보기 전용) · 오른쪽 지금 페이지의 번역 칸
function renderTr(force) {
  const pog = tr.pog, wrap = $('#tr-pages');
  if (!wrap || !pog?.status) return;
  const langs = trLangs(), lsel = $('#tr-lang');
  if (!langs.includes(tr.lang)) tr.lang = 'English';
  lsel.replaceChildren(...langs.map(l => h('option', { value: l }, l))); lsel.value = tr.lang;
  $('#tr-title').textContent = `${footStore(pog)} · 최종 ${fmtDate(pog.finalizedAt)}`;
  $('#tr-pub').textContent = tr.doc.publishedAt ? `반영: ${fmtTime(tr.doc.publishedAt)}` : '아직 반영 안 함';
  // 항목마다 지금 번역(직접 입력 > 사전 자동)과 ! 개수
  const secs = trSections(), vals = new Map(), needBy = new Map();
  let needN = 0;
  for (const sec of secs) {
    const o = {}; let n = 0;
    for (const r of sec.rows) { const st = rowState(sec, r); if (st.need) n++; const v = st.value || st.a.text; if (v) o[r.key] = v; }
    vals.set(sec.id, o); needBy.set(sec.id, n); needN += n;
  }
  tr.secs = secs; tr.needBy = needBy;
  const nb = $('#tr-need'); nb.textContent = needN ? `확인 필요 ${needN}` : '모두 번역됨'; nb.className = 'badge tr-need ' + (needN ? 'warn' : 'final');
  // 페이지 그림: 바뀐 페이지만 다시 그림
  const L = { ...LABELS_KO, ...(vals.get('__labels') || {}) };
  const pogV = { ...pog, coverTitle: vals.get('__pog')?.cover || coverTitle(pog), branchName: vals.get('__pog')?.store || footStore(pog) };
  wrap.querySelector(':scope > .pad')?.remove();
  const want = [], keep = new Map();
  const put = (id, sig, make) => {
    let c = tr.blocks.get(id);
    if (!c || c.sig !== sig) { c = { sig, el: make() }; c.el.addEventListener('pointerdown', () => setTrActive(id)); }
    keep.set(id, c); want.push(c.el);
  };
  put('__cover', JSON.stringify([L, pogV.coverTitle, pogV.branchName, pog.manager]), () => { const el = buildCover(pogV, { editable: false, L }); syncCover(el, pogV); return el; });
  const fxSecs = secs.filter(x => x.fx);
  for (const sec of fxSecs) {
    const fxT = applyTr(sec.fx, vals.get(sec.id));
    put(sec.id, JSON.stringify([itemSig(sec.fx), vals.get(sec.id), L, pogV.branchName, pog.manager, sec.fx.notes, sec.fx.extras, sec.fx.itemZ]),
      () => { const el = buildPage(fxT, pogV, { editable: false, L }); syncPage(el, fxT, pogV); return el; });
  }
  tr.blocks.forEach((c, id) => { if (!keep.has(id)) c.el.remove(); });
  tr.blocks = keep;
  want.forEach((el, i) => { if (wrap.children[i] !== el) wrap.insertBefore(el, wrap.children[i] || null); });
  const entries = slideEntries(keep.get('__cover').el, pogV, fxSecs.map(x => applyTr(x.fx, vals.get(x.id))), fx => keep.get(fx.id)?.el)
    .map(e => ({ ...e, need: e.id === '__cover' ? (needBy.get('__labels') || 0) + (needBy.get('__pog') || 0) : needBy.get(e.id) }));
  trThumbs.sync(entries);
  renderTrSide(force);
}
function setTrActive(id) {
  if (tr.active === id) return;
  tr.active = id; trThumbs.setActive(id); renderTrSide(true);
}
// 오른쪽 패널: 지금 페이지의 번역 칸 (표지면 페이지 고정 문구·표지·매장명)
function renderTrSide(force) {
  const box = $('#tr-side'); if (!box || !tr.secs) return;
  const a = document.activeElement;
  if (!force && box.contains(a) && a.tagName === 'INPUT') { tr.dirty = true; return; } // 입력 중이면 그대로
  tr.dirty = false;
  const id = tr.active || '__cover';
  const secs = id === '__cover' ? tr.secs.filter(x => x.id === '__labels' || x.id === '__pog') : tr.secs.filter(x => x.id === id);
  const only = $('#tr-only').checked, ed = canEdit('pog-trans'), canGl = canEdit('glossary');
  const nodes = [];
  const sec0 = tr.secs.find(x => x.id === id);
  nodes.push(h('div', { class: 'se-head' }, h('b', {}, id === '__cover' ? '표지 · 페이지 고정 문구' : sec0?.title || ''), h('span', { class: 'mut' }, `${tr.lang}로 번역 · 페이지를 누르면 그 페이지 칸이 나와요`)));
  // 다음 확인 필요 페이지로
  const order = ['__cover', ...tr.secs.filter(x => x.fx).map(x => x.id)];
  const needOf = k => k === '__cover' ? (tr.needBy.get('__labels') || 0) + (tr.needBy.get('__pog') || 0) : (tr.needBy.get(k) || 0);
  const nextNeed = [...order.slice(order.indexOf(id) + 1), ...order.slice(0, order.indexOf(id))].find(k => needOf(k));
  if (nextNeed) nodes.push(h('button', { class: 'btn small se-next', onclick: () => { setTrActive(nextNeed); (nextNeed === '__cover' ? tr.blocks.get('__cover') : tr.blocks.get(nextNeed))?.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
    `다음 확인 필요 페이지로 → (${needOf(nextNeed)}개)`));
  let shown = 0;
  for (const sec of secs) {
    const rows = [];
    for (const r of sec.rows) {
      const st = rowState(sec, r);
      if (only && !st.need) continue;
      const inp = h('input', { class: 'tr-in' + (st.need ? ' need' : ''), placeholder: st.a.missing.length ? st.a.text : '', disabled: !ed });
      inp.value = st.value;
      inp.addEventListener('input', () => { saveTr(sec.id, r.key, inp.value.trim()); renderTr(); }); // 페이지 그림이 바로 바뀜
      if (canGl && r.fixed === undefined) inp.addEventListener('change', () => { // 사전에 없던 값을 번역했으면 사전에도 넣을지 물어봄
        const v = inp.value.trim();
        if (v && (st.custom || st.a.missing.length)) askGlossary(sec, r, v);
      });
      const why = st.dwMissing ? '도면 번역에서 이 매대를 아직 번역하지 않았어요 (1. 도면 → 도면 번역하기)' : st.a.missing.length ? `사전에 없는 말: ${st.a.missing.join(', ')}` : st.custom ? '기존 선택지가 아니라 직접 입력한 값이에요. 번역을 확인해주세요' : '';
      rows.push(h('div', { class: 'tr-row' + (st.need ? ' need' : '') + (!st.need && why ? ' done' : '') },
        h('div', { class: 'tr-top' }, h('span', { class: 'tr-l' }, r.label),
          st.need ? h('span', { class: 'tr-bang', title: why }, '!') : st.status === 'saved' ? h('span', { class: 'tr-ok', title: '직접 저장한 번역' }, '✓') : h('span', { class: 'tr-auto', title: '사전에서 자동' }, '사전')),
        h('div', { class: 'tr-ko' }, r.ko + (r.qty ? ` × ${r.qty}` : ''), r.hint ? h('div', { class: 'tr-hint' }, r.hint) : null),
        inp, why ? h('div', { class: 'tr-why' }, why) : null,
        (st.need && ed && st.custom && !st.a.missing.length) || (canGl && r.fixed === undefined && (st.custom || st.a.missing.length)) ? h('div', { class: 'se-btns' },
          st.need && ed && st.custom && !st.a.missing.length ? h('button', { class: 'btn small ghost', onclick: () => { saveTr(sec.id, r.key, st.a.text); renderTr(true); } }, '이대로 확인') : null,
          canGl && r.fixed === undefined && (st.custom || st.a.missing.length) ? h('button', { class: 'btn small ghost', onclick: () => askGlossary(sec, r, inp.value.trim()) }, '사전에 추가') : null) : null));
    }
    if (!rows.length) continue;
    shown += rows.length;
    nodes.push(h('section', { class: 'se-sec' }, secs.length > 1 ? h('h4', {}, sec.title) : null, ...rows));
  }
  if (!shown) nodes.push(h('p', { class: 'se-help' }, only ? '이 페이지엔 확인이 필요한 칸이 없어요.' : '이 페이지엔 번역할 글자가 없어요.'));
  if (!ed) nodes.push(h('p', { class: 'se-help' }, '보기 전용이에요. 번역은 글로벌사업부만 고칠 수 있어요.'));
  box.replaceChildren(...nodes);
}
$('#tr-side').addEventListener('focusout', () => setTimeout(() => { if (tr.dirty) renderTrSide(); }, 60));

// 사전에 추가: 넣기 전에 비슷한 단어를 보여줘서 이미 있는 말을 또 만들지 않게
// 번역을 한글과 같은 자리끼리 맞춤: '미니가방/토트백' + 'Mini Bags/Tote Bags' → 미니가방=Mini Bags (사용자: 사전 창에서 다 다시 써야 했음)
function glAlign(ko, val, words) {
  const sp = s => String(s || '').split(/\s*(?:\/|,|·|\n|×|\(|\))\s*/).map(x => x.trim()).filter(Boolean);
  const K = sp(ko), V = sp(val), map = {};
  if (K.length === V.length) K.forEach((k, i) => {
    map[norm(k)] = V[i];
    const kw = k.split(/\s+/), vw = V[i].split(/\s+/);
    if (kw.length > 1 && kw.length === vw.length) kw.forEach((w, j) => { map[norm(w)] ||= vw[j]; });
  });
  return words.map(w => map[norm(w)] || '');
}
// 사전에 저장 (같은 분류에 같은 한국어가 있으면 그 언어 번역만 채움)
async function glSaveEntries(list, lang) {
  let n = 0;
  for (const { ko, cat, v } of list) {
    if (!v) continue;
    const ex = state.glossary.find(g => g.cat === cat && norm(g.ko) === norm(ko));
    if (ex) {
      if (lang === 'English') await updateDoc(doc(db, 'glossary', ex.id), { en: v, updatedAt: serverTimestamp(), updatedBy: me() });
      else await updateDoc(doc(db, 'glossary', ex.id), new FieldPath('tr', lang), v, 'updatedAt', serverTimestamp(), 'updatedBy', me());
      glLog(ex, 'edit', [{ f: lang === 'English' ? 'en' : 'tr.' + lang, from: trOf(ex, lang), to: v }]);
    } else {
      const data = { cat, ko, en: lang === 'English' ? v : '', createdAt: serverTimestamp(), createdBy: me() };
      if (lang !== 'English') data.tr = { [lang]: v };
      const ref = await addDoc(collection(db, 'glossary'), data);
      glLog({ id: ref.id, cat, ko }, 'add', [{ f: lang === 'English' ? 'en' : 'tr.' + lang, from: '', to: v }]);
    }
    n++;
  }
  return n;
}
// 도면 번역: 직접 넣은 번역 중 사전에 없는 말 (같은 말은 한 번만)
function dwGlossaryEntries(states) {
  const out = new Map();
  for (const [g, s0] of states) {
    if (!s0.a.missing.length || !(s0.m.text || s0.same)) continue;
    const val = s0.m.text || s0.prev, guess = s0.a.missing.length === 1 && norm(s0.a.missing[0]) === norm(g.ko) ? [val] : glAlign(g.ko, val, s0.a.missing);
    s0.a.missing.forEach((w, i) => { const k = norm(w), cur = out.get(k); if (!cur) out.set(k, { ko: w.trim(), v: guess[i], from: g.ko, val }); else if (!cur.v && guess[i]) cur.v = guess[i]; });
  }
  return [...out.values()];
}
function dwGlossaryBatch(states) {
  const list = dwGlossaryEntries(states), lang = dw.lang; if (!list.length) return;
  const rows = list.map(en => {
    const chk = h('input', { type: 'checkbox', checked: true });
    const inp = h('input', { class: 'tr-in', placeholder: `${lang} 번역` }); inp.value = en.v || '';
    const cat = h('select', { class: 'nb-sel' }, ...CATS.map(c => h('option', { value: c }, c))); cat.value = '카테고리';
    const sim = similarWords(en.ko).map(({ g }) => trOf(g, lang)).find(Boolean);
    if (!inp.value && sim) inp.value = sim;
    Object.assign(en, { chk, inp, cat });
    return h('div', { class: 'ag-top', style: 'margin:6px 0' }, chk, h('b', { style: 'min-width:90px' }, en.ko), cat, inp,
      h('span', { class: 'mut', style: 'font-size:11px' }, `← ${en.from} = ${en.val}`));
  });
  const add = h('button', { class: 'btn primary' }, '고른 것 사전에 넣기');
  const close = modal(h('div', {}, h('h3', {}, `사전에 없는 말 ${list.length}개`),
    h('p', { class: 'mut' }, '넣은 번역에서 낱말마다 번역을 찾아 미리 채웠어요. 틀린 것만 고치고, 넣지 않을 것은 체크를 빼세요.'),
    ...rows, h('div', { class: 'modal-act' }, h('button', { class: 'btn', onclick: () => close() }, '닫기'), add)), { wide: true });
  add.onclick = async () => {
    add.disabled = true;
    try { const n = await glSaveEntries(list.filter(e => e.chk.checked).map(e => ({ ko: e.ko, cat: e.cat.value, v: e.inp.value.trim() })), lang); toast(n ? `사전에 ${n}개 저장했어요` : '저장할 번역이 없어요'); close(); renderDw(); }
    catch (e) { toast('저장 실패: ' + e.message); add.disabled = false; }
  };
}
function askGlossary(sec, r, value, opts = {}) {
  const lang = opts.lang || tr.lang, st = opts.st || rowState(sec, r);
  const use = opts.onUse || (v => saveTr(sec.id, r.key, v)), after = opts.after || (() => renderTr(true));
  const entries = r.dict || !st.a.missing.length || (st.a.missing.length === 1 && norm(st.a.missing[0]) === norm(r.ko))
    ? [{ ko: r.ko.trim(), cat: r.dict || r.addCat || '카테고리', val: value }]
    : (g => st.a.missing.map((w, i) => ({ ko: w, cat: r.addCat || '카테고리', val: g[i] })))(glAlign(r.ko, value, st.a.missing));
  const blocks = entries.map(en => {
    const inp = h('input', { class: 'tr-in', placeholder: `${lang} 번역` }); inp.value = en.val || '';
    const cat = h('select', { class: 'nb-sel' }, ...CATS.map(c => h('option', { value: c }, c))); cat.value = en.cat;
    const sims = similarWords(en.ko);
    en.inp = inp; en.sel = cat;
    return h('div', { class: 'ag-entry' },
      h('div', { class: 'ag-top' }, h('b', {}, en.ko), cat, inp),
      sims.length ? h('div', { class: 'ag-sim' }, h('div', { class: 'mut' }, '비슷한 단어가 이미 있어요. 같은 뜻이면 그 번역을 쓰세요:'),
        ...sims.map(({ g }) => h('div', { class: 'ag-s' }, h('span', {}, `[${catLabel(g.cat)}] ${g.ko} → ${trOf(g, lang) || '(번역 없음)'}`),
          trOf(g, lang) ? h('button', { class: 'btn small ghost', onclick: () => { inp.value = trOf(g, lang); } }, '이 번역 쓰기') : null)))
        : h('div', { class: 'ag-sim mut' }, '비슷한 단어 없음'));
  });
  const add = h('button', { class: 'btn primary' }, '사전에 추가');
  const skip = h('button', { class: 'btn' }, entries.length === 1 ? '번역에만 쓰기 (사전엔 안 넣음)' : '사전에 안 넣기');
  const close = modal(h('div', {},
    h('h3', {}, '용어 사전에도 저장할까요?'),
    h('p', { class: 'mut' }, `'${r.label}' 칸의 ${entries.length === 1 ? '값' : '사전에 없는 말'}이에요. 사전에 넣어두면 다음부터 자동으로 번역돼요.`),
    ...blocks, h('div', { class: 'modal-act' }, skip, add)), { wide: true });
  const single = entries.length === 1 && entries[0].ko === r.ko.trim();
  skip.onclick = () => { if (single && entries[0].inp.value.trim()) use(entries[0].inp.value.trim()); close(); after(); };
  add.onclick = async () => {
    add.disabled = true;
    try {
      const n = await glSaveEntries(entries.map(en => ({ ko: en.ko, cat: en.sel.value, v: en.inp.value.trim() })), lang);
      if (single && entries[0].inp.value.trim()) use(entries[0].inp.value.trim());
      toast(n ? `사전에 ${n}개 저장했어요` : '저장할 번역이 없어요');
      close();
    } catch (e) { toast('저장 실패: ' + e.message); add.disabled = false; }
  };
}
// 온라인 POG에 반영: 지금 보이는 최종 번역(사전 자동 + 직접 고친 것)을 out에 고정 저장
$('#tr-publish').onclick = async () => {
  if (!tr.pog) return;
  let need = 0; const out = {};
  for (const sec of trSections()) for (const r of sec.rows) {
    const st = rowState(sec, r); if (st.need) need++;
    const v = st.value || st.a.text; if (v) (out[sec.id] ||= {})[r.key] = v;
  }
  if (need && !confirm(`확인 필요한 칸이 ${need}개 남아 있어요. 그래도 지금 상태로 온라인 POG에 반영할까요?`)) return;
  try {
    // out은 통째로 바꿈 (지난번 반영에만 있던 항목이 남지 않게). fx(직접 고친 번역)는 그대로
    await setDoc(doc(db, 'pogs', tr.pog.id, 'translations', tr.lang), { lang: tr.lang, out, publishedAt: serverTimestamp(), publishedBy: me() }, { mergeFields: ['lang', 'out', 'publishedAt', 'publishedBy'] });
    toast(`${tr.lang} 번역을 온라인 POG에 반영했어요`);
  } catch (e) { toast('반영 실패: ' + e.message); }
};

/* ---------- 매장 등록 (글사부) ----------
   stores/{id}: code(매장코드 = POG 사이트 매장코드), partner, branch, openDate. 도면은 drawings/{같은 id} */
const storeName = st => st ? `${st.partner || ''} ${st.branch || ''}`.trim() : '';
const storeForPog = pog => pog && (state.stores.find(x => x.id === pog.storeId) || state.stores.find(x => String(x.code).trim() === String(pog.storeCode || '').trim()));
// 도면 문서에 매장 정보 (바이어는 매장 목록을 못 읽어서 이름도 같이 둠)
const dwStoreInfo = st => ({ storeCode: st?.code || '', storeName: storeName(st), partner: st?.partner || '', branch: st?.branch || '', storePrefix: codePrefix(st?.code) });
// 제품 찾기 매장 이름: '업체 (매장명)' (사용자)
const partnerBranch = (partner, branch) => partner && branch ? `${partner} (${branch})` : partner || branch || '';
// 예전 문서에 storePrefix가 없으면 채움 (쓸 권한이 있는 사람 화면에서 한 번씩)
let prefixTimer = null;
function fillPrefixes() {
  clearTimeout(prefixTimer);
  prefixTimer = setTimeout(() => {
    if (canEdit('pog-make')) for (const p of state.pogs) if (p.storeCode && p.storePrefix !== codePrefix(p.storeCode)) updateDoc(doc(db, 'pogs', p.id), { storePrefix: codePrefix(p.storeCode) }).catch(() => { });
    if (canEdit('drawing')) for (const d of state.dwMap.values()) {
      const st = state.stores.find(x => x.id === d.id); if (!st) continue;
      const info = dwStoreInfo(st);
      if (d.storePrefix !== info.storePrefix || d.storeName !== info.storeName || d.storeCode !== info.storeCode || d.partner !== info.partner || d.branch !== info.branch) setDoc(doc(db, 'drawings', d.id), info, { merge: true }).catch(() => { });
    }
  }, 1500);
}
// 매장 삭제: 이 매장의 POG(매장코드가 같거나 이어진 것)·도면을 모두 지움. '매장 삭제하겠습니다'를 똑같이 써야 지워짐
const STORE_DEL_WORD = '매장 삭제하겠습니다';
function deleteStoreAll(st) {
  const pogs = state.pogs.filter(p => p.storeId === st.id || (st.code && String(p.storeCode || '').trim() === String(st.code).trim()));
  const d = state.dwMap.get(st.id);
  const inp = h('input', { class: 'del-confirm', placeholder: STORE_DEL_WORD, autocomplete: 'off' });
  const go_ = h('button', { class: 'btn danger', disabled: true }, '모두 삭제');
  inp.addEventListener('input', () => { go_.disabled = inp.value.trim() !== STORE_DEL_WORD; });
  const close = modal(h('div', { class: 'del-box' },
    h('h3', {}, `'${storeName(st)}' (${st.code}) 매장 삭제`),
    h('p', {}, '아래가 모두 함께 지워지고 되돌릴 수 없어요.'),
    h('ul', { class: 'steps' },
      h('li', {}, '매장 정보'),
      h('li', {}, pogs.length ? `POG ${pogs.length}개 (모든 페이지·번역·메모 사진): ${pogs.map(p => `${p.storeName || p.storeCode || ''}${p.status === 'final' ? ' (최종)' : ' (작성 중)'}`).join(', ')}` : 'POG 없음'),
      h('li', {}, d?.latestNo ? `도면 (ver.${d.latestNo}까지 모든 버전·번역·파일)` : '도면 없음')),
    h('p', {}, '지우려면 아래 칸에 ', h('b', {}, STORE_DEL_WORD), '를 똑같이 써주세요.'),
    inp, h('div', { class: 'modal-act' }, go_)));
  inp.focus();
  go_.onclick = async () => {
    if (inp.value.trim() !== STORE_DEL_WORD) return;
    go_.disabled = true; inp.disabled = true;
    try {
      for (const [i, p] of pogs.entries()) { go_.textContent = `POG 지우는 중… (${i + 1}/${pogs.length})`; if (state.currentPog?.id === p.id) closePog(); await deletePogAll(p.id); }
      if (d) { go_.textContent = '도면 지우는 중…'; if (dw.id === st.id) closeDw(); await deleteDrawingAll(st.id); }
      await deleteDoc(doc(db, 'stores', st.id));
      close(); toast(`매장을 삭제했어요 · POG ${pogs.length}개${d ? ' · 도면' : ''}도 함께 지웠어요`);
    } catch (e) { alert('지우다가 멈췄어요: ' + (e.code || e.message) + '\n다시 누르면 남은 것을 이어서 지워요.'); go_.textContent = '모두 삭제'; go_.disabled = false; inp.disabled = false; }
  };
}
/* ---------- 매장 오픈 스케줄 = 간트 차트 (사용자) ----------
   매장마다 부서 줄(글사부·VMD·인테리어·POG·관리부, 줄마다 담당자 이름) × 날짜. 업무 막대는 끌어서 옮기기·양 끝으로 기간, 빈 칸을 끌면 새 업무.
   schedules/{storeId}/schedTasks/{id} = { name, dept, start, end, order, deleted? } · schedLines/{dept} = { name }
   기본 업무 8개(d1~d8)는 문서가 없으면 화면에만 있음 (고치면 그때 저장, 지우면 deleted: true). '오픈'은 날짜가 없으면 매장 오픈 예상일
   글로벌사업부·관리자는 모두, VMD·인테리어·POG팀은 자기 부서 줄만 (규칙도 같음) */
const SC_DEPTS = [['global', '글사부'], ['vmd', 'VMD'], ['interior', '인테리어'], ['pog', 'POG'], ['mgmt', '관리부']];
const SC_DEPT_NAME = Object.fromEntries(SC_DEPTS);
const SC_DEFAULT = [['d1', '레이아웃 작업', 'interior'], ['d2', '품목도면 작업', 'vmd'], ['d3', 'POG 작업', 'pog'], ['d4', '패킹', 'mgmt'], ['d5', '출고', 'mgmt'], ['d9', '주문 넣기', 'global'], ['d6', '출항', 'global'], ['d8', '오픈', 'global']]; // '배송중'(d7)은 뺌 (사용자)
const SC_COLOR = { global: '#f7931e', vmd: '#3d8bd9', interior: '#8a63c9', pog: '#2f9e5a', mgmt: '#7a7a7a' };
// 막대 글자 폭 어림 (12px 글씨: 한글 12, 그 밖 7)
const scTextW = t => [...String(t || '')].reduce((w, c) => w + (/[\u3131-\uD7A3]/.test(c) ? 12 : /\s/.test(c) ? 4 : 7), 0);
const SC_NO_WHO = ['pog', 'mgmt']; // 담당자 칸 없는 줄 (사용자: POG·관리부)
const SC_DW = 24; // 하루 폭 (px)
const sc = { tasks: new Map(), lines: new Map(), loaded: false };
let scFilter = 'next';
let scPartner = localStorage.getItem('scPartner') || '';
// 매장이 오픈했는지: 매장 등록에서 고른 값(opened true/false)이 먼저, 안 골랐으면 오픈 예상일이 지났는지 (사용자)
const stOpened = st => typeof st.opened === 'boolean' ? st.opened : (dayNum(st.openDate) != null && dayNum(st.openDate) < todayNum());
const dayNum = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; };
const dayStr = n => new Date(n * 864e5).toISOString().slice(0, 10);
const todayNum = () => { const t = new Date(); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5; };
const scAll = () => ['admin', 'global', 'editor'].includes(state.level);
const scCan = dept => scAll() || (['vmd', 'interior', 'pog'].includes(state.level) && state.level === dept);
function scDday(n, st) {
  if (st && stOpened(st) && (n == null || n > todayNum())) return { t: '오픈 완료', c: 'past' }; // 매장 등록에서 '오픈 완료'로 고른 매장
  if (n == null) return { t: '오픈일 미정', c: 'none' };
  const d = n - todayNum();
  if (d === 0) return { t: 'D-DAY', c: 'today' };
  if (d < 0) return { t: `오픈 +${-d}`, c: 'past' };
  return { t: `D-${d}`, c: d <= 14 ? 'sc-soon' : d <= 45 ? 'sc-near' : '' };
}
function subSchedule() {
  if (!canSee('schedule')) return;
  unsubs.push(onSnapshot(collectionGroup(db, 'schedTasks'), s => {
    sc.tasks = new Map();
    s.docs.forEach(d => { const sid = d.ref.path.split('/')[1]; if (!sc.tasks.has(sid)) sc.tasks.set(sid, new Map()); sc.tasks.get(sid).set(d.id, { id: d.id, ...d.data() }); });
    sc.loaded = true; renderSchedule();
  }, e => toast('오픈 스케줄을 읽지 못했어요: ' + e.code)));
  unsubs.push(onSnapshot(collectionGroup(db, 'schedLines'), s => {
    sc.lines = new Map();
    s.docs.forEach(d => { const sid = d.ref.path.split('/')[1]; if (!sc.lines.has(sid)) sc.lines.set(sid, {}); sc.lines.get(sid)[d.id] = d.data().name || ''; });
    renderSchedule();
  }, () => { }));
}
// 이 매장의 업무 (기본 업무 + 저장된 것, 지운 것 빼고)
function scTasksOf(st) {
  const saved = sc.tasks.get(st.id) || new Map(), out = [];
  SC_DEFAULT.forEach(([id, name, dept], i) => { if (!saved.has(id)) out.push({ id, name, dept, start: id === 'd8' ? st.openDate || '' : '', end: id === 'd8' ? st.openDate || '' : '', order: i, virtual: true }); });
  for (const t of saved.values()) if (!t.deleted && t.id !== 'd7') out.push(t); // 예전 기본 업무 '이동/배송중'(d7)은 안 보임 (사용자)
  return out.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}
async function scSave(st, t, patch) {
  const v = { name: t.name, dept: t.dept, start: t.start || '', end: t.end || '', order: t.order ?? Date.now(), ...patch, updatedAt: serverTimestamp(), updatedBy: me() };
  if (v.start && v.end && v.end < v.start) [v.start, v.end] = [v.end, v.start];
  try { await setDoc(doc(db, 'schedules', st.id, 'schedTasks', t.id), v); }
  catch (e) { toast('저장하지 못했어요: ' + (e.code || e.message)); }
}
async function scDelete(st, t) {
  try {
    if (/^d\d$/.test(t.id)) await setDoc(doc(db, 'schedules', st.id, 'schedTasks', t.id), { dept: t.dept, deleted: true, updatedAt: serverTimestamp(), updatedBy: me() });
    else await deleteDoc(doc(db, 'schedules', st.id, 'schedTasks', t.id));
    toast(`'${t.name}' 업무를 지웠어요`);
  } catch (e) { toast('지우지 못했어요: ' + (e.code || e.message)); }
}
// 업무 고치기·추가 창
function scEdit(st, t) {
  const isNew = !t.id, depts = SC_DEPTS.filter(([k]) => scCan(k) || k === t.dept);
  const name = h('input', { value: t.name || '', placeholder: '업무 이름 (예: 레이아웃 작업)' });
  const dept = h('select', { disabled: !scAll() }, ...depts.map(([k, n]) => h('option', { value: k, selected: k === t.dept }, n)));
  const start = h('input', { type: 'date', value: t.start || '' }), end = h('input', { type: 'date', value: t.end || '' });
  // 시작~끝 며칠인지 (사용자). 시작·끝 날 모두 셈
  const days = h('div', { class: 'sc-ed-days' });
  const showDays = () => { const s1 = dayNum(start.value), e1 = dayNum(end.value || start.value); days.textContent = s1 == null || e1 == null ? '' : e1 < s1 ? '끝 날짜가 시작보다 앞이에요' : `기간 ${e1 - s1 + 1}일`; days.classList.toggle('bad', s1 != null && e1 != null && e1 < s1); };
  start.addEventListener('input', showDays); end.addEventListener('input', showDays); showDays();
  const ok = h('button', { class: 'btn primary' }, isNew ? '추가' : '저장');
  const del = isNew ? null : h('button', { class: 'btn ghost danger' }, '이 업무 지우기');
  const close = modal(h('div', { class: 'sc-edit' },
    h('h3', {}, `${storeName(st)} · ${isNew ? '업무 추가' : '업무 고치기'}`),
    h('label', {}, '업무', name), h('label', {}, '담당 부서', dept),
    h('div', { class: 'sc-ed-dates' }, h('label', {}, '시작', start), h('label', {}, '끝', end)),
    days,
    h('p', { class: 'mut' }, '하루짜리 업무는 시작·끝을 같은 날로. 날짜를 비우면 왼쪽에 \'날짜 미정\'으로 보여요.'),
    h('div', { class: 'modal-act' }, del, ok)));
  name.focus();
  ok.onclick = async () => {
    const n = name.value.trim(); if (!n) { name.focus(); return; }
    let s1 = start.value, e1 = end.value || start.value; if (!s1 && e1) s1 = e1;
    close();
    await scSave(st, isNew ? { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), order: 100 + Date.now() / 1e13 } : t, { name: n, dept: dept.value, start: s1, end: e1 });
  };
  name.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
  if (del) del.onclick = async () => { if (!confirm(`'${t.name}' 업무를 지울까요?`)) return; close(); await scDelete(st, t); };
}
function scRange(stores) {
  const today = todayNum(); let a = today - 7, b = today + 60;
  for (const st of stores) {
    const o = dayNum(st.openDate); if (o != null) { a = Math.min(a, o - 75); b = Math.max(b, o + 10); }
    for (const t of scTasksOf(st)) { const s1 = dayNum(t.start), e1 = dayNum(t.end); if (s1 != null) a = Math.min(a, s1 - 3); if (e1 != null) b = Math.max(b, e1 + 7); }
  }
  // 달 첫날부터 시작
  const d = new Date(a * 864e5); a = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 864e5;
  return [a, Math.min(b, a + 730)];
}
function renderSchedule() {
  const body = $('#sc-body'); if (!body) return;
  if (state.view !== 'schedule' && body.childElementCount) { sc.dirty = true; return; } // 안 보일 땐 다시 안 그림
  if (sc.drag) { sc.dirty = true; return; }
  sc.dirty = false;
  const keepX = $('#sc-body .gt-scroll')?.scrollLeft, keepY = $('#sc-body .gt-scroll')?.scrollTop;
  const today = todayNum();
  // 오픈이 급한 순 (사용자): 기준 = 차트의 '오픈' 막대 날짜(옮겼으면 그 날짜, 아니면 오픈 예상일). 오픈한 매장은 최근 오픈 먼저, 날짜 없는 매장은 맨 뒤
  const rows = state.stores.map(st => { const o = scTasksOf(st).find(t => t.id === 'd8'); return { st, n: dayNum(o?.start || st.openDate), done: stOpened(st) }; });
  // 업체별로 보기 (사용자): 고르기 목록 = 매장 등록의 파트너 이름
  const psel = $('#sc-partner'), pname = st => String(st.partner || '').trim() || '(업체 이름 없음)';
  if (psel) {
    const names = [...new Set(state.stores.map(pname))].sort((x, y) => x.localeCompare(y));
    if (scPartner && !names.includes(scPartner)) scPartner = '';
    const want = names.map(n => n + ':' + state.stores.filter(st => pname(st) === n).length).join('|');
    if (psel.dataset.k !== want) { psel.replaceChildren(h('option', { value: '' }, '모든 업체'), ...names.map(n => h('option', { value: n }, n + ' (' + state.stores.filter(st => pname(st) === n).length + ')'))); psel.dataset.k = want; }
    psel.value = scPartner; psel.classList.toggle('on', !!scPartner);
  }
  const pick = rows.filter(r => (scFilter === 'all' || (scFilter === 'past') === r.done) && (!scPartner || pname(r.st) === scPartner));
  pick.sort((a, b) => a.done - b.done || (a.n == null) - (b.n == null) || (a.done ? (b.n ?? 0) - (a.n ?? 0) : a.n - b.n) || String(a.st.code).localeCompare(String(b.st.code)));
  $('#sc-count').textContent = `${pick.length}개 매장`;
  body.innerHTML = '';
  if (!pick.length) { body.append(h('p', { class: 'mut pad' }, scPartner ? `'${scPartner}' 업체에 해당하는 매장이 없어요.` : scFilter === 'past' ? '아직 오픈한 매장이 없어요.' : "오픈 예정인 매장이 없어요. '매장 등록'에서 먼저 넣어 주세요.")); return; }
  const [a, b] = scRange(pick.map(r => r.st)), days = b - a + 1, W = days * SC_DW;
  const scroll = h('div', { class: 'gt-scroll' });
  // 머리: 달 / 날짜·요일
  const months = h('div', { class: 'gt-months', style: `width:${W}px` }), dline = h('div', { class: 'gt-days', style: `width:${W}px` });
  for (let n = a; n <= b; n++) {
    const d = new Date(n * 864e5), dd = d.getUTCDate(), wd = d.getUTCDay();
    if (dd === 1 || n === a) { const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 864e5; months.append(h('div', { class: 'gt-month', style: `left:${(n - a) * SC_DW}px;width:${(Math.min(end, b + 1) - n) * SC_DW}px` }, h('span', {}, `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월`))); }
    dline.append(h('div', { class: 'gt-day' + (wd === 0 ? ' sun' : wd === 6 ? ' sat' : '') + (n === today ? ' today' : '') }, h('b', {}, dd), h('i', {}, '일월화수목금토'[wd])));
  }
  scroll.append(h('div', { class: 'gt-head' }, h('div', { class: 'gt-lh gt-corner' }, '매장 · 부서'), h('div', {}, months, dline)));
  // 주말·오늘 배경 (줄마다 같음)
  const bg = `background-image:linear-gradient(90deg, transparent ${SC_DW - 1}px, #eee ${SC_DW - 1}px);background-size:${SC_DW}px 100%;width:${W}px`;
  const weekend = [];
  for (let n = a; n <= b; n++) { const wd = new Date(n * 864e5).getUTCDay(); if (wd === 0 || wd === 6) weekend.push(n); }
  for (const { st, n: open } of pick) {
    const dd = scDday(open, st), tasks = scTasksOf(st), lines = sc.lines.get(st.id) || {};
    const d = state.dwMap.get(st.id), fin = d && dwFinalNo(d);
    const pogs = state.pogs.filter(p => p.storeId === st.id || (st.code && String(p.storeCode || '').trim() === String(st.code).trim()));
    const chip = (label, cls, view) => h('button', { class: 'sc-step ' + cls, onclick: () => go(view) }, label);
    const head = h('div', { class: 'gt-store' }, h('div', { class: 'gt-sname' },
      h('span', { class: 'sc-dday ' + dd.c }, dd.t),
      h('b', {}, storeName(st) || '(이름 없음)'), h('small', {}, `${st.code || ''}${st.openDate ? ` · 오픈 ${st.openDate}` : ''}`),
      !d?.latestNo ? chip('도면 없음', '', 'dw-up') : (d.latestExported || fin) ? chip('✓ 도면', 'ok', 'dw-online') : chip('도면 작성 중', 'mid', 'dw-up'),
      !pogs.length ? chip('POG 없음', '', 'pog-make') : pogs.some(p => p.status === 'final') ? chip('✓ POG 최종', 'ok', 'pog-online') : chip('POG 작성 중', 'mid', 'pog-make'),
      SC_DEPTS.some(([k]) => scCan(k)) ? h('button', { class: 'btn ghost small', onclick: () => scEdit(st, { dept: SC_DEPTS.find(([k]) => scCan(k))[0], start: '', end: '' }) }, '+ 업무 추가') : null));
    scroll.append(head);
    for (const [dept, dname] of SC_DEPTS) {
      const can = scCan(dept), mine = tasks.filter(t => t.dept === dept);
      const dated = mine.filter(t => dayNum(t.start) != null).sort((x, y) => x.start.localeCompare(y.start)), undated = mine.filter(t => dayNum(t.start) == null);
      // 겹치는 업무는 아래 칸으로
      // 글이 막대에 안 들어가면: 막대가 3일 이상이면 막대 안에 '…'로, 더 짧으면 막대 오른쪽에 쓰고 그 글자 자리까지 차지한 것으로 봐서 옆 업무와 안 겹치게 아래 칸으로 (사용자: 글씨가 겹침)
      const outside = new Map();
      for (const t of dated) { const s1 = dayNum(t.start), e1 = Math.max(s1, dayNum(t.end) ?? s1), wpx = (e1 - s1 + 1) * SC_DW, tpx = scTextW(t.name) + 14; outside.set(t, wpx < tpx && wpx < SC_DW * 3 ? Math.ceil((scTextW(t.name) + 10) / SC_DW) : 0); }
      const laneEnd = [], lane = new Map();
      for (const t of dated) { const s1 = dayNum(t.start), e1 = Math.max(s1, dayNum(t.end) ?? s1) + outside.get(t); let k = laneEnd.findIndex(x => x < s1); if (k < 0) k = laneEnd.length; laneEnd[k] = e1; lane.set(t, k); }
      const H = Math.max(1, laneEnd.length) * 28 + 6;
      const nameIn = h('input', { class: 'gt-who', value: lines[dept] || '', placeholder: can ? '담당자' : '', disabled: !can, title: can ? '담당자 이름' : '이 부서만 고칠 수 있어요' });
      nameIn.addEventListener('change', async () => {
        try { await setDoc(doc(db, 'schedules', st.id, 'schedLines', dept), { name: nameIn.value.trim(), updatedAt: serverTimestamp(), updatedBy: me() }); toast('담당자를 저장했어요'); }
        catch (e) { toast('저장하지 못했어요: ' + (e.code || e.message)); }
      });
      const lh = h('div', { class: 'gt-lh' }, h('div', { class: 'gt-dept' }, h('i', { style: `background:${SC_COLOR[dept]}` }), dname), SC_NO_WHO.includes(dept) ? null : nameIn,
        undated.length ? h('div', { class: 'gt-und' }, ...undated.map(t => h('button', { class: 'gt-uchip', title: '날짜 미정 · 눌러서 날짜 넣기', onclick: () => can ? scEdit(st, t) : toast('이 부서만 고칠 수 있어요') }, t.name))) : null);
      const laneEl = h('div', { class: 'gt-lane' + (can ? ' can' : ''), style: bg + `;min-height:${H}px`, 'data-dept': dept });
      for (const n of weekend) laneEl.append(h('div', { class: 'gt-we', style: `left:${(n - a) * SC_DW}px;width:${SC_DW}px` }));
      if (today >= a && today <= b) laneEl.append(h('div', { class: 'gt-today', style: `left:${(today - a) * SC_DW + SC_DW / 2}px` }));
      if (open != null && open >= a && open <= b) laneEl.append(h('div', { class: 'gt-open', style: `left:${(open - a) * SC_DW}px;width:${SC_DW}px` }));
      for (const t of dated) {
        const s1 = dayNum(t.start), e1 = Math.max(s1, dayNum(t.end) ?? s1);
        const bar = h('div', { class: 'gt-bar' + (can ? ' can' : '') + (t.id === 'd8' ? ' open' : '') + (outside.get(t) ? ' short' : ''), title: `${t.name} · ${SC_DEPT_NAME[t.dept]}\n${t.start}${t.end && t.end !== t.start ? ' ~ ' + t.end : ''}${can ? '\n끌면 옮기기 · 양 끝을 끌면 기간 · 누르면 고치기' : ''}`,
          style: `left:${(s1 - a) * SC_DW + 1}px;width:${(e1 - s1 + 1) * SC_DW - 2}px;top:${lane.get(t) * 28 + 4}px;--bc:${t.id === 'd7' || t.name === '배송중' ? '#9a9a9a' : SC_COLOR[t.dept]}` },
          h('span', {}, t.name), can ? h('i', { class: 'gt-h l' }) : null, can ? h('i', { class: 'gt-h r' }) : null);
        bar.addEventListener('pointerdown', e => scBarDrag(e, st, t, bar, can));
        laneEl.append(bar);
      }
      if (can) laneEl.addEventListener('pointerdown', e => { if (e.target === laneEl || e.target.classList.contains('gt-we') || e.target.classList.contains('gt-open')) scNewDrag(e, st, dept, laneEl, a); });
      scroll.append(h('div', { class: 'gt-row' }, lh, laneEl));
    }
  }
  body.append(scroll);
  if (keepX != null) { scroll.scrollLeft = keepX; scroll.scrollTop = keepY; }
  else scroll.scrollLeft = Math.max(0, (today - a - 7) * SC_DW); // 처음엔 일주일 전부터 보이게
}
// 막대 끌기: 가운데 = 옮기기, 양 끝 = 기간. 거의 안 움직이면 누르기 = 고치기 창
function scBarDrag(e, st, t, bar, can) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm';
  const x0 = e.clientX, s0 = dayNum(t.start), e0 = Math.max(s0, dayNum(t.end) ?? s0), left0 = parseFloat(bar.style.left), w0 = parseFloat(bar.style.width);
  let moved = false, ds = 0, de = 0;
  sc.drag = true;
  const mv = ev => {
    if (!can) return;
    const dx = (ev.clientX - x0) / ZM(), k = Math.round(dx / SC_DW);
    if (Math.abs(dx) > 4) moved = true;
    ds = mode === 'r' ? 0 : k; de = mode === 'l' ? 0 : k;
    if (s0 + ds > e0 + de) { if (mode === 'l') ds = e0 - s0; else de = s0 - e0; }
    bar.style.left = left0 + ds * SC_DW + 'px'; bar.style.width = w0 + (de - ds) * SC_DW + 'px';
    bar.classList.add('drag');
  };
  const up = async () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); sc.drag = false;
    if (!moved) { if (can) scEdit(st, t); else toast(`${SC_DEPT_NAME[t.dept]} 부서만 고칠 수 있어요`); if (sc.dirty) renderSchedule(); return; }
    if (ds || de) await scSave(st, t, { start: dayStr(s0 + ds), end: dayStr(e0 + de) });
    if (sc.dirty || !(ds || de)) renderSchedule();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
// 빈 칸 끌기 = 그 기간으로 새 업무 (누르기만 하면 하루)
function scNewDrag(e, st, dept, laneEl, a) {
  if (e.button !== 0) return;
  e.preventDefault();
  const r = laneEl.getBoundingClientRect(), z = ZM();
  const dayAt = x => Math.max(0, Math.floor((x - r.left) / z / SC_DW));
  const d0 = dayAt(e.clientX); let d1 = d0;
  const ghost = h('div', { class: 'gt-bar ghost', style: `left:${d0 * SC_DW + 1}px;width:${SC_DW - 2}px;top:4px;--bc:${SC_COLOR[dept]}` });
  laneEl.append(ghost); sc.drag = true;
  const mv = ev => { d1 = dayAt(ev.clientX); const lo = Math.min(d0, d1), hi = Math.max(d0, d1); ghost.style.left = lo * SC_DW + 1 + 'px'; ghost.style.width = (hi - lo + 1) * SC_DW - 2 + 'px'; };
  const up = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); sc.drag = false; ghost.remove();
    const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
    scEdit(st, { dept, start: dayStr(a + lo), end: dayStr(a + hi) });
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
$('#sc-partner')?.addEventListener('change', e => { scPartner = e.target.value; localStorage.setItem('scPartner', scPartner); sc.keep = null; $('#sc-body').innerHTML = ''; renderSchedule(); });
$$('#sc-filter button').forEach(b => b.onclick = () => { scFilter = b.dataset.f; $$('#sc-filter button').forEach(x => x.classList.toggle('on', x === b)); sc.keep = null; $('#sc-body').innerHTML = ''; renderSchedule(); });

function renderStores() {
  const body = $('#st-body'); if (!body) return;
  const ed = canEdit('stores');
  body.innerHTML = '';
  if (!state.stores.length) { body.append(h('tr', {}, h('td', { colspan: 8, class: 'mut pad' }, '등록된 매장이 없어요.'))); return; }
  for (const st of state.stores) {
    const inp = (f, type = 'text') => {
      const el = h('input', { type, value: st[f] || '', disabled: !ed });
      el.addEventListener('change', async () => {
        const v = el.value.trim();
        if (f === 'code' && state.stores.some(x => x.id !== st.id && String(x.code) === v)) { toast('이미 있는 매장코드예요'); el.value = st.code; return; }
        await updateDoc(doc(db, 'stores', st.id), { [f]: v, updatedAt: serverTimestamp(), updatedBy: me() }); toast('수정했어요');
      });
      return el;
    };
    const d = state.dwMap.get(st.id);
    const fin = d && dwFinalNo(d);
    const pogs = state.pogs.filter(p => String(p.storeCode) === String(st.code));
        const op = stOpened(st);
    const sel = h('select', { class: 'st-open' + (op ? ' done' : ''), disabled: !ed, title: typeof st.opened === 'boolean' ? '' : '아직 안 골라서 오픈 예상일로 정했어요' },
      h('option', { value: 'plan', selected: !op }, '오픈 예정'), h('option', { value: 'open', selected: op }, '오픈 완료'));
    sel.addEventListener('change', async () => {
      await updateDoc(doc(db, 'stores', st.id), { opened: sel.value === 'open', updatedAt: serverTimestamp(), updatedBy: me() }); toast('수정했어요');
    });
    body.append(h('tr', {}, h('td', {}, inp('code')), h('td', {}, inp('partner')), h('td', {}, inp('branch')), h('td', {}, inp('openDate', 'date')), h('td', {}, sel),
      h('td', { class: 'st-dw' }, d?.latestNo ? `ver.${d.latestNo}${fin ? ` · ★ver.${fin}` : ''}${d.area ? ` · ${d.area}평` : ''}` : '없음'),
      h('td', { class: 'st-dw' }, pogs.length ? `${pogs.length}개${pogs.some(p => p.status === 'final') ? ' (최종 있음)' : ''}` : '없음'),
      // 매장 삭제는 관리자만 (규칙도 같음). 이 매장의 POG·도면도 함께 지움 (deleteStoreAll)
      h('td', { class: 'tc' }, state.level === 'admin' ? h('button', { class: 'btn ghost danger small', onclick: () => deleteStoreAll(st) }, '삭제') : null)));
  }
}
$('#st-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, code = f.code.value.trim(), partner = f.partner.value.trim(), branch = f.branch.value.trim(), openDate = f.open.value, opened = f.opened.value === 'open';
  if (!code || !partner || !branch) return;
  if (state.stores.some(x => String(x.code) === code)) { toast('이미 등록된 매장코드예요'); return; }
  try {
    await addDoc(collection(db, 'stores'), { code, partner, branch, openDate, opened, createdAt: serverTimestamp(), createdBy: me() });
    toast('매장을 등록했어요'); f.reset(); f.code.focus();
  } catch (err) { toast('등록 실패: ' + err.message); }
});

/* ---------- 1. 도면: 업로드(VMD) · 번역하기(글사부) ----------
   drawings/{storeId}: storeId, storeCode, area(평수), latestNo, finalVersion(★ 최종본 버전 id), status('final' = 내보낸 버전이 있음)
   drawings/{storeId}/versions/{vId}: no, fileName, url/path(정리한 SVG), baseUrl/basePath(글자를 뺀 SVG = 영문 바탕),
     w, h(viewBox), groups(매대명 글자 묶음 [{id, ko, lines, x,y,w,h, fs}]), memo, exported, uploadedAt/By, exportedAt/By
   drawings/{storeId}/translations/{언어}: v: { vId: { groupId: { ko, text, dx, dy, sc } } }
   SVG는 올릴 때 한 번만 브라우저에서 읽어서 글자 위치를 저장한다 (나중엔 그림으로만 보여줘서 다른 설정이 필요 없음) */
const dwFinal = d => d?.finalVersion || null;
const dwFinalNo = d => d?.finalNo || null;
const dw = { tab: 'up', id: null, doc: null, versions: [], vId: null, lang: 'English', tr: {}, sel: null, unsubs: [], onlyNeed: false };
// 화면: up = 도면 업로드(VMD), tr = 도면 번역(글사부), on = 온라인 도면(최종본 보기, 한/영)
const dwf = { pog: undefined, jump: false }; // 도면 찾기 (아래 dwFindHits)
const DW_TITLE = { up: '도면 업로드', tr: '도면 번역', on: '온라인 도면' };
function setDwMode(m) {
  if (dw.tab === m && dw.modeSet) return;
  dw.modeSet = true; dw.tab = m; dw.showKo = m === 'on' && (isStaff() || UI.lang === 'ko'); // 온라인 도면: 직원은 한국어부터, 바이어는 사이트 글자 언어대로
  if (!isStaff() && UI.lang !== 'ko') dw.lang = CONTENT_NAMES[UI.lang]?.[0] || 'English'; // 그 번역이 없으면 그릴 때 English로
  $('#dw-mode-title').textContent = DW_TITLE[m];
  const id = dw.id; closeDw(); renderDwList();
  if (id && dwListRows().some(x => x.id === id)) openDw(id);
}
// 알약 모양 버튼 (한국어 | English …): 누르면 바로 바뀜
function segButtons(box, items, cur, onPick) {
  box.replaceChildren(...items.map(([v, label]) => h('button', { type: 'button', class: v === cur ? 'on' : '', onclick: () => { if (v !== cur) onPick(v); } }, label)));
  box.classList.toggle('hidden', items.length < 2);
}
$('#dw-search').addEventListener('input', renderDwList);
// 바이어는 매장 목록을 못 읽음 → 도면 문서의 매장 정보로 목록을 만듦
const dwStores = () => isStaff() ? state.stores : [...state.dwMap.values()].map(d => ({ id: d.id, code: d.storeCode || '', partner: d.storeName || '', branch: '' }));
function dwListRows() {
  const q = $('#dw-search').value.trim().toLowerCase();
  return dwStores().filter(st => {
    const d = state.dwMap.get(st.id);
    if (dw.tab !== 'up' && !(d?.status === 'final')) return false; // 번역·온라인 도면은 내보낸 도면만
    return !q || [st.code, st.partner, st.branch].join(' ').toLowerCase().includes(q);
  });
}
function renderDwList() {
  const list = $('#dw-list'); if (!list) return;
  const rows = dwListRows();
  list.innerHTML = '';
  const dq = $('#dw-search').value.trim();
  if (!rows.length && dq) list.append(h('div', { class: 'mut pad' }, `'${dq}'와 맞는 매장이 없어요. `, h('button', { class: 'btn small', onclick: () => { $('#dw-search').value = ''; renderDwList(); $('#dw-search').focus(); } }, '검색 지우기')));
  else if (!rows.length) list.append(h('div', { class: 'mut pad' }, dw.tab !== 'up' ? '내보낸 도면이 있는 매장이 없어요.' : '등록된 매장이 없어요. 처음 화면의 \'매장 등록\'에서 먼저 등록해주세요.'));
  appendOpenGroups(list, rows, st => st, st => {
    const d = state.dwMap.get(st.id);
    const sub = !d?.latestNo ? '도면 없음' : `ver.${d.latestNo}${d.latestExported ? '' : ' 작성 중'}${dwFinalNo(d) ? ` · ★ver.${dwFinalNo(d)}` : ''}`;
    return h('div', { class: 'pitem' + (dw.id === st.id ? ' on' : ''), onclick: () => openDw(st.id) },
      h('div', { class: 'pi-top' }, h('b', {}, storeName(st)), d?.status === 'final' ? h('span', { class: 'badge final' }, '내보냄') : d?.latestNo ? h('span', { class: 'badge draft' }, '작성 중') : null),
      h('div', { class: 'pi-sub' }, `${st.code} · ${sub}`));
  }, dq);
  $('#dw-empty').replaceChildren(...(dw.tab === 'up'
    ? [h('div', { class: 'upload-rule' }, h('b', {}, '업로드 파일은 SVG 파일'), ' · ', h('b', {}, '글씨는 윤곽선 만들기 하지 말아주세요'),
        h('div', { class: 'mut' }, '한글 매대명이 들어간 도면 파일 하나만 올리면 돼요. 영문 도면은 이 파일에서 글자만 바꿔 만들어요.')),
       h('div', {}, '왼쪽에서 매장을 고르세요.')]
    : [h('div', {}, dw.tab === 'on' ? '볼 매장을 고르세요.' : '번역할 매장을 고르세요.'), h('div', { class: 'mut' }, 'VMD실이 내보낸 도면만 나와요.')]));
}
function closeDw() {
  dw.unsubs.forEach(u => u()); dw.unsubs = []; dw.id = null; dw.doc = null; dw.versions = []; dw.vId = null; dw.tr = {}; dw.sel = null; dw.msel = new Set();
  $('#dw-body')?.classList.add('hidden'); $('#dw-empty')?.classList.remove('hidden');
  $('#v-dw .split')?.classList.remove('list-off');
}
function openDw(id) {
  closeDw();
  dw.id = id; $('#dw-find').value = ''; dwf.pog = undefined; dw.seqMode = false; dw.seqDraft = null; $('#dw-seqbtn')?.classList.remove('primary'); dw.seqUnsub?.(); dw.seqKey = null; dw.seq = []; dw.cropping = false; dw.cropDraft = null; dw.zoom = 1;
  $('#dw-empty').classList.add('hidden'); $('#dw-body').classList.remove('hidden');
  $('#dw-stage').replaceChildren(h('div', { class: 'mut pad' }, '불러오는 중…'));
  renderDwList();
  dw.unsubs.push(onSnapshot(doc(db, 'drawings', id), d => { dw.doc = d.exists() ? { id: d.id, ...d.data() } : null; renderDw(); }, () => { }));
  dw.unsubs.push(onSnapshot(query(collection(db, 'drawings', id, 'versions'), orderBy('no')), s => {
    dw.versions = s.docs.map(d => ({ id: d.id, ...d.data() }));
    if (!dw.versions.some(v => v.id === dw.vId)) dw.vId = null;
    renderDw();
  }, () => { dw.versions = []; renderDw(); }));
  subDwTr();
}
function subDwTr() {
  dw.unsubTr?.();
  if (dw.tab === 'up' || !dw.id) return;
  const id = dw.id, lang = dw.lang; dw.trLoaded = false;
  dw.unsubTr = onSnapshot(doc(db, 'drawings', id, 'translations', lang), d => {
    if (dw.id !== id || dw.lang !== lang) return;
    const data = d.exists() ? d.data() : {};
    const sigOf = t => stableStr(isStaff() ? (t?.v || {}) : { v: t?.v || {}, pub: t?.pub || {} });
    const before = sigOf(dw.tr);
    dw.tr = { ...data, v: { ...(data.v || {}) } };
    for (const [k, v] of Object.entries(dw.local || {})) if (pendingKey(k)) { const [, , , vid, gid] = k.split('|'); ((dw.tr.v[vid] ||= {})[gid] ||= {}); Object.assign(dw.tr.v[vid][gid], v); }
    // 내가 방금 저장한 것이 돌아온 것(화면은 이미 그대로)이면 다시 그리지 않음 (사용자: 글자를 옮기면 렉이 걸림)
    if (dw.trLoaded && sigOf(dw.tr) === before) return;
    dw.trLoaded = true;
    renderDw();
  }, () => { });
  dw.unsubs.push(() => dw.unsubTr?.());
}
const curVersion = () => dw.versions.find(v => v.id === dw.vId);
// 키 순서와 상관없이 같은 값이면 같은 글자
function stableStr(o) { return JSON.stringify(o, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x); }
function pickDefaultVersion() {
  if (dw.vId && dw.versions.some(v => v.id === dw.vId)) return;
  const exported = dw.versions.filter(v => v.exported);
  dw.vId = dw.tab !== 'up' ? (dwFinal(dw.doc) && exported.some(v => v.id === dwFinal(dw.doc)) ? dwFinal(dw.doc) : exported.at(-1)?.id)
    : dw.versions.at(-1)?.id || null;
}
function renderDw() {
  if (!dw.id) return;
  const st = dwStores().find(x => x.id === dw.id);
  pickDefaultVersion();
  const v = curVersion(), up = dw.tab === 'up';
  $('#dw-title').textContent = `${storeName(st)} (${st?.code || ''})`;
  const area = $('#dw-area'); area.disabled = !up || !canEdit('drawing');
  if (area !== document.activeElement) area.value = dw.doc?.area ?? '';
  area.classList.toggle('need', up && canEdit('drawing') && !(Number(area.value) > 0));
  $('#dw-area-f').classList.toggle('hidden', !up && !dw.doc?.area);
  $('#dw-seg').classList.toggle('hidden', up);
  if (!up) {
    const langs = trLangs(); if (!langs.includes(dw.lang)) dw.lang = 'English';
    segButtons($('#dw-seg'), [['ko', dw.tab === 'tr' ? '한글 원본' : '한국어'], ...langs.map(l => [l, l])], dw.showKo ? 'ko' : dw.lang, v => {
      if (v === 'ko') dw.showKo = true; else { dw.showKo = false; if (v !== dw.lang) { dw.lang = v; dw.tr = {}; subDwTr(); } }
      renderDw();
    });
    $('#dw-seg').classList.remove('hidden');
  }
  $('#dw-side').classList.toggle('hidden', dw.tab === 'on'); // 온라인 도면은 보기만
  $('#dw-log').classList.toggle('hidden', dw.tab === 'on');
  $('#dw-seqbtn').classList.toggle('hidden', dw.tab !== 'on' || !isStaff() || !v);
  dwUndoBtns();
  $('#dw-find-box').classList.toggle('hidden', up);
  const fin = dwFinal(dw.doc);
  $('#dw-ver').textContent = v ? `ver.${v.no}${v.id === fin ? ' ★최종본' : ''}${v.exported ? '' : ' · 작성 중'}` : '도면 없음';
  $('#dw-ver').className = 'badge ' + (v?.exported ? 'final' : 'draft');
  $('#dw-upload').classList.toggle('hidden', !up || !canEdit('drawing'));
  $('#dw-upload').textContent = dw.versions.length ? '재업로드' : '도면 파일 올리기';
  $('#dw-export').classList.toggle('hidden', !up || !canEdit('drawing') || !v || v.exported);
  $('#dw-reedit').classList.toggle('hidden', !up || !canEdit('drawing') || !v?.exported || v.id !== dw.versions.at(-1)?.id);
  $('#dw-print').classList.toggle('hidden', !v);
  renderDwStage(); renderDwSide();
}
$('#dw-area').addEventListener('input', e => {
  e.target.classList.toggle('need', !(Number(e.target.value) > 0));
  const id = dw.id, st = state.stores.find(x => x.id === id), val = e.target.value === '' ? '' : Number(e.target.value);
  { const ref = doc(db, 'drawings', id), b0 = dw.doc?.area ?? ''; dwTrack('area|' + id, '평수', () => setDoc(ref, { area: b0 }, { merge: true }), () => setDoc(ref, { area: val }, { merge: true })); }
  queueWrite(`dw|${id}|area`, () => setDoc(doc(db, 'drawings', id), { ...dwStoreInfo(st), storeId: id, area: val, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true }));
});
// 평수는 꼭 적어야 올리기·내보내기가 됨 (사용자)
function needArea() {
  const a = $('#dw-area'), ok = a.value.trim() !== '' && Number(a.value) > 0;
  a.classList.toggle('need', !ok);
  if (!ok) { alert('평수를 먼저 적어주세요. 평수가 있어야 도면을 저장할 수 있어요.'); a.focus(); }
  return ok;
}
$('#dw-upload').onclick = () => { if (needArea()) $('#dw-file').click(); };
$('#dw-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await uploadDrawing(f); };
// 도면 파일을 화면에 끌어다 놓아도 올라감 (도면 업로드 화면, VMD·관리자)
const canDrop = () => dw.id && dw.tab === 'up' && canEdit('drawing') && state.view === 'dw-up';
const dropZone = $('#dw-body');
dropZone.addEventListener('dragover', e => { if (!canDrop() || ![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropZone.classList.add('dropping'); });
dropZone.addEventListener('dragleave', e => { if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('dropping'); });
dropZone.addEventListener('drop', async e => {
  dropZone.classList.remove('dropping');
  if (!canDrop()) return;
  e.preventDefault();
  const f = e.dataTransfer.files[0]; if (!f) return;
  if (!needArea()) return;
  await uploadDrawing(f);
});
// 다른 곳에 떨어뜨려도 브라우저가 파일을 열어 사이트를 떠나지 않게
window.addEventListener('dragover', e => { if (state.view === 'dw-up' && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', e => { if (state.view === 'dw-up') e.preventDefault(); });
// 도면 PDF: A4 가로·세로 고르기 (사용자). 도면이 세로로 길면 세로를 추천, 고른 것은 브라우저에 기억
function askOrient(root, go) {
  const ar = parseFloat(root?.querySelector('.dw-canvas')?.style.getPropertyValue('--ar')) || 1.414;
  let last = ''; try { last = localStorage.getItem('dwOrient') || ''; } catch { }
  const rec = ar < 1 ? 'p' : 'l';
  const pick = o => { close(); try { localStorage.setItem('dwOrient', o); } catch { }
    document.body.classList.toggle('dw-portrait', o === 'p');
    const imgs = [...(root || document).querySelectorAll('img')].filter(i => !i.complete);
    Promise.all(imgs.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 8000); })))
      .then(() => { go(); setTimeout(() => document.body.classList.remove('dw-portrait'), 500); }); };
  const btn = (o, label) => h('button', { class: 'btn orient-btn' + (o === (last || rec) ? ' primary' : ''), onclick: () => pick(o) },
    h('span', { class: 'orient-ic ' + o }), h('b', {}, label), o === rec ? h('span', { class: 'orient-rec' }, '이 도면에 잘 맞아요') : null);
  const close = modal(h('div', {}, h('h3', {}, 'PDF 방향'), h('p', { class: 'mut' }, 'A4 한 장에 도면 전체가 들어가요.'),
    h('div', { class: 'orient-row' }, btn('l', 'A4 가로'), btn('p', 'A4 세로'))));
}
// 파일 이름 = '매장명 Floor Plan' (사용자)
$('#dw-print').onclick = () => askOrient($('#dw-stage'), () => {
  const st = dwStores().find(x => x.id === dw.id), name = storeName(st) || dw.doc?.storeName || st?.code || '';
  const t0 = document.title; document.title = `${name} Floor Plan`.replace(/[\\/:*?"<>|]/g, '').trim();
  window.print(); setTimeout(() => { document.title = t0; }, 1000);
});

// SVG 읽기: 위험한 부분(script 등) 빼고, 화면 밖에 그려서 글자마다 위치를 잰 뒤 매대 단위로 묶음
async function analyzeSvg(text) {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = xml.documentElement;
  if (xml.querySelector('parsererror') || svg.nodeName.toLowerCase() !== 'svg') throw new Error('SVG 파일이 아니에요');
  svg.querySelectorAll('script, foreignObject, iframe').forEach(e => e.remove());
  svg.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) e.removeAttribute(a.name); }));
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const [vx, vy, vw, vh] = vb.length === 4 && vb.every(n => isFinite(n)) && vb[2] > 0 ? vb
    : [0, 0, parseFloat(svg.getAttribute('width')) || 1000, parseFloat(svg.getAttribute('height')) || 700];
  if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);
  const clean = new XMLSerializer().serializeToString(svg);
  svg.querySelectorAll(OCR_SHAPES).forEach((e, i) => e.setAttribute('data-oi', i)); // 윤곽선 글자 찾기용 번호 (바탕 SVG에서 지울 때)
  const host = h('div', { style: 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none' });
  const live = document.importNode(svg, true);
  live.setAttribute('width', vw); live.setAttribute('height', vh);
  host.append(live); document.body.append(host);
  const root = live.getBoundingClientRect(), k = vw / (root.width || vw);
  const lines = [], dark = new Set(); // dark = 검은 글씨 (치수·W800 같은 것): 번역 칸을 만들지 않고 영문 도면에도 그대로 남김 (사용자)
  const leaves = t => { const ps = [...t.querySelectorAll('tspan')].filter(x => !x.querySelector('tspan')); return ps.length ? ps : [t]; };
  live.querySelectorAll('text').forEach((t, ti) => {
    leaves(t).forEach((el, li) => {
      if (!el.textContent.trim()) return;
      const fill = getComputedStyle(el).fill;
      if (isDarkFill(fill)) { dark.add(ti + ':' + li); return; }
      const col = cssHex(fill);
      for (const c of charRuns(el)) {
        const w = c.w * k, hh = c.h * k;
        lines.push({ text: c.text, x: (c.x - root.left) * k, y: (c.y - root.top) * k, w, h: hh, lh: c.text.length > 1 && hh > w * 1.5 ? w : hh, ...(col ? { c: col } : {}) }); // lh = 글자 굵기 (세로 글씨면 폭), c = 글자 색
      }
    });
  });
  let ocr = { lines: [], drop: new Set(), n: 0 };
  try { ocr = await ocrOutlines(live, root, k, lines, vh); } catch (e) { console.warn('윤곽선 글자 인식 실패', e); ocr.err = e.message || String(e); }
  lines.push(...ocr.lines);
  host.remove();
  // 바탕(영문 도면용): 검은 글씨만 남기고 나머지 글자를 지움. 글자 인식으로 읽은 윤곽선 매대명 모양도 지움
  const base = svg.cloneNode(true);
  base.querySelectorAll('[data-oi]').forEach(e => { if (ocr.drop.has(e.getAttribute('data-oi'))) e.remove(); else e.removeAttribute('data-oi'); });
  base.querySelectorAll('text').forEach((t, ti) => {
    const ls = leaves(t), keep = ls.filter((_, li) => dark.has(ti + ':' + li));
    if (!keep.length) t.remove(); else if (keep.length < ls.length) ls.forEach((el, li) => { if (!dark.has(ti + ':' + li)) el.remove(); });
  });
  return { w: vw, h: vh, clean, base: new XMLSerializer().serializeToString(base), lines: lines.length, darkKept: dark.size, ocrN: ocr.n, ocrErr: ocr.err || '', groups: groupLines(lines) };
}
/* 윤곽선 매대명 글자 인식 (사용자: Global 도면은 늘 SVG인데 가끔 매대명이 글자가 아니라 윤곽선(모양)으로 옴 — 예: 라라포트 히라쓰카)
   색 있는(검정·회색·흰색이 아닌) 채움 모양 중 글자 크기인 조각을 가까운 것끼리 묶고, 줄마다 그 모양만 검게 그려서 tesseract.js(kor+eng, lib/tess, 브라우저 안에서만)로 읽음.
   읽은 줄은 글자 줄(lines)처럼 매대명 묶음에 들어가고(ocr: true), 바탕 SVG(영문 도면)에서는 그 모양을 지움. 글자가 안 읽힌 덩어리(그림·표시)는 그대로 둠 */
// 글자 인식 오타 고치기 (Korea-Store-Prep와 같음: 자주 쓰는 매대명 낱말 MD_WORDS + 용어 사전·이 도면 글자 낱말과 자모 거리로 비교)
const MD_WORDS = '토트백 가방 미니게임 상단 마리모 데코덴 ACC ART ART페인팅 BT마이크 BT스피커 BT이어폰 PEN RC카 TALE USB 가계부 가습기 가정용 건전지 게이밍 게임 게임굿즈 겨울 계산기 고데기 고데기집기 공병 공유기 구강 구슬꿰기 금고 기획매대 나노블럭 노트 노트북 다마고치 단어장 단우산 담곰이 델가드 드라이기 드론 디바이스 디제 디지털 딘토 레고 렌케 롤리폴리 롬앤 리락쿠마 리필심 릴렉싱 립밤 마니또 마라 마사지 마스크팩 마우스 말랑이 말하는인형 맥세이프 머그컵 머니건 멀티탭 메모수첩 메신저백 모나미 모카돌 목쿠션 몬치치 몬콜레 무드등 문구 문답카드 미니가방 미니게임류 미니청소기 미니카 미니편지지 미쓰비시 미피 민트 밍싱 바스볼 반프레스토 방송용 배터리 백팩 밴드 뱃지 보드게임 보석 보석자수 보조 봉투 부시로드 뷰티 브러쉬 사입랜덤 산리오 삼각대 생잡 생잡미니카 생잡인형 샥즈 섬유향수 세주인형 세트펜 셀카봉 소니엔젤 손거울 쇼핑백 수능시계 수면안대 수비니어 술게임 술잔 스마트 스마트홀더 스미스키 스케쥴러 스퀴시 스타킹 스타핑 스탑워치 스탠드 스터디플래너 스테들러 스티커 스티커북 스프링노트 슬라임 슬리퍼 식품 실바니안 심쿵펫 십자수 쌀알피규어 씰스티커 아동 아동노트 아동문구 아동수저 아동완구 아이러브 아크릴 애견 애니굿즈 애플존 앨범 양말 에어팟 에코백 여행 여행용 연인문답 오락실 오타마톤 온수팩 와와일공구 와펜 용지 우비 웹툰 위너스 이어폰 인솔 인형 인형소품 자동차블럭 자동차완구 자물쇠 자바라거치대 장우산 저금통 전자노트 점착메모 정리함 제브라 제작게임 지갑 지함 짱구 차량용 참류 추억의 카드 카드게임 카드지갑 카드케이스 카메라 캐릭터 캐릭터문구 캐릭터인형 캔디머신 컬렉션카드 케이블 케이스 케이팝 쿠모모 키덜트 키덜트키링 키링 키보드 키캡 키캡키링 타공판 타포린 탁상거울 탁상시계 탱글엔젤 텀블러 토미카 파버 파우치 파우치키링 파이롯트 파티 팔찌 패치 퍼글러 퍼즐 페인팅 펜텔 편지지 포맥스 포장지 포카 포켓몬 포켓몬카드 폰케이스 품수입 품스티커 프라임 프래그런스 플레잉 피규어 필통 하비굿즈 하비랜덤 한정 핫팩 핸드워시 핸드크림 향수 향수공병 허브리더기 헤드셋 헤드폰 헤어 헤어롤 헤어밴드 레인보우 탱글엔젤 헬로굿스마일 형태펜 홀더 홈플레잉 화일 화장소품 화장품 화투'.split(' ');
const JAMO_C = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JAMO_V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JAMO_T = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const jamo = s => { let o = ''; for (const ch of s) { const c = ch.charCodeAt(0) - 0xAC00; if (c >= 0 && c < 11172) o += JAMO_C[Math.floor(c / 588)] + JAMO_V[Math.floor(c % 588 / 28)] + (c % 28 ? JAMO_T[c % 28] : ''); else o += ch.toLowerCase(); } return o; };
const editDist = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
const MD_PHRASES = '키링/참류 공병/렌케 금고/저금통 밴드/패치 와펜/뱃지 품/우비 뷰티/마사지 화투/플레잉 머그컵/술잔 제작게임/카드게임 추억의 게임/술게임 공병/렌케/구강 핸드크림/롬앤 브러쉬/에어롤 에어팟 케이스/애플존 파티/애견 메모수첩/스프링노트 디지털 케이블/멀티탭 캐릭터 인형/생잡인형 단우산/장우산'.split(' ').filter(x => x.includes('/'));
function mdLexicon(extra = []) {
  const m = new Map();
  for (const w of [...MD_WORDS, ...extra]) { const k = String(w).replace(/[^가-힣A-Za-z]/g, ''); if (k.length >= 2) m.set(k.toLowerCase(), { w: k, j: jamo(k) }); }
  const out = [...m.values()];
  out.phrases = [...new Set([...MD_PHRASES, ...extra.filter(w => /^[가-힣A-Za-z]+\/[가-힣A-Za-z]+$/.test(w))])].map(p => { const [a, b] = p.split('/'); return { a, b, ja: jamo(a), jb: jamo(b) }; });
  return out;
}
function fixMdWord(core, lex) {
  if (core.length < 2 || !/[가-힣]/.test(core) || lex.some(x => x.w === core)) return core;
  const jc = jamo(core); let best = null, bd = 99, tie = false;
  for (const x of lex) {
    if (Math.abs(x.w.length - core.length) > 1 || !/[가-힣]/.test(x.w)) continue;
    const d = editDist(jc, x.j); if (d < bd) { bd = d; best = x; tie = false; } else if (d === bd && best && x.w !== best.w) tie = true;
  }
  const lim = best && (best.w.length !== core.length || core.length <= 3) ? 1 : Math.min(4, Math.max(1, Math.floor(Math.max(jc.length, best?.j.length || 0) * 0.3))); // 글자 수가 다르면 자모 하나 차이까지만
  return best && !tie && bd <= lim ? best.w : core;
}
function fixMdLabel(text, lex) {
  let t = String(text || '').replace(/[、。·•]/g, ' ').replace(/^[.,·\-]+/, '').replace(/(^|\s)(81|87|8T|B1|61|BI)(?=스피커|이어폰|마이크|헤드폰)/g, '$1BT').replace(/([가-힣0-9])[.,;:]+(?=$|\s)/g, '$1').replace(/\s+/g, ' ').trim().replace(/([가-힣])\s*[\]\|ㅣlI!](?=$|[\s\/,)])/g, '$11'); // 끝의 ] | ㅣ → 1
  let toks = t.split(/(\s+|\/|,|:|\(|\))/);
  toks = toks.map(tok => { const m = tok.match(/^([가-힣A-Za-z]+)(\d*)$/); return m ? fixMdWord(m[1], lex) + m[2] : tok; });
  // 'A/B' 낱말 묶음: 한쪽이 똑같고 다른 쪽이 거의 같으면 자주 쓰는 묶음으로 (사용자: 키링/참류 → 키링/참으로 읽힘)
  for (let k = 0; k + 2 < toks.length; k++) {
    if (toks[k + 1] !== '/') continue;
    const A = toks[k].match(/^([가-힣A-Za-z]+)(\d*)$/), B = toks[k + 2].match(/^([가-힣A-Za-z]+)(\d*)$/); if (!A || !B) continue;
    const hit = (lex.phrases || []).find(p => (p.a === A[1] && p.b !== B[1] && editDist(jamo(B[1]), p.jb) <= 2 && p.b.startsWith(B[1].slice(0, 1))) || (p.b === B[1] && p.a !== A[1] && editDist(jamo(A[1]), p.ja) <= 2 && p.a.endsWith(A[1].slice(-1))));
    if (hit) { toks[k] = hit.a + A[2]; toks[k + 2] = hit.b + B[2]; }
  }
  // 앞에 붙은 짧은 영어·숫자 부스러기(4 인형, XE 포장지) 빼기 — 자주 쓰는 낱말(ART, PEN, USB…)은 그대로
  const known = w => lex.some(x => x.w.toLowerCase() === w.toLowerCase().replace(/[^a-z]/g, ''));
  for (;;) {
    const i = toks.findIndex(x => x.trim()), j = toks.findIndex((x, k) => k > i && x.trim());
    if (i < 0 || j < 0 || !/^[A-Za-z0-9.?%;:]{1,4}$/.test(toks[i]) || !/[가-힣]/.test(toks[j]) || known(toks[i])) break;
    toks = toks.slice(j);
  }
  return toks.join('').trim();
}
const OCR_SHAPES = 'path, polygon, polyline, rect, circle, ellipse';
const TESS_BASE = 'lib/tess/';
const loadScript = (url, name) => new Promise((ok, no) => {
  if (window[name]) return ok(window[name]);
  const sc = document.createElement('script'); sc.src = url; sc.onload = () => ok(window[name]); sc.onerror = () => no(new Error('글자 인식 도구를 불러오지 못했어요'));
  document.head.append(sc);
});
function isColorFill(f) {
  const m = String(f || '').match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/); if (!m) return false;
  if (m[4] !== undefined && +m[4] < 0.3) return false;
  const c = [+m[1], +m[2], +m[3]]; return Math.max(...c) - Math.min(...c) > 60; // 채도 있는 색만 (검정·회색·흰색 빼고)
}
async function ocrOutlines(live, root, k, textLines, vh) {
  const none = { lines: [], drop: new Set(), n: 0 };
  const fsList = textLines.map(l => l.lh).filter(x => x > 0).sort((a, b) => a - b);
  const fs = fsList.length ? fsList[fsList.length >> 1] : vh * 0.008; // 글자 크기 기준 = 색 글씨(매대명)의 가운데 크기
  const pcs = [];
  live.querySelectorAll(OCR_SHAPES).forEach(e => {
    if (e.closest('defs, clipPath, mask, pattern, symbol, marker')) return;
    const cs = getComputedStyle(e);
    if (!isColorFill(cs.fill) || cs.display === 'none') return; // (visibility는 안 봄: 재는 칸이 visibility hidden이라 모두 hidden으로 나옴)
    if (cs.stroke && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0 && cs.stroke !== cs.fill) return; // 테두리 있는 상자·매대는 글자 아님
    const r = e.getBoundingClientRect(), x = (r.left - root.left) * k, y = (r.top - root.top) * k, w = r.width * k, hh = r.height * k;
    if (!(w > 0 || hh > 0) || hh > fs * 1.3 || w > fs * 1.6) return;
    pcs.push({ e, x, y, w, h: hh, c: cssHex(cs.fill) });
  });
  if (pcs.length < 4) return none;
  // 가까운 조각끼리 묶기 (글자 크기의 0.35배 안)
  const par = pcs.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i])), g = fs * 0.35;
  const srt = pcs.map((_, i) => i).sort((a, b) => pcs[a].x - pcs[b].x);
  for (let ai = 0; ai < srt.length; ai++) {
    const a = pcs[srt[ai]];
    for (let bi = ai + 1; bi < srt.length; bi++) {
      const b = pcs[srt[bi]]; if (b.x > a.x + a.w + g) break;
      if (b.y <= a.y + a.h + g && a.y <= b.y + b.h + g) par[find(srt[ai])] = find(srt[bi]);
    }
  }
  const cl = new Map(); pcs.forEach((p, i) => { const r = find(i); if (!cl.has(r)) cl.set(r, []); cl.get(r).push(p); });
  const box = ps => ({ x0: Math.min(...ps.map(p => p.x)), x1: Math.max(...ps.map(p => p.x + p.w)), y0: Math.min(...ps.map(p => p.y)), y1: Math.max(...ps.map(p => p.y + p.h)) });
  const clusters = [...cl.values()].filter(ps => { if (ps.length < 4) return false; const b = box(ps); return b.x1 - b.x0 <= fs * 40 && b.y1 - b.y0 <= fs * 8 && b.x1 - b.x0 >= fs * 0.6; });
  if (!clusters.length) return none;
  toast(`윤곽선 매대명 ${clusters.length}곳 글자 읽는 중… (처음엔 1분쯤 걸려요)`);
  const T = await loadScript(TESS_BASE + 'tesseract.min.js', 'Tesseract'), base = new URL(TESS_BASE, location.href).href;
  const worker = await T.createWorker(['kor', 'eng'], 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base.replace(/\/$/, ''), gzip: true });
  await worker.setParameters({ tessedit_pageseg_mode: '7' }); // 한 줄씩
  const lex = mdLexicon([...(state.glossary || []).map(x => x.ko), ...textLines.flatMap(l => String(l.text || '').split(/[\s\/,()]+/))].filter(Boolean));
  const out = [], drop = new Set(), NS = 'http://www.w3.org/2000/svg'; let skip = 0;
  const el = (tag, at) => { const e = document.createElementNS(NS, tag); Object.entries(at).forEach(([a, v]) => e.setAttribute(a, v)); return e; };
  try {
    for (const ps of clusters) {
      // 줄 나누기: 위아래 범위가 겹치는 조각끼리 한 줄
      const rows = [];
      ps.slice().sort((a, b) => a.y - b.y).forEach(p => {
        const r = rows.find(r => { const o = Math.min(p.h, r.y1 - r.y0) * 0.3; return p.y < r.y1 - o && p.y + p.h > r.y0 + o; });
        if (r) { r.ps.push(p); r.y0 = Math.min(r.y0, p.y); r.y1 = Math.max(r.y1, p.y + p.h); } else rows.push({ ps: [p], y0: p.y, y1: p.y + p.h });
      });
      const got = [];
      for (const r of rows) {
        const b = box(r.ps), rh = Math.max(b.y1 - b.y0, fs * 0.5), pad = rh * 0.5, vw = b.x1 - b.x0 + pad * 2, vhh = rh + pad * 2;
        const S = 64 / rh, W = Math.ceil(vw * S), H = Math.ceil(vhh * S);
        const mini = el('svg', { xmlns: NS, viewBox: `${b.x0 - pad} ${b.y0 - pad} ${vw} ${vhh}`, width: W, height: H });
        mini.append(el('rect', { x: b.x0 - pad, y: b.y0 - pad, width: vw, height: vhh, fill: '#fff' }));
        for (const p of r.ps) {
          const m = p.e.getCTM(); if (!m) continue;
          const gg = el('g', { transform: `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})` });
          const c = p.e.cloneNode(false); c.removeAttribute('class'); c.removeAttribute('transform'); c.setAttribute('style', 'fill:#000;stroke:none'); gg.append(c); mini.append(gg);
        }
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(mini)], { type: 'image/svg+xml' }));
        let img;
        try { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; }); } catch { URL.revokeObjectURL(url); continue; }
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').drawImage(img, 0, 0, W, H); URL.revokeObjectURL(url);
        const { data } = await worker.recognize(cv);
        const t = String(data.text || '').replace(/[|\\`~^_=“”"'‘’]/g, '').replace(/\s+/g, ' ').trim().replace(/([가-힣])\s+(?=[가-힣])/g, '$1');
        if (!/[가-힣A-Za-z]/.test(t)) continue;
        got.push({ text: fixMdLabel(t, lex), raw: t, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, lh: rh, ocr: true, ...(topColor(r.ps.map(p => p.c)) ? { c: topColor(r.ps.map(p => p.c)) } : {}) });
      }
      if (!got.length) { skip++; continue; } // 글자가 안 읽힌 덩어리(그림·표시)는 그대로 둠
      out.push(...got); ps.forEach(p => drop.add(p.e.getAttribute('data-oi')));
    }
  } finally { await worker.terminate().catch(() => { }); }
  return { lines: out, drop, n: clusters.length - skip };
}

// 검은색(또는 아주 진한 회색) 글씨인지: Illustrator 검정 #231F20 등
function isDarkFill(f) {
  const m = String(f || '').match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/); if (!m) return false;
  const c = [+m[1], +m[2], +m[3]];
  return Math.max(...c) < 90 && Math.max(...c) - Math.min(...c) < 40;
}
// 글자 조각 하나를 글자 위치로 다시 나눔: 한 조각 안에 멀리 떨어진 매대명 여러 개가 들어 있을 때 (글자 크기만큼 떨어지면 다른 덩어리)
function charRuns(el) {
  const whole = () => { const r = el.getBoundingClientRect(); return r.width && r.height ? [{ text: el.textContent.replace(/\s+/g, ' ').trim(), x: r.left, y: r.top, w: r.width, h: r.height }] : []; };
  let n, m;
  try { n = el.getNumberOfChars(); m = el.getScreenCTM(); } catch { return whole(); }
  if (!n || !m || n > 2000) return whole();
  const str = el.textContent, boxes = [];
  for (let i = 0; i < n; i++) {
    let e; try { e = el.getExtentOfChar(i); } catch { return whole(); }
    const pts = [[e.x, e.y], [e.x + e.width, e.y], [e.x, e.y + e.height], [e.x + e.width, e.y + e.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    boxes.push({ ch: str[i] ?? '', x: Math.min(...xs), y: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) });
  }
  const runs = []; let cur = null, prev = null;
  for (const bx of boxes) {
    if (/\s/.test(bx.ch)) { if (cur) cur.sp = true; continue; }
    const fs = Math.min(bx.r - bx.x, bx.b - bx.y) > 0 ? Math.max(bx.r - bx.x, bx.b - bx.y) : 0;
    const gap = prev ? Math.max(bx.x - prev.r, prev.x - bx.r, bx.y - prev.b, prev.y - bx.b, 0) : 0;
    if (!cur || gap > Math.max(fs, prev.b - prev.y, prev.r - prev.x) * 0.9) { cur = { text: '', x: bx.x, y: bx.y, r: bx.r, b: bx.b }; runs.push(cur); }
    else if (cur.sp) cur.text += ' ';
    cur.sp = false; cur.text += bx.ch;
    cur.x = Math.min(cur.x, bx.x); cur.y = Math.min(cur.y, bx.y); cur.r = Math.max(cur.r, bx.r); cur.b = Math.max(cur.b, bx.b);
    prev = bx;
  }
  const out = runs.filter(r => r.text && r.r > r.x && r.b > r.y).map(r => ({ text: r.text, x: r.x, y: r.y, w: r.r - r.x, h: r.b - r.y }));
  return out.length ? out : whole();
}
// 같은 매대 이름: 같은 줄에서 바로 붙은 조각 + 위아래로 이어지고 가로로 겹치는 줄 (예: '캐릭터인형' / 'ACC' / '/파우치 키링')
function groupLines(lines) {
  const par = lines.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) {
    const p = lines[a], q = lines[b], lh = Math.max(Math.min(p.lh, q.lh), 0.5);
    const hOver = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
    const vGap = Math.max(p.y, q.y) - Math.min(p.y + p.h, q.y + q.h);
    const sameRow = Math.abs((p.y + p.h / 2) - (q.y + q.h / 2)) < lh * 0.5;
    const near = sameRow ? -hOver < lh * 0.35
      : vGap < lh * 0.5 && Math.abs((p.x + p.w / 2) - (q.x + q.w / 2)) < Math.max(p.w, q.w) * 0.6 + lh;
    if (near) par[find(a)] = find(b);
  }
  const m = new Map(); lines.forEach((l, i) => { const r = find(i); if (!m.has(r)) m.set(r, []); m.get(r).push(l); });
  const groups = [...m.values()].map(makeGroup).sort((a, b) => a.y - b.y || a.x - b.x);
  return groups.map((g, i) => ({ id: 'g' + i, ...g }));
}
// 글자 조각들 → 매대명 묶음 하나 (parts = 나누기·합치기용 조각)
// 'rgb(214, 21, 24)' → '#d61518'
function cssHex(c) { const m = String(c || '').match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/); if (m) return m[4] !== undefined && +m[4] === 0 ? '' : '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join(''); return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : ''; }
const topColor = cs => { const n = {}; let best = '', bn = 0; for (const c of cs) if (c && (n[c] = (n[c] || 0) + 1) > bn) { bn = n[c]; best = c; } return best; };
// 예전에 올린 도면(글자 색을 안 남김): 원본 SVG를 한 번 읽어 매대명 칸마다 한글 글자 색을 찾음 (저장 안 함, 화면에서만)
const DW_RED = '#d61518';
async function dwGuessColors(v) {
  const key = v.id + '|' + (v.url || ''); dw.colorCache ||= {};
  if (dw.colorCache[key]) return dw.colorCache[key];
  const p = (async () => {
    const out = {};
    if (!v.url || !(v.groups || []).some(g => !g.color)) return out;
    try {
      const text = await (await fetch(v.url)).text();
      const xml = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = xml.documentElement;
      if (svg.nodeName.toLowerCase() !== 'svg') return out;
      svg.querySelectorAll('script, foreignObject, iframe').forEach(e => e.remove());
      const host = h('div', { style: 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none' });
      const live = document.importNode(svg, true); live.setAttribute('width', v.w); live.setAttribute('height', v.h);
      host.append(live); document.body.append(host);
      const root = live.getBoundingClientRect(), k = v.w / (root.width || v.w), runs = [];
      live.querySelectorAll('text').forEach(t => { const ps = [...t.querySelectorAll('tspan')].filter(x => !x.querySelector('tspan')); for (const el of ps.length ? ps : [t]) {
        if (!el.textContent.trim()) continue; const c = cssHex(getComputedStyle(el).fill); if (!c) continue;
        const r = el.getBoundingClientRect(); runs.push({ x: (r.left - root.left + r.width / 2) * k, y: (r.top - root.top + r.height / 2) * k, c }); } });
      host.remove();
      for (const g of v.groups || []) { if (g.color) continue; const pad = (g.fs || 4) * 0.5;
        const c = topColor(runs.filter(r => r.x >= g.x - pad && r.x <= g.x + g.w + pad && r.y >= g.y - pad && r.y <= g.y + g.h + pad).map(r => r.c));
        if (c) out[g.id] = c; }
    } catch (e) { console.warn('도면 글자 색을 못 읽었어요', e); }
    return out;
  })();
  dw.colorCache[key] = p;
  p.then(r => { p.res = r; if (Object.keys(r).length && dw.vId === v.id && dw.tab !== 'up') renderDwStage(); });
  return p;
}
// 번역 글자 색: 직접 고른 색 → 한글 도면 글자 색 → 빨강
function dwLabColor(g, m, v) { return m?.c || g.color || dw.colorCache?.[v.id + '|' + (v.url || '')]?.res?.[g.id] || DW_RED; }
function makeGroup(ls) {
  ls.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const l of ls) { const last = rows.at(-1); if (last && Math.abs(last.cy - (l.y + l.h / 2)) < l.lh * 0.5) last.parts.push(l); else rows.push({ cy: l.y + l.h / 2, parts: [l] }); }
  const texts = rows.map(r => r.parts.sort((a, b) => a.x - b.x).reduce((acc, p, i, arr) => !i ? p.text : acc + (p.x - (arr[i - 1].x + arr[i - 1].w) > p.lh * 0.25 ? ' ' : '') + p.text, ''));
  const x = Math.min(...ls.map(l => l.x)), y = Math.min(...ls.map(l => l.y));
  const fs = ls.map(l => l.lh).sort((a, b) => a - b)[Math.floor(ls.length / 2)];
  const parts = ls.map(l => ({ text: l.text, x: +l.x.toFixed(2), y: +l.y.toFixed(2), w: +l.w.toFixed(2), h: +l.h.toFixed(2), lh: +(l.lh ?? l.h).toFixed(2), ...(l.ocr ? { ocr: true } : {}), ...(l.c ? { c: l.c } : {}) }));
  const color = topColor(ls.map(l => l.c));
  return { ...(ls.some(l => l.ocr) ? { ocr: true } : {}), ...(color ? { color } : {}), ko: joinLabel(texts), lines: texts, parts, x: +x.toFixed(2), y: +y.toFixed(2), w: +(Math.max(...ls.map(l => l.x + l.w)) - x).toFixed(2), h: +(Math.max(...ls.map(l => l.y + l.h)) - y).toFixed(2), fs: +fs.toFixed(2) };
}
// 줄 잇기: '/'로 끝나거나 시작하면 붙이고, 아니면 띄어쓰기
const joinLabel = ts => ts.reduce((acc, t) => !acc ? t : (acc.endsWith('/') || t.startsWith('/') ? acc + t : acc + ' ' + t), '');

async function uploadDrawing(file) {
  if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') { alert('SVG 파일만 올릴 수 있어요.\n(Illustrator: 파일 → 내보내기 → 다른 이름으로 내보내기 → SVG. 글씨는 윤곽선 만들기 하지 말아주세요)'); return; }
  const id = dw.id, store = state.stores.find(x => x.id === id);
  let an;
  try { toast('도면을 읽는 중…'); an = await analyzeSvg(await file.text()); }
  catch (e) { alert('도면을 읽지 못했어요: ' + e.message); return; }
  if (!an.groups.length && !confirm('도면에서 글자를 하나도 못 읽었어요.\n매대명을 윤곽선 만들기 했다면 번역을 할 수 없어요.\n그래도 올릴까요?')) return;
  const latest = dw.versions.at(-1), redo = latest && !latest.exported; // 아직 안 내보낸 버전이면 그 버전을 바꿈
  const no = redo ? latest.no : (latest?.no || 0) + 1, vId = redo ? latest.id : 'v' + no, ts = Date.now();
  const path = `drawings/${id}/v${no}_${ts}.svg`, basePath = `drawings/${id}/v${no}_${ts}_base.svg`;
  try {
    toast('도면 올리는 중…');
    const typ = { contentType: 'image/svg+xml' };
    await uploadBytes(sRef(st, path), new Blob([an.clean], { type: 'image/svg+xml' }), typ);
    await uploadBytes(sRef(st, basePath), new Blob([an.base], { type: 'image/svg+xml' }), typ);
    const [url, baseUrl] = await Promise.all([getDownloadURL(sRef(st, path)), getDownloadURL(sRef(st, basePath))]);
    if (redo) for (const p of [latest.path, latest.basePath]) if (p) deleteObject(sRef(st, p)).catch(() => { });
    await setDoc(doc(db, 'drawings', id, 'versions', vId), {
      no, fileName: file.name, url, path, baseUrl, basePath, w: an.w, h: an.h, groups: an.groups, lineCount: an.lines,
      memo: redo ? (latest.memo || '') : '', exported: false, uploadedAt: serverTimestamp(), uploadedBy: me(), uploadedByName: myName(),
    });
    await setDoc(doc(db, 'drawings', id), { ...dwStoreInfo(store), storeId: id, latestNo: no, latestExported: false, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true });
    dw.vId = vId;
    toast(`ver.${no} 올렸어요 · 매대명 ${an.groups.length}개 읽음${an.darkKept ? ` (검은 글씨 ${an.darkKept}개는 번역 안 하고 그대로 둠)` : ''}. 다 되면 '내보내기'를 눌러주세요`);
    if (an.ocrN) alert(`윤곽선(모양)으로 된 매대명 ${an.ocrN}곳은 글자 인식으로 읽었어요. 틀린 글자가 있을 수 있어요.\n도면에서 주황 점선 칸을 하나씩 눌러 오른쪽 '고른 매대 이름 고치기'로 확인해 주세요.`);
    else if (an.ocrErr) toast('윤곽선 매대명 글자 인식은 못 했어요: ' + an.ocrErr);
  } catch (e) { toast('올리기 실패: ' + e.message); }
}
$('#dw-export').onclick = async () => {
  const v = curVersion(); if (!v || v.exported) return;
  if (!needArea()) return;
  if (!confirm(`ver.${v.no}을(를) 내보낼까요?\n내보내면 글로벌사업부가 번역할 수 있어요. 고칠 게 생기면 '재업로드'로 다음 버전을 올리면 돼요.`)) return;
  const b = writeBatch(db);
  b.update(doc(db, 'drawings', dw.id, 'versions', v.id), { exported: true, exportedAt: serverTimestamp(), exportedBy: me() });
  addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '내보내기', what: `ver.${v.no}` });
  b.set(doc(db, 'drawings', dw.id), { status: 'final', latestExported: v.no === dw.doc?.latestNo, updatedAt: serverTimestamp() }, { merge: true });
  await b.commit();
  toast(`ver.${v.no}을(를) 내보냈어요. 최종본이면 버전 기록에서 ★를 눌러주세요`);
};
// 다시 편집 (사용자): 내보낸 마지막 버전을 '작성 중'으로 되돌림 → 재업로드하면 같은 버전을 바꿔치기, 다 고치면 다시 '내보내기'
$('#dw-reedit').onclick = async () => {
  const v = curVersion(); if (!v || !v.exported || v.id !== dw.versions.at(-1)?.id) return;
  const others = dw.versions.filter(x => x.exported && x.id !== v.id);
  if (!confirm(`ver.${v.no}을(를) 다시 편집할까요?\n'작성 중'으로 바뀌어서 파일 바꾸기(재업로드)·매대명 묶음을 고칠 수 있어요. 다 고치면 '내보내기'를 다시 눌러 주세요.\n` +
    (others.length ? `다시 내보낼 때까지 도면 번역·온라인 도면·POG에는 ver.${others.at(-1).no}이(가) 보여요.` : '다시 내보낼 때까지 도면 번역·온라인 도면·POG에서 이 도면이 안 보여요.'))) return;
  const ref = doc(db, 'drawings', dw.id, 'versions', v.id), dref = doc(db, 'drawings', dw.id), st0 = dw.doc?.status || 'final';
  const open = async () => { const b = writeBatch(db); b.update(ref, { exported: false }); b.set(dref, { status: others.length ? 'final' : 'draft', latestExported: false, updatedAt: serverTimestamp() }, { merge: true }); await b.commit(); };
  try {
    await open();
    addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '다시 편집 (내보내기 취소)', what: `ver.${v.no}` });
    dwTrack(null, '다시 편집', async () => { const b = writeBatch(db); b.update(ref, { exported: true }); b.set(dref, { status: st0, latestExported: true, updatedAt: serverTimestamp() }, { merge: true }); await b.commit(); }, open);
    toast(`ver.${v.no}을(를) 다시 편집할 수 있어요. 다 고치면 '내보내기'를 눌러 주세요`);
  } catch (e) { alert('바꾸지 못했어요: ' + (e.code || e.message)); }
};
async function starVersion(v) {
  await setDoc(doc(db, 'drawings', dw.id), { finalVersion: v.id, finalNo: v.no, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true });
  addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '★ 최종본으로 정함', what: `ver.${v.no}` });
  toast(`ver.${v.no}을(를) 최종본(★)으로 정했어요. POG에서 이 도면이 보여요`);
}

// 도면 번역 값: 이 버전에 저장한 것 > 다른 버전에서 같은 한국어로 저장한 것 > 사전 자동
function dwRowState(g, vId = dw.vId, trDoc = dw.tr, lang = dw.lang) {
  const m0 = trDoc?.v?.[vId]?.[g.id] || {};
  const m = m0.ko && norm(m0.ko) !== norm(g.ko) ? {} : m0; // 나누기·합치기로 글자가 바뀌었으면 예전 번역은 안 씀
  let prev = '', same = false;
  // 같은 버전에 같은 한글 매대가 여럿이면 하나만 번역해도 모두 같이 (사용자: 겹친 매대를 다 다시 써야 했음)
  if (!m.text) { const hit = Object.entries(trDoc?.v?.[vId] || {}).find(([gid, x]) => gid !== g.id && x?.text && x.ko && norm(x.ko) === norm(g.ko)); if (hit) { prev = hit[1].text; same = true; } }
  if (!m.text && !prev) for (const [vid, map] of Object.entries(trDoc?.v || {})) { if (vid === vId) continue; const hit = Object.values(map || {}).find(x => x?.text && norm(x.ko) === norm(g.ko)); if (hit) { prev = hit.text; break; } }
  const a = autoTranslate(g.ko, lang, ['카테고리']);
  if (!isStaff()) { // 바이어: 사전을 못 읽으니 글사부 화면에서 저장해 둔 최종 번역(pub)을 씀
    const value = m.text || prev || trDoc?.pub?.[vId]?.[g.id] || '';
    return { m, prev, a, value, show: value || g.ko, need: false, status: value ? 'saved' : 'missing' };
  }
  const value = m.text || prev || (a.missing.length ? '' : a.text);
  return { m, prev, same, a, value, show: value || a.text, need: !m.text && !prev && a.missing.length > 0, status: m.text ? 'saved' : prev ? 'prev' : a.missing.length ? 'missing' : 'auto' };
}
// POG 헤더용: 도면 매대 영문 (저장된 번역 없으면 사전 자동이 완전할 때만)
function dwEnglish(ref, lang) {
  const g = { id: ref.gid, ko: ref.ko };
  const s0 = dwRowState(g, ref.vId, tr.dwTr || {}, lang);
  return s0.value || '';
}
function saveDwTr(gid, patch) {
  const id = dw.id, lang = dw.lang, vId = dw.vId, g = curVersion()?.groups.find(x => x.id === gid);
  const k = `dwtr|${id}|${lang}|${vId}|${gid}`;
  const cur = (((dw.tr.v ||= {})[vId] ||= {})[gid] ||= {});
  { const ref = doc(db, 'drawings', id, 'translations', lang), path = new FieldPath('v', vId, gid), b0 = { ...cur }, a0 = { ...cur, ko: g?.ko || '', ...patch };
    const put = val => { ((dw.tr.v ||= {})[vId] ||= {})[gid] = Object.keys(val).length ? { ...val } : {}; delete dw.local?.[k]; return updateDoc(ref, path, Object.keys(val).length ? val : deleteField()); };
    dwTrack(k, `번역 '${g?.ko || ''}'`, () => put(b0), () => put(a0)); }
  logEdit(['drawings', id], k, { vId, gid, area: 'dwtr', lang, field: 'tr', what: g?.ko || '', ...(g ? { x: g.x + g.w / 2, y: g.y + g.h / 2 } : {}) }, { ...cur }, () => dw.local?.[k]);
  Object.assign(cur, { ko: g?.ko || '' }, patch);
  (dw.local ||= {})[k] = { ...cur };
  queueWrite(k, () => setDoc(doc(db, 'drawings', id, 'translations', lang), { lang, v: { [vId]: { [gid]: { ...dw.local[k] } } }, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true }));
}

// 그림: 업로드 화면 = 원본 + 읽은 매대명 표시 / 번역 화면 = 글자 뺀 바탕 + 번역 글자
// 저장 구역(v.crop, SVG 단위 {x,y,w,h}): 바깥 칸(.dw-canvas)은 그 구역 비율, 안쪽 전체 도면(.dw-full)을 밀어서 그 구역만 보이게
const dwCrop = v => { const c = v.crop; return c && c.w > 0 && c.h > 0 ? c : { x: 0, y: 0, w: v.w, h: v.h }; };
function drawingView(v, mode, { onPick, onPickMany, used, selId, picks, onLab, plain, ctx, only, hits, full, seq } = {}) {
  const c = full ? { x: 0, y: 0, w: v.w, h: v.h } : dwCrop(v);
  // 글자 칸이 도면과 꼭 같이 움직이도록 위치·크기를 직접 씀 (style.css가 예전 것이어도 어긋나지 않게)
  const wrap = h('div', { class: 'dw-full', style: `position:absolute;container-type:inline-size;left:${-c.x / c.w * 100}%;top:${-c.y / c.h * 100}%;width:${v.w / c.w * 100}%;height:${v.h / c.h * 100}%` },
    h('img', { src: mode === 'en' ? v.baseUrl : v.url, alt: '', draggable: 'false', style: 'display:block;width:100%;height:100%;max-width:none' }));
  const cropped = c.w < v.w || c.h < v.h;
  const outer = h('div', { class: 'dw-canvas' + (cropped ? ' cropped' : ''), style: `--ar:${(c.w / c.h).toFixed(4)};position:relative;flex-shrink:0;aspect-ratio:${c.w} / ${c.h}${cropped ? ';overflow:hidden' : ''}` }, wrap);
  outer._full = wrap;
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  // 제품 찾기 화살표: 매대가 도면 맨 위쪽이면 화살표가 잘리지 않게 아래에서 가리킴
  const fdBelow = g => (g.y - c.y) / c.h < 0.15 ? ' fd-below' : '';
  if (only) outer.classList.add('fd-only');
  for (const g of v.groups || []) {
    if (mode === 'en') {
      if (!g.color && v.url && !dw.colorCache?.[v.id + '|' + v.url]) dwGuessColors(v);
      const s0 = ctx ? dwRowState(g, ctx.vId, ctx.trDoc, ctx.lang) : dwRowState(g), m = s0.m, sc = m.sc || 1;
      const look = dw.tab === 'on' || !onLab; // 보기만 (온라인 도면·PDF): 점선·끌기 없음
      const el = h('div', { class: 'dw-lab' + (s0.need && !look ? ' need' : '') + ((g.id === selId || dw.msel?.has(g.id)) && !look ? ' on' : '') + (!look && canEdit('drawing-trans') ? ' edit' : ''),
        style: `left:${pct(g.x + g.w / 2 + (m.dx || 0), v.w)};top:${pct(g.y + (m.dy || 0), v.h)};width:${pct(g.w * (m.wd || 1), v.w)};font-size:${(g.fs * 0.82 * sc / v.w * 100).toFixed(4)}cqw;--lc:${dwLabColor(g, m, v)}` },
        (s0.show || g.ko).replace(/ ?\/ ?/g, '/'));
      el.title = g.ko; el.dataset.gid = g.id;
      if (!look) el.addEventListener('pointerdown', e => dragLabel(e, g, wrap, v));
      // 칸 폭 손잡이: 고른 글자 오른쪽 끝 주황 막대를 끌면 폭이 바뀜 (사용자: 칸 폭 조정이 어려움)
      if (!look && canEdit('drawing-trans')) { const hd = h('span', { class: 'dw-wdh', title: '끌어서 칸 폭 바꾸기' }); hd.addEventListener('pointerdown', e => dragWidth(e, g, wrap, v)); el.append(hd); }
      wrap.append(el);
    } else if (only) { if (g.id === only) wrap.append(h('div', { class: 'dw-box fd-on' + fdBelow(g), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko }));
    } else if (!plain) {
      const el = h('div', { 'data-gid': g.id, class: 'dw-box' + (onPick ? ' pick' : '') + (onPick && g.ocr ? ' ocr' : '') + (used?.has(g.id) ? ' used' : '') + (g.id === selId || picks?.has(g.id) ? ' on' : ''),
        style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko });
      if (onPick) el.onclick = () => onPick(g);
      wrap.append(el);
    }
  }
  // 빈 곳을 끌면 네모 안에 걸친 칸을 한꺼번에 고름 (도면 업로드: 묶음 고치기)
  if (onPickMany) wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.dw-box')) return;
    if (e.pointerType === 'touch' && !dw.multiPick) return; // 터치: 한 손가락으로 끌면 화면 이동
    e.preventDefault(); e.dwHandled = true;
    const r0 = wrap.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const band = h('div', { class: 'dw-band' }); wrap.append(band);
    const box = ev => ({ l: Math.min(sx, ev.clientX), t: Math.min(sy, ev.clientY), r: Math.max(sx, ev.clientX), b: Math.max(sy, ev.clientY) });
    const mv = ev => { if (dwTouch.pinch) { band.style.display = 'none'; return; } const b = box(ev), z = ZM(); Object.assign(band.style, { left: (b.l - r0.left) / z + 'px', top: (b.t - r0.top) / z + 'px', width: (b.r - b.l) / z + 'px', height: (b.b - b.t) / z + 'px' }); };
    const up = ev => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); band.remove();
      const b = box(ev); if (dwTouch.pinch || (b.r - b.l < 4 && b.b - b.t < 4)) return;
      const ids = $$('.dw-box', wrap).filter(el => { const q = el.getBoundingClientRect(); return q.right >= b.l && q.left <= b.r && q.bottom >= b.t && q.top <= b.b; }).map(el => el.dataset.gid);
      if (ids.length) onPickMany(ids);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  if (only && mode === 'en') { const g = (v.groups || []).find(x => x.id === only); if (g) wrap.append(h('div', { class: 'dw-box fd-on' + fdBelow(g), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}` })); }
  // 도면 번호 (온라인 도면 🔢): seq = { order: [gid…], onToggle? }. 누르면 다음 번호, 다시 누르면 빠짐
  if (seq) for (const g of v.groups || []) {
    const n = (seq.order || []).indexOf(g.id) + 1;
    if (!n && !seq.onToggle) continue;
    const el = h('div', { 'data-gid': g.id, class: 'dw-box dw-seq' + (n ? ' on' : '') + (seq.onToggle ? ' pick' : ''), style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko },
      n ? h('b', { class: 'dw-seq-n' }, n) : null);
    if (seq.onToggle) el.onclick = e => { e.stopPropagation(); seq.onToggle(g); };
    wrap.append(el);
  }
  // 찾기 결과: 빨간 칸 (누르기는 그 아래 글자로 통과)
  if (hits?.size) for (const g of v.groups || []) if (hits.has(g.id))
    wrap.append(h('div', { class: 'dw-box fd-on dw-find', style: `left:${pct(g.x, v.w)};top:${pct(g.y, v.h)};width:${pct(g.w, v.w)};height:${pct(g.h, v.h)}`, title: g.ko }));
  return outer;
}
const labEl = gid => document.querySelector(`#dw-stage .dw-lab[data-gid="${CSS.escape(gid)}"]`);
// 다시 그리지 않고 글자 하나만 고침 (빠르게)
function refreshLab(g, v = curVersion()) {
  const el = labEl(g.id); if (!el || !v) return; const s0 = dwRowState(g);
  if (el.firstChild?.nodeType === 3) el.firstChild.nodeValue = (s0.show || g.ko).replace(/ ?\/ ?/g, '/');
  el.style.width = `${(g.w * (s0.m.wd || 1) / v.w * 100).toFixed(3)}%`;
  el.classList.toggle('need', s0.need);
}
// 같은 한글 매대도 같이 (같은 버전 같은 이름은 번역을 같이 씀)
function refreshSameKo(g, v = curVersion()) { for (const x of v?.groups || []) if (norm(x.ko) === norm(g.ko)) refreshLab(x, v); }
const clampWd = x => Math.min(5, Math.max(0.3, Math.round(x * 20) / 20));
function setWd(ids, wdOf, label) {
  const v = curVersion(), gs = (v?.groups || []).filter(x => ids.includes(x.id)); if (!gs.length) return;
  dwBatch(label || `칸 폭 ${gs.length}개`, () => gs.forEach(x => saveDwTr(x.id, { wd: clampWd(wdOf(dwRowState(x).m.wd || 1, x)) })));
  gs.forEach(x => refreshLab(x, v));
}
function dragWidth(e, g, wrap, v) {
  if (e.button > 0) return;
  e.stopPropagation(); e.preventDefault(); e.dwHandled = true;
  const ids = dw.msel?.size > 1 && dw.msel.has(g.id) ? [...dw.msel] : [g.id];
  if (!ids.includes(dw.sel) || ids.length === 1) { if (ids.length === 1) { dw.msel = new Set(); dw.sel = g.id; paintDwSel(wrap); } }
  const gs = (v.groups || []).filter(x => ids.includes(x.id)), wd0 = new Map(gs.map(x => [x.id, dwRowState(x).m.wd || 1]));
  const k = v.w / wrap.clientWidth / ZM(), sx = e.clientX, w0 = g.w * wd0.get(g.id), pid = e.pointerId;
  let f = 1;
  const mv = ev => { if (ev.pointerId !== pid) return; f = Math.max(0.1, (w0 + 2 * (ev.clientX - sx) * k) / w0);
    for (const x of gs) { const el = labEl(x.id); if (el) el.style.width = `${(x.w * clampWd(wd0.get(x.id) * f) / v.w * 100).toFixed(3)}%`; } };
  const up = ev => { if (ev.pointerId !== pid) return; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    dw.noClear = Date.now() + 400;
    if (f !== 1) { setWd(ids, (_, x) => wd0.get(x.id) * f, `칸 폭 ${ids.length}개`); renderDwSide(); } };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
// 글자 색 (선택한 글자 모두): 원래 색(한글 도면과 같음) + 몇 가지 + 직접 고르기
const DW_COLORS = ['#d61518', '#000000', '#1d6fd8', '#0a8a43', '#e67e00', '#7b3fb5', '#ffffff'];
function colorControl(ids, ed) {
  const v = curVersion(), gs = (v?.groups || []).filter(x => ids.includes(x.id));
  const cur = gs.map(x => dwRowState(x).m.c || ''), one = cur.every(c => c === cur[0]) ? cur[0] : null;
  const set = c => { dwBatch(`글자 색 ${gs.length}개`, () => gs.forEach(x => saveDwTr(x.id, { c }))); gs.forEach(x => { const el = labEl(x.id); if (el) el.style.setProperty('--lc', dwLabColor(x, { c }, v)); }); renderDwSide(); };
  const orig = gs.length === 1 ? dwLabColor(gs[0], {}, v) : (topColor(gs.map(x => dwLabColor(x, {}, v))) || DW_RED);
  const sw = (c, label, val) => h('button', { class: 'dw-sw' + ((one ?? '#') === val ? ' on' : ''), type: 'button', disabled: !ed, title: label, style: `--sw:${c}`, onclick: () => set(val) }, val === '' ? '원래' : '');
  const pick = h('input', { type: 'color', class: 'dw-swp', disabled: !ed, title: '직접 고르기', value: /^#[0-9a-f]{6}$/i.test(one || '') ? one : orig });
  pick.onchange = () => set(pick.value);
  return h('div', { class: 'se-btns dw-colors' }, h('span', { class: 'nb-l' }, '글자 색'),
    sw(orig, '원래 색 (한글 도면과 같음)', ''), ...DW_COLORS.map(c => sw(c, c, c)), pick);
}
// 칸 폭 조절: − [막대] ＋ (선택한 글자 모두)
function wdControl(ids, ed) {
  const v = curVersion(), gs = (v?.groups || []).filter(x => ids.includes(x.id));
  const vals = gs.map(x => dwRowState(x).m.wd || 1), same = vals.every(x => x === vals[0]);
  const out = h('span', { class: 'mut dw-wdv' }, same ? Math.round(vals[0] * 100) + '%' : '섞임');
  const rg = h('input', { type: 'range', min: 30, max: 400, step: 5, value: Math.round((same ? vals[0] : 1) * 100), disabled: !ed, class: 'dw-wdr' });
  rg.oninput = () => { out.textContent = rg.value + '%'; for (const x of gs) { const el = labEl(x.id); if (el) el.style.width = `${(x.w * rg.value / 100 / v.w * 100).toFixed(3)}%`; } };
  rg.onchange = () => setWd(ids, () => rg.value / 100);
  const step = d => () => { setWd(ids, w => w + d); const nv = dwRowState(gs[0]).m.wd || 1; rg.value = Math.round(nv * 100); out.textContent = (gs.every(x => (dwRowState(x).m.wd || 1) === nv) ? Math.round(nv * 100) + '%' : '섞임'); };
  return h('div', { class: 'se-btns dw-wdc' }, h('span', { class: 'nb-l' }, '칸 폭'),
    h('button', { class: 'btn small', type: 'button', disabled: !ed, title: '좁게', onclick: step(-0.1) }, '－'), rg,
    h('button', { class: 'btn small', type: 'button', disabled: !ed, title: '넓게', onclick: step(0.1) }, '＋'), out);
}
function dragLabel(e, g, wrap, v) {
  const el0 = e.currentTarget, pick = () => { if (!dw.msel?.has(g.id)) dw.msel = new Set(); dw.sel = g.id; renderDwSide(); paintDwSel(wrap); };
  // 여러 개 고르기 (사용자): Shift·Ctrl(⌘)+클릭, 터치는 '여러 글자 고르기'를 켜고 톡
  if (e.shiftKey || e.ctrlKey || e.metaKey || dw.multiLab) { e.preventDefault(); e.dwHandled = true; toggleDwSel(g.id); paintDwSel(wrap); return; }
  if (e.pointerType === 'touch') { dwLongPress(e, g, wrap, v, pick); return; } // 터치: 톡 = 고르기, 꾹 누르면 떠올라서 끌기 (아래 손가락 규칙)
  pick();
  if (!canEdit('drawing-trans')) return;
  e.preventDefault(); e.dwHandled = true;
  const el = e.currentTarget, m0 = dwRowState(g).m, k = v.w / wrap.clientWidth / ZM(), sx = e.clientX, sy = e.clientY, dx0 = m0.dx || 0, dy0 = m0.dy || 0, pid = e.pointerId;
  let dx = dx0, dy = dy0, moved = false;
  // 고른 글자가 여럿이면 같이 옮김
  const mates = dw.msel?.size > 1 && dw.msel.has(g.id) ? (v.groups || []).filter(x => x.id !== g.id && dw.msel.has(x.id)).map(x => { const m = dwRowState(x).m; return { x, el: wrap.querySelector(`.dw-lab[data-gid="${CSS.escape(x.id)}"]`), dx: m.dx || 0, dy: m.dy || 0 }; }) : [];
  const put = (a, b) => { el.style.left = `${((g.x + g.w / 2 + a) / v.w * 100).toFixed(3)}%`; el.style.top = `${((g.y + b) / v.h * 100).toFixed(3)}%`;
    for (const o of mates) if (o.el) { o.el.style.left = `${((o.x.x + o.x.w / 2 + o.dx + a - dx0) / v.w * 100).toFixed(3)}%`; o.el.style.top = `${((o.x.y + o.dy + b - dy0) / v.h * 100).toFixed(3)}%`; } };
  const mv = ev => {
    if (ev.pointerId !== pid) return;
    if (dwTouch.pinch) { put(dx0, dy0); moved = false; return; } // 두 손가락이 되면 옮기기 취소
    dx = dx0 + (ev.clientX - sx) * k; dy = dy0 + (ev.clientY - sy) * k; moved = true; put(dx, dy);
  };
  const up = ev => { if (ev.pointerId !== pid) return; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); dw.noClear = Date.now() + 400; if (moved && !dwTouch.pinch) dwBatch(mates.length ? `글자 ${mates.length + 1}개 옮김` : '', () => { saveDwTr(g.id, { dx: +dx.toFixed(2), dy: +dy.toFixed(2) }); for (const o of mates) saveDwTr(o.x.id, { dx: +(o.dx + dx - dx0).toFixed(2), dy: +(o.dy + dy - dy0).toFixed(2) }); }); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
function renderDwStage() {
  const box = $('#dw-stage'), v = curVersion(); if (!box) return;
  if (!v) {
    box.replaceChildren(h('div', { class: 'upload-rule' }, h('b', {}, '업로드 파일은 SVG 파일'), ' · ', h('b', {}, '글씨는 윤곽선 만들기 하지 말아주세요'),
      h('div', { class: 'mut' }, canEdit('drawing') ? "평수를 적고, 한글 도면 SVG 파일을 여기에 끌어다 놓거나 위의 '도면 파일 올리기'를 눌러주세요." : 'VMD실이 아직 도면을 올리지 않았어요.')));
    return;
  }
  const en = dw.tab !== 'up' && !dw.showKo;
  const legend = dw.tab === 'up'
    ? h('div', { class: 'dw-legend' }, `파란 칸 = 사이트가 읽은 매대명 ${v.groups?.length || 0}개. 윤곽선(모양)으로 된 색 매대명은 올릴 때 글자 인식으로 읽어서 주황 점선 칸으로 보여요(틀릴 수 있으니 확인).${canEdit('drawing') ? ' 칸을 누르거나 빈 곳을 끌어서 여러 칸을 고르고, 오른쪽에서 합치기(한 매대로)·나누기를 해요.' : ''}`,
      !v.groups?.length ? h('span', { class: 'warn' }, ' 글자를 하나도 못 읽었어요!') : null,
      canEdit('drawing') && HAS_TOUCH ? h('button', { class: 'btn small dw-multi' + (dw.multiPick ? ' primary' : ''), type: 'button', onclick: () => { dw.multiPick = !dw.multiPick; renderDwStage(); } },
        dw.multiPick ? '☑ 여러 칸 고르는 중 (끄기)' : '☐ 여러 칸 고르기') : null)
    : dw.tab === 'on' ? h('div', { class: 'dw-legend' }, `${$('#dw-ver').textContent} · ${en ? dw.lang : '한국어'}`)
    : h('div', { class: 'dw-legend' }, en ? (HAS_TOUCH ? '글자를 꾹 누르면 살짝 떠올라요 → 그대로 끌어서 옮겨요. 톡 누르면 오른쪽에서 고쳐요. 두 손가락으로 확대. 회색 점선 = 아직 번역 안 된 글자' : '글자를 끌어서 옮길 수 있어요. 누르면 오른쪽에서 고쳐요. Shift·Ctrl+클릭으로 여러 개 골라 칸 폭·크기를 같이 바꿔요. 회색 점선 = 아직 번역 안 된 글자') : '한글 원본이에요.');
  const pickable = dw.tab === 'up' && canEdit('drawing');
  if (dw.tab === 'tr' && en && HAS_TOUCH && canEdit('drawing-trans')) legend.append(' ', h('button', { class: 'btn small dw-multi' + (dw.multiLab ? ' primary' : ''), type: 'button', onclick: () => { dw.multiLab = !dw.multiLab; renderDwStage(); } },
    dw.multiLab ? '☑ 여러 글자 고르는 중 (끄기)' : '☐ 여러 글자 고르기'));
  box.classList.toggle('nopan', pickable && !dw.cropping && !!dw.multiPick); // 터치: 네모 그리기 중에는 한 손가락 = 그리기
  if (pickable && dw.cropping) { renderCropStage(box, v); return; }
  const hits = pickable ? null : dwFindHits(v);
  // 도면 번호 (온라인 도면, 직원): 🔢 번호 매기기를 켜면 누르는 순서대로 1, 2, 3… 다시 누르면 빠짐
  const seqOn = dw.tab === 'on' && isStaff();
  if (seqOn) subDwSeq(v);
  // 번호 매기는 동안은 화면에서만 바꾸고(다시 그리지 않음), '💾 저장'을 눌러야 저장 (사용자: 누를 때마다 저장하니 느림)
  if (dw.seqMode && !dw.seqDraft) dw.seqDraft = [...(dw.seq || [])];
  const order = dw.seqMode ? dw.seqDraft : dw.seq;
  const seq = seqOn && dw.seqMode ? { order: order || [], onToggle: dw.seqMode ? g => toggleSeq(g) : null } : null;
  if (seq && dw.seqMode) legend.append(h('span', { class: 'dw-seq-bar' }, ' · 🔢 번호 매기는 중: 매대를 누르는 순서대로 1, 2, 3… 다시 누르면 빠져요. ',
    h('span', { id: 'dw-seq-n' }), ' ',
    h('button', { class: 'btn small primary', id: 'dw-seq-save', onclick: () => saveSeq(v) }, '💾 저장'), ' ',
    h('button', { class: 'btn small ghost', onclick: () => { dw.seqDraft = [...(dw.seq || [])]; paintSeq(); } }, '처음대로'), ' ',
    h('button', { class: 'btn small ghost', onclick: () => { if (confirm('번호를 모두 지울까요? (저장을 눌러야 반영돼요)')) { dw.seqDraft = []; paintSeq(); } } }, '모두 지우기')));
  const view = drawingView(v, en ? 'en' : 'ko', pickable ? { picks: dwPicks(), onPick: g => togglePick(g.id), onPickMany: ids => { const p = dwPicks(); ids.forEach(i => p.add(i)); paintPicks(); renderDwSide(); } } : { selId: dw.sel, onLab: dw.tab === 'tr', plain: dw.tab !== 'up', hits, seq });
  box.replaceChildren(legend, view);
  if (dw.tab === 'on' && !dw.seqMode) dwPogHits(view._full, v, en);
  dwZoomApply();
  if (seq && dw.seqMode) paintSeq();
  if (hits && dwf.jump) { dwf.jump = false; setTimeout(() => $('.dw-find', box)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 30); }
}
// 확대·축소: Alt + 마우스 휠 (마우스가 있는 곳을 중심으로). 툴바 '🔍 n%'를 누르면 원래 크기
function dwZoomApply() {
  const z = dw.zoom || 1, cv = $('#dw-stage > .dw-canvas');
  if (cv) Object.assign(cv.style, z === 1 ? { width: '', maxWidth: '' } : { width: `calc(min(100%, 1200px) * ${z})`, maxWidth: 'none' });
  const b = $('#dw-zoom'); if (b) { b.textContent = `🔍 ${Math.round(z * 100)}%`; b.classList.toggle('hidden', !cv); }
  $$('.dw-zbtn').forEach(x => x.classList.toggle('hidden', !cv));
}
$('#dw-stage').addEventListener('wheel', e => {
  if (!e.altKey) return;
  const cv = $('#dw-stage > .dw-canvas'); if (!cv) return;
  e.preventDefault();
  const st = $('#dw-stage'), r = cv.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
  dw.zoom = Math.min(8, Math.max(0.5, (dw.zoom || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1;
  dwZoomApply();
  const r2 = cv.getBoundingClientRect();
  const z = ZM(); st.scrollLeft += (r2.left + fx * r2.width - e.clientX) / z; st.scrollTop += (r2.top + fy * r2.height - e.clientY) / z;
}, { passive: false });
$('#dw-zoom').onclick = () => { dw.zoom = 1; dwZoomApply(); };
// ＋ / － 버튼 (터치 화면에서 한 손으로 · 사용자)
const dwZoomStep = f => { const st = $('#dw-stage'), cv = $('#dw-stage > .dw-canvas'); if (!cv) return;
  const r = st.getBoundingClientRect(), mx = r.left + r.width / 2, my = r.top + r.height / 2, c0 = cv.getBoundingClientRect(), fx = (mx - c0.left) / c0.width, fy = (my - c0.top) / c0.height;
  dw.zoom = Math.min(8, Math.max(0.5, (dw.zoom || 1) * f)); if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1; dwZoomApply();
  const c1 = cv.getBoundingClientRect(), z = ZM(); st.scrollLeft += (c1.left + fx * c1.width - mx) / z; st.scrollTop += (c1.top + fy * c1.height - my) / z; };
$('#dw-zin').onclick = () => dwZoomStep(1.3);
$('#dw-zout').onclick = () => dwZoomStep(1 / 1.3);
/* 터치 화면 손가락 규칙 (도면 업로드·번역·온라인 · 사용자)
   한 손가락으로 쓸기: 아이패드 기본 스크롤 (미끄러지는 느낌 그대로, 사용자: 버벅임)
   두 손가락: 벌리면 확대·오므리면 축소·끌면 이동. 움직이는 동안은 그림처럼 키우기만(transform) 하고 손을 떼면 한 번만 실제 크기 맞춤
   번역 글자: 톡 = 고르기, 꾹(0.35초) 누르면 살짝 떠오르고 그대로 끌면 옮겨짐 (사용자: 글자 옮기는 법을 모르겠음)
   여러 칸 고르기·저장 구역 정하기를 켰을 때는 한 손가락이 네모 그리기 (#dw-stage.nopan) */
const dwTouch = { pinch: null, lab: null, moved: false };
function dwLongPress(e, g, wrap, v, pick) {
  const el = e.currentTarget, L = { g, el, wrap, v, pick, sx: e.clientX, sy: e.clientY, active: false, moved: false, dx: 0, dy: 0 };
  const m0 = dwRowState(g).m; L.dx0 = m0.dx || 0; L.dy0 = m0.dy || 0; L.dx = L.dx0; L.dy = L.dy0;
  if (canEdit('drawing-trans')) L.timer = setTimeout(() => { if (dwTouch.lab !== L) return; L.active = true; pick(); el.classList.add('lift'); navigator.vibrate?.(12); }, 300);
  dwTouch.lab = L;
}
{
  const st = $('#dw-stage');
  const cvOf = () => $('#dw-stage > .dw-canvas');
  const two = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 });
  const putLab = (L, a, b) => { L.el.style.left = `${((L.g.x + L.g.w / 2 + a) / L.v.w * 100).toFixed(3)}%`; L.el.style.top = `${((L.g.y + b) / L.v.h * 100).toFixed(3)}%`; };
  const dropLab = (save) => {
    const L = dwTouch.lab; if (!L) return; dwTouch.lab = null; clearTimeout(L.timer); L.el.classList.remove('lift');
    if (L.pan) dwTouch.moved = true, setTimeout(() => { dwTouch.moved = false; }, 350);
    else if (!L.active && save) L.pick(); // 톡 = 고르기 (쓸어서 화면을 옮긴 것은 고르지 않음)
    if (L.active && L.moved) { if (save) saveDwTr(L.g.id, { dx: +L.dx.toFixed(2), dy: +L.dy.toFixed(2) }); else putLab(L, L.dx0, L.dy0); }
  };
  st.addEventListener('touchstart', e => {
    if (e.touches.length === 1) { const L = dwTouch.lab; if ((L && L.el.contains(e.target)) || e.target.closest?.('.dw-crop-rect')) e.preventDefault(); return; } // 글자 위: 화면 이동은 앱이 대신 (아래 touchmove)
    if (e.touches.length < 2) return;
    dropLab(false); // 두 손가락이 되면 글자 옮기기 취소
    const cv = cvOf(); if (!cv) return;
    const m = two(e.touches), r = cv.getBoundingClientRect();
    dwTouch.pinch = { z0: dw.zoom || 1, d0: m.d, x0: m.x, y0: m.y, r0: r, s: 1, m, zm: ZM() };
    cv.style.transformOrigin = `${(m.x - r.left) / dwTouch.pinch.zm}px ${(m.y - r.top) / dwTouch.pinch.zm}px`;
    cv.style.willChange = 'transform';
    dwTouch.moved = true;
  }, { passive: false });
  st.addEventListener('touchmove', e => {
    const p = dwTouch.pinch;
    if (p && e.touches.length >= 2) {
      e.preventDefault(); // 기본 스크롤 대신 직접 확대·이동
      const cv = cvOf(); if (!cv) return;
      const m = two(e.touches);
      p.s = Math.min(8, Math.max(0.5, p.z0 * m.d / p.d0)) / p.z0; p.m = m;
      cv.style.transform = `translate(${(m.x - p.x0) / p.zm}px, ${(m.y - p.y0) / p.zm}px) scale(${p.s})`;
      return;
    }
    const L = dwTouch.lab; if (!L || e.touches.length !== 1) return;
    const t = e.touches[0];
    e.preventDefault();
    if (!L.active) { // 꾹 누르기 전에 움직이면 그냥 화면 이동 (글자 위는 touch-action: none이라 직접 스크롤)
      if (!L.pan && Math.hypot(t.clientX - L.sx, t.clientY - L.sy) > 8) { clearTimeout(L.timer); L.pan = { x: t.clientX, y: t.clientY }; }
      if (L.pan) { const z = L.zm || (L.zm = ZM()); st.scrollLeft -= (t.clientX - L.pan.x) / z; st.scrollTop -= (t.clientY - L.pan.y) / z; L.pan = { x: t.clientX, y: t.clientY }; }
      return;
    }
    const k = L.v.w / L.wrap.getBoundingClientRect().width;
    L.dx = L.dx0 + (t.clientX - L.sx) * k; L.dy = L.dy0 + (t.clientY - L.sy) * k; L.moved = true; putLab(L, L.dx, L.dy);
  }, { passive: false });
  const end = e => {
    const p = dwTouch.pinch;
    if (p && e.touches.length < 2) { // 손을 떼면 한 번만 실제 크기로 맞추고, 손가락 가운데 자리가 그대로 오게 스크롤
      dwTouch.pinch = null;
      const cv = cvOf();
      if (cv) {
        const fx = (p.x0 - p.r0.left) / p.r0.width, fy = (p.y0 - p.r0.top) / p.r0.height;
        cv.style.transform = ''; cv.style.transformOrigin = ''; cv.style.willChange = '';
        dw.zoom = p.z0 * p.s; if (Math.abs(dw.zoom - 1) < 0.04) dw.zoom = 1; dwZoomApply();
        const r = cv.getBoundingClientRect(), z = ZM();
        st.scrollLeft += (r.left + fx * r.width - p.m.x) / z; st.scrollTop += (r.top + fy * r.height - p.m.y) / z;
      }
      setTimeout(() => { dwTouch.moved = false; }, 350);
    }
    if (!e.touches.length) dropLab(e.type === 'touchend');
  };
  st.addEventListener('touchend', end); st.addEventListener('touchcancel', end);
  // 두 손가락을 쓴 뒤 손을 떼면 칸이 눌린 것으로 치지 않음
  st.addEventListener('click', e => { if (dwTouch.moved) { e.stopPropagation(); e.preventDefault(); dwTouch.moved = false; } }, true);
}

// 저장 구역 정하기 (도면 업로드, VMD): 전체 도면 위를 끌어서 남길 곳을 네모로. 온라인 도면·번역·POG·제품 찾기·PDF 모두 그 구역만 보임
function renderCropStage(box, v) {
  dw.cropDraft ||= { ...dwCrop(v) };
  const view = drawingView(v, 'ko', { plain: true, full: true }), full = view._full;
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  /* 저장 구역 네모 (사용자: 끌 때마다 새 네모가 생겨서 이상한 구역이 잡혔음)
     - 네모 안을 끌면 옮기기, 모서리·변의 손잡이를 끌면 그쪽만 늘이고 줄이기 (반대쪽은 그대로)
     - 새로 그리기: 마우스로 네모 밖을 끌 때만. 손가락으로 네모 밖을 쓸면 화면 이동, 두 손가락은 확대
     - 손을 떼기 전에 다른 손가락이 닿으면 그 동작은 취소 */
  const rect = h('div', { class: 'dw-crop-rect' });
  const HS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  HS.forEach(k2 => rect.append(h('i', { class: 'dw-crop-h h-' + k2, 'data-h': k2 })));
  const paint = () => { const d = dw.cropDraft; Object.assign(rect.style, { left: pct(d.x, v.w), top: pct(d.y, v.h), width: pct(d.w, v.w), height: pct(d.h, v.h) }); };
  full.append(rect); paint();
  const minW = v.w * 0.03, minH = v.h * 0.03;
  full.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const hd = e.target.closest('.dw-crop-h')?.dataset.h, inRect = !hd && e.target.closest('.dw-crop-rect');
    if (!hd && !inRect && e.pointerType === 'touch') return; // 손가락: 네모 밖은 화면 이동
    e.preventDefault(); e.dwHandled = true;
    const r0 = full.getBoundingClientRect(), k = v.w / r0.width, pid = e.pointerId, d0 = { ...dw.cropDraft };
    const at = ev => ({ x: Math.min(v.w, Math.max(0, (ev.clientX - r0.left) * k)), y: Math.min(v.h, Math.max(0, (ev.clientY - r0.top) * k)) });
    const s = at(e); let stop = false;
    const mv = ev => {
      if (ev.pointerId !== pid || stop) return;
      const p = at(ev), ddx = p.x - s.x, ddy = p.y - s.y;
      if (hd) {
        let x0 = d0.x, y0 = d0.y, x1 = d0.x + d0.w, y1 = d0.y + d0.h;
        if (hd.includes('w')) x0 = Math.min(x1 - minW, Math.max(0, x0 + ddx));
        if (hd.includes('e')) x1 = Math.max(x0 + minW, Math.min(v.w, x1 + ddx));
        if (hd.includes('n')) y0 = Math.min(y1 - minH, Math.max(0, y0 + ddy));
        if (hd.includes('s')) y1 = Math.max(y0 + minH, Math.min(v.h, y1 + ddy));
        dw.cropDraft = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      } else if (inRect) {
        dw.cropDraft = { ...d0, x: Math.min(v.w - d0.w, Math.max(0, d0.x + ddx)), y: Math.min(v.h - d0.h, Math.max(0, d0.y + ddy)) };
      } else dw.cropDraft = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(ddx), h: Math.abs(ddy) };
      paint();
    };
    const other = ev => { if (ev.pointerId !== pid) { stop = true; dw.cropDraft = d0; paint(); } }; // 두 번째 손가락 = 취소
    const up = ev => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pointerdown', other, true);
      if (dw.cropDraft.w < minW || dw.cropDraft.h < minH) { dw.cropDraft = d0; paint(); } // 너무 작게 그리면 그대로
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('pointerdown', other, true);
  });
  const done = () => { dw.cropping = false; dw.cropDraft = null; renderDwStage(); renderDwSide(); };
  const save = async crop => {
    try { await updateDoc(doc(db, 'drawings', dw.id, 'versions', v.id), { crop: crop ? Object.fromEntries(Object.entries(crop).map(([k2, n]) => [k2, +n.toFixed(2)])) : deleteField() }); toast(crop ? '저장 구역을 정했어요' : '전체 도면으로 되돌렸어요');
    { const ref = doc(db, 'drawings', dw.id, 'versions', v.id), b0 = v.crop ? { ...v.crop } : null, a0 = crop ? { ...crop } : null;
      dwTrack(null, '저장 구역', () => updateDoc(ref, { crop: b0 || deleteField() }), () => updateDoc(ref, { crop: a0 || deleteField() })); } addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: crop ? '저장 구역 정함' : '저장 구역 없앰 (전체)' }); done(); }
    catch (e) { toast('저장하지 못했어요: ' + (e.code || e.message)); }
  };
  dw.cropSave = save;
  box.replaceChildren(h('div', { class: 'dw-legend dw-crop-bar' },
    h('b', {}, '✂ 저장 구역 정하기'), HAS_TOUCH
      ? ' · 주황 네모의 모서리·변 동그라미를 끌어서 크기를, 네모 안을 끌어서 위치를 맞춰요. 네모 밖은 온라인 도면·번역·POG·PDF에서 안 보여요 (지워지지는 않아요).'
      : ' · 주황 네모의 모서리·변 동그라미를 끌어서 크기를, 네모 안을 끌어서 위치를 맞춰요. 네모 밖을 끌면 새로 그려요. 네모 밖은 온라인 도면·번역·POG·PDF에서 안 보여요 (지워지지는 않아요).',
    h('span', { class: 'se-btns' }, h('button', { class: 'btn small primary', onclick: () => save(dw.cropDraft) }, '이 구역으로 저장'),
      v.crop ? h('button', { class: 'btn small ghost', onclick: () => save(null) }, '전체로 되돌리기') : null,
      h('button', { class: 'btn small ghost', onclick: done }, '취소'))), view);
  dwZoomApply();
}
function subDwSeq(v) {
  const key = dw.id + '|' + v.id; if (dw.seqKey === key) return;
  dw.seqUnsub?.(); dw.seqKey = key; dw.seq = [];
  dw.seqUnsub = onSnapshot(doc(db, 'drawings', dw.id, 'seq', v.id), d => {
    if (dw.seqKey !== key) return;
    dw.seq = d.exists() ? (d.data().order || []) : [];
    if (dw.seqMode) paintSeq(); else renderDwStage(); // 번호 매기는 중이면 다시 그리지 않음
  }, () => { });
}
const seqDirty = () => dw.seqMode && JSON.stringify(dw.seqDraft || []) !== JSON.stringify(dw.seq || []);
// 화면의 번호만 다시 씀 (도면은 그대로)
function paintSeq() {
  const o = dw.seqDraft || [];
  $$('#dw-stage .dw-seq').forEach(el => {
    const n = o.indexOf(el.dataset.gid) + 1;
    el.classList.toggle('on', !!n);
    let b = el.querySelector('.dw-seq-n');
    if (n) { if (!b) el.append(b = h('b', { class: 'dw-seq-n' })); b.textContent = n; }
    else if (b) el.removeChild(b);
  });
  const c = $('#dw-seq-n'); if (c) c.textContent = `지금 ${o.length}개${seqDirty() ? ' · 저장 안 됨' : ' · 저장됨'}`;
  const sv = $('#dw-seq-save'); if (sv) sv.disabled = !seqDirty();
}
function toggleSeq(g) { const o = dw.seqDraft ||= [], i = o.indexOf(g.id); if (i >= 0) o.splice(i, 1); else o.push(g.id); paintSeq(); }
async function saveSeq(v) {
  const order = [...(dw.seqDraft || [])];
  try {
    await setDoc(doc(db, 'drawings', dw.id, 'seq', v.id), { order, vId: v.id, updatedAt: serverTimestamp(), updatedBy: me() });
    dw.seq = order; paintSeq(); toast(`번호 ${order.length}개를 저장했어요`);
  } catch (e) { alert('번호를 저장하지 못했어요: ' + (e.code || e.message)); }
}
// 저장 안 한 번호가 있으면 물어봄 (번호 매기기를 끌 때)
async function leaveSeq() {
  if (seqDirty() && confirm('저장 안 한 번호가 있어요. 저장할까요?\n(취소를 누르면 저장하지 않고 버려요)')) { const v = curVersion(); if (v) await saveSeq(v); }
  dw.seqMode = false; dw.seqDraft = null; $('#dw-seqbtn')?.classList.remove('primary');
}
$('#dw-seqbtn').onclick = async () => { if (dw.seqMode) await leaveSeq(); else { dw.seqMode = true; dw.seqDraft = null; $('#dw-seqbtn').classList.add('primary'); } renderDwStage(); };
window.addEventListener('beforeunload', e => { if (seqDirty()) { e.preventDefault(); e.returnValue = ''; } });
// 도면 찾기: 매대명(한글·번역) + 제품(그 매장 최종 POG에서 그 제품이 있는 페이지의 '도면에서 고르기' 매대)
function dwFindHits(v) {
  const q = findNorm($('#dw-find').value), n = $('#dw-find-n');
  if (!q) { n.textContent = ''; return null; }
  const hits = new Set();
  for (const g of v.groups || []) if (findNorm(g.ko).includes(q) || findNorm(dwRowState(g).show).includes(q)) hits.add(g.id);
  let items = 0;
  if (dwf.pog === undefined) loadDwFindPog();
  for (const f of dwf.pog?.fixtures || []) {
    const its = (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q));
    const fxHit = findNorm([f.teamName, f.fixtureType].join('|')).includes(q);
    if (!its.length && !fxHit) continue;
    const r = f.drawingRef; if (!r || r.storeId !== dw.id) continue;
    const g = (v.groups || []).find(x => r.vId === v.id ? x.id === r.gid : x.ko === r.ko);
    if (g) { hits.add(g.id); items += its.length; }
  }
  n.textContent = hits.size ? `매대 ${hits.size}곳${items ? ` · 제품 ${items}개` : ''}` : (dwf.pog === null ? '없어요' : dwf.pog ? '없어요' : '찾는 중…');
  n.classList.toggle('none', !hits.size);
  return hits;
}
// 온라인 도면: POG 페이지가 연결된 매대를 누르면 그 POG 페이지 팝업 (사용자)
function dwPogHits(wrap, v, en) {
  if (dwf.pog === undefined) { loadDwFindPog(); return; }
  if (!dwf.pog) return;
  const pog = state.pogs.find(p => p.id === dwf.pog.id); if (!pog) return;
  const byG = new Map();
  for (const f of composeFx(dwf.pog.fixtures)) {
    const r = f.drawingRef; if (!r || r.storeId !== dw.id) continue;
    const g = (v.groups || []).find(x => r.vId === v.id ? x.id === r.gid : norm(x.ko) === norm(r.ko)); if (!g) continue;
    (byG.get(g.id) || byG.set(g.id, []).get(g.id)).push(f);
  }
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  for (const g of v.groups || []) {
    const fxs = byG.get(g.id); if (!fxs) continue;
    const pad = g.fs * 0.3;
    const el = h('div', { class: 'dw-pogbox', title: T('누르면 연결된 POG 페이지를 보여줘요', 'Tap to see the POG page'),
      style: `left:${pct(g.x - pad, v.w)};top:${pct(g.y - pad, v.h)};width:${pct(g.w + pad * 2, v.w)};height:${pct(g.h + pad * 2, v.h)}` });
    el.onclick = e => { e.stopPropagation(); showPogPopup(pog, fxs, en ? dw.lang : 'ko', `POG · ${fxs.map(displayName).join(', ')}`); };
    wrap.append(el);
  }
}
// 이 매장의 최종 POG 페이지를 한 번만 읽어 둠 (제품·카테고리 찾기용)
async function loadDwFindPog() {
  const id = dw.id, st = dwStores().find(x => x.id === id);
  const p = state.pogs.filter(p => p.status === 'final' && (p.storeId === id || (st?.code && String(p.storeCode) === String(st.code))))
    .sort((a, b) => (b.finalizedAt?.toMillis?.() || 0) - (a.finalizedAt?.toMillis?.() || 0))[0];
  dwf.pog = p ? false : null;
  if (!p) return;
  try {
    const s = await getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), orderBy('order')));
    if (dw.id !== id) return;
    dwf.pog = { id: p.id, fixtures: s.docs.map(d => ({ id: d.id, ...d.data() })) };
  } catch { dwf.pog = null; }
  if ($('#dw-find').value.trim() || dw.tab === 'on') renderDwStage();
}
let dwFindT = 0;
$('#dw-find').addEventListener('input', () => { clearTimeout(dwFindT); dwFindT = setTimeout(() => { dwf.jump = true; renderDwStage(); }, 250); });
$('#dw-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); dwf.jump = true; renderDwStage(); } });
/* ---------- 도면 되돌리기 (사용자): Ctrl+Z / Ctrl+Y, 툴바 ↶ ↷ ----------
   도면 업로드: 매대명 묶음(합치기·나누기·지우기)·저장 구역·메모·평수 / 도면 번역: 번역 글자·위치·크기.
   한 단계 = { key, t, undo(), redo(), label }. 같은 칸을 1.5초 안에 계속 고치면 한 단계 (처음 값으로 되돌림). 다른 도면을 열면 비움 */
const dwu = { steps: [], redo: [], id: null };
function dwTrack(key, label, undoFn, redoFn) {
  if (dwu.busy) return;
  if (dwu.id !== dw.id) { dwu.steps = []; dwu.redo = []; dwu.id = dw.id; }
  const last = dwu.steps.at(-1), now = Date.now();
  if (last && key && last.key === key && now - last.t < 1500) { last.t = now; last.redo = redoFn; }
  else { dwu.steps.push({ key, t: now, label, undo: undoFn, redo: redoFn }); if (dwu.steps.length > 100) dwu.steps.shift(); }
  dwu.redo = []; dwUndoBtns();
}
// 여러 번 저장을 되돌리기 한 번으로 묶음 (여러 글자 한꺼번에 고칠 때)
function dwBatch(label, fn) {
  if (dwu.busy) { fn(); return; }
  if (dwu.id !== dw.id) { dwu.steps = []; dwu.redo = []; dwu.id = dw.id; }
  const n0 = dwu.steps.length; fn();
  const add = dwu.steps.splice(n0);
  if (add.length < 2) { dwu.steps.push(...add); return; }
  dwu.steps.push({ key: 'batch|' + Date.now(), t: 0, label: label || add[0].label,
    undo: async () => { for (const x of [...add].reverse()) await x.undo(); }, redo: async () => { for (const x of add) await x.redo(); } });
  dwUndoBtns();
}
// 도면 번역 글자 여러 개 고르기 (사용자: 여러 칸 칸 폭을 같이 바꾸기)
function dwSelIds() { return dw.msel?.size ? [...dw.msel] : (dw.sel ? [dw.sel] : []); }
function toggleDwSel(id) {
  const s = dw.msel?.size ? dw.msel : new Set(dw.sel ? [dw.sel] : []);
  s.has(id) ? s.delete(id) : s.add(id);
  dw.msel = s; dw.sel = s.has(id) ? id : ([...s].at(-1) || null);
  if (s.size <= 1) dw.msel = new Set();
  renderDwSide();
}
function clearDwSel() { dw.msel = new Set(); dw.sel = null; paintDwSel(); renderDwSide(); }
function paintDwSel(root = document.querySelector('#dw-stage')) {
  if (!root) return; const ids = new Set(dwSelIds());
  root.querySelectorAll('.dw-lab[data-gid]').forEach(x => x.classList.toggle('on', ids.has(x.dataset.gid)));
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && dw.tab === 'tr' && dw.msel?.size && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) clearDwSel(); });
async function dwDoUndo(redo = false) {
  if (dwu.busy || dwu.id !== dw.id) return;
  const from = redo ? dwu.redo : dwu.steps, to = redo ? dwu.steps : dwu.redo;
  const st = from.pop(); if (!st) { toast(redo ? '다시 할 것이 없어요' : '되돌릴 것이 없어요'); return; }
  dwu.busy = true;
  try { await flushWrites(); await (redo ? st.redo() : st.undo()); to.push(st); toast(`${redo ? '다시 했어요' : '되돌렸어요'}: ${st.label} (${redo ? 'Ctrl+Y' : 'Ctrl+Z'})`); }
  catch (e) { from.push(st); alert('되돌리지 못했어요: ' + (e.code || e.message)); }
  finally { dwu.busy = false; dwUndoBtns(); }
}
function dwUndoBtns() {
  const ok = dw.tab === 'up' ? canEdit('drawing') : dw.tab === 'tr' && canEdit('drawing-trans');
  $('#dw-undo').classList.toggle('hidden', !ok); $('#dw-redo').classList.toggle('hidden', !ok);
  $('#dw-undo').disabled = !dwu.steps.length || dwu.id !== dw.id; $('#dw-redo').disabled = !dwu.redo.length || dwu.id !== dw.id;
}
$('#dw-undo').onclick = () => dwDoUndo(false);
$('#dw-redo').onclick = () => dwDoUndo(true);
document.addEventListener('keydown', e => {
  if (!['dw-up', 'dw-tr'].includes(state.view) || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return; // 글 쓰는 중이면 그 칸의 되돌리기
  if ($('#modal-root')?.children.length) return;
  e.preventDefault(); dwDoUndo(k === 'y' || e.shiftKey);
});
// 도면 손으로 끌기: 마우스 휠(가운데 버튼)을 누른 채 움직이면 화면이 따라 움직임 (도면 위치는 그대로)
$('#dw-stage').addEventListener('mousedown', e => {
  if (e.button !== 1) return;
  e.preventDefault();
  const st = e.currentTarget, sx = e.clientX, sy = e.clientY, l0 = st.scrollLeft, t0 = st.scrollTop;
  st.classList.add('panning');
  const z = ZM(), mv = ev => { st.scrollLeft = l0 - (ev.clientX - sx) / z; st.scrollTop = t0 - (ev.clientY - sy) / z; };
  const up = () => { st.classList.remove('panning'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
  window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
});
// 빈 곳을 누르면 고른 글자 모두 풀기 (사용자)
$('#dw-stage').addEventListener('click', e => {
  if (dw.tab !== 'tr' || !(dw.sel || dw.msel?.size) || Date.now() < (dw.noClear || 0)) return;
  if (e.target.closest('.dw-lab, .dw-legend, button, input, select')) return;
  clearDwSel();
});
$('#dw-stage').addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

// 수정 기록 보기: POG = 지금 보고 있는 페이지, 도면 = 전체 (확대했으면 화면에 보이는 구역 안에서 생긴 것만)
async function readLogs(path, filter) {
  flushLogs();
  try { const s = await getDocs(filter ? query(collection(db, ...path, 'logs'), where(...filter)) : collection(db, ...path, 'logs')); return s.docs.map(d => d.data()); }
  catch (e) { alert('기록을 읽지 못했어요: ' + (e.code || e.message) + '\n(보안 규칙이 아직 게시되지 않았을 수 있어요)'); return null; }
}
// 기록 줄 → 그 페이지로 가서 바뀐 칸·제품을 깜빡여 보여줌 (사용자: 구글 문서 수정 기록처럼). ctx = 'make' | 'tr'
function pogLogOpt(ctx) {
  const fxOf = id => ctx === 'tr' ? (tr.fixtures || []).find(f => f.id === id) : state.fixtures.get(id);
  const blockOf = id => ctx === 'tr' ? document.querySelector(`#tr-pages .page-block[data-id="${CSS.escape(id)}"]`) : id === '__cover' ? state.coverEl : state.pageEls.get(id);
  return {
    where: r => r.fx === '__cover' ? '표지·고정 문구' : fxOf(r.fx) ? displayName(fxOf(r.fx)) : '(지금은 없는 페이지)',
    go: (r, check) => {
      const id = r.fx || '__cover';
      if (check) return id === '__cover' || !!fxOf(id);
      $$('#modal-root .modal-bg').forEach(x => x.remove());
      if (ctx === 'tr') setTrActive(id); else setEdActive(id);
      const blk = blockOf(id); if (!blk) return;
      blk.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const codes = r.d?.codes || [];
      let marks = codes.length ? [...blk.querySelectorAll('.cv-item')].filter(el => codes.includes(el.dataset.code)) : [];
      if (!marks.length) marks = [...blk.querySelectorAll(`[data-f="${CSS.escape(r.field || '')}"]`)];
      if (!marks.length && r.field === 'notes') marks = [...blk.querySelectorAll('.anno .nt')];
      if (!marks.length) marks = [blk.querySelector('.page') || blk];
      marks.forEach(el => { el.classList.remove('log-flash'); void el.offsetWidth; el.classList.add('log-flash'); setTimeout(() => el.classList.remove('log-flash'), 4200); });
      // 지워진 것의 잔상을 원래 자리에 (사용자). 다시 그리거나 10초 뒤 사라짐
      const gone = r.d?.gone || [], inner = blk.querySelector('.pcanvas .cv-in'), anno = blk.querySelector('.anno');
      const ghosts = [];
      if (gone.length && inner && (r.field === 'items' || r.field === 'props')) gone.forEach(o => {
        const el = h('div', { class: 'cv-ghost' + (r.field === 'props' ? ' prop' : ''), title: `지워짐: ${o.name || o.kind || ''}`,
          style: `left:${o.x - inner._x0 + inner._pad}px;top:${o.y - inner._y0 + inner._pad}px;width:${o.w}px;height:${Math.max(o.h || 0, 4)}px` },
          r.field === 'items' && o.img ? prodImg(o.img, o.name, { fallback: false }) : null);
        inner.append(el); ghosts.push(el);
      });
      if (gone.length && anno && r.field === 'notes') gone.forEach(n => {
        const x = n.t === 'arrow' ? Math.min(n.x1, n.x2) : n.x, y = n.t === 'arrow' ? Math.min(n.y1, n.y2) : n.y, w = n.t === 'arrow' ? Math.abs(n.x2 - n.x1) : n.w, hh = n.t === 'arrow' ? Math.abs(n.y2 - n.y1) : n.h;
        const el = h('div', { class: 'nt-ghost', style: `left:${x}px;top:${y}px;width:${Math.max(w, 20)}px;height:${Math.max(hh, 16)}px` }, n.t === 'text' ? n.text || '' : n.t === 'img' ? '사진' : '');
        anno.append(el); ghosts.push(el);
      });
      if (ghosts.length) { toast(`빨간 점선 = 지워진 것 (${ghosts.length}개) · 10초 뒤 사라져요`); setTimeout(() => ghosts.forEach(g => g.remove()), 10000); }
    },
  };
}
async function showPogLogs(pogId, fxId, name, ctx = 'make') {
  const pageId = !fxId || fxId === '__cover' ? '__cover' : fxId, opt = pogLogOpt(ctx);
  const rows = await readLogs(['pogs', pogId]); if (!rows) return;
  opt.pageOnly = { label: `지금 페이지만 (${pageId === '__cover' ? '표지·고정 문구' : name})`, test: r => (r.fx || '__cover') === pageId };
  logModal('수정 기록', '이 POG 전체 · 줄을 누르면 자세히 (전·후, 지워진 것, 그 자리로 가기)', rows, null, opt);
}
$('#ed-top').onclick = () => { const c = state.coverEl; if (!c) return; state.edPin = { id: '__cover', t: Date.now() + 1200 }; c.scrollIntoView({ block: 'start' }); state.edActive = null; setEdActive('__cover'); }; // 표지로 (사용자)
$('#ed-log').onclick = () => { const p = state.currentPog; if (!p) return; const fx = state.fixtures.get(state.edActive); showPogLogs(p.id, state.edActive, fx ? displayName(fx) : '', 'make'); };
$('#tr-log').onclick = () => { const p = tr.pog; if (!p) return; const fx = (tr.fixtures || []).find(f => f.id === tr.active); showPogLogs(p.id, tr.active, fx ? displayName(fx) : '', 'tr'); };
$('#dw-log').onclick = async () => {
  const v = curVersion(); if (!dw.id || !v) return;
  const rows0 = await readLogs(['drawings', dw.id]); if (!rows0) return;
  const rows = rows0.filter(r => !r.vId || r.vId === v.id);
  // 화면에 보이는 도면 구역 (SVG 단위)
  const cv = $('#dw-stage > .dw-canvas'), st = $('#dw-stage');
  let area = null;
  if (cv) {
    const r = cv.getBoundingClientRect(), s = st.getBoundingClientRect(), c = dwCrop(v);
    const L = Math.max(r.left, s.left), R = Math.min(r.right, s.right), T = Math.max(r.top, s.top), B = Math.min(r.bottom, s.bottom);
    if (R > L && B > T && ((R - L) < r.width * 0.97 || (B - T) < r.height * 0.97))
      area = { x0: c.x + (L - r.left) / r.width * c.w, x1: c.x + (R - r.left) / r.width * c.w, y0: c.y + (T - r.top) / r.height * c.h, y1: c.y + (B - r.top) / r.height * c.h };
  }
  const shown = area ? rows.filter(r => r.x != null && r.x >= area.x0 && r.x <= area.x1 && r.y >= area.y0 && r.y <= area.y1) : rows;
  logModal(`도면 수정 기록 · ver.${v.no}`, area ? `확대해서 보이는 구역 안에서 생긴 기록만 (${shown.length}개 / 전체 ${rows.length}개). 메모·내보내기처럼 위치가 없는 기록은 100%로 보면 나와요.` : `이 버전 전체 (${rows.length}개). Alt+휠로 확대하면 보이는 구역의 기록만 볼 수 있어요.` + ' · 줄을 누르면 자세히 보여요', shown, null, {
    // 매대 기록이면 그 매대로 가서 깜빡임 (사용자)
    where: r => { const g = r.gid && (v.groups || []).find(x => x.id === r.gid); return g ? `매대 '${g.ko}'` : ''; },
    go: (r, check) => {
      const g = r.gid && (v.groups || []).find(x => x.id === r.gid); if (check) return !!g; if (!g) return;
      $$('#modal-root .modal-bg').forEach(x => x.remove());
      dw.sel = g.id; renderDwStage(); renderDwSide();
      const el = document.querySelector(`#dw-stage .dw-box[data-gid="${CSS.escape(g.id)}"]`) || document.querySelector(`#dw-stage [data-gid="${CSS.escape(g.id)}"]`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }); el.classList.add('log-flash'); setTimeout(() => el.classList.remove('log-flash'), 4200); }
    },
  });
};
function verCard(v, { canStar, onOpen }) {
  const fin = dwFinal(dw.doc) === v.id;
  return h('div', { class: 'dw-ver' + (v.id === dw.vId ? ' cur' : ''), onclick: onOpen },
    h('div', { class: 't' }, h('b', {}, `ver.${v.no}`),
      h('span', { class: 'badge ' + (v.exported ? 'final' : 'draft') }, v.exported ? '내보냄' : '작성 중'),
      canStar && v.exported ? h('button', { class: 'dw-star' + (fin ? ' on' : ''), title: fin ? '최종본' : '최종본으로 정하기', onclick: e => { e.stopPropagation(); if (!fin) starVersion(v); } }, '★')
        : fin ? h('span', { class: 'dw-star on', title: '최종본' }, '★') : null),
    h('div', { class: 'd' }, `올림 ${fmtTime(v.uploadedAt)} · ${v.uploadedBy ? nameOf(v.uploadedBy, v.uploadedByName) : ''}${v.exportedAt ? ` · 내보냄 ${fmtTime(v.exportedAt)}` : ''}`),
    v.memo ? h('div', { class: 'm' }, v.memo) : null);
}
function renderDwSide() {
  const box = $('#dw-side'); if (!box || !dw.id) return;
  if (dw.tab === 'on') { box.replaceChildren(); return; }
  const a = document.activeElement;
  if (box.contains(a) && /INPUT|TEXTAREA/.test(a.tagName)) return; // 입력 중이면 그대로
  const v = curVersion(), nodes = [];
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  const vers = [...dw.versions].reverse();
  if (dw.tab === 'up') {
    const ed = canEdit('drawing');
    if (v) {
      nodes.push(h('div', { class: 'se-head' }, h('b', {}, `ver.${v.no}${dwFinal(dw.doc) === v.id ? ' ★최종본' : ''}`), h('span', { class: 'mut' }, `${v.fileName || ''} · 매대명 ${v.groups?.length || 0}개 읽음`)));
      const ta = h('textarea', { class: 'se-memo', rows: 5, placeholder: ed ? (v.no > 1 ? '이번 버전에서 바뀐 것, 특이사항' : '특이사항 메모') : '', disabled: !ed });
      ta.value = v.memo || '';
      ta.addEventListener('input', () => { { const ref = doc(db, 'drawings', dw.id, 'versions', v.id), b0 = v.memo || '', a0 = ta.value;
        dwTrack('memo|' + v.id, '메모', () => updateDoc(ref, { memo: b0 }), () => updateDoc(ref, { memo: a0 })); }
        logEdit(['drawings', dw.id], `dw|${dw.id}|${v.id}|memo`, { vId: v.id, area: 'up', field: 'memo' }, v.memo || '', () => ta.value);
        queueWrite(`dw|${dw.id}|${v.id}|memo`, () => updateDoc(doc(db, 'drawings', dw.id, 'versions', v.id), { memo: ta.value })); });
      nodes.push(sec(v.no > 1 ? '메모 (바뀐 것·특이사항)' : '특이사항 메모', ta));
      if (ed) nodes.push(sec('저장 구역', h('p', { class: 'se-help' }, v.crop ? `도면의 일부만 보여요 (가로 ${Math.round(v.crop.w / v.w * 100)}% · 세로 ${Math.round(v.crop.h / v.h * 100)}%).` : '지금은 도면 전체가 보여요. 필요 없는 가장자리가 있으면 남길 구역만 정할 수 있어요.'),
        dw.cropping
          ? h('div', { class: 'se-btns' }, h('p', { class: 'se-help' }, '도면 위를 끌어서 네모를 그린 다음 아래 버튼을 눌러야 저장돼요.'),
              h('button', { class: 'btn primary', onclick: () => dw.cropSave?.(dw.cropDraft) }, '✓ 이 구역으로 저장'),
              h('button', { class: 'btn small ghost', onclick: () => { dw.cropping = false; dw.cropDraft = null; renderDwStage(); renderDwSide(); } }, '취소'))
          : h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => { dw.cropping = true; dw.cropDraft = null; renderDwStage(); renderDwSide(); } }, '✂ 저장 구역 정하기'))));
      if (ed) nodes.push(groupEditor(v));
    } else nodes.push(h('p', { class: 'se-help' }, '아직 올린 도면이 없어요.'));
    if (vers.length) nodes.push(sec('버전 기록', h('p', { class: 'se-help' }, ed ? '내보낸 버전 중 최종본에 ★를 누르세요. ★ 버전이 POG에서 보여요.' : '★ = 최종본 (POG에서 보이는 도면)'),
      ...vers.map(x => verCard(x, { canStar: ed, onOpen: () => { dw.vId = x.id; renderDw(); } }))));
  } else {
    const ed = canEdit('drawing-trans'), canGl = canEdit('glossary');
    if (!v) { box.replaceChildren(h('p', { class: 'se-help' }, '내보낸 도면이 없어요.')); return; }
    const groups = v.groups || [], states = groups.map(g => [g, dwRowState(g)]), needN = states.filter(([, s0]) => s0.need).length;
    if (ed && glLoaded) publishDw(v, states);
    nodes.push(h('div', { class: 'se-head' }, h('b', {}, `ver.${v.no}${dwFinal(dw.doc) === v.id ? ' ★최종본' : ''} · ${dw.lang}`),
      h('span', { class: needN ? 'badge warn' : 'badge final' }, needN ? `확인 필요 ${needN}` : '모두 번역됨')));
    { const gl = canGl ? dwGlossaryEntries(states) : [];
      if (gl.length) nodes.push(h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => dwGlossaryBatch(states) }, `📚 사전에 없는 말 ${gl.length}개 사전에 넣기`))); }
    const mids = dw.msel?.size > 1 ? groups.filter(x => dw.msel.has(x.id)) : [];
    const g = mids.length ? null : groups.find(x => x.id === dw.sel);
    if (mids.length) {
      // 여러 글자를 한꺼번에: 글자 크기·칸 폭·위치
      const ms = mids.map(x => dwRowState(x).m), same = f => { const a = ms.map(m => String(m[f] || 1)); return a.every(x => x === a[0]) ? a[0] : ''; };
      const all = (label, fn) => { dwBatch(label, () => mids.forEach(fn)); renderDwStage(); renderDwSide(); };
      const mk = (vals, f, label) => { const sl = h('select', { class: 'nb-sel', disabled: !ed }, h('option', { value: '' }, '섞임'), ...vals.map(x => h('option', { value: x }, Math.round(x * 100) + '%')));
        sl.value = same(f); sl.onchange = () => { if (sl.value) all(`글자 ${mids.length}개 ${label}`, x => saveDwTr(x.id, { [f]: Number(sl.value) })); }; return sl; };
      const st = Math.max(0.5, (v.crop?.w || v.w) / 300);
      const nb = (t, ax, ay) => h('button', { class: 'btn small dw-nudge', type: 'button', title: '고른 글자 모두 조금씩 옮기기', onclick: () => all(`글자 ${mids.length}개 옮김`, x => { const m = dwRowState(x).m; saveDwTr(x.id, { dx: +((m.dx || 0) + ax * st).toFixed(2), dy: +((m.dy || 0) + ay * st).toFixed(2) }); }) }, t);
      nodes.push(sec(`고른 글자 ${mids.length}개`,
        h('div', { class: 'tr-ko', style: 'max-height:120px;overflow:auto' }, mids.map(x => x.ko).join('\n')),
        h('p', { class: 'se-help' }, '여기서 바꾸면 고른 글자에 모두 같이 들어가요. 글자 오른쪽 끝 주황 막대를 끌어도 칸 폭이 같이 바뀌어요. Shift·Ctrl+클릭으로 더 고르거나 빼고, 빈 곳을 누르거나 Esc로 고르기를 풀어요.'),
        ed ? h('div', { class: 'se-btns dw-nudges' }, h('span', { class: 'nb-l' }, '글자 위치'), nb('◀', -1, 0), nb('▲', 0, -1), nb('▼', 0, 1), nb('▶', 1, 0)) : null,
        h('div', { class: 'se-btns' }, h('span', { class: 'nb-l' }, '글자 크기'), mk([0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.7, 2], 'sc', '글자 크기'),
), wdControl(mids.map(x => x.id), ed), colorControl(mids.map(x => x.id), ed),
        h('div', { class: 'se-btns' },
          ed ? h('button', { class: 'btn small ghost', onclick: () => all(`글자 ${mids.length}개 처음대로`, x => saveDwTr(x.id, { dx: 0, dy: 0, sc: 1, wd: 1, c: '' })) }, '위치·크기·색 처음대로') : null,
          h('button', { class: 'btn small ghost', onclick: () => clearDwSel() }, '고르기 풀기'))));
    }
    if (g) {
      const s0 = dwRowState(g);
      const ta = h('textarea', { class: 'se-memo', rows: 3, placeholder: s0.a.text, disabled: !ed, title: 'Enter로 줄을 바꿀 수 있어요' }); ta.value = s0.value;
      ta.addEventListener('input', () => { saveDwTr(g.id, { text: ta.value.trim() }); refreshSameKo(g, v); });
      ta.addEventListener('change', () => renderDwSide()); // 사전 질문 창은 바로 안 띄움: 위 '사전에 넣기'로 한꺼번에 (사용자)
      const scSel = h('select', { class: 'nb-sel', disabled: !ed }, ...[0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.7, 2].map(x => h('option', { value: x }, Math.round(x * 100) + '%')));
      scSel.value = String(s0.m.sc || 1); scSel.onchange = () => { saveDwTr(g.id, { sc: Number(scSel.value) }); renderDwStage(); };
      // 칸 폭: 영어가 이 폭 안에서 줄바꿈됨 (원래 한글 칸 폭 기준)
      const nudge = (ax, ay) => { const m = dwRowState(g).m, st = Math.max(0.5, (v.crop?.w || v.w) / 300); saveDwTr(g.id, { dx: +((m.dx || 0) + ax * st).toFixed(2), dy: +((m.dy || 0) + ay * st).toFixed(2) }); renderDwStage(); };
      const nb = (t, ax, ay) => h('button', { class: 'btn small dw-nudge', type: 'button', title: '글자 조금씩 옮기기', onclick: () => nudge(ax, ay) }, t);
      nodes.push(sec('고르는 글자', h('div', { class: 'tr-ko' }, g.lines.join('\n')),
        ta, s0.a.missing.length && !s0.m.text && !s0.prev ? h('div', { class: 'tr-why', style: 'color:var(--red)' }, `사전에 없는 말: ${s0.a.missing.join(', ')}`) : null,
        s0.status === 'prev' ? h('div', { class: 'tr-why' }, s0.same ? '같은 이름 매대의 번역을 같이 쓰고 있어요' : '이전 버전 번역을 그대로 가져왔어요') : null,
        h('p', { class: 'se-help' }, '영어는 칸 폭 안에서 저절로 줄바꿈돼요. 원하는 곳에서 바꾸려면 Enter를 누르세요. 칸 폭은 아래 막대나, 도면 글자 오른쪽 끝 주황 막대를 끌어서 바꿔요.'),
        ed ? h('div', { class: 'se-btns dw-nudges' }, h('span', { class: 'nb-l' }, '글자 위치'), nb('◀', -1, 0), nb('▲', 0, -1), nb('▼', 0, 1), nb('▶', 1, 0)) : null,
        wdControl([g.id], ed), colorControl([g.id], ed),
        h('div', { class: 'se-btns' }, h('span', { class: 'nb-l' }, '글자 크기'), scSel,
          ed ? h('button', { class: 'btn small ghost', onclick: () => { saveDwTr(g.id, { dx: 0, dy: 0, sc: 1, wd: 1, c: '' }); renderDw(); } }, '위치·크기·색 처음대로') : null,
          canGl && s0.a.missing.length ? h('button', { class: 'btn small ghost', onclick: () => askGlossary({ id: 'dw' }, { key: g.id, label: '도면 매대명', ko: g.ko, addCat: '카테고리' }, ta.value.trim(),
            { lang: dw.lang, st: { a: s0.a, custom: false }, onUse: x => saveDwTr(g.id, { text: x }), after: () => renderDw() }) }, '사전에 추가') : null)));
    }
    const only = h('input', { type: 'checkbox', checked: dw.onlyNeed }); only.onchange = () => { dw.onlyNeed = only.checked; renderDwSide(); };
    // 목록에서 바로 번역 입력 (사용자: 빈 단어를 바로 넣고 싶음). Enter = 다음 칸
    const list = h('div', { class: 'dw-glist' });
    const rows = states.filter(([, s0]) => !dw.onlyNeed || s0.need).map(([x, s0]) => {
      const pick = ev => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey || dw.multiLab) { toggleDwSel(x.id); paintDwSel(); return; } dw.msel = new Set(); dw.sel = x.id; paintDwSel(); labEl(x.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); };
      let en;
      if (ed) {
        en = h('input', { class: 'dw-gin' + (s0.need ? ' need' : ''), placeholder: s0.need ? '번역 입력' : s0.show, title: s0.need ? `사전에 없는 말: ${s0.a.missing.join(', ')}` : '' }); en.value = s0.m.text || '';
        en.addEventListener('focus', () => { dw.msel = new Set(); dw.sel = x.id; paintDwSel(); });
        en.dataset.ko = norm(x.ko);
        en.addEventListener('input', () => { saveDwTr(x.id, { text: en.value.trim() }); refreshSameKo(x, v);
          // 같은 이름 매대 칸도 같이 채워진 것으로 표시 (빈 칸이면 그 번역이 보임)
          list.querySelectorAll('input.dw-gin').forEach(z => { if (z === en || z.dataset.ko !== en.dataset.ko || z.value) return; z.placeholder = en.value.trim() || '번역 입력'; z.classList.toggle('need', !en.value.trim()); }); });
        en.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); const all = [...list.querySelectorAll('input.dw-gin')], i = all.indexOf(en); const order = [...all.slice(i + 1), ...all.slice(0, i)]; (order.find(z => z.classList.contains('need') && !z.value) || order.find(z => !z.value && z.placeholder === '번역 입력'))?.focus(); } });
      } else en = h('span', { class: 'en' }, s0.need ? '!' : s0.show);
      return h('div', { class: 'dw-gi' + (s0.need ? ' need' : '') + (dwSelIds().includes(x.id) ? ' on' : '') + (ed ? ' edit' : ''), onclick: ev => { if (ev.target.tagName !== 'INPUT') pick(ev); } },
        h('span', { class: 'ko' }, x.ko), en);
    });
    list.append(...rows);
    list.addEventListener('focusout', () => setTimeout(() => { if (!list.contains(document.activeElement)) renderDwSide(); }, 0));
    nodes.push(sec(`매대명 ${groups.length}개`, h('label', { class: 'nb-chk' }, only, ' 확인 필요만'),
      ed ? h('p', { class: 'se-help' }, '오른쪽 칸에 바로 번역을 써요. Enter = 다음 빈 칸. 같은 이름 매대는 하나만 쓰면 같이 들어가요.') : null, list));
    nodes.push(sec('버전 기록', ...vers.filter(x => x.exported).map(x => verCard(x, { canStar: false, onOpen: () => { dw.vId = x.id; dw.sel = null; dw.msel = new Set(); renderDw(); } }))));
  }
  box.replaceChildren(...nodes);
}
// 지금 보이는 번역(저장·이전 버전·사전 자동)을 pub에 저장 → 바이어 화면에 씀
function publishDw(v, states) {
  const pub = Object.fromEntries(states.filter(([, s0]) => s0.value).map(([g, s0]) => [g.id, s0.value]));
  const id = dw.id, lang = dw.lang, k = `dwpub|${id}|${lang}|${v.id}`;
  if (JSON.stringify(pub) === JSON.stringify(dw.tr?.pub?.[v.id] || {}) || pendingKey(k)) return;
  ((dw.tr ||= {}).pub ||= {})[v.id] = pub;
  queueWrite(k, () => updateDoc(doc(db, 'drawings', id, 'translations', lang), { [`pub.${v.id}`]: pub }).catch(() => setDoc(doc(db, 'drawings', id, 'translations', lang), { lang, pub: { [v.id]: pub } }, { merge: true })));
}
// 매대명 묶음 고치기 (업로드 탭): 자동으로 묶은 게 틀렸을 때 나누기·합치기
function dwPicks() { if (dw.picksV !== dw.vId) { dw.picks = new Set(); dw.picksV = dw.vId; } return dw.picks; }
// 고른 칸 표시만 바꿈 (도면을 다시 그리지 않아서 깜빡이지 않음 · 사용자)
function paintPicks() { const p = dwPicks(); document.querySelectorAll('#dw-stage .dw-box.pick').forEach(el => el.classList.toggle('on', p.has(el.dataset.gid))); }
function togglePick(id) { const p = dwPicks(); p.has(id) ? p.delete(id) : p.add(id); paintPicks(); renderDwSide(); }
function groupEditor(v) {
  const groups = v.groups || [], picks = dwPicks(), sel = groups.filter(g => picks.has(g.id));
  const nextId = () => 'g' + (Math.max(-1, ...groups.map(g => parseInt(g.id.slice(1)) || 0)) + 1 + nextId.n++); nextId.n = 0;
  const save = async (list, msg) => {
    const linked = [...state.fixtures.values()].some(f => f.drawingRef?.vId === v.id);
    if (v.exported && !confirm(`이미 내보낸 버전이에요. ${msg}${linked ? '\nPOG에서 이 버전의 매대를 고른 페이지가 있으면, 나뉜 매대는 다시 골라야 할 수 있어요.' : ''}\n계속할까요?`)) return;
    list.sort((a, b) => a.y - b.y || a.x - b.x);
    try {
      const before = structuredClone(v.groups || []), after = structuredClone(list), ref = doc(db, 'drawings', dw.id, 'versions', v.id);
      await updateDoc(ref, { groups: list }); dw.picks = new Set(); toast(msg);
      dwTrack(null, '매대명 묶음', () => updateDoc(ref, { groups: before }), () => updateDoc(ref, { groups: after }));
      const g0 = sel[0]; addLog(['drawings', dw.id], { vId: v.id, area: 'up', act: '매대명 묶음', what: msg, ...(g0 ? { gid: g0.id, x: g0.x + g0.w / 2, y: g0.y + g0.h / 2 } : {}) });
    }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)); }
  };
  const split = () => {
    const g = sel[0], parts = g.parts || [];
    const pieces = parts.map((p, i) => ({ id: i ? nextId() : g.id, ...makeGroup([{ ...p }]) }));
    save(groups.flatMap(x => x.id === g.id ? pieces : [x]), `'${g.ko}'를 ${pieces.length}개로 나눴어요`);
  };
  const merge = () => {
    if (sel.some(g => !g.parts)) { alert('예전에 올린 도면이라 합칠 수 없어요. 도면을 다시 올려주세요.'); return; }
    const ord = sel.slice().sort((a, b) => a.y - b.y || a.x - b.x), first = ord[0];
    // 합친 묶음 = 매대 하나. 이름은 고른 칸 글자를 '/'로 이어 씀 (POG 헤더에도 'A/B'로 들어감 · 사용자)
    const names = ord.map(g => String(g.ko || '').trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    const one = { id: first.id, ...makeGroup(sel.flatMap(g => g.parts.map(p => ({ ...p })))), ko: names.join('/'), lines: names };
    save([...groups.filter(x => !picks.has(x.id)), one], `${sel.length}개를 '${one.ko}'로 합쳤어요`);
  };
  const g1 = sel.length === 1 ? sel[0] : null;
  // 고른 매대 이름 고치기 (Korea-Store-Prep와 같음 · 글자 인식으로 읽은 윤곽선 매대명이 틀렸을 때)
  const nameInp = g1 ? h('input', { class: 'se-input', value: g1.ko || '' }) : null;
  const rename = () => {
    const t = nameInp.value.trim(); if (!t || t === g1.ko) return;
    save(groups.map(x => x.id === g1.id ? { ...x, ko: t, lines: [t], parts: (x.parts || []).length === 1 ? [{ ...x.parts[0], text: t }] : x.parts } : x), `'${g1.ko}' → '${t}'로 고쳤어요`);
  };
  nameInp?.addEventListener('keydown', e => { if (e.key === 'Enter') rename(); });
  return h('section', { class: 'se-sec' }, h('h4', {}, '매대명 묶음 고치기'),
    h('p', { class: 'se-help' }, '도면에서 파란 칸을 누르거나, 빈 곳을 끌어 네모로 여러 칸을 한 번에 고르세요. 한 매대인 글자들을 골라 [합치기]하면 한 묶음(매대 하나)이 되고, POG에는 \'글자1/글자2\'처럼 /로 이어져 들어가요. 한 칸에 여러 매대가 들어갔으면 [나누기].'),
    sel.length ? h('div', { class: 'dw-glist' }, ...sel.map(g => h('div', { class: 'dw-gi on', onclick: () => togglePick(g.id) }, h('span', { class: 'ko' }, g.ko), h('span', { class: 'en' }, '×')))) : null,
    h('div', { class: 'se-btns' },
      h('button', { class: 'btn small', disabled: !(g1 && (g1.parts?.length || 0) > 1), onclick: split }, '나누기'),
      h('button', { class: 'btn small', disabled: sel.length < 2, onclick: merge }, sel.length >= 2 ? `${sel.length}개 합치기` : '합치기'),
      sel.length ? h('button', { class: 'btn small ghost', onclick: () => { dw.picks = new Set(); paintPicks(); renderDwSide(); } }, '고른 것 지우기') : null),
    g1 && !g1.parts ? h('div', { class: 'tr-why' }, '예전에 올린 도면이라 나눌 수 없어요. 다시 올리면 돼요.') : null,
    g1 ? h('div', {}, h('label', { class: 'se-lab' }, '고른 매대 이름 고치기'), h('div', { class: 'se-btns' }, nameInp, h('button', { class: 'btn small', onclick: rename }, '고치기'))) : null,
    groups.some(g => g.ocr) ? h('p', { class: 'se-help' }, '주황 점선 칸 = 윤곽선(모양)으로 된 매대명을 글자 인식으로 읽은 것이에요. 틀린 글자가 있을 수 있으니 칸을 하나 골라 이름을 확인하세요.') : null);
}
$('#dw-side').addEventListener('focusout', () => setTimeout(() => renderDwSide(), 80));

// POG 헤더: 이 매장의 ★최종본 도면에서 매대를 눌러 고름
async function openHeaderPicker(pog, fx, after) {
  const st0 = storeForPog(pog);
  if (!st0) { modal(h('div', {}, h('h3', {}, '도면이 이어진 매장이 없어요'), h('p', {}, `처음 화면 → 매장 등록에서 매장코드 '${pog.storeCode}'인 매장을 등록하고, VMD실이 도면을 올리면 여기서 고를 수 있어요.`))); return; }
  const d = state.dwMap.get(st0.id);
  let vers = [];
  try { vers = (await getDocs(query(collection(db, 'drawings', st0.id, 'versions'), orderBy('no')))).docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.exported); } catch { }
  const v = vers.find(x => x.id === dwFinal(d)) || vers.at(-1);
  if (!v) { modal(h('div', {}, h('h3', {}, '아직 내보낸 도면이 없어요'), h('p', {}, `'${storeName(st0)}' 매장 도면을 VMD실이 올리고 내보내면 고를 수 있어요.`))); return; }
  const used = new Set([...state.fixtures.values()].filter(x => x.id !== fx.id && x.drawingRef?.vId === v.id).map(x => x.drawingRef.gid));
  // 지금 어느 페이지의 매대를 고르는지 (사용자): 페이지 이름·POG 원래 이름·카테고리·작은 그림
  const cfx = state.edComposed?.get(fx.id) || fx;
  const pageNo = [...(state.edComposed?.keys() || [])].indexOf(fx.id) + 2; // 표지가 1쪽
  if (state.edActive !== fx.id) setEdActive(fx.id); // 오른쪽 패널도 이 페이지로
  const cur = h('div', { class: 'hp-cur' },
    (cfx.items || []).length ? h('div', { class: 'hp-cv' }, buildCanvas(cfx, 200, 150, null, { lazy: true })) : null,
    h('div', { class: 'hp-info' },
      h('div', { class: 'hp-tag' }, `📄 ${pageNo > 1 ? pageNo + '쪽 · ' : ''}이 페이지의 매대를 고르는 중`),
      h('div', { class: 'hp-name' }, displayName(fx)),
      h('div', {}, fx.kind === 'free' ? '추가 페이지 (빈 페이지)' : `POG 원본: ${origName(fx) || '-'}`),
      h('div', { class: 'mut' }, `${fx.teamName ? '카테고리 ' + catName(fx.teamName) + ' · ' : ''}제품 ${(cfx.items || []).length}개`),
      fx.drawingRef ? h('div', { class: 'hp-now' }, '지금 연결된 도면 매대: ', h('b', {}, fx.drawingRef.ko), ' (도면에서 주황 칸)') : h('div', { class: 'hp-now none' }, '아직 도면과 연결 안 됨')));
  // 지금 연결된 칸: 같은 버전이면 그 칸, 다른 버전에서 골랐으면 같은 한글 이름 칸 (사용자: 표시가 안 됐음)
  const r0 = fx.drawingRef, curG = r0 ? (r0.vId === v.id ? (v.groups || []).find(x => x.id === r0.gid) : null) || (v.groups || []).find(x => norm(x.ko) === norm(r0.ko)) : null;
  if (curG) used.delete(curG.id); // 이 페이지 칸은 초록(다른 페이지)보다 주황(지금 연결)으로
  const close = modal(h('div', { class: 'hp-pick' },
    h('h3', {}, `도면에서 매대 고르기 · ${storeName(st0)} ver.${v.no}${dwFinal(d) === v.id ? ' ★최종본' : ''}`),
    cur,
    h('p', { class: 'mut' }, '매대를 누르면 헤더에 들어가요. 주황 = 이 페이지 · 초록 = 다른 페이지에 연결된 매대. 넣은 뒤에 뒤에 숫자(1, 2…)를 붙여도 돼요.'),
    drawingView(v, 'ko', { used, selId: curG?.id || null, onPick: g => {
      const ref = { storeId: st0.id, vId: v.id, vNo: v.no, gid: g.id, ko: g.ko };
      const ug = undoGroup(); saveFx(pog.id, fx.id, 'headerName', g.ko, ug); saveFx(pog.id, fx.id, 'drawingRef', ref, ug);
      const blk = state.pageEls.get(fx.id), inp = blk?.querySelector('[data-f="headerName"]'); if (inp) inp.value = g.ko;
      fx.drawingRef = ref; fx.headerName = g.ko;
      close(); toast(`헤더에 '${g.ko}'를 넣었어요`); after?.();
    }, seq: await readSeq(st0.id, v.id) })), { wide: true });
  setTimeout(() => $('#modal-root .hp-pick .dw-box.on')?.scrollIntoView({ block: 'center', inline: 'center' }), 120); // 지금 연결된 칸이 보이게
}
// 이 POG 매장의 ★최종본(없으면 마지막으로 내보낸) 도면 버전
async function pogDrawing(pog) {
  const st0 = storeForPog(pog); if (!st0) return null;
  let vers = [];
  try { vers = (await getDocs(query(collection(db, 'drawings', st0.id, 'versions'), orderBy('no')))).docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.exported); } catch { }
  const v = vers.find(x => x.id === dwFinal(state.dwMap.get(st0.id))) || vers.at(-1);
  return v ? { st0, v } : null;
}
// 온라인 도면에서 매긴 매대 번호 (drawings/{매장}/seq/{버전} = { order: [gid…] }, 1번부터)
async function readSeq(storeId, vId) {
  try { const d = await getDoc(doc(db, 'drawings', storeId, 'seq', vId)); return d.exists() ? { order: d.data().order || [] } : null; } catch { return null; }
}
// 이름 비슷한 정도 0~1: 낱말('/'·쉼표·괄호·띄어쓰기로 나눔)이 겹치는 정도 + 글자 두 개씩 겹치는 정도. POG 원래 이름 끝의 '_2_2600_1000'·'(1/4)'는 뺌
const nameWords = s => String(s || '').replace(/\(\d+\/\d+\)/g, '').replace(/_[\d_A-Za-z]*$/, '').split(/[\/,·()\[\]\s&+]+/).map(w => w.replace(/[^가-힣A-Za-z0-9]/g, '')).filter(w => w.length > 0);
const bigrams = s => { const t = s.replace(/[^가-힣A-Za-z0-9]/g, ''), out = new Set(); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
function wordSim(pw, gw) {
  if (!pw.length || !gw.length) return 0;
  const inter = gw.filter(w => pw.some(p => p === w || (p.length > 1 && w.length > 1 && (p.includes(w) || w.includes(p))))).length;
  const word = inter / Math.max(gw.length, pw.length);
  const A = bigrams(pw.join('')), B = bigrams(gw.join('')), both = [...A].filter(x => B.has(x)).length;
  const dice = A.size + B.size ? 2 * both / (A.size + B.size) : 0;
  return word * 0.65 + dice * 0.35 + (pw.join('') === gw.join('') ? 0.3 : 0);
}
function nameScore(fx, ko) {
  const gw = nameWords(ko); if (!gw.length) return 0;
  let best = 0;
  for (const src of [fx.headerName, fx.mdName]) {
    const pw = nameWords(src); if (!pw.length) continue;
    const inter = gw.filter(w => pw.some(p => p === w || (p.length > 1 && w.length > 1 && (p.includes(w) || w.includes(p))))).length;
    const word = inter / Math.max(gw.length, pw.length);
    const A = bigrams(pw.join('')), B = bigrams(gw.join('')), both = [...A].filter(x => B.has(x)).length;
    const dice = A.size + B.size ? 2 * both / (A.size + B.size) : 0;
    best = Math.max(best, word * 0.65 + dice * 0.35 + (pw.join('') === gw.join('') ? 0.3 : 0));
  }
  return best;
}
// 페이지 → 도면 번호 (같은 버전이면 gid, 아니면 같은 한글 이름의 칸)
function seqNoOf(fx, v, order) {
  const r = fx.drawingRef; if (!r || !order?.length) return 0;
  const gid = r.vId === v.id ? r.gid : (v.groups || []).find(g => g.ko === r.ko)?.id;
  const i = gid ? order.indexOf(gid) : -1; return i + 1;
}
// 표지 패널 'POG랑 도면 연결하기' (사용자): 페이지 목록에서 한꺼번에 도면 매대 연결 + 도면 번호 순서로 페이지 바꾸기
async function openPogDwLink(pog) {
  const pd = await pogDrawing(pog);
  if (!pd) { modal(h('div', {}, h('h3', {}, '연결할 도면이 없어요'), h('p', {}, '매장 등록에서 이 POG 매장코드의 매장을 등록하고, VMD실이 도면을 올려 내보내면 연결할 수 있어요.'))); return; }
  const { st0, v } = pd;
  const body = h('div', { class: 'pdl-list' });
  const info = h('p', { class: 'mut' });
  const paint = async () => {
    const seq = await readSeq(st0.id, v.id), order = seq?.order || [];
    const pages = [...state.edComposed.values()];
    info.textContent = `${storeName(st0)} · 도면 ver.${v.no} · 도면 번호 ${order.length ? order.length + '개 매김' : '아직 없음 (온라인 도면에서 🔢 번호 매기기)'}`;
    body.replaceChildren(...pages.map((fx, i) => {
      const n = seqNoOf(fx, v, order);
      return h('div', { class: 'pdl-row' + (fx.drawingRef ? ' on' : '') },
        h('span', { class: 'pdl-no' }, i + 2), h('span', { class: 'pdl-name' }, displayName(fx)),
        h('span', { class: 'pdl-orig', title: 'POG 사이트의 원래 매대 이름' }, fx.kind === 'free' ? '' : origName(fx)),
        h('span', { class: 'pdl-ref' }, fx.drawingRef ? `📐 ${fx.drawingRef.ko}${n ? ` · 도면 ${n}번` : ''}` : fx.kind === 'free' ? '추가 페이지 · 연결 안 됨' : '연결 안 됨'),
        h('button', { class: 'btn small' + (fx.drawingRef ? ' ghost' : ''), onclick: () => openHeaderPicker(pog, fx, () => setTimeout(paint, 700)) }, fx.drawingRef ? '다시 연결' : '도면 연결하기'));
    }));
    sortBtn.disabled = !order.length;
  };
  const sortBtn = h('button', { class: 'btn primary', onclick: async () => {
    const seq = await readSeq(st0.id, v.id), order = seq?.order || [];
    const ids = shownIds(), num = id => seqNoOf(state.edComposed.get(id), v, order);
    const has = ids.filter(id => num(id)), rest = ids.filter(id => !num(id));
    if (!has.length) { alert('도면 번호가 매겨진 매대와 연결된 페이지가 없어요.'); return; }
    if (!confirm(`도면 번호 순서로 페이지를 바꿀까요?\n번호가 있는 페이지 ${has.length}장을 1번부터 앞에 놓고, 번호가 없는 ${rest.length}장은 지금 순서대로 뒤에 둬요. (Ctrl+Z로 되돌릴 수 있어요)`)) return;
    await reorderPages(pog.id, [...has.sort((x, y) => num(x) - num(y)), ...rest], { act: '도면 순서대로 페이지 순서 바꿈' });
    toast('도면 번호 순서로 페이지를 바꿨어요'); setTimeout(paint, 700);
  } }, '도면순서로 POG 바꾸기');
  // 자동 추측 연결 (사용자): 연결 안 된 페이지마다 이름(헤더·POG 원래 이름)이 가장 비슷한 도면 매대를 골라 미리 보여주고, 체크한 것만 연결
  const guessBtn = h('button', { class: 'btn', onclick: () => {
    const pages = [...state.edComposed.values()].filter(f => f.kind !== 'free' && !f.drawingRef);
    if (!pages.length) { toast('연결 안 된 페이지가 없어요'); return; }
    const used = new Map(); [...state.edComposed.values()].forEach(f => { const r = f.drawingRef; if (r?.vId === v.id) used.set(r.gid, 1); });
    const rows = pages.map(f => {
      let best = null;
      for (const g of v.groups || []) {
        const s = nameScore(f, g.ko) - (used.get(g.id) ? 0.15 : 0);
        if (!best || s > best.s) best = { g, s };
      }
      if (best && best.s >= 0.34) used.set(best.g.id, 1); else best = null;
      return { f, best };
    });
    const hit = rows.filter(r => r.best);
    const checks = new Map();
    const list = h('div', { class: 'pdl-list' }, ...rows.map(r => {
      const cb = h('input', { type: 'checkbox', checked: !!r.best, disabled: !r.best }); checks.set(r.f.id, cb);
      return h('label', { class: 'pdl-row pdl-guess' + (r.best ? '' : ' none') }, cb,
        h('span', { class: 'pdl-name' }, displayName(r.f)), h('span', { class: 'pdl-orig' }, origName(r.f)),
        h('span', { class: 'pdl-ref' }, r.best ? `→ 📐 ${r.best.g.ko}` : '비슷한 매대 없음'),
        h('span', { class: 'pdl-score' }, r.best ? `${Math.round(Math.min(1, r.best.s) * 100)}%` : ''));
    }));
    const close2 = modal(h('div', { class: 'pdl' }, h('h3', {}, '자동 추측 연결'),
      h('p', { class: 'mut' }, `연결 안 된 페이지 ${pages.length}장 중 ${hit.length}장에 비슷한 이름의 도면 매대를 찾았어요. 맞는 것만 체크된 채로 두고 '연결하기'를 누르세요. 틀린 건 나중에 '다시 연결'로 바꿀 수 있어요.`),
      list, h('div', { class: 'modal-act' }, h('button', { class: 'btn primary', onclick: () => {
        const ug = undoGroup(); let n = 0;
        for (const r of hit) {
          if (!checks.get(r.f.id)?.checked) continue;
          const g = r.best.g, ref = { storeId: st0.id, vId: v.id, vNo: v.no, gid: g.id, ko: g.ko };
          if (!r.f.headerName) { saveFx(pog.id, r.f.id, 'headerName', g.ko, ug); r.f.headerName = g.ko; const inp = state.pageEls.get(r.f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = g.ko; }
          saveFx(pog.id, r.f.id, 'drawingRef', ref, ug); r.f.drawingRef = ref; n++;
        }
        close2(); toast(`${n}장을 연결했어요 (Ctrl+Z로 되돌릴 수 있어요)`); setTimeout(paint, 700);
      } }, '연결하기'))), { wide: true });
  } }, '🔎 자동 추측 연결');
  // 처음부터: 모든 페이지의 도면 연결을 풀고, 도면에서 넣은 매대명(연결한 이름 그대로인 헤더)도 비움. Ctrl+Z로 되돌릴 수 있음
  const resetBtn = h('button', { class: 'btn ghost danger', onclick: () => {
    const linked = [...state.edComposed.values()].filter(f => f.drawingRef);
    if (!linked.length) { toast('연결된 페이지가 없어요'); return; }
    if (!confirm(`도면 연결 ${linked.length}개를 모두 풀까요?\n도면에서 넣은 매대명(헤더)도 비워져서, POG 사이트 원래 이름이 보여요. (Ctrl+Z로 되돌릴 수 있어요)`)) return;
    const ug = undoGroup();
    for (const f of linked) {
      if ((f.headerName || '') === f.drawingRef.ko) { saveFx(pog.id, f.id, 'headerName', '', ug); f.headerName = ''; const inp = state.pageEls.get(f.id)?.querySelector('[data-f="headerName"]'); if (inp) inp.value = ''; }
      saveFx(pog.id, f.id, 'drawingRef', null, ug); f.drawingRef = null;
    }
    toast('도면 연결을 모두 풀었어요'); setTimeout(paint, 700);
  } }, '처음부터');
  modal(h('div', { class: 'pdl' }, h('h3', {}, 'POG랑 도면 연결하기'), info,
    h('p', { class: 'se-help' }, "각 페이지 옆 '도면 연결하기'를 누르면 도면이 떠요. 매대를 누르면 그 페이지 헤더(매대명)와 연결돼요."),
    body, h('div', { class: 'modal-act' }, resetBtn, h('span', { class: 'grow' }), guessBtn, sortBtn)), { wide: true });
  paint();
}

/* ---------- 2.3 온라인 POG ---------- */
$('#on-search').addEventListener('input', renderOnlineList);
function renderOnlineList() {
  const q = $('#on-search').value.trim().toLowerCase();
  const list = $('#on-list'); list.innerHTML = '';
  const rows = state.pogs.filter(p => p.status === 'final' && (!q || [p.storeName, p.branchName, p.storeCode, p.manager].join(' ').toLowerCase().includes(q)));
  if (!rows.length) list.append(h('div', { class: 'mut pad' }, '최종 POG가 없어요.'));
  appendOpenGroups(list, rows, pogStore, p => pogListItem(p, state.viewer.pog?.id === p.id, () => openViewer(p.id)), q);
}
function closeViewer() {
  const v = state.viewer; v.unsubPog?.(); v.unsubFx?.(); v.unsubTr?.();
  v.unsubPog = v.unsubFx = v.unsubTr = null; v.pog = null; v.fixtures = []; v.trs = {}; v.lang = v.wantLang || (!isStaff() && UI.lang !== 'ko' ? (CONTENT_NAMES[UI.lang]?.[0] || 'English') : 'ko'); v.wantLang = null;
  vwThumbs.clear();
  $('#viewer-body')?.classList.add('hidden'); $('#viewer-empty')?.classList.remove('hidden');
  $('#v-pog-online .split')?.classList.remove('list-off');
}
function openViewer(id) {
  closeViewer(); $('#vw-find').value = '';
  const v = state.viewer;
  v.pog = { id };
  $('#viewer-empty').classList.add('hidden'); $('#viewer-body').classList.remove('hidden');
  $('#v-pog-online .split').classList.add('list-off');
  $('#vw-pages').innerHTML = '<div class="mut pad">불러오는 중…</div>';
  renderOnlineList();
  v.unsubPog = onSnapshot(doc(db, 'pogs', id), d => { if (!d.exists()) { closeViewer(); return; } v.pog = { id: d.id, ...d.data() }; renderViewer(); });
  v.unsubFx = onSnapshot(query(collection(db, 'pogs', id, 'fixtures'), orderBy('order')), s => { v.fixtures = s.docs.map(d => ({ id: d.id, ...d.data() })); renderViewer(); });
  // 번역본: 2.2에서 '온라인 POG에 반영'한 언어만 고를 수 있음
  v.unsubTr = onSnapshot(collection(db, 'pogs', id, 'translations'), s => {
    v.trs = Object.fromEntries(s.docs.map(d => [d.id, d.data()]).filter(([, d]) => d.out));
    if (v.lang !== 'ko' && !v.trs[v.lang]) v.lang = (!isStaff() && UI.lang !== 'ko' && (contentFor(Object.keys(v.trs)) || (v.trs.English ? 'English' : null))) || 'ko';
    renderVwSeg(); renderViewer();
  }, () => { });
}
function renderVwSeg() {
  const v = state.viewer;
  segButtons($('#vw-seg'), [['ko', '한국어'], ...Object.keys(v.trs || {}).map(l => [l, l])], v.lang, l => { v.lang = l; renderVwSeg(); renderViewer(); });
}
function renderViewer() {
  const v = state.viewer; if (!v.pog?.status) return;
  const outT = v.lang !== 'ko' ? v.trs?.[v.lang]?.out : null; // 번역본이면 매장명도 번역된 것으로
  $('#vw-title').textContent = `${outT?.__pog?.store || v.pog.branchName || v.pog.storeName || ''} · 최종 ${fmtDate(v.pog.finalizedAt)}${v.pog.manager ? ' · ' + v.pog.manager : ''}`;
  const wrap = $('#vw-pages'); wrap.innerHTML = '';
  // 번역본이면 반영된 번역(out)으로 글자를 바꿔서 그림
  const out = v.lang !== 'ko' ? v.trs?.[v.lang]?.out : null;
  const L = out ? { ...LABELS_KO, ...(out.__labels || {}) } : LABELS_KO;
  const pogV = out ? { ...v.pog, coverTitle: out.__pog?.cover || coverTitle(v.pog), branchName: out.__pog?.store || footStore(v.pog) } : v.pog;
  const fxV = fx => applyTr(fx, out?.[fx.id]);
  const cover = buildCover(pogV, { editable: false, L }); syncCover(cover, pogV); wrap.append(cover);
  const blocks = new Map();
  const shownFx = composeFx(v.fixtures);
  shownFx.forEach(f => {
    const fx = fxV(f); const el = buildPage(fx, pogV, { editable: false, onItem: showItem, L }); syncPage(el, fx, pogV); wrap.append(el); blocks.set(fx.id, el);
    // 헤더(매대명)를 누르면 도면에서 이 매대 위치 (사용자)
    const ph = el.querySelector('.ph'); if (ph && (f.kind !== 'free' || f.drawingRef)) { ph.classList.add('ph-dwlink'); ph.title = '누르면 도면에서 위치를 보여줘요'; ph.onclick = () => showFxDrawing(f, fx); }
  });
  vwThumbs.sync(slideEntries(cover, v.pog, shownFx, fx => blocks.get(fx.id)));
  v.blocks = blocks; vwFind();
}

/* ---------- 찾기 (온라인 POG·온라인 도면) ----------
   제품명·제품코드, 매대명(한글·번역)·카테고리(팀명)·매대 타입. 띄어쓰기·대소문자 무시 */
const findNorm = s => String(s ?? '').toLowerCase().replace(/\s+/g, '');
const vf = { hits: [], i: -1 };
function vwFind(jump = 0) {
  const v = state.viewer, q = findNorm($('#vw-find').value), pages = $('#vw-pages');
  $$('.fd-dim', pages).forEach(x => x.classList.remove('fd-dim'));
  $$('.fd-hit', pages).forEach(x => x.classList.remove('fd-hit'));
  $$('.find-page', pages).forEach(x => x.classList.remove('find-page'));
  $$('#vw-thumbs .thumb.find-hit').forEach(x => x.classList.remove('find-hit'));
  const n = $('#vw-find-n'), prev = vf.hits[vf.i];
  vf.hits = []; vf.i = -1;
  $('#vw-find-prev').classList.toggle('hidden', !q); $('#vw-find-next').classList.toggle('hidden', !q);
  if (!q) { n.textContent = ''; return; }
  const out = v.lang !== 'ko' ? v.trs?.[v.lang]?.out : null;
  let items = 0;
  for (const f of composeFx(v.fixtures || [])) {
    const blk = v.blocks?.get(f.id); if (!blk) continue;
    const t = out?.[f.id] || {};
    const fxHit = findNorm([displayName(f), f.mdName, f.teamName, f.fixtureType, t.headerName, t.cat, t.fixtureType].join('|')).includes(q);
    const its = (f.items || []).filter(it => findNorm(it.name).includes(q) || findNorm(it.code).includes(q));
    if (!fxHit && !its.length) continue;
    vf.hits.push(f.id); items += its.length;
    if (fxHit) blk.classList.add('find-page');
    const cv = $('.pcanvas .cv', blk);
    if (its.length && cv) { cv.classList.add('fd-dim'); its.forEach(it => cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit')); }
  }
  $$('#vw-thumbs .thumb').forEach(t => { if (vf.hits.includes(t._fxId)) t.classList.add('find-hit'); });
  n.textContent = vf.hits.length ? `${vf.hits.length}쪽${items ? ` · 제품 ${items}개` : ''}` : '없어요';
  n.classList.toggle('none', !vf.hits.length);
  vf.i = Math.max(0, vf.hits.indexOf(prev));
  if (jump && vf.hits.length) {
    vf.i = prev && vf.hits.includes(prev) ? (vf.hits.indexOf(prev) + jump + vf.hits.length) % vf.hits.length : 0;
    v.blocks.get(vf.hits[vf.i])?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
let vwFindT = 0;
$('#vw-find').addEventListener('input', () => { clearTimeout(vwFindT); vwFindT = setTimeout(() => { vf.hits = []; vwFind(1); }, 250); });
$('#vw-find').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); vwFind(e.shiftKey ? -1 : 1); } });
$('#vw-find-next').onclick = () => vwFind(1);
$('#vw-find-prev').onclick = () => vwFind(-1);
$('#vw-pdf').onclick = () => printPages($('#vw-pages'), state.viewer.pog);
// 온라인 POG: 헤더 누르면 도면 위치 창 (제품 찾기와 같은 빨간 칸·화살표)
/* 도면·집기도면에서 매대를 누르면 연결된 POG 페이지를 팝업으로 (사용자)
   pog: POG 문서, fxs: 그 매대에 연결된 페이지들(composeFx 된 것), lang: 'ko' | 번역 언어 이름 (반영된 번역 out이 있으면 그걸로) */
const pogPopTr = new Map();
async function showPogPopup(pog, fxs, lang, title) {
  const body = h('div', { class: 'pogpop' }, h('div', { class: 'mut' }, 'POG 불러오는 중…'));
  modal(h('div', {}, h('h3', {}, title), body), { wide: true });
  let out = null;
  if (lang && lang !== 'ko' && lang !== '한국어') {
    const k = pog.id + '|' + lang;
    if (!pogPopTr.has(k)) { try { const t = await getDoc(doc(db, 'pogs', pog.id, 'translations', lang)); pogPopTr.set(k, t.exists() ? t.data().out || null : null); } catch { pogPopTr.set(k, null); } }
    out = pogPopTr.get(k);
  }
  const L = out ? { ...LABELS_KO, ...(out.__labels || {}) } : LABELS_KO;
  const pogV = out ? { ...pog, coverTitle: out.__pog?.cover || coverTitle(pog), branchName: out.__pog?.store || footStore(pog) } : pog;
  const pages = fxs.map(f => { const fx = applyTr(f, out?.[f.id]); const el = buildPage(fx, pogV, { editable: false, onItem: showItem, L }); syncPage(el, fx, pogV); return el; });
  const z = Math.max(0.3, Math.min(1, (window.innerWidth / ZM() * 0.92 - 70) / 794));
  body.replaceChildren(...pages.map(el => h('div', { class: 'pogpop-page', style: `zoom:${z.toFixed(3)}` }, el)));
}
function showFxDrawing(f, fx) {
  const lang = state.viewer.lang || 'ko';
  const box = h('div', { class: 'fd-dw vw-dwpop' }, h('div', { class: 'mut' }, '도면 불러오는 중…'));
  modal(h('div', {}, h('h3', {}, '도면 위치 · ' + displayName(fx)), box), { wide: true }); // 글자는 사이트 글자 언어로 바뀜
  fdDrawing(box, f.drawingRef, lang);
}
function showItem(it, fx) {
  modal(h('div', { class: 'item-pop' },
    h('div', { class: 'ip-img' }, it.img ? prodImg(it.img, '', { fallback: false }) : null),
    h('div', { class: 'ip-info' },
      h('h3', {}, it.name),
      h('table', {},
        h('tr', {}, h('th', {}, '제품코드'), h('td', {}, it.code)),
        h('tr', {}, h('th', {}, '가격'), h('td', {}, it.price ? '₩' + Number(it.price).toLocaleString() : '-')),
        h('tr', {}, h('th', {}, '바코드'), bcCell(it.code, it.barcode)),
        h('tr', {}, h('th', {}, '매대'), h('td', {}, displayName(fx)))))));
}

/* ---------- 바코드 등록 ----------
   barcodes/{바코드} = { code: 제품코드, name?: 제품명 }. 바코드 하나에 제품 하나, 제품 하나에 바코드 여럿도 됨.
   제품명은 이 화면에서만 보여줌 (제품 찾기에서는 POG의 제품명을 씀). 엑셀 머리글: 제품코드 · 바코드 · (제품명) */
const bcClean = v => String(v ?? '').replace(/\s+/g, '').replace(/^'/, '');
// 엑셀 칸 값 → 글자. 숫자 칸이면 지수 표기 없이. 제품코드는 POG 사이트처럼 8자리 (숫자 칸이라 앞의 0이 빠졌으면 채움)
// 제품코드는 늘 8자리: 숫자로만 된 코드가 짧으면(엑셀에서 앞의 0이 빠진 경우) 앞에 0을 채움 (사용자)
const code8 = c => /^\d{1,7}$/.test(c) ? c.padStart(8, '0') : c;
const cellText = (v, pad = 0) => typeof v === 'number' ? (Number.isInteger(v) ? BigInt(Math.round(v)).toString() : String(v)).padStart(pad, '0') : bcClean(v);
function bcCell(code, siteBc) { // siteBc = POG 사이트에서 같이 가져온 바코드 (바코드 등록에 없을 때 씀)
  const td = h('td', { class: 'mut' }, '…');
  if (!code) { td.textContent = siteBc || '-'; return td; }
  getDocs(query(collection(db, 'barcodes'), where('code', '==', String(code)), limit(5)))
    .then(s => { const t = s.docs.map(d => d.id).join(', ') || siteBc || ''; td.textContent = t || '등록 안 됨'; td.classList.toggle('mut', !t); })
    .catch(() => { td.textContent = siteBc || '-'; });
  return td;
}
async function bcCount() {
  const el = $('#bc-count'); if (!el) return;
  try { const c = await getCountFromServer(collection(db, 'barcodes')); el.textContent = `등록된 바코드 ${c.data().count.toLocaleString()}개`; }
  catch { el.textContent = ''; }
}
// 찾는 글자가 없으면 등록된 바코드 목록 (제품코드 순, 100개씩 '더 보기')
const bcl = { rows: [], last: null, done: false, busy: false };
async function bcList(reset) {
  if (bcl.busy) return;
  if (reset) { bcl.rows = []; bcl.last = null; bcl.done = false; }
  if (bcl.done) return;
  bcl.busy = true;
  try {
    const qs = [collection(db, 'barcodes'), orderBy('code'), ...(bcl.last ? [startAfter(bcl.last)] : []), limit(100)];
    const s = await getDocs(query(...qs));
    bcl.rows.push(...s.docs.map(d => ({ id: d.id, ...d.data() })));
    bcl.last = s.docs.at(-1) || bcl.last; bcl.done = s.docs.length < 100;
  } catch (e) { toast('바코드 목록을 읽지 못했어요: ' + (e.code || e.message)); }
  bcl.busy = false;
  if (!bcClean($('#bc-search').value)) bcRows(bcl.rows, true);
}
function bcRows(rows, listing = false) {
  const body = $('#bc-body'), ed = canEdit('barcodes');
  body.replaceChildren(...(rows.length ? rows.map(r => h('tr', {},
    h('td', {}, r.id), h('td', {}, r.code || ''), h('td', {}, r.name || ''),
    h('td', { class: 'tc' }, ed ? h('button', { class: 'btn ghost danger small', onclick: async () => {
      if (!confirm(`바코드 ${r.id}를 지울까요?`)) return;
      try { await deleteDoc(doc(db, 'barcodes', r.id)); toast('지웠어요'); bcl.rows = bcl.rows.filter(x => x.id !== r.id); bcSearch(); bcCount(); } catch (e) { toast('지우지 못했어요: ' + e.code); }
    } }, '삭제') : null))) : [h('tr', {}, h('td', { colspan: 4, class: 'mut pad' }, $('#bc-search').value.trim() ? '찾는 바코드·제품코드가 없어요.' : bcl.busy ? '불러오는 중…' : '등록된 바코드가 없어요.'))]),
    ...(listing && !bcl.done && rows.length ? [h('tr', {}, h('td', { colspan: 4, class: 'tc' }, h('button', { class: 'btn small ghost', onclick: () => bcList() }, `더 보기 (지금 ${rows.length.toLocaleString()}개)`)))] : []));
}
async function bcSearch() {
  const q = bcClean($('#bc-search').value);
  if (!q) { bcRows(bcl.rows, true); return; }
  try {
    const [one, byCode] = await Promise.all([getDoc(doc(db, 'barcodes', q)), getDocs(query(collection(db, 'barcodes'), where('code', '==', code8(q)), limit(50)))]);
    const m = new Map();
    if (one.exists()) m.set(one.id, { id: one.id, ...one.data() });
    byCode.docs.forEach(d => m.set(d.id, { id: d.id, ...d.data() }));
    bcRows([...m.values()]);
  } catch (e) { toast('찾지 못했어요: ' + (e.code || e.message)); }
}
$('#bc-search').addEventListener('keydown', e => { if (e.key === 'Enter') bcSearch(); });
$('#bc-search').addEventListener('input', e => { if (!e.target.value.trim()) bcRows(bcl.rows, true); });
$('#bc-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, bc = bcClean(f.barcode.value), code = code8(bcClean(f.code.value)), name = f.name.value.trim();
  if (!bc || !code) return;
  if (bc.includes('/')) { toast('바코드에 / 는 쓸 수 없어요'); return; }
  try {
    const [one, same] = await Promise.all([getDoc(doc(db, 'barcodes', bc)), getDocs(query(collection(db, 'barcodes'), where('code', '==', code), limit(1)))]);
    if (one.exists()) { alert(`이미 있는 바코드예요 (등록된 제품코드 ${one.data().code}).\n바꾸려면 찾기에서 지우고 다시 추가해주세요.`); return; }
    if (same.docs.length) { alert(`이미 있는 제품코드예요 (등록된 바코드 ${same.docs[0].id}).\n바꾸려면 찾기에서 지우고 다시 추가해주세요.`); return; }
    await setDoc(doc(db, 'barcodes', bc), { code, ...(name ? { name } : {}), updatedAt: serverTimestamp(), updatedBy: me() });
    toast('저장했어요'); f.reset(); $('#bc-search').value = bc; bcSearch(); bcCount(); bcList(true);
  } catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
});
$('#bc-form').onclick = async () => {
  try {
    const X = await loadXLSX(), wb = X.utils.book_new();
    const ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ['07005574', '8809000000000', '(선택) 제품명']]);
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 30 }];
    X.utils.book_append_sheet(wb, ws, '바코드'); X.writeFile(wb, '바코드_양식.xlsx');
  } catch (e) { alert(e.message); }
};
$('#bc-export').onclick = async () => {
  const b = $('#bc-export'); b.disabled = true; b.textContent = '모으는 중…';
  try {
    const [X, s] = await Promise.all([loadXLSX(), getDocs(collection(db, 'barcodes'))]);
    const rows = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.code).localeCompare(String(b.code)) || a.id.localeCompare(b.id));
    const ws = X.utils.aoa_to_sheet([['제품코드', '바코드', '제품명'], ...rows.map(r => [r.code || '', r.id, r.name || ''])]);
    rows.forEach((_, i) => { for (const c of ['A', 'B']) { const k = c + (i + 2); if (ws[k]) ws[k].t = 's'; } }); // 앞의 0이 안 빠지게 글자로
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 30 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '바코드');
    X.writeFile(wb, `바코드_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
  } catch (e) { alert('엑셀로 저장하지 못했어요: ' + (e.code || e.message)); }
  b.disabled = false; b.textContent = '엑셀로 저장';
};
$('#bc-import').onclick = () => $('#bc-file').click();
$('#bc-file').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  let rows;
  try {
    const X = await loadXLSX(), wb = X.read(await file.arrayBuffer());
    rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  } catch (err) { alert('엑셀을 읽지 못했어요: ' + err.message); return; }
  const head = (rows[0] || []).map(x => String(x).replace(/\s+/g, '').toLowerCase());
  const col = names => head.findIndex(x => names.includes(x));
  const iCode = col(['제품코드', '상품코드', 'code', 'productcode', 'itemcode']), iBc = col(['바코드', 'barcode']), iName = col(['제품명', '상품명', 'name', 'productname']) >= 0 ? col(['제품명', '상품명', 'name', 'productname']) : head.findIndex((x, i) => i !== iCode && i !== iBc && /제품명|상품명|품명|이름|name/.test(x)); // '제품명(한글)'처럼 써도 찾음
  if (iCode < 0 || iBc < 0) { alert("첫 줄(머리글)에 '제품코드'와 '바코드'가 있어야 해요.\n'빈 양식 받기'로 받은 파일에 붙여넣어 올려주세요."); return; }
  // 이미 있는 바코드·제품코드는 바꾸지 않고 건너뜀 (사용자). 건너뛴 줄은 이 화면에만 한 번 보여줌
  toast('지금 등록된 바코드를 확인하는 중…');
  let exBc, exCode, exName;
  try {
    const all = await getDocs(collection(db, 'barcodes'));
    exBc = new Map(all.docs.map(d => [d.id, d.data().code])); exName = new Map(all.docs.map(d => [d.id, d.data().name || ''])); exCode = new Map(all.docs.map(d => [String(d.data().code), d.id]));
  } catch (err) { alert('등록된 바코드를 읽지 못했어요: ' + (err.code || err.message)); return; }
  const map = new Map(), skip = [], seenBc = new Map(), seenCode = new Map(), nameUpd = new Map(); let sameN = 0;
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, bc = cellText(r[iBc]), code = code8(cellText(r[iCode])), name = iName >= 0 ? String(r[iName] ?? '').trim() : '';
    if (!bc && !code) return;
    if (bc && code && exBc.get(bc) === code) { // 이미 똑같이 등록된 줄: 제품명만 새로 있으면 제품명만 채움 (바코드·제품코드는 그대로)
      if (name && name !== exName.get(bc) && !nameUpd.has(bc)) nameUpd.set(bc, name); else sameN++;
      return;
    }
    const why = !bc ? '바코드 없음' : !code ? '제품코드 없음' : bc.includes('/') ? '바코드에 / 있음'
      : exBc.has(bc) ? `이미 있는 바코드 (등록된 제품코드 ${exBc.get(bc)})`
      : exCode.has(code) ? `이미 있는 제품코드 (등록된 바코드 ${exCode.get(code)})`
      : seenBc.has(bc) ? `파일 안에 같은 바코드가 또 있음 (${seenBc.get(bc)}번째 줄)`
      : seenCode.has(code) ? `파일 안에 같은 제품코드가 또 있음 (${seenCode.get(code)}번째 줄)` : '';
    if (why) { skip.push({ line, bc, code, name, why }); return; }
    seenBc.set(bc, line); seenCode.set(code, line);
    map.set(bc, { code, name });
  });
  const kinds = {};
  skip.forEach(x => { const k = x.why.replace(/ \(.*\)$/, ''); kinds[k] = (kinds[k] || 0) + 1; });
  if (!map.size && !nameUpd.size) {
    bcReport(skip, file.name, 0, sameN);
    alert(skip.length ? `새로 올릴 줄이 없어요.${sameN ? `\n(${sameN.toLocaleString()}줄은 이미 똑같이 등록돼 있어요)` : ''}\n건너뛴 줄은 화면 아래 목록에서 볼 수 있어요.` : `파일의 ${sameN.toLocaleString()}줄이 모두 이미 똑같이 등록돼 있어요. 새로 올릴 것이 없어요.`);
    return;
  }
  const go = h('button', { class: 'btn primary' }, map.size ? `${map.size.toLocaleString()}개 올리기${nameUpd.size ? ` · 제품명 ${nameUpd.size.toLocaleString()}개 채우기` : ''}` : `제품명 ${nameUpd.size.toLocaleString()}개 채우기`);
  const close = modal(h('div', {}, h('h3', {}, '바코드 엑셀 올리기'),
    h('ul', { class: 'steps' },
      h('li', {}, `새로 올릴 바코드 ${map.size.toLocaleString()}개`),
      nameUpd.size ? h('li', {}, `이미 등록된 바코드에 제품명만 채우기 ${nameUpd.size.toLocaleString()}개 (바코드·제품코드는 그대로)`) : null,
      sameN ? h('li', { class: 'mut' }, `이미 똑같이 등록된 줄 ${sameN.toLocaleString()}개 (그대로 둬요)`) : null,
      skip.length ? h('li', { class: 'warn' }, `건너뛰는 줄 ${skip.length.toLocaleString()}개 (이미 있는 것은 바꾸지 않아요)`,
        h('div', { class: 'mut' }, Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(' · '))) : null,
      iName < 0 ? h('li', { class: 'mut' }, '제품명 열이 없어요 (괜찮아요)') : null),
    h('p', { class: 'mut' }, '건너뛴 줄은 올린 뒤 이 화면 아래에 목록으로 보여드려요 (다른 화면으로 가면 사라져요).'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true;
    const list = [...[...map].map(([bc, r]) => ['set', bc, r]), ...[...nameUpd].map(([bc, n]) => ['name', bc, n])]; let done = 0;
    try {
      for (let i = 0; i < list.length; i += 400) {
        const b = writeBatch(db);
        for (const [op, bc, r] of list.slice(i, i + 400)) {
          if (op === 'set') b.set(doc(db, 'barcodes', bc), { code: r.code, ...(r.name ? { name: r.name } : {}), updatedAt: serverTimestamp(), updatedBy: me() });
          else b.update(doc(db, 'barcodes', bc), { name: r, updatedAt: serverTimestamp(), updatedBy: me() });
        }
        await b.commit(); done = Math.min(list.length, i + 400); go.textContent = `올리는 중… ${done.toLocaleString()} / ${list.length.toLocaleString()}`;
      }
      close(); toast([map.size ? `바코드 ${map.size.toLocaleString()}개를 올렸어요` : '', nameUpd.size ? `제품명 ${nameUpd.size.toLocaleString()}개를 채웠어요` : '', skip.length ? `${skip.length}개는 건너뜀` : ''].filter(Boolean).join(' · ')); bcCount(); bcList(true);
      bcReport(skip, file.name, map.size, sameN);
    } catch (err) { alert(`올리다가 멈췄어요 (${done.toLocaleString()}개까지 저장됨): ${err.code || err.message}`); go.disabled = false; go.textContent = '다시 올리기'; }
  };
});
// 건너뛴 줄 알림: 이 화면에만, 한 번만 (다른 화면으로 가거나 닫으면 사라지고 저장하지 않음)
function bcReport(skip, fileName, okN, sameN = 0) {
  const box = $('#bc-report'); if (!box) return;
  if (!skip.length) { box.replaceChildren(); box.classList.add('hidden'); return; }
  const dl = h('button', { class: 'btn small ghost', onclick: async () => {
    try {
      const X = await loadXLSX(), ws = X.utils.aoa_to_sheet([['줄', '바코드', '제품코드', '제품명', '건너뛴 이유'], ...skip.map(x => [x.line, x.bc, x.code, x.name, x.why])]);
      skip.forEach((_, i) => { for (const c of ['B', 'C']) { const k = c + (i + 2); if (ws[k]) ws[k].t = 's'; } });
      ws['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 12 }, { wch: 24 }, { wch: 44 }];
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '건너뛴 줄'); X.writeFile(wb, `바코드_건너뛴줄_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
    } catch (e) { alert(e.message); }
  } }, '엑셀로 받기');
  box.replaceChildren(
    h('div', { class: 'bc-rep-head' }, h('b', {}, `'${fileName}' 에서 건너뛴 줄 ${skip.length.toLocaleString()}개`), h('span', { class: 'mut' }, ` · 올린 줄 ${okN.toLocaleString()}개${sameN ? ` · 이미 똑같이 등록된 줄 ${sameN.toLocaleString()}개` : ''}`),
      h('span', { class: 'sp' }), dl, h('button', { class: 'modal-x bc-rep-x', title: '닫기', onclick: () => bcReport([], '', 0) }, '×')),
    h('p', { class: 'mut' }, '이미 있는 바코드·제품코드는 바꾸지 않았어요. 바꾸려면 아래 찾기에서 지우고 다시 올려주세요. 이 목록은 다른 화면으로 가면 사라져요.'),
    h('div', { class: 'bc-rep-wrap' }, h('table', { class: 'gl-table' },
      h('thead', {}, h('tr', {}, h('th', { style: 'width:56px' }, '줄'), h('th', { style: 'width:150px' }, '바코드'), h('th', { style: 'width:100px' }, '제품코드'), h('th', {}, '이유'))),
      h('tbody', {}, ...skip.slice(0, 500).map(x => h('tr', {}, h('td', {}, x.line), h('td', {}, x.bc), h('td', {}, x.code), h('td', {}, x.why)))))),
    ...(skip.length > 500 ? [h('p', { class: 'mut' }, `앞의 500개만 보여요. 전부는 '엑셀로 받기'로 보세요.`)] : []));
  box.classList.remove('hidden');
}

/* ---------- 3. 제품 찾기 (휴대폰용) ----------
   매장 고르기 → 바코드 사진 찍기(또는 입력) → barcodes/{바코드}로 제품코드 → 그 매장 최종 POG의 items[].code에서 찾기
   → POG 위치(위에서 몇 번째 선반·파이프, 왼쪽에서 몇 번째) + 그림에 강조 + 도면에서 그 매대(drawingRef) 강조.
   바코드 읽기: 휴대폰 기본 기능(BarcodeDetector, 안드로이드 크롬) → 없으면 ZXing(아이폰 등, 누를 때만 불러옴) */
const fd = { pogId: null, fixtures: null, shown: [], trs: {}, lang: 'ko', last: null, dwCache: new Map() };
// 화면 글자 (제품 찾기 등): 사이트 글자 언어를 따름. 한국어·영어는 그대로, 일본어·스페인어·러시아어는 사전(I18N)에서, 없으면 영어
const T = (ko, en) => UI.lang === 'ko' ? ko : UI.lang === 'en' ? en : (i18nStr(ko) ?? en);
const TL = o => o[UI.lang] ?? o.en ?? o.ko; // 숫자가 들어간 글자 {ko, en, ja, es, ru}
function fdStores() { // 최종 POG가 있는 매장 (매장코드마다 가장 최근 최종본)
  const m = new Map();
  for (const p of state.pogs) {
    if (p.status !== 'final') continue;
    const k = String(p.storeCode || p.id), o = m.get(k);
    if (!o || (p.finalizedAt?.toMillis?.() || 0) > (o.finalizedAt?.toMillis?.() || 0)) m.set(k, p);
  }
  return [...m.values()].map(p => {
    const st = state.stores.find(x => String(x.code) === String(p.storeCode));
    const dwd = [...state.dwMap.values()].find(d => String(d.storeCode) === String(p.storeCode) && d.status === 'final');
    return { pog: p, name: (st && partnerBranch(st.partner, st.branch)) || (dwd && partnerBranch(dwd.partner, dwd.branch)) || dwd?.storeName || p.branchName || p.storeName || p.storeCode, code: p.storeCode, dw: dwd };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
// 1단계: 매장 카드 목록 (마지막으로 고른 매장은 '최근'). 2단계: 그 매장에서 바코드 찍기
function renderFdStores() {
  const box = $('#fd-stores'); if (!box) return;
  const list = fdStores(); let last = null;
  try { last = localStorage.getItem('fd-store'); } catch { }
  box.replaceChildren(...(list.length ? list.map(x => h('button', { type: 'button', class: 'fd-store-card' + (x.pog.id === last ? ' recent' : ''), onclick: () => fdChoose(x.pog.id) },
    h('div', { class: 'fd-sc-name' }, x.name),
    h('div', { class: 'fd-sc-sub' }, [x.code, x.dw ? T('도면 있음', 'Floor plan') : T('도면 없음', 'No floor plan')].filter(Boolean).join(' · ')),
    x.pog.id === last ? h('span', { class: 'fd-sc-recent' }, T('최근', 'Recent')) : null,
    h('span', { class: 'fd-sc-go' }, '›'))) : [h('div', { class: 'fd-card mut' }, T('볼 수 있는 매장이 없어요. 최종 POG가 있는 매장만 나와요.', 'No store available. Only stores with a final POG are shown.'))]));
  if (fd.pogId && !list.some(x => x.pog.id === fd.pogId)) fdStep(1);
  renderFdSeg();
}
function fdChoose(pogId) {
  try { localStorage.setItem('fd-store', pogId); } catch { }
  if (pogId !== fd.pogId || !fd.fixtures) fdOpen(pogId);
  fdStep(2);
}
function fdStep(n) {
  fd.step = n;
  $('#fd-step1').classList.toggle('hidden', n !== 1); $('#fd-step2').classList.toggle('hidden', n !== 2);
  $('#fd-back').classList.toggle('hidden', n !== 2);
  if (n === 1) { fd.pogId = null; fd.fixtures = null; fd.last = null; $('#fd-result').replaceChildren(); $('#fd-q').value = ''; $('#fd-step2').classList.remove('has-result'); renderFdStores(); }
  else renderFdSeg();
  window.scrollTo(0, 0);
}
$('#fd-back').onclick = () => fdStep(1);
async function fdOpen(pogId) {
  fd.pogId = pogId || null; fd.fixtures = null; fd.trs = {}; fd.last = null;
  $('#fd-result').replaceChildren();
  if (!pogId) { renderFdSeg(); return; }
  try {
    const [fs, ts] = await Promise.all([getDocs(query(collection(db, 'pogs', pogId, 'fixtures'), orderBy('order'))), getDocs(collection(db, 'pogs', pogId, 'translations')).catch(() => ({ docs: [] }))]);
    if (fd.pogId !== pogId) return;
    fd.fixtures = fs.docs.map(d => ({ id: d.id, ...d.data() }));
    fd.shown = composeFx(fd.fixtures);
    fd.trs = Object.fromEntries(ts.docs.map(d => [d.id, d.data()]).filter(([, d]) => d.out));
  } catch (e) { toast(T('POG를 읽지 못했어요: ', 'Could not load POG: ') + (e.code || e.message)); }
  renderFdSeg();
}
function renderFdSeg() { // 언어: 한국어·English는 늘, 그 밖의 언어는 번역이 있는 POG일 때
  const langs = [...new Set(['English', ...Object.keys(fd.trs || {})])];
  segButtons($('#fd-seg'), [['ko', '한국어'], ...langs.map(l => [l, l])], fd.lang, l => { fd.lang = l; fd.langSet = true; renderFdSeg(); if (fd.step !== 2) renderFdStores(); if (fd.last) fdShow(fd.last); });
  renderFdStoresText();
}
function renderFdStoresText() {
  const cur = fd.pogId && fdStores().find(x => x.pog.id === fd.pogId);
  $('#fd-title').textContent = fd.step === 2 && cur ? cur.name : T('매장 선택', 'Choose a store');
  $('#fd-back-t').textContent = T('매장', 'Stores');
  $('#fd-pick-tip').textContent = T('제품을 찾을 매장을 골라주세요.', 'Choose the store to find products in.');
  $('#fd-cam-t').textContent = T('바코드 찍기', 'Scan barcode');
  $('#fd-q').placeholder = T('바코드 또는 제품코드', 'Barcode or item code');
  $('#fd-go').textContent = T('찾기', 'Find');
  $('#fd-tip').textContent = T('바코드가 화면에 크게, 흔들리지 않게 찍어주세요.', 'Take a close, steady photo of the barcode.');
}
// 사진에서 바코드 읽기
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
let zxP = null;
const loadZXing = () => zxP ||= new Promise((ok, no) => {
  if (window.ZXing) return ok(window.ZXing);
  const sc = h('script', { src: ZXING_URL }); sc.onload = () => ok(window.ZXing);
  sc.onerror = () => { zxP = null; no(new Error(T('바코드 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.', 'Could not load the barcode reader. Check your connection.'))); };
  document.head.append(sc);
});
async function readBarcode(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(T('사진을 열지 못했어요', 'Could not open the photo'));
  if ('BarcodeDetector' in window) {
    try { const r = await new window.BarcodeDetector().detect(bmp); if (r[0]?.rawValue) return r[0].rawValue; } catch { }
  }
  const Z = await loadZXing();
  // 크기를 몇 가지로 바꿔 가며 시도 (흰 여백을 붙여야 잘 읽힘)
  for (const max of [1200, 1800, 800, 2600]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k), pad = 40;
    const c = h('canvas'); c.width = w + pad * 2; c.height = hh + pad * 2;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, pad, pad, w, hh);
    try {
      const rd = new Z.MultiFormatReader(); rd.setHints(new Map([[Z.DecodeHintType.TRY_HARDER, true]]));
      return rd.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText();
    } catch { }
  }
  throw new Error(T('바코드를 읽지 못했어요. 더 가까이, 밝은 곳에서 다시 찍거나 숫자를 직접 넣어주세요.', 'Could not read the barcode. Try closer, in better light, or type the number.'));
}
$('#fd-photo').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!fd.pogId) { alert(T('먼저 매장을 골라주세요', 'Choose a store first')); return; }
  $('#fd-result').replaceChildren(h('div', { class: 'fd-card mut' }, T('바코드를 읽는 중…', 'Reading barcode…')));
  try { const code = await readBarcode(f); $('#fd-q').value = code; await fdFind(code); }
  catch (err) { $('#fd-result').replaceChildren(h('div', { class: 'fd-card fd-err' }, err.message)); }
});
$('#fd-form').addEventListener('submit', e => { e.preventDefault(); $('#fd-q').blur(); fdFind($('#fd-q').value); });
async function fdFind(q) {
  q = bcClean(q);
  if (!q) return;
  if (!fd.pogId) { alert(T('먼저 매장을 골라주세요', 'Choose a store first')); return; }
  if (!fd.fixtures) { toast(T('POG를 불러오는 중이에요', 'Loading POG…')); return; }
  let code = code8(q), barcode = null;
  try { const d = await getDoc(doc(db, 'barcodes', q)); if (d.exists()) { code = String(d.data().code); barcode = q; } } catch { }
  if (!barcode) for (const fx of fd.shown) for (const it of fx.items || []) if (it.barcode && String(it.barcode) === q) { code = String(it.code); barcode = q; }
  const hits = [];
  for (const fx of fd.shown) for (const it of fx.items || []) if (String(it.code) === code) hits.push({ fx, it });
  fd.last = { q, code, barcode, hits };
  fdShow(fd.last);
}
// POG 그림에서 몇 번째 단, 왼쪽에서 몇 번째인지
function fdPos(fx, it) {
  const g = it._g || 0, props = (fx.props || []).filter(p => (p._g || 0) === g && p.w >= 20);
  const cx = it.x + it.w / 2, bottom = it.y + it.h;
  const rows = [];
  for (const p of [...props].sort((a, b) => a.y - b.y)) { const last = rows.at(-1); if (last && Math.abs(last.y - p.y) <= 6) last.ps.push(p); else rows.push({ y: p.y, ps: [p] }); }
  const under = (r) => r.ps.some(p => cx >= p.x - 4 && cx <= p.x + p.w + 4);
  let best = null;
  rows.forEach((r, i) => {
    if (!under(r)) return;
    const pipe = r.ps.some(p => /파이프/.test(p.kind || '')), d = pipe ? it.y - r.y : r.y - bottom; // 선반: 제품 아래 / 파이프: 제품 위
    if (d >= -12 && (!best || d < best.d)) best = { i, d, pipe };
  });
  if (!best) return null;
  const row = rows[best.i];
  // 같은 단에 놓인 제품들의 가로 위치 → 왼쪽에서 몇 번째 (위아래로 쌓인 것은 한 칸)
  const onRow = (fx.items || []).filter(o => {
    if ((o._g || 0) !== g) return false;
    const ocx = o.x + o.w / 2, d = best.pipe ? o.y - row.y : row.y - (o.y + o.h);
    return d >= -12 && d < 60 && row.ps.some(p => ocx >= p.x - 4 && ocx <= p.x + p.w + 4);
  });
  const cols = [...new Set(onRow.map(o => Math.round((o.x + o.w / 2) / 8)))].sort((a, b) => a - b);
  const col = cols.indexOf(Math.round(cx / 8)) + 1;
  return { row: best.i + 1, rows: rows.length, pipe: best.pipe, col: col || null, cols: cols.length };
}
function fdShow({ q, code, barcode, hits }) {
  const box = $('#fd-result'), out = fd.lang !== 'ko' ? fd.trs[fd.lang]?.out : null;
  $('#fd-step2').classList.add('has-result'); // 휴대폰: 찾은 뒤에는 위쪽 찍기 칸을 한 줄로 줄여서 결과가 한 화면에 (사용자)
  if (!hits.length) {
    box.replaceChildren(h('div', { class: 'fd-card fd-err' }, h('b', {}, q), h('div', {}, barcode
      ? TL({ ko: `제품코드 ${code} · 이 매장 POG에 없는 제품이에요.`, en: `Item code ${code} · not in this store's POG.`, ja: `商品コード ${code} · この店舗のPOGにはありません。`, es: `Código ${code} · no está en el POG de esta tienda.`, ru: `Код товара ${code} · нет в POG этого магазина.` })
      : T('등록된 바코드가 아니고, 이 매장 POG의 제품코드도 아니에요.', 'Not a registered barcode or an item code in this POG.'))));
    return;
  }
  const it0 = hits[0].it;
  const bcTd = h('span', {}, barcode || '…');
  if (!barcode) getDocs(query(collection(db, 'barcodes'), where('code', '==', code), limit(3))).then(s => { bcTd.textContent = s.docs.map(d => d.id).join(', ') || '-'; }).catch(() => { bcTd.textContent = '-'; });
  const nodes = [h('div', { class: 'fd-card fd-prod' },
    it0.img ? prodImg(it0.img, '', { fallback: false }) : h('div', { class: 'fd-noimg' }),
    h('div', { class: 'fd-pi' }, h('b', {}, it0.name || code),
      h('div', {}, T('제품코드 ', 'Item ') + code), h('div', {}, T('바코드 ', 'Barcode '), bcTd),
      it0.price ? h('div', {}, '₩' + Number(it0.price).toLocaleString()) : null,
      hits.length > 1 ? h('div', { class: 'fd-many' }, TL({ ko: `이 매장에 ${hits.length}곳 있어요`, en: `${hits.length} locations in this store`, ja: `この店舗に${hits.length}か所あります`, es: `${hits.length} ubicaciones en esta tienda`, ru: `Мест в этом магазине: ${hits.length}` })) : null))];
  // 여러 곳이면 휴대폰에서는 탭으로 한 곳씩 (PC는 모두 펼침)
  if (hits.length > 1) {
    const tabs = h('div', { class: 'fd-tabs' }, ...hits.map((x, n) => h('button', { type: 'button', class: 'fd-tab' + (n ? '' : ' on'),
      onclick: () => { $$('#fd-result .fd-tab').forEach((t, i) => t.classList.toggle('on', i === n)); $$('#fd-result .fd-loc').forEach((c, i) => c.classList.toggle('on', i === n)); } },
      `📍${n + 1} `, displayName((x.fx._parts || [x.fx])[x.it._g || 0] || x.fx))));
    nodes.push(tabs);
  }
  hits.forEach(({ fx, it }, n) => {
    const part = (fx._parts || [fx])[it._g || 0] || fx, fxT = applyTr(fx, out?.[part.id] || out?.[fx.id]);
    const name = (out?.[part.id]?.headerName) || displayName(part), pos = fdPos(fx, it);
    const posTxt = !pos ? T('위치를 계산하지 못했어요 (집기 정보 없음)', 'Position unknown')
      : TL({
        ko: `위에서 ${pos.row}번째 ${pos.pipe ? '파이프' : '선반'}${pos.col ? ` · 왼쪽에서 ${pos.col}번째` : ''}`,
        en: `${pos.pipe ? 'Pipe' : 'Shelf'} ${pos.row} from top${pos.col ? ` · ${ordinal(pos.col)} from left` : ''}`,
        ja: `上から${pos.row}番目の${pos.pipe ? 'パイプ' : '棚'}${pos.col ? ` · 左から${pos.col}番目` : ''}`,
        es: `${pos.pipe ? 'Tubo' : 'Estante'} ${pos.row}.º desde arriba${pos.col ? ` · ${pos.col}.º desde la izquierda` : ''}`,
        ru: `${pos.pipe ? 'Труба' : 'Полка'} ${pos.row}-я сверху${pos.col ? ` · ${pos.col}-й слева` : ''}`,
      });
    const W = window.innerWidth >= 900 ? Math.min(520, Math.floor((Math.min(window.innerWidth, 1160) - 32 - 28 - 18) / 2)) : Math.min(window.innerWidth - 56, 520), cv = buildCanvas(fxT, W, fdCanvasH(fxT, W));
    cv.classList.add('fd-dim');
    cv.querySelector(`.cv-item[data-id="${CSS.escape(String(it.id))}"]`)?.classList.add('fd-hit');
    const dwBox = h('div', { class: 'fd-dw' }, h('div', { class: 'mut' }, T('도면 불러오는 중…', 'Loading floor plan…')));
    nodes.push(h('div', { class: 'fd-card fd-loc' + (n ? '' : ' on') },
      h('div', { class: 'fd-h' }, h('span', { class: 'fd-no' }, hits.length > 1 ? n + 1 : '📍'), h('div', {}, h('b', {}, name), h('div', { class: 'fd-pos' }, posTxt))),
      h('div', { class: 'fd-two' }, // 휴대폰: 도면 먼저, 그다음 POG · PC: 양옆 나란히 (사용자)
        h('div', { class: 'fd-col' }, h('div', { class: 'fd-sub' }, T('도면', 'Floor plan')), dwBox),
        h('div', { class: 'fd-col' }, h('div', { class: 'fd-sub' }, 'POG'), h('div', { class: 'fd-cv' }, cv)))));
    fdDrawing(dwBox, part.drawingRef);
  });
  box.replaceChildren(...nodes);
  if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'smooth' }); // 휴대폰: 한 화면에 다 보이게 맨 위부터
  else box.querySelector('.fd-loc')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// 제품 찾기 POG 그림 높이: 매대 모양(가로:세로)에 맞춰서 아래 빈 곳이 크게 남지 않게
function fdCanvasH(fx, W) {
  const all = [...(fx.items || []), ...(fx.props || []), ...(fx.panels || [])].filter(o => o.w > 0);
  if (!all.length) return Math.round(W * 0.6);
  let x0 = Math.min(...all.map(o => o.x)), x1 = Math.max(...all.map(o => o.x + o.w));
  let y0 = Math.min(...all.map(o => o.y)), y1 = Math.max(...all.map(o => o.y + Math.max(o.h || 0, 4)));
  if (okCut(fx.cut)) ({ x0, y0, x1, y1 } = fx.cut); // 자른 매대는 자른 크기로
  const r = (y1 - y0) / Math.max(1, x1 - x0);
  const maxH = window.innerWidth <= 700 ? Math.max(170, window.innerHeight * 0.3) : W * 1.6; // 휴대폰: 화면 높이의 30%까지만
  return Math.round(Math.max(Math.min(W * 0.35, maxH), Math.min(maxH, W * r + 24)));
}
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
// lang: 제품 찾기는 lang, 온라인 POG 헤더 누르기는 그 화면 언어
async function fdDrawing(box, ref, lang = fd.lang) { // lang = 도면 내용 언어 (글자는 사이트 글자 언어 T)
  if (!ref?.storeId || !ref.vId) { box.replaceChildren(h('div', { class: 'mut' }, T('이 매대는 도면과 연결되지 않았어요.', 'This fixture is not linked to the floor plan.'))); return; }
  try {
    const key = `${ref.storeId}|${ref.vId}|${lang}`;
    let c = fd.dwCache.get(key);
    if (!c) {
      const [v, t] = await Promise.all([getDoc(doc(db, 'drawings', ref.storeId, 'versions', ref.vId)),
        lang !== 'ko' ? getDoc(doc(db, 'drawings', ref.storeId, 'translations', lang)).catch(() => null) : null]);
      if (!v.exists()) throw new Error('no version');
      c = { v: { id: v.id, ...v.data() }, tr: t?.exists?.() ? t.data() : null }; fd.dwCache.set(key, c);
    }
    const en = lang !== 'ko' && c.tr;
    box.replaceChildren(drawingView(c.v, en ? 'en' : 'ko', { only: ref.gid, plain: true, ctx: { vId: c.v.id, trDoc: c.tr || {}, lang: lang } }));
    setTimeout(() => box.querySelector('.fd-on')?.scrollIntoView({ block: 'nearest', inline: 'center' }), 50);
  } catch { box.replaceChildren(h('div', { class: 'mut' }, T('도면을 불러오지 못했어요.', 'Could not load the floor plan.'))); }
}

/* ---------- 3. 용어 사전 ---------- */
const norm = t => (t || '').toLowerCase().replace(/\s+/g, ''); // 띄어쓰기·대소문자 무시
const MAKE_CATS = ['선반/파이프', '집기']; // '제작필요' 체크칸이 있는 분류 (선반·고리·집기 수량 엑셀 시트 나누기, 사용자)
const CODE_CATS = ['고리타입', '집기']; // 선반/파이프는 제품코드 필요 없음 (사용자) // 제품코드를 넣는 분류 (고리·집기 수량 엑셀에 쓰임)
const catOrder = c => { const i = CATS.indexOf(c); return i < 0 ? CATS.length : i; };
const oldCats = () => [...new Set(state.glossary.map(g => g.cat).filter(c => c && !CATS.includes(c)))];
const catLabel = c => CATS.includes(c) ? c : `${c} (예전)`;
// 한국어·영어 말고 추가된 언어들 (각 단어의 tr: { 언어이름: 번역 })
const glLangs = () => [...new Set(state.glossary.flatMap(g => Object.keys(g.tr || {})))].sort((a, b) => a.localeCompare(b));
function glSearch(q) {
  const n = norm(q);
  return state.glossary.filter(g => [g.ko, g.en, g.code, ...Object.values(g.tr || {})].some(t => norm(t).includes(n)))
    .sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || (a.ko || '').localeCompare(b.ko || '', 'ko'));
}
// 편집 기록: glossaryLog에 누가 언제 무엇을 바꿨는지 남김 (화면에는 '변경 기록'·ⓘ로만 작게)
const me = () => state.user.email.toLowerCase();
const logEntry = (g, action, changes = []) => ({ gid: g.id, cat: g.cat || '', ko: g.ko || '', action, changes, by: me(), byName: myName(), at: serverTimestamp() });
const glLog = (g, action, changes) => addDoc(collection(db, 'glossaryLog'), logEntry(g, action, changes)).catch(() => { });
const fieldLabel = f => ({ ko: '한국어', en: 'English', cat: '분류', code: '제품코드', make: '제작필요' }[f] || f.replace(/^tr\./, ''));

let glDirty = false;
function refreshGlossaryLists() {
  const dl = $('#dl-fixtureType'); dl.innerHTML = '';
  glossaryOf('매대타입').forEach(g => dl.append(h('option', { value: g.ko })));
  const dx = $('#dl-extras'); dx.innerHTML = '';
  glossaryOf('집기').forEach(g => dx.append(h('option', { value: g.ko })));
  $$('select.hook-sel').forEach(sel => fillHookSelect(sel, sel.value));
  state.pageEls?.forEach(b => { if (b._sp && !b.querySelector('.sp-list')?.contains(document.activeElement)) renderSp(b); });
}
function setGlCat(c) {
  state.glCat = c;
  if (CATS.includes(c)) $('#gl-add-cat').value = c;
  syncAddCode();
}
const syncAddCode = () => $('#gl-add').code.classList.toggle('hidden', !CODE_CATS.includes($('#gl-add-cat').value));

// 가져온 POG의 팀명을 사전 '팀명'에 자동으로 추가 (사전을 편집할 수 있는 계정에서만)
// 문서 ID를 팀명으로 정해서 여러 사람이 동시에 열어도 한 번만 생김
const teamDocId = name => 'team_' + name.replace(/[\/.#$\[\]]/g, '_');
const teamsChecked = new Set(); // 팀명 목록이 없는 예전 POG는 매대를 한 번만 읽어서 확인
let teamTimer = null, glLoaded = false;
const scheduleTeamSync = () => { clearTimeout(teamTimer); teamTimer = setTimeout(syncTeams, 1500); };
async function syncTeams() {
  if (!glLoaded || !canEdit('glossary')) return;
  const names = new Set();
  for (const p of state.pogs) {
    if (Array.isArray(p.teams)) p.teams.forEach(t => names.add(t));
    else if (!teamsChecked.has(p.id)) {
      teamsChecked.add(p.id);
      try { (await getDocs(collection(db, 'pogs', p.id, 'fixtures'))).docs.forEach(d => names.add(catName(d.data().teamName))); } catch { }
    }
  }
  const have = new Set(glossaryOf('팀명').map(g => norm(g.ko)));
  for (const name of names) {
    if (!name || have.has(norm(name))) continue;
    have.add(norm(name));
    const id = teamDocId(name);
    try {
      await setDoc(doc(db, 'glossary', id), { cat: '팀명', ko: name, auto: true, createdAt: serverTimestamp(), createdBy: me() }, { merge: true });
      glLog({ id, cat: '팀명', ko: name }, 'auto', []);
    } catch { }
  }
}
function renderGlossary() {
  const body = $('#gl-body');
  if (body.contains(document.activeElement)) { glDirty = true; return; }
  glDirty = false;
  const q = $('#gl-q').value.trim();
  $('#gl-q-clear').classList.toggle('hidden', !q);

  const tabs = $('#gl-tabs'); tabs.innerHTML = '';
  tabs.classList.toggle('dim', !!q);
  if (!CATS.includes(state.glCat) && !oldCats().includes(state.glCat)) state.glCat = CATS[0];
  [...CATS, ...oldCats()].forEach(c => tabs.append(h('button', { class: !q && c === state.glCat ? 'on' : '', onclick: () => { $('#gl-q').value = ''; setGlCat(c); renderGlossary(); } },
    `${catLabel(c)} `, h('span', { class: 'cnt' }, glossaryOf(c).length))));

  // 추가 언어 선택 칸
  const langs = glLangs(), lsel = $('#gl-lang');
  if (state.glLang && !langs.includes(state.glLang)) state.glLang = '';
  lsel.innerHTML = '';
  lsel.append(h('option', { value: '' }, langs.length ? '선택 안 함' : '(아직 없음)'), ...langs.map(l => h('option', { value: l }, l)));
  lsel.value = state.glLang;
  const lang = state.glLang;

  const rows = q ? glSearch(q) : glossaryOf(state.glCat);
  $('#gl-info').textContent = q ? `'${q}' 검색 결과 ${rows.length}개 · 전체 분류에서 찾았어요`
    : state.glCat === '팀명' ? '가져온 POG의 팀명이 자동으로 들어와요. 영어(와 다른 언어)만 채우면 돼요.'
    : !CATS.includes(state.glCat) ? `예전 분류예요. 필요한 단어는 검색해서 분류를 바꾸고, 나머지는 지워주세요.` : '';
  const showCode = q ? rows.some(g => CODE_CATS.includes(g.cat)) : CODE_CATS.includes(state.glCat);
  const showMake = q ? rows.some(g => MAKE_CATS.includes(g.cat)) : MAKE_CATS.includes(state.glCat);
  $('#gl-head').innerHTML = '';
  $('#gl-head').append(h('tr', {}, showCode ? h('th', { class: 'gl-code-col' }, '제품코드') : null, q ? h('th', { class: 'gl-cat-col' }, '분류') : null, h('th', {}, '한국어'), h('th', {}, 'English'), lang ? h('th', {}, lang) : null, showMake ? h('th', { class: 'gl-make-col', title: '체크하면 선반·고리·집기 수량 엑셀의 1번 시트(선반·파이프·제작비품)에 들어가요' }, '제작필요') : null, h('th', {})));

  body.innerHTML = '';
  if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 3 + (q ? 1 : 0) + (lang ? 1 : 0) + (showCode ? 1 : 0) + (showMake ? 1 : 0), class: 'mut pad' },
    q ? '저장된 단어가 없어요. 위 칸에서 바로 추가할 수 있어요.' : '등록된 단어가 없어요.')));
  const ed = canEdit('glossary'); // 글사부·관리자만 편집, 나머지는 보기
  rows.forEach(g => {
    const inp = (f) => {
      const el = h('input', { value: g[f] || '', disabled: !ed });
      el.addEventListener('change', async () => {
        const v = el.value.trim();
        await updateDoc(doc(db, 'glossary', g.id), { [f]: v, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f, from: g[f] || '', to: v }]);
        toast('수정했어요');
      });
      return el;
    };
    const trInp = () => {
      const el = h('input', { value: g.tr?.[lang] || '', disabled: !ed });
      el.addEventListener('change', async () => {
        const v = el.value.trim();
        await updateDoc(doc(db, 'glossary', g.id), new FieldPath('tr', lang), v, 'updatedAt', serverTimestamp(), 'updatedBy', me());
        glLog(g, 'edit', [{ f: 'tr.' + lang, from: g.tr?.[lang] || '', to: v }]);
        toast('수정했어요');
      });
      return el;
    };
    let catCell = null;
    if (q) {
      const sel = h('select', { class: 'gl-cat-sel', disabled: !ed }, ...[...CATS, ...(CATS.includes(g.cat) ? [] : [g.cat])].map(c => h('option', { value: c }, catLabel(c))));
      sel.value = g.cat;
      sel.addEventListener('change', async () => {
        await updateDoc(doc(db, 'glossary', g.id), { cat: sel.value, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f: 'cat', from: g.cat, to: sel.value }]);
        toast(`'${sel.value}'(으)로 옮겼어요`);
      });
      catCell = h('td', {}, sel);
    }
    const codeCell = showCode ? h('td', {}, CODE_CATS.includes(g.cat) ? inp('code') : null) : null;
    let makeCell = null;
    if (showMake) {
      const cb = MAKE_CATS.includes(g.cat) ? h('input', { type: 'checkbox', checked: !!g.make, disabled: !canEdit('glossary-make'), title: '제작필요' }) : null;
      cb?.addEventListener('change', async () => {
        await updateDoc(doc(db, 'glossary', g.id), { make: cb.checked, updatedAt: serverTimestamp(), updatedBy: me() });
        glLog(g, 'edit', [{ f: 'make', from: g.make ? '○' : '', to: cb.checked ? '○' : '' }]);
        toast(cb.checked ? '제작필요로 표시했어요' : '제작필요 표시를 뺐어요');
      });
      makeCell = h('td', { class: 'tc' }, cb);
    }
    body.append(h('tr', {}, codeCell, catCell, h('td', {}, inp('ko')), h('td', {}, inp('en')), lang ? h('td', {}, trInp()) : null, makeCell,
      h('td', { class: 'tc' }, h('span', {}, // ⓘ 이 단어 기록은 직원 모두 (사용자), 삭제는 글사부·관리자만
        h('button', { class: 'gl-i', type: 'button', title: g.updatedBy ? `마지막 수정: ${nameOf(g.updatedBy)} · ${fmtDate(g.updatedAt)}` : '이 단어 변경 기록 보기', onclick: () => showGlLog(g) }, 'ⓘ'),
        ed ? h('button', { class: 'btn ghost danger small', onclick: async () => {
          if (!confirm(`'${g.ko}'를 삭제할까요?`)) return;
          await deleteDoc(doc(db, 'glossary', g.id));
          glLog(g, 'delete', [{ f: 'en', from: g.en || '', to: '' }]);
        } }, '삭제') : null))));
  });
  renderGlHint();
}
// 추가하려는 한국어가 이미 있으면 알려주기
function renderGlHint() {
  const ko = $('#gl-add').ko.value.trim(), box = $('#gl-hint');
  box.innerHTML = '';
  if (!ko) return;
  const same = state.glossary.filter(g => norm(g.ko) === norm(ko));
  if (!same.length) return;
  box.append('이미 저장돼 있어요: ',
    ...same.map(g => h('span', { class: 'gl-hit' }, `[${g.cat}] ${g.ko} → ${g.en || '(영문 없음)'}`)),
    h('button', { class: 'link', type: 'button', onclick: () => { $('#gl-q').value = ko; renderGlossary(); } }, '찾아서 수정하기'));
}
$('#gl-add-cat').append(...CATS.map(c => h('option', { value: c }, c)));
$('#gl-add-cat').addEventListener('change', e => { syncAddCode(); if (!$('#gl-q').value.trim()) { state.glCat = e.target.value; renderGlossary(); } });
$('#gl-add').ko.addEventListener('input', renderGlHint);
$('#gl-q').addEventListener('input', renderGlossary);
$('#gl-q-clear').onclick = () => { $('#gl-q').value = ''; renderGlossary(); $('#gl-q').focus(); };
$('#gl-body').addEventListener('focusout', () => setTimeout(() => { if (glDirty) renderGlossary(); }, 50));
$('#gl-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, cat = f.cat.value, ko = f.ko.value.trim(), en = f.en.value.trim(), code = CODE_CATS.includes(cat) ? f.code.value.trim() : '';
  if (!ko) return;
  const same = state.glossary.filter(g => norm(g.ko) === norm(ko));
  if (same.some(g => g.cat === cat)) {
    toast(`'${cat}'에 이미 있는 단어예요. 아래에서 수정하세요`);
    $('#gl-q').value = ko; renderGlossary(); return;
  }
  if (same.length && !confirm(`'${same.map(g => g.cat).join(', ')}' 분류에 같은 단어가 있어요. '${cat}'에도 추가할까요?`)) return;
  const r = await addDoc(collection(db, 'glossary'), { cat, ko, en, ...(code ? { code } : {}), createdAt: serverTimestamp(), createdBy: me() });
  glLog({ id: r.id, cat, ko }, 'add', [{ f: 'en', from: '', to: en }]);
  toast('추가했어요');
  f.ko.value = ''; f.en.value = ''; f.code.value = ''; f.ko.focus(); renderGlHint();
});
setGlCat(state.glCat);
renderGlossary();

/* ---------- 용어 사전 변경 기록 ---------- */
const ACTION = { add: '추가', edit: '수정', delete: '삭제', import: '엑셀', auto: 'POG에서 자동' };
const fmtTime = ts => { const d = ts?.toDate?.(); return d ? `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
async function showGlLog(g) {
  const box = h('div', { class: 'log-box' }, h('div', { class: 'mut pad' }, '불러오는 중…'));
  const q = h('input', { class: 'search w100', placeholder: '단어·편집자 이메일로 찾기' });
  modal(h('div', {}, h('h3', {}, g ? `'${g.ko}' 변경 기록` : '용어 사전 변경 기록'), g ? null : q, box), { wide: true });
  try {
    const snap = await getDocs(g ? query(collection(db, 'glossaryLog'), where('gid', '==', g.id))
      : query(collection(db, 'glossaryLog'), orderBy('at', 'desc'), limit(500)));
    const logs = snap.docs.map(d => d.data()).sort((a, b) => (b.at?.toMillis?.() || 0) - (a.at?.toMillis?.() || 0));
    const draw = () => {
      const n = norm(q.value);
      const rows = logs.filter(l => !n || [l.ko, l.by, ...(l.changes || []).map(c => c.to)].some(t => norm(t).includes(n)));
      box.innerHTML = '';
      if (!rows.length) { box.append(h('div', { class: 'mut pad' }, '기록이 없어요. (기록은 이 기능이 생긴 뒤부터 남아요)')); return; }
      box.append(h('table', { class: 'log-tbl' },
        h('tr', {}, h('th', {}, '날짜'), h('th', {}, '편집자'), h('th', {}, ''), g ? null : h('th', {}, '단어'), h('th', {}, '내용')),
        ...rows.map(l => h('tr', {},
          h('td', {}, fmtTime(l.at)), h('td', {}, nameOf(l.by, l.byName)), h('td', {}, ACTION[l.action] || l.action),
          g ? null : h('td', {}, `[${l.cat}] ${l.ko}`),
          h('td', { class: 'log-ch' }, ...(l.changes || []).map(c => h('div', {}, `${fieldLabel(c.f)}: ${c.from || '(빈칸)'} → `, h('b', {}, c.to || '(빈칸)'))))))));
    };
    q.addEventListener('input', draw); draw();
  } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'err pad' }, '기록을 읽지 못했어요: ' + e.code)); }
}
$('#gl-log').onclick = () => showGlLog(null);

/* ---------- 용어 사전 엑셀 (내보내기 / 올리기) ---------- */
// 열: ID | 분류 | 한국어 | English | 추가 언어들… 오른쪽에 새 열을 만들면 새 언어가 됨
const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let xlsxP = null;
const loadXLSX = () => xlsxP ||= new Promise((ok, no) => {
  if (window.XLSX) return ok(window.XLSX);
  const sc = h('script', { src: XLSX_URL });
  sc.onload = () => ok(window.XLSX);
  sc.onerror = () => { xlsxP = null; no(new Error('엑셀 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.')); };
  document.head.append(sc);
});
const GL_FIXED = { id: 'ID (지우지 마세요)', cat: '분류', code: '제품코드', ko: '한국어', en: 'English', make: '제작필요' };
const isFixedHead = t => /^id\b/i.test(t) || ['분류', '제품코드', '한국어', 'english', '영어', '제작필요'].includes(t.toLowerCase());
const yesNo = t => /^(o|○|y|yes|예|1|true|v|✓|✔)$/i.test(t) ? true : /^(x|n|no|아니오|0|false|-)$/i.test(t) ? false : null; // 제작필요 칸 (빈 칸 = 그대로)

$('#gl-lang').addEventListener('change', e => { state.glLang = e.target.value; renderGlossary(); });
$('#gl-export').onclick = async () => {
  try {
    const X = await loadXLSX(), langs = glLangs();
    const rows = [...state.glossary].sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || (a.ko || '').localeCompare(b.ko || '', 'ko'));
    const aoa = [[GL_FIXED.id, GL_FIXED.cat, GL_FIXED.code, GL_FIXED.make, GL_FIXED.ko, GL_FIXED.en, ...langs],
      ...rows.map(g => [g.id, g.cat, g.code || '', MAKE_CATS.includes(g.cat) ? (g.make ? 'O' : 'X') : '', g.ko || '', g.en || '', ...langs.map(l => g.tr?.[l] || '')])];
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 22 }, { wch: 10 }, { wch: 12 }, { wch: 9 }, { wch: 24 }, { wch: 24 }, ...langs.map(() => ({ wch: 24 }))];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '용어사전');
    X.writeFile(wb, `용어사전_${fmtDate(new Date()).replace(/\./g, '')}.xlsx`);
  } catch (e) { toast(e.message); }
};
$('#gl-import').onclick = () => $('#gl-file').click();
$('#gl-file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer());
    const aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    showImportPreview(planGlossaryImport(aoa));
  } catch (err) { toast('엑셀을 읽지 못했어요: ' + err.message); }
};

// 엑셀 내용을 보고 무엇을 바꿀지 계산 (빈 칸은 바꾸지 않음)
function planGlossaryImport(aoa) {
  const head = (aoa[0] || []).map(t => String(t).trim());
  const col = test => head.findIndex(test);
  const ci = {
    id: col(t => /^id\b/i.test(t)), cat: col(t => t === '분류'), ko: col(t => t === '한국어'),
    en: col(t => ['english', '영어'].includes(t.toLowerCase())), code: col(t => t === '제품코드'), make: col(t => t === '제작필요'),
  };
  if (ci.ko < 0) throw new Error("첫 줄에 '한국어' 열이 없어요. 내보낸 엑셀 양식을 그대로 써주세요.");
  const langCols = head.map((t, i) => [t, i]).filter(([t]) => t && !isFixedHead(t));
  const known = new Set(glLangs());
  const plan = { updates: [], adds: [], warns: [], newLangs: langCols.map(([t]) => t).filter(t => !known.has(t)), langs: langCols.map(([t]) => t) };
  const byId = new Map(state.glossary.map(g => [g.id, g])), seen = new Set();
  aoa.slice(1).forEach((row, ri) => {
    const v = i => (i >= 0 ? String(row[i] ?? '').trim() : '');
    const line = ri + 2, id = v(ci.id), ko = v(ci.ko), cat = v(ci.cat), en = v(ci.en), code = v(ci.code), make = yesNo(v(ci.make));
    if (!id && !ko) return; // 빈 줄
    let g = id ? byId.get(id) : null;
    if (id && !g) { plan.warns.push(`${line}번째 줄: ID '${id}'인 단어가 없어요 (삭제된 단어일 수 있어요)`); return; }
    if (!g && cat && !CATS.includes(cat)) { plan.warns.push(`${line}번째 줄: 분류 '${cat}'을(를) 알 수 없어요 (${CATS.join(', ')} 중 하나)`); return; }
    if (!g) g = state.glossary.find(x => x.cat === cat && norm(x.ko) === norm(ko)); // ID가 없으면 분류+한국어로 찾기
    const tr = {};
    langCols.forEach(([l, i]) => { const t = v(i); if (t && t !== (g?.tr?.[l] || '')) tr[l] = t; });
    if (g) {
      if (seen.has(g.id)) return;
      seen.add(g.id);
      const ch = {};
      if (ko && ko !== g.ko) ch.ko = ko;
      if (en && en !== (g.en || '')) ch.en = en;
      if (code && code !== (g.code || '')) ch.code = code;
      if (cat && cat !== g.cat && CATS.includes(cat)) ch.cat = cat;
      if (make !== null && MAKE_CATS.includes(ch.cat || g.cat) && make !== !!g.make) ch.make = make;
      if (Object.keys(ch).length || Object.keys(tr).length) plan.updates.push({ g, ch, tr });
    } else {
      if (!cat) { plan.warns.push(`${line}번째 줄: 새 단어 '${ko}'에 분류가 없어요`); return; }
      if (plan.adds.some(a => a.cat === cat && norm(a.ko) === norm(ko))) return;
      plan.adds.push({ cat, ko, en, tr, ...(code ? { code } : {}), ...(make && MAKE_CATS.includes(cat) ? { make: true } : {}) });
    }
  });
  return plan;
}
function showImportPreview(plan) {
  const nothing = !plan.updates.length && !plan.adds.length;
  const go = h('button', { class: 'btn primary', disabled: nothing }, '적용하기');
  const close = modal(h('div', {},
    h('h3', {}, '엑셀 올리기 미리보기'),
    h('ul', { class: 'imp-sum' },
      plan.newLangs.length ? h('li', {}, '새 언어: ', h('b', {}, plan.newLangs.join(', '))) : null,
      h('li', {}, `바뀌는 단어: ${plan.updates.length}개`),
      h('li', {}, `새로 추가하는 단어: ${plan.adds.length}개`),
      plan.warns.length ? h('li', {}, `건너뛰는 줄: ${plan.warns.length}개`) : null),
    plan.warns.length ? h('ul', { class: 'imp-warn' }, ...plan.warns.slice(0, 50).map(w => h('li', {}, w))) : null,
    h('p', { class: 'mut' }, nothing ? '바뀌는 내용이 없어요.' : '엑셀의 빈 칸은 지금 값을 그대로 둬요 (지우지 않아요).'),
    h('div', { class: 'modal-act' }, go)));
  go.onclick = async () => {
    go.disabled = true; go.textContent = '저장 중…';
    try {
      let b = writeBatch(db), n = 0;
      const flush = async () => { if (n) { await b.commit(); b = writeBatch(db); n = 0; } };
      for (const { g, ch, tr } of plan.updates) {
        const args = [...Object.entries(ch).flat(), ...Object.entries(tr).flatMap(([l, t]) => [new FieldPath('tr', l), t]), 'updatedAt', serverTimestamp(), 'updatedBy', me()];
        b.update(doc(db, 'glossary', g.id), ...args);
        b.set(doc(collection(db, 'glossaryLog')), logEntry(g, 'import', [
          ...Object.entries(ch).map(([f, to]) => f === 'make' ? { f, from: g.make ? '○' : '', to: to ? '○' : '' } : { f, from: g[f] || '', to }),
          ...Object.entries(tr).map(([l, to]) => ({ f: 'tr.' + l, from: g.tr?.[l] || '', to }))]));
        if ((n += 2) >= 400) await flush();
      }
      for (const a of plan.adds) {
        const r = doc(collection(db, 'glossary'));
        b.set(r, { ...a, createdAt: serverTimestamp(), createdBy: me() });
        b.set(doc(collection(db, 'glossaryLog')), logEntry({ id: r.id, ...a }, 'add', [{ f: 'en', from: '', to: a.en || '' }]));
        if ((n += 2) >= 400) await flush();
      }
      await flush();
      if (plan.newLangs.length) state.glLang = plan.newLangs[0];
      close(); toast(`저장했어요 (바뀜 ${plan.updates.length} · 추가 ${plan.adds.length})`);
      renderGlossary();
    } catch (e) { toast('저장 실패: ' + e.message); go.disabled = false; go.textContent = '적용하기'; }
  };
}

/* ---------- 계정 관리 (관리자만) ---------- */
// 새 계정 만들기: 관리자 로그인을 바꾸지 않도록 따로 띄운 Firebase(메모리에만)로 로그인 계정을 만들고 바로 로그아웃
const NEW_PW = '123456'; // 처음 비밀번호 (Firebase는 6자 이상만 됨). 각자 '비밀번호 바꾸기'로 바꿈
let makerAuth = null;
async function createLogin(email) {
  makerAuth ||= initializeAuth(initializeApp(firebaseConfig, 'account-maker'), { persistence: inMemoryPersistence });
  try { await createUserWithEmailAndPassword(makerAuth, email, NEW_PW); await signOut(makerAuth); return 'new'; }
  catch (e) { if (e.code === 'auth/email-already-in-use') return 'exists'; throw e; }
}
const levelSelect = v => {
  const keys = ASSIGNABLE.includes(v) ? ASSIGNABLE : [v, ...ASSIGNABLE];
  const sel = h('select', { class: 'acc-sel' }, ...keys.map(k => h('option', { value: k }, LEVELS[k])));
  sel.value = v; return sel;
};
// 이름 칸: 바로 고치면 저장 (화면 오른쪽 위·기록에 이메일 대신 보임)
function accName(r) {
  const inp = h('input', { class: 'acc-name', maxlength: 20, placeholder: '이름 넣기', title: '이름을 쓰고 Enter (또는 다른 곳 누르기)하면 저장돼요', value: r.name || '' });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', async () => {
    try { await updateDoc(doc(db, 'roles', r.id), { name: inp.value.trim().slice(0, 20), updatedAt: serverTimestamp(), updatedBy: me() }); toast('이름을 바꿨어요'); }
    catch (e) { toast('저장 실패: ' + e.message); inp.value = r.name || ''; }
  });
  return inp;
}
// POG 담당자 목록 (계정 관리 화면, 관리자): 이름 고치기·지우기 (사용자). 고치면 그 이름을 쓰는 POG·페이지도 같이 바꿀 수 있음
function renderMgrAdmin() {
  const body = $('#mgr-body'); if (!body) return;
  const a = document.activeElement; if (body.contains(a) && a.tagName === 'INPUT') return; // 입력 중이면 그대로
  body.replaceChildren(...(state.managers.length ? state.managers.map(m => {
    const inp = h('input', { class: 'acc-name', maxlength: 20, value: m.name || '' });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => renameManager(m, inp));
    return h('tr', {}, h('td', {}, inp), h('td', { class: 'tc' }, h('button', { class: 'btn ghost danger small', onclick: async () => {
      if (!confirm(`담당자 '${m.name}'을(를) 목록에서 지울까요?\n이미 이 이름이 들어간 POG는 그대로 남아요.`)) return;
      try { await deleteDoc(doc(db, 'managers', m.id)); toast('지웠어요'); } catch (e) { toast('지우지 못했어요: ' + (e.code || e.message)); }
    } }, '삭제')));
  }) : [h('tr', {}, h('td', { colspan: 2, class: 'mut pad' }, '등록된 담당자가 없어요. POG 만들기 위쪽 \'+ 담당자 추가\'로 넣어요.'))]));
}
async function renameManager(m, inp) {
  const old = m.name || '', name = inp.value.trim().slice(0, 20);
  if (!name || name === old) { inp.value = old; return; }
  if (state.managers.some(x => x.id !== m.id && x.name === name)) { alert('같은 이름의 담당자가 이미 있어요.'); inp.value = old; return; }
  try {
    await updateDoc(doc(db, 'managers', m.id), { name });
    // 이 이름이 들어간 POG(전체 담당자)·페이지(페이지 담당자)
    const pogs = state.pogs.filter(p => p.manager === old);
    const fxRefs = [];
    for (const p of state.pogs) {
      const s = await getDocs(query(collection(db, 'pogs', p.id, 'fixtures'), where('manager', '==', old))).catch(() => ({ docs: [] }));
      s.docs.forEach(d => fxRefs.push(d.ref));
    }
    if ((pogs.length || fxRefs.length) && confirm(`이름을 '${name}'(으)로 바꿨어요.\n'${old}'이(가) 들어간 POG ${pogs.length}개·페이지 ${fxRefs.length}장도 '${name}'(으)로 바꿀까요?`)) {
      const refs = [...pogs.map(p => doc(db, 'pogs', p.id)), ...fxRefs];
      for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.update(r, { manager: name })); await b.commit(); }
      toast(`POG ${pogs.length}개·페이지 ${fxRefs.length}장도 바꿨어요`);
    } else toast('이름을 바꿨어요');
  } catch (e) { alert('바꾸지 못했어요: ' + (e.code || e.message)); inp.value = old; }
}
function renderAccounts() {
  renderMgrAdmin();
  const body = $('#acc-body'); body.innerHTML = '';
  const me = state.user?.email.toLowerCase();
  // 부서(레벨)별로 나열 + 검색·부서 거르기 (사용자)
  const lvOf = r => LEVELS[r.level] ? r.level : 'none';
  const ord = k => { const i = ACC_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  // 삭제한(접속 막은) 계정은 목록에서 아예 뺌 (사용자)
  const all = state.roles.filter(r => r.level !== 'blocked').sort((a, b) => ord(lvOf(a)) - ord(lvOf(b)) || (a.name || '').localeCompare(b.name || '', 'ko') || a.id.localeCompare(b.id));
  renderAccFilter(all.map(lvOf));
  const q = norm($('#acc-search')?.value || ''), f = accFilter;
  const rows = all.filter(r => (f === 'all' || lvOf(r) === f) && (!q || norm(`${r.id} ${r.name || ''} ${LEVELS[lvOf(r)]} ${r.prefix || ''}`).includes(q)));
  const cnt = $('#acc-count'); if (cnt) cnt.textContent = q || f !== 'all' ? `${rows.length} / ${all.length}명` : `${all.length}명`;
  if (!all.length) body.append(h('tr', {}, h('td', { colspan: 5, class: 'mut pad' }, '등록된 계정이 없어요.')));
  else if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 5, class: 'mut pad' }, '맞는 계정이 없어요.')));
  let lastLv = null;
  rows.forEach(r => {
    if (lvOf(r) !== lastLv) { lastLv = lvOf(r); body.append(h('tr', { class: 'acc-grp' }, h('td', { colspan: 5 }, `${LEVELS[lastLv]} · ${rows.filter(x => lvOf(x) === lastLv).length}명`))); }
    const sel = levelSelect(LEVELS[r.level] ? r.level : 'finder');
    sel.addEventListener('change', async () => {
      if (r.id === me && sel.value !== 'admin' && !confirm('내 계정의 관리자 권한을 내리면 계정 관리 화면에 다시 들어올 수 없어요. 계속할까요?')) { sel.value = r.level; return; }
      try { await updateDoc(doc(db, 'roles', r.id), { level: sel.value, updatedAt: serverTimestamp(), updatedBy: me }); toast('레벨을 바꿨어요'); }
      catch (e) { toast('저장 실패: ' + e.message); sel.value = r.level; }
    });
    // 바이어: 매장코드 앞 4자리 (그 4자리로 시작하는 매장의 최종 POG·도면만 보임)
    const pf = r.level === 'buyer' ? h('input', { class: 'acc-pf', maxlength: 4, placeholder: '앞 4자리', title: '매장코드 6자리 중 앞 4자리', value: r.prefix || '' }) : null;
    pf?.addEventListener('change', async () => {
      const v = pf.value.trim();
      if (!/^[0-9A-Za-z]{0,4}$/.test(v) || (v && v.length !== 4)) { toast('매장코드 앞 4자리를 넣어주세요 (숫자·영문 4글자)'); pf.value = r.prefix || ''; return; }
      try { await updateDoc(doc(db, 'roles', r.id), { prefix: v, updatedAt: serverTimestamp(), updatedBy: me }); toast(v ? `'${v}'로 시작하는 매장만 보여요` : '매장코드를 지웠어요 (아무 매장도 안 보여요)'); }
      catch (e) { toast('저장 실패: ' + e.message); pf.value = r.prefix || ''; }
    });
    body.append(h('tr', {},
      h('td', {}, r.id, r.id === me ? h('span', { class: 'acc-me' }, '나') : null,
        r.level === 'blocked' ? h('span', { class: 'acc-old' }, '접속 막힘 · 레벨을 고르면 다시 열려요') : ASSIGNABLE.includes(r.level) ? null : h('span', { class: 'acc-old' }, '레벨을 다시 골라주세요')),
      h('td', {}, accName(r)),
      h('td', {}, sel),
      h('td', {}, pf || (r.level === 'buyer' ? null : h('span', { class: 'mut' }, '—')), r.level === 'buyer' && !r.prefix ? h('div', { class: 'acc-old' }, '4자리를 넣어야 매장이 보여요') : null),
      h('td', { class: 'tc acc-btns' },
        h('button', { class: 'btn ghost small', title: '이 사람에게 비밀번호를 새로 정하는 메일을 보내요', onclick: async () => {
          if (!confirm(`${r.id}(으)로 비밀번호 재설정 메일을 보낼까요?`)) return;
          try { await sendPasswordResetEmail(auth, r.id); toast('비밀번호 재설정 메일을 보냈어요'); } catch (e) { alert('보내지 못했어요: ' + (e.code || e.message)); }
        } }, '비밀번호 재설정 메일'),
        // 삭제 = roles 문서를 지움 → 목록에서 빠지고 아무것도 못 봄(권한 없음). 수출서류 사이트 권한(ex)도 같이 없어짐 (사용자: 아예 빼줘)
        r.id === me ? null : h('button', { class: 'btn ghost danger small', onclick: async () => {
          if (!confirm(`'${r.id}' 계정을 삭제할까요?\n목록에서 빠지고, 이 계정으로 로그인해도 아무것도 볼 수 없어요 (수출서류 사이트 권한도 없어져요).\n다시 쓰게 하려면 위에서 같은 이메일로 '계정 만들기'를 하면 돼요.`)) return;
          try { await deleteDoc(doc(db, 'roles', r.id)); toast('계정을 삭제했어요'); } catch (e) { toast('삭제 실패: ' + e.message); }
        } }, '삭제'))));
  });
}
// 계정 목록 부서 순서 · 거르기 (사용자)
const ACC_ORDER = ['admin', 'global', 'pog', 'vmd', 'interior', 'buyer', 'finder', 'editor', 'none', 'blocked'];
let accFilter = 'all';
function renderAccFilter(levels) {
  const box = $('#acc-filter'); if (!box) return;
  const n = k => levels.filter(l => l === k).length;
  const chip = (k, label, c) => h('button', { type: 'button', class: 'acc-chip' + (accFilter === k ? ' on' : ''), onclick: () => { accFilter = k; renderAccounts(); } }, label, h('span', { class: 'acc-chip-n' }, c));
  box.replaceChildren(chip('all', '전체', levels.length), ...ACC_ORDER.filter(k => n(k)).map(k => chip(k, LEVELS[k], n(k))));
}
$('#acc-search')?.addEventListener('input', () => renderAccounts());
$('#acc-add-level').append(...ASSIGNABLE.map(k => h('option', { value: k }, LEVELS[k])));
$('#acc-add-level').value = 'pog';
const accPf = () => $('#acc-add [name=prefix]').classList.toggle('hidden', $('#acc-add-level').value !== 'buyer');
$('#acc-add-level').addEventListener('change', accPf); accPf();
$('#acc-add').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, email = f.email.value.trim().toLowerCase(), name = f.name.value.trim().slice(0, 20);
  if (!email) return;
  if (state.roles.some(r => r.id === email && r.level !== 'blocked')) { toast('이미 있는 계정이에요. 목록에서 레벨을 바꾸세요'); return; }
  try {
    const pf = f.prefix.value.trim();
    if (f.level.value === 'buyer' && !/^[0-9A-Za-z]{4}$/.test(pf)) { toast('바이어는 매장코드 앞 4자리를 넣어주세요'); return; }
    const btn = f.querySelector('button'); btn.disabled = true;
    let made;
    try { made = await createLogin(email); } finally { btn.disabled = false; }
    // merge: 수출서류 사이트 권한(ex)처럼 다른 칸이 이미 있으면 남겨 둠
    await setDoc(doc(db, 'roles', email), { level: f.level.value, ...(f.level.value === 'buyer' ? { prefix: pf } : {}), ...(name ? { name } : {}), createdAt: serverTimestamp(), updatedBy: state.user.email.toLowerCase() }, { merge: true });
    f.email.value = ''; f.prefix.value = ''; f.name.value = '';
    alert(made === 'new' ? `계정을 만들었어요.\n\n이메일: ${email}\n처음 비밀번호: ${NEW_PW}\n\n로그인한 뒤 오른쪽 위 '비밀번호 바꾸기'로 바꾸라고 알려주세요.`
      : `${email}은(는) 이미 로그인 계정이 있어서 레벨만 붙였어요.\n비밀번호를 모르면 목록에서 '비밀번호 재설정 메일'을 보내주세요.`);
  } catch (e) { alert(e.code === 'auth/invalid-email' ? '이메일 형식이 맞지 않아요.' : e.code === 'auth/admin-restricted-operation' || e.code === 'auth/operation-not-allowed' ? 'Firebase에서 계정 만들기가 꺼져 있어요. Firebase 콘솔 → Authentication → 설정 → 사용자 작업에서 \'만들기(가입) 사용 설정\'을 켜주세요.' : '만들지 못했어요: ' + (e.code || e.message)); }
});

/* ---------- 사이트 글자 언어 (바이어·제품 찾기 계정 · 사용자) ----------
   위쪽 언어 고르기(한국어·English·日本語·Español·Русский)는 **화면 글자만**(메뉴·버튼·안내·창·알림) 바꿈.
   도면·POG 내용 언어는 화면마다 있는 언어 알약으로 따로 고름 (사용자: 위는 영어, 도면은 한국어도 되게).
   사전으로 글자 노드·placeholder·title을 바꾸고 원래 한국어는 기억했다가 되돌림. POG 페이지(.page)·도면 글자(.dw-full)·매대 그림(.cv)은 건드리지 않음.
   직원 계정은 늘 한국어. 고른 언어는 브라우저에 기억(localStorage 'uiLang'). 바이어에게 보이는 새 글자를 만들면 I18N_SRC에도 넣을 것 */
const UI_LANGS = { ko: '한국어', en: 'English', ja: '日本語', es: 'Español', ru: 'Русский' };
// [한국어, English, 日本語, Español, Русский]
const I18N_SRC = [
  ['POG 불러오는 중…', 'Loading POG…', 'POGを読み込み中…', 'Cargando POG…', 'Загрузка POG…'],
  ['최종본 보기', 'Final version', '最終版を見る', 'Ver versión final', 'Финальная версия'],
  ['온라인 집기도면', 'Online Fixture Plan', 'オンライン什器図面', 'Plano de mobiliario', 'План оборудования'],
  ['집기도면', 'Fixture Plan', '什器図面', 'Plano de mobiliario', 'План оборудования'],
  ['도면에 집기 정보', 'Fixtures on floor plan', '図面に什器情報', 'Mobiliario en el plano', 'Оборудование на плане'],
  ['왼쪽에서 POG를 고르세요.', 'Choose a POG on the left.', '左でPOGを選んでください。', 'Elija un POG a la izquierda.', 'Выберите POG слева.'],
  ['불러오는 중…', 'Loading…', '読み込み中…', 'Cargando…', 'Загрузка…'],
  ['최종', 'Final', '最終', 'Final', 'Финал'],
  ['홈', 'Home', 'ホーム', 'Inicio', 'Главная'],
  ['처음 화면', 'Home', 'ホーム', 'Inicio', 'Главная'],
  ['1. 도면', '1. Floor Plan', '1. 図面', '1. Plano', '1. План'],
  ['2. POG', '2. POG', '2. POG', '2. POG', '2. POG'],
  ['3. 제품 찾기', '3. Product Finder', '3. 商品検索', '3. Buscar producto', '3. Поиск товара'],
  ['1. 온라인 도면', '1. Online Floor Plan', '1. オンライン図面', '1. Plano en línea', '1. План онлайн'],
  ['2. 온라인 POG', '2. Online POG', '2. オンラインPOG', '2. POG en línea', '2. POG онлайн'],
  ['온라인 도면', 'Online Floor Plan', 'オンライン図面', 'Plano en línea', 'План онлайн'],
  ['온라인 POG', 'Online POG', 'オンラインPOG', 'POG en línea', 'POG онлайн'],
  ['도면', 'Floor plan', '図面', 'Plano', 'План'],
  ['제품 찾기', 'Product Finder', '商品検索', 'Buscar producto', 'Поиск товара'],
  ['비밀번호 바꾸기', 'Change password', 'パスワード変更', 'Cambiar contraseña', 'Сменить пароль'],
  ['내 비밀번호 바꾸기', 'Change my password', 'パスワードを変更', 'Cambiar mi contraseña', 'Сменить мой пароль'],
  ['로그아웃', 'Log out', 'ログアウト', 'Cerrar sesión', 'Выйти'],
  ['바이어', 'Buyer', 'バイヤー', 'Comprador', 'Покупатель'],
  ['제품 찾기만', 'Product finder', '商品検索のみ', 'Solo búsqueda', 'Только поиск'],
  ['← 처음 화면으로', '← Back to home', '← ホームへ', '← Volver al inicio', '← На главную'],
  ['볼 수 있는 화면이 없어요', 'No screens available for this account', 'このアカウントで見られる画面はありません', 'No hay pantallas disponibles para esta cuenta', 'Для этой учётной записи нет доступных экранов'],
  ['관리자가 이 계정의 접속을 막았어요. 다시 쓰려면 관리자에게 말해주세요.', 'This account has been blocked by the administrator. Please contact them to use it again.', 'このアカウントは管理者によってブロックされています。管理者にお問い合わせください。', 'El administrador ha bloqueado esta cuenta. Contacte con él para volver a usarla.', 'Администратор заблокировал эту учётную запись. Обратитесь к нему, чтобы снова её использовать.'],
  ['아직 사용 권한이 없는 계정이에요. 관리자에게 계정 관리에서 레벨을 받아주세요.', 'This account has no access yet. Please ask the administrator to grant access.', 'このアカウントにはまだ権限がありません。管理者に権限を依頼してください。', 'Esta cuenta aún no tiene acceso. Pida acceso al administrador.', 'У этой учётной записи пока нет доступа. Попросите администратора выдать доступ.'],
  // 로그인·비밀번호
  ['이메일', 'Email', 'メールアドレス', 'Correo electrónico', 'Эл. почта'],
  ['비밀번호', 'Password', 'パスワード', 'Contraseña', 'Пароль'],
  ['로그인', 'Log in', 'ログイン', 'Iniciar sesión', 'Войти'],
  ['비밀번호를 잊어버리셨나요?', 'Forgot your password?', 'パスワードをお忘れですか？', '¿Olvidó su contraseña?', 'Забыли пароль?'],
  ['로그인 실패: 이메일 또는 비밀번호를 확인해주세요.', 'Login failed: please check your email and password.', 'ログインに失敗しました。メールアドレスとパスワードを確認してください。', 'Error al iniciar sesión: compruebe su correo y contraseña.', 'Не удалось войти: проверьте эл. почту и пароль.'],
  ['가입한 이메일을 넣어주세요. 비밀번호를 바꾸는 메일을 보내드려요.', 'Enter your email. We will send you a link to reset your password.', 'メールアドレスを入力してください。パスワード再設定のメールを送ります。', 'Introduzca su correo. Le enviaremos un enlace para restablecer la contraseña.', 'Введите эл. почту. Мы отправим ссылку для сброса пароля.'],
  ['이메일 형식이 맞지 않아요.', 'Please enter a valid email address.', 'メールアドレスの形式が正しくありません。', 'Introduzca un correo válido.', 'Введите корректный адрес эл. почты.'],
  ['메일을 보내지 못했어요:', 'Could not send the email:', 'メールを送信できませんでした:', 'No se pudo enviar el correo:', 'Не удалось отправить письмо:'],
  ['지금 비밀번호', 'Current password', '現在のパスワード', 'Contraseña actual', 'Текущий пароль'],
  ['새 비밀번호 (6자 이상)', 'New password (6+ characters)', '新しいパスワード (6文字以上)', 'Nueva contraseña (mín. 6 caracteres)', 'Новый пароль (не менее 6 символов)'],
  ['새 비밀번호 한 번 더', 'Confirm new password', '新しいパスワード (確認)', 'Repita la nueva contraseña', 'Повторите новый пароль'],
  ['바꾸기', 'Change', '変更', 'Cambiar', 'Изменить'],
  ['새 비밀번호는 6자 이상이에요.', 'The new password must be at least 6 characters.', '新しいパスワードは6文字以上にしてください。', 'La nueva contraseña debe tener al menos 6 caracteres.', 'Новый пароль должен быть не короче 6 символов.'],
  ['새 비밀번호 두 칸이 달라요.', 'The new passwords do not match.', '新しいパスワードが一致しません。', 'Las nuevas contraseñas no coinciden.', 'Новые пароли не совпадают.'],
  ['지금 비밀번호가 맞지 않아요.', 'Your current password is incorrect.', '現在のパスワードが正しくありません。', 'La contraseña actual es incorrecta.', 'Текущий пароль неверный.'],
  ['비밀번호를 바꿨어요', 'Password changed', 'パスワードを変更しました', 'Contraseña cambiada', 'Пароль изменён'],
  ['바꾸지 못했어요:', 'Could not change it:', '変更できませんでした:', 'No se pudo cambiar:', 'Не удалось изменить:'],
  // 목록·도구 막대
  ['☰ 목록', '☰ List', '☰ 一覧', '☰ Lista', '☰ Список'],
  ['매장 목록 열기/닫기', 'Open/close the store list', '店舗一覧を開く/閉じる', 'Abrir/cerrar la lista de tiendas', 'Открыть/закрыть список магазинов'],
  ['POG 목록 열기/닫기', 'Open/close the POG list', 'POG一覧を開く/閉じる', 'Abrir/cerrar la lista de POG', 'Открыть/закрыть список POG'],
  ['PDF 저장', 'Save PDF', 'PDF保存', 'Guardar PDF', 'Сохранить PDF'],
  ['이전', 'Previous', '前へ', 'Anterior', 'Назад'],
  ['다음', 'Next', '次へ', 'Siguiente', 'Далее'],
  ['없어요', 'No results', '該当なし', 'Sin resultados', 'Ничего не найдено'],
  ['찾는 중…', 'Searching…', '検索中…', 'Buscando…', 'Поиск…'],
  ['검색 지우기', 'Clear search', '検索をクリア', 'Borrar búsqueda', 'Очистить поиск'],
  ['최종', 'Final', '最終', 'Final', 'Финал'],
  ['작성 중', 'Draft', '作成中', 'Borrador', 'Черновик'],
  // 온라인 도면
  ['매장 검색', 'Search stores', '店舗を検索', 'Buscar tiendas', 'Поиск магазинов'],
  ['평수', 'Area', '面積', 'Área', 'Площадь'],
  ['볼 매장을 고르세요.', 'Choose a store.', '店舗を選んでください。', 'Elija una tienda.', 'Выберите магазин.'],
  ['VMD실이 내보낸 도면만 나와요.', 'Only published floor plans are listed.', '公開された図面のみ表示されます。', 'Solo se muestran los planos publicados.', 'Показаны только опубликованные планы.'],
  ['내보낸 도면이 있는 매장이 없어요.', 'No stores with a published floor plan yet.', '公開された図面のある店舗はまだありません。', 'Aún no hay tiendas con plano publicado.', 'Пока нет магазинов с опубликованным планом.'],
  ['도면 없음', 'No floor plan', '図面なし', 'Sin plano', 'Нет плана'],
  ['도면 있음', 'Floor plan', '図面あり', 'Con plano', 'Есть план'],
  ['내보냄', 'Published', '公開済み', 'Publicado', 'Опубликовано'],
  ['Alt + 마우스 휠로 크게·작게. 누르면 원래 크기', 'Alt + mouse wheel to zoom. Click to reset', 'Alt + マウスホイールで拡大・縮小。クリックで元に戻す', 'Alt + rueda del ratón para ampliar. Clic para restablecer', 'Alt + колесо мыши — масштаб. Нажмите для сброса'],
  ['🔍 매대·카테고리·제품 찾기', '🔍 Search fixtures, categories, products', '🔍 什器・カテゴリ・商品を検索', '🔍 Buscar muebles, categorías, productos', '🔍 Поиск стеллажей, категорий, товаров'],
  // 온라인 POG
  ['최종 POG', 'Final POG', '最終POG', 'POG final', 'Финальный POG'],
  ['매장·지점 검색', 'Search stores', '店舗を検索', 'Buscar tiendas', 'Поиск магазинов'],
  ['최종 POG를 선택하세요. 제품을 누르면 정보가 떠요.', 'Choose a final POG. Click a product to see its details.', '最終POGを選んでください。商品をクリックすると詳細が表示されます。', 'Elija un POG final. Haga clic en un producto para ver sus datos.', 'Выберите финальный POG. Нажмите на товар, чтобы увидеть сведения.'],
  ['최종 POG가 없어요.', 'No final POGs yet.', '最終POGはまだありません。', 'Aún no hay POG finales.', 'Финальных POG пока нет.'],
  ['🔍 제품·매대·카테고리 찾기', '🔍 Search products, fixtures, categories', '🔍 商品・什器・カテゴリを検索', '🔍 Buscar productos, muebles, categorías', '🔍 Поиск товаров, стеллажей, категорий'],
  ['누르면 도면에서 위치를 보여줘요', 'Click to see it on the floor plan', 'クリックすると図面上の位置を表示', 'Haga clic para verlo en el plano', 'Нажмите, чтобы увидеть на плане'],
  ['제품코드', 'Item code', '商品コード', 'Código de artículo', 'Код товара'],
  ['가격', 'Price', '価格', 'Precio', 'Цена'],
  ['바코드', 'Barcode', 'バーコード', 'Código de barras', 'Штрихкод'],
  ['매대', 'Fixture', '什器', 'Mueble', 'Стеллаж'],
  ['등록 안 됨', 'Not registered', '未登録', 'No registrado', 'Не зарегистрирован'],
  ['도면 불러오는 중…', 'Loading floor plan…', '図面を読み込み中…', 'Cargando plano…', 'Загрузка плана…'],
  ['이 매대는 도면과 연결되지 않았어요.', 'This fixture is not linked to the floor plan.', 'この什器は図面とつながっていません。', 'Este mueble no está vinculado al plano.', 'Этот стеллаж не привязан к плану.'],
  ['도면을 불러오지 못했어요.', 'Could not load the floor plan.', '図面を読み込めませんでした。', 'No se pudo cargar el plano.', 'Не удалось загрузить план.'],
  // 제품 찾기
  ['매장 선택', 'Choose a store', '店舗を選択', 'Elegir tienda', 'Выбор магазина'],
  ['제품을 찾을 매장을 골라주세요.', 'Choose the store to find products in.', '商品を探す店舗を選んでください。', 'Elija la tienda donde buscar productos.', 'Выберите магазин для поиска товаров.'],
  ['바코드 찍기', 'Scan barcode', 'バーコードを撮影', 'Escanear código', 'Сканировать штрихкод'],
  ['바코드 또는 제품코드', 'Barcode or item code', 'バーコードまたは商品コード', 'Código de barras o de artículo', 'Штрихкод или код товара'],
  ['찾기', 'Find', '検索', 'Buscar', 'Найти'],
  ['바코드가 화면에 크게, 흔들리지 않게 찍어주세요.', 'Take a close, steady photo of the barcode.', 'バーコードを大きく、ぶれないように撮影してください。', 'Tome una foto cercana y estable del código de barras.', 'Сфотографируйте штрихкод крупно и без смазывания.'],
  ['매장', 'Stores', '店舗', 'Tiendas', 'Магазины'],
  ['최근', 'Recent', '最近', 'Reciente', 'Недавний'],
  ['POG를 불러오는 중이에요', 'Loading POG…', 'POGを読み込み中…', 'Cargando POG…', 'Загрузка POG…'],
  ['POG를 읽지 못했어요:', 'Could not load POG:', 'POGを読み込めませんでした:', 'No se pudo cargar el POG:', 'Не удалось загрузить POG:'],
  ['등록된 바코드가 아니고, 이 매장 POG의 제품코드도 아니에요.', 'Not a registered barcode or an item code in this POG.', '登録されたバーコードでも、この店舗のPOGの商品コードでもありません。', 'No es un código de barras registrado ni un código de artículo de este POG.', 'Это не зарегистрированный штрихкод и не код товара из POG этого магазина.'],
  ['먼저 매장을 골라주세요', 'Choose a store first', '先に店舗を選んでください', 'Primero elija una tienda', 'Сначала выберите магазин'],
  ['바코드 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인해주세요.', 'Could not load the barcode reader. Check your connection.', 'バーコード読み取りツールを読み込めませんでした。接続を確認してください。', 'No se pudo cargar el lector de códigos. Compruebe su conexión.', 'Не удалось загрузить сканер штрихкодов. Проверьте подключение.'],
  ['바코드를 읽는 중…', 'Reading barcode…', 'バーコードを読み取り中…', 'Leyendo código…', 'Чтение штрихкода…'],
  ['바코드를 읽지 못했어요. 더 가까이, 밝은 곳에서 다시 찍거나 숫자를 직접 넣어주세요.', 'Could not read the barcode. Try closer, in better light, or type the number.', 'バーコードを読み取れませんでした。近づけて明るい場所で撮るか、数字を入力してください。', 'No se pudo leer el código. Acérquese, use más luz o escriba el número.', 'Не удалось прочитать штрихкод. Снимите ближе, при хорошем свете, или введите номер.'],
  ['볼 수 있는 매장이 없어요. 최종 POG가 있는 매장만 나와요.', 'No store available. Only stores with a final POG are shown.', '表示できる店舗がありません。最終POGのある店舗のみ表示されます。', 'No hay tiendas disponibles. Solo se muestran tiendas con POG final.', 'Нет доступных магазинов. Показаны только магазины с финальным POG.'],
  ['사진을 열지 못했어요', 'Could not open the photo', '写真を開けませんでした', 'No se pudo abrir la foto', 'Не удалось открыть фото'],
  ['위치를 계산하지 못했어요 (집기 정보 없음)', 'Position unknown', '位置を計算できませんでした', 'Posición desconocida', 'Положение неизвестно'],
];
const UI_CODES = ['en', 'ja', 'es', 'ru'];
const I18N = new Map(I18N_SRC.map(([ko, ...t]) => [ko, Object.fromEntries(UI_CODES.map((c, i) => [c, t[i]]))]));
// 숫자·이름이 들어간 글자: [찾을 글자, { 언어: 바꿀 글자 }]
const I18N_RE = [
  [/^'(.+)'와 맞는 매장이 없어요\. ?$/, { en: "No stores match '$1'. ", ja: '「$1」に一致する店舗はありません。', es: "Ninguna tienda coincide con '$1'. ", ru: 'Нет магазинов по запросу «$1». ' }],
  [/^도면 위치 · /, { en: 'Floor plan · ', ja: '図面上の位置 · ', es: 'Plano · ', ru: 'План · ' }],
  [/ · 최종( |$)/, { en: ' · Final$1', ja: ' · 最終$1', es: ' · Final$1', ru: ' · Финал$1' }],
  [/★최종본/g, { en: '★Final', ja: '★最終版', es: '★Final', ru: '★Финал' }],
  [/ 작성 중/g, { en: ' Draft', ja: ' 作成中', es: ' Borrador', ru: ' Черновик' }],
  [/^매대 (\d+)(개|곳)/, { en: '$1 fixtures', ja: '什器 $1 件', es: '$1 muebles', ru: 'Стеллажей: $1' }],
  [/^(\d+)쪽/, { en: '$1 pages', ja: '$1 ページ', es: '$1 páginas', ru: 'Страниц: $1' }],
  [/제품 (\d+)개/g, { en: '$1 products', ja: '商品 $1 件', es: '$1 productos', ru: 'товаров: $1' }],
  [/ · 한국어$/, { en: ' · Korean', ja: ' · 韓国語', es: ' · Coreano', ru: ' · Корейский' }],
];
const i18nSkip = '.page, .dw-full, .cv, script, style, svg, .ui-lang, .login-chars';
const i18nOrig = new WeakMap(); // 글자 노드 → 원래 한국어 / 요소 → { placeholder, title }
function i18nStr(s, lang = UI.lang) {
  if (lang === 'ko') return null;
  const t = String(s ?? '').trim(); if (!t || !/[가-힣]/.test(t)) return null;
  const hit = I18N.get(t)?.[lang];
  if (hit != null) return String(s).replace(t, hit);
  let r = t; for (const [re, to] of I18N_RE) if (to[lang] != null) r = r.replace(re, to[lang]);
  return r !== t ? String(s).replace(t, r) : null;
}
function i18nText(n) {
  if (UI.lang !== 'ko') {
    const src = i18nOrig.has(n) ? i18nOrig.get(n) : n.nodeValue, r = i18nStr(src);
    if (r != null) { i18nOrig.set(n, src); if (n.nodeValue !== r) n.nodeValue = r; }
    else if (i18nOrig.has(n)) { n.nodeValue = i18nOrig.get(n); i18nOrig.delete(n); }
  } else if (i18nOrig.has(n)) { n.nodeValue = i18nOrig.get(n); i18nOrig.delete(n); }
}
function i18nAttrs(el) {
  for (const a of ['placeholder', 'title']) {
    if (!el.hasAttribute?.(a)) continue;
    const o = i18nOrig.get(el) || {};
    const cur = el.getAttribute(a);
    if (UI.lang !== 'ko') { const src = /[가-힣]/.test(cur) ? cur : (o[a] ?? cur), r = i18nStr(src); if (r != null) { o[a] = src; i18nOrig.set(el, o); if (cur !== r) el.setAttribute(a, r); } } // 같은 값이면 다시 쓰지 않음 (무한 반복 방지)
    else if (o[a] != null) { if (!/[가-힣]/.test(cur)) el.setAttribute(a, o[a]); delete o[a]; }
  }
}
function i18nTree(root) {
  if (!root) return;
  if (root.nodeType === 3) { if (!root.parentElement?.closest(i18nSkip)) i18nText(root); return; }
  if (root.nodeType !== 1 || root.closest(i18nSkip)) return;
  i18nAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeType === 1 && n.matches(i18nSkip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? i18nText(n) : i18nAttrs(n);
}
// 나중에 그려지는 글자도 바꿈 (한국어가 아닐 때만)
new MutationObserver(ms => {
  if (UI.lang === 'ko') return;
  for (const m of ms) {
    if (m.type === 'attributes') { i18nAttrs(m.target); continue; }
    m.addedNodes.forEach(n => i18nTree(n));
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
// 알림 창 글자도
{ const a0 = window.alert.bind(window), c0 = window.confirm.bind(window);
  window.alert = m => a0(i18nStr(m) ?? m);
  window.confirm = m => c0(i18nStr(m) ?? m); }
const uiLangOn = () => !state.level ? true : !isStaff(); // 로그인 화면·바이어·제품 찾기 계정만 언어를 고름
function paintUiLang() {
  $$('.ui-lang').forEach(box => {
    box.classList.toggle('hidden', !(box.closest('#login') || uiLangOn()));
    const sel = h('select', { class: 'ui-lang-sel', title: 'Language', 'aria-label': 'Language', onchange: e => setUiLang(e.target.value) },
      ...Object.entries(UI_LANGS).map(([k, label]) => h('option', { value: k }, label)));
    sel.value = UI.lang;
    box.replaceChildren(h('span', { class: 'ui-lang-i', 'aria-hidden': 'true' }, '🌐'), sel);
  });
}
// 화면 언어에 맞는 도면·POG 번역 이름 (위쪽 언어를 바꾸면 그 번역이 있을 때만 내용도 그 언어로)
const CONTENT_NAMES = { ko: ['ko'], en: ['English', '영어'], ja: ['日本語', 'Japanese', '일본어'], es: ['Español', 'Spanish', '스페인어'], ru: ['Русский', 'Russian', '러시아어'] };
const contentFor = (avail, l = UI.lang) => (CONTENT_NAMES[l] || []).find(c => c === 'ko' || avail.includes(c)) || null;
function setUiLang(l) {
  UI.lang = UI_LANGS[l] ? l : 'ko';
  try { localStorage.setItem('uiLang', UI.lang); } catch { }
  document.documentElement.lang = UI.lang;
  i18nTree(document.body); paintUiLang();
  if (!state.level || isStaff()) return;
  // 화면 글자 다시 그리기 + 그 언어 번역이 있으면 내용도 그 언어로 (없으면 내용은 그대로. 화면 알약으로 따로 바꿈)
  const fc = contentFor([...new Set(['English', ...Object.keys(fd.trs || {})])]); if (fc) { fd.lang = fc; fd.langSet = true; }
  if (state.view === 'finder') { renderFdSeg(); if (fd.step !== 2) renderFdStores(); if (fd.last) fdShow(fd.last); }
  if (dw.id) {
    const dc = contentFor(trLangs());
    if (dc === 'ko') dw.showKo = true; else if (dc) { dw.showKo = false; if (dw.lang !== dc) { dw.lang = dc; dw.tr = {}; subDwTr(); } }
    renderDw();
  }
  const v = state.viewer; const vc = contentFor(Object.keys(v.trs || {})); if (vc) v.lang = vc;
  if (v.pog) { renderVwSeg(); renderViewer(); }
}
// 로그인한 뒤: 직원은 한국어, 바이어·제품 찾기 계정은 고른 언어(처음엔 영어)
function initUiLang() {
  if (isStaff()) { if (UI.lang !== 'ko') { UI.lang = 'ko'; i18nTree(document.body); document.documentElement.lang = 'ko'; } paintUiLang(); return; }
  let saved = null; try { saved = localStorage.getItem('uiLang'); } catch { }
  setUiLang(saved && UI_LANGS[saved] ? saved : 'en');
}
paintUiLang();
if (UI.lang !== 'ko') { document.documentElement.lang = UI.lang; i18nTree(document.body); }

/* ---------- 집기도면 (사용자): 도면의 매대명 아래에 그 POG 페이지의 선반/파이프·고리·이외집기와 수량을 적은 도면 ----------
   보기 3가지 (POG 메뉴 아래): pog-fxd = 집기도면 편집 (POG팀: 글 위치를 끌어 옮김) / pog-fxdtr = 집기도면 번역 (글사부) / pog-fxdon = 온라인 집기도면 (바이어도)
   도면 = 페이지들의 도면 연결(drawingRef)에서 가장 많이 쓴 버전. 다른 버전에 연결된 페이지는 같은 한글 매대명으로 찾음
   저장: 글 위치 = pogs/{id}.fxdPos { fxId: {x, y} } (SVG 단위, 글 상자 위쪽 가운데) · 글 크기 = pogs/{id}.fxdScale
         번역 = pogs/{id}/translations/{언어}.fxd { 한국어: 번역 } (글사부가 고친 것) / .fxdOut (온라인에 반영한 최종, 바이어는 이것만 씀) */
const fxd = { mode: 'make', pogId: null, unsub: null, unsubTr: null, fixtures: [], v: null, storeId: null, lang: '한국어', drTr: {}, trDoc: {}, langs: [], sel: null, loadKey: null };
const FXD_MODES = { 'pog-fxd': 'make', 'pog-fxdtr': 'tr', 'pog-fxdon': 'on' };
const FXD_CATS = { sp: ['선반/파이프', '집기'], hook: ['고리타입'], ex: ['집기'] };
// 위치 옮기기: 편집 화면(한국어) = POG팀, 번역 화면(그 언어) = 글사부 (사용자: 영어 집기도면도 위치를 따로)
const fxdEdit = () => (fxd.mode === 'make' && canEdit('pog-make')) || (fxd.mode === 'tr' && canEdit('pog-trans'));
// 언어별 위치·크기: 번역 문서 translations/{언어}.fxdPos·fxdScale (없으면 한국어 위치·크기)
const fxdTrPos = () => fxd.lang !== '한국어' ? fxd.trDoc?.fxdPos || {} : null;
const fxdScaleNow = pog => (fxd.lang !== '한국어' && fxd.trDoc?.fxdScale) || pog.fxdScale || 1;
function fxdLines(fx) {
  const out = [];
  spRows(fx).filter(r => (r.name || '').trim()).forEach(r => out.push({ k: 'sp', name: r.name.trim(), qty: r.qty }));
  if ((fx.hookType || '').trim()) out.push({ k: 'hook', name: fx.hookType.trim(), qty: fx.hookCount });
  (fx.extras || []).filter(r => (r.name || '').trim()).forEach(r => out.push({ k: 'ex', name: r.name.trim(), qty: r.qty, color: r.color }));
  return out;
}
// 이 언어로 쓸 글: 온라인 = 반영한 것(fxdOut), 번역 화면 = 고친 것 > 사전 자동
function fxdWord(name, k) {
  const lang = fxd.lang; if (lang === '한국어') return { text: name, need: false };
  const out = fxd.trDoc?.fxdOut?.[name], mine = fxd.trDoc?.fxd?.[name];
  if (fxd.mode === 'on') return { text: out || mine || fxdFromPogOut(name) || (isStaff() ? autoTranslate(name, lang, FXD_CATS[k]).text : '') || name, need: false };
  if (mine) return { text: mine, need: false, saved: true };
  const base = lang === 'English' && { '선반': 'Shelf', '파이프': 'Pipe' }[name]; if (base && !glossaryOf('선반/파이프').some(g => g.ko === name && trOf(g, lang))) return { text: base, need: false, auto: true }; // 기본 선반·파이프
  const a = autoTranslate(name, lang, FXD_CATS[k]);
  return { text: a.missing.length ? name : a.text, need: !!a.missing.length, auto: !a.missing.length };
}
// POG 번역(온라인에 반영한 out)에서 집기 이름 번역 찾기: 페이지마다 hookType · x_{id}(이외집기) · s_{id}(선반/파이프)
function fxdFromPogOut(name) {
  const out = fxd.trDoc?.out; if (!out) return '';
  for (const f of fxd.fixtures) {
    const o = out[f.id]; if (!o) continue;
    if (o.hookType && (f.hookType || '').trim() === name) return o.hookType;
    for (const x of f.extras || []) if (o['x_' + x.id] && (x.name || '').trim() === name) return o['x_' + x.id];
    for (const x of spRows(f)) if (o['s_' + x.id] && (x.name || '').trim() === name) return o['s_' + x.id];
  }
  return '';
}
function renderFxdList() {
  const box = $('#fxd-list'); if (!box) return;
  const q = ($('#fxd-search')?.value || '').trim().toLowerCase();
  const rows = state.pogs.filter(p => (fxd.mode === 'make' || p.status === 'final') && (!q || [p.storeName, p.branchName, p.storeCode].join(' ').toLowerCase().includes(q)));
  box.replaceChildren();
  if (!rows.length) { box.append(h('p', { class: 'mut pad' }, fxd.mode === 'make' ? 'POG가 없어요.' : '최종 POG가 없어요.')); return; }
  appendOpenGroups(box, rows, pogStore, p => h('div', { class: 'pitem' + (p.id === fxd.pogId ? ' on' : ''), onclick: () => openFxd(p.id) },
    h('div', { class: 'pi-top' }, h('b', {}, p.branchName || p.storeName || '(이름 없음)'), p.status === 'final' ? h('span', { class: 'badge final' }, '최종') : h('span', { class: 'badge' }, '작성 중')),
    h('div', { class: 'pi-sub' }, `${p.storeCode || ''} · 매대 ${p.fixtureCount || 0}`)), q);
}
function setFxdMode(v) {
  fxd.mode = FXD_MODES[v] || 'make';
  $('#fxd-mode-title').textContent = { make: '집기도면 편집', tr: '집기도면 번역', on: '온라인 집기도면' }[fxd.mode];
  $('#fxd-empty').textContent = { make: '왼쪽에서 POG를 고르세요. 도면 매대명 아래에 그 페이지의 선반/파이프·고리·이외집기가 나오고, 끌어서 위치를 옮길 수 있어요.', tr: '왼쪽에서 최종 POG를 고르세요. 집기 이름을 번역하고 \'온라인 집기도면에 반영\'을 누르면 온라인에 나와요.', on: '왼쪽에서 POG를 고르세요.' }[fxd.mode];
  fxd.lang = fxd.mode === 'tr' ? 'English' : fxd.mode === 'on' && !isStaff() ? (contentFor(['English']) || 'English') : '한국어';
  fxd.loadKey = null;
  renderFxdList();
  if (fxd.pogId && state.pogs.some(p => p.id === fxd.pogId && (fxd.mode === 'make' || p.status === 'final'))) openFxd(fxd.pogId, true);
  else { fxd.pogId = null; $('#fxd-body').classList.add('hidden'); $('#fxd-empty').classList.remove('hidden'); }
}
function openFxd(id, keep) {
  if (fxd.pogId !== id || !keep) { fxd.unsub?.(); fxd.unsub = null; fxd.fixtures = []; fxd.v = null; fxd.sel = null; fxd.loadKey = null; }
  fxd.pogId = id;
  renderFxdList();
  $('#fxd-body').classList.remove('hidden'); $('#fxd-empty').classList.add('hidden');
  $('#fxd-stage').replaceChildren(h('p', { class: 'mut pad' }, '불러오는 중…'));
  if (!fxd.unsub) fxd.unsub = onSnapshot(collection(db, 'pogs', id, 'fixtures'), s => { fxd.fixtures = s.docs.map(d => ({ id: d.id, ...d.data() })); fxdLoad(); }, e => toast('POG 페이지를 읽지 못했어요: ' + e.code));
  else fxdLoad();
}
async function fxdLoad() {
  const pog = state.pogs.find(p => p.id === fxd.pogId); if (!pog) return;
  // 도면 버전: 페이지 도면 연결 중 가장 많은 것
  const cnt = new Map(); fxd.fixtures.forEach(f => { const r = f.drawingRef; if (r?.storeId && r.vId) { const k = r.storeId + '|' + r.vId; cnt.set(k, (cnt.get(k) || 0) + 1); } });
  const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!best) { fxd.v = null; renderFxd(); return; }
  const [storeId, vId] = best.split('|');
  // 언어 목록 (번역 화면: 사전 언어 / 온라인: 반영된 언어)
  if (fxd.loadKey !== best + '|' + fxd.mode) {
    fxd.loadKey = best + '|' + fxd.mode;
    try { const v = await getDoc(doc(db, 'drawings', storeId, 'versions', vId)); fxd.v = v.exists() ? { id: v.id, ...v.data() } : null; fxd.storeId = storeId; } catch { fxd.v = null; }
    let langs = [];
    if (fxd.mode === 'tr') langs = ['English', ...glLangs()];
    else if (fxd.mode === 'on') { try { langs = (await getDocs(collection(db, 'pogs', fxd.pogId, 'translations'))).docs.filter(d => d.data().fxdOut || d.data().out).map(d => d.id); } catch { } langs = ['한국어', ...langs]; } // POG 번역만 반영돼 있어도 그 언어로 (사용자)
    else langs = ['한국어'];
    fxd.langs = [...new Set(langs)];
    if (!fxd.langs.includes(fxd.lang)) fxd.lang = fxd.mode === 'on' && !isStaff() && fxd.langs.includes('English') ? 'English' : fxd.langs[0];
    await fxdLang(fxd.lang);
    return;
  }
  renderFxd();
}
const fxdDwTrCache = new Map();
async function fxdLang(lang) {
  fxd.lang = lang; fxd.unsubTr?.(); fxd.unsubTr = null; fxd.trDoc = {}; fxd.drTr = {};
  if (lang !== '한국어' && fxd.storeId) {
    const k = fxd.storeId + '|' + lang;
    if (!fxdDwTrCache.has(k)) { try { const t = await getDoc(doc(db, 'drawings', fxd.storeId, 'translations', lang)); fxdDwTrCache.set(k, t.exists() ? t.data() : {}); } catch { fxdDwTrCache.set(k, {}); } }
    fxd.drTr = fxdDwTrCache.get(k);
    fxd.unsubTr = onSnapshot(doc(db, 'pogs', fxd.pogId, 'translations', lang), s => { fxd.trDoc = s.exists() ? s.data() : {}; renderFxd(); }, () => renderFxd());
  }
  renderFxd();
}
// 매대마다 글 상자 (도면 매대 + 그 페이지의 줄들 + 위치)
function fxdEntries() {
  const pog = state.pogs.find(p => p.id === fxd.pogId), v = fxd.v; if (!pog || !v) return { list: [], miss: [], hidden: [] };
  const groups = v.groups || [], byKo = new Map(groups.map(g => [norm(g.ko), g]));
  const list = [], miss = [], hidden = [], stack = new Map(), seen = new Map(); // seen: 도면 매대 → 앞 글 상자들에 이미 나온 줄
  const lkey = l => `${l.k}:${norm(l.name)}`;
  for (const fx of composeFx([...fxd.fixtures].sort((a, b) => a.order - b.order))) {
    const offL = pog.fxdHideL?.[fx.id] || [], all = fxdLines(fx), lines = all.filter(l => !offL.includes(lkey(l))); // 뺀 줄은 안 그림
    const r = fx.drawingRef, g = r ? (r.vId === v.id ? groups.find(x => x.id === r.gid) : null) || byKo.get(norm(r.ko)) : null;
    if (!g) { if (fx.kind !== 'free' || lines.length) miss.push({ fx, why: r ? '이 도면 버전에 그 매대가 없어요' : '도면과 연결 안 됨' }); continue; }
    const offLines = all.filter(l => offL.includes(lkey(l)));
    if (pog.fxdHide?.[fx.id]) { hidden.push({ fx, g }); continue; } // 집기도면에서 빼 둔 페이지 (사용자: 중복 지우기)
    if (offLines.length) hidden.push({ fx, g, lines: offLines });
    if (!lines.length) continue;
    // 중복 비교 (사용자: 옮겨 둔 포장지 집기 글 상자의 중복이 안 잡혔음 · 같은 이름의 다른 화일 매대로 옮긴 글은 잘못 잡혔음)
    const mp = fxdTrPos()?.[fx.id] || pog.fxdPos?.[fx.id];
    // 옮긴 글은 같은 이름 매대 중 가장 가까운 매대 것으로 봄 (같은 이름 '화일'이 두 곳이면 옮겨 둔 쪽 매대)
    const near = !mp ? g : groups.filter(x => norm(x.ko) === norm(g.ko)).reduce((b, x) => Math.hypot(mp.x - (x.x + x.w / 2), mp.y - (x.y + x.h)) < Math.hypot(mp.x - (b.x + b.w / 2), mp.y - (b.y + b.h)) ? x : b, g);
    {
      const prev = seen.get(near.id) || new Map();
      lines.forEach(l => { const p = prev.get(`${lkey(l)}:${String(l.qty ?? '').trim()}`); if (p) l.dupOf = p; });
      lines.forEach(l => { const k2 = `${lkey(l)}:${String(l.qty ?? '').trim()}`; if (!prev.has(k2)) prev.set(k2, fx); });
      seen.set(near.id, prev);
    }
    const dupOf = null;
    const n = stack.get(g.id) || 0; stack.set(g.id, n + lines.length);
    const lh = g.fs * 0.62 * 1.2;
    const auto = { x: g.x + g.w / 2, y: g.y + g.h + g.fs * 0.15 + n * lh };
    const tp = fxdTrPos()?.[fx.id];
    list.push({ fx, g, lines, dupOf, pos: tp || pog.fxdPos?.[fx.id] || auto, moved: !!(fxdTrPos() ? tp : pog.fxdPos?.[fx.id]) });
  }
  return { list, miss, hidden };
}
// 집기도면 글 상자 → 같은 도면 매대에 붙은 POG 페이지들 팝업
function fxdPogPop(pog, list, e) { const fxs = list.filter(x => x.g.id === e.g.id).map(x => x.fx); showPogPopup(pog, fxs.length ? fxs : [e.fx], fxd.lang, `POG · ${(fxs.length ? fxs : [e.fx]).map(displayName).join(', ')}`); }
function renderFxd() {
  const pog = state.pogs.find(p => p.id === fxd.pogId), stage = $('#fxd-stage'); if (!pog || !stage) return;
  $('#fxd-title').textContent = `${pog.branchName || pog.storeName || ''} · ${T('집기도면', 'Fixture Plan')}`;
  // 언어 알약
  $('#fxd-seg').replaceChildren(...(fxd.langs.length > 1 || fxd.mode === 'on' ? fxd.langs.map(l => h('button', { class: l === fxd.lang ? 'on' : '', onclick: () => fxdLang(l) }, l)) : []),
  ); // 한국어만 있으면 한국어 알약 하나만, 번역이 생기면 언어 알약 (안내 글은 뺌 · 사용자)
  const v = fxd.v;
  if (!v) { stage.replaceChildren(h('div', { class: 'empty-state' }, '이 POG 페이지들이 아직 도면과 연결되지 않았어요. POG 만들기에서 헤더의 \'📐 도면에서 고르기\'나 표지의 \'POG랑 도면 연결하기\'로 연결해 주세요.')); renderFxdSide([], []); return; }
  const ko = fxd.lang === '한국어', ed = fxdEdit(), sc = fxdScaleNow(pog);
  const view = drawingView(v, ko ? 'ko' : 'en', { plain: true, ctx: { vId: v.id, trDoc: fxd.drTr || {}, lang: fxd.lang } }), wrap = view._full;
  const pct = (n, of) => `${(n / of * 100).toFixed(3)}%`;
  const { list, miss, hidden } = fxdEntries();
  for (const e of list) {
    const el = h('div', { class: 'fxd-box' + (ed ? ' edit' : '') + (fxd.sel === e.fx.id ? ' on' : '') + '', 'data-fx': e.fx.id, title: `${displayName(e.fx)} (POG 페이지)`,
      style: `left:${pct(e.pos.x, v.w)};top:${pct(e.pos.y, v.h)};font-size:${(e.g.fs * 0.62 * sc / v.w * 100).toFixed(4)}cqw` },
      ...e.lines.map(l => { const w = fxdWord(l.name, l.k); return h('div', { class: 'fxd-l ' + l.k + (w.need && fxd.mode === 'tr' ? ' need' : '') + (l.dupOf && fxd.mode === 'make' ? ' dup' : ''), style: l.color ? `color:${l.color}` : '' }, `${w.text}${l.qty !== '' && l.qty != null ? ' ' + l.qty : ''}`); }));
    if (ed) el.addEventListener('pointerdown', ev => fxdDrag(ev, e, wrap, v, pog));
    if (fxd.mode !== 'on') el.addEventListener('dblclick', () => fxdPogPop(pog, list, e)); // 편집·번역: 두 번 누르면 POG 페이지 (사용자)
    else if (fxd.mode !== 'on') el.onclick = () => { fxd.sel = e.fx.id; renderFxd(); };
    else { el.classList.add('pop'); el.title = T('누르면 POG 페이지를 보여줘요', 'Tap to see the POG page'); el.onclick = () => fxdPogPop(pog, list, e); }
    wrap.append(el);
  }
  stage.replaceChildren(view);
  renderFxdSide(list, miss, hidden);
}
function fxdDrag(e, ent, wrap, v, pog) {
  e.preventDefault(); e.stopPropagation();
  const el = e.currentTarget, r = wrap.getBoundingClientRect(), k = v.w / r.width, sx = e.clientX, sy = e.clientY, p0 = { ...ent.pos };
  let moved = false, p = p0;
  fxd.sel = ent.fx.id; $$('.fxd-box', wrap).forEach(b => b.classList.toggle('on', b === el));
  const mv = ev => { const dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k; if (Math.abs(dx) + Math.abs(dy) > 1) moved = true; p = { x: p0.x + dx, y: p0.y + dy }; el.style.left = `${(p.x / v.w * 100).toFixed(3)}%`; el.style.top = `${(p.y / v.h * 100).toFixed(3)}%`; };
  const up = () => {
    window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
    if (!moved) { const r = fxdEntries(); renderFxdSide(r.list, r.miss, r.hidden); return; }
    const val = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
    if (fxd.mode === 'tr') { // 이 언어 위치만
      ((fxd.trDoc ||= {}).fxdPos ||= {})[ent.fx.id] = val;
      const ref = doc(db, 'pogs', pog.id, 'translations', fxd.lang);
      setDoc(ref, { lang: fxd.lang }, { merge: true }).then(() => updateDoc(ref, new FieldPath('fxdPos', ent.fx.id), val)).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message)));
    } else {
      (pog.fxdPos ||= {})[ent.fx.id] = val;
      updateDoc(doc(db, 'pogs', pog.id), new FieldPath('fxdPos', ent.fx.id), val).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message)));
    }
    addLog(['pogs', pog.id], { fx: ent.fx.id, area: 'make', act: '집기도면 글 위치 옮김', what: displayName(ent.fx) });
  };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
}
// 집기도면에서 빼기·다시 넣기 (pogs/{id}.fxdHide {fxId: true}) · 페이지 내용은 그대로, 집기도면에만 안 나옴
function fxdSetHide(pog, ids, on) {
  pog.fxdHide ||= {};
  const args = [];
  ids.forEach(id => { if (on) pog.fxdHide[id] = true; else delete pog.fxdHide[id]; args.push(new FieldPath('fxdHide', id), on ? true : deleteField()); });
  updateDoc(doc(db, 'pogs', pog.id), ...args).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message)));
  const names = ids.map(id => displayName(fxd.fixtures.find(f => f.id === id) || { id })).join(', ');
  addLog(['pogs', pog.id], { fx: ids.length === 1 ? ids[0] : '__cover', area: 'make', act: on ? '집기도면에서 뺌' : '집기도면에 다시 넣음', what: names });
  renderFxd();
}
function fxdSetHideLine(pog, fxId, keys, on) {
  pog.fxdHideL ||= {};
  const cur = new Set(pog.fxdHideL[fxId] || []); keys.forEach(k => on ? cur.add(k) : cur.delete(k));
  const val = [...cur]; if (val.length) pog.fxdHideL[fxId] = val; else delete pog.fxdHideL[fxId];
  return [new FieldPath('fxdHideL', fxId), val.length ? val : deleteField()];
}
function fxdHideLines(pog, items, on) { // items: [{ fx, l }]
  const by = new Map(); items.forEach(({ fx, l }) => { (by.get(fx.id) || by.set(fx.id, []).get(fx.id)).push(`${l.k}:${norm(l.name)}`); });
  const args = []; by.forEach((keys, id) => args.push(...fxdSetHideLine(pog, id, keys, on)));
  updateDoc(doc(db, 'pogs', pog.id), ...args).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message)));
  addLog(['pogs', pog.id], { fx: by.size === 1 ? [...by.keys()][0] : '__cover', area: 'make', act: on ? '집기도면에서 줄 뺌' : '집기도면에 줄 다시 넣음', what: items.map(({ fx, l }) => `${displayName(fx)}: ${l.name}`).join(', ') });
  renderFxd();
}
function renderFxdSide(list, miss, hidden = []) {
  const box = $('#fxd-side'); if (!box) return;
  const a = document.activeElement; if (box.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'range') return; // 입력 중이면 그대로
  const pog = state.pogs.find(p => p.id === fxd.pogId); if (!pog) { box.replaceChildren(); return; }
  const sec = (t, ...k) => h('section', { class: 'se-sec' }, h('h4', {}, t), ...k);
  const nodes = [];
  if (fxd.mode === 'make') {
    const ed = fxdEdit(), sel = list.find(e => e.fx.id === fxd.sel);
    nodes.push(sec('집기도면 편집', h('p', { class: 'se-help' }, ed ? '도면의 매대명 아래에 그 POG 페이지의 선반/파이프(검정)·고리(파랑)·이외집기(보라, 집기 색을 정했으면 그 색)가 나와요. 글 상자를 끌어서 옮길 수 있어요. 내용은 POG 만들기에서 고치면 바로 바뀌어요.' : '보기 전용이에요 (위치는 POG팀이 옮겨요).')));
    if (ed) {
      const rng = h('input', { type: 'range', min: 0.5, max: 2.5, step: 0.05, value: pog.fxdScale || 1 });
      const lab = h('span', { class: 'mut' }, `${Math.round((pog.fxdScale || 1) * 100)}%`);
      rng.addEventListener('input', () => { lab.textContent = `${Math.round(rng.value * 100)}%`; pog.fxdScale = +rng.value; $$('#fxd-stage .fxd-box').forEach(b => { const e = list.find(x => x.fx.id === b.dataset.fx); if (e) b.style.fontSize = `${(e.g.fs * 0.62 * rng.value / fxd.v.w * 100).toFixed(4)}cqw`; }); });
      rng.addEventListener('change', () => updateDoc(doc(db, 'pogs', pog.id), { fxdScale: +rng.value }).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message))));
      nodes.push(sec('글 크기', h('div', { class: 'se-btns' }, rng, lab)));
      if (sel) nodes.push(sec('고른 글', h('div', { class: 'se-kid' }, h('span', {}, h('b', {}, displayName(sel.fx)), ` · 도면 '${sel.g.ko}'`)),
        h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => fxdPogPop(pog, list, sel) }, '📄 POG 페이지 보기')),
        h('div', { class: 'fxd-lines' }, ...sel.lines.map(l => h('div', { class: 'se-kid' + (l.dupOf ? ' dup' : '') },
          h('span', {}, `${l.name}${l.qty !== '' && l.qty != null ? ' ' + l.qty : ''}`, l.dupOf ? h('small', { class: 'mut' }, ` · '${displayName(l.dupOf)}'에도 있음`) : null),
          h('button', { class: 'btn small ghost danger', title: '이 줄만 집기도면에서 빼요 (POG 페이지는 그대로)', onclick: () => fxdHideLines(pog, [{ fx: sel.fx, l }], true) }, '빼기')))),
        h('div', { class: 'se-btns' }, h('button', { class: 'btn small ghost', disabled: !sel.moved, onclick: () => { delete pog.fxdPos?.[sel.fx.id]; updateDoc(doc(db, 'pogs', pog.id), new FieldPath('fxdPos', sel.fx.id), deleteField()); renderFxd(); } }, '매대명 바로 아래로 (자동 위치)'),
          h('button', { class: 'btn small ghost danger', title: 'POG 페이지는 그대로 두고 집기도면에만 안 나오게 해요', onclick: () => { fxd.sel = null; fxdSetHide(pog, [sel.fx.id], true); } }, '🗑 집기도면에서 빼기'))));
      const dups = list.flatMap(e => e.lines.filter(l => l.dupOf).map(l => ({ fx: e.fx, l })));
      if (dups.length) nodes.push(sec(`중복 줄 ${dups.length}개`, h('p', { class: 'se-help' }, '한 매대에 여러 페이지가 연결돼 같은 집기·수량이 두 번 적힌 줄이에요 (빨간 점선). 앞에 적힌 것만 남기고 뺄 수 있어요. 따로 옮긴 글 상자는 다른 매대 것으로 보고 비교하지 않아요.'),
        h('div', { class: 'se-btns' }, h('button', { class: 'btn small', onclick: () => fxdHideLines(pog, dups, true) }, '중복 줄 모두 빼기'))));
      if (hidden.length) nodes.push(sec(`집기도면에서 뺀 것 ${hidden.length}개`, h('p', { class: 'se-help' }, 'POG 페이지는 그대로예요. 집기도면에만 안 나와요.'),
        ...hidden.flatMap(e => e.lines
          ? e.lines.map(l => h('div', { class: 'se-kid' }, h('span', {}, h('b', {}, l.name), ` · ${displayName(e.fx)}`), h('button', { class: 'btn small ghost', onclick: () => fxdHideLines(pog, [{ fx: e.fx, l }], false) }, '다시 넣기')))
          : [h('div', { class: 'se-kid' }, h('span', {}, h('b', {}, displayName(e.fx)), ` · 글 상자 전체`), h('button', { class: 'btn small ghost', onclick: () => fxdSetHide(pog, [e.fx.id], false) }, '다시 넣기'))])));
      if (Object.keys(pog.fxdPos || {}).length) nodes.push(h('div', { class: 'se-btns' }, h('button', { class: 'btn small ghost', onclick: () => { if (!confirm('옮긴 글 위치를 모두 처음(매대명 바로 아래)으로 되돌릴까요?')) return; pog.fxdPos = {}; updateDoc(doc(db, 'pogs', pog.id), { fxdPos: deleteField() }); renderFxd(); } }, '모두 자동 위치로')));
      // 집기도면 처음으로 (사용자): 옮긴 위치·글 크기·뺀 글 상자·뺀 줄을 모두 지움 (POG 페이지 내용은 그대로)
      const touched = Object.keys(pog.fxdPos || {}).length || (pog.fxdScale && pog.fxdScale !== 1) || Object.keys(pog.fxdHide || {}).length || Object.keys(pog.fxdHideL || {}).length;
      if (touched) nodes.push(sec('처음으로', h('p', { class: 'se-help' }, '이 집기도면에서 옮긴 위치·글 크기·뺀 글을 모두 지우고 처음 모습(매대명 바로 아래, 모든 글)으로 돌아가요. POG 페이지 내용은 그대로예요.'),
        h('div', { class: 'se-btns' }, h('button', { class: 'btn small danger', onclick: () => {
          if (!confirm('집기도면을 처음 상태로 되돌릴까요?\n옮긴 위치·글 크기·집기도면에서 뺀 글이 모두 없어져요. (POG 페이지 내용은 그대로)')) return;
          const before = { fxdPos: pog.fxdPos || null, fxdScale: pog.fxdScale || null, fxdHide: pog.fxdHide || null, fxdHideL: pog.fxdHideL || null };
          pog.fxdPos = {}; pog.fxdScale = 1; pog.fxdHide = {}; pog.fxdHideL = {}; fxd.sel = null;
          updateDoc(doc(db, 'pogs', pog.id), { fxdPos: deleteField(), fxdScale: deleteField(), fxdHide: deleteField(), fxdHideL: deleteField() })
            .then(() => toast('집기도면을 처음 상태로 되돌렸어요')).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message)));
          addLog(['pogs', pog.id], { fx: '__cover', area: 'make', act: '집기도면 처음으로 되돌림', what: `옮긴 글 ${Object.keys(before.fxdPos || {}).length}개 · 뺀 글 ${Object.keys(before.fxdHide || {}).length + Object.keys(before.fxdHideL || {}).length}개` });
          renderFxd();
        } }, '↺ 집기도면 처음으로 되돌리기'))));
    }
  }
  if (fxd.mode === 'tr' && canEdit('pog-trans')) {
    // 이 언어 집기도면의 글 위치·크기 (한국어와 따로 · 사용자)
    const lang0 = fxd.lang, ref = doc(db, 'pogs', fxd.pogId, 'translations', lang0), tpos = fxd.trDoc?.fxdPos || {}, sel = list.find(e => e.fx.id === fxd.sel);
    const rng = h('input', { type: 'range', min: 0.5, max: 2.5, step: 0.05, value: fxdScaleNow(pog) });
    const lab = h('span', { class: 'mut' }, `${Math.round(fxdScaleNow(pog) * 100)}%`);
    rng.addEventListener('input', () => { lab.textContent = `${Math.round(rng.value * 100)}%`; $$('#fxd-stage .fxd-box').forEach(b => { const e = list.find(x => x.fx.id === b.dataset.fx); if (e) b.style.fontSize = `${(e.g.fs * 0.62 * rng.value / fxd.v.w * 100).toFixed(4)}cqw`; }); });
    rng.addEventListener('change', () => { (fxd.trDoc ||= {}).fxdScale = +rng.value; setDoc(ref, { lang: lang0, fxdScale: +rng.value }, { merge: true }).catch(err => toast('저장하지 못했어요: ' + (err.code || err.message))); });
    nodes.push(sec(`${lang0} 집기도면 위치·크기`, h('p', { class: 'se-help' }, `글 상자를 끌어서 ${lang0} 도면에서만 옮길 수 있어요 (한국어 위치는 그대로). 옮기지 않은 글은 한국어 집기도면 위치를 따라가요.`),
      h('div', { class: 'se-btns' }, rng, lab),
      sel ? h('div', { class: 'se-kid' }, h('span', {}, '고른 글: ', h('b', {}, displayName(sel.fx))), h('button', { class: 'btn small ghost', onclick: () => fxdPogPop(pog, list, sel) }, '📄 POG')) : null,
      sel && tpos[sel.fx.id] ? h('div', { class: 'se-btns' }, h('button', { class: 'btn small ghost', onclick: () => { delete tpos[sel.fx.id]; updateDoc(ref, new FieldPath('fxdPos', sel.fx.id), deleteField()); renderFxd(); } }, '한국어 위치로 되돌리기')) : null,
      Object.keys(tpos).length ? h('div', { class: 'se-btns' }, h('button', { class: 'btn small ghost', onclick: () => { if (!confirm(`${lang0}에서 옮긴 글 위치를 모두 한국어 위치로 되돌릴까요?`)) return; fxd.trDoc.fxdPos = {}; updateDoc(ref, { fxdPos: deleteField() }); renderFxd(); } }, '모두 한국어 위치로')) : null));
  }
  if (fxd.mode === 'tr') {
    const ed = canEdit('pog-trans'), lang = fxd.lang;
    // 번역 줄 (반영할 때 다시 계산: 그사이 고친 번역까지)
    const rowsOf = l0 => { const names = new Map(); l0.forEach(e => e.lines.forEach(l => { if (!names.has(l.name)) names.set(l.name, l.k); })); return [...names.entries()].map(([name, k]) => ({ name, k, w: fxdWord(name, k) })); };
    const rows = rowsOf(list), need = rows.filter(r => r.w.need).length;
    const pub = h('button', { class: 'btn primary', disabled: !ed, onclick: async () => {
      document.activeElement?.blur?.(); await new Promise(r => setTimeout(r, 300));
      const rows = rowsOf(fxdEntries().list), need = rows.filter(r => r.w.need).length;
      if (need && !confirm(`아직 번역 안 된 이름이 ${need}개 있어요 (한국어로 나와요). 그래도 반영할까요?`)) return;
      const out = Object.fromEntries(rows.map(r => [r.name, r.w.text]));
      const ref = doc(db, 'pogs', fxd.pogId, 'translations', lang);
      try { await setDoc(ref, { lang }, { merge: true }); await updateDoc(ref, { fxdOut: out, fxdPublishedAt: serverTimestamp(), fxdPublishedBy: me() }); toast(`온라인 집기도면(${lang})에 반영했어요`); addLog(['pogs', fxd.pogId], { fx: '__cover', area: 'trans', lang, act: '집기도면 온라인에 반영' }); }
      catch (err) { toast('반영하지 못했어요: ' + (err.code || err.message)); }
    } }, '온라인 집기도면에 반영');
    nodes.push(sec(`집기 이름 번역 · ${lang}`, h('p', { class: 'se-help' }, '사전에서 자동으로 찾은 번역이 들어가 있어요. 빨간 ❗는 사전에 없는 이름이에요. 고치면 그 번역을 써요. 다 되면 \'온라인 집기도면에 반영\'을 눌러 주세요.'),
      need ? h('div', { class: 'se-warn' }, `❗ 번역 필요 ${need}개`) : null,
      h('div', { class: 'se-btns' }, pub),
      ...rows.map(r => {
        const inp = h('input', { class: 'se-input', value: fxd.trDoc?.fxd?.[r.name] || '', placeholder: r.w.need ? '번역을 써 주세요' : r.w.text, disabled: !ed });
        inp.addEventListener('change', async () => {
          const ref = doc(db, 'pogs', fxd.pogId, 'translations', lang), val = inp.value.trim();
          try {
            await setDoc(ref, { lang, updatedAt: serverTimestamp(), updatedBy: me() }, { merge: true });
            await updateDoc(ref, new FieldPath('fxd', r.name), val || deleteField());
            addLog(['pogs', fxd.pogId], { fx: '__cover', area: 'trans', lang, field: 'fxd', what: r.name, from: fxd.trDoc?.fxd?.[r.name] || '', to: val });
          } catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
        });
        return h('div', { class: 'fxd-tr-row' + (r.w.need ? ' need' : '') }, h('div', {}, r.w.need ? h('b', { class: 'need-mark' }, '❗ ') : null, h('b', {}, r.name), h('span', { class: 'mut' }, ` · ${{ sp: '선반/파이프', hook: '고리', ex: '이외집기' }[r.k]}`)), inp);
      })));
  }
  if (fxd.mode !== 'on' && miss.length) nodes.push(sec(`도면에 안 나오는 페이지 ${miss.length}장`, h('p', { class: 'se-help' }, 'POG 만들기에서 헤더의 \'📐 도면에서 고르기\'로 도면 매대와 연결하면 나와요.'),
    h('ul', { class: 'fxd-miss' }, ...miss.map(m => h('li', {}, `${displayName(m.fx)} — ${m.why}`)))));
  box.replaceChildren(...nodes);
  box.classList.toggle('hidden', !nodes.length);
}
$('#fxd-search')?.addEventListener('input', renderFxdList);
$('#fxd-pdf')?.addEventListener('click', () => askOrient($('#v-fxd'), () => { const pog = state.pogs.find(p => p.id === fxd.pogId); const t0 = document.title; document.title = `집기도면_${pog?.branchName || pog?.storeName || ''}_${fxd.lang}`.replace(/[\\/:*?"<>|]/g, ''); window.print(); document.title = t0; }));
