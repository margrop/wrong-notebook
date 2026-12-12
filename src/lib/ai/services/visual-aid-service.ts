import "server-only";

import type { GeogebraAnalysisResult } from '../types';
import type { LLMClient } from '../llm-client';
import { generateGeogebraRequest, generateSvgAnimationRequest, generateSvgNarrationRequest } from '../prompt-requests';
import { parseNarration, sanitizeSvgAnimation } from '../../svg-animation';
import type { NarrationSegment } from '../../svg-animation';
import { extractJsonObject } from '../json';
import { extractTag } from '../response-parser';
import { createLogger } from '../../logger';

const logger = createLogger('ai:visual-aid');

/** 可视化讲解领域服务：GeoGebra 几何分析、SVG 动画生成与动画旁白脚本生成 */
export class VisualAidService {
    constructor(private readonly client: LLMClient) {}

    async analyzeForGeogebra(questionText: string, answerText: string, analysis: string, previousErrors?: string): Promise<GeogebraAnalysisResult> {
        const prompt = generateGeogebraRequest(questionText, answerText, analysis, previousErrors);
        logger.info({ provider: this.client.getProviderName(), questionLength: questionText.length }, 'GeoGebra Analysis Request');

        try {
            const text = await this.client.run({ task: 'geogebra', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'GeoGebra AI raw response');
            const parsed = extractJsonObject(text) as { suitable?: unknown; commands?: unknown; description?: unknown };
            return {
                suitable: Boolean(parsed.suitable),
                commands: Array.isArray(parsed.commands) ? parsed.commands : [],
                description: typeof parsed.description === 'string' ? parsed.description : "",
            };
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during GeoGebra analysis');
            this.client.normalizeError(error);
        }
    }

    async generateSvgAnimation(questionText: string, answerText: string, analysis: string, figureSvg?: string | null, language: 'zh' | 'en' = 'zh'): Promise<string | null> {
        const prompt = generateSvgAnimationRequest(questionText, answerText, analysis, figureSvg, language);
        logger.info({ provider: this.client.getProviderName(), questionLength: questionText.length }, 'SVG Animation Request');

        try {
            const text = await this.client.run({ task: 'svg-animation', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG animation AI raw response');
            return sanitizeSvgAnimation(extractTag(text, "svg_animation") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG animation generation');
            this.client.normalizeError(error);
        }
    }

    async generateSvgNarration(questionText: string, answerText: string, analysis: string, svgAnimation: string, language: 'zh' | 'en' = 'zh'): Promise<NarrationSegment[] | null> {
        const prompt = generateSvgNarrationRequest(questionText, answerText, analysis, svgAnimation, language);
        logger.info({ provider: this.client.getProviderName(), svgLength: svgAnimation.length }, 'SVG Narration Request');

        try {
            const text = await this.client.run({ task: 'svg-narration', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG narration AI raw response');
            return parseNarration(extractTag(text, "narration") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG narration generation');
            this.client.normalizeError(error);
        }
    }
}
