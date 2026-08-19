// src/services/IframeMessagingService.js

export class IframeMessagingService {
  constructor(app) {
    this.app = app;
    this.allowedOriginsCache = null;
    this._messageHandler = null;
  }

  async _loadAllowedOrigins() {
    if (this.allowedOriginsCache) return this.allowedOriginsCache;
    try {
      const base = import.meta.env.BASE_URL || "/";
      const res = await fetch(`${base}app-init.json`);
      this.allowedOriginsCache = await res.json();
      return this.allowedOriginsCache;
    } catch (err) {
      console.error("Failed to load app-init.json – no iframe access will be allowed");
      return {};
    }
  }

  async waitForIframeConfig() {
    const app = this.app;

    if (window.top === window.self) {
      // console.log("🔗 Not embedded in iframe, skipping iframe config");
      return null;
    }

    const allProjectsConfig = await this._loadAllowedOrigins();

    window.parent.postMessage({ type: "archi-ready" }, "*");
    // console.log("🔗 Sent archi-ready to parent");

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        window.removeEventListener("message", this._messageHandler);
        console.warn("⏰ No iframe config received within 5s");
        resolve(null);
      }, 5000);

      this._messageHandler = async (event) => {
        const { project, colors, units } = event.data || {};
        if (!project || !colors || !units) return;

        // ---- Validate origin ----
        const projectConfig = allProjectsConfig[project];
        if (!projectConfig) {
          console.warn(`⚠️ Project "${project}" not found in app-init.json`);
          console.warn("⚠️ Please contact the administrator to add this project to the allowed list.");
          return;
        }

        const allowed = projectConfig.allowedParentOrigins;
        if (!allowed || (allowed !== "*" && !allowed.includes(event.origin))) {
          console.warn(`⚠️ Origin "${event.origin}" is not allowed for project "${project}"`);
          console.warn("⚠️ Please contact the administrator to add this origin to the allowed list.");
          // console.warn(`⚠️ Allowed origins:`, allowed === "*" ? "All origins" : allowed);
          return;
        }

        clearTimeout(timeout);
        window.removeEventListener("message", this._messageHandler);

        // Build colour overrides
        const overrides = {};
        for (const [name, unitData] of Object.entries(units)) {
          const status = unitData.status || unitData;
          const hex = colors[status];
          if (hex) {
            overrides[name] = {
              stylingActive: {
                color: hex,
              },
              clickable: unitData.clickable !== undefined ? unitData.clickable : true,
            };
          }
        }

        // console.log("✅ Iframe config accepted from", event.origin);
        // console.log("📦 Overrides built:", JSON.stringify(overrides, null, 2));
        resolve({ project, overrides });
      };

      window.addEventListener("message", this._messageHandler);
    });
  }

  /**
   * Send the currently selected asset name back to the parent.
   */
  sendSelectionUpdate(assetName) {
    this._postMessage("archi-selection", { assetName });
  }

  /**
   * Send hover state change to parent.
   */
  sendHoverUpdate(assetName) {
    this._postMessage("archi-hover", { assetName });
  }

  _postMessage(type, data) {
    if (window.top === window.self) return;

    const projectConfig = this.allowedOriginsCache?.[this.app.project];
    const allowed = projectConfig?.allowedParentOrigins;

    if (!allowed || allowed === "*") {
      window.parent.postMessage({ type, ...data }, "*");
      return;
    }

    allowed.forEach((origin) => {
      try {
        window.parent.postMessage({ type, ...data }, origin);
      } catch (e) {
        // Silently ignore mismatched origins
      }
    });
  }

  /**
   * Set up listeners for selection and hover changes.
   */
  setupEventForwarding() {
    this.app.events.selectionChanged.subscribe((assetName) => {
      this.sendSelectionUpdate(assetName);
    });

    // Listen for hover changes
    this.app.events.hoverChanged =
      this.app.events.hoverChanged || new this.app.events.selectionChanged.constructor();
    this.app.events.hoverChanged.subscribe((assetName) => {
      this.sendHoverUpdate(assetName);
    });
  }

  setupRenderRequestListener() {
    window.addEventListener("message", (event) => {
      const data = event.data || {};

      // Check if this is a render request
      if (data.render === "request-frame") {
        console.log("🎨 Render requested by parent (dedicated listener)");
        if (this.app.renderService) {
          this.app.renderService.requestRender();
        } else {
          console.warn("⚠️ renderService not available");
        }
        return;
      }

      // You can add other message types here too
    });

    console.log("🔗 Render request listener active");
  }
}
