/**
 * Release and extend both compare the token first.
 *
 * A bare `DEL` releases whatever lease is there now, which after an expiry is
 * somebody else's — the classic way a lock "works" in tests and silently stops
 * excluding anything in production.
 */
export const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export const EXTEND_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
end
return 0
`;
