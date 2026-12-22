-- Project first due date and finance credits (Genesis, 21 Dec 2026). Additive only.
-- Rollback: DROP TABLE "crm_finance_credits"; ALTER TABLE "crm_projects" DROP COLUMN "first_due_date";
ALTER TABLE "crm_projects" ADD COLUMN "first_due_date" DATE;
-- Projects that already have a due date keep it as their first.
UPDATE "crm_projects" SET "first_due_date" = "due_date" WHERE "due_date" IS NOT NULL AND "first_due_date" IS NULL;

CREATE TABLE "crm_finance_credits" (
    "id" TEXT NOT NULL,
    "due_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "date" DATE NOT NULL,
    "reversed_at" TIMESTAMP(3),
    "idempotency_key" TEXT,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_finance_credits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "crm_finance_credits_amount_positive" CHECK ("amount_paise" > 0)
);
CREATE UNIQUE INDEX "crm_finance_credits_idempotency_key_key" ON "crm_finance_credits"("idempotency_key");
CREATE INDEX "crm_finance_credits_due_id_idx" ON "crm_finance_credits"("due_id");
ALTER TABLE "crm_finance_credits" ADD CONSTRAINT "crm_finance_credits_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "crm_finance_dues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
