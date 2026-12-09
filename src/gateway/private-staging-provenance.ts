/** Browser context only, never authentication. Combined/duplicate header values
 * cannot equal these single canonical values after Fetch header normalization.
 */
export function stagingMetadata(headers: Headers, site: string, mode: string, destination: string) {
  return (
    headers.get('sec-fetch-site') === site &&
    headers.get('sec-fetch-mode') === mode &&
    headers.get('sec-fetch-dest') === destination
  );
}
export function stagingOptionalOrigin(headers: Headers, origin: string) {
  return !headers.has('origin') || headers.get('origin') === origin;
}
export function stagingReadProvenance(headers: Headers, origin: string) {
  return (
    stagingMetadata(headers, 'same-origin', 'same-origin', 'empty') &&
    headers.get('x-og-staging-read') === '1' &&
    headers.get('accept') === 'application/json' &&
    !headers.has('sec-fetch-user') &&
    stagingOptionalOrigin(headers, origin)
  );
}
