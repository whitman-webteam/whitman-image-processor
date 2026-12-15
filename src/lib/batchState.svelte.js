// src/lib/batchState.svelte.js
import { startPreparing, stopProcessing } from './imageWorkers.js';
import { rotateBlob } from './rotate.js';

export const batch = $state({
  // Tell TypeScript this array is allowed to hold any object, not "never"
  /** @type {any[]} */
  images: [],
  globalPreset: 'shrink_1440_1440', // Shrink to fit 1440 × 1440
  mode: 'bulk', // 'bulk' | 'individual'
  activeIndex: 0,
  exportFormat: 'image/webp', // Default format
  exportQuality: 0.8          // Default quality
});

/** @param {FileList | File[]} fileList */
export function addFiles(fileList) {
  const MAX_FILES = 100;
  const currentCount = batch.images.length;
  const remainingSlots = MAX_FILES - currentCount;

  if (remainingSlots <= 0) {
    alert("Maximum limit of 100 images reached.");
    return;
  }

  const acceptedFiles = Array.from(fileList)
    .filter(file => file.type.startsWith('image/'))
    .slice(0, remainingSlots);

  acceptedFiles.forEach(file => {
    batch.images.push({
      id: crypto.randomUUID(),
      file: file,
      objectUrl: URL.createObjectURL(file), // Full-size original
      thumbUrl: null, // Small copies for display, made in the background
      previewUrl: null,
      thumbBlob: null, // Unrotated display copies, kept so rotating never adds up quality loss
      previewBlob: null,
      nativeWidth: 0, // Full size, after rotation
      nativeHeight: 0,
      rotation: 0, // Clockwise: 0 | 90 | 180 | 270
      requestedRotation: 0, // Ahead of rotation while the preview is being redrawn
      status: 'queued', // 'queued' | 'loading' | 'ready' | 'error'
      presetId: batch.globalPreset,
      customWidth: null,
      customHeight: null,
      cropCoordinates: null
    });
  });

  startPreparing(nextToPrepare, finishPreparing);
}

// The image being viewed goes first, then the rest in order
function nextToPrepare() {
  const active = batch.images[batch.activeIndex];
  const next =
    active?.status === 'queued' ? active : batch.images.find(img => img.status === 'queued');
  if (next) next.status = 'loading';
  return next ?? null;
}

/**
 * @param {any} image
 * @param {any} result
 */
async function finishPreparing(image, result) {
  if (!batch.images.some(img => img.id === image.id)) return; // Removed while loading

  if (result) {
    image.nativeWidth = result.width;
    image.nativeHeight = result.height;
    image.thumbBlob = result.thumbBlob;
    image.previewBlob = result.previewBlob;
    image.thumbUrl = URL.createObjectURL(result.thumbBlob);
    image.previewUrl = URL.createObjectURL(result.previewBlob);
    image.status = 'ready';
    return;
  }

  // Background loading failed, so try showing the original directly
  const el = new Image();
  el.src = image.objectUrl;
  try {
    await el.decode();
    image.nativeWidth = el.naturalWidth;
    image.nativeHeight = el.naturalHeight;
    image.thumbBlob = image.file;
    image.previewBlob = image.file;
    image.thumbUrl = image.objectUrl;
    image.previewUrl = image.objectUrl;
    image.status = 'ready';
  } catch {
    image.status = 'error';
  }
}

/**
 * Turns one image 90 degrees clockwise. Its crop starts over, because the old
 * one no longer lines up.
 * @param {any} image
 */
export async function rotateImage(image) {
  if (image.status !== 'ready') return;
  const rotation = (image.requestedRotation + 90) % 360;
  image.requestedRotation = rotation;

  let thumb, preview;
  try {
    [thumb, preview] = await Promise.all([
      rotateBlob(image.thumbBlob, rotation),
      rotateBlob(image.previewBlob, rotation)
    ]);
  } catch (err) {
    console.warn(`Could not rotate ${image.file.name}:`, err);
    if (image.requestedRotation === rotation) image.requestedRotation = image.rotation;
    return;
  }

  // Skip if it was clicked again or removed in the meantime
  if (image.requestedRotation !== rotation) return;
  if (!batch.images.some(img => img.id === image.id)) return;

  for (const url of new Set([image.thumbUrl, image.previewUrl])) {
    if (url !== image.objectUrl) URL.revokeObjectURL(url);
  }

  // Update everything together so the preview, size and crop always agree
  if ((rotation - image.rotation) % 180 !== 0) {
    const { nativeWidth, nativeHeight } = image;
    image.nativeWidth = nativeHeight;
    image.nativeHeight = nativeWidth;
  }
  image.rotation = rotation;
  image.cropCoordinates = null;
  image.crop = { x: 0, y: 0 };
  image.zoom = 1;
  image.thumbUrl = URL.createObjectURL(thumb);
  image.previewUrl = URL.createObjectURL(preview);
}

/** @param {any} image */
export function releaseImage(image) {
  for (const url of new Set([image.objectUrl, image.thumbUrl, image.previewUrl])) {
    if (url) URL.revokeObjectURL(url);
  }
}

export function clearBatch() {
  // Free up browser memory before clearing the array
  batch.images.forEach(releaseImage);
  batch.images = [];
  batch.activeIndex = 0;
  stopProcessing();
}