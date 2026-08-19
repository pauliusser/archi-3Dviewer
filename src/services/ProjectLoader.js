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
    const singleGlbAssets = []; // ← new
    let confinementAsset = null;

    // console.log(
    //   "📦 Processing assets:",
    //   assets.map((a) => `${a.type} (${a.name || a.file})`),
    // );

    for (const asset of assets) {
      switch (asset.type) {
        case "skybox":
          skyboxes.push(asset);
          break;

        case "splats":
        case "splats_rad":
          splatAssets.push(asset);
          break;

        case "glb":
          singleGlbAssets.push(asset);
          break;

        case "glb_lod":
          glbLodAssets.push(asset);
          break;

        case "glb_camera_confinement":
          if (this.app.confinementEnabled) {
            // console.log("🔒 Found confinement asset:", asset.name);
            confinementAsset = asset;
          } else {
            // console.log("🔒 Confinement disabled, skipping:", asset.name);
          }
          break;
      }
    }

    // Now declare and build streams
    const streams = [];

    // Stream 1: Skyboxes
    if (skyboxes.length > 0) {
      streams.push(
        Promise.all(
          skyboxes.map((asset) =>
            this.app.assetService.loadSkybox(asset).then(() => this._markProgress("skybox")),
          ),
        ),
      );
    }

    // Stream 2: Confinement mesh
    if (confinementAsset) {
      streams.push(
        this.app.assetService
          .loadCameraConfinement(confinementAsset)
          .then(() => {
            // console.log("🔒 Confinement asset loaded and BVH ready");
            this._markProgress("confinement");
          })
          .catch((err) => {
            console.warn("🔒 Confinement mesh not available:", err.message);
            this._markProgress("confinement-failed");
          }),
      );
    }

    // Stream 3: Single GLB models
    if (singleGlbAssets.length > 0) {
      streams.push(
        Promise.all(
          singleGlbAssets.map((asset) =>
            this.app.assetService.loadGLBModel(asset).then(() => this._markProgress("glb-" + asset.name)),
          ),
        ),
      );
    }

    // Stream 4: GLB LOD models
    if (glbLodAssets.length > 0) {
      streams.push(this._loadGlbLodAssets(glbLodAssets));
    }

    // Stream 5: Splats + harmonics
    if (splatAssets.length > 0) {
      streams.push(this._loadSplatAssets(splatAssets));
    }

    await Promise.all(streams);

    console.log("✅ All assets loaded");
    this.app.renderService.requestRender();
    this.app.loadProgress.isLoading = false;
    this.app.events.assetsComplete.invoke();
  }

  async _loadGlbLodAssets(assets) {
    const lowPolyPromises = assets.map((asset) =>
      this.app.assetService.loadLowPoly(asset).then(() => {
        this._markProgress("low-" + asset.name);
        return this.app.assetService.loadHighPoly(asset).then(() => this._markProgress("high-" + asset.name));
      }),
    );

    await Promise.all(lowPolyPromises);
  }

  async _loadSplatAssets(assets) {
    const splatPromises = assets.map(async (asset) => {
      if (asset.type === "splats_rad") {
        await this.app.assetService.loadSplatRAD(asset);
        this._markProgress("rad-" + asset.name);
      } else {
        await this.app.assetService.loadSplat(asset);
        this._markProgress("splat-" + asset.name);
        if (asset.harmonics) {
          await this.app.assetService.loadHarmonics(asset);
          this._markProgress("harm-" + asset.baseName);
        }
      }
    });

    await Promise.all(splatPromises);
  }

  _markProgress(source = "?") {
    this.app.loadProgress.itemsLoaded++;
    // console.log(`📈 ${this.app.loadProgress.itemsLoaded}/${this.app.loadProgress.itemsTotal} from ${source}`);
    if (this.app.progressService) {
      this.app.progressService.update();
    }
  }
}
