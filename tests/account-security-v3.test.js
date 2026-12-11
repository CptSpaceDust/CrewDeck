const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const appRoot = path.join(__dirname, "..");
const repoRoot = path.join(appRoot, "..");
const readApp = (...parts) =>
  fs.readFileSync(path.join(appRoot, ...parts), "utf8");
const readRepo = (...parts) =>
  fs.readFileSync(path.join(repoRoot, ...parts), "utf8");

test("account recovery codes are hashed and recovery requires an authenticated first step", () => {
  const migration = readRepo(
    "supabase",
    "migrations",
    "20261124190825_crewdeck_account_security.sql",
  );
  const recovery = readRepo(
    "supabase",
    "functions",
    "recover-account",
    "index.ts",
  );
  const websiteSecurity = readRepo("js", "security.js");
  assert.match(
    migration,
    /extensions\.crypt\(generated, extensions\.gen_salt\('bf'/,
  );
  assert.match(
    migration,
    /grant execute on function public\.consume_account_recovery_code\(uuid, text\) to service_role/,
  );
  assert.match(recovery, /admin\.auth\.getUser\(token\)/);
  assert.match(recovery, /consume_account_recovery_code/);
  assert.doesNotMatch(websiteSecurity, /\.from\("backup_codes"\)/);
});

test("new-device approval is bound to the auth session and enforced by restrictive policies", () => {
  const migration = readRepo(
    "supabase",
    "migrations",
    "20261124190825_crewdeck_account_security.sql",
  );
  const gate = readApp(
    "src",
    "renderer",
    "components",
    "DeviceApprovalGate.jsx",
  );
  assert.match(migration, /auth\.jwt\(\) ->> 'session_id'/);
  assert.match(migration, /approved_device_access_gate/);
  assert.match(migration, /as restrictive for all to authenticated/);
  assert.match(
    migration,
    /grant select on public\.account_device_approvals to authenticated/,
  );
  assert.match(
    migration,
    /Approve or remove devices from a trusted CrewDeck session/,
  );
  assert.doesNotMatch(
    migration,
    /grant select, insert, update, delete on public\.account_device_approvals/,
  );
  assert.match(gate, /request_current_device_approval/);
  assert.match(gate, /waiting for approval/i);
});

test("private account exports are generated server-side with short-lived links", () => {
  const exporter = readRepo(
    "supabase",
    "functions",
    "request-account-export",
    "index.ts",
  );
  assert.match(exporter, /admin\.auth\.getUser\(token\)/);
  assert.match(exporter, /account-exports/);
  assert.match(exporter, /createSignedUrl\(path, 15 \* 60/);
  assert.doesNotMatch(exporter, /access_token|refresh_token/);
});

test("desktop security requests work from the app origin and destructive recovery replacement is confirmed", () => {
  const exporter = readRepo(
    "supabase",
    "functions",
    "request-account-export",
    "index.ts",
  );
  const recovery = readRepo(
    "supabase",
    "functions",
    "recover-account",
    "index.ts",
  );
  const security = readApp(
    "src",
    "renderer",
    "components",
    "AccountSecurityCenter.jsx",
  );
  assert.match(exporter, /https:\/\/app\.cptspacedust\.local/);
  assert.match(recovery, /https:\/\/app\.cptspacedust\.local/);
  assert.match(
    security,
    /recoveryCodeCount > 0 && recoveryCodes\[0\] !== "confirm"/,
  );
});

test("desktop window polish retains native snap behavior and an unread tray image", () => {
  const main = readApp("src", "main.js");
  const security = readApp(
    "src",
    "renderer",
    "components",
    "AccountSecurityCenter.jsx",
  );
  assert.match(main, /titleBarStyle:\s*"hidden"/);
  assert.match(main, /titleBarOverlay:/);
  assert.match(main, /nativeImage\.createFromBitmap/);
  assert.match(main, /buildTrayIcon\(trayUnread\)/);
  assert.match(security, /linkIdentity/);
  assert.match(security, /unlinkIdentity/);
});
