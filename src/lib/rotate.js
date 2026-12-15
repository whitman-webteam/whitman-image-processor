// src/lib/rotate.js

/**
 * Draws an image turned clockwise by 0, 90, 180 or 270 degrees. (x, y) is the
 * point in the *rotated* image that lands on the canvas's top-left corner.
 * @param {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} ctx
 * @param {CanvasImageSource} source
 * @param {number} width Width before rotation
 * @param {number} height Height before rotation
 * @param {number} rotation
 */
export function drawRotated(ctx, source, width, height, rotation, x = 0, y = 0) {
  if (rotation === 90) ctx.setTransform(0, 1, -1, 0, height - x, -y);
  else if (rotation === 180) ctx.setTransform(-1, 0, 0, -1, width - x, height - y);
  else if (rotation === 270) ctx.setTransform(0, -1, 1, 0, -x, width - y);
  else ctx.setTransform(1, 0, 0, 1, -x, -y);
  ctx.drawImage(source, 0, 0);
}

/**
 * Makes a rotated copy of a small display image.
 * @param {Blob} blob
 * @param {number} rotation
 * @returns {Promise<Blob>}
 */
export async function rotateBlob(blob, rotation) {
  if (rotation === 0) return blob;

  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const isSideways = rotation % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = isSideways ? height : width;
  canvas.height = isSideways ? width : height;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  drawRotated(ctx, bitmap, width, height, rotation);
  bitmap.close();

  // JPEG is quicker to encode, but only safe when there's no transparency
  const type = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('Could not rotate image'))),
      type,
      0.85
    );
  });
}
