import assert from "node:assert/strict";
import test from "node:test";
import {
  groupInitial,
  groupsContainingAll,
  isGroupColor,
  nextGroupColor,
} from "../lib/research-library/saved.ts";

const a = { type: "pattern", id: "a" };
const b = { type: "incident", id: "b" };

test("picks the next unused group color, then cycles", () => {
  assert.equal(nextGroupColor([]), "gray");
  assert.equal(
    nextGroupColor([{ color: "gray" }, { color: "orange" }]),
    "brown",
  );
  const all = [
    "gray",
    "brown",
    "orange",
    "yellow",
    "green",
    "blue",
    "purple",
    "pink",
    "red",
  ];
  assert.equal(nextGroupColor(all.map(color => ({ color }))), "gray");
  assert.equal(isGroupColor("purple"), true);
  assert.equal(isGroupColor("teal"), false);
});

test("finds the groups that hold every item", () => {
  const groups = [
    { id: "1", name: "One", color: "gray", items: [a, b] },
    { id: "2", name: "Two", color: "blue", items: [a] },
  ];
  assert.deepEqual([...groupsContainingAll(groups, [a])], ["1", "2"]);
  assert.deepEqual([...groupsContainingAll(groups, [a, b])], ["1"]);
  assert.deepEqual([...groupsContainingAll(groups, [])], []);
});

test("marks a group with its first letter", () => {
  assert.equal(groupInitial(" teen gaming"), "T");
  assert.equal(groupInitial(""), "?");
});
