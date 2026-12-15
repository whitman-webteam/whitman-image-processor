<script>
  let { done, total, onCancel } = $props();

  /** @type {HTMLDialogElement} */
  let dialog;

  $effect(() => {
    // Wait a moment so small batches don't flash a dialog
    const timer = setTimeout(() => dialog.showModal(), 300);
    return () => clearTimeout(timer);
  });
</script>

<!-- Escape does the same as Cancel -->
<dialog
  bind:this={dialog}
  aria-labelledby="progress-title"
  oncancel={(e) => {
    e.preventDefault();
    onCancel();
  }}
>
  <h2 id="progress-title">
    {done < total ? "Processing images" : "Preparing download"}
  </h2>
  <progress max={total} value={done} aria-labelledby="progress-title"
  ></progress>
  <div class="progress-footer">
    <span class="count">{done} of {total} done</span>
    <button type="button" onclick={onCancel}>Cancel</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(440px, calc(100vw - 48px));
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
    margin: 0 0 16px;
    font-size: 1.25rem;
    color: #002868;
  }
  progress {
    display: block;
    width: 100%;
    height: 12px;
    appearance: none;
    border: none;
    border-radius: 99px;
    overflow: hidden;
    background: #d5e6f3;
  }
  progress::-webkit-progress-bar {
    background: #d5e6f3;
  }
  progress::-webkit-progress-value {
    background: #002868;
    border-radius: 99px;
    transition: width 0.2s;
  }
  progress::-moz-progress-bar {
    background: #002868;
    border-radius: 99px;
  }
  .progress-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 16px;
    font-size: 0.875rem;
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  button {
    padding: 8px 20px;
    border: 1px solid #002868;
    border-radius: 6px;
    background: #ffffff;
    color: #002868;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  button:hover {
    background: #eff2f9;
  }
  button:focus-visible {
    outline: 3px solid #ffc627;
    outline-offset: 2px;
  }
</style>
