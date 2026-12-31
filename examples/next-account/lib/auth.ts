import { type AppAuth, type EmailChangeMessage, type MailMessage, createAppAuth } from "@asafarim/app-auth/server";
import pg from "pg";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; see README.md`);
  return value;
};

/** For trying it out: the code goes to the terminal. A real app uses `smtpMailer` or its own mail queue. */
const terminal = {
  async send(message: MailMessage | EmailChangeMessage) {
    console.log(message.code ? `code for ${message.to}: ${message.code}` : `to ${message.to}: ${message.text}`);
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
    profile: {
      avatars: () => [
        { ref: "circle", url: "/avatars/circle.svg", label: "Circle" },
        { ref: "triangle", url: "/avatars/triangle.svg", label: "Triangle" },
        { ref: "wave", url: "/avatars/wave.svg", label: "Wave" },
      ],
      allowPublic: true,
      // This app's own fields. The package only checks, stores and shows them.
      fields: {
        bio: { type: "longtext", label: "About you", max: 500, public: true },
        organization: { type: "text", label: "Organization", public: true },
        website: { type: "url", label: "Website", public: true },
        news: { type: "boolean", label: "Email me about new features", group: "preferences" },
      },
    },
    emailChange: { mailer: terminal, support: "Write to help@app.example." },
    // An app with data of its own lists it in `parts`, with how to export and erase it.
    account: { export: true, close: true },
    signIn: process.env.PASSKEY_ONLY ? "passkey" : "code-or-passkey",
  }));

export const passkeyOnly = () => Boolean(process.env.PASSKEY_ONLY);
