export type MessageType =
  | 'CLAIM'
  | 'RELEASE'
  | 'DECISION'
  | 'FINDING'
  | 'OVERLAP'
  | 'NEEDS_HUMAN'
  | 'DONE'
  | 'NOTE';

export type Message = {
  id: number;
  ts: number;
  from: string;
  repo: string | null;
  thread: string;
  to: string | null;
  type: MessageType;
  body: string;
  paths: string[];
  links: string[];
};

export type ClaimKind = 'ticket' | 'path' | 'touch';

export type Claim = {
  id: number;
  repo: string;
  agent: string;
  kind: ClaimKind;
  pattern: string;
  createdAt: number;
  heartbeatAt: number;
  releasedAt: number | null;
};

export type ClaimResult =
  | { ok: true; claims: Claim[]; touchedByOthers: Claim[] }
  | { ok: false; conflicts: Claim[] };

export type Identity = {
  repo: string;
  worktreeRoot: string;
  agent: string | null;
};
