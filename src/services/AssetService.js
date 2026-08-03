import * as THREE from "three";
import { SplatMesh, PackedSplats } from "@sparkjsdev/spark";
import { isInDB, getFromDB, saveToDb } from "../utils/indexedDB.js";
import { requestRender } from "../renderScheduler.js"; // later use app.renderService

export class AssetService {
  constructor(app) {
    this.app = app;
  }

  async handleAsset({ storeName, fileName, url, loader, fetcher, transform = {} }) {
    // identical to old handleAsset, but using this.app
    // ... (copy from assetHandlers.js, adapt app references)
  }

  // Specific fetchers and loaders for splats, GLB, etc. can be methods
  // e.g., packSplatsFetcher, meshGlbLoader, etc.
}
