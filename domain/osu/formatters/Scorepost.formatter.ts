import { GameMode, ScoreStatistics, Status, User } from "@generated/adapter/types";
import { PopulatedScore } from "../Score.dto";
import { ScoreFormatter } from "./Score.formatter";
import { isValidNumber } from "@domain/utils/utils";
import { EPersonalBestCase } from "../enums/Score.enum";
import { DateFormatter } from "@domain/discord/formatters/Date.formatter";
import { DiscordFormatter } from "@domain/discord/formatters/Discord.formatter";
import { ScoreUtils } from "../utils/ScoreUtils";
import { ProfileFormatter } from "./Profile.formatter";
import { MapFormatter } from "./Map.formatter";
import { lazerScorepostConfig } from "../configs/Scorepost.config";

export interface IScorepostStatistic {
    label: string;
    value: string;
    maximum?: string;
    colour?: string;
    perfect?: boolean;
    dimmed?: boolean;
}

export class ScorepostFormatter {
    public static dateLazer(date: Date, timezoneOffsetMinutes = 0): string {
        const time = DateFormatter.formatAtOffset(date, timezoneOffsetMinutes, "D MMMM YYYY HH:mm");
        return `Achieved on ${time}`;
    }

    public static dateStable(date: Date, timezoneOffsetMinutes = 0): string {
        return DateFormatter.formatAtOffset(date, timezoneOffsetMinutes, "YYYY/MM/DD H:mm:ss.");
    }

    public static lazerStatistics(
        score: PopulatedScore,
        perfectPP?: number,
    ): {
        main: IScorepostStatistic[];
        hits: IScorepostStatistic[];
        extra: IScorepostStatistic[];
    } {
        const { statistics, maximumStatistics, fullDifficulty } = score;
        const pp = ScoreUtils.pp(score) ?? 0;
        const formattedPP = DiscordFormatter.number(Math.round(pp));
        const maximumPP = perfectPP === undefined ? undefined : `${DiscordFormatter.number(Math.round(perfectPP))}pp`;
        const main: IScorepostStatistic[] = [
            { label: "Accuracy", value: ScoreFormatter.accuracy(score.accuracy), perfect: score.accuracy === 1 },
            {
                label: "Max Combo",
                value: DiscordFormatter.number(score.maxCombo),
                maximum: `${DiscordFormatter.number(fullDifficulty.maxCombo)}x`,
                perfect: score.perfect,
            },
            {
                label: "Performance",
                value: maximumPP ? formattedPP : `${formattedPP}pp`,
                maximum: maximumPP,
                perfect: pp === perfectPP,
                dimmed: !ScoreUtils.isRanked(score) || !score.passed,
            },
        ];

        const hits = lazerScorepostConfig.hitResults.map(({ key, label, colour }) => ({
            label,
            colour,
            value: DiscordFormatter.number(statistics[key]),
        }));

        const extra: IScorepostStatistic[] = [];
        const addResult = (key: keyof ScoreStatistics, label: string) => {
            const maximum = maximumStatistics?.[key];
            if (maximum === undefined || maximum <= 0) return;
            extra.push({
                label,
                value: DiscordFormatter.number(statistics[key]),
                maximum: DiscordFormatter.number(maximum),
            });
        };
        addResult("largeTickHit", "Slider Tick");
        addResult(maximumStatistics?.sliderTailHit ? "sliderTailHit" : "smallTickHit", "Slider End");
        addResult("largeBonus", "Spinner Bonus");
        addResult("smallBonus", "Spinner Spin");

        return { main, hits, extra };
    }

    public static text(user: User, score: PopulatedScore, text?: string | null): string {
        const beatmap = score.beatmap;
        const mapset = score.beatmapset;
        const stars = score.fullDifficulty.starRating;
        const mods = ScoreFormatter.mods(score.mods.filter((m) => m.acronym !== "CL"));

        const mode = score.mode && score.mode !== GameMode.Standard ? `[${ProfileFormatter.mode(score.mode)}]` : "";
        const accuracy = score.accuracy === 1 ? "" : ScoreFormatter.accuracy(score.accuracy);

        const globalTop = isValidNumber(score.globalTop) ? `#${score.globalTop + 1}` : "";
        const presentInTop =
            score.personalBest &&
            (score.personalBest.case === EPersonalBestCase.ScorePresent ||
                score.personalBest.case === EPersonalBestCase.ScorePresentPresumably);
        const personalBest = presentInTop && score.personalBest?.index === 0 ? "Their new top play!" : "";

        const projectedFC = ScoreUtils.isFC(score) ? undefined : score.calculatedFC;
        let fullCombo = score.accuracy === 1 ? "SS" : "FC";
        if (projectedFC) {
            const miss = score.statistics.miss > 0 ? `${score.statistics.miss}xMiss` : "S Rank";
            fullCombo = `${score.maxCombo}/${score.fullDifficulty.maxCombo} ` + miss;
        }

        const pp = `${DiscordFormatter.fixed(ScoreUtils.pp(score), 0)}pp`;
        const ppFC = projectedFC ? `(${DiscordFormatter.fixed(projectedFC.attributes.total, 0)}pp if FC)` : "";

        const ranked = ScoreUtils.isRanked(score) ? "" : "if ranked";
        const loved = beatmap.status === Status.Loved ? "💖" : "";

        const trailingText = text ? text.trim() : personalBest;
        const trailing = trailingText.length > 0 ? `| ${trailingText}` : "";

        const line = [
            mode,
            user.username,
            "|",
            `${mapset.artist} - ${mapset.title}`,
            `[${beatmap.version}]`,
            `(${mapset.creator}, ${MapFormatter.stars(stars, false)})`,
            mods,
            accuracy,
            fullCombo,
            globalTop,
            loved,
            "|",
            pp,
            ranked,
            ppFC,
            trailing,
        ];

        return line
            .filter((v) => v.length > 0)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
    }
}
