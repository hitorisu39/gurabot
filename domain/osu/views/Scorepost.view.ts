import { PopulatedScore } from "@domain/osu/Score.dto";
import { EScorepostClient } from "@domain/osu/enums/Scorepost.enum";
import { User } from "@generated/adapter/types";
import { Exclude, Expose, Type } from "class-transformer";
import type { ScorepostResolution } from "../configs/Scorepost.config";

@Exclude()
export class ScorepostViewDto {
    @Expose()
    @Type(() => PopulatedScore)
    declare score: PopulatedScore;

    @Expose()
    @Type(() => User)
    declare user: User;

    @Expose()
    declare client: EScorepostClient;

    @Expose()
    declare perfectPP?: number;

    @Expose()
    declare ur?: number | null;

    @Expose()
    declare text?: string | null;

    @Expose()
    declare timezoneOffset: number;

    @Expose()
    declare resolution: ScorepostResolution;
}
