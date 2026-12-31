import assert from "node:assert/strict";
import test from "node:test";
import { formDefinitions, JOIN_CONSENT_VERSION } from "../src/constants/forms.ts";
import { toWorkspaceRequest } from "../src/utils/workspaceRequest.ts";
import type { FormSubmission } from "../src/types/cms.ts";

function submission(data: Record<string, unknown> = {}, formType: FormSubmission["formType"] = "join"): FormSubmission {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    formType,
    data: {
      firstName: " Fictive ",
      lastName: "Visiteuse",
      email: "fictive@example.test",
      phone: "0600000000",
      city: "Ville fictive",
      sponsorName: "Parrain fictif",
      participationReason: "Adhérer",
      motivation: "Motivation fictive",
      cv: "https://example.test/cv.pdf",
      consent: "on",
      consentVersion: JOIN_CONSENT_VERSION,
      ...data,
    },
    status: "reçu",
    notes: null,
    receivedAt: "2027-01-10T18:00:00+00:00",
    updatedAt: "2027-01-10T18:00:00+00:00",
  };
}

test("toWorkspaceRequest — seuls les champs annoncés partent (ni CV, ni ville, ni parrain)", () => {
  assert.deepEqual(toWorkspaceRequest(submission(), JOIN_CONSENT_VERSION), {
    submission_id: "00000000-0000-4000-8000-000000000001",
    first_name: "Fictive",
    last_name: "Visiteuse",
    email: "fictive@example.test",
    phone: "0600000000",
    participation_reason: "Adhérer",
    motivation: "Motivation fictive",
    consent_version: JOIN_CONSENT_VERSION,
    submitted_at: "2027-01-10T18:00:00+00:00",
  });
});

test("toWorkspaceRequest — rien ne part sans le consentement qui annonce la transmission", () => {
  for (const data of [{ consent: undefined }, { consentVersion: undefined }, { consentVersion: "2026-01" }]) {
    assert.equal(toWorkspaceRequest(submission(data), JOIN_CONSENT_VERSION), null);
  }
});

test("toWorkspaceRequest — autre formulaire ou nom manquant : rien ne part", () => {
  assert.equal(toWorkspaceRequest(submission({}, "contact"), JOIN_CONSENT_VERSION), null);
  assert.equal(toWorkspaceRequest(submission({ lastName: "  " }), JOIN_CONSENT_VERSION), null);
});

test("toWorkspaceRequest — champs facultatifs vides, textes ramenés aux limites de l'API", () => {
  const request = toWorkspaceRequest(
    submission({ phone: "", participationReason: undefined, motivation: "x".repeat(6000) }),
    JOIN_CONSENT_VERSION,
  );
  assert.equal(request?.phone, null);
  assert.equal(request?.participation_reason, null);
  assert.equal(request?.motivation?.length, 5000);
});

test("formulaire d'adhésion — le consentement annonce l'équipe Intégration et les 3 ans", () => {
  const hint = formDefinitions.join.find((field) => field.name === "consent")?.hint ?? "";
  assert.match(hint, /équipe Intégration/);
  assert.match(hint, /3 ans/);
});
