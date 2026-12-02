-- CreateTable
CREATE TABLE "CustomQuestionType" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "nameZh" TEXT NOT NULL,
    "nameEn" TEXT,
    "instructions" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CustomQuestionType_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CustomQuestionType_userId_order_idx" ON "CustomQuestionType"("userId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "CustomQuestionType_userId_key_key" ON "CustomQuestionType"("userId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CustomQuestionType_userId_nameZh_key" ON "CustomQuestionType"("userId", "nameZh");

