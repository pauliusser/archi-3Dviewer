// src/services/RenderService.js

import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";

// Outline constants and helpers - inline them or create a separate utils file
const OUTLINE = {
  hoverLayer: 3,
  selectLayer: 4,
  hoverColor: new THREE.Color(0x00cc44),
  hoverWidthPx: 1,
  selectColor: new THREE.Color(0x66ff66),
  selectWidthPx: 2,
};

// Outline rendering materials (reusable)
const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false });
const whiteMaskMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  depthTest: true,
  depthWrite: false,
});

export class RenderService {
  constructor(app) {
    this.app = app;
    this._needsRender = false;
    this._rafId = null;
    this._isAnimating = false;
    this._animStart = 0;
    this._animDuration = 1000;
    this._startPos = new THREE.Vector3();
    this._startTarget = new THREE.Vector3();
    this._endPos = new THREE.Vector3();
    this._endTarget = new THREE.Vector3();

    // Outline render target
    this.maskTarget = new THREE.WebGLRenderTarget(1, 1, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    });

    // Edge detection quad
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
    app.scene.add(app.spark);
    app.camera.add(app.spark);

    // Resize handler
    window.addEventListener("resize", () => this._onResize());
    this._onResize(); // Initial mask target size
  }

  _onResize() {
    const app = this.app;
    app.sizes.width = app.canvasParent.clientWidth;
    app.sizes.height = app.canvasParent.clientHeight;
    app.renderer.setSize(app.sizes.width, app.sizes.height);
    app.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Update mask target size
    this.maskTarget.setSize(app.sizes.width, app.sizes.height);
    this.quadMat.uniforms.texelSize.value.set(1 / app.sizes.width, 1 / app.sizes.height);

    // Notify camera service
    if (app.cameraService) {
      app.cameraService.updateFOV();
    }

    // 🔑 CRITICAL: Request render after resize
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

    // Camera animation
    const stillAnimating = this._updateCameraAnimation();

    // Progress bar
    if (app.loadProgress.isLoading && app.progressService) {
      app.progressService.update();
    }

    // Main render
    app.renderer.render(app.scene, app.camera);

    // Dev GUI live update
    if (import.meta.env.DEV && app.gui) {
      app.gui.controllers.forEach((c) => c.updateDisplay());
    }

    // Outline passes
    const sel = app.selection;
    if (sel) {
      if (sel.hovered && sel.hovered !== sel.selected) {
        const color = sel.hovered.userData?.hoverOutlineColor || OUTLINE.hoverColor;
        this._renderOutlinePass(OUTLINE.hoverLayer, color, OUTLINE.hoverWidthPx, sel.hovered);
      }
      if (sel.selected) {
        const color = sel.selected.userData?.selectOutlineColor || OUTLINE.selectColor;
        this._renderOutlinePass(OUTLINE.selectLayer, color, OUTLINE.selectWidthPx, sel.selected);
      }
    }

    // Continue animation if needed
    if (stillAnimating) {
      this.requestRender();
    }
  }

  start() {
    this.requestRender();
  }

  /* --------------- Outline Rendering --------------- */
  _renderOutlinePass(layer, color, widthPx, targetObj) {
    if (!targetObj) return;
    const { scene, camera, renderer } = this.app;

    const prevBg = scene.background;
    const prevSpark = this.app.spark.visible;
    const prevOverride = scene.overrideMaterial;
    const prevLayerMask = camera.layers.mask;
    const prevVis = targetObj.visible;
    const prevAutoClear = renderer.autoClear;

    // Pass 1: depth-only of occluders
    scene.background = null;
    this.app.spark.visible = false;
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

    if (isGroup) {
      originalMaterials = this._setGroupMaterials(targetObj, whiteMaskMat);
    } else {
      const origMat = targetObj.material;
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
    this.app.spark.visible = prevSpark;
    camera.layers.mask = prevLayerMask;

    // Edge detection quad
    this.quadMat.uniforms.maskTex.value = this.maskTarget.texture;
    this.quadMat.uniforms.outlineColor.value.copy(color);
    this.quadMat.uniforms.thickness.value = widthPx * Math.min(window.devicePixelRatio, 2);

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

  /* --------------- Camera Animation --------------- */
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
    if (!this._isAnimating) return false;

    const elapsed = performance.now() - this._animStart;
    const t = Math.min(elapsed / this._animDuration, 1);
    const e = this._easeInOutQuad(t);

    const app = this.app;
    app.camera.position.lerpVectors(this._startPos, this._endPos, e);
    app.controls.target.lerpVectors(this._startTarget, this._endTarget, e);
    app.controls.update();

    if (t >= 1) {
      this._isAnimating = false;
      return false;
    }
    return true;
  }

  _easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
}
