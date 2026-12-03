const brand = "#2E3A8C";
const accent = "#F59E0B";
const accentInk = "#8A5200"; // readable accent text on light surfaces

export const tokens = {
  bg: "#F6F6FA",
  surface: "#FFFFFF",
  ink: "#171A2C",
  muted: "#47515B",
  border: "#E2E4EE",
  primary: brand,
  primaryDark: "#202960",
  primaryTint: "#ECEEFA",
  accent,
  accentInk,
  amber: accent, // alias used by the existing pill/button tones
  amberInk: accentInk,
  amberTint: "#FFF6E5",
  amberBorder: "#F2CE85",
  staffed: "#EEF0F6",
  staffedText: "#7C8499",
  selectRing: brand,
  danger: "#B23B32",
  dangerTint: "#FBE9E7",
  dangerBorder: "#F5C6C6",
  success: "#0F766E",
  successTint: "#E4F4EF",
  successBorder: "#A8D5D5",
  blue: "#4059B8",
  blueTint: "#EEF1FC",
  mine: "#0F766E", // distinct colour for the current user's shifts
  mineTint: "#E4F4EF",
};
