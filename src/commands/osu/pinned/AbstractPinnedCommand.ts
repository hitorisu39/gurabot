import { Aliases, Examples, IsInlineIndex, IsRange, Option } from "@/core/decorators";
import { CommandOption, ICommandRange } from "@domain/core/Command";
import { scorePinnedQueryLimit } from "@domain/osu/configs/Score.config";
import { EScoreQuerySort } from "@domain/osu/enums/Score.enum";
import { AbstractScoreListCommand } from "../AbstractScoreListCommand";

@Examples(
    "pinned cs>=4 ar=10 od>=9.8 length>64 +hd",
    "pin creator=sotarks +dt bpm>215 sort=date order=asc",
    'p spaced name query="hatsune miku cs>=4"',
)
export abstract class AbstractPinnedCommand extends AbstractScoreListCommand {
    @Option("index", `Jump to a specific pinned score index (1-${scorePinnedQueryLimit})`)
    @IsInlineIndex()
    @IsRange(1, scorePinnedQueryLimit)
    @Aliases("i")
    declare protected readonly index: CommandOption<ICommandRange>;

    protected readonly scoreType = "pinned";
    protected readonly scoreLimit = scorePinnedQueryLimit;
    protected readonly defaultSort = EScoreQuerySort.Default;
}
