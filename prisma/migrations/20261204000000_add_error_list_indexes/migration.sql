-- CreateIndex
CREATE INDEX "ErrorItem_userId_subjectId_createdAt_idx" ON "ErrorItem"("userId", "subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "ErrorItem_userId_paperLevel_createdAt_idx" ON "ErrorItem"("userId", "paperLevel", "createdAt");

-- CreateIndex
CREATE INDEX "ErrorItem_userId_questionType_createdAt_idx" ON "ErrorItem"("userId", "questionType", "createdAt");

-- CreateIndex
CREATE INDEX "KnowledgeTag_name_idx" ON "KnowledgeTag"("name");
