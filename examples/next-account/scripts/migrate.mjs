import { migrate } from "@asafarim/app-auth/migrations";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
console.log("applied migrations:", await migrate(pool));
await pool.end();
