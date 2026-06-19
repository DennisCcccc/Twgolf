// ========== 預算計算 ==========
// 費用為每人擊球總費用（已含果嶺費、桿弟費、球車費及雜支）
function totalFee(g, day) {
  return day === 'weekend' ? g.fee.weekend : g.fee.weekday;
}
// 預先算好平日/假日總費用
GOLF_DATA.forEach(g => {
  g.weekdayTotal = g.fee.weekday;
  g.weekendTotal = g.fee.weekend;
});

// ========== 地圖初始化 ==========
const map = L.map('map').setView([23.9756, 120.9738], 7); // 台灣中心
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '© OpenStreetMap'
}).addTo(map);

const markerLayer = L.layerGroup().addTo(map);
let originMarker = null;
let currentDay = 'weekday';

const REGION_COLOR = { "北部": "#1f7a3f", "中部": "#c8881f", "南部": "#b62a26", "東部": "#1862a8" };

function makeIcon(region) {
  const color = REGION_COLOR[region] || "#1f7a3f";
  return L.divIcon({
    className: 'custom-marker',
    html: `<div style="background:${color};color:#fff;width:32px;height:32px;border-radius:50% 50% 50% 0;
           transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;
           box-shadow:0 2px 6px rgba(0,0,0,0.3);border:2px solid #fff;">
           <span style="transform:rotate(45deg);font-size:15px;">⛳</span></div>`,
    iconSize: [32, 32], iconAnchor: [16, 32], popupAnchor: [0, -32]
  });
}

// ========== 距離計算（Haversine, km） ==========
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ========== 天氣（Open-Meteo，免金鑰）==========
const WEATHER_CODE = {
  0: ['☀️', '晴朗'], 1: ['🌤️', '大致晴朗'], 2: ['⛅', '局部多雲'], 3: ['☁️', '陰天'],
  45: ['🌫️', '霧'], 48: ['🌫️', '霧凇'],
  51: ['🌦️', '毛毛雨'], 53: ['🌦️', '毛毛雨'], 55: ['🌦️', '毛毛雨'],
  61: ['🌧️', '小雨'], 63: ['🌧️', '中雨'], 65: ['🌧️', '大雨'],
  71: ['🌨️', '小雪'], 73: ['🌨️', '中雪'], 75: ['🌨️', '大雪'],
  80: ['🌦️', '陣雨'], 81: ['🌦️', '陣雨'], 82: ['⛈️', '強陣雨'],
  95: ['⛈️', '雷雨'], 96: ['⛈️', '雷雨夾冰雹'], 99: ['⛈️', '強雷雨'],
};
function wxText(code) { return WEATHER_CODE[code] || ['🌡️', '—']; }

const weatherCache = {};
async function fetchWeather(g) {
  if (weatherCache[g.id]) return weatherCache[g.id];
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lng}` +
    `&current=temperature_2m,precipitation,weather_code,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&timezone=Asia%2FTaipei&forecast_days=3`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('weather http ' + res.status);
  const data = await res.json();
  weatherCache[g.id] = data;
  return data;
}

function weatherHtml(data) {
  const c = data.current, d = data.daily;
  const [emoji, desc] = wxText(c.weather_code);
  const days = d.time.map((t, i) => {
    const [de, dd] = wxText(d.weather_code[i]);
    const label = i === 0 ? '今日' : new Date(t).toLocaleDateString('zh-TW', { weekday: 'short' });
    return `<div class="weather-day">
      <div>${label}</div><div class="d-emoji">${de}</div>
      <div>${Math.round(d.temperature_2m_min[i])}°/${Math.round(d.temperature_2m_max[i])}°</div>
      <div>💧${d.precipitation_probability_max[i]}%</div>
    </div>`;
  }).join('');
  return `<div class="weather-box">
    <div class="weather-now">${emoji} 目前 ${Math.round(c.temperature_2m)}°C · ${desc} · 風速 ${Math.round(c.wind_speed_10m)} km/h</div>
    <div class="weather-days">${days}</div>
  </div>`;
}

async function loadWeatherInto(el, g) {
  el.innerHTML = '<div class="weather-box" style="font-size:12px;color:#6b7a71;">載入天氣中…</div>';
  try {
    const data = await fetchWeather(g);
    el.innerHTML = weatherHtml(data);
  } catch (e) {
    console.warn('weather failed', e);
    el.innerHTML = '<div class="weather-box" style="font-size:12px;color:#b62a26;">天氣暫時無法取得</div>';
  }
}

// ========== 下拉選單 ==========
const regionSel = document.getElementById('region');
const citySel = document.getElementById('city');
Object.keys(REGION_CITIES).forEach(r => {
  const opt = document.createElement('option');
  opt.value = r; opt.textContent = r;
  regionSel.appendChild(opt);
});
regionSel.addEventListener('change', () => {
  citySel.innerHTML = '<option value="">全部縣市</option>';
  if (regionSel.value && REGION_CITIES[regionSel.value]) {
    REGION_CITIES[regionSel.value].forEach(c => {
      const opt = document.createElement('option');
      opt.value = c; opt.textContent = c;
      citySel.appendChild(opt);
    });
  }
  doSearch();
});

// 預設地點 chip
const presetEl = document.getElementById('presetLoc');
PRESET_LOCATIONS.forEach(loc => {
  const lab = document.createElement('label');
  lab.style.cursor = 'pointer';
  lab.innerHTML = `<span>📍 ${loc.name}</span>`;
  lab.addEventListener('click', () => searchFromOrigin({ lat: loc.lat, lng: loc.lng }));
  presetEl.appendChild(lab);
});

// ========== 預算滑桿 ==========
const budgetInput = document.getElementById('budget');
const budgetVal = document.getElementById('budgetVal');
function updateBudgetLabel() {
  const v = parseInt(budgetInput.value);
  budgetVal.textContent = v >= parseInt(budgetInput.max) ? '不限' : `$ ${v.toLocaleString()}`;
}
budgetInput.addEventListener('input', () => { updateBudgetLabel(); doSearch(); });
updateBudgetLabel();

// ========== 篩選 ==========
function getFilters() {
  currentDay = document.querySelector('input[name="day"]:checked').value;
  const budgetRaw = parseInt(budgetInput.value);
  const budgetMax = budgetRaw >= parseInt(budgetInput.max) ? Infinity : budgetRaw;
  return {
    region: regionSel.value,
    city: citySel.value,
    day: currentDay,
    budgetMax,
    priceMin: parseInt(document.getElementById('priceMin').value) || 0,
    priceMax: parseInt(document.getElementById('priceMax').value) || Infinity,
    holes: [...document.querySelectorAll('#holesFilter input:checked')].map(x => parseInt(x.value)),
    types: [...document.querySelectorAll('#typeFilter input:checked')].map(x => x.value),
  };
}

function applyFilters(f) {
  return GOLF_DATA.filter(g => {
    if (f.region && g.region !== f.region) return false;
    if (f.city && g.city !== f.city) return false;
    if (!f.holes.includes(g.holes)) return false;
    if (!f.types.includes(g.type)) return false;
    const tot = f.day === 'weekend' ? g.weekendTotal : g.weekdayTotal;
    if (tot > f.budgetMax) return false;
    if (tot < f.priceMin || tot > f.priceMax) return false;
    return true;
  });
}

function doSearch() {
  const f = getFilters();
  let filtered = applyFilters(f);
  filtered.forEach(g => g._dist = null);
  filtered.sort((a, b) => {
    const ta = f.day === 'weekend' ? a.weekendTotal : a.weekdayTotal;
    const tb = f.day === 'weekend' ? b.weekendTotal : b.weekdayTotal;
    return ta - tb;
  });
  renderResults(filtered, null);
}

// 由起點搜尋（預設地點），套用其他篩選並依距離排序
function searchFromOrigin(origin) {
  const f = getFilters();
  let filtered = applyFilters(f);
  filtered.forEach(g => g._dist = distanceKm(origin.lat, origin.lng, g.lat, g.lng));
  filtered.sort((a, b) => a._dist - b._dist);
  renderResults(filtered, origin);
}

// ========== 結果渲染 ==========
function renderResults(items, origin) {
  markerLayer.clearLayers();
  if (originMarker) { map.removeLayer(originMarker); originMarker = null; }

  const listEl = document.getElementById('results');
  document.getElementById('resultCount').textContent = `(${items.length})`;

  if (!items.length) {
    listEl.innerHTML = '<div id="empty">沒有符合條件的球場<br>試著提高預算或放寬篩選條件</div>';
    return;
  }

  if (origin) {
    originMarker = L.marker([origin.lat, origin.lng], {
      icon: L.divIcon({
        className: '',
        html: '<div style="background:#2b7fff;color:#fff;width:18px;height:18px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px #2b7fff;"></div>',
        iconSize: [18, 18], iconAnchor: [9, 9]
      })
    }).addTo(map).bindPopup('搜尋起點');
  }

  listEl.innerHTML = '';
  const bounds = [];
  if (origin) bounds.push([origin.lat, origin.lng]);

  items.forEach(g => {
    const total = currentDay === 'weekend' ? g.weekendTotal : g.weekdayTotal;
    const div = document.createElement('div');
    div.className = 'result';
    div.dataset.id = g.id;
    div.innerHTML = `
      <div class="result-title">${g.name}</div>
      <div class="result-meta">${g.city}${g.district} · ${g.address}${g._dist != null ? ` · ${g._dist.toFixed(1)} km` : ''}</div>
      <div class="badges">
        <span class="badge badge-region">${g.region}</span>
        <span class="badge badge-holes">${g.holes} 洞</span>
        <span class="badge badge-type-${g.type}">${g.type}</span>
        <span class="badge price">${currentDay === 'weekend' ? '假日' : '平日'} $ ${total.toLocaleString()}</span>
      </div>
      <div class="detail-slot"></div>
    `;
    div.addEventListener('click', () => {
      const wasActive = div.classList.contains('active');
      document.querySelectorAll('.result').forEach(r => {
        r.classList.remove('active');
        r.querySelector('.detail-slot').innerHTML = '';
      });
      if (!wasActive) {
        div.classList.add('active');
        renderDetail(div.querySelector('.detail-slot'), g);
        map.setView([g.lat, g.lng], 13);
        markerLayer.eachLayer(m => { if (m._golfId === g.id) m.openPopup(); });
      }
    });
    listEl.appendChild(div);

    const marker = L.marker([g.lat, g.lng], { icon: makeIcon(g.region) })
      .bindPopup(`
        <div class="popup-title">${g.name}</div>
        <div class="popup-row">📍 ${g.address}</div>
        <div class="popup-row">⛳ ${g.holes} 洞 · ${g.type}</div>
        <div class="popup-row">☎️ ${g.booking.phone}</div>
        <div class="popup-price">平日 $${g.weekdayTotal.toLocaleString()} / 假日 $${g.weekendTotal.toLocaleString()}</div>
      `)
      .addTo(markerLayer);
    marker._golfId = g.id;
    bounds.push([g.lat, g.lng]);
  });

  if (bounds.length > 0) {
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
  }
}

// 詳情（逐項費用 + 預訂方式 + 即時天氣）
function renderDetail(el, g) {
  const platforms = g.booking.platforms.map(p => `<span class="plat-tag">${p}</span>`).join('');
  const web = g.booking.website
    ? `<div class="booking-line">🌐 <a href="${g.booking.website}" target="_blank" rel="noopener">官方網站</a></div>` : '';
  const f = g.fee;
  const rows = [
    `<tr class="fee-total"><td>平日 總費用${f.est ? '（估）' : ''}</td><td class="price-wd">$ ${f.weekday.toLocaleString()}</td></tr>`,
    `<tr><td>假日 總費用${f.est ? '（估）' : ''}</td><td class="price">$ ${f.weekend.toLocaleString()}</td></tr>`,
  ];
  if (f.member != null) rows.push(`<tr><td>會員／記名價</td><td>$ ${f.member.toLocaleString()}</td></tr>`);
  if (f.early != null) rows.push(`<tr><td>早鳥價</td><td>$ ${f.early.toLocaleString()}</td></tr>`);
  el.innerHTML = `
    <div class="detail">
      <h4>💰 詳細費用（每人）</h4>
      <table class="fee-table">
        ${rows.join('')}
      </table>
      <div style="font-size:11px;color:#98a69d;margin:-2px 0 8px;">
        費用含果嶺費、桿弟費、球車費及雜支（18 洞）${f.varies ? '；實際依時段計價，此為概估' : ''}${f.est ? '；無公開行情，為估計值' : ''}
      </div>
      <h4>📋 預訂方式</h4>
      <div class="booking-line">☎️ <a href="tel:${g.booking.phone.replace(/-/g, '')}">${g.booking.phone}</a></div>
      ${web}
      <div class="booking-line">${platforms}</div>
      ${g.note ? `<div class="booking-line" style="color:#6b7a71;margin-top:6px;">📝 ${g.note}</div>` : ''}
      <h4 style="margin-top:8px;">🌤️ ${g.city}${g.district} 天氣</h4>
      <div class="weather-slot"></div>
    </div>
  `;
  loadWeatherInto(el.querySelector('.weather-slot'), g);
}

// ========== 事件綁定（選任何條件即自動搜尋）==========
document.querySelectorAll('input[name="day"]').forEach(r => r.addEventListener('change', doSearch));
citySel.addEventListener('change', doSearch);
document.getElementById('priceMin').addEventListener('input', doSearch);
document.getElementById('priceMax').addEventListener('input', doSearch);
document.querySelectorAll('#holesFilter input, #typeFilter input').forEach(c => c.addEventListener('change', doSearch));
document.getElementById('resetBtn').addEventListener('click', () => {
  regionSel.value = ''; citySel.innerHTML = '<option value="">全部縣市</option>';
  document.getElementById('priceMin').value = '';
  document.getElementById('priceMax').value = '';
  budgetInput.value = budgetInput.max; updateBudgetLabel();
  document.querySelectorAll('#holesFilter input, #typeFilter input').forEach(c => c.checked = true);
  document.querySelector('input[name="day"][value="weekday"]').checked = true;
  doSearch();
});

// 初始顯示全部（依平日總費用排序）
doSearch();
