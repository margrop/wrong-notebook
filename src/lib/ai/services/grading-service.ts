import "server-only";

import type { AnswerGradingInput, AnswerGradingResult, ExamAnswerGradingInput, ExamAnswerGradingResult, MasteryEvaluationInput, MasteryEvaluationResult } from '../types';
import type { LLMClient } from '../llm-client';
import { generateExamGradingRequest, generateGradingRequest, generateMasteryRequest } from '../prompt-requests';
import { parseAnswerGrading, parseExamAnswerGrading, parseMasteryEvaluation } from '../schema';
import { createLogger } from '../../logger';

const logger = createLogger('ai:grading');

/** 判题与掌握度评估领域服务 */
export class GradingService {
    constructor(private readonly client: LLMClient) {}

    async evaluateMastery(input: MasteryEvaluationInput): Promise<MasteryEvaluationResult> {
        const prompt = generateMasteryRequest(input);
        logger.info({ provider: this.client.getProviderName(), historyCount: input.history.length }, 'Mastery Evaluation Request');

        try {
            const text = await this.client.run({ task: 'mastery', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Mastery AI raw response');
            return parseMasteryEvaluation(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during mastery evaluation');
            this.client.normalizeError(error);
        }
    }

    async gradeAnswer(input: AnswerGradingInput): Promise<AnswerGradingResult> {
        const prompt = generateGradingRequest(input);
        logger.info({ provider: this.client.getProviderName() }, 'Answer Grading Request');

        try {
            const text = await this.client.run({ task: 'grading', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Grading AI raw response');
            return parseAnswerGrading(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during answer grading');
            this.client.normalizeError(error);
        }
    }

    /** 试卷逐题批改；复用判题传输与 grading 任务，额度由调用方按 grade 操作扣减 */
    async gradeExamAnswer(input: ExamAnswerGradingInput): Promise<ExamAnswerGradingResult> {
        const prompt = generateExamGradingRequest(input);
        logger.info({ provider: this.client.getProviderName(), hasImage: !!input.imageBase64, subQuestionCount: input.subQuestions?.length ?? 0 }, 'Exam Answer Grading Request');

        try {
            const text = await this.client.run({
                task: 'grading',
                system: prompt.system,
                user: prompt.user,
                image: input.imageBase64 ? { base64: input.imageBase64, mimeType: input.mimeType || 'image/png' } : undefined,
            });
            logger.debug({ rawResponse: text }, 'Exam grading AI raw response');
            return parseExamAnswerGrading(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during exam answer grading');
            this.client.normalizeError(error);
        }
    }
}
