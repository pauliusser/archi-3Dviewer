// src/services/ProjectLoader.js

export class ProjectLoader {
  constructor(app) {
    this.app = app;
  }

  async load(config) {
    const assets = config.assets || [];

    // Calculate total items for progress tracking
    const total = this.app.assetService.calculateTotalItems(config);
    this.app.loadProgress.itemsTotal = total;
    this.app.loadProgress.itemsLoaded = 0;

    // Phase 1: Load skybox, splats, and low-poly GLBs
    const lowPolyPromises = [];
    const glbLodAssets = [];

    for (const asset of assets) {
      switch (asset.type) {
        case "skybox":
          await this.app.assetService.loadSkybox(asset);
          this._markProgress();
          break;

        case "splats":
          await this.app.assetService.loadSplat(asset);
          this._markProgress();
          if (asset.harmonics) {
            await this.app.assetService.loadHarmonics(asset);
            this._markProgress();
          }
          break;

        case "glb_lod":
          lowPolyPromises.push(this.app.assetService.loadLowPoly(asset));
          glbLodAssets.push(asset);
          break;
      }
    }

    // Wait for all low-poly models
    await Promise.all(lowPolyPromises);
    lowPolyPromises.forEach(() => this._markProgress());

    // Phase 2: Load high-poly and unload low-poly
    const highPolyPromises = glbLodAssets.map((asset) => this.app.assetService.loadHighPoly(asset));
    await Promise.all(highPolyPromises);
    highPolyPromises.forEach(() => this._markProgress());

    this.app.loadProgress.isLoading = false;
    this.app.events.assetsComplete.invoke();
  }

  _markProgress() {
    this.app.loadProgress.itemsLoaded++;
    if (this.app.progressService) {
      this.app.progressService.update();
    }
  }
}
