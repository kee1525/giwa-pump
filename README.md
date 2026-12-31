# GIWA PUMP

Preview-first token launchpad for **GIWA Sepolia** (chain ID **91342**), built with the
pinned Ammora SDK **`@ammora-protocol/sdk@0.4.4`** and its reviewed auto-route V4
deployment catalog (`giwaSepoliaAutoRouteDeployment`, slot `v4-auto-route-20260917`).

Features:

- Wallet connection (EIP-1193 injected wallet) with chain check / switch / add-network
  for GIWA Sepolia, address + ETH balance display.
- Launch fee presets verified on-chain (see below); preferred owner fee **1.5%**.
- Token creation through the pinned LaunchFactory under an enabled Config
  (`buildCreateAmmoraV4Launch`), with Config verification against the Registry.
- Bonding-curve market view, exact-input buy/sell quotes and swap plans
  (`AmmoraV4LaunchCurveClient`), including fill classification
  (full / graduation-boundary / partial / terminal-dust), curve fee and
  slippage minimum-out.
- Graduation view: progress toward the migration quote threshold, ready/migrated
  state, canonical pool, and a migration transaction preview when ready.
- **Preview-first safety:** every action first renders a transaction plan
  (chain, contract, function, arguments, value, expected fees, minimum output,
  approval steps). Nothing is sent to the wallet until the operator ticks the
  review box and presses **Confirm & sign in wallet**.

> Testnet software. Ammora SDK 0.4.4 is beta; GIWA Sepolia ETH has no monetary
> value. Never use a mainnet wallet or real funds with this page.

## Pinned deployment (from the SDK catalog)

| Contract | Address |
| --- | --- |
| Launch Factory | `0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA` |
| Config Registry | `0x6d043014972b87406C4757a5f2d655A24e0b0aF9` |
| Fee Policy | `0x17B44C14F640fD429740FA3220f47a567c62725C` |
| Graduation Adapter | `0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263` |
| Native Router | `0xade9E6dEF440E05640ed07c4a701C238B9FB66a8` |
| WETH (quote token) | `0x4200000000000000000000000000000000000006` |
| RPC | `https://sepolia-rpc.giwa.io` |
| Explorer | `https://sepolia-explorer.giwa.io` |

## Fees: is 1.5% supported?

Yes. A launch Config sets its trading fee as `cliffFeeBps`. Scanning every enabled
Config in the pinned Registry on 31 Dec 2026 (335 enabled of 339 registered) found
these presets in use:

| Fee | bps | Enabled configs |
| --- | ---: | ---: |
| 0.5% | 50 | 7 |
| 0.85% | 85 | 2 |
| 1% | 100 | 162 |
| 1.25% | 125 | 52 |
| **1.5% (preferred)** | **150** | **63** |
| 2% | 200 | 4 |
| 2.5% | 250 | 36 |

(Extreme outliers at 7.5%–50% also exist and are deliberately not offered.)
The UI lets the operator pick any preset above, then requires an enabled Config
whose `cliffFeeBps` matches the pick exactly — it will not silently launch at a
different fee. Of each trading fee, the protocol keeps 20%; the rest splits between
Creator and Partner (launchpad) by the Config's `creatorShareOfNonProtocolBps`.
The fee panel previews that split with the SDK's
`previewAmmoraLaunchFeeDistribution`.

**Important:** launching under somebody else's Config sends partner fees and LP
shares to that Config's recipients. The UI warns when the Config owner is not the
connected wallet. To run GIWA PUMP as your own launchpad, register your own Config
first (operator wallet = Config owner, your partner/leftover recipients, your fee
preset), following the official guide:
<https://docs.ammora.org/guides/launchpad> — then enter your Config ID in the page.

## Local setup

Requirements: Node 22 or 24, npm.

```bash
cd giwa-pump
npm install --save-exact @ammora-protocol/sdk@0.4.4   # already pinned in package.json
npm install        # installs viem 2.55.18 + esbuild (dev)
npm run build      # bundles src/app.mjs -> app.js
npm run serve      # http://127.0.0.1:4173
```

Open <http://127.0.0.1:4173> in a browser with an injected wallet
(e.g. MetaMask / OKX Wallet browser). Any static host works too — deploy
`index.html`, `style.css` and the built `app.js` together.

Read-only live check (no wallet needed):

```bash
npm run read-live                       # deployment, fee-preset scan, example curve quote
npm run read-live -- 0xYourCurveAddress # same, for a specific curve
```

## Testnet walkthrough

1. **Fund a testnet wallet.** Request GIWA Sepolia test ETH from
   <https://faucet.giwa.io>. Use a throwaway wallet; never import a mainnet seed
   into a test page.
2. **Connect.** Press *Connect wallet*; approve the connection and the switch to
   GIWA Sepolia (91342). Your address and ETH balance appear in the header.
3. **Pick a fee preset.** 1.5% is preselected. The panel shows how a 1 ETH trade's
   fee would split at that preset.
4. **Choose a Config.** Press *Find enabled Config at selected fee* to locate an
   enabled Config at your preset, or enter your own registered Config ID and press
   *Verify Config*. Check the partner recipient, creation fee, supply and
   graduation threshold in the summary. Heed the warning if the Config is not yours.
5. **Create a token.** Enter name, symbol and (optionally) a metadata URI, then
   *Preview creation*. Review the plan (factory, Config, value = pool creation
   fee, simulation result), tick the review box, and *Confirm & sign in wallet*.
   After confirmation, find your curve address from the transaction's
   `LaunchCreated` event in the explorer.
6. **Load the market.** Paste the curve address and press *Load market*. You get
   token/quote symbols, status, current fee, reserves and the graduation bar.
   A sample curve that was trading on 31 Dec 2026 is prefilled.
7. **Quote, then trade.** Curve trades settle in the quote token (WETH), so wrap
   some test ETH to WETH first if your WETH balance is zero. Choose Buy/Sell,
   enter an amount and slippage, press *Get quote* and read the expected out,
   minimum out, curve fee and fill kind. *Preview trade plan* builds the exact
   steps (an exact-amount approval first if your allowance is short, then the
   swap). Confirm only if the plan matches the quote. Terminal-dust and partial
   fills are blocked from signing.
8. **Graduation.** The bar tracks quote reserve vs the migration threshold. At
   the boundary, a final buy may consume only part of the input and return the
   rest (`graduation-boundary`). When the curve is *Ready to migrate*,
   *Preview migration* shows the permissionless `migrate()` plan; confirm it to
   create the graduation pool, then trade on the canonical pool.
9. **Fees.** Creator/Partner launch fees accumulate in the curve's FeeVault and
   are claimed by each entitled wallet (see the official guide's fee-claim steps).

## Project layout

```
index.html          page structure
style.css           styling (mobile-friendly, dark)
src/app.mjs         all logic (SDK + viem, preview-first)
app.js              built bundle (npm run build)
scripts/serve.mjs   local static server
scripts/read-live.mjs  read-only deployment / fee / quote check
```

## Limits / not verified

- Docs at docs.ammora.org still describe SDK 0.4.3; this app pins 0.4.4 per the
  project brief. API shapes used here were verified against the installed 0.4.4
  types and live read-only calls (Config scan, curve state, quote, swap plan).
- No transaction was signed or sent while building this app; creation, approval,
  swap and migration paths are preview-verified (calldata builders + `eth_call`
  simulation where a wallet is connected), not broadcast-verified.
- ETH-native one-transaction buys via the Graph Router are not wired up; trades
  use the curve's quote token (WETH) directly, as the docs recommend when no
  verified ETH route is configured.
- Registering a brand-new Config (curve segments, graduation economics) is an
  operator task done with the official examples, not from this page.
