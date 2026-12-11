const assert = require("node:assert/strict");
const test = require("node:test");

const modulePromise = import("../src/renderer/lib/supporterRecognition.mjs");

test("supporter recognition uses the verified tier and completed anniversaries", async () => {
  const { supporterRecognition, supporterSinceLabel } = await modulePromise;
  const profile = { support_active: true, support_tier: "crewmate", support_since: "2023-12-10T00:00:00Z" };
  assert.deepEqual(supporterRecognition(profile, new Date("2026-12-09T12:00:00Z")), ["Crewmate Supporter", "2-Year Supporter"]);
  assert.match(supporterSinceLabel(profile), /^Supporting since /);
});

test("inactive memberships do not emit supporter recognition", async () => {
  const { supporterRecognition, supporterSinceLabel } = await modulePromise;
  assert.deepEqual(supporterRecognition({ support_active: false, support_tier: "officer" }), []);
  assert.equal(supporterSinceLabel({ support_active: false, support_since: "2024-01-01" }), null);
});
