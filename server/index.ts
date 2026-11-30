// Long-running server entry (local dev, `npm start`, Docker, Render).
import "./load-env";
import { buildApp, httpServer, log, runStartupTasks } from "./app";

(async () => {
  await runStartupTasks();
  await buildApp({ serveClient: true });

  // Serves both the API and the client on PORT (default 5000).
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen({ port, host: "0.0.0.0", reusePort: true }, () => {
    log(`serving on port ${port}`);
  });
})();
