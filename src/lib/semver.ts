export type SemverBumpKind = "patch" | "minor" | "major";

export interface ParsedSemver {
  prefix: string;
  major: number;
  minor: number;
  patch: number;
}

const SEMVER_RE = /^(v?)(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;

export function parseSemver(tag: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(tag.trim());
  if (!match) return null;
  return {
    prefix: match[1] || "",
    major: Number.parseInt(match[2], 10),
    minor: Number.parseInt(match[3], 10),
    patch: Number.parseInt(match[4], 10),
  };
}

export function bumpSemver(tag: string, kind: SemverBumpKind): string {
  const parsed = parseSemver(tag);
  if (!parsed) {
    const prefix = tag.trim().startsWith("v") || tag.trim() === "" ? "v" : "";
    if (kind === "major") return `${prefix}1.0.0`;
    if (kind === "minor") return `${prefix}0.1.0`;
    return `${prefix}0.0.1`;
  }

  if (kind === "major") {
    return `${parsed.prefix}${parsed.major + 1}.0.0`;
  }
  if (kind === "minor") {
    return `${parsed.prefix}${parsed.major}.${parsed.minor + 1}.0`;
  }
  return `${parsed.prefix}${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
}

export function findLatestSemverTag(tags: string[]): string | null {
  let best: { raw: string; semver: ParsedSemver } | null = null;
  for (const raw of tags) {
    const semver = parseSemver(raw);
    if (!semver) continue;
    if (!best) {
      best = { raw, semver };
      continue;
    }
    const cmp =
      semver.major - best.semver.major ||
      semver.minor - best.semver.minor ||
      semver.patch - best.semver.patch;
    if (cmp > 0) {
      best = { raw, semver };
    }
  }
  return best?.raw ?? null;
}
