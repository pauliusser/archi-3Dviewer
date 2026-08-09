// src/services/IframeMessagingService.js

export class IframeMessagingService {
  constructor(app) {
    this.app = app;
    this.allowedOriginsCache = null;
    this._messageHandler = null;
  }

  /**
   * Fetch the allowed origins from app-init.json (once).
   */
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

  /**
   * Wait for the parent to send { project, colors, units }.
   * Resolves with { project, overrides } or null if not embedded / timeout.
   */
  async waitForIframeConfig() {
    const app = this.app;

    // Not embedded - skip
    if (window.top === window.self) {
      console.log("🔗 Not embedded in iframe, skipping iframe config");
      return null;
    }

    // Load allowed origins for all projects
    const allProjectsConfig = await this._loadAllowedOrigins();

    // Notify parent we're ready
    window.parent.postMessage({ type: "archi-ready" }, "*");
    console.log("🔗 Sent archi-ready to parent");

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
          console.warn(`Project "${project}" not found in app-init.json`);
          return;
        }
        const allowed = projectConfig.allowedParentOrigins;
        if (!allowed || (allowed !== "*" && !allowed.includes(event.origin))) {
          console.warn(`Origin "${event.origin}" not allowed for project "${project}"`);
          return;
        }

        clearTimeout(timeout);
        window.removeEventListener("message", this._messageHandler);

        // Build colour overrides
        const overrides = {};
        for (const [name, status] of Object.entries(units)) {
          const hex = colors[status];
          if (hex) {
            overrides[name] = { tint: hex, outline: hex };
          }
        }

        console.log("✅ Iframe config accepted from", event.origin);
        resolve({ project, overrides });
      };

      window.addEventListener("message", this._messageHandler);
    });
  }

  /**
   * Send the currently selected asset name back to the parent.
   */
  sendSelectionUpdate(assetName) {
    if (window.top === window.self) return;

    // Find the allowed origins for the current project (from cache)
    const projectConfig = this.allowedOriginsCache?.[this.app.project];
    const allowed = projectConfig?.allowedParentOrigins;

    if (!allowed || allowed === "*") {
      // If wildcard, try sending to all possible origins the parent might be on
      // This is less secure but matches the original behavior
      window.parent.postMessage({ type: "archi-selection", assetName }, "*");
      return;
    }

    allowed.forEach((origin) => {
      try {
        window.parent.postMessage({ type: "archi-selection", assetName }, origin);
      } catch (e) {
        // Silently ignore mismatched origins
      }
    });
  }

  /**
   * Set up listener for selection changes and forward to parent.
   */
  setupSelectionForwarding() {
    this.app.events.selectionChanged.subscribe((assetName) => {
      this.sendSelectionUpdate(assetName);
    });
  }
}
