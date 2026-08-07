// src/script.js

import Application from "./core/Application.js";

(async () => {
  // The canvas id in your HTML is "viewer" - Application will find it automatically
  const viewer = new Application({
    project: "9fortas",
  });

  await viewer.init();
  await viewer.loadProject(viewer.project);
  viewer.start();

  console.log("✅ Viewer ready", viewer);
})();
