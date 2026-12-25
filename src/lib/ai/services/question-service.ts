import "server-only";

import type { CandidateTags, DifficultyLevel, GradeLevel, ParsedQuestion, ReanswerContext, ReanswerQuestionResult, TagSuggestionInput, TagSuggestionResult } from '../types';
import type { CustomQuestionTypeInfo } from '@/lib/question/custom-question-type';
import type { LLMClient } from '../llm-client';
import type { FigureService } from './figure-service';
import { generateAnalyzeRequest, generateGradeRecognitionRequest, generateReanswerRequest, generateSimilarQuestionRequest, generateTagSuggestRequest } from '../prompt-requests';
import { getAppConfig } from '../../config';
import { normalizeSubject, parseDifficultyStars, parseGradeRecognition, parseQuestionType, parseTagSuggestion } from '../schema';
import { extractTag, parseQuestionResponse, splitKnowledgePoints } from '../response-parser';
import { prefetchSubjectTags } from '../tag-service';
import { createLogger } from '../../logger';
import { parseFigureBox } from '../figure-box';
import { normalizeMistakeStatusForSave } from '@/lib/question/mistake-status';
import { parseRecognizedGrade } from '@/lib/question/question-grade';
import { normalizeGeneratedQuestion } from '../generated-question';
import { normalizeAiQuestionTags } from '../knowledge-points';
import { resolveTeachingRule } from '../teaching-rules/router';

const logger = createLogger('ai:question');

/** 题目理解与生成领域服务：识题、举一反三、重新解题、年级识别与标签推荐 */
export class QuestionService {
    constructor(
        private readonly client: LLMClient,
        private readonly figureService: FigureService,
    ) {}

    async analyzeImage(
        imageBase64: string,
        mimeType: string = "image/jpeg",
        language: 'zh' | 'en' = 'zh',
        grade?: GradeLevel | null,
        subject?: string | null,
        gradeSemester?: string | null,
        candidateTags?: CandidateTags,
        referenceText?: string | null,
        customQuestionTypes?: readonly CustomQuestionTypeInfo[],
    ): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const tagOptions = candidateTags ? { candidateTags } : await prefetchSubjectTags(subject, grade);
        const systemPrompt = generateAnalyzeRequest(language, grade, subject, {
            customTemplate: config.prompts?.analyze,
            customQuestionTypes,
            ...tagOptions,
        }, gradeSemester, referenceText);

        logger.box('🔍 AI Image Analysis Request', {
            provider: this.client.getProviderName(),
            imageSize: `${imageBase64.length} bytes`,
            mimeType,
            language,
            grade: grade || 'all',
        });
        logger.box('📝 Full System Prompt', systemPrompt.system);

        const startedAt = Date.now();
        try {
            const text = await this.client.run({
                task: 'analyze',
                system: systemPrompt.system,
                user: systemPrompt.user,
                image: { base64: imageBase64, mimeType },
            });
            logger.box('🤖 AI Raw Response', text);
            const parsedResult = normalizeAiQuestionTags(parseQuestionResponse(text), tagOptions);
            logger.box('✅ Parsed & Validated Result', JSON.stringify(parsedResult, null, 2));
            return await this.figureService.redrawAnalyzedFigure(parsedResult, imageBase64, mimeType, parseFigureBox(extractTag(text, "figure_box")), startedAt);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during AI analysis');
            this.client.normalizeError(error);
        }
    }

    async generateSimilarQuestion(
        originalQuestion: string,
        knowledgePoints: string[],
        language: 'zh' | 'en' = 'zh',
        difficulty: DifficultyLevel = 'medium',
        gradeSemester?: string | null,
        originalFigureSvg?: string | null,
        questionType?: string | null,
    ): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const systemPrompt = generateSimilarQuestionRequest(language, originalQuestion, knowledgePoints, difficulty, {
            customTemplate: config.prompts?.similar,
            originalFigureSvg,
            questionType,
        }, gradeSemester);
        const userPrompt = systemPrompt.user;

        logger.info({ provider: this.client.getProviderName(), difficulty, language }, 'Generate Similar Question Request');

        try {
            const text = await this.client.run({ task: 'similar', system: systemPrompt.system, user: userPrompt });
            logger.box('🤖 AI Raw Response', text);
            return normalizeGeneratedQuestion(parseQuestionResponse(text), questionType);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question generation');
            this.client.normalizeError(error);
        }
    }

    async reanswerQuestion(
        questionText: string,
        language: 'zh' | 'en' = 'zh',
        subject?: string | null,
        imageBase64?: string,
        gradeSemester?: string | null,
        candidateTags?: CandidateTags,
        context?: ReanswerContext,
    ): Promise<ReanswerQuestionResult> {
        const config = getAppConfig();
        const teachingRule = resolveTeachingRule({
            subject,
            questionType: context?.questionType,
            knowledgePoints: context?.knowledgePoints,
            gradeSemester,
            customQuestionTypes: context?.customQuestionTypes,
        }, language, config.prompts?.teachingRules);
        const prompt = generateReanswerRequest(language, questionText, subject, {
            candidateTags,
            customTemplate: config.prompts?.reanswer,
            customQuestionTypes: context?.customQuestionTypes,
        }, gradeSemester, teachingRule);

        logger.info({
            provider: this.client.getProviderName(),
            questionLength: questionText.length,
            subject: subject || 'auto',
            hasImage: !!imageBase64,
            ruleId: teachingRule.ruleId,
            ruleMatched: teachingRule.matched,
        }, 'Reanswer Question Request');

        try {
            const text = await this.client.run({
                task: 'reanswer',
                system: prompt.system,
                user: prompt.user,
                image: imageBase64 ? { base64: imageBase64 } : undefined,
                onDelta: context?.onDelta,
                signal: context?.signal,
            });
            logger.debug({ rawResponse: text }, 'AI raw response');

            const wrongAnswerText = extractTag(text, "wrong_answer_text") || "";
            return normalizeAiQuestionTags({
                answerText: extractTag(text, "answer_text") || "",
                analysis: extractTag(text, "analysis") || "",
                knowledgePoints: splitKnowledgePoints(extractTag(text, "knowledge_points")),
                wrongAnswerText,
                mistakeAnalysis: extractTag(text, "mistake_analysis") || "",
                mistakeStatus: normalizeMistakeStatusForSave(extractTag(text, "mistake_status"), wrongAnswerText),
                subject: normalizeSubject(extractTag(text, "subject")),
                gradeSemester: parseRecognizedGrade(extractTag(text, "grade_semester")),
                difficultyStars: parseDifficultyStars(extractTag(text, "difficulty_stars")),
                questionType: parseQuestionType(extractTag(text, "question_type")),
            }, { candidateTags });
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during reanswer');
            this.client.normalizeError(error);
        }
    }

    async recognizeGrade(questionText: string): Promise<string | null> {
        const prompt = generateGradeRecognitionRequest(questionText);
        try {
            const text = await this.client.run({ task: 'recognize-grade', system: prompt.system, user: prompt.user });
            return parseGradeRecognition(text);
        } catch (error) {
            logger.error({ error }, '识别题目年级失败');
            this.client.normalizeError(error);
        }
    }

    async suggestKnowledgeTags(input: TagSuggestionInput): Promise<TagSuggestionResult> {
        const prompt = generateTagSuggestRequest(input);
        logger.info({ provider: this.client.getProviderName(), subject: input.subject, allowedTagCount: input.allowedTags.length, allowCustom: input.allowCustom === true }, 'Tag Suggestion Request');

        try {
            const text = await this.client.run({ task: 'tag-suggest', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Tag suggestion AI raw response');
            return parseTagSuggestion(text, input.allowedTags, input.allowCustom === true);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during tag suggestion');
            this.client.normalizeError(error);
        }
    }
}
