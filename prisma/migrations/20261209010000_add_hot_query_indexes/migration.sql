-- CreateIndex
CREATE INDEX "AiUsage_createdAt_idx" ON "AiUsage"("createdAt");

-- CreateIndex
CREATE INDEX "BankQuestion_bankId_createdAt_idx" ON "BankQuestion"("bankId", "createdAt");

-- CreateIndex
CREATE INDEX "ErrorItem_paperLevel_idx" ON "ErrorItem"("paperLevel");

-- CreateIndex
CREATE INDEX "ErrorItem_userId_masteryEvaluatedAt_idx" ON "ErrorItem"("userId", "masteryEvaluatedAt");

-- CreateIndex
CREATE INDEX "ErrorItem_createdAt_idx" ON "ErrorItem"("createdAt");

-- CreateIndex
CREATE INDEX "KnowledgeTag_subject_tagSet_isSystem_idx" ON "KnowledgeTag"("subject", "tagSet", "isSystem");

-- CreateIndex
CREATE INDEX "KnowledgeTag_userId_idx" ON "KnowledgeTag"("userId");
