import { Aliases, Examples, IsInlineIndex, IsRange, Option } from "@/core/decorators";
import { CommandOption, ICommandRange } from "@domain/core/Command";
import { scoreBestQueryLimit } from "@domain/osu/configs/Score.config";
import { EScoreQuerySort } from "@domain/osu/enums/Score.enum";
import { AbstractScoreListCommand } from "../AbstractScoreListCommand";

@Examples(
    "top cs>=4 ar=10 od>=9.8 length>64 +hd",
    "top creator=sotarks +dt bpm>215 sort=date order=asc",
    'top spaced name query="hatsune miku cs>=4"',
)
export abstract class AbstractTopCommand extends AbstractScoreListCommand {
    @Option("index", `Jump to a specific score index (1-${scoreBestQueryLimit})`)
    @IsInlineIndex()
    @IsRange(1, scoreBestQueryLimit)
    @Aliases("i")
    declare protected readonly index: CommandOption<ICommandRange>;

    protected readonly scoreType = "best";
    protected readonly scoreLimit = scoreBestQueryLimit;
    protected readonly defaultSort = EScoreQuerySort.PP;
}
