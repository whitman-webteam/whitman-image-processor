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

<main class="container">
  <header class="app-header">
    <div class="brand-title">
      <div class="logo-box">
        <img src={resolve('/whitman-college.svg')} alt="Whitman College" class="header-logo" />
      </div>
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
  </header>

  {#if batch.images.length === 0}
    <Dropzone />
  {:else}
    <Workspace />
  {/if}
</main>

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
  @import url('https://fonts.googleapis.com/css2?family=Lora:wght@400;700&family=Montserrat:wght@400;500;600;700&display=swap');

  :global(body) {
    margin: 0;
    font-family: 'Montserrat', Calibri, system-ui, -apple-system, sans-serif;
    background-color: #f1f5f9;
  }
  
  :global(h1, h2, h3, h4, h5, h6) {
    font-family: 'Lora', Georgia, serif;
  }

  .container {
    max-width: 1400px;
    margin: 0 auto;
    padding: 24px;
  }
  .app-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 24px;
  }
  .brand-title {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .logo-box {
    background-color: #002868;
    padding: 8px 12px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .header-logo {
    height: 20px; 
    width: auto;
    display: block;
  }
  h1 {
    color: #0f172a;
    margin: 0;
  }
  .actions {
    display: flex;
    gap: 12px;
  }
  .btn-clear {
    background: white;
    color: #ef4444;
    border: 1px solid #fca5a5;
    padding: 8px 16px;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 600;
  }
  .btn-primary {
    background: #002868; 
    color: white;
    border: none;
    padding: 8px 24px;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 600;
  }
  .btn-primary:hover {
    background: #010E30;
  }
  .btn-primary:disabled {
    opacity: 0.7;
    cursor: progress;
  }
</style>