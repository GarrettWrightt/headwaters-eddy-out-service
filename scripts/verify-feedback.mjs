// Browser smoke checks. Feedback requests are intercepted in the browser so this
// script never sends test emails. Requires the app workflow and local Chromium.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";

const profile = await mkdtemp(join(tmpdir(), "feedback-browser-"));
const chrome = spawn("chromium", [
  "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
  "--remote-debugging-port=9225", `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore" });
let socket;
try {
  let targets;
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch("http://127.0.0.1:9225/json")).json(); break; }
    catch { await delay(250); }
  }
  assert.ok(targets, "Chromium did not start");
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  async function evaluate(expression) {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function waitFor(expression, message) {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(expression)) return;
      await delay(250);
    }
    throw new Error(message);
  }
  const base = (process.env.BASE_URL || "http://localhost:5000").replace(/\/+$/, "");
  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false });
  for (const path of ["/", "/login", "/help", "/privacy"]) {
    await call("Page.navigate", { url: base + path });
    await waitFor(`document.querySelector('[data-testid="button-open-feedback"]') !== null`, `No Feedback button on ${path}`);
    const launcher = await evaluate(`(() => { const e=document.querySelector('[data-testid="button-open-feedback"]'); const r=e.getBoundingClientRect(); const s=getComputedStyle(e); return {width:r.width,height:r.height,top:r.top,bottom:r.bottom,viewport:innerHeight,position:s.position,cssBottom:s.bottom}; })()`);
    assert.ok(launcher.width > 0 && launcher.height > 0 && launcher.top >= 0 && launcher.bottom <= launcher.viewport, `Feedback button not visible on ${path}: ${JSON.stringify(launcher)}`);
  }
  await call("Page.navigate", { url: `${base}/help?private-token=do-not-send#secret` });
  await waitFor(`document.querySelector('[data-testid="button-open-feedback"]') !== null`, "Help did not load");
  await evaluate(`document.querySelector('[data-testid="button-analytics-reject"]')?.click()`);
  await evaluate(`document.querySelector('[data-testid="button-open-feedback"]').click()`);
  await waitFor(`document.querySelector('#feedback-message') !== null`, "Feedback popup did not open");
  await evaluate(`(() => {
    window.feedbackRequests = [];
    window.feedbackMode = 'failure';
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      if (args[0] === '/api/feedback') {
        window.feedbackRequests.push(JSON.parse(args[1].body));
        await new Promise(resolve => setTimeout(resolve, 250));
        return new Response(JSON.stringify({message: window.feedbackMode === 'failure' ? 'Temporary delivery problem' : 'Feedback sent. Thank you!'}), {
          status: window.feedbackMode === 'failure' ? 503 : 200, headers: {'Content-Type':'application/json'}
        });
      }
      return originalFetch(...args);
    };
    const field = document.querySelector('#feedback-message');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Browser smoke feedback draft');
    field.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  await waitFor(`!document.querySelector('[data-testid="button-send-feedback"]').disabled`, "Message input did not enable send");
  await evaluate(`document.querySelector('[data-testid="button-send-feedback"]').click()`);
  assert.equal(await evaluate(`document.querySelector('[data-testid="button-send-feedback"]').disabled`), true);
  await waitFor(`document.body.innerText.includes('Temporary delivery problem')`, "Delivery error was not displayed");
  assert.equal(await evaluate(`document.querySelector('#feedback-message').value`), "Browser smoke feedback draft");
  assert.equal(await evaluate(`window.feedbackRequests[0].page`), "/help");
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Not now').click()`);
  await evaluate(`document.querySelector('[data-testid="button-open-feedback"]').click()`);
  assert.equal(await evaluate(`document.querySelector('#feedback-message').value`), "Browser smoke feedback draft");
  await evaluate(`window.feedbackMode = 'success'; document.querySelector('[data-testid="button-send-feedback"]').click()`);
  await waitFor(`document.body.innerText.includes('Feedback sent. Thank you!')`, "Success was not displayed");
  assert.equal(await evaluate(`window.feedbackRequests.length`), 2);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Send another note').click()`);
  assert.equal(await evaluate(`document.querySelector('#feedback-message').value`), "");
  // Exercise a real development-only preview sign-in.
  await call("Page.navigate", { url: base });
  await waitFor(`Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('Preview consultant workspace'))`, "Development preview sign-in not found");
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Preview consultant workspace')).click()`);
  await waitFor(`document.querySelector('[data-testid="button-sidebar-toggle"]') !== null`, "Sign-in failed");
  for (const path of ["/projects", "/settings/organization", "/help"]) {
    await call("Page.navigate", { url: base + path });
    await waitFor(`document.querySelector('[data-testid="button-open-feedback"]') !== null`, `No signed-in Feedback button on ${path}`);
  }
  await evaluate(`document.querySelector('[data-testid="button-open-feedback"]').click()`);
  await waitFor(`document.querySelector('#feedback-message') !== null`, "Signed-in popup did not open");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await delay(300);
  const size = await evaluate(`(() => {const r=document.querySelector('[role="dialog"]:has(#feedback-message)').getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};})()`);
  assert.ok(size.left >= 0 && size.right <= size.width && size.top >= 0 && size.bottom <= size.height, "Mobile popup overflows the viewport");
  await mkdir("test-results", { recursive: true });
  const shot = await call("Page.captureScreenshot", { format: "png" });
  await writeFile("test-results/feedback-mobile.png", Buffer.from(shot.data, "base64"));
  console.log("Feedback browser checks passed: public and signed-in routes, drafts, errors, success, duplicate-send guard, pathname privacy, and mobile layout.");
} finally {
  socket?.close();
  const exited = once(chrome, "exit");
  chrome.kill();
  await Promise.race([exited, delay(3000)]);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
