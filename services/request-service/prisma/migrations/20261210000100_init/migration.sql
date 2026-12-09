-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "urgent_requests" (
    "id" UUID NOT NULL,
    "center_id" TEXT NOT NULL,
    "center_name" TEXT NOT NULL,
    "center_address" TEXT NOT NULL,
    "center_lat" DOUBLE PRECISION NOT NULL,
    "center_lng" DOUBLE PRECISION NOT NULL,
    "required_types" TEXT[],
    "units_needed" INTEGER NOT NULL,
    "urgency" TEXT NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "created_by" TEXT NOT NULL,
    "notified_count" INTEGER NOT NULL DEFAULT 0,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "urgent_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_targets" (
    "request_id" UUID NOT NULL,
    "donor_id" TEXT NOT NULL,
    "blood_type" TEXT NOT NULL,
    "distance_km" DOUBLE PRECISION NOT NULL,
    "wave" INTEGER NOT NULL DEFAULT 1,
    "notified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_targets_pkey" PRIMARY KEY ("request_id","donor_id")
);

-- CreateTable
CREATE TABLE "request_responses" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "donor_id" TEXT NOT NULL,
    "blood_type" TEXT NOT NULL,
    "distance_km" DOUBLE PRECISION,
    "status" TEXT NOT NULL,
    "donation_id" TEXT,
    "responded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "request_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_suggestions" (
    "id" UUID NOT NULL,
    "center_id" TEXT NOT NULL,
    "blood_type" TEXT NOT NULL,
    "units" INTEGER NOT NULL,
    "min_threshold" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "event_id" TEXT NOT NULL,
    "consumer" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id","consumer")
);

-- CreateIndex
CREATE INDEX "urgent_requests_center_id_status_idx" ON "urgent_requests"("center_id", "status");

-- CreateIndex
CREATE INDEX "urgent_requests_status_deadline_idx" ON "urgent_requests"("status", "deadline");

-- CreateIndex
CREATE INDEX "request_targets_donor_id_idx" ON "request_targets"("donor_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_responses_request_id_donor_id_key" ON "request_responses"("request_id", "donor_id");

-- CreateIndex
CREATE INDEX "stock_suggestions_center_id_status_idx" ON "stock_suggestions"("center_id", "status");

-- AddForeignKey
ALTER TABLE "request_targets" ADD CONSTRAINT "request_targets_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "urgent_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_responses" ADD CONSTRAINT "request_responses_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "urgent_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

