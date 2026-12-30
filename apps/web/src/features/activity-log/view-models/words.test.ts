import {
  AUDIT_ACTION_GROUP_KEYS,
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  auditOutcomeSchema,
} from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { ACTION_WORDS, GROUP_LABEL, OUTCOME_LABEL, RECORD_LABEL, whoOf } from "./words";

describe("the log's words", () => {
  it("cover every action, group, record and outcome of the API, and nothing else", () => {
    expect(Object.keys(ACTION_WORDS).sort()).toEqual([...AUDIT_ACTIONS].sort());
    expect(Object.keys(GROUP_LABEL).sort()).toEqual([...AUDIT_ACTION_GROUP_KEYS].sort());
    expect(Object.keys(RECORD_LABEL).sort()).toEqual([...AUDIT_ENTITY_TYPES].sort());
    expect(Object.keys(OUTCOME_LABEL).sort()).toEqual([...auditOutcomeSchema.options].sort());
  });

  it("say each action in its own words, never as its key", () => {
    const words = Object.values(ACTION_WORDS);
    expect(new Set(words).size).toBe(words.length);
    expect(words.filter((text) => /^$|[a-z]\.[a-z]/.test(text))).toEqual([]);
  });

  it("name the account, or else what was written down", () => {
    expect(whoOf({ actor: { id: "1", name: "Meron" }, actorLabel: "Old name" })).toBe("Meron");
    expect(whoOf({ actor: null, actorLabel: "x@example.com" })).toBe("x@example.com");
    expect(whoOf({ actor: null, actorLabel: null })).toBe("No account");
  });
});
