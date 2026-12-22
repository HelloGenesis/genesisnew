-- Creator bookings, their deliverables, partner bills with allocations, creator portal access (Genesis, 21 Dec 2026). Additive only.
-- Rollback: DROP TABLE "crm_bill_allocations", "crm_partner_bills", "crm_creator_deliverables", "crm_creator_assignments", "crm_creator_access";
-- CreateTable
CREATE TABLE "crm_creator_assignments" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "engagement" TEXT NOT NULL DEFAULT 'INFLUENCER',
    "booking" TEXT NOT NULL DEFAULT 'DRAFT',
    "production" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "settlement" TEXT NOT NULL DEFAULT 'UNBILLED',
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "fee_paise" INTEGER,
    "client_price_paise" INTEGER,
    "barter_item" TEXT,
    "commission_percent" DOUBLE PRECISION,
    "sales_paise" INTEGER,
    "returns_paise" INTEGER,
    "payee_account_id" TEXT,
    "brand_account_id" TEXT,
    "rights_channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rights_territory" TEXT,
    "rights_trigger" TEXT,
    "rights_start" DATE,
    "rights_months" INTEGER,
    "exclusivity" TEXT,
    "consent_evidence" TEXT,
    "consent_expiry" DATE,
    "brand_approved" BOOLEAN NOT NULL DEFAULT false,
    "conflict" BOOLEAN NOT NULL DEFAULT false,
    "terms" TEXT,
    "owner_id" TEXT,
    "import_key" TEXT,
    "source_quote_id" TEXT,
    "source_revision" INTEGER,
    "replaces_id" TEXT,
    "end_reason" TEXT,
    "earned_paise" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_creator_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_creator_deliverables" (
    "id" TEXT NOT NULL,
    "assignment_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "format" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "platform" TEXT,
    "location" TEXT,
    "brand_account_id" TEXT,
    "due_date" DATE,
    "needs_post" BOOLEAN NOT NULL DEFAULT false,
    "needs_tag" BOOLEAN NOT NULL DEFAULT false,
    "needs_live_link" BOOLEAN NOT NULL DEFAULT false,
    "needs_attendance" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "file_url" TEXT,
    "live_url" TEXT,
    "live_verified_at" TIMESTAMP(3),
    "tag_verified" BOOLEAN NOT NULL DEFAULT false,
    "attended_at" TIMESTAMP(3),
    "handed_over_at" TIMESTAMP(3),
    "metrics" JSONB,
    "metrics_at" TIMESTAMP(3),
    "feedback" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_creator_deliverables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_partner_bills" (
    "id" TEXT NOT NULL,
    "payee_kind" TEXT NOT NULL,
    "creator_id" TEXT,
    "account_id" TEXT,
    "payee_key" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "tax_paise" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "file_url" TEXT,
    "note" TEXT,
    "due_date" DATE,
    "submitted_by_id" TEXT,
    "verified_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_partner_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_bill_allocations" (
    "id" TEXT NOT NULL,
    "bill_id" TEXT NOT NULL,
    "assignment_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,

    CONSTRAINT "crm_bill_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_creator_access" (
    "id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'SELF',
    "agency_id" TEXT,
    "can_see_rates" BOOLEAN NOT NULL DEFAULT true,
    "can_bill" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_creator_access_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_creator_assignments_creator_id_idx" ON "crm_creator_assignments"("creator_id");

-- CreateIndex
CREATE INDEX "crm_creator_assignments_project_id_booking_idx" ON "crm_creator_assignments"("project_id", "booking");

-- CreateIndex
CREATE UNIQUE INDEX "crm_creator_assignments_project_id_import_key_key" ON "crm_creator_assignments"("project_id", "import_key");

-- CreateIndex
CREATE INDEX "crm_creator_deliverables_assignment_id_idx" ON "crm_creator_deliverables"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_partner_bills_payee_key_number_key" ON "crm_partner_bills"("payee_key", "number");

-- CreateIndex
CREATE INDEX "crm_bill_allocations_assignment_id_idx" ON "crm_bill_allocations"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_bill_allocations_bill_id_assignment_id_key" ON "crm_bill_allocations"("bill_id", "assignment_id");

-- CreateIndex
CREATE INDEX "crm_creator_access_email_idx" ON "crm_creator_access"("email");

-- CreateIndex
CREATE UNIQUE INDEX "crm_creator_access_creator_id_email_key" ON "crm_creator_access"("creator_id", "email");

-- AddForeignKey
ALTER TABLE "crm_creator_assignments" ADD CONSTRAINT "crm_creator_assignments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "crm_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_creator_assignments" ADD CONSTRAINT "crm_creator_assignments_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "crm_creators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_creator_assignments" ADD CONSTRAINT "crm_creator_assignments_payee_account_id_fkey" FOREIGN KEY ("payee_account_id") REFERENCES "crm_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_creator_deliverables" ADD CONSTRAINT "crm_creator_deliverables_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "crm_creator_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_partner_bills" ADD CONSTRAINT "crm_partner_bills_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "crm_creators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_partner_bills" ADD CONSTRAINT "crm_partner_bills_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "crm_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_bill_allocations" ADD CONSTRAINT "crm_bill_allocations_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "crm_partner_bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_bill_allocations" ADD CONSTRAINT "crm_bill_allocations_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "crm_creator_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_creator_access" ADD CONSTRAINT "crm_creator_access_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "crm_creators"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_partner_bills" ADD CONSTRAINT "crm_partner_bills_amount_positive" CHECK ("amount_paise" > 0);
ALTER TABLE "crm_bill_allocations" ADD CONSTRAINT "crm_bill_allocations_amount_positive" CHECK ("amount_paise" > 0);
