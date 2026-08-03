import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { requestRender } from "../renderScheduler.js"; // temporary, will be replaced by RenderService method

export class CameraService {
  constructor(app) {
    this.app = app;
    this.baseFov = 90;
  }

  setup() {
    const cfg = this.app.config?.camera || {};
    this.baseFov = cfg.fov ?? 90;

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

    // Resize will be handled by RenderService, which will call updateFOV
    this.updateFOV();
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

  /**
   * Animate camera to focus on an object (group or mesh).
   */
  focusOn(object) {
    // Implementation from cameraAnimation.js
    const app = this.app;
    const shift = new THREE.Vector3().subVectors(
      object.isGroup || object.userData?.selectableGroup
        ? new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3())
        : object.position,
      app.controls.target,
    );
    const startPos = app.camera.position.clone();
    const startTarget = app.controls.target.clone();
    const endPos = startPos.clone().add(shift);
    const endTarget = startTarget.clone().add(shift);
    const duration = 1000;

    let startTime = performance.now();
    const animate = () => {
      const elapsed = performance.now() - startTime;
      const t = Math.min(elapsed / duration, 1);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // easeInOutQuad
      app.camera.position.lerpVectors(startPos, endPos, e);
      app.controls.target.lerpVectors(startTarget, endTarget, e);
      app.controls.update();
      if (t < 1) {
        requestAnimationFrame(animate);
        // request render each frame
        this.app.renderService.requestRender();
      } else {
        this.app.renderService.requestRender(); // final frame
      }
    };
    requestAnimationFrame(animate);
    this.app.renderService.requestRender(); // start
  }
}
