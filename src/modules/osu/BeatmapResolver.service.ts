import { Import } from "@/core/decorators";
import { CommandContext } from "@/core/discord/context/CommandContext";
import { AbstractService } from "@/core/framework/AbstractService";
import { CommandOption } from "@domain/core/Command";
import { MatchedMapDto, ResolvedBeatmapDto } from "@domain/osu/Beatmap.dto";
import {
    beatmapDefaultRegex,
    beatmapLongRegex,
    beatmapShortRegex,
    mapsetDefaultRegex,
    mapsetShortRegex,
} from "@domain/osu/configs/Beatmap.config";
import { osuBaseDomain } from "@domain/osu/configs/Osu.config";
import { EBeatmapMatch } from "@domain/osu/enums/Beatmap.enum";
import { Message, RESTJSONErrorCodes } from "discord.js";
import { ChannelService } from "../channel/Channel.service";
import { MessageContext } from "@/core/discord/context/MessageContext";
import { EApplicationError, Exception } from "@domain/core/Exception";
import { AdapterProvider, Beatmap, Beatmapset } from "@generated/adapter/types";
import { OsuService } from "./Osu.service";
import { levenshtein } from "@domain/utils/utils";
import { discordRegexAnyNumber } from "@domain/discord/configs/Discord.config";
import { OrdrService } from "../ordr/Ordr.service";
import { ordrShortLinkRegex, ordrWatchRegex } from "@domain/ordr/configs/Ordr.config";

export class BeatmapResolverService extends AbstractService {
    @Import() declare private readonly channelService: ChannelService;
    @Import() declare private readonly osuService: OsuService;
    @Import() declare private readonly ordrService: OrdrService;

    private readonly matches = [
        { type: EBeatmapMatch.Long, regex: beatmapLongRegex },
        { type: EBeatmapMatch.Default, regex: beatmapDefaultRegex },
        { type: EBeatmapMatch.Short, regex: beatmapShortRegex },
        { type: EBeatmapMatch.Mapset, regex: mapsetDefaultRegex },
        { type: EBeatmapMatch.MapsetShort, regex: mapsetShortRegex },
    ];

    public async fromText(text?: string | null, osuOnly: boolean = false): Promise<MatchedMapDto | null> {
        if (!text) return null;

        if (text.includes(osuBaseDomain)) {
            for (const { type, regex } of this.matches) {
                const match = text.match(regex);
                if (!match) continue;

                switch (type) {
                    case EBeatmapMatch.Long:
                        return { beatmapsetID: Number(match[1]), beatmapID: Number(match[2]) };
                    case EBeatmapMatch.Default:
                    case EBeatmapMatch.Short:
                        return { beatmapID: Number(match[1]), beatmapsetID: null };
                    case EBeatmapMatch.Mapset:
                    case EBeatmapMatch.MapsetShort:
                        return { beatmapID: null, beatmapsetID: Number(match[1]) };
                }
            }
        }

        if (osuOnly) return null;

        const ordrLink = this.extractOrdrLink(text);
        if (!ordrLink) return null;

        try {
            const mapsetID = await this.ordrService.mapsetIDFromLink(ordrLink);
            if (!mapsetID) return null;
            return { beatmapID: null, beatmapsetID: mapsetID };
        } catch (error) {
            this.logger.debug(error);
            return null;
        }
    }

    public async fromMessage(message: Message, osuOnly: boolean = false): Promise<MatchedMapDto | null> {
        let matched = await this.fromText(message.content, osuOnly);
        if (matched) return matched;

        for (const embed of message.embeds) {
            const embedString = [
                embed.url,
                embed.author?.url,
                embed.description,
                embed.title,
                embed.footer?.text,
                ...(embed.fields?.map((field) => field.value) ?? []),
            ]
                .filter(Boolean)
                .join(" ");

            matched = await this.fromText(embedString, osuOnly);
            if (matched) return matched;
        }

        return null;
    }

    public async resolveCommandTarget(ctx: CommandContext, mapOption?: CommandOption<string>): Promise<MatchedMapDto> {
        if (mapOption?.some()) {
            const val = mapOption.unwrap();

            if (discordRegexAnyNumber.test(val)) return { beatmapID: parseInt(val), beatmapsetID: null };

            const extracted = await this.fromText(val);
            if (extracted) return extracted;

            throw new Exception(EApplicationError.INPUT_ERROR, "Invalid map ID or URL provided.");
        }

        if (ctx instanceof MessageContext && ctx.message.reference?.messageId) {
            try {
                const replied = await ctx.message.channel.messages.fetch(ctx.message.reference.messageId);
                const matched = await this.fromMessage(replied);
                if (matched) return matched;
            } catch (error: any) {
                if (error?.code !== RESTJSONErrorCodes.UnknownMessage) this.logger.debug(error);
            }
        }

        if (ctx.channel) {
            const stored = await this.channelService.getBeatmap(ctx.channel.id);
            if (stored) return stored;
        }

        throw new Exception(
            EApplicationError.INPUT_ERROR,
            "No any beatmap(set) url / id was specified and none stored in the channel.\n" +
                "Tip: try using commands which contain scores (such as `rs` or `top`).",
        );
    }

    public async resolveTargetWithVersion(
        ctx: CommandContext,
        mapOption?: CommandOption<string>,
        versionOption?: CommandOption<string>,
        server: AdapterProvider = AdapterProvider.Bancho,
        fallback: "lowest" | "highest" = "highest",
    ): Promise<ResolvedBeatmapDto> {
        const target = await this.resolveTarget(ctx, mapOption, server);
        let beatmap = target.beatmap;

        if (versionOption?.some() || !target.beatmapID) {
            const mapset = await this.osuService.beatmapset(target.beatmapsetID, server, !versionOption?.some());
            beatmap = this.selectDifficulty(mapset, versionOption, fallback);
        } else if (!beatmap) {
            beatmap = await this.osuService.beatmap(target.beatmapID, server);
        }

        if (!beatmap) {
            throw new Exception(EApplicationError.NOT_FOUND, "Could not resolve beatmap.");
        }

        return {
            beatmapID: beatmap.id,
            beatmapsetID: beatmap.beatmapsetID ?? target.beatmapsetID,
            beatmap,
        };
    }

    public async resolveBeatmapsetWithVersion(
        ctx: CommandContext,
        mapOption?: CommandOption<string>,
        versionOption?: CommandOption<string>,
        server: AdapterProvider = AdapterProvider.Bancho,
    ): Promise<{ beatmapset: Beatmapset; beatmapID: number }> {
        const target = await this.resolveTarget(ctx, mapOption, server);
        const beatmapset = await this.osuService.beatmapset(target.beatmapsetID, server, true);

        if (!beatmapset?.beatmaps?.length) {
            throw new Exception(EApplicationError.NOT_FOUND, "Beatmapset not found or has no beatmaps.");
        }

        const beatmapID =
            versionOption?.some() || !target.beatmapID
                ? this.selectDifficulty(beatmapset, versionOption, "lowest").id
                : target.beatmapID;

        return { beatmapset, beatmapID };
    }

    private async resolveTarget(
        ctx: CommandContext,
        mapOption: CommandOption<string> | undefined,
        server: AdapterProvider,
    ) {
        const stored = await this.resolveCommandTarget(ctx, mapOption);

        const beatmapID = stored.beatmapID;
        let beatmapsetID = stored.beatmapsetID;
        let beatmap: Beatmap | null = null;

        if (!beatmapsetID && beatmapID) {
            beatmap = await this.osuService.beatmap(beatmapID, server);

            if (!beatmap) {
                throw new Exception(EApplicationError.NOT_FOUND, `Beatmap \`${beatmapID}\` was not found.`);
            }

            beatmapsetID = beatmap.beatmapsetID;
        }

        if (!beatmapsetID) {
            throw new Exception(EApplicationError.NOT_FOUND, "Could not determine beatmapset ID.");
        }

        return { beatmapID, beatmapsetID, beatmap };
    }

    private selectDifficulty(
        mapset: Beatmapset | null,
        versionOption: CommandOption<string> | undefined,
        fallback: "lowest" | "highest",
    ): Beatmap {
        const beatmaps = mapset?.beatmaps;
        if (!beatmaps?.length) {
            throw new Exception(EApplicationError.NOT_FOUND, "Beatmapset not found or has no beatmaps.");
        }

        if (!versionOption?.some()) {
            return beatmaps.reduce((selected, candidate) => {
                const better =
                    fallback === "highest"
                        ? candidate.difficulty > selected.difficulty
                        : candidate.difficulty < selected.difficulty;
                return better ? candidate : selected;
            });
        }

        const versionQuery = versionOption.unwrap().toLowerCase();
        const substringMatches = beatmaps.filter((candidate) => candidate.version.toLowerCase().includes(versionQuery));

        const pool = substringMatches.length > 0 ? substringMatches : beatmaps;

        let matchedMap = pool[0]!;
        let minDistance = Number.POSITIVE_INFINITY;

        for (const candidate of pool) {
            const candidateVersion = candidate.version.toLowerCase();

            let distance = levenshtein(candidateVersion, versionQuery);

            if (candidateVersion.includes(versionQuery)) {
                distance -= 0.5;
            }

            if (distance < minDistance) {
                minDistance = distance;
                matchedMap = candidate;
            }
        }

        return matchedMap;
    }

    private extractOrdrLink(text: string): string | null {
        const shortLink = text.match(ordrShortLinkRegex);
        if (shortLink?.[1]) return shortLink[1];

        const watchLink = text.match(ordrWatchRegex);
        return watchLink?.[1] ?? null;
    }
}
