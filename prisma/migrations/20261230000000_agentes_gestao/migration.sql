-- CreateTable
CREATE TABLE "AgentReview" (
    "key" TEXT NOT NULL,
    "stamp" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "until" TIMESTAMP(3),

    CONSTRAINT "AgentReview_pkey" PRIMARY KEY ("key")
);
