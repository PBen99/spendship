// Turns a picked photo into the profile picture the server keeps (spec 018): a centred square,
// 256 × 256 px, WebP (JPEG where the browser cannot encode WebP), at most 100 KB.

export const AVATAR_SIZE = 256;
export const AVATAR_MAX_BYTES = 100 * 1024;

/** Thrown when the file cannot be read as an image. */
export class UnreadableImage extends Error {}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    // Honours the photo's EXIF orientation, so phone pictures are not sideways.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Older Safari: fall back to an <img>.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch {
      throw new UnreadableImage();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** The square, resized and compressed picture, ready to upload. */
export async function avatarFromFile(file: File): Promise<Blob> {
  const image = await decode(file);
  const width = image.width;
  const height = image.height;
  if (!width || !height) throw new UnreadableImage();
  const side = Math.min(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new UnreadableImage();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  if ("close" in image) image.close();

  for (const quality of [0.85, 0.7, 0.5, 0.35]) {
    let blob = await encode(canvas, "image/webp", quality);
    // A browser that cannot write WebP silently gives PNG instead.
    if (!blob || blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg", quality);
    if (!blob) break;
    if (blob.size <= AVATAR_MAX_BYTES) return blob;
  }
  throw new UnreadableImage();
}
