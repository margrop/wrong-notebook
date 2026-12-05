-- 判重指纹：规范化题干哈希用于精确命中，规范化长度用于 SQL 长度区间粗筛
ALTER TABLE "ErrorItem" ADD COLUMN "normalizedHash" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "normalizedLength" INTEGER;

-- CreateIndex
CREATE INDEX "ErrorItem_userId_normalizedHash_idx" ON "ErrorItem"("userId", "normalizedHash");

-- CreateIndex
CREATE INDEX "ErrorItem_userId_normalizedLength_idx" ON "ErrorItem"("userId", "normalizedLength");
