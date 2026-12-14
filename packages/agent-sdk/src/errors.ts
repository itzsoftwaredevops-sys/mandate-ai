export function redactCredential(text: string): string {
  return text
    .replace(/\bmdt_ag_[a-zA-Z0-9_-]+\b/g, "[REDACTED_AGENT_CREDENTIAL]")
    .replace(/\bBearer\s+[a-zA-Z0-9._-]+\b/gi, "Bearer [REDACTED_TOKEN]");
}

export type MandateSdkErrorCode =
  | "AUTHENTICATION_FAILED"
  | "AUTHORIZATION_DENIED"
  | "VALIDATION_ERROR"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_EXPIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "SERVER_ERROR"
  | "UNEXPECTED_RESPONSE";

export class MandateSdkError extends Error {
  public readonly code: MandateSdkErrorCode;
  public readonly statusCode?: number;
  public readonly apiCode?: string;
  public readonly details?: unknown;

  constructor(
    code: MandateSdkErrorCode,
    message: string,
    options: { statusCode?: number; apiCode?: string; details?: unknown } = {}
  ) {
    super(redactCredential(message));
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = options.statusCode;
    this.apiCode = options.apiCode;
    this.details = options.details;
  }
}

export class MandateAuthError extends MandateSdkError {
  constructor(message: string, apiCode?: string) {
    super("AUTHENTICATION_FAILED", message, { statusCode: 401, apiCode });
  }
}

export class MandateAuthorizationError extends MandateSdkError {
  constructor(message: string, apiCode?: string) {
    super("AUTHORIZATION_DENIED", message, { statusCode: 403, apiCode });
  }
}

export class MandateValidationError extends MandateSdkError {
  constructor(message: string, statusCode = 400, apiCode?: string, details?: unknown) {
    super("VALIDATION_ERROR", message, { statusCode, apiCode, details });
  }
}

export class MandateApprovalExpiredError extends MandateSdkError {
  constructor(message: string, apiCode = "APPROVAL_EXPIRED") {
    super("APPROVAL_EXPIRED", message, { statusCode: 409, apiCode });
  }
}

export class MandateIdempotencyConflictError extends MandateSdkError {
  constructor(message: string, apiCode = "IDEMPOTENCY_PAYLOAD_MISMATCH") {
    super("IDEMPOTENCY_CONFLICT", message, { statusCode: 409, apiCode });
  }
}

export class MandateRateLimitError extends MandateSdkError {
  constructor(message: string, apiCode = "RATE_LIMITED") {
    super("RATE_LIMITED", message, { statusCode: 429, apiCode });
  }
}

export class MandateTimeoutError extends MandateSdkError {
  constructor(timeoutMs: number) {
    super("TIMEOUT", `MANDATE gateway request timed out after ${timeoutMs}ms`);
  }
}

export class MandateNetworkError extends MandateSdkError {
  constructor(message: string) {
    super("NETWORK_ERROR", message);
  }
}

export class MandateServerError extends MandateSdkError {
  constructor(message: string, statusCode = 500, apiCode?: string) {
    super("SERVER_ERROR", message, { statusCode, apiCode });
  }
}

export class MandateUnexpectedResponseError extends MandateSdkError {
  constructor(message: string, details?: unknown) {
    super("UNEXPECTED_RESPONSE", message, { details });
  }
}
