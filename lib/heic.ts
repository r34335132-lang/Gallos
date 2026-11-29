export function isHeicUrl(url?: string | null) {
  return Boolean(url && /\.(heic|heif)(\?.*)?$/i.test(url));
}

// Las fotos HEIC (iPhone) casi nunca se ven por URL en Android ni en la web,
// y en la app de iOS tambien fallan a menudo. Mejor no usarlas como portada.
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

export async function convertHeicToJpeg(_blob: Blob, _name?: string): Promise<Blob | null> {
  return null;
}
