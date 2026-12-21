-- Finance (Genesis, 21 Dec 2026): accounts, a cash ledger and dues. Additive only.
-- Rollback: DROP TABLE "crm_finance_entries", "crm_finance_dues", "crm_finance_accounts"; DROP TYPE "BizDivision", "FinanceAccountKind", "FinanceDirection", "FinanceDueStatus";
CREATE TYPE "BizDivision" AS ENUM ('MEDIA', 'ESTATE', 'COWORKING', 'BOUNCE_TOWN', 'SHARED');
CREATE TYPE "FinanceAccountKind" AS ENUM ('BANK', 'CASH', 'UPI', 'CARD');
CREATE TYPE "FinanceDirection" AS ENUM ('IN', 'OUT');
CREATE TYPE "FinanceDueStatus" AS ENUM ('OPEN', 'PARTIAL', 'PAID', 'CANCELLED');

CREATE TABLE "crm_finance_accounts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "FinanceAccountKind" NOT NULL DEFAULT 'BANK',
    "division" "BizDivision" NOT NULL DEFAULT 'SHARED',
    "last4" TEXT,
    "opening_paise" INTEGER NOT NULL DEFAULT 0,
    "opening_date" DATE NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "crm_finance_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_finance_dues" (
    "id" TEXT NOT NULL,
    "direction" "FinanceDirection" NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "counterparty" TEXT,
    "division" "BizDivision" NOT NULL DEFAULT 'SHARED',
    "due_date" DATE NOT NULL,
    "expected_date" DATE,
    "amount_paise" INTEGER NOT NULL,
    "status" "FinanceDueStatus" NOT NULL DEFAULT 'OPEN',
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "refundable" BOOLEAN NOT NULL DEFAULT false,
    "project_id" TEXT,
    "note" TEXT,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "crm_finance_dues_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "crm_finance_dues_source_type_source_id_key" ON "crm_finance_dues"("source_type", "source_id");
CREATE INDEX "crm_finance_dues_status_due_date_idx" ON "crm_finance_dues"("status", "due_date");

CREATE TABLE "crm_finance_entries" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "direction" "FinanceDirection" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "division" "BizDivision" NOT NULL DEFAULT 'SHARED',
    "kind" TEXT NOT NULL,
    "counterparty" TEXT,
    "method" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "due_id" TEXT,
    "transfer_id" TEXT,
    "reversal_of_id" TEXT,
    "idempotency_key" TEXT,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_finance_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "crm_finance_entries_amount_positive" CHECK ("amount_paise" > 0)
);
CREATE UNIQUE INDEX "crm_finance_entries_reversal_of_id_key" ON "crm_finance_entries"("reversal_of_id");
CREATE UNIQUE INDEX "crm_finance_entries_idempotency_key_key" ON "crm_finance_entries"("idempotency_key");
CREATE INDEX "crm_finance_entries_account_id_date_idx" ON "crm_finance_entries"("account_id", "date");
CREATE INDEX "crm_finance_entries_due_id_idx" ON "crm_finance_entries"("due_id");
CREATE INDEX "crm_finance_entries_date_idx" ON "crm_finance_entries"("date");
ALTER TABLE "crm_finance_entries" ADD CONSTRAINT "crm_finance_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "crm_finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_finance_entries" ADD CONSTRAINT "crm_finance_entries_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "crm_finance_dues"("id") ON DELETE SET NULL ON UPDATE CASCADE;
