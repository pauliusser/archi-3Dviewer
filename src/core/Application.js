// src/core/Application.js

import * as THREE from "three";
import { RenderService } from "../services/RenderService.js";
import { CameraService } from "../services/CameraService.js";
import { SelectionService } from "../services/SelectionService.js";
import { ConfinementService } from "../services/ConfinementService.js";
import { AssetService } from "../services/AssetService.js";
import { ProjectLoader } from "../services/ProjectLoader.js";
import { ProgressService } from "../services/ProgressService.js";
import { GuiService } from "../services/GuiService.js";
import { IframeMessagingService } from "../services/IframeMessagingService.js";
import { Event } from "../utils/Event.js";
import { initCache } from "../utils/indexedDB.js";

export class Application {
  constructor({
    project = null,
    canvas = null,
    forceServer = false,
    serverIp = null,
    serverPort = null,
  } = {}) {
    // ---- Environment config (centralized, no more import.meta.env.DEV scattered) ----
    this.isDev = import.meta.env.DEV;
    this.useServer = forceServer || !this.isDev;

    // Server configuration
    if (serverIp && serverPort) {
      this.serverUrl = `http://${serverIp}:${serverPort}`;
    } else if (serverIp) {
      this.serverUrl = `http://${serverIp}`;
    } else if (this.useServer) {
      this.serverUrl = import.meta.env.DEV ? "http://localhost:3001" : "https://api.archi.lt";
    } else {
      this.serverUrl = null; // No server in local dev mode
    }

    // ---- Public configuration ----
    this.project = project;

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
    this.gui = null;
    this._splatsGuiFolder = null;
    this._modelsGuiFolder = null;

    // ---- Debug ----
    this.debugShowDepthPreview = false;

    // ---- Services ----
    this.renderService = null;
    this.cameraService = null;
    this.selectionService = null;
    this.confinementService = null;
    this.assetService = null;
    this.projectLoader = null;
    this.progressService = null;
    this.guiService = null;
    this.iframeService = null;

    // ---- Events ----
    this.events = {
      configLoaded: new Event(),
      assetsProgress: new Event(),
      assetsComplete: new Event(),
      selectionChanged: new Event(),
      overridesChanged: new Event(),
    };
  }

  /**
   * Resolve a file URL based on current mode.
   * Used by services to get the correct path.
   */
  resolveFileUrl(filename) {
    if (this.useServer) {
      return `${this.serverUrl}/stream/${this.project}/${filename}`;
    } else {
      const base = import.meta.env.BASE_URL || "/";
      return `${base}projects/${this.project}/${filename}`;
    }
  }

  async init() {
    // 1. DOM setup
    if (!this.canvas) {
      this.canvas =
        document.querySelector("#viewer") ||
        document.querySelector("canvas.webgl") ||
        document.querySelector("canvas");
    }
    if (!this.canvas) {
      throw new Error("No canvas element found for Application");
    }
    this.canvasParent = this.canvas.parentElement;
    this.sizes.width = this.canvasParent.clientWidth;
    this.sizes.height = this.canvasParent.clientHeight;

    // 2. Skip IndexedDB init here - wait until we know the project
    // (moved to loadProject)

    // 3. Create services
    this.progressService = new ProgressService(this);
    this.cameraService = new CameraService(this);
    this.renderService = new RenderService(this);
    this.assetService = new AssetService(this);
    this.selectionService = new SelectionService(this);
    this.confinementService = new ConfinementService(this);
    this.projectLoader = new ProjectLoader(this);
    this.guiService = new GuiService(this);
    this.iframeService = new IframeMessagingService(this);

    // 4. Setup in dependency order
    this.progressService.setup();
    this.cameraService.setup();
    this.renderService.setup();
    this.assetService.setupLoaders();
    this.selectionService.setup();
    this.confinementService.setup();
    await this.guiService.setup();
    this.iframeService.setupEventForwarding();

    return this;
  }

  async loadProject(projectName) {
    this.project = projectName;

    if (this.useServer && !this._cacheInitialized) {
      await initCache(this);
      this._cacheInitialized = true;
    }

    const configUrl = this.resolveFileUrl("scene-init.json");
    const res = await fetch(configUrl);
    if (!res.ok) throw new Error(`Failed to load config for "${projectName}"`);
    this.config = await res.json();
    this.events.configLoaded.invoke(this.config);

    // Re-apply camera settings from loaded config
    if (this.cameraService && this.config.camera) {
      this.cameraService.applyConfig(this.config.camera);
    }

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
