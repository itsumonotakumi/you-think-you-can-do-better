// 「演出を減らす」（設定）と端末の「動きを減らす」のどちらかが有効なら true
import { derived, readable } from 'svelte/store';
import { settings } from '../store';

const systemReduce = readable(false, (set) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  set(query.matches);
  const handle = (event: MediaQueryListEvent): void => set(event.matches);
  query.addEventListener('change', handle);
  return () => query.removeEventListener('change', handle);
});

export const motionReduced = derived(
  [settings, systemReduce],
  ([$settings, $system]) => $settings.reduceMotion || $system,
);
