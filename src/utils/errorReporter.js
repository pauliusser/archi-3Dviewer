// src/utils/errorReporter.js

let context = {
  project: null,
  serverUrl: null,
  reportUrl: null,
  isDev: import.meta.env.DEV,
  isIframe: window.top !== window.self,
  url: window.location.href,
};

export function initErrorReporter({ reportUrl } = {}) {
  context.reportUrl = reportUrl;

  window.addEventListener("error", (event) => {
    // Ignore benign browser ResizeObserver loop warnings
    if (event.message?.includes("ResizeObserver loop")) {
      return;
    }

    sendErrorReport({
      type: "runtime",
      message: event.message,
      filename: event.filename,
      line: event.lineno,
      col: event.colno,
      stack: event.error?.stack,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    sendErrorReport({
      type: "unhandledrejection",
      message: event.reason?.message || String(event.reason),
      stack: event.reason?.stack,
    });
  });
}

export function setErrorContext(updates) {
  context = { ...context, ...updates };
}

function collectEnvironment() {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: {
      width: screen.width,
      height: screen.height,
      availWidth: screen.availWidth,
      availHeight: screen.availHeight,
    },
    devicePixelRatio: window.devicePixelRatio,
    memory: performance.memory?.jsHeapSizeLimit || null,
    connection: navigator.connection?.effectiveType || null,
    webgl: detectWebGL(),
  };
}

function detectWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl")
    );
  } catch {
    return false;
  }
}

export async function sendErrorReport(payload) {
  if (!context.reportUrl) return;

  try {
    await fetch(`${context.reportUrl}/error-report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project: context.project || "unknown",
        serverUrl: context.serverUrl,
        isDev: context.isDev,
        isIframe: context.isIframe,
        url: context.url,
        timestamp: new Date().toISOString(),
        ...payload,
        environment: collectEnvironment(),
      }),
    });
  } catch {
    // Silently ignore – never block the user or cause a second crash
  }
}

export function showFriendlyFailure() {
  document.querySelector(".viewer-recover-overlay")?.remove();

  const overlay = document.createElement("div");
  overlay.className = "viewer-recover-overlay";
  overlay.style.cssText = `
    position: fixed;
    inset: 0;
    background: #111;
    color: #eee;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-family: Arial, Helvetica, sans-serif;
    text-align: center;
    z-index: 99999;
    padding: 24px;
    gap: 8px;
  `;

  const title = document.createElement("h3");
  title.textContent = "Just a moment…";

  const message = document.createElement("p");
  message.style.maxWidth = "400px";
  message.style.lineHeight = "1.5";
  message.style.color = "#aaa";
  message.textContent = "This view is taking a little longer to load. Please refresh the page to continue.";

  const reloadLink = document.createElement("a");
  reloadLink.textContent = "Reload page";
  reloadLink.href = "#";
  reloadLink.style.cssText = `
    color: #fff;
    font-size: 14px;
    cursor: pointer;
    text-decoration: underline;
    margin-top: 4px;
  `;
  reloadLink.onclick = (e) => {
    e.preventDefault();
    location.reload();
  };

  overlay.append(title, message, reloadLink);
  document.body.appendChild(overlay);
}
