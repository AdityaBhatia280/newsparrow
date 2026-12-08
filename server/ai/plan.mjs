// The AI helpers (Ask Sparrow, the answer coach, the extension's application helper) are only for people whose publik
// account can pay for AI: a plan, credit, or their own key. Others get a clear refusal before any AI call.
import { fail } from "../http.mjs";
import { keyFor } from "../publik/publik.server.mjs";
import { ownKeyFor } from "../publik/store.mjs";
import { walletSummary } from "../publik/wallet.mjs";

export async function requirePlan(ctx, feature = "This") {
  if (await ownKeyFor(ctx.db, ctx.user.id)) return;
  const key = await keyFor(ctx.user.id);
  const wallet = key ? await walletSummary(key).catch(() => ({ reachable: false })) : { reachable: false };
  // If publik can't be reached, the AI call itself answers (a 402 shows publik's message and one link).
  if (wallet.reachable && !wallet.hasPlan)
    fail(403, `${feature} needs a publik plan. Get one on publik, or add your own publik key in Settings.`, { code: "needs_plan", topUpUrl: wallet.topUpUrl || null });
}
