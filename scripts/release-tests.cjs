const { readdirSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

// These suites validate the desktop app against the separate private website
// repository. They run in the combined workspace verification, but a GitHub
// release token is intentionally scoped to this repository and cannot check
// out that sibling project.
const crossRepositorySuites = new Set([
  "account-security-v3.test.js",
  "communities-v3-foundation.test.js",
  "messaging-v3-phase2.test.js",
  "phase-five-meetup-planning.test.js",
  "phase-four-friends-captain.test.js",
  "support-request-hardening.test.js",
]);

const tests = readdirSync("tests")
  .filter((name) => name.endsWith(".test.js"))
  .filter((name) => !crossRepositorySuites.has(name))
  .sort()
  .map((name) => path.join("tests", name));

if (!tests.length) {
  console.error("No self-contained release tests were found.");
  process.exit(1);
}

console.log(
  `Running ${tests.length} desktop release suites; ${crossRepositorySuites.size} cross-repository suites were already verified in the combined workspace.`,
);

const result = spawnSync(process.execPath, ["--test", ...tests], {
  stdio: "inherit",
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
