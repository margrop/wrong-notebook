-- 记录单次 AI 补全命中的提示词缓存输入 token 数，便于统计缓存命中情况
ALTER TABLE "AiCompletion" ADD COLUMN "cachedInputTokens" INTEGER;
