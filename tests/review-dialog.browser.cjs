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
const { importReviewedAccommodation } = require('../lib/accommodation-import.ts');
const { importReviewedItinerary } = require('../lib/itinerary-import.ts');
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
  fs.writeFileSync(stub, "const ignored=[];let createdCount=0;const trips=[{id:'trip',user_id:'synthetic-user',destination:'Synthetic trip',country:'Spain',date_label:'12-19 Jan 2028',status:'upcoming',details:'Museums and walks',transport_not_needed:false,accommodation_not_needed:false},{id:'later-trip',user_id:'synthetic-user',destination:'Verona',country:'Italy',date_label:'20-23 Aug 2028',status:'upcoming',details:'Summer plans',transport_not_needed:false,accommodation_not_needed:false},{id:'tentative-trip',user_id:'synthetic-user',destination:'Athens',country:'Greece',date_label:'Dates to be confirmed',status:'upcoming',details:'A future idea',transport_not_needed:false,accommodation_not_needed:false}];const events=[{id:'synthetic-museum',trip_id:'trip',user_id:'synthetic-user',title:'Museum visit',event_date:'2028-01-13',start_time:'10:00',end_time:null,location:'Example Museum',notes:'Human activity note',url:null,source_type:'manual'}];\nexport const supabase={auth:{getSession:async()=>({data:{session:{access_token:'synthetic-local-test',user:{id:'synthetic-user'}}}})},from(table){let operation='select',value;const filters={};let low=0,high=99999;async function run(single=false){let rows=table==='gmail_ignored_bookings'?ignored:table==='trips'?trips:table==='trip_events'?events:table==='bookings'?await(await fetch('/__synthetic-bookings')).json():[];if(operation==='upsert'){const old=rows.findIndex(x=>x.source_item_id===value.source_item_id);if(old>=0)rows.splice(old,1);rows.push(value)}if(operation==='insert'){value={id:'synthetic-created-'+(++createdCount),...value};rows.push(value)}if(operation==='update'){const current=rows.find(x=>Object.entries(filters).every(([key,v])=>x[key]===v));if(current)Object.assign(current,value);value=current}if(operation==='delete'){for(let n=rows.length-1;n>=0;n--)if(Object.entries(filters).every(([key,v])=>rows[n][key]===v))rows.splice(n,1)}rows=rows.filter(x=>Object.entries(filters).every(([key,v])=>x[key]===v));return {data:single?(value??rows[0]??null):rows.slice(low,high+1),error:null}}const q={select(){return q},order(){return q},range(a,b){low=a;high=b;return q},eq(key,v){filters[key]=v;return q},upsert(v){operation='upsert';value=v;return q},insert(v){operation='insert';value=v;return q},update(v){operation='update';value=v;return q},delete(){operation='delete';return q},single(){return run(true)},maybeSingle(){return run(true)},then(resolve,reject){return run().then(resolve,reject)}};return q}};");
  const routerStub = path.join(work, 'router.ts');
  fs.writeFileSync(routerStub, `const router={push(path){window.history.pushState({},'',path);window.dispatchEvent(new Event('popstate'))}};export const useRouter=()=>router;`);
  const entry = path.join(work, 'entry.tsx');
  fs.writeFileSync(entry, `import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';
    import Review from ${JSON.stringify(path.join(root, 'app/components/GmailBookingReview'))};
    import AccommodationReview from ${JSON.stringify(path.join(root, 'app/components/GmailAccommodationReview'))};
    import Search from ${JSON.stringify(path.join(root, 'app/components/GmailBookingSearch'))};
    import Home from ${JSON.stringify(path.join(root, 'app/components/TravelWorkspace'))};
    import AccommodationCard from ${JSON.stringify(path.join(root, 'app/components/AccommodationCard'))};
    import AccommodationEditor from ${JSON.stringify(path.join(root, 'app/components/AccommodationEditor'))};
    import {emptyAccommodation} from ${JSON.stringify(path.join(root, 'lib/accommodation'))};
    import {accommodationImportStatus} from ${JSON.stringify(path.join(root, 'lib/accommodation-import'))};
    import{buildParsingAssessment}from ${JSON.stringify(path.join(root, 'lib/gmail-booking-review'))};
    import{bookingImportStatus,importManifest}from ${JSON.stringify(path.join(root, 'lib/gmail-import-status'))};
    const classification={kind:'booking_confirmation',reason:'Synthetic test'};
    const source=[{airline:'Aegean Airlines',flightNumber:'A3601',departureAirport:'BCN',arrivalAirport:'SKG',departureTime:'2028-01-12T20:40',arrivalTime:null,arrivalLocalTime:'23:20',reservationNumber:null},{airline:'Aegean Airlines',flightNumber:'A3602',departureAirport:'SKG',arrivalAirport:'BCN',departureTime:'2028-01-19T16:40',arrivalTime:'2028-01-19T17:55',reservationNumber:null}];
    const assessment=buildParsingAssessment(source,classification);
    function PlannerApp(){const[current,setCurrent]=useState(location.pathname);useEffect(()=>{const update=()=>setCurrent(location.pathname);window.addEventListener('popstate',update);return()=>window.removeEventListener('popstate',update)},[]);return <Home initialTripId={current.startsWith('/trips/')?decodeURIComponent(current.split('/')[2]):undefined}/>;}
    function HotelApp(){const[records,setRecords]=useState([]);return <main style={{width:260,margin:16}}><AccommodationReview messageId="abcdef" initial={{...emptyAccommodation(),propertyName:'Synthetic Hotel',city:'Madrid',checkInDate:'2028-03-25',totalPrice:'300.00',currency:'EUR'}} imported={accommodationImportStatus({id:'abcdef'},records).length>0} trips={[{id:'trip',destination:'Synthetic trip',dates:'2028'}]} onComplete={ids=>setRecords(ids.map(id=>({booking_type:'hotel',source_item_id:id,source_url:'https://mail.google.com/mail/u/0/#all/fedcba',notes:importManifest('abcdef',ids)})))}/></main>}
    const storedHotel={title:'Synthetic Hotel',provider:'Direct hotel',confirmation_number:null,status:'confirmed',location:'Example Street 1',price:300,currency:'EUR',source_url:'https://mail.google.com/mail/u/0/#all/fedcba',start_at:null,end_at:null,notes:'',accommodation_details:{city:'Madrid',address:'Example Street 1',checkInDate:'2028-03-25',checkOutDate:'2028-03-28',checkInTime:'',checkOutTime:'',cancellationTerms:'Free cancellation',freeCancellationDeadline:'2028-03-23T18:00'}};
    function CardApp(){const[hotel,setHotel]=useState(storedHotel),[editing,setEditing]=useState(false);return <main style={{width:260,margin:16}}>{hotel&&<AccommodationCard booking={hotel} onEdit={()=>setEditing(true)} onDelete={()=>setHotel(null)}/>}<p>{hotel?'':'Booking deleted'}</p>{editing&&<AccommodationEditor id="synthetic-id" status={hotel.status} initial={{...emptyAccommodation(),...hotel.accommodation_details,propertyName:hotel.title,provider:hotel.provider,totalPrice:String(hotel.price),currency:hotel.currency}} onClose={()=>setEditing(false)} onSaved={row=>setHotel(row)}/>}</main>}
    function App(){const[records,setRecords]=useState([]);return <main style={{width:260,margin:16}}><Review messageId="abcdef" assessment={assessment} importStatus={bookingImportStatus({id:'abcdef',threadId:'fedcba'},records,assessment)} trips={[{id:'trip',destination:'Synthetic trip',dates:'2028'}]} onComplete={ids=>setRecords(ids.map((id,i)=>({source_item_id:id,source_url:'https://mail.google.com/mail/u/0/#all/fedcba',notes:importManifest('abcdef',ids),start_at:'2028-01-12T19:40:00Z',departure_location:i?'SKG':'BCN',arrival_location:i?'BCN':'SKG'})))}/></main>};createRoot(document.getElementById('root')).render(location.search.includes('workspace')||location.pathname.startsWith('/trips/')?<PlannerApp/>:location.search.includes('discovery')?<main style={{width:300,margin:16}}><Search trips={[{id:'trip',destination:'Synthetic trip',dates:'2028'}]}/></main>:location.search.includes('card')?<CardApp/>:location.search.includes('accommodation')?<HotelApp/>:<App/>);`);
  await new Promise((resolve, reject) => webpack({ mode: 'development', devtool: false, entry, output: { path: work, filename: 'bundle.js' }, resolve: { extensions: ['.tsx', '.ts', '.js'], alias: { [path.join(root, 'lib/supabase')]: stub, 'next/navigation': routerStub } }, module: { rules: [{ test: /\.tsx?$/, use: loader }] } }, (error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()));
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const scanner = new Scanner({ sources: [{ base: root, pattern: 'app/**/*.tsx', negated: false }] });
  const styles = await compile(css, { base: path.join(root, 'app'), onDependency() {} });
  fs.writeFileSync(path.join(work, 'styles.css'), styles.build(scanner.scan()));
  let posts = 0;
  const saved = [];
  const hotelSaved = [];
  const genericSaved = [];
  const targetedRequests = [];
  const reviewedRequests = [];
  const server = http.createServer(async (request, response) => {
    if (request.url === '/__synthetic-bookings') { response.setHeader('Content-Type','application/json'); response.end(JSON.stringify([...saved,...hotelSaved,...genericSaved].map((row,index)=>({id:'synthetic-booking-'+index,user_id:'synthetic-user',trip_id:'trip',...row})))); return; }
    if (request.url.startsWith('/api/gmail/messages')) {
      if (request.method === 'POST') {
        let body='';for await(const chunk of request)body+=chunk;const query=JSON.parse(body);targetedRequests.push(query);
        const genericQuery=query.q.match(/^(Activity|Train|Manual activity|Manual transport) test (1280|375|390)$/i);
        if(genericQuery){
          const activity=/activity/i.test(genericQuery[1]),manual=/^Manual/.test(genericQuery[1]),width=genericQuery[2];
          const id=(manual?'e':'d')+(activity?'a':'b')+width;
          const text=manual?'No reliable itinerary fields.':fs.readFileSync(path.join(root,'tests/fixtures/'+(activity?'activity':'ground')+'-synthetic.txt'),'utf8').replace(/SYNTHETIC-(EVENT|RAIL)/g,'SYNTHETIC-$1-'+width);
          const assistance=require('../lib/gmail-message-assistance.ts').gmailMessageAssistance({mimeType:'text/plain',body:{data:Buffer.from(text).toString('base64url')}},{from:'synthetic@example.invalid',subject:manual?'Your documents':'Your booking confirmation'});
          response.setHeader('Content-Type','application/json');response.end(JSON.stringify({nextPageToken:null,messages:[{id,threadId:'fedcba',subject:(activity?'Activity':'Train')+' example '+width,from:'synthetic@example.invalid',date:'2028-01-01',snippet:'Synthetic booking preview',...assistance,parsingAssessment:assistance.parsingAssessment,itineraryDrafts:assistance.itineraryDrafts,accommodationBookings:[]}]}));return;
        }
        if(query.q==='Aegean'){
          const flights=[{airline:'Aegean Airlines',flightNumber:'A3555',departureAirport:'BCN',arrivalAirport:'ATH',departureTime:'2028-06-12T12:00',arrivalTime:'2028-06-12T16:00',reservationNumber:null}];
          const classification={kind:'booking_confirmation',reason:'Synthetic confirmation'};
          const assessment=require('../lib/gmail-booking-review.ts').buildParsingAssessment(flights,classification);
          response.setHeader('Content-Type','application/json');response.end(JSON.stringify({nextPageToken:null,messages:[{id:'aeee',threadId:'beee',subject:'Synthetic Aegean confirmation',from:'airline@example.invalid',date:'2028-01-01',snippet:'Synthetic flight itinerary',classification,detectedKind:'flight',flightBookings:flights,parsingAssessment:assessment,accommodationBookings:[]}]}));return;
        }
        const unknown={id:query.q.includes('390')?'abc390':query.q.includes('mobile')?'abc17':'abc7',threadId:query.q.includes('390')?'def390':query.q.includes('mobile')?'def17':'def7',subject:'Synthetic unknown email',from:'frontdesk@example.invalid',date:'2028-01-01T12:00:00Z',snippet:'Synthetic preview without recognized fields.',classification:{kind:'other',reason:'Unknown layout'},detectedKind:null,parsingAssessment:{classification:{kind:'other',reason:'Unknown layout'},blocked:true,segments:[]},accommodationBookings:[]};
        response.setHeader('Content-Type','application/json');response.end(JSON.stringify({nextPageToken:query.pageToken?null:'synthetic-page2',messages:query.pageToken?[{...unknown,id:'abc10',threadId:'def10',subject:'Older HRS matching email'}]:[unknown,{...unknown,id:'abc8',threadId:'def8',subject:'Matching car rental promotion',classification:{kind:'promotion',reason:'Car rental advertisement'}},{...unknown,id:'abc9',threadId:'def9',subject:'Matching cancellation',classification:{kind:'cancellation',reason:'Cancellation notice'}}]}));return;
      }
      const base = { from: 'example.invalid', date: '', threadId: 'fedcba', classification: { kind: 'booking_confirmation', reason: 'Synthetic test' }, flightBookings: [] };
      const hotel = { propertyName: 'Synthetic Hotel', city: 'Madrid', checkInDate: '2028-03-25', checkOutDate: '2028-03-28', checkInTime: '', checkOutTime: '', address: '', confirmationNumber: '', provider: '', totalPrice: '', currency: '', cancellationTerms: '', freeCancellationDeadline: '', notes: '' };
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ nextPageToken: null, messages: [
        { ...base, id: 'abc1', subject: 'Synthetic hotel confirmation', bookingKind: 'accommodation', accommodationBookings: [hotel] },
        { ...base, id: 'abc2', subject: 'Partial hotel confirmation', bookingKind: 'accommodation', accommodationBookings: [{ ...hotel, propertyName: 'Partial Hotel', checkOutDate: '' }] },
        { ...base, id: 'abc3', subject: 'Synthetic marketing', bookingKind: 'accommodation', classification: { kind: 'promotion', reason: 'Synthetic promotion' } },
        { ...base, id: 'abc4', subject: 'Synthetic flight', bookingKind: 'flight', flightBookings: [{ airline: 'Ryanair', flightNumber: 'FR100', departureAirport: 'BCN', arrivalAirport: 'ATH', departureTime: '2028-03-25T12:00', arrivalTime: '2028-03-25T16:00', reservationNumber: null }] },
      ] })); return;
    }
    if(request.url==='/api/bookings/details'){
      let body='';for await(const chunk of request)body+=chunk;const input=JSON.parse(body),all=[...saved,...hotelSaved,...genericSaved],index=Number(input.id.replace('synthetic-booking-','')),row=all[index];
      const model=require('../lib/itinerary-booking.ts'),validation=model.validateItineraryBooking(input.details,input.kind);
      response.setHeader('Content-Type','application/json');if(!row||validation.errors.length){response.statusCode=400;response.end(JSON.stringify({error:'Invalid synthetic booking'}));return;}
      Object.assign(row,model.itineraryBookingFields(validation.value),{notes:model.writeItineraryBooking(row.notes,validation.value),status:input.status});response.end(JSON.stringify({booking:{...row,id:input.id}}));return;
    }
    if (request.url === '/api/bookings/accommodation') {
      let body = ''; for await (const chunk of request) body += chunk;
      const { accommodation, status } = JSON.parse(body);
      const { validateAccommodation, accommodationDetails } = require('../lib/accommodation.ts');
      const { errors } = validateAccommodation(accommodation);
      response.setHeader('Content-Type', 'application/json');
      if (errors.length) { response.statusCode = 400; response.end(JSON.stringify({ error: errors.join(' ') })); return; }
      response.end(JSON.stringify({ booking: { id:'synthetic-hotel-created',user_id:'synthetic-user',trip_id:'trip',booking_type:'hotel',source_type:'manual',source_item_id:null,notes:accommodation.notes||null,title: accommodation.propertyName, provider: accommodation.provider, status, location: accommodation.address, price: accommodation.totalPrice ? Number(accommodation.totalPrice) : null, currency: accommodation.currency, source_url: 'https://mail.google.com/mail/u/0/#all/fedcba', start_at: null, end_at: null, accommodation_details: accommodationDetails(accommodation) } })); return;
    }
    if (request.url === '/api/gmail/review-import') {
      posts++;
      try {
        let body = ''; for await (const chunk of request) body += chunk;
        const input = JSON.parse(body);
        reviewedRequests.push(input);
        const generic = ['activity','ground'].includes(input.bookingType);
        const storage = generic ? genericSaved : input.bookingType === 'accommodation' ? hotelSaved : saved;
        const importer = generic ? importReviewedItinerary : input.bookingType === 'accommodation' ? importReviewedAccommodation : importReviewedBooking;
        const result = await importer({ ownsTrip: async id => id === 'trip', existing: async keys => storage.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), insert: async rows => { storage.push(...rows); return null; }, forMessage: async () => storage }, { ...input, kind: input.bookingType, userId: 'synthetic-user', threadId: 'fedcba' }, { classification: { kind: input.selectedEmail ? 'other' : 'booking_confirmation', reason: '' }, flights: [], cancelled: false, selectedEmail: input.selectedEmail === true });
        response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(result));
      } catch { response.statusCode = 400; response.end(JSON.stringify({ error: 'Synthetic import validation failed' })); }
      return;
    }
    const file = request.url === '/bundle.js' ? 'bundle.js' : request.url === '/styles.css' ? 'styles.css' : null;
    response.setHeader('Content-Type', file === 'bundle.js' ? 'application/javascript' : file ? 'text/css' : 'text/html');
    response.end(file ? fs.readFileSync(path.join(work, file)) : '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = path.join(work, `profile-${process.pid}-${Date.now()}`);
  const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let ws;
  try {
    let port;
    await until(() => { try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; return /^\d+$/.test(port); } catch { return false; } }, 'Chromium did not start');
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
      await call('Emulation.setTimezoneOverride', { timezoneId: width === 375 ? 'Pacific/Auckland' : 'America/Los_Angeles' });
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
    for (const width of [1280, 375]) {
      await call('Emulation.setTimezoneOverride', { timezoneId: width === 375 ? 'Pacific/Auckland' : 'America/Los_Angeles' });
      await call('Emulation.setDeviceMetricsOverride', { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?accommodation` });
      await until(async () => evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent==='Review & complete accommodation')`), 'Accommodation review missing');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Review & complete accommodation').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Accommodation dialog did not open');
      const layout = await evaluate(`(()=>{const d=document.querySelector('dialog'),r=d.getBoundingClientRect(),b=d.querySelector('.booking-review-body'),f=d.querySelector('footer').getBoundingClientRect(),e=[...d.querySelector('.review-endpoints').children].map(x=>x.getBoundingClientRect());return{width:r.width,overflow:b.scrollWidth>b.clientWidth,footer:f.bottom<=innerHeight&&f.top>=0,aligned:Math.abs(e[0].top-e[1].top)<3,stacked:e[1].top>=e[0].bottom,controls:[...d.querySelectorAll('input,select,textarea')].filter(x=>x.getClientRects().length).every(x=>{const c=x.getBoundingClientRect();return c.left>=r.left&&c.right<=r.right+1})}})()`);
      assert.ok(layout.width <= Math.min(width, 880) && layout.width >= Math.min(width, 800), 'Accommodation dialog width');
      assert.ok(!layout.overflow && layout.footer && layout.controls, 'Accommodation controls and footer fit');
      assert.ok(width === 375 ? layout.stacked : layout.aligned, 'Accommodation responsive fields');
      assert.equal(await evaluate(`document.querySelector('input[type=date]').value`), '2028-03-25', 'Calendar prefill preserved');
      await evaluate(`const s=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'trip');s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await pause(30); await evaluate(`document.querySelector('input[type=checkbox]').click()`); await pause(30);
      const before = posts;
      await evaluate(`document.querySelector('button[type=submit]').click()`);
      await until(async () => evaluate(`!!document.querySelector('[role=alert]')`), 'Missing checkout did not validate');
      assert.equal(posts, before, 'Incomplete accommodation never reaches import');
      await evaluate(`const x=document.querySelectorAll('input[type=date]')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,'2028-03-28');x.dispatchEvent(new Event('input',{bubbles:true}));window.__warnings=0;window.confirm=()=>{window.__warnings++;return false}`);
      await pause(50); await evaluate(`document.querySelector('footer button').click()`);
      assert.ok(await evaluate(`document.querySelector('dialog').open&&window.__warnings===1`), 'Accommodation unsaved changes warning');
      fs.writeFileSync(path.join(work, `accommodation-${width}.png`), Buffer.from((await call('Page.captureScreenshot')).data, 'base64'));
      await evaluate(`document.querySelector('input[type=checkbox]').click()`); await pause(30);
      await evaluate(`document.querySelector('button[type=submit]').click()`);
      await until(async () => evaluate(`!document.querySelector('dialog')&&document.body.textContent.includes('Already imported')`), 'Accommodation import status not persisted');
      assert.equal(hotelSaved.length, 1, 'Repeat confirmation remains deduplicated');
      assert.equal(hotelSaved[0].start_at, null); assert.equal(hotelSaved[0].accommodation_details.checkInDate, '2028-03-25');
      assert.equal(await evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent.includes('Review & complete'))`), false);
      console.log(`PASS accommodation ${width}px: responsive fields, footer, calendar prefill, validation, unsaved warning, manual import, persisted status, duplicate prevention`);
    }
    for (const width of [1280, 375]) {
      await call('Emulation.setTimezoneOverride', { timezoneId: width === 375 ? 'Pacific/Auckland' : 'America/Los_Angeles' });
      await call('Emulation.setDeviceMetricsOverride', { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?discovery` });
      await until(async () => evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent==='Find bookings')`), 'Unified discovery missing');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Find bookings').click()`);
      await until(async () => evaluate(`document.body.textContent.includes('Synthetic Hotel')`), 'Accommodation discovery did not load');
      assert.ok(await evaluate(`document.body.textContent.includes('FR100')`), 'All filter includes flights');
      await evaluate(`const s=document.querySelector('select[aria-label="Booking type filter"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'accommodation');s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await pause(50); assert.ok(await evaluate(`document.body.textContent.includes('Synthetic Hotel')&&!document.body.textContent.includes('FR100')`), 'Accommodation filter excludes flights');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Ignore').click()`);
      await until(async () => evaluate(`!document.body.textContent.includes('Synthetic Hotel')`), 'Hotel ignore did not remove card');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Find bookings').click()`);
      await until(async () => evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent==='View ignored (1)')`), 'Ignore was not reloaded from persistence');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='View ignored (1)').click()`);
      await until(async () => evaluate(`document.body.textContent.includes('Synthetic Hotel')`), 'Ignored hotel not visible');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Restore').click()`);
      await until(async () => evaluate(`![...document.querySelectorAll('button')].some(x=>x.textContent==='Restore')`), 'Restore did not persist');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Show upcoming').click()`);
      await until(async () => evaluate(`document.body.textContent.includes('Synthetic Hotel')`), 'Restored hotel not offered');
      assert.ok(await evaluate(`document.body.textContent.includes('Partial Hotel')&&document.body.textContent.includes('Other messages and diagnostics (1)')`), 'Partial confirmations and excluded promotions remain accessible');
      assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`), 'Discovery has no mobile horizontal overflow');
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?card` });
      await until(async () => evaluate(`document.body.textContent.includes('3 nights')`), 'Accommodation card details missing');
      assert.ok(await evaluate(`document.body.textContent.includes('2028-03-25')&&document.body.textContent.includes('2028-03-23 18:00')&&document.body.textContent.includes('Total: 300 EUR')`), 'Card dates, total and cancellation deadline');
      assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`), 'Accommodation card fits mobile');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Edit').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Edit accommodation missing');
      await evaluate(`const s=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'cancelled');s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await pause(40); await evaluate(`document.querySelector('button[type=submit]').click()`);
      await until(async () => evaluate(`!document.querySelector('dialog')&&document.body.textContent.includes('cancelled')`), 'Accommodation edit did not save status');
      assert.ok(await evaluate(`document.body.textContent.includes('2028-03-25')&&document.body.textContent.includes('3 nights')`), 'Edit preserves calendar dates');
      await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Delete').click()`);
      await until(async () => evaluate(`document.body.textContent.includes('Booking deleted')`), 'Accommodation delete action not wired');
      console.log(`PASS discovery/card ${width}px: filters, partial stays, promotion diagnostics, Ignore/Restore persistence, responsive card, edit/status and delete`);
    }
    await require('./itinerary-import.browser.cjs')({ call, evaluate, until, pause, server, work, fs, assert, genericSaved });
    await require('./planner-workspace.browser.cjs')({ call, evaluate, until, pause, server, work, fs, assert, targetedRequests, reviewedRequests });
  } finally { ws?.close(); child.kill(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
