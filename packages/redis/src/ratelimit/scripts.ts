/**
 * One round trip, one atomic decision.
 *
 * `INCR` + `PEXPIRE` from the client is a race: two replicas can both see
 * `hits == 1` and both set the expiry, and a crash between the two leaves a
 * counter that never expires and a subject that is limited forever.
 *
 * The block marker is derived from the counter key (`<key>:b`) so both live in
 * one Cluster hash slot. If a subject key ever loses its hash tag, this script
 * is where the `CROSSSLOT` error will appear.
 */
export const HIT_SCRIPT = `
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  return {0, blockTtl, 1, blockTtl}
end

local windowMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])

local hits = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if hits == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], windowMs)
  ttl = windowMs
end

local blocked = 0
local blockRemaining = 0
if hits > limit then
  blocked = 1
  if blockMs > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', blockMs)
    blockRemaining = blockMs
  else
    blockRemaining = ttl
  end
end

return {hits, ttl, blocked, blockRemaining}
`;
