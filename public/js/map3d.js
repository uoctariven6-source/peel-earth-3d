// map3d.js — 3D 세계 지도 게시판의 라이브 세계 지도 캔버스(CanvasTexture 소스)
// 대륙 위에 잔디 타일(총 2,304개 = 잔디밭 48×48 칸 수)이 붙인 만큼 초록으로 채워진다.

export const MAP_W = 1024;
export const MAP_H = 512;

// 대륙 다각형 (경도 lon, 위도 lat)
const LAND = [
  // 북아메리카
  [[-168, 66], [-150, 70], [-125, 72], [-100, 74], [-80, 70], [-62, 60], [-55, 50], [-66, 44], [-72, 42], [-76, 35], [-81, 25], [-90, 29], [-97, 26], [-105, 20], [-110, 23], [-115, 30], [-125, 40], [-124, 48], [-135, 58], [-150, 60]],
  // 중앙아메리카
  [[-100, 18], [-88, 15], [-80, 8], [-77, 9], [-82, 19], [-92, 21], [-98, 24]],
  // 그린란드
  [[-55, 82], [-20, 82], [-18, 70], [-40, 60], [-55, 68]],
  // 남아메리카
  [[-80, 10], [-70, 11], [-60, 8], [-50, 0], [-35, -6], [-38, -15], [-48, -26], [-58, -38], [-65, -48], [-70, -55], [-74, -45], [-72, -30], [-70, -18], [-78, -5], [-80, 2]],
  // 유라시아
  [[-10, 36], [-9, 44], [-2, 49], [4, 53], [10, 58], [20, 60], [30, 60], [42, 62], [60, 70], [80, 74], [100, 76], [130, 72], [160, 70], [178, 66], [170, 60], [160, 58], [155, 50], [142, 46], [136, 36], [124, 32], [122, 22], [110, 20], [105, 10], [100, 4], [96, 10], [92, 20], [88, 22], [80, 12], [76, 20], [68, 24], [60, 25], [56, 20], [50, 14], [44, 12], [38, 20], [36, 30], [28, 34], [24, 38], [18, 40], [12, 38], [4, 42], [-5, 36]],
  // 아라비아 반도 보강
  [[36, 30], [44, 12], [54, 16], [58, 24], [48, 30], [40, 32]],
  // 아프리카
  [[-17, 15], [-12, 28], [-6, 36], [8, 37], [20, 33], [32, 31], [42, 12], [52, 10], [46, -2], [40, -12], [36, -22], [28, -34], [20, -34], [14, -22], [10, -2], [6, 4], [-8, 5], [-16, 10]],
  // 마다가스카르
  [[45, -13], [50, -16], [48, -25], [44, -22]],
  // 영국
  [[-6, 50], [-3, 55], [-5, 58], [-8, 55], [-6, 51]],
  // 일본
  [[130, 32], [136, 35], [141, 42], [145, 44], [142, 38], [138, 34], [134, 31]],
  // 동남아시아 섬들
  [[95, 5], [105, -6], [115, -8], [125, -9], [135, -4], [130, 0], [118, 2], [110, 2], [100, 4]],
  [[120, 6], [126, 8], [125, 16], [121, 18], [120, 12]],
  // 호주
  [[114, -22], [122, -18], [130, -12], [140, -12], [146, -19], [153, -28], [150, -38], [140, -38], [130, -32], [118, -35], [114, -28]],
  // 뉴질랜드
  [[166, -46], [172, -43], [175, -38], [173, -35], [168, -42]],
  // 남극
  [[-180, -72], [-140, -70], [-100, -74], [-60, -72], [-20, -70], [20, -70], [60, -72], [100, -70], [140, -72], [180, -72], [180, -90], [-180, -90]],
  // 하와이·카리브 작은 섬
  [[-160, 20], [-155, 20], [-155, 22], [-160, 22]],
  [[-84, 20], [-76, 20], [-74, 22], [-82, 23]],
];

const toPx = (lon, lat) => [((lon + 180) / 360) * MAP_W, ((90 - lat) / 180) * MAP_H];

function makeLandMask() {
  const c = document.createElement('canvas'); c.width = MAP_W; c.height = MAP_H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, MAP_W, MAP_H);
  g.fillStyle = '#fff';
  for (const poly of LAND) {
    g.beginPath();
    poly.forEach(([lon, lat], i) => { const [x, y] = toPx(lon, lat); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
    g.closePath(); g.fill();
  }
  const d = g.getImageData(0, 0, MAP_W, MAP_H).data;
  const mask = new Uint8Array(MAP_W * MAP_H);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4] > 128 ? 1 : 0;
  return mask;
}

// 2,304개 잔디 타일 좌표 (대륙 위에 고르게 분포, 결정적)
function makeTiles(mask, count) {
  const samples = [];
  for (let y = 10; y < MAP_H - 8; y += 3) {
    for (let x = 6; x < MAP_W - 6; x += 3) {
      if (mask[y * MAP_W + x]) samples.push([x, y]);
    }
  }
  const out = [];
  const n = samples.length;
  for (let i = 0; i < count; i++) {
    const s = samples[Math.floor((i * n) / count) % n];
    // 결정적 지터
    const h = Math.sin(i * 12.9898) * 43758.5453;
    const jx = ((h - Math.floor(h)) - 0.5) * 2.6;
    const h2 = Math.sin(i * 78.233) * 12543.321;
    const jy = ((h2 - Math.floor(h2)) - 0.5) * 2.6;
    out.push([Math.max(4, Math.min(MAP_W - 4, s[0] + jx)), Math.max(4, Math.min(MAP_H - 4, s[1] + jy))]);
  }
  // 결정적 셔플: 붙인 타일이 특정 위도부터 차례로가 아니라 전 대륙에 고르게 퍼지도록
  let sd = 20261231;
  const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rr() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

const TURF_PALETTE = ['#4c8c3a', '#5a9d44', '#69ae4f', '#447f33', '#77b957', '#3f7a30'];
const LABELS = [
  ['북아메리카', -105, 48], ['남아메리카', -60, -16], ['유럽', 16, 50], ['아프리카', 20, 6],
  ['아시아', 92, 46], ['오세아니아', 134, -26], ['남극', 0, -80],
];

export class WorldMapCanvas {
  constructor(totalTiles = 2304) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = MAP_W; this.canvas.height = MAP_H;
    this.ctx = this.canvas.getContext('2d');
    this.total = totalTiles;
    this.mask = makeLandMask();
    this.tiles = makeTiles(this.mask, totalTiles);
    this.drawn = 0;
  }
  _drawBase() {
    const g = this.ctx, W = MAP_W, H = MAP_H;
    // 바다
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#7db9de'); grd.addColorStop(0.5, '#8ec6e6'); grd.addColorStop(1, '#a8d7ee');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // 잔잔한 물결
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1.4;
    for (let y = 26; y < H; y += 34) {
      g.beginPath();
      for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * 0.045 + y * 0.2) * 2.4);
      g.stroke();
    }
    // 위경도선
    g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) { const [x] = toPx(lon, 0); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const [, y] = toPx(0, lat); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    // 대륙
    for (const poly of LAND) {
      g.beginPath();
      poly.forEach(([lon, lat], i) => { const [x, y] = toPx(lon, lat); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
      g.closePath();
      g.fillStyle = '#e8dcc0'; g.fill();
      g.lineWidth = 2.2; g.strokeStyle = '#b9a67c'; g.stroke();
    }
    // 대륙 이름
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [name, lon, lat] of LABELS) {
      const [x, y] = toPx(lon, lat);
      g.font = '600 15px "Pretendard","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
      g.fillStyle = 'rgba(120,100,64,0.55)';
      g.fillText(name, x, y);
    }
    // 살짝 비네팅 프레임
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
  }
  _drawTile(i) {
    const g = this.ctx, [x, y] = this.tiles[i];
    const col = TURF_PALETTE[(i * 7 + Math.floor(i / 5)) % TURF_PALETTE.length];
    const r = 5.8 + ((i * 13) % 5) * 0.4;
    // 잔디가 주변으로 번지는 듯한 옅은 초록 테두리
    g.fillStyle = 'rgba(96, 158, 74, 0.30)';
    g.beginPath(); g.ellipse(x, y, r * 1.55, r * 1.2, 0, 0, 7); g.fill();
    // 부드러운 그림자 밑판
    g.fillStyle = 'rgba(30, 62, 26, 0.38)';
    g.beginPath(); g.ellipse(x + 0.8, y + 1.2, r * 0.98, r * 0.72, 0, 0, 7); g.fill();
    // 잔디 패치
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x - r, y + r * 0.35);
    g.quadraticCurveTo(x - r * 1.08, y - r * 0.95, x - r * 0.1, y - r * 0.9);
    g.quadraticCurveTo(x + r * 1.1, y - r * 0.95, x + r, y + r * 0.25);
    g.quadraticCurveTo(x + r * 0.4, y + r * 0.95, x - r, y + r * 0.35);
    g.fill();
    // 풀결 하이라이트 두 줄
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(x - r * 0.45, y - r * 0.5, 1.8, 2.4);
    g.fillRect(x + r * 0.15, y - r * 0.15, 1.6, 2.2);
    g.fillStyle = 'rgba(24, 56, 22, 0.35)';
    g.fillRect(x - r * 0.15, y + r * 0.25, 1.8, 2.0);
  }
  /** 붙인 타일 수까지 채우기(증분) */
  setStuck(n, forceRedraw = false) {
    const target = Math.max(0, Math.min(this.total, Math.floor(n)));
    if (forceRedraw || target < this.drawn) { this._drawBase(); this.drawn = 0; }
    if (target > this.drawn) {
      for (let i = this.drawn; i < target; i++) this._drawTile(i);
      this.drawn = target;
    }
    return this.drawn;
  }
  /** 미리보기용: 진행률(0~1)에 맞춰 타일 채우기 (텍스처 업로드 없이) */
  snapshotTo(dstCtx, dstW, dstH) {
    dstCtx.drawImage(this.canvas, 0, 0, dstW, dstH);
  }
}

export { LAND };
