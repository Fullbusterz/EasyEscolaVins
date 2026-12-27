// Lo que cambia dentro de la app de iPhone (hecha con Capacitor: ver native/ y el LEEME) y de la de Android
// (igual, en su propio repositorio). La web es la misma; aquí solo se cambia lo que en una app se hace de otra manera. En el navegador nada de
// esto hace nada y todo sigue como siempre.

const cap = () => { try { return globalThis.Capacitor || null; } catch { return null; } };

export const isNative = (() => { try { return !!cap()?.isNativePlatform?.(); } catch { return false; } })();

/** Dentro de la app de Android con la web dentro. No es la APK de antes, que abría la web en el navegador. */
export const isAndroidApp = isNative && (() => { try { return cap().getPlatform?.() === 'android'; } catch { return false; } })();

// Identificador de la app de iPhone, igual que en native/capacitor.config.json.
export const IOS_BUNDLE_ID = 'com.flixescola.ruta';

/** Un plugin nativo por su nombre (Portal, Haptics, Share…), o null si no está (en la web, siempre). */
export function plugin(name) {
  if (!isNative) return null;
  try { return cap()?.Plugins?.[name] || null; } catch { return null; }
}

/** Un toque en la mano al pulsar los botones importantes (Siguiente, He aparcado). */
export function tap() {
  const h = plugin('Haptics');
  if (h) { h.impact({ style: 'MEDIUM' }).catch(() => {}); return; }
  try { navigator.vibrate?.(15); } catch { /* sin vibración */ }
}

/**
 * Compartir un archivo (copias de seguridad, configuración) con la hoja de compartir del móvil.
 * Devuelve true si se ha compartido, false si se ha cancelado y null si hay que usar otra vía.
 */
export async function shareFileNative(text, name, title) {
  try {
    const fs = plugin('Filesystem'), share = plugin('Share');
    if (!fs || !share) return null;
    const { uri } = await fs.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await share.share({ title, files: [uri] });
    return true;
  } catch (e) {
    return /cancel|abort/i.test(`${e?.name || ''} ${e?.message || ''}`) ? false : null;
  }
}

/** Dónde estás, con el GPS del móvil (pide permiso a la app una vez, no a la web cada vez). */
export async function nativePosition(timeout = 8000) {
  const geo = plugin('Geolocation');
  if (!geo) return undefined; // no hay plugin: que lo haga el navegador
  try {
    const p = await geo.getCurrentPosition({ enableHighAccuracy: true, timeout, maximumAge: 60000 });
    return { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
  } catch {
    return null;
  }
}

/**
 * Lo que llega a la app de Android sin haberlo pedido desde aquí: la ruta traída al tocar el aviso (de fiar) o
 * un texto compartido desde WhatsApp o el correo (no). La app lo guarda hasta que haya quien lo escuche, así
 * que con la app cerrada tampoco se pierde.
 */
export function onDelivery(fn) {
  if (!isAndroidApp) return;
  try {
    const added = plugin('Portal')?.addListener?.('entrega', (d) => {
      if (d?.text) fn({ text: String(d.text).slice(0, 100000), trusted: d.trusted === true });
    });
    added?.catch?.(() => {});
  } catch { /* sin el plugin no llega nada */ }
}

/**
 * El botón «atrás» de Android. La app pregunta aquí antes de irse a segundo plano: close() cierra lo que haya
 * abierto y devuelve true, o false si no había nada que cerrar.
 */
export function onBack(close) {
  if (!isAndroidApp) return;
  globalThis.rutaAtras = () => { try { return close() === true; } catch { return false; } };
}

/** Arreglos de la app al arrancar: barra de estado clara sobre fondo oscuro, sin pantalla de carga. */
export function setupNativeShell() {
  if (!isNative) return;
  document.documentElement.classList.add('native');
  plugin('StatusBar')?.setStyle?.({ style: 'DARK' }).catch(() => {});
  plugin('SplashScreen')?.hide?.().catch(() => {});
  // Waze, Google Maps, SPRO, el teléfono: en la app se abren fuera de ella, en su propia app. Se navega a
  // ellos desde la página principal, que es lo que la app manda fuera (al abrir una pestaña nueva no siempre).
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (a.target === '_blank' && /^https?:/i.test(href)) {
      e.preventDefault();
      location.assign(href);
    }
  }, true);
}
