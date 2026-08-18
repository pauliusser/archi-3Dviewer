// src/services/GuiService.js

export class GuiService {
  constructor(app) {
    this.app = app;
  }

  async setup() {
    if (!this.app.isDev) return;

    const app = this.app;
    if (app.gui) app.gui.destroy();

    const { GUI } = await import("lil-gui");
    const gui = new GUI({ width: 300 });
    app.gui = gui;
    gui.close();

    this.addCameraFolder();
    this.addConfinementFolder();
    this.addSplatsFolder();

    console.log("🛠 Dev GUI initialized");
  }

  addCameraFolder() {
    const app = this.app;
    const folder = app.gui.addFolder("Camera");

    folder.add(app.camera.position, "x").name("pos X").step(0.01).onChange();
    folder.add(app.camera.position, "y").name("pos Y").step(0.01).onChange();
    folder.add(app.camera.position, "z").name("pos Z").step(0.01).onChange();

    const fovCtrl = folder.add(app.cameraService, "baseFov").name("FOV").min(10).max(150).step(1).onChange();
    fovCtrl.onFinishChange(() => app.cameraService.updateFOV());

    folder.add(app.controls.target, "x").name("target X").step(0.01).onChange();
    folder.add(app.controls.target, "y").name("target Y").step(0.01).onChange();
    folder.add(app.controls.target, "z").name("target Z").step(0.01).onChange();

    folder.close();
  }

  addConfinementFolder() {
    const app = this.app;
    const cs = app.confinementService;

    if (!cs || !cs.mesh) return;

    const folder = app.gui.addFolder("Confinement");

    folder
      .add(
        {
          toggle: () => {
            if (cs.mesh) {
              cs.mesh.visible = !cs.mesh.visible;
              app.renderService.requestRender();
            }
          },
        },
        "toggle",
      )
      .name("Show wireframe");

    folder.add(cs.debugInfo, "cameraInside").name("Inside").onChange();
    folder.add(cs.debugInfo, "cameraDistance").name("Distance").onChange();

    folder.close();
  }

  addSplatsFolder() {
    const app = this.app;
    const folder = app.gui.addFolder("Splats");

    const lodParams = {
      enabled: false,
      count: app.spark?.lodSplatCount || 1000000,
      rebuild: false,
    };

    folder
      .add(lodParams, "enabled")
      .name("Enable LoD")
      .onChange((val) => {
        app.setSplatLODEnabled(val);
      });

    folder
      .add(lodParams, "count")
      .name("LoD Splat Count")
      .min(10000)
      .max(5000000)
      .step(10000)
      .onChange((val) => {
        app.setLODSplatCount(val);
      });

    folder
      .add(lodParams, "rebuild")
      .name("Rebuild LoD (Quality)")
      .onChange(() => {
        if (lodParams.rebuild) {
          app.buildAllSplatLODs(true); // true = quality mode
          lodParams.enabled = true;
          lodParams.rebuild = false;
        }
      });

    folder.close();
  }
}
