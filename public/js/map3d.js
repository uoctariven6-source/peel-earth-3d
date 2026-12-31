// map3d.js — 3D 세계 지도 테이블 게시판의 라이브 세계 지도 캔버스 (실제 국가 경계 · 벗긴 만큼 흙색으로 덮임)
import { COUNTRIES, COUNTRY_BY_CODE, BIOMES, countryAreaCm2 } from './shared.js';

export const MAP_W = 1024;
export const MAP_H = 512;

export function projectLonLat(lon, lat, w = MAP_W, h = MAP_H) {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

/** 링(평평한 [lon,lat,...])을 경도 언랩해서 캔버스 패스에 추가 (날짜변경선 통과 시 ±360 복사본도) */
export function traceRing(ctx, ring, w, h, yMin = -90, yMax = 90) {
  const pts = [];
  let prevLon = ring[0];
  for (let i = 0; i < ring.length; i += 2) {
    let lon = ring[i]; const lat = ring[i + 1];
    if (i > 0) { while (lon - prevLon > 180) lon -= 360; while (lon - prevLon < -180) lon += 360; }
    prevLon = lon;
    if (lat < yMin || lat > yMax) { /* 넘겨도 그대로 그린다 */ }
    const [x, y] = projectLonLat(lon, lat, w, h);
    pts.push([x, y, lon]);
  }
  if (pts.length < 3) return;
  let minLon = Infinity, maxLon = -Infinity;
  for (const p of pts) { if (p[2] < minLon) minLon = p[2]; if (p[2] > maxLon) maxLon = p[2]; }
  const shifts = [0];
  if (minLon < -180) shifts.push(360);
  if (maxLon > 180) shifts.push(-360);
  for (const sh of shifts) {
    const dx = (sh / 360) * w;
    ctx.moveTo(pts[0][0] + dx, pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + dx, pts[i][1]);
    ctx.closePath();
  }
}

export function countryPath(country, w, h, yMin = -90, yMax = 90) {
  const p = new Path2D();
  for (const ring of country.rings) traceRing(p, ring, w, h, yMin, yMax);
  return p;
}

/** 미리 계산한 국가별 캔버스 경로·중심·반지름 (지도/지구본 공용) */
export function buildCountryPaths(w, h, yMin = -90, yMax = 90) {
  const out = new Map();
  for (const c of COUNTRIES) {
    const path = new Path2D();
    for (const ring of c.rings) traceRing(path, ring, w, h, yMin, yMax);
    const [cx, cy] = projectLonLat(c.lon, c.lat, w, h);
    let r = 8;
    for (const ring of c.rings) for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = projectLonLat(ring[i], ring[i + 1], w, h);
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) r = d;
      const dx = w - Math.abs(x - cx); // 경도 랩 보정
      if (dx > r) r = Math.min(r, dx + Math.abs(x - cx));
    }
    out.set(c.code, { path, cx, cy, r: r + 3 });
  }
  return out;
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f)));
  g = Math.max(0, Math.min(255, Math.round(g * f)));
  b = Math.max(0, Math.min(255, Math.round(b * f)));
  return `rgb(${r},${g},${b})`;
}

const OCEAN_STOPS = [[0, '#173f5c'], [0.5, '#1f5d82'], [1, '#163f5c']];

export function drawOcean(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1d4a6b'); g.addColorStop(0.5, '#22678c'); g.addColorStop(1, '#1b4868');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // 잔잔한 물결 결
  ctx.save();
  ctx.globalAlpha = 0.08; ctx.strokeStyle = '#bfe3f5'; ctx.lineWidth = Math.max(1, w / 900);
  for (let y = h * 0.08; y < h; y += h / 18) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += w / 32) ctx.lineTo(x, y + Math.sin(x * 0.012 + y * 0.05) * h * 0.006);
    ctx.stroke();
  }
  ctx.restore();
  // 극지 얼음 (은은하게)
  let ice = ctx.createLinearGradient(0, 0, 0, h * 0.045);
  ice.addColorStop(0, 'rgba(226,242,250,0.55)'); ice.addColorStop(1, 'rgba(226,242,250,0)');
  ctx.fillStyle = ice; ctx.fillRect(0, 0, w, h * 0.045);
  ice = ctx.createLinearGradient(0, h, 0, h * 0.955);
  ice.addColorStop(0, 'rgba(226,242,250,0.55)'); ice.addColorStop(1, 'rgba(226,242,250,0)');
  ctx.fillStyle = ice; ctx.fillRect(0, h * 0.955, w, h * 0.045);
}

export class WorldMapCanvas {
  constructor(w = MAP_W, h = MAP_H) {
    this.w = w; this.h = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');
    this.paths = buildCountryPaths(w, h);
    this.base = document.createElement('canvas');
    this.base.width = w; this.base.height = h;
    this._drawBase(this.base.getContext('2d'));
    this.ctx.drawImage(this.base, 0, 0);
    this.lastKey = '';
  }
  _drawBase(g) {
    const { w, h } = this;
    drawOcean(g, w, h);
    // 위경도선
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) { const [x] = projectLonLat(lon, 0, w, h); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const [, y] = projectLonLat(0, lat, w, h); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    // 대륙 (생태계 색) + 국경
    for (const c of COUNTRIES) {
      const info = this.paths.get(c.code);
      const b = BIOMES[c.biome] || BIOMES.plains;
      g.fillStyle = shade(b.globe, 0.96);
      g.fill(info.path);
      g.strokeStyle = 'rgba(255,252,240,0.55)'; g.lineWidth = Math.max(0.7, w / 1400);
      g.stroke(info.path);
    }
    // 살짝 비네팅 프레임
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = Math.max(3, w / 170);
    g.strokeRect(2, 2, w - 4, h - 4);
  }
  /** byCode: Map|object code -> { covered, pumped } */
  setProgress(byCode, force = false) {
    const { w, h, ctx: g } = this;
    let key = '';
    const items = [];
    const iterate = (map) => {
      if (!map) return;
      if (map instanceof Map) map.forEach((v, k) => items.push([k, v]));
      else for (const k of Object.keys(map)) items.push([k, map[k]]);
    };
    iterate(byCode);
    for (const [code, p] of items) {
      if (!p) continue;
      const cov = Number(p.covered) || 0, pump = Number(p.pumped) || 0;
      if (cov <= 0) continue;
      key += code + ':' + cov + ':' + pump + ';';
    }
    if (!force && key === this.lastKey) return false;
    this.lastKey = key;
    g.clearRect(0, 0, w, h);
    g.drawImage(this.base, 0, 0);
    for (const [code, p] of items) {
      if (!p) continue;
      const c = COUNTRY_BY_CODE[code]; if (!c) continue;
      const area = countryAreaCm2(code);
      const covFrac = Math.max(0, Math.min(1, (Number(p.covered) || 0) / area));
      if (covFrac <= 0) continue;
      const pumpFrac = Math.max(0, Math.min(1, (Number(p.pumped) || 0) / area));
      const peelFrac = Math.max(0, covFrac - pumpFrac);
      const info = this.paths.get(code);
      g.save();
      g.clip(info.path);
      // 벗겨진 흙 (중심에서 퍼져나가는 얼룩)
      if (peelFrac > 0) {
        const rp = info.r * Math.sqrt(peelFrac);
        const grd = g.createRadialGradient(info.cx, info.cy, 0, info.cx, info.cy, Math.max(1, rp));
        grd.addColorStop(0, '#8a5c36'); grd.addColorStop(0.75, '#77502f'); grd.addColorStop(1, '#6a4628');
        g.fillStyle = grd;
        g.beginPath(); g.arc(info.cx, info.cy, rp, 0, Math.PI * 2); g.fill();
        // 흙 알갱이 질감
        g.fillStyle = 'rgba(52,34,18,0.28)';
        const dots = Math.min(60, Math.floor(rp * 0.5));
        for (let i = 0; i < dots; i++) {
          const a = i * 2.399, rr = rp * Math.sqrt((i * 0.618) % 1);
          g.fillRect(info.cx + Math.cos(a) * rr, info.cy + Math.sin(a) * rr, 1.6, 1.2);
        }
      }
      // 퍼낸 물 자리 (바랜 모래빛)
      if (pumpFrac > 0) {
        const rq = info.r * Math.sqrt(Math.min(1, covFrac));
        g.fillStyle = 'rgba(198, 178, 132, 0.78)';
        g.beginPath(); g.arc(info.cx, info.cy, rq, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.strokeStyle = 'rgba(60, 42, 24, 0.35)'; g.lineWidth = Math.max(0.8, w / 1400);
      g.stroke(info.path);
    }
    return true;
  }
}
