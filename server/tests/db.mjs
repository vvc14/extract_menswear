import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// In-memory MongoDB by default. Set TEST_MONGO_URI to run on a cloud cluster instead.
// The database name is always generated here, never read from the URI: a URI without one
// means "test", which can hold real shop data, and these tests delete products.
export const connectTestDb = async () => {
    const uri = process.env.TEST_MONGO_URI;
    const dbName = `extract_test_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const memory = uri ? null : await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(uri || memory.getUri(), { dbName });
    console.log(`Test database: ${uri ? "cloud" : "in-memory"} ${dbName}`);
    return async () => {
        if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await memory?.stop();
    };
};
