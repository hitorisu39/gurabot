import { AbstractService } from "@/core/framework/AbstractService";
import { GameMode } from "@generated/adapter/types";
import { IDifficultyCalculationResponse, TDifficultyAttributes, toCalculatorMods } from "@domain/core/Calculator";
import { Import } from "@/core/decorators";
import { CalculatorMapService } from "./CalculatorMap.service";
import { ModUtils, ParsedMod } from "@generated/adapter/mods";
import type { BeatmapAttributes } from "@generated/calculator/calculator";
import {
    getDeleteDifficultyAttributesQuery,
    getDifficultyAttributesQuery,
    getManyDifficultyAttributesQuery,
    getSaveCatchDifficultyQuery,
    getSaveManiaDifficultyQuery,
    getSaveStandardDifficultyQuery,
    getSaveTaikoDifficultyQuery,
} from "@/modules/osu/queries/CalculatorAttributes.queries";

interface ICachedDifficultyRecord extends BeatmapAttributes {
    beatmapID: number;
    mods: string;
    custom: boolean;
    starRating: number;
    maxCombo: number;
    createdAt: Date;
    updatedAt: Date;
}

export class CalculatorAttributesService extends AbstractService {
    @Import() declare private readonly calculatorMapService: CalculatorMapService;

    //#region API

    public async invalidate(beatmapIDs: Array<number>): Promise<void> {
        if (!beatmapIDs.length) return;

        const query = getDeleteDifficultyAttributesQuery(beatmapIDs);
        await this.repository.$transaction([
            this.repository.standardDifficultyAttributes.deleteMany(query),
            this.repository.taikoDifficultyAttributes.deleteMany(query),
            this.repository.catchDifficultyAttributes.deleteMany(query),
            this.repository.maniaDifficultyAttributes.deleteMany(query),
        ]);
    }

    public async get<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: Array<ParsedMod>,
        clockRate?: number,
    ): Promise<TDifficultyAttributes<M>> {
        const response = await this.getFull(beatmapID, mode, mods, clockRate);
        return response.attributes;
    }

    public async getFull<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: Array<ParsedMod>,
        clockRate?: number,
    ): Promise<IDifficultyCalculationResponse<M>> {
        const { cacheString } = this.getModCacheString(mods, clockRate);

        const cached = await this.getFromDatabase(beatmapID, mode, cacheString);
        if (cached) {
            return cached;
        }

        return this.calculateAndSave(beatmapID, mode, mods, clockRate);
    }

    public async getWithStrains<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: Array<ParsedMod>,
        clockRate?: number,
        strainPointLimit?: number,
    ): Promise<IDifficultyCalculationResponse<M>> {
        const { cacheString, custom } = this.getModCacheString(mods, clockRate);
        const response = await this.calculator.difficulty({
            mode,
            beatmapPath: this.calculatorMapService.getPath(beatmapID),
            mods: toCalculatorMods(mods),
            clockRate,
            calculateStrains: true,
            strainPointLimit,
        });

        await this.saveToDatabase(beatmapID, mode, cacheString, response, custom);
        return response;
    }

    public async getMany<M extends GameMode>(
        requests: Array<{ beatmapID: number; mode: M; mods: Array<ParsedMod> }>,
    ): Promise<Map<string, TDifficultyAttributes<M>>> {
        const responses = await this.getManyFull(requests);
        return new Map([...responses.entries()].map(([key, response]) => [key, response.attributes]));
    }

    public async getManyFull<M extends GameMode>(
        requests: Array<{
            beatmapID: number;
            mode: M;
            mods: Array<ParsedMod>;
        }>,
    ): Promise<Map<string, IDifficultyCalculationResponse<M>>> {
        const uniqueRequests = new Map<string, { beatmapID: number; mode: M; mods: Array<ParsedMod> }>();

        for (const request of requests) {
            const key = this.key(request.beatmapID, request.mode, request.mods);
            if (!uniqueRequests.has(key)) {
                uniqueRequests.set(key, request);
            }
        }

        const requestsByMode = new Map<M, Array<{ beatmapID: number; mods: string }>>();
        for (const request of uniqueRequests.values()) {
            const filters = requestsByMode.get(request.mode) ?? [];
            filters.push({ beatmapID: request.beatmapID, mods: this.identity(request.mods).cacheString });
            requestsByMode.set(request.mode, filters);
        }

        const cachedByMode = await Promise.all(
            [...requestsByMode].map(([mode, filters]) => this.getManyFromDatabase(mode, filters)),
        );
        const cached = new Map(cachedByMode.flatMap((results) => [...results]));

        const entries = await Promise.all(
            [...uniqueRequests.entries()].map(async ([key, request]) => {
                const response =
                    cached.get(key) ?? (await this.calculateAndSave(request.beatmapID, request.mode, request.mods));
                return [key, response] as const;
            }),
        );

        return new Map(entries);
    }

    public identity(mods: ReadonlyArray<ParsedMod>, clockRate?: number): { cacheString: string; custom: boolean } {
        return this.getModCacheString([...mods], clockRate);
    }

    public key(beatmapID: number, mode: GameMode, mods: ReadonlyArray<ParsedMod>, clockRate?: number): string {
        const { cacheString } = this.identity(mods, clockRate);
        return `${beatmapID}:${mode}:${cacheString}`;
    }

    //#endregion

    //#region Internal

    private async calculateAndSave<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: Array<ParsedMod>,
        clockRate?: number,
    ): Promise<IDifficultyCalculationResponse<M>> {
        const { cacheString, custom } = this.getModCacheString(mods, clockRate);
        const response = await this.calculator.difficulty({
            mode,
            beatmapPath: this.calculatorMapService.getPath(beatmapID),
            mods: toCalculatorMods(mods),
            clockRate,
        });

        await this.saveToDatabase(beatmapID, mode, cacheString, response, custom);
        return response;
    }

    private getModCacheString(mods: Array<ParsedMod>, clockRate?: number): { cacheString: string; custom: boolean } {
        const perfMods = ModUtils.difficultyAffecting(mods);
        let custom = false;

        let cacheString =
            perfMods.length === 0
                ? "NM"
                : perfMods
                      .map((mod) => {
                          if (!mod.settings || Object.keys(mod.settings).length === 0) {
                              return mod.acronym;
                          }

                          custom = true;

                          const settings = Object.entries(mod.settings)
                              .sort(([a], [b]) => a.localeCompare(b))
                              .map(([key, value]) => `${key}=${value}`)
                              .join(",");

                          return `${mod.acronym}(${settings})`;
                      })
                      .sort()
                      .join("");

        if (clockRate !== undefined) {
            custom = true;
            cacheString += `@${clockRate.toFixed(6)}x`;
        }

        return { cacheString, custom };
    }

    private async getFromDatabase<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: string,
    ): Promise<IDifficultyCalculationResponse<M> | null> {
        const query = getDifficultyAttributesQuery(beatmapID, mods);

        let result: ICachedDifficultyRecord | null;

        switch (mode) {
            case GameMode.Standard:
                result = await this.repository.standardDifficultyAttributes.findUnique(query);
                break;
            case GameMode.Taiko:
                result = await this.repository.taikoDifficultyAttributes.findUnique(query);
                break;
            case GameMode.Catch:
                result = await this.repository.catchDifficultyAttributes.findUnique(query);
                break;
            case GameMode.Mania:
                result = await this.repository.maniaDifficultyAttributes.findUnique(query);
                break;
            default:
                return null;
        }

        if (!result) {
            return null;
        }

        return this.fromDatabase<M>(result);
    }

    private async getManyFromDatabase<M extends GameMode>(
        mode: M,
        requests: Array<{ beatmapID: number; mods: string }>,
    ): Promise<Map<string, IDifficultyCalculationResponse<M>>> {
        const query = getManyDifficultyAttributesQuery(requests);
        let results: Array<ICachedDifficultyRecord>;

        switch (mode) {
            case GameMode.Standard:
                results = await this.repository.standardDifficultyAttributes.findMany(query);
                break;
            case GameMode.Taiko:
                results = await this.repository.taikoDifficultyAttributes.findMany(query);
                break;
            case GameMode.Catch:
                results = await this.repository.catchDifficultyAttributes.findMany(query);
                break;
            case GameMode.Mania:
                results = await this.repository.maniaDifficultyAttributes.findMany(query);
                break;
            default:
                return new Map();
        }

        return new Map(
            results.map((result) => [`${result.beatmapID}:${mode}:${result.mods}`, this.fromDatabase<M>(result)]),
        );
    }

    private fromDatabase<M extends GameMode>(result: ICachedDifficultyRecord): IDifficultyCalculationResponse<M> {
        const {
            beatmapID: _beatmapID,
            mods: _mods,
            custom: _custom,
            createdAt: _createdAt,
            updatedAt: _updatedAt,

            ar,
            od,
            cs,
            hp,
            clockRate,

            ...attributes
        } = result;

        return {
            attributes: attributes as TDifficultyAttributes<M>,
            beatmap: {
                ar,
                od,
                cs,
                hp,
                clockRate,
            },
        };
    }

    private async saveToDatabase<M extends GameMode>(
        beatmapID: number,
        mode: M,
        mods: string,
        difficulty: IDifficultyCalculationResponse<M>,
        custom: boolean,
    ): Promise<void> {
        const input = { beatmapID, mods, custom, difficulty };

        switch (mode) {
            case GameMode.Standard:
                await this.repository.standardDifficultyAttributes.upsert(getSaveStandardDifficultyQuery(input));
                break;
            case GameMode.Taiko:
                await this.repository.taikoDifficultyAttributes.upsert(getSaveTaikoDifficultyQuery(input));
                break;
            case GameMode.Catch:
                await this.repository.catchDifficultyAttributes.upsert(getSaveCatchDifficultyQuery(input));
                break;
            case GameMode.Mania:
                await this.repository.maniaDifficultyAttributes.upsert(getSaveManiaDifficultyQuery(input));
                break;
        }
    }

    //#endregion
}
