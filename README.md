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

To check finality lag, add `--max-finality-lag N`, where `N` is the
maximum number of blocks between this endpoint's best and finalized heads.
A passing report adds `best_height` and `finality_lag_blocks` as decimal
strings. The check exits with status 1 when the gap exceeds the limit.
It measures finality lag within one endpoint. Choose a threshold that
allows for normal block production between the two RPC reads.

## Test

```sh
node --test test_flop_status.mjs
```
