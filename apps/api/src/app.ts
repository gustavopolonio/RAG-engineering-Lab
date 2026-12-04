import express from "express";
import { handleApiError, routeNotFound } from "./http/errors.ts";
import { logRequest } from "./http/request-logging.ts";

export const app = express();

app.use(logRequest);

app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use(routeNotFound);
app.use(handleApiError);
