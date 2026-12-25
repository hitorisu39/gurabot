import { Grade, Status } from "@generated/adapter/types";

/**
 * Output aspect ratio and reference resolution for stable scoreposts.
 */
export const scorepostLogicalDimensions = {
    width: 1920,
    height: 1080,
} as const;

export const scorepostResolutions = [1080, 1440] as const;

export type ScorepostResolution = (typeof scorepostResolutions)[number];
export const defaultScorepostResolution: ScorepostResolution = 1080;

export const stableScorepostLayout = {
    darkLayerX: 0,
    darkLayerY: 135,

    topX: 0,
    topY: 0,

    overlayX: 0,
    overlayY: 37,

    titleX: 9,
    titleY: 7,

    mapperX: 10,
    mapperY: 50,

    playedByX: 10,
    playedByY: 81,

    dateSpacingX: 6,
    dateY: 87,

    scoreX: 232,
    scoreY: 178,

    count300X: 194,
    count300Y: 341,

    count100X: 194,
    count100Y: 477,

    count50X: 194,
    count50Y: 611,

    countGekiX: 639,
    countGekiY: 341,

    countKatuX: 639,
    countKatuY: 477,

    countMissX: 639,
    countMissY: 611,

    comboX: 48,
    comboY: 759,

    accuracyX: 444,
    accuracyY: 759,

    gradeX: 1391,
    gradeY: 135,
    gradeWidth: 520,
    gradeHeight: 629,

    modStartX: 1767,
    modY: 522,
    modSize: 125,
    modOverlap: 44,

    perfectX: 162,
    perfectY: 832,
    perfectWidth: 846,
    perfectHeight: 267,

    cursorX: 752,
    cursorY: 860,

    hitMeterX: 785,
    hitMeterY: 894,
    hitMeterHeight: 62,

    hitStatisticsX: 788,
    hitStatisticsY: 897,
} as const;

export const stableScorepostModAssets: Readonly<Record<string, string>> = {
    AT: "selection-mod-autoplay",
    CN: "selection-mod-cinema",
    DT: "selection-mod-doubletime",
    EZ: "selection-mod-easy",
    FL: "selection-mod-flashlight",
    HT: "selection-mod-halftime",
    HR: "selection-mod-hardrock",
    HD: "selection-mod-hidden",
    NC: "selection-mod-nightcore",
    NF: "selection-mod-nofail",
    PF: "selection-mod-perfect",
    RX: "selection-mod-relax",
    AP: "selection-mod-relax2",
    SO: "selection-mod-spunout",
    SD: "selection-mod-suddendeath",
};

// The static scorepost uses Argon's 768-unit layout without the 50-unit navigation footer.
export const lazerScorepostLayout = {
    height: 768 - 50,
    shear: 0.2,
    cornerRadius: 7,
    beatmap: { width: 560, height: 150, difficultyHeight: 40, difficultyRight: 507 },
    starRating: {
        left: 39,
        top: 111,
        scale: 1.2,
        height: 20,
        marginRight: 5,
        padding: 8,
        iconSize: 8,
        gap: 3,
        minTextWidth: 25,
        fontSize: 12,
    },
    player: { top: 154, height: 60, avatarLeft: 150 },
    score: { top: 226, width: 728, height: 115 },
    grid: {
        left: 20,
        top: 354,
        width: 610,
        gap: 5,
        modsHeight: 70,
        main: { height: 70, marginBottom: 5, labelSize: 20, valueSize: 31, maximumSize: 17 },
        hits: { height: 62, marginBottom: 15, labelSize: 17, valueSize: 28, maximumSize: 17 },
        extra: { height: 54, marginBottom: 15, labelSize: 14, valueSize: 24, maximumSize: 14 },
    },
    rank: { size: 540, padding: 40, centerY: 334 },
} as const;

export interface IScorepostColourStop {
    value: number;
    colour: string;
}

export interface IScorepostFont {
    file: string;
    family: string;
}

export const lazerScorepostConfig = {
    panelColour: "#1c2022",
    fonts: {
        torusLight: { file: "TorusPro-Light.ttf", family: "ScorepostTorusLight" },
        torusRegular: { file: "TorusPro-Regular.ttf", family: "ScorepostTorusRegular" },
        torusSemiBold: { file: "TorusPro-SemiBold.ttf", family: "ScorepostTorusSemiBold" },
        torusBold: { file: "TorusPro-Bold.ttf", family: "ScorepostTorusBold" },
        fallback: { file: "RobotoSlab-Regular.ttf", family: "ScorepostFallback" },
    } satisfies Record<string, IScorepostFont>,
    statusColours: {
        Ranked: "#b3ff66",
        Approved: "#b3ff66",
        Loved: "#ff66ab",
        Qualified: "#66ccff",
        Pending: "#ffd966",
        WIP: "#ff9966",
        Graveyard: "#000000",
    } satisfies Record<Status, string>,
    hitResults: [
        { key: "great", label: "Great", colour: "#66ccff" },
        { key: "ok", label: "Ok", colour: "#a4cf15" },
        { key: "meh", label: "Meh", colour: "#ffcc22" },
        { key: "miss", label: "Miss", colour: "#ff6666" },
    ],
    rankColours: {
        SSH: "#b6b6b6",
        SS: "#ffac12",
        SH: "#848484",
        S: "#ff7930",
        A: "#66d80c",
        B: "#0367ee",
        C: "#c017df",
        D: "#dd0011",
        F: "#3f3f3f",
    } satisfies Record<Grade, string>,
    // Draw the start of D under SS, then the end of D over C so the round caps overlap in order.
    accuracySegments: [
        { start: 0, end: 0.35, colour: "#ff5a5a" },
        { start: 0.99, end: 1, colour: "#de31ae" },
        { start: 0.95, end: 0.99, colour: "#02b5c3" },
        { start: 0.9, end: 0.95, colour: "#88da20" },
        { start: 0.8, end: 0.9, colour: "#e3b130" },
        { start: 0.7, end: 0.8, colour: "#ff8e5d" },
        { start: 0.35, end: 0.7, colour: "#ff5a5a" },
    ],
    // Each row corresponds to a row of tiles in mods.png.
    modIcons: {
        tileWidth: 135,
        tileHeight: 100,
        tiles: new Map(
            [
                "EZ NF HT DC HR SD PF DT",
                "NC HD TC FL BL ST AC TP",
                "DA CL RD MR AL SG AT CN",
                "RX AP SO TR WG SI GR DF",
                "WU WD BR AD MU NS MG RP",
                "AS FR BU SY DP BM TD SV2",
                "SR SW CS FF MF NR FI CO",
                "DS IN HO 1K 2K 3K 4K 5K",
                "6K 7K 8K 9K 10K",
            ].flatMap((row, y) => row.split(" ").map((acronym, x) => [acronym, { x, y }] as const)),
        ),
    },
    starDifficultySpectrum: [
        { value: 0.1, colour: "#aaaaaa" },
        { value: 0.1, colour: "#4290fb" },
        { value: 1.25, colour: "#4fc0ff" },
        { value: 2, colour: "#4fffd5" },
        { value: 2.5, colour: "#7cff4f" },
        { value: 3.3, colour: "#f6f05c" },
        { value: 4.2, colour: "#ff8068" },
        { value: 4.9, colour: "#ff4e6f" },
        { value: 5.8, colour: "#c645b8" },
        { value: 6.7, colour: "#6563de" },
        { value: 7.7, colour: "#18158e" },
        { value: 9, colour: "#000000" },
        { value: 10, colour: "#000000" },
    ] satisfies ReadonlyArray<IScorepostColourStop>,
    starDifficultyTextSpectrum: [
        { value: 9, colour: "#f6f05c" },
        { value: 9.9, colour: "#ff8068" },
        { value: 10.6, colour: "#ff4e6f" },
        { value: 11.5, colour: "#c645b8" },
        { value: 12.4, colour: "#6563de" },
    ] satisfies ReadonlyArray<IScorepostColourStop>,
} as const;
