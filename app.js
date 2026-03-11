const BEACH_SELECT = document.getElementById('beach-select');
const LOADING = document.getElementById('loading');
const ERROR = document.getElementById('error');
const CONDITIONS = document.getElementById('conditions');
const DETAIL_SPOT_NAME = document.getElementById('detail-spot-name');
const ERROR_MESSAGE = document.querySelector('.error-message');

const MARINE_API = 'https://marine-api.open-meteo.com/v1/marine';
const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';

const METERS_TO_FEET = 3.28084;
const KMH_TO_MPH = 0.621371;

const CARDINAL_DIRECTIONS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW'
];

let selectedBeachId = null;
let chartInstance = null;
let conditionsShownAt = 0;
let map = null;
let mapMarkers = {};

const BEACHES = {
  malibu: { id: 'malibu', name: 'Malibu (Surfrider Beach)', lat: 34.0333, lon: -118.6742, region: 'California' },
  trestles: { id: 'trestles', name: 'Trestles (Lower Trestles)', lat: 33.3823, lon: -117.5989, region: 'California' },
  'old-mans': { id: 'old-mans', name: "Old Man's (San Onofre)", lat: 33.3768, lon: -117.5815, region: 'California' },
  cstreet: { id: 'cstreet', name: 'C Street (Ventura)', lat: 34.2747, lon: -119.2976, region: 'California' },
  'pacific-beach': { id: 'pacific-beach', name: 'Pacific Beach (San Diego)', lat: 32.7157, lon: -117.1611, region: 'California' },
  tourmaline: { id: 'tourmaline', name: 'Tourmaline (San Diego)', lat: 32.8058, lon: -117.2628, region: 'California' },
  'law-street': { id: 'law-street', name: 'Law Street (San Diego)', lat: 32.8016, lon: -117.2600, region: 'California' },
  windansea: { id: 'windansea', name: 'Windansea (San Diego)', lat: 32.8306, lon: -117.2803, region: 'California' },
  'pleasure-point': { id: 'pleasure-point', name: 'Pleasure Point (Santa Cruz)', lat: 36.9619, lon: -122.0252, region: 'California' },
  mavericks: { id: 'mavericks', name: 'Mavericks (Half Moon Bay)', lat: 37.4919, lon: -122.4969, region: 'California' },
  pipeline: { id: 'pipeline', name: 'Banzai Pipeline (North Shore)', lat: 21.6640, lon: -158.0539, region: 'Hawaii' },
  waikiki: { id: 'waikiki', name: 'Waikiki Beach', lat: 21.2761, lon: -157.8272, region: 'Hawaii' },
  canoes: { id: 'canoes', name: 'Canoes (Waikiki)', lat: 21.2793, lon: -157.8294, region: 'Hawaii' },
  rockaway: { id: 'rockaway', name: 'Rockaway Beach (NYC)', lat: 40.7001, lon: -73.9950, region: 'East Coast' },
  'fort-lauderdale': { id: 'fort-lauderdale', name: 'Fort Lauderdale Beach', lat: 26.1224, lon: -80.1373, region: 'East Coast' }
};

function degreesToCardinal(deg) {
  if (deg == null) return '—';
  const idx = Math.round(deg / 22.5) % 16;
  return CARDINAL_DIRECTIONS[idx];
}

function metersToFeet(m) {
  if (m == null) return null;
  return (m * METERS_TO_FEET).toFixed(1);
}

function kmhToMph(kmh) {
  if (kmh == null) return null;
  return (kmh * KMH_TO_MPH).toFixed(1);
}

function getSurfQuality(waveHeightFt, swellPeriod, windSpeedMph, swellDir, windDir) {
  const wave = parseFloat(waveHeightFt) || 0;
  const period = parseFloat(swellPeriod) || 0;
  const wind = parseFloat(windSpeedMph) || 0;

  let score = 0;
  const reasons = [];

  if (wave >= 2 && wave <= 8) {
    score += 2;
    reasons.push('Good wave size');
  } else if (wave >= 1 && wave < 2) {
    score += 1;
    reasons.push('Small but surfable');
  } else if (wave > 8) {
    reasons.push('Very large — experts only');
  } else {
    reasons.push('Flat or tiny');
  }

  if (period >= 12) {
    score += 2;
    reasons.push('Clean swell');
  } else if (period >= 8) {
    score += 1;
    reasons.push('Decent period');
  } else if (period > 0) {
    reasons.push('Choppy (short period)');
  }

  if (wind <= 8) {
    score += 2;
    reasons.push('Light wind');
  } else if (wind <= 15) {
    score += 1;
    reasons.push('Moderate wind');
  } else {
    reasons.push('Windy');
  }

  if (score >= 5) {
    return { level: 'good', title: 'Good to go', desc: reasons.join(' • '), icon: '🏄' };
  }
  if (score >= 3) {
    return { level: 'fair', title: 'Fair conditions', desc: reasons.join(' • '), icon: '🌤️' };
  }
  return { level: 'poor', title: 'Not ideal', desc: reasons.join(' • '), icon: '🌊' };
}

const FETCH_TIMEOUT_MS = 15000;

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timeout);
  }
}

const USE_PROXY = true;

async function fetchConditions(lat, lon, pastDays = 30) {
  if (USE_PROXY) {
    const proxyUrl = `/api/conditions?lat=${lat}&lon=${lon}&past_days=${pastDays}`;
    const res = await fetchWithTimeout(proxyUrl);
    if (!res.ok) throw new Error(`API: ${res.status}`);
    const data = await res.json();
    return data;
  }

  const params = (api, extra) => {
    const base = `latitude=${lat}&longitude=${lon}&timezone=auto`;
    return `${api}?${base}&${extra}`;
  };

  const marineUrl = params(MARINE_API, [
    'current=wave_height,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period',
    'hourly=wave_height,swell_wave_height,swell_wave_period,swell_wave_direction',
    'forecast_days=1',
    'cell_selection=nearest'
  ].join('&'));

  const weatherUrl = params(WEATHER_API, [
    'current=wind_speed_10m,wind_direction_10m',
    'hourly=wind_speed_10m,wind_direction_10m',
    'forecast_days=1'
  ].join('&'));

  const [marineRes, weatherRes] = await Promise.all([
    fetchWithTimeout(marineUrl),
    fetchWithTimeout(weatherUrl)
  ]);

  if (!marineRes.ok) throw new Error(`Marine API: ${marineRes.status}`);
  if (!weatherRes.ok) throw new Error(`Weather API: ${weatherRes.status}`);

  const [marine, weather] = await Promise.all([
    marineRes.json(),
    weatherRes.json()
  ]);

  if (marine.error) throw new Error(marine.reason || 'Marine API error');
  if (weather.error) throw new Error(weather.reason || 'Weather API error');

  return { marine, weather };
}

function renderConditions(data, beachName) {
  const { marine, weather } = data;

  const waveHeightM = marine.current?.wave_height ?? marine.hourly?.wave_height?.[0];
  const swellHeightM = marine.current?.swell_wave_height ?? marine.hourly?.swell_wave_height?.[0];
  const swellPeriod = marine.current?.swell_wave_period ?? marine.hourly?.swell_wave_period?.[0];
  const swellDir = marine.current?.swell_wave_direction ?? marine.hourly?.swell_wave_direction?.[0];
  const windSpeedKmh = weather.current?.wind_speed_10m ?? weather.hourly?.wind_speed_10m?.[0];
  const windDir = weather.current?.wind_direction_10m ?? weather.hourly?.wind_direction_10m?.[0];

  const waveHeightFtRaw = metersToFeet(waveHeightM ?? swellHeightM);
  const waveHeightFt = waveHeightFtRaw != null ? parseFloat(waveHeightFtRaw) : null;
  const swellHeightFtRaw = metersToFeet(swellHeightM);
  const swellHeightFt = swellHeightFtRaw != null ? parseFloat(swellHeightFtRaw) : null;
  const swellPeriodNum = swellPeriod != null ? parseFloat(swellPeriod) : null;
  const windSpeedMphRaw = kmhToMph(windSpeedKmh);
  const windSpeedMph = windSpeedMphRaw != null ? parseFloat(windSpeedMphRaw) : null;

  const dailyWaveMax = marine.daily?.wave_height_max;
  const maxWaveM = dailyWaveMax?.length ? Math.max(...dailyWaveMax.filter(Boolean)) : null;
  const maxWaveFt = maxWaveM != null ? parseFloat(metersToFeet(maxWaveM)) : 8;

  const dailySwellMax = marine.daily?.swell_wave_height_max;
  const maxSwellM = dailySwellMax?.length ? Math.max(...dailySwellMax.filter(Boolean)) : null;
  const maxSwellFt = maxSwellM != null ? parseFloat(metersToFeet(maxSwellM)) : 6;

  const dailyPeriodMax = marine.daily?.swell_wave_period_max;
  const maxPeriod = dailyPeriodMax?.length ? Math.max(...dailyPeriodMax.filter(Boolean)) : null;
  const maxSwellPeriod = maxPeriod != null ? parseFloat(maxPeriod) : 20;

  const dailyWindMax = weather.daily?.wind_speed_10m_max;
  const maxWindKmh = dailyWindMax?.length ? Math.max(...dailyWindMax.filter(Boolean)) : null;
  const maxWindMph = maxWindKmh != null ? parseFloat(kmhToMph(maxWindKmh)) : 25;

  DETAIL_SPOT_NAME.textContent = beachName;
  document.getElementById('wave-height').textContent = Number.isFinite(waveHeightFt) ? waveHeightFt.toFixed(1) : '—';
  document.getElementById('swell-height').textContent = Number.isFinite(swellHeightFt) ? swellHeightFt.toFixed(1) : '—';
  document.getElementById('swell-period').textContent = swellPeriod != null ? swellPeriod.toFixed(1) : '—';
  document.getElementById('swell-direction').textContent = degreesToCardinal(swellDir);
  document.getElementById('wind-speed').textContent = windSpeedMph != null ? windSpeedMph.toFixed(1) : '—';
  document.getElementById('wind-direction').textContent = degreesToCardinal(windDir);

  function updateSlider(fillId, caretId, maxId, current, scaleMax, unit, minScale = 1) {
    const fill = document.getElementById(fillId);
    const caret = document.getElementById(caretId);
    const maxEl = document.getElementById(maxId);
    const scale = Math.max(scaleMax, current ?? 0, minScale);
    const pct = scale > 0 && Number.isFinite(current) ? Math.min((current / scale) * 100, 100) : 0;
    fill.style.width = `${pct}%`;
    caret.style.left = `${pct}%`;
    maxEl.textContent = scale.toFixed(1) + unit;
  }

  updateSlider('wave-slider-fill', 'wave-slider-caret', 'wave-slider-max', waveHeightFt, maxWaveFt, ' ft', 2);
  updateSlider('swell-slider-fill', 'swell-slider-caret', 'swell-slider-max', swellHeightFt, maxSwellFt, ' ft', 1);
  updateSlider('swell-period-slider-fill', 'swell-period-slider-caret', 'swell-period-slider-max', swellPeriodNum, maxSwellPeriod, ' sec', 5);
  updateSlider('wind-slider-fill', 'wind-slider-caret', 'wind-slider-max', windSpeedMph, maxWindMph, ' mph', 5);

  const swellArrow = document.getElementById('swell-arrow');
  const windArrow = document.getElementById('wind-arrow');
  swellArrow.style.setProperty('--deg', swellDir != null ? `${swellDir}deg` : '0deg');
  windArrow.style.setProperty('--deg', windDir != null ? `${windDir}deg` : '0deg');

  const quality = getSurfQuality(waveHeightFt, swellPeriod, windSpeedMph, swellDir, windDir);
  const banner = document.getElementById('quality-banner');
  banner.className = `quality-banner ${quality.level}`;
  document.getElementById('quality-icon').textContent = quality.icon;
  document.getElementById('quality-title').textContent = quality.title;
  document.getElementById('quality-desc').textContent = quality.desc;

  const strip = document.getElementById('forecast-strip');
  strip.innerHTML = '';

  const now = new Date();
  const times = marine.hourly?.time ?? [];
  const waves = marine.hourly?.wave_height ?? marine.hourly?.swell_wave_height ?? [];
  const windSpeeds = weather.hourly?.wind_speed_10m ?? [];

  let added = 0;
  for (let i = 0; i < times.length && added < 12; i++) {
    const timeStr = times[i];
    const hourDate = new Date(timeStr);
    if (hourDate < now) continue;

    const hour = document.createElement('div');
    hour.className = 'forecast-hour';
    hour.innerHTML = `
      <div class="time">${hourDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
      <div class="wave">${metersToFeet(waves[i]) ?? '—'} ft</div>
      <div class="wind">${kmhToMph(windSpeeds[i]) ?? '—'} mph</div>
    `;
    strip.appendChild(hour);
    added++;
  }
  requestAnimationFrame(() => updateForecastScrollArrows());
}

function updateForecastScrollArrows() {
  const strip = document.getElementById('forecast-strip');
  const leftBtn = document.getElementById('forecast-scroll-left');
  const rightBtn = document.getElementById('forecast-scroll-right');
  if (!strip || !leftBtn || !rightBtn) return;

  const hasOverflow = strip.scrollWidth > strip.clientWidth;
  if (!hasOverflow) {
    leftBtn.hidden = true;
    rightBtn.hidden = true;
    return;
  }

  const showLeft = strip.scrollLeft > 0;
  const showRight = strip.scrollLeft < strip.scrollWidth - strip.clientWidth - 1;
  leftBtn.hidden = !showLeft;
  rightBtn.hidden = !showRight;
}

function setupForecastScrollArrows() {
  const strip = document.getElementById('forecast-strip');
  const leftBtn = document.getElementById('forecast-scroll-left');
  const rightBtn = document.getElementById('forecast-scroll-right');
  if (!strip || !leftBtn || !rightBtn) return;

  const scrollAmount = () => Math.round(strip.clientWidth * 0.75);

  leftBtn.addEventListener('click', () => {
    strip.scrollBy({ left: -scrollAmount(), behavior: 'smooth' });
  });
  rightBtn.addEventListener('click', () => {
    strip.scrollBy({ left: scrollAmount(), behavior: 'smooth' });
  });

  strip.addEventListener('scroll', () => updateForecastScrollArrows());
  window.addEventListener('resize', () => updateForecastScrollArrows());
}

function showLoading(show) {
  LOADING.hidden = !show;
  ERROR.hidden = true;
}

function showError(msg) {
  LOADING.hidden = true;
  ERROR.hidden = false;
  CONDITIONS.hidden = true;
  ERROR_MESSAGE.textContent = msg;
}

function showConditions() {
  LOADING.hidden = true;
  ERROR.hidden = true;
  CONDITIONS.hidden = false;
  conditionsShownAt = Date.now();
}

async function loadBeach(beachId) {
  const beach = BEACHES[beachId];
  if (!beach) return;

  if (window.location.protocol === 'file:') {
    showError('Run with: python3 server.py — then open http://localhost:3333');
    return;
  }

  selectedBeachId = beachId;
  BEACH_SELECT.value = beachId;
  localStorage.setItem('surftracker_last_beach', beachId);
  showLoading(true);
  DETAIL_SPOT_NAME.textContent = beach.name;

  if (map) {
    map.setView([beach.lat, beach.lon], 12);
  }

  try {
    const data = await fetchConditions(beach.lat, beach.lon);
    renderConditions(data, beach.name);
    showConditions();
  } catch (err) {
    let msg = err.message || 'Failed to load conditions';
    if (err.name === 'AbortError') msg = 'Request timed out. Please try again.';
    else if (msg === 'Failed to fetch') msg = 'Network error — check your connection or try running from a local server.';
    showError(msg);
  } finally {
    showLoading(false);
  }
}

const METRIC_CONFIG = {
  wave_height: {
    source: 'marine',
    key: 'wave_height',
    convert: (v) => v != null ? parseFloat(metersToFeet(v)) : null,
    unit: 'ft'
  },
  swell_height: {
    source: 'marine',
    key: 'swell_wave_height',
    convert: (v) => v != null ? parseFloat(metersToFeet(v)) : null,
    unit: 'ft'
  },
  swell_period: {
    source: 'marine',
    key: 'swell_wave_period',
    convert: (v) => v,
    unit: 'sec'
  },
  swell_direction: {
    source: 'marine',
    key: 'swell_wave_direction',
    convert: (v) => v,
    unit: '°'
  },
  wind_speed: {
    source: 'weather',
    key: 'wind_speed_10m',
    convert: (v) => v != null ? parseFloat(kmhToMph(v)) : null,
    unit: 'mph'
  },
  wind_direction: {
    source: 'weather',
    key: 'wind_direction_10m',
    convert: (v) => v,
    unit: '°'
  }
};

function getChartData(data, metric) {
  const config = METRIC_CONFIG[metric];
  if (!config) return { labels: [], values: [] };
  const source = data[config.source];
  const times = source?.hourly?.time ?? [];
  const raw = source?.hourly?.[config.key] ?? [];
  const values = times.map((_, i) => config.convert(raw[i]));
  const labels = times.map(t => {
    const d = new Date(t);
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  });
  return { labels, values };
}

function renderChart(canvas, data, metric, label, unit) {
  const { labels, values } = getChartData(data, metric);
  if (chartInstance) chartInstance.destroy();

  Chart.defaults.color = '#64748b';
  Chart.defaults.borderColor = '#e2e8f0';

  chartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: `${label} (${unit})`,
        data: values,
        borderColor: '#0ea5e9',
        backgroundColor: 'rgba(14, 165, 233, 0.1)',
        fill: true,
        tension: 0.3,
        pointRadius: 2,
        pointHoverRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: {
          ticks: { maxTicksLimit: 8 }
        },
        y: {
          beginAtZero: true
        }
      }
    }
  });
}

async function openChartModal(metric, label, unit) {
  const beach = selectedBeachId ? BEACHES[selectedBeachId] : null;
  if (!beach) return;

  const modal = document.getElementById('chart-modal');
  const title = document.getElementById('chart-modal-title');
  const canvas = document.getElementById('chart-canvas');
  const windowBtns = document.querySelectorAll('.chart-window-btn');

  title.textContent = `${label} — ${beach.name}`;
  modal.hidden = false;

  let currentDays = 7;
  windowBtns.forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.days) === currentDays);
  });

  const loadChart = async (days) => {
    try {
      const data = await fetchConditions(beach.lat, beach.lon, days);
      renderChart(canvas, data, metric, label, unit);
    } catch (err) {
      console.error(err);
    }
  };

  await loadChart(currentDays);

  windowBtns.forEach(btn => {
    btn.onclick = async () => {
      currentDays = parseInt(btn.dataset.days);
      windowBtns.forEach(b => b.classList.toggle('active', parseInt(b.dataset.days) === currentDays));
      await loadChart(currentDays);
    };
  });
}

function closeChartModal() {
  document.getElementById('chart-modal').hidden = true;
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
}

setupForecastScrollArrows();

BEACH_SELECT.addEventListener('change', (e) => {
  const id = e.target.value;
  if (id && BEACHES[id]) loadBeach(id);
});

document.getElementById('chart-modal-close').addEventListener('click', closeChartModal);
document.querySelector('.chart-modal-backdrop').addEventListener('click', closeChartModal);

document.querySelectorAll('.stat-card-clickable').forEach(card => {
  card.addEventListener('click', (e) => {
    if (e.target.closest('.stat-tip')) return;
    if (Date.now() - conditionsShownAt < 400) return;
    if (CONDITIONS.hidden) return;
    const metric = card.dataset.metric;
    const label = card.dataset.label;
    const unit = card.dataset.unit;
    if (metric && label) openChartModal(metric, label, unit);
  });
});

document.querySelectorAll('.stat-tip').forEach(tip => {
  tip.addEventListener('click', e => e.stopPropagation());
});

function initMap() {
  const mapEl = document.getElementById('map');
  if (!mapEl || typeof L === 'undefined') return;

  // Initialize centered roughly on San Diego
  map = L.map('map').setView([32.8, -117.2], 10);

  // Add a nice light basemap
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://carto.com/">CARTO</a>'
  }).addTo(map);

  const beachIcon = L.divIcon({
    className: 'custom-map-marker',
    html: '🌊',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

  const bounds = L.latLngBounds();

  Object.values(BEACHES).forEach(beach => {
    const marker = L.marker([beach.lat, beach.lon], { icon: beachIcon })
      .addTo(map)
      .bindTooltip(beach.name, {
        direction: 'top',
        offset: [0, -10],
        className: 'custom-map-tooltip'
      });

    marker.on('click', () => {
      loadBeach(beach.id);
      document.getElementById('conditions').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    mapMarkers[beach.id] = marker;
    bounds.extend([beach.lat, beach.lon]);
  });
}

initMap();

// Load last selected beach on startup
const lastBeachId = localStorage.getItem('surftracker_last_beach');
if (lastBeachId && BEACHES[lastBeachId]) {
  loadBeach(lastBeachId);
} else if (map) {
  // If no previous beach, focus map on San Diego area initially
  map.setView([32.8, -117.2], 10);
}
