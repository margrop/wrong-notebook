-- 为自定义题型增加适用学科字段；NULL 表示通用题型（所有科目均显示）
ALTER TABLE "CustomQuestionType" ADD COLUMN "subjectKey" TEXT;
