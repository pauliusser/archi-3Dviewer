// src/script.js

import Application from "./core/Application.js";

const DEV_CONFIG = {
  project: "9fortas_v2",
  // project: null,
  forceServer: true,
  serverIp: "localhost",
  serverPort: 3001,
};

(async () => {
  const viewer = new Application(import.meta.env.DEV ? DEV_CONFIG : {});
  await viewer.init();

  // Wait for iframe config
  const iframeData = await viewer.iframeService.waitForIframeConfig();

  if (iframeData) {
    viewer.project = iframeData.project;
    viewer.applyOverrides(iframeData.overrides);
  }

  if (!viewer.project) {
    console.log("⏳ No project set – waiting for iframe config...");
    return;
  }

  await viewer.loadProject(viewer.project);
  viewer.start();

  console.log("✅ Viewer ready", viewer);
})();
