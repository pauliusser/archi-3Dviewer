// src/services/RenderService.js

import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";

const OUTLINE = {
  hoverLayer: 3,
  selectLayer: 4,
  hoverColor: new THREE.Color(0x00cc44),
  hoverWidthPx: 1,
  selectColor: new THREE.Color(0x66ff66),
  selectWidthPx: 2,
};

const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false });
const whiteMaskMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  depthTest: true,
  depthWrite: false,
});

export class RenderService {
  constructor(app) {
    this.app = app;

    // ---- Timing config ----
    this._idleTimeout = 1000; // Keep rendering this long after last activity (ms)
    this._moveFps = 30; // Max FPS while camera is moving
    this._idleFps = 30; // Max FPS during idle extension period
    this._lastActivityTime = 0; // Timestamp of last requestRender or camera move
    this._lastFrameTime = 0; // Timestamp of last actual render
    this._running = false; // Is the loop running?

    // ---- Camera tracking ----
    this._prevCamPos = new THREE.Vector3();
    this._prevTarget = new THREE.Vector3();

    // ---- Camera animation ----
    this._isAnimating = false;
    this._animStart = 0;
    this._animDuration = 1000;
    this._startPos = new THREE.Vector3();
    this._startTarget = new THREE.Vector3();
    this._endPos = new THREE.Vector3();
    this._endTarget = new THREE.Vector3();

    // ---- Outline ----
    this.maskTarget = new THREE.WebGLRenderTarget(1, 1, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    });

    this.quadMat = new THREE.ShaderMaterial({
      uniforms: {
        maskTex: { value: null },
        texelSize: { value: new THREE.Vector2() },
        outlineColor: { value: new THREE.Color() },
        thickness: { value: 2 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D maskTex;
        uniform vec2 texelSize;
        uniform vec3 outlineColor;
        uniform float thickness;
        varying vec2 vUv;
        void main() {
          float c = texture2D(maskTex, vUv).r;
          float m = 0.0;
          for (int x=-1; x<=1; x++)
            for (int y=-1; y<=1; y++) {
              if (x==0 && y==0) continue;
              m = max(m, texture2D(maskTex, vUv + vec2(x,y)*texelSize*thickness).r);
            }
          float e = clamp(m - c, 0.0, 1.0);
          if (e < 0.05) discard;
          gl_FragColor = vec4(outlineColor, e);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.quadMat));

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        this.requestRender();
      }
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) {
        this.requestRender();
      }
    });
    window.addEventListener("focus", () => {
      this.requestRender();
    });
  }

  // ===================================================================
  //  Setup
  // ===================================================================

  setup() {
    const app = this.app;

    app.renderer = new THREE.WebGLRenderer({
      canvas: app.canvas,
      antialias: true,
    });
    app.renderer.outputColorSpace = THREE.SRGBColorSpace;
    app.renderer.setClearColor(0x000000);
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    app.spark = new SparkRenderer({ renderer: app.renderer, lodSplatScale: 1.0 });
    app.scene.add(app.spark);
    if (app.camera) {
      app.camera.add(app.spark);
    }

    // Set mask target to match canvas resolution
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    this.maskTarget.setSize(app.sizes.width * pixelRatio, app.sizes.height * pixelRatio);
    this.quadMat.uniforms.texelSize.value.set(
      1 / (app.sizes.width * pixelRatio),
      1 / (app.sizes.height * pixelRatio),
    );

    // Watch the parent container for size changes
    if (app.canvasParent && window.ResizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(app.canvasParent);
    } else {
      // Fallback for older browsers
      window.addEventListener("resize", () => this._onResize());
    }
  }

  // ===================================================================
  //  Public API
  // ===================================================================

  /** Call this whenever something happens that needs rendering. */
  requestRender() {
    this._lastActivityTime = performance.now();
    if (!this._running) {
      this._running = true;
      this._loop();
    }
  }

  /** Start the render loop. */
  start() {
    this.requestRender();
  }

  // ===================================================================
  //  Loop (always running, decides internally when to actually render)
  // ===================================================================

  _loop() {
    if (!this._running) return;

    const now = performance.now();
    const timeSinceActivity = now - this._lastActivityTime;

    // Check if camera is currently being moved by user
    const cameraMoving = this._isCameraMoving();
    if (cameraMoving) {
      this._lastActivityTime = now; // Extend activity while camera moves
    }

    // Should we still be rendering?
    const active = timeSinceActivity < this._idleTimeout;

    if (active) {
      // Determine target FPS based on state
      const targetFps = cameraMoving ? this._moveFps : this._idleFps;
      const minInterval = 1000 / targetFps;

      // Only render if enough time has passed since last frame
      if (now - this._lastFrameTime >= minInterval) {
        this._lastFrameTime = now;
        this._renderFrame();

        // Check camera state after render (for hover events)
        if (!cameraMoving && this._wasMoving) {
          this._onCameraStopped();
        }
        this._wasMoving = cameraMoving;

        if (cameraMoving && !this._wasMoving) {
          this._onCameraStarted();
        }
      }
    }

    // Continue the loop
    if (active) {
      requestAnimationFrame(() => this._loop());
    } else {
      this._running = false;
    }
  }

  // ===================================================================
  //  Camera Movement Detection
  // ===================================================================

  _isCameraMoving() {
    const app = this.app;
    if (!app.camera || !app.controls) return false;

    const camPos = app.camera.position;
    const target = app.controls.target;

    const moved = !camPos.equals(this._prevCamPos) || !target.equals(this._prevTarget);

    this._prevCamPos.copy(camPos);
    this._prevTarget.copy(target);

    return moved;
  }

  _onCameraStarted() {
    const app = this.app;
    if (app.selectionService) {
      app.selectionService.setHovered(null);
    }
    if (app.events.hoverChanged) {
      app.events.hoverChanged.invoke(null);
    }
  }

  _onCameraStopped() {
    const app = this.app;
    setTimeout(() => {
      if (app.selectionService && !this._isCameraMoving()) {
        app.selectionService.refreshHover();
      }
    }, 150);
  }

  _onResize() {
    const app = this.app;
    app.sizes.width = app.canvasParent.clientWidth;
    app.sizes.height = app.canvasParent.clientHeight;
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    this.maskTarget.setSize(app.sizes.width * pixelRatio, app.sizes.height * pixelRatio);
    this.quadMat.uniforms.texelSize.value.set(
      1 / (app.sizes.width * pixelRatio),
      1 / (app.sizes.height * pixelRatio),
    );

    if (app.cameraService) {
      app.cameraService.updateFOV();
    }

    this.requestRender();
  }

  // ===================================================================
  //  Render Frame
  // ===================================================================

  _renderFrame() {
    const app = this.app;

    // Camera animation
    this._updateCameraAnimation();

    // Progress bar
    if (app.loadProgress.isLoading && app.progressService) {
      app.progressService.update();
    }

    // Update Spark
    if (app.spark && app.camera && app.scene) {
      app.spark.update({ scene: app.scene, camera: app.camera });
    }

    // Main render
    if (app.renderer && app.scene && app.camera) {
      app.renderer.render(app.scene, app.camera);
    }

    // Dev GUI
    if (app.isDev && app.gui) {
      app.gui.controllers.forEach((c) => c.updateDisplay());
    }

    // Outlines (check object.userData.outlineVisible instead of separate layers)
    const sel = app.selection;
    if (sel.selected?.userData?.outlineVisible) {
      const color = sel.selected.userData.outlineColor || new THREE.Color(0xffffff);
      const thickness = sel.selected.userData.outlineThickness || 1;
      this._renderOutlinePass(
        0, // layer not used anymore
        color,
        thickness,
        sel.selected,
      );
    }
  }

  // ===================================================================
  //  Resize
  // ===================================================================

  _onResize() {
    const app = this.app;
    app.sizes.width = app.canvasParent.clientWidth;
    app.sizes.height = app.canvasParent.clientHeight;
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.maskTarget.setSize(app.sizes.width, app.sizes.height);
    this.quadMat.uniforms.texelSize.value.set(1 / app.sizes.width, 1 / app.sizes.height);

    if (app.cameraService) {
      app.cameraService.updateFOV();
    }

    this.requestRender();
  }

  dispose() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  // ===================================================================
  //  Outline
  // ===================================================================

  _renderOutlinePass(layer, color, widthPx, targetObj) {
    if (!targetObj) return;
    const { scene, camera, renderer } = this.app;

    const prevBg = scene.background;
    const prevSpark = this.app.spark?.visible;
    const prevOverride = scene.overrideMaterial;
    const prevLayerMask = camera.layers.mask;
    const prevVis = targetObj.visible;
    const prevAutoClear = renderer.autoClear;

    // Pass 1: depth-only of occluders
    scene.background = null;
    if (this.app.spark) this.app.spark.visible = false;
    camera.layers.enableAll();
    targetObj.visible = false;

    scene.overrideMaterial = depthOnlyMat;
    renderer.setRenderTarget(this.maskTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // Pass 2: white mask of target
    targetObj.visible = true;
    scene.overrideMaterial = null;

    const isGroup = targetObj.isGroup || targetObj.userData?.selectableGroup;
    let originalMaterials = null;
    let origMat = null;

    if (isGroup) {
      originalMaterials = this._setGroupMaterials(targetObj, whiteMaskMat);
    } else {
      origMat = targetObj.material;
      targetObj.material = whiteMaskMat;
    }

    renderer.clear(true, false, false);
    renderer.autoClear = false;
    renderer.render(targetObj, camera);

    // Restore
    if (isGroup) {
      this._restoreGroupMaterials(originalMaterials);
    } else {
      targetObj.material = origMat;
    }

    targetObj.visible = prevVis;
    renderer.setRenderTarget(null);
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    if (this.app.spark) this.app.spark.visible = prevSpark;
    camera.layers.mask = prevLayerMask;

    // Edge detection quad
    // Fix DPR: use actual pixel size for texel calculations
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const actualWidth = this.app.sizes.width * pixelRatio;
    const actualHeight = this.app.sizes.height * pixelRatio;

    this.quadMat.uniforms.maskTex.value = this.maskTarget.texture;
    this.quadMat.uniforms.outlineColor.value.copy(color);

    // Scale thickness by DPR but cap it so it stays thin on mobile
    this.quadMat.uniforms.thickness.value = widthPx; // Don't multiply by DPR

    renderer.autoClear = false;
    renderer.render(this.quadScene, this.quadCamera);
    renderer.autoClear = prevAutoClear;
  }

  _setGroupMaterials(group, material) {
    const original = [];
    group.traverse((child) => {
      if (child.isMesh) {
        original.push({ mesh: child, material: child.material });
        child.material = material;
      }
    });
    return original;
  }

  _restoreGroupMaterials(original) {
    original.forEach(({ mesh, material }) => {
      mesh.material = material;
    });
  }

  // ===================================================================
  //  Camera Animation
  // ===================================================================

  focusOnObject(object) {
    let targetPos;
    if (object.isGroup || object.userData?.selectableGroup) {
      const box = new THREE.Box3().setFromObject(object);
      targetPos = box.getCenter(new THREE.Vector3());
    } else {
      targetPos = object.position.clone();
    }

    const app = this.app;
    const shift = new THREE.Vector3().subVectors(targetPos, app.controls.target);
    this._endPos.copy(app.camera.position).add(shift);
    this._endTarget.copy(app.controls.target).add(shift);
    this._startPos.copy(app.camera.position);
    this._startTarget.copy(app.controls.target);
    this._isAnimating = true;
    this._animStart = performance.now();
    this.requestRender();
  }

  _updateCameraAnimation() {
    if (!this._isAnimating) return;

    const elapsed = performance.now() - this._animStart;
    const t = Math.min(elapsed / this._animDuration, 1);
    const e = this._easeInOutQuad(t);

    const app = this.app;
    app.camera.position.lerpVectors(this._startPos, this._endPos, e);
    app.controls.target.lerpVectors(this._startTarget, this._endTarget, e);
    app.controls.update();

    if (t >= 1) {
      this._isAnimating = false;
    }
  }

  _easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
}
