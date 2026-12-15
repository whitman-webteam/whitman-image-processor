// src/lib/imageWorkers.js
// Main-thread side of image.worker.js.
import ImageWorker from './image.worker.js?worker';

/** Each worker handles one job at a time. */
function createRunner() {
  const worker = new ImageWorker();
  return {
    /**
     * @param {any} job
     * @returns {Promise<any>}
     */
    run(job) {
      return new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) =>
          data.error ? reject(new Error(data.error)) : resolve(data.result);
        worker.onerror = (e) => reject(new Error(e.message || 'Image worker failed'));
        worker.postMessage(job);
      });
    },
    stop: () => worker.terminate()
  };
}

// --- Thumbnails and previews ---

// Large photos need a lot of memory to decode, so only do a few at once
const MAX_PREPARING = Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
let preparing = 0;

/**
 * Keeps preparing images until getNext() returns null. Safe to call repeatedly.
 * @param {() => any} getNext Returns the next image to prepare and marks it as started
 * @param {(image: any, result: any) => void} onDone result is null if the worker failed
 */
export function startPreparing(getNext, onDone) {
  while (preparing < MAX_PREPARING) {
    const first = getNext();
    if (!first) return;
    preparing++;
    prepareUntilEmpty(first, getNext, onDone);
  }
}

/**
 * @param {any} image
 * @param {() => any} getNext
 * @param {(image: any, result: any) => void} onDone
 */
async function prepareUntilEmpty(image, getNext, onDone) {
  let runner = null;
  while (image) {
    let result = null;
    try {
      runner ??= createRunner();
      result = await runner.run({ task: 'prepare', file: image.file });
    } catch (err) {
      console.warn(`Could not prepare ${image.file.name} in the background:`, err);
      runner?.stop(); // A worker that failed may not respond again, so start fresh
      runner = null;
    }
    onDone(image, result);
    image = getNext();
  }
  runner?.stop(); // Frees the memory used for decoding
  preparing--;
}

// --- Full-size processing (size estimates and export) ---

/** @type {ReturnType<typeof createRunner> | null} */
let processor = null;
/** @type {Promise<any>} */
let lastJob = Promise.resolve();

/**
 * Queues a full-size crop/resize. Resolves to null if isStale() says the
 * result is no longer wanted by the time its turn comes.
 * @param {any} job
 * @param {() => boolean} [isStale]
 * @returns {Promise<Blob | null>}
 */
export function processInWorker(job, isStale) {
  const result = lastJob.then(async () => {
    if (isStale?.()) return null;
    try {
      processor ??= createRunner();
      return await processor.run({ task: 'process', ...job });
    } catch (err) {
      processor?.stop(); // A worker that failed may not respond again, so start fresh
      processor = null;
      throw err;
    }
  });
  lastJob = result.catch(() => {});
  return result;
}

/** Frees the memory held by the processing worker. */
export function stopProcessing() {
  const current = lastJob;
  current.then(() => {
    if (lastJob !== current) return;
    processor?.stop();
    processor = null;
  });
}
