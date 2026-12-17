<script>
  import { batch, releaseImage, rotateImage } from "../batchState.svelte.js";
  import {
    CMS_MAX_KB,
    PRESET_GROUPS,
    getPresetById,
    COMMON_RATIOS,
    parseShrinkId,
    shrinkToFit,
  } from "../presets.js";
  import { processSingleImage } from "../processor.js";
  import { PREVIEW_MAX_SIDE } from "../imageWorkers.js";
  import Cropper from "svelte-easy-crop";
  import { prefersReducedMotion } from "svelte/motion";
  import { slide } from "svelte/transition";

  let activeImage = $derived(batch.images[batch.activeIndex]);

  // --- NEW TOOLBAR STATE ---
  let selectionMethod = $state("shrink"); // 'preset' | 'resolution' | 'ratio' | 'shrink'

  let customWidth = $state(1920);
  let customHeight = $state(1080);

  let selectedRatio = $state("16:9");
  let selectedRatioRes = $state("1920x1080");

  // Shrink limits. Blank (null) means no limit on that side.
  /** @type {number | null} */
  let maxWidth = $state(1440);
  /** @type {number | null} */
  let maxHeight = $state(1440);

  // Keep UI inputs synced when the user clicks between different images
  $effect(() => {
    const pId = activeImage?.presetId || batch.globalPreset;
    if (pId?.startsWith("custom_")) {
      selectionMethod = "resolution";
      const [, w, h] = pId.split("_");
      customWidth = Number(w);
      customHeight = Number(h);
    } else if (pId?.startsWith("ratio_")) {
      selectionMethod = "ratio";
      const [, ratio, w, h] = pId.split("_");
      selectedRatio = ratio;
      selectedRatioRes = `${w}x${h}`;
    } else if (pId?.startsWith("shrink_")) {
      selectionMethod = "shrink";
      const limits = parseShrinkId(pId);
      maxWidth = limits.maxWidth || null;
      maxHeight = limits.maxHeight || null;
    } else {
      selectionMethod = "preset";
    }
  });

  /**
   * @param {string} pId
   * @param {any} [img] Needed for shrink, where output size depends on the image
   * @returns {any}
   */
  function resolvePresetObject(pId, img) {
    if (!pId) return getPresetById("story-detail-thumb");

    if (pId.startsWith("custom_")) {
      const [, w, h] = pId.split("_");
      return {
        id: pId,
        label: "Custom",
        width: Number(w),
        height: Number(h),
        aspect: Number(w) / Number(h),
        type: "crop",
        minKB: 0,
        maxKB: 1000,
      };
    }
    if (pId.startsWith("ratio_")) {
      const [, ratio, w, h] = pId.split("_");
      return {
        id: pId,
        label: `Ratio ${ratio}`,
        width: Number(w),
        height: Number(h),
        aspect: Number(w) / Number(h),
        type: "crop",
        minKB: 0,
        maxKB: 1000,
      };
    }
    if (pId.startsWith("shrink_")) {
      const limits = parseShrinkId(pId);
      // Native size is unknown until the image has loaded
      const size = img?.nativeWidth
        ? shrinkToFit(
            img.nativeWidth,
            img.nativeHeight,
            limits.maxWidth,
            limits.maxHeight,
          )
        : { width: 0, height: 0 };
      return {
        id: pId,
        label: "Shrink",
        ...limits,
        ...size,
        type: "shrink",
        minKB: 0,
        maxKB: 1000,
      };
    }

    return (
      getPresetById(pId) || {
        id: "fallback",
        label: "Fallback",
        width: 1080,
        height: 1080,
        aspect: 1,
        type: "crop",
        minKB: 0,
        maxKB: 1000,
      }
    );
  }

  let currentPreset = $derived(
    resolvePresetObject(
      activeImage?.presetId || batch.globalPreset,
      activeImage,
    ),
  );
  let isShrink = $derived(currentPreset?.type === "shrink");

  // Size Estimation State
  let estimatedKB = $state(0);
  let isEstimating = $state(false);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let debounceTimer;

  // File Naming State
  let includeDate = $state(false);
  let includeResolution = $state(true);
  let isNamingExpanded = $state(false);
  let showNamingList = $derived(isNamingExpanded && batch.images.length > 1);
  const todayString = new Date().toISOString().split("T")[0];

  let indicatorColor = $derived(() => {
    if (estimatedKB === 0) return "#cbd5e1";
    if (estimatedKB > CMS_MAX_KB) return "#ef4444";
    if (estimatedKB > currentPreset.maxKB) return "#eab308";
    if (estimatedKB < currentPreset.minKB) return "#3b82f6";
    return "#22c55e";
  });

  // The info panel describes the original file, so undo any rotation
  let originalSize = $derived.by(() => {
    if (!activeImage?.nativeWidth) return null;
    const { nativeWidth, nativeHeight, rotation } = activeImage;
    return rotation % 180 === 0
      ? { width: nativeWidth, height: nativeHeight }
      : { width: nativeHeight, height: nativeWidth };
  });
  let missingSizeText = $derived(
    activeImage?.status === "error" ? "N/A" : "Loading...",
  );
  let nativeResolution = $derived(
    originalSize
      ? `${originalSize.width} × ${originalSize.height} px`
      : missingSizeText,
  );
  let nativeAspectRatio = $derived(
    originalSize
      ? getRatioString(originalSize.width, originalSize.height)
      : missingSizeText,
  );

  function getGCD(a, b) {
    return b === 0 ? a : getGCD(b, a % b);
  }

  function getRatioString(width, height) {
    if (!width || !height) return "";
    const divisor = getGCD(width, height);
    return `${width / divisor}:${height / divisor}`;
  }

  function formatMimeType(mimeString) {
    if (!mimeString) return "Unknown";
    return mimeString.replace("image/", "").toUpperCase();
  }

  function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  }

  $effect(() => {
    batch.images.forEach((img) => {
      if (img.file && img.baseFilename === undefined) {
        img.baseFilename = img.file.name
          .replace(/\.[^/.]+$/, "")
          .toLowerCase()
          .replace(/[\s_]/g, "-");
      }
      if (img.crop === undefined) {
        img.crop = { x: 0, y: 0 };
      }
      if (img.zoom === undefined) {
        img.zoom = 1;
      }
    });
  });

  function handleFilenameInput(event, img) {
    const input = /** @type {HTMLInputElement} */ (event.target);
    const sanitized = input.value.toLowerCase().replace(/[\s_]/g, "-");

    if (input.value !== sanitized) {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      input.value = sanitized;
      input.setSelectionRange(start, end);
    }
    img.baseFilename = sanitized;
  }

  function getFinalFilename(img) {
    const preset = resolvePresetObject(img.presetId || batch.globalPreset, img);
    let name = img.baseFilename || "image";

    if (includeDate) name = `${todayString}-${name}`;
    if (includeResolution && preset.width)
      name = `${name}-${preset.width}x${preset.height}`;

    const extRaw = batch.exportFormat.split("/")[1] || "webp";
    const finalExt = extRaw === "jpeg" ? "jpg" : extRaw;

    return `${name}.${finalExt}`;
  }

  $effect(() => {
    batch.images.forEach((img) => {
      img.exportFilename = getFinalFilename(img);
    });
  });

  // --- NEW TOOLBAR HANDLERS ---

  function applyGlobalPresetId(newId) {
    batch.globalPreset = newId;
    if (batch.images[batch.activeIndex]) {
      batch.images[batch.activeIndex].presetId = newId;
      batch.images[batch.activeIndex].cropCoordinates = null;
      batch.images[batch.activeIndex].crop = {
        x: Number.MIN_VALUE,
        y: Number.MIN_VALUE,
      };

      setTimeout(() => {
        if (batch.images[batch.activeIndex]) {
          batch.images[batch.activeIndex].crop = { x: 0, y: 0 };
          batch.images[batch.activeIndex].zoom = 1;
        }
      }, 0);
    }
    triggerEstimation();
  }

  function handleMethodChange() {
    if (selectionMethod === "preset") {
      applyGlobalPresetId("story-detail-thumb");
    } else if (selectionMethod === "resolution") {
      applyGlobalPresetId(`custom_${customWidth}_${customHeight}`);
    } else if (selectionMethod === "ratio") {
      const [w, h] = selectedRatioRes.split("x");
      applyGlobalPresetId(`ratio_${selectedRatio}_${w}_${h}`);
    } else if (selectionMethod === "shrink") {
      handleShrinkChange();
    }
  }

  function handleShrinkChange() {
    const w = Math.max(0, Math.round(maxWidth || 0));
    const h = Math.max(0, Math.round(maxHeight || 0));
    applyGlobalPresetId(`shrink_${w}_${h}`);
  }

  function handleCustomResChange() {
    if (customWidth > 0 && customHeight > 0) {
      applyGlobalPresetId(`custom_${customWidth}_${customHeight}`);
    }
  }

  function handleRatioChange() {
    selectedRatioRes = `${COMMON_RATIOS[selectedRatio][0].w}x${COMMON_RATIOS[selectedRatio][0].h}`;
    const [w, h] = selectedRatioRes.split("x");
    applyGlobalPresetId(`ratio_${selectedRatio}_${w}_${h}`);
  }

  function handleRatioResChange(e) {
    const [w, h] = e.target.value.split("x");
    applyGlobalPresetId(`ratio_${selectedRatio}_${w}_${h}`);
  }

  // The cropper shows a smaller preview, so convert its crop to original pixels
  function handleCropComplete({ percent, pixels }, img) {
    if (!img.nativeWidth || !pixels.width || !pixels.height) return;
    const { nativeWidth, nativeHeight } = img;
    const aspect = resolvePresetObject(img.presetId, img).aspect;

    // Derive one side from the other so the crop matches the aspect exactly
    let width = Math.round((percent.width / 100) * nativeWidth);
    let height = Math.round((percent.height / 100) * nativeHeight);
    if (nativeWidth >= nativeHeight * aspect) {
      width = Math.min(nativeWidth, Math.round(height * aspect));
    } else {
      height = Math.min(nativeHeight, Math.round(width / aspect));
    }
    const x = Math.round((percent.x / 100) * nativeWidth);
    const y = Math.round((percent.y / 100) * nativeHeight);

    img.cropCoordinates = {
      x: Math.max(0, Math.min(x, nativeWidth - width)),
      y: Math.max(0, Math.min(y, nativeHeight - height)),
      width,
      height,
    };
  }

  $effect(() => {
    activeImage?.cropCoordinates;
    activeImage?.status;
    activeImage?.rotation;
    currentPreset;
    batch.exportFormat;
    batch.exportQuality;
    triggerEstimation();
  });

  /** @type {HTMLDivElement | undefined} */
  let canvasEl = $state();

  // Crop positions are stored in screen pixels, so when the image area changes
  // size they have to scale with the image to stay on the same spot.
  $effect(() => {
    if (!canvasEl) return;
    let lastWidth = 0;
    let lastHeight = 0;

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      if (lastWidth) {
        // The cropper only measures its space when the window resizes
        window.dispatchEvent(new Event("resize"));

        for (const img of batch.images) {
          if (!img.crop || !img.nativeWidth) continue;
          const ratio =
            getDisplayScale(img, width, height) /
            getDisplayScale(img, lastWidth, lastHeight);
          if (ratio !== 1) {
            img.crop = { x: img.crop.x * ratio, y: img.crop.y * ratio };
          }
        }
      }
      lastWidth = width;
      lastHeight = height;
    });
    observer.observe(canvasEl);
    return () => observer.disconnect();
  });

  // How large the cropper shows a preview: shrunk to fit, but never enlarged
  function getDisplayScale(img, width, height) {
    const isOriginal = img.previewUrl === img.objectUrl;
    const previewScale = isOriginal
      ? 1
      : Math.min(
          1,
          PREVIEW_MAX_SIDE / Math.max(img.nativeWidth, img.nativeHeight),
        );
    return Math.min(
      1,
      width / (img.nativeWidth * previewScale),
      height / (img.nativeHeight * previewScale),
    );
  }

  let estimateId = 0;

  function triggerEstimation() {
    clearTimeout(debounceTimer);
    isEstimating = true;
    const id = ++estimateId;
    const isStale = () => id !== estimateId;

    debounceTimer = setTimeout(async () => {
      const img = activeImage;
      if (img?.status === "error") {
        estimatedKB = 0;
        isEstimating = false;
      }
      // Otherwise this runs again once the image is ready
      if (img?.status !== "ready") return;

      let blob = null;
      try {
        blob = await processSingleImage(
          img,
          currentPreset,
          batch.exportFormat,
          batch.exportQuality,
          isStale,
        );
      } catch (err) {
        console.warn("Could not estimate file size:", err);
      }

      if (isStale()) return; // A newer estimate has replaced this one
      if (blob) estimatedKB = parseFloat((blob.size / 1024).toFixed(2));
      isEstimating = false;
    }, 500);
  }

  function applyPresetToAll() {
    if (!activeImage) return;
    const targetPreset = activeImage.presetId;
    batch.globalPreset = targetPreset;
    batch.images.forEach((img) => {
      if (img.presetId === targetPreset) return; // Keep crops that still fit
      img.presetId = targetPreset;
      // A crop made for another shape would come out stretched, so start over
      img.cropCoordinates = null;
      img.crop = { x: 0, y: 0 };
      img.zoom = 1;
    });
    triggerEstimation();
  }

  function removeImage(index, event) {
    event.stopPropagation();
    const removedImg = batch.images[index];
    if (removedImg) releaseImage(removedImg);
    batch.images.splice(index, 1);

    if (batch.images.length === 0) {
      batch.activeIndex = 0;
    } else if (batch.activeIndex === index) {
      batch.activeIndex = Math.max(0, index - 1);
      triggerEstimation();
    } else if (batch.activeIndex > index) {
      batch.activeIndex--;
    }
  }
</script>

<div class="workspace">
  <aside class="sidebar">
    <div class="queue-header">
      <h3>Queue ({batch.images.length})</h3>
    </div>
    <div class="thumbnail-list">
      {#each batch.images as img, i (img.id)}
        <div
          class="thumb-card {i === batch.activeIndex ? 'active' : ''}"
          onclick={() => (batch.activeIndex = i)}
        >
          {#if img.thumbUrl}
            <img src={img.thumbUrl} alt="Thumbnail {i + 1}" />
          {:else if img.status === "error"}
            <div class="thumb-placeholder">Can't open</div>
          {:else}
            <div class="thumb-placeholder"><div class="spinner"></div></div>
          {/if}
          <span class="badge">{i + 1}</span>
          <button class="delete-btn" onclick={(e) => removeImage(i, e)}
            >&times;</button
          >
        </div>
      {/each}
    </div>

    {#if activeImage}
      <section class="image-info-panel">
        <h4 class="panel-title">Original File Info</h4>
        <ul class="info-list">
          <li>
            <span class="label">Name:</span>
            <span class="value">{activeImage.file?.name}</span>
          </li>
          <li>
            <span class="label">Type:</span>
            <span class="value">{formatMimeType(activeImage.file?.type)}</span>
          </li>
          <li>
            <span class="label">Size:</span>
            <span class="value">{formatBytes(activeImage.file?.size ?? 0)}</span
            >
          </li>
          <li>
            <span class="label">Dimensions:</span>
            <span class="value">{nativeResolution}</span>
          </li>
          <li>
            <span class="label">Ratio:</span>
            <span class="value">{nativeAspectRatio}</span>
          </li>
        </ul>
      </section>
    {/if}
  </aside>

  <main class="editor">
    <header class="toolbar">
      <!-- DYNAMIC RESOLUTION PICKER -->
      <div class="control-group">
        <label for="method">Mode:</label>
        <div class="flex-row flex-center">
          <select
            id="method"
            bind:value={selectionMethod}
            onchange={handleMethodChange}
          >
            <option value="shrink">Shrink (No Crop)</option>
            <option value="preset">Presets</option>
            <option value="resolution">Custom Resolution</option>
            <option value="ratio">Aspect Ratio</option>
          </select>

          {#if selectionMethod === "preset"}
            <select
              class="preset-select"
              value={currentPreset?.id}
              onchange={(e) => applyGlobalPresetId(e.target.value)}
            >
              {#each Object.entries(PRESET_GROUPS) as [heading, items]}
                <optgroup label={heading}>
                  {#each Object.entries(items) as [itemName, presets]}
                    {#each presets as preset}
                      <option value={preset.id}>
                        {preset.label === itemName
                          ? itemName
                          : `${itemName}: ${preset.label}`} ({preset.width}x{preset.height})
                      </option>
                    {/each}
                  {/each}
                </optgroup>
              {/each}
            </select>
          {:else if selectionMethod === "resolution"}
            <div class="custom-res-inputs">
              <input
                type="number"
                bind:value={customWidth}
                onchange={handleCustomResChange}
                min="10"
                title="Width"
              />
              <span>×</span>
              <input
                type="number"
                bind:value={customHeight}
                onchange={handleCustomResChange}
                min="10"
                title="Height"
              />
            </div>
          {:else if selectionMethod === "ratio"}
            <select bind:value={selectedRatio} onchange={handleRatioChange}>
              {#each Object.keys(COMMON_RATIOS) as ratio}
                <option value={ratio}>{ratio}</option>
              {/each}
            </select>
            <select
              bind:value={selectedRatioRes}
              onchange={handleRatioResChange}
            >
              {#each COMMON_RATIOS[selectedRatio] as res}
                <option value="{res.w}x{res.h}">{res.w} × {res.h} px</option>
              {/each}
            </select>
          {:else if selectionMethod === "shrink"}
            <div class="custom-res-inputs">
              <label for="max-width">Max width</label>
              <input
                id="max-width"
                type="number"
                bind:value={maxWidth}
                onchange={handleShrinkChange}
                min="1"
                placeholder="Any"
                title="Pixels. Leave blank for no limit."
              />
              <label for="max-height">Max height</label>
              <input
                id="max-height"
                type="number"
                bind:value={maxHeight}
                onchange={handleShrinkChange}
                min="1"
                placeholder="Any"
                title="Pixels. Leave blank for no limit."
              />
              <span>px</span>
            </div>
          {/if}

          <button
            class="apply-all-btn"
            onclick={applyPresetToAll}
            title="Apply this to all images in the queue"
          >
            Apply to All
          </button>
        </div>
      </div>

      <div class="control-group">
        <label for="format">Format:</label>
        <select
          id="format"
          bind:value={batch.exportFormat}
          onchange={triggerEstimation}
        >
          <option value="image/webp">WebP (Recommended)</option>
          <option value="image/jpeg">JPG</option>
          <option value="image/png">PNG</option>
        </select>
      </div>

      <div class="control-group quality-group">
        <label for="quality"
          >Quality: {Math.round(batch.exportQuality * 100)}%</label
        >
        <input
          id="quality"
          type="range"
          min="0.1"
          max="1"
          step="0.05"
          bind:value={batch.exportQuality}
          oninput={triggerEstimation}
        />
      </div>
    </header>

    <div class="indicator-bar">
      <!-- Aspect Ratio Pill -->
      <div class="indicator-pill aspect-pill">
        Ratio: {isShrink
          ? getRatioString(activeImage?.nativeWidth, activeImage?.nativeHeight)
          : getRatioString(currentPreset?.width, currentPreset?.height)}
      </div>

      <!-- File Size Pill -->
      <div class="indicator-pill" style="background-color: {indicatorColor()}">
        {isEstimating ? "Estimating..." : `${estimatedKB} KB`}
      </div>

      <span class="indicator-text">
        {#if selectionMethod === "preset"}
          Optimal: {currentPreset?.minKB}-{currentPreset?.maxKB} KB |
        {:else if isShrink && currentPreset.width}
          Output: {currentPreset.width} × {currentPreset.height} px
          {#if currentPreset.width === activeImage?.nativeWidth && currentPreset.height === activeImage?.nativeHeight}
            (original size)
          {/if} |
        {/if}
        CMS Max: {CMS_MAX_KB} KB
      </span>
      <span class="size-warning" role="status">
        {#if !isEstimating && estimatedKB > CMS_MAX_KB}
          <span aria-hidden="true">⚠</span> Over the CMS limit
        {/if}
      </span>
    </div>

    <div class="canvas-container" bind:this={canvasEl}>
      {#if activeImage?.status === "error"}
        <div class="canvas-message">
          This file can't be opened. It may be damaged or in a format your
          browser doesn't support.
        </div>
      {:else if !activeImage?.previewUrl}
        <div class="canvas-message" role="status">
          <div class="spinner spinner-large"></div>
          Loading image...
        </div>
      {:else if isShrink}
        <img
          class="shrink-preview"
          src={activeImage.previewUrl}
          alt="Full, uncropped preview"
        />
      {:else if activeImage?.crop}
        {#key activeImage.previewUrl}
          {@const img = activeImage}
          <Cropper
            image={img.previewUrl}
            bind:crop={img.crop}
            bind:zoom={img.zoom}
            aspect={currentPreset?.aspect}
            oncropcomplete={(e) => handleCropComplete(e, img)}
          />
        {/key}
      {/if}

      {#if activeImage?.status === "ready"}
        <div class="image-controls">
          {#if !isShrink && activeImage.zoom !== undefined}
            <div class="zoom-control">
              <label for="zoom">Zoom</label>
              <input
                id="zoom"
                type="range"
                min="1"
                max="3"
                step="0.1"
                bind:value={activeImage.zoom}
              />
            </div>
          {/if}
          <button
            type="button"
            class="rotate-btn"
            onclick={() => rotateImage(activeImage)}
            title="Rotate this image 90° clockwise"
          >
            <span aria-hidden="true">↻</span> Rotate
          </button>
        </div>
      {/if}

      <!-- Covers the image instead of squeezing it, so the image stays put -->
      {#if showNamingList}
        <div
          id="naming-list"
          class="naming-list"
          transition:slide={{ duration: prefersReducedMotion.current ? 0 : 200 }}
          onintroend={(e) =>
            e.currentTarget
              .querySelector(".active-row")
              ?.scrollIntoView({ block: "nearest" })}
        >
          <table class="naming-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Original Filename</th>
                <th>Base Filename (Editable)</th>
                <th>Final Output Preview</th>
              </tr>
            </thead>
            <tbody>
              {#each batch.images as img, i}
                <tr class={i === batch.activeIndex ? "active-row" : ""}>
                  <td class="col-index">{i + 1}</td>
                  <td class="col-original" title={img.file?.name}
                    >{img.file?.name}</td
                  >
                  <td class="col-input">
                    <input
                      type="text"
                      value={img.baseFilename || ""}
                      oninput={(e) => handleFilenameInput(e, img)}
                      class="filename-input"
                    />
                  </td>
                  <td class="col-preview">{getFinalFilename(img)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>

    <div class="naming-bar">
      <label class="current-label" for="current-filename">Filename</label>
      <input
        id="current-filename"
        type="text"
        value={activeImage?.baseFilename || ""}
        oninput={(e) => handleFilenameInput(e, activeImage)}
        class="filename-input current-input"
      />
      {#if activeImage}
        {@const finalName = getFinalFilename(activeImage)}
        <span class="current-preview" title={finalName}>→ {finalName}</span>
      {/if}

      <div class="naming-toggles">
        <label class="toggle-label" title="Applies to every file"
          ><input type="checkbox" bind:checked={includeDate} /> Prepend Date</label
        >
        <label class="toggle-label" title="Applies to every file"
          ><input type="checkbox" bind:checked={includeResolution} /> Append Resolution</label
        >
      </div>

      {#if batch.images.length > 1}
        <button
          type="button"
          class="naming-expand-btn"
          aria-expanded={showNamingList}
          aria-controls="naming-list"
          onclick={() => (isNamingExpanded = !isNamingExpanded)}
        >
          {showNamingList ? "Hide List" : `Show All ${batch.images.length}`}
          <span class="chevron" class:open={showNamingList} aria-hidden="true"
          ></span>
        </button>
      {/if}
    </div>
  </main>
</div>

<style>
  /* Base Workspace Styles */
  .workspace {
    display: flex;
    height: 100%;
    min-height: 520px;
    background: #ffffff;
    border: 1px solid #6cb2e2;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 4px 6px -1px rgba(0, 40, 104, 0.15);
  }
  .sidebar {
    width: 280px;
    background: #eff2f9;
    border-right: 1px solid #6cb2e2;
    display: flex;
    flex-direction: column;
  }
  .queue-header {
    padding: 16px;
    border-bottom: 1px solid #6cb2e2;
    background: #002868;
  }
  .queue-header h3 {
    margin: 0;
    font-size: 1rem;
    color: #ffffff;
  }
  .thumbnail-list {
    flex: 1;
    overflow-y: auto;
    padding: 16px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-auto-rows: max-content; /* Scroll instead of overlapping in large batches */
    gap: 8px;
    align-content: start;
  }
  .thumb-card {
    position: relative;
    aspect-ratio: 1;
    padding: 0;
    border: 3px solid transparent;
    border-radius: 8px;
    overflow: hidden;
    cursor: pointer;
    background: #ffffff;
  }
  .thumb-card.active {
    border-color: #ffc627;
    box-shadow: 0 0 8px rgba(255, 198, 39, 0.5);
  }
  .thumb-card img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .thumb-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.75rem;
    color: #333333;
  }
  .spinner {
    width: 24px;
    height: 24px;
    box-sizing: border-box;
    border: 3px solid #6cb2e2;
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  .spinner-large {
    width: 48px;
    height: 48px;
    border-width: 4px;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .badge {
    position: absolute;
    top: 4px;
    left: 4px;
    background: #010e30;
    color: #ffffff;
    font-size: 0.7rem;
    padding: 2px 6px;
    border-radius: 4px;
    pointer-events: none;
  }
  .delete-btn {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: rgba(1, 14, 48, 0.6);
    color: #ffffff;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    opacity: 0.8;
    transition: all 0.2s;
    padding: 0;
    padding-bottom: 2px;
  }
  .delete-btn:hover {
    background: #d32f2f;
    opacity: 1;
    transform: scale(1.1);
  }
  .image-info-panel {
    background: #ffffff;
    border-top: 1px solid #6cb2e2;
    padding: 16px;
    font-size: 0.815rem;
  }
  .panel-title {
    margin: 0 0 12px 0;
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #002868;
  }
  .info-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .info-list li {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .info-list .label {
    color: #333333;
    font-weight: 500;
  }
  .info-list .value {
    color: #010e30;
    font-family: monospace;
    font-weight: 600;
    background: #eff2f9;
    padding: 2px 6px;
    border-radius: 4px;
    border: 1px solid #6cb2e2;
  }

  /* Editor & Toolbar */
  .editor {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .toolbar {
    padding: 12px 16px;
    border-bottom: 1px solid #6cb2e2;
    display: flex;
    gap: 12px 16px;
    background: #ffffff;
    flex-wrap: wrap;
    flex-shrink: 0;
  }
  .control-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .control-group label {
    font-size: 0.75rem;
    font-weight: 600;
    color: #002868;
  }

  .preset-select {
    max-width: 270px; /* Keeps the toolbar on one row. The open list shows full names */
    text-overflow: ellipsis;
  }
  .quality-group {
    flex: 1 1 110px;
    max-width: 160px;
  }
  .quality-group input {
    box-sizing: border-box;
    width: 100%;
  }

  /* Flex Utils */
  .flex-row {
    display: flex;
    gap: 8px;
  }
  .flex-center {
    align-items: center;
  }

  /* Inputs */
  select,
  input[type="range"] {
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid #6cb2e2;
    font-size: 0.875rem;
    background-color: #ffffff;
    color: #010e30;
  }

  .custom-res-inputs {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.875rem;
    color: #002868;
    font-weight: 600;
  }
  .custom-res-inputs input {
    width: 60px;
    padding: 4px;
    text-align: center;
    border-radius: 6px;
    border: 1px solid #6cb2e2;
    font-size: 0.875rem;
  }

  .apply-all-btn {
    padding: 4px 12px;
    border-radius: 6px;
    border: 1px solid #002868;
    background-color: #002868;
    font-size: 0.75rem;
    font-weight: 600;
    color: #ffffff;
    cursor: pointer;
    transition: all 0.2s;
  }
  .apply-all-btn:hover {
    background-color: #010e30;
    border-color: #010e30;
  }

  /* Indicators & Canvas */
  .indicator-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 16px;
    background: #eff2f9;
    border-bottom: 1px solid #6cb2e2;
    flex-shrink: 0;
  }
  .indicator-pill {
    padding: 4px 12px;
    border-radius: 99px;
    color: white;
    font-size: 0.875rem;
    font-weight: 600;
    transition: background-color 0.3s;
    min-width: 80px;
    text-align: center;
  }
  .indicator-text {
    font-size: 0.75rem;
    color: #333333;
  }
  .size-warning {
    font-size: 0.815rem;
    font-weight: 600;
    color: #b91c1c;
  }
  .aspect-pill {
    background-color: #002868;
  }
  .canvas-container {
    flex: 1;
    position: relative;
    background: #010e30;
    min-height: 250px;
  }
  .image-controls {
    position: absolute;
    top: 12px;
    right: 12px;
    z-index: 1;
    display: flex;
    gap: 8px;
  }
  .zoom-control {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    border: 1px solid #6cb2e2;
    border-radius: 6px;
    background: #ffffff;
    color: #002868;
    font-size: 0.815rem;
    font-weight: 600;
  }
  .zoom-control input {
    width: 120px;
    padding: 0;
    border: none;
  }
  .rotate-btn {
    padding: 6px 12px;
    border: 1px solid #6cb2e2;
    border-radius: 6px;
    background: #ffffff;
    color: #002868;
    font: inherit;
    font-size: 0.815rem;
    font-weight: 600;
    cursor: pointer;
  }
  .rotate-btn:hover {
    background: #eff2f9;
  }
  .rotate-btn:focus-visible {
    outline: 3px solid #ffc627;
    outline-offset: 2px;
  }
  .canvas-message {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 24px;
    text-align: center;
    color: #ffffff;
    font-size: 0.875rem;
  }
  .shrink-preview {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  /* File naming: one row for the current file, plus a list that slides up */
  .naming-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 16px;
    background: #ffffff;
    border-top: 1px solid #6cb2e2;
  }
  .current-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: #002868;
  }
  .current-input {
    flex: 1 1 160px;
    min-width: 100px;
    max-width: 360px;
  }
  .current-preview {
    flex: 1 1 200px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: monospace;
    font-size: 0.815rem;
    font-weight: 600;
    color: #002868;
  }
  .naming-expand-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border: 1px solid #002868;
    border-radius: 6px;
    background: #ffffff;
    color: #002868;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .naming-expand-btn:hover {
    background: #eff2f9;
  }
  .naming-expand-btn:focus-visible {
    outline: 3px solid #ffc627;
    outline-offset: 2px;
  }
  .chevron {
    width: 6px;
    height: 6px;
    border: solid currentColor;
    border-width: 2px 0 0 2px;
    transform: translateY(2px) rotate(45deg);
  }
  .chevron.open {
    transform: translateY(-2px) rotate(225deg);
  }
  .naming-toggles {
    display: flex;
    gap: 16px;
  }
  .toggle-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.815rem;
    color: #333333;
    white-space: nowrap;
    cursor: pointer;
  }
  .naming-list {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 2; /* Above the Rotate button */
    max-height: 100%;
    overflow-y: auto;
    background: #eff2f9;
  }
  .naming-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.815rem;
    text-align: left;
  }
  .naming-table th {
    position: sticky;
    top: 0;
    background: #6cb2e2;
    padding: 8px 16px;
    color: #010e30;
    font-weight: 600;
    border-bottom: 1px solid #002868;
    z-index: 10;
  }
  .naming-table td {
    padding: 8px 16px;
    border-bottom: 1px solid #6cb2e2;
    vertical-align: middle;
  }
  .active-row td {
    background-color: rgba(255, 198, 39, 0.15);
  }
  .col-index {
    width: 40px;
    color: #333333;
    font-weight: 500;
  }
  .col-original {
    width: 25%;
    color: #333333;
    font-family: monospace;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 150px;
  }
  .col-input {
    width: 40%;
  }
  .filename-input {
    box-sizing: border-box;
    width: 100%;
    padding: 6px 8px;
    border: 1px solid #6cb2e2;
    border-radius: 4px;
    font-family: monospace;
    font-size: 0.815rem;
    color: #010e30;
  }
  .filename-input:focus {
    outline: none;
    border-color: #002868;
    box-shadow: 0 0 0 1px #002868;
  }
  .col-preview {
    font-family: monospace;
    color: #002868;
    font-weight: 600;
  }
</style>