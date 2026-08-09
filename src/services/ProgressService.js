// src/services/ProgressService.js

export class ProgressService {
  constructor(app) {
    this.app = app;
    this.blurAmount = 0;
  }

  setup() {
    const bar = document.getElementById("load-bar-progress");
    const screen = document.getElementById("load-wrapper");
    this.app.loadProgress.progressBar = bar;
    this.app.loadProgress.loadScreen = screen;

    // DON'T call update() here - wait for first asset to load
    // Just show the screen initially
    if (screen) {
      screen.style.display = "flex";
      screen.style.opacity = "1";
    }
    if (bar) {
      bar.style.width = "0%";
    }
  }

  update() {
    const { itemsTotal, itemsLoaded, progressBar, loadScreen } = this.app.loadProgress;

    if (!loadScreen || !progressBar) return;

    loadScreen.style.display = "flex";
    loadScreen.style.opacity = "1";

    const pct = itemsTotal > 0 ? Math.min(itemsLoaded / itemsTotal, 1) * 100 : 0;
    progressBar.style.width = `${pct}%`;

    const stillLoading = itemsLoaded < itemsTotal || itemsTotal === 0;
    this.app.loadProgress.isLoading = stillLoading;

    // Only calculate blur if we have items to load

    if (itemsTotal > 0) {
      const blur = (this.blurAmount / itemsTotal) * (itemsTotal - itemsLoaded) - this.blurAmount / itemsTotal;
      loadScreen.style.backdropFilter = `blur(${blur}px)`;
      loadScreen.style.webkitBackdropFilter = `blur(${blur}px)`;
    }

    if (!stillLoading && itemsTotal > 0) {
      // All items loaded - hide after delay
      setTimeout(() => (loadScreen.style.opacity = "0"), 500);
      setTimeout(() => {
        loadScreen.style.display = "none";
        // Reset for next project load
        this.app.loadProgress.itemsLoaded = 0;
        this.app.loadProgress.itemsTotal = 0;
      }, 1500);
    }
  }
}
