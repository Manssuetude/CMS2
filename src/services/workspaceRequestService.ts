import { JOIN_CONSENT_VERSION } from "@/constants/forms";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { formRepository } from "@/repositories/formRepository";
import type { FormSubmission } from "@/types/cms";
import { toWorkspaceRequest } from "@/utils/workspaceRequest";

// Transmission des demandes « Nous rejoindre » à l'Espace Bureau (EB-044). Le site garde
// toujours sa copie : un échec ici ne fait jamais échouer l'envoi du visiteur. Les logs ne
// contiennent que l'identifiant de la soumission, jamais les données de la personne.

const RESEND_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

type SendResult = "sent" | "skipped" | "rejected" | "unavailable";

async function sendToWorkspace(submission: FormSubmission): Promise<SendResult> {
  const request = toWorkspaceRequest(submission, JOIN_CONSENT_VERSION);
  if (!env.WORKSPACE_API_URL || !env.WORKSPACE_API_SECRET || !request) return "skipped";
  try {
    const response = await fetch(`${env.WORKSPACE_API_URL.replace(/\/+$/, "")}/api/v1/site/demandes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.WORKSPACE_API_SECRET}`, "Content-Type": "application/json" },
      body: JSON.stringify(request),
      cache: "no-store",
      // Une redirection signale une mauvaise adresse : ne pas y envoyer les données.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return "sent";
    logger.error("workspace.request_refused", { id: submission.id, status: response.status });
    return response.status === 422 ? "rejected" : "unavailable";
  } catch (error) {
    logger.error("workspace.request_failed", {
      id: submission.id,
      error: error instanceof Error ? error.name : "unknown",
    });
    return "unavailable";
  }
}

export const workspaceRequestService = {
  send: sendToWorkspace,

  /**
   * Cron quotidien : renvoie les demandes des 7 derniers jours. L'API ignore celles qu'elle a déjà
   * reçues, donc rien n'est à mémoriser ici. S'arrête dès que l'Espace Bureau ne répond pas ou
   * refuse l'accès : la suite partira le lendemain.
   */
  async resendRecent(): Promise<Record<SendResult, number>> {
    const counts: Record<SendResult, number> = { sent: 0, skipped: 0, rejected: 0, unavailable: 0 };
    if (!env.WORKSPACE_API_URL || !env.WORKSPACE_API_SECRET) return counts;
    const since = new Date(Date.now() - RESEND_DAYS * DAY_MS).toISOString();
    for (const submission of await formRepository.listSince("join", since)) {
      const result = await sendToWorkspace(submission);
      counts[result] += 1;
      if (result === "unavailable") break;
    }
    return counts;
  },
};
