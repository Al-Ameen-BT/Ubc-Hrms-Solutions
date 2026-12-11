'use strict';

/**
 * Errors raised by the intelligent import engine. `status` is the HTTP status
 * the router should return; `code` is the stable machine-readable code.
 */
class ImportError extends Error {
  constructor(message, status = 400, code = 'IMPORT_ERROR', details = null) {
    super(message);
    this.name = 'ImportError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = { ImportError };
