// Maps between the Supabase `rentals` table (snake_case columns) and the
// camelCase rental object shape the frontend (trekker.js) uses. Kept in
// one place so the sync function and the frontend never drift apart —
// frontend/trekker.js has its own copy of toRow/toClient for the same
// reason browsers can't `require()` this file directly; keep both in sync
// if a field is ever added.

"use strict";

function toRow(r) {
  return {
    id:                   r.id,
    first_name:           r.firstName   || null,
    last_name:            r.lastName    || null,
    name:                 r.name        || null,
    package:              r.package     || null,
    status:               r.status      || "setup",
    order_number:         r.order       || null,
    is_shopify:           !!r.isShopify,
    shopify_order_id:     r.shopifyOrderId     ? String(r.shopifyOrderId)     : null,
    shopify_line_item_id: r.shopifyLineItemId  ? String(r.shopifyLineItemId)  : null,
    start_date:           r.startDate   || null,   // display "Apr 7"
    end_date:             r.endDate     || null,   // display "Apr 9"
    start_iso:            r.startISO    || null,   // "2026-04-07" — used for date comparisons
    end_iso:              r.endISO      || null,   // "2026-04-09" — used for date comparisons, null for seasonal rentals by design
    // r.days || 1 would silently turn an intentional seasonal `null` back
    // into 1 — explicit null check preserves it instead.
    days:                 r.days === null ? null : (r.days || 1),
    phone:                r.phone       || null,
    email:                r.email       || null,
    waiver:               !!r.waiver,
    is_minor:             !!r.isMinor,
    is_returning:         !!r.isReturning,
    is_overdue:           !!r.isOverdue,
    din:      r.din      === undefined || r.din      === "" ? null : r.din,
    weight:   r.weight   === undefined || r.weight   === "" ? null : r.weight,
    height_ft:r.heightFt === undefined || r.heightFt === "" ? null : r.heightFt,
    height_in:r.heightIn === undefined || r.heightIn === "" ? null : r.heightIn,
    shoe:     r.shoe     === undefined || r.shoe     === "" ? null : r.shoe,
    bsl:      r.bsl      === undefined || r.bsl      === "" ? null : r.bsl,
    age:      r.age      === undefined || r.age      === "" ? null : r.age,
    experience:  r.experience || null,
    skier_type:  r.skierType  || null,
    rental_type: r.rentalType || null,
    equipment:   Array.isArray(r.equipment) ? r.equipment : [],
    notes:       r.notes || "",
    is_seasonal: !!r.isSeasonal,
    age_group:   r.ageGroup || null,
    shopify_product_id: r.shopifyProductId || null,
    shopify_variant_id: r.shopifyVariantId || null,
    is_delivery: !!r.isDelivery,
    delivery_address: r.deliveryAddress || null,
    shopify_cancelled_at: r.shopifyCancelledAt || null,
    shopify_cancel_note: r.shopifyCancelNote || null,
  };
}

module.exports = { toRow };
