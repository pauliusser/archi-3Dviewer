// src/services/GuiService.js

export class GuiService {
  constructor(app) {
    this.app = app;
  }

  // src/services/GuiService.js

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

    console.log("🛠 Dev GUI initialized");
  }

  addCameraFolder() {
    const app = this.app;
    const folder = app.gui.addFolder("Camera");

    folder.add(app.camera.position, "x").name("pos X").step(0.01).listen();
    folder.add(app.camera.position, "y").name("pos Y").step(0.01).listen();
    folder.add(app.camera.position, "z").name("pos Z").step(0.01).listen();

    const fovCtrl = folder.add(app.cameraService, "baseFov").name("FOV").min(10).max(150).step(1).listen();
    fovCtrl.onFinishChange(() => app.cameraService.updateFOV());

    folder.add(app.controls.target, "x").name("target X").step(0.01).listen();
    folder.add(app.controls.target, "y").name("target Y").step(0.01).listen();
    folder.add(app.controls.target, "z").name("target Z").step(0.01).listen();

    folder.close();
  }

  addCameraFolder() {
    const app = this.app;
    const folder = app.gui.addFolder("Camera");

    folder.add(app.camera.position, "x").name("pos X").step(0.01).listen();
    folder.add(app.camera.position, "y").name("pos Y").step(0.01).listen();
    folder.add(app.camera.position, "z").name("pos Z").step(0.01).listen();

    const fovCtrl = folder.add(app.cameraService, "baseFov").name("FOV").min(10).max(150).step(1).listen();
    fovCtrl.onFinishChange(() => app.cameraService.updateFOV());

    folder.add(app.controls.target, "x").name("target X").step(0.01).listen();
    folder.add(app.controls.target, "y").name("target Y").step(0.01).listen();
    folder.add(app.controls.target, "z").name("target Z").step(0.01).listen();

    folder
      .add(
        {
          save: () =>
            app.saveTransform("camera", {
              position: app.camera.position.toArray(),
              fov: app.cameraService.baseFov,
              target: app.controls.target.toArray(),
            }),
        },
        "save",
      )
      .name("💾 Save Camera");

    folder.close();
  }

  addConfinementFolder() {
    const app = this.app;
    const cs = app.confinementService;

    // Only show folder if confinement mesh exists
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

    folder.add(cs.debugInfo, "cameraInside").name("Inside").listen();
    folder.add(cs.debugInfo, "cameraDistance").name("Distance").listen();

    folder.close();
  }
}
