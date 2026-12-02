import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type Db = LibSQLDatabase<typeof schema>;

export const createDb = (url: string): Db => drizzle({ connection: { url, timeout: 5000 }, schema });
