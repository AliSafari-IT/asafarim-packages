import { migrate as migrateAccess } from "@asafarim/access-control/postgres";
import { migrate as migrateAuth } from "@asafarim/app-auth/migrations";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
console.log("accounts:", await migrateAuth(pool), "access:", await migrateAccess(pool));
await pool.end();
