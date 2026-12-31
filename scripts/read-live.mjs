// Read-only live check (no wallet, no signing):
//   npm run read-live -- [curveAddress]
// Prints the pinned deployment, Registry fee-preset scan summary, and a
// bonding-curve state + quote + graduation progress for the given curve.
import {
  giwaSepoliaAutoRouteDeployment as deployment,
  AmmoraV4LaunchCurveClient,
  classifyAmmoraV4ExactInputFill,
  ammoraLaunchConfigRegistryV4Abi,
} from "@ammora-protocol/sdk";
import { createPublicClient, http, defineChain } from "viem";

const d = deployment;
const chain = defineChain({
  id: d.chain.id, name: d.chain.name, nativeCurrency: d.chain.nativeCurrency,
  rpcUrls: { default: { http: d.chain.rpcUrls } },
});
const client = createPublicClient({ chain, transport: http() });
const curve = process.argv[2] || "0x2aa6A4ecec44eA8D901e8e209c3D2ed71D8469a1";

console.log("chain", d.chain.id, d.chain.name, "slot", d.slot);
console.log("factory", d.contracts.launch.factory);
console.log("registry", d.contracts.launch.configRegistry);
console.log("feePolicy", d.contracts.launch.feePolicy);
console.log("block", (await client.getBlockNumber()).toString());

const next = Number(await client.readContract({
  address: d.contracts.launch.configRegistry,
  abi: ammoraLaunchConfigRegistryV4Abi, functionName: "nextConfigId",
}));
const fees = new Map(); let enabled = 0;
for (let s = 1; s < next; s += 25) {
  const ids = Array.from({ length: Math.min(25, next - s) }, (_, i) => BigInt(s + i));
  const res = await Promise.all(ids.map(async (id) => {
    try {
      const [cfg, en] = await Promise.all([
        client.readContract({ address: d.contracts.launch.configRegistry, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "get", args: [id] }),
        client.readContract({ address: d.contracts.launch.configRegistry, abi: ammoraLaunchConfigRegistryV4Abi, functionName: "enabled", args: [id] }),
      ]);
      return en ? cfg.cliffFeeBps : null;
    } catch { return null; }
  }));
  for (const f of res) if (f !== null) { enabled++; fees.set(f, (fees.get(f) || 0) + 1); }
}
console.log("configs enabled", enabled, "of", next - 1);
console.log("fee presets (bps:count)", [...fees.entries()].sort((a, b) => a[0] - b[0]).map(([f, n]) => `${f}:${n}`).join(" "));
console.log("preferred 150 bps (1.5%) supported:", (fees.get(150) || 0) > 0, `(${fees.get(150) || 0} enabled configs)`);

const curveClient = new AmmoraV4LaunchCurveClient(client, curve, {
  launchFactory: d.contracts.launch.factory, feePolicy: d.contracts.launch.feePolicy,
});
const state = await curveClient.getState();
console.log("curve", curve, "status", state.status, "config", state.configId.toString(),
  "feeBps", state.currentFeeBps, "quoteReserve", state.quoteReserve.toString(),
  "threshold", state.migrationQuoteThreshold.toString());
const progress = await curveClient.getMigrationProgressAtBlock(state.asOfBlock);
console.log("graduation progressBps", progress.progressBps, "ready", progress.ready, "migrated", progress.migrated);
if (state.status === 1) {
  const q = await curveClient.quoteExactInput(100000000000000n, false);
  console.log("quote buy 0.0001 quote -> amountOut", q.amountOut.toString(),
    "fee", q.fee.toString(), "fill", classifyAmmoraV4ExactInputFill(q, false).kind);
}
