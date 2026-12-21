-- Migration: add is_delivery and delivery_address columns for delivery-order
-- visibility. Visibility only — no driver capacity, no zone blocking, no
-- scheduling. Lets staff see at a glance that an order came in as delivery
-- rather than pickup, and where it's going, same lightweight pattern as the
-- SEASONAL badge.
--
-- Safe to run whether or not an earlier version of this file (is_delivery
-- only) was already applied — every statement is "if not exists".

alter table rentals
  add column if not exists is_delivery boolean default false,
  add column if not exists delivery_address text;

create index if not exists rentals_is_delivery_idx on rentals (is_delivery);
