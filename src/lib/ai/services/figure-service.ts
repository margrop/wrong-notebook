import "server-only";

import type { FigureResult, ParsedQuestion } from '../types';
import type { LLMClient } from '../llm-client';
import { flowDeadline } from '../llm-client';
import { generateAnalysisFigureRequest, generateFigureFixRequest, generateFigureRequest, generateFigureReviewRequest } from '../prompt-requests';
import { getAppConfig } from '../../config';
import { parseFigure } from '../schema';
import { extractTag } from '../response-parser';
import { createLogger } from '../../logger';
import { sanitizeFigureImage } from '../../figure-image';
import { sanitizeFigureSvg } from '../../figure-svg';
import { findSvgXmlError, repairSvgEntities } from '../figure-validate';
import type { FigureBox } from '../figure-box';
import { prepareFigureImage, renderFigureComparison } from '../figure-image';
import type { PreparedFigureImage } from '../figure-image';

const logger = createLogger('ai:figure');

/** 识别后剩余时间少于此值时不再单独重绘配图（Vercel 函数时长有限），用户可在校对页重新生成 */
export const MIN_FIGURE_REDRAW_MS = 45 * 1000;

/** 配图重绘的参数 */
export interface FigureOptions {
    /** 识别时给出的配图位置；有值时先裁剪出该区域再重绘 */
    box?: FigureBox | null;
    /** 整个流程的截止时刻（毫秒时间戳）；undefined 表示每次调用各自计时 */
    deadlineAt?: number;
}

/** 配图领域服务：负责配图裁剪、SVG 重绘、解析配图生成、比对校正与 XML 合法性修复 */
export class FigureService {
    constructor(private readonly client: LLMClient) {}

    /** 裁剪得到的原配图在入库前校验格式与上限，避免异常大图阻塞后续保存 */
    private toCroppedFigureImage(image: PreparedFigureImage): string | null {
        return image.cropped ? sanitizeFigureImage(`data:image/png;base64,${image.base64}`) : null;
    }

    /**
     * 识别完成后单独重绘配图：识别只给出配图位置，这里裁剪出配图区域后专门画 SVG。
     * 重绘失败或剩余时间不足时不影响识别结果，配图留空（识别回复中若仍带 SVG，校验后沿用），用户可在校对页重新生成。
     */
    async redrawAnalyzedFigure(
        parsed: ParsedQuestion,
        imageBase64: string,
        mimeType: string,
        box: FigureBox | null,
        startedAt: number,
    ): Promise<ParsedQuestion> {
        if (!parsed.hasFigure) return parsed;
        const deadlineAt = flowDeadline(startedAt);
        const fallback = async () => {
            const image = await prepareFigureImage(imageBase64, mimeType, box);
            return {
                ...parsed,
                figureSvg: parsed.figureSvg ? await this.ensureValidFigureSvg(parsed.figureSvg, deadlineAt) : null,
                figureImage: this.toCroppedFigureImage(image),
            };
        };
        if (deadlineAt !== undefined && deadlineAt - Date.now() < MIN_FIGURE_REDRAW_MS) {
            logger.warn({ provider: this.client.getProviderName(), remainingMs: deadlineAt - Date.now() }, 'Not enough time left to redraw figure after analysis');
            return fallback();
        }
        try {
            const figure = await this.drawFigure(imageBase64, mimeType, parsed.questionText, { box, deadlineAt });
            if (!figure.hasFigure) return { ...parsed, hasFigure: false, figureSvg: null, figureImage: null };
            if (figure.figureSvg) return { ...parsed, figureSvg: figure.figureSvg, figureImage: figure.figureImage };
            logger.warn({ provider: this.client.getProviderName(), hasBox: !!box }, 'Figure redraw returned no valid SVG');
        } catch (error) {
            logger.warn({ provider: this.client.getProviderName(), error }, 'Figure redraw after analysis failed');
        }
        return fallback();
    }

    async generateFigureSvg(imageBase64: string, mimeType: string, questionText?: string | null): Promise<FigureResult> {
        try {
            return await this.drawFigure(imageBase64, mimeType, questionText, { deadlineAt: flowDeadline(Date.now()) });
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during figure SVG generation');
            this.client.normalizeError(error);
        }
    }

    /** 为解析绘制配图：模型判断解析无需图说明时返回空配图 */
    async generateAnalysisFigure(questionText: string, analysis: string, figureSvg?: string | null): Promise<FigureResult> {
        const prompt = generateAnalysisFigureRequest(questionText, analysis, figureSvg);
        try {
            const text = await this.client.run({
                task: 'figure',
                system: prompt.system,
                user: prompt.user,
                deadlineAt: flowDeadline(Date.now()),
            });
            logger.debug({ rawResponse: text }, 'Analysis figure AI raw response');
            const hasFigure = extractTag(text, 'analysis_has_figure')?.trim().toLowerCase() === 'true';
            const svg = sanitizeFigureSvg(extractTag(text, 'analysis_figure_svg'));
            if (!hasFigure || !svg) return { hasFigure: false, figureSvg: null };
            const valid = await this.ensureValidFigureSvg(svg, flowDeadline(Date.now()));
            return { hasFigure: !!valid, figureSvg: valid };
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during analysis figure SVG generation');
            this.client.normalizeError(error);
        }
    }

    /** 重绘配图：准备图片（按位置裁剪、统一尺寸）→ 画 SVG → 校验 XML */
    private async drawFigure(imageBase64: string, mimeType: string, questionText: string | null | undefined, options: FigureOptions): Promise<FigureResult> {
        const image = await prepareFigureImage(imageBase64, mimeType, options.box ?? null);
        const figureImage = this.toCroppedFigureImage(image);
        const canvas = image.width && image.height ? { width: image.width, height: image.height, cropped: image.cropped } : null;
        const prompt = generateFigureRequest(questionText, canvas);
        logger.info({ provider: this.client.getProviderName(), imageSize: image.base64.length, canvas }, 'Figure SVG Request');

        const text = await this.client.run({
            task: 'figure',
            system: prompt.system,
            user: prompt.user,
            image: { base64: image.base64, mimeType: image.mimeType },
            extraUserText: '请重新绘制图中题目的配图。',
            deadlineAt: options.deadlineAt,
        });
        logger.debug({ rawResponse: text }, 'Figure SVG AI raw response');
        const figure = parseFigure(extractTag(text, "has_figure"), extractTag(text, "figure_svg"));
        if (!figure.hasFigure) return { hasFigure: false, figureSvg: null, figureImage: null };
        if (!figure.figureSvg) return { ...figure, figureImage };
        const figureSvg = await this.ensureValidFigureSvg(figure.figureSvg, options.deadlineAt);
        if (!figureSvg || getAppConfig().figureReview !== true) return { ...figure, figureSvg, figureImage };
        return { ...figure, figureSvg: await this.reviewFigure(image, figureSvg, questionText, options.deadlineAt), figureImage };
    }

    /**
     * 比对校正（系统设置开启时）：把原配图与 SVG 渲染结果并排交给模型，找出差异并修正。
     * 无法渲染对比图、剩余时间不足、调用失败或修正结果无效时保留原 SVG。
     */
    private async reviewFigure(image: PreparedFigureImage, figureSvg: string, questionText: string | null | undefined, deadlineAt: number | undefined): Promise<string> {
        if (!image.width || !image.height) return figureSvg;
        if (deadlineAt !== undefined && deadlineAt - Date.now() < MIN_FIGURE_REDRAW_MS) return figureSvg;
        const prompt = generateFigureReviewRequest(questionText, figureSvg, { width: image.width, height: image.height, cropped: image.cropped });
        const comparison = prompt ? await renderFigureComparison(image, figureSvg) : null;
        if (!prompt || !comparison) return figureSvg;

        try {
            const text = await this.client.run({ task: 'figure', system: prompt.system, user: prompt.user, image: { base64: comparison, mimeType: 'image/png' }, deadlineAt });
            const differences = extractTag(text, "figure_differences")?.trim() || '';
            const revised = sanitizeFigureSvg(extractTag(text, "figure_svg"));
            if (!revised) {
                logger.info({ provider: this.client.getProviderName(), differences }, 'Figure self-check kept the SVG');
                return figureSvg;
            }
            const valid = await this.ensureValidFigureSvg(revised, deadlineAt);
            logger.info({ provider: this.client.getProviderName(), differences, revised: !!valid }, 'Figure self-check revised the SVG');
            return valid ?? figureSvg;
        } catch (error) {
            logger.warn({ provider: this.client.getProviderName(), error }, 'Figure self-check failed, keeping the SVG');
            return figureSvg;
        }
    }

    /**
     * 保证配图是合法 XML：先本地修复实体，仍不合法时把解析错误交给模型修正一次。
     * 修不好时返回 null，不保存浏览器显示不出来的配图；修正调用失败不影响已有结果。
     */
    async ensureValidFigureSvg(svg: string, deadlineAt?: number): Promise<string | null> {
        const repaired = repairSvgEntities(svg);
        const xmlError = findSvgXmlError(repaired);
        if (!xmlError) return repaired;
        logger.warn({ provider: this.client.getProviderName(), xmlError }, 'Figure SVG is not well-formed XML, asking AI to fix');

        try {
            const prompt = generateFigureFixRequest(repaired, xmlError);
            const text = await this.client.run({ task: 'figure', system: prompt.system, user: prompt.user, deadlineAt });
            const fixed = sanitizeFigureSvg(extractTag(text, "figure_svg"));
            const result = fixed ? repairSvgEntities(fixed) : null;
            const remaining = result ? findSvgXmlError(result) : 'no svg';
            if (result && !remaining) return result;
            logger.warn({ provider: this.client.getProviderName(), xmlError: remaining }, 'Figure SVG still invalid after AI fix, dropping it');
        } catch (error) {
            logger.warn({ provider: this.client.getProviderName(), error }, 'Figure SVG fix request failed, dropping invalid figure');
        }
        return null;
    }
}
