// Schedule III (Companies Act, 2013) line-item catalogue, label matching and arithmetic checks (port of schedule3.py).
// (key, standard label, regex on cleaned lower-case label, kind)  kind: line | sub | total
export const PL_ITEMS = [
  ["revenue_ops", "I. Revenue from operations", /revenue from operations|^revenue$|^net sales|sales of (products|services)/i, "line"],
  ["other_income", "II. Other income", /^other income/i, "line"],
  ["total_income", "III. Total income (I + II)", /^total (income|revenue)/i, "total"],
  ["cost_materials", "(a) Cost of materials consumed", /cost of (materials|raw material)/i, "line"],
  ["purchases_stock", "(b) Purchases of stock-in-trade", /purchases? of (stock|traded|goods)/i, "line"],
  ["changes_inventory", "(c) Changes in inventories of FG, WIP and stock-in-trade", /changes? in inventor/i, "line"],
  ["employee_benefits", "(d) Employee benefits expense", /employee benefit|employee cost|personnel/i, "line"],
  ["finance_costs", "(e) Finance costs", /finance cost|interest expense/i, "line"],
  ["depreciation", "(f) Depreciation and amortisation expense", /depreciation|amortisation|amortization/i, "line"],
  ["other_expenses", "(g) Other expenses", /^other expenses/i, "line"],
  ["total_expenses", "IV. Total expenses", /^total expenses/i, "total"],
  ["pbt_before_exc", "V. Profit before exceptional & extraordinary items and tax", /before exceptional/i, "sub"],
  ["exceptional", "VI. Exceptional items", /^exceptional/i, "line"],
  ["pbt_before_extra", "VII. Profit before extraordinary items and tax", /profit.*before extraordinary/i, "sub"],
  ["extraordinary", "VIII. Extraordinary items", /^extraordinary/i, "line"],
  ["pbt", "IX. Profit before tax", /profit.*before tax|loss.*before tax/i, "sub"],
  ["tax_current", "X(a). Current tax expense", /current tax/i, "line"],
  ["tax_deferred", "X(b). Deferred tax", /deferred tax/i, "line"],
  ["tax_total", "X. Total tax expense", /^total tax/i, "total"],
  ["pat", "XI. Profit / (loss) for the year", /profit.*(for the (year|period)|after tax)|^net profit/i, "total"],
  ["eps_basic", "EPS - Basic", /^basic/i, "line"],
  ["eps_diluted", "EPS - Diluted", /^diluted/i, "line"],
];

export const BS_ITEMS = [
  ["total_equity_liab", "TOTAL - Equity and Liabilities", /total equity and liabilities/i, "total"],
  ["total_assets", "TOTAL - Assets", /^total assets/i, "total"],
  ["total_nca", "Total non-current assets", /^total non[- ]current assets/i, "sub"],
  ["total_ca", "Total current assets", /^total current assets/i, "sub"],
  ["total_ncl", "Total non-current liabilities", /^total non[- ]current liabilit/i, "sub"],
  ["total_cl", "Total current liabilities", /^total current liabilit/i, "sub"],
  ["shareholders_funds", "Total shareholders' funds", /^total (shareholders|equity)/i, "sub"],
  ["share_capital", "(a) Share capital", /share capital/i, "line"],
  ["reserves", "(b) Reserves and surplus", /reserves/i, "line"],
  ["lt_borrowings", "Long-term borrowings", /long[- ]term borrowings/i, "line"],
  ["deferred_tax_liab", "Deferred tax liabilities (net)", /deferred tax liabilit/i, "line"],
  ["other_lt_liab", "Other long-term liabilities", /other long[- ]term liabilit/i, "line"],
  ["lt_provisions", "Long-term provisions", /long[- ]term provisions/i, "line"],
  ["st_borrowings", "Short-term borrowings", /short[- ]term borrowings/i, "line"],
  ["tp_other", "Trade payables - other than MSME", /other than micro/i, "line"],
  ["tp_msme", "Trade payables - micro & small enterprises", /micro/i, "line"],
  ["other_cl", "Other current liabilities", /other current liabilit/i, "line"],
  ["st_provisions", "Short-term provisions", /short[- ]term provisions/i, "line"],
  ["intangibles_dev", "Intangible assets under development", /intangible assets under/i, "line"],
  ["ppe", "Property, plant and equipment", /property,? plant (and|&) equipment/i, "line"],
  ["intangibles", "Intangible assets", /intangible assets/i, "line"],
  ["cwip", "Capital work-in-progress", /capital work[- ]in[- ]progress/i, "line"],
  ["fixed_assets_total", "Fixed assets - sub-total", /^total fixed assets/i, "sub"],
  ["nc_investments", "Non-current investments", /non[- ]current investments/i, "line"],
  ["deferred_tax_asset", "Deferred tax assets (net)", /deferred tax assets?/i, "line"],
  ["lt_loans_adv", "Long-term loans and advances", /long[- ]term loans/i, "line"],
  ["other_nca", "Other non-current assets", /other non[- ]current assets/i, "line"],
  ["c_investments", "Current investments", /current investments/i, "line"],
  ["inventories", "Inventories", /inventories/i, "line"],
  ["trade_receivables", "Trade receivables", /trade receivables/i, "line"],
  ["cash_bank", "Cash and bank balances", /cash and (bank|cash)|cash & (bank|cash)/i, "line"],
  ["st_loans_adv", "Short-term loans and advances", /short[- ]term loans/i, "line"],
  ["other_ca", "Other current assets", /other current assets/i, "line"],
];

// Order in which items are displayed (balance-sheet display order differs from matching order)
export const BS_DISPLAY = ["share_capital", "reserves", "shareholders_funds", "lt_borrowings", "deferred_tax_liab",
  "other_lt_liab", "lt_provisions", "total_ncl", "st_borrowings", "tp_msme", "tp_other",
  "other_cl", "st_provisions", "total_cl", "total_equity_liab", "ppe", "intangibles", "cwip",
  "intangibles_dev", "fixed_assets_total", "nc_investments", "deferred_tax_asset", "lt_loans_adv",
  "other_nca", "total_nca", "c_investments", "inventories", "trade_receivables", "cash_bank",
  "st_loans_adv", "other_ca", "total_ca", "total_assets"];

export const ITEMS = { PL: PL_ITEMS, BS: BS_ITEMS };
const mk = (items, i) => Object.fromEntries(items.map((r) => [r[0], r[i]]));
export const LABELS = { PL: mk(PL_ITEMS, 1), BS: mk(BS_ITEMS, 1) };
export const KINDS = { PL: mk(PL_ITEMS, 3), BS: mk(BS_ITEMS, 3) };
export const ORDER = { PL: PL_ITEMS.map((r) => r[0]), BS: BS_DISPLAY };

// Un-labelled sub-total lines are assigned by the section they close.
export const SECTION_SUBTOTAL = { sh: "shareholders_funds", ncl: "total_ncl", cl: "total_cl", ca: "total_ca", tax: "tax_total" };
export const SECTION_HEADINGS = [
  [/shareholders.? funds|^equity$/i, "sh"],
  [/^non[- ]current liabilities/i, "ncl"],
  [/^current liabilities/i, "cl"],
  [/^non[- ]current assets/i, "nca"],
  [/^current assets/i, "ca"],
  [/^tax expenses?/i, "tax"],
];

export function matchLabel(stmt, label) {
  for (const [key, , rx] of ITEMS[stmt]) if (rx.test(label)) return key;
  return null;
}

const g = (v, k) => (v[k] !== undefined && v[k] !== null ? v[k] : 0.0);
const has = (v, k) => v[k] !== undefined && v[k] !== null;

/** vals: {key: float} for one period. Returns list of [check, expected, reported, ok]. */
export function validate(stmt, vals) {
  const checks = [];
  const chk = (name, totalKey, parts) => {
    if (!has(vals, totalKey)) return;
    if (!parts.some((p) => has(vals, p))) return;
    const exp = parts.reduce((a, p) => a + g(vals, p), 0);
    const rep = vals[totalKey];
    const ok = Math.abs(exp - rep) <= Math.max(0.02, Math.abs(rep) * 0.0002);
    checks.push([name, exp, rep, ok]);
  };
  if (stmt === "PL") {
    chk("Total income = Revenue + Other income", "total_income", ["revenue_ops", "other_income"]);
    chk("Total expenses = sum of expense heads", "total_expenses",
      ["cost_materials", "purchases_stock", "changes_inventory", "employee_benefits", "finance_costs", "depreciation", "other_expenses"]);
    if (["total_income", "total_expenses", "pbt"].every((k) => has(vals, k))) {
      const exp = vals.total_income - vals.total_expenses - g(vals, "exceptional") - g(vals, "extraordinary");
      checks.push(["PBT = Total income - Total expenses - exceptional", exp, vals.pbt, Math.abs(exp - vals.pbt) <= Math.max(0.02, Math.abs(vals.pbt) * 0.0002)]);
    }
    chk("Total tax = Current + Deferred", "tax_total", ["tax_current", "tax_deferred"]);
    if (["pbt", "pat"].every((k) => has(vals, k))) {
      let tax = vals.tax_total;
      if (tax === undefined || tax === null) tax = g(vals, "tax_current") + g(vals, "tax_deferred");
      const exp = vals.pbt - tax;
      checks.push(["PAT = PBT - Tax", exp, vals.pat, Math.abs(exp - vals.pat) <= Math.max(0.02, Math.abs(vals.pat) * 0.0002)]);
    }
  } else {
    chk("Shareholders' funds = Share capital + Reserves", "shareholders_funds", ["share_capital", "reserves"]);
    chk("Fixed assets = PPE + Intangibles + CWIP + Intangibles u/d", "fixed_assets_total", ["ppe", "intangibles", "cwip", "intangibles_dev"]);
    chk("Total non-current assets", "total_nca", ["fixed_assets_total", "nc_investments", "deferred_tax_asset", "lt_loans_adv", "other_nca"]);
    chk("Total current assets", "total_ca", ["c_investments", "inventories", "trade_receivables", "cash_bank", "st_loans_adv", "other_ca"]);
    chk("Total current liabilities", "total_cl", ["st_borrowings", "tp_msme", "tp_other", "other_cl", "st_provisions"]);
    chk("Total non-current liabilities", "total_ncl", ["lt_borrowings", "deferred_tax_liab", "other_lt_liab", "lt_provisions"]);
    chk("Total equity & liabilities", "total_equity_liab", ["shareholders_funds", "total_ncl", "total_cl"]);
    chk("Total assets = Non-current + Current assets", "total_assets", ["total_nca", "total_ca"]);
    if (has(vals, "total_assets") && has(vals, "total_equity_liab")) {
      checks.push(["Balance sheet balances (Assets = Equity & Liabilities)", vals.total_equity_liab, vals.total_assets,
        Math.abs(vals.total_equity_liab - vals.total_assets) <= 0.02]);
    }
  }
  return checks;
}
