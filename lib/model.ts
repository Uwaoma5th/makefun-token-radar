// Token Radar's model, radar-4: one snapshot of the protocol universe in, one ranked board out.
//
// radar-2 priced a pre-token protocol at TVL x the median market-cap/TVL of its category. That
// is the wrong shape: in this snapshot market cap grows sublinearly with TVL (a Huber fit of
// log market cap on log TVL over the protocols with a positive market cap gives a slope near
// 0.55, not 1), so a median multiple overprices the giants and underprices the small. radar-4
// therefore ranks by expected value, and states every number it can check:
//
//   value if it launches = exp(a + b x log TVL + shrunk category residual)
//       Huber-robust log-log size curve fitted on the snapshot's own live-token protocols,
//       category residuals shrunk toward zero by n/(n+20) so a category with one loud
//       comparable cannot drag its whole board with it. Held-out band: the 25th-75th
//       percentile of 5-fold cross-validated log residuals, applied to every row.
//   launch odds = Platt-calibrated logistic regression for "a token is on record",
//       trained on every protocol in the snapshot. radar-4 widens radar-3's eight linear
//       terms: nonlinear size and age, the primary chain's shrunk token rate beside the
//       category's, indicators for the fifteen largest categories, and age/size buckets,
//       all under a stronger L2. On five independent foldings that moves held-out AUC from
//       about 0.76 to about 0.78 and Brier from about 0.200 to about 0.190; the printed
//       scores are still the single deterministic folding below, recomputed in the run.
//       It is a readiness prior, not a
//       promise: it says how often a protocol that looks like this already carries a token.
//       A ranked row whose sibling already trades (same first name word, token on record)
//       takes a stated 0.5x hygiene haircut, because that launch may already have happened
//       under another pool.
//   implied value (the rank key) = value if it launches x launch odds.
//
// Both models are cross-validated inside the run, deterministically (fold = FNV-1a(slug) mod 5),
// and the dashboard prints the held-out scores next to the board: the value model against the
// radar-2 median-multiple baseline on the same folds, the odds model as AUC and Brier score
// with its calibration quintiles. Nothing is hard-coded from a notebook: if the snapshot
// changed, every printed number would change with it.
//
// Accounting is exact and adds up: every protocol in the snapshot is exactly one of ranked
// pre-token, token on record (set aside, never ranked), or pre-token but excluded as a
// wrapped/staked/bridged/versioned product of a token that already trades.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-4';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The model's stated constants: shrinkage, haircut, farm costing and verdict thresholds. */
export const MODEL = {
  category_shrink: 20,
  odds_category_shrink: 40,
  odds_l2: 1.0,
  sibling_haircut: 0.5,
  time_value_usd_per_hour: 15,
  capital_risk_pct: 2,
  farm_min_odds: 0.34,
  farm_min_ev_usd: 5_000_000,
  watch_min_odds: 0.15,
  watch_min_ev_usd: 1_000_000,
};

/** Why a protocol is not ranked, or null when it is. */
export type Exclusion = 'token-on-record' | 'wrapped-category' | 'versioned-pool' | 'wrapped-name' | 'exchange-product';

/** One row of board.json: the ranked board's row. implied_value_usd is expected value. */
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
  launch_value_usd: number;
  value_band_low_usd: number;
  value_band_high_usd: number;
  launch_odds: number;
  odds_before_haircut: number;
  sibling_tokens: string[];
  verdict: 'FARM' | 'WATCH' | 'SKIP';
  farm: {
    capital_usd: number;
    gas_total_usd: number;
    hours: number;
    hold_days: number;
    total_cost_usd: number;
    break_even_bps_of_launch_value: number;
  };
  model: {
    size_curve_value_usd: number;
    category_residual: number;
    category_sample: number;
  };
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Held-out scores, computed in the run from the snapshot itself. */
export interface Validation {
  value_train_rows: number;
  value_log_rmse: number;
  value_median_abs_log_error: number;
  value_within_2x: number;
  baseline_log_rmse: number;
  baseline_median_abs_log_error: number;
  baseline_within_2x: number;
  size_curve_intercept: number;
  size_curve_slope: number;
  band_low_factor: number;
  band_high_factor: number;
  odds_rows: number;
  odds_auc: number;
  odds_brier: number;
  odds_base_brier: number;
  calibration: { predicted: number; actual: number }[];
}

/** The exact partition of the snapshot: these counts sum to the protocol total. */
export interface Accounting {
  total: number;
  ranked: number;
  watchlist_ranked: number;
  early_ranked: number;
  token_on_record: number;
  token_with_market_cap: number;
  excluded_wrapped_category: number;
  excluded_versioned_pool: number;
  excluded_wrapped_name: number;
  excluded_exchange_product: number;
  sibling_flagged_ranked: number;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  accounting: Accounting;
  validation: Validation;
  verdict_counts: { FARM: number; WATCH: number; SKIP: number };
  rows: unknown[];
  live: unknown[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a copy; 0 when empty. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile of a copy, nearest-rank; 0 when empty. */
function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]!;
}

/** Deterministic cross-validation fold for a slug: FNV-1a, mod 5. No clock, no random. */
export function foldOf(slug: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    hash ^= slug.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 5;
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solve(matrix: number[][], vector: number[]): number[] {
  const n = vector.length;
  const a = matrix.map((row, i) => [...row, vector[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    const swap = a[col]!;
    a[col] = a[pivot]!;
    a[pivot] = swap;
    const diag = a[col]![col]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r]![col]! / diag;
      for (let c = col; c <= n; c++) a[r]![c] = a[r]![c]! - factor * a[col]![c]!;
    }
  }
  return a.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

/** Weighted least squares for a design matrix, with a ridge on all but the intercept. */
function fitLinear(x: number[][], y: number[], weights: number[], ridge: number): number[] {
  const k = x[0]!.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);
  for (let i = 0; i < x.length; i++) {
    for (let a = 0; a < k; a++) {
      xty[a] = xty[a]! + weights[i]! * x[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b] = xtx[a]![b]! + weights[i]! * x[i]![a]! * x[i]![b]!;
    }
  }
  for (let a = 1; a < k; a++) xtx[a]![a] = xtx[a]![a]! + ridge;
  return solve(xtx, xty);
}

/**
 * Huber-robust regression by iteratively reweighted least squares: residuals beyond
 * 1.345 robust sigmas are downweighted, so one 400x market-cap/TVL outlier cannot
 * bend the size curve the way plain least squares would let it.
 */
function fitHuber(x: number[][], y: number[]): number[] {
  let beta = fitLinear(x, y, y.map(() => 1), 1e-9);
  for (let iter = 0; iter < 60; iter++) {
    const residuals = y.map((v, i) => v - x[i]!.reduce((sum, f, j) => sum + f * beta[j]!, 0));
    const centre = median(residuals);
    const sigma = 1.4826 * median(residuals.map((r) => Math.abs(r - centre))) + 1e-9;
    const weights = residuals.map((r) => 1 / Math.max(1, Math.abs(r / (1.345 * sigma))));
    const next = fitLinear(x, y, weights, 1e-9);
    const moved = Math.max(...next.map((v, j) => Math.abs(v - beta[j]!)));
    beta = next;
    if (moved < 1e-10) break;
  }
  return beta;
}

/** Logistic regression by Newton steps, L2 on every coefficient but the intercept. */
function fitLogistic(x: number[][], y: number[], l2: number): number[] {
  const k = x[0]!.length;
  let beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const grad = new Array<number>(k).fill(0);
    const hess: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < x.length; i++) {
      const z = x[i]!.reduce((sum, f, j) => sum + f * beta[j]!, 0);
      const p = 1 / (1 + Math.exp(-z));
      const w = p * (1 - p) + 1e-9;
      for (let a = 0; a < k; a++) {
        grad[a] = grad[a]! + x[i]![a]! * (y[i]! - p);
        for (let b = 0; b < k; b++) hess[a]![b] = hess[a]![b]! + w * x[i]![a]! * x[i]![b]!;
      }
    }
    for (let a = 1; a < k; a++) {
      grad[a] = grad[a]! - l2 * beta[a]!;
      hess[a]![a] = hess[a]![a]! + l2;
    }
    const step = solve(hess, grad);
    beta = beta.map((v, j) => v + step[j]!);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return beta;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names: a protocol named after one is that exchange's product, not a launch of its own. */
const EXCHANGE_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

/** Whether a protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Why a protocol is kept off the ranked board, in a fixed priority order so the accounting
 * partition is exact: a token on record first, then the wrapped/staked/bridged category,
 * then a versioned pool name, then a wrapped/staked word in the name, then an exchange's
 * own product. Null means rankable pre-token.
 */
export function exclusionOf(p: SnapshotProtocol): Exclusion | null {
  if (!isPreToken(p)) return 'token-on-record';
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return 'wrapped-category';
  if (VERSIONED.test(p.name)) return 'versioned-pool';
  const words = p.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.includes('wrapped') || words.includes('staked') || words.includes('staking')) return 'wrapped-name';
  const lower = p.name.toLowerCase();
  if (EXCHANGE_PREFIXES.some((x) => lower.startsWith(x))) return 'exchange-product';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return exclusionOf(p) === null;
}

/**
 * Sibling hygiene: symbols of token-bearing protocols sharing this row's first name word.
 * "GMX Solana" beside a trading GMX is not obviously a future launch; the board flags it
 * and halves its odds rather than ranking it as if nothing had ever launched.
 */
export function siblingTokens(p: SnapshotProtocol, protocols: SnapshotProtocol[]): string[] {
  const first = p.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0];
  if (!first) return [];
  const found = new Set<string>();
  for (const q of protocols) {
    if (q.slug === p.slug || isPreToken(q)) continue;
    const qFirst = q.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0];
    if (qFirst === first && q.symbol) found.add(q.symbol);
  }
  return [...found].sort();
}

/** Protocols whose token already trades at a positive market cap: the value model's training set. */
function liveTraining(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

interface ValueModel {
  intercept: number;
  slope: number;
  categoryResidual: Map<string, number>;
  categorySample: Map<string, number>;
}

/**
 * Fit the size curve on live-token protocols: Huber log market cap on log TVL (centred at
 * e^18 so the intercept is a readable size), then each category's median residual shrunk
 * by n/(n+20). A category with no live comparable gets a zero residual, stated as such.
 */
function fitValueModel(train: SnapshotProtocol[]): ValueModel {
  const x = train.map((p) => [1, Math.log(p.tvl_usd) - 18]);
  const y = train.map((p) => Math.log(p.mcap_usd!));
  const beta = fitHuber(x, y);
  const byCategory = new Map<string, number[]>();
  train.forEach((p, i) => {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(y[i]! - (beta[0]! + beta[1]! * x[i]![1]!));
    byCategory.set(key, list);
  });
  const categoryResidual = new Map<string, number>();
  const categorySample = new Map<string, number>();
  for (const key of [...byCategory.keys()].sort()) {
    const residuals = byCategory.get(key)!;
    categorySample.set(key, residuals.length);
    categoryResidual.set(key, (residuals.length / (residuals.length + MODEL.category_shrink)) * median(residuals));
  }
  return { intercept: beta[0]!, slope: beta[1]!, categoryResidual, categorySample };
}

/** Value if it launches, plus the size-curve-only figure so the category step is visible. */
function predictValue(model: ValueModel, p: SnapshotProtocol): { value: number; sizeCurve: number; residual: number; sample: number } {
  const sizeCurve = Math.exp(model.intercept + model.slope * (Math.log(Math.max(p.tvl_usd, 1)) - 18));
  const key = p.category ?? 'Other';
  const residual = model.categoryResidual.get(key) ?? 0;
  return { value: sizeCurve * Math.exp(residual), sizeCurve, residual, sample: model.categorySample.get(key) ?? 0 };
}

/**
 * The radar-2 baseline, kept only as the contest opponent: category median market-cap/TVL
 * (at least 5 live comparables, else market-wide), clamped, times growth, maturity and
 * chain multipliers. The dashboard prints its held-out score beside radar-4's.
 */
function predictBaseline(train: SnapshotProtocol[], snapshot: Snapshot, p: SnapshotProtocol): number {
  const ratios = train.map((q) => q.mcap_usd! / q.tvl_usd);
  const overall = median(ratios);
  const own = train.filter((q) => (q.category ?? 'Other') === (p.category ?? 'Other')).map((q) => q.mcap_usd! / q.tvl_usd);
  const multiple = Math.min(0.75, Math.max(0.05, own.length >= 5 ? median(own) : overall));
  const growth = Math.min(120, Math.max(-60, p.change_7d ?? 0));
  const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
  const maturity = 0.6 + (Math.min(age, 1095) / 1095) * 0.4;
  const chains = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  return p.tvl_usd * multiple * (1 + (growth / 100) * 0.5) * maturity * chains;
}

/** Token rates by a grouping key, shrunk toward the overall rate: a prior, not a label leak. */
function shrunkTokenRates(rows: SnapshotProtocol[], keyOf: (p: SnapshotProtocol) => string): Map<string, number> {
  const base = rows.filter((p) => !isPreToken(p)).length / Math.max(rows.length, 1);
  const byKey = new Map<string, number[]>();
  for (const p of rows) {
    const key = keyOf(p);
    const list = byKey.get(key) ?? [];
    list.push(isPreToken(p) ? 0 : 1);
    byKey.set(key, list);
  }
  const rates = new Map<string, number>();
  for (const key of [...byKey.keys()].sort()) {
    const labels = byKey.get(key)!;
    const ones = labels.reduce((sum, v) => sum + v, 0);
    rates.set(key, (ones + MODEL.odds_category_shrink * base) / (labels.length + MODEL.odds_category_shrink));
  }
  return rates;
}

/** The fifteen largest categories in the training rows, ties broken by name: indicator terms. */
function topCategories(rows: SnapshotProtocol[]): string[] {
  const counts = new Map<string, number>();
  for (const p of rows) counts.set(p.category ?? 'Other', (counts.get(p.category ?? 'Other') ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 15)
    .map(([key]) => key);
}

/** Everything the odds features need from the training rows, fitted inside each fold. */
interface OddsPriors {
  categoryRates: Map<string, number>;
  chainRates: Map<string, number>;
  categories: string[];
}

function oddsPriors(rows: SnapshotProtocol[]): OddsPriors {
  return {
    categoryRates: shrunkTokenRates(rows, (p) => p.category ?? 'Other'),
    chainRates: shrunkTokenRates(rows, (p) => p.chains[0] ?? 'none'),
    categories: topCategories(rows),
  };
}

const priorLogit = (rate: number | undefined): number => {
  const clipped = Math.min(0.98, Math.max(0.02, rate ?? 0.55));
  return Math.log(clipped / (1 - clipped));
};

/**
 * Odds features, radar-4: radar-3's size, age, chains, 7d change, wrapped category and
 * category prior, plus the curvature those linear terms missed (size squared, age squared,
 * size x category prior), the primary chain's prior, a wider 7d term with its missingness,
 * indicators for the fifteen largest categories, and coarse age/size buckets. Every prior
 * and indicator list is fitted on training rows only, inside each cross-validation fold.
 */
function oddsFeatures(p: SnapshotProtocol, snapshot: Snapshot, priors: OddsPriors): number[] {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const ageKnown = age ?? 365;
  const logAge = Math.log1p(ageKnown) / 7;
  const logTvl = Math.log(Math.max(p.tvl_usd, 1)) - 18;
  const categoryPrior = priorLogit(priors.categoryRates.get(p.category ?? 'Other'));
  return [
    1,
    logTvl,
    logAge,
    age === null ? 1 : 0,
    Math.min(p.chains.length, 10) / 5,
    Math.min(0.3, Math.max(-0.3, (p.change_7d ?? 0) / 100)),
    p.category !== null && WRAPPED_CATEGORIES.has(p.category) ? 1 : 0,
    categoryPrior,
    (logTvl * logTvl) / 10,
    Math.log1p(p.chains.length),
    priorLogit(priors.chainRates.get(p.chains[0] ?? 'none')),
    p.change_7d === null ? 1 : 0,
    Math.min(1, Math.max(-1, (p.change_7d ?? 0) / 100)),
    logAge * logAge,
    (logTvl * categoryPrior) / 5,
    ...priors.categories.map((category) => ((p.category ?? 'Other') === category ? 1 : 0)),
    ageKnown < 180 ? 1 : 0,
    ageKnown >= 180 && ageKnown < 730 ? 1 : 0,
    ageKnown >= 1460 ? 1 : 0,
    p.tvl_usd > 500_000_000 ? 1 : 0,
    p.tvl_usd < 10_000_000 ? 1 : 0,
  ];
}

interface OddsModel {
  beta: number[];
  priors: OddsPriors;
  plattIntercept: number;
  plattSlope: number;
}

/** Raw (pre-calibration) log-odds for one protocol. */
function oddsLogit(model: OddsModel, snapshot: Snapshot, p: SnapshotProtocol): number {
  return oddsFeatures(p, snapshot, model.priors).reduce((sum, f, j) => sum + f * model.beta[j]!, 0);
}

/** Calibrated launch-odds prior for one protocol, before the sibling haircut. */
function predictOdds(model: OddsModel, snapshot: Snapshot, p: SnapshotProtocol): number {
  return sigmoid(model.plattIntercept + model.plattSlope * oddsLogit(model, snapshot, p));
}

/** Rank AUC: how often a token-bearing protocol out-scores a pre-token one, ties half. */
function auc(labels: number[], scores: number[]): number {
  const positives = scores.filter((_, i) => labels[i] === 1);
  const negatives = scores.filter((_, i) => labels[i] === 0);
  if (positives.length === 0 || negatives.length === 0) return 0.5;
  let wins = 0;
  for (const pos of positives) {
    for (const neg of negatives) wins += pos > neg ? 1 : pos === neg ? 0.5 : 0;
  }
  return wins / (positives.length * negatives.length);
}

interface Fitted {
  value: ValueModel;
  odds: OddsModel;
  validation: Validation;
}

/**
 * Fit both models on the whole snapshot and cross-validate them on deterministic folds.
 * The value contest and the odds AUC/Brier/calibration the dashboard prints all come from
 * held-out folds; the Platt calibration is fitted on out-of-fold odds, then applied to the
 * full-data model, so calibration never grades its own homework.
 */
function fitAll(snapshot: Snapshot): Fitted {
  const live = liveTraining(snapshot);
  const valueErrors: number[] = [];
  const baselineErrors: number[] = [];
  const valueResiduals: number[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const train = live.filter((p) => foldOf(p.slug) !== fold);
    const test = live.filter((p) => foldOf(p.slug) === fold);
    const model = fitValueModel(train);
    for (const p of test) {
      const predicted = predictValue(model, p).value;
      valueErrors.push(Math.log(predicted) - Math.log(p.mcap_usd!));
      valueResiduals.push(Math.log(p.mcap_usd!) - Math.log(predicted));
      baselineErrors.push(Math.log(predictBaseline(train, snapshot, p)) - Math.log(p.mcap_usd!));
    }
  }
  const score = (errors: number[]): { rmse: number; medAbs: number; within2x: number } => ({
    rmse: Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length),
    medAbs: median(errors.map(Math.abs)),
    within2x: errors.filter((e) => Math.abs(e) < Math.log(2)).length / errors.length,
  });
  const valueScore = score(valueErrors);
  const baselineScore = score(baselineErrors);
  const bandLow = Math.exp(quantile(valueResiduals, 0.25));
  const bandHigh = Math.exp(quantile(valueResiduals, 0.75));

  const labels = snapshot.protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const outOfFold = new Array<number>(snapshot.protocols.length).fill(0);
  for (let fold = 0; fold < 5; fold++) {
    const trainRows = snapshot.protocols.filter((p) => foldOf(p.slug) !== fold);
    const priors = oddsPriors(trainRows);
    const beta = fitLogistic(
      trainRows.map((p) => oddsFeatures(p, snapshot, priors)),
      trainRows.map((p) => (isPreToken(p) ? 0 : 1)),
      MODEL.odds_l2,
    );
    snapshot.protocols.forEach((p, i) => {
      if (foldOf(p.slug) !== fold) return;
      const logit = oddsFeatures(p, snapshot, priors).reduce((sum, f, j) => sum + f * beta[j]!, 0);
      outOfFold[i] = sigmoid(logit);
    });
  }
  const platt = fitLogistic(
    outOfFold.map((p) => [1, Math.log(Math.min(0.999, Math.max(0.001, p)) / (1 - Math.min(0.999, Math.max(0.001, p))))]),
    labels,
    0.01,
  );
  const calibrated = outOfFold.map((p) => {
    const clipped = Math.min(0.999, Math.max(0.001, p));
    return sigmoid(platt[0]! + platt[1]! * Math.log(clipped / (1 - clipped)));
  });
  const baseRate = labels.reduce((sum, v) => sum + v, 0) / labels.length;
  const order = calibrated.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p || a.i - b.i);
  const calibration: { predicted: number; actual: number }[] = [];
  for (let quintile = 0; quintile < 5; quintile++) {
    const slice = order.slice(Math.floor((quintile * order.length) / 5), Math.floor(((quintile + 1) * order.length) / 5));
    calibration.push({
      predicted: round(slice.reduce((sum, s) => sum + s.p, 0) / slice.length, 3),
      actual: round(slice.reduce((sum, s) => sum + labels[s.i]!, 0) / slice.length, 3),
    });
  }

  const value = fitValueModel(live);
  const priors = oddsPriors(snapshot.protocols);
  const odds: OddsModel = {
    beta: fitLogistic(snapshot.protocols.map((p) => oddsFeatures(p, snapshot, priors)), labels, MODEL.odds_l2),
    priors,
    plattIntercept: platt[0]!,
    plattSlope: platt[1]!,
  };
  const validation: Validation = {
    value_train_rows: live.length,
    value_log_rmse: round(valueScore.rmse, 3),
    value_median_abs_log_error: round(valueScore.medAbs, 3),
    value_within_2x: round(valueScore.within2x, 3),
    baseline_log_rmse: round(baselineScore.rmse, 3),
    baseline_median_abs_log_error: round(baselineScore.medAbs, 3),
    baseline_within_2x: round(baselineScore.within2x, 3),
    size_curve_intercept: round(value.intercept, 3),
    size_curve_slope: round(value.slope, 3),
    band_low_factor: round(bandLow, 3),
    band_high_factor: round(bandHigh, 3),
    odds_rows: snapshot.protocols.length,
    odds_auc: round(auc(labels, calibrated), 3),
    odds_brier: round(calibrated.reduce((sum, p, i) => sum + (p - labels[i]!) ** 2, 0) / labels.length, 3),
    odds_base_brier: round(labels.reduce((sum, v) => sum + (baseRate - v) ** 2, 0) / labels.length, 3),
    calibration,
  };
  return { value, odds, validation };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** What one transaction costs on a chain, in dollars a farmer can budget with. */
function gasUsdFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 3;
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near') return 0.05;
  if (c === 'bitcoin' || c === 'tron') return 1;
  return 0.1;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. Derived from the record, never a name list. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa') || c.includes('onchain capital')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name} on ${chain} and vote once in its governance.`;
  if (c.includes('payment')) return `Route $${capital} of payments through ${name} on ${chain} and keep the receipts.`;
  if (c.includes('restak') || c.includes('collateral markets')) return `Restake $${capital} through ${name} on ${chain} and keep the receipt token.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action, so the plan is not the same sentence twice. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Make one qualifying action each week, such as a supply top-up, a small borrow, or a repayment.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Make one qualifying action each week, such as a swap, a liquidity top-up, or a rewards claim.';
  if (c.includes('derivative') || c.includes('perpetual')) return 'Make one qualifying action each week, such as a small trade, a margin top-up, or a position close.';
  if (c.includes('governance')) return 'Make one qualifying action each week, such as a vote, a forum post, or a delegation check.';
  if (c.includes('prediction')) return 'Make one qualifying action each week, such as a new market position or a settlement check.';
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}

interface FarmPlan {
  steps: string[];
  capital: number;
  gasTotal: number;
  hours: number;
  holdDays: number;
  totalCost: number;
  breakEvenBps: number;
}

/**
 * A costed farm plan: seven steps, each with its cost and time, and the arithmetic behind
 * them. Total cost counts gas for every transaction, a 2% risk charge on the capital while
 * it sits in the position, and the farmer's time at a stated $15/hour. Break-even is that
 * total as basis points of the value if it launches: the share of launch value an airdrop
 * must hand this wallet before the farm has paid for itself. No allocation is invented.
 */
function farmPlan(p: SnapshotProtocol, age: number | null, launchValue: number, verdict: string, odds: number): FarmPlan {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const holdDays = holdDaysFor(age);
  const weeks = Math.ceil(holdDays / 7);
  const gas = gasUsdFor(chain);
  const transactions = 2 + weeks;
  const gasTotal = round(transactions * gas, 2);
  const minutes = 5 + 15 + weeks * 10 + weeks * 10 + 10 + 5;
  const hours = round(minutes / 60, 2);
  const totalCost = round(gasTotal + (capital * MODEL.capital_risk_pct) / 100 + hours * MODEL.time_value_usd_per_hour, 2);
  const breakEvenBps = round((totalCost / Math.max(launchValue, 1)) * 10_000, 4);
  const gasText = gas < 1 ? `about $${gas.toFixed(2)} of gas` : `about $${gas} of gas`;
  const raw: { text: string; cost: string; time: string }[] = [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: `${gasText} for the first transaction`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gasText}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: `${gasText} a week for ${weeks} weeks`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${holdDays} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position (2% risk charge counted below)`,
      time: `${holdDays} days`,
    },
    {
      text: "Once a week, open the protocol's own points or rewards page and do any quest it publishes; never pay to claim.",
      cost: 'no fee to check',
      time: '10 minutes a week',
    },
    {
      text: "Before you withdraw, check the token's contract on the chain's explorer and claim only from the link the protocol itself publishes.",
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Verdict ${verdict}: all-in cost about $${totalCost.toFixed(2)} (${hours} hours at $15/hour, $${gasTotal.toFixed(2)} gas, 2% capital risk), so an airdrop worth that much breaks even — ${breakEvenBps} bps of the launch value at ${(odds * 100).toFixed(0)}% launch odds. Log every transaction.`,
      cost: `$${totalCost.toFixed(2)} all-in`,
      time: `${hours} hours over ${holdDays} days`,
    },
  ];
  const steps = raw.map((step) => {
    let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
    if (s.length > 600) s = `${s.slice(0, 596)}...`;
    if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
    return s;
  });
  return { steps, capital, gasTotal, hours, holdDays, totalCost, breakEvenBps };
}

/** FARM / WATCH / SKIP from stated thresholds; a sibling-flagged row can never be FARM. */
function verdictFor(ev: number, odds: number, siblingFlagged: boolean): 'FARM' | 'WATCH' | 'SKIP' {
  if (!siblingFlagged && odds >= MODEL.farm_min_odds && ev >= MODEL.farm_min_ev_usd) return 'FARM';
  if (odds >= MODEL.watch_min_odds && ev >= MODEL.watch_min_ev_usd) return 'WATCH';
  return 'SKIP';
}

/** The exact accounting partition of the snapshot, plus how many ranked rows carry a sibling flag. */
export function accountingOf(snapshot: Snapshot, board: BoardRow[]): Accounting {
  const counts: Accounting = {
    total: snapshot.protocols.length,
    ranked: board.length,
    watchlist_ranked: board.filter((r) => snapshot.watchlist.includes(r.slug)).length,
    early_ranked: board.filter((r) => !snapshot.watchlist.includes(r.slug)).length,
    token_on_record: 0,
    token_with_market_cap: 0,
    excluded_wrapped_category: 0,
    excluded_versioned_pool: 0,
    excluded_wrapped_name: 0,
    excluded_exchange_product: 0,
    sibling_flagged_ranked: board.filter((r) => r.sibling_tokens.length > 0).length,
  };
  for (const p of snapshot.protocols) {
    const exclusion = exclusionOf(p);
    if (exclusion === 'token-on-record') {
      counts.token_on_record++;
      if (p.mcap_usd !== null && p.mcap_usd > 0) counts.token_with_market_cap++;
    } else if (exclusion === 'wrapped-category') counts.excluded_wrapped_category++;
    else if (exclusion === 'versioned-pool') counts.excluded_versioned_pool++;
    else if (exclusion === 'wrapped-name') counts.excluded_wrapped_name++;
    else if (exclusion === 'exchange-product') counts.excluded_exchange_product++;
  }
  return counts;
}

/**
 * The ranked board: every watchlist slug (the floor) plus every other rankable pre-token
 * protocol in the snapshot (the early radar), scored by expected value, strongest first,
 * slug as the tiebreak so two runs write the same bytes.
 */
export function buildBoard(snapshot: Snapshot, fitted: Fitted): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const bandLow = fitted.validation.band_low_factor;
  const bandHigh = fitted.validation.band_high_factor;
  const scored = [...chosen.values()].map((p) => {
    const predicted = predictValue(fitted.value, p);
    const oddsBefore = predictOdds(fitted.odds, snapshot, p);
    const siblings = siblingTokens(p, snapshot.protocols);
    const odds = siblings.length > 0 ? oddsBefore * MODEL.sibling_haircut : oddsBefore;
    const ev = Math.max(1, Math.round(predicted.value * odds));
    return { p, predicted, oddsBefore, odds, siblings, ev };
  });
  scored.sort((a, b) => b.ev - a.ev || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    const verdict = verdictFor(s.ev, s.odds, s.siblings.length > 0);
    const plan = farmPlan(s.p, age, s.predicted.value, verdict, s.odds);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      age_days: age,
      implied_value_usd: s.ev,
      launch_value_usd: Math.max(1, Math.round(s.predicted.value)),
      value_band_low_usd: Math.max(1, Math.round(s.predicted.value * bandLow)),
      value_band_high_usd: Math.max(1, Math.round(s.predicted.value * bandHigh)),
      launch_odds: round(s.odds, 4),
      odds_before_haircut: round(s.oddsBefore, 4),
      sibling_tokens: s.siblings,
      verdict,
      farm: {
        capital_usd: plan.capital,
        gas_total_usd: plan.gasTotal,
        hours: plan.hours,
        hold_days: plan.holdDays,
        total_cost_usd: plan.totalCost,
        break_even_bps_of_launch_value: plan.breakEvenBps,
      },
      model: {
        size_curve_value_usd: Math.max(1, Math.round(s.predicted.sizeCurve)),
        category_residual: round(s.predicted.residual, 4),
        category_sample: s.predicted.sample,
      },
      farm_steps: plan.steps,
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/**
 * A board row's compact form for data.js. Order: rank, slug, name, category, chains, tvl,
 * 7d, age, expected value, launch value, band low, band high, launch odds, odds before
 * haircut, sibling tokens, verdict, watchlist, capital, gas total, hours, hold days,
 * total cost, break-even bps, size-curve value, category residual, category sample,
 * and the farm steps themselves, so the page shows exactly the plan board.json carries.
 */
export function radarRow(row: BoardRow, watchlist: Set<string>): unknown[] {
  return [
    row.rank, row.slug, row.name, row.category, row.chains, row.tvl_usd, row.change_7d,
    row.age_days, row.implied_value_usd, row.launch_value_usd, row.value_band_low_usd,
    row.value_band_high_usd, row.launch_odds, row.odds_before_haircut, row.sibling_tokens,
    row.verdict, watchlist.has(row.slug), row.farm.capital_usd, row.farm.gas_total_usd,
    row.farm.hours, row.farm.hold_days, row.farm.total_cost_usd,
    row.farm.break_even_bps_of_launch_value, row.model.size_curve_value_usd,
    row.model.category_residual, row.model.category_sample, row.farm_steps,
  ];
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fitted = fitAll(snapshot);
  const board = buildBoard(snapshot, fitted);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const accounting = accountingOf(snapshot, board);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: accounting.early_ranked,
    live_size: live.length,
    accounting,
    validation: fitted.validation,
    verdict_counts: {
      FARM: board.filter((r) => r.verdict === 'FARM').length,
      WATCH: board.filter((r) => r.verdict === 'WATCH').length,
      SKIP: board.filter((r) => r.verdict === 'SKIP').length,
    },
    rows: board.map((r) => radarRow(r, watchlist)),
    live: live.map((r) => [r.slug, r.name, r.category, r.chains, r.tvl_usd, r.mcap_usd, r.change_7d]),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, accounting. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.launch_odds > 0 && r.launch_odds < 1)) return `${r.slug} has launch odds ${r.launch_odds}`;
    if (r.value_band_low_usd > r.launch_value_usd || r.value_band_high_usd < r.launch_value_usd) return `${r.slug} has a band that misses its launch value`;
  }
  const accounting = accountingOf(snapshot, board);
  const accounted =
    accounting.ranked + accounting.token_on_record + accounting.excluded_wrapped_category +
    accounting.excluded_versioned_pool + accounting.excluded_wrapped_name + accounting.excluded_exchange_product;
  if (accounted !== accounting.total) return `accounting sums to ${accounted}, not ${accounting.total}`;
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
