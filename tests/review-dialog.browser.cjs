/* eslint-disable @typescript-eslint/no-require-imports -- Standalone local Chromium regression runner. */
// Uses the real component and compiled project CSS with synthetic data only.
// No credentials, real Gmail messages, Supabase writes or new dependencies.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const ts = require('typescript');
const webpack = require('next/dist/compiled/webpack/webpack').webpack;
const { compile } = require('@tailwindcss/node');
const { Scanner } = require('@tailwindcss/oxide');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { importReviewedBooking } = require('../lib/gmail-booking-review.ts');
const root = path.resolve(__dirname, '..');
const work = path.join(root, '.local', 'ui-check');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message) { for (let n = 0; n < 160; n++) { if (await check()) return; await pause(50); } throw new Error(message); }

async function main() {
  const browser = process.env.REVIEW_TEST_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file => fs.existsSync(file));
  if (!browser) throw new Error('Set REVIEW_TEST_BROWSER to an installed Chromium executable.');
  fs.mkdirSync(work, { recursive: true });
  const loader = path.join(work, 'loader.cjs');
  fs.writeFileSync(loader, `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;`);
  const stub = path.join(work, 'supabase.ts');
  fs.writeFileSync(stub, `export const supabase={auth:{getSession:async()=>({data:{session:{access_token:'synthetic-local-test'}}})}};`);
  const entry = path.join(work, 'entry.tsx');
  fs.writeFileSync(entry, `import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import Review from ${JSON.stringify(path.join(root, 'app/components/GmailBookingReview'))};
    import{buildParsingAssessment}from ${JSON.stringify(path.join(root, 'lib/gmail-booking-review'))};
    import{bookingImportStatus,importManifest}from ${JSON.stringify(path.join(root, 'lib/gmail-import-status'))};
    const classification={kind:'booking_confirmation',reason:'Synthetic test'};
    const source=[{airline:'Aegean Airlines',flightNumber:'A3601',departureAirport:'BCN',arrivalAirport:'SKG',departureTime:'2028-01-12T20:40',arrivalTime:null,arrivalLocalTime:'23:20',reservationNumber:null},{airline:'Aegean Airlines',flightNumber:'A3602',departureAirport:'SKG',arrivalAirport:'BCN',departureTime:'2028-01-19T16:40',arrivalTime:'2028-01-19T17:55',reservationNumber:null}];
    const assessment=buildParsingAssessment(source,classification);
    function App(){const[records,setRecords]=useState([]);return <main style={{width:260,margin:16}}><Review messageId="abcdef" assessment={assessment} importStatus={bookingImportStatus({id:'abcdef',threadId:'fedcba'},records,assessment)} trips={[{id:'trip',destination:'Synthetic trip',dates:'2028'}]} onComplete={ids=>setRecords(ids.map((id,i)=>({source_item_id:id,source_url:'https://mail.google.com/mail/u/0/#all/fedcba',notes:importManifest('abcdef',ids),start_at:'2028-01-12T19:40:00Z',departure_location:i?'SKG':'BCN',arrival_location:i?'BCN':'SKG'})))}/></main>};createRoot(document.getElementById('root')).render(<App/>);`);
  await new Promise((resolve, reject) => webpack({ mode: 'development', devtool: false, entry, output: { path: work, filename: 'bundle.js' }, resolve: { extensions: ['.tsx', '.ts', '.js'], alias: { [path.join(root, 'lib/supabase')]: stub } }, module: { rules: [{ test: /\.tsx?$/, use: loader }] } }, (error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()));
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const scanner = new Scanner({ sources: [{ base: root, pattern: 'app/**/*.tsx', negated: false }] });
  const styles = await compile(css, { base: path.join(root, 'app'), onDependency() {} });
  fs.writeFileSync(path.join(work, 'styles.css'), styles.build(scanner.scan()));
  let posts = 0;
  const saved = [];
  const server = http.createServer(async (request, response) => {
    if (request.url === '/api/gmail/review-import') {
      posts++;
      try {
        let body = ''; for await (const chunk of request) body += chunk;
        const input = JSON.parse(body);
        const result = await importReviewedBooking({ ownsTrip: async id => id === 'trip', existing: async keys => saved.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), insert: async rows => { saved.push(...rows); return null; }, forMessage: async () => saved }, { ...input, userId: 'synthetic-user', threadId: 'fedcba' }, { classification: { kind: 'booking_confirmation', reason: '' }, flights: [], cancelled: false });
        response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(result));
      } catch { response.statusCode = 400; response.end(JSON.stringify({ error: 'Synthetic import validation failed' })); }
      return;
    }
    const file = request.url === '/bundle.js' ? 'bundle.js' : request.url === '/styles.css' ? 'styles.css' : null;
    response.setHeader('Content-Type', file === 'bundle.js' ? 'application/javascript' : file ? 'text/css' : 'text/html');
    response.end(file ? fs.readFileSync(path.join(work, file)) : '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = path.join(work, `profile-${process.pid}`);
  const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let ws;
  try {
    await until(() => fs.existsSync(path.join(profile, 'DevToolsActivePort')), 'Chromium did not start');
    const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(8000) })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
    let counter = 0; const pending = new Map();
    ws.addEventListener('message', event => { const data = JSON.parse(event.data); const call = pending.get(data.id); if (call) { pending.delete(data.id); if (data.error) call.reject(new Error(data.error.message)); else call.resolve(data.result); } });
    const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 8000); pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } }); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async expression => { const result = await call('Runtime.evaluate', { expression: `(()=>eval(${JSON.stringify(expression)}))()`, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description?.split('\n')[0] ?? result.exceptionDetails.text); return result.result.value; };
    await call('Page.enable');
    await call('Page.bringToFront');
    await call('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const width of [1280, 375]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
      await until(async () => evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent==='Review & complete booking')`), 'Review button missing');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Review & complete booking').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Modal did not open');
      const layout = await evaluate(`(()=>{const d=document.querySelector('dialog'),r=d.getBoundingClientRect(),b=document.querySelector('.booking-review-body'),f=document.querySelector('footer').getBoundingClientRect(),e=[...document.querySelector('.review-endpoints').children].map(x=>x.getBoundingClientRect());return{width:r.width,height:r.height,x:r.x,footer:f.bottom<=innerHeight&&f.top>=0,scroll:b.scrollHeight>b.clientHeight,overflow:b.scrollWidth>b.clientWidth,aligned:Math.abs(e[0].top-e[1].top)<3,stacked:e[1].top>e[0].bottom,controls:[...d.querySelectorAll('input,select')].filter(x=>x.getClientRects().length).every(x=>{const c=x.getBoundingClientRect();return c.left>=r.left&&c.right<=r.right+1})}})()`);
      assert.ok(layout.width <= Math.min(width, 880) && layout.width >= Math.min(width, 800), 'Modal width');
      assert.ok(layout.footer && !layout.overflow && layout.controls, 'No overflow; footer and controls accessible');
      assert.ok(width === 375 ? layout.stacked && layout.scroll : layout.aligned, 'Responsive endpoint layout');
      fs.writeFileSync(path.join(work, `review-${width}.png`), Buffer.from((await call('Page.captureScreenshot')).data, 'base64'));
      await evaluate(`document.querySelector('header button').focus()`);
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8 });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8 });
      await pause(50);
      assert.ok(await evaluate(`document.querySelector('dialog').contains(document.activeElement)`), 'Focus stays in modal');
      await evaluate(`window.__warnings=0;window.confirm=()=>{window.__warnings++;return false};const x=document.querySelector('input[placeholder="A3601"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,'A3609');x.dispatchEvent(new Event('input',{bubbles:true}))`);
      await pause(60);
      await evaluate(`document.querySelector('footer button').click()`);
      assert.ok(await evaluate(`document.querySelector('dialog').open&&window.__warnings===1`), 'Unsaved changes warn and preserve edits');
      await evaluate(`window.confirm=()=>true;document.querySelector('footer button').click()`);
      await until(async () => evaluate(`!document.querySelector('dialog')`), 'Cancel did not close');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Review & complete booking').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Reopen failed');
      assert.equal(await evaluate(`document.querySelector('input[placeholder="A3601"]').value`), 'A3601');
      await evaluate(`const s=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'trip');s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await pause(30);
      await evaluate(`document.querySelector('input[type=checkbox]').click()`);
      await pause(30);
      await evaluate(`document.querySelector('button[type=submit]').click()`);
      await until(async () => evaluate(`!!document.querySelector('[role=alert]')`), 'Missing-field validation not displayed');
      assert.equal(posts, 0, 'Invalid itinerary never reaches import endpoint');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Add flight segment').click()`);
      await pause(30); assert.equal(await evaluate(`document.querySelectorAll('.review-endpoints').length`), 3);
      await evaluate(`[...document.querySelectorAll('button')].filter(x=>x.textContent==='Remove segment').at(-1).click()`);
      await pause(30); assert.equal(await evaluate(`document.querySelectorAll('.review-endpoints').length`), 2);
      if (width === 375) {
        await evaluate(`const x=document.querySelectorAll('input[type=date]')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,'2028-01-12');x.dispatchEvent(new Event('input',{bubbles:true}))`);
        await pause(60); await evaluate(`document.querySelector('input[type=checkbox]').click()`); await pause(30);
        await evaluate(`document.querySelector('button[type=submit]').click()`);
        await until(async () => evaluate(`!document.querySelector('dialog')&&document.body.textContent.includes('Already imported: 2')`), 'Successful import did not update persisted status');
        assert.equal(posts, 1); assert.equal(saved.length, 2);
        assert.equal(await evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent.includes('Review & complete'))`), false);
      } else {
        await evaluate(`window.confirm=()=>true;document.querySelector('footer button').click()`);
        await until(async () => evaluate(`!document.querySelector('dialog')`), 'Desktop cleanup did not close the modal');
      }
      console.log(`PASS ${width}px: modal geometry, no horizontal overflow, sticky footer, focus, dirty close, validation, add/remove${width === 375 ? ', import and persisted status' : ''}`);
    }
  } finally { ws?.close(); child.kill(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
