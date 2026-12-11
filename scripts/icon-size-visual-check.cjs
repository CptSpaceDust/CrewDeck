const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

async function main() {
  if (!process.versions.electron) {
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const child = require("node:child_process").spawn(
      require("electron"),
      [__filename],
      { stdio: "inherit", env: environment },
    );
    child.on("exit", (code) => {
      process.exitCode = code || 0;
    });
    return;
  }

  const { app, BrowserWindow, nativeImage } = require("electron");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "crewdeck-icon-qa-"));
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.setPath("userData", path.join(directory, "user-data"));
  await app.whenReady();

  const source = nativeImage.createFromPath(
    path.join(root, "assets", "crewdeck-icon-v3.png"),
  );
  if (source.isEmpty()) throw new Error("CrewDeck icon could not be loaded.");

  const sizes = [16, 32, 48, 256];
  const cards = sizes.map((size) => {
    const name = `icon-${size}.png`;
    const resized = source.resize({
      width: size,
      height: size,
      quality: "best",
    });
    if (resized.isEmpty()) throw new Error(`${size}px icon is empty.`);
    fs.writeFileSync(path.join(directory, name), resized.toPNG());
    return `<figure><div class="well"><img src="${name}" width="${size}" height="${size}" alt="CrewDeck icon at ${size} pixels"></div><figcaption>${size} × ${size}</figcaption></figure>`;
  });

  fs.writeFileSync(
    path.join(directory, "index.html"),
    `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;min-height:100vh;padding:48px;background:radial-gradient(circle at 80% 15%,#142852,#071126 48%,#030713);color:#edf7ff;font-family:Segoe UI,sans-serif}h1{font-size:30px;margin:0 0 8px}p{color:#9fb4ce;margin:0 0 32px}.grid{display:grid;grid-template-columns:repeat(4,minmax(150px,1fr));gap:18px;align-items:stretch}figure{margin:0;border:1px solid #2f527e;border-radius:18px;background:linear-gradient(145deg,#102342,#09162c);padding:18px;box-shadow:0 18px 45px #0008}.well{height:300px;border-radius:12px;background:repeating-conic-gradient(#0a1428 0 25%,#0e1b33 0 50%) 0/20px 20px;display:flex;align-items:center;justify-content:center;overflow:hidden}figcaption{text-align:center;margin-top:14px;font-weight:700;color:#8ed8ff}@media(max-width:850px){.grid{grid-template-columns:1fr 1fr}.well{height:220px}}
    </style></head><body><h1>CrewDeck icon size review</h1><p>Windows tray, taskbar, shortcut, and installer sizes rendered from the shipping source asset.</p><main class="grid">${cards.join("")}</main></body></html>`,
  );

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const errors = [];
  win.webContents.on("console-message", (_event, level, message) => {
    if (level === 3) errors.push(message);
  });
  await win.loadFile(path.join(directory, "index.html"));
  win.showInactive();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const evidence = path.join(root, "audit-evidence");
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(
    path.join(evidence, "crewdeck-icon-size-review.png"),
    (await win.webContents.capturePage()).toPNG(),
  );
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    JSON.stringify({
      sizes,
      sourceSize: source.getSize(),
      rendererErrors: errors,
    }),
  );
  win.destroy();
  app.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
