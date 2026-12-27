/* Saves mapped Shopify rental rows WITHOUT clobbering staff work, in bulk.

   Re-syncing used to rewrite whole rows (resetting status to "setup" and blanking DIN,
   boot length, measurements, notes and the waiver flag). Now:
     - brand-new line item  -> inserted (a concurrent duplicate is ignored)
     - existing line item   -> only Shopify-owned fields are refreshed, and only when they
                               actually changed; a Shopify-side waiver can set the flag to
                               true but never clear it; a cancellation/refund can be recorded
                               but never un-recorded
     - cancelled/refunded order that was never imported -> not imported at all
     - opts.insertNew === false (orders/updated + orders/cancelled webhooks) -> update-only, so an
       edit to some old order can never re-import it as a fresh "Needs Setup" rental
   Existence is checked with one query per 100 rows, not one per row, so a 60-day sync stays
   well inside Netlify's function time limit. */
const OWNED = ["is_delivery", "delivery_address", "is_seasonal", "age_group", "shopify_product_id", "shopify_variant_id"];
const SELECT_COLS = ["shopify_line_item_id", "waiver", "shopify_cancelled_at"].concat(OWNED).join(",");
const CHUNK = 100;
const norm = (v) => (v === undefined || v === "" ? null : v);

async function saveRentals(supabase, rows, opts) {
  const insertNew = !(opts && opts.insertNew === false);
  const out = { added: 0, updated: 0, unchanged: 0, skipped: 0, errors: [] };
  const keyed = rows.filter((r) => r.shopify_line_item_id);
  const existing = new Map();
  for (let i = 0; i < keyed.length; i += CHUNK) {
    const keys = keyed.slice(i, i + CHUNK).map((r) => r.shopify_line_item_id);
    const { data, error } = await supabase.from("rentals").select(SELECT_COLS).in("shopify_line_item_id", keys);
    if (error) { out.errors.push(error.message); return out; }
    (data || []).forEach((d) => existing.set(String(d.shopify_line_item_id), d));
  }
  const fresh = [];
  for (const row of keyed) {
    const cur = existing.get(String(row.shopify_line_item_id));
    if (!cur) { if (insertNew && !row.shopify_cancelled_at) fresh.push(row); else out.skipped++; continue; }
    const patch = {};
    OWNED.forEach((k) => { if (row[k] !== undefined && norm(row[k]) !== norm(cur[k])) patch[k] = row[k]; });
    if (row.waiver && !cur.waiver) patch.waiver = true;
    if (row.shopify_cancelled_at && !cur.shopify_cancelled_at) { patch.shopify_cancelled_at = row.shopify_cancelled_at; patch.shopify_cancel_note = row.shopify_cancel_note || null; }
    if (!Object.keys(patch).length) { out.unchanged++; continue; }
    const { error } = await supabase.from("rentals").update(patch).eq("shopify_line_item_id", row.shopify_line_item_id);
    if (error) out.errors.push(error.message); else out.updated++;
  }
  if (fresh.length) {
    const { error } = await supabase.from("rentals").upsert(fresh, { onConflict: "shopify_line_item_id", ignoreDuplicates: true });
    if (error) out.errors.push(error.message); else out.added += fresh.length;
  }
  return out;
}
async function saveRental(supabase, row, opts) { const r = await saveRentals(supabase, [row], opts); return Object.assign({ error: r.errors[0] ? { message: r.errors[0] } : null }, r); }
module.exports = { saveRentals, saveRental };
