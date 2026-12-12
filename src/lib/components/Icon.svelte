<script lang="ts">
  import type { IconName } from '$lib/icons';

  // An icon of the drawing bar or the ring menu (see icons.ts), in the text's colour.
  let { name, size = 15 }: { name: IconName; size?: number } = $props();
</script>

<svg class="icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
  {#if name === 'select'}<path d="M4,2 L4,13 L7,10 L9.5,14.5 L11,13.7 L8.6,9.3 L12.5,9 Z" />
  {:else if name === 'pen'}<path d="M11.2,2.3 L13.7,4.8 L5.2,13.3 L2.3,13.7 L2.7,10.8 Z" /><path d="M9.7,3.8 L12.2,6.3" />
  {:else if name === 'marker'}<path class="fill" d="M3,13 L5,9 L11,3 L13,5 L7,11 Z" /><line x1="2" y1="14.5" x2="9" y2="14.5" />
  {:else if name === 'eraser'}<path d="M6,13.5 H14 M3,10.5 L8.5,5 L12,8.5 L8,12.5 L5,12.5 Z" />
  {:else if name === 'line'}<line x1="2.5" y1="13.5" x2="13.5" y2="2.5" />
  {:else if name === 'arrow'}<line x1="2.5" y1="13.5" x2="13" y2="3" /><path d="M7.5,3 L13,3 L13,8.5" />
  {:else if name === 'rect'}<rect x="2" y="3.5" width="12" height="9" rx="1.5" />
  {:else if name === 'ellipse'}<ellipse cx="8" cy="8" rx="6" ry="5" />
  {:else if name === 'diamond'}<path d="M8,2 L14,8 L8,14 L2,8 Z" />
  {:else if name === 'polygon'}<path d="M8,2 L14,13 L2,13 Z" stroke-linejoin="round" />
  {:else if name === 'brace'}<path d="M3,4 C3,8 3,8 5,8 L6.5,8 C8,8 8,8 8,12 C8,8 8,8 9.5,8 L11,8 C13,8 13,8 13,4" />
  {:else if name === 'arc'}<path d="M2,13 L14,13 M2,13 L11,4" /><path d="M8,13 A6,6 0 0 0 6.2,8.8" />
  {:else if name === 'spiral'}<path d="M8,8 C8,7 9.5,7 9.5,8 C9.5,9.8 6.5,9.8 6.5,8 C6.5,5.4 11,5.4 11,8 C11,11.4 5,11.4 5,8 C5,3.6 12.5,3.6 12.5,8 C12.5,12.5 3.5,12.5 3.5,8" />
  {:else if name === 'point'}<path d="M5,5 L11,11 M5,11 L11,5" />
  {:else if name === 'text'}<path d="M3,4 V3 H13 V4 M8,3 V13 M6,13 H10" />
  {:else if name === 'plot'}<path d="M2,8 H14 M8,2 V14" class="thin" /><path d="M2.5,12.5 C5,12 6,3.5 8,3.5 S11,12 13.5,12.5" />
  {:else if name === 'colour'}<circle class="solid" cx="8" cy="8" r="5" />
  {:else if name === 'width'}<path d="M2.5,4 H13.5" class="thin" /><path d="M2.5,8 H13.5" /><path d="M2.5,12.5 H13.5" class="thick" />
  {:else if name === 'dash'}<path d="M2,8 H4.5 M6.75,8 H9.25 M11.5,8 H14" />
  {:else if name === 'fill'}<rect class="solid" x="2.5" y="3.5" width="11" height="9" rx="1.5" />
  {:else if name === 'snap'}<path d="M3.5,2.5 H6.5 V8 A1.5,1.5 0 0 0 9.5,8 V2.5 H12.5 V8 A4.5,4.5 0 0 1 3.5,8 Z" /><path d="M3.5,5 H6.5 M9.5,5 H12.5" />
  {:else if name === 'grid'}<path d="M2.5,2.5 H13.5 V13.5 H2.5 Z M6.2,2.5 V13.5 M9.8,2.5 V13.5 M2.5,6.2 H13.5 M2.5,9.8 H13.5" class="thin" />
  {:else if name === 'undo'}<path d="M4.5,6 H10 A3.5,3.5 0 0 1 10,13 H6" /><path d="M7,3 L4,6 L7,9" />
  {:else if name === 'redo'}<path d="M11.5,6 H6 A3.5,3.5 0 0 0 6,13 H10" /><path d="M9,3 L12,6 L9,9" />
  {:else if name === 'delete'}<path d="M2.5,4.5 H13.5 M6,4.5 V2.5 H10 V4.5 M4,4.5 L4.8,13.5 H11.2 L12,4.5 M6.8,7 V11 M9.2,7 V11" />
  {:else if name === 'done'}<path d="M3,8.5 L6.5,12 L13,4.5" />
  {:else if name === 'zoom'}<circle cx="7" cy="7" r="4.5" /><path d="M10.4,10.4 L14,14 M5,7 H9 M7,5 V9" />
  {:else if name === 'pan'}<path d="M5.5,8.5 V4 A1,1 0 0 1 7.5,4 V7.5 V3 A1,1 0 0 1 9.5,3 V7.5 V4 A1,1 0 0 1 11.5,4 V9.5 A4.5,4.5 0 0 1 7,14 H6.8 A4,4 0 0 1 3.6,12.4 L2.3,10.2 A1,1 0 0 1 4,9.1 L5.5,10.5 Z" />
  {:else if name === 'duplicate'}<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5,3.5 V3 A0.5,0.5 0 0 0 10,2.5 H3 A0.5,0.5 0 0 0 2.5,3 V10 A0.5,0.5 0 0 0 3,10.5 H3.5" />
  {:else if name === 'group'}<rect x="2.5" y="2.5" width="5" height="5" rx="1" /><rect x="8.5" y="8.5" width="5" height="5" rx="1" /><rect x="1" y="1" width="14" height="14" rx="2" stroke-dasharray="2 2" />
  {:else if name === 'front'}<path d="M3,2.5 H13 M8,14 V5.5 M5,8.5 L8,5.5 L11,8.5" />
  {:else if name === 'back'}<path d="M3,13.5 H13 M8,2 V10.5 M5,7.5 L8,10.5 L11,7.5" />
  {:else}<text x="8" y="11.5" text-anchor="middle">Aa</text>{/if}
</svg>

<style>
  .icon {
    display: block;
    overflow: visible;
  }
  .icon :is(path, line, rect, ellipse, circle) {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .icon .thin {
    stroke-width: 0.9;
    opacity: 0.6;
  }
  .icon .thick {
    stroke-width: 2.6;
  }
  .icon .fill {
    fill: currentColor;
    fill-opacity: 0.3;
  }
  .icon .solid {
    fill: currentColor;
    stroke: none;
  }
  .icon text {
    fill: currentColor;
    font: 600 8.5px var(--mono);
  }
</style>
