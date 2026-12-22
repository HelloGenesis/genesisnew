-- Monthly retainers (Genesis, 21 Dec 2026). Additive only.
-- Rollback: DROP TABLE "crm_retainers";
-- CreateTable
CREATE TABLE "crm_retainers" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT,
    "monthly_paise" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "term_months" INTEGER,
    "paused_from" DATE,
    "paused_until" DATE,
    "ended_at" DATE,
    "end_reason" TEXT,
    "owner_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_retainers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_retainers_account_id_idx" ON "crm_retainers"("account_id");

-- AddForeignKey
ALTER TABLE "crm_retainers" ADD CONSTRAINT "crm_retainers_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "crm_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_retainers" ADD CONSTRAINT "crm_retainers_monthly_positive" CHECK ("monthly_paise" > 0);
