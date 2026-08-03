import { RenderService } from "../services/RenderService.js";
import { CameraService } from "../services/CameraService.js";
import { SelectionService } from "../services/SelectionService.js";
import { ConfinementService } from "../services/ConfinementService.js";
import { AssetService } from "../services/AssetService.js";
import { ProjectLoader } from "../services/ProjectLoader.js";
import { Event } from "../utils/Event.js";

/**
 * Main orchestrator for the 3D viewer.
 * Owns all services, the event bus, and the lifecycle.
 * Plain class – no singleton. Create as many as you need.
 */
export class Application {
  constructor({ project = "demo", canvas = null } = {}) {
    // ---- Public configuration ----
    this.project = project;
    this.serverUrl = import.meta.env.DEV ? "http://localhost:3001" : "https://api.archi.lt";

    // ---- Scene config (loaded later) ----
    this.config = null; // scene-init.json content
    this.unitOverrides = null; // iframe colour overrides

    // ---- DOM / canvas ----
    this.canvas = canvas; // <canvas> element
    this.canvasParent = null;
    this.sizes = { width: 0, height: 0 };

    // ---- Loading state ----
    this.loadProgress = {
      isLoading: true,
      itemsTotal: 0,
      itemsLoaded: 0,
      progressBar: null,
      loadScreen: null,
    };

    // ---- Services (filled in init) ----
    this.renderService = null;
    this.cameraService = null;
    this.selectionService = null;
    this.confinementService = null;
    this.assetService = null;
    this.projectLoader = null;

    // ---- Events (typed, not a generic bus) ----
    this.events = {
      configLoaded: new Event(), // Fired after scene-init.json is loaded and parsed
      assetsProgress: new Event(), // Fired each time an asset finishes loading
      assetsComplete: new Event(), // Fired when ALL assets have been loaded
      selectionChanged: new Event(), // Fired when the user selects or clears a model
      overridesChanged: new Event(), // Fired when iframe overrides are applied
    };

    // ---- Dev flags ----
    this.debugShowDepthPreview = false;
  }

  // -------------------------------------------------------------------
  //  Lifecycle
  // -------------------------------------------------------------------

  /**
   * Initialise the viewer: find canvas, set sizes, create services.
   * Does NOT load any project assets yet.
   */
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

    // 2. Create core services (dependency injection)
    //    TODO: import and instantiate real services later
    this.renderService = new RenderService(this);
    this.cameraService = new CameraService(this);
    this.selectionService = new SelectionService(this);
    this.confinementService = new ConfinementService(this);
    this.assetService = new AssetService(this);
    this.projectLoader = new ProjectLoader(this);

    this.renderService.setup();
    this.cameraService.setup();
    this.selectionService.setup();
    this.confinementService.setup();

    // Loaders (DRACO, KTX2) can be set up by AssetService
    this.assetService.setupLoaders();

    return this;
  }

  /**
   * Load a project by name.
   * Fetches config, applies any pending overrides, then delegates to ProjectLoader.
   */
  async loadProject(projectName) {
    this.project = projectName;

    // 1. Fetch scene-init.json
    const base = import.meta.env.BASE_URL || "/";
    const res = await fetch(`${base}projects/${projectName}/scene-init.json`);
    if (!res.ok) throw new Error(`Failed to load config for "${projectName}"`);
    this.config = await res.json();
    this.events.configLoaded.invoke(this.config);

    // 2. Apply colour overrides if they were received from iframe
    if (this.unitOverrides) {
      this._applyOverridesInternal(this.unitOverrides);
    }

    // 3. Load all assets
    await this.projectLoader.load(this.config);
    this.loadProgress.isLoading = false;
    this.events.assetsComplete.invoke();
  }

  /**
   * Public method to apply colour overrides (from iframe or manually).
   * Stores the raw overrides and forwards them to services that need them.
   */
  applyOverrides(overrides) {
    this.unitOverrides = overrides;
    this._applyOverridesInternal(overrides);
    this.events.overridesChanged.invoke(overrides);
  }

  // internal helper
  _applyOverridesInternal(overrides) {
    // TODO: pass overrides to ProjectLoader or AssetService
    // so they are injected into models during loading
  }

  /**
   * Select a named asset (programmatic or from raycasting).
   */
  selectAsset(assetName) {
    this.selectionService.select(assetName);
    this.events.selectionChanged.invoke(assetName);
  }

  /**
   * Clear the current selection.
   */
  clearSelection() {
    this.selectionService.clear();
    this.events.selectionChanged.invoke(null);
  }

  /**
   * Start the main render loop (on‑demand).
   */
  start() {
    this.renderService.start();
  }
}

// -------------------------------------------------------------------
//  Service stubs (replace with real classes as you migrate)
// -------------------------------------------------------------------

class RenderService {
  constructor(app) {
    this.app = app;
  }
  setup() {
    /* TODO: init WebGLRenderer, SparkRenderer, resize */
  }
  start() {
    /* TODO: start on‑demand render loop */
  }
}

class CameraService {
  constructor(app) {
    this.app = app;
  }
  setup() {
    /* TODO: create camera, OrbitControls, FOV handling */
  }
  focusOn(object) {
    /* TODO: animate camera to target */
  }
}

class SelectionService {
  constructor(app) {
    this.app = app;
  }
  setup() {
    /* TODO: hover/click raycasting, outline, tint */
  }
  select(assetName) {
    /* TODO: highlight model */
  }
  clear() {
    /* TODO: remove highlights */
  }
}

class ConfinementService {
  constructor(app) {
    this.app = app;
  }
  setup() {
    /* TODO: load BVH mesh, attach to controls */
  }
}

class AssetService {
  constructor(app) {
    this.app = app;
  }
  // loaders for splats, GLB, skybox will go here
}

class ProjectLoader {
  constructor(app) {
    this.app = app;
  }
  async load(config) {
    // TODO: iterate config.assets, use AssetService, report progress
  }
}

export default Application;
