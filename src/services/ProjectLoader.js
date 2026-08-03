export class ProjectLoader {
  constructor(app) {
    this.app = app;
  }

  async load(config) {
    const assets = config.assets || [];
    // Pre-count total items
    const total = assets.reduce((sum, a) => {
      switch (a.type) {
        case "skybox":
          return sum + 1;
        case "splats":
          return sum + 1 + (a.harmonics ? 1 : 0);
        case "glb_lod":
          return sum + 2; // low + high
        default:
          return sum;
      }
    }, 0);
    this.app.loadProgress.itemsTotal = total;
    this.app.loadProgress.itemsLoaded = 0;

    // Phase 1: skybox, splats, low-poly GLBs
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

    // Wait for all low-poly
    await Promise.all(lowPolyPromises);
    lowPolyPromises.forEach(() => this._markProgress());

    // Phase 2: high-poly GLBs
    const highPolyPromises = glbLodAssets.map((asset) => this.app.assetService.loadHighPoly(asset));
    await Promise.all(highPolyPromises);
    highPolyPromises.forEach(() => this._markProgress());

    this.app.loadProgress.isLoading = false;
  }

  _markProgress() {
    this.app.loadProgress.itemsLoaded++;
    this.app.events.assetsProgress.invoke(this.app.loadProgress);
  }
}
