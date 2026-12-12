-- AlterTable
ALTER TABLE "ErrorItem" ADD COLUMN "nextReviewAt" DATETIME;
ALTER TABLE "ErrorItem" ADD COLUMN "reviewStage" INTEGER;
ALTER TABLE "ErrorItem" ADD COLUMN "reviewTimeZone" TEXT;

-- CreateIndex
CREATE INDEX "ErrorItem_userId_nextReviewAt_idx" ON "ErrorItem"("userId", "nextReviewAt");
CREATE INDEX "ErrorItem_userId_subjectId_nextReviewAt_idx" ON "ErrorItem"("userId", "subjectId", "nextReviewAt");
CREATE INDEX "ErrorItem_userId_reviewTimeZone_idx" ON "ErrorItem"("userId", "reviewTimeZone");
