/**
 * Configuración centralizada de Monitor Playa Necochea.
 * Modificá coordenadas, endpoints de Open-Meteo, pesos del Índice de Playa
 * o enlaces externos desde este único archivo.
 */
window.NECOCHEA_CONFIG = {
  location: {
    name: 'Necochea',
    region: 'Buenos Aires, Argentina',
    lat: -38.5545,
    lon: -58.7396,
    timezone: 'America/Argentina/Buenos_Aires',
  },

  schedule: {
    // Horas mostradas en gráficos, tabla y agenda (06:00 a 22:00)
    hours: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
    // Rango candidato para buscar la mejor ventana continua de playa
    beachWindowHours: { min: 8, max: 20 },
    // 3 franjas fijas para lectura rápida
    quickSlots: [
      { id: 'morning', title: 'Mañana', range: '08:00 – 11:30', hours: [8, 9, 10, 11] },
      { id: 'midday', title: 'Mediodía', range: '12:00 – 14:30', hours: [12, 13, 14] },
      { id: 'afternoon', title: 'Tarde', range: '15:00 – 18:30', hours: [15, 16, 17, 18] },
    ],
  },

  openMeteo: {
    baseUrl: 'https://api.open-meteo.com/v1/forecast',
    forecastDays: 7,
    timeoutMs: 12000,
    hourlyVars: [
      'temperature_2m',
      'precipitation_probability',
      'precipitation',
      'wind_speed_10m',
      'wind_gusts_10m',
      'wind_direction_10m',
      'cloud_cover',
      'weather_code',
    ],
    models: {
      ecmwf: {
        id: 'ecmwf_ifs025',
        label: 'ECMWF (Windy / Meteored)',
        shortLabel: 'ECMWF',
        desc: 'Modelo europeo (0.25°). Referencia principal en temperatura, nubosidad y frentes.',
      },
      gfs: {
        id: 'gfs_seamless',
        label: 'GFS (Windguru)',
        shortLabel: 'GFS',
        desc: 'Modelo global NOAA. Referencia clásica para tendencia general y viento.',
      },
      icon: {
        id: 'icon_seamless',
        label: 'ICON (DWD)',
        shortLabel: 'ICON',
        desc: 'Modelo alemán de alta resolución, útil para brisas y rotaciones costeras.',
      },
    },
    consensusMeta: {
      label: 'Consenso (ECMWF + GFS + ICON)',
      shortLabel: 'Consenso',
      desc: 'Promedio real en vivo de ECMWF, GFS e ICON (media circular para dirección del viento).',
    },
  },

  /**
   * Pesos y umbrales del Índice de Playa (0 a 100).
   * En Necochea la costa mira hacia el SSE/SE:
   * - Vientos de tierra (NO / N / NNO / O / NE) llegan más cálidos y limpian el mar.
   * - Vientos de mar (S / SSE / SE / SSO / SO) enfrían la playa y levantan arena.
   */
  beachIndex: {
    defaultPrefs: {
      minTemp: 21,            // °C mínimos deseados
      maxWind: 25,            // km/h máximos deseados (viento medio)
      maxRain: 25,            // % máximo tolerable de lluvia
      dirPref: 'coast_default', // 'coast_default' | 'offshore' | 'onshore' | 'any'
      duration: 3,            // duración sugerida de la ventana continua (2, 3 o 4 h)
    },
    thresholds: {
      optimal: 75,
      acceptable: 50,
    },
    weights: {
      baseScore: 100,
      temp: {
        idealMin: 24,
        idealMax: 31,
        idealBonus: 5,
        coldPenaltyPerDeg: 6.0,
        maxColdPenalty: 45,
        hotPenaltyPerDeg: 2.0,
        maxHotPenalty: 12,
      },
      rain: {
        lowPenaltyFactor: 0.45,
        overLimitBase: 18,
        overLimitPerPct: 1.1,
        maxPenalty: 55,
      },
      wind: {
        softThreshold: 16,
        softPenaltyPerKmh: 0.9,
        overLimitBase: 10,
        overLimitPerKmh: 2.0,
        maxPenalty: 42,
      },
      gusts: {
        excessThreshold: 12,      // ráfagas > viento + 12 km/h empiezan a incomodar
        strongGustThreshold: 40,  // ráfagas absolutas fuertes (> 40 km/h)
        excessPenaltyFactor: 0.45,
        strongPenaltyFactor: 0.5,
        maxPenalty: 14,
      },
      clouds: {
        clearMax: 25,             // <= 25% nubes suma bonus de sol
        clearBonus: 4,
        moderateMin: 55,          // 55–74% resta poco
        moderatePenalty: 2,
        overcastMin: 75,          // >= 75% cielo cubierto resta más
        overcastPenalty: 7,
      },
      direction: {
        offshoreDirs: ['N', 'NNO', 'NO', 'ONO', 'O', 'NNE', 'NE'],
        onshoreColdDirs: ['S', 'SSE', 'SE', 'SSO', 'SO'],
        coastDefault: {
          offshoreBonus: 6,
          onshoreLightPenalty: 6,
          onshoreStrongWindKmh: 20,
          onshoreStrongPenalty: 14,
        },
        offshoreMode: {
          matchBonus: 8,
          mismatchPenalty: 12,
        },
        onshoreMode: {
          matchBonus: 8,
          mismatchPenalty: 12,
        },
      },
      offPeakHoursPenalty: 16, // antes de las 08:00 o después de las 20:00
    },
  },

  externalLinks: [
    {
      name: 'SMN Radar',
      subtitle: 'Lluvias y tormentas en vivo',
      url: 'https://www.smn.gob.ar/radar',
      badge: 'Oficial',
    },
    {
      name: 'SMN Satélite',
      subtitle: 'Nubosidad real sobre la costa',
      url: 'https://www.smn.gob.ar/satelite',
      badge: 'Oficial',
    },
    {
      name: 'SMN Alertas',
      subtitle: 'Sistema de Alerta Temprana',
      url: 'https://www.smn.gob.ar/alertas',
      badge: 'Oficial',
    },
    {
      name: 'Windy',
      subtitle: 'Mapa ECMWF / GFS / ICON',
      url: 'https://www.windy.com/-38.555/-58.740?-38.555,-58.740,11',
      badge: 'Mapa',
    },
    {
      name: 'Windguru',
      subtitle: 'Spot Necochea (#8170)',
      url: 'https://www.windguru.cz/8170',
      badge: 'Viento',
    },
    {
      name: 'Meteored',
      subtitle: 'Pronóstico extendido local',
      url: 'https://www.meteored.com.ar/tiempo-en_Necochea-America+Sur-Argentina-Provincia+de+Buenos+Aires-SAZO-1-16952.html',
      badge: 'Extra',
    },
  ],

  storageKeys: {
    state: 'necochea_playa_state_v2',
    weatherCache: 'necochea_playa_cache_v2',
  },
};
