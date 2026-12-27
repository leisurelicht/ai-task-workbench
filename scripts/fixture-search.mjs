// Only #search tracks searchPending. Flow search replaces the list on apply,
// even when two different queries return the same rows.
export async function fillSearch(page,input,value){
 const flow=await input.getAttribute('id')==='flowSearch';
 const previous=flow?await page.evaluateHandle(()=>document.querySelector('#projectFlowList').firstElementChild):null;
 try{
  await input.fill(value);
  if(flow)await page.waitForFunction(old=>document.querySelector('#projectFlowList').firstElementChild!==old,previous);
  else await page.waitForFunction(()=>!searchPending);
 }finally{await previous?.dispose()}
}
