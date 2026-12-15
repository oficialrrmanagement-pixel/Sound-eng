// Keep refreshes for one owner's Google account single-flight within each worker invocation.
export function makeTokenLoader(load){
 const cache=new Map();
 return async function(service,user,account,options={}){
  const key=JSON.stringify([user,account]);let entry=cache.get(key);
  if(entry&&options.force){
   const current=await entry.promise;
   if(current!==options.previousToken)return current;
   // Another waiter may already have started the forced renewal.
   const latest=cache.get(key);if(latest!==entry)return latest.promise;
   entry=null;
  }
  if(!entry){
   const promise=Promise.resolve().then(()=>load(service,user,account,options));
   entry={promise};cache.set(key,entry);
   promise.catch(()=>{if(cache.get(key)===entry)cache.delete(key)});
  }
  return entry.promise;
 };
}
// Claim and finish small batches; the DB leases keep simultaneous invocations disjoint.
export async function runQueue({claim,process,clock=Date.now,maxBatches=5,startBudgetMs=40000}){
 const start=clock();let processed=0,failed=0,batches=0;
 while(batches<maxBatches&&(batches===0||clock()-start<startBudgetMs)){
  const links=await claim();if(!links.length)break;batches++;
  const outcomes=await Promise.allSettled(links.map(link=>process(link)));
  for(const out of outcomes){if(out.status==='fulfilled'&&out.value===true)processed++;else failed++}
 }
 return {processed,failed,batches};
}
