import {
    CommandOption,
    EModMatchType,
    ICommandDateRange,
    ICommandMods,
    ICommandQueryData,
    ICommandRange,
} from "@domain/core/Command";
import { BaseScoreQueryDto } from "../Score.dto";
import { EScorePopulation, EScoreQuerySort, ESortOrder } from "../enums/Score.enum";
import { Grade, Score } from "@generated/adapter/types";
import { rangeContains } from "@domain/utils/utils";
import { ModUtils } from "@generated/adapter/mods";
import { DiscordFormatter } from "@domain/discord/formatters/Discord.formatter";
import { dateRangeContains } from "@domain/utils/dateTimeUtils";
import { ScoreUtils } from "./ScoreUtils";

interface IScoreEvaluatorOptions<Q extends BaseScoreQueryDto> {
    query?: CommandOption<ICommandQueryData<Q>>;
    mods: CommandOption<ICommandMods>;
    index: CommandOption<ICommandRange>;
    grade: CommandOption<Grade>;
    sort?: EScoreQuerySort | null;
    order?: ESortOrder;
    defaultSort: EScoreQuerySort;
}

export class BaseScoreEvaluator<Q extends BaseScoreQueryDto = BaseScoreQueryDto> {
    protected readonly query: Q | null;
    protected readonly cleanedContent: string | null;
    protected readonly sortType: EScoreQuerySort;
    private readonly order: ESortOrder;

    constructor(private readonly options: IScoreEvaluatorOptions<Q>) {
        const query = options.query?.unwrapUnchecked();
        const sort = options.sort ?? EScoreQuerySort.Default;
        this.query = query?.data ?? null;
        this.cleanedContent = query?.cleanedContent?.trim() || null;
        this.sortType = sort === EScoreQuerySort.Default ? options.defaultSort : sort;
        this.order = options.order ?? ESortOrder.Descending;
    }

    public get population(): EScorePopulation {
        return EScorePopulation.None;
    }

    public filter<T extends Score>(scores: Array<T>): Array<T> {
        let filtered = scores;

        if (this.options.grade.some()) {
            const grade = this.options.grade.unwrap();
            filtered = filtered.filter((score) => score.grade === grade);
        }

        if (this.options.mods.some()) {
            const modReq = this.options.mods.unwrap();
            const isNoMod = ModUtils.isNoMod(modReq.mods);
            const targetAcronyms = isNoMod ? [] : ModUtils.fromString(modReq.mods).map((m) => m.acronym);

            filtered = filtered.filter((score) => {
                const scoreAcronyms = score.mods.map((m) => m.acronym);

                /**
                 * Handle NoMod filtering.
                 */
                if (isNoMod) {
                    switch (modReq.type) {
                        case EModMatchType.Include:
                        case EModMatchType.Match:
                            return scoreAcronyms.length === 0;
                        case EModMatchType.Exclude:
                            return scoreAcronyms.length > 0;
                        default:
                            return true;
                    }
                }

                switch (modReq.type) {
                    case EModMatchType.Include:
                        return targetAcronyms.every((m) => scoreAcronyms.includes(m));
                    case EModMatchType.Match:
                        return (
                            scoreAcronyms.length === targetAcronyms.length &&
                            targetAcronyms.every((m) => scoreAcronyms.includes(m))
                        );
                    case EModMatchType.Exclude:
                        return !targetAcronyms.some((m) => scoreAcronyms.includes(m));
                    default:
                        return true;
                }
            });
        }

        if (this.query) {
            const q = this.query;
            filtered = filtered.filter((score) => {
                if (q.accuracy.some() && !rangeContains(q.accuracy.unwrap(), score.accuracy)) return false;
                if (q.combo.some() && !rangeContains(q.combo.unwrap(), score.maxCombo)) return false;
                if (q.misses.some() && !rangeContains(q.misses.unwrap(), score.statistics.miss)) return false;
                if (q.score.some() && !rangeContains(q.score.unwrap(), score.totalScore)) return false;
                if (q.date.some() && !dateRangeContains(q.date.unwrap(), score.endedAt)) return false;
                return true;
            });
        }

        return filtered;
    }

    public index<T extends Score>(scores: Array<T>): Array<T> {
        if (!this.options.index.some()) return scores;

        const range = this.options.index.unwrap();

        if (range.exact !== undefined) {
            const exactIdx = range.exact - 1;
            return scores[exactIdx] ? [scores[exactIdx]] : [];
        }

        const min = range.min ? (range.minInclusive ? range.min - 1 : range.min) : 0;
        const max = range.max ? (range.maxInclusive ? range.max : range.max - 1) : scores.length;

        return scores.slice(Math.max(0, min), Math.max(0, max));
    }

    public sort<T extends Score>(scores: Array<T>): Array<T> {
        if (this.sortType === EScoreQuerySort.Default) return scores;

        return scores.sort((a, b) => {
            const valA = this.getSortValue(a);
            const valB = this.getSortValue(b);
            return this.order === ESortOrder.Ascending ? valA - valB : valB - valA;
        });
    }

    public getActiveAttributes(): Array<string> {
        return [];
    }

    protected getSortValue(score: Score): number {
        switch (this.sortType) {
            case EScoreQuerySort.Accuracy:
                return score.accuracy;
            case EScoreQuerySort.Combo:
                return score.maxCombo;
            case EScoreQuerySort.Misses:
                return score.statistics.miss;
            case EScoreQuerySort.Score:
                return score.totalScore;
            case EScoreQuerySort.Date:
                return score.endedAt.getTime();
            case EScoreQuerySort.PP:
                return ScoreUtils.pp(score) ?? 0;
            default:
                return 0;
        }
    }

    protected formatRange(r: ICommandRange | ICommandDateRange | number | Date): string {
        if (typeof r === "number") return `=${r}`;
        if (r instanceof Date) return `=${r.toISOString().split("T")[0]}`;

        if ("display" in r && r.display) {
            return r.display;
        }

        if (r.exact !== undefined) {
            return `=${r.exact instanceof Date ? r.exact.toISOString().split("T")[0] : r.exact}`;
        }

        let min = r.min;
        let max = r.max;

        if (min === -Infinity) min = undefined;
        if (max === Infinity) max = undefined;

        const minStr = min instanceof Date ? min.toISOString().split("T")[0] : min;
        const maxStr = max instanceof Date ? max.toISOString().split("T")[0] : max;

        if (minStr !== undefined && maxStr !== undefined) return `=${minStr}-${maxStr}`;
        if (minStr !== undefined) return `${r.minInclusive ? ">=" : ">"}${minStr}`;
        if (maxStr !== undefined) return `${r.maxInclusive ? "<=" : "<"}${maxStr}`;
        return "";
    }

    protected partialDisplay(): Array<string> {
        const parts: Array<string> = [];

        if (this.options.index.some()) {
            parts.push(`index${this.formatRange(this.options.index.unwrap())}`);
        }

        if (this.query) {
            const q = this.query;
            if (q.accuracy.some()) parts.push(`acc${this.formatRange(q.accuracy.unwrap())}`);
            if (q.combo.some()) parts.push(`combo${this.formatRange(q.combo.unwrap())}`);
            if (q.misses.some()) parts.push(`misses${this.formatRange(q.misses.unwrap())}`);
            if (q.score.some()) parts.push(`score${this.formatRange(q.score.unwrap())}`);
        }

        return parts;
    }

    public display(count: number, suffix: string = "matching the filters:"): string | null {
        const queryParts = this.partialDisplay();
        const parts: Array<string> = [];

        if (this.options.grade.some()) {
            parts.push(`Grade: \`${this.options.grade.unwrap()}\``);
        }

        if (this.options.mods.some()) {
            const m = this.options.mods.unwrap();
            const typeStr = String(m.type).charAt(0).toUpperCase() + String(m.type).slice(1).toLowerCase();
            parts.push(`Mods: \`${typeStr} ${m.mods || "NM"}\``);
        }

        const isDefaultSort = this.sortType === this.options.defaultSort && this.order === ESortOrder.Descending;
        if (this.sortType !== EScoreQuerySort.Default && !isDefaultSort) {
            const rawSort = String(this.sortType);
            const sortStr =
                rawSort.toLowerCase() === "pp" || rawSort.toLowerCase() === "ppfc"
                    ? rawSort.toUpperCase()
                    : rawSort.charAt(0).toUpperCase() + rawSort.slice(1).toLowerCase();

            const orderStr = this.order === ESortOrder.Descending ? "Desc" : "Asc";
            parts.push(`Order: \`${sortStr} (${orderStr})\``);
        }

        if (queryParts.length > 0) {
            let queryStr = queryParts.join(", ");
            if (queryStr.length > 100) queryStr = queryStr.slice(0, 97) + "...";
            parts.push(`Query: \`${queryStr}\``);
        }

        if (!parts.length) return null;

        let text = parts.join(" ~ ");

        if (this.options.mods.some() || queryParts.length > 0) {
            text += `\nFound **${count}** ${DiscordFormatter.plural(count, "score")} ${suffix}`;
        }

        return text;
    }
}
