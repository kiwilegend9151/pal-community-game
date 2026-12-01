-- CreateTable
CREATE TABLE "ChristmasEventProgress" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "eventYear" INTEGER NOT NULL,
    "catches" INTEGER NOT NULL DEFAULT 0,
    "rewardClaimed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChristmasEventProgress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChristmasEventProgress_eventYear_idx" ON "ChristmasEventProgress"("eventYear");

-- CreateIndex
CREATE UNIQUE INDEX "ChristmasEventProgress_playerId_eventYear_key" ON "ChristmasEventProgress"("playerId", "eventYear");
