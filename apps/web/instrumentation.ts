export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadEnvironment } = await import("../api/src/load-env");
    await loadEnvironment();
  }
}
