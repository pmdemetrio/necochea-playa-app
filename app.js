(function () {
  'use strict';

  const CONFIG = window.NECOCHEA_CONFIG;
  if (!CONFIG) {
    console.error('Falta cargar config.js antes de app.js');
    return;
  }

  const HOURS = CONFIG.schedule.hours;
  const COMPASS = [
    'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO',
  ];
  const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // =========================================================================
  // Utilidades meteorológicas y de formato
  // =========================================================================
  function degToCompass(deg) {
    if (deg == null || Number.isNaN(deg)) return '—';
    const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
    return COMPASS[idx];
  }

  function fmtWind(kmh, unit) {
    if (kmh == null || Number.isNaN(kmh)) return '—';
    if (unit === 'kt') return `${Math.round(kmh * 0.539957)} kt`;
    return `${Math.round(kmh)} km/h`;
  }

  function windVal(kmh, unit) {
    return unit === 'kt' ? +(kmh * 0.539957).toFixed(1) : +kmh.toFixed(1);
  }

  function wmoInfo(code, clouds = 0) {
    if (code === 0) return { label: 'Despejado', emoji: '☀️' };
    if (code === 1) return { label: 'Mayormente soleado', emoji: '🌤️' };
    if (code === 2) return { label: 'Parcialmente nublado', emoji: '⛅' };
    if (code === 3) return { label: 'Nublado', emoji: '☁️' };
    if (code >= 45 && code <= 48) return { label: 'Neblina', emoji: '🌫️' };
    if (code >= 51 && code <= 57) return { label: 'Llovizna', emoji: '🌦️' };
    if (code >= 61 && code <= 67) return { label: 'Lluvia', emoji: '🌧️' };
    if (code >= 80 && code <= 82) return { label: 'Chaparrones', emoji: '🌧️' };
    if (code >= 95) return { label: 'Tormenta', emoji: '⛈️' };
    if (clouds >= 75) return { label: 'Nublado', emoji: '☁️' };
    if (clouds >= 35) return { label: 'Parcialmente nublado', emoji: '⛅' };
    return { label: 'Soleado', emoji: '☀️' };
  }

  function getModelLabel(key) {
    if (key === 'consensus') return CONFIG.openMeteo.consensusMeta.shortLabel;
    return CONFIG.openMeteo.models[key]?.shortLabel || key.toUpperCase();
  }

  function getArgentinaNow() {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: CONFIG.location.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date());
      const get = (t) => parts.find((p) => p.type === t)?.value || '00';
      return {
        date: `${get('year')}-${get('month')}-${get('day')}`,
        hour: parseInt(get('hour'), 10),
        minute: parseInt(get('minute'), 10),
      };
    } catch {
      const d = new Date();
      return {
        date: d.toISOString().slice(0, 10),
        hour: d.getHours(),
        minute: d.getMinutes(),
      };
    }
  }

  function formatDateMeta(dateStr, idx) {
    const dObj = new Date(`${dateStr}T12:00:00`);
    const dn = DAY_NAMES[dObj.getDay()];
    const dd = dObj.getDate();
    const mn = MONTH_NAMES[dObj.getMonth()];
    const label = idx === 0 ? 'Hoy' : idx === 1 ? 'Mañana' : dn;
    const short = idx === 0 ? `Hoy ${dd}` : idx === 1 ? `Mañ. ${dd}` : `${dn} ${dd}`;
    const full = `${idx === 0 ? 'Hoy, ' : idx === 1 ? 'Mañana, ' : ''}${dn} ${dd} ${mn} ${dObj.getFullYear()}`;
    return { label, short, full };
  }

  // =========================================================================
  // Motor del Índice de Playa (pesos leídos de config.js)
  // =========================================================================
  function scoreHour(hr, prefs) {
    const W = CONFIG.beachIndex.weights;
    let score = W.baseScore;

    // 1. Temperatura
    if (hr.temp < prefs.minTemp) {
      score -= Math.min(W.temp.maxColdPenalty, (prefs.minTemp - hr.temp) * W.temp.coldPenaltyPerDeg);
    } else if (hr.temp >= W.temp.idealMin && hr.temp <= W.temp.idealMax) {
      score += W.temp.idealBonus;
    } else if (hr.temp > W.temp.idealMax) {
      score -= Math.min(W.temp.maxHotPenalty, (hr.temp - W.temp.idealMax) * W.temp.hotPenaltyPerDeg);
    }

    // 2. Probabilidad de lluvia
    if (hr.rain > prefs.maxRain) {
      score -= Math.min(W.rain.maxPenalty, W.rain.overLimitBase + (hr.rain - prefs.maxRain) * W.rain.overLimitPerPct);
    } else {
      score -= hr.rain * W.rain.lowPenaltyFactor;
    }

    // 3. Viento medio
    if (hr.wind > prefs.maxWind) {
      score -= Math.min(W.wind.maxPenalty, W.wind.overLimitBase + (hr.wind - prefs.maxWind) * W.wind.overLimitPerKmh);
    } else if (hr.wind > W.wind.softThreshold) {
      score -= (hr.wind - W.wind.softThreshold) * W.wind.softPenaltyPerKmh;
    }

    // 4. Ráfagas
    const gustExcess = Math.max(0, (hr.gust ?? hr.wind) - hr.wind - W.gusts.excessThreshold);
    const strongGust = Math.max(0, (hr.gust ?? hr.wind) - W.gusts.strongGustThreshold);
    const gustPenalty = Math.min(
      W.gusts.maxPenalty,
      gustExcess * W.gusts.excessPenaltyFactor + strongGust * W.gusts.strongPenaltyFactor
    );
    score -= gustPenalty;

    // 5. Dirección del viento (Necochea: penaliza S/SE/SO frente a NO/N/O)
    const dirCard = degToCompass(hr.dir);
    const isOffshore = W.direction.offshoreDirs.includes(dirCard);
    const isOnshoreCold = W.direction.onshoreColdDirs.includes(dirCard);

    if (prefs.dirPref === 'coast_default') {
      if (isOffshore) {
        score += W.direction.coastDefault.offshoreBonus;
      } else if (isOnshoreCold) {
        score -= hr.wind >= W.direction.coastDefault.onshoreStrongWindKmh
          ? W.direction.coastDefault.onshoreStrongPenalty
          : W.direction.coastDefault.onshoreLightPenalty;
      }
    } else if (prefs.dirPref === 'offshore') {
      score += isOffshore ? W.direction.offshoreMode.matchBonus : -W.direction.offshoreMode.mismatchPenalty;
    } else if (prefs.dirPref === 'onshore') {
      score += isOnshoreCold ? W.direction.onshoreMode.matchBonus : -W.direction.onshoreMode.mismatchPenalty;
    }

    // 6. Nubosidad
    const clouds = hr.clouds ?? 0;
    if (clouds <= W.clouds.clearMax) score += W.clouds.clearBonus;
    else if (clouds >= W.clouds.overcastMin) score -= W.clouds.overcastPenalty;
    else if (clouds >= W.clouds.moderateMin) score -= W.clouds.moderatePenalty;

    // 7. Horario fuera de franja habitual de playa
    if (hr.hour < CONFIG.schedule.beachWindowHours.min || hr.hour > CONFIG.schedule.beachWindowHours.max) {
      score -= W.offPeakHoursPenalty;
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function scoreBadge(score) {
    const T = CONFIG.beachIndex.thresholds;
    if (score >= T.optimal) {
      return {
        label: 'Óptima',
        cls: 'badge-optimal',
        dot: 'bg-[#1e6b52]',
      };
    }
    if (score >= T.acceptable) {
      return {
        label: 'Aceptable',
        cls: 'badge-acceptable',
        dot: 'bg-[#c68328]',
      };
    }
    return {
      label: 'Evitar',
      cls: 'badge-avoid',
      dot: 'bg-[#b33a3a]',
    };
  }

  function findBestWindow(day, prefs, duration = 3) {
    const { min, max } = CONFIG.schedule.beachWindowHours;
    const beachHours = day.hourly.filter((h) => h.hour >= min && h.hour <= max);
    const len = Math.min(duration, beachHours.length);
    if (!len) return null;

    let best = null;
    for (let i = 0; i <= beachHours.length - len; i++) {
      const slice = beachHours.slice(i, i + len);
      const scores = slice.map((h) => scoreHour(h, prefs));
      const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / slice.length);
      if (!best || avgScore > best.avgScore) {
        best = {
          start: slice[0].hour,
          end: slice[slice.length - 1].hour + 1,
          avgScore,
          avgTemp: Math.round(slice.reduce((a, b) => a + b.temp, 0) / slice.length),
          avgWind: Math.round(slice.reduce((a, b) => a + b.wind, 0) / slice.length),
          maxGust: Math.max(...slice.map((x) => x.gust)),
          maxRain: Math.max(...slice.map((x) => x.rain)),
          avgClouds: Math.round(slice.reduce((a, b) => a + (b.clouds ?? 0), 0) / slice.length),
          dir: degToCompass(slice[Math.floor(slice.length / 2)].dir),
          hours: slice.map((x) => x.hour),
        };
      }
    }
    return best;
  }

  function xClouds(x) {
    return x.clouds ?? 0;
  }

  // =========================================================================
  // Datos: fallback local, caché en localStorage, Open-Meteo y consenso
  // =========================================================================
  function buildConsensus(modelsMap) {
    const validLists = Object.values(modelsMap).filter((arr) => Array.isArray(arr) && arr.length > 0);
    if (!validLists.length) return [];

    return validLists[0].map((day, di) => {
      const hourly = day.hourly.map((hr, hi) => {
        const vals = validLists
          .map((list) => list[di]?.hourly?.[hi])
          .filter(Boolean);
        const avg = (key) => vals.reduce((a, b) => a + (b[key] ?? 0), 0) / vals.length;

        // Media circular para la dirección del viento (evita error cerca de 0°/360°)
        let sinSum = 0;
        let cosSum = 0;
        vals.forEach((v) => {
          const rad = ((v.dir ?? 0) * Math.PI) / 180;
          sinSum += Math.sin(rad);
          cosSum += Math.cos(rad);
        });
        const dir = Math.round(((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360);

        return {
          hour: hr.hour,
          temp: Math.round(avg('temp') * 10) / 10,
          rain: Math.round(avg('rain')),
          wind: Math.round(avg('wind')),
          gust: Math.round(avg('gust')),
          clouds: Math.round(avg('clouds')),
          dir,
          code: vals[0].code ?? 0,
        };
      });

      return summarizeDay(day.date, di, hourly);
    });
  }

  function summarizeDay(dateStr, idx, hourly) {
    const meta = formatDateMeta(dateStr, idx);
    const temps = hourly.map((x) => x.temp);
    const avgClouds = Math.round(hourly.reduce((a, b) => a + (b.clouds ?? 0), 0) / hourly.length);
    return {
      date: dateStr,
      ...meta,
      tmax: Math.round(Math.max(...temps)),
      tmin: Math.round(Math.min(...temps)),
      rainPeak: Math.max(...hourly.map((x) => x.rain)),
      wPeak: Math.max(...hourly.map((x) => x.wind)),
      gPeak: Math.max(...hourly.map((x) => x.gust)),
      avgClouds,
      hourly,
    };
  }

  function buildBaselineData() {
    const nowArg = getArgentinaNow();
    const start = new Date(`${nowArg.date}T12:00:00`);
    const templates = [
      { tmax: 26, tmin: 16, rainPeak: 15, wPeak: 28, gPeak: 39, cloudsBase: 25, wDirA: 315, wDirB: 155 },
      { tmax: 24, tmin: 15, rainPeak: 35, wPeak: 30, gPeak: 42, cloudsBase: 55, wDirA: 150, wDirB: 135 },
      { tmax: 28, tmin: 14, rainPeak: 10, wPeak: 22, gPeak: 33, cloudsBase: 18, wDirA: 335, wDirB: 45 },
      { tmax: 22, tmin: 14, rainPeak: 20, wPeak: 26, gPeak: 38, cloudsBase: 45, wDirA: 140, wDirB: 120 },
      { tmax: 27, tmin: 15, rainPeak: 10, wPeak: 21, gPeak: 32, cloudsBase: 20, wDirA: 20, wDirB: 90 },
      { tmax: 29, tmin: 17, rainPeak: 10, wPeak: 24, gPeak: 36, cloudsBase: 22, wDirA: 325, wDirB: 75 },
      { tmax: 28, tmin: 18, rainPeak: 25, wPeak: 26, gPeak: 39, cloudsBase: 40, wDirA: 310, wDirB: 130 },
    ];

    function makeModel(dT, dW, dR) {
      return templates.map((tpl, di) => {
        const dObj = new Date(start.getTime() + di * 86400000);
        const dateStr = dObj.toISOString().slice(0, 10);
        const hourly = HOURS.map((h) => {
          const phase = Math.sin(((h - 6) / 16) * Math.PI);
          const temp = Math.round((tpl.tmin + (tpl.tmax - tpl.tmin) * Math.max(0.15, phase) + dT) * 10) / 10;
          const rain = Math.max(
            0,
            Math.min(100, Math.round((h >= 13 && h <= 17 ? tpl.rainPeak : tpl.rainPeak * 0.35) + dR))
          );
          const windFactor = 0.65 + 0.35 * Math.sin(((h - 6) / 16) * Math.PI);
          const wind = Math.max(6, Math.round(tpl.wPeak * windFactor + dW));
          const gust = Math.max(wind + 5, Math.round(tpl.gPeak * windFactor + dW * 1.1));
          const clouds = Math.max(5, Math.min(95, Math.round(tpl.cloudsBase + (h >= 12 && h <= 16 ? 15 : -5))));
          const dir = h < 13 ? tpl.wDirA : tpl.wDirB;
          const code = rain >= 40 ? 61 : clouds >= 75 ? 3 : clouds >= 35 ? 2 : 0;
          return { hour: h, temp, rain, wind, gust, clouds, dir, code };
        });
        return summarizeDay(dateStr, di, hourly);
      });
    }

    const ecmwf = makeModel(0.0, 0, -3);
    const gfs = makeModel(0.5, 2, 4);
    const icon = makeModel(-0.3, -1, 0);
    return {
      sourceMode: 'baseline',
      updatedLabel: 'Datos de referencia (sin conexión aún)',
      liveModels: { ecmwf: false, gfs: false, icon: false },
      models: {
        ecmwf,
        gfs,
        icon,
        consensus: buildConsensus({ ecmwf, gfs, icon }),
      },
    };
  }

  function parseOpenMeteo(json) {
    const h = json?.hourly;
    if (!h || !Array.isArray(h.time) || !h.time.length) return null;

    const byDate = {};
    h.time.forEach((iso, i) => {
      const date = iso.slice(0, 10);
      const hour = parseInt(iso.slice(11, 13), 10);
      if (!byDate[date]) byDate[date] = [];
      const ws = h.wind_speed_10m?.[i] ?? 15;
      const precip = h.precipitation?.[i] ?? 0;
      const rainProb =
        h.precipitation_probability?.[i] != null
          ? h.precipitation_probability[i]
          : precip > 0.5
          ? 65
          : precip > 0.1
          ? 35
          : 5;
      byDate[date].push({
        hour,
        temp: h.temperature_2m?.[i] ?? 20,
        rain: rainProb,
        wind: ws,
        gust: h.wind_gusts_10m?.[i] ?? ws * 1.35,
        clouds: h.cloud_cover?.[i] ?? 25,
        dir: h.wind_direction_10m?.[i] ?? 0,
        code: h.weather_code?.[i] ?? 0,
      });
    });

    const dates = Object.keys(byDate).sort().slice(0, CONFIG.openMeteo.forecastDays);
    return dates.map((dateStr, idx) => {
      const all = byDate[dateStr];
      const hourly = HOURS.map((hr) => {
        const match = all.find((x) => x.hour === hr) || all[all.length - 1];
        return {
          hour: hr,
          temp: Math.round((match.temp ?? 20) * 10) / 10,
          rain: Math.round(match.rain ?? 0),
          wind: Math.round(match.wind ?? 0),
          gust: Math.round(match.gust ?? match.wind ?? 0),
          clouds: Math.round(match.clouds ?? 0),
          dir: Math.round(match.dir ?? 0),
          code: match.code ?? 0,
        };
      });
      return summarizeDay(dateStr, idx, hourly);
    });
  }

  async function fetchWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchLiveModels() {
    const { lat, lon, timezone } = CONFIG.location;
    const { baseUrl, forecastDays, hourlyVars, models, timeoutMs } = CONFIG.openMeteo;
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      hourly: hourlyVars.join(','),
      timezone,
      forecast_days: String(forecastDays),
    });

    const modelEntries = Object.entries(models);
    const settled = await Promise.allSettled(
      modelEntries.map(async ([key, cfg]) => {
        const json = await fetchWithTimeout(`${baseUrl}?${params.toString()}&models=${cfg.id}`, timeoutMs);
        const parsed = parseOpenMeteo(json);
        if (!parsed || parsed.length < 3) throw new Error('Datos incompletos');
        return [key, parsed];
      })
    );

    const liveOut = {};
    const liveFlags = { ecmwf: false, gfs: false, icon: false };
    settled.forEach((res) => {
      if (res.status === 'fulfilled') {
        const [key, parsed] = res.value;
        liveOut[key] = parsed;
        liveFlags[key] = true;
      }
    });

    const okCount = Object.keys(liveOut).length;
    if (!okCount) return null;

    const fallback = state.weather.models;
    const mergedModels = {
      ecmwf: liveOut.ecmwf || fallback.ecmwf,
      gfs: liveOut.gfs || fallback.gfs,
      icon: liveOut.icon || fallback.icon,
    };
    // Consenso solo con los modelos que respondieron en vivo
    mergedModels.consensus = buildConsensus(liveOut);

    const now = getArgentinaNow();
    const hh = String(now.hour).padStart(2, '0');
    const mm = String(now.minute).padStart(2, '0');
    const payload = {
      sourceMode: 'live',
      updatedAt: Date.now(),
      updatedLabel: `En vivo · ${okCount}/3 modelos · ${hh}:${mm}`,
      liveModels: liveFlags,
      models: mergedModels,
    };
    saveWeatherCache(payload);
    return payload;
  }

  // =========================================================================
  // Estado y persistencia (localStorage)
  // =========================================================================
  function loadSavedState() {
    try {
      const raw = localStorage.getItem(CONFIG.storageKeys.state);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveUserState() {
    try {
      localStorage.setItem(
        CONFIG.storageKeys.state,
        JSON.stringify({
          prefs: state.prefs,
          unit: state.unit,
          model: state.model,
          agenda: state.agenda,
        })
      );
    } catch {
      // ignorar restricciones de almacenamiento
    }
  }

  function loadWeatherCache() {
    try {
      const raw = localStorage.getItem(CONFIG.storageKeys.weatherCache);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.models?.consensus?.length) return null;
      // Si el caché tiene menos de 24 h lo usamos como punto de partida offline
      const ageHours = (Date.now() - (parsed.updatedAt || 0)) / 3600000;
      if (ageHours > 24) return null;
      return {
        ...parsed,
        sourceMode: 'cache',
        updatedLabel: parsed.updatedLabel.replace('En vivo', 'Caché reciente'),
      };
    } catch {
      return null;
    }
  }

  function saveWeatherCache(payload) {
    try {
      localStorage.setItem(CONFIG.storageKeys.weatherCache, JSON.stringify(payload));
    } catch {
      // ignorar
    }
  }

  const saved = loadSavedState();
  const cachedWeather = loadWeatherCache();

  const state = {
    weather: cachedWeather || buildBaselineData(),
    selectedDayIdx: 0,
    model: saved.model || 'consensus',
    unit: saved.unit || 'kmh',
    activeTab: 'overview',
    prefs: { ...CONFIG.beachIndex.defaultPrefs, ...(saved.prefs || {}) },
    agenda: saved.agenda || {},
  };

  function getDayAgenda(dateKey) {
    if (!state.agenda[dateKey]) {
      const map = {};
      HOURS.forEach((h) => {
        map[h] = (h >= 9 && h <= 12) || (h >= 14 && h <= 17) ? 'trabajo' : 'libre';
      });
      state.agenda[dateKey] = map;
    }
    return state.agenda[dateKey];
  }

  // =========================================================================
  // UI Helpers (Banner / Toast)
  // =========================================================================
  function showBanner(text, type = 'info') {
    const banner = document.getElementById('status-banner');
    const textEl = document.getElementById('status-banner-text');
    banner.className = 'rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium shadow-sm flex items-center justify-between gap-3';
    if (type === 'success') {
      banner.classList.add('bg-emerald-50', 'border-emerald-200', 'text-emerald-800');
    } else if (type === 'warning') {
      banner.classList.add('bg-amber-50', 'border-amber-200', 'text-amber-900');
    } else {
      banner.classList.add('bg-sky-50', 'border-sky-200', 'text-sky-900');
    }
    textEl.textContent = text;
    banner.classList.remove('hidden');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  // =========================================================================
  // Renderizado
  // =========================================================================
  let chartTempRain = null;
  let chartWind = null;

  function renderDayStrip(days) {
    const wrap = document.getElementById('day-strip');
    wrap.innerHTML = '';

    days.forEach((d, idx) => {
      const best = findBestWindow(d, state.prefs, state.prefs.duration);
      const badge = scoreBadge(best ? best.avgScore : 0);
      const active = idx === state.selectedDayIdx;
      const winText = best
        ? `${String(best.start).padStart(2, '0')}–${String(best.end).padStart(2, '0')}h`
        : '—';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `shrink-0 w-32 sm:w-36 text-left rounded-lg p-3 border transition ${
        active
          ? 'bg-[#0f2a3d] text-[#faf7f0] border-[#0f2a3d]'
          : 'bg-[#fffdf8] text-[#102436] border-[#ded5c3] hover:border-[#c2542d]'
      }`;
      btn.innerHTML = `
        <div class="flex items-center justify-between gap-1">
          <span class="text-xs font-bold truncate">${d.short}</span>
          <span class="w-2.5 h-2.5 rounded-full shrink-0 ${badge.dot}" title="${badge.label}"></span>
        </div>
        <div class="mt-1.5 flex items-baseline justify-between">
          <span class="font-data text-base font-semibold leading-none">${d.tmax}° <span class="text-xs font-normal ${active ? 'text-[#b7c8d6]' : 'text-[#7c705d]'}">${d.tmin}°</span></span>
          <span class="font-data text-[10px] font-medium px-1.5 py-0.5 rounded ${active ? 'bg-[#faf7f0]/15 text-[#f3c4ad]' : 'bg-[#f2ece0] text-[#4e6171]'}">${winText}</span>
        </div>
        <div class="mt-2 font-data flex items-center justify-between text-[10px] ${active ? 'text-[#cfd9e2]' : 'text-[#6d5f49]'}">
          <span>💧 ${d.rainPeak}%</span>
          <span>💨 ${fmtWind(d.wPeak, state.unit)}</span>
        </div>
      `;
      btn.addEventListener('click', () => {
        state.selectedDayIdx = idx;
        renderAll();
      });
      wrap.appendChild(btn);
    });

    // Sincronizar accesos rápidos Hoy / Mañana
    const btnToday = document.getElementById('btn-quick-today');
    const btnTomorrow = document.getElementById('btn-quick-tomorrow');
    btnToday.className = state.selectedDayIdx === 0
      ? 'px-2.5 py-0.5 rounded-md bg-[#102436] text-[#faf7f0] transition'
      : 'px-2.5 py-0.5 rounded-md text-[#4e6171] hover:text-[#102436] transition';
    btnTomorrow.className = state.selectedDayIdx === 1
      ? 'px-2.5 py-0.5 rounded-md bg-[#102436] text-[#faf7f0] transition'
      : 'px-2.5 py-0.5 rounded-md text-[#4e6171] hover:text-[#102436] transition';
  }

  function renderHero(day, daysCount) {
    const best = findBestWindow(day, state.prefs, state.prefs.duration);
    const badgeEl = document.getElementById('hero-badge');
    const nowArg = getArgentinaNow();

    document.getElementById('hero-day-label').textContent = `${day.full} · ${getModelLabel(state.model)}`;
    document.getElementById('kpi-temp').textContent = `${day.tmax}° / ${day.tmin}°`;
    document.getElementById('kpi-rain').textContent = `${day.rainPeak}%`;
    document.getElementById('kpi-wind').textContent = `${fmtWind(day.wPeak, state.unit)} / ${fmtWind(day.gPeak, state.unit)}`;
    document.getElementById('kpi-clouds').textContent = `${day.avgClouds}%`;

    const T = CONFIG.beachIndex.thresholds;
    if (best && best.avgScore >= T.optimal) {
      badgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-400/20 text-emerald-200 border border-emerald-300/30';
      badgeEl.textContent = `Ventana óptima · ${best.avgScore}/100`;
      document.getElementById('hero-title').textContent = `Mejor playa: ${String(best.start).padStart(2, '0')}:00 – ${String(best.end).padStart(2, '0')}:00`;
      document.getElementById('hero-subtitle').textContent =
        `Prom. ${best.avgTemp}°C · Viento ${fmtWind(best.avgWind, state.unit)} (${best.dir}, ráf. ${fmtWind(best.maxGust, state.unit)}) · Lluvia máx. ${best.maxRain}% · Nubes ${best.avgClouds}%.`;
    } else if (best && best.avgScore >= T.acceptable) {
      badgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-400/20 text-amber-200 border border-amber-300/30';
      badgeEl.textContent = `Ventana aceptable · ${best.avgScore}/100`;
      document.getElementById('hero-title').textContent = `Franja más favorable: ${String(best.start).padStart(2, '0')}:00 – ${String(best.end).padStart(2, '0')}:00`;
      document.getElementById('hero-subtitle').textContent =
        `Condiciones moderadas: ${best.avgTemp}°C · Viento ${fmtWind(best.avgWind, state.unit)} (${best.dir}, ráf. ${fmtWind(best.maxGust, state.unit)}) · Lluvia pico ${best.maxRain}%.`;
    } else {
      badgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-400/20 text-rose-200 border border-rose-300/30';
      badgeEl.textContent = `Día complejo · ${best ? best.avgScore : 0}/100`;
      document.getElementById('hero-title').textContent = best
        ? `Mejor hueco relativo: ${String(best.start).padStart(2, '0')}:00 – ${String(best.end).padStart(2, '0')}:00`
        : 'Sin ventana recomendada';
      document.getElementById('hero-subtitle').textContent =
        `Jornada más apta para trabajar o plan bajo techo: viento pico ${fmtWind(day.wPeak, state.unit)} (ráf. ${fmtWind(day.gPeak, state.unit)}) y lluvia hasta ${day.rainPeak}%.`;
    }

    // Aviso contextual de hora actual (Hoy hacia Mañana)
    const hintEl = document.getElementById('hero-now-hint');
    const nextBtnText = document.getElementById('hero-next-day-text');
    if (state.selectedDayIdx === 0 && daysCount > 1) {
      nextBtnText.textContent = 'Ver cómo viene mañana';
      if (best && day.date === nowArg.date && nowArg.hour >= best.end) {
        hintEl.textContent = 'La mejor franja de hoy ya pasó — revisá mañana para organizarte.';
      } else {
        hintEl.textContent = 'Tocá "Mañana" o cualquier día arriba para planificar con anticipación.';
      }
    } else {
      nextBtnText.textContent = 'Volver a hoy';
      hintEl.textContent = `Planificando ${day.full}.`;
    }
  }

  function renderQuickSlots(day) {
    const grid = document.getElementById('quick-slots-grid');
    grid.innerHTML = '';

    CONFIG.schedule.quickSlots.forEach((slot) => {
      const slice = day.hourly.filter((h) => slot.hours.includes(h.hour));
      if (!slice.length) return;
      const avgScore = Math.round(slice.reduce((s, h) => s + scoreHour(h, state.prefs), 0) / slice.length);
      const avgTemp = Math.round(slice.reduce((s, h) => s + h.temp, 0) / slice.length);
      const avgWind = Math.round(slice.reduce((s, h) => s + h.wind, 0) / slice.length);
      const maxGust = Math.max(...slice.map((h) => h.gust));
      const maxRain = Math.max(...slice.map((h) => h.rain));
      const dir = degToCompass(slice[Math.floor(slice.length / 2)].dir);
      const b = scoreBadge(avgScore);

      const card = document.createElement('div');
      card.className = 'almanac-card rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-2';
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div>
            <p class="font-data text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6d5f49]">${slot.title}</p>
            <h3 class="font-editorial text-base sm:text-lg font-bold text-[#102436]">${slot.range}</h3>
          </div>
          <span class="font-data px-2 py-0.5 rounded text-xs font-semibold border ${b.cls}">${avgScore}/100</span>
        </div>
        <p class="text-xs text-[#4e6171] leading-relaxed">
          <strong class="font-data text-[#c2542d]">${avgTemp}°C</strong> · Viento <span class="font-data">${fmtWind(avgWind, state.unit)} ${dir}</span> (ráf. <span class="font-data">${fmtWind(maxGust, state.unit)}</span>) · Lluvia máx. <span class="font-data">${maxRain}%</span>
        </p>
      `;
      grid.appendChild(card);
    });
  }

  function renderCharts(day) {
    const labels = day.hourly.map((h) => `${String(h.hour).padStart(2, '0')}h`);
    const temps = day.hourly.map((h) => h.temp);
    const rains = day.hourly.map((h) => h.rain);
    const clouds = day.hourly.map((h) => h.clouds ?? 0);
    const winds = day.hourly.map((h) => windVal(h.wind, state.unit));
    const gusts = day.hourly.map((h) => windVal(h.gust, state.unit));
    const uLabel = state.unit === 'kt' ? 'kt' : 'km/h';

    document.getElementById('chart-model-tag-1').textContent = getModelLabel(state.model);
    document.getElementById('chart-model-tag-2').textContent = getModelLabel(state.model);
    document.getElementById('wind-chart-subtitle').textContent = `Intensidad en ${uLabel} y dirección (hover/tap)`;

    const ctx1 = document.getElementById('chart-temp-rain').getContext('2d');
    if (chartTempRain) chartTempRain.destroy();
    chartTempRain = new Chart(ctx1, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'line',
            label: 'Temp. (°C)',
            data: temps,
            borderColor: '#c2542d',
            backgroundColor: 'rgba(194,84,45,0.12)',
            borderWidth: 2.5,
            tension: 0.3,
            fill: false,
            yAxisID: 'y',
            pointRadius: 3,
          },
          {
            type: 'bar',
            label: 'Lluvia (%)',
            data: rains,
            backgroundColor: 'rgba(46,111,149,0.42)',
            borderRadius: 3,
            yAxisID: 'y1',
          },
          {
            type: 'line',
            label: 'Nubosidad (%)',
            data: clouds,
            borderColor: '#9c917e',
            borderDash: [4, 4],
            borderWidth: 1.8,
            tension: 0.3,
            fill: false,
            yAxisID: 'y1',
            pointRadius: 1.5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11, family: 'IBM Plex Mono' } } },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { size: 10, family: 'IBM Plex Mono' }, color: '#6d5f49' },
          },
          y: {
            position: 'left',
            title: { display: true, text: '°C', font: { size: 11, family: 'IBM Plex Mono' }, color: '#6d5f49' },
            ticks: { font: { size: 10, family: 'IBM Plex Mono' }, color: '#4e6171' },
            grid: { color: '#ece5d7' },
          },
          y1: {
            position: 'right',
            min: 0,
            max: 100,
            title: { display: true, text: '%', font: { size: 11, family: 'IBM Plex Mono' }, color: '#6d5f49' },
            ticks: { font: { size: 10, family: 'IBM Plex Mono' }, color: '#4e6171' },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });

    const ctx2 = document.getElementById('chart-wind').getContext('2d');
    if (chartWind) chartWind.destroy();
    chartWind = new Chart(ctx2, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `Viento medio (${uLabel})`,
            data: winds,
            borderColor: '#1b5e63',
            backgroundColor: 'rgba(27,94,99,0.12)',
            borderWidth: 2.5,
            tension: 0.3,
            fill: true,
            pointRadius: 3,
          },
          {
            label: `Ráfagas (${uLabel})`,
            data: gusts,
            borderColor: '#c68328',
            borderDash: [5, 4],
            borderWidth: 2,
            tension: 0.3,
            fill: false,
            pointRadius: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11, family: 'IBM Plex Mono' } } },
          tooltip: {
            callbacks: {
              afterBody: (items) => {
                const idx = items[0]?.dataIndex ?? 0;
                const dir = day.hourly[idx]?.dir;
                return `Dirección: ${degToCompass(dir)} (${dir}°)`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { size: 10, family: 'IBM Plex Mono' }, color: '#6d5f49' },
          },
          y: {
            beginAtZero: true,
            title: { display: true, text: uLabel, font: { size: 11, family: 'IBM Plex Mono' }, color: '#6d5f49' },
            ticks: { font: { size: 10, family: 'IBM Plex Mono' }, color: '#4e6171' },
            grid: { color: '#ece5d7' },
          },
        },
      },
    });
  }

  function renderHourlyTable(day) {
    const tbody = document.getElementById('hourly-tbody');
    tbody.innerHTML = '';
    const nowArg = getArgentinaNow();

    day.hourly.forEach((hr) => {
      const sc = scoreHour(hr, state.prefs);
      const b = scoreBadge(sc);
      const wmo = wmoInfo(hr.code, hr.clouds);
      const isNow = day.date === nowArg.date && hr.hour === nowArg.hour;
      const rainCls = hr.rain >= 30 ? 'text-sky-700 font-bold' : hr.rain > 0 ? 'text-sky-600 font-semibold' : 'text-slate-400';
      const dirCard = degToCompass(hr.dir);
      const isColdWind = CONFIG.beachIndex.weights.direction.onshoreColdDirs.includes(dirCard);

      const tr = document.createElement('tr');
      tr.className = isNow ? 'row-now transition' : 'hover:bg-[#f8f3e9] transition';
      tr.innerHTML = `
        <td class="font-data py-2.5 px-3 sm:px-4 font-semibold text-[#102436] whitespace-nowrap sticky-col">
          ${String(hr.hour).padStart(2, '0')}:00
          ${isNow ? '<span class="ml-1 text-[10px] font-bold uppercase text-[#c2542d]">Ahora</span>' : ''}
        </td>
        <td class="py-2.5 px-3 text-[#2c3f50] whitespace-nowrap">
          <span class="mr-1">${wmo.emoji}</span>
          <span>${wmo.label}</span>
          <span class="font-data ml-1.5 text-[11px] text-[#8a7d68]">${hr.clouds ?? 0}%</span>
        </td>
        <td class="font-data py-2.5 px-3 text-center font-semibold text-[#c2542d] whitespace-nowrap">${hr.temp.toFixed(1)}°C</td>
        <td class="font-data py-2.5 px-3 text-center ${rainCls} whitespace-nowrap">${hr.rain}%</td>
        <td class="font-data py-2.5 px-3 text-center whitespace-nowrap">
          <span class="font-semibold text-[#102436]">${fmtWind(hr.wind, state.unit)}</span>
          <span class="text-[#8a7d68] text-xs ml-1">/ ${fmtWind(hr.gust, state.unit)}</span>
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <span class="font-data inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-xs font-medium ${
            isColdWind ? 'bg-[#edf3f7] text-[#1f4966] border-[#c8dbe8]' : 'bg-[#fbf1e4] text-[#8d4918] border-[#e7cfa8]'
          }">
            <svg class="w-3 h-3 wind-arrow" style="transform: rotate(${(hr.dir + 180) % 360}deg)" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2L19 21L12 17L5 21L12 2Z" />
            </svg>
            <span>${dirCard}</span>
          </span>
        </td>
        <td class="py-2.5 px-3 sm:px-4 text-right whitespace-nowrap">
          <span class="font-data inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${b.cls}">
            ${b.label} · ${sc}
          </span>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderAgenda(day) {
    const map = getDayAgenda(day.date);
    const list = document.getElementById('agenda-list');
    list.innerHTML = '';
    let cPlaya = 0;
    let cTrab = 0;
    let cLibre = 0;

    const styles = {
      playa: { label: 'Playa', cls: 'bg-[#1b5e63] text-[#faf7f0] border-[#1b5e63] hover:bg-[#144a4e]' },
      trabajo: { label: 'Trabajo', cls: 'bg-[#102436] text-[#faf7f0] border-[#102436] hover:bg-[#1c3852]' },
      libre: { label: 'Libre', cls: 'bg-[#fffdf8] text-[#5c5346] border-[#d6cbb5] hover:bg-[#f2ece0]' },
    };
    const cycle = { libre: 'trabajo', trabajo: 'playa', playa: 'libre' };

    day.hourly.forEach((hr) => {
      const mode = map[hr.hour] || 'libre';
      if (mode === 'playa') cPlaya++;
      else if (mode === 'trabajo') cTrab++;
      else cLibre++;

      const sc = scoreHour(hr, state.prefs);
      const b = scoreBadge(sc);
      const row = document.createElement('div');
      row.className = 'flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 bg-slate-50/50 hover:bg-white transition';
      row.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <span class="text-xs font-bold text-slate-900 w-12 shrink-0">${String(hr.hour).padStart(2, '0')}:00</span>
          <div class="text-xs text-slate-600 flex items-center gap-2.5 flex-wrap">
            <span class="font-bold text-slate-800">${hr.temp.toFixed(0)}°C</span>
            <span>💧 ${hr.rain}%</span>
            <span>💨 ${fmtWind(hr.wind, state.unit)} ${degToCompass(hr.dir)}</span>
            <span class="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-semibold ${b.cls}">${b.label} · ${sc}</span>
          </div>
        </div>
        <button type="button" class="agenda-toggle shrink-0 px-3 py-1 rounded-lg border text-xs font-bold transition w-24 text-center ${styles[mode].cls}">
          ${styles[mode].label}
        </button>
      `;
      row.querySelector('.agenda-toggle').addEventListener('click', () => {
        map[hr.hour] = cycle[mode];
        saveUserState();
        renderAgenda(day);
      });
      list.appendChild(row);
    });

    document.getElementById('sum-playa').textContent = `${cPlaya} h`;
    document.getElementById('sum-trabajo').textContent = `${cTrab} h`;
    document.getElementById('sum-libre').textContent = `${cLibre} h`;
  }

  function renderComparison() {
    const tbody = document.getElementById('compare-tbody');
    tbody.innerHTML = '';

    ['consensus', 'ecmwf', 'gfs', 'icon'].forEach((key) => {
      const d = state.weather.models[key]?.[state.selectedDayIdx];
      if (!d) return;
      const best = findBestWindow(d, state.prefs, state.prefs.duration);
      const isLiveModel =
        key === 'consensus'
          ? state.weather.sourceMode === 'live'
          : Boolean(state.weather.liveModels?.[key]);
      const statusHtml = isLiveModel
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">En vivo</span>'
        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">Fallback</span>';
      const label =
        key === 'consensus'
          ? CONFIG.openMeteo.consensusMeta.label
          : CONFIG.openMeteo.models[key].label;

      const tr = document.createElement('tr');
      tr.className = key === state.model ? 'bg-teal-50/60' : 'hover:bg-slate-50';
      tr.innerHTML = `
        <td class="py-2.5 pr-3 font-bold text-slate-900 whitespace-nowrap">${label}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${statusHtml}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${d.tmax}° / ${d.tmin}°</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${d.rainPeak}%</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${fmtWind(d.wPeak, state.unit)} / ${fmtWind(d.gPeak, state.unit)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${d.avgClouds}%</td>
        <td class="py-2.5 pl-3 text-right font-semibold text-teal-700 whitespace-nowrap">
          ${best ? `${String(best.start).padStart(2, '0')}:00–${String(best.end).padStart(2, '0')}:00 (${best.avgScore})` : '—'}
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderExternalLinks() {
    const grid = document.getElementById('external-links-grid');
    grid.innerHTML = CONFIG.externalLinks
      .map(
        (item) => `
      <a href="${item.url}" target="_blank" rel="noopener noreferrer"
         class="group rounded-lg border border-[#ded5c3] bg-[#faf7f0] hover:border-[#c2542d] hover:bg-[#fffdf8] p-3 transition flex flex-col justify-between gap-1.5">
        <div class="flex items-center justify-between gap-1">
          <span class="font-bold text-[#102436] group-hover:text-[#c2542d] text-xs sm:text-sm truncate">${item.name} ↗</span>
          <span class="font-data text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#f2ece0] text-[#5c5346] shrink-0">${item.badge}</span>
        </div>
        <span class="text-[11px] text-[#6d5f49] leading-snug">${item.subtitle}</span>
      </a>
    `
      )
      .join('');
  }

  function renderAll() {
    const days = state.weather.models[state.model] || state.weather.models.consensus;
    if (!days?.length) return;
    if (state.selectedDayIdx >= days.length) state.selectedDayIdx = 0;
    const day = days[state.selectedDayIdx];

    // Estado en el header
    document.getElementById('data-status-label').textContent = state.weather.updatedLabel;
    const dotCls =
      state.weather.sourceMode === 'live'
        ? 'bg-emerald-500'
        : state.weather.sourceMode === 'cache'
        ? 'bg-sky-500'
        : 'bg-amber-400';
    document.getElementById('status-dot').className = `inline-block w-2 h-2 rounded-full shrink-0 ${dotCls}`;

    // Botones de unidad
    document.getElementById('unit-kmh').className =
      state.unit === 'kmh'
        ? 'px-2 py-1 rounded-md bg-[#fffdf8] text-[#102436] shadow-xs transition'
        : 'px-2 py-1 rounded-md text-[#5b6975] hover:text-[#102436] transition';
    document.getElementById('unit-kt').className =
      state.unit === 'kt'
        ? 'px-2 py-1 rounded-md bg-[#fffdf8] text-[#102436] shadow-xs transition'
        : 'px-2 py-1 rounded-md text-[#5b6975] hover:text-[#102436] transition';

    renderDayStrip(days);
    renderHero(day, days.length);
    renderQuickSlots(day);
    renderCharts(day);
    renderHourlyTable(day);
    renderAgenda(day);
    renderComparison();
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isAct = btn.dataset.tab === tab;
      btn.className = isAct
        ? 'tab-btn px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 border-[#c2542d] text-[#102436] whitespace-nowrap flex items-center gap-1.5'
        : 'tab-btn px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 border-transparent text-[#5b6975] hover:text-[#102436] whitespace-nowrap flex items-center gap-1.5';
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('hidden', p.id !== `tab-${tab}`);
    });
  }

  function syncPrefsUI() {
    document.getElementById('pref-temp').value = state.prefs.minTemp;
    document.getElementById('pref-temp-val').textContent = `${state.prefs.minTemp} °C`;
    document.getElementById('pref-wind').value = state.prefs.maxWind;
    document.getElementById('pref-wind-val').textContent = fmtWind(state.prefs.maxWind, state.unit);
    document.getElementById('pref-rain').value = state.prefs.maxRain;
    document.getElementById('pref-rain-val').textContent = `${state.prefs.maxRain} %`;
    document.getElementById('pref-dir').value = state.prefs.dirPref;
    document.getElementById('pref-dur').value = String(state.prefs.duration);
    document.getElementById('model-select').value = state.model;
  }

  // =========================================================================
  // Eventos
  // =========================================================================
  function bindEvents() {
    document.getElementById('btn-close-banner').addEventListener('click', () => {
      document.getElementById('status-banner').classList.add('hidden');
    });

    document.getElementById('btn-prefs').addEventListener('click', () => {
      const panel = document.getElementById('prefs-panel');
      const isHidden = panel.classList.toggle('hidden');
      document.getElementById('btn-prefs').setAttribute('aria-expanded', String(!isHidden));
    });

    document.getElementById('btn-reset-prefs').addEventListener('click', () => {
      state.prefs = { ...CONFIG.beachIndex.defaultPrefs };
      syncPrefsUI();
      saveUserState();
      renderAll();
      showToast('Criterios restablecidos a los valores recomendados para Necochea.');
    });

    document.getElementById('unit-kmh').addEventListener('click', () => {
      state.unit = 'kmh';
      syncPrefsUI();
      saveUserState();
      renderAll();
    });

    document.getElementById('unit-kt').addEventListener('click', () => {
      state.unit = 'kt';
      syncPrefsUI();
      saveUserState();
      renderAll();
    });

    document.getElementById('model-select').addEventListener('change', (e) => {
      state.model = e.target.value;
      saveUserState();
      renderAll();
    });

    document.getElementById('btn-quick-today').addEventListener('click', () => {
      state.selectedDayIdx = 0;
      renderAll();
    });

    document.getElementById('btn-quick-tomorrow').addEventListener('click', () => {
      state.selectedDayIdx = 1;
      renderAll();
    });

    document.getElementById('btn-hero-next-day').addEventListener('click', () => {
      state.selectedDayIdx = state.selectedDayIdx === 0 ? 1 : 0;
      renderAll();
    });

    document.getElementById('pref-temp').addEventListener('input', (e) => {
      state.prefs.minTemp = Number(e.target.value);
      syncPrefsUI();
      saveUserState();
      renderAll();
    });

    document.getElementById('pref-wind').addEventListener('input', (e) => {
      state.prefs.maxWind = Number(e.target.value);
      syncPrefsUI();
      saveUserState();
      renderAll();
    });

    document.getElementById('pref-rain').addEventListener('input', (e) => {
      state.prefs.maxRain = Number(e.target.value);
      syncPrefsUI();
      saveUserState();
      renderAll();
    });

    document.getElementById('pref-dir').addEventListener('change', (e) => {
      state.prefs.dirPref = e.target.value;
      saveUserState();
      renderAll();
    });

    document.getElementById('pref-dur').addEventListener('change', (e) => {
      state.prefs.duration = Number(e.target.value);
      saveUserState();
      renderAll();
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('btn-jump-agenda').addEventListener('click', () => {
      switchTab('agenda');
      document.getElementById('tab-agenda').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    document.getElementById('btn-auto-plan').addEventListener('click', () => {
      const days = state.weather.models[state.model];
      const day = days[state.selectedDayIdx];
      const best = findBestWindow(day, state.prefs, state.prefs.duration);
      const map = getDayAgenda(day.date);
      HOURS.forEach((h) => {
        if (best && best.hours.includes(h)) map[h] = 'playa';
        else if (h >= 8 && h <= 18) map[h] = 'trabajo';
        else map[h] = 'libre';
      });
      saveUserState();
      renderAgenda(day);
      showToast(
        best
          ? `Agenda sugerida: playa de ${String(best.start).padStart(2, '0')}:00 a ${String(best.end).padStart(2, '0')}:00.`
          : 'Se priorizó trabajo por las condiciones del día.'
      );
    });

    document.getElementById('btn-clear-plan').addEventListener('click', () => {
      const days = state.weather.models[state.model];
      const day = days[state.selectedDayIdx];
      const map = {};
      HOURS.forEach((h) => {
        map[h] = 'libre';
      });
      state.agenda[day.date] = map;
      saveUserState();
      renderAgenda(day);
      showToast('Bloques del día reiniciados a Libre.');
    });

    document.getElementById('btn-refresh').addEventListener('click', () => refreshLive(true));
  }

  async function refreshLive(isManual = false) {
    const icon = document.getElementById('refresh-icon');
    if (icon) icon.classList.add('animate-spin');
    try {
      const live = await fetchLiveModels();
      if (live) {
        state.weather = live;
        renderAll();
        if (isManual) {
          showToast('Pronóstico actualizado en vivo desde Open-Meteo.');
        }
      } else if (isManual) {
        showBanner('No se pudo conectar con Open-Meteo. Se mantienen los últimos datos disponibles.', 'warning');
      }
    } catch {
      if (isManual) {
        showBanner('Sin conexión con Open-Meteo. Se muestran los datos locales guardados.', 'warning');
      }
    } finally {
      if (icon) icon.classList.remove('animate-spin');
    }
  }

  // =========================================================================
  // Arranque
  // =========================================================================
  renderExternalLinks();
  syncPrefsUI();
  bindEvents();
  renderAll();
  refreshLive(false);
})();
