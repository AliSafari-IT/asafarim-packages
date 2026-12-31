import type { Locale } from "./config.ts";

/** One spelling per address: trimmed, Unicode NFC, lowercase. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.normalize("NFC").trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(email)) return null;
  if (!/^[^@]+@[^@]+\.[^@.]+$/.test(email)) return null;
  return email;
}

const minutes = 10;

/** The code e-mail. `signin` also covers "register" for an address that already has an account. */
export function codeMessage(
  locale: Locale,
  appName: string,
  code: string,
  kind: "signin" | "register",
  host: string,
): { subject: string; text: string } {
  const reg = kind === "register";
  switch (locale) {
    case "nl":
      return {
        subject: `Je code voor ${appName}: ${code}`,
        text: `${reg ? `Je maakt een account aan bij ${appName}.` : `Je meldt je aan bij ${appName}.`} Je code is:\n\n${code}\n\nDe code werkt ${minutes} minuten en één keer. Geef hem aan niemand: ${appName} vraagt er nooit om.\n\nWas jij dit niet? Dan kun je deze e-mail negeren.\n\n${host}\n`,
      };
    case "fr":
      return {
        subject: `Votre code pour ${appName} : ${code}`,
        text: `${reg ? `Vous créez un compte sur ${appName}.` : `Vous vous connectez à ${appName}.`} Votre code est :\n\n${code}\n\nIl est valable ${minutes} minutes et une seule fois. Ne le communiquez à personne : ${appName} ne vous le demandera jamais.\n\nCe n'était pas vous ? Vous pouvez ignorer cet e-mail.\n\n${host}\n`,
      };
    case "de":
      return {
        subject: `Ihr Code für ${appName}: ${code}`,
        text: `${reg ? `Sie erstellen ein Konto bei ${appName}.` : `Sie melden sich bei ${appName} an.`} Ihr Code lautet:\n\n${code}\n\nEr gilt ${minutes} Minuten und nur einmal. Geben Sie ihn niemandem weiter: ${appName} fragt nie danach.\n\nWaren Sie das nicht? Dann können Sie diese E-Mail ignorieren.\n\n${host}\n`,
      };
    default:
      return {
        subject: `Your code for ${appName}: ${code}`,
        text: `${reg ? `You are creating an account on ${appName}.` : `You are signing in to ${appName}.`} Your code is:\n\n${code}\n\nIt works for ${minutes} minutes and only once. Never share it: ${appName} will never ask you for it.\n\nWasn't you? You can ignore this email.\n\n${host}\n`,
      };
  }
}

/** To the new address: the code that proves that the person reads it. */
export function changeCodeMessage(locale: Locale, appName: string, code: string, host: string) {
  switch (locale) {
    case "nl":
      return {
        subject: `Bevestig je nieuwe adres voor ${appName}: ${code}`,
        text: `Iemand wil dit adres gebruiken om zich aan te melden bij ${appName}. De code is:\n\n${code}\n\nDe code werkt ${minutes} minuten en één keer. Geef hem aan niemand.\n\nWas jij dit niet? Dan kun je deze e-mail negeren: er verandert niets.\n\n${host}\n`,
      };
    case "fr":
      return {
        subject: `Confirmez votre nouvelle adresse pour ${appName} : ${code}`,
        text: `Quelqu'un veut utiliser cette adresse pour se connecter à ${appName}. Le code est :\n\n${code}\n\nIl est valable ${minutes} minutes et une seule fois. Ne le communiquez à personne.\n\nCe n'était pas vous ? Vous pouvez ignorer cet e-mail : rien ne changera.\n\n${host}\n`,
      };
    case "de":
      return {
        subject: `Bestätigen Sie Ihre neue Adresse für ${appName}: ${code}`,
        text: `Jemand möchte sich mit dieser Adresse bei ${appName} anmelden. Der Code lautet:\n\n${code}\n\nEr gilt ${minutes} Minuten und nur einmal. Geben Sie ihn niemandem weiter.\n\nWaren Sie das nicht? Dann können Sie diese E-Mail ignorieren: Es ändert sich nichts.\n\n${host}\n`,
      };
    default:
      return {
        subject: `Confirm your new address for ${appName}: ${code}`,
        text: `Someone wants to use this address to sign in to ${appName}. The code is:\n\n${code}\n\nIt works for ${minutes} minutes and only once. Never share it.\n\nWasn't you? You can ignore this email: nothing will change.\n\n${host}\n`,
      };
  }
}

/** To the old address, after the change. It doesn't name the new address: this inbox may no longer be the person's. */
export function changedMessage(locale: Locale, appName: string, host: string, support = "") {
  const help = support ? ` ${support}` : "";
  switch (locale) {
    case "nl":
      return {
        subject: `Je adres voor ${appName} is gewijzigd`,
        text: `Je meldt je bij ${appName} voortaan aan met een ander e-mailadres. Met dit adres kan dat niet meer. Andere sessies zijn beëindigd.\n\nWas jij dit niet? Neem dan meteen contact op met ${appName}.${help}\n\n${host}\n`,
      };
    case "fr":
      return {
        subject: `Votre adresse pour ${appName} a changé`,
        text: `Vous vous connectez désormais à ${appName} avec une autre adresse e-mail. Celle-ci ne fonctionne plus. Les autres sessions sont terminées.\n\nCe n'était pas vous ? Contactez immédiatement ${appName}.${help}\n\n${host}\n`,
      };
    case "de":
      return {
        subject: `Ihre Adresse für ${appName} wurde geändert`,
        text: `Sie melden sich bei ${appName} ab jetzt mit einer anderen E-Mail-Adresse an. Mit dieser geht es nicht mehr. Andere Sitzungen wurden beendet.\n\nWaren Sie das nicht? Wenden Sie sich sofort an ${appName}.${help}\n\n${host}\n`,
      };
    default:
      return {
        subject: `Your address for ${appName} has changed`,
        text: `You now sign in to ${appName} with a different email address. This one no longer works. Other sessions have ended.\n\nWasn't you? Contact ${appName} right away.${help}\n\n${host}\n`,
      };
  }
}
