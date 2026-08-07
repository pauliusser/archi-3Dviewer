// src/core/Application.js

import * as THREE from "three";
import { RenderService } from "../services/RenderService.js";
import { CameraService } from "../services/CameraService.js";
import { SelectionService } from "../services/SelectionService.js";
import { ConfinementService } from "../services/ConfinementService.js";
import { AssetService } from "../services/AssetService.js";
import { ProjectLoader } from "../services/ProjectLoader.js";
import { ProgressService } from "../services/ProgressService.js";
import { Event } from "../utils/Event.js";
import { initCache } from "../utils/indexedDB.js";
import { GuiService } from "../services/GuiService.js";

export class Application {
  constructor({ project = "demo", canvas = null } = {}) {
    // ---- Public configuration ----
    this.project = project;
    this.serverUrl = import.meta.env.DEV ? "http://localhost:3001" : "https://api.archi.lt";

    // ---- Scene config (loaded later) ----
    this.config = null;
    this.unitOverrides = null;

    // ---- DOM / canvas ----
    this.canvas = canvas;
    this.canvasParent = null;
    this.sizes = { width: 0, height: 0 };

    // ---- Three.js core ----
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("white");
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.spark = null;

    // ---- Loaders ----
    this.textureLoader = new THREE.TextureLoader();
    this.dracoLoader = null;
    this.ktx2Loader = null;
    this.gltfLoader = null;

    // ---- Asset registry ----
    this.models = {};
    this.loadedAssets = {};

    // ---- Loading state ----
    this.loadProgress = {
      isLoading: true,
      itemsTotal: 0,
      itemsLoaded: 0,
      progressBar: null,
      loadScreen: null,
    };

    // ---- Selection (managed by SelectionService) ----
    this.selection = null;

    // ---- Confinement ----
    this.confinementMesh = null;

    // ---- File versions (IndexedDB) ----
    this.fileVersions = {};

    // ---- Dev GUI ----
    this.guiService = null;
    this.gui = null;
    this._splatsGuiFolder = null;
    this._modelsGuiFolder = null;

    // ---- Services ----
    this.renderService = null;
    this.cameraService = null;
    this.selectionService = null;
    this.confinementService = null;
    this.assetService = null;
    this.projectLoader = null;
    this.progressService = null;

    // ---- Events ----
    this.events = {
      configLoaded: new Event(),
      assetsProgress: new Event(),
      assetsComplete: new Event(),
      selectionChanged: new Event(),
      overridesChanged: new Event(),
    };
  }

  async init() {
    // 1. DOM setup
    if (!this.canvas) {
      this.canvas = document.querySelector("canvas.webgl");
    }
    if (!this.canvas) {
      throw new Error("No canvas element found for Application");
    }
    this.canvasParent = this.canvas.parentElement;
    this.sizes.width = this.canvasParent.clientWidth;
    this.sizes.height = this.canvasParent.clientHeight;

    // 2. Initialize IndexedDB cache
    await initCache(this);

    // 3. Create services
    this.progressService = new ProgressService(this);
    this.cameraService = new CameraService(this);
    this.renderService = new RenderService(this);
    this.assetService = new AssetService(this);
    this.selectionService = new SelectionService(this);
    this.confinementService = new ConfinementService(this);
    this.projectLoader = new ProjectLoader(this);
    this.guiService = new GuiService(this);

    // 4. Setup in dependency order (matching old script.js)
    this.progressService.setup(); // Progress bar UI
    this.cameraService.setup(); // Camera + controls
    this.renderService.setup(); // WebGLRenderer + Spark
    this.assetService.setupLoaders(); // Draco, KTX2, GLTF
    this.selectionService.setup(); // Raycasting, hover/click
    this.confinementService.setup(); // BVH collision
    await this.guiService.setup();

    return this;
  }

  async loadProject(projectName) {
    this.project = projectName;

    const base = import.meta.env.BASE_URL || "/";
    const res = await fetch(`${base}projects/${projectName}/scene-init.json`);
    if (!res.ok) throw new Error(`Failed to load config for "${projectName}"`);
    this.config = await res.json();
    this.events.configLoaded.invoke(this.config);

    if (this.unitOverrides) {
      this._applyOverridesInternal(this.unitOverrides);
    }

    await this.projectLoader.load(this.config);
    this.loadProgress.isLoading = false;
    this.events.assetsComplete.invoke();
  }

  applyOverrides(overrides) {
    this.unitOverrides = overrides;
    this._applyOverridesInternal(overrides);
    this.events.overridesChanged.invoke(overrides);
  }

  _applyOverridesInternal(overrides) {
    if (this.selectionService) {
      this.selectionService.refresh();
    }
  }

  selectAsset(assetName) {
    const model = this.loadedAssets[assetName];
    if (model) {
      this.selectionService.setSelected(model);
      this.events.selectionChanged.invoke(assetName);
    }
  }

  clearSelection() {
    this.selectionService.clear();
    this.events.selectionChanged.invoke(null);
  }

  start() {
    this.renderService.start();
  }
}

export default Application;
