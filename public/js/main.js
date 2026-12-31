// main.js — 《Peel the Earth 3D》 v2.0.0 클라이언트: 행성 오픈월드 · 지구본 · 1인칭/3인칭 · 실시간 협동 · HUD/상점/입장
import * as THREE from '../vendor/three.module.min.js';
import * as SH from './shared.js';
import { ICONS } from './icons.js';
import { GameAudio } from './audio.js';
import { createWorld } from './world.js';
import { createGlobe } from './globe.js';
import { createCharacter, createFirstPersonRig, refreshCharacterTextures } from './character.js';
import { Effects } from './effects.js';
import { localToLatLon } from './terrain.js';

const $ = (id) => document.getElementById(id);
const IS_TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && window.innerWidth <= 900);
const SMALL = window.innerWidth <= 780;
const TEST_MODE = /[?&]e2e=1/.test(location.search);
const COLORS = SH.COLORS;
const TAU = Math.PI * 2;

// 타일 → 지표 종류/수집 롤 크기
const RIBBON_BY_TOOL = { tape: [0.42, 6], mower: [0.72, 9], tractor: [0.95, 11], forest: [1.25, 12], pump: [1.6, 13], continent: [2.4, 15], planet: [3.2, 17] };
const BLOCK_MSG = {
  forest: '숲이 막고 있어요 — 산림 벌목·지표 박피기(8단계) 이상이 필요해요',
  water: '물이에요 — 해수 펌프 트럭(9단계) 이상으로 퍼내세요',
  bag: '저장고가 가득 찼어요 — 지도 테이블로 이동하세요 (H)',
  done: '이 나라는 100% 벗겼어요! 지구본에서 다른 나라를 골라보세요',
};

// ---------------- 아이콘 주입 ----------------
$('ld-logo').innerHTML = ICONS.logo;
$('brand-logo').innerHTML = ICONS.logo;
$('entry-logo').innerHTML = ICONS.logo;
$('coin-ic').innerHTML = ICONS.coin;
$('share-btn').innerHTML = ICONS.share;
$('chat-btn').innerHTML = ICONS.chat;
$('shop-ic').innerHTML = ICONS.shop;
$('shop-close').innerHTML = ICONS.close;
$('chat-close').innerHTML = ICONS.close;
$('chat-send').innerHTML = ICONS.send;
$('sound-btn').innerHTML = ICONS.sound;
$('ic-fp').innerHTML = ICONS.camFp;
$('ic-tp').innerHTML = ICONS.camTp;
$('ic-globe').innerHTML = ICONS.camGlobe;
$('compass-arrow').innerHTML = ICONS.arrowUp;
$('wayhome-ic').innerHTML = ICONS.table;

// ---------------- 상태 ----------------
const S = {
  phase: 'loading',
  ws: null, wsReady: false,
  you: null,
  country: 'KR',
  me: {
    tool: 'bare', tools: ['bare'], balance: 0, carried: 0, cap: SH.BASE_BAG, peeled: 0, stuck: 0,
    upgrades: { bag: 0, speed: 0, move: 0 }, x: SH.SPAWN.x, z: SH.SPAWN.z, yaw: SH.SPAWN.yaw, groundY: 1.25, country: 'KR',
  },
  room: { code: null },
  progress: new Map(),
  earth: { covered: 0, total: SH.EARTH_LAND_CM2 },
  peers: new Map(),
  meChar: null, fpRig: null,
  acting: false, actionUntil: 0, sentAct: false,
  keys: new Set(), joy: { x: 0, y: 0, active: false },
  cam: { yaw: 0, pitch: 0.52, dist: 10, curDist: 10, fpPitch: -0.42, tgt: new THREE.Vector3(SH.SPAWN.x, 1.25 + 1.15, SH.SPAWN.z) },
  camMode: 'tp', lastLocalMode: 'tp',
  shopOpen: false, chatOpen: false, muted: false,
  sentMoveAt: 0, lastAnim: 'idle', walked: false,
  reconnectAttempts: 0, lastName: '', lastRoom: null,
  knownChunks: new Set(), requestedChunks: new Set(), lastReqBatch: [], lastChunkReq: 0,
  uiCache: {}, blockToast: { reason: '', at: 0 },
  selectedEntryCountry: 'KR', globeSelected: 'KR', globeTravelPending: null,
  lastClick: { code: null, at: 0 },
  camTouched: false,
};
let renderer = null, scene = null, camera = null, world = null, globe = null, effects = null, fpRig = null;
const audio = new GameAudio();
const clock = { last: performance.now(), elapsed: 0 };
let fpRibbonState = 0;

// ---------------- Three.js 초기화 ----------------
function initThree() {
  const canvas = $('game-canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_TOUCH, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.08, 1600);
  scene.add(camera);
  // 1인칭 손·도구가 카메라 쪽에서도 밝게 보이도록 카메라 부착 필 라이트
  const camFill = new THREE.DirectionalLight(0xfff2dd, 0.95);
  camFill.position.set(-0.35, 0.8, 0.35); camFill.target.position.set(0, -0.1, -1);
  camera.add(camFill); camera.add(camFill.target);
  world = createWorld(scene, { isMobile: IS_TOUCH || SMALL });
  globe = createGlobe(renderer);
  globe.resize(window.innerWidth / window.innerHeight);
  effects = new Effects(scene);
  fpRig = createFirstPersonRig(COLORS[0]);
  S.fpRig = fpRig;
  camera.add(fpRig.group);
  fpRig.group.visible = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    const bumpMaps = (root) => { try { root.traverse((o) => { const m = o.material; if (!m) return; for (const mat of (Array.isArray(m) ? m : [m])) { for (const k of ['map', 'emissiveMap', 'normalMap', 'alphaMap', 'bumpMap']) if (mat[k]) mat[k].needsUpdate = true; } }); } catch (_) {} };
    const redo = () => {
      try {
        world.refreshTextures(); refreshCharacterTextures(); renderer.shadowMap.needsUpdate = true;
        bumpMaps(scene); globe && bumpMaps(globe.scene);
        window.__PEEL_RESTORED__ = (window.__PEEL_RESTORED__ || 0) + 1;
      } catch (e) { console.warn('restore refresh', e.message); }
    };
    redo(); setTimeout(redo, 400);
  }, false);
  window.addEventListener('resize', onResize);
}
function onResize() {
  if (!renderer) return;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  globe.resize(window.innerWidth / window.innerHeight);
}

// ---------------- 캐릭터 관리 ----------------
function makeChar(colorIdx) {
  const c = createCharacter(COLORS[colorIdx % COLORS.length]);
  c.root.scale.setScalar(1.16);
  scene.add(c.root);
  return c;
}
function setMeCharColor(colorIdx) {
  if (S.meChar) { scene.remove(S.meChar.root); }
  S.meChar = makeChar(colorIdx);
  S.meChar.root.position.set(S.me.x, S.me.groundY, S.me.z);
  S.meChar.setTool(S.me.tool);
  S.meChar.root.visible = S.camMode === 'tp';
  // FP 리그도 모자/소매 색 맞춤
  if (S.fpRig) { camera.remove(S.fpRig.group); }
  S.fpRig = createFirstPersonRig(COLORS[colorIdx % COLORS.length]); fpRig = S.fpRig;
  S.fpRig.setTool(S.me.tool);
  camera.add(S.fpRig.group);
  S.fpRig.group.visible = S.camMode === 'fp';
}
function ensurePeer(p) {
  let peer = S.peers.get(p.id);
  if (!peer) {
    const label = document.createElement('div'); label.className = 'name-tag'; $('fx-layer').appendChild(label);
    peer = {
      id: p.id, x: p.x, z: p.z, yaw: p.yaw ?? 0, tx: p.x, tz: p.z, tyaw: p.yaw ?? 0, anim: 'idle', acting: false,
      tool: p.tool || 'bare', country: p.country || 'KR', colorIdx: p.colorIdx ?? 0, name: p.name || '친구', carried: 0, cap: 40,
      labelEl: label, char: null, actUntil: 0, groundY: 1.25,
    };
    S.peers.set(p.id, peer);
  }
  if (!peer.char) { peer.char = makeChar(peer.colorIdx); peer.char.setTool(peer.tool); peer.char.root.position.set(peer.x, 1.2, peer.z); }
  if (p.name && p.name !== peer.name) peer.name = p.name;
  if (p.country && p.country !== peer.country) { peer.country = p.country; peer.tx = peer.x = 0; peer.tz = peer.z = 0; peer.groundY = 1.2; }
  if (p.colorIdx != null && p.colorIdx !== peer.colorIdx) {
    peer.colorIdx = p.colorIdx; scene.remove(peer.char.root); peer.char = makeChar(p.colorIdx); peer.char.setTool(peer.tool);
  }
  return peer;
}
function removePeer(id) {
  const peer = S.peers.get(id); if (!peer) return;
  if (peer.char) scene.remove(peer.char.root);
  if (peer.labelEl) peer.labelEl.remove();
  S.peers.delete(id);
}

// ---------------- HUD ----------------
function setText(id, v) { if (S.uiCache[id] !== v) { S.uiCache[id] = v; const el = $(id); if (el) el.textContent = v; } }
function bumpBalance() { const el = $('balance'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
function fmtCoord(lat, lon) {
  const la = Math.abs(lat).toFixed(2) + '°' + (lat >= 0 ? 'N' : 'S');
  const lo = Math.abs(lon).toFixed(2) + '°' + (lon >= 0 ? 'E' : 'W');
  return la + ' ' + lo;
}
function countryProgress(code) { return S.progress.get(code) || { code, peeled: 0, pumped: 0, stuck: 0, covered: 0, done: false }; }
function updateCountry(sum) { if (!sum) return; S.progress.set(sum.code, sum); }

function refreshHud() {
  const me = S.me, c = SH.COUNTRY_BY_CODE[S.country] || SH.COUNTRY_BY_CODE.KR;
  setText('balance', SH.formatMoney(me.balance));
  setText('shop-balance', SH.formatMoney(me.balance).slice(1));
  const cap = me.cap || SH.bagCapacity(me.upgrades, me.tool);
  setText('bag', `${SH.formatArea(me.carried)} / ${SH.formatArea(cap)}`);
  $('bag-bar').style.width = Math.min(100, cap > 0 ? (me.carried / cap) * 100 : 0) + '%';
  const cp = countryProgress(S.country);
  const areaC = SH.countryAreaCm2(S.country);
  setText('country-pct', SH.formatPctSmart(cp.covered, areaC));
  const cw = Math.min(100, areaC > 0 ? (cp.covered / areaC) * 100 : 0);
  $('country-bar').style.width = (cp.covered > 0 ? Math.max(0.6, cw) : 0) + '%';
  setText('earth-pct', SH.formatPctSmart(S.earth.covered, S.earth.total));
  const ew = Math.min(100, S.earth.total > 0 ? (S.earth.covered / S.earth.total) * 100 : 0);
  $('earth-bar').style.width = (S.earth.covered > 0 ? Math.max(0.6, ew) : 0) + '%';
  setText('room-code', S.room.code || '—');
  setText('online-count', String(1 + S.peers.size));
  const dots = [COLORS[(S.you ? S.you.colorIdx : 0) % 4]].concat([...S.peers.values()].map((p) => COLORS[p.colorIdx % 4]));
  const dotsHtml = dots.map((col) => `<i style="background:${col.hat}"></i>`).join('');
  if (S.uiCache.dots !== dotsHtml) { S.uiCache.dots = dotsHtml; $('online-dots').innerHTML = dotsHtml; }
  // 위치 카드
  const b = SH.BIOMES[c.biome] || SH.BIOMES.plains;
  if (S.uiCache.biomeColor !== b.globe) { S.uiCache.biomeColor = b.globe; $('biome-dot').style.background = b.globe; }
  setText('country-name', c.nameKo);
  setText('biome-chip', b.nameKo);
  setText('loc-area', c.areaKm2.toLocaleString('en-US') + ' km²');
  setText('loc-tool', SH.TOOL_BY_ID[me.tool].name);
  const ll = localToLatLon(S.country, me.x, me.z);
  setText('latlon', fmtCoord(ll.lat, ll.lon));
  // 나침반 · 지도 테이블 거리
  updateWayhome();
  // 상점 열려 있으면 갱신
  if (S.shopOpen) refreshShopAffordability();
  if (S.camMode === 'globe') updateGlobeStats();
}
function updateWayhome() {
  const me = S.me;
  const dx = SH.BOARD.x - me.x, dz = SH.BOARD.z - me.z;
  const dist = Math.hypot(dx, dz);
  const near = SH.isInStickZone(me.x, me.z);
  const yawTp = S.cam.yaw;
  let fx, fz;
  if (S.camMode === 'fp') { fx = Math.sin(S.cam.yaw); fz = Math.cos(S.cam.yaw); }
  else { fx = -Math.sin(yawTp); fz = -Math.cos(yawTp); }
  const rx = -fz, rz = fx;
  const forwardComp = dx * fx + dz * fz, rightComp = dx * rx + dz * rz;
  const ang = Math.atan2(rightComp, forwardComp);
  const arrow = $('compass-arrow');
  if (arrow) arrow.style.transform = `rotate(${(ang * 180 / Math.PI).toFixed(1)}deg)`;
  const wh = $('wayhome');
  wh.classList.toggle('near', near);
  setText('home-label', near ? (me.carried > 0 ? '붙이기 구역 · 지도 테이블' : '지도 테이블 (가방 비었어요)') : '지도 테이블');
  setText('home-dist', near ? '여기서 붙여요' : SH.formatArea(dist * 100) + ' 거리');
}

let toastTimer = null;
function toast(msg, ms = 2200) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function refreshActionButton(nearBoard, isActing) {
  const me = S.me;
  const mode = nearBoard ? 'stick' : 'peel';
  const label = mode === 'stick' ? (me.carried > 0 ? '붙이기' : '가방 비었어요') : '벗기기';
  const sub = mode === 'stick' ? (me.carried > 0 ? '+' + SH.formatMoney(Math.floor(me.carried)) : '잔디를 더 벗겨요') : `${SH.formatArea(me.carried)} / ${SH.formatArea(me.cap)}`;
  const key = label + '|' + sub + '|' + mode;
  if (S.uiCache.act !== key) {
    S.uiCache.act = key;
    $('act-label').textContent = label;
    $('act-ic').innerHTML = mode === 'stick' ? ICONS.pin : (ICONS[S.me.tool] || ICONS.leaf);
    let subEl = document.querySelector('.act-sub');
    if (!subEl) { subEl = document.createElement('span'); subEl.className = 'act-sub'; document.querySelector('.act-inner').appendChild(subEl); }
    subEl.textContent = sub;
    $('action-btn').classList.toggle('stick', mode === 'stick');
  }
  const cap = Math.max(1, me.cap);
  const frac = Math.min(1, me.carried / cap);
  $('act-ring-fg').style.strokeDashoffset = String(175.9 * (1 - frac));
  $('action-btn').classList.toggle('on', !!isActing);
  $('action-btn').classList.toggle('full', me.carried >= cap * 0.999);
}

// ---------------- 상점 ----------------
function renderShop() {
  const me = S.me;
  $('shop-balance').textContent = SH.formatMoney(me.balance).slice(1);
  const toolsHtml = SH.TOOLS.map((t) => {
    const owned = me.tools.includes(t.id), eq = me.tool === t.id, afford = me.balance >= t.price;
    let btn = '';
    if (eq) btn = `<button class="tool-btn equipped-b" disabled>사용 중</button>`;
    else if (owned) btn = `<button class="tool-btn ghost" data-equip="${t.id}">장착</button>`;
    else btn = `<button class="tool-btn" data-buy="${t.id}" ${afford ? '' : 'disabled'}>${SH.formatMoney(t.price)}</button>`;
    const tierClass = t.tier >= 10 ? 'tier3' : t.tier >= 8 ? 'tier2' : t.tier <= 1 ? 'tier0' : '';
    const hint = !t.canFellForest && t.tier <= 7 ? '<span>숲 벌목 불가</span>' : (!t.canPumpWater && t.tier <= 8 ? '<span>물 펌핑 불가</span>' : '');
    return `<div class="tool-card ${tierClass} ${eq ? 'equipped' : owned ? 'owned' : 'locked'}" data-tool="${t.id}">
      <div class="tool-ic">${ICONS[t.id] || ICONS.bare}</div>
      <div class="tool-main">
        <div class="tool-name"><span class="tool-tier">${t.tier}단계</span>${t.name}<span class="tool-tag">${t.tag}</span></div>
        <div class="tool-desc">${t.desc}</div>
        <div class="tool-stats"><span>속도 <b>${t.speedLabel}</b></span><span>폭 <b>${t.widthLabel}</b></span>${hint}<span>타일 <b>${SH.formatArea(t.tileCm2)}</b></span></div>
      </div>
      ${btn}
    </div>`;
  }).join('');
  $('tool-list').innerHTML = toolsHtml;
  const upHtml = SH.UPGRADES.map((u) => {
    const lv = me.upgrades[u.id] || 0;
    const maxed = lv >= u.max;
    const cost = maxed ? 0 : u.costs[lv];
    const afford = me.balance >= cost;
    const pips = Array.from({ length: u.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
    const ic = u.id === 'bag' ? ICONS.bagUp : u.id === 'speed' ? ICONS.speed : ICONS.boot;
    const btn = maxed ? `<button class="tool-btn equipped-b" disabled>최고</button>` : `<button class="tool-btn" data-upgrade="${u.id}" ${afford ? '' : 'disabled'}>${SH.formatMoney(cost)}</button>`;
    return `<div class="upgrade-row" data-up="${u.id}">
      <div class="up-ic">${ic}</div>
      <div class="up-main">
        <div class="up-name">${u.name} <span>Lv.${lv}/${u.max} · ${u.stepLabel}</span></div>
        <div class="up-desc">${u.desc}</div>
        <div class="pips">${pips}</div>
      </div>
      ${btn}
    </div>`;
  }).join('');
  $('upgrade-list').innerHTML = upHtml;
}
function refreshShopAffordability() {
  const me = S.me;
  $('shop-balance').textContent = SH.formatMoney(me.balance).slice(1);
  for (const b of $('tool-list').querySelectorAll('[data-buy]')) {
    const t = SH.TOOL_BY_ID[b.dataset.buy]; if (!t) continue;
    if (b.disabled !== (me.balance < t.price)) b.disabled = me.balance < t.price;
  }
  for (const b of $('upgrade-list').querySelectorAll('[data-upgrade]')) {
    const u = SH.UPGRADE_BY_ID[b.dataset.upgrade]; if (!u) continue;
    const lv = me.upgrades[u.id] || 0;
    if (lv >= u.max) continue;
    const cost = u.costs[lv];
    if (b.disabled !== (me.balance < cost)) b.disabled = me.balance < cost;
  }
}
function openShop() { S.shopOpen = true; renderShop(); $('shop-panel').classList.remove('hidden'); $('shop-backdrop').classList.remove('hidden'); $('shop-btn').classList.add('active'); }
function closeShop() { S.shopOpen = false; $('shop-panel').classList.add('hidden'); $('shop-backdrop').classList.add('hidden'); $('shop-btn').classList.remove('active'); }
function openChat() { S.chatOpen = true; $('chat-panel').classList.remove('hidden'); scrollChat(); if (!IS_TOUCH) $('chat-input').focus(); }
function closeChat() { S.chatOpen = false; $('chat-panel').classList.add('hidden'); }
function scrollChat() { const log = $('chat-log'); log.scrollTop = log.scrollHeight; }
function appendChat(name, colorIdx, text) {
  const log = $('chat-log'); const empty = log.querySelector('.empty'); if (empty) empty.remove();
  const line = document.createElement('div'); line.className = 'line';
  const col = COLORS[(colorIdx || 0) % 4].hat;
  line.innerHTML = `<b style="color:${col}"></b><span></span>`;
  line.querySelector('b').textContent = name; line.querySelector('span').textContent = text;
  log.appendChild(line); while (log.children.length > 60) log.removeChild(log.firstChild); scrollChat();
}
function chatPill(name, colorIdx, text) {
  const box = $('chat-toast'); const el = document.createElement('div'); el.className = 'chat-pill';
  const dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = COLORS[(colorIdx || 0) % 4].hat;
  const b = document.createElement('b'); b.textContent = name; const s = document.createElement('span'); s.textContent = text;
  el.append(dot, b, s); box.appendChild(el); while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, 3600);
}

// ---------------- 팝업 (+$ 등) ----------------
const tmpV = new THREE.Vector3();
function projectToScreen(x, y, z) {
  tmpV.set(x, y, z).project(camera);
  return { x: (tmpV.x * 0.5 + 0.5) * window.innerWidth, y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight, visible: tmpV.z < 1 };
}
function popupAt(wx, wy, wz, text, cls = '') {
  if (!camera) return;
  const p = projectToScreen(wx, wy, wz);
  if (!p.visible || p.x < 0 || p.x > window.innerWidth || p.y < 0 || p.y > window.innerHeight) return;
  const el = document.createElement('div'); el.className = 'popup ' + cls; el.textContent = text;
  el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  $('fx-layer').appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

// ---------------- WebSocket ----------------
function wsSend(obj) { if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(obj)); return true; } return false; }
function clientId() {
  let id = localStorage.getItem('peel:clientId');
  if (!id) { id = 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem('peel:clientId', id); }
  return id;
}
function connect(room, name) {
  S.lastRoom = room; S.lastName = name;
  if (S.ws) { try { S.ws.onclose = null; S.ws.close(); } catch (_) {} }
  setEntryBusy(true, '행성으로 들어가는 중…');
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const ws = new WebSocket(`${proto}${location.host}/ws`);
  S.ws = ws; S.wsReady = false;
  ws.onopen = () => { S.wsReady = true; wsSend({ t: 'join', room: room || null, name, clientId: clientId(), country: S.selectedEntryCountry }); };
  ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (_) { return; } handleMessage(m); };
  ws.onclose = (ev) => {
    S.wsReady = false;
    if (S.phase !== 'playing' && S.phase !== 'connecting') return;
    if (ev.code === 4002) return;
    if (S.phase === 'playing') {
      S.reconnectAttempts++;
      if (S.reconnectAttempts <= 8) {
        toast('연결이 끊겨 다시 연결하는 중…', 1800);
        const c = S.country; S.selectedEntryCountry = c;
        setTimeout(() => connect(S.lastRoom, S.lastName), 1500);
      }
    }
  };
  ws.onerror = () => {};
}

function applyCountryState(code, sum) {
  if (sum) updateCountry(sum);
  if (code === S.country) refreshHud();
}

function handleMessage(m) {
  switch (m.t) {
    case 'welcome': {
      S.you = m.you;
      S.country = m.you.country || S.me.country || 'KR';
      S.globeSelected = S.country;
      S.me = {
        tool: m.player.tool, tools: m.player.tools.slice(), balance: m.player.balance, carried: m.player.carried,
        cap: m.player.cap || SH.bagCapacity(m.player.upgrades, m.player.tool), peeled: m.player.peeled, stuck: m.player.stuck,
        upgrades: Object.assign({ bag: 0, speed: 0, move: 0 }, m.player.upgrades),
        x: m.you.x, z: m.you.z, yaw: m.you.yaw ?? Math.PI, groundY: 1.25, country: S.country,
      };
      S.room = { code: m.room.code };
      S.progress.clear();
      for (const c of (m.world.countries || [])) S.progress.set(c.code, c);
      if (m.country) S.progress.set(m.country.code, m.country);
      S.earth.covered = m.world.earthCovered || 0; S.earth.total = m.world.earthTotal || SH.EARTH_LAND_CM2;
      S.knownChunks.clear(); S.requestedChunks.clear(); S.lastReqBatch = []; S.lastChunkReq = 0;
      world.setCountry(S.country);
      world.setProgressMap(S.progress);
      globe.setProgress(S.progress); globe.setSelected(S.country); globe.focusCountry(S.country, true);
      effects.reset();
      for (const id of [...S.peers.keys()]) removePeer(id);
      for (const o of m.online || []) if (o.id !== S.you.id) { const p = ensurePeer(o); p.tx = p.x = o.x; p.tz = p.z = o.z; p.tyaw = o.yaw; p.country = o.country || S.country; }
      setMeCharColor(S.you.colorIdx);
      S.me.groundY = world.groundHeightAt(S.me.x, S.me.z);
      S.meChar.root.position.set(S.me.x, S.me.groundY, S.me.z); S.meChar.root.rotation.y = S.me.yaw;
      S.cam.tgt.set(S.me.x, S.me.groundY + 1.15, S.me.z);
      S.cam.yaw = S.me.yaw - Math.PI; S.cam.pitch = 0.42; S.cam.dist = SH.TOOL_BY_ID[S.me.tool].camDist; S.cam.curDist = S.cam.dist;
      S.phase = 'playing'; S.reconnectAttempts = 0;
      $('entry-modal').classList.add('hidden');
      $('loading-screen').classList.add('hidden');
      $('hud').classList.remove('hidden');
      $('cam-modes').classList.remove('hidden');
      $('wayhome').classList.remove('hidden');
      if (m.complete) { /* v1 완료 모달 없음 */ }
      S.camMode = 'tp'; S.lastLocalMode = 'tp';
      applyCamModeVisibility('tp'); refreshCamButtons();
      try { const url = new URL(location.href); url.searchParams.set('room', S.room.code); url.searchParams.set('country', S.country); history.replaceState(null, '', url.toString()); } catch (_) {}
      refreshHud(); if (S.shopOpen) renderShop(); setEntryBusy(false);
      window.__PEEL_READY__ = true;
      break;
    }
    case 'peer': {
      if (!m.peer || m.peer.id === (S.you && S.you.id)) break;
      const p = ensurePeer(m.peer); p.tx = p.x = m.peer.x; p.tz = p.z = m.peer.z; p.tyaw = m.peer.yaw || 0; if (m.peer.country) p.country = m.peer.country;
      refreshHud();
      break;
    }
    case 'leave': {
      const peer = S.peers.get(m.id); if (peer) toast(`${peer.name}님이 나갔어요`, 1400);
      removePeer(m.id); refreshHud();
      break;
    }
    case 'state': {
      const prevAct = S.me.acting;
      for (const p of m.players || []) {
        if (S.you && p.id === S.you.id) {
          S.me.tool = p.tool; S.me.carried = p.carried; S.me.cap = p.cap; S.me.balance = p.balance; S.me.peeled = p.peeled; S.me.stuck = p.stuck;
          if (S.meChar && S.meChar.tool !== p.tool) S.meChar.setTool(p.tool);
        } else {
          const peer = ensurePeer(p);
          peer.tx = p.x; peer.tz = p.z; peer.tyaw = p.yaw; peer.anim = p.anim; peer.acting = !!p.acting;
          peer.carried = p.carried; peer.cap = p.cap; if (p.country) peer.country = p.country;
          if (peer.tool !== p.tool) { peer.tool = p.tool; peer.char.setTool(p.tool); }
          if (p.acting) peer.actUntil = performance.now() + 400;
        }
      }
      refreshHud();
      break;
    }
    case 'peel': {
      const tiles = m.tiles || [];
      const mine = S.you && m.by === S.you.id;
      const actor = mine ? null : S.peers.get(m.by);
      const tool = m.tool;
      const roll = RIBBON_BY_TOOL[tool];
      // 청크 마스크/지면 갱신 + 파티클
      let landN = 0, forestN = 0, waterN = 0, sampleWater = null, sampleForest = null, sampleLand = null;
      for (const [cx, cz, li] of tiles) {
        const [ix, iz] = SH.localIndexToTile(cx, cz, li);
        world.markTilePeeled(ix, iz, true);
        const ti = world.getTile(ix, iz);
        if (ti.water) { waterN++; if (!sampleWater) sampleWater = ti; }
        else if (ti.forest) { forestN++; if (!sampleForest) sampleForest = ti; }
        else { landN++; if (!sampleLand) sampleLand = ti; }
      }
      if (waterN && sampleWater) { effects.spawnPeel(sampleWater.x, 0.1, sampleWater.z, { kind: 'water', tier: SH.TOOL_BY_ID[tool].tier, heavy: tiles.length > 2 }); if (mine) audio.splash(); }
      if (forestN && sampleForest) { effects.spawnPeel(sampleForest.x, sampleForest.h, sampleForest.z, { kind: 'forest', tier: SH.TOOL_BY_ID[tool].tier, heavy: tiles.length > 2 }); if (mine) audio.fell(); }
      if (landN && sampleLand && (mine || actor)) { effects.spawnPeel(sampleLand.x, sampleLand.h, sampleLand.z, { kind: 'land', tier: SH.TOOL_BY_ID[tool].tier, heavy: tiles.length > 2 }); }
      // 롤 스트립 꼬리 (롤링 도구)
      if (roll) {
        const ax = mine ? S.me.x : (actor ? actor.x : null);
        const az = mine ? S.me.z : (actor ? actor.z : null);
        const ayaw = mine ? S.me.yaw : (actor ? actor.yaw : 0);
        if (ax != null) {
          const tt = SH.TOOL_BY_ID[tool];
          const tx = ax + Math.sin(ayaw) * tt.offset, tz = az + Math.cos(ayaw) * tt.offset;
          const gy = world.groundHeightAt(tx, tz);
          effects.ribbon.add(tx, Math.max(gy, SH.WATER_LEVEL + 0.05), tz, roll[0], roll[1]);
        }
      }
      if (mine) {
        S.me.carried = m.carried; S.me.peeled = m.peeled; S.me.cap = m.cap || S.me.cap;
        audio.peel(tool);
        if (m.yielded >= 1e10) popupAt(S.me.x, S.me.groundY + 2.2, S.me.z, '+' + SH.formatArea(m.yielded), '');
      } else if (mine === false) audio.peel(tool);
      applyCountryState(m.country, m.ctry);
      S.earth.covered = m.earthCovered;
      refreshHud();
      break;
    }
    case 'stick': {
      const mine = S.you && m.by === S.you.id;
      const anchor = world.boardAnchor;
      popupAt(anchor.x + (Math.random() - 0.5) * 1.4, anchor.y + 0.55 + Math.random() * 0.3, anchor.z + 0.4, '+' + SH.formatMoney(m.earned), 'gold' + (m.earned >= 1e9 ? ' big' : ''));
      if (mine) {
        S.me.balance = m.balance; S.me.carried = m.carried; S.me.stuck = m.stuck;
        bumpBalance(); audio.stick(); if (m.cm2 >= 4) audio.money();
        effects.spawnStick(S.me.x, S.me.groundY + 1.2, S.me.z, anchor.x, anchor.y, anchor.z, Math.min(5, 1 + Math.floor(Math.log10(Math.max(1, m.cm2)))));
      } else {
        const peer = S.peers.get(m.by);
        if (peer) effects.spawnStick(peer.x, peer.groundY + 1.2, peer.z, anchor.x, anchor.y, anchor.z, 2);
        audio.stick();
      }
      applyCountryState(m.country, m.ctry);
      refreshHud();
      break;
    }
    case 'country': {
      updateCountry(m.country); S.earth.covered = m.earthCovered;
      if (m.country.code === S.country || S.camMode === 'globe') refreshHud();
      updateGlobeCardIfSelected(m.country.code);
      break;
    }
    case 'tool': {
      if (S.you && m.id === S.you.id) {
        const prevTool = S.me.tool;
        S.me.tool = m.tool; S.me.tools = m.tools.slice(); S.me.balance = m.balance; S.me.cap = m.cap || SH.bagCapacity(S.me.upgrades, m.tool);
        if (S.meChar) S.meChar.setTool(m.tool);
        if (S.fpRig) S.fpRig.setTool(m.tool);
        effects.reset();
        if (m.bought) {
          const t = SH.TOOL_BY_ID[m.bought];
          toast(`${t.name} 장착 완료!`);
          audio.buy();
          if (prevTool !== m.tool) { popupAt(S.me.x, S.me.groundY + 2.3, S.me.z, t.name, ''); audio.bigboom(); }
        } else if (prevTool !== m.tool) toast(`${SH.TOOL_BY_ID[m.tool].name} 장착`);
        if (!S.camTouched && S.camMode === 'tp') { S.cam.dist = SH.TOOL_BY_ID[m.tool].camDist; }
        refreshHud(); if (S.shopOpen) renderShop();
      }
      break;
    }
    case 'upgrade': {
      if (S.you && m.id === S.you.id) {
        S.me.upgrades = Object.assign({ bag: 0, speed: 0, move: 0 }, m.upgrades); S.me.balance = m.balance;
        S.me.cap = m.cap || SH.bagCapacity(S.me.upgrades, S.me.tool);
        const u = SH.UPGRADE_BY_ID[m.kind];
        if (u) { toast(`${u.name} Lv.${m.level} 강화 완료!`); audio.buy(); }
        refreshHud(); if (S.shopOpen) renderShop();
      }
      break;
    }
    case 'home': {
      S.me.x = m.x; S.me.z = m.z; S.me.yaw = m.yaw;
      S.me.groundY = world.groundHeightAt(m.x, m.z);
      S.cam.tgt.set(m.x, S.me.groundY + 1.15, m.z);
      if (S.camMode === 'fp') S.cam.yaw = m.yaw; else S.cam.yaw = m.yaw - Math.PI;
      effects.ribbon.reset();
      refreshHud();
      break;
    }
    case 'traveled': {
      const name = (SH.COUNTRY_BY_CODE[m.country] || {}).nameKo || m.country;
      S.country = m.country; S.me.country = m.country; S.me.x = m.x; S.me.z = m.z; S.me.yaw = m.yaw;
      S.globeSelected = m.country; S.globeTravelPending = null;
      S.knownChunks.clear(); S.requestedChunks.clear(); S.lastReqBatch = []; S.lastChunkReq = 0;
      world.setCountry(m.country); world.setProgressMap(S.progress);
      effects.reset();
      S.me.groundY = world.groundHeightAt(m.x, m.z);
      S.meChar.root.position.set(m.x, S.me.groundY, m.z); S.meChar.root.rotation.y = m.yaw;
      S.cam.tgt.set(m.x, S.me.groundY + 1.15, m.z);
      S.cam.yaw = m.yaw - Math.PI; S.cam.pitch = 0.52; S.cam.dist = SH.TOOL_BY_ID[S.me.tool].camDist; S.cam.curDist = S.cam.dist;
      updateCountry(m.countrySummary); S.earth.covered = m.earthCovered;
      globe.setSelected(m.country); updateGlobeCard(m.country);
      if (S.camMode === 'globe') setCamMode(S.lastLocalMode || 'tp');
      toast(`${name}에 상륙했어요!`);
      audio.travel();
      refreshHud();
      try { const url = new URL(location.href); url.searchParams.set('country', S.country); history.replaceState(null, '', url.toString()); } catch (_) {}
      break;
    }
    case 'chunks': {
      if (m.country !== S.country) break;
      const got = new Map();
      for (const item of m.list || []) got.set(item.cx + ',' + item.cz, item);
      for (const [cx, cz] of S.lastReqBatch) {
        const k = cx + ',' + cz;
        const item = got.get(k);
        if (item) world.applyChunkMask(cx, cz, SH.hexToMask(item.mask));
        S.knownChunks.add(k); S.requestedChunks.delete(k);
      }
      S.lastReqBatch = [];
      break;
    }
    case 'blocked': {
      const now = performance.now();
      if (S.blockToast.reason === m.reason && now - S.blockToast.at < 2200) break;
      S.blockToast = { reason: m.reason, at: now };
      toast(BLOCK_MSG[m.reason] || '지금은 벗길 수 없어요', 2400);
      audio.blocked();
      break;
    }
    case 'chat': {
      appendChat(m.name, m.colorIdx, m.text);
      chatPill(m.name, m.colorIdx, m.text);
      if (!(S.you && m.id === S.you.id)) audio.chat();
      break;
    }
    case 'error': {
      if (m.code === 'room_full') {
        S.phase = 'entry'; $('entry-modal').classList.remove('hidden'); $('hud').classList.add('hidden'); $('cam-modes').classList.add('hidden'); $('wayhome').classList.add('hidden'); $('action-wrap').classList.add('hidden');
        showEntryError(m.message); setEntryBusy(false);
        if (S.ws) { try { S.ws.onclose = null; S.ws.close(); } catch (_) {} }
      } else {
        toast(m.message || '알 수 없는 오류'); audio.denied(); setEntryBusy(false);
        if (m.code === 'join_failed') showEntryError(m.message);
      }
      break;
    }
    case 'pong': break;
  }
}

// ---------------- 청크 스트리밍 요청 ----------------
function syncChunks(now) {
  if (S.phase !== 'playing' || S.camMode === 'globe' || !S.wsReady) return;
  if (now - S.lastChunkReq < 260) return;
  const pcx = Math.floor(S.me.x / SH.CHUNK_TILES), pcz = Math.floor(S.me.z / SH.CHUNK_TILES);
  const want = [];
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) want.push([pcx + dx, pcz + dz]);
  for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= 0; dx++) want.push([dx, dz]); // 홈 캠프 청크
  const need = [];
  for (const [cx, cz] of want) {
    const k = cx + ',' + cz;
    if (!S.knownChunks.has(k) && !S.requestedChunks.has(k)) { need.push([cx, cz]); S.requestedChunks.add(k); }
  }
  if (need.length) {
    S.lastChunkReq = now;
    S.lastReqBatch = need.slice(0, 24);
    wsSend({ t: 'reqChunks', list: S.lastReqBatch });
  } else if (!S.lastReqBatch.length) {
    // 오래 대기 중인 요청 정리
    S.requestedChunks.clear();
  }
}

// ---------------- 입력 ----------------
function bindInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const k = e.code;
    if (k === 'KeyV') { if (S.phase === 'playing') { e.preventDefault(); const order = ['tp', 'fp', 'globe']; setCamMode(order[(order.indexOf(S.camMode) + 1) % 3]); } return; }
    if (k === 'Digit1') { setCamMode('fp'); return; }
    if (k === 'Digit2') { setCamMode('tp'); return; }
    if (k === 'Digit3') { setCamMode('globe'); return; }
    if (k === 'KeyH') { if (S.phase === 'playing') doHome(); return; }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
      if (S.phase !== 'playing') return;
      e.preventDefault();
      if (k === 'Space') { if (S.camMode !== 'globe' && !S.keys.has(k)) { S.keys.add(k); setActing(true); } return; }
      S.keys.add(k);
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.code;
    if (k === 'Space') { S.keys.delete(k); setActing(false); return; }
    S.keys.delete(k);
  });
  window.addEventListener('blur', () => { S.keys.clear(); setActing(false); });

  const canvas = $('game-canvas');
  const pointers = new Map();
  let drag = null, pinch = null;
  const rectOf = () => canvas.getBoundingClientRect();
  canvas.addEventListener('pointerdown', (e) => {
    if (S.phase !== 'playing') return;
    audio.ensure();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (pointers.size === 1) {
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, t0: performance.now() };
      if (S.camMode === 'globe') globe.pointerDown(e.clientX, e.clientY);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: S.cam.dist, gdist: globe.state.dist };
      if (drag) drag.moved = 999;
      if (S.camMode === 'globe') { globe.pointerUp(); }
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (S.camMode === 'globe' && !pointers.has(e.pointerId) && e.pointerType === 'mouse') {
      handleGlobeHover(e.clientX, e.clientY);
    }
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (S.camMode === 'globe') globe.state.dist = Math.max(2.15, Math.min(5.4, pinch.gdist * (pinch.d / Math.max(10, d))));
      else { S.cam.dist = Math.max(4, Math.min(55, pinch.dist * (pinch.d / Math.max(10, d)))); S.camTouched = true; }
      return;
    }
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (S.camMode === 'globe') {
        globe.pointerMove(e.clientX, e.clientY);
        if (drag.moved > 8) hideGlobeTip();
      } else if (drag.moved > 8) {
        if (S.camMode === 'fp') {
          S.cam.yaw -= dx * 0.0044;
          S.cam.fpPitch = Math.max(-1.12, Math.min(0.6, S.cam.fpPitch - dy * 0.0036));
        } else {
          S.cam.yaw -= dx * 0.0062;
          S.cam.pitch = Math.max(0.16, Math.min(1.25, S.cam.pitch + dy * 0.0046));
        }
      }
    }
  });
  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      const wasClick = drag.moved <= 8 && (performance.now() - drag.t0) < 420;
      drag = null;
      if (S.camMode === 'globe') {
        const click = globe.pointerUp();
        if (click && wasClick) handleGlobeClick(e.clientX, e.clientY);
      } else if (wasClick && S.phase === 'playing') {
        audio.ensure(); S.actionUntil = performance.now() + 650;
      }
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (S.camMode === 'globe') globe.wheel(e.deltaY);
    else if (S.camMode === 'tp') { S.cam.dist = Math.max(4, Math.min(55, S.cam.dist * Math.exp(e.deltaY * 0.0012))); S.camTouched = true; }
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // 조이스틱
  const joy = $('joystick'), knob = $('joy-knob');
  let joyId = null, joyC = null;
  const joyMove = (e) => {
    const dx = e.clientX - joyC.x, dy = e.clientY - joyC.y;
    const r = 46, len = Math.hypot(dx, dy);
    const k = len > r ? r / len : 1;
    const kx = dx * k, ky = dy * k;
    knob.style.transform = `translate(${kx}px, ${ky}px)`;
    const dead = 0.12;
    let nx = kx / r, ny = -ky / r;
    const m = Math.hypot(nx, ny);
    if (m < dead) { nx = 0; ny = 0; } else { const s = (m - dead) / (1 - dead) / m; nx *= s; ny *= s; }
    S.joy.x = nx; S.joy.y = ny;
  };
  joy.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); audio.ensure();
    joyId = e.pointerId; joy.classList.add('active');
    const rect = joy.getBoundingClientRect(); joyC = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    try { joy.setPointerCapture(e.pointerId); } catch (_) {}
    joyMove(e);
  });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) { e.preventDefault(); joyMove(e); } });
  const joyEnd = (e) => { if (e.pointerId !== joyId) return; joyId = null; joy.classList.remove('active'); knob.style.transform = 'translate(0px, 0px)'; S.joy.x = 0; S.joy.y = 0; };
  joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd); joy.addEventListener('lostpointercapture', joyEnd);

  // 액션 버튼
  const ab = $('action-btn');
  ab.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audio.ensure(); setActing(true); try { ab.setPointerCapture(e.pointerId); } catch (_) {} });
  const abEnd = (e) => { e.preventDefault(); setActing(false); };
  ab.addEventListener('pointerup', abEnd); ab.addEventListener('pointercancel', abEnd); ab.addEventListener('lostpointercapture', () => setActing(false));
  ab.addEventListener('contextmenu', (e) => e.preventDefault());
}

function setActing(on) {
  if (S.phase !== 'playing' || S.camMode === 'globe') { S.acting = false; return; }
  S.acting = !!on;
  if (S.acting !== S.sentAct) { S.sentAct = S.acting; wsSend({ t: 'act', on: S.acting }); }
}
function doHome() {
  if (S.phase !== 'playing') return;
  if (S.camMode === 'globe') setCamMode(S.lastLocalMode || 'tp');
  wsSend({ t: 'home' });
  audio.travel();
  toast('지도 테이블로 이동했어요', 1200);
}

// ---------------- 카메라 모드 ----------------
function refreshCamButtons() {
  for (const b of document.querySelectorAll('#cam-modes .seg-btn')) b.classList.toggle('active', b.dataset.mode === S.camMode);
  document.body.dataset.camMode = S.camMode;
}
function applyCamModeVisibility(mode) {
  const globeOn = mode === 'globe';
  $('globe-ui').classList.toggle('hidden', !globeOn);
  $('action-wrap').classList.toggle('hidden', globeOn);
  $('joystick').classList.toggle('hidden', globeOn || !(IS_TOUCH || SMALL));
  $('wayhome').classList.toggle('hidden', globeOn);
  $('hint-bar').classList.toggle('hidden', globeOn || IS_TOUCH || SMALL);
  $('chat-toast').classList.toggle('hidden', false);
  if (S.meChar) S.meChar.root.visible = (mode === 'tp');
  if (S.fpRig) S.fpRig.group.visible = (mode === 'fp');
  for (const peer of S.peers.values()) {
    if (peer.char) peer.char.root.visible = (mode === 'tp' && peer.country === S.country);
    if (peer.labelEl) peer.labelEl.style.display = (mode === 'tp' && peer.country === S.country) ? 'flex' : 'none';
  }
}
function setCamMode(mode) {
  if (!['fp', 'tp', 'globe'].includes(mode) || S.phase !== 'playing') return;
  if (mode === S.camMode) return;
  const prev = S.camMode;
  S.camMode = mode;
  if (mode === 'globe') {
    globe.setVisible(true);
    globe.setSelected(S.globeSelected || S.country);
    updateGlobeCard(S.globeSelected || S.country);
    updateGlobeStats();
    globe.focusCountry(S.globeSelected || S.country, false);
    hideGlobeTip();
  } else {
    if (prev === 'globe') globe.setVisible(false);
    S.lastLocalMode = mode;
    if (mode === 'fp') {
      S.cam.yaw = S.me.yaw;
      S.cam.fpPitch = -0.34;
      camera.fov = 68;
    } else {
      S.cam.yaw = S.me.yaw - Math.PI;
      S.cam.pitch = Math.max(0.42, S.cam.pitch);
      S.cam.dist = SH.TOOL_BY_ID[S.me.tool].camDist;
      S.cam.curDist = S.cam.dist;
      camera.fov = 55;
    }
    camera.updateProjectionMatrix();
    S.cam.tgt.set(S.me.x, S.me.groundY + 1.15, S.me.z);
  }
  applyCamModeVisibility(mode);
  refreshCamButtons();
  refreshHud();
}

// ---------------- 지구본 UI ----------------
function updateGlobeStats() {
  const pct = SH.formatPctSmart(S.earth.covered, S.earth.total);
  setText('gs-earth-pct', pct);
  $('gs-earth-bar').style.width = Math.min(100, Math.max(S.earth.covered > 0 ? 0.6 : 0, (S.earth.covered / S.earth.total) * 100)) + '%';
  setText('gs-area', SH.formatArea(S.earth.covered));
  let done = 0; for (const p of S.progress.values()) if (p.done) done++;
  setText('gs-done', String(done));
}
function updateGlobeCard(code) {
  const c = SH.COUNTRY_BY_CODE[code]; if (!c) return;
  const b = SH.BIOMES[c.biome] || SH.BIOMES.plains;
  $('gc-dot').style.background = b.globe;
  setText('gc-name', c.nameKo);
  setText('gc-en', c.nameEn);
  setText('gc-biome', b.nameKo);
  setText('gc-cont', SH.continentKo(c.continent));
  setText('gc-area', c.areaKm2.toLocaleString('en-US') + ' km²');
  const p = countryProgress(code);
  const area = SH.countryAreaCm2(code);
  setText('gc-peeled', SH.formatPctSmart(p.peeled, area));
  setText('gc-pumped', SH.formatPctSmart(p.pumped, area));
  const cov = Math.min(100, (p.covered / area) * 100);
  $('gc-bar').style.width = (p.covered > 0 ? Math.max(0.6, cov) : 0) + '%';
  let status;
  if (p.done) status = '100% 완벽하게 벗겨냈어요!';
  else if (p.covered > 0) status = `박피 진행 중 · ${SH.formatArea(p.covered)} 벗김 (${SH.formatArea(Math.max(0, area - p.covered))} 남음)`;
  else status = '아직 아무도 손대지 않았어요';
  setText('gc-status', status);
  const btn = $('globe-travel-btn');
  if (code === S.country) { btn.textContent = '현재 이 나라에 있어요'; btn.disabled = true; }
  else if (S.globeTravelPending === code) { btn.textContent = '이동하는 중…'; btn.disabled = true; }
  else { btn.textContent = '이 나라로 이동'; btn.disabled = false; }
}
function updateGlobeCardIfSelected(code) { if (S.globeSelected === code && S.camMode === 'globe') updateGlobeCard(code); }
function selectGlobeCountry(code) {
  if (!SH.COUNTRY_BY_CODE[code]) return;
  S.globeSelected = code; globe.setSelected(code); updateGlobeCard(code);
}
function travelTo(code) {
  if (!SH.COUNTRY_BY_CODE[code] || code === S.country) return;
  S.globeTravelPending = code;
  wsSend({ t: 'travel', country: code });
  updateGlobeCard(code);
}
function handleGlobeClick(x, y) {
  const rect = $('game-canvas').getBoundingClientRect();
  const code = globe.pickAt(x, y, rect);
  if (!code) return;
  selectGlobeCountry(code);
  const now = performance.now();
  if (S.lastClick.code === code && now - S.lastClick.at < 420) { travelTo(code); }
  S.lastClick = { code, at: now };
}
let hoverThrottle = 0;
function handleGlobeHover(x, y) {
  const now = performance.now();
  if (now - hoverThrottle < 60) return;
  hoverThrottle = now;
  const rect = $('game-canvas').getBoundingClientRect();
  const code = globe.pickAt(x, y, rect);
  globe.setHover(code);
  const tip = $('globe-tip');
  if (code) {
    const c = SH.COUNTRY_BY_CODE[code]; const p = countryProgress(code);
    tip.textContent = `${c.nameKo} · ${SH.formatPctSmart(p.covered, SH.countryAreaCm2(code))}`;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
    tip.classList.remove('hidden');
  } else tip.classList.add('hidden');
}
function hideGlobeTip() { $('globe-tip').classList.add('hidden'); globe.setHover(null); }

const globePins = new Map();
function updateGlobePins() {
  const rect = $('game-canvas').getBoundingClientRect();
  const players = [];
  if (S.you) players.push({ id: 'me', name: S.you.name, colorIdx: S.you.colorIdx, country: S.country, x: S.me.x, z: S.me.z, me: true });
  for (const p of S.peers.values()) players.push({ id: 'p' + p.id, name: p.name, colorIdx: p.colorIdx, country: p.country, x: p.x, z: p.z, me: false });
  const seen = new Set();
  for (const pl of players) {
    seen.add(pl.id);
    let pin = globePins.get(pl.id);
    if (!pin) {
      pin = document.createElement('div'); pin.className = 'globe-pin' + (pl.me ? ' me' : '');
      pin.innerHTML = '<i></i><b></b>'; $('globe-pins').appendChild(pin);
      globePins.set(pl.id, pin);
    }
    pin.querySelector('i').style.background = COLORS[pl.colorIdx % 4].hat;
    pin.querySelector('b').textContent = pl.name;
    const ll = localToLatLon(pl.country, pl.x, pl.z);
    const pr = globe.project(ll.lat, ll.lon, rect);
    if (!pr.visible) { pin.style.display = 'none'; continue; }
    pin.style.display = 'flex';
    pin.style.left = pr.x + 'px'; pin.style.top = pr.y + 'px';
  }
  for (const [id, el] of [...globePins.entries()]) if (!seen.has(id)) { el.remove(); globePins.delete(id); }
}

// ---------------- 지구본 검색 ----------------
function renderGlobeSearch(q) {
  const box = $('globe-results');
  const list = filterCountries(q).slice(0, 30);
  if (!q || !list.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.innerHTML = list.map((c) => `<button data-code="${c.code}"><i class="biome-dot" style="background:${(SH.BIOMES[c.biome] || SH.BIOMES.plains).globe}"></i><span>${c.nameKo}</span><em>${c.nameEn}</em></button>`).join('');
  box.classList.remove('hidden');
}

// ---------------- 입장 · 국가 선택 ----------------
function filterCountries(q) {
  const s = String(q || '').trim().toLowerCase();
  const sorted = [...SH.COUNTRIES].sort((a, b) => a.nameKo.localeCompare(b.nameKo, 'ko'));
  if (!s) return sorted;
  return sorted.filter((c) => c.nameKo.toLowerCase().includes(s) || c.nameEn.toLowerCase().includes(s) || c.code.toLowerCase().includes(s));
}
function updateSelectedCountryUI() {
  const c = SH.COUNTRY_BY_CODE[S.selectedEntryCountry] || SH.COUNTRY_BY_CODE.KR;
  const b = SH.BIOMES[c.biome] || SH.BIOMES.plains;
  $('sel-dot').style.background = b.globe;
  $('sel-name').textContent = c.nameKo;
  $('sel-en').textContent = c.nameEn;
  $('sel-biome').textContent = b.nameKo;
  $('sel-meta').textContent = `${SH.continentKo(c.continent)} · ${c.areaKm2.toLocaleString('en-US')} km²`;
  $('sel-coord').textContent = fmtCoord(c.lat, c.lon);
  for (const el of document.querySelectorAll('#country-list .country-item')) el.classList.toggle('selected', el.dataset.code === c.code);
}
function renderCountryList(q) {
  const list = filterCountries(q);
  const box = $('country-list');
  box.innerHTML = list.map((c) => `<button class="country-item ${c.code === S.selectedEntryCountry ? 'selected' : ''}" data-code="${c.code}" role="option"><i class="biome-dot" style="background:${(SH.BIOMES[c.biome] || SH.BIOMES.plains).globe}"></i><span>${c.nameKo}</span><em>${c.code}</em></button>`).join('');
  $('country-count-note').textContent = q ? `${list.length}개 검색됨` : `${SH.COUNTRY_COUNT}개국`;
}
function showEntryError(msg) { $('entry-error').textContent = msg || ''; }
function setEntryBusy(busy, text) {
  const btn = $('join-btn'), nb = $('new-room-btn');
  btn.disabled = !!busy; nb.disabled = !!busy;
  btn.textContent = busy ? (text || '연결 중…') : '이 나라에서 시작';
}
function initEntry() {
  const savedName = localStorage.getItem('peel:name') || '';
  const savedCountry = localStorage.getItem('peel:country') || '';
  const qs = new URLSearchParams(location.search);
  const qRoom = SH.sanitizeRoomCode(qs.get('room') || '');
  const qCountry = SH.sanitizeCountry(qs.get('country') || '');
  $('name-input').value = savedName || '';
  $('room-input').value = qRoom || '';
  $('room-input').placeholder = '공개 광장';
  S.selectedEntryCountry = qCountry || SH.sanitizeCountry(savedCountry) || 'KR';
  renderCountryList(''); updateSelectedCountryUI();

  $('country-search').addEventListener('input', (e) => renderCountryList(e.target.value));
  $('country-list').addEventListener('click', (e) => {
    const b = e.target.closest('.country-item'); if (!b) return;
    S.selectedEntryCountry = b.dataset.code; updateSelectedCountryUI();
  });

  const doJoin = () => {
    audio.ensure();
    const name = SH.sanitizeName($('name-input').value) || '정원사';
    const room = SH.sanitizeRoomCode($('room-input').value);
    localStorage.setItem('peel:name', name);
    localStorage.setItem('peel:country', S.selectedEntryCountry);
    $('name-input').value = name;
    showEntryError('');
    S.phase = 'connecting';
    connect(room || null, name);
  };
  $('join-btn').addEventListener('click', doJoin);
  $('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('room-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('new-room-btn').addEventListener('click', async () => {
    audio.ensure();
    const name = SH.sanitizeName($('name-input').value) || '정원사';
    localStorage.setItem('peel:name', name);
    localStorage.setItem('peel:country', S.selectedEntryCountry);
    setEntryBusy(true, '새 방을 만드는 중…');
    try {
      const r = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'failed');
      $('room-input').value = d.code;
      S.phase = 'connecting';
      connect(d.code, name);
    } catch (e) { setEntryBusy(false); showEntryError('새 방을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
  });
}

function bindUi() {
  $('share-btn').addEventListener('click', async () => {
    const url = location.href;
    try { await navigator.clipboard.writeText(url); toast('초대 링크를 복사했어요!'); }
    catch (_) { toast('주소창의 링크를 복사해 공유해 보세요'); }
  });
  $('sound-btn').addEventListener('click', () => {
    S.muted = !S.muted; audio.setMuted(S.muted);
    $('sound-btn').innerHTML = S.muted ? ICONS.soundOff : ICONS.sound;
    toast(S.muted ? '소리를 껐어요' : '소리를 켰어요', 1200);
  });
  $('shop-btn').addEventListener('click', () => { audio.ensure(); if (S.shopOpen) closeShop(); else { closeChat(); openShop(); } });
  $('shop-close').addEventListener('click', closeShop);
  $('shop-backdrop').addEventListener('click', closeShop);
  $('chat-btn').addEventListener('click', () => { audio.ensure(); if (S.chatOpen) closeChat(); else { closeShop(); openChat(); } });
  $('chat-close').addEventListener('click', closeChat);
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = SH.sanitizeChat($('chat-input').value);
    if (!v) return;
    wsSend({ t: 'chat', text: v }); $('chat-input').value = '';
  });
  $('tool-list').addEventListener('click', (e) => {
    const buy = e.target.closest('[data-buy]'); const eq = e.target.closest('[data-equip]');
    if (buy) { audio.ensure(); if (buy.disabled) return; wsSend({ t: 'buyTool', tool: buy.dataset.buy }); }
    else if (eq) { audio.ensure(); wsSend({ t: 'equip', tool: eq.dataset.equip }); }
  });
  $('upgrade-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-upgrade]');
    if (b && !b.disabled) { audio.ensure(); wsSend({ t: 'buyUpgrade', kind: b.dataset.upgrade }); }
  });
  for (const b of document.querySelectorAll('#cam-modes .seg-btn')) b.addEventListener('click', () => { audio.ensure(); setCamMode(b.dataset.mode); });
  $('wayhome').addEventListener('click', () => { audio.ensure(); doHome(); });
  $('globe-travel-btn').addEventListener('click', () => { audio.ensure(); travelTo(S.globeSelected); });
  $('globe-search').addEventListener('input', (e) => renderGlobeSearch(e.target.value));
  $('globe-search').addEventListener('focus', (e) => renderGlobeSearch(e.target.value));
  $('globe-results').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-code]'); if (!b) return;
    const code = b.dataset.code;
    globe.focusCountry(code, false); selectGlobeCountry(code);
    $('globe-results').classList.add('hidden'); $('globe-search').value = ''; $('globe-search').blur();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.globe-search-wrap')) $('globe-results').classList.add('hidden');
  });
}

// ---------------- 이동 · 카메라 ----------------
const tmpInput = { x: 0, y: 0 };
function readInput() {
  let kx = 0, ky = 0;
  const K = S.keys;
  if (K.has('KeyW') || K.has('ArrowUp')) ky += 1;
  if (K.has('KeyS') || K.has('ArrowDown')) ky -= 1;
  if (K.has('KeyD') || K.has('ArrowRight')) kx += 1;
  if (K.has('KeyA') || K.has('ArrowLeft')) kx -= 1;
  let ix = kx + S.joy.x, iy = ky + S.joy.y;
  const m = Math.hypot(ix, iy);
  if (m > 1) { ix /= m; iy /= m; }
  tmpInput.x = ix; tmpInput.y = iy;
  return tmpInput;
}
function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % TAU) - Math.PI;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

function updateLocal(dt) {
  if (S.phase !== 'playing' || !S.meChar || S.camMode === 'globe') return null;
  const me = S.me;
  const now = performance.now();
  const isActing = S.acting || now < S.actionUntil;
  const nearBoard = SH.isInStickZone(me.x, me.z);
  const mode = nearBoard ? 'stick' : 'peel';
  const fp = S.camMode === 'fp';

  const inp = readInput();
  const mag = Math.min(1, Math.hypot(inp.x, inp.y));
  let moving = false;
  if (mag > 0.05) {
    const cy = S.cam.yaw;
    let dx, dz;
    if (fp) { dx = inp.x * Math.cos(cy) + inp.y * Math.sin(cy); dz = -inp.x * Math.sin(cy) + inp.y * Math.cos(cy); }
    else { dx = inp.x * Math.cos(cy) - inp.y * Math.sin(cy); dz = -inp.x * Math.sin(cy) - inp.y * Math.cos(cy); }
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    let sp = SH.moveSpeed(me.upgrades) * mag;
    const tk = SH.TOOL_BY_ID[me.tool];
    if (isActing && mode === 'peel') sp *= tk.tier >= 10 ? 0.8 : tk.tier >= 6 ? 0.74 : 0.92;
    let nx = me.x + dx * sp * dt, nz = me.z + dz * sp * dt;
    let np = SH.resolveMove(nx, nz);
    if (world.isWaterBlocked(np.x, np.z)) {
      const alt1 = SH.resolveMove(nx, me.z), alt2 = SH.resolveMove(me.x, nz);
      if (!world.isWaterBlocked(alt1.x, alt1.z)) np = alt1;
      else if (!world.isWaterBlocked(alt2.x, alt2.z)) np = alt2;
      else np = { x: me.x, z: me.z };
    }
    if (Math.hypot(np.x - me.x, np.z - me.z) > 0.002 * sp) moving = true;
    me.x = np.x; me.z = np.z;
    if (fp) me.yaw = S.cam.yaw;
    else { const targetYaw = Math.atan2(dx, dz); me.yaw = angleLerp(me.yaw, targetYaw, Math.min(1, dt * 12)); }
  }
  if (fp) me.yaw = S.cam.yaw;
  if (isActing && mode === 'stick' && !fp) {
    const ty = Math.atan2(SH.BOARD.x - me.x, SH.BOARD.z - me.z);
    me.yaw = angleLerp(me.yaw, ty, Math.min(1, dt * 8));
  }
  // 지면 높이
  const gh = world.groundHeightAt(me.x, me.z);
  me.groundY += (gh - me.groundY) * Math.min(1, dt * 14);
  const anim = isActing ? mode : (moving ? 'walk' : 'idle');
  // 서버로 이동 전송 (20Hz)
  if (now - S.sentMoveAt > 50 && (moving || isActing || anim !== S.lastAnim)) {
    S.sentMoveAt = now; S.lastAnim = anim;
    wsSend({ t: 'move', x: Math.round(me.x * 1000) / 1000, z: Math.round(me.z * 1000) / 1000, yaw: Math.round(me.yaw * 1000) / 1000, anim });
  }
  if (isActing !== S.sentAct) { S.sentAct = isActing; wsSend({ t: 'act', on: isActing }); }

  // 캐릭터
  S.meChar.root.position.set(me.x, me.groundY, me.z);
  S.meChar.root.rotation.y = me.yaw;
  S.meChar.root.visible = !fp;
  S.meChar.update(dt, { moving, speedRatio: SH.moveSpeed(me.upgrades) / SH.BASE_MOVE_SPEED, acting: isActing, mode, tool: me.tool, carried: me.carried, cap: me.cap, timed: now });
  if (fp && S.fpRig) {
    S.fpRig.update(dt, { moving, acting: isActing, mode, tool: me.tool, fpPitch: S.cam.fpPitch });
  }
  refreshActionButton(nearBoard, isActing);
  return { isActing, nearBoard, mode, moving };
}

function updatePeers(dt) {
  const now = performance.now();
  for (const peer of S.peers.values()) {
    if (!peer.char) continue;
    const same = peer.country === S.country && S.camMode !== 'globe';
    const k = Math.min(1, dt * 11);
    const px = peer.x, pz = peer.z;
    peer.x += (peer.tx - peer.x) * k; peer.z += (peer.tz - peer.z) * k;
    const spd = Math.hypot(peer.x - px, peer.z - pz) / Math.max(dt, 0.0001);
    const moving = spd > 0.35;
    peer.yaw = angleLerp(peer.yaw, peer.tyaw, Math.min(1, dt * 11));
    const acting = now < peer.actUntil || peer.acting;
    if (same) {
      const gh = world.groundHeightAt(peer.x, peer.z);
      peer.groundY += (gh - peer.groundY) * Math.min(1, dt * 10);
      peer.char.root.position.set(peer.x, peer.groundY, peer.z);
      peer.char.root.rotation.y = peer.yaw;
      peer.char.root.visible = S.camMode === 'tp';
      const mode = (acting && SH.isInStickZone(peer.x, peer.z) && peer.carried > 0) ? 'stick' : 'peel';
      peer.char.update(dt, { moving, speedRatio: spd / SH.BASE_MOVE_SPEED, acting, mode, tool: peer.tool, carried: peer.carried, cap: peer.cap || 40 });
      if (peer.labelEl) peer.labelEl.style.display = (S.camMode === 'tp') ? 'flex' : 'none';
    } else {
      peer.char.root.visible = false;
      if (peer.labelEl) peer.labelEl.style.display = 'none';
    }
  }
}

let nearBoardAmt = 0;
function updateCamera(dt, local) {
  const me = S.me;
  if (S.camMode === 'fp') {
    const bob = (local && local.moving) ? Math.sin(clock.elapsed * 10) * 0.035 : 0;
    const cx = me.x, cy = me.groundY + 1.62 + bob, cz = me.z;
    camera.position.set(cx, cy, cz);
    const p = S.cam.fpPitch, cyaw = S.cam.yaw;
    const dx = Math.sin(cyaw) * Math.cos(p), dy = Math.sin(p), dz = Math.cos(cyaw) * Math.cos(p);
    camera.lookAt(cx + dx * 10, cy + dy * 10, cz + dz * 10);
    return;
  }
  S.cam.curDist += (S.cam.dist - S.cam.curDist) * Math.min(1, dt * 4.5);
  const k = Math.min(1, dt * 7);
  S.cam.tgt.x += (me.x - S.cam.tgt.x) * k;
  S.cam.tgt.y += (me.groundY + 1.15 - S.cam.tgt.y) * k;
  S.cam.tgt.z += (me.z - S.cam.tgt.z) * k;
  const d = S.cam.curDist, yaw = S.cam.yaw, pitch = S.cam.pitch;
  const cx = S.cam.tgt.x + Math.sin(yaw) * Math.cos(pitch) * d;
  const cz = S.cam.tgt.z + Math.cos(yaw) * Math.cos(pitch) * d;
  let cy = S.cam.tgt.y + Math.sin(pitch) * d;
  const gh = world.groundHeightAt(cx, cz);
  if (cy < gh + 0.7) cy = gh + 0.7;
  camera.position.set(cx, cy, cz);
  camera.lookAt(S.cam.tgt.x, S.cam.tgt.y + 0.35, S.cam.tgt.z);
}

function updateLabels() {
  if (!camera || S.camMode !== 'tp') return;
  for (const peer of S.peers.values()) {
    const el = peer.labelEl; if (!el) continue;
    if (!peer.char || peer.country !== S.country) { el.style.display = 'none'; continue; }
    const p = projectToScreen(peer.x, peer.groundY + 2.45, peer.z);
    if (!p.visible || p.x < -80 || p.x > window.innerWidth + 80 || p.y < -40 || p.y > window.innerHeight + 40) { el.style.display = 'none'; continue; }
    el.style.display = 'flex';
    el.style.transform = `translate(-50%, -100%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    if (S.uiCache['lbl-' + peer.id] !== peer.name + peer.colorIdx) {
      S.uiCache['lbl-' + peer.id] = peer.name + peer.colorIdx;
      el.innerHTML = `<i class="dot" style="background:${COLORS[peer.colorIdx % 4].hat}"></i><span></span>`;
      el.querySelector('span').textContent = peer.name;
    }
  }
}

// ---------------- 메인 루프 ----------------
let hudAccum = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - clock.last) / 1000));
  clock.last = now; clock.elapsed += dt;
  if (!renderer) return;
  if (S.camMode === 'globe' && S.phase === 'playing') {
    globe.render(dt);
    updateGlobePins();
    hudAccum += dt; if (hudAccum > 0.3) { hudAccum = 0; updateGlobeStats(); }
    syncChunks(now);
    return;
  }
  let local = null;
  if (S.phase === 'playing') local = updateLocal(dt);
  else if (camera) {
    // 입장 화면: 부드러운 둘러보기 카메라 (캠프 주위)
    const a = clock.elapsed * 0.08;
    camera.position.set(Math.sin(a) * 16, 7.5, Math.cos(a) * 16 - 4);
    camera.lookAt(0, 2.2, -5.5);
    if (S.fpRig) S.fpRig.group.visible = false;
    if (world) world.update(dt, clock.elapsed, { player: { x: 0, z: -4 }, camera, nearBoard: 0 });
    if (effects) effects.update(dt);
    renderer.render(scene, camera);
    return;
  }
  updatePeers(dt);
  updateCamera(dt, local);
  const nearTarget = (local && local.nearBoard) ? 1 : 0;
  nearBoardAmt += (nearTarget - nearBoardAmt) * Math.min(1, dt * 8);
  if (world) world.update(dt, clock.elapsed, { player: { x: S.me.x, z: S.me.z }, camera, nearBoard: nearBoardAmt });
  if (effects) effects.update(dt);
  updateLabels();
  renderer.render(scene, camera);
  syncChunks(now);
  hudAccum += dt; if (hudAccum > 0.12) { hudAccum = 0; refreshHud(); }
}

// ---------------- 부팅 ----------------
function boot() {
  initThree();
  bindInput();
  bindUi();
  initEntry();
  refreshHud();
  requestAnimationFrame((t) => { clock.last = t; frame(t); });
  setTimeout(() => {
    S.phase = 'entry';
    $('loading-screen').classList.add('fade');
    setTimeout(() => $('loading-screen').classList.add('hidden'), 400);
  }, 350);
}

// E2E/검수용 API
window.__PEEL__ = {
  state: () => ({
    phase: S.phase, ready: !!window.__PEEL_READY__, camMode: S.camMode, country: S.country, you: S.you,
    me: { ...S.me, upgrades: { ...S.me.upgrades } },
    room: { ...S.room }, peers: [...S.peers.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, country: p.country, tool: p.tool, colorIdx: p.colorIdx })),
    cam: { yaw: S.cam.yaw, pitch: S.cam.pitch, dist: S.cam.dist, fpPitch: S.cam.fpPitch }, acting: S.acting,
    earth: { covered: S.earth.covered, total: S.earth.total },
    progressSize: S.progress.size, countryProgress: countryProgress(S.country),
    world: world ? world.stats() : null,
    ribbon: effects ? { pts: effects.ribbon.pts.length, visible: effects.ribbon.mesh.visible, diameter: effects.ribbon.diameter, last: effects.ribbon.pts.length ? effects.ribbon.pts[effects.ribbon.pts.length - 1] : null, first: effects.ribbon.pts.length ? effects.ribbon.pts[0] : null, drawRange: effects.ribbon.geo.drawRange.count } : null,
    globe: globe ? { visible: globe.state.visible, selected: globe.state.selected, hover: globe.state.hover, dist: globe.state.dist, quat: globe.exportQuat() } : null,
    fp: S.fpRig ? { visible: S.fpRig.group.visible, current: S.fpRig.current, scale: S.fpRig.group.scale.x, pos: S.fpRig.group.position.toArray().map((v) => +v.toFixed(3)) } : null,
    chunks: { known: S.knownChunks.size, requested: S.requestedChunks.size },
    dbg: { camPos: camera ? camera.position.toArray().map((v) => +v.toFixed(2)) : null, charPos: S.meChar ? S.meChar.root.position.toArray().map((v) => +v.toFixed(2)) : null, charVisible: S.meChar ? S.meChar.root.visible : null, activeTool: S.me.tool },
  }),
  api: {
    teleport: (x, z) => { S.me.x = x; S.me.z = z; S.cam.tgt.set(x, world.groundHeightAt(x, z) + 1.15, z); if (S.meChar) S.meChar.root.position.set(x, S.me.groundY, z); wsSend({ t: 'move', x, z, yaw: S.me.yaw, anim: 'idle' }); },
    setCam: (yaw, pitch, dist) => { if (yaw != null) S.cam.yaw = yaw; if (pitch != null) S.cam.pitch = pitch; if (dist != null) { S.cam.dist = dist; S.cam.curDist = dist; S.camTouched = true; } },
    setFpPitch: (p) => { S.cam.fpPitch = p; },
    setMode: (mode) => setCamMode(mode),
    setActing: (on) => setActing(on),
    home: () => doHome(),
    rawSend: (o) => wsSend(o),
    screenPos: (x, y, z) => projectToScreen(x, y, z),
    globeSelect: (code) => { selectGlobeCountry(code); globe.focusCountry(code, true); },
    globeTravel: (code) => travelTo(code),
    globeSetQuat: (q) => { globe.state.quat.set(q[0], q[1], q[2], q[3]); globe.state.targetQuat = null; globe.state.velX = 0; globe.state.velY = 0; },
    globePick: (x, y) => { const rect = $('game-canvas').getBoundingClientRect(); return globe.pickAt(x, y, rect); },
    syncChunksNow: () => { S.lastChunkReq = 0; syncChunks(performance.now()); },
    tileInfo: (ix, iz) => world.getTile(ix, iz),
    tilePeeled: (ix, iz) => world.isTilePeeled(ix, iz),
    countTiles: (x, z, r) => {
      const cx0 = Math.floor(x), cz0 = Math.floor(z); let peeled = 0, forest = 0, water = 0, forestPeeled = 0, waterPumped = 0;
      for (let iz = cz0 - r; iz <= cz0 + r; iz++) for (let ix = cx0 - r; ix <= cx0 + r; ix++) {
        const ti = world.getTile(ix, iz); const p = world.isTilePeeled(ix, iz);
        if (p) peeled++; if (ti.forest) forest++; if (ti.water) water++;
        if (p && ti.forest) forestPeeled++; if (p && ti.water) waterPumped++;
      }
      return { peeled, forest, water, forestPeeled, waterPumped };
    },
    forceLoseRestore: () => { const gl = renderer.getContext(); const ext = gl.getExtension('WEBGL_lose_context'); ext.loseContext(); setTimeout(() => ext.restoreContext(), 600); },
  },
  THREE, SH,
};

boot();
