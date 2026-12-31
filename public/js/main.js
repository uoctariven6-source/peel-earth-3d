// main.js — 《Peel the Earth 3D》 클라이언트: Three.js 월드 · 입력 · 카메라 · 실시간 동기화 · HUD/상점/채팅/완료 UI
import * as THREE from '../vendor/three.module.min.js';
import * as SH from './shared.js';
import { ICONS } from './icons.js';
import { GameAudio } from './audio.js';
import { createWorld } from './world.js';
import { createCharacter, refreshCharacterTextures } from './character.js';
import { Effects } from './effects.js';

const $ = (id) => document.getElementById(id);
const IS_TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && window.innerWidth <= 900);
const SMALL = window.innerWidth <= 780;
const TEST_MODE = /[?&]e2e=1/.test(location.search);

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
$('complete-badge').innerHTML = ICONS.trophy;
$('sound-btn').innerHTML = ICONS.sound;

// ---------------- 상태 ----------------
const S = {
  phase: 'loading',            // loading → entry → connecting → playing
  ws: null, wsReady: false,
  you: null,                    // {id, clientId, name, colorIdx}
  me: {
    tool: 'bare', tools: ['bare'], balance: 0, carried: 0, cap: SH.BASE_BAG, peeled: 0, stuck: 0,
    upgrades: { bag: 0, speed: 0, move: 0 }, x: SH.SPAWN.x, z: SH.SPAWN.z, yaw: Math.PI,
  },
  room: { code: null, peeledCount: 0, stuckTotal: 0, completed: false, totalCells: SH.TOTAL_CELLS, startedAt: Date.now() },
  peers: new Map(),            // id → peer
  meChar: null,
  acting: false, actionUntil: 0, sentAct: false,
  keys: new Set(), joy: { x: 0, y: 0, active: false },
  cam: { yaw: 0, pitch: 0.5, dist: 9.0, curDist: 9.0, tgt: new THREE.Vector3(SH.SPAWN.x, 1.05, SH.SPAWN.z) },
  shopOpen: false, chatOpen: false, muted: false,
  sentMoveAt: 0, lastAnim: 'idle',
  reconnectAttempts: 0, lastName: '', lastRoom: null,
  uiCache: {},
};

let renderer = null, scene = null, camera = null, world = null, effects = null;
const audio = new GameAudio();
const COLORS = SH.COLORS;
const TAU = Math.PI * 2;
const clock = { last: performance.now(), elapsed: 0 };

function initThree() {
  const canvas = $('game-canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_TOUCH, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 520);
  world = createWorld(scene, { isMobile: IS_TOUCH || SMALL });
  effects = new Effects(scene);
  // WebGL 컨텍스트가 잠시 끊겼다 돌아오면(저사양 기기·다중 탭) 텍스처를 다시 올린다
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    const redo = () => { try { world.refreshTextures(); refreshCharacterTextures(); renderer.shadowMap.needsUpdate = true; window.__PEEL_RESTORED__ = (window.__PEEL_RESTORED__ || 0) + 1; } catch (e) { console.warn('restore refresh', e.message); } };
    redo(); setTimeout(redo, 400);
  }, false);
  window.addEventListener('resize', onResize);
}
function onResize() {
  if (!renderer) return;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

// ---------------- 캐릭터 관리 ----------------
function makeChar(colorIdx) {
  const c = createCharacter(COLORS[colorIdx % COLORS.length]);
  c.root.scale.setScalar(1.16);
  scene.add(c.root);
  return c;
}
function setMeCharColor(colorIdx) {
  if (S.meChar) { scene.remove(S.meChar.root); disposeChar(S.meChar); }
  S.meChar = makeChar(colorIdx);
  S.meChar.root.position.set(S.me.x, 0, S.me.z);
  S.meChar.setTool(S.me.tool);
}
function disposeChar(c) {
  c.root.traverse((o) => { if (o.geometry && !c.tools || (o.isMesh && o.geometry)) { /* 지오메트리는 도구별 공유가 아니므로 개별 해제 */ } });
}
function ensurePeer(p) {
  let peer = S.peers.get(p.id);
  if (!peer) {
    const label = document.createElement('div');
    label.className = 'name-tag';
    $('fx-layer').appendChild(label);
    peer = { id: p.id, x: p.x, z: p.z, yaw: p.yaw ?? 0, tx: p.x, tz: p.z, tyaw: p.yaw ?? 0, anim: 'idle', acting: false, tool: p.tool || 'bare', colorIdx: p.colorIdx ?? 0, name: p.name || '친구', carried: 0, cap: 40, labelEl: label, char: null, actUntil: 0 };
    S.peers.set(p.id, peer);
  }
  if (!peer.char) { peer.char = makeChar(peer.colorIdx); peer.char.setTool(peer.tool); peer.char.root.position.set(peer.x, 0, peer.z); }
  if (p.name && p.name !== peer.name) { peer.name = p.name; }
  if (p.colorIdx != null && p.colorIdx !== peer.colorIdx) {
    peer.colorIdx = p.colorIdx;
    scene.remove(peer.char.root); peer.char = makeChar(peer.colorIdx); peer.char.setTool(peer.tool);
  }
  return peer;
}
function removePeer(id) {
  const peer = S.peers.get(id);
  if (!peer) return;
  if (peer.char) scene.remove(peer.char.root);
  if (peer.labelEl) peer.labelEl.remove();
  S.peers.delete(id);
}

// ---------------- HUD ----------------
function setText(id, v) { if (S.uiCache[id] !== v) { S.uiCache[id] = v; $(id).textContent = v; } }
function bumpBalance() { const el = $('balance'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }

function refreshHud() {
  const me = S.me;
  setText('balance', '$' + me.balance.toLocaleString('en-US'));
  setText('shop-balance', me.balance.toLocaleString('en-US'));
  const cap = me.cap || SH.bagCapacity(me.upgrades);
  setText('bag', `${me.carried}/${cap}`);
  $('bag-bar').style.width = Math.min(100, (me.carried / cap) * 100) + '%';
  setText('yard-pct', SH.formatPct(S.room.peeledCount, SH.TOTAL_CELLS));
  setText('map-pct', SH.formatPct(S.room.stuckTotal, SH.TOTAL_CELLS));
  $('yard-bar').style.width = Math.min(100, (S.room.peeledCount / SH.TOTAL_CELLS) * 100) + '%';
  $('map-bar').style.width = Math.min(100, (S.room.stuckTotal / SH.TOTAL_CELLS) * 100) + '%';
  setText('room-code', S.room.code || '—');
  const onlineCount = 1 + S.peers.size;
  setText('online-count', String(onlineCount));
  const dots = [COLORS[(S.you ? S.you.colorIdx : 0) % 4]].concat([...S.peers.values()].map((p) => COLORS[p.colorIdx % 4]));
  const dotsHtml = dots.map((c) => `<i style="background:${c.hat}"></i>`).join('');
  if (S.uiCache.dots !== dotsHtml) { S.uiCache.dots = dotsHtml; $('online-dots').innerHTML = dotsHtml; }
}

let toastTimer = null;
function toast(msg, ms = 2200) {
  const el = $('toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function refreshActionButton(nearBoard, isActing) {
  const me = S.me;
  const mode = nearBoard ? 'stick' : 'peel';
  const label = mode === 'stick' ? (me.carried > 0 ? '붙이기' : '가방 비었어요') : '벗기기';
  const sub = mode === 'stick' ? (me.carried > 0 ? `+$${me.carried}` : '잔디를 더 벗겨요') : `${me.carried}/${me.cap}`;
  const key = label + '|' + sub + '|' + mode;
  if (S.uiCache.act !== key) {
    S.uiCache.act = key;
    $('act-label').textContent = label;
    $('act-ic').innerHTML = mode === 'stick' ? ICONS.pin : ICONS.leaf;
    let subEl = document.querySelector('.act-sub');
    if (!subEl) { subEl = document.createElement('span'); subEl.className = 'act-sub'; document.querySelector('.act-inner').appendChild(subEl); }
    subEl.textContent = sub;
    $('action-btn').classList.toggle('stick', mode === 'stick');
  }
  const cap = Math.max(1, me.cap);
  const frac = Math.min(1, me.carried / cap);
  $('act-ring-fg').style.strokeDashoffset = String(175.9 * (1 - frac));
  $('action-btn').classList.toggle('on', !!isActing);
  $('action-btn').classList.toggle('full', me.carried >= cap);
}

// ---------------- 상점 ----------------
function renderShop() {
  const me = S.me;
  $('shop-balance').textContent = me.balance.toLocaleString('en-US');
  const toolsHtml = SH.TOOLS.map((t) => {
    const owned = me.tools.includes(t.id), eq = me.tool === t.id, afford = me.balance >= t.price;
    let btn = '';
    if (eq) btn = `<button class="tool-btn equipped-b" disabled>사용 중</button>`;
    else if (owned) btn = `<button class="tool-btn ghost" data-equip="${t.id}">장착</button>`;
    else btn = `<button class="tool-btn" data-buy="${t.id}" ${afford ? '' : 'disabled'}>$${t.price.toLocaleString('en-US')}</button>`;
    return `<div class="tool-card ${eq ? 'equipped' : owned ? 'owned' : 'locked'}" data-tool="${t.id}">
      <div class="tool-ic">${ICONS[t.id] || ICONS.bare}</div>
      <div class="tool-main">
        <div class="tool-name">${t.name}<span class="tool-tag">${t.tag}</span></div>
        <div class="tool-desc">${t.desc}</div>
        <div class="tool-stats"><span>속도 <b>${t.speedLabel}</b></span><span>폭 <b>${t.widthLabel}</b></span></div>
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
    const btn = maxed ? `<button class="tool-btn equipped-b" disabled>최고</button>` : `<button class="tool-btn" data-upgrade="${u.id}" ${afford ? '' : 'disabled'}>$${cost.toLocaleString('en-US')}</button>`;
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

function openShop() {
  S.shopOpen = true;
  renderShop();
  $('shop-panel').classList.remove('hidden');
  $('shop-backdrop').classList.remove('hidden');
  $('shop-btn').classList.add('active');
}
function closeShop() {
  S.shopOpen = false;
  $('shop-panel').classList.add('hidden');
  $('shop-backdrop').classList.add('hidden');
}

function openChat() {
  S.chatOpen = true; $('chat-panel').classList.remove('hidden');
  scrollChat(); if (!IS_TOUCH) $('chat-input').focus();
}
function closeChat() { S.chatOpen = false; $('chat-panel').classList.add('hidden'); }
function scrollChat() { const log = $('chat-log'); log.scrollTop = log.scrollHeight; }
function appendChat(name, colorIdx, text) {
  const log = $('chat-log');
  const empty = log.querySelector('.empty'); if (empty) empty.remove();
  const line = document.createElement('div'); line.className = 'line';
  const col = COLORS[(colorIdx || 0) % 4].hat;
  line.innerHTML = `<b style="color:${col}"></b><span></span>`;
  line.querySelector('b').textContent = name; line.querySelector('span').textContent = text;
  log.appendChild(line);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  scrollChat();
}
function chatPill(name, colorIdx, text) {
  const box = $('chat-toast');
  const el = document.createElement('div'); el.className = 'chat-pill';
  const dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = COLORS[(colorIdx || 0) % 4].hat;
  const b = document.createElement('b'); b.textContent = name;
  const s = document.createElement('span'); s.textContent = text;
  el.append(dot, b, s); box.appendChild(el);
  while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, 3600);
}

// ---------------- 완료 모달 ----------------
function showComplete(stats) {
  if (!stats) return;
  S.room.completed = true;
  $('stat-earned').textContent = '$' + Number(stats.totalEarned || 0).toLocaleString('en-US');
  $('stat-area').textContent = Number(stats.peeledCm2 || 0).toLocaleString('en-US') + ' cm²';
  $('stat-time').textContent = SH.formatDuration(stats.durationMs || 0);
  const list = $('contrib-list');
  list.innerHTML = '';
  const rows = (stats.contributors || []).filter((c) => c.stuckCm2 > 0 || c.peeledCm2 > 0);
  if (!rows.length) list.innerHTML = '<div class="crow"><span>아직 기여 기록이 없어요</span></div>';
  for (const c of rows) {
    const row = document.createElement('div'); row.className = 'crow';
    const dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = COLORS[(c.colorIdx || 0) % 4].hat;
    const b = document.createElement('b'); b.textContent = c.name;
    const s = document.createElement('span'); s.textContent = `${Number(c.peeledCm2 || 0).toLocaleString()} 벗김 · ${Number(c.stuckCm2 || 0).toLocaleString()} 붙임`;
    const em = document.createElement('em'); em.textContent = (Number(c.share || 0) * 100).toFixed(1) + '%';
    row.append(dot, b, s, em); list.appendChild(row);
  }
  $('complete-modal').classList.remove('hidden');
  $('action-btn').classList.remove('on');
}
function hideComplete() { $('complete-modal').classList.add('hidden'); }

// ---------------- 팝업 (+$ 등) ----------------
const tmpV = new THREE.Vector3();
function projectToScreen(x, y, z) {
  tmpV.set(x, y, z).project(camera);
  return { x: (tmpV.x * 0.5 + 0.5) * window.innerWidth, y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight, visible: tmpV.z < 1 };
}
function popupAt(wx, wy, wz, text, cls = '') {
  if (!camera) return;
  const p = projectToScreen(wx, wy, wz);
  if (!p.visible) return;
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
  setEntryBusy(true, '잔디밭으로 들어가는 중…');
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const ws = new WebSocket(`${proto}${location.host}/ws`);
  S.ws = ws; S.wsReady = false;
  ws.onopen = () => { S.wsReady = true; wsSend({ t: 'join', room: room || null, name, clientId: clientId() }); };
  ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (_) { return; } handleMessage(m); };
  ws.onclose = (ev) => {
    S.wsReady = false;
    if (S.phase !== 'playing' && S.phase !== 'connecting') return;
    if (ev.code === 4002) return; // 다른 탭으로 교체됨
    if (S.phase === 'playing') {
      S.reconnectAttempts++;
      if (S.reconnectAttempts <= 8) { toast('연결이 끊겨 다시 연결하는 중…', 1800); setTimeout(() => connect(S.lastRoom, S.lastName), 1500); }
    }
  };
  ws.onerror = () => {};
}

function handleMessage(m) {
  switch (m.t) {
    case 'welcome': {
      S.you = m.you;
      S.me = {
        tool: m.player.tool, tools: m.player.tools.slice(), balance: m.player.balance, carried: m.player.carried,
        cap: SH.bagCapacity(m.player.upgrades), peeled: m.player.peeled, stuck: m.player.stuck,
        upgrades: Object.assign({ bag: 0, speed: 0, move: 0 }, m.player.upgrades),
        x: m.you.x, z: m.you.z, yaw: m.you.yaw ?? Math.PI,
      };
      S.room = { code: m.room.code, peeledCount: m.room.peeledCount, stuckTotal: m.room.stuckTotal, completed: !!m.room.completed, totalCells: SH.TOTAL_CELLS, startedAt: m.room.startedAt || Date.now() };
      world.setAllPeeled(m.room.peeled || []);
      world.setMapStuck(m.room.stuckTotal, true);
      for (const id of [...S.peers.keys()]) removePeer(id);
      for (const o of m.online || []) if (o.id !== S.you.id) { const p = ensurePeer(o); p.tx = p.x = o.x; p.tz = p.z = o.z; p.tyaw = p.yaw; }
      setMeCharColor(S.you.colorIdx);
      S.meChar.root.position.set(S.me.x, 0, S.me.z); S.meChar.root.rotation.y = S.me.yaw;
      S.cam.tgt.set(S.me.x, 1.05, S.me.z); S.cam.yaw = 0; S.cam.pitch = 0.5; S.cam.dist = 9.0; S.cam.curDist = 9.0;
      S.phase = 'playing'; S.reconnectAttempts = 0;
      $('entry-modal').classList.add('hidden');
      $('loading-screen').classList.add('hidden');
      $('hud').classList.remove('hidden');
      $('action-wrap').classList.remove('hidden');
      if (IS_TOUCH || SMALL) $('joystick').classList.remove('hidden');
      else $('hint-bar').classList.remove('hidden');
      try { const url = new URL(location.href); url.searchParams.set('room', S.room.code); history.replaceState(null, '', url.toString()); } catch (_) {}
      refreshHud(); renderShop(); setEntryBusy(false);
      window.__PEEL_READY__ = true;
      if (m.complete) showComplete(m.complete);
      break;
    }
    case 'peer': {
      if (!m.peer || m.peer.id === (S.you && S.you.id)) break;
      const p = ensurePeer(m.peer); p.tx = p.x = m.peer.x; p.tz = p.z = m.peer.z; p.tyaw = m.peer.yaw || 0;
      refreshHud();
      break;
    }
    case 'leave': {
      const peer = S.peers.get(m.id);
      if (peer) toast(`${peer.name}님이 나갔어요`, 1400);
      removePeer(m.id); refreshHud();
      break;
    }
    case 'state': {
      if (m.peeledCount != null) S.room.peeledCount = m.peeledCount;
      if (m.stuckTotal != null) { if (m.stuckTotal !== S.room.stuckTotal) { S.room.stuckTotal = m.stuckTotal; world.setMapStuck(m.stuckTotal); } }
      for (const p of m.players || []) {
        if (S.you && p.id === S.you.id) {
          S.me.tool = p.tool; S.me.carried = p.carried; S.me.cap = p.cap; S.me.balance = p.balance; S.me.peeled = p.peeled; S.me.stuck = p.stuck;
          if (S.meChar && S.meChar.tool !== p.tool) S.meChar.setTool(p.tool);
        } else {
          const peer = ensurePeer(p);
          peer.tx = p.x; peer.tz = p.z; peer.tyaw = p.yaw; peer.anim = p.anim; peer.acting = !!p.acting;
          peer.carried = p.carried; peer.cap = p.cap;
          if (peer.tool !== p.tool) { peer.tool = p.tool; peer.char.setTool(p.tool); }
          if (p.acting) peer.actUntil = performance.now() + 400;
        }
      }
      refreshHud();
      break;
    }
    case 'peel': {
      const cells = m.cells || [];
      for (const idx of cells) {
        world.setCellPeeled(idx);
        const c = SH.cellCenter(idx);
        if (idx === cells[0] || cells.length <= 3 || idx % 2 === 0) effects.spawnPeel(c.x, c.z, cells.length > 4 ? 2 : 1, m.by === (S.you && S.you.id));
      }
      S.room.peeledCount = m.peeledCount;
      if (S.you && m.by === S.you.id) {
        S.me.carried = m.carried; S.me.peeled = m.peeled; S.me.cap = m.cap || S.me.cap;
        audio.peel(S.me.tool);
      } else audio.peel('peel');
      refreshHud();
      break;
    }
    case 'stick': {
      world.setMapStuck(m.stuckTotal);
      S.room.stuckTotal = m.stuckTotal;
      const anchor = world.boardAnchor;
      const isMe = S.you && m.by === S.you.id;
      popupAt(anchor.x + (Math.random() - 0.5) * 1.2, anchor.y + 0.35 + Math.random() * 0.3, anchor.z + 0.3, `+$${m.earned}`, 'gold');
      const src = isMe ? S.meChar.root.position : (S.peers.get(m.by) ? S.peers.get(m.by).char.root.position : null);
      if (src) effects.spawnStick(src.x, 1.2, src.z, anchor.x, anchor.y, anchor.z, Math.min(4, 1 + Math.floor(m.cm2 / 4)));
      if (isMe) {
        S.me.balance = m.balance; S.me.carried = m.carried; S.me.stuck = m.stuck;
        bumpBalance(); audio.stick(); if (m.cm2 >= 4) audio.money();
      } else audio.stick();
      refreshHud();
      if (S.shopOpen) renderShop();
      break;
    }
    case 'tool': {
      if (S.you && m.id === S.you.id) {
        const prevTool = S.me.tool;
        S.me.tool = m.tool; S.me.tools = m.tools.slice(); S.me.balance = m.balance;
        if (S.meChar) S.meChar.setTool(m.tool);
        if (m.bought) {
          const t = SH.TOOL_BY_ID[m.bought];
          toast(`${t.name} 장착 완료!`); audio.buy();
          if (prevTool !== m.tool) popupAt(S.me.x, 2.15, S.me.z, t.name, '');
        } else if (prevTool !== m.tool) toast(`${SH.TOOL_BY_ID[m.tool].name} 장착`);
        refreshHud(); renderShop();
      }
      break;
    }
    case 'upgrade': {
      if (S.you && m.id === S.you.id) {
        S.me.upgrades = Object.assign({ bag: 0, speed: 0, move: 0 }, m.upgrades); S.me.balance = m.balance;
        S.me.cap = SH.bagCapacity(S.me.upgrades);
        const u = SH.UPGRADE_BY_ID[m.kind];
        if (u) { toast(`${u.name} Lv.${m.level} 강화 완료!`); audio.buy(); }
        refreshHud(); renderShop();
      }
      break;
    }
    case 'chat': {
      appendChat(m.name, m.colorIdx, m.text);
      if (!(S.you && m.id === S.you.id)) { chatPill(m.name, m.colorIdx, m.text); audio.chat(); }
      else chatPill(m.name, m.colorIdx, m.text);
      break;
    }
    case 'complete': {
      showComplete(m.stats); audio.complete();
      break;
    }
    case 'error': {
      if (m.code === 'room_full') {
        S.phase = 'entry'; $('entry-modal').classList.remove('hidden'); $('hud').classList.add('hidden'); $('action-wrap').classList.add('hidden');
        showEntryError(m.message); setEntryBusy(false);
        if (S.ws) { try { S.ws.onclose = null; S.ws.close(); } catch (_) {} }
      } else {
        toast(m.message || '알 수 없는 오류'); audio.denied(); setEntryBusy(false);
        if (m.code === 'join_failed') showEntryError(m.message);
      }
      break;
    }
    case 'pong': break;
    case 'sync': {
      S.room.peeledCount = m.peeledCount; S.room.stuckTotal = m.stuckTotal; S.me.carried = m.carried;
      if (m.peeled) world.setAllPeeled(m.peeled);
      world.setMapStuck(m.stuckTotal, true);
      refreshHud();
      break;
    }
  }
}

// ---------------- 입력 ----------------
function bindInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const k = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
      if (S.phase !== 'playing') return;
      e.preventDefault();
      if (k === 'Space') { if (!S.keys.has(k)) { S.keys.add(k); setActing(true); } return; }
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
  canvas.addEventListener('pointerdown', (e) => {
    if (S.phase !== 'playing') return;
    audio.ensure();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (pointers.size === 1) drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, t0: performance.now() };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: S.cam.dist };
      if (drag) drag.moved = 999;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      S.cam.dist = Math.max(4.5, Math.min(22, pinch.dist * (pinch.d / Math.max(10, d))));
      return;
    }
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 8) {
        S.cam.yaw -= dx * 0.0062;
        S.cam.pitch = Math.max(0.22, Math.min(1.22, S.cam.pitch + dy * 0.0045));
      }
    }
  });
  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      const wasClick = drag.moved <= 8 && (performance.now() - drag.t0) < 400;
      drag = null;
      if (wasClick && S.phase === 'playing') { audio.ensure(); S.actionUntil = performance.now() + 650; }
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); S.cam.dist = Math.max(4.5, Math.min(22, S.cam.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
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
    const m = Math.hypot(nx, ny); if (m < dead) { nx = 0; ny = 0; } else { const s = (m - dead) / (1 - dead) / m; nx *= s; ny *= s; }
    S.joy.x = nx; S.joy.y = ny;
  };
  joy.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    audio.ensure();
    joyId = e.pointerId; joy.classList.add('active');
    const rect = joy.getBoundingClientRect(); joyC = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    try { joy.setPointerCapture(e.pointerId); } catch (_) {}
    joyMove(e);
  });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) { e.preventDefault(); joyMove(e); } });
  const joyEnd = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; joy.classList.remove('active'); knob.style.transform = 'translate(0px, 0px)'; S.joy.x = 0; S.joy.y = 0;
  };
  joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd); joy.addEventListener('lostpointercapture', joyEnd);

  // 액션 버튼 (누르고 있으면 계속)
  const ab = $('action-btn');
  ab.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audio.ensure(); setActing(true); try { ab.setPointerCapture(e.pointerId); } catch (_) {} });
  const abEnd = (e) => { e.preventDefault(); setActing(false); };
  ab.addEventListener('pointerup', abEnd); ab.addEventListener('pointercancel', abEnd); ab.addEventListener('lostpointercapture', () => setActing(false));
  ab.addEventListener('contextmenu', (e) => e.preventDefault());
}

function setActing(on) {
  if (S.phase !== 'playing') { S.acting = false; return; }
  if (S.room.completed) on = false;
  S.acting = !!on;
  // 프레임을 기다리지 않고 즉시 서버에 전달(저프레임 기기에서도 반응이 즉각적이도록)
  if (S.acting !== S.sentAct) { S.sentAct = S.acting; wsSend({ t: 'act', on: S.acting }); }
}

// ---------------- 카메라 / 이동 ----------------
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
  if (S.phase !== 'playing' || !S.meChar) return;
  const me = S.me;
  const now = performance.now();
  const modalBlocking = !$('complete-modal').classList.contains('hidden');
  const isActing = modalBlocking ? false : (S.acting || now < S.actionUntil);
  const nearBoard = SH.isInStickZone(me.x, me.z);
  const mode = nearBoard ? 'stick' : 'peel';

  const inp = modalBlocking ? { x: 0, y: 0 } : readInput();
  const mag = Math.min(1, Math.hypot(inp.x, inp.y));
  let moving = false;
  if (mag > 0.05) {
    const cy = S.cam.yaw;
    let dx = inp.x * Math.cos(cy) - inp.y * Math.sin(cy);
    let dz = -inp.x * Math.sin(cy) - inp.y * Math.cos(cy);
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    let sp = SH.moveSpeed(me.upgrades) * mag;
    if (isActing && mode === 'peel') sp *= me.tool === 'peeler' ? 0.72 : me.tool === 'blower' ? 0.86 : 0.92;
    const np = SH.resolveMove(me.x + dx * sp * dt, me.z + dz * sp * dt);
    if (Math.hypot(np.x - me.x, np.z - me.z) > 0.002 * sp) moving = true;
    me.x = np.x; me.z = np.z;
    const targetYaw = Math.atan2(dx, dz);
    me.yaw = angleLerp(me.yaw, targetYaw, Math.min(1, dt * 12));
  }
  if (isActing) {
    if (mode === 'stick') {
      const ty = Math.atan2(SH.BOARD.x - me.x, SH.BOARD.z - me.z);
      me.yaw = angleLerp(me.yaw, ty, Math.min(1, dt * 8));
    } else if (!moving) {
      // 제자리 벗기기: 카메라 정면 방향? 그대로 두되 살짝 앞으로 기울임
    }
  }
  const anim = isActing ? mode : (moving ? 'walk' : 'idle');
  // 서버로 이동 전송 (20Hz)
  if (now - S.sentMoveAt > 50 && (moving || isActing || anim !== S.lastAnim)) {
    S.sentMoveAt = now; S.lastAnim = anim;
    wsSend({ t: 'move', x: Math.round(me.x * 1000) / 1000, z: Math.round(me.z * 1000) / 1000, yaw: Math.round(me.yaw * 1000) / 1000, anim });
  }
  // 행동 on/off 전송
  if (isActing !== S.sentAct) { S.sentAct = isActing; wsSend({ t: 'act', on: isActing }); }

  // 캐릭터 갱신
  S.meChar.root.position.set(me.x, 0, me.z);
  S.meChar.root.rotation.y = me.yaw;
  S.meChar.update(dt, { moving, speedRatio: SH.moveSpeed(me.upgrades) / SH.BASE_MOVE_SPEED, acting: isActing, mode, tool: me.tool, carried: me.carried, cap: me.cap });

  refreshActionButton(nearBoard, isActing);
  return { isActing, nearBoard, mode };
}

function updatePeers(dt) {
  const now = performance.now();
  for (const peer of S.peers.values()) {
    if (!peer.char) continue;
    const k = Math.min(1, dt * 11);
    const px = peer.x, pz = peer.z;
    peer.x += (peer.tx - peer.x) * k; peer.z += (peer.tz - peer.z) * k;
    const spd = Math.hypot(peer.x - px, peer.z - pz) / Math.max(dt, 0.0001);
    const moving = spd > 0.35;
    peer.yaw = angleLerp(peer.yaw, peer.tyaw, Math.min(1, dt * 11));
    const acting = now < peer.actUntil || peer.acting;
    peer.char.root.position.set(peer.x, 0, peer.z);
    peer.char.root.rotation.y = peer.yaw;
    const mode = (acting && SH.isInStickZone(peer.x, peer.z) && peer.carried > 0) ? 'stick' : 'peel';
    peer.char.update(dt, { moving, speedRatio: spd / SH.BASE_MOVE_SPEED, acting: acting && !S.room.completed, mode, tool: peer.tool, carried: peer.carried, cap: peer.cap || 40 });
  }
}

let nearBoardAmt = 0;
function updateCamera(dt) {
  const me = S.me;
  S.cam.curDist += (S.cam.dist - S.cam.curDist) * Math.min(1, dt * 8);
  const k = Math.min(1, dt * 6.5);
  S.cam.tgt.x += (me.x - S.cam.tgt.x) * k;
  S.cam.tgt.y += (1.05 - S.cam.tgt.y) * k;
  S.cam.tgt.z += (me.z - S.cam.tgt.z) * k;
  const d = S.cam.curDist, yaw = S.cam.yaw, pitch = S.cam.pitch;
  const cx = S.cam.tgt.x + Math.sin(yaw) * Math.cos(pitch) * d;
  const cz = S.cam.tgt.z + Math.cos(yaw) * Math.cos(pitch) * d;
  const cy = Math.max(0.55, S.cam.tgt.y + Math.sin(pitch) * d);
  camera.position.set(cx, cy, cz);
  camera.lookAt(S.cam.tgt.x, S.cam.tgt.y + 0.25, S.cam.tgt.z);
}

function updateLabels() {
  if (!camera) return;
  for (const peer of S.peers.values()) {
    const el = peer.labelEl; if (!el) continue;
    if (!peer.char) { el.style.display = 'none'; continue; }
    const p = projectToScreen(peer.x, 2.12, peer.z);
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
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - clock.last) / 1000));
  clock.last = now; clock.elapsed += dt;
  if (!renderer) return;
  let local = null;
  if (S.phase === 'playing') local = updateLocal(dt);
  updatePeers(dt);
  updateCamera(dt);
  const nearTarget = (local && local.nearBoard) ? 1 : 0;
  nearBoardAmt += (nearTarget - nearBoardAmt) * Math.min(1, dt * 8);
  if (world) world.update(dt, clock.elapsed, { nearBoard: nearBoardAmt });
  if (effects) effects.update(dt);
  updateLabels();
  renderer.render(scene, camera);
}

// ---------------- 입장 모달 ----------------
function showEntryError(msg) { $('entry-error').textContent = msg || ''; }
function setEntryBusy(busy, text) {
  const btn = $('join-btn'); const nb = $('new-room-btn');
  btn.disabled = !!busy; nb.disabled = !!busy;
  btn.textContent = busy ? (text || '연결 중…') : '잔디밭 입장';
}

function initEntry() {
  let savedName = localStorage.getItem('peel:name') || '';
  const qs = new URLSearchParams(location.search);
  const qRoom = SH.sanitizeRoomCode(qs.get('room') || '');
  $('name-input').value = savedName || '';
  $('room-input').value = qRoom || '';
  $('room-input').placeholder = '공개 잔디밭';

  const doJoin = () => {
    audio.ensure();
    const name = SH.sanitizeName($('name-input').value) || '정원사';
    const room = SH.sanitizeRoomCode($('room-input').value);
    localStorage.setItem('peel:name', name);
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
    wsSend({ t: 'chat', text: v });
    $('chat-input').value = '';
  });
  $('tool-list').addEventListener('click', (e) => {
    const buy = e.target.closest('[data-buy]'); const eq = e.target.closest('[data-equip]');
    if (buy) {
      audio.ensure();
      if (buy.disabled) return;
      wsSend({ t: 'buyTool', tool: buy.dataset.buy });
    } else if (eq) {
      audio.ensure(); wsSend({ t: 'equip', tool: eq.dataset.equip });
    }
  });
  $('upgrade-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-upgrade]');
    if (b && !b.disabled) { audio.ensure(); wsSend({ t: 'buyUpgrade', kind: b.dataset.upgrade }); }
  });
  $('close-complete-btn').addEventListener('click', hideComplete);
  $('new-yard-btn').addEventListener('click', async () => {
    const btn = $('new-yard-btn'); btn.disabled = true; btn.textContent = '새 잔디밭을 준비하는 중…';
    try {
      const r = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: S.you ? S.you.name : '정원사' }) });
      const d = await r.json();
      if (!d.ok) throw new Error('failed');
      location.href = `/?room=${d.code}`;
    } catch (e) { btn.disabled = false; btn.textContent = '새 잔디밭 시작'; toast('새 잔디밭을 만들지 못했어요'); }
  });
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
    phase: S.phase, ready: !!window.__PEEL_READY__, you: S.you, me: { ...S.me, upgrades: { ...S.me.upgrades } },
    room: { ...S.room }, peers: [...S.peers.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, tool: p.tool, colorIdx: p.colorIdx })),
    cam: { yaw: S.cam.yaw, pitch: S.cam.pitch, dist: S.cam.dist }, acting: S.acting,
    dirtMask: world && world.mapCanvas ? world.mapStuck : -1,
    maskAlive: world ? world.maskAliveCount() : -1,
  }),
  api: {
    teleport: (x, z) => { S.me.x = x; S.me.z = z; S.cam.tgt.set(x, 1.05, z); if (S.meChar) S.meChar.root.position.set(x, 0, z); wsSend({ t: 'move', x, z, yaw: S.me.yaw, anim: 'idle' }); },
    setCam: (yaw, pitch, dist) => { if (yaw != null) S.cam.yaw = yaw; if (pitch != null) S.cam.pitch = pitch; if (dist != null) { S.cam.dist = dist; S.cam.curDist = dist; } },
    setActing: (on) => setActing(on),
    lookAt: (x, z) => { S.cam.tgt.set(x, 1.0, z); },
    screenPos: (x, y, z) => projectToScreen(x, y, z),
    screenPosCell: (idx) => { const c = SH.cellCenter(idx); return projectToScreen(c.x, 0.1, c.z); },
    rawSend: (o) => wsSend(o),
    forceLoseRestore: () => { const gl = renderer.getContext(); const ext = gl.getExtension('WEBGL_lose_context'); ext.loseContext(); setTimeout(() => ext.restoreContext(), 600); },
  },
  THREE, SH,
};

boot();
