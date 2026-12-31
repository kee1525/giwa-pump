// GIWA PUMP — preview-first token launchpad for GIWA Sepolia (chain 91342).
// Built with the pinned Ammora SDK (@ammora-protocol/sdk@0.4.4):
// deployment addresses come from giwaSepoliaAutoRouteDeployment, quotes and
// swap plans from AmmoraV4LaunchCurveClient, token creation calldata from
// buildCreateAmmoraV4Launch, fee splits from previewAmmoraLaunchFeeDistribution.
// No transaction is sent to the wallet until the operator reviews the plan
// panel and explicitly confirms.
import {
  giwaSepoliaAutoRouteDeployment as deployment,
  AmmoraV4LaunchCurveClient,
  classifyAmmoraV4ExactInputFill,
  previewAmmoraLaunchFeeDistribution,
  buildCreateAmmoraV4Launch,
  ammoraLaunchConfigRegistryV4Abi,
} from "@ammora-protocol/sdk";
import {
  createPublicClient, http, defineChain, parseUnits, formatUnits,
  erc20Abi, encodeFunctionData, isAddress,
} from "viem";

const chainDef = deployment.chain; // { id: 91342, name, rpcUrls, blockExplorerUrl, nativeCurrency }
const EXPLORER = chainDef.blockExplorerUrl;
const REGISTRY = deployment.contracts.launch.configRegistry;
const FACTORY = deployment.contracts.launch.factory;
const FEE_POLICY = deployment.contracts.launch.feePolicy;
const WETH = deployment.contracts.tokens.wrappedNative;

const giwaSepolia = defineChain({
  id: chainDef.id,
  name: chainDef.name,
  nativeCurrency: chainDef.nativeCurrency,
  rpcUrls: { default: { http: chainDef.rpcUrls } },
  blockExplorers: { default: { name: "GIWA Sepolia Explorer", url: EXPLORER } },
});
const publicClient = createPublicClient({ chain: giwaSepolia, transport: http() });

const $ = (id) => document.getElementById(id);
const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "—");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (wei, dec = 18, max = 8) => {
  const n = Number(formatUnits(wei, dec));
  return n.toLocaleString("en-US", { maximumFractionDigits: max });
};
const rows = (pairs) => pairs.map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join("");

// ---------- Deployment card ----------
$("slot").textContent = deployment.slot;
$("contracts").innerHTML = [
  ["Launch Factory", FACTORY],
  ["Config Registry", REGISTRY],
  ["Fee Policy", FEE_POLICY],
  ["Graduation Adapter", deployment.contracts.launch.graduationAdapter],
  ["Native Router", deployment.contracts.routers.native],
  ["WETH (quote)", WETH],
].map(([label, addr]) =>
  `<div class="contract"><span>${label}</span><a href="${EXPLORER}/address/${addr}" target="_blank" rel="noopener">${short(addr)}</a></div>`
).join("");

async function refreshBlock() {
  try { $("block").textContent = Number(await publicClient.getBlockNumber()).toLocaleString("en-US"); }
  catch { $("block").textContent = "unavailable"; }
}
refreshBlock();
setInterval(refreshBlock, 15000);

// ---------- Fee presets ----------
// Supported presets observed on-chain 31 Dec 2026 by scanning every enabled
// Config in the pinned Registry (335 enabled): cliffFeeBps values in use.
// The preferred 1.5% (150 bps) is supported — 63 enabled configs use it.
const FEE_PRESETS = [
  { bps: 50, configs: 7 }, { bps: 85, configs: 2 }, { bps: 100, configs: 162 },
  { bps: 125, configs: 52 }, { bps: 150, configs: 63 }, { bps: 200, configs: 4 },
  { bps: 250, configs: 36 },
];
const PREFERRED_BPS = 150;
let selectedFeeBps = PREFERRED_BPS;

function renderPresets() {
  $("feePresets").innerHTML = FEE_PRESETS.map((p) =>
    `<button type="button" class="preset${p.bps === selectedFeeBps ? " selected" : ""}" data-bps="${p.bps}">
       ${(p.bps / 100).toFixed(2).replace(/0$/, "")}%${p.bps === PREFERRED_BPS ? " ★ preferred" : ""}
       <small>${p.bps} bps · ${p.configs} enabled configs</small>
     </button>`).join("");
  document.querySelectorAll(".preset").forEach((el) =>
    el.addEventListener("click", () => { selectedFeeBps = Number(el.dataset.bps); renderPresets(); renderFeeSplit(); }));
}
function renderFeeSplit() {
  const creatorBps = Math.round(Number($("creatorShare").value) * 100);
  $("creatorShareOut").textContent = `${$("creatorShare").value}%`;
  const feeOnOneEth = (10n ** 18n) * BigInt(selectedFeeBps) / 10000n;
  const b = previewAmmoraLaunchFeeDistribution(feeOnOneEth, creatorBps, false);
  $("feeBreakdown").innerHTML = rows([
    ["Trading fee on 1 ETH trade", `${fmt(feeOnOneEth)} ETH (${selectedFeeBps / 100}%)`],
    ["Protocol (20% of fee)", `${fmt(b.protocolFeeNet)} ETH`],
    ["Creator", `${fmt(b.creatorFee)} ETH`],
    ["Partner (launchpad)", `${fmt(b.partnerFee)} ETH`],
  ]);
}
$("creatorShare").addEventListener("input", renderFeeSplit);
renderPresets();
renderFeeSplit();

// ---------- Wallet ----------
let account = null;
async function ensureChain(eth) {
  const hexId = "0x" + chainDef.id.toString(16);
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (e) {
    if (e && e.code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: hexId, chainName: chainDef.name, nativeCurrency: chainDef.nativeCurrency, rpcUrls: chainDef.rpcUrls, blockExplorerUrls: [EXPLORER] }],
      });
    } else throw e;
  }
}
async function refreshBalance() {
  if (!account) return;
  try { $("balance").textContent = `${fmt(await publicClient.getBalance({ address: account }))} ETH`; }
  catch { $("balance").textContent = "unavailable"; }
}
$("connect").addEventListener("click", async () => {
  const eth = window.ethereum;
  if (!eth) { $("wallet").textContent = "No wallet found — open in a wallet browser."; return; }
  try {
    const accounts = await eth.request({ method: "eth_requestAccounts" });
    await ensureChain(eth);
    account = accounts[0];
    $("wallet").textContent = short(account);
    $("connect").textContent = "Connected";
    refreshBalance();
  } catch { $("wallet").textContent = "Connection rejected"; }
});

// ---------- Transaction plan panel (preview -> explicit confirm) ----------
let pendingPlan = null; // { title, steps: [{label, tx:{to,data,value}}] }
function showPlan(title, summaryHtml, steps) {
  pendingPlan = { title, steps };
  $("planBody").innerHTML = summaryHtml;
  $("planResult").innerHTML = "";
  $("planAck").checked = false;
  $("confirmPlan").disabled = true;
  $("planCard").hidden = false;
  $("planCard").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("planAck").addEventListener("change", () => { $("confirmPlan").disabled = !$("planAck").checked; });
$("cancelPlan").addEventListener("click", () => { pendingPlan = null; $("planCard").hidden = true; });
$("confirmPlan").addEventListener("click", async () => {
  if (!pendingPlan) return;
  const eth = window.ethereum;
  if (!eth || !account) { $("planResult").innerHTML = `<span class="err">Connect your wallet first.</span>`; return; }
  $("confirmPlan").disabled = true;
  try {
    await ensureChain(eth);
    const hashes = [];
    for (const step of pendingPlan.steps) {
      $("planResult").innerHTML = `Waiting for wallet: <b>${esc(step.label)}</b>…`;
      const hash = await eth.request({
        method: "eth_sendTransaction",
        params: [{ from: account, to: step.tx.to, data: step.tx.data, value: "0x" + (step.tx.value ?? 0n).toString(16) }],
      });
      hashes.push([step.label, hash]);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`${step.label} reverted (${hash})`);
    }
    $("planResult").innerHTML = `<span class="ok">Confirmed on GIWA Sepolia.</span>` +
      hashes.map(([label, h]) => `<div class="row"><span>${esc(label)}</span><a href="${EXPLORER}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a></div>`).join("");
    pendingPlan = null;
    refreshBalance();
  } catch (e) {
    $("planResult").innerHTML = `<span class="err">Stopped: ${esc(e.shortMessage || e.message || e)}</span>
      <br>Nothing further was sent. Re-quote / re-preview before retrying.`;
    $("confirmPlan").disabled = false;
  }
});
const planSummary = (pairs, steps) => rows(pairs) +
  steps.map((s, i) => `<p class="muted">Step ${i + 1}: ${esc(s.label)} → <code>${s.tx.to}</code>
    · value ${fmt(s.tx.value ?? 0n)} ETH · calldata ${s.tx.data.slice(0, 18)}… (${(s.tx.data.length - 2) / 2} bytes)</p>`).join("");

// ---------- Config lookup / verification ----------
let verifiedConfig = null; // { id, config, identity }
async function readConfig(id) {
  const [config, enabled, identity] = await Promise.all([
    publicClient.readContract({ address: REGISTRY, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "get", args: [id] }),
    publicClient.readContract({ address: REGISTRY, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "enabled", args: [id] }),
    publicClient.readContract({ address: REGISTRY, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "getIdentity", args: [id] }),
  ]);
  return { id, config, enabled, identity };
}
function describeConfig(v) {
  const c = v.config;
  const feeMatch = c.cliffFeeBps === selectedFeeBps;
  return rows([
    ["Config ID", v.id.toString()],
    ["Enabled", v.enabled ? "yes" : "NO"],
    ["Trading fee (cliffFeeBps)", `${c.cliffFeeBps} bps (${c.cliffFeeBps / 100}%) ${feeMatch ? "✓ matches preset" : "✗ differs from selected preset"}`],
    ["Creator share of non-protocol", `${c.creatorShareOfNonProtocolBps / 100}%`],
    ["Pool creation fee", `${fmt(c.poolCreationFee)} ETH`],
    ["Token decimals / total supply", `${c.tokenDecimals} / ${fmt(c.totalSupply, c.tokenDecimals, 0)}`],
    ["Quote token", short(c.quoteToken) + (c.quoteToken.toLowerCase() === WETH.toLowerCase() ? " (WETH)" : "")],
    ["Partner recipient (fees/LP)", short(c.partnerRecipient)],
    ["Config owner", short(v.identity.owner)],
    ["Graduation quote threshold", `${fmt(c.migrationQuoteThreshold)} quote`],
  ]) + (account && v.identity.owner.toLowerCase() !== account.toLowerCase()
    ? `<p class="warn">⚠ This Config belongs to another operator. Partner fees and LP shares will go to its recipients, not to you.</p>` : "");
}
$("verifyConfig").addEventListener("click", async () => {
  const id = BigInt($("configId").value || "0");
  if (id <= 0n) { $("configInfo").innerHTML = `<span class="err">Enter a Config ID first.</span>`; return; }
  $("configInfo").textContent = "Reading Config from Registry…";
  try {
    verifiedConfig = await readConfig(id);
    $("configInfo").innerHTML = describeConfig(verifiedConfig);
  } catch (e) {
    verifiedConfig = null;
    $("configInfo").innerHTML = `<span class="err">Config read failed: ${esc(e.shortMessage || e.message)}</span>`;
  }
});
$("findConfig").addEventListener("click", async () => {
  $("configInfo").textContent = `Scanning Registry for an enabled ${selectedFeeBps} bps Config…`;
  try {
    const next = Number(await publicClient.readContract({ address: REGISTRY, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "nextConfigId" }));
    // Newest first, bounded batches; stop at the first enabled match.
    for (let hi = next - 1; hi >= 1; hi -= 25) {
      const ids = Array.from({ length: Math.min(25, hi) }, (_, i) => BigInt(hi - i));
      const found = await Promise.all(ids.map(async (id) => {
        try { const v = await readConfig(id); return v.enabled && v.config.cliffFeeBps === selectedFeeBps ? v : null; }
        catch { return null; }
      }));
      const hit = found.find(Boolean);
      if (hit) {
        verifiedConfig = hit;
        $("configId").value = hit.id.toString();
        $("configInfo").innerHTML = describeConfig(hit);
        return;
      }
    }
    $("configInfo").innerHTML = `<span class="err">No enabled Config at ${selectedFeeBps} bps found.</span>`;
  } catch (e) {
    $("configInfo").innerHTML = `<span class="err">Scan failed: ${esc(e.shortMessage || e.message)}</span>`;
  }
});

// ---------- Token creation preview ----------
$("previewCreate").addEventListener("click", async () => {
  const name = $("tokenName").value.trim();
  const symbol = $("tokenSymbol").value.trim();
  const id = BigInt($("configId").value || "0");
  if (!name || !symbol || id <= 0n) {
    $("configInfo").innerHTML = `<span class="err">Name, symbol and a verified Config ID are required.</span>`;
    return;
  }
  try {
    if (!verifiedConfig || verifiedConfig.id !== id) verifiedConfig = await readConfig(id);
    const { config, enabled } = verifiedConfig;
    if (!enabled) throw new Error(`Config ${id} is disabled`);
    if (config.cliffFeeBps !== selectedFeeBps)
      throw new Error(`Config fee ${config.cliffFeeBps} bps does not match selected preset ${selectedFeeBps} bps — pick the matching preset or another Config`);
    const metadataURI = $("metadataURI").value.trim() ||
      "data:application/json," + encodeURIComponent(JSON.stringify({ name, symbol, description: "Launched with GIWA PUMP on GIWA Sepolia" }));
    const tx = buildCreateAmmoraV4Launch(
      { name, symbol, metadataURI, creatorMetadataURI: "", tokenDecimals: config.tokenDecimals },
      id, config.poolCreationFee);
    let sim = "not simulated (connect wallet to simulate)";
    if (account) {
      try {
        await publicClient.call({ account, to: FACTORY, data: tx.data, value: tx.value });
        sim = "eth_call simulation passed";
      } catch (e) { sim = "simulation reverted: " + (e.shortMessage || e.message); }
    }
    const steps = [{ label: `Create token ${symbol} under Config ${id}`, tx: { to: FACTORY, data: tx.data, value: tx.value } }];
    showPlan("Create token", planSummary([
      ["Action", `Create ${esc(name)} (${esc(symbol)}) + bonding curve`],
      ["Chain", `${chainDef.name} (${chainDef.id})`],
      ["Contract", `LaunchFactory ${short(FACTORY)}`],
      ["Function", "createLaunch (SDK buildCreateAmmoraV4Launch)"],
      ["Config", `${id} · fee ${config.cliffFeeBps} bps (${config.cliffFeeBps / 100}%) · creator share ${config.creatorShareOfNonProtocolBps / 100}%`],
      ["Value sent", `${fmt(tx.value)} ETH (pool creation fee)`],
      ["Expected fees", `trading fee ${config.cliffFeeBps / 100}% per trade; protocol keeps 20% of it`],
      ["Simulation", esc(sim)],
    ], steps), steps);
  } catch (e) {
    $("configInfo").innerHTML = `<span class="err">${esc(e.shortMessage || e.message)}</span>`;
  }
});

// ---------- Market / quote / trade / graduation ----------
const STATUS = { 0: "Inactive / pending", 1: "Trading on bonding curve", 2: "Ready to migrate (graduation reached)", 3: "Migrated (graduated)" };
let market = null; // { curve, client, state, baseMeta, quoteMeta }
async function tokenMeta(addr) {
  const [symbol, decimals] = await Promise.all([
    publicClient.readContract({ address: addr, abi: erc20Abi, functionName: "symbol" }).catch(() => "?"),
    publicClient.readContract({ address: addr, abi: erc20Abi, functionName: "decimals" }).catch(() => 18),
  ]);
  return { symbol, decimals: Number(decimals) };
}
$("loadMarket").addEventListener("click", async () => {
  const curve = $("curve").value.trim();
  if (!isAddress(curve)) { $("marketInfo").innerHTML = `<span class="err">Enter a valid curve address.</span>`; return; }
  $("marketInfo").textContent = "Loading curve state…";
  try {
    const client = new AmmoraV4LaunchCurveClient(publicClient, curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
    const state = await client.getState();
    const [baseMeta, quoteMeta, progress] = await Promise.all([
      tokenMeta(state.baseToken), tokenMeta(state.quoteToken),
      client.getMigrationProgressAtBlock(state.asOfBlock),
    ]);
    market = { curve, client, state, baseMeta, quoteMeta, progress };
    $("marketInfo").innerHTML = rows([
      ["Token", `${esc(baseMeta.symbol)} ${short(state.baseToken)}`],
      ["Quote token", `${esc(quoteMeta.symbol)} ${short(state.quoteToken)}`],
      ["Status", STATUS[state.status] ?? `status ${state.status}`],
      ["Config ID", state.configId.toString()],
      ["Current fee", `${state.currentFeeBps} bps (${state.currentFeeBps / 100}%)`],
      ["Curve reserves", `${fmt(state.baseReserve, baseMeta.decimals, 2)} ${esc(baseMeta.symbol)} · ${fmt(state.quoteReserve, quoteMeta.decimals)} ${esc(quoteMeta.symbol)}`],
      ["Creator", short(state.creator)],
      ["As of block", state.asOfBlock.toString()],
    ]);
    const pct = Math.min(100, progress.progressBps / 100);
    $("gradBar").style.width = pct + "%";
    $("gradInfo").innerHTML = rows([
      ["Graduation progress", `${pct.toFixed(2)}%`],
      ["Quote reserve / target", `${fmt(progress.current, quoteMeta.decimals)} / ${fmt(progress.target, quoteMeta.decimals)} ${esc(quoteMeta.symbol)}`],
      ["Ready to migrate", progress.ready ? "yes" : "no"],
      ["Migrated", progress.migrated ? `yes — pool ${short(progress.canonicalPool)}` : "no"],
    ]);
    $("previewMigrate").disabled = !progress.ready || progress.migrated;
  } catch (e) {
    market = null;
    $("marketInfo").innerHTML = `<span class="err">Market load failed: ${esc(e.shortMessage || e.message)}</span>`;
  }
});

async function getQuote() {
  if (!market) throw new Error("Load a market first");
  const buy = $("side").value === "buy";
  const inMeta = buy ? market.quoteMeta : market.baseMeta;
  const outMeta = buy ? market.baseMeta : market.quoteMeta;
  const amountIn = parseUnits($("amountIn").value || "0", inMeta.decimals);
  if (amountIn <= 0n) throw new Error("Enter an amount above zero");
  const quote = await market.client.quoteExactInput(amountIn, !buy);
  const fill = classifyAmmoraV4ExactInputFill(quote, !buy);
  const slippageBps = Number($("slippage").value || "100");
  const minOut = quote.amountOut * BigInt(10000 - slippageBps) / 10000n;
  return { buy, inMeta, outMeta, amountIn, quote, fill, slippageBps, minOut };
}
function describeQuote(q) {
  const price = Number(formatUnits(q.quote.amountOut, q.outMeta.decimals)) /
    Number(formatUnits(q.amountIn, q.inMeta.decimals));
  return rows([
    ["Side", q.buy ? `Buy ${esc(q.baseSymbol ?? q.outMeta.symbol)}` : `Sell ${esc(q.inMeta.symbol)}`],
    ["Amount in", `${fmt(q.amountIn, q.inMeta.decimals)} ${esc(q.inMeta.symbol)}`],
    ["Expected out", `${fmt(q.quote.amountOut, q.outMeta.decimals)} ${esc(q.outMeta.symbol)}`],
    ["Minimum out (slippage floor)", `${fmt(q.minOut, q.outMeta.decimals)} ${esc(q.outMeta.symbol)} @ ${q.slippageBps} bps`],
    ["Curve fee included", `${fmt(q.quote.fee, q.inMeta.decimals)} ${esc(q.inMeta.symbol)}`],
    ["Unused input returned", `${fmt(q.quote.amountLeft, q.inMeta.decimals)} ${esc(q.inMeta.symbol)}`],
    ["Effective price", `${price.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${esc(q.outMeta.symbol)} per ${esc(q.inMeta.symbol)}`],
    ["Fill", q.fill.kind],
    ["Quote block", q.quote.asOfBlock.toString()],
  ]) + (q.fill.kind === "terminal-dust"
    ? `<p class="err">Terminal dust: this buy would return zero. Do not sign; change the amount.</p>` : "")
    + (q.fill.kind === "graduation-boundary"
      ? `<p class="warn">Graduation boundary: only part of the input is consumed, the rest returns. Migration is a separate transaction after this fill.</p>` : "")
    + (q.fill.kind === "partial"
      ? `<p class="warn">Partial fill. GIWA PUMP keeps ordinary orders strict — reduce the amount or refresh.</p>` : "");
}
$("quoteBtn").addEventListener("click", async () => {
  $("quoteInfo").textContent = "Quoting…";
  try { $("quoteInfo").innerHTML = describeQuote(await getQuote()); }
  catch (e) { $("quoteInfo").innerHTML = `<span class="err">Quote failed: ${esc(e.shortMessage || e.message)}</span>`; }
});

$("previewSwap").addEventListener("click", async () => {
  try {
    if (!account) throw new Error("Connect your wallet first — the plan needs a recipient");
    const q = await getQuote();
    if (q.fill.kind === "terminal-dust" || q.fill.kind === "partial")
      throw new Error(`Fill is ${q.fill.kind}; signing is blocked. Change the amount and re-quote.`);
    const plan = await market.client.planSwapExactInput({
      includedAmountIn: q.amountIn,
      baseForQuote: !q.buy,
      allowPartialFill: q.fill.allowPartialFill,
      slippageBps: q.slippageBps,
      recipient: account,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 1200),
    });
    const steps = [];
    const req = plan.approvalRequirement;
    if (req && req.amount > 0n) {
      const allowance = await publicClient.readContract({
        address: req.token, abi: erc20Abi, functionName: "allowance", args: [account, req.spender],
      }).catch(() => 0n);
      if (allowance < req.amount) {
        steps.push({
          label: `Approve exactly ${fmt(req.amount, q.inMeta.decimals)} ${q.inMeta.symbol} to curve`,
          tx: { to: req.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [req.spender, req.amount] }), value: 0n },
        });
      }
    }
    steps.push({ label: `${q.buy ? "Buy" : "Sell"} on bonding curve`, tx: plan.transaction });
    $("quoteInfo").innerHTML = describeQuote(q);
    showPlan("Trade", planSummary([
      ["Action", q.buy ? "Buy on bonding curve" : "Sell on bonding curve"],
      ["Chain", `${chainDef.name} (${chainDef.id})`],
      ["Curve", short(market.curve)],
      ["Amount in", `${fmt(q.amountIn, q.inMeta.decimals)} ${esc(q.inMeta.symbol)}`],
      ["Expected / minimum out", `${fmt(plan.quote.amountOut, q.outMeta.decimals)} / ${fmt(plan.quote.minimumAmountOut, q.outMeta.decimals)} ${esc(q.outMeta.symbol)}`],
      ["Expected curve fee", `${fmt(plan.quote.fee, q.inMeta.decimals)} ${esc(q.inMeta.symbol)}`],
      ["Recipient", short(account)],
      ["Deadline", "20 minutes from plan"],
    ], steps), steps);
  } catch (e) {
    $("quoteInfo").innerHTML = `<span class="err">${esc(e.shortMessage || e.message)}</span>`;
  }
});

$("previewMigrate").addEventListener("click", async () => {
  try {
    if (!market) throw new Error("Load a market first");
    const plan = await market.client.planMigrate();
    const steps = [{ label: "Migrate curve liquidity to graduation pool", tx: plan.transaction }];
    showPlan("Migrate", planSummary([
      ["Action", "Graduation migration (permissionless)"],
      ["Chain", `${chainDef.name} (${chainDef.id})`],
      ["Curve", short(market.curve)],
      ["As of block", plan.asOfBlock.toString()],
    ], steps), steps);
  } catch (e) {
    $("gradInfo").innerHTML = `<span class="err">Migration preview failed: ${esc(e.shortMessage || e.message)}</span>`;
  }
});
