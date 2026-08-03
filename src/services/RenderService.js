import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";
import { renderOutlinePass, renderDebugMaskPreview } from "../outline.js"; // keep outline utilities
import { OUTLINE } from "../selection.js"; // keep outline constants
import { updateCameraAnimation } from "../cameraAnimation.js"; // still used for camera animation

export class RenderService {
  constructor(app) {
    this.app = app;
    this._needsRender = false;
    this._rafId = null;
  }

  setup() {
    const app = this.app;
    app.renderer = new THREE.WebGLRenderer({
      canvas: app.canvas,
      antialias: true,
    });
    app.renderer.outputColorSpace = THREE.SRGBColorSpace;
    app.renderer.setClearColor(0xffffff);
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Spark renderer
    app.spark = new SparkRenderer({ renderer: app.renderer });
    app.camera?.add(app.spark); // camera must exist before this? We call setup in order, so camera is set up earlier.
    // Actually, CameraService.setup() must be called first. Application.init() ensures order.

    window.addEventListener("resize", () => this._onResize());
  }

  _onResize() {
    const app = this.app;
    app.sizes.width = app.canvasParent.clientWidth;
    app.sizes.height = app.canvasParent.clientHeight;
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Notify camera service to recalc FOV
    if (app.cameraService) {
      app.cameraService.updateFOV();
    }
    this.requestRender();
  }

  requestRender() {
    if (!this._needsRender) {
      this._needsRender = true;
      this._rafId = requestAnimationFrame(() => this._renderFrame());
    }
  }

  _renderFrame() {
    this._needsRender = false;
    const app = this.app;

    // Camera animation (if active)
    const stillAnimating = updateCameraAnimation(app);

    // Update progress bar
    if (app.loadProgress.isLoading) {
      // progress.js's handleProgressBar expects global, but we can call a static method
      const { handleProgressBar } = require("../progress.js"); // or import at top
      handleProgressBar(app);
    }

    // Main render
    app.renderer.render(app.scene, app.camera);

    // Dev GUI live update (if gui exists)
    if (import.meta.env.DEV && app.gui) {
      app.gui.controllers.forEach((c) => c.updateDisplay());
    }

    // Outline passes (hover & selection)
    const sel = app.selection;
    if (sel) {
      if (sel.hovered && sel.hovered !== sel.selected) {
        const color = sel.hovered.userData.hoverOutlineColor || OUTLINE.hoverColor;
        renderOutlinePass(app, OUTLINE.hoverLayer, color, OUTLINE.hoverWidthPx, sel.hovered);
      }
      if (sel.selected) {
        const color = sel.selected.userData.selectOutlineColor || OUTLINE.selectColor;
        renderOutlinePass(app, OUTLINE.selectLayer, color, OUTLINE.selectWidthPx, sel.selected);
      }
    }

    // Debug preview
    if (app.debugShowDepthPreview) {
      renderDebugMaskPreview(app);
    }

    // If camera animation still going, request another frame
    if (stillAnimating) {
      this.requestRender();
    }
  }

  start() {
    // Nothing needed; rendering is on-demand
    this.requestRender(); // initial render
  }
}
