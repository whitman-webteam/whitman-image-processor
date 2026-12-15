// src/lib/image.worker.js
// Runs off the main thread so decoding and resizing large photos never freezes the UI.
import Pica from 'pica';
import { drawRotated } from './rotate.js';

const pica = Pica();

const THUMB_MIN_SIDE = 240; // Sidebar thumbnails (sharp on high-DPI screens)

// Keep the most recently processed image decoded, so adjusting the crop or
// quality doesn't decode the original again.
/** @type {{ id: string, bitmap: ImageBitmap } | null} */
let cached = null;

/**
 * @param {CanvasImageSource} source
 * @param {number} width
 * @param {number} height
 */
function drawScaled(source, width, height) {
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height))
  );
  const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Makes the small display copies. These are never used for export.
 * @param {File} file
 * @param {number} previewMaxSide
 */
async function prepare(file, previewMaxSide) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;

  const previewScale = Math.min(1, previewMaxSide / Math.max(width, height));
  const preview = drawScaled(bitmap, width * previewScale, height * previewScale);
  bitmap.close();

  const thumbScale = Math.min(1, THUMB_MIN_SIDE / Math.min(preview.width, preview.height));
  const thumb = drawScaled(preview, preview.width * thumbScale, preview.height * thumbScale);

  // JPEG is quicker to encode, but only safe when there's no transparency
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const [previewBlob, thumbBlob] = await Promise.all([
    preview.convertToBlob({ type, quality: 0.85 }),
    thumb.convertToBlob({ type, quality: 0.8 })
  ]);

  return { width, height, previewBlob, thumbBlob };
}

/**
 * Rotates, crops and resizes the full-size original.
 * @param {any} job
 */
async function process({ imageId, file, rotation, crop, target, mimeType, quality }) {
  if (cached?.id !== imageId) {
    cached?.bitmap.close();
    cached = null;
    cached = { id: imageId, bitmap: await createImageBitmap(file) };
  }
  const { bitmap } = /** @type {{ bitmap: ImageBitmap }} */ (cached);

  const { x, y, width, height } = crop;
  const source = new OffscreenCanvas(width, height);
  // The resizer reads these pixels back, which is slow from the graphics card
  const readBack = { willReadFrequently: true };
  const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (source.getContext('2d', readBack));
  drawRotated(ctx, bitmap, bitmap.width, bitmap.height, rotation, x, y);

  const output = new OffscreenCanvas(target.width, target.height);
  output.getContext('2d', readBack);
  await pica.resize(source, output, {
    unsharpAmount: 80,
    unsharpRadius: 0.6,
    unsharpThreshold: 2
  });

  return output.convertToBlob({ type: mimeType, quality });
}

self.onmessage = async ({ data }) => {
  try {
    const result =
      data.task === 'prepare'
        ? await prepare(data.file, data.previewMaxSide)
        : await process(data);
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
