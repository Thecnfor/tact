/** Single error vocabulary crossing the IPC bridge (`{ code, message }`). */

export type AppErrorCode =
  | 'E_DB'
  | 'E_IO'
  | 'E_SERDE'
  | 'E_NOT_FOUND'
  | 'E_INVALID'
  | 'E_CONFLICT'
  | 'E_SIDECAR'
  | 'E_PROTOCOL'
  | 'E_SECRET'
  | 'E_NETWORK'
  | 'E_CANCELLED'
  | 'E_INTERNAL';

export class AppError extends Error {
  readonly code: AppErrorCode;
  /** Underlying protocol code for `E_PROTOCOL` (E_TIMEOUT, E_BROWSER_GONE, ...). */
  readonly detailCode?: string;

  constructor(code: AppErrorCode, message: string, detailCode?: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.detailCode = detailCode;
  }

  /**
   * Legacy display form kept for wire parity: the desktop serialized this string
   as `message`, and command result payloads echo it verbatim.
   */
  display(): string {
    switch (this.code) {
      case 'E_DB':
        return `database error: ${this.message}`;
      case 'E_IO':
        return `io error: ${this.message}`;
      case 'E_SERDE':
        return `serialization error: ${this.message}`;
      case 'E_NOT_FOUND':
        return `not found: ${this.message}`;
      case 'E_INVALID':
        return `invalid input: ${this.message}`;
      case 'E_CONFLICT':
        return `conflict: ${this.message}`;
      case 'E_SIDECAR':
        return `sidecar error: ${this.message}`;
      case 'E_PROTOCOL':
        return `sidecar protocol error [${this.detailCode ?? 'E_PROTOCOL'}]: ${this.message}`;
      case 'E_SECRET':
        return `secret store error: ${this.message}`;
      case 'E_NETWORK':
        return `network error: ${this.message}`;
      case 'E_CANCELLED':
        return 'cancelled';
      case 'E_INTERNAL':
        return `internal error: ${this.message}`;
    }
  }

  /** Wire payload `{ code, message }` with the legacy display message. */
  toPayload(): { code: AppErrorCode; message: string } {
    return { code: this.code, message: this.display() };
  }

  static invalid(message: string): AppError {
    return new AppError('E_INVALID', message);
  }

  static notFound(message: string): AppError {
    return new AppError('E_NOT_FOUND', message);
  }

  static conflict(message: string): AppError {
    return new AppError('E_CONFLICT', message);
  }

  static internal(message: string): AppError {
    return new AppError('E_INTERNAL', message);
  }

  static cancelled(): AppError {
    return new AppError('E_CANCELLED', 'cancelled');
  }

  static protocol(detailCode: string, message: string): AppError {
    return new AppError('E_PROTOCOL', message, detailCode);
  }

  static from(err: unknown, fallbackCode: AppErrorCode = 'E_INTERNAL'): AppError {
    if (err instanceof AppError) return err;
    if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
      const code = String((err as { code: unknown }).code);
      const message = String((err as { message: unknown }).message);
      if (code.startsWith('E_')) return new AppError(code as AppErrorCode, message);
    }
    if (err instanceof Error) return new AppError(fallbackCode, err.message);
    return new AppError(fallbackCode, String(err));
  }
}

/** Error raised by a host-side RPC handler; serialized back to the sidecar. */
export class HostProtocolError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'HostProtocolError';
    this.code = code;
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function toErrorPayload(err: unknown): { code: string; message: string } {
  const app = AppError.from(err);
  return { code: app.code, message: app.display() };
}
