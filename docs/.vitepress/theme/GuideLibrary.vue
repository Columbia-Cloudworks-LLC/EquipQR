<script setup lang="ts">
import { computed, ref } from "vue";
import guides from "./walkthroughs.json";

const props = defineProps<{ device?: "Mobile" | "Desktop" }>();
const filter = ref(props.device ?? "Mobile");
const visible = computed(() => Object.entries(guides).filter(([, g]) => g.device === filter.value &&
  (!props.device || g.article.startsWith("field-work/"))));
</script>

<template>
  <section id="walkthroughs" class="guide-library" aria-label="Walkthroughs">
    <div class="library-title">
      <h2>Walkthroughs</h2>
      <div v-if="!device" class="switcher" role="group" aria-label="Choose a device">
        <button v-for="value in (['Mobile', 'Desktop'] as const)" :key="value"
          :aria-pressed="filter === value" @click="filter = value">{{ value }}</button>
      </div>
    </div>
    <div class="guide-list">
      <a v-for="[key, g] in visible" :key="key" :href="'/product/how-to/' + g.article + '#guide-' + key">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="9" stroke="currentColor" fill="none"/>
          <path d="M8 6.5v7l6-3.5z" fill="currentColor"/>
        </svg>
        <span>{{ g.title }}</span><small>{{ g.seconds }}s</small>
      </a>
    </div>
  </section>
</template>

<style scoped>
.guide-library { scroll-margin-top: 112px; margin: 30px 0 42px; }
.library-title { display: flex; align-items: center; gap: 12px; justify-content: space-between; flex-wrap: wrap; margin-bottom: 16px; }
.library-title h2 { font-size: 26px; font-weight: 650; margin: 0; padding: 0; border: none; }
.guide-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 1px; background: var(--vp-c-divider); border: 1px solid var(--vp-c-divider); }
.guide-list a { display: flex; align-items: center; gap: 12px; background: var(--vp-c-bg-alt); padding: 15px 16px; color: var(--vp-c-text-1); font-size: 15px; line-height: 1.45; font-weight: 550; text-decoration: none; }
.guide-list a:hover { background: var(--vp-c-bg-elv); color: var(--vp-c-brand-1); }
svg { color: var(--vp-c-brand-1); flex: none; }
small { margin-left: auto; color: var(--vp-c-text-2); font-variant-numeric: tabular-nums; }
@media (min-width: 1000px) {
  .help-home .guide-list { grid-template-columns: repeat(2, 1fr); }
}
</style>
