import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { I18nProvider } from "./i18n";
import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/caveat/index.css";
import "@fontsource-variable/noto-naskh-arabic/index.css";
import "@fontsource-variable/recursive/full.css";
import "@fontsource/caudex/400.css";
import "@fontsource/caudex/700.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
