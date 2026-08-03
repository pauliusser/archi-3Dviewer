import * as THREE from "three";
import { getSelectableGroup, forEachMaterialInGroup, OUTLINE } from "../selection.js"; // keep helpers

const HOVER_COLOR = new THREE.Color(0x00ff00);
const HOVER_STRENGTH = 0.1;
const SELECT_COLOR = new THREE.Color(0x33ff33);
const SELECT_STRENGTH = 0.5;

function setMaterialTint(mat, tintColor, strength) {
  if (mat.emissive) {
    if (!mat.userData.originalEmissive) {
      mat.userData.originalEmissive = mat.emissive.clone();
      mat.userData.originalEmissiveIntensity = mat.emissiveIntensity ?? 1;
    }
    mat.emissive.copy(tintColor);
    mat.emissiveIntensity = strength;
  } else if (mat.color) {
    if (!mat.userData.originalColor) {
      mat.userData.originalColor = mat.color.clone();
    }
    mat.color.copy(mat.userData.originalColor).lerp(tintColor, strength);
  }
}

function clearMaterialTint(mat) {
  if (mat.userData.originalEmissive) {
    mat.emissive.copy(mat.userData.originalEmissive);
    mat.emissiveIntensity = mat.userData.originalEmissiveIntensity;
  } else if (mat.userData.originalColor) {
    mat.color.copy(mat.userData.originalColor);
  }
}
function setLayersRecursive(obj, layer, enable) {
  obj.traverse((child) => {
    if (enable) {
      child.layers.enable(layer);
    } else {
      child.layers.disable(layer);
    }
  });
}

export class SelectionService {
  constructor(app) {
    this.app = app;
    this._hovered = null;
    this._selected = null;
    this._prevHovered = null;
    this._prevSelected = null;
    this.enableHoverTint = true;
    this.enableSelectTint = true;
    this.enableHoverOutline = true;
    this.enableSelectOutline = true;
  }

  get hovered() {
    return this._hovered;
  }
  get selected() {
    return this._selected;
  }

  setup() {
    // Raycasting setup (from raycasting.js)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(2);
    this.raycaster = raycaster;

    let mouseDownPos = null,
      mouseDownTime = null,
      mouseDownButton = null;
    const DRAG_THRESHOLD = 5,
      CLICK_TIME_THRESHOLD = 300;

    const getCanvasMouse = (event) => {
      const canvas = this.app.canvas;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (x < 0 || x > rect.width || y < 0 || y > rect.height) return null;
      return {
        x: (x / rect.width) * 2 - 1,
        y: -(y / rect.height) * 2 + 1,
        clientX: event.clientX,
        clientY: event.clientY,
      };
    };

    window.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      mouseDownPos = getCanvasMouse(e);
      mouseDownTime = performance.now();
      mouseDownButton = e.button;
    });

    window.addEventListener("mousemove", (e) => {
      if (!mouseDownPos) return;
      const cur = getCanvasMouse(e);
      if (!cur) return;
      if (
        Math.hypot(cur.clientX - mouseDownPos.clientX, cur.clientY - mouseDownPos.clientY) > DRAG_THRESHOLD
      ) {
        mouseDownPos = null;
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button !== 0 || mouseDownButton !== 0) return;
      const up = getCanvasMouse(e);
      if (!up || !mouseDownPos) return;
      if (performance.now() - mouseDownTime > CLICK_TIME_THRESHOLD) {
        mouseDownPos = null;
        return;
      }
      if (
        Math.hypot(up.clientX - mouseDownPos.clientX, up.clientY - mouseDownPos.clientY) <= DRAG_THRESHOLD
      ) {
        this._clickAt(up.x, up.y);
      }
      mouseDownPos = null;
    });

    // Hover handling
    const hoverMouse = new THREE.Vector2();
    let hoverRAF = false;
    window.addEventListener("mousemove", (e) => {
      const pos = getCanvasMouse(e);
      if (!pos) {
        this.setHovered(null);
        this.app.canvas.style.cursor = "";
        return;
      }
      hoverMouse.x = pos.x;
      hoverMouse.y = pos.y;
      if (hoverRAF) return;
      hoverRAF = true;
      requestAnimationFrame(() => {
        hoverRAF = false;
        this.raycaster.setFromCamera(hoverMouse, this.app.camera);
        const [hit] = this.raycaster.intersectObjects(this.app.scene.children, true);
        let obj = hit?.object;
        if (obj) {
          const group = getSelectableGroup(obj);
          if (group) obj = group;
        }
        this.setHovered(obj?.userData?.hoverable !== false ? obj : null);
        this.app.canvas.style.cursor = this._hovered ? "pointer" : "";
      });
    });
  }

  _clickAt(ndcX, ndcY) {
    const mouse = new THREE.Vector2(ndcX, ndcY);
    this.raycaster.setFromCamera(mouse, this.app.camera);
    const [hit] = this.raycaster.intersectObjects(this.app.scene.children, true);
    let obj = hit?.object;
    if (obj) {
      const group = getSelectableGroup(obj);
      if (group) obj = group;
    }
    if (obj && obj.userData?.clickable !== false) {
      this.setSelected(obj);
      this.app.cameraService.focusOn(obj);
    } else {
      this.setSelected(null);
    }
  }

  setHovered(obj) {
    if (obj === this._hovered) return;
    this._hovered = obj;
    this._applyEffects();
  }

  setSelected(obj) {
    if (obj === this._selected) return;
    this._selected = obj;
    this._applyEffects();
    const assetName = obj?.userData?.assetName || null;
    this.app.events.selectionChanged.invoke(assetName);
  }

  clear() {
    this.setSelected(null);
  }

  _applyEffects() {
    // Clear previous
    if (this._prevHovered && this._prevHovered !== this._prevSelected) {
      setLayersRecursive(this._prevHovered, OUTLINE.hoverLayer, false);
      forEachMaterialInGroup(this._prevHovered, clearMaterialTint);
    }
    if (this._prevSelected) {
      setLayersRecursive(this._prevSelected, OUTLINE.selectLayer, false);
      forEachMaterialInGroup(this._prevSelected, clearMaterialTint);
    }

    // Apply selection
    if (this._selected) {
      if (this.enableSelectOutline) setLayersRecursive(this._selected, OUTLINE.selectLayer, true);
      if (this.enableSelectTint) {
        const assetName = this._selected.userData.assetName;
        const unitOv = this.app.unitOverrides?.[assetName];
        const color = unitOv?.tintColor
          ? new THREE.Color(unitOv.tintColor) // converted previously? We'll assume unitOverrides contain THREE.Color?
          : this._selected.userData.selectTintColor || SELECT_COLOR;
        forEachMaterialInGroup(this._selected, (m) => setMaterialTint(m, color, SELECT_STRENGTH));
      }
    }

    // Apply hover
    if (this._hovered && this._hovered !== this._selected) {
      if (this.enableHoverOutline) setLayersRecursive(this._hovered, OUTLINE.hoverLayer, true);
      if (this.enableHoverTint) {
        const assetName = this._hovered.userData.assetName;
        const unitOv = this.app.unitOverrides?.[assetName];
        const color = unitOv?.tintColor
          ? new THREE.Color(unitOv.tintColor)
          : this._hovered.userData.hoverTintColor || HOVER_COLOR;
        forEachMaterialInGroup(this._hovered, (m) => setMaterialTint(m, color, HOVER_STRENGTH));
      }
    }

    this._prevHovered = this._hovered;
    this._prevSelected = this._selected;
    this.app.renderService.requestRender();
  }
}
