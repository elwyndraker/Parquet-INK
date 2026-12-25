/** Creates every table and index in the database (DATABASE_URL). Safe to run again; the worker also runs it at start. */
import { closeDb, migrate } from "../lib/db.ts";

await migrate();
console.log("✓ Database schema is up to date.");
await closeDb();
