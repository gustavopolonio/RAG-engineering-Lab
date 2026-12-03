import { app } from "./app.ts";

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error("PORT must be an integer between 0 and 65535.");
}

const host = "127.0.0.1";
const server = app.listen(port, host, (error) => {
  if (error) {
    console.error("Could not start the API.", error.message);
    process.exitCode = 1;
    return;
  }
  const address = server.address();
  if (address && typeof address !== "string") {
    console.log(`API listening on http://${host}:${address.port}`);
  }
});
