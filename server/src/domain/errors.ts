export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NO_OP'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'ADMIN_REQUIRED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_BANNED'
  | 'INVALID_CREDENTIALS'
  | 'USERNAME_TAKEN'
  | 'VERSION_CONFLICT'
  | 'NO_ACTIVE_SEASON'
  | 'SEASON_CLOSED'
  | 'COOLDOWN_ACTIVE'
  | 'BLOCKED_WORD'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'LAST_ADMIN'
  | 'SELF_TARGET'
  | 'INTERNAL'
  | 'BAD_REQUEST';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function validationError(message: string, field?: string): ApiError {
  return new ApiError(422, 'VALIDATION_ERROR', message, field ? { field } : undefined);
}

export function unauthorized(message = 'Authentication required'): ApiError {
  return new ApiError(401, 'UNAUTHENTICATED', message);
}

export function forbidden(message = 'You do not have permission to do that'): ApiError {
  return new ApiError(403, 'FORBIDDEN', message);
}

export function notFound(message = 'Not found'): ApiError {
  return new ApiError(404, 'NOT_FOUND', message);
}

export function rateLimited(retryAfterSeconds: number, message = 'Too many requests'): ApiError {
  return new ApiError(429, 'RATE_LIMITED', message, { retryAfterSeconds });
}
