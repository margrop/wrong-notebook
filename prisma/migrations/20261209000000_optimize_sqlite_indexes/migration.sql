-- 共享成员按 subjectId 读取并按 createdAt 排序：复合索引覆盖筛选与排序
DROP INDEX "ErrorItem_subjectId_idx";
CREATE INDEX "ErrorItem_subjectId_createdAt_idx" ON "ErrorItem"("subjectId", "createdAt");

-- onDelete: SetNull 的外键不会自动建索引；删除错题时按 errorItemId 定位试卷题目
CREATE INDEX "ExamQuestion_errorItemId_idx" ON "ExamQuestion"("errorItemId");

-- 与 @@unique([userId, day]) 完全重复，去掉冗余 B-tree
DROP INDEX "AiDailyUsage_userId_day_idx";
