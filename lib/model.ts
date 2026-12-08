// Launch Radar model, version orbit-2.
//
// One sealed DefiLlama snapshot in, one ranked board out. Every number on the
// board is derived from the snapshot's own fields only: TVL, the 7-day TVL
// change, the day DefiLlama began tracking the protocol (its age running with
// no token recorded), its category and its chain list. No protocol name is
// ever looked up, weighted or special-cased anywhere in this file.
//
// The implied launch value of one pre-token protocol is
//
//   implied = TVL x category_multiple x growth_multiplier
//                 x maturity_multiplier x diversity_multiplier
//
// rounded to whole dollars, with each multiplier rounded to 4 decimal places
// BEFORE the multiplication, so anyone can reproduce a row's implied value
// from the multipliers printed in that row's `model` object.
//
// Why each factor looks the way it does:
// - category_multiple: a token captures value through the fees its category
//   usually charges. Trading venues and chains capture the most per dollar of
//   TVL, lending and staking sit in the middle, and curator / allocator /
//   stablecoin wrappers capture the least, because most of their TVL is other
//   people's managed money rather than the protocol's own flow.
// - growth_multiplier: 7-day growth is real signal but noisy, so it enters
//   through a saturating curve, g / (35 + |g|), instead of linearly. A
//   protocol doubling in a week is not worth twice as much; the curve caps
//   the whole growth effect between about 0.81x and 1.25x.
// - maturity_multiplier: log-scaled in age. Surviving the first months with
//   no token is worth a lot; the difference between year 4 and year 5 is
//   worth little. The factor runs 0.78x for a brand-new listing to 1.20x at
//   five years. A protocol with no listed_at gets a neutral 540-day age for
//   this factor only, and its row still reports age_days as null.
// - diversity_multiplier: +1.8% per additional chain beyond the first, up to
//   six extra chains. A protocol already distributed across chains has more
//   users a launch can reach; the bonus is deliberately small so it can
//   never outrank a TVL gap.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelBreakdown {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  diversity_multiplier: number;
  age_days: number | null;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model_note: string;
  watchlist_size: number;
  watchlist: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export const MODEL_VERSION = 'orbit-2';

export const MODEL_NOTE =
  'implied = TVL x category multiple (0.28-0.62 by category) x growth multiplier ' +
  '(saturating curve on 7d TVL change, 0.81-1.25x) x maturity multiplier ' +
  '(log age, 0.78-1.20x) x chain-diversity multiplier (1.00-1.11x). ' +
  'Multipliers are rounded to 4 decimals before multiplying, so every row reproduces exactly.';

const GROWTH_FLOOR = -45;
const GROWTH_CAP = 90;
const MATURITY_CAP_DAYS = 1825;
const NEUTRAL_AGE_DAYS = 540;
const LIVE_ROWS = 24;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Whole days from listed_at to as_of, never negative; null when a date is missing or unreadable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(asOf + 'T00:00:00Z');
  const start = Date.parse(listedAt + 'T00:00:00Z');
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  const days = Math.floor((end - start) / DAY_MS);
  return days < 0 ? 0 : days;
}

/** The fee-capture multiple for a category string; the only place category affects value. */
export function categoryMultiple(category: string | null): number {
  if (category === null) return 0.32;
  const c = category.toLowerCase();
  if (c === 'chain') return 0.62;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual')) return 0.55;
  if (c.includes('prediction')) return 0.48;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 0.46;
  if (c.includes('staking') || c.includes('restaking') || c.includes('staking pool')) return 0.44;
  if (c.includes('launchpad') || c.includes('indexes') || c.includes('liquidity')) return 0.42;
  if (c.includes('yield')) return 0.4;
  if (c.includes('rwa')) return 0.38;
  if (c.includes('insurance')) return 0.36;
  if (c.includes('default') || c.includes('farm')) return 0.35;
  if (c.includes('basis')) return 0.34;
  if (c.includes('bridge')) return 0.33;
  if (c.includes('curator') || c.includes('allocator') || c.includes('cedefi')) return 0.3;
  if (c.includes('stablecoin')) return 0.28;
  if (c.includes('payments') || c.includes('card')) return 0.5;
  return 0.35;
}

/** Saturating growth factor: strong weeks help, parabolic weeks cannot dominate the board. */
export function growthMultiplier(change7d: number | null): { pct: number; mult: number } {
  const raw = typeof change7d === 'number' && Number.isFinite(change7d) ? change7d : 0;
  const pct = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, raw));
  return { pct, mult: round4(1 + 0.34 * (pct / (35 + Math.abs(pct)))) };
}

/** Log-age maturity factor between 0.78 and 1.20; unknown ages use the neutral 540 days. */
export function maturityMultiplier(age: number | null): number {
  const days = Math.min(age ?? NEUTRAL_AGE_DAYS, MATURITY_CAP_DAYS);
  return round4(0.78 + 0.42 * (Math.log1p(days) / Math.log1p(MATURITY_CAP_DAYS)));
}

/** Small distribution bonus for protocols already live on several chains. */
export function diversityMultiplier(chainCount: number): number {
  const extra = Math.min(Math.max(chainCount - 1, 0), 6);
  return round4(1 + extra * 0.018);
}

/** Score one protocol. Pure: same snapshot row in, same breakdown out, every run. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
): { implied: number; breakdown: ModelBreakdown } {
  const age = ageDays(asOf, p.listed_at);
  const base = categoryMultiple(p.category);
  const g = growthMultiplier(p.change_7d);
  const maturity = maturityMultiplier(age);
  const diversity = diversityMultiplier(p.chains.length);
  const implied = Math.max(1, Math.round(p.tvl_usd * base * g.mult * maturity * diversity));
  return {
    implied,
    breakdown: {
      base_multiple: base,
      growth_pct: g.pct,
      growth_multiplier: g.mult,
      maturity_multiplier: maturity,
      diversity_multiplier: diversity,
      age_days: age,
    },
  };
}

/** True when DefiLlama records no token for the protocol at all. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const WRAPPER_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/**
 * True when a pre-token protocol is its own product rather than a wrapper,
 * stake receipt, bridge copy or new version of something that already
 * trades. This mirrors the watchlist's own exclusions, applied to the whole
 * snapshot so the board can reach below the $50M floor.
 */
export function isOwnProduct(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ---------------------------------------------------------------- farm plans
//
// A farm plan is assembled from the protocol's category (which action its
// users actually perform), its first listed chain (where the position lives
// and what the fees look like), its TVL (how much capital a meaningful but
// safe test position needs) and its age (how long a position must be held to
// span several activity snapshots). Six steps, each naming the action, the
// money it ties up or burns, and the time it takes.

const HIGH_FEE_CHAINS = new Set(['Ethereum']);
const MID_FEE_CHAINS = new Set(['Binance', 'Tron', 'Bitcoin']);

function feeFor(chain: string): { perAction: number; label: string } {
  if (HIGH_FEE_CHAINS.has(chain)) return { perAction: 12, label: 'mainnet gas' };
  if (MID_FEE_CHAINS.has(chain)) return { perAction: 3, label: 'network fees' };
  return { perAction: 1, label: 'network fees' };
}

function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 500;
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 365) return 60;
  if (age < 1095) return 45;
  return 30;
}

interface CategoryActions {
  open: string;
  repeat: string;
}

function actionsFor(category: string | null, name: string, chain: string, capital: number): CategoryActions {
  const c = (category ?? '').toLowerCase();
  const usd = '$' + capital;
  if (c.includes('lend') || c.includes('collateral') || c.includes('uncollateralized')) {
    return {
      open: `Supply ${usd} of USDC to ${name} on ${chain}, then borrow about 30% of it back and repay within the same session so both sides of the market see the wallet`,
      repeat: `add or remove about 10% of the supplied amount, or roll the small borrow once`,
    };
  }
  if (c.includes('cdp')) {
    return {
      open: `Deposit ${usd} of collateral into a ${name} vault on ${chain} and mint a small amount of its stablecoin against it, keeping the collateral ratio above 200%`,
      repeat: `adjust the collateral by about 10% or repay and re-mint a small amount of the stablecoin`,
    };
  }
  if (c.includes('dex')) {
    return {
      open: `Swap about ${usd} through ${name} on ${chain} in two trades, then provide the proceeds as liquidity to its most active pool and keep the LP position open`,
      repeat: `make one swap of $20-50 through the same pool`,
    };
  }
  if (c.includes('derivative') || c.includes('perpetual')) {
    return {
      open: `Deposit ${usd} of USDC as margin on ${name} (${chain}) and open one small hedged position, half long and half short across two markets, so funding rather than price is the exposure`,
      repeat: `roll or resize the hedged position once, keeping the margin ratio above 300%`,
    };
  }
  if (c.includes('bridge')) {
    return {
      open: `Bridge ${usd} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the destination chain instead of bridging straight back`,
      repeat: `bridge a further $20-50 in the same direction`,
    };
  }
  if (c.includes('staking') || c.includes('restaking')) {
    return {
      open: `Stake ${usd} worth of the base asset through ${name} on ${chain} and keep the staking receipt token in the same wallet for the whole holding period`,
      repeat: `stake a further $20-50 or claim and re-stake any rewards`,
    };
  }
  if (c.includes('rwa')) {
    return {
      open: `Complete the onboarding ${name} asks for on ${chain} and mint ${usd} of its yield-bearing asset, holding it unencumbered in the farming wallet`,
      repeat: `mint a further $20-50 of the same asset or claim the periodic yield`,
    };
  }
  if (c.includes('insurance')) {
    return {
      open: `Buy ${usd} of cover from ${name} on ${chain} for the longest term offered and keep the policy active for the full holding period`,
      repeat: `extend the cover once or buy a second small policy on a different asset`,
    };
  }
  if (c.includes('prediction')) {
    return {
      open: `Fund ${name} with ${usd} on ${chain} and take one position in its most liquid market, sized so a total loss still leaves the wallet active`,
      repeat: `take one new small position in a different market`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) {
    return {
      open: `Deposit ${usd} of USDC into one ${name} vault on ${chain}, choosing the vault with the most depositors rather than the highest advertised yield, and keep the vault shares`,
      repeat: `deposit a further $20-50 into the same vault`,
    };
  }
  if (c.includes('basis')) {
    return {
      open: `Deposit ${usd} of USDC into ${name} on ${chain} to open its basis position and leave the hedge leg untouched for the whole holding period`,
      repeat: `add $20-50 to the same basis position`,
    };
  }
  if (c.includes('stablecoin')) {
    return {
      open: `Mint or deposit ${usd} of the stable asset through ${name} on ${chain} and hold the minted balance in the farming wallet instead of swapping out of it`,
      repeat: `mint or deposit a further $20-50 of the stable asset`,
    };
  }
  if (c.includes('chain') || c.includes('payments') || c.includes('card')) {
    return {
      open: `Fund a wallet on ${chain} with ${usd} through ${name}'s own onboarding and make two ordinary transfers or payments so the wallet has real usage, not one deposit`,
      repeat: `make one ordinary transfer or payment of $10-30`,
    };
  }
  return {
    open: `Deposit ${usd} of USDC into ${name} on ${chain} through its main app flow and keep the resulting position open in the farming wallet`,
    repeat: `deposit or withdraw about 10% of the position amount`,
  };
}

/** Keep every generated step inside the gate's 20..600 trimmed-character window. */
function fitStep(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= 600) return t.length >= 20 ? t : t + ' Keep the position open and log it.';
  return t.slice(0, 597).trimEnd() + '...';
}

/** Six concrete steps for one protocol, derived only from its snapshot fields. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const chainNote = p.chains.length > 1 ? ` (it also runs on ${p.chains.length - 1} other chain${p.chains.length > 2 ? 's' : ''}; farm it on ${chain} only, splitting across chains dilutes the record)` : '';
  const capital = capitalFor(p.tvl_usd);
  const fee = feeFor(chain);
  const hold = holdDaysFor(age);
  const acts = actionsFor(p.category, p.name, chain, capital);
  const weekly = fee.perAction + 1;
  return [
    fitStep(
      `Set up one fresh wallet for ${p.name} only, back up its seed phrase on paper, and fund it on ${chain} with $${capital + fee.perAction * 4} (the position plus a fee buffer). Cost: about $${fee.perAction * 2} in ${fee.label} to fund and approve. Time: 15 minutes.`,
    ),
    fitStep(
      `${acts.open}${chainNote}. Cost: $${capital} of capital stays in the position, plus about $${fee.perAction} in ${fee.label}. Time: 20 minutes including approvals.`,
    ),
    fitStep(
      `Once a week for the holding period, ${acts.repeat} on ${p.name}. Cost: about $${weekly} a week in ${fee.label} and gas for the repeat action. Time: 10 minutes a week.`,
    ),
    fitStep(
      `Hold the ${p.name} position untouched for at least ${hold} days so the wallet appears in several weekly activity snapshots, not one. Cost: the $${capital} stays locked and exposed to the protocol for ${hold} days. Time: ${hold} days, checked in 5 minutes twice a week.`,
    ),
    fitStep(
      `Every two weeks, re-check ${p.name}: confirm the app still lists the same contracts, TVL has not fallen more than 30% since entry, and no withdrawal pause is announced; exit within a day if any check fails. Cost: about $${fee.perAction} in ${fee.label} if you exit early. Time: 10 minutes per check.`,
    ),
    fitStep(
      `Keep a farm log for ${p.name}: wallet address, entry date, every transaction hash and the running total of fees (expect $${fee.perAction * 2 + weekly * Math.ceil(hold / 7)} all-in). When a token or points programme is announced, claim only through the protocol's own app, never a link from a message. Cost: nothing to log, never pay a claim fee. Time: 5 minutes a week.`,
    ),
  ];
}

// ---------------------------------------------------------------- the board

/** Parse and validate the sealed snapshot; throws SnapshotError on any shape problem. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot has no as_of date');
  }
  if (typeof o.source !== 'string' || o.source.length === 0) throw new SnapshotError('snapshot has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot has no usable floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot has no watchlist of slugs');
  }
  const protocols: SnapshotProtocol[] = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError('protocol ' + i + ' is not an object');
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new SnapshotError('protocol ' + i + ' lacks slug, name or tvl_usd');
    }
    const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const str = (x: unknown): string | null => (typeof x === 'string' ? x : null);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * Build the ranked board: every watchlist protocol (forced in, whatever the
 * filters say), plus the early finds: own-product pre-token protocols BELOW
 * the watchlist floor, ranked by implied value with deterministic
 * tie-breaks (implied value, then TVL, then slug) so two runs write
 * identical bytes.
 *
 * Why the early segment stops at the floor: above the floor, the house's
 * watchlist is the only snapshot-visible verdict on the wrapper question.
 * The watchlist rule also excludes protocols DefiLlama links to a parent
 * protocol, and parentProtocol is not one of the snapshot's ten fields, so
 * above the floor this model cannot tell an own product from a parent's
 * wrapper (a stablecoin wrapper or curator shell of a token that already
 * trades). Taking the watchlist itself as the above-floor segment keeps
 * every board row defensible from snapshot fields alone; below the floor
 * the category/name exclusions in isOwnProduct are the stated rule, and
 * finding those early rows is the radar's job.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter(
    (p) => watch.has(p.slug) || (isOwnProduct(p) && p.tvl_usd < snapshot.floor_usd),
  );
  const scored = chosen.map((p) => {
    const s = scoreProtocol(p, snapshot.as_of);
    return { p, implied: s.implied, breakdown: s.breakdown };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: [...s.p.chains],
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.breakdown.age_days,
    implied_value_usd: s.implied,
    model: s.breakdown,
    farm_steps: farmSteps(s.p, s.breakdown.age_days),
  }));
}

/** Token-bearing protocols, kept apart from the board: the market's values, not the model's. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: [...p.chains],
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** Board plus dashboard data, in one deterministic pass over the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model_note: MODEL_NOTE,
    watchlist_size: snapshot.watchlist.length,
    watchlist: [...snapshot.watchlist],
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    rows: board,
    live,
  };
  return { board, radar };
}

/** The data.js the dashboard loads: one assignment, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}

/** First reason the gate would refuse this board, or null when it passes the local checks. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return 'board has ' + board.length + ' rows, outside 100..4000';
  const seen = new Set<string>();
  for (const r of board) {
    if (seen.has(r.slug)) return 'duplicate slug ' + r.slug;
    seen.add(r.slug);
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return 'watchlist slug missing from board: ' + slug;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    if (byRank[i]!.rank !== i + 1) return 'ranks are not exactly 1..N at position ' + (i + 1);
    if (i > 0 && byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return 'implied value rises at rank ' + (i + 1);
    }
  }
  if (board.length >= 2 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) {
    return 'every row shares one implied value';
  }
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) {
    if (!validSlugs.has(r.slug)) return 'slug not in snapshot: ' + r.slug;
    if (!r.name) return 'empty name on ' + r.slug;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return 'implied value out of range on ' + r.slug;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return r.slug + ' has ' + r.farm_steps.length + ' farm steps';
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return r.slug + ' has a farm step of ' + len + ' characters';
    }
  }
  return null;
}
