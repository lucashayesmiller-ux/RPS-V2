-- Migration: remember when a Shopify order was cancelled / refunded / voided.
-- Safe to re-run. Additive only.
alter table rentals
  add column if not exists shopify_cancelled_at timestamptz,
  add column if not exists shopify_cancel_note  text;
