import { Import, Inject, IsEnum, IsString, IsUser, Option } from "@/core/decorators";
import { User } from "discord.js";
import { AdapterProvider, GameMode } from "@generated/adapter/types";
import { CommandContext } from "@/core/discord/context/CommandContext";
import { UserService } from "@/modules/user/User.service";
import { EApplicationError, Exception } from "@domain/core/Exception";
import { ProviderMeta } from "@generated/adapter";
import { GuildService } from "@/modules/guild/Guild.service";
import { CommandOption } from "@domain/core/Command";
import { BeatmapResolverService } from "@/modules/osu/BeatmapResolver.service";
import { ChannelService } from "@/modules/channel/Channel.service";
import { ProfileFormatter } from "@domain/osu/formatters/Profile.formatter";
import { EScoreListSize } from "@domain/osu/enums/Score.enum";
import { AbstractSessionCommand } from "../AbstractSessionCommand";

export interface IResolvedOsuContext {
    mode: GameMode;
    server: AdapterProvider;
    scoreActions: boolean;
    scoreListSize: EScoreListSize;
}

export interface IResolvedOsuTarget extends IResolvedOsuContext {
    query: string | number;
}

export interface IResolvedOptionalOsuTarget extends IResolvedOsuContext {
    query: string | number | null;
}

export abstract class AbstractOsuCommand extends AbstractSessionCommand {
    @Import() declare protected readonly userService: UserService;
    @Import() declare protected readonly guildService: GuildService;
    @Import() declare protected readonly channelService: ChannelService;
    @Import() declare protected readonly beatmapResolverService: BeatmapResolverService;

    @Option("discord", "Specify a user linked to the bot")
    @IsUser()
    declare protected readonly discordUser: CommandOption<User>;

    @Option("name", "Specify osu! username")
    @IsString()
    @Inject()
    declare protected readonly name: CommandOption<string>;

    @Option("mode", "Specify osu! gamemode")
    @IsEnum(GameMode)
    declare protected readonly mode: CommandOption<GameMode>;

    @Option("server", "Specify a server")
    @IsEnum(AdapterProvider)
    declare protected readonly server: CommandOption<AdapterProvider>;

    protected forcedMode?: GameMode;
    protected forcedServer?: AdapterProvider;

    protected async resolveContext(ctx: CommandContext): Promise<IResolvedOsuContext> {
        const [performer, guild] = await Promise.all([
            this.userService.get(ctx.author.id),
            ctx.guild ? this.guildService.get(ctx.guild.id) : null,
        ]);

        const server =
            this.forcedServer ??
            this.server.unwrapUnchecked() ??
            performer?.server ??
            guild?.server ??
            AdapterProvider.Bancho;

        const mode =
            this.forcedMode ?? this.mode.unwrapUnchecked() ?? performer?.mode ?? guild?.mode ?? GameMode.Standard;

        return {
            mode,
            server,
            scoreActions: performer?.scoreActions ?? true,
            scoreListSize: performer?.scoreListSize ?? guild?.scoreListSize ?? EScoreListSize.Detailed,
        };
    }

    protected async resolveTarget(ctx: CommandContext): Promise<IResolvedOsuTarget> {
        const context = await this.resolveContext(ctx);
        const query = await this.resolveTargetQuery(ctx, context.server, true);

        if (query === null) {
            throw new Exception(EApplicationError.INTERNAL_ERROR, "Failed to resolve osu! target.");
        }

        return {
            ...context,
            query,
        };
    }

    protected async resolveOptionalTarget(ctx: CommandContext): Promise<IResolvedOptionalOsuTarget> {
        const context = await this.resolveContext(ctx);
        const query = await this.resolveTargetQuery(ctx, context.server, false);

        return {
            ...context,
            query,
        };
    }

    protected async resolveExplicitTarget(value: string, server: AdapterProvider): Promise<string | number> {
        const trimmed = value.trim();
        const mentionedUserID = this.parseDiscordMention(trimmed);

        if (mentionedUserID) {
            return await this.resolveLinkedUser(mentionedUserID, server);
        }

        return trimmed;
    }

    private async resolveTargetQuery(
        ctx: CommandContext,
        server: AdapterProvider,
        requireAuthorLink: boolean,
    ): Promise<string | number | null> {
        if (this.name.some()) {
            return await this.resolveExplicitTarget(this.name.unwrap(), server);
        }

        if (this.discordUser.some()) {
            return await this.resolveLinkedUser(this.discordUser.unwrap().id, server);
        }

        const linked = await this.userService.getLinkedID(ctx.author.id, server);

        if (linked) {
            return linked.osuID;
        }

        if (!requireAuthorLink) {
            return null;
        }

        throw new Exception(
            EApplicationError.INPUT_ERROR,
            `You haven't linked an account on ${ProviderMeta[server].name}. Please specify a name or use \`/link osu\`.`,
        );
    }

    private parseDiscordMention(value: string): string | null {
        const match = value.match(/^<@!?(\d+)>$/);
        return match?.[1] ?? null;
    }

    private async resolveLinkedUser(userID: string, server: AdapterProvider): Promise<number> {
        const linked = await this.userService.getLinkedID(userID, server);

        if (!linked) {
            throw new Exception(
                EApplicationError.INPUT_ERROR,
                `<@${userID}> hasn't linked an account on ${ProviderMeta[server].name}.`,
            );
        }

        return linked.osuID;
    }

    public getHelpContext(): Record<string, string> {
        return {
            mode: ProfileFormatter.mode(this.forcedMode ?? GameMode.Standard),
        };
    }
}
