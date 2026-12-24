import type { Beatmap, BeatmapOwner, Beatmapset, Covers } from "@generated/adapter/types";
import { Prisma } from "@generated/prisma/client";

export function getUpsertBeatmapsetQuery(data: Beatmapset) {
    const { id, beatmaps: _beatmaps, covers: _covers, ...fields } = data;

    return {
        where: { id },
        create: { id, ...fields },
        update: fields,
        select: { id: true },
    } satisfies Prisma.BeatmapsetUpsertArgs;
}

export function getUpsertMapsetCoversQuery(beatmapsetID: number, covers: Covers) {
    return {
        where: { beatmapsetID },
        create: { beatmapsetID, ...covers },
        update: covers,
        select: { id: true },
    } satisfies Prisma.MapsetCoversUpsertArgs;
}

export function getBeatmapCacheQueries(maps: ReadonlyArray<Beatmap>) {
    const owners = new Map<number, BeatmapOwner>();
    const links: Array<Prisma.Sql> = [];

    // Keep existing links when the API omits owners or returns an empty list.
    for (const map of maps) {
        for (const owner of map.owners ?? []) {
            owners.set(owner.id, owner);
            links.push(Prisma.sql`(${map.id}::int, ${owner.id}::int)`);
        }
    }

    const beatmaps = getUpsertBeatmapsQuery(maps);
    if (!owners.size) return [beatmaps];

    const uniqueOwners = [...owners.values()].sort((a, b) => a.id - b.id);
    return [getUpsertBeatmapOwnersQuery(uniqueOwners), beatmaps, getSyncBeatmapOwnersQuery(links)];
}

function getUpsertBeatmapOwnersQuery(owners: ReadonlyArray<BeatmapOwner>) {
    const rows = owners.map((owner) => Prisma.sql`(${owner.id}, ${owner.username})`);

    return Prisma.sql`
        INSERT INTO beatmap_owners (id, username)
        VALUES ${Prisma.join(rows)}
        ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username
        WHERE beatmap_owners.username IS DISTINCT FROM EXCLUDED.username
    `;
}

function getUpsertBeatmapsQuery(maps: ReadonlyArray<Beatmap>) {
    const rows = maps.map(
        (map) => Prisma.sql`(
            ${map.id}, ${map.difficulty}, ${map.mode}, ${map.status}, ${map.totalLength}, ${map.hitLength},
            ${map.userID}, ${map.version}, ${map.od}, ${map.ar}, ${map.cs}, ${map.hp}, ${map.bpm}, ${map.convert},
            ${map.countCircles}, ${map.countSliders}, ${map.countSpinners}, ${map.lastUpdated}, ${map.url},
            ${map.passcount}, ${map.playcount}, ${map.checksum}, ${map.ranked}, ${map.beatmapsetID}
        )`,
    );

    return Prisma.sql`
        INSERT INTO beatmaps (
            id, difficulty, mode, status, total_length, hit_length,
            user_id, version, od, ar, cs, hp, bpm, "convert",
            count_circles, count_sliders, count_spinners, last_updated, url,
            passcount, playcount, checksum, ranked, beatmapset_id
        ) VALUES ${Prisma.join(rows)}
        ON CONFLICT (id) DO UPDATE SET
            difficulty = EXCLUDED.difficulty,
            mode = EXCLUDED.mode,
            status = EXCLUDED.status,
            total_length = EXCLUDED.total_length,
            hit_length = EXCLUDED.hit_length,
            user_id = EXCLUDED.user_id,
            version = EXCLUDED.version,
            od = EXCLUDED.od,
            ar = EXCLUDED.ar,
            cs = EXCLUDED.cs,
            hp = EXCLUDED.hp,
            bpm = EXCLUDED.bpm,
            "convert" = EXCLUDED."convert",
            count_circles = EXCLUDED.count_circles,
            count_sliders = EXCLUDED.count_sliders,
            count_spinners = EXCLUDED.count_spinners,
            last_updated = EXCLUDED.last_updated,
            url = EXCLUDED.url,
            passcount = EXCLUDED.passcount,
            playcount = EXCLUDED.playcount,
            checksum = EXCLUDED.checksum,
            ranked = EXCLUDED.ranked,
            beatmapset_id = EXCLUDED.beatmapset_id
        WHERE beatmaps.* IS DISTINCT FROM EXCLUDED.*
    `;
}

function getSyncBeatmapOwnersQuery(links: Array<Prisma.Sql>) {
    return Prisma.sql`
        WITH incoming(beatmap_id, owner_id) AS (VALUES ${Prisma.join(links)}),
        removed AS (
            DELETE FROM "_beatmap_to_owners" AS link
            WHERE link."A" IN (SELECT beatmap_id FROM incoming)
              AND NOT EXISTS (
                  SELECT 1 FROM incoming
                  WHERE beatmap_id = link."A" AND owner_id = link."B"
              )
        )
        INSERT INTO "_beatmap_to_owners" ("A", "B")
        SELECT beatmap_id, owner_id FROM incoming
        ON CONFLICT DO NOTHING
    `;
}
