import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const TESTNET_RPC = "wss://testnet.flop.network/";
export const TESTNET_GENESIS = "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";
const HASH = /^0x[0-9a-f]{64}$/i;
const HEX_INTEGER = /^0x[0-9a-f]+$/i;

function blockHash(value, method) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${method}: expected a 32-byte block hash`);
  }
  return value.toLowerCase();
}

export async function inspectTestnet(rpc, expectedGenesis) {
  const genesis = blockHash(await rpc("chain_getBlockHash", [0]), "chain_getBlockHash");
  if (genesis !== expectedGenesis.toLowerCase()) {
    throw new Error(`Unexpected genesis ${genesis} (expected ${expectedGenesis})`);
  }

  const finalizedHash = blockHash(
    await rpc("chain_getFinalizedHead", []), "chain_getFinalizedHead",
  );
  const header = await rpc("chain_getHeader", [finalizedHash]);
  if (typeof header?.number !== "string" || !HEX_INTEGER.test(header.number)) {
    throw new Error("chain_getHeader: expected a hexadecimal finalized block number");
  }

  const runtime = await rpc("state_getRuntimeVersion", [finalizedHash]);
  if (
    typeof runtime?.specName !== "string" || runtime.specName.length === 0
    || !Number.isSafeInteger(runtime.specVersion) || runtime.specVersion < 0
  ) {
    throw new Error("state_getRuntimeVersion: expected specName and specVersion");
  }

  return {
    genesis,
    finalized_hash: finalizedHash,
    finalized_height: BigInt(header.number).toString(10),
    runtime: { spec_name: runtime.specName, spec_version: runtime.specVersion },
  };
}

function waitForSocket(socket, eventName, label, timeoutMs, send) {
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal, once: true };
    const timer = setTimeout(() => fail(`${label}: timed out`), timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      listeners.abort();
    }

    function fail(message) {
      cleanup();
      reject(new Error(message));
    }

    socket.addEventListener(eventName, (event) => {
      cleanup();
      resolve(event);
    }, options);
    socket.addEventListener("error", () => fail(`${label}: WebSocket error`), options);
    socket.addEventListener("close", () => fail(`${label}: WebSocket closed`), options);
    if (send !== undefined) {
      try {
        socket.send(send);
      } catch {
        fail(`${label}: could not send the JSON-RPC request`);
      }
    }
  });
}

function parseResult(data, id, method) {
  let response;
  try {
    response = JSON.parse(data);
  } catch {
    throw new Error(`${method}: invalid JSON response`);
  }
  if (response?.jsonrpc !== "2.0" || response.id !== id) {
    throw new Error(`${method}: invalid JSON-RPC version or response ID`);
  }
  if ("error" in response) {
    if (!Number.isInteger(response.error?.code) || "result" in response) {
      throw new Error(`${method}: malformed JSON-RPC error response`);
    }
    throw new Error(`${method}: JSON-RPC error ${response.error.code}`);
  }
  if (!("result" in response)) {
    throw new Error(`${method}: missing JSON-RPC result`);
  }
  return response.result;
}

async function readTestnet(url, expectedGenesis, timeoutMs) {
  const socket = new WebSocket(url);
  let requestId = 0;
  try {
    await waitForSocket(socket, "open", "connecting", timeoutMs);
    return await inspectTestnet(async (method, params) => {
      const id = ++requestId;
      const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
      const event = await waitForSocket(socket, "message", method, timeoutMs, payload);
      return parseResult(event.data, id, method);
    }, expectedGenesis);
  } finally {
    socket.close();
  }
}

async function main(args) {
  const { values } = parseArgs({
    args,
    options: {
      rpc: { type: "string", default: TESTNET_RPC },
      "expected-genesis": { type: "string", default: TESTNET_GENESIS },
      "expected-spec-version": { type: "string" },
      "timeout-ms": { type: "string", default: "10000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: node flop_status.mjs [--rpc wss://…] [--expected-genesis 0x…] "
      + "[--expected-spec-version N] [--timeout-ms 10000]",
    );
    return;
  }

  const url = new URL(values.rpc);
  if (!["ws:", "wss:"].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error("--rpc must be a WebSocket URL without credentials or a fragment");
  }
  const expectedGenesis = blockHash(values["expected-genesis"], "--expected-genesis");
  const timeoutMs = Number(values["timeout-ms"]);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new Error("--timeout-ms must be a whole number from 1 to 60000");
  }
  const expectedVersionArg = values["expected-spec-version"];
  const expectedVersion = Number(expectedVersionArg);
  if (expectedVersionArg !== undefined && (
    !/^[0-9]+$/.test(expectedVersionArg) || !Number.isSafeInteger(expectedVersion)
  )) {
    throw new Error("--expected-spec-version must be a non-negative decimal safe integer");
  }

  const report = await readTestnet(url.href, expectedGenesis, timeoutMs);
  if (expectedVersionArg !== undefined && report.runtime.spec_version !== expectedVersion) {
    throw new Error(
      `Unexpected finalized runtime spec version ${report.runtime.spec_version} (expected ${expectedVersion})`,
    );
  }
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
