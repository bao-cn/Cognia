-- Creation and rotation share one commit point with device revocation.
-- The first refresh JTI is the stable index, never a bearer credential.
local index, info, access, refresh, previous = unpack(KEYS)
local uid, id, jti, nextRefresh, snapshot, accessMs, refreshMs, now, ip, agent, expected = unpack(ARGV)
if expected ~= '' then
    if redis.call('GET', previous) ~= expected then return 0 end
    redis.call('DEL', previous)
    local oldAccess = redis.call('HGET', info, 'access')
    if oldAccess then redis.call('DEL', 'auth:session:' .. oldAccess) end
else
    redis.call('HSET', info, 'login', now)
end
redis.call('SET', access, snapshot, 'PX', accessMs)
redis.call('SET', refresh, uid .. ':' .. id, 'PX', refreshMs)
redis.call('HSET', info, 'access', jti, 'refresh', nextRefresh, 'active', now, 'ip', ip, 'agent', agent)
redis.call('PEXPIRE', info, refreshMs)
redis.call('SADD', index, id)
if redis.call('PTTL', index) < tonumber(refreshMs) then redis.call('PEXPIRE', index, refreshMs) end
return 1
