import type { IDifficultyCalculationResponse, TDifficultyAttributes } from "@domain/core/Calculator";
import type { GameMode } from "@generated/adapter/types";
import type { Prisma } from "@generated/prisma/client";

interface IDifficultyCacheInput {
    beatmapID: number;
    mods: string;
    custom: boolean;
    difficulty: IDifficultyCalculationResponse<GameMode>;
}

export function getDifficultyAttributesQuery(beatmapID: number, mods: string) {
    return {
        where: { beatmapID_mods: { beatmapID, mods } },
    } satisfies Prisma.StandardDifficultyAttributesFindUniqueArgs;
}

export function getManyDifficultyAttributesQuery(requests: Array<{ beatmapID: number; mods: string }>) {
    return { where: { OR: requests } } satisfies Prisma.StandardDifficultyAttributesFindManyArgs;
}

export function getDeleteDifficultyAttributesQuery(beatmapIDs: Array<number>) {
    return { where: { beatmapID: { in: beatmapIDs } } } satisfies Prisma.StandardDifficultyAttributesDeleteManyArgs;
}

function buildUpsert<M extends GameMode>(input: IDifficultyCacheInput) {
    const { beatmapID, mods, custom, difficulty } = input;
    const { ar, od, cs, hp, clockRate } = difficulty.beatmap;
    const attributes = difficulty.attributes as TDifficultyAttributes<M>;
    const update = { custom, ...attributes, ar, od, cs, hp, clockRate };

    return {
        where: { beatmapID_mods: { beatmapID, mods } },
        create: { beatmapID, mods, ...update },
        update,
    };
}

export function getSaveStandardDifficultyQuery(input: IDifficultyCacheInput) {
    return buildUpsert<GameMode.Standard>(input) satisfies Prisma.StandardDifficultyAttributesUpsertArgs;
}

export function getSaveTaikoDifficultyQuery(input: IDifficultyCacheInput) {
    return buildUpsert<GameMode.Taiko>(input) satisfies Prisma.TaikoDifficultyAttributesUpsertArgs;
}

export function getSaveCatchDifficultyQuery(input: IDifficultyCacheInput) {
    return buildUpsert<GameMode.Catch>(input) satisfies Prisma.CatchDifficultyAttributesUpsertArgs;
}

export function getSaveManiaDifficultyQuery(input: IDifficultyCacheInput) {
    return buildUpsert<GameMode.Mania>(input) satisfies Prisma.ManiaDifficultyAttributesUpsertArgs;
}
