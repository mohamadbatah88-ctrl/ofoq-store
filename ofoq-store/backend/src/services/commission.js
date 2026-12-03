/** Most specific rule wins: store+category > store > category > global. */
export function pickRule(rules, storeId, categoryId) {
  const score = (r) => {
    if (r.store_id != null && r.store_id !== storeId) return -1;
    if (r.category_id != null && r.category_id !== categoryId) return -1;
    return (r.store_id != null ? 2 : 0) + (r.category_id != null ? 1 : 0);
  };
  return rules.filter((r) => score(r) >= 0).sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Integer arithmetic only. Never exceeds the sale amount. */
export function commissionFor(rule, unitPriceMinor, quantity = 1) {
  if (!rule) return 0;
  const total = unitPriceMinor * quantity;
  const raw = rule.type === 'percent'
    ? Math.round((total * Number(rule.value)) / 10000)
    : Number(rule.value) * quantity;
  return Math.min(raw, total);
}
