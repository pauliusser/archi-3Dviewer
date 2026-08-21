// src/services/SparkRenderService.js

import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";

export class SparkRenderService {
  constructor(app) {
    this.app = app;
    this.spark = null;
    this._needsUpdate = false;
  }

  setup() {
    const app = this.app;

    this.spark = new SparkRenderer({
      renderer: app.renderer,
      lodSplatScale: 1.0,
    });

    app.spark = this.spark;
    app.scene.add(this.spark);
    if (app.camera) {
      app.camera.add(this.spark);
    }
  }

  registerSplatMesh(splatMesh, name) {
    // Reserved for future use. No hooks needed now.
  }

  /**
   * Called after each render to check if Spark still has pending work.
   */
  needsRender() {
    // If WebGL context is lost, do NOT request any more renders.
    // The page will reload when the context is restored.
    if (this.app.renderService?._contextLost) {
      return false;
    }

    if (!this.spark) return false;

    if (this._needsUpdate) {
      this._needsUpdate = false;
      return true;
    }

    const spark = this.spark;

    if (spark.sorting || spark.sortDirty) {
      return true;
    }

    if (spark.lodDirty || spark.lodUpdates?.length > 0) {
      return true;
    }

    if (spark.pager) {
      if (
        spark.pager.fetchers?.length > 0 ||
        spark.pager.fetched?.length > 0 ||
        spark.pager.newUploads?.length > 0
      ) {
        return true;
      }
    }

    return false;
  }

  markDirty() {
    this._needsUpdate = true;
  }

  dispose() {
    this.spark = null;
  }
}
