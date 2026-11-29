import { z } from "zod";
import { one } from "./db.js";
import { HttpError } from "./http.js";
import type { Staff } from "./permissions.js";

export const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  profession_code: z.string().trim().max(60).nullable().optional(),
  profession_other: z.string().trim().max(120).nullable().optional(),
  school: z.string().trim().max(160).nullable().optional(),
  graduation_year: z.number().int().min(1950).max(2100).nullable().optional(),
  training_finished_year: z.number().int().min(1950).max(2100).nullable().optional(),
  training_place: z.string().trim().max(160).nullable().optional(),
  nysc_status: z.enum(["not_started", "in_progress", "completed"]).optional(),
  nysc_year: z.number().int().min(1950).max(2100).nullable().optional(),
  nysc_place: z.string().trim().max(160).nullable().optional(),
  currently_working: z.boolean().nullable().optional(),
  current_workplace: z.string().trim().max(160).nullable().optional(),
  has_full_registration: z.boolean().nullable().optional(),
  license_number: z.string().trim().max(80).nullable().optional(),
  license_valid_through: z.number().int().min(1950).max(2100).nullable().optional(),
  bank_name: z.string().trim().max(120).nullable().optional(),
  account_number: z.string().trim().max(40).nullable().optional(),
  account_name: z.string().trim().max(120).nullable().optional(),
});

export type ProfileInput = z.infer<typeof profileSchema>;

const TEXT_FIELDS = new Set([
  "full_name",
  "phone",
  "profession_code",
  "profession_other",
  "school",
  "training_place",
  "nysc_place",
  "current_workplace",
  "license_number",
  "bank_name",
  "account_number",
  "account_name",
]);

const NUMERIC_FIELDS = new Set([
  "graduation_year",
  "training_finished_year",
  "nysc_year",
  "license_valid_through",
]);

const ENUM_FIELDS = new Set(["nysc_status"]);

const BOOLEAN_FIELDS = new Set([
  "currently_working",
  "has_full_registration",
]);

export async function applyProfileUpdate(
  staffId: string,
  input: ProfileInput,
): Promise<Staff> {
  if (input.full_name !== undefined && input.full_name.length < 2) {
    throw new HttpError(400, "Full name is required.", "VALIDATION_ERROR");
  }
  if (input.profession_code !== undefined && !input.profession_code) {
    throw new HttpError(400, "Profession is required.", "VALIDATION_ERROR");
  }

  if (input.profession_code) {
    const profession = await one<{ code: string }>(
      "select code from professions where code = $1",
      [input.profession_code],
    );
    if (!profession) {
      throw new HttpError(400, "Choose a valid profession.", "VALIDATION_ERROR");
    }
    if (input.profession_code === "other" && !input.profession_other) {
      throw new HttpError(
        400,
        "Please specify your profession.",
        "VALIDATION_ERROR",
      );
    }
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  for (const [key, raw] of Object.entries(input)) {
    if (raw === undefined) continue;
    if (
      !TEXT_FIELDS.has(key) &&
      !NUMERIC_FIELDS.has(key) &&
      !ENUM_FIELDS.has(key) &&
      !BOOLEAN_FIELDS.has(key)
    ) {
      continue;
    }

    let value = raw;
    if (
      TEXT_FIELDS.has(key) &&
      typeof value === "string" &&
      value.trim() === ""
    ) {
      if (key === "full_name" || key === "profession_code") {
        throw new HttpError(
          400,
          `${key === "full_name" ? "Full name" : "Profession"} is required.`,
          "VALIDATION_ERROR",
        );
      }
      value = null;
    }

    params.push(value);
    sets.push(`${key} = $${params.length}`);
  }

  if (sets.length === 0) {
    const current = await one<Staff>("select * from staff where id = $1", [
      staffId,
    ]);
    if (!current) throw new HttpError(404, "Profile not found.", "NOT_FOUND");
    return current;
  }

  params.push(staffId);
  const updated = await one<Staff>(
    `update staff set ${sets.join(", ")}, updated_at = now()
     where id = $${params.length}
     returning *`,
    params,
  );
  if (!updated) throw new HttpError(404, "Profile not found.", "NOT_FOUND");
  return updated;
}

export function profileCompleteness(staff: Staff): {
  percent: number;
  missing: string[];
  bankComplete: boolean;
} {
  const missing: string[] = [];
  const check = (label: string, value: unknown) => {
    if (value === null || value === undefined || value === "") {
      missing.push(label);
    }
  };

  check("Phone", staff.phone);
  check("School", staff.school);
  check("Graduation year", staff.graduation_year);
  check("Housejob / internship year", staff.training_finished_year);
  check("Housejob / internship place", staff.training_place);
  check("NYSC status", staff.nysc_status);
  check("Current practice status", staff.currently_working);
  check("Full registration status", staff.has_full_registration);

  if (staff.nysc_status === "completed") {
    check("NYSC year", staff.nysc_year);
    check("NYSC place", staff.nysc_place);
  }
  if (staff.currently_working) {
    check("Current workplace", staff.current_workplace);
  }
  if (staff.has_full_registration) {
    check("License number", staff.license_number);
    check("License valid through", staff.license_valid_through);
  }

  const total =
    8 +
    (staff.nysc_status === "completed" ? 2 : 0) +
    (staff.currently_working ? 1 : 0) +
    (staff.has_full_registration ? 2 : 0);
  const filled = Math.max(0, total - missing.length);

  return {
    percent: Math.round((filled / total) * 100),
    missing,
    bankComplete: Boolean(
      staff.bank_name && staff.account_number && staff.account_name,
    ),
  };
}
