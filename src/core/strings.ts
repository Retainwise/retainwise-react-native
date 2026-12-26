/**
 * Built-in strings, the same four languages as the browser widget (public/embed/v1/retainwise.js, UI and VUI).
 * A survey's own translation can override any of them through survey.ui.
 * Mobile-only differences: vBlocked talks about the phone's Settings instead of the address bar, and vSettings
 * is the label of the button that opens them.
 */

export type StringKey =
  | 'next' | 'submit' | 'close' | 'of' | 'skip' | 'type' | 'by' | 'yes' | 'no' | 'name' | 'email' | 'phone' | 'stars'
  | 'vRecord' | 'vStop' | 'vPlay' | 'vPause' | 'vDelete' | 'vAgain' | 'vNote' | 'vConsent' | 'vConsentAny'
  | 'vWait' | 'vRec' | 'vDone' | 'vMax' | 'vLeft' | 'vAsk' | 'vBlocked' | 'vShort' | 'vGone' | 'vNone' | 'vFinish'
  | 'vSettings' | 'privacy' | 'sent';

export type Strings = Record<StringKey, string>;

export const STRINGS: Record<'en' | 'fr' | 'de' | 'es', Strings> = {
  en: {
    next: 'Next', submit: 'Submit', close: 'Close survey', of: 'of', skip: 'Skip', type: 'Type your answer', by: 'Powered by', sent: 'Your feedback is on its way.',
    yes: 'Yes', no: 'No', name: 'Name', email: 'Email', phone: 'Phone', stars: 'stars',
    vRecord: 'Record a voice note', vStop: 'Stop recording', vPlay: 'Play voice note', vPause: 'Pause voice note', vDelete: 'Delete voice note',
    vAgain: 'Record again', vNote: 'Voice note', vConsent: 'Your voice note goes to {org} with your answer and is written out as text.', vConsentAny: 'Your voice note is sent with your answer and written out as text.',
    vWait: 'Allow the microphone to start recording.', vRec: 'Recording. Select Stop recording when you are done.',
    vDone: 'Voice note recorded, {time} long. You can play it, record again or send it.', vMax: 'Recording stopped at the 2 minute limit.', vLeft: '{time} left',
    vAsk: 'No microphone yet. Tap Record a voice note to allow it, or type instead.',
    vBlocked: 'Microphone access is off for this app. Allow it in Settings, then tap Record a voice note again. Or type instead.',
    vShort: 'That was too short. Try again.', vGone: 'Voice note deleted.', vNone: 'Microphone not available. Type instead.', vFinish: 'Stop the recording first.',
    vSettings: 'Open Settings', privacy: 'Privacy notice'
  },
  fr: {
    next: 'Suivant', submit: 'Envoyer', close: 'Fermer', of: 'sur', skip: 'Passer', type: 'Votre réponse', by: 'Propulsé par', sent: 'Votre avis est en route.',
    yes: 'Oui', no: 'Non', name: 'Nom', email: 'E-mail', phone: 'Téléphone', stars: 'étoiles',
    vRecord: 'Enregistrer un message vocal', vStop: "Arrêter l'enregistrement", vPlay: 'Écouter le message vocal', vPause: 'Mettre en pause', vDelete: 'Supprimer le message vocal',
    vAgain: 'Recommencer', vNote: 'Message vocal', vConsent: 'Votre message vocal est envoyé à {org} avec votre réponse, puis transcrit en texte.', vConsentAny: 'Votre message vocal est envoyé avec votre réponse, puis transcrit en texte.',
    vWait: "Autorisez le micro pour commencer l'enregistrement.", vRec: "Enregistrement en cours. Choisissez Arrêter l'enregistrement quand vous avez fini.",
    vDone: 'Message vocal enregistré, durée {time}. Vous pouvez l’écouter, recommencer ou l’envoyer.', vMax: 'Enregistrement arrêté à la limite de 2 minutes.', vLeft: 'encore {time}',
    vAsk: 'Pas encore de micro. Touchez Enregistrer un message vocal pour l’autoriser, ou écrivez votre réponse.',
    vBlocked: 'Le micro est désactivé pour cette app. Autorisez-le dans les Réglages, puis touchez à nouveau Enregistrer un message vocal. Ou écrivez votre réponse.',
    vShort: 'C’était trop court. Réessayez.', vGone: 'Message vocal supprimé.', vNone: 'Micro indisponible : écrivez plutôt votre réponse.', vFinish: "Arrêtez d'abord l'enregistrement.",
    vSettings: 'Ouvrir les Réglages', privacy: 'Avis de confidentialité'
  },
  de: {
    next: 'Weiter', submit: 'Senden', close: 'Schließen', of: 'von', skip: 'Überspringen', type: 'Ihre Antwort', by: 'Bereitgestellt von', sent: 'Ihr Feedback ist unterwegs.',
    yes: 'Ja', no: 'Nein', name: 'Name', email: 'E-Mail', phone: 'Telefon', stars: 'Sterne',
    vRecord: 'Sprachnachricht aufnehmen', vStop: 'Aufnahme beenden', vPlay: 'Sprachnachricht abspielen', vPause: 'Pause', vDelete: 'Sprachnachricht löschen',
    vAgain: 'Neu aufnehmen', vNote: 'Sprachnachricht', vConsent: 'Ihre Sprachnachricht geht mit Ihrer Antwort an {org} und wird als Text abgeschrieben.', vConsentAny: 'Ihre Sprachnachricht wird mit Ihrer Antwort gesendet und als Text abgeschrieben.',
    vWait: 'Erlauben Sie das Mikrofon, um die Aufnahme zu starten.', vRec: 'Aufnahme läuft. Wählen Sie Aufnahme beenden, wenn Sie fertig sind.',
    vDone: 'Sprachnachricht aufgenommen, {time} lang. Sie können sie anhören, neu aufnehmen oder senden.', vMax: 'Aufnahme nach 2 Minuten beendet.', vLeft: 'noch {time}',
    vAsk: 'Noch kein Mikrofon. Tippen Sie auf Sprachnachricht aufnehmen, um es zu erlauben, oder schreiben Sie Ihre Antwort.',
    vBlocked: 'Das Mikrofon ist für diese App ausgeschaltet. Erlauben Sie es in den Einstellungen und tippen Sie dann erneut auf Sprachnachricht aufnehmen. Oder schreiben Sie Ihre Antwort.',
    vShort: 'Das war zu kurz. Bitte noch einmal.', vGone: 'Sprachnachricht gelöscht.', vNone: 'Mikrofon nicht verfügbar – bitte schreiben Sie Ihre Antwort.', vFinish: 'Beenden Sie zuerst die Aufnahme.',
    vSettings: 'Einstellungen öffnen', privacy: 'Datenschutzhinweis'
  },
  es: {
    next: 'Siguiente', submit: 'Enviar', close: 'Cerrar', of: 'de', skip: 'Omitir', type: 'Tu respuesta', by: 'Con la tecnología de', sent: 'Tu opinión está en camino.',
    yes: 'Sí', no: 'No', name: 'Nombre', email: 'Correo', phone: 'Teléfono', stars: 'estrellas',
    vRecord: 'Grabar una nota de voz', vStop: 'Detener la grabación', vPlay: 'Escuchar la nota de voz', vPause: 'Pausar', vDelete: 'Eliminar la nota de voz',
    vAgain: 'Grabar de nuevo', vNote: 'Nota de voz', vConsent: 'Tu nota de voz se envía a {org} con tu respuesta y se transcribe a texto.', vConsentAny: 'Tu nota de voz se envía con tu respuesta y se transcribe a texto.',
    vWait: 'Permite el micrófono para empezar a grabar.', vRec: 'Grabando. Elige Detener la grabación cuando termines.',
    vDone: 'Nota de voz grabada, dura {time}. Puedes escucharla, grabar de nuevo o enviarla.', vMax: 'Grabación detenida al llegar a 2 minutos.', vLeft: 'quedan {time}',
    vAsk: 'Aún sin micrófono. Toca Grabar una nota de voz para permitirlo, o escribe tu respuesta.',
    vBlocked: 'El micrófono está desactivado para esta app. Permítelo en Ajustes y toca de nuevo Grabar una nota de voz. O escribe tu respuesta.',
    vShort: 'Fue demasiado corta. Inténtalo de nuevo.', vGone: 'Nota de voz eliminada.', vNone: 'Micrófono no disponible: escribe tu respuesta.', vFinish: 'Detén la grabación primero.',
    vSettings: 'Abrir Ajustes', privacy: 'Aviso de privacidad'
  }
};

/** The strings for a survey: its locale's built-ins (English when unknown), then the survey's own overrides. */
export function stringsFor(locale: string | undefined, overrides?: Partial<Record<string, string>>): Strings {
  const lang = String(locale || 'en').slice(0, 2).toLowerCase() as keyof typeof STRINGS;
  const base = STRINGS[lang] || STRINGS.en;
  const out = {} as Strings;
  (Object.keys(STRINGS.en) as StringKey[]).forEach((k) => {
    const o = overrides && overrides[k];
    out[k] = (typeof o === 'string' && o) || base[k] || STRINGS.en[k];
  });
  // The line under a thank-you: nothing in a language we don't have, rather than English under it.
  if (!STRINGS[lang] && !(overrides && overrides.sent)) out.sent = '';
  return out;
}

/** Replaces {name} placeholders. */
export function fill(str: string, map: Record<string, string | number | undefined>): string {
  return String(str).replace(/\{(\w+)\}/g, (m, k: string) => (map[k] != null ? String(map[k]) : m));
}
