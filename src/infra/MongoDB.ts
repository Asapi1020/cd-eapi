import type { Collection, Db, Filter, IndexDescription } from "mongodb";
import type { GetMatchRecordsParams, getRecordsParams } from "../domain";
import type { MatchRecord, Record, SteamUser, UserRecord } from "../domain/model";
import { toMatchRecordsFromRaw } from "../interface-adapters/record";
import type { Context } from "./Context";

export const VERSION = "2.0.0";
const PER_PAGE = 20;
const indexesByDatabase = new Map<string, Promise<void>>();

const INDEXES: { collection: keyof Table; index: IndexDescription }[] = [
	{ collection: "record", index: { key: { id: 1 }, name: "id_1" } },
	{ collection: "record", index: { key: { version: 1, _id: -1 }, name: "version_1__id_-1" } },
	{
		collection: "record",
		index: { key: { version: 1, "matchInfo.isVictory": 1, _id: -1 }, name: "version_1_victory_1__id_-1" },
	},
	{
		collection: "record",
		index: { key: { version: 1, "userStats.steamID": 1, _id: -1 }, name: "version_1_userStats.steamID_1__id_-1" },
	},
	{
		collection: "record",
		index: {
			key: { version: 1, "userStats.steamID": 1, "matchInfo.isVictory": 1, _id: -1 },
			name: "version_1_userStats.steamID_1_victory_1__id_-1",
		},
	},
	{ collection: "matchRecord", index: { key: { recordID: 1 }, name: "recordID_1" } },
	{ collection: "matchRecord", index: { key: { timeStamp: -1 }, name: "timeStamp_-1" } },
	{ collection: "matchRecord", index: { key: { isVictory: 1, timeStamp: -1 }, name: "isVictory_1_timeStamp_-1" } },
	{ collection: "userRecord", index: { key: { recordID: 1 }, name: "recordID_1" } },
	{ collection: "userRecord", index: { key: { steamID: 1 }, name: "steamID_1" } },
	{ collection: "steamUserCache", index: { key: { id: 1, cachedAt: 1 }, name: "id_1_cachedAt_1" } },
];

export interface Table {
	record: Collection<Record>;
	matchRecord: Collection<MatchRecord>;
	userRecord: Collection<UserRecord>;
	steamUserCache: Collection<SteamUser & { cachedAt: Date }>;
}

export class MongoDB {
	private db: Db;
	private collection: Table;

	public constructor(context: Context) {
		this.db = context.drivers.mongoClient.db(context.domain.config.dbName);
		this.collection = {
			record: this.db.collection("record"),
			matchRecord: this.db.collection("matchRecord"),
			userRecord: this.db.collection("userRecord"),
			steamUserCache: this.db.collection("steamUserCache"),
		};
	}

	private ensureIndexes(): Promise<void> {
		const databaseName = this.db.databaseName;
		let indexesReady = indexesByDatabase.get(databaseName);
		if (!indexesReady) {
			const createIndexes = Promise.all(
				INDEXES.map(({ collection, index }) => this.collection[collection].createIndex(index.key, index)),
			).then(() => undefined);
			indexesReady = createIndexes.catch((error) => {
				if (indexesByDatabase.get(databaseName) === indexesReady) {
					indexesByDatabase.delete(databaseName);
				}
				throw error;
			});
			indexesByDatabase.set(databaseName, indexesReady);
		}
		return indexesReady;
	}

	public async getRecord(id: string): Promise<Record | null> {
		await this.ensureIndexes();
		return await this.collection.record.findOne({ id });
	}

	public async getRecords(params: getRecordsParams): Promise<[Record[], number]> {
		await this.ensureIndexes();
		const { page, isVictory, steamID, isAll } = params;
		const skip = (page - 1) * PER_PAGE;
		const filter = { version: VERSION };

		if (isVictory) {
			filter["matchInfo.isVictory"] = true;
		}

		if (steamID) {
			filter["userStats.steamID"] = steamID;
		}

		const total = await this.collection.record.countDocuments(filter);

		const query = this.collection.record.find(filter).sort({ _id: -1 });

		const records = isAll ? await query.toArray() : await query.skip(skip).limit(PER_PAGE).toArray();
		return [records, total];
	}

	public async getMatchRecordByID(recordID: string): Promise<MatchRecord> {
		await this.ensureIndexes();
		return await this.collection.matchRecord.findOne({ recordID });
	}

	public async getMatchRecordsByID(recordIDs: string[]): Promise<MatchRecord[]> {
		if (recordIDs.length === 0) return [];
		await this.ensureIndexes();
		return await this.collection.matchRecord
			.find({
				recordID: { $in: recordIDs },
			})
			.toArray();
	}

	public async getMatchRecords(params: GetMatchRecordsParams): Promise<[MatchRecord[], number]> {
		await this.ensureIndexes();
		const skip = (params.page - 1) * PER_PAGE;
		const filter: Filter<MatchRecord> = params.isVictory ? { isVictory: true } : {};

		const total = await this.collection.matchRecord.countDocuments(filter);
		const query = this.collection.matchRecord.find(filter).sort({ timeStamp: -1 });
		const matchRecords = await query.skip(skip).limit(PER_PAGE).toArray();

		return [matchRecords, total];
	}

	public async postRecord(record: Record): Promise<void> {
		await this.ensureIndexes();
		console.log(record);
		await this.collection.record.insertOne(record);
	}

	public async postMatchRecord(matchRecord: MatchRecord): Promise<void> {
		await this.ensureIndexes();
		await this.collection.matchRecord.insertOne(matchRecord);
	}

	public async getUserRecordsByRecordIDs(recordIDs: string[]): Promise<UserRecord[]> {
		if (recordIDs.length === 0) return [];
		await this.ensureIndexes();
		const userRecords = await this.collection.userRecord.find({ recordID: { $in: recordIDs } }).toArray();
		return userRecords;
	}

	public async getUserRecordsBySteamID(steamID: string): Promise<UserRecord[]> {
		await this.ensureIndexes();
		const userRecords = await this.collection.userRecord.find({ steamID }).toArray();
		return userRecords;
	}

	public async getUsersMatchRecordsBySteamID(
		param: GetMatchRecordsParams,
		steamID: string,
	): Promise<[MatchRecord[], number]> {
		await this.ensureIndexes();
		const victoryFilter = param.isVictory !== undefined ? [{ $match: { "matchData.isVictory": true } }] : [];
		const pipeline = [
			{
				$match: {
					steamID,
				},
			},
			{
				$lookup: {
					from: "matchRecord",
					localField: "recordID",
					foreignField: "recordID",
					as: "matchData",
				},
			},
			{ $unwind: "$matchData" },
			...victoryFilter,
		];
		const [result] = await this.collection.userRecord
			.aggregate<{ data: unknown[]; total: { totalCount: number }[] }>([
				...pipeline,
				{
					$facet: {
						data: [
							{ $sort: { "matchData.timeStamp": -1 } },
							{ $skip: (param.page - 1) * PER_PAGE },
							{ $limit: PER_PAGE },
						],
						total: [{ $count: "totalCount" }],
					},
				},
			])
			.toArray();

		return [toMatchRecordsFromRaw(result?.data ?? []), result?.total[0]?.totalCount ?? 0];
	}

	public async postUserRecords(userRecords: UserRecord[]): Promise<void> {
		if (userRecords.length === 0) return;
		await this.ensureIndexes();
		await this.collection.userRecord.insertMany(userRecords);
	}

	public async getSteamUsersCache(steamIDs: string[]): Promise<SteamUser[]> {
		if (steamIDs.length === 0) return [];
		await this.ensureIndexes();
		const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

		const steamUsers = await this.collection.steamUserCache
			.find({ id: { $in: steamIDs }, cachedAt: { $gte: oneDayAgo } })
			.toArray();

		return steamUsers.map((user) => ({
			id: user.id,
			name: user.name,
			url: user.url,
			avatarHash: user.avatarHash,
		}));
	}

	public async cacheSteamUsers(steamUsers: SteamUser[]): Promise<void> {
		if (steamUsers.length === 0) return;
		await this.ensureIndexes();
		const now = new Date();
		const cacheData = steamUsers.map((user) => ({
			...user,
			cachedAt: now,
		}));

		await this.collection.steamUserCache.bulkWrite(
			cacheData.map((user) => ({
				updateOne: {
					filter: { id: user.id },
					update: { $set: user },
					upsert: true,
				},
			})),
		);
	}

	public async getUsersAndCount(
		offset = 0,
		limit?: number,
		year?: number,
	): Promise<[{ steamID: string; count: number }[], number]> {
		await this.ensureIndexes();
		if (year !== undefined) {
			const dateRange = {
				$gte: new Date(Date.UTC(year, 0, 1)),
				$lt: new Date(Date.UTC(year + 1, 0, 1)),
			};
			const yearPipeline = [
				{ $match: { timeStamp: dateRange } },
				{
					$lookup: {
						from: "userRecord",
						localField: "recordID",
						foreignField: "recordID",
						as: "users",
					},
				},
				{ $unwind: "$users" },
				{
					$group: {
						_id: "$users.steamID",
						count: { $sum: 1 },
					},
				},
				{ $sort: { count: -1 } },
				{
					$project: {
						_id: 0,
						steamID: "$_id",
						count: 1,
					},
				},
			];

			const [result] = await this.collection.matchRecord
				.aggregate<{ data: { steamID: string; count: number }[]; total: { totalCount: number }[] }>([
					...yearPipeline,
					{
						$facet: {
							data: [{ $skip: offset }, ...(limit !== undefined ? [{ $limit: limit }] : [])],
							total: [{ $count: "totalCount" }],
						},
					},
				])
				.toArray();
			return [result?.data ?? [], result?.total[0]?.totalCount ?? 0];
		}

		const basePipeline = [
			{
				$group: {
					_id: "$steamID",
					count: { $sum: 1 },
				},
			},
			{
				$sort: { count: -1 },
			},
			{
				$project: {
					_id: 0,
					steamID: "$_id",
					count: 1,
				},
			},
		];

		const [result] = await this.collection.userRecord
			.aggregate<{ data: { steamID: string; count: number }[]; total: { totalCount: number }[] }>([
				...basePipeline,
				{
					$facet: {
						data: [{ $skip: offset }, ...(limit !== undefined ? [{ $limit: limit }] : [])],
						total: [{ $count: "totalCount" }],
					},
				},
			])
			.toArray();
		return [result?.data ?? [], result?.total[0]?.totalCount ?? 0];
	}
}
