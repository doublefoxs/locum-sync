export const PROFESSIONS = [
  { code: "medical_officer", label: "Medical Officer (General)" },
  { code: "pediatrician", label: "Pediatrician" },
  { code: "cardiologist", label: "Cardiologist" },
  { code: "obgyn", label: "Obstetrician / Gynaecologist" },
  { code: "surgeon", label: "General Surgeon" },
  { code: "nurse", label: "Nurse / Midwife" },
  { code: "lab_scientist", label: "Medical Lab Scientist" },
  { code: "pharmacist", label: "Pharmacist" },
  { code: "pharmacy_technician", label: "Pharmacy Technician" },
  { code: "radiographer", label: "Radiographer" },
  { code: "other", label: "Other" },
] as const;

export function professionLabel(code: string | null | undefined): string {
  if (!code) return "Not set";
  return PROFESSIONS.find((item) => item.code === code)?.label ?? code;
}

export const NYSC_STATUSES = [
  { code: "not_started", label: "Yet to start NYSC" },
  { code: "in_progress", label: "Currently doing NYSC" },
  { code: "completed", label: "Completed NYSC" },
] as const;

export function nyscStatusLabel(code: string | null | undefined): string {
  if (!code) return "Not set";
  return NYSC_STATUSES.find((item) => item.code === code)?.label ?? code;
}
