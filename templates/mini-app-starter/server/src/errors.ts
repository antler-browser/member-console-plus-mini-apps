/**
 * Errors an action (or a route) throws to answer with a specific status. Anything
 * else that is thrown becomes a 500 — see errorResponse() in index.ts.
 */

export class AppError extends Error {
  constructor(
    message: string,
    public status: 400 | 403 | 404 | 409,
  ) {
    super(message)
  }
}

/** Bad input (400). */
export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400)
  }
}

/** The caller may not do this (403). */
export class ForbiddenError extends AppError {
  constructor(message: string) {
    super(message, 403)
  }
}

/** Unknown resource (404). */
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 404)
  }
}
