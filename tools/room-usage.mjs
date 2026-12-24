// Account-wide estimates for operators. No access to player or room data.
// https://developers.cloudflare.com/durable-objects/platform/pricing/
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const now = new Date();
const start = now.toISOString().slice(0,10) + 'T00:00:00Z';
const end = now.toISOString().slice(0,19) + 'Z';
if (!/^[0-9a-f]{32}$/.test(account) || !token) throw Error('Set CLOUDFLARE_ACCOUNT_ID and a read-only CLOUDFLARE_API_TOKEN.');
const query = `{viewer{accounts(filter:{accountTag:"${account}"}){
  durableObjectsInvocationsAdaptiveGroups(limit:1000,filter:{datetime_geq:"${start}",datetime_lt:"${end}"}){dimensions{namespaceId} sum{requests errors}}
  durableObjectsPeriodicGroups(limit:1000,filter:{datetime_geq:"${start}",datetime_lt:"${end}"}){dimensions{namespaceId} sum{duration rowsRead rowsWritten exceededCpuErrors exceededMemoryErrors fatalInternalErrors inboundWebsocketMsgCount}}
  durableObjectsSqlStorageGroups(limit:1000,filter:{datetime_geq:"${start}",datetime_lt:"${end}"}){dimensions{namespaceId} max{storedBytes}}
}}}`;
const reply = await fetch('https://api.cloudflare.com/client/v4/graphql', {
  method:'POST', headers:{ Authorization:'Bearer '+token, 'Content-Type':'application/json' },
  body:JSON.stringify({ query }),
});
if (!reply.ok) throw Error('Cloudflare analytics failed with HTTP '+reply.status);
const { data, errors } = await reply.json();
if (errors?.length) throw Error(errors[0].message);
const [stats] = data.viewer.accounts;
function sum(group, key, rollup = 'sum') {
  if (group.length >= 1000) throw Error('Incomplete metrics. Check Cloudflare dashboard.');
  if (!group.length) return null;
  return group.reduce((n,item) => n + item[rollup][key], 0);
}
const inv = stats.durableObjectsInvocationsAdaptiveGroups;
const periodic = stats.durableObjectsPeriodicGroups;
const bytes = sum(stats.durableObjectsSqlStorageGroups,'storedBytes','max');
const messages = sum(periodic,'inboundWebsocketMsgCount');
const requests = sum(inv,'requests');
const limits = [
  ['Requests including estimated WebSocket units', requests == null || messages == null ? null : requests+Math.ceil(messages/20), 100000],
  ['Duration (GB-seconds)',sum(periodic,'duration'),13000],
  ['Rows read',sum(periodic,'rowsRead'),5000000],
  ['Rows written',sum(periodic,'rowsWritten'),100000],
  ['Storage (sum of namespace peaks in bytes)',bytes,5000000000],
];
console.log('Durable Objects from',start,'to',end,'including other applications. Analytics can lag.');
console.table(limits.map(([measure,usage,limit])=>({
  measure, usage:usage ?? 'unavailable', limit, percent:usage == null ? null : (100*usage/limit).toFixed(2),
})));
const errorsSeen = sum(inv,'errors');
console.log('Invocation errors', errorsSeen ?? 'unavailable');
if (limits.some(([,usage,max]) => usage >= max * 0.8) || errorsSeen > 0) process.exitCode = 1;
else if (limits.some(([,usage]) => usage == null)) process.exitCode = 2;
