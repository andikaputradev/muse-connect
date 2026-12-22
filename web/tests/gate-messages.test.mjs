import test from "node:test";
import assert from "node:assert/strict";
import { gateMessagesEn, gateMessagesId } from "../src/lib/gate-messages.ts";
import { enMessages } from "../src/lib/messages-en.ts";
import { idMessages } from "../src/lib/messages-id.ts";

test("gate message subset matches the full dictionaries", () => {
  assert.deepEqual(Object.keys(gateMessagesId).sort(), Object.keys(gateMessagesEn).sort());
  for (const key of Object.keys(gateMessagesId)) {
    assert.equal(gateMessagesId[key], idMessages[key], `id ${key}`);
    assert.equal(gateMessagesEn[key], enMessages[key], `en ${key}`);
  }
});
