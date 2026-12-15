<script>
  import { CMS_MAX_KB } from "../presets.js";

  let { files, total, onDownload, onCancel } = $props();

  /** @type {HTMLDialogElement} */
  let dialog;

  $effect(() => {
    dialog.showModal();
  });

  let heading = $derived.by(() => {
    if (total === 1) return `This image is over ${CMS_MAX_KB} KB`;
    const verb = files.length === 1 ? "is" : "are";
    return `${files.length} of ${total} images ${verb} over ${CMS_MAX_KB} KB`;
  });

  /** @param {number} bytes */
  function formatKB(bytes) {
    // Round up so a file just over the limit never reads as exactly at it
    return `${Math.ceil(bytes / 1024).toLocaleString()} KB`;
  }
</script>

<!-- Escape closes the dialog the same way as Go Back -->
<dialog
  bind:this={dialog}
  aria-labelledby="oversize-title"
  oncancel={(e) => {
    e.preventDefault();
    onCancel();
  }}
>
  <h2 id="oversize-title">{heading}</h2>
  <p>
    The CMS doesn't accept images over {CMS_MAX_KB} KB. To make them smaller, go
    back and lower the quality or dimensions, or switch from PNG to WebP. If
    they aren't for the CMS, you can download them as they are.
  </p>

  <ul>
    {#each files as file (file.number)}
      <li>
        <span class="number">{file.number}</span>
        <span class="name">{file.name}</span>
        <span class="size">{formatKB(file.blob.size)}</span>
      </li>
    {/each}
  </ul>

  <div class="dialog-actions">
    <button type="button" class="btn-secondary" onclick={onDownload}>
      Download Anyway
    </button>
    <!-- svelte-ignore a11y_autofocus (safe choice gets focus when the dialog opens) -->
    <button type="button" class="btn-back" onclick={onCancel} autofocus>
      Go Back
    </button>
  </div>
</dialog>

<style>
  dialog {
    width: min(560px, calc(100vw - 48px));
    box-sizing: border-box;
    padding: 24px;
    border: 1px solid #6cb2e2;
    border-radius: 12px;
    color: #010e30;
    box-shadow: 0 10px 30px rgba(1, 14, 48, 0.35);
  }
  dialog::backdrop {
    background: rgba(1, 14, 48, 0.6);
  }
  h2 {
    margin: 0 0 8px;
    font-size: 1.25rem;
    color: #002868;
  }
  p {
    margin: 0 0 16px;
    font-size: 0.875rem;
    line-height: 1.5;
  }
  ul {
    list-style: none;
    margin: 0 0 20px;
    padding: 0;
    max-height: 240px;
    overflow-y: auto;
    border: 1px solid #6cb2e2;
    border-radius: 6px;
    font-size: 0.815rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
  }
  li + li {
    border-top: 1px solid #d5e6f3;
  }
  .number {
    padding: 2px 6px;
    border-radius: 4px;
    background: #010e30;
    color: #ffffff;
    font-size: 0.7rem;
  }
  .name {
    flex: 1;
    min-width: 0;
    font-family: monospace;
    overflow-wrap: anywhere;
  }
  .size {
    font-weight: 600;
    color: #b91c1c;
    white-space: nowrap;
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
  }
  button {
    padding: 8px 20px;
    border: 1px solid #002868;
    border-radius: 6px;
    font: inherit;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-secondary {
    background: #ffffff;
    color: #002868;
  }
  .btn-secondary:hover {
    background: #eff2f9;
  }
  .btn-back {
    background: #002868;
    color: #ffffff;
  }
  .btn-back:hover {
    background: #010e30;
  }
  button:focus-visible {
    outline: 3px solid #ffc627;
    outline-offset: 2px;
  }
</style>
