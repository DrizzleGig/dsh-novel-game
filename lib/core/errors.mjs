/**
 * 统一错误码与错误载荷。
 * 所有 Host 工具都返回 { ok: true, ... } 或 { ok: false, code, message, detail }。
 */
export const ErrorCode = Object.freeze({
  NOT_FOUND: 'NOT_FOUND',
  INVALID_INPUT: 'INVALID_INPUT',
  UNSUPPORTED_ENGINE: 'UNSUPPORTED_ENGINE',
  ENCRYPTED: 'ENCRYPTED',
  PARTIAL: 'PARTIAL',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  BUSY: 'BUSY',
  CANCELED: 'CANCELED',
  IO_ERROR: 'IO_ERROR',
  PARSE_ERROR: 'PARSE_ERROR',
});

export class GameError extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'GameError';
    this.code = code;
    this.detail = detail;
  }
}

export function asErrorPayload(error) {
  if (error instanceof GameError) {
    return { ok: false, code: error.code, message: error.message, detail: error.detail };
  }
  return {
    ok: false,
    code: ErrorCode.IO_ERROR,
    message: error?.message ? String(error.message) : String(error),
    detail: null,
  };
}

/** 部分成功：不是失败，但要如实告诉调用方有哪些缺口。 */
export function partialPayload(data, notes = []) {
  return { ok: true, partial: true, ...data, notes };
}
