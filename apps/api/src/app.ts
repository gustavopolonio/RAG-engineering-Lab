import express from "express";
import { handleApiError, routeNotFound } from "./http/errors.ts";

export const app = express();

app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use(routeNotFound);
app.use(handleApiError);
