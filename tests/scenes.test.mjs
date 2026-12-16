import test from "node:test";
import assert from "node:assert/strict";
import { scenes } from "../game/src/scenes.js";
import { shotFoundCount } from "../game/src/shot-config.js";

test("the atlas contains eight scenes with exactly eight valid difference coordinates each", () => {
  assert.equal(scenes.length, 8);
  for (const scene of scenes) {
    assert.equal(scene.differences.length, 8, `${scene.name} should define eight differences`);
    for (const [index, difference] of scene.differences.entries()) {
      assert.ok(Number.isFinite(difference.x) && difference.x > 0 && difference.x < 1, `${scene.name} difference ${index + 1} has invalid x`);
      assert.ok(Number.isFinite(difference.y) && difference.y > 0 && difference.y < 1, `${scene.name} difference ${index + 1} has invalid y`);
    }
  }
});

test("the play screenshot starts with three findings unless its URL overrides the count", () => {
  assert.equal(shotFoundCount(new URLSearchParams(), "play"), 3);
  assert.equal(shotFoundCount(new URLSearchParams("found=0"), "play"), 0);
  assert.equal(shotFoundCount(new URLSearchParams("found=5"), "play"), 5);
  assert.equal(shotFoundCount(new URLSearchParams(), "blink"), 0);
});
