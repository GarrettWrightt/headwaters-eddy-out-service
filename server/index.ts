// Long-running server entry (local dev, `npm start`, Docker, Render).
import "./load-env";

(async () => {
  if (!process.env.DATABASE_URL) {
    console.error("[FATAL] DATABASE_URL is not set. Copy .env.example to .env (local) or set it in your host's settings.");
    process.exit(1);
  }
  const { ensureSessionSecret } = await import("./session-secret");
  if ((await ensureSessionSecret()) === "database") console.log("[startup] Using the session secret stored in the database (SESSION_SECRET not set).");

  const { buildApp, httpServer, log, runStartupTasks } = await import("./app");
  await runStartupTasks();
  await buildApp({ serveClient: true });

  // Serves both the API and the client on PORT (default 5000).
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen({ port, host: "0.0.0.0", reusePort: true }, () => {
    log(`serving on port ${port}`);
  });
})();
