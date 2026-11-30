import { Platform } from "react-native";
import { convertHeicToJpeg, isHeicUrl } from "@/lib/heic";
import { supabase } from "@/lib/supabase";

const BUCKET = "img";
const MAX_IMAGE_DIMENSION = 1920;
const JPEG_QUALITY = 0.82;

export type UploadableMedia = {
  uri: string;
  type: "imagen" | "video";
  name?: string;
  mimeType?: string;
  file?: Blob;
};

function extensionFrom(name?: string, mimeType?: string, isVideo = false) {
  const fromName = name?.includes(".") ? name.split(".").pop() : "";
  const fromMime = mimeType?.split("/")[1];
  const ext = (fromName || fromMime || (isVideo ? "mp4" : "jpeg")).toLowerCase();
  return ext.replace("quicktime", "mov").replace("jpeg", "jpg");
}

function mimeFrom(ext: string, isVideo: boolean) {
  if (isVideo) return ext === "mov" ? "video/quicktime" : `video/${ext}`;
  return `image/${ext === "jpg" ? "jpeg" : ext}`;
}

function randomPath(folder: string, ext: string) {
  return `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 9)}.${ext}`;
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

function storageErrorMessage(error: { message?: string } | null | undefined) {
  const msg = error?.message || "Error de Storage";
  if (/row-level security|policy|not allowed|unauthorized|403/i.test(msg)) {
    return "Sin permiso para subir archivos. Aplica la migración 202611280001_storage_and_admin_publish.sql y usa una cuenta admin/comunicación.";
  }
  return `No se pudo subir el archivo: ${msg}`;
}

// Las fotos de celular pesan 3-10 MB; reducirlas a 1920 px deja ~300-600 KB y
// permite subir albumes grandes sin que el navegador se quede colgado.
async function compressImageForWeb(blob: Blob): Promise<Blob | null> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") return null;
  if (blob.type === "image/gif" || blob.type === "image/svg+xml") return null;
  if (/image\/hei[cf]/i.test(blob.type)) return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && blob.size < 1_500_000 && blob.type === "image/jpeg") {
      bitmap.close();
      return null;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
  } catch {
    return null;
  }
}

async function uploadBlobToStorage(body: Blob, path: string, contentType: string) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, {
    contentType,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw new Error(storageErrorMessage(error));
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadMedia(
  media: UploadableMedia,
  options: { folder?: string; compress?: boolean; alreadyConverted?: boolean } = {}
): Promise<string> {
  const folder = options.folder || "uploads";
  const isVideo = media.type === "video";

  if (Platform.OS === "web") {
    let body: Blob =
      media.file ||
      (await withTimeout(fetch(media.uri).then((response) => response.blob()), 20000, "No se pudo leer la foto seleccionada."));
    let ext = extensionFrom(media.name, body.type || media.mimeType, isVideo);
    let contentType = body.type || media.mimeType || mimeFrom(ext, isVideo);

    if (!isVideo && !options.alreadyConverted) {
      const jpeg = await convertHeicToJpeg(body, media.name).catch((error) => {
        if (isHeicUrl(media.name) || /image\/hei[cf]/i.test(body.type)) throw error;
        return null;
      });
      if (jpeg) {
        body = jpeg;
        ext = "jpg";
        contentType = "image/jpeg";
      }
    }

    if (!isVideo && options.compress !== false && !/image\/hei[cf]/i.test(contentType)) {
      const compressed = await compressImageForWeb(body);
      if (compressed) {
        body = compressed;
        ext = "jpg";
        contentType = "image/jpeg";
      }
    }

    if (/image\/hei[cf]/i.test(contentType) || ext === "heic" || ext === "heif") {
      throw new Error("La foto sigue en HEIC. No se pudo convertir a JPG en este navegador.");
    }

    return withTimeout(
      uploadBlobToStorage(body, randomPath(folder, ext), contentType),
      isVideo ? 120000 : 45000,
      "La subida tardó demasiado. Revisa tu conexión o sube menos fotos a la vez."
    );
  }

  const ext = extensionFrom(media.name || media.uri.split("?")[0].split("/").pop(), media.mimeType, isVideo);
  const path = randomPath(folder, ext);
  const formData = new FormData();
  formData.append("file", {
    uri: media.uri,
    name: path.split("/").pop(),
    type: media.mimeType || mimeFrom(ext, isVideo),
  } as any);
  const { error } = await supabase.storage.from(BUCKET).upload(path, formData);
  if (error) throw new Error(storageErrorMessage(error));
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function reuploadHeicAsJpeg(url: string, folder = "uploads"): Promise<string> {
  if (Platform.OS !== "web") {
    throw new Error("La conversión HEIC a JPG solo funciona desde el admin web.");
  }

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`No se pudo descargar la foto HEIC (${response.status}).`);
  }

  const raw = await response.blob();
  const name = url.split("?")[0].split("/").pop() || "foto.heic";
  const blob = raw.type ? raw : new Blob([raw], { type: "image/heic" });

  let jpeg: Blob | null = null;
  try {
    jpeg = await convertHeicToJpeg(blob, name);
  } catch (error: any) {
    throw new Error(error?.message || "Falló la librería de conversión HEIC.");
  }
  if (!jpeg) throw new Error("No se pudo convertir la foto HEIC a JPG.");

  // Evita volver a detectar/convertir: ya es JPEG.
  return uploadMedia(
    {
      uri: URL.createObjectURL(jpeg),
      file: jpeg,
      name: name.replace(/\.(heic|heif)$/i, ".jpg"),
      mimeType: "image/jpeg",
      type: "imagen",
    },
    { folder, alreadyConverted: true, compress: true }
  );
}

export async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T, index: number) => Promise<void>) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}
