import { type AppAuth, type Mailer, createAppAuth } from "@asafarim/app-auth/server";
import pg from "pg";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; see README.md`);
  return value;
};

/** For trying it out: the code goes to the terminal. A real app uses `smtpMailer` or its own mail queue. */
const terminal: Mailer = {
  async send(message) {
    console.log(`code for ${message.to}: ${message.code}`);
  },
};

let auth: AppAuth | undefined;
/** Made at the first request, so a build needs no database. */
export const getAuth = () =>
  (auth ??= createAppAuth({
    origin: process.env.APP_ORIGIN ?? "http://localhost:3000",
    appName: "Example App",
    db: new pg.Pool({ connectionString: need("DATABASE_URL") }),
    secret: need("APP_AUTH_SECRET"),
    mailer: terminal,
    signIn: process.env.PASSKEY_ONLY ? "passkey" : "code-or-passkey",
  }));

export const passkeyOnly = () => Boolean(process.env.PASSKEY_ONLY);
