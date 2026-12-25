-- AlterTable
ALTER TABLE "InboundMessage" ADD COLUMN     "handoffReason" TEXT,
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AssistantSession" (
    "phone" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "busyUntil" TIMESTAMP(3),
    "day" TEXT NOT NULL,
    "replies" INTEGER NOT NULL DEFAULT 0,
    "bookings" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssistantSession_pkey" PRIMARY KEY ("phone")
);

-- CreateTable
CREATE TABLE "AssistantReply" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantReply_phone_createdAt_idx" ON "AssistantReply"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "InboundMessage_from_receivedAt_idx" ON "InboundMessage"("from", "receivedAt");
