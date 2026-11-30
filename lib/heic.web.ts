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

function withTimeout<T>(promise: Promise<T>, ms: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// JPG/PNG salen de inmediato. Solo las fotos de iPhone (HEIC) cargan el conversor.
async function fileIsHeic(blob: Blob, name?: string) {
  if (/image\/hei[cf]/i.test(blob.type)) return true;
  if (/\.(heic|heif)$/i.test(name || "") || isHeicUrl(name)) return true;
  if (blob.type.startsWith("image/") && !/octet-stream|hei[cf]/i.test(blob.type)) return false;
  try {
    const bytes = new Uint8Array(await blob.slice(4, 20).arrayBuffer());
    const brand = String.fromCharCode(...bytes).toLowerCase();
    return brand.includes("heic") || brand.includes("heif") || brand.includes("heix") || brand.includes("mif1") || brand.includes("hevc");
  } catch {
    return false;
  }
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
      const nativeImport = new Function("url", "return import(url)") as (url: string) => Promise<HeicModule>;
      try {
        const mod = await withTimeout(import("heic-to"), 8000, "El conversor local tardó demasiado.");
        if (!mod?.heicTo) throw new Error("heic-to sin heicTo");
        return mod as HeicModule;
      } catch (bundledError) {
        console.warn("heic-to empaquetado no sirvió, usando CDN:", bundledError);
        return withTimeout(
          nativeImport("https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/heic-to.js"),
          12000,
          "No se pudo cargar el conversor HEIC. Revisa tu internet e inténtalo de nuevo."
        );
      }
    })().catch((error) => {
      heicModulePromise = null;
      throw error;
    });
  }
  return heicModulePromise;
}

export async function convertHeicToJpeg(blob: Blob, name?: string): Promise<Blob | null> {
  const fileName = name || "foto.jpg";
  if (!(await fileIsHeic(blob, fileName))) return null;

  const typedBlob = /image\/hei[cf]/i.test(blob.type) ? blob : new Blob([blob], { type: "image/heic" });
  const file =
    typedBlob instanceof File
      ? typedBlob
      : new File([typedBlob], fileName.replace(/\.(heic|heif)$/i, ".heic") || "foto.heic", {
          type: "image/heic",
        });

  const mod = await loadHeicModule();
  const jpeg = await withTimeout(
    mod.heicTo({ blob: file, type: "image/jpeg", quality: 0.82 }),
    25000,
    "La foto HEIC tardó demasiado en convertirse. Súbela de nuevo o prueba con menos fotos a la vez."
  );
  if (!(jpeg instanceof Blob) || jpeg.size < 100) {
    throw new Error("La conversión HEIC devolvió un archivo vacío.");
  }
  return jpeg;
}
