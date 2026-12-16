CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE "donor_projection" (
    "donor_id" UUID NOT NULL,
    "blood_type" TEXT,
    "location" geography(Point, 4326),
    "alert_radius_km" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL,
    "birth_date" DATE,
    "sex" CHAR(1),
    "weight_kg" DOUBLE PRECISION,
    "last_donation_date" DATE,
    "recent_donation_dates" DATE[] NOT NULL DEFAULT ARRAY[]::DATE[],
    "source_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "donor_projection_pkey" PRIMARY KEY ("donor_id")
);

CREATE INDEX "donor_projection_location_idx" ON "donor_projection" USING GIST ("location");
CREATE INDEX "donor_projection_blood_type_available_idx" ON "donor_projection"("blood_type", "available");

CREATE TABLE "processed_events" (
    "event_id" TEXT NOT NULL,
    "consumer" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id","consumer")
);
