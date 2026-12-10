// Weather (§3.2, §6.1, §7.4, §3.7): Open-Meteo fetch + 60-min cache, outfit-window summary,
// sun-protection times, manual override and Melbourne monthly-average fallback.
import { getKV, setKV } from './db.js';

const HOURLY = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,uv_index,weather_code,is_day';
export function buildURL(lat, lon) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,wind_gusts_10m,uv_index,weather_code,is_day' +
    `&hourly=${HOURLY}&daily=sunrise,sunset,uv_index_max,temperature_2m_max,temperature_2m_min` +
    '&timezone=Australia/Melbourne&forecast_days=3';
}

const MAX_AGE = 60 * 60e3;
// Returns {payload, fetchedAt, source: 'live'|'cache'} or null when nothing is available.
export async function getWeather({ lat, lon, force = false, fetchImpl = fetch } = {}) {
  const cached = await getKV('weatherCache');
  const fresh = cached && cached.lat === lat && cached.lon === lon && Date.now() - cached.fetchedAt < MAX_AGE;
  if (fresh && !force) return { ...cached, source: 'cache' };
  try {
    const r = await fetchImpl(buildURL(lat, lon));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const payload = await r.json();
    const rec = { lat, lon, fetchedAt: Date.now(), payload };
    await setKV('weatherCache', rec);
    return { ...rec, source: 'live' };
  } catch {
    return cached ? { ...cached, source: 'cache', stale: true } : null;
  }
}

export const WINDOWS = { day: [7, 22], morning: [6, 12], afternoon: [12, 18], evening: [17, 23] };
export function windowHours(name, { lateHome = false, custom } = {}) {
  const w = name === 'custom' && custom ? [...custom] : [...(WINDOWS[name] || WINDOWS.day)];
  if (lateHome) w[1] = 24;
  return w;
}

const pad = (n) => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Summarise the outfit window from an Open-Meteo payload (§6.1). `date` = YYYY-MM-DD.
export function summarise(payload, { date, window = [7, 22], nowHour = null, uvSun = 3 } = {}) {
  const H = payload.hourly;
  const hours = [];
  H.time.forEach((t, i) => {
    if (!t.startsWith(date)) return;
    const h = Number(t.slice(11, 13));
    if (h < window[0] || h > window[1] || (nowHour !== null && h < nowHour)) return;
    hours.push({ h, temp: H.temperature_2m[i], feels: H.apparent_temperature[i], rain: H.precipitation_probability?.[i] ?? 0, precip: H.precipitation?.[i] ?? 0, wind: H.wind_speed_10m?.[i] ?? 0, gust: H.wind_gusts_10m?.[i] ?? 0, uv: H.uv_index?.[i] ?? 0, code: H.weather_code?.[i] ?? 0, isDay: H.is_day?.[i] ?? 1 });
  });
  if (!hours.length) return null;
  const di = payload.daily.time.indexOf(date);
  const sunset = di >= 0 ? payload.daily.sunset[di] : null;
  const sunsetH = sunset ? Number(sunset.slice(11, 13)) + Number(sunset.slice(14, 16)) / 60 : 20;
  return finish(hours, {
    sunrise: di >= 0 ? payload.daily.sunrise[di].slice(11) : null, sunset: sunset ? sunset.slice(11) : null,
    pastSunset: window[1] > sunsetH, tempMax: di >= 0 ? payload.daily.temperature_2m_max[di] : null, tempMin: di >= 0 ? payload.daily.temperature_2m_min[di] : null,
    current: payload.current ? { temp: payload.current.temperature_2m, feels: payload.current.apparent_temperature, code: payload.current.weather_code, isDay: payload.current.is_day } : null,
  }, uvSun);
}

function finish(hours, extra, uvSun) {
  const max = (k) => Math.max(...hours.map((x) => x[k]));
  const min = (k) => Math.min(...hours.map((x) => x[k]));
  const sunTimes = [];
  for (const x of hours) {
    if (x.uv < uvSun) continue;
    const last = sunTimes[sunTimes.length - 1];
    if (last && last[1] === x.h - 1) last[1] = x.h; else sunTimes.push([x.h, x.h]);
  }
  return {
    hours, minFeels: min('feels'), maxFeels: max('feels'), startFeels: hours[0].feels, endFeels: hours[hours.length - 1].feels,
    maxRain: max('rain'), maxPrecip: max('precip'), maxGust: max('gust'), peakUV: max('uv'),
    rainFrom: hours.find((x) => x.rain >= 40)?.h ?? null, sunTimes: sunTimes.map(([a, b]) => [a, b + 1]), ...extra,
  };
}

// Manual override (§3.2): temperature slider + rain/wind/UV toggles.
export function manualSummary({ tempC = 15, rain = false, wind = false, uv = false }, window = [7, 22]) {
  const hours = [];
  for (let h = window[0]; h <= Math.min(23, window[1]); h++) hours.push({ h, temp: tempC, feels: tempC, rain: rain ? 80 : 0, precip: rain ? 1 : 0, wind: wind ? 35 : 10, gust: wind ? 55 : 15, uv: uv ? 8 : 1, code: rain ? 61 : 1, isDay: 1 });
  return { ...finish(hours, { manual: true, pastSunset: window[1] >= 20 }, 3) };
}

// No live data and no cache (§3.7): Melbourne monthly average for the date, flagged for a manual check.
export function climateSummary(date, rules, window = [7, 22]) {
  const m = Number(date.slice(5, 7)) - 1;
  const c = rules.climate;
  const hours = [];
  for (let h = window[0]; h <= Math.min(23, window[1]); h++) {
    // ponytail: crude daily curve (min at 6am, max at 3pm); only used when there's no forecast at all.
    const k = Math.max(0, Math.sin(Math.PI * (h - 6) / 18));
    const t = c.min[m] + (c.max[m] - c.min[m]) * k;
    hours.push({ h, temp: t, feels: t, rain: 30, precip: 0, wind: 15, gust: 30, uv: h >= 7 && h <= 19 ? Math.round(c.uvMax[m] * Math.sin(Math.PI * (h - 7) / 12)) : 0, code: 2, isDay: h >= 6 && h <= 20 ? 1 : 0 });
  }
  return { ...finish(hours, { climate: true, pastSunset: window[1] >= 20 }, 3) };
}

const ICONS = [[0, '☀️', 'Clear'], [1, '🌤️', 'Mostly clear'], [2, '⛅', 'Partly cloudy'], [3, '☁️', 'Overcast'], [45, '🌫️', 'Fog'], [51, '🌦️', 'Drizzle'], [61, '🌧️', 'Rain'], [71, '🌨️', 'Snow'], [80, '🌦️', 'Showers'], [95, '⛈️', 'Thunderstorm']];
export function weatherIcon(code = 0, isDay = 1) {
  let r = ICONS[0];
  for (const x of ICONS) if (code >= x[0]) r = x;
  return { icon: !isDay && code <= 1 ? '🌙' : r[1], label: r[2] };
}
export const fmtHour = (h) => (h % 24 === 0 ? '12am' : h % 24 === 12 ? '12pm' : h % 24 > 12 ? `${h % 24 - 12}pm` : `${h % 24}am`);
export const uvBand = (uv) => (uv >= 11 ? 'Extreme' : uv >= 8 ? 'Very high' : uv >= 6 ? 'High' : uv >= 3 ? 'Moderate' : 'Low');
