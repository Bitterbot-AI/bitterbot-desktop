/** Local model transports serialize JSON themselves. A stream, object or
 * missing body in a fetch mock should fail at the request boundary. */
export function fetchTextBody(body: RequestInit["body"]): string {
  if (typeof body !== "string") throw new TypeError("Expected a serialized request body");
  return body;
}
