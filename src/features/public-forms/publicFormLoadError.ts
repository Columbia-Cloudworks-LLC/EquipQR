/** Only a missing form warrants replacing the code. Never display raw transport errors. */
export class PublicFormLoadError extends Error {
  constructor(status?: number) {
    super(status === 404
      ? 'This link is no longer available. Ask the shop for a new QR code.'
      : status === 429
        ? 'Too many attempts. Wait a few minutes before opening this form again.'
        : 'The form could not load. Check your connection and try again in a moment.');
  }
}

export function describeFormLoadFailure(error: unknown): string {
  return (error instanceof PublicFormLoadError ? error : new PublicFormLoadError()).message;
}
