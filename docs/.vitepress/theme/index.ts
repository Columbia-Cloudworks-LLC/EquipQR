import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import "./custom.css";
import "./shop.css";
import GuidePlayer from "./GuidePlayer.vue";
import GuideLibrary from "./GuideLibrary.vue";
import HelpHome from "./HelpHome.vue";

/**
 * EquipQR Help Center theme — default VitePress + shop tokens.
 * Token mirror lives in equipqr-tokens.css / custom.css (see deployment.md).
 */
const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component("GuidePlayer", GuidePlayer);
    app.component("GuideLibrary", GuideLibrary);
    app.component("HelpHome", HelpHome);
  },
};

export default theme;
