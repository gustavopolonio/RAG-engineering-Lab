import { app } from "./app.ts";
import { readApiEnvironment } from "./env.ts";

try {
  const { PORT: port } = readApiEnvironment();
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
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
