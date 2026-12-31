import type { FormSubmission } from "@/types/cms";

// Demande « Nous rejoindre » envoyée à l'Espace Bureau, où l'équipe Intégration y
// répond. Limites de longueur : celles de l'API, qui refuse un texte plus long.
export type WorkspaceRequest = {
  submission_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  participation_reason: string | null;
  motivation: string | null;
  consent_version: string;
  submitted_at: string;
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max).trim() : "";
}

/**
 * Seuls ces champs quittent le site : ni le CV, ni la ville, ni le parrain. Renvoie null si la
 * demande ne doit pas partir : autre formulaire, champ manquant, ou texte de consentement
 * accepté avant qu'il n'annonce la transmission.
 */
export function toWorkspaceRequest(submission: FormSubmission, consentVersion: string): WorkspaceRequest | null {
  const { data } = submission;
  if (submission.formType !== "join") return null;
  if (data.consent !== "on" || data.consentVersion !== consentVersion) return null;
  const request = {
    submission_id: submission.id,
    first_name: text(data.firstName, 100),
    last_name: text(data.lastName, 100),
    email: text(data.email, 254),
    phone: text(data.phone, 40) || null,
    participation_reason: text(data.participationReason, 200) || null,
    motivation: text(data.motivation, 5000) || null,
    consent_version: consentVersion,
    submitted_at: submission.receivedAt,
  };
  return request.first_name && request.last_name && request.email ? request : null;
}
