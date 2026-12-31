# 🌍 Peel the Earth 3D v2.0.0 — 전지구 행성 스케일 3D 박피 게임

Steam **Peel the Earth** 에서 영감을 받아 **행성 전체**를 무대로 만든 1–4인 온라인 협동 3D 박피 게임입니다.
**176개 실제 국가**(실측 면적 `km²` · 위경도 · 국경 폴리곤) 중 원하는 나라에 상륙해, 손끝 **cm²** 잔디부터 시작해 마지막에는 **행성 박피기로 나라 하나(수십만 km²)를 몇 초 만에** 벗겨냅니다.
벗긴 잔디는 가방에 담아 **지도 테이블**에 붙이면 **1 cm²마다 $1** — 번 돈으로 11단계 도구와 강화를 사고, **3D 지구본**에서 벗겨진 대륙(흙빛으로 변하는 지구)을 보며 다음 나라로 날아갑니다.

- **라이브**: https://peel-earth-3d.onrender.com (Render Free, Virginia US East)
- **저장소**: https://github.com/uoctariven6-source/peel-earth-3d (public)
- **스택**: Node.js + Express + `ws` + Three.js **r169**(로컬 번들 `public/vendor/three.module.min.js`, CDN 없음) + Neon Postgres(`DATABASE_URL`) + Render Free
- **캐시**: 모든 HTML/JS/CSS `Cache-Control: no-cache`, 자산 `?v=2.0.0`

> Render 무료 인스턴스는 15분 동안 트래픽이 없으면 잠들 수 있습니다(첫 접속 20~50초). 모든 진행은 Neon에 영구 저장됩니다.

## v2.0.0 핵심

### 1. 전지구 스케일 · 176개국
- 입장 시 **국가 선택**(한글/영문/코드 검색, 생태계·대륙·면적·위경도 표시). `?country=KR` 로 바로 입장 가능.
- 실제 국경 폴리곤(`tools/gen-countries.mjs` → `public/js/countries.js`, Natural Earth 110m)과 구면 면적으로 계산한 실측 면적.
- **울타리 없는 청크 스트리밍 오픈 월드**: 290m 구릉 지형 메시 · 잔디 블레이드 인스턴싱 · 생태계별 나무(활엽수/침엽수/설송/야자/아카시아/선인장) · 호수·강·바다(수면 셰이더) · 먼 3겹 산맥 실루엣 · 구름 · 홈 캠프 소품 · 거대 랜드마크(안내탑·거대 나무/메사/설봉·고인돌·오두막).
- 이동하면 지면·잔디·나무·물이 **플레이어를 따라 끊임없이 다시 채워지고**(무한 세계), 벗긴 타일은 서버 청크 마스크로 어디서든 그대로 재현됩니다.
- 8개 생태계(평원·숲·침엽수림·툰드라·열대우림·사바나·사막·고산)마다 지형 색·하늘·안개·나무·소리·지구본 색이 달라집니다.

### 2. 세 가지 시점: **1인칭 / 3인칭 / 지구본**
- **1인칭(FP)**: 눈높이 시점에서 장갑 낀 두 손과 11종 도구(테이프 롤러 드럼·기계 핸들·트랙터 운전대·벌목 톱·펌프 물대포·대륙 커터 톱날·행성 박피기 궤도 콕핏)를 직접 조작.
- **3인칭(TP)**: 파란 돔 모자 비닐 토이 캐릭터가 11종 도구/메가 머신을 들고·메고·타고 박피.
- **지구본(Globe)**: 3D 지구본(실제 국경·생태계 색·대기 림 글로우·별)에 **벗긴 만큼 흙빛/모래빛으로 변하는 라이브 오버레이**, 친구 핀, 나라 검색, 나라 카드(대륙·면적·박피율·펌핑·상태), 클릭 선택·**더블클릭/버튼으로 즉시 이동**.
- 전환: 상단 세그먼트 버튼 · 키보드 `V`(순환) / `1` `2` `3`.

### 3. 지수 성장: 맨손 cm² → 나라 전체 km²
**벗기기 → 가방 → 지도 테이블에 붙이기 → $1/cm²** 핵심 루프. 붙인 잔디는 지도 게시판과 지구본에 영구히 남습니다.

| 단계 | 도구 | 가격 | 특징 |
|---|---|---|---|
| 1 | 맨손 | $0 | 손바닥만 한 1칸(cm²) |
| 2 | 스크래퍼 | $25 | 손 스크래퍼 스트립 |
| 3 | 접착테이프 롤러 | $120 | 굴리며 감아내는 드럼(잔디 롤 스트립) |
| 4 | 회오리 청소기 | $450 | 소용돌이 흡입 콘 + 회오리 링 |
| 5 | 등에 멘 송풍기 | $1,600 | 오렌지 엔진 + 노즐 + 바람 |
| 6 | 대형 잔디 벗기기 기계 | $6,000 | 노란-초록 바퀴형 기계, 뒤로 잔디 롤이 따라옴 |
| 7 | 트랙터 박피기 | $28,000 | 탑승 트랙터(운전대·보닛) |
| 8 | 산림 벌목·지표 박피기 | $140,000 | **숲·나무 벌목 가능** |
| 9 | 해수 펌프 트럭 | $800,000 | **물(호수·강·바다) 펌핑 → 흙 패치** |
| 10 | 대륙 커터 | $6,000,000 | 거대 회전 커터(타일 10 km²) |
| 11 | 행성 박피기 | $60,000,000 | **나라 크기 박피**(타일 50 km², 4타일 저장고) |

- 강화 3종: **저장고 용량**(×25/레벨, 10레벨), **박피 속도**(+25%/레벨, 10레벨), **이동 속도**(+10%/레벨, 8레벨) — 가격도 지수 상승.
- 롤링 도구는 이동하며 벗길 때 경로를 따라 **입체 잔디 롤 스트립**이 말려 나옵니다.
- 숲 타일은 8단계 이상만, 물 타일은 9단계 이상만(펌핑) 벗길 수 있고, 막히면 이유를 안내합니다.
- 스마트 표기: `$1` `$1.2K` `$4.5M` `$3.2B` `$1.8T`, 면적 `cm²` `m²` `km²`, 박피율 `<0.001%`~`100%`.
- 홈 캠프의 **지도 테이블**로 언제든 `H` 키/나침반 버튼 귀환(먼 곳에서도 방향 화살표 + 거리 표시).

### 4. 1–4인 실시간 협동 · 영구 저장
- `?room=CODE` 방(최대 4인) · 공개 광장 `YARD` · 새 방 코드 발급. WebSocket 20Hz 동기화(위치·시점 도구·박피 타일·잔디 롤·지구 피복·잔액·채팅).
- Neon Postgres v2 스키마(전부 `CREATE TABLE IF NOT EXISTS` — **v1 `peel_rooms`/`peel_cells`/`peel_players` 무손실 보존**):
  - `peel_world_chunks(country_code, cx, cz, mask, peeled_count, area_cm2, updated_at)` — 청크(16×16타일) 비트마스크, 벗긴 청크만 저장하는 **희소 계층 저장**
  - `peel_country_progress(country_code, peeled_cm2, pumped_cm2, stuck_cm2)` — 국가 누적(행성 면적 단위 NUMERIC)
  - `peel_world_players(client_id, nickname, color_idx, tool, tools, balance, carried, peeled_cm2, stuck_cm2, upgrades, country_code)` — 글로벌 진행
- 새로고침·서버 재시작·다른 기기에서도 나라·잔액·도구·강화·벗긴 땅이 그대로.

## UI
- 햇살 낮 분위기의 웜 뉴트럴 카드 UI(네온/둥근 데모 스타일 금지), 모든 아이콘은 **인라인 SVG**(유니코드 이모지 0개).
- 데스크톱(1440×900) · 모바일(390×844, 조이스틱 + 액션 버튼 + 터치 겸용 드래그/핀치) 완전 대응.

## 조작
- 데스크톱: `WASD`/방향키 이동 · `Space`(또는 캔버스 클릭) 벗기기/붙이기 · `V`/`1·2·3` 시점 · `H` 지도 테이블로 · 드래그 회전 · 휠 확대
- 모바일: 왼쪽 조이스틱 · 오른쪽 액션 버튼(누르는 동안 벗기기/붙이기) · 화면 드래그 회전 · 핀치 확대 · 상단 시점 버튼

## API
- `GET /api/health` — `{ok,name,version:"2.0.0",db,rooms,online,countryCount,chunkTiles,maxPlayers,earth:{coveredCm2,totalCm2,pct},...}`
- `GET /api/config` — 도구 11종·강화 3종·색·국가 요약·지구 총면적
- `GET /api/countries`, `GET /api/countries/:code` — 176개국 목록/상세(폴리곤·면적·중심·생태계)
- `GET /api/rooms/:code`, `POST /api/rooms` — 방 요약/새 방 코드
- `GET /api/stats` — 저장소 통계·월드 스냅샷
- WebSocket `/ws` — `join{room,name,clientId,country}`, `move`, `act{on}`, `home`, `travel{country}`, `reqChunks{list}`, `buyTool`, `equip`, `buyUpgrade`, `chat` → `welcome`, `state`, `peel`, `stick`, `country`, `chunks`, `traveled`, `home`, `tool`, `upgrade`, `blocked`, `peer`, `chat`, `error`

## 개발 · 검증
```bash
npm install
npm start                    # 로컬 서버 (DB_DRIVER=memory 면 메모리 저장)
npm test                     # 단위·API·WS 통합 테스트 200+ (test/unit.mjs)
npm run e2e                  # Playwright E2E: 데스크톱 1440×900 + 모바일 390×844 + 대표 스크린샷 4장
PEEL_NEON_DATABASE_URL=... node scripts/live-check.mjs   # 라이브 health·캐시·실플레이·Neon·정리
node tools/gen-countries.mjs # (선택) clay-earth-war 지리 데이터에서 countries.js 재생성
```
- `test/unit.mjs`: 국가 데이터(176개국·면적·폴리곤), 11단계 지수 도구·강화, 숲/물 규칙, 희소 청크·국가 진행·플레이어 저장, v1→v2 무손실 마이그레이션, no-cache/`?v=2.0.0`, UI 이모지 0, WS 박피→붙이기→수익, 지구본 이동, 협동·정원 4명 등.
- `test/e2e.mjs`: 입장 국가 선택·검색 → 오픈 월드(울타리 없음·스트리밍) → 박피 → 1인칭/3인칭/지구본 전환 → 지구본에서 브라질 이동 → 귀환·붙이기 → 상점(11종·강화) → 롤 스트립·숲 벌목·호수 펌핑 → 새로고침 영속성 → 모바일 → 스크린샷(`/workspace/downloads/peel-earth-v2-{globe,openworld,fp,mobile}.png`) → 콘솔 오류 0.
