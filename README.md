# Playa Necochea · Tiempo y Ventanas

Aplicación web estática (mobile-first, pensada para **GitHub Pages**) para consultar el pronóstico hora por hora de **Necochea** (`-38.5545, -58.7396`) —temperatura, probabilidad de lluvia, viento medio, ráfagas, dirección y nubosidad— y calcular automáticamente las **mejores ventanas para ir a la playa** hoy, mañana y los próximos 7 días.

## Estructura del proyecto

```text
necochea-playa-app/
├── index.html          # Interfaz unificada mobile-first
├── styles.css          # Estilos propios (columna fija en tabla, hora actual, alto contraste)
├── config.js           # Coordenadas, endpoints Open-Meteo, pesos del Índice de Playa y enlaces externos
├── app.js              # Consulta multimodelo, media circular de viento, Índice de Playa, gráficos y agenda
├── README.md           # Esta guía
├── src_chat/           # Respaldo del prototipo original generado en chat
└── src_tareas/         # Respaldo del prototipo original generado en modo tareas
```

## Fuentes de datos y modelo de consenso

- **En vivo (Open-Meteo API, gratis y sin API key):** consulta en paralelo `ecmwf_ifs025`, `gfs_seamless` e `icon_seamless` con `Promise.allSettled` (si falla un modelo, la app sigue funcionando con los restantes y guarda el último pronóstico en caché local).
- **Consenso:** promedio real de ECMWF + GFS + ICON, utilizando media circular para la dirección del viento.
- **Índice de Playa (`config.js`):** pondera temperatura, lluvia, intensidad del viento, **ráfagas (`wind_gusts_10m`)**, **nubosidad (`cloud_cover`)** y **dirección costera** (en Necochea penaliza por defecto el viento frío del S/SE/SO frente al viento de tierra del NO/N/O).
- **Verificación oficial en vivo:** enlaces directos 1-clic a **SMN Radar**, **SMN Satélite**, **SMN Alertas**, **Windy**, **Windguru** y **Meteored**.

## Cómo probarlo localmente

1. **Opción rápida:** abrí `index.html` directamente con doble clic en el navegador (el código está estructurado sin módulos ES para evitar bloqueos CORS en `file://`).
2. **Con servidor local (recomendado para probar como en producción):**
   ```powershell
   python -m http.server 8000
   ```
   y abrí `http://localhost:8000`.

## Despliegue en GitHub Pages

1. Subí esta carpeta a un repositorio de GitHub.
2. En el repositorio, andá a **Settings → Pages**.
3. En **Build and deployment**, elegí **Deploy from a branch** → rama `main` y carpeta `/ (root)`.
4. Guardá y abrí la URL pública desde el celular.

## Próximos pasos sugeridos

- **Convertirlo en PWA instalable en el celular:** agregar `manifest.json`, íconos y un `service-worker.js` para instalarlo en la pantalla de inicio y abrirlo sin conexión en la playa.
- **Datos del mar (Open-Meteo Marine API):** sumar temperatura del agua, altura y período de olas en el encabezado.
- **Alertas del SMN (Etapa 2):** agregar un **GitHub Action** programado cada 2–3 horas que descargue alertas oficiales/estación Necochea Aero a un `data/smn.json` servido desde el mismo repositorio.
