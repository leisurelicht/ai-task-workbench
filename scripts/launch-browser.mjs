// BROWSER=chrome (installed), chromium, webkit or firefox. Tests intercept all URLs.
import {createRequire} from 'node:module';
export async function launchBrowser(){
 const name=process.env.BROWSER||'chrome';
 if(!['chrome','chromium','webkit','firefox'].includes(name))throw Error('Unknown browser '+name);
 const pw=process.env.PLAYWRIGHT_CORE?await import(process.env.PLAYWRIGHT_CORE):createRequire(import.meta.url)('playwright-core');
 const engine=name==='chrome'?'chromium':name;
 const browser=await pw[engine].launch(engine==='chromium'?{
  channel:name==='chrome'?'chrome':undefined,
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
 }:{});
 console.log(name,engine,browser.version());
 return browser;
}
// Gecko supports touch and viewport sizing, but not Playwright mobile emulation.
export function viewportOptions(mobile){
 return process.env.BROWSER==='firefox'?{hasTouch:mobile}:{isMobile:mobile,hasTouch:mobile};
}
