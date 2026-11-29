// 預先計算每段行程的「歷年同期平均」，寫入 data/climate.json 給網頁使用，
// 讓同仁打開網站時不必各自向 Open-Meteo 發出幾十個歷史資料請求。
// 算法與 index.html 的 computeClimate()、climKey() 完全相同（改動時兩邊要一起改）。
// 用法：node .github/scripts/fetch-climate.mjs data.json data/climate.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const CLIMATE_YEARS = 10;   // 與 index.html CONFIG.climateYears 相同
const CLIMATE_WINDOW = 3;   // 與 index.html CONFIG.climateWindow 相同（前後幾天）
const [DATA_FILE = 'data.json', OUTPUT = 'data/climate.json'] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const locKey = (lat, lon) => `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
// 年份以台灣時間計算，與同仁瀏覽器看到的年份一致
const thisYear = () => new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
const climYears = () => Array.from({ length: CLIMATE_YEARS }, (_, i) => thisYear() - CLIMATE_YEARS + i);
const climKey = s => `${locKey(s.lat, s.lon)}|${s.start}|${s.end}|${climYears()[0]}-${CLIMATE_YEARS}-${CLIMATE_WINDOW}`;

function addDays(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function rangeDates(a, b) { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; }
function shiftYear(iso, y) { const [, m, d] = iso.split('-'); return (m === '02' && d === '29') ? `${y}-02-28` : `${y}-${m}-${d}`; }

// 遇到「請求太多」（429）時等一下再試
async function getJSON(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (r.ok && !j.error) return j;
    if (r.status !== 429 && !/limit/i.test(j.reason ?? '')) throw new Error(`Open-Meteo 回應錯誤：${j.reason ?? `HTTP ${r.status}`}`);
    await sleep(5000 * (i + 1));
  }
  throw new Error('Open-Meteo 持續回應請求太多，稍後再試');
}

async function fetchYears(lat, lon, a, b) {
  const yearData = [];
  for (const y of climYears()) {   // 逐年依序抓，避免同時發太多請求
    const off = y - Number(a.slice(0, 4));
    const s = addDays(shiftYear(a, Number(a.slice(0, 4)) + off), -CLIMATE_WINDOW), e = addDays(shiftYear(b, Number(b.slice(0, 4)) + off), CLIMATE_WINDOW);
    const j = await getJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${s}&end_date=${e}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`);
    const m = new Map(); j.daily.time.forEach((t, i) => m.set(t, { tx: j.daily.temperature_2m_max[i], tn: j.daily.temperature_2m_min[i], p: j.daily.precipitation_sum[i] }));
    yearData.push({ off, m });
    await sleep(300);
  }
  return yearData;
}

function averageDay(d, yearData) {
  let tx = 0, tn = 0, ps = 0, wet = 0, n = 0;
  for (const { off, m } of yearData) {
    const center = shiftYear(d, Number(d.slice(0, 4)) + off);
    for (let k = -CLIMATE_WINDOW; k <= CLIMATE_WINDOW; k++) {
      const v = m.get(addDays(center, k));
      if (v && v.tx != null && v.tn != null) { tx += v.tx; tn += v.tn; ps += v.p || 0; wet += (v.p || 0) >= 1 ? 1 : 0; n++; }
    }
  }
  return n ? { tmax: +(tx / n).toFixed(1), tmin: +(tn / n).toFixed(1), rain: Math.round(wet / n * 100), psum: +(ps / n).toFixed(1), n } : null;
}

async function computeClimate(lat, lon, dates) {
  const sorted = [...dates].sort();
  const yearData = await fetchYears(lat, lon, sorted[0], sorted.at(-1));
  return Object.fromEntries(dates.map(d => [d, averageDay(d, yearData)]).filter(([, v]) => v));
}

// 已有結果（上次的檔案，或 data.json 發布時存的 climate）就沿用，只算缺少的
function reusable(seg, key, previous) {
  if (previous?.[key]?.days) return previous[key];
  if (seg.climate?.key === key && seg.climate.days) return { key, days: seg.climate.days };
  return null;
}

async function main() {
  const data = JSON.parse(await readFile(DATA_FILE, 'utf8'));
  const previous = await readFile(OUTPUT, 'utf8').then(JSON.parse).catch(() => null);
  const segs = (data.segments ?? []).filter(s => s.lat != null && s.lon != null && s.start && s.end);
  const entries = {}, todo = new Map();
  for (const s of segs) {
    const key = climKey(s), ready = reusable(s, key, previous?.entries);
    if (ready) { entries[key] = ready; continue; }
    const k = locKey(s.lat, s.lon); if (!todo.has(k)) todo.set(k, []); todo.get(k).push(s);
  }
  for (const list of todo.values()) {
    const res = await computeClimate(list[0].lat, list[0].lon, [...new Set(list.flatMap(s => rangeDates(s.start, s.end)))]);
    for (const s of list) entries[climKey(s)] = { key: climKey(s), days: Object.fromEntries(rangeDates(s.start, s.end).filter(d => res[d]).map(d => [d, res[d]])) };
    console.log(`已計算：${list[0].label || locKey(list[0].lat, list[0].lon)}（${list.length} 段）`);
  }
  if (previous && JSON.stringify(previous.entries) === JSON.stringify(entries)) { console.log('歷年平均沒有變動，不更新檔案'); return; }
  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, JSON.stringify({ updatedAt: new Date().toISOString(), entries }, null, 1) + '\n');
  console.log(`已寫入 ${OUTPUT}：${Object.keys(entries).length} 段行程`);
}

main().catch(err => { console.error(err.message); process.exit(1); });
