import React, { useState } from "react";
import {
  Stethoscope,
  GraduationCap,
  Building2,
  BadgeCheck,
  Check,
  ChevronDown,
} from "lucide-react";

const tokens = {
  bg: "#FAFAF8",
  surface: "#FFFFFF",
  ink: "#14181B",
  muted: "#5B6570",
  border: "#E4E7E5",
  primary: "#0B6E4F",
  primaryDark: "#06422F",
  primaryTint: "#E7F2ED",
  amber: "#C4791F",
  amberTint: "#FBF0E1",
};

const Font = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
    * { font-family: 'Manrope', sans-serif; box-sizing: border-box; }
  `}</style>
);

function Field({ label, hint, children }) {
  return (
    <div className="mb-5">
      <label className="text-sm font-semibold block mb-1.5" style={{ color: tokens.ink }}>{label}</label>
      {children}
      {hint && <div className="text-xs mt-1" style={{ color: tokens.muted }}>{hint}</div>}
    </div>
  );
}

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: "10px",
  border: `1px solid ${tokens.border}`,
  fontSize: "14px",
  color: tokens.ink,
  background: tokens.surface,
};

function TextInput(props) {
  return <input {...props} style={inputStyle} />;
}

const PROFESSIONS = [
  { value: "medical_officer", label: "Medical Officer (General)", body: "MDCN" },
  { value: "pediatrician", label: "Pediatrician", body: "MDCN" },
  { value: "cardiologist", label: "Cardiologist", body: "MDCN" },
  { value: "obgyn", label: "Obstetrician / Gynaecologist", body: "MDCN" },
  { value: "surgeon", label: "General Surgeon", body: "MDCN" },
  { value: "nurse", label: "Nurse / Midwife", body: "NMCN" },
  { value: "lab_scientist", label: "Medical Lab Scientist", body: "MLSCN" },
  { value: "pharmacist", label: "Pharmacist", body: "PCN" },
  { value: "radiographer", label: "Radiographer", body: "RRBN" },
  { value: "other", label: "Other (specify)", body: "registration body" },
];

function Select({ value, onChange, options, placeholder }) {
  return (
    <div style={{ position: "relative" }}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ ...inputStyle, appearance: "none", cursor: "pointer" }}
      >
        <option value="" disabled>{placeholder}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      <ChevronDown size={16} color={tokens.muted} style={{ position: "absolute", right: 12, top: 12, pointerEvents: "none" }} />
    </div>
  );
}

function YesNo({ value, onChange, yesLabel = "Yes", noLabel = "No" }) {
  return (
    <div className="flex gap-2">
      {[[true, yesLabel], [false, noLabel]].map(([val, label]) => (
        <button
          key={label}
          type="button"
          onClick={() => onChange(val)}
          className="flex-1 rounded-xl py-2.5 text-sm font-semibold flex items-center justify-center gap-1.5"
          style={{
            background: value === val ? tokens.primaryTint : tokens.surface,
            color: value === val ? tokens.primary : tokens.muted,
            border: `1px solid ${value === val ? tokens.primary : tokens.border}`,
          }}
        >
          {value === val && <Check size={14} />}
          {label}
        </button>
      ))}
    </div>
  );
}

function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <div className="mb-8">
      <div className="flex items-center gap-2 mb-1">
        <Icon size={16} color={tokens.primary} />
        <div className="font-bold text-sm" style={{ color: tokens.ink }}>{title}</div>
      </div>
      {subtitle && <div className="text-xs mb-4" style={{ color: tokens.muted }}>{subtitle}</div>}
      {children}
    </div>
  );
}

export default function DoctorRegistration() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [profession, setProfession] = useState("");
  const [otherProfession, setOtherProfession] = useState("");
  const [gradYear, setGradYear] = useState("");
  const [school, setSchool] = useState("");
  const [housejobYear, setHousejobYear] = useState("");
  const [housejobPlace, setHousejobPlace] = useState("");
  const [didNysc, setDidNysc] = useState(null);
  const [nyscYear, setNyscYear] = useState("");
  const [nyscPlace, setNyscPlace] = useState("");
  const [currentlyWorking, setCurrentlyWorking] = useState(null);
  const [currentWorkplace, setCurrentWorkplace] = useState("");
  const [fullReg, setFullReg] = useState(null);
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseYear, setLicenseYear] = useState("");

  const selectedProfession = PROFESSIONS.find((p) => p.value === profession);
  const regBody = selectedProfession ? selectedProfession.body : "registration body";

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="max-w-lg mx-auto">
        <div className="text-center mb-8">
          <div
            className="w-11 h-11 rounded-2xl mx-auto mb-3 flex items-center justify-center"
            style={{ background: tokens.primary }}
          >
            <Stethoscope size={20} color="white" />
          </div>
          <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
          <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>
            Create your staff profile
          </div>
          <div className="text-sm mt-1" style={{ color: tokens.muted }}>
            This is what hospitals will see when deciding who gets access to their locum rosters.
          </div>
        </div>

        <div className="rounded-2xl p-6" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Section icon={Stethoscope} title="Basic details">
            <Field label="Full name">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Folasade Adeyemi" />
            </Field>
            <Field label="Email address">
              <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </Field>
            <Field label="Phone number">
              <TextInput type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="080X XXX XXXX" />
            </Field>
            <Field label="Profession" hint="This decides which hospital roster you'll be routed into.">
              <Select
                value={profession}
                onChange={setProfession}
                options={PROFESSIONS}
                placeholder="Select your profession"
              />
            </Field>
            {profession === "other" && (
              <Field label="Please specify">
                <TextInput value={otherProfession} onChange={(e) => setOtherProfession(e.target.value)} placeholder="e.g. Physiotherapist" />
              </Field>
            )}
          </Section>

          <Section icon={GraduationCap} title="Training background" subtitle="School, housejob/internship, and NYSC">
            <Field label="Where did you school?">
              <TextInput value={school} onChange={(e) => setSchool(e.target.value)} placeholder="e.g. University of Ibadan" />
            </Field>
            <Field label="Year of graduation">
              <TextInput value={gradYear} onChange={(e) => setGradYear(e.target.value)} placeholder="e.g. 2019" inputMode="numeric" />
            </Field>
            <Field label="Year you finished housejob/internship">
              <TextInput value={housejobYear} onChange={(e) => setHousejobYear(e.target.value)} placeholder="e.g. 2020" inputMode="numeric" />
            </Field>
            <Field label="Where you did housejob/internship">
              <TextInput value={housejobPlace} onChange={(e) => setHousejobPlace(e.target.value)} placeholder="e.g. LUTH, Lagos" />
            </Field>

            <Field label="Have you done your NYSC?">
              <YesNo value={didNysc} onChange={setDidNysc} />
            </Field>
            {didNysc === true && (
              <>
                <Field label="Year you finished NYSC">
                  <TextInput value={nyscYear} onChange={(e) => setNyscYear(e.target.value)} placeholder="e.g. 2021" inputMode="numeric" />
                </Field>
                <Field label="Where you served">
                  <TextInput value={nyscPlace} onChange={(e) => setNyscPlace(e.target.value)} placeholder="e.g. General Hospital, Minna" />
                </Field>
              </>
            )}
            {didNysc === false && (
              <div className="text-xs rounded-lg p-3" style={{ background: tokens.amberTint, color: tokens.amber }}>
                No problem — some hospitals restrict certain slots to fully-served doctors, so this may limit which shifts you're shown.
              </div>
            )}
          </Section>

          <Section icon={Building2} title="Current practice">
            <Field label="Are you currently working somewhere?">
              <YesNo value={currentlyWorking} onChange={setCurrentlyWorking} />
            </Field>
            {currentlyWorking === true && (
              <Field label="Where do you currently work?">
                <TextInput value={currentWorkplace} onChange={(e) => setCurrentWorkplace(e.target.value)} placeholder="e.g. Reddington Hospital" />
              </Field>
            )}
            {currentlyWorking === false && (
              <div className="text-xs rounded-lg p-3" style={{ background: tokens.primaryTint, color: tokens.primary }}>
                Noted — you'll be marked as available for day shifts as well as nights and weekends.
              </div>
            )}
          </Section>

          <Section icon={BadgeCheck} title="Registration & license">
            <Field label={`Do you have full registration with ${regBody}?`} hint="Provisional-only registration may not be eligible for slots requiring full registration.">
              <YesNo value={fullReg} onChange={setFullReg} />
            </Field>
            {fullReg === true && (
              <>
                <Field label="License number">
                  <TextInput value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder={`e.g. ${regBody}-88213`} />
                </Field>
                <Field label="License valid through" hint="Year your practising license is current until.">
                  <TextInput value={licenseYear} onChange={(e) => setLicenseYear(e.target.value)} placeholder="e.g. 2027" inputMode="numeric" />
                </Field>
              </>
            )}
          </Section>

          <button
            className="w-full rounded-xl py-3 font-semibold text-white flex items-center justify-center gap-2"
            style={{ background: tokens.primary }}
          >
            Create profile
          </button>
          <div className="text-xs text-center mt-3" style={{ color: tokens.muted }}>
            Hospitals only see your profile once you accept an invite or request to join them.
          </div>
        </div>
      </div>
    </div>
  );
}
