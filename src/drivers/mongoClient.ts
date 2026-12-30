import { MongoClient } from "mongodb";

const clients = new Map<string, Promise<MongoClient>>();

export const mongo = async (mongoURI: string): Promise<MongoClient> => {
	let client = clients.get(mongoURI);
	if (!client) {
		client = new MongoClient(mongoURI).connect();
		clients.set(mongoURI, client);
	}

	try {
		return await client;
	} catch (error) {
		if (clients.get(mongoURI) === client) {
			clients.delete(mongoURI);
		}
		throw error;
	}
};
