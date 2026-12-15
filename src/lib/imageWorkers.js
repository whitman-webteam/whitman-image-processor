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

// Large photos need a lot of memory to decode, so only do a few at once
export const MAX_WORKERS = Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

// --- Thumbnails and previews ---

// Big enough to look sharp in the editor on this screen
export const PREVIEW_MAX_SIDE = Math.min(
  3072,
  Math.max(2048, Math.max(screen.width, screen.height) * devicePixelRatio)
);

let preparing = 0;

/**
 * Keeps preparing images until getNext() returns null. Safe to call repeatedly.
 * @param {() => any} getNext Returns the next image to prepare and marks it as started
 * @param {(image: any, result: any) => void} onDone result is null if the worker failed
 */
export function startPreparing(getNext, onDone) {
  while (preparing < MAX_WORKERS) {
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
      result = await runner.run({
        task: 'prepare',
        file: image.file,
        previewMaxSide: PREVIEW_MAX_SIDE
      });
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

/** @type {{ runner: ReturnType<typeof createRunner>, busy: boolean, imageId: string | null }[]} */
let processors = [];
/** @type {{ job: any, isStale?: () => boolean, resolve: (blob: Blob | null) => void, reject: (err: unknown) => void }[]} */
const waiting = [];
let stopWhenIdle = false;

/**
 * Queues a full-size crop/resize. Resolves to null if isStale() says the
 * result is no longer wanted by the time its turn comes.
 * @param {any} job
 * @param {() => boolean} [isStale]
 * @returns {Promise<Blob | null>}
 */
export function processInWorker(job, isStale) {
  stopWhenIdle = false;
  return new Promise((resolve, reject) => {
    waiting.push({ job, isStale, resolve, reject });
    startWaitingJobs();
  });
}

function startWaitingJobs() {
  while (waiting.length > 0) {
    if (waiting[0].isStale?.()) {
      waiting.shift()?.resolve(null);
      continue;
    }

    // A worker that just handled this image still has it decoded
    const idle = processors.filter((p) => !p.busy);
    let processor = idle.find((p) => p.imageId === waiting[0].job.imageId) ?? idle[0];
    if (!processor) {
      if (processors.length >= MAX_WORKERS) return;
      try {
        processor = { runner: createRunner(), busy: false, imageId: null };
      } catch (err) {
        waiting.shift()?.reject(err);
        continue;
      }
      processors.push(processor);
    }
    runJob(processor, /** @type {typeof waiting[0]} */ (waiting.shift()));
  }

  if (stopWhenIdle && processors.every((p) => !p.busy)) {
    processors.forEach((p) => p.runner.stop());
    processors = [];
  }
}

/**
 * @param {typeof processors[0]} processor
 * @param {typeof waiting[0]} entry
 */
async function runJob(processor, { job, resolve, reject }) {
  processor.busy = true;
  processor.imageId = job.imageId;
  try {
    resolve(await processor.runner.run({ task: 'process', ...job }));
  } catch (err) {
    processor.runner.stop(); // A worker that failed may not respond again, so start fresh
    processors = processors.filter((p) => p !== processor);
    reject(err);
  }
  processor.busy = false;
  startWaitingJobs();
}

/** Frees the memory held by the processing workers once they finish. */
export function stopProcessing() {
  stopWhenIdle = true;
  startWaitingJobs();
}
