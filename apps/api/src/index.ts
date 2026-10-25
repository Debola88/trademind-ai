import { loadEnvironment } from "./load-env";

await loadEnvironment();

const { app } = await import("./app");
const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port.");
}

app.listen(port, "0.0.0.0", () => {
  console.log(`TradeMind API listening on port ${port}.`);
});
