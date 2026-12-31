// The first administrator. Run it on the server: no page can do this.
import { createGrants } from "@asafarim/app-auth/grants";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const grants = createGrants({ db: pool, roles: ["admin"] });
console.log(await grants.grant({ email: process.argv[2] ?? "", role: "admin", by: "make-admin" }));
await pool.end();
