-- CreateTable
CREATE TABLE "MediaRefIndex" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mediaRef" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subjectId" TEXT,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "MediaRefIndex_mediaRef_entity_entityId_key" ON "MediaRefIndex"("mediaRef", "entity", "entityId");
CREATE INDEX "MediaRefIndex_mediaRef_idx" ON "MediaRefIndex"("mediaRef");
CREATE INDEX "MediaRefIndex_userId_mediaRef_idx" ON "MediaRefIndex"("userId", "mediaRef");
CREATE INDEX "MediaRefIndex_entity_entityId_idx" ON "MediaRefIndex"("entity", "entityId");
