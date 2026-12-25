// Loads binary assets (logo, fonts) once for the PDF exporter.
let cache = null;
export async function loadPdfAssets() {
  if (cache) return cache;
  const get = async (p) => { try { const r = await fetch(new URL(p, import.meta.url)); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; } };
  const [logo, regular, bold] = await Promise.all([get("../assets/logo.png"), get("../vendor/fonts/EBGaramond_400Regular.ttf"), get("../vendor/fonts/EBGaramond_700Bold.ttf")]);
  cache = { logo, fonts: regular && bold ? { regular, bold } : null };
  return cache;
}
