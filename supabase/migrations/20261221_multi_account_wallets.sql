-- ================================================
-- Migration: Multi-Account Wallet System (BNI, BRI, RDP)
-- Date: 2026-12-21
-- Non-destructive & idempotent. Preserves all historical transactions.
-- Run this in your Supabase SQL Editor.
-- ================================================

BEGIN;

-- 1. Create wallets table (separate cash accounts; investments stay separate)
CREATE TABLE IF NOT EXISTS public.wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  opening_balance BIGINT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, code)
);

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'wallets'
      AND policyname = 'Users manage own wallets'
  ) THEN
    CREATE POLICY "Users manage own wallets" ON public.wallets
      FOR ALL USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 2. Ensure transactions table exists (no-op if already present; preserves all existing rows)
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT CHECK (type IN ('income', 'expense', 'transfer')) NOT NULL,
  amount BIGINT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  date DATE DEFAULT CURRENT_DATE,
  account_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL,
  to_account_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'transactions'
      AND policyname = 'Users manage own transactions'
  ) THEN
    CREATE POLICY "Users manage own transactions" ON public.transactions
      FOR ALL USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 3. Expand transactions table for account attribution & internal transfers
--    Existing historical rows keep account_id = NULL (no guessed attribution, zero data loss).
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS to_account_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL;

-- 3. Safely update transactions.type CHECK constraint to allow 'transfer'
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'transactions'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%income%'
    AND pg_get_constraintdef(c.oid) ILIKE '%expense%'
    AND pg_get_constraintdef(c.oid) NOT ILIKE '%transfer%';

  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', con_name);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'transactions'
      AND c.conname = 'transactions_type_check'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_type_check
      CHECK (type IN ('income', 'expense', 'transfer'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'transactions'
      AND c.conname = 'transactions_transfer_accounts_check'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_transfer_accounts_check
      CHECK (
        type <> 'transfer'
        OR (account_id IS NOT NULL AND to_account_id IS NOT NULL AND account_id <> to_account_id)
      );
  END IF;
END $$;

-- 4. Seed default BNI, BRI, RDP wallets for existing users (idempotent)
INSERT INTO public.wallets (user_id, code, name, opening_balance, sort_order)
SELECT u.id, w.code, w.name, 0, w.sort_order
FROM auth.users u
CROSS JOIN (
  VALUES
    ('BNI', 'BNI', 1),
    ('BRI', 'BRI', 2),
    ('RDP', 'RDP', 3)
) AS w(code, name, sort_order)
ON CONFLICT (user_id, code) DO NOTHING;

-- 5. Helpful indexes for multi-account & date-range queries
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON public.wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON public.transactions(user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON public.transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id ON public.transactions(to_account_id);

COMMIT;

-- ================================================
-- ROLLBACK (run manually only if reverting; deletes transfer rows if uncommented)
-- ================================================
-- BEGIN;
-- -- Review transfer rows before removing them:
-- -- SELECT * FROM public.transactions WHERE type = 'transfer';
-- -- DELETE FROM public.transactions WHERE type = 'transfer';
-- ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_transfer_accounts_check;
-- ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
-- ALTER TABLE public.transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('income', 'expense'));
-- DROP INDEX IF EXISTS idx_transactions_to_account_id;
-- DROP INDEX IF EXISTS idx_transactions_account_id;
-- DROP INDEX IF EXISTS idx_transactions_user_date;
-- DROP INDEX IF EXISTS idx_wallets_user_id;
-- ALTER TABLE public.transactions DROP COLUMN IF EXISTS to_account_id;
-- ALTER TABLE public.transactions DROP COLUMN IF EXISTS account_id;
-- DROP TABLE IF EXISTS public.wallets;
-- COMMIT;

