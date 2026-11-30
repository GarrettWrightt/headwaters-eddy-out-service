// Real-browser smoke test against the development preview. Uses only disposable
// projects and the existing development-only consultant preview sign-in.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import WebSocket from "ws";

if (!process.env.REPLIT_DEV_DOMAIN) throw new Error("Development preview domain is required");
const profile = await mkdtemp(join(tmpdir(), "boundary-browser-"));
const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
  "--remote-debugging-port=9231", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let socket;
let call;
let fixture;
const exceptions = [];
try {
  let targets;
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch("http://127.0.0.1:9231/json")).json(); break; } catch { await delay(200); }
  }
  socket = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let id = 0;
  call = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    socket.send(JSON.stringify({ id: n, method, params }));
  });
  socket.onmessage = event => {
    const m = JSON.parse(event.data);
    if (pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
    if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.text);
  };
  async function evaluate(expression) {
    const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function waitFor(expression) {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await delay(150);
    }
    throw new Error(`Timed out: ${expression}\nVisible text: ${(await evaluate("document.body.innerText")).slice(-2500)}`);
  }
  async function click(selector) {
    await waitFor(`document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }
  const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
  await call("Page.enable"); await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: base });
  await waitFor("document.readyState === 'complete'");
  fixture = await evaluate(`(async () => {
    async function api(path, body, method = 'POST') {
      const r = await fetch(path, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
      const b = await r.json(); if (!r.ok) throw new Error(JSON.stringify(b)); return b;
    }
    await api('/api/auth/demo', {});
    await api('/api/auth/accept-terms', {}, 'PATCH');
    await api('/api/auth/dismiss-welcome', {});
    const client = await api('/api/clients', {name:'Boundary browser test '+Date.now(), country:'US'});
    const project = await api('/api/projects', {clientId:client.id, name:'Boundary browser test', reportingPeriodStart:'2026-01-01', reportingPeriodEnd:'2026-12-31'});
    const entry = await api('/api/emission-entries', {projectId:project.id, scope:2, scopeCategory:'purchased_electricity', description:'Boundary browser electricity', activityData:10, activityUnit:'kWh', customEmissionFactor:0.4, customFactorSource:'Test supplier', evidenceReference:'Test invoice'});
    return {clientId:client.id, projectId:project.id, entryId:entry.id, total:entry.totalCo2e};
  })()`);
  await call("Page.navigate", { url: `${base}/projects/${fixture.projectId}` });
  await waitFor("document.getElementById('boundary-scope-3')");
  async function saveDecision(target, statusLabel, reason) {
    await click(`[aria-controls="boundary-editor-${target}"]`);
    await click(`[id="boundary-status-${target}"]`);
    await waitFor(`Array.from(document.querySelectorAll('[role="option"]')).some(e=>e.textContent===${JSON.stringify(statusLabel)})`);
    await evaluate(`Array.from(document.querySelectorAll('[role="option"]')).find(e=>e.textContent===${JSON.stringify(statusLabel)}).click()`);
    await evaluate(`(() => {
      const field = document.getElementById(${JSON.stringify(`boundary-reason-${target}`)});
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(reason)});
      field.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
    await evaluate(`Array.from(document.getElementById(${JSON.stringify(`boundary-editor-${target}`)}).querySelectorAll('button')).find(b=>b.textContent.includes('Save decision')).click()`);
    await waitFor("document.body.innerText.includes('Decision saved.')");
  }
  await saveDecision("scope:3", "Intentionally excluded", "Supplier data is not available this year");
  await saveDecision("category:3:cat6_business_travel", "Applicable", "Travel is assessed independently");
  await saveDecision("scope:2", "Not relevant", "Boundary mismatch smoke test");
  await waitFor("document.body.innerText.includes('Entries remain counted in totals')");
  const persisted = await evaluate(`fetch('/api/projects/${fixture.projectId}').then(r=>r.json())`);
  assert.equal(persisted.inventoryBoundary["scope:3"].status, "excluded");
  assert.equal(persisted.inventoryBoundary["category:3:cat6_business_travel"].status, "applicable");
  const savedEntry = await evaluate(`fetch('/api/projects/${fixture.projectId}/entries').then(r=>r.json()).then(rows=>rows.find(e=>e.id===${JSON.stringify(fixture.entryId)}))`);
  assert.equal(savedEntry.totalCo2e, fixture.total);
  await call("Page.reload");
  await waitFor("document.body.innerText.includes('Supplier data is not available this year')");
  console.log("PASS: real UI saves scope/category reasons, persists after reload and preserves recorded totals");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true);
  await evaluate("document.getElementById('boundary-scope-3').scrollIntoView()");
  const screenshot = await call("Page.captureScreenshot", { format: "png" });
  await writeFile(join(tmpdir(), "inventory-boundary-mobile.png"), Buffer.from(screenshot.data, "base64"));
  console.log("PASS: project boundary controls fit the phone viewport");
  await call("Page.navigate", { url: `${base}/data-validation` });
  await waitFor("document.body.textContent.includes('Supplier data is not available this year')");
  assert.equal(await evaluate("document.body.innerText.includes('recorded entries need review')"), true);
  console.log("PASS: validation shows excluded-area conflicts and saved rationale");
  await call("Page.navigate", { url: `${base}/projects/${fixture.projectId}/ghg-report` });
  await waitFor("document.querySelector('[data-testid=\"report-inventory-boundary\"]')");
  assert.equal(await evaluate("document.querySelector('[data-testid=\"report-inventory-boundary\"]').textContent.includes('not automatic compliance or assurance')"), true);
  console.log("PASS: report includes boundary reasons and explicit compliance disclaimer");
  assert.deepEqual(exceptions, []);
} finally {
  if (fixture && call) {
    await call("Runtime.evaluate", { expression: `(async()=>{await fetch('/api/projects/${fixture.projectId}',{method:'DELETE'});await fetch('/api/clients/${fixture.clientId}',{method:'DELETE'});})()`, awaitPromise: true }).catch(() => {});
  }
  socket?.close(); chrome.kill("SIGTERM");
  await delay(250);
  await rm(profile, { recursive: true, force: true });
}
