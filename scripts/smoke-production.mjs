import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Dedicated temporary port: never stop or replace the user's preview.
const port = 5051;
const child = spawn(process.execPath, ["dist/index.cjs"], {
  env: { ...process.env, NODE_ENV: "production", BETA_MODE: "true", PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
child.stdout.on("data", chunk => { output = (output + chunk).slice(-12000); });
child.stderr.on("data", chunk => { output = (output + chunk).slice(-12000); });
try {
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Production process exited: ${output}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) { ready = true; break; }
    } catch { /* Startup is still in progress. */ }
    await delay(300);
  }
  assert.ok(ready, `Production server did not become ready: ${output}`);
  const config = await (await fetch(`${base}/api/app-config`)).json();
  assert.deepEqual(config, { betaMode: true, previewMode: false, registrationRestricted: true });
  for (const route of ["/api/auth/demo", "/api/auth/demo-smb"]) {
    assert.equal((await fetch(`${base}${route}`, { method: "POST" })).status, 404);
  }
  assert.equal((await fetch(`${base}/api/billing/create-checkout-session`, { method: "POST" })).status, 409);
  assert.equal((await fetch(`${base}/api/clients`)).status, 401);
  assert.equal((await fetch(base)).status, 200);
  assert.ok(!output.includes("[demo-seed]"), "Production must not seed demo users");
  assert.ok(!output.includes("[Stripe]"), "Free beta must not initialize Stripe billing");
  console.log("Production smoke passed: startup, HTML, beta config, demo protection, checkout disabled, authentication.");
} finally {
  child.kill("SIGTERM");
  await Promise.race([
    new Promise(resolve => child.once("exit", resolve)),
    delay(3000).then(() => { if (child.exitCode === null) child.kill("SIGKILL"); }),
  ]);
}
