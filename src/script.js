// src/script.js

import Application from "./core/Application.js";

const DEV_CONFIG = {
  project: "9fortas_v2",
  // project: null,
  // forceServer: true,
  // serverIp: "100.119.236.29",
  // serverPort: 3001,
  // confinement: true,
};

(async () => {
  const viewer = new Application(import.meta.env.DEV ? DEV_CONFIG : { project: "9fortas_v2" });
  await viewer.init();
  const iframeData = await viewer.iframeService.waitForIframeConfig();
  // console.log("🚀 Iframe data received:", JSON.stringify(iframeData, null, 2));

  if (iframeData) {
    viewer.project = iframeData.project;
    // console.log("🚀 Applying overrides:", JSON.stringify(iframeData.overrides, null, 2));
    viewer.applyOverrides(iframeData.overrides);
  }

  if (!viewer.project) {
    console.log("⏳ No project set – waiting...");
    return;
  }

  await viewer.loadProject(viewer.project);
  viewer.start();
  // viewer.setLODSplatCount(2000000); // 500K splats - good balance

<<<<<<< HEAD
  // const splatMesh = viewer.splatMesh_main_scene;
  // if (splatMesh) {
  //   splatMesh.lodScale = 1; // 2x detail for this object
  // }
=======
  const splatMesh = viewer.splatMesh_main_scene;
  if (splatMesh) {
    splatMesh.lodScale = 1; // 2x detail for this object
  }
>>>>>>> 70b184e613a1533c65fd06326d26ee424b74557b

  console.log("✅ Viewer ready with LoD", viewer);
})();
