-- 历史重名题库：保留最早插入的一条原名，其余追加唯一 ID 后缀；题目仍归属各自题库
UPDATE "QuestionBank"
SET "name" = "name" || '（重复-' || "id" || '）'
WHERE "rowid" NOT IN (SELECT MIN("rowid") FROM "QuestionBank" GROUP BY "name");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionBank_name_key" ON "QuestionBank"("name");
