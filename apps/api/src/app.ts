import express, { type ErrorRequestHandler } from "express";
import { aiRouter } from "./routes/ai";
import { authRouter } from "./routes/auth";
import { marketRouter } from "./routes/market";
import { paperTradesRouter } from "./routes/paper-trades";

export const app = express();

app.disable("x-powered-by");
app.set(
  "trust proxy",
  process.env.TRUST_PROXY === "true" || process.env.NODE_ENV === "production"
    ? 1
    : false,
);
app.use(express.json({ limit: "100kb" }));
app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});
app.use("/api/auth", authRouter);
app.use("/api/market", marketRouter);
app.use("/api/paper-trades", paperTradesRouter);
app.use("/api/ai", aiRouter);
app.use((_request, response) => {
  response.status(404).json({ error: "API route not found." });
});

const handleError: ErrorRequestHandler = (error, _request, response, _next) => {
  console.error("Unhandled API request error.", error);
  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({ error: "Request body must be valid JSON." });
    return;
  }
  response.status(500).json({ error: "An unexpected API error occurred." });
};
app.use(handleError);
