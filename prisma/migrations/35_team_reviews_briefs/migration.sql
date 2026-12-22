-- Team bookings and capacity, review rounds and comments, brief kinds and versions (Genesis, 21 Dec 2026). Additive only.
-- Rollback: DROP TABLE "crm_team_capacity", "crm_team_bookings", "crm_deliverable_comments", "crm_brief_versions"; ALTER TABLE "crm_projects" DROP COLUMN "included_rounds"; ALTER TABLE "crm_deliverables" DROP COLUMN "round_used", DROP COLUMN "over_limit", DROP COLUMN "extra_approved_at", DROP COLUMN "extra_note", DROP COLUMN "link_revoked_at"; ALTER TABLE "crm_briefs" DROP COLUMN "kind", DROP COLUMN "answers", DROP COLUMN "version";
-- AlterTable
ALTER TABLE "crm_briefs" ADD COLUMN     "answers" JSONB,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "crm_deliverables" ADD COLUMN     "extra_approved_at" TIMESTAMP(3),
ADD COLUMN     "extra_note" TEXT,
ADD COLUMN     "link_revoked_at" TIMESTAMP(3),
ADD COLUMN     "over_limit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "round_used" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "crm_projects" ADD COLUMN     "included_rounds" INTEGER;

-- CreateTable
CREATE TABLE "crm_brief_versions" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "note" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_brief_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_deliverable_comments" (
    "id" TEXT NOT NULL,
    "deliverable_id" TEXT NOT NULL,
    "parent_id" TEXT,
    "author_id" TEXT,
    "author_name" TEXT NOT NULL,
    "author_kind" TEXT NOT NULL DEFAULT 'staff',
    "body" TEXT NOT NULL,
    "at_seconds" DOUBLE PRECISION,
    "until_seconds" DOUBLE PRECISION,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "resolved_at" TIMESTAMP(3),
    "resolved_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_deliverable_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_team_bookings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "project_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'WORK',
    "role" TEXT,
    "week_start" DATE NOT NULL,
    "tenths" INTEGER NOT NULL,
    "tentative" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_team_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_team_capacity" (
    "user_id" TEXT NOT NULL,
    "weekly_hours" INTEGER NOT NULL DEFAULT 40,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "division" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_team_capacity_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_brief_versions_brief_id_version_key" ON "crm_brief_versions"("brief_id", "version");

-- CreateIndex
CREATE INDEX "crm_deliverable_comments_deliverable_id_idx" ON "crm_deliverable_comments"("deliverable_id");

-- CreateIndex
CREATE INDEX "crm_team_bookings_week_start_idx" ON "crm_team_bookings"("week_start");

-- CreateIndex
CREATE INDEX "crm_team_bookings_user_id_week_start_idx" ON "crm_team_bookings"("user_id", "week_start");

-- CreateIndex
CREATE INDEX "crm_team_bookings_project_id_idx" ON "crm_team_bookings"("project_id");

-- AddForeignKey
ALTER TABLE "crm_brief_versions" ADD CONSTRAINT "crm_brief_versions_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "crm_briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_deliverable_comments" ADD CONSTRAINT "crm_deliverable_comments_deliverable_id_fkey" FOREIGN KEY ("deliverable_id") REFERENCES "crm_deliverables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_team_bookings" ADD CONSTRAINT "crm_team_bookings_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "crm_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bookings hold a positive number of hours.
ALTER TABLE "crm_team_bookings" ADD CONSTRAINT "crm_team_bookings_tenths_positive" CHECK ("tenths" > 0);
