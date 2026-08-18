// src/core/Application.js

import { Event } from "../utils/Event.js";
import { initCache } from "../utils/indexedDB.js";

export class Application {
  constructor({
    project = null,
    canvas = null,
    forceServer = false,
    serverIp = null,
    serverPort = null,
    confinement = true,
  } = {}) {
    // ---- Environment config ----
    this.isDev = import.meta.env.DEV;
    this.useServer = forceServer || !this.isDev;
    this.confinementEnabled = confinement;

    // Server configuration
    if (serverIp && serverPort) {
      this.serverUrl = `http://${serverIp}:${serverPort}`;
    } else if (serverIp) {
      this.serverUrl = `http://${serverIp}`;
    } else if (this.useServer) {
      this.serverUrl = import.meta.env.DEV ? "http://localhost:3001" : "https://api.archi.lt";
    } else {
      this.serverUrl = null;
    }

    // ---- Public configuration ----
    this.project = project;
    this.config = null;
    this.unitOverrides = null;
    this.stylingConfigs = {};

    // ---- DOM ----
    this.canvas = canvas;
    this.canvasParent = null;
    this.sizes = { width: 0, height: 0 };

<<<<<<< HEAD
    // ---- Three.js core ----
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
=======
    // ---- Three.js core (initialised in init) ----
    this.scene = null;
>>>>>>> 70b184e613a1533c65fd06326d26ee424b74557b
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.spark = null;
    this.textureLoader = null;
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

    // ---- Selection ----
    this.selection = null;
    this.confinementMesh = null;

    // ---- File versions (IndexedDB) ----
    this.fileVersions = {};

    // ---- Dev GUI ----
    this.gui = null;
    this._splatsGuiFolder = null;
    this._modelsGuiFolder = null;

    // ---- Debug ----
    this.debugShowDepthPreview = false;

    // ---- Services (lazy‑loaded in init) ----
    this.renderService = null;
    this.cameraService = null;
    this.selectionService = null;
    this.confinementService = null;
    this.assetService = null;
    this.projectLoader = null;
    this.progressService = null;
    this.guiService = null;
    this.iframeService = null;
    this.stylingService = null;

    // ---- Events ----
    this.events = {
      configLoaded: new Event(),
      assetsProgress: new Event(),
      assetsComplete: new Event(),
      selectionChanged: new Event(),
      overridesChanged: new Event(),
    };
  }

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

    // 2. Load Three.js dynamically (heavy)
    const THREE = await import("three");
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("0x000000");
    this.textureLoader = new THREE.TextureLoader();

    // 3. IndexedDB cache (lightweight, but kept async)
    try {
      if (this.useServer) {
        await initCache(this);
      }
    } catch (err) {
      console.warn("🟠 IndexedDB failed:", err.message);
    }

    // 4. Dynamically import all services (heavy imports deferred)
    const [
      { ProgressService },
      { CameraService },
      { RenderService },
      { AssetService },
      { SelectionService },
      { ConfinementService },
      { ProjectLoader },
      { GuiService },
      { IframeMessagingService },
      { StylingService },
    ] = await Promise.all([
      import("../services/ProgressService.js"),
      import("../services/CameraService.js"),
      import("../services/RenderService.js"),
      import("../services/AssetService.js"),
      import("../services/SelectionService.js"),
      import("../services/ConfinementService.js"),
      import("../services/ProjectLoader.js"),
      import("../services/GuiService.js"),
      import("../services/IframeMessagingService.js"),
      import("../services/StylingService.js"),
    ]);

    // 5. Instantiate services
    this.progressService = new ProgressService(this);
    this.cameraService = new CameraService(this);
    this.renderService = new RenderService(this);
    this.assetService = new AssetService(this);
    this.selectionService = new SelectionService(this);
    this.confinementService = new ConfinementService(this);
    this.projectLoader = new ProjectLoader(this);
    this.guiService = new GuiService(this);
    this.iframeService = new IframeMessagingService(this);
    this.stylingService = new StylingService(this);

    // 6. Setup in dependency order
    this.progressService.setup();
    this.cameraService.setup();
    this.renderService.setup(); // requires scene (now exists)
    this.assetService.setupLoaders();
    this.selectionService.setup();
    this.confinementService.setup();
    await this.guiService.setup();
    this.iframeService.setupEventForwarding();

    // Clear to black immediately before any asset loads
    if (this.renderer && this.scene && this.camera) {
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.render(this.scene, this.camera);
    }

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

    // Build the central styling config from scene-init.json
    this._buildStylingConfigs(this.config);

    if (this.unitOverrides) {
      this._applyOverridesInternal(this.unitOverrides);
    }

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

  _buildStylingConfigs(config) {
    this.stylingConfigs = {};

    for (const asset of config.assets || []) {
      const name = asset.name;
      if (!name) continue;

      this.stylingConfigs[name] = {};

      if (asset.stylingActive) {
        Object.assign(this.stylingConfigs[name], asset.stylingActive);
      }

      if (asset.clickable !== undefined) {
        this.stylingConfigs[name].clickable = asset.clickable;
      }
    }
  }

  _applyOverridesInternal(overrides) {
    console.log("🔵 _applyOverridesInternal - merging overrides into stylingConfigs");

    for (const [assetName, config] of Object.entries(overrides)) {
      const base = this.stylingConfigs[assetName] || {};

      if (config.stylingActive) {
        this.stylingConfigs[assetName] = {
          ...base,
          ...config.stylingActive,
        };
      } else {
        this.stylingConfigs[assetName] = { ...base };
      }

      // Always keep tintPercentage / outlineThickness from scene config
      // if not explicitly given in the override
      if (base.tintPercentage !== undefined && this.stylingConfigs[assetName].tintPercentage === undefined) {
        this.stylingConfigs[assetName].tintPercentage = base.tintPercentage;
      }
      if (
        base.outlineThickness !== undefined &&
        this.stylingConfigs[assetName].outlineThickness === undefined
      ) {
        this.stylingConfigs[assetName].outlineThickness = base.outlineThickness;
      }

      if (config.clickable !== undefined) {
        this.stylingConfigs[assetName].clickable = config.clickable;
      }
    }

    if (this.selectionService) {
      this.selectionService.refresh();
    }
  }

  enableSplatLOD(settings = {}) {
    const defaults = {
      enabled: true,
      minDistance: 50,
      maxDistance: 500,
    };

    const config = { ...defaults, ...settings };

    // Find all splat meshes
    for (const key of Object.keys(this)) {
      if (key.startsWith("splatMesh_") && this[key].lod !== undefined) {
        this[key].lod = config;
        // console.log(`🔍 LOD enabled for ${key}`);
      }
    }

    this.renderService?.requestRender();
  }

  /**
   * Build LoD for all loaded splats.
   * Call this after all assets are loaded.
   */
  async buildAllSplatLODs(quality = false) {
    const splatMeshes = [];

    for (const key of Object.keys(this)) {
      if (key.startsWith("splatMesh_")) {
        splatMeshes.push({ key, mesh: this[key] });
      }
    }

    // console.log(`🔍 Building LoD for ${splatMeshes.length} splat meshes...`);

    for (const { key, mesh } of splatMeshes) {
      if (mesh.splats?.lodSplats) {
        // console.log(`🔍 ${key}: LoD already exists, skipping`);
        continue;
      }

      // console.log(`🔍 ${key}: Building LoD...`);
      await mesh.createLodSplats({
        quality, // false = fast, true = better quality
        rgbaArray: mesh.splatRgba, // Use existing RGBA
      });
      mesh.enableLod = true;
      // console.log(`🔍 ${key}: LoD ready`);
    }

    this.renderService?.requestRender();
    // console.log("✅ All LoD trees built");
  }

  /**
   * Enable/disable LoD for all splats.
   */
  setSplatLODEnabled(enabled) {
    for (const key of Object.keys(this)) {
      if (key.startsWith("splatMesh_") && this[key].splats?.lodSplats) {
        this[key].enableLod = enabled;
        // console.log(`🔍 ${key}: enableLod = ${enabled}`);
      }
    }
    this.renderService?.requestRender();
  }

  /**
   * Set global LoD splat budget.
   */
  setLODSplatCount(count) {
    if (this.spark) {
      this.spark.lodSplatCount = count;
      this.spark.lodSplatScale = 1.0; // Adjust detail level
      // console.log(`🔍 LoD splat count set to ${count}`);
      this.renderService?.requestRender();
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
    if (this.renderer && this.scene && this.camera) {
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.render(this.scene, this.camera);
    }
    this.renderService.start();
  }
}

export default Application;
