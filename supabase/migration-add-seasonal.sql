-- Migration: add is_seasonal and age_group columns for Seasonal Rentals
-- (Adult/Kids Seasonal Rental products, Ski/Snowboard variants).
-- Run this in Supabase SQL Editor — safe to run before or after
-- migration-add-iso-dates.sql, independent of it.
--
-- A seasonal rental reuses every existing rental field (status, DIN,
-- equipment, waiver, etc.) — these two columns are the only genuinely
-- new data a seasonal rental needs beyond what a regular rental already
-- has. No separate table, no separate status system.

alter table rentals
  add column if not exists is_seasonal boolean default false,
  add column if not exists age_group   text, -- 'adult' | 'kids', only set when is_seasonal is true
  add column if not exists shopify_product_id text,
  add column if not exists shopify_variant_id text;

create index if not exists rentals_is_seasonal_idx on rentals (is_seasonal);
