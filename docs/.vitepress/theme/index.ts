import DefaultTheme from "vitepress/theme";
import { useRoute, type Theme } from "vitepress";
import { onMounted } from "vue";
import "./custom.css";
import "./shop.css";
import GuidePlayer from "./GuidePlayer.vue";
import GuideLibrary from "./GuideLibrary.vue";
import HelpHome from "./HelpHome.vue";

function usePageSpeed() {
  const route = useRoute();
  onMounted(async () => {
    if (import.meta.env.VITE_DEPLOY_ENV !== "production" || location.origin !== "https://equipqr.info") return;

    // Derive the path from VitePress page metadata, never from a search or a 404 URL.
    function publishedPath() {
      const { relativePath, isNotFound } = route.data;
      if (isNotFound || !(relativePath === "index.md" || relativePath.startsWith("product/"))) return null;
      return "/" + relativePath.replace(/(?:(^|\/)index)?\.md$/, "$1");
    }

    if (!publishedPath()) return;
    const sdk = await import("@vercel/speed-insights").catch(() => null);
    sdk?.injectSpeedInsights({
      sampleRate: 1,
      beforeSend(event) {
        const path = publishedPath();
        if (!path || (event.route && event.route !== path)) return null;
        try {
          const url = new URL(event.url);
          const matches = (value: string) => value === path || value + "/" === path;
          if (url.origin !== location.origin || !matches(url.pathname) || !matches(location.pathname)) return null;
          return { ...event, url: location.origin + path };
        } catch {
          return null;
        }
      },
    });
  });
}

/**
 * EquipQR Help Center theme — default VitePress + shop tokens.
 * Token mirror lives in equipqr-tokens.css / custom.css (see deployment.md).
 */
const theme: Theme = {
  extends: DefaultTheme,
  setup: usePageSpeed,
  enhanceApp({ app }) {
    app.component("GuidePlayer", GuidePlayer);
    app.component("GuideLibrary", GuideLibrary);
    app.component("HelpHome", HelpHome);
  },
};

export default theme;
