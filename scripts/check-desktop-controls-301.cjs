// Run on the local Electron binary. This fixture supplies no real app session.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const supabase = `
const query=(data)=>new Proxy({}, {get:(_,key)=>key==="then"?resolve=>Promise.resolve(resolve({data,error:null})):()=>query(data)});
const channel={on:()=>channel,subscribe:fn=>{fn?.("SUBSCRIBED");return channel;},send:async()=>{}};
export const supabase={from:(table)=>query(table==="message_drafts"?{content:"Test **formatting**"}:table==="conversation_preferences"?{undo_send_seconds:0}:[]),rpc:async()=>({data:null,error:null}),channel:()=>channel,removeChannel:async()=>{},realtime:{setAuth:async()=>{}}};
export const HCAPTCHA_HOST="localhost", HCAPTCHA_SITE_KEY="test";
`;
async function main() {
  if (!process.versions.electron) {
    const tempRoot = fs.realpathSync(os.tmpdir());
    const folder = fs.mkdtempSync(path.join(tempRoot, "crewdeck-301-ui-"));
    try {
      await require("esbuild").build({
        absWorkingDir: root, bundle: true, jsx: "automatic",
        entryPoints: ["tests/fixtures/desktop-controls-301.jsx"],
        outfile: path.join(folder, "app.js"),
        loader: { ".png": "file", ".wav": "file", ".mp3": "file" },
        plugins: [{ name: "offline", setup(build) {
          build.onLoad({ filter: /[\\/]lib[\\/]supabase\.js$/ }, () => ({ contents: supabase, loader: "js" }));
          build.onLoad({ filter: /[\\/]lib[\\/]captain\.js$/ }, () => ({
            contents: "export const requireCaptain=async()=>{}, read=async q=>(await q).data, captainFunction=async()=>({});",
            loader: "js",
          }));
        }}],
      });
      fs.writeFileSync(path.join(folder, "index.html"), '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="app.js"></script></body></html>');
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      process.exitCode = await new Promise((resolve, reject) => {
        const run = spawn(require("electron"), [__filename, folder], { stdio: "inherit", env, windowsHide: true });
        run.on("exit", (code) => resolve(code ?? 1));
        run.on("error", reject);
      });
    } finally {
      const cleanup = fs.realpathSync(folder);
      if (path.dirname(cleanup) === tempRoot && path.basename(cleanup).startsWith("crewdeck-301-ui-")) {
        fs.rmSync(cleanup, { recursive: true, force: true });
      }
    }
    return;
  }
  const { app, BrowserWindow, session } = require("electron");
  const folder = process.argv[2];
  app.setPath("userData", path.join(folder, "profile"));
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (_, respond) => respond({ cancel: true }));
  const win = new BrowserWindow({ show: false, width: 1100, height: 780, webPreferences: { contextIsolation: true, nodeIntegration: false } });
  const script = (text) => win.webContents.executeJavaScript(text);
  const wait = async (code) => {
    for (let count = 0; count < 70; count += 1) {
      if (await script(code)) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw Error("Fixture check did not pass: " + code);
  };
  try {
    await win.loadFile(path.join(folder, "index.html"));
    await wait("document.querySelector('.composer textarea')?.value === 'Test **formatting**'");
    await script("document.querySelector('.composer-draft-metrics button').click()");
    await wait("!!document.querySelector('.composer-format-preview strong')");
    for (const width of [1100, 760, 420]) {
      win.setSize(width, 780);
      await wait(`Math.abs(innerWidth - ${width}) < 35`);
      const layout = await script(`(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const send = rect(".send-button"), input = rect(".composer textarea"), preview = rect(".composer-format-preview");
        const fields = [...document.querySelectorAll(".call-device-select select")];
        const call = rect(".call-preference-row");
        return {
          send: Math.abs(send.top - input.top) < 2 && send.left >= input.right && preview.top > send.bottom,
          audio: fields.length === 2 && fields.every((field) => {
            const box = field.getBoundingClientRect();
            return box.left >= call.left && box.right <= call.right && getComputedStyle(field).appearance === "none";
          }),
        };
      })()`);
      assert.deepEqual(layout, { send: true, audio: true }, `unexpected ${width}px layout`);
    }
    const wheel = await script(`(() => {
      const nav = document.querySelector(".captain-view-nav");
      const event = new WheelEvent("wheel", { deltaY: 180, bubbles: true, cancelable: true });
      nav.dispatchEvent(event);
      return [nav.scrollWidth > nav.clientWidth, nav.scrollLeft > 0, event.defaultPrevented, getComputedStyle(nav).scrollbarWidth];
    })()`);
    assert.deepEqual(wheel, [true, true, true, "thin"]);
    await script("[...document.querySelectorAll('.captain-view-nav button')].at(-1).click()");
    await wait("document.querySelector('.captain-view-nav button[aria-current=page]')?.textContent === 'Security'");
    assert.equal(await script("document.querySelector('.captain-view-nav button[aria-current=page]').getBoundingClientRect().right <= document.querySelector('.captain-view-nav').getBoundingClientRect().right"), true);
    await script(`(() => {
      const output = document.querySelectorAll(".call-device-select select")[1];
      output.value = ""; output.dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector(".call-push-to-talk [role=switch]").click();
    })()`);
    await wait("document.querySelector('.call-push-to-talk [role=switch]').checked && window.testDevice?.join(':') === 'audiooutput:'");
    await script("document.querySelector('.send-button').click()");
    await wait("Boolean(window.testSent)");
    console.log("3.0.1 desktop controls: composer preview/send, devices and push-to-talk, and Captain scrolling passed at wide and narrow sizes.");
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
}
main().catch((error) => { console.error(error); process.exit(1); });
