export type Lang = 'pt-BR' | 'en';

export type VaultRoles = {
  schema: string;
  index: string;
  log: string;
  inbox: string;
  tasks: string;
  approvedContext: string;
  raw: string;
  wiki: string;
  notes: string;
  drafts: string;
  trash: string;
};

/** Language-specific strings the server writes or recognizes; they live in the vault config. */
export type VaultLabels = {
  currentHeading: string;
  historyHeading: string;
  /** Contains `{date}`. */
  supersededMarker: string;
  /** Contains `{text}`. */
  confirmedBy: string;
  conflictSuffix: string;
  draftStatus: string;
  inboxRemoved: string;
};

export type VaultConfig = {
  version: 1;
  lang: Lang;
  roles: VaultRoles;
  requiredFrontmatter: string[];
  agentSectionHeading: string;
  labels: VaultLabels;
};
