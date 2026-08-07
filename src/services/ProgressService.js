// src/services/ProgressService.js

export class ProgressService {
  constructor(app) {
    this.app = app;
    this.blurAmount = 6;
  }

  setup() {
    const bar = document.getElementById("load-bar-progress");
    const screen = document.getElementById("load-wrapper");
    this.app.loadProgress.progressBar = bar;
    this.app.loadProgress.loadScreen = screen;
  }

  update() {
    const { itemsTotal, itemsLoaded, progressBar, loadScreen } = this.app.loadProgress;

    if (!loadScreen || !progressBar) return;

    loadScreen.style.display = "flex";

    const pct = itemsTotal > 0 ? Math.min(itemsLoaded / itemsTotal, 1) * 100 : 0;
    progressBar.style.width = `${pct}%`;

    this.app.loadProgress.isLoading = itemsLoaded < itemsTotal;

    const blur = (this.blurAmount / itemsTotal) * (itemsTotal - itemsLoaded) - this.blurAmount / itemsTotal;
    loadScreen.style.backdropFilter = `blur(${blur}px)`;
    loadScreen.style.webkitBackdropFilter = `blur(${blur}px)`;

    if (!this.app.loadProgress.isLoading) {
      this.app.loadProgress.itemsLoaded = 0;
      this.app.loadProgress.itemsTotal = 0;
      setTimeout(() => (loadScreen.style.opacity = "0"), 500);
      setTimeout(() => (loadScreen.style.display = "none"), 1500);
    }
  }
}
