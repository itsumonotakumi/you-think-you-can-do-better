<script lang="ts">
  // 炎上度に応じて、画面の縁が赤くにじむ固定の飾り。操作は妨げない。
  // 炎上度 40 未満は出さない。段階は炎上度だけで決まる（上がっても下がっても同じ規則）。
  import { play } from '../store';
  import { flameGlowLevel } from './logic';

  const level = $derived($play ? flameGlowLevel($play.gauges.flame) : 0);
</script>

{#if level > 0}
  <div class="flame-vignette" data-flame-glow={level} aria-hidden="true"></div>
{/if}

<style>
  .flame-vignette {
    position: fixed;
    inset: 0;
    z-index: 35;
    pointer-events: none;
    box-shadow: inset 0 0 70px 6px rgba(var(--flame-glow-rgb), 0.2);
    transition: box-shadow 0.8s ease;
  }
  .flame-vignette[data-flame-glow='2'] {
    box-shadow: inset 0 0 110px 14px rgba(var(--flame-glow-rgb), 0.34);
  }
  .flame-vignette[data-flame-glow='3'] {
    box-shadow: inset 0 0 150px 26px rgba(var(--flame-glow-rgb), 0.5);
  }
  @media print {
    .flame-vignette {
      display: none;
    }
  }
</style>
