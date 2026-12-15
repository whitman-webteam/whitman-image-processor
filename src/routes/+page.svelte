<script>
  import Dropzone from '$lib/components/Dropzone.svelte';
  import Workspace from '$lib/components/Workspace.svelte';
  import ProgressDialog from '$lib/components/ProgressDialog.svelte';
  import OversizeDialog from '$lib/components/OversizeDialog.svelte';
  import { batch, clearBatch } from '$lib/batchState.svelte.js';
  import { processBatch, downloadFiles } from '$lib/processor.js';
  import { CMS_MAX_KB, getPresetById, parseShrinkId } from '$lib/presets.js';
  import { resolve } from '$app/paths';

  let isProcessing = $state(false);
  let processedCount = $state(0);
  let processingTotal = $state(0);
  /** @type {symbol | null} */
  let currentRun = null; // Cleared or replaced when a run is cancelled
  let loadedCount = $derived(
    batch.images.filter((img) => img.status === 'ready' || img.status === 'error').length
  );
  let isLoading = $derived(loadedCount < batch.images.length);

  // Wrapper to safely decode our new custom and ratio IDs for the processor
  function resolveDynamicPreset(pId) {
    if (pId?.startsWith('shrink_')) {
      // Output size depends on each image, so the processor works it out
      return { id: pId, type: 'shrink', ...parseShrinkId(pId) };
    }
    if (pId?.startsWith('custom_') || pId?.startsWith('ratio_')) {
      const parts = pId.split('_');
      // custom_W_H or ratio_R_W_H
      const w = Number(parts[parts.length - 2]);
      const h = Number(parts[parts.length - 1]);
      return { id: pId, width: w, height: h, aspect: w / h };
    }
    return getPresetById(pId);
  }

  /** @type {{ number: number, name: string, blob: Blob }[]} */
  let processedFiles = $state.raw([]);
  let oversizeFiles = $derived(
    processedFiles.filter((file) => file.blob.size > CMS_MAX_KB * 1024)
  );

  async function handleProcess() {
    const images = [...batch.images]; // Copy, so the batch can't change partway through
    processedCount = 0;
    processingTotal = images.length;
    isProcessing = true;
    const run = (currentRun = Symbol());
    const isCancelled = () => currentRun !== run;
    try {
      const files = await processBatch(
        images,
        batch.exportFormat,
        batch.exportQuality,
        resolveDynamicPreset, // Pass our wrapper instead
        (done) => {
          if (!isCancelled()) processedCount = done;
        },
        isCancelled
      );
      if (isCancelled()) return;
      if (files.some((file) => file.blob.size > CMS_MAX_KB * 1024)) {
        processedFiles = files; // Opens the warning, which decides what happens next
      } else {
        await downloadFiles(files);
      }
    } finally {
      if (!isCancelled()) isProcessing = false;
    }
  }

  function cancelProcessing() {
    currentRun = null;
    isProcessing = false;
  }

  function downloadAnyway() {
    const files = processedFiles;
    processedFiles = [];
    downloadFiles(files);
  }
</script>

<div class="page" class:editing={batch.images.length > 0}>
  <header class="site-header">
    <div class="header-inner">
      <div class="brand">
        <img src={resolve('/whitman-college.svg')} alt="Whitman College" class="header-logo" />
        <h1>CMS Image Processor</h1>
      </div>

      {#if batch.images.length > 0}
        <div class="actions">
          <button onclick={clearBatch} class="btn-clear" disabled={isProcessing}>Start Over</button>
          <button onclick={handleProcess} class="btn-primary" disabled={isProcessing || isLoading}>
            {#if isProcessing}
              Processing...
            {:else if isLoading}
              Loading {loadedCount} of {batch.images.length}...
            {:else}
              Process & Download
            {/if}
          </button>
        </div>
      {/if}
    </div>
  </header>

  {#if batch.images.length === 0}
    <section class="intro">
      <div class="intro-inner">
        <h2>Prepare Images for the Web</h2>
        <p>
          Shrink, crop, rotate and convert up to 100 images at once, then download them ready for
          the CMS.
        </p>
      </div>
    </section>
  {/if}

  <main class="container">
    {#if batch.images.length === 0}
      <Dropzone />
    {:else}
      <Workspace />
    {/if}
  </main>
</div>

{#if isProcessing}
  <ProgressDialog
    done={processedCount}
    total={processingTotal}
    onCancel={cancelProcessing}
  />
{/if}

{#if oversizeFiles.length > 0}
  <OversizeDialog
    files={oversizeFiles}
    total={processedFiles.length}
    onDownload={downloadAnyway}
    onCancel={() => (processedFiles = [])}
  />
{/if}

<style>
  @import url('https://fonts.googleapis.com/css2?family=Lora:wght@400;600;700&family=Montserrat:wght@400;500;600;700&display=swap');

  :global(body) {
    margin: 0;
    font-family: 'Montserrat', Calibri, system-ui, -apple-system, sans-serif;
    background-color: #f1f5f9;
  }
  
  :global(h1, h2, h3, h4, h5, h6) {
    font-family: 'Lora', Georgia, serif;
  }

  .site-header {
    background: #002868;
    color: #ffffff;
  }
  .header-inner,
  .intro-inner,
  .container {
    box-sizing: border-box;
    max-width: 1448px;
    margin: 0 auto;
    padding: 24px;
  }

  /* While editing, fill the window so the image gets as much room as possible */
  .editing {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
  }
  .editing .header-inner,
  .editing .container {
    max-width: none;
    padding-inline: 16px;
  }
  .editing .container {
    flex: 1;
    min-height: 0;
    width: 100%;
    padding-block: 16px;
  }

  .header-inner {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px 24px;
    min-height: 80px;
    padding-block: 16px;
  }
  .brand {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 20px;
  }
  .header-logo {
    width: 288px;
    max-width: 100%;
    height: auto;
    display: block;
  }
  h1 {
    margin: 0;
    padding-left: 20px;
    border-left: 1px solid #ffffff;
    font-size: 1.25rem;
    font-weight: 600;
    line-height: 48px;
    color: #ffffff;
  }

  .intro {
    background: #002868 url('$lib/assets/header-lines.svg') center / auto repeat;
    color: #ffffff;
  }
  .intro-inner {
    padding-block: 48px 56px;
  }
  .intro h2 {
    margin: 0 0 16px;
    font-size: clamp(2rem, 4vw, 3rem);
    font-weight: 600;
    line-height: 1.2;
    color: #ffffff;
  }
  .intro p {
    max-width: 720px;
    margin: 0;
    font-size: 1.125rem;
    line-height: 1.6;
  }

  .actions {
    display: flex;
    gap: 12px;
  }
  .actions button {
    padding: 10px 20px;
    border: 1px solid #ffc627;
    border-radius: 6px;
    font: inherit;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }
  .actions button:focus-visible {
    outline: 3px solid #ffffff;
    outline-offset: 2px;
  }
  .actions .btn-clear {
    border-color: #ffffff;
    background: transparent;
    color: #ffffff;
  }
  .btn-clear:hover {
    background: rgba(255, 255, 255, 0.15);
  }
  .btn-primary {
    background: #ffc627;
    color: #010e30;
    font-variant-numeric: tabular-nums;
  }
  .btn-primary:hover {
    background: #ffd65c;
  }
  .actions button:disabled {
    opacity: 0.7;
    cursor: progress;
  }

  @media (max-width: 640px) {
    .header-logo {
      width: 220px;
    }
    h1 {
      padding-left: 0;
      border-left: none;
      line-height: 1.3;
    }
  }
</style>