export type RuleCode =
  | 'PATH_OUTSIDE_VAULT'
  | 'BAD_NAME'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'DATED_IMMUTABLE'
  | 'RAW_IMMUTABLE'
  | 'MISSING_FRONTMATTER'
  | 'HISTORY_APPEND_ONLY'
  | 'TASK_REMOVED'
  | 'APPROVED_CONTEXT_APPEND_ONLY'
  | 'CONFIRMATION_REQUIRED'
  | 'LOG_SERVER_ONLY'
  | 'CREDENTIAL_DETECTED'
  | 'EDIT_NOT_UNIQUE'
  | 'SECTION_NOT_FOUND'
  | 'PROTECTED_FILE';

/** A write or read refused by a vault rule. The message is meant for the agent to act on. */
export class RuleViolation extends Error {
  readonly code: RuleCode;
  readonly hint?: string;

  constructor(code: RuleCode, message: string, hint?: string) {
    super(message);
    this.name = 'RuleViolation';
    this.code = code;
    this.hint = hint;
  }
}
