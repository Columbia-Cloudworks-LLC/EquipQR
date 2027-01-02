<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import guides from "./walkthroughs.json";

type Guide = keyof typeof guides;
const props = defineProps<{ guide: Guide; mobile?: Guide }>();
const selected = ref<Guide>(props.guide);
const item = computed(() => guides[selected.value]);
const video = ref(false);
const step = ref(0);
const folder = computed(() => "/walkthroughs/" + selected.value);
const image = computed(() => folder.value + "/" + String(step.value + 1).padStart(2, "0") + ".png");
function choose(key: Guide) {
  if (selected.value === key) return;
  step.value = 0;
  video.value = false;
  selected.value = key;
}

onMounted(() => {
  if (!props.mobile) return;
  const hash = window.location.hash;
  if (hash === "#guide-" + props.mobile ||
    (hash !== "#guide-" + props.guide && window.matchMedia("(max-width: 767px)").matches)) {
    choose(props.mobile);
  }
});
</script>

<template>
  <section :id="'guide-' + guide" class="guide-player" :aria-label="item.title"
    :class="{ portrait: item.device === 'Mobile' }">
    <span v-if="mobile" :id="'guide-' + mobile" class="mobile-anchor" aria-hidden="true"></span>
    <div class="player-heading">
      <div>
        <span class="eyebrow">{{ item.device }} · {{ item.seconds }} sec</span>
        <strong>{{ item.title }}</strong>
      </div>
      <div v-if="mobile" class="switcher" role="group" aria-label="Guide device">
        <button :aria-pressed="selected === guide" @click="choose(guide)">Desktop</button>
        <button :aria-pressed="selected === mobile" @click="choose(mobile)">Mobile</button>
      </div>
      <div class="switcher" role="group" aria-label="Guide format">
        <button :aria-pressed="!video" @click="video = false">Steps</button>
        <button :aria-pressed="video" @click="video = true">▶ Video</button>
      </div>
    </div>
    <div v-if="video" class="guide-film">
      <video controls playsinline preload="metadata" :aria-label="item.title"
        :poster="folder + '/01.png'" :src="folder + '/walkthrough.mp4'"></video>
      <a :href="folder + '/walkthrough.mp4'" target="_blank" rel="noopener">Open captioned video ↗</a>
    </div>
    <div v-else class="guide-steps">
      <a class="guide-image" :href="image" target="_blank" rel="noopener" title="Open full size">
        <img loading="lazy" :src="image" :alt="item.steps[step]"
          :width="item.device === 'Mobile' ? 824 : 1440"
          :height="item.device === 'Mobile' ? 1952 : 936" />
      </a>
      <div class="step-text">
        <div aria-live="polite" aria-atomic="true">
          <span class="eyebrow">Step {{ step + 1 }} of {{ item.steps.length }}</span>
          <p>{{ item.steps[step] }}</p>
        </div>
        <div class="step-nav">
          <button :disabled="step === 0" @click="step--">Previous</button>
          <button :disabled="step === item.steps.length - 1" @click="step++">Next</button>
        </div>
        <a :href="image" target="_blank" rel="noopener">Full-size screenshot ↗</a>
      </div>
    </div>
    <details>
      <summary>All {{ item.steps.length }} instructions</summary>
      <ol><li v-for="line in item.steps" :key="line">{{ line }}</li></ol>
    </details>
  </section>
</template>

<style scoped>
.mobile-anchor { display: block; scroll-margin-top: 80px; }
.guide-player { scroll-margin-top: 80px; margin: 28px 0; border: 1px solid var(--vp-c-divider); background: var(--vp-c-bg-alt); }
.player-heading, .step-nav { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
.player-heading { padding: 16px; border-top: 3px solid var(--vp-c-brand-1); }
.player-heading strong { display: block; font-size: 18px; line-height: 1.3; }
.guide-image { display: block; background: var(--vp-c-bg); }
.guide-image img { width: 100%; height: auto; }
.guide-film { text-align: center; padding-bottom: 12px; }
video { display: block; margin: 0 auto 10px; width: 100%; max-height: 72vh; background: #000; }
.portrait video { width: auto; max-width: 100%; }
.step-text { padding: 18px; }
.step-text p { margin: 6px 0 16px; line-height: 1.55; min-height: 3.1em; }
.step-nav { justify-content: flex-start; gap: 6px; margin-bottom: 10px; }
.step-nav button { padding: 8px 16px; min-height: 44px; border: 1px solid var(--vp-c-divider); background: var(--vp-c-bg-elv); font-weight: 600; }
.step-nav button:last-child:enabled { background: var(--vp-c-brand-1); color: var(--vp-c-bg); }
.step-nav button:disabled { opacity: .45; cursor: default; }
.guide-player a, details { font-size: 14px; }
details { padding: 12px 18px; border-top: 1px solid var(--vp-c-divider); }
summary { cursor: pointer; font-weight: 600; }
@media (min-width: 640px) {
  .portrait .guide-steps { display: grid; grid-template-columns: minmax(0, 40%) 1fr; align-items: center; }
  .portrait .step-text p { min-height: 7.75em; }
}
@media (max-width: 639px) {
  .portrait .guide-image img { max-height: 51vh; width: auto; margin: auto; }
}
</style>
