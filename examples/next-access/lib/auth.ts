import { type AppAuth, type MailMessage, createAppAuth } from "@asafarim/app-auth/server";
import { erasePerson, exportPerson } from "@asafarim/access-control/postgres";
import pg from "pg";

export const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; see README.md`);
  return value;
};

export const origin = () => process.env.APP_ORIGIN ?? "http://localhost:3000";

let pool: pg.Pool | undefined;
export const getPool = () => (pool ??= new pg.Pool({ connectionString: need("DATABASE_URL") }));

let auth: AppAuth | undefined;
/** Made at the first request, so a build needs no database. */
export const getAuth = () =>
  (auth ??= createAppAuth({
    origin: origin(),
    appName: "Example Reports",
    db: getPool(),
    secret: need("APP_AUTH_SECRET"),
    // For trying it out: the code goes to the terminal. A real app uses `smtpMailer` or its own mail queue.
    mailer: { send: async (m: MailMessage) => console.log(`code for ${m.to}: ${m.code}`) },
    account: {
      export: true,
      close: true,
      // What access control keeps about a person goes along with the account.
      parts: [
        {
          name: "access",
          label: "Your access and usage",
          export: (userId) => exportPerson(getPool(), userId),
          erase: (userId) => erasePerson(getPool(), userId),
        },
      ],
    },
  }));
