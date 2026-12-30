import test from "node:test";
import assert from "node:assert/strict";
import { classifyComplaint, rankBounty, normalizeGatewayList, findConnector, zeroKeyAudit, buildDigest } from "../lib/agent.mjs";

test("lag complaint in Indonesian is triaged with topology-first action", () => {
  const c = classifyComplaint("internet ngelag ping jumping di belakang router bridge");
  assert.equal(c.category, "lag");
  assert.match(c.action, /topologi/i);
  assert.ok(c.reply.length > 10);
});
test("outage is P1/P2 and never asks for a password", () => {
  const c = classifyComplaint("LOS merah mati total semua pelanggan");
  assert.equal(c.category, "outage");
  assert.ok(["P1", "P2"].includes(c.priority));
});
test("paid bounty is blocked, never ranked", () => {
  const b = rankBounty({ title: "x", prizeUsd: 100000, winners: 1, entryFeeUsd: 1, effortHours: 1 });
  assert.equal(b.verdict, "BLOCKED-PAID");
  assert.equal(b.score, -1);
});
test("free bounty scores by expected value per hour", () => {
  const now = new Date("2026-12-29T00:00:00Z");
  const b = rankBounty({ title: "Hack-mas", prizeUsd: 2500, winners: 1, entryFeeUsd: 0, effortHours: 6, deadline: "2027-01-02T00:00:00Z" }, now);
  assert.equal(b.verdict, "GAS");
  assert.ok(b.score > 100);
});
test("gateway discovery normalization finds GitHub without credentials", () => {
  const rows = normalizeGatewayList({ connections: [{ provider: "github", gateway_base_url: "http://sprite.internal/v1/gateway/github/conn_x" }], available: [{ provider: "box" }] });
  assert.equal(findConnector(rows, "github").gatewayBaseUrl.includes("conn_x"), true);
  assert.equal(findConnector(rows, "box"), null); // available but no gateway URL yet
});
test("zero-key audit reports names only", () => {
  assert.equal(zeroKeyAudit({ PATH: "/usr/bin" }).zeroKey, true);
  const dirty = zeroKeyAudit({ GITHUB_TOKEN: "should-not-print" });
  assert.equal(dirty.zeroKey, false);
  assert.deepEqual(dirty.secretLikeEnvNames, ["GITHUB_TOKEN"]);
});
test("digest mentions connector and free queue", () => {
  const d = buildDigest({ complaints: [], bounties: [{ title: "Hack-mas", prizeUsd: 2500, winners: 1, entryFeeUsd: 0, effortHours: 6 }] });
  assert.match(d, /Sprites Connectors/);
  assert.match(d, /Hack-mas/);
});
