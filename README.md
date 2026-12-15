# FLOP Testnet Status

A community CLI for FLOP Testnet operators. It checks the RPC endpoint's
genesis against the expected network, then reads the last finalized block and its
runtime version. It uses read-only WebSocket methods and requires no wallet,
credentials, or npm dependencies.

## Run

With Node.js 24 or newer:

```sh
node --use-system-ca flop_status.mjs
```

The script uses the public WebSocket and opening genesis in the
[FLOP Testnet documentation](https://docs.flop.network/docs/network-testnet).
Supply `--rpc wss://your-node.example` to check another node on the same chain.
If FLOP Labs announces a reset, verify the new hash in the official documentation
and pass it with `--expected-genesis`.

The JSON output includes `genesis`, `finalized_hash`, `finalized_height` (a decimal
string), and `runtime`. The script reads the header and runtime at the same
finalized hash, so the output stays consistent if finality advances mid-check.
A genesis mismatch, invalid response, or transport error exits with status 1.
Set `--timeout-ms` to adjust the per-step timeout.

To reject nodes that report they are still syncing, enable the optional
`system_health` check:

```sh
node --use-system-ca flop_status.mjs --require-synced
```

The check uses the node's reported sync status. It does not measure the age of
the finalized block. By default the CLI does not call `system_health`.

## Test

```sh
node --test test_flop_status.mjs
```
