// src/lib/presets.js

// Larger files still export, but the app warns about them
export const CMS_MAX_KB = 780;

export const PRESET_GROUPS = {
  "Pages": {
    "Story Detail": [
      { id: 'story-detail-thumb', label: 'Thumbnail', width: 750, height: 600, aspect: 750 / 600, type: 'fixed', minKB: 40, maxKB: 200 },
      { id: 'story-detail-featured-image', label: 'Featured Image', width: 1152, height: 648, aspect: 1152 / 648, type: 'fixed', minKB: 100, maxKB: 400 }
    ],
    "Profile Detail": [
      { id: 'profile-detail-thumb', label: 'Thumbnail', width: 600, height: 600, aspect: 600 / 600, type: 'fixed', minKB: 40, maxKB: 200 }
    ]
  },
  "Components": {
    "Card Image Item": [
      { id: 'card-image-item', label: 'Card Image Item', width: 750, height: 600, aspect: 750 / 600, type: 'fixed', minKB: 40, maxKB: 200 }
    ],
    "Image Gallery": [
      { id: 'gallery-50-50', label: '50/50 Layout', width: 560, height: 500, aspect: 560 / 500, type: 'fixed', minKB: 50, maxKB: 250 },
      { id: 'gallery-30-60-large', label: '30/60 Layout (Large)', width: 758, height: 500, aspect: 758 / 500, type: 'fixed', minKB: 50, maxKB: 300 },
      { id: 'gallery-30-60-small', label: '30/60 Layout (Small)', width: 363, height: 500, aspect: 363 / 500, type: 'fixed', minKB: 50, maxKB: 200 },
      { id: 'gallery-single', label: 'Single-Large', width: 1152, height: 500, aspect: 1152 / 500, type: 'fixed', minKB: 100, maxKB: 350 }
    ]
  }
};

/** @type {Record<string, {w: number, h: number}[]>} */
export const COMMON_RATIOS = {
  '16:9': [{ w: 1920, h: 1080 }, { w: 1280, h: 720 }, { w: 1152, h: 648 }, { w: 854, h: 480 }],
  '4:3': [{ w: 1600, h: 1200 }, { w: 1024, h: 768 }, { w: 800, h: 600 }],
  '1:1': [{ w: 800, h: 800 }, { w: 600, h: 600 }],
  '3:2': [{ w: 1800, h: 1200 }, { w: 1080, h: 720 }],
  '2:3': [{ w: 1200, h: 1800 }, { w: 720, h: 1080 }],
};

/**
 * Scales dimensions down to fit within a max width and/or height, keeping the
 * aspect ratio. Never enlarges. A max of 0 means "no limit" on that side.
 * @param {number} srcWidth
 * @param {number} srcHeight
 * @param {number} maxWidth
 * @param {number} maxHeight
 */
export function shrinkToFit(srcWidth, srcHeight, maxWidth, maxHeight) {
  const scale = Math.min(
    1,
    maxWidth ? maxWidth / srcWidth : 1,
    maxHeight ? maxHeight / srcHeight : 1
  );
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale))
  };
}

/**
 * Largest centered crop with the given aspect ratio. Matches where the crop
 * starts in the editor before anyone moves or zooms it.
 * @param {number} srcWidth
 * @param {number} srcHeight
 * @param {number} aspect
 */
export function centerCrop(srcWidth, srcHeight, aspect) {
  const isWider = srcWidth >= srcHeight * aspect;
  const width = isWider ? Math.max(1, Math.round(srcHeight * aspect)) : srcWidth;
  const height = isWider ? srcHeight : Math.max(1, Math.round(srcWidth / aspect));
  return {
    x: Math.round((srcWidth - width) / 2),
    y: Math.round((srcHeight - height) / 2),
    width,
    height
  };
}

/**
 * Parses a shrink_MAXW_MAXH preset ID.
 * @param {string} id
 */
export function parseShrinkId(id) {
  const [, w, h] = id.split('_');
  return { maxWidth: Number(w) || 0, maxHeight: Number(h) || 0 };
}

/** @param {string} id */
export function getPresetById(id) {
  const presets = Object.values(PRESET_GROUPS).flatMap((items) => Object.values(items).flat());
  return presets.find((preset) => preset.id === id) ?? null;
}