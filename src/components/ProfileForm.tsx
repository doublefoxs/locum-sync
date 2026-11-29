import {
  NYSC_STATUSES,
  PROFESSIONS,
  professionLabel,
} from "../lib/constants";
import { tokens } from "../lib/tokens";
import type { StaffProfile } from "../types";
import { Field, Select, TextInput, YesNo } from "./ui";

export type ProfileDraft = Partial<StaffProfile>;

export function toProfileBody(draft: ProfileDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const setText = (key: string, value: string | null | undefined) => {
    body[key] = value && value.trim() ? value.trim() : null;
  };
  const setNumber = (key: string, value: number | null | undefined) => {
    body[key] = Number.isFinite(value ?? NaN) ? value : null;
  };

  setText("full_name", draft.fullName ?? null);
  setText("phone", draft.phone ?? null);
  setText("profession_code", draft.professionCode ?? null);
  setText("profession_other", draft.professionOther ?? null);
  setText("school", draft.school ?? null);
  setNumber("graduation_year", draft.graduationYear ?? null);
  setNumber("training_finished_year", draft.trainingFinishedYear ?? null);
  setText("training_place", draft.trainingPlace ?? null);
  if (draft.nyscStatus) body.nysc_status = draft.nyscStatus;
  setNumber("nysc_year", draft.nyscYear ?? null);
  setText("nysc_place", draft.nyscPlace ?? null);
  body.currently_working = draft.currentlyWorking ?? null;
  setText("current_workplace", draft.currentWorkplace ?? null);
  body.has_full_registration = draft.hasFullRegistration ?? null;
  setText("license_number", draft.licenseNumber ?? null);
  setNumber("license_valid_through", draft.licenseValidThrough ?? null);
  setText("bank_name", draft.bankName ?? null);
  setText("account_number", draft.accountNumber ?? null);
  setText("account_name", draft.accountName ?? null);
  return body;
}

function yearProps() {
  return { type: "number" as const, min: 1950, max: 2100 };
}

export function ProfileForm({
  draft,
  onChange,
  allowedProfessions,
  includeBank = true,
  requireBank = false,
}: {
  draft: ProfileDraft;
  onChange: (patch: ProfileDraft) => void;
  allowedProfessions?: string[];
  includeBank?: boolean;
  requireBank?: boolean;
}) {

  const professions = allowedProfessions
    ? PROFESSIONS.filter((item) => allowedProfessions.includes(item.code))
    : PROFESSIONS;

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.primary }}>
          About you
        </h3>
        <Field label="Full name" required>
          <TextInput
            autoComplete="name"
            value={draft.fullName ?? ""}
            onChange={(event) => onChange({ fullName: event.target.value })}
            placeholder="Dr. Ada Okafor"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" required>
            <TextInput
              type="tel"
              autoComplete="tel"
              value={draft.phone ?? ""}
              onChange={(event) => onChange({ phone: event.target.value })}
              placeholder="08012345678"
            />
          </Field>
          <Field
            label="Profession"
            hint={allowedProfessions ? "This roster is open to this profession." : undefined}
            required
          >
            <Select
              value={draft.professionCode ?? ""}
              onChange={(event) => onChange({ professionCode: event.target.value || null })}
            >
              <option value="">Choose profession</option>
              {professions.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {professions.some((item) => item.code === "other") && draft.professionCode === "other" ? (
          <Field label="State your profession" required>
            <TextInput
              value={draft.professionOther ?? ""}
              onChange={(event) => onChange({ professionOther: event.target.value })}
              placeholder="e.g. Anaesthetist"
            />
          </Field>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.primary }}>
          Training
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="School">
            <TextInput
              value={draft.school ?? ""}
              onChange={(event) => onChange({ school: event.target.value })}
              placeholder="University of Ibadan"
            />
          </Field>
          <Field label="Graduation year">
            <TextInput
              {...yearProps()}
              value={draft.graduationYear ?? ""}
              onChange={(event) =>
                onChange({ graduationYear: event.target.value ? Number(event.target.value) : null })
              }
            />
          </Field>
          <Field label="Housejob / internship year">
            <TextInput
              {...yearProps()}
              value={draft.trainingFinishedYear ?? ""}
              onChange={(event) =>
                onChange({
                  trainingFinishedYear: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </Field>
          <Field label="Housejob / internship place">
            <TextInput
              value={draft.trainingPlace ?? ""}
              onChange={(event) => onChange({ trainingPlace: event.target.value })}
              placeholder="Teaching hospital"
            />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.primary }}>
          Service and registration
        </h3>
        <Field label="NYSC status" required>
          <Select
            value={draft.nyscStatus ?? ""}
            onChange={(event) =>
              onChange({
                nyscStatus: event.target.value
                  ? (event.target.value as ProfileDraft["nyscStatus"])
                  : undefined,
              })
            }
            required
          >
            <option value="">Choose NYSC status</option>
            {NYSC_STATUSES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        {draft.nyscStatus === "completed" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="NYSC year">
              <TextInput
                {...yearProps()}
                value={draft.nyscYear ?? ""}
                onChange={(event) =>
                  onChange({ nyscYear: event.target.value ? Number(event.target.value) : null })
                }
              />
            </Field>
            <Field label="NYSC place">
              <TextInput
                value={draft.nyscPlace ?? ""}
                onChange={(event) => onChange({ nyscPlace: event.target.value })}
              />
            </Field>
          </div>
        ) : null}
        <Field label="Currently practising?">
          <YesNo
            value={draft.currentlyWorking ?? null}
            onChange={(value) => onChange({ currentlyWorking: value })}
          />
        </Field>
        {draft.currentlyWorking ? (
          <Field label="Current workplace">
            <TextInput
              value={draft.currentWorkplace ?? ""}
              onChange={(event) => onChange({ currentWorkplace: event.target.value })}
            />
          </Field>
        ) : null}
        <Field label="Full professional registration?">
          <YesNo
            value={draft.hasFullRegistration ?? null}
            onChange={(value) => onChange({ hasFullRegistration: value })}
          />
        </Field>
        {draft.hasFullRegistration ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="License number">
              <TextInput
                value={draft.licenseNumber ?? ""}
                onChange={(event) => onChange({ licenseNumber: event.target.value })}
              />
            </Field>
            <Field label="License valid through (year)">
              <TextInput
                {...yearProps()}
                value={draft.licenseValidThrough ?? ""}
                onChange={(event) =>
                  onChange({
                    licenseValidThrough: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </Field>
          </div>
        ) : null}
      </section>

      {includeBank ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.primary }}>
            Payment details
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bank name" required={requireBank}>
              <TextInput
                required={requireBank}
                value={draft.bankName ?? ""}
                onChange={(event) => onChange({ bankName: event.target.value })}
                placeholder="Access Bank"
              />
            </Field>
            <Field label="Account number" required={requireBank}>
              <TextInput
                required={requireBank}
                inputMode="numeric"
                value={draft.accountNumber ?? ""}
                onChange={(event) => onChange({ accountNumber: event.target.value })}
                placeholder="0123456789"
              />
            </Field>
          </div>
          <Field label="Account name" required={requireBank}>
            <TextInput
              required={requireBank}
              value={draft.accountName ?? ""}
              onChange={(event) => onChange({ accountName: event.target.value })}
            />
          </Field>
          <p className="text-[11px]" style={{ color: tokens.muted }}>
            Only you and Super Admin can see these details. Roster admins cannot.
          </p>

        </section>
      ) : null}

      {draft.professionCode ? (
        <div className="text-xs" style={{ color: tokens.muted }}>
          Selected profession: <strong style={{ color: tokens.ink }}>{professionLabel(draft.professionCode)}</strong>
        </div>
      ) : null}
    </div>
  );
}

