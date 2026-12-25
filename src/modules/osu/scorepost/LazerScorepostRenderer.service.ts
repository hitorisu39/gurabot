import path from "node:path";
import sharp from "sharp";
import { CanvasGradient, CanvasRenderingContext2D, createCanvas, Image, loadImage, registerFont } from "canvas";
import { Import } from "@/core/decorators";
import { AbstractService } from "@/core/framework/AbstractService";
import { HttpClient } from "@/http";
import { EApplicationError, Exception } from "@domain/core/Exception";
import { DiscordFormatter } from "@domain/discord/formatters/Discord.formatter";
import {
    IScorepostColourStop,
    IScorepostFont,
    lazerScorepostConfig,
    lazerScorepostLayout,
} from "@domain/osu/configs/Scorepost.config";
import { MapFormatter } from "@domain/osu/formatters/Map.formatter";
import { IScorepostStatistic, ScorepostFormatter } from "@domain/osu/formatters/Scorepost.formatter";
import { PopulatedScore } from "@domain/osu/Score.dto";
import { ScorepostScaler } from "@domain/osu/utils/ScorepostScaler";
import { ScorepostViewDto } from "@domain/osu/views/Scorepost.view";
import { ParsedMod } from "@generated/adapter/mods";
import { GameMode, Grade, Status } from "@generated/adapter/types";
import { ScorepostBackgroundService } from "./ScorepostBackground.service";

interface IStatisticRow {
    height: number;
    marginBottom: number;
    labelSize: number;
    valueSize: number;
    maximumSize: number;
}

export class LazerScorepostRendererService extends AbstractService {
    @Import() declare private readonly backgroundService: ScorepostBackgroundService;

    declare private resources: string;
    declare private http: HttpClient;

    private readonly images = new Map<string, Promise<Image>>();

    public async init(): Promise<void> {
        this.resources = path.join(process.cwd(), this.config.app.resources);
        const fontDirectory = path.join(this.resources, "fonts");
        for (const { file, family } of Object.values(lazerScorepostConfig.fonts)) {
            registerFont(path.join(fontDirectory, file), { family });
        }

        this.http = new HttpClient(this.logger, { name: "LazerScorepost", timeout: 10_000 });
    }

    public async render(data: ScorepostViewDto): Promise<Buffer> {
        const { score, user } = data;
        if (score.legacyTotalScore) {
            throw new Exception(
                EApplicationError.INTERNAL_ERROR,
                "A stable score was passed to the lazer scorepost renderer.",
            );
        }

        if (!score.maximumStatistics) {
            throw new Exception(EApplicationError.INTERNAL_ERROR, "Lazer scorepost is missing maximum statistics.");
        }

        const scaler = new ScorepostScaler(data.resolution);
        const scale = scaler.height / lazerScorepostLayout.height;
        const width = scaler.width / scale;
        const assets = "scorepost/lazer";
        const mode = score.mode ?? GameMode.Standard;
        const [background, avatar, cover, grade, perfect, mods, modeIcon, star] = await Promise.all([
            this.backgroundService.load(score, scaler).then((buffer) => loadImage(buffer)),
            this.profileImage(user.avatarUrl, 144, 144),
            this.profileImage(user.cover?.url, 720, 120),
            score.grade === Grade.F ? null : this.asset(assets, `grade-${score.grade.toLowerCase()}.png`),
            score.perfect ? this.asset(assets, "perfect.png") : null,
            score.mods.length ? this.asset(assets, "mods.png") : null,
            this.asset("mode", `${mode.toLowerCase()}.png`),
            this.asset(assets, "star.png"),
        ]);

        const canvas = createCanvas(scaler.width, scaler.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(background, 0, 0);
        ctx.scale(scale, scale);
        ctx.patternQuality = "best";

        this.drawRank(ctx, width, score, grade);
        this.drawBeatmap(ctx, score, modeIcon, star);
        this.drawPlayer(ctx, data, avatar, cover);
        this.drawScore(ctx, score.totalScore, perfect);
        this.drawStatistics(ctx, data, mods);

        return canvas.toBuffer("image/jpeg", { quality: 0.94, chromaSubsampling: false });
    }

    private asset(directory: string, name: string): Promise<Image> {
        const file = path.join(this.resources, directory, name);
        let image = this.images.get(file);
        if (!image) {
            image = loadImage(file);
            this.images.set(file, image);
            image.catch(() => this.images.delete(file));
        }
        return image;
    }

    private async profileImage(url: string | undefined, width: number, height: number): Promise<Image | null> {
        if (!url) return null;
        try {
            const source = await this.http.get<Buffer>(url, { responseType: "arraybuffer" });
            if (!source?.length) return null;
            const resized = await sharp(source, { limitInputPixels: 33_554_432 })
                .resize(width, height)
                .png()
                .toBuffer();
            return await loadImage(resized);
        } catch {
            return null;
        }
    }

    private drawRank(ctx: CanvasRenderingContext2D, width: number, score: PopulatedScore, grade: Image | null): void {
        const { size, padding, centerY } = lazerScorepostLayout.rank;
        const centerX = width - size / 2;
        const left = width - size;

        ctx.save();
        this.panelPath(
            ctx,
            left + (size / 2) * lazerScorepostLayout.shear,
            centerY - size / 2,
            size * 1.2,
            size,
            lazerScorepostLayout.cornerRadius * 4,
        );
        this.fillPanel(ctx, `${lazerScorepostConfig.panelColour}f5`, 10);
        const glow = ctx.createLinearGradient(left, 0, width + size * 0.2, 0);
        const colour = lazerScorepostConfig.rankColours[score.grade];
        glow.addColorStop(0, colour + "00");
        glow.addColorStop(1, colour + "66");
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = glow;
        ctx.fill();
        ctx.restore();

        // An A with a miss can exceed the S accuracy threshold. The ring must still stop at A.
        const ss = score.grade === Grade.SS || score.grade === Grade.SSH;
        const progress = ss ? 1 : Math.min(score.accuracy, score.grade === Grade.A ? 0.95 : 0.99);
        const diameter = size - 2 * padding;
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.lineWidth = diameter * 0.05;
        ctx.lineCap = "round";
        const radius = (diameter - ctx.lineWidth) / 2;
        const angle = (fraction: number) => (fraction * 2 - 0.5) * Math.PI;

        for (const { start, end, colour } of lazerScorepostConfig.accuracySegments) {
            if (progress <= start) continue;
            ctx.beginPath();
            ctx.arc(0, 0, radius, angle(start), angle(Math.min(progress, end)));
            ctx.strokeStyle = colour;
            ctx.stroke();
        }

        if (grade) {
            const height = diameter * 0.66;
            const width = (height * grade.width) / grade.height;
            ctx.drawImage(grade, -width / 2, -height / 2, width, height);
        } else {
            // The classic artwork has no F texture.
            ctx.textAlign = "center";
            ctx.font = this.font(380, lazerScorepostConfig.fonts.torusBold);
            ctx.lineJoin = "round";
            ctx.lineWidth = 12;
            ctx.strokeStyle = "#ffffff";
            ctx.strokeText("F", 0, 123);
            const failed = ctx.createLinearGradient(0, -123, 0, 123);
            failed.addColorStop(0, "#ff6666");
            failed.addColorStop(1, "#ad132f");
            ctx.fillStyle = failed;
            ctx.fillText("F", 0, 123);
        }
        ctx.restore();
    }

    private drawBeatmap(ctx: CanvasRenderingContext2D, score: PopulatedScore, mode: Image, star: Image): void {
        const { beatmap, beatmapset } = score;
        const { width, height, difficultyHeight } = lazerScorepostLayout.beatmap;
        const top = -lazerScorepostLayout.cornerRadius;
        const difficultyTop = top + height - difficultyHeight;

        this.panelPath(ctx, this.panelLeft(top), top, width, height);
        this.fillPanel(ctx, "#383e41e6");
        this.panelPath(ctx, this.panelLeft(difficultyTop), difficultyTop, width, difficultyHeight);
        this.fillPanel(ctx, lazerScorepostConfig.panelColour, 0);

        const status = beatmap.status.toUpperCase();
        ctx.font = this.font(14, lazerScorepostConfig.fonts.torusBold);
        const statusWidth = ctx.measureText(status).width + 9;
        ctx.beginPath();
        ctx.roundRect(10, 15, statusWidth, 17, 9);
        ctx.fillStyle = lazerScorepostConfig.statusColours[beatmap.status];
        ctx.fill();
        ctx.fillStyle = beatmap.status === Status.Graveyard ? "#cbd2d6" : "#303b40";
        ctx.fillText(status, 14.5, 28);

        ctx.fillStyle = "#ffffff";
        this.fitText(ctx, beatmapset.title, 10, 63, 495, 33);
        this.fitText(ctx, beatmapset.artist, 10, 90, 495, 21, lazerScorepostConfig.fonts.torusSemiBold);

        this.drawDifficulty(ctx, score, mode, star);
    }

    private drawDifficulty(ctx: CanvasRenderingContext2D, score: PopulatedScore, mode: Image, star: Image): void {
        const rating = score.fullDifficulty.starRating;
        const { background, text, accent } = this.getStarRatingStyle(rating);
        this.drawTintedIcon(ctx, mode, 10, 111, 24, accent);
        const difficultyLeft = this.drawStarRating(ctx, star, rating, background, text);

        ctx.fillStyle = accent;
        const mapper = score.beatmapset.creator;
        const by = " mapped by ";
        const byFont = this.font(17);
        const mapperFont = this.font(17, lazerScorepostConfig.fonts.torusSemiBold);
        ctx.font = byFont;
        const byWidth = ctx.measureText(by).width;
        ctx.font = mapperFont;
        const mapperWidth = Math.min(148, ctx.measureText(mapper).width);
        const difficultyWidth = lazerScorepostLayout.beatmap.difficultyRight - difficultyLeft - byWidth - mapperWidth;
        const end = this.fitText(
            ctx,
            score.beatmap.version,
            difficultyLeft,
            129,
            difficultyWidth,
            21,
            lazerScorepostConfig.fonts.torusSemiBold,
        );
        ctx.font = byFont;
        ctx.fillText(by, end, 129);
        ctx.font = mapperFont;
        ctx.fillText(mapper, end + byWidth, 129, 148);
    }

    private drawStarRating(
        ctx: CanvasRenderingContext2D,
        icon: Image,
        rating: number,
        background: string,
        text: string,
    ): number {
        const badge = lazerScorepostLayout.starRating;
        const { height, iconSize, padding } = badge;
        const label = MapFormatter.stars(rating, false, false);

        ctx.save();
        ctx.translate(badge.left, badge.top);
        ctx.scale(badge.scale, badge.scale);
        ctx.font = this.font(badge.fontSize, lazerScorepostConfig.fonts.torusBold);

        const textWidth = ctx.measureText(label).width;
        const columnWidth = Math.max(badge.minTextWidth, textWidth);
        const textLeft = padding + iconSize + badge.gap;
        const width = textLeft + columnWidth + padding;

        ctx.beginPath();
        ctx.roundRect(0, 0, width, height, height / 2);
        ctx.fillStyle = background;
        ctx.fill();
        this.drawTintedIcon(ctx, icon, padding, (height - iconSize) / 2, iconSize, text);

        ctx.fillStyle = text;
        ctx.fillText(label, textLeft + (columnWidth - textWidth) / 2, 14);
        ctx.restore();

        return badge.left + (width + badge.marginRight) * badge.scale;
    }

    private drawPlayer(
        ctx: CanvasRenderingContext2D,
        data: ScorepostViewDto,
        avatar: Image | null,
        cover: Image | null,
    ): void {
        const { top, height, avatarLeft } = lazerScorepostLayout.player;
        const left = this.panelLeft(top);
        const avatarX = left + avatarLeft;
        const profileX = avatarX + height;
        this.panelPath(ctx, left, top, lazerScorepostLayout.beatmap.width, height);
        this.fillPanel(ctx, "#22282b");

        if (cover) {
            ctx.save();
            ctx.clip();
            ctx.globalAlpha = 0.25;
            ctx.drawImage(cover, profileX - 20, top, 370, height);
            ctx.restore();
        }
        if (data.score.globalTop != null) {
            ctx.save();
            ctx.textAlign = "right";
            ctx.fillStyle = "#ffffff";
            ctx.font = this.font(20, lazerScorepostConfig.fonts.torusSemiBold);
            ctx.fillText(`#${DiscordFormatter.number(data.score.globalTop + 1)}`, avatarX - 18, top + 37, 80);
            ctx.restore();
        }

        ctx.save();
        this.panelPath(ctx, avatarX, top, height, height);
        ctx.clip();
        if (avatar) {
            ctx.drawImage(avatar, avatarX - 12, top - 6, 72, 72);
        } else {
            ctx.fillStyle = "#40525b";
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            ctx.font = this.font(30, lazerScorepostConfig.fonts.torusSemiBold);
            ctx.fillText(Array.from(data.user.username)[0] ?? "?", avatarX + 24, top + 40);
        }
        ctx.restore();

        ctx.fillStyle = "#ffffff";
        this.fitText(
            ctx,
            data.user.username,
            profileX + 6,
            top + 27,
            320,
            21,
            lazerScorepostConfig.fonts.torusSemiBold,
        );
        ctx.fillStyle = "#dbe9f0";
        const date = ScorepostFormatter.dateLazer(data.score.endedAt, data.timezoneOffset);
        this.fitText(ctx, date, profileX + 6, top + 48, 320, 17);
    }

    private drawScore(ctx: CanvasRenderingContext2D, total: number, perfect: Image | null): void {
        const { top, width, height } = lazerScorepostLayout.score;
        const left = this.panelLeft(top);
        const centerY = top + height / 2;
        const right = left + width - 30;
        this.panelPath(ctx, left + (height / 2) * lazerScorepostLayout.shear, top, width, height);
        this.fillPanel(ctx, `${lazerScorepostConfig.panelColour}fa`);

        if (perfect) ctx.drawImage(perfect, right - 86, centerY - 48.5, 106, 97);

        const score = DiscordFormatter.number(total);
        const scale = Math.min(1, 7 / String(total).length);
        ctx.save();
        ctx.translate(right - 85, centerY);
        ctx.scale(scale, scale);
        ctx.font = this.font(101, lazerScorepostConfig.fonts.torusLight);
        ctx.textAlign = "center";
        ctx.fillStyle = this.textGradient(ctx, -35, 35);
        ctx.shadowColor = "#00000050";
        ctx.shadowOffsetY = 3;
        let x = 0;
        for (const digit of Array.from(score).reverse()) {
            const advance = digit === "," ? 16 : 60;
            ctx.fillText(digit, x - advance / 2, 32);
            x -= advance;
        }
        ctx.restore();
    }

    private drawStatistics(ctx: CanvasRenderingContext2D, data: ScorepostViewDto, mods: Image | null): void {
        const { grid, shear } = lazerScorepostLayout;
        const { main, hits, extra } = ScorepostFormatter.lazerStatistics(data.score, data.perfectPP);
        const rows = [
            { cells: main, style: grid.main },
            { cells: hits, style: grid.hits },
            { cells: extra, style: grid.extra },
        ].filter((row) => row.cells.length > 0);

        // Reserve the bottom slot even on no-mod scores so the grid keeps the same slant.
        const height = rows.reduce<number>(
            (sum, { style }) => sum + style.height + style.marginBottom,
            grid.modsHeight,
        );
        const width = grid.width - height * shear;
        let y: number = grid.top;
        for (const { cells, style } of rows) {
            const x = grid.left + (grid.top + height - y) * shear;
            const step = width / cells.length;
            cells.forEach((cell, index) => {
                this.drawCell(ctx, cell, x + index * step, y, step - grid.gap, style);
            });
            y += style.height + style.marginBottom;
        }

        if (mods) this.drawMods(ctx, data.score.mods, mods, grid.left + grid.modsHeight * shear, y, width);
    }

    private drawCell(
        ctx: CanvasRenderingContext2D,
        cell: IScorepostStatistic,
        x: number,
        y: number,
        width: number,
        row: IStatisticRow,
    ): void {
        const { height, labelSize, valueSize, maximumSize } = row;
        const accent = cell.perfect ? this.perfectGradient(ctx, x, y, width, height) : cell.colour;
        ctx.save();
        if (cell.dimmed) ctx.globalAlpha = 0.5;
        this.panelPath(ctx, x, y, width, height);
        this.fillPanel(ctx, lazerScorepostConfig.panelColour);
        if (accent) {
            ctx.save();
            ctx.clip();
            ctx.fillStyle = accent;
            ctx.globalAlpha *= 0.065;
            ctx.fill();
            ctx.restore();
            ctx.strokeStyle = accent;
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }

        ctx.fillStyle = cell.perfect ? this.perfectGradient(ctx, 0, y + 6, 0, labelSize) : (cell.colour ?? "#ffffff");
        this.fitText(
            ctx,
            cell.label.toUpperCase(),
            x + 7,
            y + labelSize + 5,
            width - 18,
            labelSize,
            lazerScorepostConfig.fonts.torusBold,
        );
        const suffix = cell.maximum ? ` / ${cell.maximum}` : "";
        const valueFont = this.font(valueSize);
        const maximumFont = this.font(maximumSize);
        ctx.font = valueFont;
        const valueWidth = ctx.measureText(cell.value).width;
        ctx.font = maximumFont;
        const totalWidth = valueWidth + ctx.measureText(suffix).width;
        ctx.translate(x + 7, y + height - 12);
        ctx.scale(Math.min(1, (width - 22) / totalWidth), 1);
        ctx.fillStyle = cell.perfect
            ? this.perfectGradient(ctx, 0, -valueSize * 0.7, 0, valueSize * 0.7)
            : (cell.colour ?? this.textGradient(ctx, -valueSize, 0));
        ctx.font = valueFont;
        ctx.fillText(cell.value, 0, 0);
        ctx.font = maximumFont;
        ctx.fillText(suffix, valueWidth, 0);
        ctx.restore();
    }

    private drawMods(
        ctx: CanvasRenderingContext2D,
        mods: ParsedMod[],
        icons: Image,
        x: number,
        y: number,
        maxWidth: number,
    ): void {
        const { tiles, tileWidth, tileHeight } = lazerScorepostConfig.modIcons;
        const items = mods.map(({ acronym, settings }) => {
            const faster = acronym === "DT" || acronym === "NC";
            const rate = settings && "speed_change" in settings ? settings.speed_change : undefined;
            const speed = rate && rate !== (faster ? 1.5 : 0.75) ? `${rate}x` : "";
            return { acronym, faster, speed, width: speed ? 84 : 38 };
        });
        const contentWidth = items.reduce((width, item) => width + item.width + 4, -4);
        const width = Math.min(maxWidth, Math.max(75, contentWidth + 26));
        this.panelPath(ctx, x, y, width, 64);
        this.fillPanel(ctx, lazerScorepostConfig.panelColour);
        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.font = this.font(16, lazerScorepostConfig.fonts.torusBold);
        ctx.fillText("MODS", x + 7, y + 18);
        ctx.translate(x + 7, y + 40);
        const scale = Math.min(1, (width - 26) / contentWidth);
        ctx.scale(scale, scale);
        ctx.textAlign = "center";
        ctx.font = this.font(15, lazerScorepostConfig.fonts.torusBold);
        for (const { acronym, faster, speed, width } of items) {
            if (speed) {
                ctx.beginPath();
                ctx.roundRect(16, -12, width - 16, 24, 7);
                ctx.fillStyle = faster ? "#542d30" : "#374b2a";
                ctx.fill();
                ctx.fillStyle = faster ? "#ff8888" : "#b2ff66";
                ctx.fillText(speed, 58, 5, 41);
                ctx.fillStyle = "#ffffff";
            }
            const tile = tiles.get(acronym);
            if (tile) {
                ctx.drawImage(icons, tile.x * tileWidth, tile.y * tileHeight, tileWidth, tileHeight, 0, -14, 38, 28);
            } else {
                ctx.fillText(acronym, 19, 5, 36);
            }
            ctx.translate(width + 4, 0);
        }
        ctx.restore();
    }

    private panelLeft(top: number): number {
        const { cornerRadius, shear } = lazerScorepostLayout;
        return -cornerRadius - (top + cornerRadius) * shear;
    }

    private panelPath(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        width: number,
        height: number,
        radius: number = lazerScorepostLayout.cornerRadius,
    ): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.transform(1, 0, -lazerScorepostLayout.shear, 1, 0, 0);
        ctx.beginPath();
        ctx.roundRect(0, 0, width, height, radius);
        ctx.restore();
    }

    private fillPanel(ctx: CanvasRenderingContext2D, colour: string, shadow = 4): void {
        ctx.save();
        ctx.fillStyle = colour;
        if (shadow) {
            ctx.shadowColor = "#00000060";
            ctx.shadowBlur = shadow * ctx.getTransform().a;
            ctx.shadowOffsetY = 1;
        }
        ctx.fill();
        ctx.restore();
    }

    private textGradient(ctx: CanvasRenderingContext2D, top: number, bottom: number): CanvasGradient {
        const gradient = ctx.createLinearGradient(0, top, 0, bottom);
        gradient.addColorStop(0, "#ffffff");
        gradient.addColorStop(1, "#b2e5fe");
        return gradient;
    }

    private perfectGradient(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        width: number,
        height: number,
    ): CanvasGradient {
        const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
        gradient.addColorStop(0, "#00ffaa");
        gradient.addColorStop(0.5, "#7cf6ff");
        gradient.addColorStop(1, "#ff9ad7");
        return gradient;
    }

    private drawTintedIcon(
        ctx: CanvasRenderingContext2D,
        image: Image,
        x: number,
        y: number,
        size: number,
        colour: string,
    ): void {
        const pixels = Math.ceil(size * ctx.getTransform().a);
        const icon = createCanvas(pixels, pixels);
        const mask = icon.getContext("2d");
        mask.drawImage(image, 0, 0, pixels, pixels);
        mask.globalCompositeOperation = "source-in";
        mask.fillStyle = colour;
        mask.fillRect(0, 0, pixels, pixels);
        ctx.drawImage(icon, x, y, size, size);
    }

    private font(size: number, font: IScorepostFont = lazerScorepostConfig.fonts.torusRegular): string {
        return `${size}px "${font.family}", "${lazerScorepostConfig.fonts.fallback.family}", sans-serif`;
    }

    private fitText(
        ctx: CanvasRenderingContext2D,
        text: string,
        x: number,
        y: number,
        maxWidth: number,
        size: number,
        font: IScorepostFont = lazerScorepostConfig.fonts.torusRegular,
    ): number {
        ctx.font = this.font(size, font);
        const width = ctx.measureText(text).width;
        if (width > maxWidth) {
            ctx.font = this.font(Math.max(size * 0.75, (size * maxWidth) / width), font);
            if (ctx.measureText(text).width > maxWidth) {
                const characters = Array.from(text);
                let length = characters.length;
                do {
                    text = characters.slice(0, --length).join("") + "…";
                } while (length > 0 && ctx.measureText(text).width > maxWidth);
            }
        }
        ctx.fillText(text, x, y);
        return x + ctx.measureText(text).width;
    }

    private getStarRatingStyle(starRating: number) {
        const background = this.sampleColourSpectrum(lazerScorepostConfig.starDifficultySpectrum, starRating);
        if (starRating < 6.5) return { background, text: "rgba(0,0,0,0.75)", accent: background };

        const text =
            starRating < 9
                ? "#ffd966"
                : this.sampleColourSpectrum(lazerScorepostConfig.starDifficultyTextSpectrum, starRating);
        return { background, text, accent: text };
    }

    private sampleColourSpectrum(spectrum: ReadonlyArray<IScorepostColourStop>, value: number): string {
        const rounded = Math.round(value * 100) / 100;

        if (rounded < spectrum[0]!.value) {
            return spectrum[0]!.colour;
        }

        for (let index = 1; index < spectrum.length; index++) {
            const previous = spectrum[index - 1]!;
            const current = spectrum[index]!;

            if (rounded >= current.value) continue;

            const progress = (rounded - previous.value) / (current.value - previous.value);
            return this.interpolateHex(previous.colour, current.colour, progress);
        }

        return spectrum[spectrum.length - 1]!.colour;
    }

    private interpolateHex(start: string, end: string, progress: number): string {
        const channels = [1, 3, 5].map((offset) => {
            const a = Number.parseInt(start.slice(offset, offset + 2), 16);
            const b = Number.parseInt(end.slice(offset, offset + 2), 16);
            return Math.round(a + (b - a) * progress);
        });
        return `rgb(${channels.join(",")})`;
    }
}
