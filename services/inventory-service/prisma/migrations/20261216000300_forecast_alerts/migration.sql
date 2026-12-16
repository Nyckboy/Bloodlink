-- CreateTable
CREATE TABLE "forecast_alerts" (
    "center_id" UUID NOT NULL,
    "blood_type" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "forecast_alerts_pkey" PRIMARY KEY ("center_id","blood_type","week")
);

