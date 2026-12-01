// A fingerprint of this browser for sign-up: stable traits (screen, time zone,
// languages, hardware, and how it draws text and graphics), hashed in the
// browser. The server only uses it together with the network the request came
// from, because identical phones share a fingerprint. Returns null if it
// cannot be worked out.

function canvasTrait() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.textBaseline = "top";
    context.font = "16px 'Arial'";
    context.fillStyle = "#f60";
    context.fillRect(100, 1, 62, 20);
    context.fillStyle = "#069";
    context.fillText("CorraTrade, 1.0935 ✓", 2, 15);
    context.fillStyle = "rgba(102, 204, 0, 0.7)";
    context.fillText("CorraTrade, 1.0935 ✓", 4, 17);
    return canvas.toDataURL();
  } catch {
    return "";
  }
}

function webglTrait() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return "";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return info ? `${gl.getParameter(info.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(info.UNMASKED_RENDERER_WEBGL)}` : String(gl.getParameter(gl.RENDERER));
  } catch {
    return "";
  }
}

export async function deviceFingerprint(): Promise<string | null> {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const traits = [
      `${screen.width}x${screen.height}x${screen.colorDepth}`,
      String(window.devicePixelRatio),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      (nav.languages ?? [nav.language]).join(","),
      String(nav.hardwareConcurrency ?? ""),
      String(nav.deviceMemory ?? ""),
      String(nav.maxTouchPoints ?? 0),
      nav.platform ?? "",
      canvasTrait(),
      webglTrait(),
    ].join("\u0001");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(traits));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}
