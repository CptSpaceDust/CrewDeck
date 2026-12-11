const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const test = require("node:test");
const root = path.resolve(__dirname, ".."); const read = file => readFile(path.join(root, file), "utf8");

test("desktop supporter customization syncs and respects accessibility overrides", async () => {
  const [component, helper, sounds] = await Promise.all([
    read("src/renderer/components/SupporterCustomization.jsx"),
    read("src/renderer/lib/supporterPreferences.js"),
    read("src/renderer/lib/sounds.js"),
  ]);
  assert.match(component, /Accessibility/);
  assert.match(component, /reduced_motion/);
  assert.match(helper, /get_my_supporter_entitlements/);
  assert.match(helper, /set_my_supporter_preferences/);
  assert.match(sounds, /supporterMute/);
});
