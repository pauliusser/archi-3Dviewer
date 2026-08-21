// src/script.js

import Application from "./core/Application.js";
import {
  initErrorReporter,
  setErrorContext,
  sendErrorReport,
  showFriendlyFailure,
} from "./utils/errorReporter.js";

const DEV_CONFIG = {
  project: "9fortas_v2",
  // project: null,
  forceServer: true,
  // serverIp: "100.119.236.29",
  serverIp: "192.168.0.104",
  serverPort: 3001,
  // confinement: true,
};

const REPORT_URL = import.meta.env.DEV
  ? `http://${DEV_CONFIG.serverIp}:${DEV_CONFIG.serverPort}`
  : "https://api.archi.lt";

initErrorReporter({ reportUrl: REPORT_URL });
setErrorContext({
  project: DEV_CONFIG.project,
  isDev: import.meta.env.DEV,
  isIframe: window.top !== window.self,
});

(async () => {
  try {
    const viewer = new Application(import.meta.env.DEV ? DEV_CONFIG : {});
    await viewer.init();

    setErrorContext({
      project: viewer.project,
      serverUrl: viewer.serverUrl,
      isIframe: window.top !== window.self,
    });

    const iframeData = await viewer.iframeService.waitForIframeConfig();

    if (iframeData) {
      viewer.project = iframeData.project;
      viewer.applyOverrides(iframeData.overrides);
      setErrorContext({ project: viewer.project });
    }

    if (!viewer.project) {
      console.log("⏳ No project set – waiting for iframe config...");
      return;
    }

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile) {
      if (viewer.sparkRenderService?.spark) {
        viewer.sparkRenderService.spark.lodSplatScale = 0.6;
      }
      if (viewer.setLODSplatCount) {
        viewer.setLODSplatCount(500000);
      }
    }

    await viewer.loadProject(viewer.project);
    viewer.start();

    if (import.meta.env.DEV) {
      console.log("✅ Viewer ready", viewer);
    } else {
      console.log("✅ Viewer ready");
    }
  } catch (err) {
    console.error("❌ Fatal error during startup:", err);
    showFriendlyFailure();
    sendErrorReport({
      type: "startup",
      message: err.message,
      stack: err.stack,
    });
  }
})();
