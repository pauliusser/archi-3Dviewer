// src/script.js

import Application from "./core/Application.js";

const DEV_CONFIG = {
  project: "9fortas_v2",
  // project: null,
  forceServer: true,
  // serverIp: "localhost",
  serverIp: "192.168.8.136",
  serverPort: 3001,
  confinement: false,
};

(async () => {
  console.log("🚀 Script starting");

  const viewer = new Application(import.meta.env.DEV ? DEV_CONFIG : {});
  console.log("🚀 App created");

  await viewer.init();
  console.log("🚀 Init complete");

  const iframeData = await viewer.iframeService.waitForIframeConfig();
  console.log("🚀 Iframe check done:", iframeData);

  if (iframeData) {
    viewer.project = iframeData.project;
    viewer.applyOverrides(iframeData.overrides);
  }

  if (!viewer.project) {
    console.log("⏳ No project set – waiting...");
    return;
  }

  console.log("🚀 Loading project:", viewer.project);
  await viewer.loadProject(viewer.project);
  viewer.start();

  // Build LoD for all splats after loading
  console.log("🔍 Starting LoD build...");
  viewer.setLODSplatCount(800000); // 500K splats - good balance

  console.log("✅ Viewer ready with LoD", viewer);
})();
