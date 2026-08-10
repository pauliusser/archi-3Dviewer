// src/services/ProjectLoader.js

export class ProjectLoader {
  constructor(app) {
    this.app = app;
  }

  async load(config) {
    const assets = config.assets || [];

    const total = this.app.assetService.calculateTotalItems(config);
    this.app.loadProgress.itemsTotal = total;
    this.app.loadProgress.itemsLoaded = 0;

    const skyboxes = [];
    const glbLodAssets = [];
    const splatAssets = [];
    let confinementAsset = null;

    console.log(
      "📦 Processing assets:",
      assets.map((a) => `${a.type} (${a.name || a.file})`),
    );

    for (const asset of assets) {
      switch (asset.type) {
        case "skybox":
          skyboxes.push(asset);
          break;
        case "splats":
          splatAssets.push(asset);
          break;
        case "glb_lod":
          glbLodAssets.push(asset);
          break;
        case "glb_camera_confinement":
          // console.log("🔒 Found confinement asset:", asset.name);
          confinementAsset = asset;
          break;
        default:
          console.warn("⚠ Unknown asset type:", asset.type);
      }
    }

    const streams = [];

    // Stream 1: Skyboxes
    if (skyboxes.length > 0) {
      streams.push(
        Promise.all(
          skyboxes.map((asset) => this.app.assetService.loadSkybox(asset).then(() => this._markProgress())),
        ),
      );
    }

    // Stream 2: Confinement mesh (load early)
    if (confinementAsset) {
      streams.push(
        this.app.assetService
          .loadCameraConfinement(confinementAsset)
          .then(() => {
            console.log("🔒 Confinement asset loaded");
            this._markProgress();
          })
          .catch((err) => {
            console.warn("🔒 Confinement mesh not available:", err.message);
            this._markProgress(); // Still mark progress even if it fails
          }),
      );
    }

    // Stream 3: GLB LOD models
    if (glbLodAssets.length > 0) {
      streams.push(this._loadGlbLodAssets(glbLodAssets));
    }

    // Stream 4: Splats + harmonics
    if (splatAssets.length > 0) {
      streams.push(this._loadSplatAssets(splatAssets));
    }

    await Promise.all(streams);

    console.log("✅ All assets loaded");
    this.app.loadProgress.isLoading = false;
    this.app.events.assetsComplete.invoke();
  }

  async _loadGlbLodAssets(assets) {
    const lowPolyPromises = assets.map((asset) =>
      this.app.assetService.loadLowPoly(asset).then(() => {
        this._markProgress();
        return this.app.assetService.loadHighPoly(asset).then(() => this._markProgress());
      }),
    );

    await Promise.all(lowPolyPromises);
  }

  async _loadSplatAssets(assets) {
    const splatPromises = assets.map(async (asset) => {
      await this.app.assetService.loadSplat(asset);
      this._markProgress();
      this.app.renderService.requestRender(); // ← Force render after splat

      if (asset.harmonics) {
        await this.app.assetService.loadHarmonics(asset);
        this._markProgress();
        this.app.renderService.requestRender(); // ← Force render after harmonics
      }
    });

    await Promise.all(splatPromises);
  }

  _markProgress() {
    this.app.loadProgress.itemsLoaded++;
    // console.log(`📈 Progress: ${this.app.loadProgress.itemsLoaded}/${this.app.loadProgress.itemsTotal}`);
    if (this.app.progressService) {
      this.app.progressService.update();
    }
  }
}
