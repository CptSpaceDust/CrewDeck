import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../src/renderer/${path}`, import.meta.url), "utf8");

test("desktop Captain panel retires Automation Studio and keeps the private crew directory", () => {
  const controls = read("components/CaptainControls.jsx");
  assert.doesNotMatch(controls, /Captain Automation Studio|CaptainAutomationStudio/);
  assert.match(controls, /title="Crew Directory"/);
  assert.match(controls, /captain_update_crew_identity/);
  assert.match(controls, /Open moderation/);
});
