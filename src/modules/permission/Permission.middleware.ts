import { Middleware } from "@/core/decorators";
import { CommandContext } from "@/core/discord/context/CommandContext";
import { SlashContext } from "@/core/discord/context/SlashContext";
import { AbstractMiddleware } from "@/core/discord/middleware/AbstractMiddleware";
import { Embed } from "@/core/discord/ui/Embed";
import { EMiddlewarePriority } from "@domain/core/Middleware";

@Middleware({ priority: EMiddlewarePriority.Permission })
export class PermissionMiddleware extends AbstractMiddleware {
    public async execute(ctx: CommandContext, next: () => Promise<void>): Promise<void> {
        const { guildOnly, userPermissions, botPermissions } = ctx.metadata;

        if (guildOnly && !ctx.guild) {
            await ctx.respond(Embed.error("This command can only be used inside a server."));
            return;
        }

        if (!userPermissions.length && !botPermissions.length) return next();

        const interaction = ctx instanceof SlashContext ? ctx.interaction : null;
        const channel = ctx.channel && !ctx.channel.isDMBased() ? ctx.channel : null;

        if (botPermissions.length) {
            const member = ctx.guild?.members.me;
            const permissions = interaction ? interaction.appPermissions : member && channel?.permissionsFor(member);
            if (!permissions) {
                await ctx.respond(Embed.error("I couldn't verify my permissions in this channel."));
                return;
            }

            const missing = permissions.missing(botPermissions);
            if (missing.length) {
                await ctx.respond(
                    Embed.error(`Missing the following permissions to execute this command: \`${missing.join(", ")}\``),
                );
                return;
            }
        }

        if (userPermissions.length) {
            const permissions = interaction ? interaction.memberPermissions : channel?.permissionsFor(ctx.author.id);
            if (!permissions) {
                await ctx.respond(Embed.error("I couldn't verify your permissions in this channel."));
                return;
            }

            const missing = permissions.missing(userPermissions);
            if (missing.length) {
                await ctx.respond(
                    Embed.error(
                        `You are missing the following permissions to execute this command: \`${missing.join(", ")}\``,
                    ),
                );
                return;
            }
        }

        await next();
    }
}
