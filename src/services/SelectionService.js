// src/services/SelectionService.js

import * as THREE from "three";

// Inline the constants and helpers that were in selection.js
const HOVER_COLOR = new THREE.Color(0x00ff00);
const HOVER_STRENGTH = 0.1;
const SELECT_COLOR = new THREE.Color(0x33ff33);
const SELECT_STRENGTH = 0.5;

const OUTLINE = {
  hoverLayer: 3,
  selectLayer: 4,
  hoverColor: new THREE.Color(0x00cc44),
  hoverWidthPx: 1,
  selectColor: new THREE.Color(0x66ff66),
  selectWidthPx: 2,
};

// Helper functions (from old selection.js)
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

function forEachMaterialInGroup(group, fn) {
  group.traverse((child) => {
    if (child.isMesh) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach(fn);
    }
  });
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

function isSelectableGroup(obj) {
  return obj && obj.userData && obj.userData.selectableGroup === true;
}

function getSelectableGroup(obj) {
  let current = obj;
  while (current) {
    if (isSelectableGroup(current)) return current;
    current = current.parent;
  }
  return null;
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
    this.raycaster = null;
  }

  get hovered() {
    return this._hovered;
  }
  get selected() {
    return this._selected;
  }

  setup() {
    // Set the selection object on app for compatibility
    this.app.selection = this;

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

    const resetMouseState = () => {
      mouseDownPos = null;
      mouseDownTime = null;
      mouseDownButton = null;
    };

    window.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      mouseDownPos = getCanvasMouse(e);
      mouseDownTime = performance.now();
      mouseDownButton = e.button;
    });

    window.addEventListener("mousemove", (e) => {
      const pos = getCanvasMouse(e);
      if (!pos) {
        this.setHovered(null);
        this.app.canvas.style.cursor = "";
        return;
      }

      // Store last position for refreshHover()
      this._lastMousePos = new THREE.Vector2(pos.x, pos.y);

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
        const target = obj && obj.userData.clickable !== false ? obj : null;
        this.setHovered(target);
        this.app.canvas.style.cursor = target ? "pointer" : "";
      });
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button !== 0 || mouseDownButton !== 0) return;
      const up = getCanvasMouse(e);
      if (!up || !mouseDownPos) return;
      if (performance.now() - mouseDownTime > CLICK_TIME_THRESHOLD) {
        resetMouseState();
        return;
      }
      if (
        Math.hypot(up.clientX - mouseDownPos.clientX, up.clientY - mouseDownPos.clientY) <= DRAG_THRESHOLD
      ) {
        this._clickAt(up.x, up.y);
      }
      resetMouseState();
    });

    window.addEventListener("mouseleave", resetMouseState);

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
        const target = obj && obj.userData.clickable !== false ? obj : null;
        this.setHovered(target);
        this.app.canvas.style.cursor = target ? "pointer" : "";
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
      // Focus camera on object
      if (this.app.renderService) {
        this.app.renderService.focusOnObject(obj);
      }
    } else {
      this.clear();
    }
    this.app.renderService?.requestRender();
  }

  setHovered(obj) {
    if (obj === this._hovered) return;
    this._hovered = obj;
    this._applyEffects();
    this.app.renderService?.requestRender();

    // Don't fire hover events during camera animation
    if (!this.app.renderService?._isAnimating) {
      const assetName = obj?.userData?.assetName || null;
      if (this.app.events.hoverChanged) {
        this.app.events.hoverChanged.invoke(assetName);
      }
    }
  }

  refreshHover() {
    // Get current mouse position from the last known position
    // We need to track the last mouse position
    if (!this._lastMousePos) return;

    this.raycaster.setFromCamera(this._lastMousePos, this.app.camera);
    const [hit] = this.raycaster.intersectObjects(this.app.scene.children, true);
    let obj = hit?.object;
    if (obj) {
      const group = getSelectableGroup(obj);
      if (group) obj = group;
    }
    const target = obj && obj.userData.clickable !== false ? obj : null;
    this.setHovered(target);
    this.app.canvas.style.cursor = target ? "pointer" : "";
  }

  setSelected(obj) {
    if (obj === this._selected) return;
    this._selected = obj;
    this._applyEffects();
    const assetName = obj?.userData?.assetName || null;
    this.app.events.selectionChanged.invoke(assetName);
    this.app.renderService?.requestRender();
  }

  clear() {
    this.setSelected(null);
  }

  refresh() {
    this._applyEffects();
    this.app.renderService?.requestRender();
  }

  _applyEffects() {
    // Clear previous hover
    if (this._prevHovered && this._prevHovered !== this._prevSelected) {
      setLayersRecursive(this._prevHovered, OUTLINE.hoverLayer, false);
      forEachMaterialInGroup(this._prevHovered, clearMaterialTint);
    }
    // Clear previous selection
    if (this._prevSelected) {
      setLayersRecursive(this._prevSelected, OUTLINE.selectLayer, false);
      forEachMaterialInGroup(this._prevSelected, clearMaterialTint);
    }

    const curHover = this._hovered;
    const curSelect = this._selected;

    // Apply selection effects
    if (curSelect) {
      if (this.enableSelectOutline) {
        setLayersRecursive(curSelect, OUTLINE.selectLayer, true);
      }
      if (this.enableSelectTint) {
        const assetName = curSelect.userData.assetName;
        const unitOverride = this.app.unitOverrides?.[assetName];
        const color = unitOverride?.tintColor || curSelect.userData.selectTintColor || SELECT_COLOR;
        forEachMaterialInGroup(curSelect, (m) => setMaterialTint(m, color, SELECT_STRENGTH));
      }
    }

    // Apply hover effects (only if different from selection AND camera is idle)
    if (curHover && curHover !== curSelect) {
      const cameraIdle = !this.app.renderService?._isAnimating && !this.app.renderService?._cameraMoving;

      if (this.enableHoverOutline && cameraIdle) {
        setLayersRecursive(curHover, OUTLINE.hoverLayer, true);
      }
      if (this.enableHoverTint && cameraIdle) {
        const assetName = curHover.userData.assetName;
        const unitOverride = this.app.unitOverrides?.[assetName];
        const color = unitOverride?.tintColor || curHover.userData.hoverTintColor || HOVER_COLOR;
        forEachMaterialInGroup(curHover, (m) => setMaterialTint(m, color, HOVER_STRENGTH));
      }
    }

    this._prevHovered = curHover;
    this._prevSelected = curSelect;
  }
}
