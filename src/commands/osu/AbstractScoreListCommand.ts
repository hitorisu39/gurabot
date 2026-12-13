import { Aliases, Category, Help, Import, IsEnum, IsMods, IsQuery, Option } from "@/core/decorators";
import { CommandContext } from "@/core/discord/context/CommandContext";
import { OsuService } from "@/modules/osu/Osu.service";
import { ScoreViewService } from "@/modules/osu/scores/ScoreView.service";
import { CommandOption, ECommandCategory, ICommandMods, ICommandQueryData, ICommandRange } from "@domain/core/Command";
import { PopulatedScoresQueryDto } from "@domain/osu/Score.dto";
import { EScoreListSize, EScoreQuerySort, ESortOrder } from "@domain/osu/enums/Score.enum";
import { PopulatedScoreEvaluator } from "@domain/osu/utils/PopulatedScoreEvaluator";
import { ScoresViewDto } from "@domain/osu/views/Scores.view";
import { Grade } from "@generated/adapter/types";
import { AbstractOsuCommand } from "./AbstractOsuCommand";

@Help(`
    Shows the player's {mode} {plays}.

    **Map Filters**
    Ranges supported: \`ar\`, \`cs\`, \`od\`, \`hp\`, \`bpm\`, \`stars\`, \`length\` (in seconds).
    Exact values: \`version\`.

    **Mapset Filters**
    Exact strings: \`artist\`, \`creator\`, \`title\`.
    Date ranges: \`rankdate\` (supports \`YYYY\`, \`YYYY-MM\`, or \`YYYY-MM-DD\`).

    **Score Filters**
    Ranges supported: \`accuracy\`, \`combo\`, \`index\`, \`misses\`, \`pp\`, \`ppfc\`.
    Mods: \`mods=<mods>\`, or shorthand: \`+<mods>!\` (exact), \`+<mods>\` (includes), \`-<mods>!\` (excludes).

    **Sorting & Size**
    Sort: \`sort=<option>\` (\`cs\`, \`ar\`, \`od\`, \`hp\`, \`date\`, \`length\`, \`accuracy\`, \`misses\`, \`combo\`, \`pp\`, \`ppfc\`, \`stars\`, \`rankdate\`).
    Size: \`size=detailed\` or \`size=compact\`.
`)
@Category(ECommandCategory.Osu)
export abstract class AbstractScoreListCommand extends AbstractOsuCommand {
    @Import() declare private readonly osuService: OsuService;
    @Import() declare private readonly scoreViewService: ScoreViewService;

    @Option("query", "Filter scores (e.g. pp range, cs, ar, artist, etc.)")
    @IsQuery(PopulatedScoresQueryDto)
    @Aliases("search", "s", "q")
    declare private readonly query: CommandOption<ICommandQueryData<PopulatedScoresQueryDto>>;

    @Option("sort", "Specify sorting. For order refer to 'order' option")
    @IsEnum(EScoreQuerySort)
    declare private readonly sort: CommandOption<EScoreQuerySort>;

    @Option("grade", "Filter scores by grade")
    @IsEnum(Grade)
    @Aliases("g")
    declare private readonly grade: CommandOption<Grade>;

    @Option("order", "Sort order (Desc - highest first, Asc - lowest first)")
    @IsEnum(ESortOrder)
    declare private readonly order: CommandOption<ESortOrder>;

    @Option("mods", "Filter by mods: +HD = include, -HD! = exclude, +HD! = exact match")
    @IsMods()
    declare private readonly mods: CommandOption<ICommandMods>;

    @Option("size", "Format in which the scores will be displayed")
    @IsEnum(EScoreListSize)
    declare private readonly size: CommandOption<EScoreListSize>;

    protected abstract readonly index: CommandOption<ICommandRange>;
    protected abstract readonly scoreType: "best" | "pinned";
    protected abstract readonly scoreLimit: number;
    protected abstract readonly defaultSort: EScoreQuerySort;
    protected forcedSort?: EScoreQuerySort;

    public async execute(ctx: CommandContext): Promise<void> {
        const target = await this.resolveTarget(ctx);
        
        const evaluator = new PopulatedScoreEvaluator({
            query: this.query,
            mods: this.mods,
            index: this.index,
            grade: this.grade,
            sort: this.forcedSort ?? this.sort.unwrapUnchecked(),
            order: this.order.unwrapOr(ESortOrder.Descending),
            defaultSort: this.defaultSort,
        });

        const { user, scores } = await this.osuService.userWithScores({
            nameOrID: target.query,
            mode: target.mode,
            type: this.scoreType,
            limit: this.scoreLimit,
            provider: target.server,
        });

        const populatedScores = await this.osuService.populateScores(
            scores,
            evaluator.getPopulation(scores),
            target.mode,
            target.server,
        );

        const filtered = evaluator.filter(populatedScores);
        const sorted = evaluator.sort(filtered);
        const finalScores = evaluator.index(sorted);

        const data: ScoresViewDto = {
            timestamp: Date.now(),
            authorID: ctx.author.id,
            profile: user,
            scores: finalScores,
            displayQuery: evaluator.display(finalScores.length),
            activeAttributes: evaluator.getActiveAttributes(),
            scoreActions: target.scoreActions,
            pageSize: this.size.unwrapOr(target.scoreListSize),
            page: 1,
        };

        await this.scoreViewService.prepare(data, this.scoreType === "best" ? { personalScores: scores } : undefined);
        await this.respondWithSession(ctx, "osu_scores_view", data, this.scoreViewService);
    }

    public getHelpContext(): Record<string, string> {
        return {
            ...super.getHelpContext(),
            plays: this.scoreType === "best" ? "top plays" : "pinned plays in profile order",
        };
    }
}
