/**
 * Triggers a browser download from a Blob in a way that also works reliably on iOS Safari.
 */
export function triggerBlobDownload(blob, filename = 'download') {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Normalizes mobile camera/gallery uploads (such as >4000px phone shots or
 * browser-decodable HEIC/AVIF images) into upload-safe JPEGs while leaving
 * standard desktop JPEG/PNG/WebP under size/dimension limits untouched.
 */
export async function normalizeImageUpload(
  file,
  { maxDimension = 3072, quality = 0.9, maxDirectBytes = 8 * 1024 * 1024 } = {}
) {
  if (!file) return null;
  const standardTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const isStandard = standardTypes.has(file.type);
  if (isStandard && file.size <= maxDirectBytes) {
    return file;
  }

  let bitmap = null;
  let objectUrl = '';
  try {
    let source = null;
    let srcWidth = 0;
    let srcHeight = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        source = bitmap;
        srcWidth = bitmap.width;
        srcHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!source) {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objectUrl;
      });
      source = img;
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
    }

    if (!srcWidth || !srcHeight) return file;

    const longest = Math.max(srcWidth, srcHeight);
    if (isStandard && longest <= maxDimension && file.size <= maxDirectBytes) {
      return file;
    }

    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    if (!blob) return file;

    const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Downloads a remote image URL as a Blob so mobile browsers (including iOS Safari)
 * reliably save the file instead of navigating away or ignoring `download`.
 */
export async function downloadRemoteMedia(url, filename = 'aurashot-photo.jpg') {
  if (!url) return;
  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) throw new Error('Download response not OK');
    const blob = await response.blob();
    triggerBlobDownload(blob, filename);
  } catch {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
  }
}
