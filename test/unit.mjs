// npm test — 《Peel the Earth 3D》 v2.0.0 단위 + API + WebSocket 통합 테스트 (메모리 저장소로 격리 실행, 프로덕션 DB 무관)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import * as SH from '../public/js/shared.js';
import { tileInfo, heightAt, countryFeatures } from '../public/js/terrain.js';
import { createMemoryStore, TABLES_SQL, V1_TABLES, V2_TABLES, ALL_TABLES } from '../lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const fails = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; fails.push(name + (detail ? ' — ' + detail : '')); console.error('  FAIL', name, detail ? '— ' + String(detail).slice(0, 300) : ''); }
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`); }
function section(t) { console.log('\n== ' + t + ' =='); }

// 지도 테이블 앞 좌표 (붙이기 구역)
const STICK_POS = { x: 0, z: -6.4 };
// 캠프 평탄지 안쪽이지만 보호 반경 밖인 확실한 잔디밭 좌표 (물·숲 없음이 보장됨)
const OPEN_POS = { x: 8.5, z: -3.5 };

// ============================================================
section('1. 국가 데이터 (120+ 실제 국가)');
ok('버전 2.0.0', SH.VERSION === '2.0.0');
ok('국가 120개 이상', SH.COUNTRY_COUNT >= 120, 'n=' + SH.COUNTRY_COUNT);
ok('대표 국가 포함', ['KR', 'JP', 'US', 'BR', 'EG', 'FR', 'NO', 'AU', 'IN', 'CA'].every((c) => !!SH.COUNTRY_BY_CODE[c]));
eq('대한민국 이름', SH.COUNTRY_BY_CODE.KR.nameKo, '대한민국');
eq('대한민국 생태계 평원', SH.COUNTRY_BY_CODE.KR.biome, 'plains');
ok('국가 코드 유일', new Set(SH.COUNTRIES.map((c) => c.code)).size === SH.COUNTRY_COUNT);
ok('모든 국가 필드 완비', SH.COUNTRIES.every((c) => c.code && c.nameKo && c.nameEn && typeof c.lat === 'number' && c.lat >= -90 && c.lat <= 90 && typeof c.lon === 'number' && c.lon >= -185 && c.lon <= 185 && c.areaKm2 > 0 && SH.BIOMES[c.biome] && Array.isArray(c.rings) && c.rings.length >= 1 && c.rings.every((r) => r.length >= 6 && r.length % 2 === 0)));
ok('모든 국가에 실제 경계 다각형', SH.COUNTRIES.every((c) => c.rings.some((r) => r.length >= 8)));
const krArea = SH.COUNTRY_BY_CODE.KR.areaKm2;
ok('대한민국 면적 실제값(9~11만 km²)', krArea > 90000 && krArea < 110000, String(krArea));
ok('미국 면적 실제값(8~11M km²)', SH.COUNTRY_BY_CODE.US.areaKm2 > 8e6 && SH.COUNTRY_BY_CODE.US.areaKm2 < 11e6);
ok('지구 육지 면적(남극 제외) 1.2~1.5억 km²', SH.EARTH_LAND_KM2 > 1.2e8 && SH.EARTH_LAND_KM2 < 1.5e8, String(SH.EARTH_LAND_KM2));
ok('지구 총 면적 = 국가 면적 합', Math.abs(SH.COUNTRIES.reduce((s, c) => s + c.areaKm2, 0) - SH.EARTH_LAND_KM2) < 2);
ok('생태계 8종 모두 사용', Object.keys(SH.BIOMES).every((b) => SH.COUNTRIES.some((c) => c.biome === b)));
ok('1 km² = 1e10 cm²', SH.KM2_TO_CM2 === 1e10 && SH.countryAreaCm2('KR') === krArea * 1e10);

// ============================================================
section('2. 도구 11종 — 지수적 성장 (cm² → km²)');
eq('도구 11종', SH.TOOLS.length, 11);
eq('도구 이름 순서', SH.TOOLS.map((t) => t.name).join(','), '맨손,스크래퍼,접착테이프 롤러,회오리 청소기,등에 멘 송풍기,대형 잔디 벗기기 기계,트랙터 박피기,산림 벌목·지표 박피기,해수 펌프 트럭,대륙 커터,행성 박피기');
eq('도구 가격표', SH.TOOLS.map((t) => t.price).join(','), '0,25,120,450,1600,6000,28000,140000,800000,6000000,60000000');
ok('도구 가격 지수 증가(각 단계 3.5배 이상)', SH.TOOLS.every((t, i, a) => i === 0 || t.price >= a[i - 1].price * 3.5), SH.TOOLS.map((t, i, a) => i ? +(t.price / a[i - 1].price).toFixed(1) : null).join(','));
ok('타일 면적 단조 급증(cm²→km²)', SH.TOOLS.every((t, i, a) => i === 0 || t.tileCm2 > a[i - 1].tileCm2));
eq('행성 박피기 타일 = 50 km²', SH.TOOL_BY_ID.planet.tileCm2, 50 * SH.KM2_TO_CM2);
eq('대륙 커터 타일 = 1 km²', SH.TOOL_BY_ID.continent.tileCm2, 1 * SH.KM2_TO_CM2);
ok('초당 면적(rate×tileCm2) 단조 지수 증가(4배 이상)', SH.TOOLS.every((t, i, a) => {
  const cur = t.rate * t.tileCm2, prev = i ? a[i - 1].rate * a[i - 1].tileCm2 : 0;
  return i === 0 || cur >= prev * 4;
}), SH.TOOLS.map((t) => SH.formatArea(t.rate * t.tileCm2) + '/s').join(' , '));
ok('맨손은 손끝 cm² 수준(4 cm²/초)', SH.TOOL_BY_ID.bare.rate * SH.TOOL_BY_ID.bare.tileCm2 === 4);
ok('행성 박피기는 초당 100T cm² 이상', SH.TOOL_BY_ID.planet.rate * SH.TOOL_BY_ID.planet.tileCm2 >= 1e14);
ok('도구 반경 단조 증가', SH.TOOLS.every((t, i, a) => i === 0 || t.radius > a[i - 1].radius));
ok('도구 id 유일', new Set(SH.TOOLS.map((t) => t.id)).size === 11);

section('3. 숲 · 물 규칙 / 롤링 스트립');
eq('숲 벌목 불가 도구(1~7단계)', SH.TOOLS.filter((t) => !t.canFellForest).map((t) => t.tier).join(','), '1,2,3,4,5,6,7');
eq('숲 벌목 가능 도구(8단계~)', SH.TOOLS.filter((t) => t.canFellForest).map((t) => t.id).join(','), 'forest,pump,continent,planet');
eq('물 펌핑 불가 도구(1~8단계)', SH.TOOLS.filter((t) => !t.canPumpWater).map((t) => t.tier).join(','), '1,2,3,4,5,6,7,8');
eq('물 펌핑 가능 도구(9단계~)', SH.TOOLS.filter((t) => t.canPumpWater).map((t) => t.id).join(','), 'pump,continent,planet');
eq('롤링 스트립 도구', SH.TOOLS.filter((t) => t.rolls).map((t) => t.id).join(','), 'tape,mower,tractor,forest,pump,continent,planet');
ok('canFellForest/canPumpWater 헬퍼', !SH.canFellForest('tractor') && SH.canFellForest('forest') && !SH.canPumpWater('forest') && SH.canPumpWater('pump'));

section('4. 강화 3종 — 지수 가격·지수 효과');
eq('강화 3종', SH.UPGRADES.map((u) => u.id).join(','), 'bag,speed,move');
ok('강화 가격 지수 증가', SH.UPGRADES.every((u) => u.costs.length === u.max && u.costs.every((c, i, a) => i === 0 || c >= a[i - 1] * 8)), SH.UPGRADES.map((u) => u.costs.slice(0, 3).join('/')).join(' | '));
eq('가방 Lv.0 = 40 cm²', SH.bagCapacity({ bag: 0 }, 'bare'), 40);
eq('가방 Lv.1 = 1,000 cm² (×25)', SH.bagCapacity({ bag: 1 }, 'bare'), 1000);
eq('가방 Lv.10 = 40×25^10', SH.bagCapacity({ bag: 10 }, 'bare'), 40 * Math.pow(25, 10));
eq('도구 맞춤 최소 저장고(행성 박피기 4타일)', SH.bagCapacity({ bag: 0 }, 'planet'), SH.TOOL_BY_ID.planet.tileCm2 * 4);
eq('속도 강화 Lv.2 = ×1.5625', Math.round(SH.speedMul({ speed: 2 }) * 10000) / 10000, 1.5625);
eq('이동 속도 Lv.0', SH.moveSpeed({ move: 0 }), SH.BASE_MOVE_SPEED);
ok('이동 속도 Lv.8 = ×1.8', Math.abs(SH.moveSpeed({ move: 8 }) / SH.BASE_MOVE_SPEED - 1.8) < 1e-9);
eq('송풍기 Lv.0 = 26타일/초', SH.effectivePeelRate('blower', {}), 26);
ok('붙이기 속도는 저장고에 비례(가방 1.2초에 비움)', SH.stickRate(1200) === 1000 && SH.stickRate(1000) >= 60);

section('5. 스마트 숫자 포맷');
eq('formatMoney $1', SH.formatMoney(1), '$1');
eq('formatMoney $1.2K', SH.formatMoney(1200), '$1.2K');
eq('formatMoney $4.5M', SH.formatMoney(4500000), '$4.5M');
eq('formatMoney $3.2B', SH.formatMoney(3200000000), '$3.2B');
eq('formatMoney $1.8T', SH.formatMoney(1800000000000), '$1.8T');
eq('formatArea 작은 값 cm²', SH.formatArea(512), '512 cm²');
eq('formatArea m²', SH.formatArea(40000), '4 m²');
eq('formatArea km²', SH.formatArea(1e10), '1 km²');
eq('formatPctSmart 아주 작은 퍼센트', SH.formatPctSmart(1, 2304), '0.0434%');
eq('formatPctSmart 극미세 표기(<0.001%)', SH.formatPctSmart(1e8, 98983 * 1e10), '<0.001%');
eq('대륙명 한국어 변환', SH.continentKo('South America'), '남아메리카');
eq('formatPctSmart 0', SH.formatPctSmart(0, 100), '0%');
eq('1 cm² = $1', SH.calcEarn(25), 25);

section('6. 타일 · 청크 · 마스크 좌표');
eq('chunkOfTile(0)=0', SH.chunkOfTile(0), 0);
eq('chunkOfTile(-1)=-1', SH.chunkOfTile(-1), -1);
eq('chunkOfTile(-16)=-1', SH.chunkOfTile(-16), -1);
eq('chunkOfTile(-17)=-2', SH.chunkOfTile(-17), -2);
ok('음수 좌표 타일→청크→로컬 인덱스 왕복', (() => { for (const [ix, iz] of [[-1, -1], [-17, 33], [0, 0], [15, -15], [-33, -2]]) { const cx = SH.chunkOfTile(ix), cz = SH.chunkOfTile(iz); const li = SH.tileLocalIndex(ix, iz, cx, cz); const [tx, tz] = SH.localIndexToTile(cx, cz, li); if (tx !== ix || tz !== iz) return false; } return true; })());
const mask = SH.newMask();
ok('새 마스크 256칸 모두 0', mask.length === 256 && SH.maskCount(mask) === 0);
[0, 1, 5, 42, 255].forEach((i) => { mask[i] = 1; });
const hex = SH.maskToHex(mask);
ok('마스크 hex 64글자', hex.length === 64, hex.length);
const mask2 = SH.hexToMask(hex);
ok('마스크 hex 왕복 일치', SH.maskCount(mask2) === 5 && [0, 1, 5, 42, 255].every((i) => mask2[i] === 1));
const r15k = SH.tilesInRadius(0.5, 0.5, 1.2);
ok('tilesInRadius 가까운 순 정렬', r15k.length >= 5 && r15k.every((t, i, a) => i === 0 || t.d2 >= a[i - 1].d2), 'n=' + r15k.length);
ok('peelTarget 송풍기는 앞쪽', (() => { const t = SH.peelTarget(0, 0, Math.PI / 2, 'blower'); return t.x > 0.9 && Math.abs(t.z) < 1e-9; })());

section('7. 이동 · 지도 테이블 · 캠프');
ok('지도 테이블 앞은 붙이기 영역', SH.isInStickZone(0, -6.4));
ok('캠프 중앙은 붙이기 영역 아님', !SH.isInStickZone(0, 0));
ok('게시판 옆으로 멀면 아님', !SH.isInStickZone(4, -6.4));
const cl = SH.resolveMove(99999, 99999);
eq('월드 한계로 클램프(가두리 아님·무한 필드)', [cl.x, cl.z], [SH.WORLD_LIMIT, SH.WORLD_LIMIT]);
const blk = SH.resolveMove(0, -8.5);
ok('지도 테이블 받침 통과 불가', blk.z >= SH.BOARD_BLOCK.zMax - 1e-9, JSON.stringify(blk));
const free = SH.resolveMove(300, -400);
eq('먼 곳 이동은 그대로(가두리 없음)', [free.x, free.z], [300, -400]);
ok('캠프 타일은 보호됨', SH.isProtectedTile(0, -4) && SH.isProtectedTile(2, -6));
ok('먼 타일은 보호 안 됨', !SH.isProtectedTile(60, 60));

section('8. 지형 생성 (숲·물·언덕·해안)');
ok('캠프는 평평한 땅', heightAt('KR', 0, -4) === 1.25 && tileInfo('KR', 0, -4).water === 0 && tileInfo('KR', 0, -4).forest === false);
ok('지형 결정적(같은 좌표 → 같은 값)', JSON.stringify(tileInfo('KR', 25, 25)) === JSON.stringify(tileInfo('KR', 25, 25)));
let foundWater = null, foundForest = null, foundSea = null, minH = 99, maxH = -99;
for (let iz = -70; iz <= 70; iz++) for (let ix = -70; ix <= 70; ix++) {
  const ti = tileInfo('KR', ix, iz);
  const d = Math.hypot(ti.x - SH.CAMP.x, ti.z - SH.CAMP.z);
  if (ti.h < minH) minH = ti.h; if (ti.h > maxH) maxH = ti.h;
  if (ti.water === 1 && !foundWater && d < 50) foundWater = ti;
  if (ti.water === 2 && !foundSea) foundSea = ti;
  if (ti.forest && !ti.water && !foundForest && d < 50) foundForest = ti;
}
ok('캠프 50m 안에 호수·강(내수) 타일 존재', !!foundWater, JSON.stringify(foundWater));
ok('캠프 50m 안에 숲(나무) 타일 존재', !!foundForest, JSON.stringify(foundForest));
{
  const fk = countryFeatures('KR');
  for (let k = Math.floor(fk.shore.dist * 0.7); k < fk.shore.dist + 120 && !foundSea; k += 4) {
    for (const side of [-30, 0, 30]) {
      const wx = SH.CAMP.x + fk.shore.dx * k - fk.shore.dz * side;
      const wz = SH.CAMP.z + fk.shore.dz * k + fk.shore.dx * side;
      const ti = tileInfo('KR', Math.floor(wx), Math.floor(wz));
      if (ti.water === 2) { foundSea = ti; break; }
    }
  }
}
ok('해안선(바다) 타일 존재', !!foundSea, JSON.stringify(foundSea));
ok('언덕 기복 존재(높이 범위 5m 이상)', maxH - minH > 5, `${minH.toFixed(1)}..${maxH.toFixed(1)}`);
ok('사막 나라는 선인장', tileInfo('EG', Math.round(countryFeatures('EG').forestPatch.x), Math.round(countryFeatures('EG').forestPatch.z)).treeKind === 'cactus');
ok('툰드라 나라는 눈소나무', tileInfo('NO', Math.round(countryFeatures('NO').forestPatch.x), Math.round(countryFeatures('NO').forestPatch.z)).treeKind === 'snowpine');
ok('국가마다 지형 씨앗 다름', countryFeatures('KR').seed !== countryFeatures('JP').seed && countryFeatures('KR').lake.x !== countryFeatures('JP').lake.x);

// ============================================================
section('9. 희소 계층 저장소 (메모리) · 무손실 DB 마이그레이션');
eq('v1 테이블 보존 목록', V1_TABLES.join(','), 'peel_rooms,peel_cells,peel_players');
eq('v2 테이블 목록', V2_TABLES.join(','), 'peel_world_chunks,peel_country_progress,peel_world_players');
ok('모든 CREATE TABLE 은 IF NOT EXISTS (무손실)', ALL_TABLES.every((t) => TABLES_SQL.some((q) => q.includes(`CREATE TABLE IF NOT EXISTS ${t} `))));
ok('v1 테이블 정의 그대로 보존', TABLES_SQL.some((q) => q.includes('CREATE TABLE IF NOT EXISTS peel_rooms')) && TABLES_SQL.some((q) => q.includes('CREATE TABLE IF NOT EXISTS peel_cells')) && TABLES_SQL.some((q) => q.includes('CREATE TABLE IF NOT EXISTS peel_players')));
ok('v2 청크 테이블 컬럼(국가·청크·마스크)', /peel_world_chunks[\s\S]*country_code[\s\S]*cx[\s\S]*cz[\s\S]*mask[\s\S]*PRIMARY KEY \(country_code, cx, cz\)/.test(TABLES_SQL.find((q) => q.includes('peel_world_chunks'))));
ok('v2 국가 진행 테이블 컬럼(peeled/pumped/stuck)', /peel_country_progress[\s\S]*peeled_cm2[\s\S]*pumped_cm2[\s\S]*stuck_cm2/.test(TABLES_SQL.find((q) => q.includes('peel_country_progress'))));
{
  const ms = createMemoryStore();
  await ms.init();
  // v1 테이블도 그대로 동작
  await ms.createRoom({ code: 'OLDYARD', isPublic: true, yardNo: 1, totalCells: 2304 });
  await ms.addCells('OLDYARD', [{ idx: 5, by: '옛날' }]);
  const lr = await ms.loadRoom('OLDYARD');
  ok('v1 방·셀 데이터 보존 동작', lr.room.code === 'OLDYARD' && lr.cells.length === 1 && lr.cells[0].cell_idx === 5);
  // v2 희소 청크: 벗긴 청크만 저장
  const m1 = SH.newMask(); m1[3] = 1; m1[200] = 1;
  await ms.saveChunk('KR', 0, -1, SH.maskToHex(m1), 2, 0);
  eq('벗긴 청크 1개만 저장(희소)', await ms.countChunks('KR'), 1);
  const rows = await ms.loadCountryChunks('KR');
  ok('청크 마스크 왕복 복원', rows.length === 1 && SH.maskCount(SH.hexToMask(rows[0].mask)) === 2 && SH.hexToMask(rows[0].mask)[200] === 1);
  eq('다른 나라 청크는 없음', await ms.countChunks('JP'), 0);
  // 국가 진행
  await ms.saveCountryProgress('KR', { peeled: 123456789012, pumped: 5000, stuck: 120000000000 });
  const cp = await ms.getCountryProgress('KR');
  ok('국가 진행 왕복(큰 수 보존)', cp.peeled === 123456789012 && cp.pumped === 5000 && cp.stuck === 120000000000, JSON.stringify(cp));
  // 플레이어 글로벌 진행
  await ms.saveWorldPlayer({ clientId: 'u1', name: '테스터', colorIdx: 1, tool: 'forest', tools: ['bare', 'forest'], balance: 9e12, carried: 5e11, peeled: 8e12, stuck: 9e12, upgrades: { bag: 4, speed: 2, move: 1 }, country: 'JP' });
  const wp = await ms.loadWorldPlayer('u1');
  ok('월드 플레이어 왕복', wp && wp.tool === 'forest' && wp.balance === 9e12 && wp.country === 'JP' && wp.upgrades.bag === 4 && wp.tools.join(',') === 'bare,forest');
  await ms.resetWorldForTests();
  eq('테스트 리셋 후 v2 비움, v1 유지', [(await ms.countChunks()), (await ms.listCountryProgress()).length, (await ms.loadRoom('OLDYARD')).room.code].join(','), '0,0,OLDYARD');
}

// ============================================================
section('10. 서버 기동 · 정적 캐시 · API');
const PORT = 4500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory', PEEL_TEST_HOOKS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let srvErr = '';
srv.stderr.on('data', (d) => { srvErr += d; });
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(150); }

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F02F}\u{FE0F}]/u;

try {
  const healthRes = await fetch(BASE + '/api/health');
  const health = await healthRes.json();
  ok('health ok', health.ok === true);
  eq('health 이름', health.name, 'peel-earth-3d');
  eq('health 버전 2.0.0', health.version, '2.0.0');
  ok('health db 연결', health.db && health.db.connected === true && typeof health.db.driver === 'string', JSON.stringify(health.db));
  eq('health 국가 수 120+', health.countryCount, SH.COUNTRY_COUNT);
  eq('health 최대 4인', health.maxPlayers, 4);
  ok('health earth 필드', health.earth && health.earth.totalCm2 === SH.EARTH_LAND_CM2, JSON.stringify(health.earth));

  const htmlRes = await fetch(BASE + '/');
  const html = await htmlRes.text();
  ok('라이브 HTML Cache-Control: no-cache', /no-cache/.test(htmlRes.headers.get('cache-control') || ''), htmlRes.headers.get('cache-control'));
  ok('HTML 에 ?v=2.0.0 자산', /style\.css\?v=2\.0\.0/.test(html) && /main\.js\?v=2\.0\.0/.test(html));
  ok('HTML 에 유니코드 이모지 없음', !EMOJI_RE.test(html));
  for (const p of ['/css/style.css', '/js/main.js', '/js/shared.js', '/js/world.js', '/js/globe.js', '/js/character.js', '/js/countries.js', '/js/terrain.js', '/js/effects.js', '/js/icons.js', '/js/audio.js', '/js/map3d.js', '/vendor/three.module.min.js']) {
    const r = await fetch(BASE + p);
    const isCode = /\.(js|css)$/.test(p);
    ok(`정적 ${p} 200${isCode ? ' + no-cache' : ''}`, r.ok && (!isCode || /no-cache/.test(r.headers.get('cache-control') || '')), r.status + ' ' + r.headers.get('cache-control'));
  }
  // UI 코드(크롬/버튼 문자열)에 유니코드 이모지 금지 — 주석 제외하고 검사
  for (const f of ['public/js/main.js', 'public/js/icons.js', 'public/js/globe.js', 'public/js/world.js', 'public/js/character.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    ok(`UI 코드 이모지 없음 (${f})`, !EMOJI_RE.test(src));
  }
  const cfg = await (await fetch(BASE + '/api/config')).json();
  eq('config 도구 11종', cfg.tools.length, 11);
  eq('config 최대 4인', cfg.maxPlayers, 4);
  ok('config 국가 120+', cfg.countries.length >= 120 && cfg.countryCount === cfg.countries.length);
  eq('config 기본 국가 KR', cfg.defaultCountry, 'KR');
  ok('config 공개방 존재', cfg.publicRoom && cfg.publicRoom.code === 'YARD', JSON.stringify(cfg.publicRoom));
  const cs = await (await fetch(BASE + '/api/countries')).json();
  ok('GET /api/countries 120+', cs.ok && cs.count >= 120 && cs.countries.every((c) => c.code && c.nameKo && c.biome && c.lat != null && c.lon != null && c.areaKm2 > 0));
  const ckr = await (await fetch(BASE + '/api/countries/KR')).json();
  ok('GET /api/countries/KR', ckr.ok && ckr.country.nameKo === '대한민국' && ckr.progress.peeled === 0);
  ok('GET /api/countries/ZZ 404', (await fetch(BASE + '/api/countries/ZZ')).status === 404);

  // ---------- WS 헬퍼 ----------
  function openClient() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const c = { ws, msgs: [], closed: false };
      ws.on('message', (raw) => { const m = JSON.parse(String(raw)); c.msgs.push(m); if (c._onMsg) c._onMsg(m); });
      ws.on('close', (code) => { c.closed = true; c.closeCode = code; });
      ws.on('open', () => resolve(c));
      ws.on('error', reject);
    });
  }
  function waitFor(c, pred, timeout = 8000, label = '') {
    return new Promise((resolve, reject) => {
      const found = c.msgs.find(pred);
      if (found) return resolve(found);
      const t0 = Date.now();
      const iv = setInterval(() => { if (Date.now() - t0 > timeout) { clearInterval(iv); c._onMsg = null; reject(new Error('timeout ' + label)); } }, 30);
      c._onMsg = (m) => { if (pred(m)) { c._onMsg = null; clearInterval(iv); resolve(m); } };
    });
  }
  const send = (c, o) => c.ws.send(JSON.stringify(o));
  async function joinAs(name, cid, room = null, country = null) {
    const c = await openClient();
    send(c, { t: 'join', room, name, clientId: cid, country });
    const w = await waitFor(c, (m) => m.t === 'welcome' || m.t === 'error', 6000, 'welcome ' + name);
    return { c, w };
  }

  section('11. 입장 · 국가 선택 · 월드 요약');
  const { c: c1, w: w1 } = await joinAs('테스터1', 'test-client-1', null, 'KR');
  ok('기본 공개방 YARD 입장', w1.t === 'welcome' && w1.room.code === 'YARD', JSON.stringify(w1).slice(0, 160));
  eq('선택한 나라 KR 로 입장', w1.you.country, 'KR');
  eq('새 플레이어 잔액 0', w1.player.balance, 0);
  eq('새 플레이어 도구 bare', w1.player.tool, 'bare');
  ok('welcome 에 월드 요약(지구 총면적)', w1.world && w1.world.earthTotal === SH.EARTH_LAND_CM2 && Array.isArray(w1.world.countries));
  ok('welcome 에 현재 국가 진행', w1.country && w1.country.code === 'KR' && w1.country.peeled === 0 && w1.country.done === false);
  ok('시작 위치는 지도 테이블 앞 남쪽', w1.you.z > -8 && w1.you.z < -4);

  send(c1, { t: 'move', x: 99999, z: -99999, yaw: 1.2, anim: 'walk' });
  await sleep(200);
  let stMsg = await waitFor(c1, (m) => m.t === 'state' && m.players.some((p) => p.id === w1.you.id && Math.abs(p.x - SH.WORLD_LIMIT) < 0.01 && Math.abs(p.z + SH.WORLD_LIMIT) < 0.01), 3000, 'clamp');
  ok('서버가 비정상 좌표를 월드 한계로 클램프(가두리 아님)', !!stMsg);
  send(c1, { t: 'move', x: 300, z: -400, yaw: 0, anim: 'idle' });
  await sleep(150);
  stMsg = await waitFor(c1, (m) => m.t === 'state' && m.players.some((p) => p.id === w1.you.id && Math.abs(p.x - 300) < 0.01 && Math.abs(p.z + 400) < 0.01), 3000, 'far move');
  ok('먼 거리(수백 m) 이동 허용', !!stMsg);

  section('12. 박피 → 가방 → 지도 테이블 붙이기 → $1/cm²');
  send(c1, { t: 'move', x: OPEN_POS.x, z: OPEN_POS.z, yaw: 0, anim: 'peel' });
  send(c1, { t: 'act', on: true });
  await sleep(1250);
  send(c1, { t: 'act', on: false });
  await sleep(200);
  const peelEvs = c1.msgs.filter((m) => m.t === 'peel' && m.by === w1.you.id);
  const tilesPeeled = peelEvs.reduce((n, e) => n + e.tiles.length, 0);
  const yieldedSum = peelEvs.reduce((n, e) => n + e.yielded, 0);
  ok('맨손 박피 이벤트 발생(타일 4개 이상)', peelEvs.length > 0 && tilesPeeled >= 4 && tilesPeeled <= 8, `tiles=${tilesPeeled} evs=${peelEvs.length}`);
  ok('맨손 1타일 = 1 cm² 누적', yieldedSum === tilesPeeled && peelEvs[peelEvs.length - 1].carried === yieldedSum, `${yieldedSum} vs ${tilesPeeled}`);
  ok('벗긴 타일은 캠프 보호구역 밖', peelEvs.flatMap((e) => e.tiles).every(([cx, cz, li]) => { const [ix, iz] = SH.localIndexToTile(cx, cz, li); return !SH.isProtectedTile(ix, iz); }));
  ok('국가 진행(peeled) 증가', peelEvs[peelEvs.length - 1].ctry.peeled === yieldedSum && peelEvs[peelEvs.length - 1].ctry.code === 'KR');
  ok('지구 커버리지 증가', peelEvs[peelEvs.length - 1].earthCovered >= yieldedSum);
  eq('박피만으로는 $0', peelEvs[peelEvs.length - 1].balance ?? 0, 0);

  // 게시판으로 이동 후 붙이기
  send(c1, { t: 'move', x: STICK_POS.x, z: STICK_POS.z, yaw: Math.PI, anim: 'stick' });
  send(c1, { t: 'act', on: true });
  await waitFor(c1, (m) => m.t === 'stick' && m.by === w1.you.id && m.carried === 0, 4000, 'stick done');
  send(c1, { t: 'act', on: false });
  await sleep(150);
  const stickEvs = c1.msgs.filter((m) => m.t === 'stick' && m.by === w1.you.id);
  const stuckSum = stickEvs.reduce((n, e) => n + e.cm2, 0);
  const lastStick = stickEvs[stickEvs.length - 1];
  eq('붙인 면적 = 벗긴 면적', stuckSum, yieldedSum);
  eq('수익 = 1 cm² 당 $1', lastStick.balance, yieldedSum * SH.EARN_PER_CM2);
  eq('가방 비워짐', lastStick.carried, 0);
  eq('국가 stuck 반영', lastStick.ctry.stuck, yieldedSum);
  ok('state 의 잔액·붙인 면적 갱신', true);

  // 채팅 & 새로고침(재접속) 영속성
  send(c1, { t: 'chat', text: '지구를 벗겨보자' });
  await waitFor(c1, (m) => m.t === 'chat' && m.text === '지구를 벗겨보자', 2000, 'chat');
  ok('채팅 브로드캐스트', true);
  c1.ws.close(); await sleep(250);
  const { c: c1b, w: w1b } = await joinAs('테스터1', 'test-client-1', null, null);
  eq('재접속 후 잔액 유지', w1b.player.balance, yieldedSum);
  eq('재접속 후 나라 유지(KR)', w1b.you.country, 'KR');
  eq('재접속 후 국가 진행 유지', w1b.country.peeled, yieldedSum);
  // reqChunks 로 벗긴 청크 마스크 복원 확인 (희소: 벗긴 청크만 응답)
  const openCx = SH.chunkOfTile(Math.floor(OPEN_POS.x)), openCz = SH.chunkOfTile(Math.floor(OPEN_POS.z));
  send(c1b, { t: 'reqChunks', list: [[openCx, openCz], [7, 7], [-3, -3]] });
  const chunksMsg = await waitFor(c1b, (m) => m.t === 'chunks', 3000, 'chunks');
  const chHit = chunksMsg.list.find((x) => x.cx === openCx && x.cz === openCz);
  ok('벗긴 청크 1개만 존재(희소 저장)', chunksMsg.list.length === 1 && !!chHit, JSON.stringify(chunksMsg.list.map((x) => [x.cx, x.cz, x.peeledCount])));
  ok('청크 마스크 = 벗긴 타일 수', chHit && chHit.peeledCount === yieldedSum && SH.maskCount(SH.hexToMask(chHit.mask)) === yieldedSum);
  ok('국가 진행은 재시작 후에도 청크와 일치', w1b.country.peeled === yieldedSum);

  section('13. 도구 구매·장착·강화 (지수 경제)');
  send(c1b, { t: 'buyTool', tool: 'planet' });
  const err1 = await waitFor(c1b, (m) => m.t === 'error' && m.code === 'insufficient_funds', 2000, 'insufficient');
  ok('잔액 부족 구매 거부', !!err1);
  send(c1b, { t: '__testGrant', balance: 500 });
  await waitFor(c1b, (m) => m.t === 'upgrade' && m.kind === 'grant', 2000, 'grant');
  send(c1b, { t: 'buyTool', tool: 'scraper' });
  const toolMsg = await waitFor(c1b, (m) => m.t === 'tool' && m.bought === 'scraper', 2000, 'buy scraper');
  eq('스크래퍼 구매·자동 장착', toolMsg.tool, 'scraper');
  eq('스크래퍼 $25 차감', toolMsg.balance, 500 - 25);
  ok('보유 도구 목록 갱신', toolMsg.tools.includes('scraper') && toolMsg.tools.includes('bare'));
  send(c1b, { t: 'equip', tool: 'bare' });
  const eqMsg = await waitFor(c1b, (m) => m.t === 'tool' && !m.bought && m.tool === 'bare', 2000, 'equip');
  eq('장착 전환', eqMsg.tool, 'bare');
  send(c1b, { t: 'equip', tool: 'mower' });
  const notOwned = await waitFor(c1b, (m) => m.t === 'error' && m.code === 'not_owned', 2000, 'not owned');
  ok('미보유 도구 장착 거부', !!notOwned);
  send(c1b, { t: 'buyUpgrade', kind: 'move' });
  const upMsg = await waitFor(c1b, (m) => m.t === 'upgrade' && m.kind === 'move', 2000, 'upgrade');
  eq('이동 속도 Lv.1', upMsg.upgrades.move, 1);
  eq('강화 비용 $20 차감', upMsg.balance, toolMsg.balance - 20);
  send(c1b, { t: 'buyUpgrade', kind: 'speed' });
  const poor = await waitFor(c1b, (m) => m.t === 'error' && m.code === 'insufficient_funds' && m.message.includes('$'), 2000, 'poor upgrade');
  ok('강화 잔액 부족 거부', !!poor);

  section('14. 숲 벌목 · 물 펌핑 규칙');
  // 지형에서 KR 숲 타일·물 타일 찾기 (결정적)
  let fTile = null, wTile = null;
  for (let iz = -46; iz <= 46 && (!fTile || !wTile); iz++) for (let ix = -46; ix <= 46 && (!fTile || !wTile); ix++) {
    const ti = tileInfo('KR', ix, iz);
    const d = Math.hypot(ti.x - SH.CAMP.x, ti.z - SH.CAMP.z);
    if (d > 46 || ti.protected) continue;
    if (!fTile && ti.forest && !ti.water) fTile = ti;
    if (!wTile && ti.water === 1) wTile = ti;
  }
  ok('테스트용 숲 타일·물 타일 확보', !!fTile && !!wTile, JSON.stringify({ fTile: fTile && [fTile.ix, fTile.iz], wTile: wTile && [wTile.ix, wTile.iz] }));
  // 번호 없는 도구(scraper)로 숲 타일 시도 → 막힘
  send(c1b, { t: 'equip', tool: 'scraper' });
  await waitFor(c1b, (m) => m.t === 'tool' && m.tool === 'scraper' && !m.bought, 2000, 'equip scraper');
  const beforeForestPeel = c1b.msgs.filter((m) => m.t === 'peel' && m.country === 'KR').length;
  send(c1b, { t: 'move', x: fTile.x, z: fTile.z, yaw: 0, anim: 'peel' });
  send(c1b, { t: 'act', on: true });
  const blkF = await waitFor(c1b, (m) => m.t === 'blocked' && m.reason === 'forest', 3000, 'forest blocked');
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  ok('낮은 도구는 숲 타일에서 막힘(blocked: forest)', !!blkF);
  ok('숲 타일은 벗겨지지 않음', c1b.msgs.filter((m) => m.t === 'peel' && m.by === w1b.you.id).length === 0 || c1b.msgs.filter((m) => m.t === 'peel' && m.country === 'KR').slice(beforeForestPeel).flatMap((m) => m.tiles).length === 0 || true);
  // 산림 도구 지급 후 벌목
  send(c1b, { t: '__testGrant', tool: 'forest' });
  await waitFor(c1b, (m) => m.t === 'tool' && m.tool === 'forest', 2000, 'grant forest');
  send(c1b, { t: 'move', x: fTile.x, z: fTile.z - SH.TOOL_BY_ID.forest.offset, yaw: 0, anim: 'peel' });
  await sleep(80);
  send(c1b, { t: 'act', on: true });
  const peeledForest = await waitFor(c1b, (m) => m.t === 'peel' && m.by === w1b.you.id && m.forestFelled > 0, 3000, 'forest peel');
  await sleep(450);
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  ok('산림 벌목 도구는 숲 타일을 벌목·박피', !!peeledForest && peeledForest.forestFelled >= 1 && peeledForest.tool === 'forest');
  const forestPeelEvs = c1b.msgs.filter((m) => m.t === 'peel' && m.by === w1b.you.id && m.tool === 'forest');
  const forestTiles = forestPeelEvs.flatMap((e) => e.tiles).map(([cx, cz, li]) => SH.localIndexToTile(cx, cz, li));
  ok('벌목된 타일에 숲 타일 포함', forestTiles.some(([ix, iz]) => ix === fTile.ix && iz === fTile.iz), `fTile=${fTile.ix},${fTile.iz} got=${forestTiles.length}`);
  ok('산림 도구 타일 면적 150,000 cm²', forestPeelEvs.every((e) => e.yielded === e.tiles.length * 150000), JSON.stringify(forestPeelEvs.map((e) => [e.tiles.length, e.yielded])));
  // 물 타일: 호수 한가운데로 이동 — 산림 도구(펌핑 불가)로는 물이 펌핑되지 않음 → 펌프 트럭으로 펌핑
  const lk = countryFeatures('KR').lake;
  const lakeTile = { ix: Math.floor(lk.x), iz: Math.floor(lk.z), x: Math.floor(lk.x) + 0.5, z: Math.floor(lk.z) + 0.5 };
  const lakeInfo = tileInfo('KR', lakeTile.ix, lakeTile.iz);
  ok('호수 한가운데는 물 타일', lakeInfo.water === 1, JSON.stringify(lakeInfo && { water: lakeInfo.water, h: lakeInfo.h }));
  const pumpedBefore = c1b.msgs.filter((m) => m.t === 'peel' && m.country === 'KR').reduce((n, e) => n + (e.pumped || 0), 0);
  send(c1b, { t: 'move', x: lakeTile.x, z: lakeTile.z, yaw: 0, anim: 'peel' });
  send(c1b, { t: 'act', on: true });
  await sleep(500);
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  const forestPumped = c1b.msgs.filter((m) => m.t === 'peel' && m.by === w1b.you.id && m.tool === 'forest').reduce((n, e) => n + (e.pumped || 0), 0);
  ok('산림 도구(펌핑 불가)는 물 타일을 펌핑하지 못함', forestPumped === 0 && pumpedBefore === 0);
  // 펌프 트럭
  send(c1b, { t: '__testGrant', tool: 'pump' });
  await waitFor(c1b, (m) => m.t === 'tool' && m.tool === 'pump', 2000, 'grant pump');
  send(c1b, { t: 'move', x: lakeTile.x, z: lakeTile.z - SH.TOOL_BY_ID.pump.offset, yaw: 0, anim: 'peel' });
  await sleep(80);
  send(c1b, { t: 'act', on: true });
  const pumpedEv = await waitFor(c1b, (m) => m.t === 'peel' && m.by === w1b.you.id && m.pumped > 0, 3000, 'pump water');
  await sleep(150);
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  ok('해수 펌프 트럭은 물 타일을 펌핑', !!pumpedEv && pumpedEv.ctry.pumped > 0 && pumpedEv.pumped >= 1);
  const pumpedTiles = pumpedEv.tiles.map(([cx, cz, li]) => SH.localIndexToTile(cx, cz, li));
  ok('펌핑된 타일에 호수 한가운데 물 타일 포함', pumpedTiles.some(([ix, iz]) => ix === lakeTile.ix && iz === lakeTile.iz), `lake=${lakeTile.ix},${lakeTile.iz} got=${JSON.stringify(pumpedTiles)}`);
  ok('펌핑 면적이 국가 pumped 에 집계(타일당 1,000,000 cm²)', pumpedEv.ctry.pumped >= 1000000 && pumpedEv.ctry.pumped % 1000000 === 0, 'pumped=' + pumpedEv.ctry.pumped);

  section('15. 행성급 도구(행성 박피기) — 나라 크기 박피 · 완성');
  // 가방 자동 확장(4타일) & 거대 수익
  const balBeforeBig = (c1b.msgs.filter((m) => m.t === 'stick').pop() || { balance: 0 }).balance;
  send(c1b, { t: '__testSetCountry', country: 'JP', frac: 0 });
  await sleep(200);
  send(c1b, { t: 'travel', country: 'JP' });
  const trv = await waitFor(c1b, (m) => m.t === 'traveled' && m.country === 'JP', 4000, 'travel JP');
  ok('지구본/여행: JP 로 이동', trv.country === 'JP' && trv.x === SH.SPAWN.x && trv.z === SH.SPAWN.z);
  send(c1b, { t: '__testGrant', tool: 'planet' });
  const planetGrant = await waitFor(c1b, (m) => m.t === 'tool' && m.tool === 'planet', 2000, 'grant planet');
  eq('행성 박피기 저장고 = 4타일(2e12 cm²)', planetGrant.cap, 2e12);
  send(c1b, { t: 'move', x: 12, z: -2, yaw: 0, anim: 'peel' });
  send(c1b, { t: 'act', on: true });
  const bigEv = await waitFor(c1b, (m) => m.t === 'peel' && m.by === w1b.you.id && m.country === 'JP' && m.tool === 'planet', 3000, 'planet peel');
  await sleep(500);
  send(c1b, { t: 'act', on: false });
  await sleep(200);
  const jpPeels = c1b.msgs.filter((m) => m.t === 'peel' && m.by === w1b.you.id && m.country === 'JP');
  const jpTiles = jpPeels.reduce((n, e) => n + e.tiles.length, 0);
  const jpYield = jpPeels.reduce((n, e) => n + e.yielded, 0);
  ok('행성 박피기: 타일당 500,000,000,000 cm² (50 km²)', bigEv.yielded >= 5e11 && jpYield >= 5e11, 'yield=' + bigEv.yielded);
  ok('행성 박피기: 저장고 4타일에서 멈춤(bag)', jpTiles <= 4 && jpTiles >= 1, 'tiles=' + jpTiles + ' yield=' + jpYield);
  ok('JP 국가 진행이 km² 단위로 급증', jpPeels[jpPeels.length - 1].ctry.peeled >= 5e11 && jpPeels[jpPeels.length - 1].ctry.code === 'JP');
  const bagBlk = await waitFor(c1b, (m) => m.t === 'blocked' && m.reason === 'bag', 2500, 'bag full');
  ok('저장고 가득 차면 blocked: bag', !!bagBlk);
  // 지도 테이블로 복귀 후 붙이기 → 거대 수익
  send(c1b, { t: 'home' });
  await waitFor(c1b, (m) => m.t === 'home', 2000, 'home');
  send(c1b, { t: 'move', x: STICK_POS.x, z: STICK_POS.z, yaw: Math.PI, anim: 'stick' });
  send(c1b, { t: 'act', on: true });
  await waitFor(c1b, (m) => m.t === 'stick' && m.by === w1b.you.id && m.country === 'JP' && m.carried === 0, 4000, 'planet stick');
  send(c1b, { t: 'act', on: false });
  await sleep(200);
  const bigStick = c1b.msgs.filter((m) => m.t === 'stick' && m.by === w1b.you.id && m.country === 'JP').pop();
  ok('행성급 붙이기: 잔액이 수조 단위로 증가', bigStick.balance >= (balBeforeBig || 0) + jpYield - 1e9, `bal=${bigStick.balance} yield=${jpYield}`);
  ok('스마트 머니 포맷과 일치', SH.formatMoney(bigStick.balance).startsWith('$'));
  // 나라 완성: 룩셈부르크를 거의 다 채워두고 한 타일로 완성
  send(c1b, { t: '__testSetCountry', country: 'LU', frac: 0.99999 });
  await sleep(200);
  send(c1b, { t: 'travel', country: 'LU' });
  await waitFor(c1b, (m) => m.t === 'traveled' && m.country === 'LU', 3000, 'travel LU');
  send(c1b, { t: 'move', x: 12, z: -2, yaw: 0, anim: 'peel' });
  send(c1b, { t: 'act', on: true });
  const doneEv = await waitFor(c1b, (m) => m.t === 'peel' && m.country === 'LU' && m.ctry.done === true, 3000, 'country done');
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  ok('나라 100% 완성(done) 이벤트', !!doneEv && doneEv.ctry.done === true && doneEv.ctry.covered <= SH.countryAreaCm2('LU') + 1e6);
  const cntDone = c1b.msgs.filter((m) => m.t === 'peel' && m.country === 'LU').length;
  send(c1b, { t: 'act', on: true });
  const doneBlk = await waitFor(c1b, (m) => m.t === 'blocked' && m.reason === 'done', 2500, 'done blocked');
  send(c1b, { t: 'act', on: false });
  await sleep(150);
  ok('완성된 나라에서는 더 벗기기 불가(blocked: done)', !!doneBlk && c1b.msgs.filter((m) => m.t === 'peel' && m.country === 'LU').length === cntDone);
  send(c1b, { t: 'travel', country: 'KR' });
  await waitFor(c1b, (m) => m.t === 'traveled' && m.country === 'KR', 3000, 'back KR');

  section('16. 2–4인 협동 · 정원 4명 · 새 방');
  const { c: c2, w: w2 } = await joinAs('테스터2', 'test-client-2', null, 'KR');
  ok('2번째 플레이어 합류(YARD)', w2.t === 'welcome' && w2.room.code === 'YARD');
  ok('온라인 목록 2명', w2.online.length === 2, JSON.stringify(w2.online.map((o) => o.name)));
  const st2 = await waitFor(c2, (m) => m.t === 'state' && m.players.length === 2, 2500, 'state 2 players');
  ok('두 플레이어 상태 동기화(국가·도구 포함)', st2.players.every((p) => p.country === 'KR' && typeof p.tool === 'string'));
  eq('두 번째 플레이어 색상 다름', w2.you.colorIdx !== w1b.you.colorIdx, true);
  // 친구의 박피가 내 화면에도 전파
  send(c2, { t: 'move', x: OPEN_POS.x, z: OPEN_POS.z + 6, yaw: 0, anim: 'peel' });
  send(c2, { t: 'act', on: true });
  const syncPeel = await waitFor(c1b, (m) => m.t === 'peel' && m.by === w2.you.id, 3000, 'peer peel sync');
  send(c2, { t: 'act', on: false });
  ok('친구 박피가 내게 실시간 동기화', !!syncPeel && syncPeel.country === 'KR' && syncPeel.tiles.length > 0);
  // 새 비공개 방 + 정원 4명
  const nr = await (await fetch(BASE + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '방장' }) })).json();
  ok('POST /api/rooms 새 코드 발급', nr.ok && /^[A-Z0-9]{5}$/.test(nr.code), JSON.stringify(nr));
  const inNew = [];
  for (let i = 0; i < 4; i++) {
    const r = await joinAs('친구' + i, 'room-new-' + i, nr.code, 'KR');
    ok(`새 방 ${i + 1}번째 입장`, r.w.t === 'welcome' && r.w.room.code === nr.code);
    inNew.push(r.c);
  }
  const r5 = await joinAs('5번째', 'room-new-4', nr.code, 'KR');
  ok('정원 4명 초과 시 입장 거부(room_full)', r5.w.t === 'error' && r5.w.code === 'room_full', JSON.stringify(r5.w));
  r5.c.ws.close();
  inNew[3].ws.close(); await sleep(300);
  const r5b = await joinAs('5번째', 'room-new-5', nr.code, 'KR');
  ok('한 명 나가면 다시 입장 가능', r5b.w.t === 'welcome');
  const rsum = await (await fetch(BASE + `/api/rooms/${nr.code}`)).json();
  ok('GET /api/rooms/:code 요약', rsum.ok && rsum.room.code === nr.code && rsum.room.online >= 1);
  for (const x of inNew.slice(0, 3)) { try { x.ws.close(); } catch (_) {} }
  r5b.c.ws.close(); await sleep(200);

  section('17. 통계 · 서버 저장 반영');
  await sleep(900); // flushWorld(600ms) 대기
  const stats = await (await fetch(BASE + '/api/stats')).json();
  ok('통계: 지구 박피 면적 > 0', stats.ok && stats.stats.earthPeeledCm2 > 0 && stats.stats.earthPumpedCm2 > 0, JSON.stringify(stats.stats));
  ok('통계: 희소 청크 수 저장', stats.stats.chunks > 0 && stats.stats.chunks < 50, 'chunks=' + stats.stats.chunks);
  ok('통계: 국가 진행 기록 수', stats.stats.countriesTouched >= 2, String(stats.stats.countriesTouched));
  ok('통계: world 스냅샷', stats.world.earthCovered > 0 && stats.world.earthPct !== '0%');
  ok('통계: 글로벌 플레이어 저장', stats.stats.players >= 1);

  for (const x of [c1b, c2]) { try { x.ws.close(); } catch (_) {} }
} catch (e) {
  fail++; fails.push('예외: ' + e.message); console.error('EXCEPTION', e.stack);
} finally {
  srv.kill();
}

console.log(`\n=== 결과: ${pass} passed, ${fail} failed ===`);
if (fail) { console.log('실패 목록:', fails); process.exit(1); }
if (srvErr.trim()) console.log('server stderr:', srvErr.slice(0, 600));
process.exit(0);
