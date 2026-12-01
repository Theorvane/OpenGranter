/** Fixed boundary error: source records, protected values and driver causes never escape. */
export class ProtectedImportUnavailable extends Error {
  constructor() {
    super('Protected import unavailable');
    this.name = 'ProtectedImportUnavailable';
  }
}
