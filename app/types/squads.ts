// Shapes the pages use, filled from kronus-backend (see utils/backend.ts).

export interface IMultisig {
  /** The multisig account address (same as publicKey). */
  id: string;
  publicKey: string;
  createKey: string;
  /** Vault 0: the address the app's routes use. */
  firstVault: string;
  /** An off-chain label; `labelled` is false when this is only a placeholder. */
  name: string;
  description: string | null;
  threshold: number;
  /** Members, and those of them allowed to vote (the quorum's size). */
  memberCount: number;
  voterCount: number;
  /** Proposals still open (voting, or approved and not executed), as the backend last read them. */
  openProposals: number;
  creator: string;
  createdAt: string | null;
  updatedAt: string | null;
  labelled: boolean;
  /** The member key that signed the label. Labels are unverified notes, not chain data. */
  labelSetBy: string | null;
  /** Backend warning codes, e.g. "config-authority" (one key can change the multisig without a vote). */
  warnings: string[];
  autonomous: boolean;
  configAuthority: string;
  timeLock: number;
  /** The newest transaction index and the stale cut-off, as the backend last read them. */
  transactionIndex: number;
  staleTransactionIndex: number;
}

export interface IVault {
  multisigId: string;
  vaultIndex: number;
  publicKey: string;
  name: string;
  createdAt: string | null;
  labelled: boolean;
  labelSetBy: string | null;
}

/** A member as the members page shows it, read from the on-chain multisig account. */
export interface IMember {
  mask: number;
  public_key: string;
  roles: ("Proposer" | "Voter" | "Executor")[];
}

export interface IMultisigMember {
  multisigId: string;
  publicKey: string;
}
