// src/services/AssetService.js

import * as THREE from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SplatMesh, PackedSplats } from "@sparkjsdev/spark";
import { isInDB, getFromDB, saveToDb } from "../utils/indexedDB.js";
import { MeshBVH } from "three-mesh-bvh";

/* ------------------------------------------------------------------ */
//  Constants
/* ------------------------------------------------------------------ */
const LOG_SCALE_MIN = -12.0;
const LOG_SCALE_RANGE = 21.0;

/* ------------------------------------------------------------------ */
//  Helper functions
/* ------------------------------------------------------------------ */
const readFloat16 = (lo, hi) => {
  const uint16 = (hi << 8) | lo;
  const s = (uint16 >> 15) & 1;
  const e = (uint16 >> 10) & 0x1f;
  const m = uint16 & 0x3ff;
  if (e === 0) return 0;
  if (e === 31) return NaN;
  return (s ? -1 : 1) * (1 + m / 1024) * Math.pow(2, e - 15);
};

const decodeScale = (v) => {
  if (v === 0) return 0.0;
  const t = (v - 1) / 254.0;
  return Math.exp(LOG_SCALE_MIN + t * LOG_SCALE_RANGE);
};

const decodePackedSplat = (bytes, offset) => {
  const r = bytes[offset + 0] / 255;
  const g = bytes[offset + 1] / 255;
  const b = bytes[offset + 2] / 255;
  const a = bytes[offset + 3] / 255;

  const cx = readFloat16(bytes[offset + 4], bytes[offset + 5]);
  const cy = readFloat16(bytes[offset + 6], bytes[offset + 7]);
  const cz = readFloat16(bytes[offset + 8], bytes[offset + 9]);

  const u = (bytes[offset + 10] / 255) * 2 - 1;
  const v = (bytes[offset + 11] / 255) * 2 - 1;
  const theta = (bytes[offset + 15] / 255) * Math.PI;

  let z = 1 - Math.abs(u) - Math.abs(v);
  let qx = u,
    qy = v,
    qz = z;

  if (z < 0) {
    const ox = qx;
    qx = (1 - Math.abs(qy)) * Math.sign(ox);
    qy = (1 - Math.abs(ox)) * Math.sign(qy);
  }

  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(qx, qy, qz).normalize(), theta);

  const sx = decodeScale(bytes[offset + 12]);
  const sy = decodeScale(bytes[offset + 13]);
  const sz = decodeScale(bytes[offset + 14]);

  return {
    position: new THREE.Vector3(cx, cy, cz),
    scale: new THREE.Vector3(sx, sy, sz),
    quaternion: quat,
    alpha: a,
    color: new THREE.Color(r, g, b),
  };
};

const sanitizeKey = (fileName) => {
  return fileName.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "");
};

const ensureAppModels = (app) => {
  if (!app.models) app.models = {};
};

const transformFromConfig = (t) => {
  if (!t) return {};
  const out = {};
  if (t.position) out.position = new THREE.Vector3(...t.position);
  if (t.rotation) out.rotation = new THREE.Quaternion(...t.rotation);
  if (t.scale) out.scale = new THREE.Vector3(...t.scale);
  return out;
};

/* ------------------------------------------------------------------ */
//  AssetService class
/* ------------------------------------------------------------------ */
export class AssetService {
  constructor(app) {
    this.app = app;
  }

  /* --------------- Loader Setup --------------- */
  setupLoaders() {
    const app = this.app;
    const basePath = import.meta.env.BASE_URL || "/";

    app.dracoLoader = new DRACOLoader();
    app.dracoLoader.setDecoderPath(`${basePath}draco/`);
    app.dracoLoader.setDecoderConfig({ type: "wasm" });

    app.ktx2Loader = new KTX2Loader();
    app.ktx2Loader.setTranscoderPath(`${basePath}basis/`);
    app.ktx2Loader.detectSupport(app.renderer);

    app.gltfLoader = new GLTFLoader();
    app.gltfLoader.setDRACOLoader(app.dracoLoader);
    app.gltfLoader.setKTX2Loader(app.ktx2Loader);
  }

  /* --------------- Main Asset Pipeline --------------- */
  async handleAsset({ storeName, fileName, url, loader, fetcher, transform = {} }) {
    try {
      let data;
      const varName = sanitizeKey(fileName);

      const defaultTr = {
        position: new THREE.Vector3(0, 0, 0),
        rotation: new THREE.Quaternion(0, 0, 0, 1),
        scale: new THREE.Vector3(1, 1, 1),
      };

      const tr = {
        position: transform.position ? transform.position.clone() : defaultTr.position.clone(),
        rotation: transform.rotation ? transform.rotation.clone() : defaultTr.rotation.clone(),
        scale: transform.scale ? transform.scale.clone() : defaultTr.scale.clone(),
      };

      if (transform.assetName) tr.assetName = transform.assetName;
      if (transform.angle !== undefined) tr.angle = transform.angle;

      // Only check IndexedDB if we're using a server (caching is pointless without version headers)
      if (this.app.useServer) {
        const inDB = await isInDB(storeName, fileName, this.app);

        if (inDB) {
          data = await getFromDB(storeName, fileName);
          await loader(data, this.app, varName, tr);
          return data;
        }
      }

      // Fetch from network
      if (storeName === "splats" || storeName === "harmonics") {
        const fetcherResp = await fetcher(url, this.app, varName, tr);
        const { data: fetchedData, version } = fetcherResp;
        if (this.app.useServer) {
          await saveToDb(storeName, fileName, version, fetchedData);
        }
      } else {
        const fetcherResp = await fetcher(url);
        const { data: fetchedData, version } = fetcherResp;
        await loader(fetchedData, this.app, varName, tr);
        if (this.app.useServer) {
          await saveToDb(storeName, fileName, version, fetchedData);
        }
      }

      return data;
    } catch (err) {
      console.error(`Failed to handle asset "${fileName}"`, err);
      throw err;
    }
  }

  /* --------------- Progress Tracking --------------- */
  calculateTotalItems(config) {
    let total = 0;
    for (const asset of config.assets || []) {
      switch (asset.type) {
        case "skybox":
          total += 1;
          break;
        case "splats":
          total += 1 + (asset.harmonics ? 1 : 0);
          break;
        case "splats_rad": // ← new type
          total += 1;
          break;
        case "glb": // ← new type
          total += 1;
          break;
        case "glb_lod":
          total += 2;
          break;
        case "glb_camera_confinement":
          if (this.app.confinementEnabled) total += 1;
          break;
      }
    }
    return total;
  }

  /* --------------- High-level Asset Loaders --------------- */
  async loadSkybox(asset) {
    const transform = {
      assetName: asset.name,
      angle: asset.angle, // Pass angle from config
    };

    await this.handleAsset({
      storeName: asset.storeName || "images",
      fileName: asset.file,
      url: this.app.resolveFileUrl(asset.file),
      fetcher: this.imageFetcher.bind(this),
      loader: this.skyboxLoader.bind(this),
      transform,
    });
  }

  _applySkyboxGUI(texture, assetName) {
    const app = this.app;
    if (!app.isDev || !app.gui) return;

    if (!app._skyboxGuiFolder) {
      app._skyboxGuiFolder = app.gui.addFolder("Skybox");
      app._skyboxGuiFolder.close();
    }

    const folder = app._skyboxGuiFolder;

    // Clear previous controllers to avoid duplicates on reload
    folder.controllers.forEach((c) => c.destroy());
    folder.controllers = [];

    const params = {
      angle: THREE.MathUtils.radToDeg(texture.rotation),
    };

    folder
      .add(params, "angle")
      .name("Rotation °")
      .min(0)
      .max(360)
      .step(1)
      .listen() // ← Live update the displayed value
      .onChange((value) => {
        texture.rotation = THREE.MathUtils.degToRad(value);
        texture.needsUpdate = true;
        app.renderService.requestRender();
      });

    folder
      .add(
        {
          save: () =>
            app.saveTransform("skybox", {
              angle: params.angle,
            }),
        },
        "save",
      )
      .name("💾 Save Skybox");
  }

  async loadSplat(asset) {
    const transform = transformFromConfig(asset.transform);
    await this.handleAsset({
      storeName: "splats",
      fileName: asset.file,
      baseName: asset.baseName,
      url: this.app.resolveFileUrl(asset.file),
      transform,
      fetcher: this.packedSplatsFetcher.bind(this),
      loader: this.packedSplatsLoader.bind(this),
    });
  }

  async loadHarmonics(asset) {
    await this.handleAsset({
      storeName: "harmonics",
      fileName: `${asset.baseName}.extra`,
      baseName: asset.baseName,
      url: this.app.resolveFileUrl(`${asset.baseName}.extra`),
      fetcher: this.sphericalHarmonicsFetcher.bind(this),
      loader: this.sphericalHarmonicsLoader.bind(this),
    });
  }

  async loadLowPoly(asset) {
    const trans = transformFromConfig(asset.transform);
    await this.loadGLB(asset.lowPoly, trans, asset.name);
  }

  async loadHighPoly(asset) {
    const trans = transformFromConfig(asset.transform);
    await this.loadGLB(asset.highPoly, trans, asset.name);
    this.modelUnloader(asset.lowPoly);
  }
  async loadGLBModel(asset) {
    const trans = transformFromConfig(asset.transform);
    await this.loadGLB(asset.file, trans, asset.name);
  }

  /* --------------- Image Fetcher --------------- */
  async imageFetcher(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Image fetch failed");
    const data = await response.blob();
    const version = response.headers.get("X-File-Version");
    return { data, version };
  }

  /* --------------- Skybox Loader --------------- */
  skyboxLoader(data, app, varName, transform) {
    return new Promise((resolve, reject) => {
      let blob;
      if (data instanceof Blob) {
        blob = data;
      } else if (data instanceof ArrayBuffer) {
        blob = new Blob([data], { type: "image/jpeg" });
      } else if (data instanceof Uint8Array) {
        blob = new Blob([data.buffer], { type: "image/jpeg" });
      } else {
        reject(new Error("Unsupported data type for skybox loader"));
        return;
      }

      const objectURL = URL.createObjectURL(blob);
      const angleDeg = transform?.angle ?? 0;

      const img = new Image();
      img.onload = () => {
        const texture = new THREE.Texture(img);
        texture.mapping = THREE.EquirectangularReflectionMapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;

        app.scene.background = texture;
        app.scene.environment = texture;
        app._skyboxTexture = texture;
        app._skyboxSource = img;
        app._skyboxAngleDeg = angleDeg;

        // Apply initial rotation
        if (angleDeg !== 0) {
          this._rotateSkybox(angleDeg);
        }

        this._applySkyboxGUI(angleDeg);

        URL.revokeObjectURL(objectURL);
        resolve(texture);
      };

      img.src = objectURL;
    });
  }

  _rotateSkybox(angleDeg) {
    const app = this.app;
    const img = app._skyboxSource;

    if (!img) return;

    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    const shiftX = (angleDeg / 360) * img.width;
    ctx.drawImage(img, -shiftX, 0);
    ctx.drawImage(img, img.width - shiftX, 0);

    // Create a completely new texture
    const newTexture = new THREE.Texture(canvas);
    newTexture.mapping = THREE.EquirectangularReflectionMapping;
    newTexture.colorSpace = THREE.SRGBColorSpace;
    newTexture.needsUpdate = true;

    app.scene.background = newTexture;
    app.scene.environment = newTexture;
    app._skyboxTexture = newTexture;
    app._skyboxAngleDeg = angleDeg;
    app.renderService.requestRender();
  }

  _applySkyboxGUI(initialAngle) {
    const app = this.app;
    if (!app.isDev || !app.gui) return;

    if (!app._skyboxGuiFolder) {
      app._skyboxGuiFolder = app.gui.addFolder("Skybox");
      app._skyboxGuiFolder.close();
    }

    const folder = app._skyboxGuiFolder;

    // Remove existing controllers safely
    while (folder.controllers.length > 0) {
      folder.controllers[0].destroy();
    }

    if (!app._skyboxParams) {
      app._skyboxParams = { angle: initialAngle };
    }
    app._skyboxParams.angle = initialAngle;

    folder
      .add(app._skyboxParams, "angle")
      .name("Rotation °")
      .min(0)
      .max(360)
      .step(1)
      .onChange((value) => {
        this._rotateSkybox(value);
      });

    folder
      .add(
        {
          save: () => {
            const angle = app._skyboxParams.angle;
            const skyboxAsset = app.config?.assets?.find((a) => a.type === "skybox");
            if (skyboxAsset) {
              skyboxAsset.angle = angle;
            }
            app.saveTransform("skybox", { angle });
          },
        },
        "save",
      )
      .name("💾 Save Skybox");
  }

  /**
   * Load a pre-built LoD .rad file using Spark's paged streaming.
   * No manual fetch – Spark handles everything internally.
   */
  async loadSplatRAD(asset) {
    const app = this.app;
    const url = app.resolveFileUrl(asset.file);

    // Build transform with safe defaults
    const rawTransform = asset.transform || {};
    const position = rawTransform.position
      ? new THREE.Vector3(...rawTransform.position)
      : new THREE.Vector3(0, 0, 0);
    const rotation = rawTransform.rotation
      ? new THREE.Quaternion(...rawTransform.rotation)
      : new THREE.Quaternion(0, 0, 0, 1);
    const scale = rawTransform.scale ? new THREE.Vector3(...rawTransform.scale) : new THREE.Vector3(1, 1, 1);

    const baseVarName = asset.baseName || asset.name;

    // Create the splat mesh
    const splatMesh = new SplatMesh({
      url,
      paged: true,
    });

    // Wait for initialization
    await splatMesh.initialized;
    // console.log(`[${baseVarName}] SplatMesh initialized`);

    // Setup chunk monitoring
    let chunkCount = 0;
    let renderRequested = false;
    const requestRender = () => {
      if (!renderRequested && app.renderService) {
        renderRequested = true;
        app.renderService.markSplatDirty();
        app.renderService.requestRender();
        setTimeout(() => {
          renderRequested = false;
        }, 50);
      }
    };

    // Intercept PagedSplats
    if (splatMesh.paged) {
      const paged = splatMesh.paged;

      // Method 1: Intercept fetchDecodeChunk
      const originalFetchDecodeChunk = paged.fetchDecodeChunk.bind(paged);
      paged.fetchDecodeChunk = async function (chunk) {
        // console.log(`[${baseVarName}] 📥 Fetching chunk ${chunk}`);

        try {
          const result = await originalFetchDecodeChunk(chunk);
          chunkCount++;
          // console.log(`[${baseVarName}] ✅ Chunk ${chunk} loaded (${chunkCount} total)`);
          // console.log("radc arrived - status 200");
          requestRender();
          return result;
        } catch (error) {
          console.error(`[${baseVarName}] ❌ Failed to load chunk ${chunk}:`, error);
          throw error;
        }
      };

      // Method 2: Also monitor pager uploads for redundancy
      if (paged.pager) {
        const pager = paged.pager;
        const originalProcessFetched = pager.processFetched.bind(pager);
        pager.processFetched = function () {
          const result = originalProcessFetched();

          // if (this.readyUploads && this.readyUploads.length > 0) {
          //   console.log(`[${baseVarName}] 📦 ${this.readyUploads.length} chunks ready for upload`);
          // }

          return result;
        };
      }
    }

    // Apply transform
    splatMesh.position.copy(position);
    splatMesh.quaternion.copy(rotation);
    splatMesh.scale.copy(scale);

    // Store references
    const key = "splatMesh_" + baseVarName;
    app[key] = splatMesh;
    app.loadedAssets[baseVarName] = splatMesh;

    // Add to scene
    app.scene.add(splatMesh);

    // Dev GUI
    this._applySplatGUI(splatMesh, baseVarName);

    return splatMesh;
  }

  /* --------------- Packed Splats Fetcher --------------- */
  async packedSplatsFetcher(url, app, varName, transform) {
    const { spark, scene } = app;
    const baseVarName = varName.replace(/_psbin$/, "");
    const splatMeshName = "splatMesh_" + baseVarName;
    const packedSplats = new PackedSplats();

    app[splatMeshName] = new SplatMesh({ packedSplats });
    app[splatMeshName].userData.baseName = baseVarName;
    app[splatMeshName].position.copy(transform.position);
    app[splatMeshName].quaternion.copy(transform.rotation);
    app[splatMeshName].scale.copy(transform.scale);
    scene.add(app[splatMeshName]);

    app.loadedAssets[baseVarName] = app[splatMeshName];

    // Dev GUI folder for splats
    if (app.isDev && app.gui) {
      if (!app._splatsGuiFolder) {
        app._splatsGuiFolder = app.gui.addFolder("Splats");
        app._splatsGuiFolder.close();
      }

      const obj = app[splatMeshName];
      const folder = app._splatsGuiFolder.addFolder(baseVarName);

      folder.add(obj.position, "x").name("pos X").step(0.01);
      folder.add(obj.position, "y").name("pos Y").step(0.01);
      folder.add(obj.position, "z").name("pos Z").step(0.01);
      folder.add(obj.rotation, "x").name("rot X").step(0.01);
      folder.add(obj.rotation, "y").name("rot Y").step(0.01);
      folder.add(obj.rotation, "z").name("rot Z").step(0.01);
      folder.add(obj.scale, "x").name("scale X").step(0.01);
      folder.add(obj.scale, "y").name("scale Y").step(0.01);
      folder.add(obj.scale, "z").name("scale Z").step(0.01);

      folder
        .add(
          {
            save: () =>
              app.saveTransform(baseVarName, {
                position: obj.position.toArray(),
                rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
                scale: obj.scale.toArray(),
              }),
          },
          "save",
        )
        .name("💾 Save");

      folder.close();
    }

    const appendChunk = (bytes) => {
      const count = bytes.length / 16;
      for (let i = 0; i < count; i++) {
        const splat = decodePackedSplat(bytes, i * 16);
        packedSplats.pushSplat(splat.position, splat.scale, splat.quaternion, splat.alpha, splat.color);
      }
    };

    const response = await fetch(url);
    if (!response.ok) throw new Error("Failed to fetch splat stream");

    const version = response.headers.get("X-File-Version");
    const reader = response.body.getReader();
    let pending = new Uint8Array();
    let allBytes = new Uint8Array(0);

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const merged = new Uint8Array(pending.length + value.length);
      merged.set(pending);
      merged.set(value, pending.length);
      pending = merged;

      const splatCount = Math.floor(pending.length / 16);
      if (!splatCount) continue;

      const chunk = pending.slice(0, splatCount * 16);
      pending = pending.slice(splatCount * 16);

      appendChunk(chunk);

      app[splatMeshName].updateVersion();
      packedSplats.needsUpdate = true;
      app.renderService.markSplatDirty();
      app.renderService.requestRender();

      const combined = new Uint8Array(allBytes.length + chunk.length);
      combined.set(allBytes);
      combined.set(chunk, allBytes.length);
      allBytes = combined;
    }

    return { data: allBytes, version: version };
  }

  /* --------------- Packed Splats Loader (from cache) --------------- */
  packedSplatsLoader(data, app, varName, transform) {
    const { spark, scene } = app;
    const baseVarName = varName.replace(/_psbin$/, "");
    const splatMeshName = "splatMesh_" + baseVarName;
    const packedSplats = new PackedSplats();

    app[splatMeshName] = new SplatMesh({ packedSplats });
    app[splatMeshName].userData.baseName = baseVarName;
    app[splatMeshName].position.copy(transform.position);
    app[splatMeshName].quaternion.copy(transform.rotation);
    app[splatMeshName].scale.copy(transform.scale);
    scene.add(app[splatMeshName]);

    app.loadedAssets[baseVarName] = app[splatMeshName];

    // Dev GUI folder for splats (from cache)
    if (app.isDev && app.gui) {
      if (!app._splatsGuiFolder) {
        app._splatsGuiFolder = app.gui.addFolder("Splats");
        app._splatsGuiFolder.close();
      }

      const obj = app[splatMeshName];
      const folder = app._splatsGuiFolder.addFolder(baseVarName);

      folder.add(obj.position, "x").name("pos X").step(0.01);
      folder.add(obj.position, "y").name("pos Y").step(0.01);
      folder.add(obj.position, "z").name("pos Z").step(0.01);
      folder.add(obj.rotation, "x").name("rot X").step(0.01);
      folder.add(obj.rotation, "y").name("rot Y").step(0.01);
      folder.add(obj.rotation, "z").name("rot Z").step(0.01);
      folder.add(obj.scale, "x").name("scale X").step(0.01);
      folder.add(obj.scale, "y").name("scale Y").step(0.01);
      folder.add(obj.scale, "z").name("scale Z").step(0.01);

      folder
        .add(
          {
            save: () =>
              app.saveTransform(baseVarName, {
                position: obj.position.toArray(),
                rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
                scale: obj.scale.toArray(),
              }),
          },
          "save",
        )
        .name("💾 Save");

      folder.close();
    }

    const count = data.length / 16;
    for (let i = 0; i < count; i++) {
      const splat = decodePackedSplat(data, i * 16);
      packedSplats.pushSplat(splat.position, splat.scale, splat.quaternion, splat.alpha, splat.color);
    }

    app[splatMeshName].updateVersion();
    packedSplats.needsUpdate = true;
    app.renderService.markSplatDirty();
    app.renderService.requestRender();
  }

  /* --------------- Spherical Harmonics Fetcher --------------- */
  async sphericalHarmonicsFetcher(url, app, varName) {
    const { spark, scene } = app;
    const baseVarName = varName.replace(/_extra$/, "");
    const splatMeshName = "splatMesh_" + baseVarName;
    const packedSplats = app[splatMeshName].packedSplats;

    const response = await fetch(url);
    if (!response.ok) throw new Error("Failed to fetch .extra file");

    const version = response.headers.get("X-File-Version");
    const reader = response.body.getReader();
    let buffer = new Uint8Array();
    let headerParsed = false;

    let shOffsets = { sh1: 0, sh2: 0, sh3: 0 };
    let shLengths = { sh1: 0, sh2: 0, sh3: 0 };
    let applied = { sh1: false, sh2: false, sh3: false };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const combined = new Uint8Array(buffer.length + value.length);
      combined.set(buffer);
      combined.set(value, buffer.length);
      buffer = combined;

      if (!headerParsed && buffer.length >= 32) {
        const view = new DataView(buffer.buffer);
        const magic = view.getUint32(0, true);
        if (magic !== 0x45585452) throw new Error("Invalid EXTRA file");

        const version = view.getUint32(4, true);
        if (version !== 1) throw new Error("Unsupported EXTRA version");

        shOffsets.sh1 = view.getUint32(8, true);
        shLengths.sh1 = view.getUint32(12, true);
        shOffsets.sh2 = view.getUint32(16, true);
        shLengths.sh2 = view.getUint32(20, true);
        shOffsets.sh3 = view.getUint32(24, true);
        shLengths.sh3 = view.getUint32(28, true);

        headerParsed = true;
      }

      if (!headerParsed) continue;

      for (const key of ["sh1", "sh2", "sh3"]) {
        if (!applied[key] && buffer.length >= shOffsets[key] + shLengths[key] * 4) {
          this._applySHChunk(
            packedSplats,
            key,
            buffer,
            shOffsets[key],
            shLengths[key],
            app[splatMeshName],
            spark,
            scene,
            app,
          );
          applied[key] = true;
        }
        app.renderService.requestRender();
      }
    }

    return { data: buffer, version: version };
  }

  /* --------------- Spherical Harmonics Loader (from cache) --------------- */
  sphericalHarmonicsLoader(data, app, varName) {
    const { spark, scene } = app;
    const baseVarName = varName.replace(/_extra$/, "");
    const splatMeshName = "splatMesh_" + baseVarName;

    const packedSplats = app[splatMeshName].packedSplats;
    if (data.length < 32) throw new Error("Invalid EXTRA data");

    const view = new DataView(data.buffer);
    const magic = view.getUint32(0, true);
    if (magic !== 0x45585452) throw new Error("Invalid EXTRA file");

    const version = view.getUint32(4, true);
    if (version !== 1) throw new Error("Unsupported EXTRA version");

    const shOffsets = {
      sh1: view.getUint32(8, true),
      sh2: view.getUint32(16, true),
      sh3: view.getUint32(24, true),
    };
    const shLengths = {
      sh1: view.getUint32(12, true),
      sh2: view.getUint32(20, true),
      sh3: view.getUint32(28, true),
    };

    for (const key of ["sh1", "sh2", "sh3"]) {
      if (data.length >= shOffsets[key] + shLengths[key] * 4) {
        this._applySHChunk(
          packedSplats,
          key,
          data,
          shOffsets[key],
          shLengths[key],
          app[splatMeshName],
          spark,
          scene,
          app,
        );
      }
    }
  }

  _applySHChunk(packedSplats, shKey, buffer, offset, length, splatMesh, spark, scene, app) {
    const sh = new Uint32Array(buffer.buffer.slice(offset, offset + length * 4));
    packedSplats.extra ??= {};
    packedSplats.extra[shKey] = sh;

    splatMesh.updateGenerator();
    app.renderService.markSplatDirty();
    app.renderService.requestRender();
  }

  /* --------------- Mesh GLB Fetcher --------------- */
  async meshGlbFetcher(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch GLB: ${url}`);
    const arrayBuffer = await response.arrayBuffer();
    const version = response.headers.get("X-File-Version");
    return { data: arrayBuffer, version: version };
  }

  /* --------------- Mesh GLB Loader --------------- */
  // src/services/AssetService.js

  meshGlbLoader(data, app, varName = null, transform) {
    const { scene, gltfLoader } = app;
    ensureAppModels(app);

    return new Promise((resolve, reject) => {
      gltfLoader.parse(
        data,
        "",
        (gltf) => {
          const model = gltf.scene;
          const assetName = transform?.assetName || null;

          // Register model
          if (varName != null) {
            model.userData.fileName = varName;
            app.models[varName] = model;
          }

          // Apply transform
          model.position.copy(transform.position);
          model.quaternion.copy(transform.rotation);
          model.scale.copy(transform.scale);

          // Get configs
          const assetConfig = assetName ? app.config?.assets?.find((a) => a.name === assetName) : null;
          const rawOverride = assetName ? app.unitOverrides?.[assetName] : null;
          const iframeOverride = rawOverride?.stylingActive
            ? { ...rawOverride.stylingActive, clickable: rawOverride.clickable }
            : rawOverride;

          let invisible = assetConfig?.invisible === true;

          // If invisible, remove material and hide
          if (invisible) {
            model.traverse((child) => {
              if (child.isMesh) {
                child.material = new THREE.MeshBasicMaterial({ visible: false });
                child.visible = false;
              }
            });
          }

          scene.add(model);
          model.userData.selectableGroup = true;

          // Determine clickable (priority: iframe > scene-init.json > default true)
          const clickable =
            iframeOverride?.clickable !== undefined
              ? iframeOverride.clickable
              : assetConfig?.clickable !== false;

          // Apply per-child settings
          model.traverse((child) => {
            if (child.isMesh) {
              child.material = Array.isArray(child.material)
                ? child.material.map((m) => m.clone())
                : child.material.clone();
              child.userData.hoverable = clickable;
            }

            if (clickable) {
              child.layers.enable(2);
            } else {
              child.layers.disable(2);
            }
          });

          scene.add(model);
          model.userData.selectableGroup = true;

          // Apply metadata and styling
          if (assetName) {
            model.userData.assetName = assetName;

            const style = app.stylingConfigs?.[assetName];

            if (style) {
              if (style.color) {
                model.userData.stylingColor = new THREE.Color(style.color);
              }
              if (style.tintPercentage !== undefined) {
                model.userData.tintPercentage = style.tintPercentage;
              }
              if (style.outlineThickness !== undefined) {
                model.userData.outlineThickness = style.outlineThickness;
              }
              if (style.clickable !== undefined) {
                model.userData.clickable = style.clickable;
              }
            }

            // Fallback clickable from asset config
            if (model.userData.clickable === undefined) {
              model.userData.clickable = assetConfig?.clickable !== false;
            }

            // Apply clickable to children
            model.traverse((child) => {
              if (child.isMesh) {
                child.userData.hoverable = model.userData.clickable;
                if (model.userData.clickable) {
                  child.layers.enable(2);
                } else {
                  child.layers.disable(2);
                }
              }
            });

            this._applyModelGUI(model, assetName);
            app.loadedAssets[assetName] = model;
          }

          app.renderService.requestRender();
          resolve(model);
        },
        (err) => reject(err),
      );
    });
  }

  /**
   * Apply tint/outline colors with priority: iframe > scene-init.json > defaults
   */
  _applyModelStyling(model, assetConfig, iframeOverride) {
    const stylingConfig = iframeOverride || assetConfig?.stylingActive;
    if (stylingConfig?.color) {
      model.userData.stylingColor = new THREE.Color(stylingConfig.color);
    }
    if (stylingConfig?.tintPercentage !== undefined) {
      model.userData.tintPercentage = stylingConfig.tintPercentage;
    }
    if (stylingConfig?.outlineThickness !== undefined) {
      model.userData.outlineThickness = stylingConfig.outlineThickness;
    }
  }

  /**
   * Add dev GUI folder for model transforms
   */
  _applyModelGUI(model, assetName) {
    const app = this.app;
    if (!app.isDev || !app.gui) return;

    if (!app._modelsGuiFolder) {
      app._modelsGuiFolder = app.gui.addFolder("Models");
      app._modelsGuiFolder.close();
    }

    const folder = app._modelsGuiFolder.addFolder(assetName);

    folder.add(model.position, "x").name("pos X").step(0.01);
    folder.add(model.position, "y").name("pos Y").step(0.01);
    folder.add(model.position, "z").name("pos Z").step(0.01);
    folder.add(model.rotation, "x").name("rot X").step(0.01);
    folder.add(model.rotation, "y").name("rot Y").step(0.01);
    folder.add(model.rotation, "z").name("rot Z").step(0.01);
    folder.add(model.scale, "x").name("scale X").step(0.01);
    folder.add(model.scale, "y").name("scale Y").step(0.01);
    folder.add(model.scale, "z").name("scale Z").step(0.01);

    folder.close();
  }

  _applySplatGUI(splatMesh, baseVarName) {
    const app = this.app;
    if (!app.isDev || !app.gui) return;

    if (!app._splatsGuiFolder) {
      app._splatsGuiFolder = app.gui.addFolder("Splats");
      app._splatsGuiFolder.close();
    }

    const folder = app._splatsGuiFolder.addFolder(baseVarName);

    folder.add(splatMesh.position, "x").name("pos X").step(0.01);
    folder.add(splatMesh.position, "y").name("pos Y").step(0.01);
    folder.add(splatMesh.position, "z").name("pos Z").step(0.01);
    folder.add(splatMesh.rotation, "x").name("rot X").step(0.01);
    folder.add(splatMesh.rotation, "y").name("rot Y").step(0.01);
    folder.add(splatMesh.rotation, "z").name("rot Z").step(0.01);
    folder.add(splatMesh.scale, "x").name("scale X").step(0.01);
    folder.add(splatMesh.scale, "y").name("scale Y").step(0.01);
    folder.add(splatMesh.scale, "z").name("scale Z").step(0.01);

    folder.close();
  }

  _applySkyboxGUI(initialAngle) {
    const app = this.app;
    if (!app.isDev || !app.gui) return;

    if (!app._skyboxGuiFolder) {
      app._skyboxGuiFolder = app.gui.addFolder("Skybox");
      app._skyboxGuiFolder.close();
    }

    const folder = app._skyboxGuiFolder;

    while (folder.controllers.length > 0) {
      folder.controllers[0].destroy();
    }

    if (!app._skyboxParams) {
      app._skyboxParams = { angle: initialAngle };
    }
    app._skyboxParams.angle = initialAngle;

    folder
      .add(app._skyboxParams, "angle")
      .name("Rotation °")
      .min(0)
      .max(360)
      .step(1)
      .onChange((value) => {
        this._rotateSkybox(value);
      });

    folder.close();
  }

  /* --------------- camera confinement loader --------------- */
  async loadCameraConfinement(asset) {
    const app = this.app;
    const storeName = "models";
    const fileName = asset.file;
    const url = app.resolveFileUrl(asset.file);

    // Parse transform from config
    const transform = {
      position: asset.transform?.position
        ? new THREE.Vector3(...asset.transform.position)
        : new THREE.Vector3(0, 0, 0),
      rotation: asset.transform?.rotation
        ? new THREE.Quaternion(...asset.transform.rotation)
        : new THREE.Quaternion(0, 0, 0, 1),
      scale: asset.transform?.scale
        ? new THREE.Vector3(...asset.transform.scale)
        : new THREE.Vector3(1, 1, 1),
    };

    let arrayBuffer;
    if (app.useServer) {
      const inDB = await isInDB(storeName, fileName, app);
      if (inDB) {
        // console.log("🔒 Loading confinement from cache");
        arrayBuffer = await getFromDB(storeName, fileName);
      }
    }

    if (!arrayBuffer) {
      // console.log("🔒 Fetching confinement from server");
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to fetch confinement mesh: ${response.status}`);
      arrayBuffer = await response.arrayBuffer();

      if (app.useServer) {
        const version = response.headers.get("X-File-Version");
        if (version) {
          await saveToDb(storeName, fileName, version, arrayBuffer);
        }
      }
    }

    return new Promise((resolve, reject) => {
      app.gltfLoader.parse(
        arrayBuffer,
        "",
        (gltf) => {
          let mesh = gltf.scene.children[0];
          if (mesh.isGroup) {
            mesh.traverse((child) => {
              if (child.isMesh && !app.confinementService.mesh) {
                app.confinementService.mesh = child;
              }
            });
          } else if (mesh.isMesh) {
            app.confinementService.mesh = mesh;
          }

          const confinementMesh = app.confinementService.mesh;
          if (!confinementMesh) {
            console.warn("No mesh found in confinement GLB");
            resolve(null);
            return;
          }

          // Apply transform to the parent scene (not just the mesh)
          gltf.scene.position.copy(transform.position);
          gltf.scene.quaternion.copy(transform.rotation);
          gltf.scene.scale.copy(transform.scale);

          if (!confinementMesh.geometry.attributes.normal) {
            confinementMesh.geometry.computeVertexNormals();
          }

          confinementMesh.material = new THREE.MeshStandardMaterial({
            color: 0x0000ff,
            wireframe: true,
            transparent: true,
            opacity: 0.3,
            side: THREE.DoubleSide,
            flatShading: false,
          });
          confinementMesh.visible = false;
          app.scene.add(gltf.scene);
          app.confinementMesh = confinementMesh;

          const geom = confinementMesh.geometry;
          if (!geom.index) geom.toIndexed();
          geom.computeBoundingBox();

          app.confinementService.bvh = new MeshBVH(geom);
          confinementMesh.geometry.boundsTree = app.confinementService.bvh;

          // console.log("🔒 Confinement mesh loaded with transform:", transform);
          resolve(confinementMesh);
        },
        (error) => {
          console.error("🔒 Failed to parse confinement mesh:", error);
          reject(error);
        },
      );
    });
  }

  /* --------------- Model Unloader --------------- */
  modelUnloader(fileName) {
    const app = this.app;
    if (!app.models) return;

    const modelKey = sanitizeKey(fileName);
    const model = app.models[modelKey];

    if (!model) return;

    app.scene.remove(model);
    app.renderService.requestRender();

    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((mat) => mat.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });

    delete app.models[modelKey];
  }

  /* --------------- Internal GLB loader --------------- */
  async loadGLB(fileName, transform, name) {
    if (name) transform.assetName = name;
    await this.handleAsset({
      storeName: "models",
      fileName,
      transform,
      url: this.app.resolveFileUrl(fileName),
      fetcher: this.meshGlbFetcher.bind(this),
      loader: this.meshGlbLoader.bind(this),
    });
  }
}
