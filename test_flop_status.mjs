import assert from "node:assert/strict";
import test from "node:test";
import { inspectTestnet, TESTNET_GENESIS } from "./flop_status.mjs";

const finalized = `0x${"ab".repeat(32)}`;

function fixture(responses) {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push([method, params]);
    assert.ok(method in responses, `Unexpected method: ${method}`);
    return responses[method];
  };
  return { rpc, calls };
}

test("reads the finalized header and runtime at the same hash", async () => {
  const { rpc, calls } = fixture({
    chain_getBlockHash: TESTNET_GENESIS,
    chain_getFinalizedHead: finalized,
    chain_getHeader: { number: "0x20000000000001" },
    state_getRuntimeVersion: { specName: "flop-testnet", specVersion: 1014039 },
  });
  assert.deepEqual(await inspectTestnet(rpc, TESTNET_GENESIS), {
    genesis: TESTNET_GENESIS,
    finalized_hash: finalized,
    finalized_height: "9007199254740993",
    runtime: { spec_name: "flop-testnet", spec_version: 1014039 },
  });
  assert.deepEqual(calls, [
    ["chain_getBlockHash", [0]],
    ["chain_getFinalizedHead", []],
    ["chain_getHeader", [finalized]],
    ["state_getRuntimeVersion", [finalized]],
  ]);
});

test("stops immediately when the endpoint belongs to a different chain", async () => {
  const { rpc, calls } = fixture({ chain_getBlockHash: `0x${"00".repeat(32)}` });
  await assert.rejects(inspectTestnet(rpc, TESTNET_GENESIS), /Unexpected genesis/);
  assert.deepEqual(calls, [["chain_getBlockHash", [0]]]);
});

test("rejects a malformed finalized hash", async () => {
  const { rpc } = fixture({
    chain_getBlockHash: TESTNET_GENESIS,
    chain_getFinalizedHead: "0x1234",
  });
  await assert.rejects(inspectTestnet(rpc, TESTNET_GENESIS), /expected a 32-byte block hash/);
});

test("rejects a missing finalized header", async () => {
  const { rpc } = fixture({
    chain_getBlockHash: TESTNET_GENESIS,
    chain_getFinalizedHead: finalized,
    chain_getHeader: null,
  });
  await assert.rejects(inspectTestnet(rpc, TESTNET_GENESIS), /expected a hexadecimal/);
});

test("rejects a missing or malformed runtime version", async () => {
  for (const version of [null, { specName: "flop-testnet", specVersion: "1014039" }]) {
    const { rpc } = fixture({
      chain_getBlockHash: TESTNET_GENESIS,
      chain_getFinalizedHead: finalized,
      chain_getHeader: { number: "0x2a" },
      state_getRuntimeVersion: version,
    });
    await assert.rejects(inspectTestnet(rpc, TESTNET_GENESIS), /expected specName and specVersion/);
  }
});

test("checks sync status after genesis when requested", async () => {
  const { rpc, calls } = fixture({
    chain_getBlockHash: TESTNET_GENESIS,
    system_health: { isSyncing: false },
    chain_getFinalizedHead: finalized,
    chain_getHeader: { number: "0x2a" },
    state_getRuntimeVersion: { specName: "flop-testnet", specVersion: 1014039 },
  });
  const result = await inspectTestnet(rpc, TESTNET_GENESIS, { requireSynced: true });
  assert.equal(result.finalized_height, "42");
  assert.deepEqual(calls.slice(0, 3), [
    ["chain_getBlockHash", [0]],
    ["system_health", []],
    ["chain_getFinalizedHead", []],
  ]);
});

test("stops before reading finality when the node is still syncing", async () => {
  const { rpc, calls } = fixture({
    chain_getBlockHash: TESTNET_GENESIS,
    system_health: { isSyncing: true },
  });
  await assert.rejects(
    inspectTestnet(rpc, TESTNET_GENESIS, { requireSynced: true }),
    /system_health: node is still syncing/,
  );
  assert.deepEqual(calls, [["chain_getBlockHash", [0]], ["system_health", []]]);
});

test("rejects a malformed sync status when the check is requested", async () => {
  for (const health of [null, {}, { isSyncing: "false" }]) {
    const { rpc } = fixture({
      chain_getBlockHash: TESTNET_GENESIS,
      system_health: health,
    });
    await assert.rejects(
      inspectTestnet(rpc, TESTNET_GENESIS, { requireSynced: true }),
      /system_health: expected a boolean isSyncing value/,
    );
  }
});
