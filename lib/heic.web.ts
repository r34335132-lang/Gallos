export function isHeicUrl(url?: string | null) {
  return Boolean(url && /\.(heic|heif)(\?.*)?$/i.test(url));
}

export function canDisplayRemoteImage(url?: string | null) {
  if (!url) return false;
  if (isHeicUrl(url)) return false;
  return true;
}

export function firstDisplayableImageUri(...candidates: Array<string | null | undefined>) {
  for (const uri of candidates) {
    if (canDisplayRemoteImage(uri)) return uri as string;
  }
  return null;
}

function looksLikeHeic(blob: Blob, name?: string) {
  const heicName = /\.(heic|heif)$/i.test(name || "") || isHeicUrl(name);
  return /image\/hei[cf]/i.test(blob.type) || heicName;
}

type HeicModule = {
  heicTo: (args: { blob: Blob; type: "image/jpeg" | "image/png"; quality?: number }) => Promise<Blob>;
  isHeic: (file: File) => Promise<boolean>;
};

let heicModulePromise: Promise<HeicModule> | null = null;

// Metro a veces rompe el WASM de heic-to al empaquetarlo. Si el import local
// falla, cargamos la libreria desde CDN con import nativo del navegador.
async function loadHeicModule(): Promise<HeicModule> {
  if (!heicModulePromise) {
    heicModulePromise = (async () => {
      try {
        const mod = await import("heic-to");
        if (!mod?.heicTo) throw new Error("heic-to sin heicTo");
        return mod as HeicModule;
      } catch (bundledError) {
        console.warn("heic-to empaquetado fallo, usando CDN:", bundledError);
        const nativeImport = new Function("url", "return import(url)") as (url: string) => Promise<HeicModule>;
        return nativeImport("https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/heic-to.js");
      }
    })();
  }
  return heicModulePromise;
}

export async function convertHeicToJpeg(blob: Blob, name?: string): Promise<Blob | null> {
  const fileName = name || "foto.heic";
  const typedBlob =
    blob.type && blob.type !== "application/octet-stream"
      ? blob
      : new Blob([blob], { type: "image/heic" });
  const file = typedBlob instanceof File
    ? typedBlob
    : new File([typedBlob], fileName.replace(/\.(heic|heif)$/i, ".heic") || "foto.heic", {
        type: typedBlob.type || "image/heic",
      });

  const mod = await loadHeicModule();
  const forcedByName = looksLikeHeic(typedBlob, fileName);
  if (!forcedByName) {
    const detected = await mod.isHeic(file).catch(() => false);
    if (!detected) return null;
  }

  const jpeg = await mod.heicTo({ blob: file, type: "image/jpeg", quality: 0.88 });
  if (!(jpeg instanceof Blob) || jpeg.size < 100) {
    throw new Error("La conversión HEIC devolvió un archivo vacío.");
  }
  return jpeg;
}
