# Kronus

Kronus is the web app for [Squads v4](https://github.com/Squads-Protocol/v4) multisigs on Sonic SVM,
mainnet and testnet. Members see their multisigs, vaults, balances and transactions, and propose,
approve, reject and execute from their wallet (Backpack or Nightly).

It reads from kronus-backend, an indexer and API that mirror every Squads account on Sonic, instead
of making dozens of RPC calls per page. That index is a convenience, not a source of truth: before a
member signs anything, the app re-reads the account from the chain and compares. Transactions go
from the wallet straight to the chain; no server holds a key.

- Nuxt 4 as a static single-page app (`ssr: false`, built with `nuxt generate`)
- Nuxt UI 4 and Tailwind CSS 4. The fonts (Archivo and Atkinson Hyperlegible Mono) are self-hosted
  and every icon is bundled, so pages make no requests to Google Fonts or Iconify.
- `@sqds/multisig` 2.1 and `@solana/web3.js` 1.98; wallets through `solana-wallets-vue`, which finds
  any installed Wallet Standard wallet
- The Vercel AI SDK (`@ai-sdk/vue`) for the read-only assistant panel, shown only when the API
  offers it

## Local development

```bash
bun install
bun run dev          # http://localhost:3000
```

Run kronus-backend's API next to it (its README has the steps). The app calls
`http://localhost:4000` unless `NUXT_PUBLIC_API_BASE` says otherwise ([.env.example](.env.example)).

Without a wallet extension, open any page with `?watch=<address>` to see the app as that wallet
would. The watch-only wallet exists only in development builds and can't sign anything. Add
`&watchDelay=1500` to have it connect 1.5 seconds after the page loads, the way an extension wallet
reconnects.

```bash
bun run lint
bun run typecheck
bun test deploy      # the web server's tests
```

## What it does for members

- **Warnings** in plain language when one key can change a multisig without a vote (a config
  authority) or any single member can approve (a threshold of 1).
- **New multisigs** get no config authority, so changing members, threshold or time lock takes the
  multisig's own vote.
- **Proposals** made here have the vault pay the inner transaction's fees, so any member can execute
  them. Older tools listed the proposer as an extra signer, so only the proposer could execute; for
  those, Execute says whose signature is missing instead of failing.
- **Members** shows each member's permissions and the rule in words ("Any 2 of the 3 members who can
  vote…"). Member and threshold changes are proposed with the Squads CLI for now; they then show
  under Transactions as Settings.
- **Send** refuses an invalid address, or an amount above what the account holds, before proposing.
- **Explorer links** carry the network, so testnet links open on testnet.
- **Names and notes** are off-chain labels that a member signs with `signMessage`, which is not a
  transaction. The app treats them as notes, never as chain data.

## Deploying

The cluster runs the app as `kronus-web`, from the charts in sonic-k8s-cluster.
[Dockerfile.web](Dockerfile.web) builds it with a placeholder for the API's address, and
[deploy/serve.ts](deploy/serve.ts), a small Bun server, serves it:

- At start it writes `API_BASE` (from the chart) into the pages, so one image serves staging and
  production.
- It serves every file from memory, compressed with Brotli or gzip. The content-hashed files under
  `_nuxt/` are cached for a year; pages are revalidated on each visit, and an app route without a
  file gets the app.
- Every response carries a Content-Security-Policy that runs only the build's own scripts, each
  inline one pinned by its hash, plus HSTS, `nosniff`, `frame-ancestors 'none'` and `no-referrer`.
  Connections may go to any HTTPS or WSS origin, since RPC nodes, wallets and token metadata hosts
  vary.
- `/healthz` answers the probes.

| Setting | Default | |
| --- | --- | --- |
| `API_BASE` | | kronus-backend's API, e.g. `https://kronus-api.sonic.game`. Required by the image |
| `PORT` | `8080` | |
| `HOST` | `0.0.0.0` | |

Pushes to `staging` and `main` run [the release workflow](.github/workflows/release.yml), which
builds the image in the cluster's pipeline; a pull request in sonic-k8s-cluster then sets the chart's
tag. kronus-backend's `docs/DEPLOY.md` has the whole setup and release procedure.
