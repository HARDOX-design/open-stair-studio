<script>
  import { blueprintTabs } from './blueprint-shell.js';
  export let tabs;
  export let active;
  export let hint;
  export let select;

  const id = name => 'ribbon-tab-' + name.toLowerCase().replaceAll(' ', '-');
  let strip;
  let panel;

  function keyboard(node) {
    function enter(event) {
      if (event.key !== 'ArrowDown' || !event.target.matches('[role="tab"]')) return;
      event.preventDefault();
      (panel.querySelector('button:enabled, select:enabled, input:enabled:not([hidden])') ?? panel).focus();
    }
    function leave(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      strip.querySelector('[aria-selected="true"]')?.focus();
    }
    function focusRibbon(event) {
      if (event.key !== 'F10' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
          event.defaultPrevented || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      strip.querySelector('[aria-selected="true"]')?.focus();
    }
    window.addEventListener('keydown', focusRibbon);
    strip.addEventListener('keydown', enter);
    node.addEventListener('keydown', leave);
    return { destroy() {
      window.removeEventListener('keydown', focusRibbon);
      strip?.removeEventListener('keydown', enter);
      node.removeEventListener('keydown', leave);
    }};
  }
</script>

<div class="oa-tabs ribbon-tabs shell-ribbon-tabs" role="tablist" use:blueprintTabs bind:this={strip} aria-label="Werkstromen">
  {#each tabs as tab (tab)}
    <button type="button" role="tab" id={id(tab)} aria-controls="stair-ribbon-panel"
      aria-label={'Werkstroom ' + tab} aria-selected={active === tab}
      class:active={active === tab} onclick={() => select(tab)}>{tab}</button>
  {/each}
  <span class="ribbon-tab-spacer"></span><span class="active-ribbon-hint">{hint}</span>
</div>
<div class="ribbon shell-ribbon" id="stair-ribbon-panel" role="tabpanel"
  aria-labelledby={id(active)} tabindex="0" bind:this={panel} use:keyboard>
  <slot />
</div>
