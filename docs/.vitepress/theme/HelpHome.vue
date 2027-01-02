<script setup lang="ts">
import { useData } from "vitepress";
import GuideLibrary from "./GuideLibrary.vue";

const appOrigin = import.meta.env.VITE_APP_ORIGIN;
const { frontmatter } = useData();
function search() {
  document.querySelector<HTMLButtonElement>(".VPNavBarSearch button")?.click();
}
</script>

<template>
  <div class="help-home">
    <header class="help-hero">
      <div>
        <p class="eyebrow">EquipQR / Help Center</p>
        <h1>How can we help<span>?</span></h1>
        <p>Find a machine, finish a job or set up your shop.</p>
        <button class="help-search" @click="search">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
          Search the Help Center
        </button>
        <a class="VPButton brand" href="/product/">Browse Help Center</a>
      </div>
      <a class="hero-screens" href="/product/how-to/field-work/scan-equipment-qr#guide-scan" aria-label="Learn how to scan an equipment sticker">
        <img src="/walkthroughs/find-equipment/01.png" alt="EquipQR shop dashboard" width="1440" height="936"/>
        <img src="/walkthroughs/scan/04.png" alt="Scanned equipment on a technician’s phone" width="824" height="1952"/>
      </a>
    </header>
    <GuideLibrary />
    <section aria-label="Topics">
      <h2>Browse by topic</h2>
      <div class="topics">
        <a v-for="topic in frontmatter.features" :key="topic.link" class="topic-link" :href="topic.link">
          <strong>{{ topic.title }} <span aria-hidden="true">→</span></strong>
          {{ topic.details }}
        </a>
      </div>
    </section>
    <div class="support">
      <strong>Need more help?</strong>
      <a :href="appOrigin + '/dashboard/support'">Report an issue or track a ticket ↗</a>
      <a href="https://status.equipqr.app">System status ↗</a>
      <a href="/product/reference/workflows">Workflows</a>
      <a href="/product/reference/image-upload-quick-reference">Image upload reference</a>
    </div>
  </div>
</template>

<style scoped>
.help-home { width: min(1160px, 90%); margin: auto; padding-bottom: 52px; }
.help-hero { display: grid; align-items: center; grid-template-columns: 1fr 46%; gap: 5%; padding: 56px 0; border-bottom: 1px solid var(--vp-c-divider); }
h1 { font: 700 clamp(48px, 5.8vw, 80px)/1.05 var(--eqr-font-display); margin: 12px 0; }
h1 span, .topic-link span, .support a { color: var(--vp-c-brand-1); }
p:not(.eyebrow) { font-size: 18px; line-height: 1.5; color: var(--vp-c-text-2); }
.help-search { display: flex; gap: 12px; align-items: center; width: min(100%, 470px); margin: 26px 0 18px; padding: 15px 18px; text-align: left; background: var(--vp-c-bg-alt); border: 1px solid #555b60; }
.help-search:hover, .topic-link:hover { border-color: var(--vp-c-brand-1); }
.VPButton.brand { display: inline-flex; align-items: center; background: var(--vp-c-brand-1); color: var(--vp-c-bg); padding: 10px 20px; }
.VPButton.brand:hover { background: var(--vp-c-brand-2); }
.hero-screens { position: relative; display: block; padding: 3% 20% 3% 0; }
.hero-screens img { border: 1px solid #414449; box-shadow: 0 12px 30px #0005; }
.hero-screens img + img { position: absolute; right: 0; top: 0; height: 100%; width: auto; border: 4px solid #373b40; border-radius: 12px; }
h2 { margin: 0 0 18px; font-size: 26px; font-weight: 650; }
.topics { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 305px), 1fr)); }
.topic-link { background: var(--vp-c-bg-alt); border: 1px solid var(--vp-c-divider); padding: 20px; color: var(--vp-c-text-2); font-size: 15px; }
.topic-link strong { display: flex; justify-content: space-between; color: var(--vp-c-text-1); font-size: 18px; margin-bottom: 6px; }
.support { display: flex; flex-wrap: wrap; gap: 14px 22px; margin-top: 36px; font-size: 14px; }
@media (max-width: 760px) {
  .help-hero { display: block; padding: 36px 0; }
  .hero-screens { display: none; }
}
</style>
