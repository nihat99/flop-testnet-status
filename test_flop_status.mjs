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

test("checks the distance to the endpoint's best block without losing precision", async () => {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push([method, params]);
    switch (method) {
      case "chain_getBlockHash":
        return TESTNET_GENESIS;
      case "chain_getFinalizedHead":
        return finalized;
      case "chain_getHeader":
        return { number: params.length ? "0x20000000000001" : "0x20000000000004" };
      case "state_getRuntimeVersion":
        return { specName: "flop-testnet", specVersion: 1014039 };
      default:
        assert.fail(`Unexpected RPC method: ${method}`);
    }
  };
  const report = await inspectTestnet(rpc, TESTNET_GENESIS, { maxFinalityLag: 3n });
  assert.equal(report.finalized_height, "9007199254740993");
  assert.equal(report.best_height, "9007199254740996");
  assert.equal(report.finality_lag_blocks, "3");
  assert.deepEqual(calls.slice(2), [
    ["chain_getHeader", [finalized]], ["chain_getHeader", []],
    ["state_getRuntimeVersion", [finalized]],
  ]);
  await assert.rejects(
    inspectTestnet(rpc, TESTNET_GENESIS, { maxFinalityLag: 2n }),
    /Finality lag 3 blocks exceeds the limit of 2/,
  );
});

test("rejects best block responses that are missing or below the finalized height", async () => {
  for (const best of [null, { number: "0x29" }]) {
    const { rpc, calls } = fixture({
      chain_getBlockHash: TESTNET_GENESIS,
      chain_getFinalizedHead: finalized,
      chain_getHeader: { number: "0x2a" },
    });
    const rpcWithBest = (method, params) =>
      method === "chain_getHeader" && params.length === 0 ? best : rpc(method, params);
    await assert.rejects(
      inspectTestnet(rpcWithBest, TESTNET_GENESIS, { maxFinalityLag: 0n }),
      best ? /below finalized height/ : /expected a hexadecimal best block number/,
    );
    assert.equal(calls.length, 3);
  }
});
