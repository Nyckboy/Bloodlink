-- PostGIS is required for the location column
CREATE EXTENSION IF NOT EXISTS postgis;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "donors" (
    "id" UUID NOT NULL,
    "keycloak_id" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "phone" TEXT,
    "blood_type" TEXT,
    "birth_date" DATE,
    "sex" CHAR(1),
    "weight_kg" DECIMAL(5,1),
    "city" TEXT,
    "address" TEXT,
    "location" geography(Point, 4326),
    "alert_radius_km" INTEGER NOT NULL DEFAULT 10,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "last_donation_date" DATE,
    "consent_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "donors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "donations" (
    "id" UUID NOT NULL,
    "donor_id" UUID NOT NULL,
    "center_id" TEXT NOT NULL,
    "request_id" TEXT,
    "date" DATE NOT NULL,
    "volume_ml" INTEGER NOT NULL,
    "blood_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "donations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "event_id" TEXT NOT NULL,
    "consumer" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id","consumer")
);

-- CreateIndex
CREATE UNIQUE INDEX "donors_keycloak_id_key" ON "donors"("keycloak_id");

-- CreateIndex
CREATE INDEX "donors_location_idx" ON "donors" USING GIST ("location");

-- CreateIndex
CREATE INDEX "donations_donor_id_date_idx" ON "donations"("donor_id", "date");

-- AddForeignKey
ALTER TABLE "donations" ADD CONSTRAINT "donations_donor_id_fkey" FOREIGN KEY ("donor_id") REFERENCES "donors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

