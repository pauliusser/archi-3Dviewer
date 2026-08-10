// src/services/CameraService.js

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export class CameraService {
  constructor(app) {
    this.app = app;
    this.baseFov = 90;
  }

  setup() {
    const cfg = this.app.config?.camera || {};
    this.baseFov = cfg.fov ?? 90;

    console.log("--------------------cfg----------------");
    console.log(cfg);
    console.log("--------------------cfg----------------");

    const camera = new THREE.PerspectiveCamera(
      this.baseFov,
      this.app.sizes.width / this.app.sizes.height,
      cfg.near ?? 0.1,
      cfg.far ?? 10000,
    );
    const [px, py, pz] = cfg.position ?? [-14.6, 25.6, -41.9];
    camera.position.set(px, py, pz);

    this.app.camera = camera;
    this.app.scene.add(camera);

    // Orbit controls
    const controls = new OrbitControls(camera, this.app.canvas);
    const [tx, ty, tz] = cfg.target ?? [14.75, 2.07, -102.9];
    controls.target.set(tx, ty, tz);
    controls.minPolarAngle = (cfg.minPolarAngle ?? 0.01) * Math.PI;
    controls.maxPolarAngle = (cfg.maxPolarAngle ?? 0.99) * Math.PI;
    controls.rotateSpeed = cfg.rotateSpeed ?? 0.3;
    controls.enablePan = cfg.enablePan ?? true;
    controls.update();
    this.app.controls = controls;

    // 🔑 CRITICAL: Request render whenever controls change
    controls.addEventListener("change", () => {
      this.app.renderService?.requestRender();
    });

    // Initial FOV adjustment
    this.updateFOV();
  }

  // src/services/CameraService.js

  applyConfig(cfg) {
    if (!cfg) return;

    const camera = this.app.camera;
    const controls = this.app.controls;

    // FOV
    this.baseFov = cfg.fov ?? this.baseFov;
    camera.fov = this.baseFov;
    camera.near = cfg.near ?? camera.near;
    camera.far = cfg.far ?? camera.far;

    // Position
    if (cfg.position) {
      camera.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);
    }

    // Target
    if (cfg.target) {
      controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
    }

    // Controls settings
    controls.minPolarAngle = (cfg.minPolarAngle ?? 0.01) * Math.PI;
    controls.maxPolarAngle = (cfg.maxPolarAngle ?? 0.99) * Math.PI;
    controls.rotateSpeed = cfg.rotateSpeed ?? 0.3;
    controls.enablePan = cfg.enablePan ?? true;
    controls.update();

    this.updateFOV();
    this.app.renderService?.requestRender();

    console.log("📷 Camera config applied:", cfg);
  }

  updateFOV() {
    const aspect = this.app.sizes.width / this.app.sizes.height;
    const camera = this.app.camera;
    camera.aspect = aspect;

    if (aspect >= 1) {
      camera.fov = this.baseFov;
    } else {
      const hFovRad = THREE.MathUtils.degToRad(this.baseFov);
      const vFovRad = 2 * Math.atan(Math.tan(hFovRad / 2) / aspect);
      camera.fov = THREE.MathUtils.radToDeg(vFovRad);
    }
    camera.updateProjectionMatrix();
  }

  focusOn(object) {
    // Delegate to RenderService which handles the animation
    if (this.app.renderService) {
      this.app.renderService.focusOnObject(object);
    }
  }
}
