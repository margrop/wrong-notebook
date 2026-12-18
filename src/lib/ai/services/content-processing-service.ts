import "server-only";

import type { LLMClient } from '../llm-client';
import type { LatexFixInput, LatexFixResult } from '../latex-fix';
import { parseLatexFix } from '../latex-fix';
import type { QuestionSplitInput, QuestionSplitResult } from '../question-split';
import { parseQuestionSplit, splitImagePages } from '../question-split';
import type { TextFixInput, TextFixResult } from '../text-fix';
import { parseTextFix } from '../text-fix';
import { generateLatexFixRequest, generateQuestionSplitRequest, generateTextFixRequest } from '../prompt-requests';
import { createLogger } from '../../logger';

const logger = createLogger('ai:content');

/** 文本与文档处理领域服务：LaTeX 修复、试卷/多图分题与题目文本纠错 */
export class ContentProcessingService {
    constructor(private readonly client: LLMClient) {}

    async fixLatex(input: LatexFixInput): Promise<LatexFixResult> {
        const prompt = generateLatexFixRequest(input);
        logger.info({ provider: this.client.getProviderName(), fields: Object.keys(input) }, 'LaTeX Fix Request');

        try {
            const text = await this.client.run({ task: 'latex-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'LaTeX fix AI raw response');
            return parseLatexFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during LaTeX fix');
            this.client.normalizeError(error);
        }
    }

    async splitQuestions(input: QuestionSplitInput): Promise<QuestionSplitResult> {
        const prompt = generateQuestionSplitRequest(input);
        logger.info({ provider: this.client.getProviderName(), kind: input.kind, pages: input.kind === 'image' ? input.pages?.length ?? 1 : 0 }, 'Question Split Request');
        const images = input.kind === 'image' && input.pages?.length
            ? splitImagePages(input).map((page) => ({ base64: page.imageBase64, mimeType: page.mimeType }))
            : undefined;
        const image = input.kind === 'image' && !images ? { base64: input.imageBase64, mimeType: input.mimeType } : undefined;

        try {
            const text = await this.client.run({ task: 'question-split', system: prompt.system, user: prompt.user, image, images });
            logger.debug({ rawResponse: text }, 'Question split AI raw response');
            return parseQuestionSplit(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question split');
            // handleError 统一把「模型不支持图片」归类为 AI_IMAGE_NOT_SUPPORTED，带图调用均可触发备用渠道
            this.client.normalizeError(error);
        }
    }

    async fixQuestionText(input: TextFixInput): Promise<TextFixResult> {
        const prompt = generateTextFixRequest(input);
        logger.info({ provider: this.client.getProviderName(), questions: input.length }, 'Text Fix Request');

        try {
            const text = await this.client.run({ task: 'text-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Text fix AI raw response');
            return parseTextFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during text fix');
            this.client.normalizeError(error);
        }
    }
}
