/** The words of the session list and the recent activity, in the four languages. Internal. */
import type { UiLocale } from "./strings.ts";

const en = {
  sessions: "Where you're signed in",
  current: "This session",
  byCode: "Signed in with an email code",
  byPasskey: "Signed in with a passkey",
  since: "Signed in {time}",
  lastSeen: "Last active {time}",
  end: "End session",
  endOthers: "End all other sessions",
  endFailed: "We couldn't confirm that the session ended, so it may still be open. Try again.",
  sessionsLoading: "Loading your sessions…",
  sessionsFailed: "We couldn't load your sessions. Check your connection and try again.",
  activity: "Recent activity",
  activityLoading: "Loading recent activity…",
  activityFailed: "We couldn't load your recent activity. Check your connection and try again.",
  activityNone: "Nothing yet.",
  activityHelp: "Something here that wasn't you? End all other sessions and remove passkeys you don't know.",
  acts: {
    registered: "Account created",
    signed_in_code: "Signed in with an email code",
    signed_in_passkey: "Signed in with a passkey",
    signed_out: "Signed out",
    signed_out_everywhere: "Signed out everywhere",
    session_ended: "Ended a session",
    other_sessions_ended: "Ended all other sessions",
    passkey_added: "Added a passkey",
    passkey_removed: "Removed a passkey",
    reset_by_admin: "An administrator reset the sign-in",
  },
};
export type SecurityStrings = typeof en;

const nl: SecurityStrings = {
  sessions: "Waar je aangemeld bent",
  current: "Deze sessie",
  byCode: "Aangemeld met een code per e-mail",
  byPasskey: "Aangemeld met een passkey",
  since: "Aangemeld op {time}",
  lastSeen: "Laatst actief op {time}",
  end: "Sessie beëindigen",
  endOthers: "Alle andere sessies beëindigen",
  endFailed: "We konden niet bevestigen dat de sessie beëindigd is. Ze kan nog open zijn. Probeer opnieuw.",
  sessionsLoading: "Je sessies worden geladen…",
  sessionsFailed: "We konden je sessies niet laden. Controleer je verbinding en probeer opnieuw.",
  activity: "Recente activiteit",
  activityLoading: "Recente activiteit wordt geladen…",
  activityFailed: "We konden je recente activiteit niet laden. Controleer je verbinding en probeer opnieuw.",
  activityNone: "Nog niets.",
  activityHelp:
    "Staat hier iets dat jij niet deed? Beëindig alle andere sessies en verwijder passkeys die je niet kent.",
  acts: {
    registered: "Account aangemaakt",
    signed_in_code: "Aangemeld met een code per e-mail",
    signed_in_passkey: "Aangemeld met een passkey",
    signed_out: "Afgemeld",
    signed_out_everywhere: "Overal afgemeld",
    session_ended: "Een sessie beëindigd",
    other_sessions_ended: "Alle andere sessies beëindigd",
    passkey_added: "Een passkey toegevoegd",
    passkey_removed: "Een passkey verwijderd",
    reset_by_admin: "Een beheerder heeft de aanmelding gereset",
  },
};

const fr: SecurityStrings = {
  sessions: "Où vous êtes connecté",
  current: "Cette session",
  byCode: "Connecté avec un code par e-mail",
  byPasskey: "Connecté avec une clé d'accès",
  since: "Connecté le {time}",
  lastSeen: "Dernière activité le {time}",
  end: "Mettre fin à la session",
  endOthers: "Mettre fin à toutes les autres sessions",
  endFailed: "Nous n'avons pas pu confirmer la fin de la session : elle est peut-être encore ouverte. Réessayez.",
  sessionsLoading: "Chargement de vos sessions…",
  sessionsFailed: "Impossible de charger vos sessions. Vérifiez votre connexion et réessayez.",
  activity: "Activité récente",
  activityLoading: "Chargement de l'activité récente…",
  activityFailed: "Impossible de charger votre activité récente. Vérifiez votre connexion et réessayez.",
  activityNone: "Rien pour le moment.",
  activityHelp:
    "Quelque chose ne vient pas de vous ? Mettez fin à toutes les autres sessions et supprimez les clés d'accès que vous ne connaissez pas.",
  acts: {
    registered: "Compte créé",
    signed_in_code: "Connexion avec un code par e-mail",
    signed_in_passkey: "Connexion avec une clé d'accès",
    signed_out: "Déconnexion",
    signed_out_everywhere: "Déconnexion partout",
    session_ended: "Fin d'une session",
    other_sessions_ended: "Fin de toutes les autres sessions",
    passkey_added: "Clé d'accès ajoutée",
    passkey_removed: "Clé d'accès supprimée",
    reset_by_admin: "Connexion réinitialisée par un administrateur",
  },
};

const de: SecurityStrings = {
  sessions: "Wo Sie angemeldet sind",
  current: "Diese Sitzung",
  byCode: "Mit einem Code per E-Mail angemeldet",
  byPasskey: "Mit einem Passkey angemeldet",
  since: "Angemeldet am {time}",
  lastSeen: "Zuletzt aktiv am {time}",
  end: "Sitzung beenden",
  endOthers: "Alle anderen Sitzungen beenden",
  endFailed:
    "Es konnte nicht bestätigt werden, dass die Sitzung beendet ist. Sie kann noch offen sein. Versuchen Sie es erneut.",
  sessionsLoading: "Ihre Sitzungen werden geladen…",
  sessionsFailed:
    "Ihre Sitzungen konnten nicht geladen werden. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  activity: "Letzte Aktivitäten",
  activityLoading: "Letzte Aktivitäten werden geladen…",
  activityFailed:
    "Ihre letzten Aktivitäten konnten nicht geladen werden. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  activityNone: "Noch nichts.",
  activityHelp:
    "Etwas davon waren nicht Sie? Beenden Sie alle anderen Sitzungen und entfernen Sie Passkeys, die Sie nicht kennen.",
  acts: {
    registered: "Konto erstellt",
    signed_in_code: "Mit einem Code per E-Mail angemeldet",
    signed_in_passkey: "Mit einem Passkey angemeldet",
    signed_out: "Abgemeldet",
    signed_out_everywhere: "Überall abgemeldet",
    session_ended: "Eine Sitzung beendet",
    other_sessions_ended: "Alle anderen Sitzungen beendet",
    passkey_added: "Einen Passkey hinzugefügt",
    passkey_removed: "Einen Passkey entfernt",
    reset_by_admin: "Eine Administratorin oder ein Administrator hat die Anmeldung zurückgesetzt",
  },
};

export const S: Record<UiLocale, SecurityStrings> = { en, nl, fr, de };
