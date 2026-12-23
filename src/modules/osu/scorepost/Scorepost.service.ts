import { Import, Trace } from "@/core/decorators";
import { AbstractService } from "@/core/framework/AbstractService";
import { OsuService } from "@/modules/osu/Osu.service";
import { CalculatorService } from "@/modules/osu/calculator/Calculator.service";
import { EApplicationError, Exception } from "@domain/core/Exception";
import { defaultScorepostResolution, type ScorepostResolution } from "@domain/osu/configs/Scorepost.config";
import { EScorepostClient } from "@domain/osu/enums/Scorepost.enum";
import { PopulatedScore } from "@domain/osu/Score.dto";
import { ScorepostViewDto } from "@domain/osu/views/Scorepost.view";
import { GameMode, User } from "@generated/adapter/types";
import { ScoreStateKind } from "@generated/calculator/calculator";

export class ScorepostService extends AbstractService {
    @Import() declare private readonly osuService: OsuService;
    @Import() declare private readonly calculatorService: CalculatorService;

    @Trace()
    public async resolve(
        scoreID: string,
        ur?: number | null,
        text?: string | null,
        timezoneOffset = 0,
        resolution: ScorepostResolution = defaultScorepostResolution,
    ): Promise<ScorepostViewDto> {
        const rawScore = await this.osuService.score(scoreID);

        const mode = rawScore.mode ?? GameMode.Standard;
        const populatedScores = await this.osuService.populateAll([rawScore], mode);
        const populatedScore = populatedScores[0];

        if (!populatedScore) {
            throw new Exception(
                EApplicationError.INTERNAL_ERROR,
                `Could not populate beatmap information for score ${scoreID}.`,
            );
        }

        const client = populatedScore.legacyTotalScore ? EScorepostClient.Stable : EScorepostClient.Lazer;
        const [placedScores, perfectPP] = await Promise.all([
            this.osuService.populateScorePlacements({
                scores: [populatedScore],
                userID: populatedScore.userID,
                mode,
                beatmap: populatedScore.beatmap,
            }),
            client === EScorepostClient.Lazer && mode === GameMode.Standard
                ? this.calculatePerfectPP(populatedScore)
                : undefined,
        ]);

        const score = placedScores[0];
        if (!score) {
            throw new Exception(
                EApplicationError.INTERNAL_ERROR,
                `Could not populate placement information for score ${scoreID}.`,
            );
        }

        const user: User = score.user ?? (await this.osuService.user(score.userID, GameMode.Standard));

        return {
            score,
            user,
            client,
            perfectPP,
            ur,
            text,
            timezoneOffset,
            resolution,
        };
    }

    private async calculatePerfectPP(score: PopulatedScore): Promise<number | undefined> {
        if (score.perfect && score.accuracy === 1) return score.pp ?? score.calculated.attributes.total;

        try {
            const result = await this.calculatorService.performance(
                score.beatmapID,
                score.mode ?? GameMode.Standard,
                {
                    score: { kind: ScoreStateKind.SIMULATION, accuracy: 1 },
                    precalculatedDifficulty: score.fullDifficulty,
                },
                score.mods,
            );
            return result.attributes.total;
        } catch (error) {
            this.logger.warn(error, `Could not calculate perfect performance for score ${score.id}`);
            return undefined;
        }
    }
}
