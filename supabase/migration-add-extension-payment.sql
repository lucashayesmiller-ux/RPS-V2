-- Phone-in rental extensions are flagged as unpaid until staff confirms payment.
-- Safe to run more than once in Supabase SQL Editor.
alter table rentals
  add column if not exists extension_payment_required boolean not null default false,
  add column if not exists extension_payment_note text,
  add column if not exists extension_payment_paid_at timestamptz;

