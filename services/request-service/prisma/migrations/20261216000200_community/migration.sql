-- CreateTable
CREATE TABLE "community_requests" (
    "id" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "patient_name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "blood_type" TEXT NOT NULL,
    "units_needed" INTEGER NOT NULL,
    "urgency" TEXT NOT NULL,
    "hospital_name" TEXT NOT NULL,
    "contact_phone" TEXT NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "center_id" TEXT NOT NULL,
    "center_name" TEXT NOT NULL,
    "center_address" TEXT NOT NULL,
    "center_city" TEXT NOT NULL,
    "center_lat" DOUBLE PRECISION NOT NULL,
    "center_lng" DOUBLE PRECISION NOT NULL,
    "verified_at" TIMESTAMP(3),
    "verified_by" TEXT,
    "report_count" INTEGER NOT NULL DEFAULT 0,
    "notified_count" INTEGER NOT NULL DEFAULT 0,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_targets" (
    "request_id" UUID NOT NULL,
    "donor_id" TEXT NOT NULL,
    "distance_km" DOUBLE PRECISION NOT NULL,
    "notified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_targets_pkey" PRIMARY KEY ("request_id","donor_id")
);

-- CreateTable
CREATE TABLE "community_responses" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "donor_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "donor_first_name" TEXT NOT NULL,
    "donor_phone" TEXT,
    "donor_blood_type" TEXT NOT NULL,
    "distance_km" DOUBLE PRECISION,
    "donation_id" TEXT,
    "responded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_reports" (
    "request_id" UUID NOT NULL,
    "reporter_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_reports_pkey" PRIMARY KEY ("request_id","reporter_id")
);

-- CreateIndex
CREATE INDEX "community_requests_status_deadline_idx" ON "community_requests"("status", "deadline");

-- CreateIndex
CREATE INDEX "community_requests_requester_id_status_idx" ON "community_requests"("requester_id", "status");

-- CreateIndex
CREATE INDEX "community_requests_center_id_status_idx" ON "community_requests"("center_id", "status");

-- CreateIndex
CREATE INDEX "community_targets_donor_id_idx" ON "community_targets"("donor_id");

-- CreateIndex
CREATE INDEX "community_responses_donor_id_idx" ON "community_responses"("donor_id");

-- CreateIndex
CREATE UNIQUE INDEX "community_responses_request_id_donor_id_key" ON "community_responses"("request_id", "donor_id");

-- AddForeignKey
ALTER TABLE "community_targets" ADD CONSTRAINT "community_targets_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "community_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_responses" ADD CONSTRAINT "community_responses_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "community_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_reports" ADD CONSTRAINT "community_reports_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "community_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

